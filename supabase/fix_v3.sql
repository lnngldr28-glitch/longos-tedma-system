-- =====================================================================
-- TedMas fix v3.5  -  Supabase Dashboard > SQL Editor > New query > paste > Run
-- Safe i-run ulit (idempotent).
-- Fixes:
--   1. Admin & Teacher Employee ID login (keeps auth.users login email intact)
--   2. Add Teacher without duplicate profiles_pkey or forced profile email
--   3. Safe 2FA fallback for teachers without email/mobile yet
-- =====================================================================

-- 1) Payagan ang teacher na gumawa ng SARILING profile row (role = teacher lang).
drop policy if exists profiles_self_insert on public.profiles;
create policy profiles_self_insert on public.profiles for insert
  with check (id = auth.uid() and role = 'teacher');

-- 2) Safe upsert on INSERT sa public.profiles para hindi mag-crash sa profiles_pkey
create or replace function public.profiles_upsert_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.profiles where id = new.id) then
    update public.profiles
    set
      login_id = coalesce(nullif(trim(new.login_id), ''), login_id),
      role = coalesce(nullif(trim(new.role), ''), role),
      fullname = coalesce(nullif(trim(new.fullname), ''), fullname),
      status = coalesce(nullif(trim(new.status), ''), status),
      email = coalesce(nullif(trim(new.email), ''), email),
      mobile_number = coalesce(nullif(trim(new.mobile_number), ''), mobile_number),
      two_factor_enabled = coalesce(new.two_factor_enabled, two_factor_enabled),
      data = coalesce(data, '{}'::jsonb) || coalesce(new.data, '{}'::jsonb),
      updated_at = now()
    where id = new.id;
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_upsert_on_insert on public.profiles;
create trigger trg_profiles_upsert_on_insert
before insert on public.profiles
for each row
execute function public.profiles_upsert_on_insert();

-- 3) Auto-create profile row on auth.users insert WITHOUT forcing personal email
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta_login text := nullif(trim(coalesce(
    new.raw_user_meta_data->>'login_id',
    new.raw_user_meta_data->>'employee_id',
    new.raw_user_meta_data->>'username',
    split_part(coalesce(new.email, ''), '@', 1)
  )), '');
  meta_role text := case
    when lower(coalesce(new.raw_user_meta_data->>'role', 'teacher')) = 'admin' then 'admin'
    else 'teacher'
  end;
  meta_fullname text := coalesce(
    nullif(trim(new.raw_user_meta_data->>'fullname'), ''),
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    ''
  );
begin
  if meta_login is null or meta_login = '' then
    meta_login := 'user_' || left(new.id::text, 8);
  end if;

  insert into public.profiles (id, login_id, role, fullname, status, email)
  values (new.id, meta_login, meta_role, meta_fullname, 'Active', null)
  on conflict (id) do nothing;

  return new;
exception when unique_violation then
  insert into public.profiles (id, login_id, role, fullname, status, email)
  values (new.id, meta_login || '_' || left(new.id::text, 4), meta_role, meta_fullname, 'Active', null)
  on conflict (id) do nothing;
  return new;
when others then
  return new;
end;
$$;

drop trigger if exists trg_on_auth_user_created on auth.users;
create trigger trg_on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- 4) I-sync lang ang phone at metadata sa auth.users, HUWAG sirain ang synthetic login email
create or replace function public.sync_profile_contact_to_auth_user()
returns trigger
language plpgsql
security definer
set search_path = auth, public
as $$
declare
  clean_email text := nullif(lower(trim(coalesce(new.email, new.data->>'email', ''))), '');
  raw_mobile text := coalesce(new.mobile_number, new.data->>'mobileNumber', new.data->>'mobile_number', '');
  digits text := regexp_replace(raw_mobile, '\D', '', 'g');
  e164_phone text := null;
  phone_conflict boolean := false;
begin
  if digits ~ '^09\d{9}$' then
    e164_phone := '+63' || substring(digits from 2);
  elsif digits ~ '^639\d{9}$' then
    e164_phone := '+' || digits;
  elsif digits ~ '^9\d{9}$' then
    e164_phone := '+639' || substring(digits from 2);
  end if;

  if e164_phone is not null then
    select exists(
      select 1 from auth.users
      where phone = e164_phone and id <> new.id
    ) into phone_conflict;
  end if;

  begin
    update auth.users
    set
      phone = case
        when e164_phone is not null and not phone_conflict then e164_phone
        else phone
      end,
      phone_confirmed_at = case
        when e164_phone is not null and not phone_conflict then coalesce(phone_confirmed_at, now())
        else phone_confirmed_at
      end,
      raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
        || jsonb_build_object('login_id', new.login_id, 'role', new.role)
        || case when clean_email is not null then jsonb_build_object('personal_email', clean_email) else '{}'::jsonb end,
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
    where id = new.id;
  exception when unique_violation or others then
    raise warning 'sync_profile_contact_to_auth_user skipped update for profile %: %', new.id, sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists trg_sync_profile_contact_to_auth on public.profiles;
create trigger trg_sync_profile_contact_to_auth
after insert or update of email, mobile_number, data on public.profiles
for each row
execute function public.sync_profile_contact_to_auth_user();

-- 5) Ibalik sa auth.users ang synthetic login email (<safe_login_id>@<existing_domain>)
--    kung napalitan ito ng personal email kanina kaya nag-Invalid ID or password!
do $$
declare
  auth_domain text;
begin
  select nullif(split_part(email, '@', 2), '')
  into auth_domain
  from auth.users
  where email like '%@tedmas.%' or email like '%@les.%' or email like '%@school.%' or email like '%@local%'
  limit 1;

  if auth_domain is null then
    auth_domain := 'tedmas.local';
  end if;

  update auth.users u
  set
    email = regexp_replace(lower(trim(p.login_id)), '[^a-z0-9._-]', '_', 'g') || '@' || auth_domain,
    email_confirmed_at = coalesce(u.email_confirmed_at, now()),
    updated_at = now()
  from public.profiles p
  where p.id = u.id
    and lower(u.email) <> regexp_replace(lower(trim(p.login_id)), '[^a-z0-9._-]', '_', 'g') || '@' || auth_domain
    and not exists (
      select 1 from auth.users u2
      where u2.id <> u.id
        and lower(u2.email) = regexp_replace(lower(trim(p.login_id)), '[^a-z0-9._-]', '_', 'g') || '@' || auth_domain
    );
end $$;

-- 6) Iwasang ma-lock out ang teachers na wala pang email/mobile dahil sa 2FA
update public.profiles
set
  two_factor_enabled = false,
  data = jsonb_set(coalesce(data, '{}'::jsonb), '{twoFactorEnabled}', 'false'::jsonb, true),
  updated_at = now()
where role = 'teacher'
  and coalesce(nullif(trim(email), ''), nullif(trim(data->>'email'), '')) is null
  and coalesce(nullif(trim(mobile_number), ''), nullif(trim(data->>'mobileNumber'), ''), nullif(trim(data->>'mobile_number'), '')) is null;

-- 7) Realtime: siguraduhing nasa publication at kumpleto ang old/new rows
do $$
begin
  begin alter publication supabase_realtime add table public.records;  exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.profiles; exception when duplicate_object then null; end;
end $$;
alter table public.records  replica identity full;
alter table public.profiles replica identity full;

-- 8) DIAGNOSTIC
select u.id, u.email, u.phone
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null;

select p.login_id, p.role, p.status, p.email as profile_email, u.email as auth_login_email, p.mobile_number, p.two_factor_enabled
from public.profiles p
left join auth.users u on u.id = p.id
order by p.role, p.login_id;
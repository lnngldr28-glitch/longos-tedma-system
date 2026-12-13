-- =====================================================================
-- TedMas (Longos Elementary School) - Supabase schema  v2
-- Supabase Dashboard > SQL Editor > New query > paste lahat > Run
-- Pwedeng i-run ulit (idempotent).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. PROFILES  (isang row kada admin/teacher; 1:1 sa auth.users)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  login_id   text not null,                       -- Admin ID / Teacher Employee ID na tina-type sa login
  role       text not null check (role in ('admin','teacher')),
  fullname   text not null default '',
  status     text not null default 'Active',      -- Active / Inactive
  email      text,
  mobile_number text,
  two_factor_enabled boolean not null default false,
  data       jsonb not null default '{}'::jsonb,  -- lahat ng ibang fields (position, station, payroll, credits...)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists mobile_number text;
alter table public.profiles add column if not exists two_factor_enabled boolean not null default false;
update public.profiles
set email = coalesce(email, data->>'email', data->>'depedEmail', data->>'deped_email', data->>'gmail',
                     data->>'authEmail', data->>'auth_email', data->>'emailAddress', data->>'userEmail'),
    mobile_number = coalesce(mobile_number, data->>'mobileNumber', data->>'mobile_number', data->>'contactNumber', data->>'phone'),
    two_factor_enabled = two_factor_enabled or
      lower(coalesce(data->>'twoFactorEnabled', data->>'two_factor_enabled', 'false')) = 'true';
create unique index if not exists profiles_login_id_key on public.profiles (lower(login_id));

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists trg_profiles_touch on public.profiles;
create trigger trg_profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- helpers (security definer para walang RLS recursion)
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'admin' and lower(p.status) = 'active');
$$;

create or replace function public.current_login_id()
returns text language sql stable security definer set search_path = public as $$
  select p.login_id from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.safe_login()
returns text language sql stable security definer set search_path = public as $$
  select regexp_replace(lower(p.login_id), '[^a-z0-9._-]', '_', 'g')
  from public.profiles p where p.id = auth.uid();
$$;

-- Bago mag-login: gawing canonical login_id ang tinype (id / employee_id / username)
create or replace function public.resolve_login(identifier text)
returns text language sql stable security definer set search_path = public as $$
  select p.login_id from public.profiles p
  where lower(p.login_id) = lower(trim(identifier))
     or lower(p.data->>'employee_id') = lower(trim(identifier))
     or lower(p.data->>'employeeId')  = lower(trim(identifier))
     or lower(p.data->>'teacherId')   = lower(trim(identifier))
     or lower(p.data->>'teacher_id')  = lower(trim(identifier))
     or lower(p.data->>'depedId')     = lower(trim(identifier))
     or lower(p.data->>'deped_id')    = lower(trim(identifier))
     or lower(p.data->>'id')          = lower(trim(identifier))
     or lower(p.data->>'username')    = lower(trim(identifier))
  order by (lower(p.login_id) = lower(trim(identifier))) desc
  limit 1;
$$;
grant execute on function public.resolve_login(text) to anon, authenticated;

-- Para makita ng teacher ang pangalan ng admin (chat, header)
create or replace function public.admin_directory()
returns table (login_id text, fullname text, status text)
language sql stable security definer set search_path = public as $$
  select p.login_id, p.fullname, p.status from public.profiles p
  where p.role = 'admin' and auth.uid() is not null;
$$;
grant execute on function public.admin_directory() to authenticated;

-- Teacher: hindi puwedeng baguhin ang role, login_id, status at pay/credits fields.
create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  protected text[] := array['basicPay','allowances','deductions','netPay','grossPay',
    'serviceCredits','sickLeaveCredits','splRemaining','vacationCredits','position','role'];
begin
  -- service role (edge function) at admin = walang restriction
  if auth.uid() is not null and not public.is_admin() then
    new.role     := old.role;
    new.login_id := old.login_id;
    new.status   := old.status;
    new.data := (new.data - protected)
      || coalesce((select jsonb_object_agg(k, v) from jsonb_each(old.data) as t(k, v)
                   where k = any(protected)), '{}'::jsonb);
  end if;
  return new;
end $$;

drop trigger if exists trg_protect_profile on public.profiles;
create trigger trg_protect_profile before update on public.profiles
  for each row execute function public.protect_profile_fields();

alter table public.profiles enable row level security;
drop policy if exists profiles_select       on public.profiles;
drop policy if exists profiles_admin_all    on public.profiles;
drop policy if exists profiles_self_update  on public.profiles;
create policy profiles_select      on public.profiles for select
  using (id = auth.uid() or public.is_admin());
create policy profiles_admin_all   on public.profiles for all
  using (public.is_admin()) with check (public.is_admin());
create policy profiles_self_update on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

-- ---------------------------------------------------------------------
-- 2. RECORDS  (lahat ng ibang data ng app: leave, memos, DTR, chats, ...)
--    Isang row kada item ng array / entry ng object na dating nasa localStorage.
--      collection  = pangalan ng dating localStorage key (les_memos, les_leave_applications, ...)
--      scope       = suffix para sa per-teacher keys (les_ecp_docs_<id> -> scope '<id>')
--      owner_login = kanino ang record:  <login_id> | NULL = para sa lahat | '__admin__' = admin lang
-- ---------------------------------------------------------------------
create table if not exists public.records (
  collection  text not null,
  scope       text not null default '',
  rec_id      text not null,
  kind        text not null default 'a' check (kind in ('a','o','s')),  -- array item / object entry / scalar
  pos         integer not null default 0,
  owner_login text,
  data        jsonb not null,
  updated_by  uuid default auth.uid(),
  updated_at  timestamptz not null default now(),
  primary key (collection, scope, rec_id)
);
create index if not exists records_owner_idx on public.records (lower(owner_login));
create index if not exists records_collection_idx on public.records (collection);

drop trigger if exists trg_records_touch on public.records;
create trigger trg_records_touch before update on public.records
  for each row execute function public.touch_updated_at();

alter table public.records enable row level security;
drop policy if exists records_select on public.records;
drop policy if exists records_insert on public.records;
drop policy if exists records_update on public.records;
drop policy if exists records_delete on public.records;

create policy records_select on public.records for select using (
  public.is_admin()
  or owner_login is null
  or lower(owner_login) = lower(public.current_login_id())
);
create policy records_insert on public.records for insert with check (
  public.is_admin()
  or lower(owner_login) = lower(public.current_login_id())
);
create policy records_update on public.records for update
  using (public.is_admin() or lower(owner_login) = lower(public.current_login_id()))
  with check (public.is_admin() or lower(owner_login) = lower(public.current_login_id()));
create policy records_delete on public.records for delete using (
  public.is_admin() or lower(owner_login) = lower(public.current_login_id())
);

-- ---------------------------------------------------------------------
-- 3. STORAGE  (private bucket 'documents')
--    Folder 1 = '<safe login_id>' | '_shared' (basa ng lahat) | '_admin'
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 52428800)   -- 50 MB per file
on conflict (id) do nothing;

drop policy if exists docs_select on storage.objects;
drop policy if exists docs_insert on storage.objects;
drop policy if exists docs_update on storage.objects;
drop policy if exists docs_delete on storage.objects;

create policy docs_select on storage.objects for select using (
  bucket_id = 'documents' and (
    public.is_admin()
    or (storage.foldername(name))[1] = public.safe_login()
    or (storage.foldername(name))[1] = '_shared'
  ));
create policy docs_insert on storage.objects for insert with check (
  bucket_id = 'documents' and (public.is_admin() or (storage.foldername(name))[1] = public.safe_login()));
create policy docs_update on storage.objects for update using (
  bucket_id = 'documents' and (public.is_admin() or (storage.foldername(name))[1] = public.safe_login()));
create policy docs_delete on storage.objects for delete using (
  bucket_id = 'documents' and (public.is_admin() or (storage.foldername(name))[1] = public.safe_login()));

-- ---------------------------------------------------------------------
-- 4. REALTIME  (live chat, bagong memo/leave, atbp.)
-- ---------------------------------------------------------------------
do $$
begin
  begin alter publication supabase_realtime add table public.records;  exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.profiles; exception when duplicate_object then null; end;
end $$;

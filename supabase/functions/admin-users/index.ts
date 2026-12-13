// Supabase Edge Function: admin-users
// Gumagawa / nagbabago / nagbubura ng accounts gamit ang service role key (na hindi dapat
// mapunta sa browser). Deploy:  supabase functions deploy admin-users
//
// Secrets (supabase secrets set ...):
//   BOOTSTRAP_CODE   = lihim na code para magawa ang UNANG admin (kailangan sa 'bootstrap')
//   EMAIL_DOMAIN     = (optional) default "tedmas.local" - dapat kapareho ng sa supabase-config.js
//
// Actions:
//   bootstrap_status                       (public)  -> { needsBootstrap }
//   bootstrap        {setup_code,login_id,password,fullname,data}   (public, isang beses lang)
//   sign_in_by_identifier {identifier,password} (public) -> session or 2FA challenge
//   complete_sign_in {identifier,password,otp_code} (public) -> session after required 2FA
//   resend_sign_in_otp {identifier,password} (public) -> sends another required 2FA code
//   create_user      {login_id,password,fullname,role,data}         (admin)
//   import_users     {users:[{login_id,password,fullname,role,data}]} (admin)
//   set_password     {uid,password}                                  (admin)
//   rename           {uid,new_login_id}                              (admin)
//   delete_user      {uid}                                           (admin)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const DOMAIN = Deno.env.get("EMAIL_DOMAIN") || "tedmas.local";
// DAPAT kapareho ng toEmail() sa supabase-backend.js
const toEmail = (id: string) => String(id).trim().toLowerCase().replace(/[^a-z0-9._-]/g, "_") + "@" + DOMAIN;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const action = String(body.action || "");

  // ---------- helpers ----------
  async function createAccount(u: any) {
    const login_id = String(u.login_id || "").trim();
    const password = String(u.password || "");
    const role = u.role === "admin" ? "admin" : "teacher";
    if (!login_id) return { error: "login_id is required" };
    if (password.length < 6) return { error: "Password must be at least 6 characters" };

    const { data: dup } = await admin.from("profiles").select("id").ilike("login_id", login_id).maybeSingle();
    if (dup) return { error: `ID "${login_id}" already exists`, exists: true };

    const { data, error } = await admin.auth.admin.createUser({
      email: toEmail(login_id),
      password,
      email_confirm: true,
      user_metadata: { login_id, role },
    });
    if (error || !data?.user) return { error: error?.message || "Could not create auth user" };

    const clean = { ...(u.data || {}) };
    delete clean.password; delete clean._uid; delete clean.id;
    const profileEmail = String(
      clean.email || clean.depedEmail || clean.deped_email || clean.gmail || "",
    ).trim().toLowerCase() || null;
    const profileMobile = String(
      clean.mobileNumber || clean.mobile_number || clean.contactNumber || clean.phone || "",
    ).trim() || null;
    const twoFactorValue = clean.twoFactorEnabled ?? clean.two_factor_enabled;
    const twoFactorEnabled = twoFactorValue === true ||
      String(twoFactorValue || "").trim().toLowerCase() === "true";
    const { error: pErr } = await admin.from("profiles").insert({
      id: data.user.id,
      login_id,
      role,
      fullname: String(u.fullname || login_id),
      status: String(clean.status || "Active"),
      email: profileEmail,
      mobile_number: profileMobile,
      two_factor_enabled: twoFactorEnabled,
      data: clean,
    });
    if (pErr) {
      await admin.auth.admin.deleteUser(data.user.id);
      return { error: pErr.message };
    }
    return { ok: true, uid: data.user.id };
  }

  async function adminCount() {
    const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin");
    return count || 0;
  }

  // ---------- public actions ----------
  if (action === "bootstrap_status") {
    return json({ ok: true, needsBootstrap: (await adminCount()) === 0 });
  }

  if (action === "bootstrap") {
    if ((await adminCount()) > 0) return json({ error: "Setup is already done. Ask an existing admin." }, 403);
    const code = Deno.env.get("BOOTSTRAP_CODE");
    if (!code) return json({ error: "BOOTSTRAP_CODE secret is not set on the server." }, 500);
    if (String(body.setup_code || "") !== code) return json({ error: "Wrong setup code." }, 403);
    const r = await createAccount({ ...body, role: "admin" });
    return json(r, r.error ? 400 : 200);
  }

  if (["sign_in_by_identifier", "complete_sign_in", "resend_sign_in_otp"].includes(action)) {
    const identifier = String(body.identifier || "").trim();
    const password = String(body.password || "");
    const otpCode = String(body.otp_code || "").replace(/\D/g, "");
    const anonKey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
    let signInStage = "validate_request";
    const logSignInDiagnostic = (stage: string, outcome: string, error?: unknown) => {
      const details: { stage: string; outcome: string; status?: number } = {
        stage,
        outcome,
      };
      const errorDetails = error as { status?: unknown } | null;
      if (typeof errorDetails?.status === "number" &&
        Number.isInteger(errorDetails.status) &&
        errorDetails.status >= 100 &&
        errorDetails.status <= 599) {
        details.status = errorDetails.status;
      }
      console.warn("[admin-users] Sign-in diagnostic", details);
    };
    if (!identifier || !password) return json({ error: "Invalid ID or password." }, 401);
    if (!anonKey) {
      logSignInDiagnostic("auth_client_configuration", "missing_api_key");
      return json({ error: "Secure sign-in is not configured on the server." }, 500);
    }

    const clientOptions = {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    };
    const passwordClient = createClient(url, anonKey, clientOptions);
    const otpClient = createClient(url, anonKey, clientOptions);
    const invalidCredentials = () => json({ error: "Invalid ID or password." }, 401);
    const isInvalidCredentials = (error: any) =>
      error?.code === "invalid_credentials" ||
      /invalid login credentials/i.test(String(error?.message || ""));
    const parseFlag = (value: unknown): boolean | null => {
      if (value === true) return true;
      if (value === false) return false;
      if (typeof value !== "string") return null;
      const normalized = value.trim().toLowerCase();
      if (normalized === "true") return true;
      if (normalized === "false") return false;
      return null;
    };
    const maskEmail = (email: string) => {
      const [local, domain] = email.split("@");
      if (!local || !domain) return "";
      const [host, ...suffix] = domain.split(".");
      return `${local[0]}***@${host[0]}***${suffix.length ? `.${suffix.join(".")}` : ""}`;
    };

    async function resolveProfile() {
      let profile: any = null;
      let authenticatedUser: any = null;
      let session: any = null;

      if (identifier.includes("@")) {
        signInStage = "direct_email_password_verification";
        const direct = await passwordClient.auth.signInWithPassword({ email: identifier, password });
        if (!direct.error && direct.data.user && direct.data.session) {
          authenticatedUser = direct.data.user;
          session = direct.data.session;
          signInStage = "profile_lookup_by_auth_id";
          const { data, error } = await admin
            .from("profiles")
            .select("*")
            .eq("id", authenticatedUser.id)
            .maybeSingle();
          if (error) throw error;
          profile = data;
          if (!profile) return null;
        } else {
          if (direct.error && !isInvalidCredentials(direct.error)) throw direct.error;
          const emailColumns = [
            "data->>email",
            "data->>depedEmail",
            "data->>deped_email",
            "data->>gmail",
            "data->>authEmail",
            "data->>auth_email",
            "data->>emailAddress",
            "data->>userEmail",
          ];
          for (const column of emailColumns) {
            signInStage = "profile_lookup_by_contact_email";
            const { data, error } = await admin
              .from("profiles")
              .select("*")
              .eq(column, identifier.toLowerCase())
              .limit(2);
            if (error) throw error;
            if (data && data.length > 1) return null;
            if (data && data.length === 1) {
              profile = data[0];
              break;
            }
          }
          if (!profile) {
            signInStage = "resolve_login_rpc";
            const { data: resolvedLogin, error: resolveError } = await admin.rpc(
              "resolve_login",
              { identifier },
            );
            if (resolveError) throw resolveError;
            const loginId = String(resolvedLogin || "").trim();
            if (loginId) {
              signInStage = "profile_lookup_by_login_id";
              const { data, error } = await admin
                .from("profiles")
                .select("*")
                .eq("login_id", loginId)
                .maybeSingle();
              if (error) throw error;
              profile = data;
            }
          }
        }
      } else {
        signInStage = "resolve_login_rpc";
        const { data: resolvedLogin, error: resolveError } = await admin.rpc(
          "resolve_login",
          { identifier },
        );
        if (resolveError) throw resolveError;
        const loginId = String(resolvedLogin || "").trim();
        if (!loginId) return null;
        signInStage = "profile_lookup_by_login_id";
        const { data, error } = await admin
          .from("profiles")
          .select("*")
          .eq("login_id", loginId)
          .maybeSingle();
        if (error) throw error;
        profile = data;
      }

      if (!profile) return null;
      if (!authenticatedUser) {
        signInStage = "auth_user_lookup_by_profile_id";
        const { data: authRecord, error: authRecordError } = await admin.auth.admin.getUserById(profile.id);
        if (authRecordError || !authRecord?.user?.email) return null;
        signInStage = "password_verification";
        const authResult = await passwordClient.auth.signInWithPassword({
          email: authRecord.user.email,
          password,
        });
        if (authResult.error) {
          if (isInvalidCredentials(authResult.error)) return null;
          throw authResult.error;
        }
        if (
          !authResult.data.user ||
          authResult.data.user.id !== profile.id ||
          !authResult.data.session
        ) {
          return null;
        }
        authenticatedUser = authResult.data.user;
        session = authResult.data.session;
      }

      if (authenticatedUser.id !== profile.id || !session) return null;
      return { profile, session };
    }

    try {
      signInStage = "profile_resolution";
      const account = await resolveProfile();
      if (!account) {
        logSignInDiagnostic(signInStage, "rejected");
        return invalidCredentials();
      }

      const profile = account.profile;
      signInStage = "profile_role_validation";
      if (!["admin", "teacher"].includes(String(profile.role || ""))) {
        logSignInDiagnostic(signInStage, "rejected");
        return invalidCredentials();
      }
      if (String(profile.status || "").trim().toLowerCase() !== "active") {
        logSignInDiagnostic("profile_status_validation", "inactive");
        return json({ error: "This account is inactive. Please contact the administrator." }, 403);
      }

      const profileData = profile.data && typeof profile.data === "object" ? profile.data : {};
      const twoFactorEnabled = parseFlag(profile.two_factor_enabled) ??
        parseFlag(profile.twoFactorEnabled) ??
        parseFlag(profileData.twoFactorEnabled) ??
        parseFlag(profileData.two_factor_enabled) ??
        false;
      const profileEmail = String(
        profile.email ||
          profile.deped_email ||
          profile.depedEmail ||
          profile.gmail ||
          profile.auth_email ||
          profile.authEmail ||
          profileData.email ||
          profileData.depedEmail ||
          profileData.deped_email ||
          profileData.gmail ||
          profileData.authEmail ||
          profileData.auth_email ||
          profileData.emailAddress ||
          profileData.userEmail ||
          "",
      ).trim().toLowerCase();

      if (action === "resend_sign_in_otp") {
        if (!twoFactorEnabled || !profileEmail.includes("@")) {
          logSignInDiagnostic("two_factor_resend_eligibility", "rejected");
          return json({ error: "Two-factor verification is not available for this account." }, 400);
        }
        signInStage = "two_factor_otp_resend";
        const { error } = await otpClient.auth.signInWithOtp({
          email: profileEmail,
          options: { shouldCreateUser: true },
        });
        if (error) {
          logSignInDiagnostic(signInStage, "failed", error);
          return json({ error: "Could not resend the verification code. Please try again." }, 400);
        }
        logSignInDiagnostic(signInStage, "sent");
        return json({ sent: true });
      }

      if (action === "complete_sign_in" && twoFactorEnabled) {
        if (!profileEmail.includes("@")) {
          logSignInDiagnostic("two_factor_email_validation", "missing_profile_email");
          return json({ error: "Two-factor authentication is enabled, but no email is saved for this account." }, 400);
        }
        if (!/^\d{6,8}$/.test(otpCode)) {
          logSignInDiagnostic("two_factor_code_validation", "invalid_format");
          return json({ error: "Enter the 6 to 8 digit verification code." }, 400);
        }
        signInStage = "two_factor_otp_verification";
        const verification = await otpClient.auth.verifyOtp({
          email: profileEmail,
          token: otpCode,
          type: "email",
        });
        if (verification.error) {
          logSignInDiagnostic(signInStage, "rejected", verification.error);
          return json({ error: "The verification code is invalid or expired. Request a new code and try again." }, 401);
        }
      } else if (action === "complete_sign_in" && !twoFactorEnabled) {
        logSignInDiagnostic("session_return", "issued");
        return json({
          access_token: account.session.access_token,
          refresh_token: account.session.refresh_token,
        });
      }

      if (twoFactorEnabled) {
        if (!profileEmail.includes("@")) {
          logSignInDiagnostic("two_factor_email_validation", "missing_profile_email");
          return json({ error: "Two-factor authentication is enabled, but no email is saved for this account." }, 400);
        }
        if (action === "sign_in_by_identifier") {
          signInStage = "two_factor_otp_send";
          const { error } = await otpClient.auth.signInWithOtp({
            email: profileEmail,
            options: { shouldCreateUser: true },
          });
          if (error) {
            logSignInDiagnostic(signInStage, "failed", error);
            return json({ error: "Could not send the verification code. Please try again." }, 400);
          }
          logSignInDiagnostic(signInStage, "sent");
          return json({
            requires_two_factor: true,
            login_id: profile.login_id,
            email_hint: maskEmail(profileEmail),
          });
        }
      }

      logSignInDiagnostic("session_return", "issued");
      return json({
        access_token: account.session.access_token,
        refresh_token: account.session.refresh_token,
      });
    } catch (error) {
      logSignInDiagnostic(signInStage, "error", error);
      if ((error as any)?.status === 429 || (error as any)?.code === "over_request_rate_limit") {
        return json({ error: "Too many sign-in attempts. Please wait and try again." }, 429);
      }
      if (/email not confirmed/i.test(String((error as any)?.message || ""))) {
        return json({ error: "Confirm your Supabase Auth email before signing in." }, 403);
      }
      return json({ error: "Secure sign-in could not be completed. Please try again." }, 500);
    }
  }

  // ---------- admin-only actions ----------
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(token);
  const caller = auth?.user;
  if (!caller) return json({ error: "Not signed in" }, 401);
  const { data: me } = await admin.from("profiles").select("id, role, status").eq("id", caller.id).maybeSingle();
  if (!me || me.role !== "admin" || String(me.status).toLowerCase() !== "active") {
    return json({ error: "Admins only" }, 403);
  }

  switch (action) {
    case "create_user": {
      const r = await createAccount(body);
      return json(r, r.error ? 400 : 200);
    }

    case "import_users": {
      const results: any[] = [];
      for (const u of Array.isArray(body.users) ? body.users : []) {
        const r = await createAccount(u);
        results.push({ login_id: u.login_id, ...r });
      }
      return json({ ok: true, results });
    }

    case "set_password": {
      const password = String(body.password || "");
      if (password.length < 6) return json({ error: "Password must be at least 6 characters" }, 400);
      const { error } = await admin.auth.admin.updateUserById(String(body.uid), { password });
      return error ? json({ error: error.message }, 400) : json({ ok: true });
    }

    case "rename": {
      const uid = String(body.uid);
      const next = String(body.new_login_id || "").trim();
      if (!next) return json({ error: "new_login_id is required" }, 400);
      const { data: prof } = await admin.from("profiles").select("login_id").eq("id", uid).maybeSingle();
      if (!prof) return json({ error: "Account not found" }, 404);
      const { data: dup } = await admin.from("profiles").select("id").ilike("login_id", next).neq("id", uid).maybeSingle();
      if (dup) return json({ error: `ID "${next}" already exists` }, 400);

      const { error: aErr } = await admin.auth.admin.updateUserById(uid, { email: toEmail(next), email_confirm: true });
      if (aErr) return json({ error: aErr.message }, 400);
      await admin.from("profiles").update({ login_id: next }).eq("id", uid);
      // ilipat ang pagmamay-ari ng records
      await admin.from("records").update({ owner_login: next }).ilike("owner_login", prof.login_id);
      await admin.from("records").update({ scope: next }).eq("scope", prof.login_id);
      return json({ ok: true });
    }

    case "delete_user": {
      const uid = String(body.uid);
      if (uid === caller.id) return json({ error: "You cannot delete your own account." }, 400);
      const { data: target } = await admin.from("profiles").select("role").eq("id", uid).maybeSingle();
      if (target?.role === "admin" && (await adminCount()) <= 1) {
        return json({ error: "Cannot delete the last admin." }, 400);
      }
      const { error } = await admin.auth.admin.deleteUser(uid); // cascade -> profiles
      return error ? json({ error: error.message }, 400) : json({ ok: true });
    }

    default:
      return json({ error: `Unknown action "${action}"` }, 400);
  }
});

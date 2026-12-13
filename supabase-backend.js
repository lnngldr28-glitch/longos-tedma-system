(function () {
  'use strict';

  var CFG = window.TEDMAS_CONFIG || {};
  var AUTOBOOT = window.TEDMAS_AUTOBOOT !== false;
  var CONFIGURED = !!(CFG.supabaseUrl && CFG.supabaseAnonKey) &&
    !/YOUR-/i.test(String(CFG.supabaseUrl) + String(CFG.supabaseAnonKey));
  var DOMAIN = CFG.emailDomain || 'tedmas.local';
  var BUCKET = 'documents';
  var SIGN_SECS = CFG.signedUrlSeconds || 86400;
  var MIN_OFFLOAD = 4000;          // data: URLs na mas mahaba dito ay pupunta sa Storage
  var MAX_PROFILE_DELETES = 3;     // safety: hindi hahayaang mabura ang >3 accounts sa isang save

  var LOCAL_ONLY = { les_current_user: 1, les_users: 1 };
  var SUFFIX_PREFIXES = [
    'les_teacher_profile_', 'les_teacher_dtr_form48_', 'les_ecp_docs_', 'les_ipcrf_docs_'
  ];
  var ADMIN_ONLY = { les_admin_calendar_events: 1 };
  var PROFILE_KEYS = { les_teachers: 'teacher', les_admins: 'admin' };
  var OWNER_FIELDS = ['teacherId', 'teacher_id', 'teacherKey', 'employeeId', 'employee_id', 'depedId',
    'recipientId', 'userId', 'ownerId', 'forTeacherId', 'assignedTo'];

  /* ------------------------------ state ------------------------------ */
  var sb = null;                       // supabase client
  var me = null;                       // { id, login_id, role, fullname, status }
  var suppress = 0;                    // >0 = huwag i-sync ang localStorage writes (galing sa server)
  var knownIds = new Map();            // lower(login/employee id) -> canonical login_id
  var loginToUid = new Map();          // lower(login_id) -> uid
  var profState = { teacher: new Map(), admin: new Map() };   // uid -> { login, sig }
  var serverRows = {};                 // key -> Map(rowId -> server row)
  var synced = {};                     // key -> Map(rowId -> { sig, ssig })
  var timers = {};                     // key -> debounce timer
  var chain = Promise.resolve();       // serialize lahat ng writes
  var pathToUrl = new Map(), urlToPath = new Map(), dataUrlCache = new Map();
  var channel = null;
  var rebuildTimers = {};
  var warned = {};

  /* --------------------------- raw storage --------------------------- */
  var hasLS = typeof window.localStorage !== 'undefined';
  var protoRef = (typeof Storage !== 'undefined') ? Storage.prototype : null;
  var origSet = protoRef ? protoRef.setItem : null;
  var origRemove = protoRef ? protoRef.removeItem : null;
  var origGet = protoRef ? protoRef.getItem : null;
  function lsGet(k) { return origGet.call(window.localStorage, k); }
  function lsSet(k, v) { return origSet.call(window.localStorage, k, v); }
  function lsDel(k) { return origRemove.call(window.localStorage, k); }
  function lsKeys() {
    var out = [];
    for (var i = 0; i < window.localStorage.length; i++) out.push(window.localStorage.key(i));
    return out;
  }
  function quietly(fn) { suppress++; try { return fn(); } finally { suppress--; } }

  /* ----------------------------- helpers ----------------------------- */
  function isPlain(o) { return o && typeof o === 'object' && !Array.isArray(o); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function toEmail(id) { return String(id).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_') + '@' + DOMAIN; }
  function safeFolder(s) { return String(s).toLowerCase().replace(/[^a-z0-9._-]/g, '_'); }
  function isSyncKey(k) { return typeof k === 'string' && k.indexOf('les_') === 0 && !LOCAL_ONLY[k]; }
  function warnOnce(id, msg, extra) { if (warned[id]) return; warned[id] = 1; console.warn('[TedMas] ' + msg, extra || ''); }
  function isValidEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim()); }
  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function splitKey(key) {
    for (var i = 0; i < SUFFIX_PREFIXES.length; i++) {
      var p = SUFFIX_PREFIXES[i];
      if (key.indexOf(p) === 0 && key.length > p.length) return { collection: p, scope: key.slice(p.length) };
    }
    return { collection: key, scope: '' };
  }
  function keyFor(collection, scope) {
    if (collection === 'les_chats#m') return 'les_chats';
    return scope ? collection + scope : collection;
  }
  function rowId(r) { return r.collection + '\u0001' + (r.scope || '') + '\u0001' + r.rec_id; }

  /* ------------------ localStorage value <-> rows ------------------- */
  function itemId(it, i, seen, state) {
    var id;
    if (isPlain(it)) {
      if (it.id != null && String(it.id) !== '') id = String(it.id);
      else { if (!it._sid) { it._sid = uuid(); state.mutated = true; } id = it._sid; }
    } else id = 'p' + i;
    var uniq = id, n = 1;
    while (seen[uniq]) uniq = id + '~' + (++n);
    seen[uniq] = 1;
    return uniq;
  }

  function decompose(key, str) {
    var sp = splitKey(key), collection = sp.collection, scope = sp.scope;
    var parsed; try { parsed = JSON.parse(str); } catch (e) { parsed = undefined; }
    var rows = [], state = { mutated: false };

    if (key === 'les_chats' && isPlain(parsed)) {
      Object.keys(parsed).forEach(function (k, i) {
        var t = parsed[k];
        if (isPlain(t) && Array.isArray(t.messages)) {
          var header = {}; Object.keys(t).forEach(function (f) { if (f !== 'messages') header[f] = t[f]; });
          header.__msgs = true;
          rows.push({ collection: 'les_chats', scope: '', rec_id: k, kind: 'o', pos: i, data: header, ownerHint: k });
          var seen = {};
          t.messages.forEach(function (m, j) {
            var id = itemId(m, j, seen, state);
            rows.push({ collection: 'les_chats#m', scope: '', rec_id: k + '::' + id, kind: 'a', pos: j, data: m, ownerHint: k });
          });
        } else rows.push({ collection: 'les_chats', scope: '', rec_id: k, kind: 'o', pos: i, data: t, ownerHint: k });
      });
    } else if (Array.isArray(parsed)) {
      var seen2 = {};
      parsed.forEach(function (it, i) {
        rows.push({ collection: collection, scope: scope, rec_id: itemId(it, i, seen2, state), kind: 'a', pos: i, data: it });
      });
    } else if (isPlain(parsed)) {
      Object.keys(parsed).forEach(function (k, i) {
        rows.push({ collection: collection, scope: scope, rec_id: k, kind: 'o', pos: i, data: parsed[k] });
      });
    } else {
      rows.push({ collection: collection, scope: scope, rec_id: '_', kind: 's', pos: 0, data: { raw: str } });
    }
    return { rows: rows, str: state.mutated ? JSON.stringify(parsed) : null };
  }

  function compose(key, rows) {
    if (!rows.length) return null;
    var byPos = function (a, b) { return (a.pos || 0) - (b.pos || 0); };
    if (key === 'les_chats') {
      var threads = {};
      rows.filter(function (r) { return r.collection === 'les_chats'; }).sort(byPos).forEach(function (h) {
        var t = Object.assign({}, h.data);
        if (t.__msgs) { delete t.__msgs; t.messages = []; }
        threads[h.rec_id] = t;
      });
      rows.filter(function (r) { return r.collection === 'les_chats#m'; }).sort(byPos).forEach(function (m) {
        var k = m.rec_id.split('::')[0];
        if (!threads[k]) threads[k] = { teacherId: k, teacherName: k, messages: [] };
        if (!Array.isArray(threads[k].messages)) threads[k].messages = [];
        threads[k].messages.push(m.data);
      });
      return JSON.stringify(threads);
    }
    var kind = rows[0].kind, sorted = rows.slice().sort(byPos);
    if (kind === 'a') return JSON.stringify(sorted.map(function (r) { return r.data; }));
    if (kind === 'o') { var o = {}; sorted.forEach(function (r) { o[r.rec_id] = r.data; }); return JSON.stringify(o); }
    return rows[0].data && rows[0].data.raw != null ? rows[0].data.raw : null;
  }

  function ownerOf(r) {
    if (ADMIN_ONLY[r.collection]) return '__admin__';
    if (r.scope) return knownIds.get(r.scope.toLowerCase()) || r.scope;
    var cands = [];
    if (r.ownerHint) cands.push(r.ownerHint);
    if (r.kind === 'o') cands.push(r.rec_id);
    if (isPlain(r.data)) OWNER_FIELDS.forEach(function (f) { if (r.data[f] != null && typeof r.data[f] !== 'object') cands.push(String(r.data[f])); });
    for (var i = 0; i < cands.length; i++) {
      var hit = knownIds.get(String(cands[i]).trim().toLowerCase());
      if (hit) return hit;
    }
    if (me && me.role !== 'admin') return me.login_id;
    return null;
  }

  /* ------------------ files: data: URL <-> Storage ------------------- */
  var EXT = {
    'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
    'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.ms-powerpoint': 'ppt', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    'text/plain': 'txt', 'text/csv': 'csv'
  };

  async function uploadDataUrl(dataUrl, folder, r) {
    if (dataUrlCache.has(dataUrl)) return dataUrlCache.get(dataUrl);
    var m = /^data:([^;,]*)/.exec(dataUrl); var mime = (m && m[1]) || 'application/octet-stream';
    var blob = await (await fetch(dataUrl)).blob();
    var path = folder + '/' + safeFolder(r.collection) + '/' + safeFolder(r.rec_id) + '/' +
      Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7) + '.' + (EXT[mime] || 'bin');
    var res = await sb.storage.from(BUCKET).upload(path, blob, { contentType: mime, upsert: true });
    if (res.error) throw res.error;
    dataUrlCache.set(dataUrl, path);
    return path;
  }

  async function offload(v, folder, r) {
    if (typeof v === 'string') {
      if (v.length > MIN_OFFLOAD && v.indexOf('data:') === 0) return 'sbstorage:' + await uploadDataUrl(v, folder, r);
      var p = urlToPath.get(v); return p ? 'sbstorage:' + p : v;
    }
    if (Array.isArray(v)) { var a = []; for (var i = 0; i < v.length; i++) a.push(await offload(v[i], folder, r)); return a; }
    if (v && typeof v === 'object') { var o = {}; for (var k in v) o[k] = await offload(v[k], folder, r); return o; }
    return v;
  }
  function collectPaths(v, set) {
    if (typeof v === 'string') { if (v.indexOf('sbstorage:') === 0) set[v.slice(10)] = 1; }
    else if (Array.isArray(v)) v.forEach(function (x) { collectPaths(x, set); });
    else if (v && typeof v === 'object') for (var k in v) collectPaths(v[k], set);
  }
  function inflate(v) {
    if (typeof v === 'string') { return v.indexOf('sbstorage:') === 0 ? (pathToUrl.get(v.slice(10)) || '') : v; }
    if (Array.isArray(v)) return v.map(inflate);
    if (v && typeof v === 'object') { var o = {}; for (var k in v) o[k] = inflate(v[k]); return o; }
    return v;
  }
  async function signPaths(paths) {
    var need = paths.filter(function (p) { return !pathToUrl.has(p); });
    for (var i = 0; i < need.length; i += 100) {
      var batch = need.slice(i, i + 100);
      var res = await sb.storage.from(BUCKET).createSignedUrls(batch, SIGN_SECS);
      if (res.error) { console.warn('[TedMas] signed URL error', res.error); continue; }
      (res.data || []).forEach(function (x) {
        if (x.signedUrl && x.path) { pathToUrl.set(x.path, x.signedUrl); urlToPath.set(x.signedUrl, x.path); }
      });
    }
  }
  async function signRows(rows) {
    var set = {}; rows.forEach(function (r) { collectPaths(r.data, set); });
    await signPaths(Object.keys(set));
  }

  /* ----------------------- pull: server -> local ---------------------- */
  async function fetchAllRecords() {
    var all = [], from = 0, size = 1000;
    for (;;) {
      var res = await sb.from('records').select('*').order('collection').order('scope').order('rec_id').range(from, from + size - 1);
      if (res.error) throw res.error;
      all = all.concat(res.data || []);
      if (!res.data || res.data.length < size) break;
      from += size;
    }
    return all;
  }

  function applyKey(key) {
    var rows = Array.from((serverRows[key] || new Map()).values());
    var local = rows.map(function (r) { return Object.assign({}, r, { data: inflate(r.data) }); });
    var str = compose(key, local);
    quietly(function () { if (str === null) lsDel(key); else lsSet(key, str); });
    var map = new Map();
    if (str !== null) {
      var srvById = serverRows[key];
      decompose(key, str).rows.forEach(function (r) {
        var id = rowId(r), s = srvById.get(id);
        map.set(id, { sig: JSON.stringify([r.kind, r.pos, r.data]), ssig: s ? JSON.stringify([s.kind, s.pos, s.data]) : '' });
      });
    }
    synced[key] = map;
    return str;
  }

  async function hydrateAll() {
    var rows = await fetchAllRecords();
    await signRows(rows);
    serverRows = {}; synced = {};
    rows.forEach(function (r) {
      var key = keyFor(r.collection, r.scope || '');
      (serverRows[key] = serverRows[key] || new Map()).set(rowId(r), r);
    });
    quietly(function () {
      lsKeys().filter(isSyncKey).forEach(lsDel);
    });
    Object.keys(serverRows).forEach(applyKey);
    await refreshProfiles();
    syncProfilesToLocalLists();
  }

  /* ----------------------------- profiles ----------------------------- */
  function readTwoFactorFlag(obj) {
    if (!obj || typeof obj !== 'object') return false;
    var candidates = [
      obj.two_factor_enabled,
      obj.twoFactorEnabled,
      obj.gmailOtpEnabled,
      obj.data && obj.data.two_factor_enabled,
      obj.data && obj.data.twoFactorEnabled,
      obj.data && obj.data.gmailOtpEnabled
    ];
    for (var i = 0; i < candidates.length; i++) {
      var v = candidates[i];
      if (typeof v === 'boolean') return v;
      if (typeof v === 'string') {
        var s = v.trim().toLowerCase();
        if (s === 'true' || s === '1' || s === 'enabled' || s === 'on') return true;
        if (s === 'false' || s === '0' || s === 'disabled' || s === 'off') return false;
      }
    }
    return false;
  }

  function profileToEntry(p) {
    var e = Object.assign({}, p.data || {});
    var twoFa = readTwoFactorFlag(p);
    e.id = p.login_id;
    e.fullname = p.fullname;
    e.status = p.status;
    e._uid = p.id;
    if (p.email) e.email = p.email;
    if (p.mobile_number) e.mobileNumber = p.mobile_number;
    e.two_factor_enabled = twoFa;
    e.twoFactorEnabled = twoFa;
    if (p.role === 'admin') e.role = 'admin';
    delete e.password;
    return e;
  }
  function entrySig(e) {
    var c = Object.assign({}, e); delete c.password; delete c._uid;
    return JSON.stringify(Object.keys(c).sort().map(function (k) { return [k, c[k]]; }));
  }
  function registerKnown(p) {
    loginToUid.set(String(p.login_id).toLowerCase(), p.id);
    knownIds.set(String(p.login_id).toLowerCase(), p.login_id);
    var emp = p.data && (p.data.employee_id || p.data.depedId);
    if (emp) knownIds.set(String(emp).toLowerCase(), p.login_id);
  }

  async function refreshProfiles() {
    var res = await sb.from('profiles').select('*').order('created_at');
    if (res.error) throw res.error;
    var list = res.data || [];
    knownIds = new Map(); loginToUid = new Map();
    profState = { teacher: new Map(), admin: new Map() };
    var teachers = [], admins = [];
    list.forEach(function (p) {
      registerKnown(p);
      var e = profileToEntry(p);
      if (p.role === 'teacher') { teachers.push(e); profState.teacher.set(p.id, { login: p.login_id, sig: entrySig(e) }); }
      else { admins.push(e); profState.admin.set(p.id, { login: p.login_id, sig: entrySig(e) }); }
    });
    if (me && me.role !== 'admin') {
      var dir = await sb.rpc('admin_directory');
      admins = (dir.data || []).map(function (d) { return { id: d.login_id, fullname: d.fullname, status: d.status, role: 'admin' }; });
      admins.forEach(function (a) { knownIds.set(String(a.id).toLowerCase(), a.id); });
    }
    quietly(function () {
      lsSet('les_teachers', JSON.stringify(teachers));
      lsSet('les_admins', JSON.stringify(admins));
    });
  }

  function syncProfilesToLocalLists() {
    var teachersList = [];
    var adminsList = [];

    try {
      teachersList = JSON.parse(lsGet('les_teachers') || '[]');
      if (!Array.isArray(teachersList)) teachersList = [];
    } catch (_) { teachersList = []; }

    try {
      adminsList = JSON.parse(lsGet('les_admins') || '[]');
      if (!Array.isArray(adminsList)) adminsList = [];
    } catch (_) { adminsList = []; }

    try { if (typeof teachers !== 'undefined') teachers = teachersList; } catch (_) { }
    window.teachers = teachersList;

    try { if (typeof admins !== 'undefined' && adminsList.length > 0) admins = adminsList; } catch (_) { }
    if (adminsList.length > 0) window.admins = adminsList;

    if (typeof updateAdminDashboardStats === 'function') {
      try { updateAdminDashboardStats(); } catch (_) { }
    }
    if (typeof renderAdminTeacherTable === 'function') {
      try { renderAdminTeacherTable(); } catch (_) { }
    }
  }

  async function callAdmin(action, payload) {
    var res = await sb.functions.invoke('admin-users', { body: Object.assign({ action: action }, payload || {}) });
    if (res.error) {
      var msg = res.error.message;
      try { var j = await res.error.context.json(); if (j && j.error) msg = j.error; } catch (_) { }
      return { error: msg };
    }
    return res.data || {};
  }

  async function syncProfiles(role) {
  var key = role === 'admin' ? 'les_admins' : 'les_teachers';
  var isAdmin = me && me.role === 'admin';
  if (!isAdmin && role === 'admin') return;

  var raw = lsGet(key);
  if (!raw) return;

  var list;
  try { list = JSON.parse(raw); } catch (_) { return; }
  if (!Array.isArray(list)) return;

  // Guard: huwag mag-auto-delete ng Auth users kung empty array ang nasa localStorage
  if (list.length === 0) return;

  var known = profState[role], seen = new Set(), changed = false, keep = [];
  for (var i = 0; i < list.length; i++) {
    var e = list[i];
    if (!isPlain(e)) { keep.push(e); continue; }
    var login = String(e.id != null ? e.id : (e.employee_id != null ? e.employee_id : '')).trim();
    if (!login) { keep.push(e); continue; }
    var uid = e._uid || loginToUid.get(login.toLowerCase());
    var pw = typeof e.password === 'string' ? e.password : '';

    if (!uid) {
      if (!isAdmin) { keep.push(e); continue; }
      if (pw.length < 6) {
        alert('Cannot create account "' + login + '": password must be at least 6 characters.');
        keep.push(e);
        continue;
      }
      var cdata = Object.assign({}, e);
      delete cdata.password; delete cdata._uid; delete cdata.id;
      var made = await callAdmin('create_user', {
        login_id: login,
        password: pw,
        fullname: e.fullname || e.name || login,
        role: role,
        data: cdata
      });
      if (made.error) {
        alert('Could not create "' + login + '": ' + made.error);
        keep.push(e);
        continue;
      }
      e._uid = made.uid;
      delete e.password;
      changed = true;
      loginToUid.set(login.toLowerCase(), made.uid);
      knownIds.set(login.toLowerCase(), login);
      known.set(made.uid, { login: login, sig: entrySig(e) });
      seen.add(made.uid);
      keep.push(e);
      continue;
    }

    seen.add(uid);
    if (!isAdmin && uid !== me.id) { keep.push(e); continue; }
    var k = known.get(uid);

    if (isAdmin && k && k.login.toLowerCase() !== login.toLowerCase()) {
      var rn = await callAdmin('rename', { uid: uid, new_login_id: login });
      if (rn.error) {
        alert('Could not rename ID: ' + rn.error);
        e.id = k.login;
        changed = true;
      } else {
        loginToUid.delete(k.login.toLowerCase());
        loginToUid.set(login.toLowerCase(), uid);
        knownIds.set(login.toLowerCase(), login);
        k.login = login;
      }
    }
    if (pw) {
      if (uid === me.id) {
        var up = await sb.auth.updateUser({ password: pw });
        if (up.error) alert('Password not changed: ' + up.error.message);
      } else {
        var sp = await callAdmin('set_password', { uid: uid, password: pw });
        if (sp.error) alert('Password not changed: ' + sp.error);
      }
      delete e.password;
      changed = true;
    }
    var sig = entrySig(e);
    if (!k || k.sig !== sig) {
      var twoFa = readTwoFactorFlag(e);
      var cleanEmail = isValidEmail(e.email) ? String(e.email).trim().toLowerCase() : null;
      var data = Object.assign({}, e);
      delete data.password; delete data._uid; delete data.id;
      var up2 = await sb.from('profiles').update({
        fullname: String(e.fullname || e.name || login),
        status: String(e.status || 'Active'),
        email: cleanEmail,
        two_factor_enabled: twoFa,
        data: data
      }).eq('id', uid);
      if (up2.error) warnOnce('prof' + uid, 'profile update failed', up2.error.message);
      else known.set(uid, { login: login, sig: sig });
    }
    if (e._uid !== uid) { e._uid = uid; changed = true; }
    keep.push(e);
  }

  // I-delete lang sa Auth ang mga uid na wala sa `seen` kung may laman talaga ang `seen`
  // (ibig sabihin na-load nang buo ang listahan at sadyang tinanggal ang row)
  if (isAdmin && seen.size > 0) {
    var del = [];
    known.forEach(function (v, uid2) {
      if (!seen.has(uid2) && uid2 !== me.id) del.push(uid2);
    });
    if (del.length > MAX_PROFILE_DELETES) {
      alert('Safety stop: ' + del.length + ' accounts would be deleted at once. Nothing was deleted. Reloading data from the server.');
      await refreshProfiles();
      notifyKey(key);
      return;
    }
    for (var d = 0; d < del.length; d++) {
      var r = await callAdmin('delete_user', { uid: del[d] });
      if (r.error) {
        alert('Could not delete account: ' + r.error);
        await refreshProfiles();
        notifyKey(key);
        return;
      }
      var kk = known.get(del[d]);
      if (kk) { loginToUid.delete(kk.login.toLowerCase()); }
      known.delete(del[d]);
    }
  }

  if (changed) quietly(function () { lsSet(key, JSON.stringify(keep)); });
}

  /* ------------------------ push: local -> server ---------------------- */
  function isPermanent(err) { return !!(err && (err.code || err.status === 401 || err.status === 403)); }

  async function toServerRow(r, owner) {
    var folder = owner ? (owner === '__admin__' ? '_admin' : safeFolder(owner)) : '_shared';
    var data = await offload(r.data, folder, r);
    return { collection: r.collection, scope: r.scope || '', rec_id: r.rec_id, kind: r.kind, pos: r.pos, owner_login: owner, data: data };
  }

  async function syncKey(key, strOverride) {
    if (!sb || !me) return;
    if (PROFILE_KEYS[key]) return syncProfiles(PROFILE_KEYS[key]);
    var str = strOverride !== undefined ? strOverride : lsGet(key);
    var rows = [];
    if (str !== null) {
      var dec = decompose(key, str);
      rows = dec.rows;
      if (dec.str !== null && strOverride === undefined) quietly(function () { lsSet(key, dec.str); });
    }
    var prev = synced[key] || new Map(), next = new Map(), ups = [], seenIds = {};
    rows.forEach(function (r) {
      var id = rowId(r); seenIds[id] = 1;
      var sig = JSON.stringify([r.kind, r.pos, r.data]), p = prev.get(id);
      if (p && p.sig === sig) { next.set(id, p); return; }
      ups.push({ r: r, id: id, sig: sig, owner: ownerOf(r) });
    });
    var dels = [];
    prev.forEach(function (v, id) { if (!seenIds[id]) dels.push(id); });

    var retry = false;
    var payload = [];
    for (var i = 0; i < ups.length; i++) {
      try {
        var row = await toServerRow(ups[i].r, ups[i].owner);
        payload.push({ up: ups[i], row: row });
      } catch (err) {
        console.warn('[TedMas] file upload failed for', ups[i].r.collection, err);
        retry = true;
      }
    }
    var CH = 150;
    for (var c = 0; c < payload.length; c += CH) {
      var chunk = payload.slice(c, c + CH);
      var res = await sb.from('records').upsert(chunk.map(function (x) { return x.row; }), { onConflict: 'collection,scope,rec_id' });
      if (!res.error) { chunk.forEach(okRow); continue; }
      for (var j = 0; j < chunk.length; j++) {
        var one = await sb.from('records').upsert(chunk[j].row, { onConflict: 'collection,scope,rec_id' });
        if (!one.error) okRow(chunk[j]);
        else if (isPermanent(one.error)) {
          warnOnce('rls' + chunk[j].up.id, 'Server rejected write to ' + chunk[j].row.collection + ' (' + one.error.message + ')');
          next.set(chunk[j].up.id, { sig: chunk[j].up.sig, ssig: '' });
        } else retry = true;
      }
    }
    function okRow(x) {
      next.set(x.up.id, { sig: x.up.sig, ssig: JSON.stringify([x.row.kind, x.row.pos, x.row.data]) });
    }
    var groups = {};
    dels.forEach(function (id) {
      var parts = id.split('\u0001'), g = parts[0] + '\u0001' + parts[1];
      (groups[g] = groups[g] || { collection: parts[0], scope: parts[1], ids: [], all: [] });
      groups[g].ids.push(parts[2]); groups[g].all.push(id);
    });
    var gk = Object.keys(groups);
    for (var g = 0; g < gk.length; g++) {
      var grp = groups[gk[g]];
      for (var d = 0; d < grp.ids.length; d += 100) {
        var dres = await sb.from('records').delete().eq('collection', grp.collection).eq('scope', grp.scope).in('rec_id', grp.ids.slice(d, d + 100));
        if (dres.error && !isPermanent(dres.error)) { retry = true; grp.all.slice(d, d + 100).forEach(function (id) { next.set(id, prev.get(id)); }); }
        else if (dres.error) warnOnce('del' + gk[g], 'Server rejected delete in ' + grp.collection, dres.error.message);
      }
    }
    synced[key] = next;
    if (retry) schedule(key, 8000);
  }

  function schedule(key, delay) {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(function () {
      delete timers[key];
      chain = chain.then(function () { return syncKey(key); }).catch(function (e) { console.error('[TedMas] sync error', key, e); });
    }, delay == null ? 500 : delay);
  }

  /* ------------------------------ realtime ------------------------------ */
  function notifyKey(key) {
    try {
      var v = lsGet(key);
      window.dispatchEvent(new StorageEvent('storage', { key: key, newValue: v, storageArea: window.localStorage }));
      window.dispatchEvent(new CustomEvent('tedmas:remote-update', { detail: { key: key } }));
    } catch (_) { }
  }

  function scheduleRebuild(key) {
    clearTimeout(rebuildTimers[key]);
    rebuildTimers[key] = setTimeout(async function () {
      if (timers[key]) return scheduleRebuild(key);
      try {
        var rows = Array.from((serverRows[key] || new Map()).values());
        await signRows(rows);
        applyKey(key); notifyKey(key);
      } catch (e) { console.warn('[TedMas] rebuild failed', key, e); }
    }, 250);
  }

  function onRecordEvent(p) {
    var row = p.eventType === 'DELETE' ? p.old : p.new;
    if (!row || !row.collection) return;
    var key = keyFor(row.collection, row.scope || '');
    if (!isSyncKey(key)) return;
    var id = rowId(row), srv = serverRows[key] = serverRows[key] || new Map();
    if (p.eventType === 'DELETE') {
      srv.delete(id);
      if (!(synced[key] && synced[key].has(id))) return;
    } else {
      var mine = synced[key] && synced[key].get(id);
      srv.set(id, row);
      if (mine && mine.ssig === JSON.stringify([row.kind, row.pos, row.data])) return;
    }
    scheduleRebuild(key);
  }

  var profTimer = null;
  function onProfileEvent() {
    clearTimeout(profTimer);
    profTimer = setTimeout(async function () {
      try { await refreshProfiles(); syncProfilesToLocalLists(); notifyKey('les_teachers'); notifyKey('les_admins'); } catch (_) { }
    }, 400);
  }

  function startRealtime() {
    stopRealtime();
    channel = sb.channel('tedmas-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, onRecordEvent)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, onProfileEvent)
      .subscribe();
  }
  function stopRealtime() { if (channel) { try { sb.removeChannel(channel); } catch (_) { } channel = null; } }

  /* --------------------------- storage hooks --------------------------- */
  function installStorageHooks() {
    protoRef.setItem = function (k, v) {
      var res = origSet.apply(this, arguments);
      if (this === window.localStorage && !suppress && me && isSyncKey(k)) schedule(k);
      return res;
    };
    protoRef.removeItem = function (k) {
      var res = origRemove.apply(this, arguments);
      if (this === window.localStorage && !suppress && me && isSyncKey(k)) schedule(k);
      return res;
    };
  }

  function backupAndWipe() {
    var snap = {}, n = 0;
    lsKeys().forEach(function (k) { if (k && k.indexOf('les_') === 0) { snap[k] = lsGet(k); n++; } });
    if (n && lsGet('tedmas_local_backup') === null) {
      try { lsSet('tedmas_local_backup', JSON.stringify({ at: new Date().toISOString(), data: snap })); }
      catch (e) { console.warn('[TedMas] could not back up old local data (storage full?)', e); }
    }
    lsKeys().forEach(function (k) { if (k && k.indexOf('les_') === 0) lsDel(k); });
    ['currentUser', 'activeUser'].forEach(lsDel);
  }

  /* --------------------------- auth & OTP --------------------------- */
  async function createTeacherAccount(payload) {
    const loginId = String(
      (payload && (payload.login_id || payload.employee_id || payload.id || payload.email)) || ''
    ).trim();

    if (!loginId) {
      throw new Error('login_id is required');
    }

    const normalizedPayload = Object.assign({}, payload, {
      login_id: loginId,
      employee_id: payload.employee_id || loginId,
      id: payload.id || loginId
    });

    const actionsToTry = ['create_teacher', 'createTeacher', 'create_user', 'create-user'];
    let lastError = 'Secure account creation is unavailable. Please try again later.';

    for (let i = 0; i < actionsToTry.length; i++) {
      const actionName = actionsToTry[i];
      const res = await callAdmin(actionName, normalizedPayload);

      if (res && !res.error) {
        if (typeof refreshProfiles === 'function') {
          await refreshProfiles();
          syncProfilesToLocalLists();
        } else if (typeof refresh === 'function') {
          await refresh();
        }
        return res.data || res;
      }

      const errMsg = String((res && res.error) || '').trim();
      if (errMsg) {
        lastError = errMsg;
        const lower = errMsg.toLowerCase();
        const isUnknownAction =
          lower.includes('unknown action') ||
          lower.includes('invalid action') ||
          lower.includes('unsupported action') ||
          lower.includes('action is required');
        if (!isUnknownAction) {
          throw new Error(errMsg);
        }
      }
    }

    throw new Error(lastError);
  }

  function getClient() {
    if (!sb) {
      if (!window.supabase || !window.supabase.createClient) throw new Error('supabase-js did not load');
      sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false }
      });
    }
    window.sb = sb;
    window.supabaseClient = sb;
    return sb;
  }

  async function loadMyProfile(fallbackIdentifier) {
    getClient();
    var u = await sb.auth.getUser();
    var authUser = u && u.data && u.data.user;
    if ((u && u.error) || !authUser) throw new Error('No session');

    var res = await sb
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (res.error) throw res.error;
    if (res.data) {
      return Object.assign({}, res.data, {
        authUserId: authUser.id,
        authEmail: authUser.email || ''
      });
    }

    var rawLogin =
      (authUser.user_metadata && (authUser.user_metadata.login_id || authUser.user_metadata.employee_id)) ||
      fallbackIdentifier ||
      (authUser.email ? authUser.email.split('@')[0] : authUser.id);

    var normalizedLoginId = String(rawLogin).trim().toUpperCase();
    var fallbackFullname =
      (authUser.user_metadata && (authUser.user_metadata.fullname || authUser.user_metadata.full_name)) ||
      normalizedLoginId;

    var ins = await sb
      .from('profiles')
      .insert({
        id: authUser.id,
        login_id: normalizedLoginId,
        role: 'teacher',
        fullname: fallbackFullname,
        status: 'Active',
        two_factor_enabled: false,
        data: {
          employee_id: normalizedLoginId,
          email: authUser.email || ''
        }
      })
      .select('*')
      .maybeSingle();

    if (!ins.error && ins.data) {
      return Object.assign({}, ins.data, {
        authUserId: authUser.id,
        authEmail: authUser.email || ''
      });
    }

    return {
      id: authUser.id,
      authUserId: authUser.id,
      authEmail: authUser.email || '',
      login_id: normalizedLoginId,
      role: 'teacher',
      fullname: fallbackFullname,
      status: 'Active',
      two_factor_enabled: false,
      data: {
        employee_id: normalizedLoginId,
        email: authUser.email || ''
      }
    };
  }

  async function signIn(identifier, password) {
    getClient();
    var r = await sb.rpc('resolve_login', { identifier: identifier });
    var loginId = (r && r.data) || identifier;
    var res = await sb.auth.signInWithPassword({ email: toEmail(loginId), password: password });
    if (res.error) throw new Error('Invalid ID or password.');
    me = await loadMyProfile(loginId);
    return me;
  }

  async function signOut() {
    stopRealtime();
    try { if (sb) await sb.auth.signOut(); } catch (_) { }
    me = null;
  }

  function stripPasswordsEverywhere() {
    quietly(function () {
      ['les_admins', 'les_teachers'].forEach(function (k) {
        try {
          var l = JSON.parse(lsGet(k) || '[]');
          if (Array.isArray(l)) { l.forEach(function (e) { if (isPlain(e)) delete e.password; }); lsSet(k, JSON.stringify(l)); }
        } catch (_) { }
      });
      ['les_current_user', 'currentUser', 'activeUser'].forEach(function (k) {
        try { var u = JSON.parse(lsGet(k) || 'null'); if (isPlain(u) && 'password' in u) { delete u.password; lsSet(k, JSON.stringify(u)); } } catch (_) { }
      });
    });
    try { if (typeof admins !== 'undefined' && Array.isArray(admins)) admins = admins.map(function (a) { var c = Object.assign({}, a); delete c.password; return c; }); } catch (_) { }
    try { if (typeof currentUser !== 'undefined' && currentUser && 'password' in currentUser) { var cu = Object.assign({}, currentUser); delete cu.password; currentUser = cu; window.currentUser = cu; } } catch (_) { }
    try { if (window.activeUser && 'password' in window.activeUser) { var au = Object.assign({}, window.activeUser); delete au.password; window.activeUser = au; } } catch (_) { }
  }

  function resolveTeacherOtpContext(prof, resolvedLoginId, rawIdIn) {
    var profData = (prof && typeof prof.data === 'object' && prof.data) || {};
    var savedOtpEmail = '';

    var idCandidates = [
      resolvedLoginId,
      prof && prof.id,
      prof && prof.employee_id,
      profData.employee_id,
      profData.depedId,
      rawIdIn
    ]
      .filter(Boolean)
      .map(function (v) { return String(v).trim(); });

    try {
      for (var i = 0; i < idCandidates.length; i++) {
        var fromLs = localStorage.getItem('les_teacher_otp_email_' + idCandidates[i]);
        if (fromLs && fromLs.trim()) {
          savedOtpEmail = fromLs.trim().toLowerCase();
          break;
        }
      }
    } catch (_) { }

    var localTeacherObj = {};
    try {
      var rawList = JSON.parse(lsGet('les_teachers') || '[]');
      if (Array.isArray(rawList)) {
        var found = rawList.find(function (item) {
          var itemIds = [item && item.id, item && item.employee_id, item && item.depedId, item && item.login_id]
            .filter(Boolean)
            .map(function (v) { return String(v).trim().toLowerCase(); });
          return idCandidates.some(function (cid) { return itemIds.includes(cid.toLowerCase()); });
        });
        if (found) localTeacherObj = found;
      }
    } catch (_) { }

    var localProfileObj = {};
    try {
      for (var j = 0; j < idCandidates.length; j++) {
        var rawProf = localStorage.getItem('les_teacher_profile_' + idCandidates[j]);
        if (rawProf) {
          var parsedProf = JSON.parse(rawProf);
          if (parsedProf && typeof parsedProf === 'object') {
            localProfileObj = parsedProf;
            break;
          }
        }
      }
    } catch (_) { }

    var authEmail = String((prof && prof.authEmail) || '').trim().toLowerCase();
    var nonSyntheticAuthEmail = authEmail && !authEmail.endsWith('@' + DOMAIN) ? authEmail : '';

    var rawEmail = String(
      savedOtpEmail ||
      (prof && prof.email) ||
      profData.otpEmail ||
      profData.otp_email ||
      profData.email ||
      localProfileObj.otpEmail ||
      localProfileObj.otp_email ||
      localProfileObj.email ||
      localTeacherObj.otpEmail ||
      localTeacherObj.otp_email ||
      localTeacherObj.email ||
      nonSyntheticAuthEmail ||
      ''
    ).trim().toLowerCase();

    var email = isValidEmail(rawEmail) ? rawEmail : '';

    var twoFactorEnabled = Boolean(
      readTwoFactorFlag(prof) ||
      readTwoFactorFlag(profData) ||
      readTwoFactorFlag(localProfileObj) ||
      readTwoFactorFlag(localTeacherObj)
    );

    return {
      email: email,
      twoFactorEnabled: twoFactorEnabled,
      profData: profData
    };
  }

  async function dispatchOtpToGmail(targetEmail, code, userObj) {
    var payload = {
      email: targetEmail,
      code: String(code),
      login_id: (userObj && (userObj.login_id || userObj.id)) || '',
      fullname: (userObj && (userObj.fullname || userObj.name)) || ''
    };

    var endpoint = CFG.otpEndpoint || window.TEDMAS_OTP_ENDPOINT || '';
    if (endpoint) {
      var resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!resp.ok) {
        var errText = '';
        try { errText = await resp.text(); } catch (_) { }
        throw new Error(errText || ('OTP endpoint failed with status ' + resp.status));
      }
      return true;
    }

    getClient();
    if (sb && sb.functions && typeof sb.functions.invoke === 'function') {
      var fnRes = await sb.functions.invoke('send-otp', { body: payload });
      if (fnRes.error) {
        var msg = fnRes.error.message || 'Could not invoke send-otp Edge Function.';
        try {
          if (fnRes.error.context && typeof fnRes.error.context.json === 'function') {
            var bodyErr = await fnRes.error.context.json();
            if (bodyErr && bodyErr.error) msg = bodyErr.error;
          }
        } catch (_) { }
        throw new Error(msg);
      }
      return true;
    }

    throw new Error('No OTP mail dispatcher configured (set send-otp Edge Function or otpEndpoint).');
  }

  function openOtpModal(targetEmail, expectedCode, userObj) {
    return new Promise(function (resolve) {
      var existing = document.getElementById('tedmas-gmail-otp-modal');
      if (existing) existing.remove();

      var currentExpectedCode = String(expectedCode);

      var overlay = document.createElement('div');
      overlay.id = 'tedmas-gmail-otp-modal';
      overlay.style.cssText =
        'position:fixed;inset:0;background:rgba(15,23,42,0.68);display:flex;align-items:center;justify-content:center;z-index:2147483647;padding:16px;';

      overlay.innerHTML =
        '<div style="background:#ffffff;color:#0f172a;max-width:420px;width:100%;border-radius:14px;padding:24px;box-shadow:0 24px 60px rgba(15,23,42,0.35);font-family:system-ui,-apple-system,sans-serif;">' +
          '<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#2563eb;margin-bottom:6px;">Two-Factor Authentication</div>' +
          '<h3 style="margin:0 0 8px;font-size:20px;font-weight:700;color:#0f172a;">Gmail 8-Digit OTP Verification</h3>' +
          '<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#475569;">We sent an 8-digit verification code to <strong>' +
            escapeHtml(targetEmail) +
          '</strong>. Enter the code below to complete sign in.</p>' +
          '<input id="tedmas-otp-code-input" type="text" inputmode="numeric" maxlength="8" autocomplete="one-time-code" placeholder="00000000" ' +
            'style="width:100%;box-sizing:border-box;padding:12px 14px;font-size:20px;font-weight:700;letter-spacing:6px;text-align:center;border:1.5px solid #cbd5e1;border-radius:10px;color:#0f172a;background:#f8fafc;outline:none;" />' +
          '<div id="tedmas-otp-status-msg" style="min-height:20px;margin:10px 0 14px;font-size:12px;color:#dc2626;"></div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
            '<button id="tedmas-otp-resend-btn" type="button" style="padding:9px 12px;border-radius:8px;border:1px solid #cbd5e1;background:#ffffff;color:#0f172a;font-size:12px;font-weight:600;cursor:pointer;">Resend Code</button>' +
            '<div style="display:flex;gap:8px;">' +
              '<button id="tedmas-otp-cancel-btn" type="button" style="padding:9px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#f1f5f9;color:#334155;font-size:13px;font-weight:600;cursor:pointer;">Cancel</button>' +
              '<button id="tedmas-otp-confirm-btn" type="button" style="padding:9px 16px;border-radius:8px;border:none;background:#0f172a;color:#ffffff;font-size:13px;font-weight:600;cursor:pointer;">Verify & Continue</button>' +
            '</div>' +
          '</div>' +
        '</div>';

      document.body.appendChild(overlay);

      var input = document.getElementById('tedmas-otp-code-input');
      var statusEl = document.getElementById('tedmas-otp-status-msg');
      var resendBtn = document.getElementById('tedmas-otp-resend-btn');
      var cancelBtn = document.getElementById('tedmas-otp-cancel-btn');
      var confirmBtn = document.getElementById('tedmas-otp-confirm-btn');

      function finish(res) {
        if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
        resolve(res);
      }

      cancelBtn.addEventListener('click', function () {
        finish({ verified: false, error: '2FA verification was cancelled.' });
      });

      resendBtn.addEventListener('click', async function () {
        resendBtn.disabled = true;
        statusEl.style.color = '#475569';
        statusEl.textContent = 'Sending new 8-digit code to Gmail...';
        try {
          var nextCode = String(Math.floor(10000000 + Math.random() * 90000000));
          await dispatchOtpToGmail(targetEmail, nextCode, userObj);
          currentExpectedCode = nextCode;
          statusEl.style.color = '#15803d';
          statusEl.textContent = 'A new 8-digit OTP was sent to ' + targetEmail + '.';
        } catch (err) {
          statusEl.style.color = '#dc2626';
          statusEl.textContent = (err && err.message) || 'Failed to resend OTP.';
        } finally {
          resendBtn.disabled = false;
        }
      });

      confirmBtn.addEventListener('click', function () {
        var val = String((input && input.value) || '').replace(/\D/g, '').trim();
        if (val.length !== 8) {
          statusEl.style.color = '#dc2626';
          statusEl.textContent = 'Please enter all 8 digits of the OTP.';
          return;
        }
        if (val !== currentExpectedCode) {
          statusEl.style.color = '#dc2626';
          statusEl.textContent = 'Incorrect OTP code. Please check your Gmail and try again.';
          return;
        }
        finish({ verified: true, email: targetEmail });
      });

      if (input) {
        input.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            confirmBtn.click();
          } else if (ev.key === 'Escape') {
            ev.preventDefault();
            cancelBtn.click();
          }
        });
        setTimeout(function () { input.focus(); }, 40);
      }
    });
  }

  async function persistVerifiedTwoFactor(userObj, verifiedEmail) {
    var uid = (userObj && (userObj.authUserId || userObj.id)) || (me && me.id);
    if (!uid || !sb) return;
    var mergedData = Object.assign(
      {},
      (userObj && typeof userObj.data === 'object' && userObj.data) || {},
      {
        email: verifiedEmail,
        otpEmail: verifiedEmail,
        otp_email: verifiedEmail,
        two_factor_enabled: true,
        twoFactorEnabled: true
      }
    );
    try {
      await sb.from('profiles').update({
        email: verifiedEmail,
        two_factor_enabled: true,
        data: mergedData
      }).eq('id', uid);
    } catch (_) { }
  }

  if (typeof window.enforceTeacherLoginOtp !== 'function') {
    window.enforceTeacherLoginOtp = async function (userObj, opts) {
      var targetEmail = String(
        (userObj && (userObj.otpEmail || userObj.otp_email || userObj.email)) || ''
      ).trim().toLowerCase();

      if (!isValidEmail(targetEmail)) {
        return { verified: false, error: 'No valid Gmail address is registered for this account.' };
      }

      var code = String(Math.floor(10000000 + Math.random() * 90000000));
      try {
        await dispatchOtpToGmail(targetEmail, code, userObj);
      } catch (err) {
        var msg = (err && err.message) || 'Failed to send 8-digit OTP to Gmail.';
        if (opts && opts.required) {
          return { verified: false, error: msg };
        }
        return { verified: false, error: msg };
      }

      var result = await openOtpModal(targetEmail, code, userObj);
      if (result && result.verified) {
        await persistVerifiedTwoFactor(userObj, targetEmail);
      }
      return result;
    };
  }

  function installOverrides() {
    var origLogin = window.handleAuthSubmit;
    if (typeof window.teachers === 'undefined') window.teachers = [];

    window.handleAuthSubmit = async function (e) {
      if (e && e.preventDefault) e.preventDefault();
      var idEl = document.getElementById('auth-id');
      var pwEl = document.getElementById('auth-password');
      var roleEl = document.getElementById('login-role');
      var idIn = ((idEl && idEl.value) || '').trim();
      var pw = ((pwEl && pwEl.value) || '').trim();
      var rawWantRole = roleEl ? String(roleEl.value || '').trim().toLowerCase() : 'admin';
      var wantRole = rawWantRole.includes('teacher') ? 'teacher' : 'admin';
      var btn = document.getElementById('auth-submit-btn');
      var label = btn ? btn.innerText : '';

      if (!idIn || !pw) {
        alert('Please enter your ID and password.');
        return;
      }
      if (btn) {
        btn.disabled = true;
        btn.innerText = 'Signing in...';
      }

      try {
        var prof = await signIn(idIn, pw);
        var actualRole = String((prof && prof.role) || '').trim().toLowerCase();

        if (actualRole !== wantRole) {
          await signOut();
          alert(
            'This account is a ' +
              (actualRole === 'admin' ? 'Administrator' : 'Faculty Teacher') +
              ' account. Please change "Portal Role" and try again.'
          );
          return;
        }

        if (String((prof && prof.status) || 'Active').trim().toLowerCase() !== 'active') {
          await signOut();
          alert('This account is inactive. Please contact the administrator.');
          return;
        }

        var resolvedLoginId = (prof && prof.login_id) || idIn.toUpperCase();
        var otpCtx = resolveTeacherOtpContext(prof, resolvedLoginId, idIn);
        var resolvedFullname =
          (prof && prof.fullname) ||
          otpCtx.profData.fullname ||
          otpCtx.profData.name ||
          resolvedLoginId;

        var preLoginUser = Object.assign({}, otpCtx.profData, prof || {}, {
          id: resolvedLoginId,
          employee_id: resolvedLoginId,
          login_id: resolvedLoginId,
          depedId: otpCtx.profData.depedId || resolvedLoginId,
          authUserId: (prof && (prof.authUserId || prof.id)) || null,
          fullname: resolvedFullname,
          name: resolvedFullname,
          role: actualRole,
          status: (prof && prof.status) || 'Active',
          email: otpCtx.email || (prof && prof.email) || '',
          otpEmail: otpCtx.email,
          otp_email: otpCtx.email,
          two_factor_enabled: otpCtx.twoFactorEnabled,
          twoFactorEnabled: otpCtx.twoFactorEnabled,
          gmailOtpEnabled: otpCtx.twoFactorEnabled
        });

        try {
          if (typeof currentUser !== 'undefined') currentUser = preLoginUser;
          window.currentUser = preLoginUser;
          window.activeUser = preLoginUser;
          lsSet('les_current_user', JSON.stringify(preLoginUser));
        } catch (_) { }

        if (otpCtx.email && typeof setRegisteredTeacherOtpEmail === 'function') {
          try { setRegisteredTeacherOtpEmail(preLoginUser, otpCtx.email); } catch (_) { }
        }

        if (otpCtx.twoFactorEnabled && typeof enforceTeacherLoginOtp === 'function') {
          if (!otpCtx.email) {
            await signOut();
            try {
              if (typeof currentUser !== 'undefined') currentUser = null;
              window.currentUser = null;
              window.activeUser = null;
              lsDel('les_current_user');
            } catch (_) { }
            alert('2FA is enabled on this account, but no Gmail address is configured.');
            return;
          }

          var otpResult = await enforceTeacherLoginOtp(preLoginUser, { required: true });
          if (!otpResult || !otpResult.verified) {
            await signOut();
            try {
              if (typeof currentUser !== 'undefined') currentUser = null;
              window.currentUser = null;
              window.activeUser = null;
              lsDel('les_current_user');
            } catch (_) { }
            alert((otpResult && otpResult.error) || '8-digit Gmail OTP verification is required to sign in.');
            return;
          }
        }

        await hydrateAll();

        if (idEl) idEl.value = resolvedLoginId;

        quietly(function () {
          var key = actualRole === 'admin' ? 'les_admins' : 'les_teachers';
          var l = JSON.parse(lsGet(key) || '[]');
          var matched = false;

          if (Array.isArray(l)) {
            l.forEach(function (x) {
              var candidates = [x && x.id, x && x.employee_id, x && x.login_id]
                .filter(Boolean)
                .map(function (v) { return String(v).trim().toLowerCase(); });

              if (candidates.includes(String(resolvedLoginId).trim().toLowerCase())) {
                x.password = pw;
                if (!x.fullname && prof && prof.fullname) x.fullname = prof.fullname;
                if (!x.status && prof && prof.status) x.status = prof.status;
                matched = true;
              }
            });

            if (!matched) {
              var extra = (prof && typeof prof.data === 'object' && prof.data) || {};
              l.push(Object.assign({}, extra, {
                id: resolvedLoginId,
                employee_id: resolvedLoginId,
                login_id: resolvedLoginId,
                fullname: (prof && prof.fullname) || extra.fullname || resolvedLoginId,
                position: extra.position || 'Teacher I',
                status: (prof && prof.status) || 'Active',
                password: pw
              }));
            }

            lsSet(key, JSON.stringify(l));
            if (actualRole === 'admin') {
              try { admins = l; } catch (_) { }
              window.admins = l;
            } else {
              try { teachers = l; } catch (_) { }
              window.teachers = l;
            }
          }
        });

        try {
          if (typeof origLogin === 'function') {
            origLogin({ preventDefault: function () {} });
          }
        } catch (loginErr) {
          console.warn('[TedMas] render error during login (ignored):', loginErr);
        }

        if (typeof stripPasswordsEverywhere === 'function') {
          stripPasswordsEverywhere();
        }

        var lv = document.getElementById('login-view');
        if (lv && !lv.classList.contains('hidden')) {
          await signOut();
          alert('Portal access granted. You may now proceed.');
          return;
        }

        if (typeof startRealtime === 'function') {
          startRealtime();
        }
        if (pwEl) pwEl.value = '';
      } catch (err) {
        console.error('[TedMas] login failed', err);
        var msg = err && err.message ? err.message : 'Login failed.';
        if (msg.includes('Cannot coerce the result to a single JSON object')) {
          msg = 'Teacher profile record was not found or returned multiple rows. Please check the profiles table.';
        }
        alert(msg);
        await signOut();
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerText = label || 'Sign In';
        }
      }
    };

    window.updatePassword = async function () {
      var isAdminView = !!(me && me.role === 'admin');
      var q = function (a, b) { return document.getElementById(a) || (b ? document.querySelector(b) : null); };
      var cur = isAdminView ? q('admin-current-password', '#view-ad-settings input[placeholder="Enter your Password"]') : q('current-password');
      var nw = isAdminView ? q('admin-new-password', '#view-ad-settings input[placeholder="At least 8 characters"]') : q('new-password');
      var cf = isAdminView ? q('admin-confirm-password', '#view-ad-settings input[placeholder="Re-enter new password"]') : q('confirm-password');
      var curV = cur ? cur.value.trim() : '', nwV = nw ? nw.value.trim() : '', cfV = cf ? cf.value.trim() : '';
      if (!curV || !nwV || !cfV) { alert('Please fill out Current Password, New Password, and Confirm New Password.'); return; }
      if (nwV.length < 8) { alert('New password must be at least 8 characters long.'); return; }
      if (nwV !== cfV) { alert('New password and confirmation do not match.'); return; }
      if (!me) { alert('Please sign in again.'); return; }
      var chk = await sb.auth.signInWithPassword({ email: toEmail(me.login_id), password: curV });
      if (chk.error) { alert('Current password is incorrect.'); return; }
      var upd = await sb.auth.updateUser({ password: nwV });
      if (upd.error) { alert('Could not update password: ' + upd.error.message); return; }
      [cur, nw, cf].forEach(function (el) { if (el) el.value = ''; });
      alert('Password updated successfully!');
    };
  }

  /* --------------------------- public API --------------------------- */
  window.TedMasBackend = {
    configured: CONFIGURED,
    config: CFG,
    getClient: getClient,
    toEmail: toEmail,
    signIn: signIn,
    signOut: signOut,
    callAdmin: callAdmin,
    createTeacherAccount: createTeacherAccount,
    me: function () { return me; },
    refreshProfiles: refreshProfiles,
    refresh: async function () { await hydrateAll(); Object.keys(serverRows).forEach(notifyKey); },
    pushKey: async function (key, str) { synced[key] = new Map(); await syncKey(key, str); },
    flush: function () { return chain; },
    _test: {
      decompose: decompose, compose: compose, splitKey: splitKey, keyFor: keyFor, ownerOf: ownerOf,
      setMe: function (m) { me = m; }, setKnown: function (arr) { knownIds = new Map(arr.map(function (x) { return [x.toLowerCase(), x]; })); }
    }
  };

  /* ------------------------------- boot ------------------------------- */
  if (!AUTOBOOT || !hasLS || !protoRef) return;
  if (!CONFIGURED) {
    console.warn('[TedMas] supabase-config.js is not filled in yet - running in OFFLINE/localStorage mode.');
    return;
  }
  try { getClient(); } catch (e) { console.error('[TedMas]', e); return; }
  backupAndWipe();
  installStorageHooks();
  document.addEventListener('DOMContentLoaded', installOverrides);
})();
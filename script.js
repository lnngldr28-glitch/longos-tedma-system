// Shared state and LocalStorage initialization
let admins = JSON.parse(localStorage.getItem('les_admins')) || [];
let teachers = JSON.parse(localStorage.getItem('les_teachers')) || [];
let memos = JSON.parse(localStorage.getItem('les_memos')) || [];
let dtrLogs = JSON.parse(localStorage.getItem('les_dtr_logs')) || [];

function getSupabaseClientInstance() {
  if (window.supabaseClient && window.supabaseClient.auth) return window.supabaseClient;
  if (window.sb && window.sb.auth) return window.sb;
  if (typeof supabaseClient !== 'undefined' && supabaseClient && supabaseClient.auth) return supabaseClient;
  if (window.supabase && window.supabase.auth) return window.supabase;
  return null;
}

function syncTeachersStorage(updatedList) {
  teachers = updatedList;
  localStorage.setItem('les_teachers', JSON.stringify(updatedList));
  if (typeof updateAdminDashboardStats === 'function') {
    updateAdminDashboardStats();
  }
}

let currentRole = 'admin';
let currentAuthMode = 'login'; // 'login' or 'register'
let currentUser = null;
let activeAdminChatTeacherId = null;
let currentActiveTeacherId = null;

function updateTeacherHeaderProfile() {
  let headerUser = currentUser;
  if (!headerUser) {
    try {
      headerUser = JSON.parse(localStorage.getItem('les_current_user')) || {};
    } catch (error) {
      headerUser = {};
    }
  }

  const fullName = headerUser.name || headerUser.fullName || headerUser.fullname || 'Teacher User';
  const nameElement = document.getElementById('teacher-header-name');
  const initialsElement = document.getElementById('teacher-header-initials');

  if (nameElement) nameElement.textContent = fullName;
  if (initialsElement) {
    const nameParts = fullName.trim().split(/\s+/).filter(Boolean);
    let initials = 'TC';
    if (nameParts.length >= 2) {
      initials = (nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase();
    } else if (nameParts.length === 1) {
      initials = nameParts[0].substring(0, 2).toUpperCase();
    }
    initialsElement.textContent = initials;
  }
}

window.addEventListener('DOMContentLoaded', updateTeacherHeaderProfile);

// Check initial setup state on page load
document.addEventListener('DOMContentLoaded', () => {
  checkInitialSetupState();
  if (typeof renderRealtimeCalendar === 'function') renderRealtimeCalendar();
  if (typeof loadTeacherPreferences === 'function') loadTeacherPreferences();
});

function checkInitialSetupState() {
  if (admins.length === 0) {
    setAuthMode('register');
  } else {
    setAuthMode('login');
  }
}

function setAuthMode(mode) {
  currentAuthMode = mode;
  const tabLogin = document.getElementById('tab-login');
  const tabRegister = document.getElementById('tab-register');
  const fieldFullname = document.getElementById('field-fullname');
  const roleSelectorContainer = document.getElementById('role-selector-container');
  const submitBtn = document.getElementById('auth-submit-btn');
  const loginIdInput = document.getElementById('auth-id');
  const loginIdLabel = document.getElementById('login-id-label');

  if (mode === 'register') {
    if (tabRegister) tabRegister.className = "py-2 text-xs font-bold rounded-md transition bg-brand-orange text-white shadow";
    if (tabLogin) tabLogin.className = "py-2 text-xs font-bold rounded-md transition text-gray-600 hover:text-slate-900";
    if (fieldFullname) fieldFullname.classList.remove('hidden');
    if (roleSelectorContainer) roleSelectorContainer.classList.add('hidden');
    if (loginIdLabel) loginIdLabel.innerText = "Create Admin ID / Username";
    if (loginIdInput) loginIdInput.value = "";
    if (submitBtn) submitBtn.innerText = "Register Administrator Account";
  } else {
    if (tabLogin) tabLogin.className = "py-2 text-xs font-bold rounded-md transition bg-brand-orange text-white shadow";
    if (tabRegister) tabRegister.className = "py-2 text-xs font-bold rounded-md transition text-gray-600 hover:text-slate-900";
    if (fieldFullname) fieldFullname.classList.add('hidden');
    if (roleSelectorContainer) roleSelectorContainer.classList.remove('hidden');
    if (submitBtn) submitBtn.innerText = "Sign In";
    onLoginRoleChange();
  }
}

function onLoginRoleChange() {
  const roleSelector = document.getElementById('login-role') || document.getElementById('portal-role');
  const loginIdLabel = document.getElementById('login-id-label');
  const loginIdInput = document.getElementById('auth-id');
  if (!roleSelector) return;

  const rawVal = String(roleSelector.value || '').trim().toLowerCase();
  const role = rawVal.includes('teacher') ? 'teacher' : 'admin';
  currentRole = role;
  if (loginIdLabel) {
    loginIdLabel.innerText = role === 'admin' ? "Admin ID / Username" : "Teacher Employee ID";
  }
  if (loginIdInput) {
    loginIdInput.value = "";
  }
}

function handleAuthSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const idInput = document.getElementById('auth-id')?.value.trim() || '';
  const passInput = document.getElementById('auth-password')?.value.trim() || '';
  const roleSelector = document.getElementById('login-role');
  const rawRole = roleSelector ? String(roleSelector.value || '').trim().toLowerCase() : String(currentRole || 'admin').toLowerCase();
  const selectedRole = rawRole.includes('teacher') ? 'teacher' : 'admin';

  const runRenderSafely = (fnName) => {
    const fn = window[fnName] ?? (typeof globalThis[fnName] === 'function' ? globalThis[fnName] : null);
    if (typeof fn !== 'function') return;
    try {
      fn();
    } catch (err) {
      console.error(`Error in ${fnName}:`, err);
    }
  };

  if (currentAuthMode === 'register') {
    const fullnameInput = document.getElementById('setup-fullname')?.value.trim() || '';
    if (!fullnameInput || !idInput || !passInput) {
      alert('Please fill out all registration fields.');
      return;
    }

    const newAdmin = { id: idInput, fullname: fullnameInput, password: passInput };
    admins.push(newAdmin);
    localStorage.setItem('les_admins', JSON.stringify(admins));

    alert('Administrator account created successfully! You may now sign in.');
    document.getElementById('auth-form')?.reset();
    setAuthMode('login');
    return;
  }

  resetPortalState();

  if (selectedRole === 'admin') {
    const matchedAdmin = admins.find(a => a.id === idInput && a.password === passInput);
    if (matchedAdmin) {
      currentRole = 'admin';
      currentUser = { ...matchedAdmin, role: 'admin' };

      const adminWrapper = document.getElementById('admin-portal-wrapper');
      if (adminWrapper) {
        adminWrapper.classList.remove('hidden');
        adminWrapper.style.display = 'block';
      }

      document.getElementById('login-view')?.classList.add('hidden');
      document.getElementById('app-container')?.classList.remove('hidden');
      document.getElementById('sidebar-admin')?.classList.remove('hidden', '-translate-x-full');

      runRenderSafely('renderAdminTeacherTable');
      runRenderSafely('renderAdminMemos');
      runRenderSafely('initAdminChat');
      if (typeof switchAdminTab === 'function') switchAdminTab('ad-dashboard');
    } else {
      alert('Invalid Admin credentials. Please check your ID or complete Admin Setup.');
    }
    return;
  }

  let latestTeachers = [];
  try {
    latestTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
  } catch (err) {
    console.error('Failed to read les_teachers:', err);
  }

  const matchedTeacher = (Array.isArray(latestTeachers) ? latestTeachers : []).find(t =>
    [t.id, t.employee_id, t.login_id].some(
      teacherId => String(teacherId || '').trim().toLowerCase() === idInput.toLowerCase()
    ) && String(t.password || '').trim() === passInput
  );

  if (matchedTeacher) {
    currentRole = 'teacher';
    const resolvedName = matchedTeacher.fullname || matchedTeacher.full_name || matchedTeacher.name || matchedTeacher.id;
    const normalizedTeacher = {
      ...matchedTeacher,
      role: 'teacher',
      fullname: resolvedName,
      name: resolvedName,
      position: matchedTeacher.position || 'Teacher I',
      depedId: matchedTeacher.depedId || matchedTeacher.id,
      status: matchedTeacher.status || 'Active'
    };

    currentUser = normalizedTeacher;
    window.currentUser = normalizedTeacher;
    window.activeUser = normalizedTeacher;
    window.currentLoggedTeacherId = normalizedTeacher.id;

    localStorage.setItem('les_current_user', JSON.stringify(normalizedTeacher));
    localStorage.setItem('currentUser', JSON.stringify(normalizedTeacher));
    localStorage.setItem('activeUser', JSON.stringify(normalizedTeacher));

    const teacherWrapper = document.getElementById('teacher-portal-wrapper');
    const mainEl = document.querySelector('main');
    if (teacherWrapper) {
      if (mainEl && teacherWrapper.parentElement !== mainEl) {
        mainEl.appendChild(teacherWrapper);
      }
      teacherWrapper.classList.remove('hidden');
      teacherWrapper.style.display = 'block';
    }

    runRenderSafely('updateTeacherHeaderProfile');
    document.getElementById('login-view')?.classList.add('hidden');
    document.getElementById('app-container')?.classList.remove('hidden');
    document.getElementById('sidebar-teacher')?.classList.remove('hidden', '-translate-x-full');

    runRenderSafely('renderTeacherProfile');
    runRenderSafely('renderTeacherProfileView');
    runRenderSafely('renderTeacherMemos');
    runRenderSafely('renderTeacherDashboardMemos');
    runRenderSafely('renderTeacherDashboardActivities');
    runRenderSafely('renderTeacherDashboardDeliverables');
    runRenderSafely('renderTeacherDTR');

    if (typeof switchTeacherTab === 'function') {
      switchTeacherTab('dashboard');
    }

    runRenderSafely('renderTeacherDashboardGreeting');
    setTimeout(() => runRenderSafely('renderTeacherDashboardGreeting'), 50);
  } else {
    alert('Teacher account not found or invalid password. Please contact your Admin.');
  }
}

function resetPortalState() {
  ['admin-portal-wrapper', 'teacher-portal-wrapper'].forEach(id => {
    const wrapper = document.getElementById(id);
    if (wrapper) wrapper.classList.add('hidden');
  });

  document.querySelectorAll('.admin-view, .teacher-view').forEach(view => {
    view.classList.add('hidden');
    view.style.display = '';
  });
  document.querySelectorAll('.admin-view *, .teacher-view *').forEach(element => {
    if (element.style.display) element.style.display = '';
  });

  ['sidebar-admin', 'sidebar-teacher'].forEach(id => {
    const sidebar = document.getElementById(id);
    if (sidebar) sidebar.classList.add('hidden', '-translate-x-full');
  });
  const overlay = document.getElementById('mobile-sidebar-overlay');
  if (overlay) overlay.classList.add('hidden');

  ['adminGlobalSearch', 'teacherGlobalSearch'].forEach(id => {
    const search = document.getElementById(id);
    if (search) search.value = '';
  });
}

async function handleLogout() {
  if (confirm('Are you sure you want to log out?')) {
    const sb = getSupabaseClientInstance();
    if (sb && sb.auth) {
      try {
        await sb.auth.signOut();
      } catch (err) {
        console.warn('Supabase signOut warning:', err);
      }
    }

    currentUser = null;
    window.currentLoggedTeacherId = null;
    localStorage.removeItem('les_current_user');
    resetPortalState();
    document.getElementById('app-container').classList.add('hidden');
    document.getElementById('login-view').classList.remove('hidden');
    if (document.getElementById('auth-form')) document.getElementById('auth-form').reset();
    checkInitialSetupState();
  }
}

function switchAdminTab(tabName) {
  const views = ['ad-dashboard', 'ad-teachers', 'ad-leaves', 'ad-payroll', 'ad-memos', 'ad-messages', 'ad-settings', 'ad-ipcrf', 'ad-certificates', 'requests'];
  views.forEach(v => {
    const el = document.getElementById(`view-${v}`);
    const nav = document.getElementById(`nav-${v}`);
    if (v === tabName) {
      if (el) el.classList.remove('hidden');
      if (nav) nav.className = "w-full text-left px-4 py-3 rounded-md bg-brand-orange text-white flex items-center gap-2.5 transition shadow";
      if (tabName === 'ad-dashboard' && typeof updateAdminDashboardStats === 'function') {
        updateAdminDashboardStats();
      }
      if (tabName === 'ad-leaves' && typeof renderAdminLeaveRequests === 'function') {
        renderAdminLeaveRequests();
      }
      if (tabName === 'ad-ecp' && typeof renderAdminEcpSubmissions === 'function') {
        renderAdminEcpSubmissions();
      }
      if (tabName === 'ad-certificates' && typeof window.renderAdminCertificates === 'function') {
        window.renderAdminCertificates();
      }
      if (tabName === 'ad-messages' && typeof initAdminChat === 'function') {
        initAdminChat();
      }
      if (tabName === 'ad-memos' && typeof renderAdminMemos === 'function') {
        renderAdminMemos();
      }
      if (tabName === 'requests' && typeof renderAdminRequests === 'function') {
        renderAdminRequests();
      }
    } else {
      if (el) el.classList.add('hidden');
      if (nav) nav.className = "w-full text-left px-4 py-3 rounded-md hover:bg-gray-800 transition text-gray-300 flex items-center gap-2.5";
    }
  });
}

function switchTeacherTab(tabName) {
  const views = [
    'dashboard',
    'profile',
    'attendance',
    'leave',
    'payroll',
    'ipcrf',
    'certificates',
    'memos',
    'messages',
    'settings'
  ];

  const cleanTab = String(tabName || '').trim();
  const wrapper = document.getElementById('teacher-portal-wrapper');
  const targetView = cleanTab ? document.getElementById(`view-${cleanTab}`) : null;

  if (!wrapper || !targetView || !wrapper.contains(targetView)) return;

  const safeCall = (fnName, label) => {
    const fn = window[fnName] ?? (typeof globalThis[fnName] === 'function' ? globalThis[fnName] : null);
    if (typeof fn !== 'function') return;
    try {
      fn();
    } catch (error) {
      console.error(`Unable to render ${label}:`, error);
    }
  };

  views.forEach(v => {
    const el = wrapper.querySelector(`#view-${v}`);
    const nav = wrapper.querySelector(`#nav-${v}`) || document.getElementById(`nav-${v}`);

    if (v === cleanTab) {
      if (el) {
        el.classList.remove('hidden');
        el.style.display = 'block';
      }

      if (nav) {
        nav.className =
          'w-full text-left px-4 py-3 rounded-md bg-orange-600 text-white flex items-center gap-2.5 transition shadow';
      }

      if (cleanTab === 'dashboard') {
        safeCall('renderTeacherDashboardMemos', 'teacher dashboard memos');
        safeCall('renderTeacherDashboardActivities', 'teacher dashboard activities');
        safeCall('renderTeacherDashboardDeliverables', 'teacher dashboard deliverables');
      } else if (cleanTab === 'profile') {
        safeCall('renderTeacherProfileView', 'teacher profile');
      } else if (cleanTab === 'attendance') {
        safeCall('renderTeacherAttendanceView', 'teacher attendance');
      } else if (cleanTab === 'ipcrf') {
        safeCall('renderTeacherEcpVertical', 'teacher IPCRF vertical');
      } else if (cleanTab === 'certificates') {
        safeCall('renderTeacherCertificates', 'teacher certificates');
      } else if (cleanTab === 'memos') {
        safeCall('renderTeacherMemos', 'teacher memos');
      } else if (cleanTab === 'messages') {
        safeCall('renderTeacherAdminChat', 'teacher admin chat');
      }
    } else {
      if (el) {
        el.classList.add('hidden');
        el.style.display = 'none';
      }

      if (nav) {
        nav.className =
          'w-full text-left px-4 py-3 rounded-md hover:bg-orange-600 transition text-white/90 flex items-center gap-2.5';
      }
    }
  });
}

(function () {
  const TEACHER_TABS = [
    'dashboard',
    'profile',
    'attendance',
    'leave',
    'payroll',
    'ipcrf',
    'certificates',
    'memos',
    'messages',
    'settings'
  ];

  function clearAllTeacherOrangeHighlights() {
    const sidebar = document.querySelector('#teacher-portal-wrapper aside, #teacher-portal-wrapper nav, aside, nav');
    if (!sidebar) return;
    sidebar.querySelectorAll('button, a').forEach(btn => {
      btn.classList.remove('bg-orange-600', 'bg-brand-orange', 'text-white', 'shadow', 'active');
    });
  }

  function hideAllTeacherSectionsExcept(activeTab) {
    const wrapper = document.getElementById('teacher-portal-wrapper') || document.body;

    TEACHER_TABS.forEach(v => {
      const sec = document.getElementById(`view-${v}`);
      if (!sec) return;
      if (v === activeTab) {
        sec.classList.remove('hidden');
        sec.style.display = 'block';
      } else {
        sec.classList.add('hidden');
        sec.style.display = 'none';
      }
    });

    wrapper.querySelectorAll('.teacher-view').forEach(sec => {
      if (sec.id === `view-${activeTab}`) {
        sec.classList.remove('hidden');
        sec.style.display = 'block';
      } else {
        sec.classList.add('hidden');
        sec.style.display = 'none';
      }
    });
  }

  const originalSwitchTeacherTab = window.switchTeacherTab;

  window.switchTeacherTab = function (tabName) {
    const cleanTab = String(tabName || '').trim();
    if (!cleanTab) return;

    if (typeof originalSwitchTeacherTab === 'function' && originalSwitchTeacherTab !== window.switchTeacherTab) {
      try {
        originalSwitchTeacherTab(cleanTab);
      } catch (err) {
        console.error('switchTeacherTab error:', err);
      }
    }

    clearAllTeacherOrangeHighlights();
    hideAllTeacherSectionsExcept(cleanTab);

    const activeNav = document.getElementById(`nav-${cleanTab}`);
    if (activeNav) {
      activeNav.classList.add('bg-orange-600', 'text-white', 'shadow');
    }

    if (cleanTab === 'ipcrf') {
      if (typeof window.renderTeacherEcpVertical === 'function') window.renderTeacherEcpVertical();
    } else if (cleanTab === 'certificates') {
      if (typeof window.renderTeacherCertificates === 'function') window.renderTeacherCertificates();
    } else if (cleanTab === 'memos' && typeof window.renderTeacherMemos === 'function') {
      window.renderTeacherMemos();
    } else if (cleanTab === 'messages' && typeof window.renderTeacherAdminChat === 'function') {
      window.renderTeacherAdminChat();
    }
  };
})();   
    window.switchTeacherTab = switchTeacherTab;

    // ==================== SHARED CHAT & UTILITIES ====================
    function toggleModal(modalId) {
      const modal = document.getElementById(modalId);
      if(modal) modal.classList.toggle('hidden');
    }

    function openAddTeacherModal() {
      const modal = document.getElementById('add-teacher-modal');
      if(modal) modal.classList.remove('hidden');
    }

    function closeAddTeacherModal() {
      const modal = document.getElementById('add-teacher-modal');
      if(modal) modal.classList.add('hidden');
    }

    function getCurrentTeacherChatId() {
      let sessionUser = typeof currentUser !== 'undefined' && currentUser ? currentUser : null;
      if (!sessionUser) {
        try {
          sessionUser = JSON.parse(localStorage.getItem('les_current_user') || 'null');
        } catch (err) {
          sessionUser = null;
        }
      }

      return String(
        sessionUser?.id ||
        sessionUser?.employee_id ||
        sessionUser?.depedId ||
        window.currentLoggedTeacherId ||
        ''
      ).trim();
    }

    function getCurrentTeacherChatName(teacherId) {
  let sessionUser = typeof currentUser !== 'undefined' && currentUser ? currentUser : null;
  if (!sessionUser) {
    try {
      sessionUser = JSON.parse(localStorage.getItem('les_current_user') || 'null');
    } catch (err) {
      sessionUser = null;
    }
  }

  return (
    sessionUser?.fullname ||
    sessionUser?.fullName ||
    sessionUser?.name ||
    teacherId ||
    'Teacher User'
  );
}

    function renderTeacherAdminChat() {
      const feed = document.getElementById('teacherChatFeed');
      const previewEl = document.getElementById('teacherChatPreviewText');
      const teacherId = getCurrentTeacherChatId();

      let chats = {};
      try {
        chats = JSON.parse(localStorage.getItem('les_chats') || '{}') || {};
      } catch (err) {
        chats = {};
      }

      const thread = teacherId && chats[teacherId] ? chats[teacherId] : null;
      const messages = Array.isArray(thread?.messages) ? thread.messages : [];

      if (previewEl) {
        const lastMsg = messages.slice(-1)[0];
        previewEl.textContent = lastMsg?.text || 'No messages yet';
      }

      if (!feed) return;
      feed.replaceChildren();

      if (messages.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'text-center py-12 text-xs font-semibold text-gray-400 italic';
        empty.textContent = 'No messages yet. Send a message below to start a conversation with Admin.';
        feed.appendChild(empty);
        return;
      }

      messages.forEach(msg => {
        const isTeacher = msg.sender === 'teacher';
        const wrapper = document.createElement('div');
        wrapper.className = isTeacher ? 'flex justify-end' : 'flex justify-start';

        const bubble = document.createElement('div');
        bubble.className = isTeacher
          ? 'bg-brand-orange text-white p-3 rounded-2xl rounded-tr-sm max-w-md shadow-sm'
          : 'bg-gray-100 text-gray-800 p-3 rounded-2xl rounded-tl-sm max-w-md shadow-sm';

        const body = document.createElement('p');
        body.textContent = msg.text || '';

        const time = document.createElement('span');
        time.className = `text-[9px] ${isTeacher ? 'text-orange-100' : 'text-gray-400'} mt-1 block`;
        time.textContent = msg.timestamp || msg.time || '';

        bubble.append(body, time);
        wrapper.appendChild(bubble);
        feed.appendChild(wrapper);
      });

      feed.scrollTop = feed.scrollHeight;
    }

    function syncAllLiveChats() {
      // 1. Update Teacher -> Admin view
      if (typeof renderTeacherAdminChat === 'function') {
        renderTeacherAdminChat();
      }

      // 2. Update Admin -> Teacher contact list + active conversation
      if (typeof renderAdminContacts === 'function') {
        const searchVal = document.getElementById('adminChatSearch')?.value || '';
        renderAdminContacts(searchVal);
      }
      if (window.currentActiveTeacherId && typeof selectAdminChat === 'function') {
        selectAdminChat(window.currentActiveTeacherId);
      }
    }

    window.sendTeacherMessage = function() {
      const input = document.getElementById('teacherChatInput');
      if (!input) return;

      const text = input.value.trim();
      if (!text) return;

      const teacherId = getCurrentTeacherChatId();
      if (!teacherId) {
        alert('Unable to identify active teacher account. Please log in again.');
        return;
      }

      let chats = {};
      try {
        chats = JSON.parse(localStorage.getItem('les_chats') || '{}') || {};
      } catch (err) {
        chats = {};
      }
      if (!chats || typeof chats !== 'object' || Array.isArray(chats)) {
        chats = {};
      }

      if (!chats[teacherId]) {
        chats[teacherId] = {
          teacherId,
          teacherName: getCurrentTeacherChatName(teacherId),
          messages: []
        };
      }
      if (!Array.isArray(chats[teacherId].messages)) {
        chats[teacherId].messages = [];
      }

      chats[teacherId].messages.push({
        sender: 'teacher',
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      });

      localStorage.setItem('les_chats', JSON.stringify(chats));
      input.value = '';
      input.focus();

      syncAllLiveChats();
    };

    // Live listener kapag may nag-send sa kabilang tab/window (Admin <-> Teacher)
    window.addEventListener('storage', (event) => {
      if (event.key === 'les_chats') {
        syncAllLiveChats();
      }
    });

    // Auto-sync kapag bumalik sa browser tab o pagkatapos mag-load
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) syncAllLiveChats();
    });
    window.addEventListener('focus', syncAllLiveChats);

    function getTeacherAdminMessages() {
      try {
        const allChats = JSON.parse(localStorage.getItem('les_admin_chats') || '{}');
        const teacherKey = getActiveChatTeacherKey();
        const list = allChats && typeof allChats === 'object' && !Array.isArray(allChats)
          ? allChats[teacherKey]
          : null;
        return Array.isArray(list) ? list : [];
      } catch (err) {
        return [];
      }
    }

    function renderAdminChatMessages() {
      const container = document.getElementById('admin-chat-messages');
      if (!container) return;

      const messages = getTeacherAdminMessages();
      container.replaceChildren();

      if (messages.length === 0) {
        const emptyState = document.createElement('div');
        emptyState.className = 'text-center py-8 text-xs font-semibold text-gray-400';
        emptyState.textContent = 'No messages yet. Start a conversation with Admin.';
        container.appendChild(emptyState);
        return;
      }

      messages.forEach(msg => {
        const message = document.createElement('div');
        message.className = `p-3 rounded-xl text-xs ${msg.sender === 'teacher'
          ? 'bg-slate-900 text-white ml-auto max-w-[80%]'
          : 'bg-gray-100 text-slate-800 mr-auto max-w-[80%]'}`;
        const text = document.createElement('div');
        text.className = 'font-semibold';
        text.textContent = msg.text || '';
        const time = document.createElement('div');
        time.className = 'text-[10px] opacity-70 mt-1';
        time.textContent = msg.time || '';
        message.append(text, time);
        container.appendChild(message);
      });
    }

    function sendAdminChatMessage(text) {
      const cleanText = String(text || '').trim();
      if (!cleanText) return;

      let allChats;
      try {
        allChats = JSON.parse(localStorage.getItem('les_admin_chats') || '{}');
      } catch (err) {
        allChats = {};
      }
      if (!allChats || typeof allChats !== 'object' || Array.isArray(allChats)) allChats = {};

      const teacherKey = getActiveChatTeacherKey();
      if (!Array.isArray(allChats[teacherKey])) allChats[teacherKey] = [];

      allChats[teacherKey].push({
        sender: 'teacher',
        text: cleanText,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      });

      localStorage.setItem('les_admin_chats', JSON.stringify(allChats));
      renderAdminChatMessages();
    }

    function handleSendAdminChat(event) {
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }

      const inputEl =
        document.getElementById('teacherChatInput') ||
        document.querySelector('input[placeholder*="Type your message to admin"]');

      if (!inputEl) {
        console.warn('Admin chat input element not found.');
        return;
      }

      const text = String(inputEl.value || '').trim();
      if (!text) return;

      sendAdminChatMessage(text);
      inputEl.value = '';
      inputEl.focus();
    }

    document.addEventListener('DOMContentLoaded', () => {
      const inputEl =
        document.getElementById('teacherChatInput') ||
        document.querySelector('input[placeholder*="Type your message to admin"]');

      if (!inputEl) return;

      const chatBox = inputEl.parentElement;
      const sendBtn = chatBox ? chatBox.querySelector('button') : null;

      function submitTeacherChat() {
        const text = String(inputEl.value || '').trim();
        if (!text) return;

        if (typeof window.sendTeacherMessage === 'function') {
          window.sendTeacherMessage();
        }
      }

      if (sendBtn && !sendBtn.dataset.boundChatSend) {
        sendBtn.dataset.boundChatSend = '1';
        sendBtn.addEventListener('click', event => {
          event.preventDefault();
          submitTeacherChat();
        });
      }

      if (!inputEl.dataset.boundChatEnter) {
        inputEl.dataset.boundChatEnter = '1';
        inputEl.addEventListener('keydown', event => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            submitTeacherChat();
          }
        });
      }
    });

    // Dynamic Teacher Registration by Admin
function switchAdminPayrollTab(tab) {
  const summaryDiv = document.getElementById('ad-pay-tab-summary');
  const bulkDiv = document.getElementById('ad-pay-tab-bulk');
  const btnSummary = document.getElementById('btn-ad-pay-summary');
  const btnBulk = document.getElementById('btn-ad-pay-bulk');

  summaryDiv.classList.add('hidden');
  bulkDiv.classList.add('hidden');

  btnSummary.className = "px-4 py-2 bg-gray-200 text-gray-700 rounded-lg transition hover:bg-gray-300";
  btnBulk.className = "px-4 py-2 bg-gray-200 text-gray-700 rounded-lg transition hover:bg-gray-300";

  if (tab === 'summary') {
    summaryDiv.classList.remove('hidden');
    btnSummary.className = "px-4 py-2 bg-brand-orange text-white rounded-lg transition shadow-sm";
    
    // Tawagin ito para mag-load ang mga guro mula sa LocalStorage tuwing bubuksan ang tab
    if (typeof renderAdminPayrollTable === 'function') {
      renderAdminPayrollTable();
    }
  } else if (tab === 'bulk') {
    bulkDiv.classList.remove('hidden');
    btnBulk.className = "px-4 py-2 bg-brand-orange text-white rounded-lg transition shadow-sm";
  }
}

async function handleSaveTeacher(e) {
  e.preventDefault();

  const idInput = document.getElementById('newTeacherId')?.value.trim();
  const fullname = document.getElementById('newTeacherName')?.value.trim();
  const passwordInput =
    document.getElementById('newTeacherPassword') ||
    document.getElementById('teacherPassword') ||
    document.querySelector('#add-teacher-modal input[type="password"]');
  const password = passwordInput ? passwordInput.value.trim() : '';
  const position = document.getElementById('newTeacherPosition')?.value.trim() || 'Teacher I';
  const stationInput = document.getElementById('newTeacherStation');
  const station = stationInput ? stationInput.value.trim() : 'Longos Elementary School';

  if (!idInput || !fullname || !password) {
    alert('Please enter the Employee ID, Full Name, and Password.');
    return;
  }

  let currentList = [];
  try {
    const storedList = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    currentList = Array.isArray(storedList) ? storedList : [];
  } catch (error) {
    currentList = [];
  }
  if (currentList.some(t => (t.id || t.employee_id) === idInput)) {
    alert('A teacher with this Employee ID already exists.');
    return;
  }

  const newTeacher = {
    id: idInput,
    employee_id: idInput,
    fullname,
    password,
    position,
    station,
    status: 'Active',
    basicPay: 0,
    allowances: 0,
    deductions: 0,
    netPay: 0,
    serviceCredits: 0,
    sickLeaveCredits: 0,
    splRemaining: 0,
    vacationCredits: 0
  };

  currentList.unshift(newTeacher);
  syncTeachersStorage(currentList);

  renderAdminTeacherTable();
  alert(`Teacher profile for ${fullname} successfully added!`);

  e.target.reset();
  closeAddTeacherModal();
}

function renderAdminTeacherTable() {
  const tbody = document.querySelector('#view-ad-teachers tbody') || document.getElementById('admin-teacher-table-body');
  if (!tbody) return;

  let storedTeachers = [];
  try {
    const parsedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    storedTeachers = Array.isArray(parsedTeachers) ? parsedTeachers : [];
  } catch {
    storedTeachers = [];
  }

  teachers = storedTeachers;
  if (typeof updateAdminDashboardStats === 'function') {
    updateAdminDashboardStats();
  }

  tbody.innerHTML = '';
  if (storedTeachers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="py-4 text-center text-gray-400 font-semibold">No teachers registered yet. Click "+ Add New Teacher".</td></tr>`;
    return;
  }

  storedTeachers.forEach(t => {
    const teacherId = t.id || t.employee_id;
    const teacherName = t.fullname || t.name || '';
    const position = t.position || 'Teacher I';
    let savedProfile = null;
    try {
      savedProfile = JSON.parse(localStorage.getItem(`les_teacher_profile_${teacherId}`) || 'null');
    } catch (error) {
      savedProfile = null;
    }

    const stationText = savedProfile
      ? (savedProfile.assignmentType === 'Homeroom' && savedProfile.gradeSection
          ? `Homeroom (${savedProfile.gradeSection})`
          : savedProfile.assignmentType || t.station || 'Longos Elementary School')
      : (t.station || 'Longos Elementary School');

    const tr = document.createElement('tr');
    tr.className = 'hover:bg-gray-50 border-b border-gray-100 text-xs';
    tr.innerHTML = `
      <td class="py-3.5 font-bold"></td>
      <td class="font-semibold text-slate-900"></td>
      <td></td>
      <td></td>
      <td><span class="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-bold text-[10px]"></span></td>
      <td class="text-right"></td>
    `;
    const cells = tr.querySelectorAll('td');
    cells[0].textContent = teacherId || '';
    cells[1].textContent = teacherName;
    cells[2].textContent = savedProfile?.salaryGrade || position;
    cells[3].textContent = stationText;
    cells[4].querySelector('span').textContent = (t.status || 'ACTIVE').toUpperCase();

    const manageBtn = document.createElement('button');
    manageBtn.type = 'button';
    manageBtn.className = 'text-brand-orange font-bold hover:underline mr-3';
    manageBtn.textContent = 'Manage Profile';
    manageBtn.addEventListener('click', () => openAdminManageProfileModal(teacherId, teacherName, position));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'text-red-600 font-bold hover:underline';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => deleteTeacher(teacherId));
    cells[5].append(manageBtn, delBtn);
    tbody.appendChild(tr);
  });
}

function deleteTeacher(teacherId) {
  if (!confirm('Are you sure you want to delete this teacher account?')) return;

  let currentList = [];
  try {
    const storedList = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    currentList = Array.isArray(storedList) ? storedList : [];
  } catch (error) {
    currentList = [];
  }
  const filtered = currentList.filter(t => (t.id || t.employee_id) !== teacherId);
  localStorage.removeItem(`les_teacher_profile_${teacherId}`);
  syncTeachersStorage(filtered);
  renderAdminTeacherTable();
}

    // Camera & Scanner Engine
    let mediaStream = null;
    function openCamScanner() {
      const modal = document.getElementById('camScannerModal');
      if (modal) modal.classList.remove('hidden');
    }

    function closeCamScanner() {
      stopCamera();
      const modal = document.getElementById('camScannerModal');
      if (modal) modal.classList.add('hidden');
    }

    async function startCamera() {
      try {
        const video = document.getElementById('scannerVideo');
        const placeholder = document.getElementById('scannerPlaceholder');
        const preview = document.getElementById('scannedImagePreview');
        const btnCapture = document.getElementById('btnCapture');

        mediaStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        video.srcObject = mediaStream;
        video.classList.remove('hidden');
        placeholder.classList.add('hidden');
        preview.classList.add('hidden');
        btnCapture.disabled = false;
      } catch (err) {
        alert("Unable to access camera. Please check permissions.");
      }
    }

    function stopCamera() {
      if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
        mediaStream = null;
      }
      const video = document.getElementById('scannerVideo');
      if (video) video.classList.add('hidden');
    }

    // Teacher Profile & DTR Logic
    function renderTeacherProfile() {
      renderTeacherProfileView();
    }

    document.addEventListener('DOMContentLoaded', renderTeacherProfileView);

    // Global temporary photo state used while the edit modal is open.
    let tempProfilePhotoBase64 = null;

    function getTeacherProfileData() {
      let saved = {};
      try {
        saved = JSON.parse(localStorage.getItem('les_current_user') || '{}') || {};
      } catch (error) {
        saved = {};
      }

      const teacherId = currentUser?.id || window.currentLoggedTeacherId;
      const teacher = teachers.find(item => item.id === teacherId) || {};
      const name = saved.name || saved.fullName || saved.fullname || teacher.fullname || currentUser?.fullname || 'Teacher User';
      return {
        ...teacher,
        ...saved,
        name,
        position: saved.position || teacher.position || currentUser?.position || 'Teacher I',
        depedId: saved.depedId || teacher.depedId || teacher.id || currentUser?.id || 'PES-2026-000',
        status: saved.status || teacher.status || 'Active',
        station: saved.station || teacher.station || 'Longos Elementary School',
        dob: saved.dob || '',
        gender: saved.gender || 'Female',
        civilStatus: saved.civilStatus || 'Single',
        address: saved.address || 'Longos, Malabon City',
        email: saved.email || teacher.email || 'teacher@deped.gov.ph',
        mobile: saved.mobile || saved.contactNumber || teacher.mobile || '',
        emergPerson: saved.emergPerson || '',
        emergMobile: saved.emergMobile || '',
        gsis: saved.gsis || saved.gsisBpNumber || teacher.gsis || '',
        pagibig: saved.pagibig || '',
        philhealth: saved.philhealth || saved.philHealth || '',
        tin: saved.tin || '',
        sss: saved.sss || '',
        plantilla: saved.plantilla || 'OSEC-DECSB-TCH1-00100',
        degree: saved.degree || 'BEEd (Elementary Education)',
        postGrad: saved.postGrad || '',
        prc: saved.prc || saved.prcLicense || '',
        prcExpiry: saved.prcExpiry || '',
        photo: saved.photo || null
      };
    }

    function renderTeacherProfileView() {
      const data = getTeacherProfileData();
      const setText = (id, value, fallback = '---') => {
        const element = document.getElementById(id);
        if (element) element.textContent = value || fallback;
      };

      setText('prof-display-name', data.name);
      setText('prof-display-position', data.position);
      setText('prof-display-depedid', data.depedId);
      setText('prof-display-status', data.status);
      setText('prof-info-position', data.position);
      setText('prof-info-station', data.station);
      setText('prof-info-civil', data.civilStatus);
      setText('prof-info-mobile', data.mobile, 'Not Specified');
      setText('prof-info-prc', data.prc);
      setText('prof-info-gsis', data.gsis);
      setText('prof-info-philhealth', data.philhealth);
      setText('prof-info-tin', data.tin);

      const parts = String(data.name).trim().split(/\s+/).filter(Boolean);
      const initials = parts.length > 1
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
        : (parts[0] || 'TC').substring(0, 2).toUpperCase();
      const avatar = document.getElementById('prof-avatar-container');
      if (avatar) {
        avatar.replaceChildren();
        if (data.photo) {
          const image = document.createElement('img');
          image.src = data.photo;
          image.alt = `${data.name} profile photo`;
          image.className = 'w-full h-full object-cover rounded-full';
          avatar.appendChild(image);
        } else {
          const initialsElement = document.createElement('span');
          initialsElement.id = 'prof-display-avatar-text';
          initialsElement.textContent = initials;
          avatar.appendChild(initialsElement);
        }
      }
      updateTeacherHeaderProfile();
    }

    function openEditProfileModal() {
      const data = getTeacherProfileData();
      const setValue = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.value = value || '';
      };
      const setText = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value || '';
      };

      setText('modal-header-teacher-name', data.name);
      setText('modal-header-position', data.position);
      setText('modal-header-depedid', data.depedId);
      const avatar = document.getElementById('modal-profile-avatar-container');
      if (avatar) {
        avatar.replaceChildren();
        if (data.photo) {
          const image = document.createElement('img');
          image.src = data.photo;
          image.alt = `${data.name} profile photo`;
          image.className = 'w-full h-full object-cover rounded-full';
          avatar.appendChild(image);
        } else {
          const parts = String(data.name).trim().split(/\s+/).filter(Boolean);
          const initials = parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : (parts[0] || 'TC').substring(0, 2);
          const initialsElement = document.createElement('span');
          initialsElement.textContent = initials.toUpperCase();
          avatar.appendChild(initialsElement);
        }
      }
      tempProfilePhotoBase64 = data.photo;

      setValue('inputDob', data.dob);
      setValue('inputGender', data.gender);
      setValue('inputCivilStatus', data.civilStatus);
      setValue('inputAddress', data.address);
      setValue('inputDepEdEmail', data.email);
      setValue('inputMobile', data.mobile);
      setValue('inputEmergPerson', data.emergPerson);
      setValue('inputEmergMobile', data.emergMobile);
      setValue('inputGsis', data.gsis);
      setValue('inputPagibig', data.pagibig);
      setValue('inputPhilhealth', data.philhealth);
      setValue('inputTin', data.tin);
      setValue('inputSss', data.sss);
      setValue('inputPlantilla', data.plantilla);
      setValue('inputDegree', data.degree);
      setValue('inputPostGrad', data.postGrad);
      setValue('inputPrc', data.prc);
      setValue('inputPrcExpiry', data.prcExpiry);
      const photoInput = document.getElementById('inputProfileImage');
      if (photoInput) photoInput.value = '';
      const modal = document.getElementById('editProfileModal');
      if (modal) modal.classList.remove('hidden');
    }

    function closeEditProfileModal() {
      const modal = document.getElementById('editProfileModal');
      if (modal) modal.classList.add('hidden');
      tempProfilePhotoBase64 = null;
    }

    function handleProfilePhotoSelected(input) {
      const file = input?.files?.[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        alert('Please select an image file.');
        input.value = '';
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        alert('File size exceeds 2MB limit.');
        input.value = '';
        return;
      }

      const reader = new FileReader();
      reader.onload = event => {
        tempProfilePhotoBase64 = event.target.result;
        const avatar = document.getElementById('modal-profile-avatar-container');
        if (!avatar) return;
        const image = document.createElement('img');
        image.src = tempProfilePhotoBase64;
        image.alt = 'Profile photo preview';
        image.className = 'w-full h-full object-cover rounded-full';
        avatar.replaceChildren(image);
      };
      reader.onerror = () => alert('The selected profile photo could not be read.');
      reader.readAsDataURL(file);
    }

    function handleSaveTeacherProfile(event) {
      event.preventDefault();
      const data = getTeacherProfileData();
      const value = id => document.getElementById(id)?.value || '';
      const updatedData = {
        ...data,
        name: data.name,
        fullname: data.name,
        position: data.position,
        depedId: data.depedId,
        status: data.status,
        station: data.station,
        email: data.email,
        dob: value('inputDob'),
        gender: value('inputGender'),
        civilStatus: value('inputCivilStatus'),
        address: value('inputAddress').trim(),
        mobile: value('inputMobile').trim(),
        emergPerson: value('inputEmergPerson').trim(),
        emergMobile: value('inputEmergMobile').trim(),
        gsis: value('inputGsis').trim(),
        pagibig: value('inputPagibig').trim(),
        philhealth: value('inputPhilhealth').trim(),
        tin: value('inputTin').trim(),
        sss: value('inputSss').trim(),
        plantilla: value('inputPlantilla').trim() || data.plantilla,
        degree: value('inputDegree').trim(),
        postGrad: value('inputPostGrad').trim(),
        prc: value('inputPrc').trim(),
        prcExpiry: value('inputPrcExpiry'),
        photo: tempProfilePhotoBase64 !== null ? tempProfilePhotoBase64 : data.photo
      };

      try {
        localStorage.setItem('les_current_user', JSON.stringify(updatedData));
        const teacherId = currentUser?.id || window.currentLoggedTeacherId;
        const teacherIndex = teachers.findIndex(item => item.id === teacherId);
        if (teacherIndex !== -1) {
          teachers[teacherIndex] = { ...teachers[teacherIndex], ...updatedData };
          localStorage.setItem('les_teachers', JSON.stringify(teachers));
          currentUser = { ...teachers[teacherIndex], role: 'teacher' };
        } else {
          currentUser = { ...currentUser, ...updatedData, role: 'teacher' };
        }
      } catch (error) {
        alert('Profile could not be saved. Browser storage may be full.');
        return;
      }

      closeEditProfileModal();
      renderTeacherProfileView();
      alert('Profile and ID records updated successfully!');
    }

    function recordAttendanceLog() {
      if (!currentUser) return;
      const now = new Date();
      const newLog = {
        teacherId: currentUser.id,
        date: now.toLocaleDateString(),
        time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: 'Web Clocked In/Out'
      };

      dtrLogs.unshift(newLog);
      localStorage.setItem('les_dtr_logs', JSON.stringify(dtrLogs));
      renderTeacherDTR();
      alert(`Attendance recorded at ${newLog.time}`);
    }

    function renderTeacherDTR() {
      const tbody = document.querySelector('#view-attendance tbody');
      if (!tbody || !currentUser || !Array.isArray(dtrLogs)) return;
      tbody.innerHTML = '';

      const userLogs = dtrLogs.filter(l => l.teacherId === currentUser.id);
      if (userLogs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="3" class="py-4 text-center text-gray-400 italic">No attendance records found.</td></tr>`;
        return;
      }

      userLogs.forEach(l => {
        tbody.innerHTML += `
          <tr class="border-b border-gray-100 text-xs">
            <td class="py-2 font-bold">${l.date}</td>
            <td class="py-2">${l.time}</td>
            <td class="py-2 text-emerald-600 font-bold">${l.status}</td>
          </tr>
        `;
      });
    }

    function renderTeacherMemos() {
      const container = document.getElementById('teacher-memos-container');
      if (!container) return;

      let memos = [];
      try {
        const storedMemos = JSON.parse(localStorage.getItem('les_memos') || '[]');
        if (Array.isArray(storedMemos)) memos = storedMemos;
      } catch (error) {
        memos = [];
      }

      container.replaceChildren();
      if (memos.length === 0) {
        const emptyState = document.createElement('div');
        emptyState.className = 'p-4 bg-white rounded-lg border border-gray-200 text-gray-400 italic text-center';
        emptyState.textContent = 'No school memos posted yet.';
        container.appendChild(emptyState);
        return;
      }

      memos.forEach(memo => {
        const category = String(memo.category || memo.priority || 'General');
        const normalizedCategory = category.toLowerCase();
        const badgeStyle = normalizedCategory === 'important' || normalizedCategory === 'urgent'
          ? 'bg-red-50 text-red-700 border-red-200'
          : normalizedCategory === 'routine'
            ? 'bg-blue-50 text-blue-700 border-blue-200'
            : 'bg-gray-100 text-gray-700 border-gray-300';

        const card = document.createElement('article');
        card.className = 'p-4 bg-white rounded-xl border border-gray-200 shadow-sm space-y-2';
        const header = document.createElement('div');
        header.className = 'flex justify-between items-center gap-3';
        const title = document.createElement('h3');
        title.className = 'font-bold text-slate-800 text-sm';
        title.textContent = memo.title || 'Untitled Memo';
        const badge = document.createElement('span');
        badge.className = `text-[10px] px-2 py-0.5 rounded border font-bold uppercase shrink-0 ${badgeStyle}`;
        badge.textContent = category;
        header.append(title, badge);

        const content = document.createElement('p');
        content.className = 'text-xs text-gray-600 whitespace-pre-line';
        content.textContent = memo.content || memo.description || '';
        const date = document.createElement('p');
        date.className = 'text-[10px] text-gray-400';
        date.textContent = `Posted on: ${memo.date || memo.datePosted || 'Recent'}`;
        card.append(header, content, date);

        if (memo.attachmentData) {
          const attachment = document.createElement('button');
          attachment.type = 'button';
          attachment.className = 'text-brand-orange font-bold hover:underline';
          attachment.textContent = `View attachment${memo.attachment ? `: ${memo.attachment}` : ''}`;
          attachment.addEventListener('click', () => openMemoAttachment(memo.id));
          card.appendChild(attachment);
        }
        container.appendChild(card);
      });
    }

    function openMemosModal() {
      const modal = document.getElementById('school-memos-modal');
      if (modal) {
        modal.classList.remove('hidden');
        renderModalMemos();
      }
    }

    function closeMemosModal() {
      const modal = document.getElementById('school-memos-modal');
      if (modal) modal.classList.add('hidden');
    }

    function renderModalMemos() {
      const container = document.getElementById('modal-all-memos-container');
      if (!container) return;

      let memos = [];
      try {
        const storedMemos = JSON.parse(localStorage.getItem('les_memos') || '[]');
        if (Array.isArray(storedMemos)) memos = storedMemos;
      } catch (error) {
        memos = [];
      }

      container.replaceChildren();
      if (memos.length === 0) {
        const emptyState = document.createElement('div');
        emptyState.className = 'p-4 bg-white rounded-lg border border-gray-200 text-gray-400 italic text-center';
        emptyState.textContent = 'No school memos posted yet.';
        container.appendChild(emptyState);
        return;
      }

      memos.forEach(memo => {
        const category = String(memo.category || memo.priority || 'General');
        const normalizedCategory = category.toLowerCase();
        const badgeStyle = normalizedCategory === 'important' || normalizedCategory === 'urgent'
          ? 'bg-red-50 text-red-700 border-red-200'
          : normalizedCategory === 'routine'
            ? 'bg-blue-50 text-blue-700 border-blue-200'
            : 'bg-gray-100 text-gray-700 border-gray-300';

        const card = document.createElement('article');
        card.className = 'p-4 bg-white rounded-xl border border-gray-200 shadow-sm space-y-2';
        const header = document.createElement('div');
        header.className = 'flex justify-between items-center';
        const title = document.createElement('h4');
        title.className = 'font-bold text-slate-800 text-sm';
        title.textContent = memo.title || 'Untitled Memo';
        const badge = document.createElement('span');
        badge.className = `text-[9px] px-2 py-0.5 rounded border font-bold uppercase ${badgeStyle}`;
        badge.textContent = category;
        header.append(title, badge);

        const content = document.createElement('p');
        content.className = 'text-xs text-gray-600 whitespace-pre-line leading-relaxed';
        content.textContent = memo.content || memo.description || '';
        const date = document.createElement('p');
        date.className = 'text-[10px] text-gray-400';
        date.textContent = `Posted on: ${memo.date || memo.datePosted || 'Recent'}`;
        card.append(header, content, date);
        container.appendChild(card);
      });
    }

    // Keep modal and chat handlers globally available to inline markup.
    window.openNewChatSearchModal = function() {
      const modal = document.getElementById('newChatSearchModal');
      if (!modal) return;
      modal.classList.remove('hidden');
      const searchInput = document.getElementById('teacherGlobalSearchInput');
      if (searchInput) searchInput.value = '';
      renderGlobalTeacherDirectory('');
    };

    window.closeNewChatSearchModal = function() {
      const modal = document.getElementById('newChatSearchModal');
      if (modal) modal.classList.add('hidden');
    };

    function renderGlobalTeacherDirectory(query = '') {
      const container = document.getElementById('globalTeacherSearchResults');
      if (!container) return;
      container.innerHTML = '';

      let storedTeachers = [];
      try {
        const parsedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
        if (Array.isArray(parsedTeachers)) storedTeachers = parsedTeachers;
      } catch (error) {
        storedTeachers = [];
      }
      if (storedTeachers.length === 0) {
        try {
          const chats = JSON.parse(localStorage.getItem('les_chats') || '{}');
          if (chats && typeof chats === 'object' && !Array.isArray(chats)) {
            storedTeachers = Object.values(chats).map(chat => ({
              id: chat.teacherId,
              fullname: chat.teacherName || chat.teacherId,
              position: chat.position || '',
              station: chat.station || 'Longos Elementary School'
            })).filter(teacher => teacher.id || teacher.fullname);
          }
        } catch (error) {
          storedTeachers = [];
        }
      }
      const normalizedQuery = String(query || '').toLowerCase();

      if (storedTeachers.length === 0) {
        container.innerHTML = `<div class="p-6 text-center text-gray-400 italic">No registered teachers found in the Directory.</div>`;
        return;
      }

      const filtered = storedTeachers.filter(t =>
        String(t.fullname || '').toLowerCase().includes(normalizedQuery) ||
        String(t.id || '').toLowerCase().includes(normalizedQuery) ||
        String(t.position || '').toLowerCase().includes(normalizedQuery)
      );

      if (filtered.length === 0) {
        container.innerHTML = `<div class="p-6 text-center text-gray-400 italic">No matching teachers found.</div>`;
        return;
      }

      filtered.forEach(t => {
        const item = document.createElement('div');
        item.className = "p-3 hover:bg-orange-50 cursor-pointer transition flex items-center justify-between";
        item.innerHTML = `
          <div>
            <p class="font-bold text-slate-900">${t.fullname || 'Teacher'} <span class="font-normal text-gray-500 text-[10px]">(${t.id || ''})</span></p>
            <p class="text-gray-500 text-[10px]">${t.position || ''} • ${t.station || 'Longos Elementary School'}</p>
          </div>
          <button type="button" class="px-2.5 py-1 bg-brand-orange text-white font-bold rounded text-[10px] shadow-sm pointer-events-none">Chat</button>
        `;
        item.addEventListener('click', function(e) {
          e.stopPropagation();
          window.startChatWithTeacher(t.id, t.fullname);
        });
        container.appendChild(item);
      });
    }

    function filterGlobalTeacherDirectory(query) {
      renderGlobalTeacherDirectory(query);
    }

    // Initialize an empty chat thread for each registered teacher.
    function initAdminChat() {
      const storedTeachers = JSON.parse(localStorage.getItem('les_teachers')) || [];
      const chats = JSON.parse(localStorage.getItem('les_chats')) || {};

      storedTeachers.forEach(teacher => {
        if (!chats[teacher.id]) {
          chats[teacher.id] = {
            teacherId: teacher.id,
            teacherName: teacher.fullname || teacher.id,
            messages: []
          };
        } else {
          chats[teacher.id].teacherId = teacher.id;
          chats[teacher.id].teacherName = teacher.fullname || chats[teacher.id].teacherName || teacher.id;
          if (!Array.isArray(chats[teacher.id].messages)) chats[teacher.id].messages = [];
        }
      });

      localStorage.setItem('les_chats', JSON.stringify(chats));
      renderAdminContacts();
    }

    function renderAdminContacts(query = '') {
      const sidebar = document.getElementById('admin-contacts-sidebar');
      if (!sidebar) return;
      sidebar.innerHTML = '';

      const chats = JSON.parse(localStorage.getItem('les_chats')) || {};
      const normalizedQuery = String(query || '').trim().toLowerCase();
      const threads = Object.values(chats).filter(chat =>
        `${chat.teacherName || ''} ${chat.teacherId || ''}`.toLowerCase().includes(normalizedQuery)
      );

      if (threads.length === 0) {
        sidebar.innerHTML = '<div class="p-4 text-center text-gray-400 italic">No registered teachers found. Add a teacher to start a conversation.</div>';
        return;
      }

      threads.forEach(chat => {
        const contact = document.createElement('button');
        contact.type = 'button';
        contact.className = `w-full p-4 text-left hover:bg-orange-50 cursor-pointer transition ${chat.teacherId === window.currentActiveTeacherId ? 'bg-orange-50/60 border-l-4 border-brand-orange' : ''}`;
        const title = document.createElement('p');
        title.className = 'font-bold text-slate-900 mb-1';
        title.textContent = chat.teacherName || chat.teacherId;
        const preview = document.createElement('p');
        preview.className = 'text-gray-600 truncate';
        preview.textContent = (chat.messages || []).slice(-1)[0]?.text || 'No messages yet';
        contact.append(title, preview);
        contact.addEventListener('click', () => selectAdminChat(chat.teacherId));
        sidebar.appendChild(contact);
      });
    }

    function filterAdminContacts(query) {
      renderAdminContacts(query);
    }

    function selectAdminChat(teacherId) {
      window.currentActiveTeacherId = teacherId;
      activeAdminChatTeacherId = teacherId;
      renderAdminContacts(document.getElementById('adminChatSearch')?.value || '');

      const chats = JSON.parse(localStorage.getItem('les_chats')) || {};
      const chat = chats[teacherId];
      if (!chat) return;

      const name = document.getElementById('admin-active-chat-name');
      if (name) name.textContent = chat.teacherName || teacherId;
      const avatar = document.getElementById('admin-active-chat-avatar');
      if (avatar) {
        avatar.textContent = String(chat.teacherName || teacherId).split(/\s+/).map(part => part[0] || '').join('').substring(0, 2).toUpperCase();
      }

      const container = document.getElementById('admin-chat-messages-container');
      if (!container) return;
      container.innerHTML = '';
      const messages = Array.isArray(chat.messages) ? chat.messages : [];

      if (messages.length === 0) {
        const emptyState = document.createElement('div');
        emptyState.className = 'text-center text-gray-400 italic py-16';
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-comments text-2xl mb-1 text-gray-300';
        const message = document.createElement('p');
        message.textContent = `No messages yet with ${chat.teacherName || teacherId}. Send a message below to start the conversation!`;
        emptyState.append(icon, message);
        container.appendChild(emptyState);
        return;
      }

      messages.forEach(msg => {
        const isSelf = msg.sender === 'admin';
        const wrapper = document.createElement('div');
        wrapper.className = `flex ${isSelf ? 'justify-end' : 'justify-start'}`;
        const bubble = document.createElement('div');
        bubble.className = `${isSelf ? 'bg-brand-orange text-white rounded-tr-sm' : 'bg-gray-100 text-gray-800 rounded-tl-sm'} p-3 rounded-2xl max-w-md shadow-sm`;
        const text = document.createElement('p');
        text.textContent = msg.text || '';
        const timestamp = document.createElement('span');
        timestamp.className = `${isSelf ? 'text-orange-100' : 'text-gray-400'} text-[9px] mt-1 block`;
        timestamp.textContent = msg.timestamp || '';
        bubble.append(text, timestamp);
        wrapper.appendChild(bubble);
        container.appendChild(wrapper);
      });

      if (typeof scrollToBottomMessenger === 'function') scrollToBottomMessenger();
      else container.scrollTop = container.scrollHeight;
    }

    window.sendAdminMessage = function() {
      const input = document.getElementById('admin-chat-input');
      if (!input) return;
      const text = input.value.trim();

      if (!window.currentActiveTeacherId) {
        alert('Please select a teacher from the sidebar or start a new chat first.');
        return;
      }
      if (!text) return;

      const chats = JSON.parse(localStorage.getItem('les_chats')) || {};
      const teacherId = window.currentActiveTeacherId;
      if (!chats[teacherId]) {
        const teacher = (JSON.parse(localStorage.getItem('les_teachers')) || []).find(item => item.id === teacherId);
        chats[teacherId] = { teacherId, teacherName: teacher?.fullname || teacherId, messages: [] };
      }
      if (!Array.isArray(chats[teacherId].messages)) chats[teacherId].messages = [];

      chats[teacherId].messages.push({
        sender: 'admin',
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      });

      localStorage.setItem('les_chats', JSON.stringify(chats));
      input.value = '';
      selectAdminChat(teacherId);
      renderAdminContacts(document.getElementById('adminChatSearch')?.value || '');
    };

    window.startChatWithTeacher = function(teacherId, teacherName) {
      if (!teacherId) return;
      const chats = JSON.parse(localStorage.getItem('les_chats')) || {};

      if (!chats[teacherId]) {
        chats[teacherId] = {
          teacherId,
          teacherName: teacherName || teacherId,
          messages: []
        };
        localStorage.setItem('les_chats', JSON.stringify(chats));
      }

      window.closeNewChatSearchModal();
      initAdminChat();
      selectAdminChat(teacherId);
    };

    // Mobile Sidebar Toggle
    function toggleMobileSidebar() {
      const adminSidebar = document.getElementById('sidebar-admin');
      const teacherSidebar = document.getElementById('sidebar-teacher');
      const overlay = document.getElementById('mobile-sidebar-overlay');
      const activeSidebar = currentRole === 'admin' ? adminSidebar : teacherSidebar;
      if (!activeSidebar) return;

      const isHidden = activeSidebar.classList.contains('-translate-x-full');
      if (isHidden) {
        activeSidebar.classList.remove('-translate-x-full');
        if (overlay) overlay.classList.remove('hidden');
      } else {
        activeSidebar.classList.add('-translate-x-full');
        if (overlay) overlay.classList.add('hidden');
      }
    }

  function updateAdminDashboardStats() {
    const statTeachers = document.getElementById('stat-total-teachers');
    if (statTeachers) {
      const count = teachers.length;
      statTeachers.innerText = `${count} Teacher${count === 1 ? '' : 's'}`;
    }
    }
function openAdminSalaryAdjustModal(teacherId, teacherName, grade) {
  const idInput = document.getElementById('adjustTeacherId');
  const nameDisplay = document.getElementById('adjustTeacherName');
  const gradeDisplay = document.getElementById('adjustSalaryGradeDisplay');
  const modal = document.getElementById('adminSalaryAdjustModal');

  if (idInput) idInput.value = teacherId || '';
  if (nameDisplay) nameDisplay.innerText = teacherName || 'Teacher Name';
  if (gradeDisplay) gradeDisplay.innerText = grade || 'SG-13 / Step 1';

  const storedTeachers = JSON.parse(localStorage.getItem('les_teachers')) || [];
  const currentTeacher = storedTeachers.find(t => t.id === teacherId);

  if (currentTeacher) {
    if (currentTeacher.gsisLife !== undefined) document.getElementById('inputGsisLife').value = currentTeacher.gsisLife;
    if (currentTeacher.philhealth !== undefined) document.getElementById('inputPhilhealth').value = currentTeacher.philhealth;
    if (currentTeacher.pagibig !== undefined) document.getElementById('inputPagibig').value = currentTeacher.pagibig;
    if (currentTeacher.bir !== undefined) document.getElementById('inputBir').value = currentTeacher.bir;
    if (currentTeacher.gsisEduLoan !== undefined) document.getElementById('inputGsisEduLoan').value = currentTeacher.gsisEduLoan;
    if (currentTeacher.salaryGrade) document.getElementById('inputSalaryGrade').value = currentTeacher.salaryGrade;
  }
  if (typeof calculateLiveDeductions === 'function') {
    calculateLiveDeductions();
  }
  if (modal) {
    modal.classList.remove('hidden');
  } else {
    console.error('Modal element #adminSalaryAdjustModal not found in the DOM.');
  }
}

function closeAdminSalaryAdjustModal() {
  const modal = document.getElementById('adminSalaryAdjustModal');
  if (modal) modal.classList.add('hidden');
}

// Handle Form Submission at pag-save sa LocalStorage
function handleSaveSalaryAdjust(event) {
  if (event) event.preventDefault();

  try {
    const teacherId = document.getElementById('adjustTeacherId')?.value || 'T-001';
    const gradeSelect = document.getElementById('inputSalaryGrade');
    if (!gradeSelect) {
      alert('Error: Salary grade element not found.');
      return;
    }

    const selectedOption = gradeSelect.options[gradeSelect.selectedIndex];
    const paygradeLabel = selectedOption ? selectedOption.value : 'SG-11 / Step 1 (₱31,705.00)';
    const basicSalary = parseFloat(selectedOption?.getAttribute('data-salary')) || 31705;

    // Kunin ang mga itemized deductions
    const gsisLife = parseFloat(document.getElementById('inputGsisLife')?.value) || 0;
    const philhealth = parseFloat(document.getElementById('inputPhilhealth')?.value) || 0;
    const pagibig = parseFloat(document.getElementById('inputPagibig')?.value) || 0;
    const bir = parseFloat(document.getElementById('inputBir')?.value) || 0;
    const gsisEduLoan = parseFloat(document.getElementById('inputGsisEduLoan')?.value) || 0;

    // Kalkulahin ang Total Deductions at Net Take-Home Pay
    const totalDeductions = gsisLife + philhealth + pagibig + bir + gsisEduLoan;
    const netPay = basicSalary - totalDeductions;

    // I-save ang kumpletong data sa LocalStorage para magamit ng Admin at Teacher portal
    const salaryProfile = {
      teacherId: teacherId,
      paygrade: paygradeLabel,
      basicSalary: basicSalary,
      gsisLife: gsisLife,
      philhealth: philhealth,
      pagibig: pagibig,
      bir: bir,
      gsisEduLoan: gsisEduLoan,
      totalDeductions: totalDeductions,
      netPay: netPay
    };
    
    localStorage.setItem('les_teacher_salary_profile', JSON.stringify(salaryProfile));

    // Isara ang modal
    const modal = document.getElementById('adminSalaryAdjustModal');
    if (modal) {
      modal.classList.add('hidden');
    }

    // Update the Admin table and Teacher Portal immediately without a refresh.
    if (typeof renderPayrollRoster === 'function') {
      renderPayrollRoster();
    }
    if (typeof renderTeacherPortalPayroll === 'function') {
      renderTeacherPortalPayroll();
    }

    alert('Successfully saved and updated in real-time!');
  } catch (error) {
    console.error('Save error:', error);
    alert('Error saving adjustments.');
  }
}

function renderAdminPayrollTable() {
  const tbody = document.getElementById('admin-payroll-table-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  // Retrieve the latest teacher records and optional salary profile.
  let storedTeachers = [];
  let savedProfile = null;
  try {
    const parsedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    storedTeachers = Array.isArray(parsedTeachers) ? parsedTeachers : [];
    savedProfile = JSON.parse(localStorage.getItem('les_teacher_salary_profile') || 'null');
  } catch (error) {
    storedTeachers = [];
    savedProfile = null;
  }

  if (storedTeachers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="py-4 text-center text-gray-400 italic">No registered faculty records found for payroll. Add teachers via the Teacher Directory.</td></tr>`;
    return;
  }

  storedTeachers.forEach(t => {
    const teacherProfile = savedProfile && (!savedProfile.teacherId || savedProfile.teacherId === t.id)
      ? savedProfile
      : t;
    const hasCustomProfile = ['gsisLife', 'philhealth', 'pagibig', 'bir', 'gsisEduLoan']
      .some(key => teacherProfile[key] !== undefined && teacherProfile[key] !== null && teacherProfile[key] !== '');
    const parseAmount = value => {
      const amount = parseFloat(String(value ?? '').replace(/[^0-9.-]/g, ''));
      return Number.isFinite(amount) ? amount : 0;
    };
    const basicSalary = parseAmount(teacherProfile.grossSalary ?? teacherProfile.basicSalary) || 31705;
    const totalDeductions = hasCustomProfile
      ? ['gsisLife', 'philhealth', 'pagibig', 'bir', 'gsisEduLoan']
          .reduce((total, key) => total + parseAmount(teacherProfile[key]), 0)
      : 0;
    const netPay = basicSalary - totalDeductions;
    const formatCurrency = amount => `₱${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const salaryGradeDisplay = teacherProfile.paygrade || teacherProfile.salaryGrade || 'SG-11 / Step 1 (₱31,705.00)';

    const tr = document.createElement('tr');
    tr.className = "hover:bg-white/60 border-b border-gray-200 text-xs";
    tr.innerHTML = `
      <td class="py-3.5">
        <p class="font-bold text-slate-900">${t.fullname}</p>
        <p class="text-[10px] text-gray-500">${t.id} • ${t.position}</p>
      </td>
      <td>${salaryGradeDisplay}</td>
      <td class="font-bold text-slate-800">${formatCurrency(basicSalary)}</td>
      <td class="text-red-600 font-bold">${formatCurrency(totalDeductions)}</td>
      <td class="text-emerald-600 font-black">${formatCurrency(netPay)}</td>
      <td class="text-right space-x-2">
        <button onclick="openAdminSalaryAdjustModal('${t.id}', '${t.fullname}', '${salaryGradeDisplay}')" class="text-blue-600 font-bold hover:underline">
          <i class="fa-solid fa-pen-to-square mr-1"></i> Edit Deductions
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function switchAdminPayrollTab(tab) {
  const summaryDiv = document.getElementById('ad-pay-tab-summary');
  const bulkDiv = document.getElementById('ad-pay-tab-bulk');
  const btnSummary = document.getElementById('btn-ad-pay-summary');
  const btnBulk = document.getElementById('btn-ad-pay-bulk');

  summaryDiv.classList.add('hidden');
  bulkDiv.classList.add('hidden');

  btnSummary.className = "px-4 py-2 bg-gray-200 text-gray-700 rounded-lg transition hover:bg-gray-300";
  btnBulk.className = "px-4 py-2 bg-gray-200 text-gray-700 rounded-lg transition hover:bg-gray-300";

  if (tab === 'summary') {
    summaryDiv.classList.remove('hidden');
    btnSummary.className = "px-4 py-2 bg-brand-orange text-white rounded-lg transition shadow-sm";
    
    // Call the function to load teachers
    renderAdminPayrollTable();
  } else if (tab === 'bulk') {
    bulkDiv.classList.remove('hidden');
    btnBulk.className = "px-4 py-2 bg-brand-orange text-white rounded-lg transition shadow-sm";
  }
}
    // Real-time deduction calculation and Teacher Portal preview sync.
function calculateLiveDeductions() {
  const gsisLife = parseFloat(document.getElementById('inputGsisLife')?.value) || 0;
  const philhealth = parseFloat(document.getElementById('inputPhilhealth')?.value) || 0;
  const pagibig = parseFloat(document.getElementById('inputPagibig')?.value) || 0;
  const bir = parseFloat(document.getElementById('inputBir')?.value) || 0;
  const gsisEduLoan = parseFloat(document.getElementById('inputGsisEduLoan')?.value) || 0;
  const totalDeductions = gsisLife + philhealth + pagibig + bir + gsisEduLoan;
  const formatCurrency = amount => `₱${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const liveTotalEl = document.getElementById('liveTotalDeductions');
  if (liveTotalEl) liveTotalEl.textContent = formatCurrency(totalDeductions);

  const gradeSelect = document.getElementById('inputSalaryGrade');
  const selectedOption = gradeSelect ? gradeSelect.options[gradeSelect.selectedIndex] : null;
  const basicSalary = parseFloat(selectedOption?.getAttribute('data-salary')) || 31705;
  const paygradeLabel = selectedOption ? selectedOption.value : 'SG-11 / Step 1 (₱31,705.00)';
  const netPay = basicSalary - totalDeductions;

  const setText = (ids, value) => {
    ids.map(id => document.getElementById(id)).filter(Boolean).forEach(element => {
      element.textContent = value;
    });
  };
  setText(['teacherPortalGross', 'payroll-gross'], formatCurrency(basicSalary));
  setText(['teacherPortalTotalDeductions', 'payroll-deductions'], formatCurrency(totalDeductions));
  setText(['teacherPortalNetPay', 'payroll-net'], formatCurrency(netPay));
  setText(['teacherPortalFooterTotal'], formatCurrency(totalDeductions));
  setText(['teacherPortalPaygrade', 'payroll-paygrade'], paygradeLabel);

  const tableBody = document.getElementById('teacherPortalDeductionsTable');
  if (tableBody) {
    const rows = [
      ['GSIS Life & Retirement (9%)', 'Statutory Obligation', gsisLife],
      ['PhilHealth Contribution', 'Statutory Obligation', philhealth],
      ['Pag-IBIG Contribution', 'Statutory Obligation', pagibig],
      ['BIR Withholding Tax', 'Statutory Obligation', bir],
      ['GSIS Educational Loan', 'Other Deductions / Loan', gsisEduLoan]
    ];
    tableBody.innerHTML = rows.map(([item, classification, amount]) => `
      <tr>
        <td class="p-3 font-bold text-gray-900">${item}</td>
        <td class="p-3 text-gray-500">${classification}</td>
        <td class="p-3 text-right text-gray-900 font-bold">${formatCurrency(amount)}</td>
      </tr>
    `).join('');
  }
}
document.addEventListener('DOMContentLoaded', () => {
  calculateLiveDeductions();
});

// Update modal open function to trigger live calculation immediately upon opening
function openAdminSalaryAdjustModal(teacherId, teacherName, grade) {
  document.getElementById('adjustTeacherId').value = teacherId;
  document.getElementById('adjustTeacherName').innerText = teacherName;
  document.getElementById('adjustSalaryGradeDisplay').innerText = grade || 'SG-13 / Step 2';

  // Optional: Load existing values from teacher record if saved previously
  const storedTeachers = JSON.parse(localStorage.getItem('les_teachers')) || [];
  const currentTeacher = storedTeachers.find(t => t.id === teacherId);

  if (currentTeacher) {
    if (currentTeacher.gsisLife !== undefined) document.getElementById('inputGsisLife').value = currentTeacher.gsisLife;
    if (currentTeacher.philhealth !== undefined) document.getElementById('inputPhilhealth').value = currentTeacher.philhealth;
    if (currentTeacher.pagibig !== undefined) document.getElementById('inputPagibig').value = currentTeacher.pagibig;
    if (currentTeacher.bir !== undefined) document.getElementById('inputBir').value = currentTeacher.bir;
    if (currentTeacher.gsisEduLoan !== undefined) document.getElementById('inputGsisEduLoan').value = currentTeacher.gsisEduLoan;
    if (currentTeacher.salaryGrade) document.getElementById('inputSalaryGrade').value = currentTeacher.salaryGrade;
  }

  // Trigger initial calculation
  calculateLiveDeductions();

  const modal = document.getElementById('adminSalaryAdjustModal');
  if (modal) modal.classList.remove('hidden');
}

function closeAdminSalaryAdjustModal() {
  const modal = document.getElementById('adminSalaryAdjustModal');
  if (modal) modal.classList.add('hidden');
}

  function printSchoolPayrollReport() {
  const storedTeachers = JSON.parse(localStorage.getItem('les_teachers')) || [];
  
  if (storedTeachers.length === 0) {
    alert("No faculty records available to print.");
    return;
  }

  // Gumawa ng pansamantalang window para sa malinis na print layout
  let printWindow = window.open('', '_blank');
  
  let htmlContent = `
    <html>
      <head>
        <title>Longos Elementary School - Faculty Payroll Summary</title>
        <style>
          @page {
            size: letter;
            margin: 0.5in;
          }
          body { font-family: Arial, sans-serif; padding: 20px; color: #333; }
          h2, p { text-align: center; margin: 5px 0; }
          .header { margin-bottom: 20px; border-bottom: 2px solid #333; padding-bottom: 10px; }
          table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 12px; }
          th, td { border: 1px solid #ddd; padding: 8px 12px; text-align: left; }
          th { background-color: #f4f4f4; text-transform: uppercase; font-size: 11px; }
          .footer { margin-top: 40px; display: flex; justify-content: space-between; font-size: 12px; page-break-inside: avoid; }
        </style>
      </head>
      <body>
        <div class="header">
          <h2>LONGOS ELEMENTARY SCHOOL MANAGEMENT SYSTEM</h2>
          <p>Official Monthly Faculty Payroll Summary</p>
          <p><strong>Period:</strong> October 2026</p>
        </div>
        <table>
          <thead>
            <tr>
              <th>Employee ID</th>
              <th>Teacher Name</th>
              <th>Position</th>
              <th>Salary Grade</th>
              <th>Basic Salary</th>
              <th>Total Deductions</th>
              <th>Net Take-Home</th>
            </tr>
          </thead>
          <tbody>
  `;

  storedTeachers.forEach(t => {
    htmlContent += `
      <tr>
        <td>${t.id}</td>
        <td><b>${t.fullname}</b></td>
        <td>${t.position}</td>
        <td>${t.salaryGrade || 'SG-13 / Step 2'}</td>
        <td>${t.basicSalary || '₱31,320.00'}</td>
        <td>${t.totalDeductions ? '₱' + t.totalDeductions.toLocaleString() : '₱7,120.00'}</td>
        <td><b>${t.netPay || '₱24,200.00'}</b></td>
      </tr>
    `;
  });

  htmlContent += `
          </tbody>
        </table>
        <div class="footer">
          <div>
            <p>Prepared by:</p>
            <br><br>
            <p><b>School Cashier / Administrative Officer</b></p>
          </div>
          <div>
            <p>Approved by:</p>
            <br><br>
            <p><b>School Principal</b></p>
          </div>
        </div>
      </body>
    </html>
  `;

  printWindow.document.write(htmlContent);
  printWindow.document.close();
  
  // Hintayin mag-load bago i-trigger ang print dialog
  printWindow.onload = function() {
    printWindow.focus();
    printWindow.print();
  };
}
  function printPersonnelRoster() {
    const storedTeachers = JSON.parse(localStorage.getItem('les_teachers')) || [];
    
    if (storedTeachers.length === 0) {
      alert("No teacher records available to print in the directory roster.");
      return;
    }

    // Open a temporary clean print window
    let printWindow = window.open('', '_blank');
    
    let htmlContent = `
      <html>
        <head>
          <title>Longos Elementary School - Personnel Roster</title>
          <style>
          @page {
          size: letter;
          margin: 0.5in;
          }
            body { font-family: Arial, sans-serif; padding: 20px; color: #333; }
            h2, p { text-align: center; margin: 5px 0; }
            .header { margin-bottom: 20px; border-bottom: 2px solid #333; padding-bottom: 10px; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 12px; }
            th, td { border: 1px solid #ddd; padding: 8px 12px; text-align: left; }
            th { background-color: #f4f4f4; text-transform: uppercase; font-size: 11px; }
            .footer { margin-top: 40px; display: flex; justify-content: space-between; font-size: 12px; page-break-inside: avoid; }
          </style>
        </head>
        <body>
          <div class="header">
            <h2>LONGOS ELEMENTARY SCHOOL MANAGEMENT SYSTEM</h2>
            <p>Official Faculty & Staff Directory Roster</p>
            <p><strong>Active Records:</strong> Complete List of Registered Teachers</p>
          </div>
          <table>
            <thead>
              <tr>
                <th>Employee ID</th>
                <th>Full Name</th>
                <th>Position / Rank</th>
                <th>Station / Department</th>
              </tr>
            </thead>
            <tbody>
    `;

    storedTeachers.forEach(t => {
      htmlContent += `
        <tr>
          <td><b>${t.id}</b></td>
          <td><b>${t.fullname}</b></td>
          <td>${t.position}</td>
          <td>${t.station || 'Longos Elementary School'}</td>
        </tr>
      `;
    });

    htmlContent += `
            </tbody>
          </table>
          <div class="footer">
            <div>
              <p>Prepared by:</p>
              <br><br>
              <p><b>Administrative Officer / HR Personnel</b></p>
            </div>
            <div>
              <p>Noted by:</p>
              <br><br>
              <p><b>School Principal</b></p>
            </div>
          </div>
        </body>
      </html>
    `;

    printWindow.document.write(htmlContent);
    printWindow.document.close();
    
    // Trigger the print preview dialog once loaded
    printWindow.onload = function() {
      printWindow.focus();
      printWindow.print();
    };
}
// Render pending leave requests dynamically from localStorage (les_leave_requests)
function renderAdminPendingLeaves() {
  const container = document.getElementById('admin-pending-leave-container');
  const badge = document.getElementById('pending-leave-badge');
  const btnPendingTab = document.getElementById('btn-ad-leave-pending');
  
  if (!container) return;
  container.innerHTML = '';

  const leaveRequests = JSON.parse(localStorage.getItem('les_leave_requests')) || [];
  const pendingList = leaveRequests.filter(req => req.status === 'Pending');

  // Update badge and tab button counts
  if (badge) badge.innerText = `${pendingList.length} Pending Request${pendingList.length === 1 ? '' : 's'}`;
  if (btnPendingTab) btnPendingTab.innerText = `Pending Applications (${pendingList.length})`;

  if (pendingList.length === 0) {
    container.innerHTML = `
      <div class="p-8 bg-white rounded-2xl border border-gray-300 shadow-sm text-center text-gray-400 italic">
        <i class="fa-solid fa-inbox text-3xl mb-2 text-gray-300"></i>
        <p>No pending leave applications requiring school head review.</p>
      </div>
    `;
    return;
  }

  pendingList.forEach((req, index) => {
    const card = document.createElement('div');
    card.className = "p-5 bg-white rounded-2xl border border-gray-300 shadow-sm space-y-4";
    card.innerHTML = `
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b pb-3">
        <div>
          <p class="font-black text-slate-900 text-sm">${req.teacherName} <span class="font-normal text-gray-500">(${req.teacherId})</span></p>
          <p class="text-gray-600">Type: <strong class="text-blue-600">${req.leaveType} (${req.daysCount} Days)</strong> | Dates: ${req.dateRange}</p>
        </div>
        <span class="px-2.5 py-1 bg-amber-100 text-amber-800 rounded font-black text-[10px]">PENDING SCHOOL HEAD REVIEW</span>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="space-y-1">
          <p class="text-gray-500 uppercase font-bold">Reason for Leave:</p>
          <p class="text-gray-800 font-medium">${req.reason}</p>
        </div>
        <div class="space-y-1">
          <p class="text-gray-500 uppercase font-bold">Uploaded Medical Attachment:</p>
          <a href="#" onclick="alert('Opening attachment: ${req.attachment || 'None'}')" class="text-blue-600 font-bold hover:underline flex items-center gap-1.5">
            <i class="fa-solid fa-file-pdf text-red-500 text-sm"></i> ${req.attachment || 'Medical_Certificate.pdf'}
          </a>
        </div>
      </div>

      <div>
        <label class="block text-gray-700 uppercase mb-1 font-bold">Official Admin Remarks / Instructions</label>
        <input type="text" id="adminLeaveRemarks-${req.id}" placeholder="Enter notes or approval conditions..." class="w-full border border-gray-300 rounded-lg p-2.5 outline-none focus:ring-2 focus:ring-orange-400">
      </div>

      <div class="flex justify-end gap-2 pt-2">
        <button onclick="handleAdminLeaveAction('${req.id}', 'Disapproved')" class="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg transition">Disapprove</button>
        <button onclick="handleAdminLeaveAction('${req.id}', 'Approved')" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition">Approve & Sign</button>
      </div>
    `;
    container.appendChild(card);
  });
}

// Handle Admin Leave Approval / Disapproval actions
function handleAdminLeaveAction(requestId, actionStatus) {
  const remarksInput = document.getElementById(`adminLeaveRemarks-${requestId}`);
  const remarks = remarksInput ? remarksInput.value.trim() : "";
                                          
  let leaveRequests = JSON.parse(localStorage.getItem('les_leave_requests')) || [];
  let reqIndex = leaveRequests.findIndex(r => r.id === requestId);

  if (reqIndex !== -1) {
    leaveRequests[reqIndex].status = actionStatus;
    leaveRequests[reqIndex].adminRemarks = remarks;
    localStorage.setItem('les_leave_requests', JSON.stringify(leaveRequests));
  }

  alert(`Leave request has been successfully ${actionStatus.toUpperCase()}!`);
  renderAdminPendingLeaves();
}

// Handle Service Credit posting
function handlePostServiceCredit(event) {
  event.preventDefault();
  const teacherId = document.getElementById('service-credit-teacher-select').value;
  const type = document.getElementById('service-credit-type').value;
  const amount = parseFloat(document.getElementById('service-credit-amount').value) || 0;
  const memo = document.getElementById('service-credit-memo').value;

  if (!teacherId) {
    alert("Please select a valid teacher.");
    return;
  }

  let creditsLog = JSON.parse(localStorage.getItem('les_service_credits')) || [];
  creditsLog.push({
    id: 'SC-' + Date.now(),
    teacherId,
    type,
    amount,
    memo,
    datePosted: new Date().toLocaleDateString()
  });

  localStorage.setItem('les_service_credits', JSON.stringify(creditsLog));
  alert("Service credit adjustment successfully posted to teacher ledger and saved to LocalStorage!");
  
  document.getElementById('service-credit-memo').value = '';
}

/*Admin Leave & Service Credit Management Script*/ 


// 1. Switch between Admin Leave Management tabs (Pending, Credits, Calendar)

function switchAdminLeaveTab(tab) {
  const tabPending = document.getElementById('ad-leave-tab-pending');
  const tabCredits = document.getElementById('ad-leave-tab-credits');
  const tabCalendar = document.getElementById('ad-leave-tab-calendar');

  const btnPending = document.getElementById('btn-ad-leave-pending');
  const btnCredits = document.getElementById('btn-ad-leave-credits');
  const btnCalendar = document.getElementById('btn-ad-leave-calendar');

  // Hide all tabs
  if (tabPending) tabPending.classList.add('hidden');
  if (tabCredits) tabCredits.classList.add('hidden');
  if (tabCalendar) tabCalendar.classList.add('hidden');

  // Reset button styles to inactive
  const inactiveBtnClass = "px-4 py-2 bg-gray-200 text-gray-700 rounded-lg transition hover:bg-gray-300";
  const activeBtnClass = "px-4 py-2 bg-brand-orange text-white rounded-lg transition shadow-sm";

  if (btnPending) btnPending.className = inactiveBtnClass;
  if (btnCredits) btnCredits.className = inactiveBtnClass;
  if (btnCalendar) btnCalendar.className = inactiveBtnClass;

  // Show active tab and highlight button
  if (tab === 'pending') {
    if (tabPending) tabPending.classList.remove('hidden');
    if (btnPending) btnPending.className = activeBtnClass;
    renderAdminPendingLeaves(); // Refresh pending list on view
  } else if (tab === 'credits') {
    if (tabCredits) tabCredits.classList.remove('hidden');
    if (btnCredits) btnCredits.className = activeBtnClass;
    populateServiceCreditTeacherSelect(); // Populate registered teachers dropdown
  } else if (tab === 'calendar') {
    if (tabCalendar) tabCalendar.classList.remove('hidden');
    if (btnCalendar) btnCalendar.className = activeBtnClass;
  }
}

// 2. Render pending leave requests dynamically from localStorage (les_leave_requests)
function renderAdminPendingLeaves() {
  const container = document.getElementById('admin-pending-leave-container');
  const badge = document.getElementById('pending-leave-badge');
  const btnPendingTab = document.getElementById('btn-ad-leave-pending');
  
  if (!container) return;
  container.innerHTML = '';

  const leaveRequests = JSON.parse(localStorage.getItem('les_leave_requests')) || [];
  const pendingList = leaveRequests.filter(req => req.status === 'Pending');

  // Update badge and tab button counts dynamically
  if (badge) badge.innerText = `${pendingList.length} Pending Request${pendingList.length === 1 ? '' : 's'}`;
  if (btnPendingTab) {
    // Keep active styling state intact while updating text
    const isActive = !document.getElementById('ad-leave-tab-pending').classList.contains('hidden');
    btnPendingTab.className = isActive ? "px-4 py-2 bg-brand-orange text-white rounded-lg transition shadow-sm" : "px-4 py-2 bg-gray-200 text-gray-700 rounded-lg transition hover:bg-gray-300";
    btnPendingTab.innerText = `Pending Applications (${pendingList.length})`;
  }

  // Clean-state empty check
  if (pendingList.length === 0) {
    container.innerHTML = `
      <div class="p-8 bg-white rounded-2xl border border-gray-300 shadow-sm text-center text-gray-400 italic">
        <i class="fa-solid fa-inbox text-3xl mb-2 text-gray-300"></i>
        <p>No pending leave applications requiring school head review.</p>
      </div>
    `;
    return;
  }

  // Render cards for each pending request
  pendingList.forEach((req) => {
    const card = document.createElement('div');
    card.className = "p-5 bg-white rounded-2xl border border-gray-300 shadow-sm space-y-4";
    card.innerHTML = `
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b pb-3">
        <div>
          <p class="font-black text-slate-900 text-sm">${req.teacherName} <span class="font-normal text-gray-500">(${req.teacherId})</span></p>
          <p class="text-gray-600">Type: <strong class="text-blue-600">${req.leaveType} (${req.daysCount} Days)</strong> | Dates: ${req.dateRange}</p>
        </div>
        <span class="px-2.5 py-1 bg-amber-100 text-amber-800 rounded font-black text-[10px]">PENDING SCHOOL HEAD REVIEW</span>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="space-y-1">
          <p class="text-gray-500 uppercase font-bold">Reason for Leave:</p>
          <p class="text-gray-800 font-medium">${req.reason}</p>
        </div>
        <div class="space-y-1">
          <p class="text-gray-500 uppercase font-bold">Uploaded Medical Attachment:</p>
          <a href="#" onclick="alert('Opening attachment: ${req.attachment || 'None'}')" class="text-blue-600 font-bold hover:underline flex items-center gap-1.5">
            <i class="fa-solid fa-file-pdf text-red-500 text-sm"></i> ${req.attachment || 'Medical_Certificate.pdf'}
          </a>
        </div>
      </div>

      <div>
        <label class="block text-gray-700 uppercase mb-1 font-bold">Official Admin Remarks / Instructions</label>
        <input type="text" id="adminLeaveRemarks-${req.id}" placeholder="Enter notes or approval conditions..." class="w-full border border-gray-300 rounded-lg p-2.5 outline-none focus:ring-2 focus:ring-orange-400">
      </div>

      <div class="flex justify-end gap-2 pt-2">
        <button onclick="handleAdminLeaveAction('${req.id}', 'Disapproved')" class="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg transition">Disapprove</button>
        <button onclick="handleAdminLeaveAction('${req.id}', 'Approved')" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition">Approve & Sign</button>
      </div>
    `;
    container.appendChild(card);
  });
}

// 3. Handle Admin Approval / Disapproval actions with persistence
function handleAdminLeaveAction(requestId, actionStatus) {
  const remarksInput = document.getElementById(`adminLeaveRemarks-${requestId}`);
  const remarks = remarksInput ? remarksInput.value.trim() : "";

  let leaveRequests = JSON.parse(localStorage.getItem('les_leave_requests')) || [];
  let reqIndex = leaveRequests.findIndex(r => r.id === requestId);

  if (reqIndex !== -1) {
    leaveRequests[reqIndex].status = actionStatus;
    leaveRequests[reqIndex].adminRemarks = remarks;
    localStorage.setItem('les_leave_requests', JSON.stringify(leaveRequests));
  }

  alert(`Leave request has been successfully ${actionStatus.toUpperCase()}!`);
  renderAdminPendingLeaves();
}


// 5. Handle Service Credit adjustment posting to LocalStorage ledger
function populateServiceCreditTeacherSelect() {
  const selectElement = document.getElementById('serviceCreditTeacherSelect');
  if (!selectElement) return;

  const readArray = key => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(value) ? value : [];
    } catch (error) {
      return [];
    }
  };
  const teacherList = [];
  const seen = new Set();
  const addTeacher = (id, name) => {
    const teacherName = String(name || '').trim();
    const teacherId = String(id || teacherName).trim();
    if (!teacherName || !teacherId || seen.has(teacherId)) return;
    seen.add(teacherId);
    teacherList.push({ id: teacherId, name: teacherName });
  };

  readArray('les_teachers').forEach(teacher => addTeacher(teacher.id, teacher.fullname || teacher.name || teacher.fullName));
  readArray('les_users').forEach(user => {
    if (user.role === 'teacher' || !user.role) {
      addTeacher(user.id || user.email || user.name, user.name || user.fullName || user.fullname);
    }
  });
  readArray('les_leave_applications').forEach(application => {
    if (application.teacherName) addTeacher(application.teacherId || application.teacherName, application.teacherName);
  });

  selectElement.replaceChildren();
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = teacherList.length ? '-- Select DepEd Teacher --' : '-- No registered teachers found --';
  selectElement.appendChild(placeholder);
  teacherList.forEach(teacher => {
    const option = document.createElement('option');
    option.value = teacher.id;
    option.textContent = teacher.name;
    selectElement.appendChild(option);
  });
}

function handleServiceCreditAdjustment(event) {
  event.preventDefault();

  const teacherId = document.getElementById('serviceCreditTeacherSelect')?.value || '';
  const creditType = document.getElementById('leaveCreditTypeSelect')?.value || 'serviceCredits';
  const adjustmentType = document.getElementById('creditAdjustmentTypeInput')?.value || 'Add';
  const amount = parseFloat(document.getElementById('creditDaysInput')?.value) || 0;
  const memoRef = document.getElementById('creditMemoInput')?.value.trim() || '';

  if (!teacherId) {
    alert('Please select a teacher from the dropdown.');
    return;
  }
  if (amount <= 0) {
    alert('Please enter a valid number of days or hours.');
    return;
  }

  const creditTypeLabels = {
    serviceCredits: 'Service Credits',
    sickLeave: 'Sick Leave Credits',
    spl: 'SPL Remaining',
    vacationLeave: 'Vacation Credits'
  };
  if (!Object.prototype.hasOwnProperty.call(creditTypeLabels, creditType)) {
    alert('Please select a valid leave credit type.');
    return;
  }

  let teacherCredits;
  try {
    teacherCredits = JSON.parse(localStorage.getItem('les_teacher_credits') || 'null');
  } catch (error) {
    teacherCredits = null;
  }
  if (!teacherCredits || typeof teacherCredits !== 'object' || Array.isArray(teacherCredits)) {
    teacherCredits = { serviceCredits: 0, sickLeave: 0, spl: 0, vacationLeave: 0 };
  }
  const adding = adjustmentType.toLowerCase().includes('add');
  const currentCredits = Number(teacherCredits[creditType]) || 0;
  teacherCredits[creditType] = adding
    ? (creditType === 'spl' ? Math.min(3, currentCredits + amount) : currentCredits + amount)
    : Math.max(0, currentCredits - amount);

  try {
    localStorage.setItem('les_teacher_credits', JSON.stringify(teacherCredits));
    let notifications = JSON.parse(localStorage.getItem('les_teacher_notifications') || '[]');
    if (!Array.isArray(notifications)) notifications = [];
    notifications.unshift({
      id: 'notif_credit_' + Date.now(),
      teacherId,
      title: 'Leave Credits Adjusted 📊',
      message: `${amount} day(s) ${adding ? 'added to' : 'deducted from'} your ${creditTypeLabels[creditType]}. Ref: ${memoRef || 'Division Authority'}`,
      date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      read: false
    });
    localStorage.setItem('les_teacher_notifications', JSON.stringify(notifications));
  } catch (error) {
    alert('The service credit adjustment could not be saved.');
    return;
  }

  alert(`Successfully updated ${creditTypeLabels[creditType]}! Changes synced to Teacher Portal.`);
  event.target.reset();
  if (typeof populateServiceCreditTeacherSelect === 'function') populateServiceCreditTeacherSelect();
  if (typeof renderTeacherLeaveBalances === 'function') renderTeacherLeaveBalances();
  if (typeof renderTeacherDashboardNotifications === 'function') renderTeacherDashboardNotifications();
}

function handlePostServiceCredit(event) {
  handleServiceCreditAdjustment(event);
}
  // Modal controls and broadcast attachment handling
  let uploadedMemoFile = null;
  let uploadedMemoFileReadPromise = Promise.resolve();

  function openBroadcastMemoModal() {
    const modal = document.getElementById('broadcastMemoModal');
    if (modal) modal.classList.remove('hidden');
  }

  function closeBroadcastMemoModal() {
    const modal = document.getElementById('broadcastMemoModal');
    if (modal) modal.classList.add('hidden');
    clearSelectedFile();
  }

  function handleFileSelected(input) {
    const fileInfoContainer = document.getElementById('fileInfoContainer');
    const noFileChosenText = document.getElementById('noFileChosenText');
    const selectedFileName = document.getElementById('selectedFileName');
    const file = input.files && input.files[0];

    if (file) {
      uploadedMemoFile = null;
      selectedFileName.textContent = file.name;
      fileInfoContainer.classList.remove('hidden');
      noFileChosenText.classList.add('hidden');
      uploadedMemoFileReadPromise = new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = event => {
          uploadedMemoFile = { name: file.name, data: event.target.result };
          resolve(uploadedMemoFile);
        };
        reader.onerror = () => reject(new Error('The selected attachment could not be read.'));
        reader.readAsDataURL(file);
      });
    }
  }

  function clearSelectedFile() {
    const fileInput = document.getElementById('memoFileInput');
    const fileInfoContainer = document.getElementById('fileInfoContainer');
    const noFileChosenText = document.getElementById('noFileChosenText');

    if (fileInput) fileInput.value = '';
    if (fileInfoContainer) fileInfoContainer.classList.add('hidden');
    if (noFileChosenText) noFileChosenText.classList.remove('hidden');
    const selectedFileName = document.getElementById('selectedFileName');
    if (selectedFileName) selectedFileName.textContent = 'No file chosen';
    uploadedMemoFile = null;
    uploadedMemoFileReadPromise = Promise.resolve();
  }

  async function handleSaveBroadcastMemo(e) {
    e.preventDefault();

    const title = document.getElementById('memoTitleInput').value.trim();
    const priority = document.getElementById('memoPriorityInput').value;
    const target = document.getElementById('memoTargetInput').value;
    const content = document.getElementById('memoContentInput').value.trim();
    const fileInput = document.getElementById('memoFileInput');
    const broadcastType = document.getElementById('memoTypeInput')?.value || 'memo';

    try {
      if (fileInput && fileInput.files && fileInput.files[0] && !uploadedMemoFile) {
        await uploadedMemoFileReadPromise;
      }

      const attachment = uploadedMemoFile;
      const now = new Date();
      const formattedDate = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const newEntry = {
        id: 'entry_' + Date.now(),
        title,
        category: priority,
        priority,
        type: broadcastType,
        target,
        content,
        description: content,
        dueDate: formattedDate,
        date: formattedDate,
        datePosted: formattedDate,
        file: attachment,
        attachment: attachment ? attachment.name : '',
        attachmentData: attachment ? attachment.data : ''
      };
      const storageKey = broadcastType === 'activity'
        ? 'les_activities'
        : broadcastType === 'deliverable' ? 'les_deliverables' : 'les_memos';
      const entries = JSON.parse(localStorage.getItem(storageKey) || '[]');
      entries.unshift(newEntry);
      localStorage.setItem(storageKey, JSON.stringify(entries));

      e.target.reset();
      closeBroadcastMemoModal();
      if (typeof renderAdminMemos === 'function') renderAdminMemos();
      if (typeof renderTeacherMemos === 'function') renderTeacherMemos();
      if (typeof renderTeacherDashboardMemos === 'function') renderTeacherDashboardMemos();
      if (typeof renderTeacherDashboardActivities === 'function') renderTeacherDashboardActivities();
      if (typeof renderTeacherDashboardDeliverables === 'function') renderTeacherDashboardDeliverables();
      alert('Broadcast successfully published!');
      renderAdminMemos();
    } catch (error) {
      alert(error.message || 'The broadcast or attachment could not be saved. The file may be too large for browser storage.');
    }
  }

  function openMemoAttachment(memoId) {
    const storedMemos = JSON.parse(localStorage.getItem('les_memos')) || [];
    const memo = storedMemos.find(item => item.id === memoId);

    if (!memo || !memo.attachmentData) {
      alert("No file data available for preview.");
      return;
    }

    const win = window.open();
    if (!win) {
      alert("Please allow pop-ups to preview this attachment.");
      return;
    }

    win.document.title = memo.attachment || "Memo Attachment";
    win.document.body.style.cssText = "margin:0;background:#eee;height:100vh";
    const iframe = win.document.createElement('iframe');
    iframe.src = memo.attachmentData;
    iframe.title = memo.attachment || "Memo Attachment";
    iframe.style.cssText = "width:100%;height:100%;border:none";
    win.document.body.appendChild(iframe);
  }

  // Retract / delete memo from localStorage
  function retractMemo(memoId) {
    if (confirm("Are you sure you want to retract and delete this memorandum?")) {
      let memos = JSON.parse(localStorage.getItem('les_memos')) || [];
      memos = memos.filter(m => m.id !== memoId);
      localStorage.setItem('les_memos', JSON.stringify(memos));
      
      renderAdminMemos();
      alert("Memorandum has been successfully retracted.");
    }
  }

  // Global Active Teacher Tracking
  window.currentLoggedTeacherId = window.currentLoggedTeacherId || '';

// Initialize & Refresh Dashboard Data
function initTeacherDashboard() {
  startLiveClock();
  renderTeacherDashboardHeader();
  renderTeacherDashboardStats();
  renderTeacherDashboardMemos();
  renderTeacherDashboardActivities();
  renderTeacherDashboardNotifications();
}

// 1. Live Clock Engine
function startLiveClock() {
  function updateTime() {
    const now = new Date();
    const clockEl = document.getElementById('live-clock');
    const dateEl = document.getElementById('live-date');
    const dayEl = document.getElementById('live-day');

    if (clockEl) {
      clockEl.innerText = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    if (dateEl) {
      dateEl.innerText = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }
    if (dayEl) {
      dayEl.innerText = now.toLocaleDateString('en-US', { weekday: 'long' });
    }
  }
  updateTime();
  setInterval(updateTime, 1000);
}

// 2. Personal Profile Header
function renderTeacherDashboardHeader() {
  const storedTeachers = JSON.parse(localStorage.getItem('les_teachers')) || [];
  const currentTeacher = storedTeachers.find(t => t.id === window.currentLoggedTeacherId) || storedTeachers[0];

  const welcomeHeading = document.getElementById('teacher-welcome-heading');
  const positionEl = document.getElementById('teacher-portal-position');
  const stationEl = document.getElementById('teacher-portal-station');

  if (currentTeacher) {
    if (welcomeHeading) welcomeHeading.innerText = `Good Morning, ${currentTeacher.fullname}!`;
    if (positionEl) positionEl.innerText = `${currentTeacher.position || 'Faculty Member'} • Active Status`;
    if (stationEl) stationEl.innerText = currentTeacher.station || 'Longos Elementary School';
  }
}

// 3. Dynamic Stats (Leave requests & Memos calculation)
function renderTeacherDashboardStats() {
  const leaves = JSON.parse(localStorage.getItem('les_leave_requests')) || [];
  const memos = JSON.parse(localStorage.getItem('les_memos')) || [];
  const credits = JSON.parse(localStorage.getItem('les_service_credits')) || [];

  // Filter personal pending leave requests
  const myLeaves = leaves.filter(l => l.teacherId === window.currentLoggedTeacherId || l.teacherName?.includes('Ariane'));
  const pendingCount = myLeaves.filter(l => l.status === 'Pending').length;

  const pendingEl = document.getElementById('teacher-stat-pending-leaves');
  const leaveSubtext = document.getElementById('teacher-stat-leave-subtext');
  if (pendingEl) pendingEl.innerText = `${pendingCount} Pending`;
  if (leaveSubtext) leaveSubtext.innerText = pendingCount > 0 ? 'CS Form 6 Processing' : 'All Requests Processed';

  // Memos calculation
  const memosCountEl = document.getElementById('teacher-stat-memos-count');
  const memosSubtextEl = document.getElementById('teacher-stat-memos-subtext');
  if (memosCountEl) memosCountEl.innerText = `${memos.length} Total`;
  if (memosSubtextEl) memosSubtextEl.innerText = `${memos.length} Published`;

  // Service Credits calculation
  const myCredit = credits.find(c => c.teacherId === window.currentLoggedTeacherId);
  const creditsEl = document.getElementById('teacher-stat-credits');
  if (creditsEl) creditsEl.innerText = `${myCredit ? myCredit.balance : 0} Days`;
}

// 4. Real-Time School Memos List (from les_memos)
function renderTeacherDashboardMemos() {
  const container = document.getElementById('dashboard-memo-preview');
  if (!container) return;

  let memos = [];
  try {
    const storedMemos = JSON.parse(localStorage.getItem('les_memos') || '[]');
    if (Array.isArray(storedMemos)) memos = storedMemos;
  } catch (error) {
    memos = [];
  }

  if (memos.length === 0) {
    container.innerHTML = `
      <div class="p-2 bg-white rounded border border-gray-200 text-gray-400 italic">
        No recent memos.
      </div>`;
    return;
  }

  const badgeStyles = {
    important: 'bg-red-50 text-red-700 border-red-200',
    routine: 'bg-blue-50 text-blue-700 border-blue-200',
    general: 'bg-gray-100 text-gray-700 border-gray-300'
  };
  container.replaceChildren();

  // Admin prepends new memos, so the first entries are the most recent.
  memos.slice(0, 3).forEach(memo => {
    const category = String(memo.category || 'General');
    const badgeStyle = badgeStyles[category.trim().toLowerCase()] || badgeStyles.general;
    const card = document.createElement('div');
    card.className = 'p-2 bg-white rounded border border-gray-200 shadow-sm space-y-1';

    const heading = document.createElement('div');
    heading.className = 'flex justify-between items-center gap-2';
    const title = document.createElement('span');
    title.className = 'font-bold text-slate-800 truncate max-w-[130px]';
    title.textContent = memo.title || 'Untitled Memo';
    const badge = document.createElement('span');
    badge.className = `text-[9px] px-1.5 py-0.5 rounded border font-bold uppercase ${badgeStyle}`;
    badge.textContent = category;
    heading.append(title, badge);

    const content = document.createElement('p');
    content.className = 'text-[11px] text-gray-600 line-clamp-1';
    content.textContent = memo.content || memo.description || '';
    const date = document.createElement('p');
    date.className = 'text-[9px] text-gray-400';
    date.textContent = memo.date || memo.datePosted || 'Recent';

    card.append(heading, content, date);
    container.appendChild(card);
  });
}

function readDashboardRecords(key) {
  try {
    const records = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(records) ? records : [];
  } catch (error) {
    return [];
  }
}

function makeDashboardRecordCard(record, kind, compact) {
  const isActivity = kind === 'activity';
  const label = String(isActivity ? (record.category || 'Event') : (record.status || 'Pending'));
  const normalized = label.toLowerCase();
  let badgeStyle = isActivity ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-amber-50 text-amber-700 border-amber-200';
  if (isActivity && normalized === 'meeting') badgeStyle = 'bg-purple-50 text-purple-700 border-purple-200';
  else if (normalized === 'urgent') badgeStyle = 'bg-red-50 text-red-700 border-red-200';
  else if (!isActivity && normalized === 'completed') badgeStyle = 'bg-emerald-50 text-emerald-700 border-emerald-200';

  const card = document.createElement('div');
  card.className = compact ? 'p-2 bg-white rounded border border-gray-200 shadow-sm space-y-1' : 'p-4 bg-white rounded-xl border border-gray-200 shadow-sm space-y-2';
  const heading = document.createElement('div');
  heading.className = 'flex justify-between items-center gap-2';
  const title = document.createElement(compact ? 'span' : 'h4');
  title.className = compact ? 'font-bold text-slate-800 truncate max-w-[130px]' : 'font-bold text-slate-800 text-sm';
  title.textContent = record.title || (isActivity ? 'Untitled Activity' : 'Untitled Deliverable');
  const badge = document.createElement('span');
  badge.className = `${compact ? 'text-[9px] px-1.5 py-0.5' : 'text-[9px] px-2 py-0.5'} rounded border font-bold uppercase shrink-0 ${badgeStyle}`;
  badge.textContent = label;
  heading.append(title, badge);

  const description = document.createElement('p');
  description.className = compact ? 'text-[11px] text-gray-600 line-clamp-1' : 'text-xs text-gray-600 whitespace-pre-line leading-relaxed';
  description.textContent = record.description || '';
  const date = document.createElement('p');
  date.className = isActivity ? (compact ? 'text-[9px] text-gray-400' : 'text-[10px] text-gray-400') : (compact ? 'text-[9px] text-amber-600 font-semibold' : 'text-[10px] text-amber-700 font-bold');
  date.textContent = isActivity
    ? (compact ? (record.date || 'Scheduled') : `Date: ${record.date || 'Scheduled'}`)
    : `${compact ? 'Due' : 'Deadline'}: ${record.dueDate || 'TBD'}`;
  card.append(heading, description, date);
  return card;
}

function renderTeacherDashboardActivities() {
  const container = document.getElementById('dashboard-activities-preview');
  if (!container) return;
  const activities = readDashboardRecords('les_activities');
  container.replaceChildren();
  if (!activities.length) {
    const empty = document.createElement('div');
    empty.className = 'p-2 bg-white rounded border border-gray-200 text-gray-400 italic';
    empty.textContent = 'No upcoming activities.';
    container.appendChild(empty);
    return;
  }
  activities.slice(0, 2).forEach(item => container.appendChild(makeDashboardRecordCard(item, 'activity', true)));
}

function openActivitiesModal() {
  const modal = document.getElementById('school-activities-modal');
  if (modal) { modal.classList.remove('hidden'); renderModalActivities(); }
}

function closeActivitiesModal() {
  const modal = document.getElementById('school-activities-modal');
  if (modal) modal.classList.add('hidden');
}

function renderModalActivities() {
  const container = document.getElementById('modal-all-activities-container');
  if (!container) return;
  const activities = readDashboardRecords('les_activities');
  container.replaceChildren();
  if (!activities.length) {
    const empty = document.createElement('div');
    empty.className = 'p-4 bg-white rounded-lg border border-gray-200 text-gray-400 italic text-center';
    empty.textContent = 'No upcoming activities posted.';
    container.appendChild(empty);
    return;
  }
  activities.forEach(item => container.appendChild(makeDashboardRecordCard(item, 'activity', false)));
}

function renderTeacherDashboardDeliverables() {
  const container = document.getElementById('dashboard-deliverables-preview');
  if (!container) return;
  const deliverables = readDashboardRecords('les_deliverables');
  container.replaceChildren();
  if (!deliverables.length) {
    const empty = document.createElement('div');
    empty.className = 'p-2 bg-white rounded border border-gray-200 text-gray-400 italic';
    empty.textContent = 'No pending deliverables.';
    container.appendChild(empty);
    return;
  }
  deliverables.slice(0, 2).forEach(item => container.appendChild(makeDashboardRecordCard(item, 'deliverable', true)));
}

function openDeliverablesModal() {
  const modal = document.getElementById('school-deliverables-modal');
  if (modal) { modal.classList.remove('hidden'); renderModalDeliverables(); }
}

function closeDeliverablesModal() {
  const modal = document.getElementById('school-deliverables-modal');
  if (modal) modal.classList.add('hidden');
}

function renderModalDeliverables() {
  const container = document.getElementById('modal-all-deliverables-container');
  if (!container) return;
  const deliverables = readDashboardRecords('les_deliverables');
  container.replaceChildren();
  if (!deliverables.length) {
    const empty = document.createElement('div');
    empty.className = 'p-4 bg-white rounded-lg border border-gray-200 text-gray-400 italic text-center';
    empty.textContent = 'No deliverables posted yet.';
    container.appendChild(empty);
    return;
  }
  deliverables.forEach(item => container.appendChild(makeDashboardRecordCard(item, 'deliverable', false)));
}

// Preferences LocalStorage helper
function saveTeacherPreference(key, value) {
  try { localStorage.setItem(`teacherPreference:${key}`, String(value)); } catch (e) {}
}

function loadTeacherPreferences() {
  try {
    const prefs = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('teacherPreference:')) {
        prefs[key.replace('teacherPreference:', '')] = localStorage.getItem(key);
      }
    }
    return prefs;
  } catch (e) {
    return {};
  }
  
}

function renderTeacherDashboardOverview() {
  // 1. Render latest Memos preview from les_memos
  const memoContainer = document.getElementById('dashboard-memo-preview');
  if (memoContainer) {
    memoContainer.innerHTML = '';
    const memos = JSON.parse(localStorage.getItem('les_memos')) || [];
    
    if (memos.length === 0) {
      memoContainer.innerHTML = `<div class="p-2 bg-white rounded border border-gray-200 text-gray-400 italic">No active memos broadcasted.</div>`;
    } else {
      // Show top 2 memos
      memos.slice(0, 2).forEach(m => {
        const item = document.createElement('div');
        item.className = "p-2 bg-white rounded border border-gray-200 shadow-sm";
        item.innerHTML = `
          <p class="font-bold text-slate-800 truncate">${m.title}</p>
          <p class="text-[10px] text-gray-500">${m.target} • ${m.datePosted}</p>
        `;
        memoContainer.appendChild(item);
      });
    }
  }

  // 2. Render pending leave count from les_leave_requests
  const leaveCountEl = document.getElementById('dash-pending-leave-count');
  if (leaveCountEl) {
    const leaveRequests = JSON.parse(localStorage.getItem('les_leave_requests')) || [];
    const pendingCount = leaveRequests.filter(r => r.status === 'Pending').length;
    leaveCountEl.innerText = `${pendingCount} Request${pendingCount === 1 ? '' : 's'}`;
  }
}
// ================= UNIFIED REAL-TIME CALENDAR & SCHEDULE ENGINE =================
let calendarDate = new Date();

document.addEventListener('DOMContentLoaded', () => {
  renderRealtimeCalendar();
  loadSavedSchedules();
});

function renderRealtimeCalendar() {
  const monthYearHeader = document.getElementById('currentMonthYear');
  const daysGrid = document.getElementById('calendarDaysGrid');
  if (!monthYearHeader || !daysGrid) return;

  const today = new Date();
  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  monthYearHeader.textContent = `${monthNames[month]} ${year}`;

  const firstDayIndex = new Date(year, month, 1).getDay();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const prevMonthTotalDays = new Date(year, month, 0).getDate();
  daysGrid.innerHTML = '';

  for (let x = firstDayIndex; x > 0; x--) {
    const dayCell = document.createElement('span');
    dayCell.className = 'py-1.5 text-gray-300 select-none';
    dayCell.textContent = prevMonthTotalDays - x + 1;
    daysGrid.appendChild(dayCell);
  }

  for (let i = 1; i <= totalDays; i++) {
    const dayCell = document.createElement('span');
    const isToday = i === today.getDate() && month === today.getMonth() && year === today.getFullYear();
    if (isToday) {
      dayCell.className = 'relative py-1.5 bg-brand-orange text-white font-bold rounded-lg cursor-pointer shadow-sm flex items-center justify-center';
      dayCell.innerHTML = `${i} <span class="absolute bottom-0.5 w-1 h-1 bg-white rounded-full"></span>`;
    } else {
      dayCell.className = 'py-1.5 text-slate-700 hover:bg-orange-50 hover:text-brand-orange rounded-lg transition cursor-pointer';
      dayCell.textContent = i;
    }
    daysGrid.appendChild(dayCell);
  }

  const totalGridCells = firstDayIndex + totalDays;
  const nextDaysNeeded = totalGridCells % 7 === 0 ? 0 : 7 - (totalGridCells % 7);
  for (let j = 1; j <= nextDaysNeeded; j++) {
    const dayCell = document.createElement('span');
    dayCell.className = 'py-1.5 text-gray-300 select-none';
    dayCell.textContent = j;
    daysGrid.appendChild(dayCell);
  }
}

function changeMonth(direction) {
  calendarDate = new Date(
    calendarDate.getFullYear(),
    calendarDate.getMonth() + direction,
    1
  );
  renderRealtimeCalendar();
}

function openScheduleModal() {
  const modal = document.getElementById('scheduleModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }
}

function closeScheduleModal() {
  const modal = document.getElementById('scheduleModal');
  if (modal) {
    modal.classList.remove('flex');
    modal.classList.add('hidden');
  }
}

function renderTeacherPortalPayroll() {
  const DEFAULT_PAYROLL_DATA = {
    basicPay: 0,
    allowances: 0,
    grossPay: 0,
    deductions: 0,
    netPay: 0,
    periodLabel: 'No payslip generated yet',
    gsisLife: 0,
    philhealth: 0,
    pagibig: 0,
    bir: 0,
    gsisEduLoan: 0
  };

  function formatPeso(amount) {
    const num = Number(amount ?? 0);
    return `₱${Number.isFinite(num) ? num : 0}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      .replace(/(\.\d+)?$/, match => {
        const parsed = Number(num || 0);
        return parsed.toLocaleString('en-PH', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        });
      });
  }

  const formatCurrency = amount => {
    const num = Number(amount);
    const safe = Number.isFinite(num) ? num : 0;
    return `₱${safe.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  };

  const parseAmount = val => {
    const cleaned = parseFloat(String(val ?? '').replace(/[^0-9.-]/g, ''));
    return Number.isFinite(cleaned) ? cleaned : 0;
  };

  let sessionUser = {};
  try {
    sessionUser = JSON.parse(localStorage.getItem('les_current_user') || '{}') || {};
  } catch (error) {
    sessionUser = {};
  }

  const currentUserId = sessionUser.id || sessionUser.teacherId || sessionUser.employee_id || '';

  let savedProfile = null;
  try {
    savedProfile = JSON.parse(localStorage.getItem('les_teacher_salary_profile') || 'null');
  } catch (error) {
    savedProfile = null;
  }

  let matchedTeacher = null;
  try {
    const teachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    if (Array.isArray(teachers) && currentUserId) {
      matchedTeacher =
        teachers.find(t => String(t.id || t.teacherId || t.employee_id || '') === String(currentUserId)) || null;
    }
  } catch (error) {
    matchedTeacher = null;
  }

  // Gamitin ang savedProfile kung tugma sa naka-login na teacher o kung walang naka-set na teacherId sa profile
  const activeProfile =
    savedProfile && (!savedProfile.teacherId || !currentUserId || String(savedProfile.teacherId) === String(currentUserId))
      ? savedProfile
      : {};

  const gsisLife = parseAmount(activeProfile.gsisLife ?? matchedTeacher?.gsisLife ?? sessionUser.gsisLife ?? 0);
  const philhealth = parseAmount(activeProfile.philhealth ?? matchedTeacher?.philhealth ?? sessionUser.philhealth ?? 0);
  const pagibig = parseAmount(activeProfile.pagibig ?? matchedTeacher?.pagibig ?? sessionUser.pagibig ?? 0);
  const bir = parseAmount(activeProfile.bir ?? matchedTeacher?.bir ?? sessionUser.bir ?? 0);
  const gsisEduLoan = parseAmount(activeProfile.gsisEduLoan ?? matchedTeacher?.gsisEduLoan ?? sessionUser.gsisEduLoan ?? 0);

  const computedDeductions = gsisLife + philhealth + pagibig + bir + gsisEduLoan;
  const hasSavedProfile = Object.keys(activeProfile).length > 0;

  const grossPay = hasSavedProfile
    ? parseAmount(activeProfile.basicSalary ?? activeProfile.grossSalary ?? 0)
    : parseAmount(sessionUser.grossPay ?? matchedTeacher?.grossSalary ?? DEFAULT_PAYROLL_DATA.grossPay);

  const totalDeductions = hasSavedProfile
    ? computedDeductions
    : parseAmount(sessionUser.deductions ?? computedDeductions ?? DEFAULT_PAYROLL_DATA.deductions);

  const netPay = hasSavedProfile
    ? grossPay - totalDeductions
    : parseAmount(sessionUser.netPay ?? (grossPay - totalDeductions));

  const nameEl = document.getElementById('payroll-teacher-name');
  const paygradeEl = document.getElementById('payroll-paygrade');

  if (nameEl) {
    nameEl.textContent =
      sessionUser.name ||
      sessionUser.fullName ||
      sessionUser.fullname ||
      matchedTeacher?.fullname ||
      matchedTeacher?.name ||
      'Teacher User';
  }

  if (paygradeEl) {
    paygradeEl.textContent =
      activeProfile.paygrade ||
      matchedTeacher?.salaryGrade ||
      sessionUser.paygrade ||
      sessionUser.periodLabel ||
      DEFAULT_PAYROLL_DATA.periodLabel;
  }

  const setCurrency = (id, amount) => {
    const element = document.getElementById(id);
    if (element) element.textContent = formatCurrency(amount);
  };

  setCurrency('payroll-basic-pay', activeProfile.basicSalary ?? sessionUser.basicPay ?? grossPay);
  setCurrency('payroll-allowances', sessionUser.allowances ?? DEFAULT_PAYROLL_DATA.allowances);
  setCurrency('payroll-gross', grossPay);
  setCurrency('payroll-deductions', totalDeductions);
  setCurrency('payroll-net', netPay);

  const footerTotalEl = document.getElementById('teacherPortalFooterTotal');
  if (footerTotalEl) footerTotalEl.textContent = formatCurrency(totalDeductions);

  const tableBody = document.getElementById('teacherPortalDeductionsTable');
  if (tableBody) {
    const rows = [
      ['GSIS Life & Retirement (9%)', 'Statutory Obligation', gsisLife],
      ['PhilHealth Contribution', 'Statutory Obligation', philhealth],
      ['Pag-IBIG Contribution', 'Statutory Obligation', pagibig],
      ['BIR Withholding Tax', 'Statutory Obligation', bir],
      ['GSIS Educational Loan', 'Other Deductions / Loan', gsisEduLoan]
    ];
    tableBody.innerHTML = rows
      .map(
        ([item, classification, amount]) => `
      <tr>
        <td class="p-3 font-bold text-gray-900">${item}</td>
        <td class="p-3 text-gray-500">${classification}</td>
        <td class="p-3 text-right text-gray-900 font-bold">${formatCurrency(amount)}</td>
      </tr>
    `
      )
      .join('');
  }
}

window.renderTeacherPortalPayroll = renderTeacherPortalPayroll;
window.renderTeacherPayroll = renderTeacherPortalPayroll;

function downloadOfficialPayslipPDF() {
  alert('Downloading Official DepEd Payslip PDF for October 2026...');
}

function viewPayslipPDF(period) {
  alert(`Opening Official Payslip PDF archive for ${period}...`);
}

// Automatically invoke on load
document.addEventListener('DOMContentLoaded', () => {
  renderTeacherPayroll();
});

// Save schedule item with LocalStorage persistence
function saveScheduleItem() {
  const titleInput = document.getElementById('schedTitleInput');
  const startInput = document.getElementById('schedStartInput');
  const endInput = document.getElementById('schedEndInput');
  
  if (!titleInput || !titleInput.value.trim()) {
    alert('Please enter an activity title.');
    return;
  }

  const newItem = {
    title: titleInput.value.trim(),
    start: startInput.value.trim() || '8:00 AM',
    end: endInput.value.trim() || '9:00 AM'
  };

  let schedules = JSON.parse(localStorage.getItem('les_teacher_schedules')) || [];
  schedules.push(newItem);
  localStorage.setItem('les_teacher_schedules', JSON.stringify(schedules));

  titleInput.value = '';
  startInput.value = '';
  endInput.value = '';
  closeScheduleModal();
  loadSavedSchedules();
}

// Load schedules from LocalStorage into the UI
function loadSavedSchedules() {
  const itemList = document.getElementById('scheduleItemList');
  if (!itemList) return;
  itemList.innerHTML = '';

  const schedules = JSON.parse(localStorage.getItem('les_teacher_schedules')) || [];

  if (schedules.length === 0) {
    itemList.innerHTML = `<p class="text-gray-400 text-center py-2 italic">No schedule items added.</p>`;
    return;
  }

  schedules.forEach(item => {
    const schedCard = document.createElement('div');
    schedCard.className = 'flex justify-between items-center bg-gray-50 border border-gray-100 p-3 rounded-xl transition hover:bg-orange-50/40';
    
    const timeBlock = document.createElement('div');
    timeBlock.className = 'font-bold text-slate-500 text-[11px] leading-tight';
    timeBlock.append(document.createTextNode(item.start));
    timeBlock.appendChild(document.createElement('br'));
    
    const endTime = document.createElement('span');
    endTime.className = 'text-gray-400 font-normal';
    endTime.textContent = item.end;
    timeBlock.appendChild(endTime);
    
    const title = document.createElement('div');
    title.className = 'font-bold text-slate-900 text-right';
    title.textContent = item.title;
    
    schedCard.append(timeBlock, title);
    itemList.appendChild(schedCard);
  });
}

function openViewDetailsModal() {
  const modal = document.getElementById('viewDetailsModal');
  const container = document.getElementById('detailedScheduleContainer');
  if (!modal || !container) return;

  container.innerHTML = '';
  const schedules = JSON.parse(localStorage.getItem('les_teacher_schedules')) || [];

  if (schedules.length === 0) {
    const emptyMessage = document.createElement('p');
    emptyMessage.className = 'text-gray-400 text-center py-4 italic';
    emptyMessage.textContent = 'No scheduled activities for today.';
    container.appendChild(emptyMessage);
  } else {
    schedules.forEach(item => {
      const card = document.createElement('div');
      card.className = 'flex justify-between items-center bg-gray-50 border border-gray-200 p-3 rounded-xl';
      card.innerHTML = `
        <div class="font-bold text-slate-500 text-[11px] leading-tight">
          ${item.start}<br><span class="text-gray-400 font-normal">${item.end}</span>
        </div>
        <div class="font-bold text-slate-900 text-right">${item.title}</div>
      `;
      container.appendChild(card);
    });
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeViewDetailsModal() {
  const modal = document.getElementById('viewDetailsModal');
  if (modal) {
    modal.classList.remove('flex');
    modal.classList.add('hidden');
  }
}
// Admin memo render
  function renderAdminMemos() { 
    const container = document.getElementById('admin-memo-container');
    if (!container) return; 

    const readBroadcasts = key => {
      try {
        const records = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(records) ? records : [];
      } catch (error) {
        return [];
      }
    };
    const memos = readBroadcasts('les_memos');
    const activities = readBroadcasts('les_activities');
    const deliverables = readBroadcasts('les_deliverables');
  
  // Merge all for the admin view, or just show memos depending on how you structure it
  const allBroadcasts = [...memos, ...activities, ...deliverables];

  if (allBroadcasts.length === 0) {
    container.innerHTML = `
      <div class="p-8 text-center text-gray-400 italic bg-white rounded-xl border border-gray-200">
        <i class="fa-solid fa-bullhorn text-2xl mb-2 text-gray-300 block"><span></span></i>
        No active or broadcasted memoranda found. Click "Broadcast New Memo" to dispatch circulars.
      </div>`;
    return;
  }

  let html = '';
  allBroadcasts.forEach((item, index) => {
    let badgeColor = 'bg-blue-50 text-blue-700 border-blue-200';
    if (item.category === 'URGENT') badgeColor = 'bg-red-50 text-red-700 border-red-200';
    if (item.category === 'IMPORTANT') badgeColor = 'bg-amber-50 text-amber-700 border-amber-200';

    html += `
      <div class="p-4 bg-white rounded-xl border border-gray-200 shadow-sm flex justify-between items-start">
        <div class="space-y-1">
          <div class="flex items-center gap-2">
            <h4 class="font-bold text-slate-800 text-sm">${item.title}</h4>
            <span class="text-[9px] px-2 py-0.5 rounded border font-bold uppercase ${badgeColor}">${item.category || 'ROUTINE'}</span>
            <span class="text-[9px] px-2 py-0.5 rounded border bg-gray-100 text-gray-600 font-bold uppercase">Type: ${item.type || 'memo'}</span>
          </div>
          <p class="text-xs text-gray-600 whitespace-pre-line">${item.content || item.description || ''}</p>
          <p class="text-[10px] text-gray-400">Target: ${item.target || 'All'} | Date: ${item.date || 'Recent'}</p>
        </div>
        <button onclick="deleteBroadcastItem('${item.id}', '${item.type}')" class="text-red-500 hover:text-red-700 p-1.5 transition text-xs font-bold flex items-center gap-1" title="Delete">
          <i class="fa-solid fa-trash"></i>
        </button>
      </div>
    `;
  });

  container.innerHTML = html;
}

// Optional delete function to clean up items
function deleteBroadcastItem(id, type) {
  if (!confirm('Are you sure you want to delete this broadcast item?')) return;
  
  let key = 'les_memos';
  if (type === 'activity') key = 'les_activities';
  if (type === 'deliverable') key = 'les_deliverables';

  let items = JSON.parse(localStorage.getItem(key)) || [];
  items = items.filter(item => item.id !== id);
  localStorage.setItem(key, JSON.stringify(items));

  renderAdminMemos(); 
  }
   // Live clock and date update interval
    setInterval(() => {
      const now = new Date();
      let h = now.getHours();
      const m = String(now.getMinutes()).padStart(2, '0');
      const ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      const clockEl = document.getElementById('live-clock');
      if(clockEl) clockEl.innerText = `${h}:${m} ${ampm}`;

      const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      
      const dateEl = document.getElementById('live-date');
      if(dateEl) dateEl.innerText = `${months[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;
      
      const dayEl = document.getElementById('live-day');
      if(dayEl) dayEl.innerText = days[now.getDay()];
    }, 1000);

let liveClockInterval = null;

function updateLiveClock() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const dateStr = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const elTime = document.getElementById('live-clock-time');
  const elDate = document.getElementById('live-clock-date');
  if (elTime) elTime.textContent = timeStr;
  if (elDate) elDate.textContent = dateStr;
}

function openWebClockModal() {
  const modal = document.getElementById('webClockModal');
  if (modal) modal.classList.remove('hidden');
  updateLiveClock();
  if (!liveClockInterval) liveClockInterval = setInterval(updateLiveClock, 1000);
}

function closeWebClockModal() {
  const modal = document.getElementById('webClockModal');
  if (modal) modal.classList.add('hidden');
  if (liveClockInterval) {
    clearInterval(liveClockInterval);
    liveClockInterval = null;
  }
}

function performClockAction(actionType) {
  const now = new Date();
  const dateKey = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  let logs;
  try {
    logs = JSON.parse(localStorage.getItem('les_dtr_logs') || '{}');
  } catch (error) {
    logs = {};
  }
  if (!logs || Array.isArray(logs) || typeof logs !== 'object') logs = {};
  if (!logs[dateKey] || typeof logs[dateKey] !== 'object') {
    logs[dateKey] = { amIn: '—', amOut: '—', pmIn: '—', pmOut: '—', lateMins: 0, status: 'Present' };
  }

  const actionFields = { am_in: 'amIn', am_out: 'amOut', pm_in: 'pmIn', pm_out: 'pmOut' };
  const field = actionFields[actionType];
  if (!field) return;
  logs[dateKey][field] = timeStr;
  localStorage.setItem('les_dtr_logs', JSON.stringify(logs));
  dtrLogs = logs;
  alert(`Successfully recorded ${actionType.replace('_', ' ').toUpperCase()} at ${timeStr}`);
  closeWebClockModal();
  renderTeacherAttendanceView();
}

// Function para basahin ang totoong credits mula sa LocalStorage
function renderTeacherLeaveBalances() {
  // Default leave credit balances
  const DEFAULT_LEAVE_CREDITS = {
    serviceCredits: 0,
    sickLeaveCredits: 0,
    splRemaining: 0,
    vacationCredits: 0
  };

  let storedCredits = {};
  try {
    storedCredits = JSON.parse(localStorage.getItem('les_teacher_credits')) || {};
  } catch (error) {
    storedCredits = {};
  }
  const teacherLeave = { ...DEFAULT_LEAVE_CREDITS, ...storedCredits };

  const serviceCredits = Number(teacherLeave.serviceCredits ?? 0).toFixed(1);
  const sickLeaveCredits = Number(teacherLeave.sickLeaveCredits ?? teacherLeave.sickLeave ?? 0).toFixed(1);
  const vacationCredits = Number(teacherLeave.vacationCredits ?? teacherLeave.vacationLeave ?? 0).toFixed(1);
  const splRemaining = Number(teacherLeave.splRemaining ?? teacherLeave.spl ?? 0);

  const elService = document.getElementById('balance-service-credits');
  const elSick = document.getElementById('balance-sick-leave');
  const elSpl = document.getElementById('balance-spl');
  const elVacation = document.getElementById('balance-vacation');

  if (elService) elService.textContent = `${serviceCredits} Days`;
  if (elSick) elSick.textContent = `${sickLeaveCredits} Days`;
  if (elSpl) elSpl.textContent = `${splRemaining} / 3 Days`;
  if (elVacation) elVacation.textContent = `${vacationCredits} Days`;
}

// Siguraduhing tumatakaw ito pag-load ng page
document.addEventListener('DOMContentLoaded', () => {
  renderTeacherLeaveBalances();
});

function handleServiceCreditAdjustment(e) {
  e.preventDefault();

  const teacherId = document.getElementById('serviceCreditTeacherSelect').value;
  const creditType = document.getElementById('leaveCreditTypeSelect').value; // 'serviceCredits', 'sickLeave', 'spl', 'vacationLeave'
  const adjustmentAction = document.getElementById('creditAdjustmentTypeInput').value; // 'Add' or 'Deduct'
  const amount = parseFloat(document.getElementById('creditDaysInput').value) || 0;
  const memoRef = document.getElementById('creditMemoInput').value.trim();

  if (!teacherId) {
    alert('Please select a teacher first.');
    return;
  }

  if (amount <= 0) {
    alert('Please enter a valid number of days or hours.');
    return;
  }

  // Kunin ang kasalukuyang credits
  let teacherCredits = JSON.parse(localStorage.getItem('les_teacher_credits')) || {
    serviceCredits: 0,
    sickLeave: 15,
    spl: 3,
    vacationLeave: 15
  };

  let isAdd = adjustmentAction.includes('Add') || adjustmentAction.toLowerCase().includes('add');

  // I-update ang tamang field
  if (creditType === 'spl') {
    let currentSpl = teacherCredits.spl || 0;
    teacherCredits.spl = isAdd ? Math.min(3, currentSpl + amount) : Math.max(0, currentSpl - amount);
  } else {
    let currentVal = teacherCredits[creditType] || 0;
    teacherCredits[creditType] = isAdd ? currentVal + amount : Math.max(0, currentVal - amount);
  }

  // I-save pabalik sa LocalStorage
  localStorage.setItem('les_teacher_credits', JSON.stringify(teacherCredits));

  // Magdagdag ng notification sa guro
  let notifications = JSON.parse(localStorage.getItem('les_teacher_notifications')) || [];
  const creditTypeLabels = {
    serviceCredits: 'Service Credits',
    sickLeave: 'Sick Leave Credits',
    spl: 'SPL Remaining',
    vacationLeave: 'Vacation Credits'
  };

  notifications.unshift({
    id: 'notif_credit_' + Date.now(),
    title: 'Leave Credits Adjusted 📊',
    message: `${amount} day(s) ${isAdd ? 'added to' : 'deducted from'} your ${creditTypeLabels[creditType]}. Ref: ${memoRef || 'Division Authority'}`,
    date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    read: false
  });
  localStorage.setItem('les_teacher_notifications', JSON.stringify(notifications));

  alert(`Successfully updated ${creditTypeLabels[creditType]}!`);

  // I-reset ang form at agad i-refresh ang UI display kung nandoon sa view
  e.target.reset();
  renderTeacherLeaveBalances();
}

// Function para sa Admin kapag nag-adjust ng credits
function saveAdminCreditAdjustment(service, sick, spl, vacation) {
  const newCredits = {
    serviceCredits: parseFloat(service) || 0,
    sickLeave: parseFloat(sick) || 15,
    spl: parseInt(spl) || 3,
    vacationLeave: parseFloat(vacation) || 15
  };

  localStorage.setItem('les_teacher_credits', JSON.stringify(newCredits));
  renderTeacherLeaveBalances();
  alert('Teacher Leave Credits updated successfully!');
}

// Tawagin kapag nag-load ang page
document.addEventListener('DOMContentLoaded', () => {
  renderTeacherLeaveBalances();
});


function renderTeacherAttendanceView() {
  let user = currentUser;
  if (!user) {
    try { user = JSON.parse(localStorage.getItem('les_current_user') || '{}'); } catch (error) { user = {}; }
  }
  const now = new Date();
  const monthLabel = document.getElementById('dtr-summary-month');
  const teacherLabel = document.getElementById('dtr-summary-teacher');
  if (monthLabel) monthLabel.textContent = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  if (teacherLabel) teacherLabel.textContent = user.name || user.fullName || user.fullname || 'Teacher User';

  let logs;
  try { logs = JSON.parse(localStorage.getItem('les_dtr_logs') || '{}'); } catch (error) { logs = {}; }
  if (!logs || Array.isArray(logs) || typeof logs !== 'object') logs = {};

  const tableBody = document.getElementById('dtr-logs-table-body');
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  let presentCount = 0;
  let totalLateMins = 0;
  let html = '';

  for (let day = 1; day <= daysInMonth; day++) {
    const dayStr = String(day).padStart(2, '0');
    const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${dayStr}`;
    const date = new Date(now.getFullYear(), now.getMonth(), day);
    const isWeekend = date.getDay() === 0 || date.getDay() === 6;
    const log = logs[dateKey] || {
      amIn: '—', amOut: '—', pmIn: '—', pmOut: '—', lateMins: 0,
      status: isWeekend ? 'Weekend' : (date > now ? '—' : 'Not Logged')
    };
    const status = String(log.status || 'Present');
    if (status.includes('Present') || status.includes('Late')) presentCount++;
    totalLateMins += Number(log.lateMins) || 0;

    let statusBadge = '<span class="text-emerald-600 font-bold">🟢 Present</span>';
    let rowClass = 'hover:bg-gray-50';
    if (status.includes('Late')) {
      rowClass = 'hover:bg-amber-50 bg-amber-50/40';
      statusBadge = `<span class="text-amber-600 font-bold">🟡 ${status}</span>`;
    } else if (status === 'Weekend' || status === '—' || status === 'Not Logged') {
      rowClass = status === 'Weekend' ? 'bg-gray-100/60 text-gray-400' : 'hover:bg-gray-50';
      statusBadge = `<span class="${status === 'Weekend' ? 'text-gray-400' : 'text-gray-500'} font-normal">${status}</span>`;
    }

    html += `<tr class="${rowClass}">
      <td class="p-2.5 font-bold border-r border-gray-200">${dayStr}</td>
      <td class="p-2.5 border-r border-gray-200">${log.amIn || '—'}</td>
      <td class="p-2.5 border-r border-gray-200">${log.amOut || '—'}</td>
      <td class="p-2.5 border-r border-gray-200">${log.pmIn || '—'}</td>
      <td class="p-2.5 border-r border-gray-200">${log.pmOut || '—'}</td>
      <td class="p-2.5 border-r border-gray-200 ${log.lateMins > 0 ? 'text-amber-700 font-bold' : 'text-gray-400'}">${Number(log.lateMins) || 0}</td>
      <td class="p-2.5 text-left">${statusBadge}</td>
    </tr>`;
  }

  if (tableBody) tableBody.innerHTML = html;
  const mPresent = document.getElementById('metric-days-present');
  const mLate = document.getElementById('metric-late-mins');
  if (mPresent) mPresent.textContent = `${presentCount} / 22 Days`;
  if (mLate) mLate.textContent = `${totalLateMins} Mins`;
  renderCorrectionRequests();
}

function openCorrectionModal() {
  const modal = document.getElementById('correctionModal');
  if (modal) modal.classList.remove('hidden');
}

function closeCorrectionModal() {
  const modal = document.getElementById('correctionModal');
  if (modal) modal.classList.add('hidden');
}

function handleSaveCorrectionRequest(event) {
  event.preventDefault();
  const dateVal = document.getElementById('correctDateInput').value;
  const typeVal = document.getElementById('correctTypeInput').value;
  const timeVal = document.getElementById('correctTimeInput').value;
  const reasonVal = document.getElementById('correctReasonInput').value.trim();
  let requests;
  try { requests = JSON.parse(localStorage.getItem('les_corrections') || '[]'); } catch (error) { requests = []; }
  if (!Array.isArray(requests)) requests = [];
  const user = currentUser || (() => {
    try { return JSON.parse(localStorage.getItem('les_current_user') || '{}'); } catch (error) { return {}; }
  })();
  requests.unshift({
    id: 'req_' + Date.now(),
    teacherId: user.id || window.currentLoggedTeacherId || '',
    teacherName: user.name || user.fullName || user.fullname || 'Teacher User',
    date: dateVal,
    logType: typeVal,
    time: timeVal,
    reason: reasonVal,
    status: 'PENDING'
  });
  localStorage.setItem('les_corrections', JSON.stringify(requests));
  alert('Time correction request submitted for administrative approval.');
  closeCorrectionModal();
  event.target.reset();
  renderCorrectionRequests();
}

function renderCorrectionRequests() {
  const container = document.getElementById('correction-requests-container');
  if (!container) return;
  let requests;
  try { requests = JSON.parse(localStorage.getItem('les_corrections') || '[]'); } catch (error) { requests = []; }
  if (!Array.isArray(requests)) requests = [];
  container.replaceChildren();
  if (requests.length === 0) {
    container.innerHTML = '<p class="text-xs text-gray-400 italic">No pending log correction requests.</p>';
    return;
  }

  const user = currentUser || (() => {
    try { return JSON.parse(localStorage.getItem('les_current_user') || '{}'); } catch (error) { return {}; }
  })();
  const teacherId = user.id || window.currentLoggedTeacherId;
  requests.filter(request => !request.teacherId || request.teacherId === teacherId).forEach(request => {
    const card = document.createElement('div');
    card.className = 'p-4 bg-gray-50 rounded-xl border border-gray-200 text-xs font-semibold flex justify-between items-start';
    const details = document.createElement('div');
    details.className = 'space-y-1';
    const heading = document.createElement('p');
    heading.className = 'text-slate-800 font-bold uppercase';
    heading.textContent = `Date: ${request.date || '—'} | Log: ${request.logType || request.time || '—'}`;
    const reason = document.createElement('p');
    reason.className = 'text-gray-600';
    reason.textContent = `Reason: ${request.reason || '—'}`;
    const status = document.createElement('span');
    const statusValue = String(request.status || 'PENDING').toUpperCase();
    const statusClass = statusValue === 'APPROVED' ? 'text-emerald-600' : statusValue === 'REJECTED' ? 'text-red-600' : 'text-amber-600';
    status.className = `font-black ${statusClass} uppercase text-[11px]`;
    status.textContent = statusValue;
    details.append(heading, reason);
    card.append(details, status);
    container.appendChild(card);
  });
}

function exportCSForm48() {
  window.print();
}

function escapeAdminRequestText(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function renderAdminRequests() {
  const tableBody = document.getElementById('admin-requests-table-body');
  const countBadge = document.getElementById('admin-request-count-badge');
  const filterSelect = document.getElementById('adminRequestFilter');
  if (!tableBody) return;

  let requests;
  try { requests = JSON.parse(localStorage.getItem('les_corrections') || '[]'); } catch (error) { requests = []; }
  if (!Array.isArray(requests)) requests = [];

  const filterValue = filterSelect ? filterSelect.value : 'PENDING';
  const getStatus = request => String(request.status || 'PENDING').toUpperCase();
  const filtered = requests.filter(request => filterValue === 'ALL' || getStatus(request) === filterValue);
  const pendingCount = requests.filter(request => getStatus(request) === 'PENDING').length;
  if (countBadge) countBadge.textContent = `${pendingCount} Pending Request${pendingCount === 1 ? '' : 's'}`;

  if (filtered.length === 0) {
    tableBody.innerHTML = '<tr><td colspan="6" class="p-8 text-center text-gray-400 italic">No correction requests found for the selected filter.</td></tr>';
    return;
  }

  tableBody.innerHTML = filtered.map(request => {
    const status = getStatus(request);
    const statusClass = status === 'APPROVED'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : status === 'REJECTED'
        ? 'bg-red-50 text-red-700 border-red-200'
        : 'bg-amber-50 text-amber-700 border-amber-200';
    const teacher = escapeAdminRequestText(request.teacherName || 'Teacher User');
    const teacherId = escapeAdminRequestText(request.teacherId || 'DepEd Personnel');
    const date = escapeAdminRequestText(request.date || '—');
    const logType = escapeAdminRequestText(request.logType || 'Log');
    const time = escapeAdminRequestText(request.time || 'N/A');
    const reason = escapeAdminRequestText(request.reason || 'No reason provided.');
    const id = escapeAdminRequestText(request.id || '');
    const actions = status === 'PENDING'
      ? `<div class="flex items-center justify-center gap-2">
          <button onclick="updateRequestStatus('${id}', 'APPROVED')" class="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold transition shadow-sm text-[10px]">Approve</button>
          <button onclick="updateRequestStatus('${id}', 'REJECTED')" class="px-3 py-1 bg-red-600 hover:bg-red-700 text-white rounded font-bold transition shadow-sm text-[10px]">Reject</button>
        </div>`
      : '<span class="text-[10px] text-gray-400 italic">Resolved</span>';

    return `<tr class="hover:bg-gray-50 transition">
      <td class="p-3.5 border-r border-gray-200"><span class="font-bold text-slate-900 block">${teacher}</span><span class="text-[10px] text-gray-400">${teacherId}</span></td>
      <td class="p-3.5 border-r border-gray-200"><span class="font-bold text-slate-800 block">Time Correction</span><span class="text-[10px] text-gray-500">Date: ${date}</span></td>
      <td class="p-3.5 border-r border-gray-200 font-bold text-brand-orange">${logType} ➔ ${time}</td>
      <td class="p-3.5 border-r border-gray-200 text-gray-600 max-w-xs truncate">${reason}</td>
      <td class="p-3.5 border-r border-gray-200 text-center"><span class="px-2.5 py-1 rounded border font-bold uppercase text-[10px] ${statusClass}">${escapeAdminRequestText(status)}</span></td>
      <td class="p-3.5 text-center">${actions}</td>
    </tr>`;
  }).join('');
}

function updateRequestStatus(id, newStatus) {
  if (!['APPROVED', 'REJECTED'].includes(newStatus)) return;
  let requests;
  try { requests = JSON.parse(localStorage.getItem('les_corrections') || '[]'); } catch (error) { requests = []; }
  if (!Array.isArray(requests)) requests = [];

  let updated = false;
  requests = requests.map(request => {
    if (request.id === id && String(request.status || 'PENDING').toUpperCase() === 'PENDING') {
      updated = true;
      return { ...request, status: newStatus };
    }
    return request;
  });
  if (!updated) return;

  localStorage.setItem('les_corrections', JSON.stringify(requests));
  alert(`Request successfully marked as ${newStatus}!`);
  renderAdminRequests();
}

// Keep the administrator's filed-leave table synchronized with teacher applications.
function renderAdminLeaveRequests() {
  const container = document.getElementById('admin-leave-table-body');
  if (!container) return;

  const applications = JSON.parse(localStorage.getItem('les_leave_applications')) || [];

  if (applications.length === 0) {
    container.innerHTML = `<tr><td colspan="6" class="p-6 text-center text-gray-400 italic">No leave applications pending review.</td></tr>`;
    return;
  }

  let html = '';
  applications.forEach(app => {
    let attachmentCell = '<span class="text-gray-400 italic">N/A</span>';
    
    if (app.attachmentData) {
      // If Base64 data exists, open it directly in a new browser tab or custom viewer modal
      attachmentCell = `
        <button onclick="previewAttachment('${app.id}')" class="text-blue-600 hover:underline flex items-center gap-1 font-bold text-xs bg-blue-50 px-2.5 py-1 rounded border border-blue-200">
          <i class="fa-solid fa-file-pdf text-red-500"></i> ${app.attachmentName || 'View PDF'}
        </button>`;
    } else if (app.attachmentName && app.attachmentName !== 'N/A') {
      attachmentCell = `<span class="text-gray-600 font-semibold text-xs"><i class="fa-solid fa-paperclip"></i> ${app.attachmentName}</span>`;
    }

    html += `
      <tr class="hover:bg-gray-50 border-b border-gray-200 text-xs">
        <td class="p-3 font-bold text-slate-900">${app.teacherName || 'Teacher User'}</td>
        <td class="p-3 font-bold text-brand-orange">${app.type} (${app.days} Days)</td>
        <td class="p-3 text-gray-600">${app.startDate} to ${app.endDate}</td>
        <td class="p-3">${attachmentCell}</td>
        <td class="p-3 font-bold uppercase ${app.status === 'APPROVED' ? 'text-emerald-600' : (app.status === 'DISAPPROVED' ? 'text-red-600' : 'text-amber-600')}">${app.status}</td>
        <td class="p-3 text-center">
          ${app.status.includes('PENDING') ? `
            <button onclick="actionLeaveAdmin('${app.id}', 'APPROVED')" class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold text-[10px] mr-1 shadow-sm">Approve</button>
            <button onclick="actionLeaveAdmin('${app.id}', 'DISAPPROVED')" class="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded font-bold text-[10px] shadow-sm">Disapprove</button>
          ` : '<span class="text-gray-400 italic">Resolved</span>'}
        </td>
      </tr>
    `;
  });

  container.innerHTML = html;
}

// Function to open the PDF preview in a new window/tab
function previewAttachment(leaveId) {
  const applications = JSON.parse(localStorage.getItem('les_leave_applications')) || [];
  const app = applications.find(a => a.id === leaveId);

  if (app && app.attachmentData) {
    const win = window.open();
    win.document.write(`
      <html>
        <head><title>Preview - ${app.attachmentName}</title></head>
        <body style="margin:0; background:#eee; display:flex; justify-content:center; align-items:center; height:100vh;">
          <iframe src="${app.attachmentData}" style="width:100%; height:100%; border:none;"></iframe>
        </body>
      </html>
    `);
  } else {
    alert('No document data found for this application.');
  }
}
function renderAdminLeaveManagement() {
  let applications;
  try {
    applications = JSON.parse(localStorage.getItem('les_leave_applications') || '[]');
  } catch (error) {
    applications = [];
  }
  if (!Array.isArray(applications)) applications = [];

  const pendingRequests = applications.filter(app =>
    String(app.status || '').toUpperCase().includes('PENDING')
  );
  const counterBadge = document.getElementById('pending-leave-badge');
  if (counterBadge) {
    counterBadge.textContent = `${pendingRequests.length} Pending Request${pendingRequests.length === 1 ? '' : 's'}`;
  }

  const topPendingContainer = document.getElementById('admin-top-pending-container');
  if (!topPendingContainer) return;
  topPendingContainer.replaceChildren();

  if (pendingRequests.length === 0) {
    const emptyState = document.createElement('div');
    emptyState.className = 'p-8 text-center text-gray-400 italic';
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-folder-open text-3xl mb-2';
    const message = document.createElement('p');
    message.textContent = 'No pending leave applications requiring school head review.';
    emptyState.append(icon, message);
    topPendingContainer.appendChild(emptyState);
    return;
  }

  pendingRequests.forEach(app => {
    const card = document.createElement('div');
    card.className = 'p-4 bg-orange-50/40 rounded-xl border border-orange-200 flex justify-between items-center text-xs gap-3';
    const details = document.createElement('div');
    const heading = document.createElement('p');
    const teacher = document.createElement('strong');
    teacher.className = 'text-slate-900';
    teacher.textContent = app.teacherName || 'Teacher User';
    const leaveType = document.createElement('span');
    leaveType.className = 'text-brand-orange font-bold';
    leaveType.textContent = ` — ${app.type || app.leaveType || 'Leave'} (${app.days ?? app.daysCount ?? 1} Days)`;
    heading.append(teacher, leaveType);

    const dates = document.createElement('p');
    dates.className = 'text-gray-500 mt-0.5';
    dates.textContent = `Dates: ${app.startDate || '—'} to ${app.endDate || '—'}`;
    details.append(heading, dates);

    const actions = document.createElement('div');
    actions.className = 'flex gap-2 shrink-0';
    const approveButton = document.createElement('button');
    approveButton.type = 'button';
    approveButton.className = 'px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold shadow-sm';
    approveButton.textContent = 'Approve';
    approveButton.addEventListener('click', () => actionLeaveAdmin(app.id, 'APPROVED'));
    const disapproveButton = document.createElement('button');
    disapproveButton.type = 'button';
    disapproveButton.className = 'px-3 py-1 bg-red-600 hover:bg-red-700 text-white rounded font-bold shadow-sm';
    disapproveButton.textContent = 'Disapprove';
    disapproveButton.addEventListener('click', () => actionLeaveAdmin(app.id, 'DISAPPROVED'));
    actions.append(approveButton, disapproveButton);
    card.append(details, actions);
    topPendingContainer.appendChild(card);
  });
}

document.addEventListener('DOMContentLoaded', renderAdminLeaveManagement);

function actionLeaveAdmin(id, status) {
  let remarks = '';
  
  if (status === 'DISAPPROVED') {
    remarks = prompt('Enter disapproval remarks for the applicant:', 'Exceeds allowable team absence limit.');
    if (remarks === null) return; // Cancelled by admin
  } else {
    remarks = 'Approved by Principal Administrator.';
  }

  // 1. Update the leave status in LocalStorage
  let applications;
  try {
    applications = JSON.parse(localStorage.getItem('les_leave_applications') || '[]');
  } catch (error) {
    applications = [];
  }
  if (!Array.isArray(applications)) applications = [];

  let found = false;
  applications = applications.map(app => {
    if (app.id !== id) return app;
    found = true;
    return {
      ...app,
      status,
      remarks,
      approvedBy: `Principal Admin (${new Date().toLocaleDateString()})`
    };
  });
  if (!found) return;

  try {
    localStorage.setItem('les_leave_applications', JSON.stringify(applications));
  } catch (error) {
    alert('The leave decision could not be saved.');
    return;
  }

  // 2. Push a notification to the Teacher Portal
  let notifications;
  try {
    notifications = JSON.parse(localStorage.getItem('les_teacher_notifications') || '[]');
  } catch (error) {
    notifications = [];
  }
  if (!Array.isArray(notifications)) notifications = [];
  notifications.unshift({
    id: 'notif_' + Date.now(),
    title: `Leave Application ${status === 'APPROVED' ? 'Approved 🟢' : 'Disapproved 🔴'}`,
    message: `Your leave request (${id}) has been ${status.toLowerCase()}. Remarks: ${remarks}`,
    date: new Date().toLocaleDateString(),
    read: false
  });
  localStorage.setItem('les_teacher_notifications', JSON.stringify(notifications));

  alert(`Application ${id} has been ${status.toLowerCase()}! Teacher notification sent.`);

  // 3. Refresh views
  renderAdminLeaveRequests();
  if (typeof renderTeacherDashboardNotifications === 'function') renderTeacherDashboardNotifications();
}

// Dynamic CS Form 6 leave applications
function openFileLeaveModal() {
  const modal = document.getElementById('fileLeaveModal');
  if (modal) modal.classList.remove('hidden');
}

function closeFileLeaveModal() {
  const modal = document.getElementById('fileLeaveModal');
  if (modal) modal.classList.add('hidden');
}

function handleSaveLeaveApplication(event) {
  if (event) event.preventDefault();

  const form = document.getElementById('leaveForm');
  const leaveTypeInput = document.getElementById('leaveTypeInput');
  const daysInput = document.getElementById('leaveDaysInput');
  const startDateInput = document.getElementById('leaveStartDateInput');
  const endDateInput = document.getElementById('leaveEndDateInput');
  const reasonInput = document.getElementById('leaveReasonInput');
  const fileInput = document.getElementById('leaveAttachmentInput');

  if (!form || !leaveTypeInput || !daysInput || !startDateInput || !endDateInput || !reasonInput) {
    console.error('Leave application form is missing a required field.');
    alert('The leave form could not be submitted. Please reload the page and try again.');
    return;
  }

  let user = currentUser;
  if (!user) {
    try { user = JSON.parse(localStorage.getItem('les_current_user') || '{}') || {}; } catch (error) { user = {}; }
  }

  const leaveType = leaveTypeInput.value;
  const days = parseFloat(daysInput.value);
  const startDate = startDateInput.value;
  const endDate = endDateInput.value;
  const reason = reasonInput.value.trim();
  if (!Number.isFinite(days) || days <= 0 || !startDate || !endDate || endDate < startDate || !reason) {
    alert('Please provide valid leave dates, duration, and reason.');
    return;
  }

  const trackingId = '#LV-2026-' + Math.floor(100000 + Math.random() * 900000);
  const currentDate = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const file = fileInput?.files?.[0];
  const save = (fileName = 'N/A', fileDataUrl = null) => saveLeaveRecord(
    trackingId, user, leaveType, days, startDate, endDate, reason,
    fileName, fileDataUrl, currentDate, form
  );

  // No attachment is optional; save directly without creating a FileReader.
  if (!file) {
    save();
    return;
  }

  const reader = new FileReader();
  reader.onload = () => save(file.name, reader.result);
  reader.onerror = () => alert('The selected attachment could not be read. Please try again.');
  try {
    reader.readAsDataURL(file);
  } catch (error) {
    alert('The selected attachment could not be read. Please try again.');
  }
}

function saveLeaveRecord(id, user, type, days, startDate, endDate, reason, fileName, fileDataUrl, appliedDate, form) {
  const newLeave = {
    id,
    teacherId: user.id || window.currentLoggedTeacherId || '',
    teacherName: user.name || user.fullName || user.fullname || 'Teacher User',
    type,
    days,
    startDate,
    endDate,
    reason,
    attachment: fileName,
    attachmentName: fileName,
    attachmentData: fileDataUrl,
    status: 'PENDING SCHOOL HEAD REVIEW',
    appliedDate,
    remarks: ''
  };

  let applications;
  try {
    applications = JSON.parse(localStorage.getItem('les_leave_applications') || '[]');
    if (!Array.isArray(applications)) applications = [];
  } catch (error) {
    applications = [];
  }
  applications.unshift(newLeave);
  try {
    localStorage.setItem('les_leave_applications', JSON.stringify(applications));
  } catch (error) {
    alert('The leave application could not be saved. Browser storage may be full.');
    return;
  }

  alert(`Leave application (${id}) submitted successfully for Administrative review.`);
  closeFileLeaveModal();
  if (form) form.reset();
  renderTeacherLeaveView();
  if (typeof renderAdminLeaveRequests === 'function') renderAdminLeaveRequests();
}

function switchAdminLeaveTab(tabName) {
  const tabs = {
    pending: {
      pane: document.getElementById('admin-leave-content-pending'),
      button: document.getElementById('admin-tab-pending')
    },
    credits: {
      pane: document.getElementById('admin-leave-content-credits'),
      button: document.getElementById('admin-tab-credits')
    },
    calendar: {
      pane: document.getElementById('admin-leave-content-calendar'),
      button: document.getElementById('admin-tab-calendar')
    }
  };

  const activeTab = tabs[tabName] ? tabName : 'pending';
  const inactiveButtonClass = 'px-4 py-2 rounded-xl bg-gray-100 text-gray-700 font-bold hover:bg-gray-200 transition text-xs';
  const activeButtonClass = 'px-4 py-2 rounded-xl bg-brand-orange text-white font-bold transition shadow-sm text-xs';

  Object.entries(tabs).forEach(([name, tab]) => {
    if (tab.pane) tab.pane.classList.toggle('hidden', name !== activeTab);
    if (tab.button) tab.button.className = name === activeTab ? activeButtonClass : inactiveButtonClass;
  });

  if (activeTab === 'credits' && typeof populateServiceCreditTeacherSelect === 'function') {
    populateServiceCreditTeacherSelect();
  }
}

function renderTeacherLeaveView() {
  const container = document.getElementById('teacher-leave-applications-container');
  if (!container) return;

  const defaultApplications = [
    { id: '#LV-2026-482910', type: 'Sick Leave', days: 3, startDate: '2026-10-12', endDate: '2026-10-14', status: 'PENDING SCHOOL HEAD REVIEW', attachment: 'Medical_Certificate_Oct2026.pdf', remarks: '', approvedBy: '' },
    { id: '#LV-2026-102934', type: 'Special Privilege Leave', days: 1, startDate: '2026-09-05', endDate: '2026-09-05', status: 'APPROVED', attachment: 'SPL_Form_Signed.pdf', remarks: '', approvedBy: 'Principal Admin on Sep 06, 2026' },
    { id: '#LV-2026-009123', type: 'Vacation Leave', days: 5, startDate: '2026-08-01', endDate: '2026-08-05', status: 'DISAPPROVED', attachment: 'N/A', remarks: 'Exceeds allowable team absence threshold for requested week.', approvedBy: '' }
  ];

  let applications;
  try {
    const stored = JSON.parse(localStorage.getItem('les_leave_applications') || 'null');
    applications = Array.isArray(stored) ? stored : defaultApplications;
  } catch (error) {
    applications = defaultApplications;
  }

  const userId = currentUser?.id || window.currentLoggedTeacherId;
  if (userId) applications = applications.filter(app => !app.teacherId || app.teacherId === userId);
  container.replaceChildren();

  if (applications.length === 0) {
    container.innerHTML = '<div class="p-8 text-center text-gray-400 italic bg-white rounded-xl border border-gray-200">No active or past leave applications found. Click "File New Leave Request (CS Form 6)" to submit a request.</div>';
    return;
  }

  applications.forEach(app => {
    const status = String(app.status || 'PENDING SCHOOL HEAD REVIEW').toUpperCase();
    const statusColor = status === 'APPROVED' ? 'text-emerald-600' : ['DISAPPROVED', 'REJECTED'].includes(status) ? 'text-red-600' : 'text-amber-500';
    const card = document.createElement('article');
    card.className = 'border border-gray-300 rounded-2xl p-6 bg-white shadow-sm text-xs font-bold space-y-4';
    card.innerHTML = `
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="space-y-2">
          <div class="flex gap-2"><span class="text-slate-500 uppercase">Tracking ID:</span><span class="text-slate-900 font-extrabold">${escapeAdminRequestText(app.id || '')}</span></div>
          <div class="flex gap-2"><span class="text-slate-500 uppercase">Type &amp; Duration:</span><span class="text-brand-orange font-black">${escapeAdminRequestText(app.type || app.leaveType || 'Leave')} (${escapeAdminRequestText(app.days ?? app.daysCount ?? 1)} ${Number(app.days ?? app.daysCount ?? 1) > 1 ? 'Days' : 'Day'})</span></div>
          <div class="flex gap-2"><span class="text-slate-500 uppercase">Inclusive Dates:</span><span class="text-slate-800">${escapeAdminRequestText(app.startDate || 'Recent')} to ${escapeAdminRequestText(app.endDate || 'Recent')}</span></div>
          <div class="flex gap-2"><span class="text-slate-500 uppercase">Status:</span><span class="${statusColor} font-black uppercase">${escapeAdminRequestText(status)}</span></div>
        </div>
        <div class="space-y-2">
          <div class="flex gap-2"><span class="text-slate-500 uppercase">Attachment:</span><span class="text-blue-600">${escapeAdminRequestText(app.attachment && app.attachment !== 'N/A' ? app.attachment : 'N/A')}</span></div>
          ${app.approvedBy ? `<div class="flex gap-2"><span class="text-slate-500 uppercase">Actioned By:</span><span class="text-emerald-700">${escapeAdminRequestText(app.approvedBy)}</span></div>` : ''}
          ${app.remarks ? `<div class="p-2 bg-red-50 rounded border border-red-200 text-red-700 text-[11px]"><strong>Remarks:</strong> ${escapeAdminRequestText(app.remarks)}</div>` : ''}
        </div>
      </div>
      <div class="flex flex-wrap gap-3 pt-2 border-t border-gray-100">
        <button type="button" class="leave-preview px-4 py-2 rounded-xl border border-gray-300 text-slate-800 font-bold hover:bg-gray-50 transition"><i class="fa-solid fa-file-pdf text-red-500 mr-1"></i> View CS Form 6 Preview</button>
        ${status === 'PENDING SCHOOL HEAD REVIEW' ? '<button type="button" class="leave-cancel px-4 py-2 rounded-xl border border-red-300 text-red-600 font-bold hover:bg-red-50 transition"><i class="fa-solid fa-ban mr-1"></i> Cancel Application</button>' : ''}
      </div>`;
    card.querySelector('.leave-preview').addEventListener('click', () => alert(`CS Form 6 Official Preview for ${app.id}`));
    const cancelButton = card.querySelector('.leave-cancel');
    if (cancelButton) cancelButton.addEventListener('click', () => cancelLeaveApplication(app.id));
    container.appendChild(card);
  });
}

function cancelLeaveApplication(id) {
  if (!confirm('Are you sure you want to cancel this leave application?')) return;

  let applications;
  try {
    applications = JSON.parse(localStorage.getItem('les_leave_applications') || '[]');
    if (!Array.isArray(applications)) applications = [];
  } catch (error) {
    applications = [];
  }
  applications = applications.filter(app => app.id !== id);
  localStorage.setItem('les_leave_applications', JSON.stringify(applications));
  alert('Leave application cancelled.');
  renderTeacherLeaveView();
}

const previousSwitchTeacherTab = window.switchTeacherTab;
window.switchTeacherTab = function(tabName) {
  if (typeof previousSwitchTeacherTab === 'function') previousSwitchTeacherTab(tabName);
  if (tabName === 'leave') renderTeacherLeaveView();
};

function renderTeacherDashboardNotifications() {
  const container = document.getElementById('teacher-notifications-container'); // Or your notification card list ID
  if (!container) return;

  const notifications = JSON.parse(localStorage.getItem('les_teacher_notifications')) || [];

  if (notifications.length === 0) {
    container.innerHTML = `<p class="text-gray-400 text-xs italic">No new notifications.</p>`;
    return;
  }

  let html = '';
  notifications.slice(0, 3).forEach(n => {
    html += `
      <div class="p-3 bg-orange-50/50 rounded-xl border border-orange-200 text-xs space-y-1">
        <div class="flex justify-between items-center">
          <strong class="text-slate-900">${n.title}</strong>
          <span class="text-[10px] text-gray-400">${n.date}</span>
        </div>
        <p class="text-gray-600">${n.message}</p>
      </div>
    `;
  });

  container.innerHTML = html;
}

// Run on page load
document.addEventListener('DOMContentLoaded', () => {
  renderTeacherDashboardNotifications();
});

// ==========================================
// TOGGLE GRADE & SECTION BASED ON ASSIGNMENT TYPE
// ==========================================
function toggleHomeroomSectionInput() {
  const assignmentType = document.getElementById('adProfAssignmentType')?.value;
  const wrapper = document.getElementById('adProfGradeSectionWrapper');
  const gradeSectionInput = document.getElementById('adProfGradeSection');

  if (!wrapper || !gradeSectionInput) return;

  if (assignmentType === 'Homeroom') {
    wrapper.classList.remove('hidden');
    gradeSectionInput.required = true;
  } else {
    wrapper.classList.add('hidden');
    gradeSectionInput.required = false;
    gradeSectionInput.value = '';
  }
}

// ==========================================
// 1. OPEN ADMIN PROFILE MODAL
// ==========================================
function openAdminManageProfileModal(teacherId, teacherName, currentPosition) {
  const modal = document.getElementById('adminManageProfileModal');
  if (!modal) return;

  document.getElementById('adProfTeacherId').value = teacherId;
  document.getElementById('adProfName').innerText = teacherName;
  document.getElementById('adProfPos').innerText = currentPosition;

  const savedData = localStorage.getItem(`les_teacher_profile_${teacherId}`);
  const profile = savedData ? JSON.parse(savedData) : {
    employeeId: teacherId,
    assignmentType: 'Homeroom',
    gradeSection: '',
    salaryGrade: 'SG-13 / Step 1 (Teacher III)',
    gsis: '',
    prc: '',
    appointment: 'Permanent',
    accessStatus: 'Active / Enabled'
  };

  document.getElementById('adProfEmpId').value = profile.employeeId || teacherId;
  document.getElementById('adProfAssignmentType').value = profile.assignmentType || 'Homeroom';
  document.getElementById('adProfGradeSection').value = profile.gradeSection || '';
  document.getElementById('adProfSalaryGrade').value = profile.salaryGrade || '';
  document.getElementById('adProfGsis').value = profile.gsis || '';
  document.getElementById('adProfPrc').value = profile.prc || '';
  document.getElementById('adProfAppointment').value = profile.appointment || 'Permanent';
  document.getElementById('adProfAccessStatus').value = profile.accessStatus || 'Active / Enabled';

  toggleHomeroomSectionInput();
  modal.classList.remove('hidden');
}

function closeAdminManageProfileModal() {
  const modal = document.getElementById('adminManageProfileModal');
  if (modal) modal.classList.add('hidden');
}

// ==========================================
// 2. SAVE & SYNC ADMIN UPDATES IN REAL-TIME
// ==========================================
function handleSaveAdminProfileUpdate(event) {
  event.preventDefault();

  const teacherId = document.getElementById('adProfTeacherId').value;
  if (!teacherId) {
    alert('Error: Teacher ID missing.');
    return;
  }

  const assignmentType = document.getElementById('adProfAssignmentType').value;
  const gradeSection = assignmentType === 'Homeroom'
    ? document.getElementById('adProfGradeSection').value.trim()
    : '';

  const updatedProfile = {
    teacherId: teacherId,
    employeeId: document.getElementById('adProfEmpId').value,
    assignmentType: assignmentType,
    gradeSection: gradeSection,
    salaryGrade: document.getElementById('adProfSalaryGrade').value,
    gsis: document.getElementById('adProfGsis').value,
    prc: document.getElementById('adProfPrc').value,
    appointment: document.getElementById('adProfAppointment').value,
    accessStatus: document.getElementById('adProfAccessStatus').value
  };

  try {
    localStorage.setItem(`les_teacher_profile_${teacherId}`, JSON.stringify(updatedProfile));

    let storedTeachers;
    try {
      storedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    } catch (error) {
      storedTeachers = [];
    }
    if (!Array.isArray(storedTeachers)) storedTeachers = [];

    const teacherIndex = storedTeachers.findIndex(teacher =>
      String(teacher.id || teacher.employee_id || '') === String(teacherId)
    );
    if (teacherIndex !== -1) {
      storedTeachers[teacherIndex] = {
        ...storedTeachers[teacherIndex],
        employee_id: updatedProfile.employeeId || storedTeachers[teacherIndex].employee_id || teacherId,
        assignmentType: updatedProfile.assignmentType,
        gradeSection: updatedProfile.gradeSection,
        salaryGrade: updatedProfile.salaryGrade,
        gsis: updatedProfile.gsis,
        prc: updatedProfile.prc,
        appointment: updatedProfile.appointment,
        accessStatus: updatedProfile.accessStatus,
        station: updatedProfile.assignmentType === 'Homeroom' && updatedProfile.gradeSection
          ? `Homeroom (${updatedProfile.gradeSection})`
          : updatedProfile.assignmentType
      };
      localStorage.setItem('les_teachers', JSON.stringify(storedTeachers));
      teachers = storedTeachers;
    }
  } catch (error) {
    alert('The personnel profile could not be saved. Browser storage may be full.');
    return;
  }

  closeAdminManageProfileModal();

  renderAdminTeacherTable();
  if (typeof renderTeacherPortalProfile === 'function') {
    renderTeacherPortalProfile(teacherId);
  }

  alert('Personnel profile updated and synced!');
}

// ==========================================
// 3. RENDER TEACHER PORTAL PROFILE VIEW
// ==========================================
function renderTeacherPortalProfile(teacherId) {
  const savedData = localStorage.getItem(`les_teacher_profile_${teacherId}`);
  if (!savedData) return;

  const profile = JSON.parse(savedData);
  const assignmentLabel = profile.assignmentType === 'Homeroom' && profile.gradeSection
    ? `Homeroom (${profile.gradeSection})`
    : profile.assignmentType;

  if (document.getElementById('portalAssignmentDisplay')) {
    document.getElementById('portalAssignmentDisplay').innerText = assignmentLabel;
  }
  if (document.getElementById('portalSalaryGradeDisplay')) {
    document.getElementById('portalSalaryGradeDisplay').innerText = profile.salaryGrade;
  }
  if (document.getElementById('portalGsisDisplay')) {
    document.getElementById('portalGsisDisplay').innerText = profile.gsis || 'N/A';
  }
  if (document.getElementById('portalPrcDisplay')) {
    document.getElementById('portalPrcDisplay').innerText = profile.prc || 'N/A';
  }
}

(function () {
  function findAdminEcpTbody() {
    const direct = document.getElementById('admin-ecp-table-body');
    if (direct) return direct;

    const headers = Array.from(document.querySelectorAll('th'));
    const matchTh = headers.find(th => /UPLOADED REQUIREMENTS/i.test(th.textContent || ''));
    if (matchTh) {
      const table = matchTh.closest('table');
      if (table) {
        let tb = table.querySelector('tbody');
        if (!tb) {
          tb = document.createElement('tbody');
          table.appendChild(tb);
        }
        tb.id = 'admin-ecp-table-body';
        return tb;
      }
    }
    return null;
  }

  function readAdminEcpDocs(teacherId) {
    return loadEcpDocuments(teacherId);
  }

  function matchAdminDoc(docs, item) {
    for (const alias of [item.key, ...item.aliases]) {
      if (docs[alias] && (docs[alias].dataUrl || docs[alias].name)) {
        return docs[alias];
      }
    }
    return null;
  }

  function previewAdminFile(fileObj) {
    if (!fileObj || !fileObj.dataUrl) {
      alert('Walang file data.');
      return;
    }
    const win = window.open('', '_blank');
    if (!win) {
      alert('I-allow ang pop-ups para makita ang file.');
      return;
    }
    const isImg = String(fileObj.type || '').startsWith('image/') || /^data:image\//i.test(fileObj.dataUrl);
    win.document.write(
      isImg
        ? `<body style="margin:0;background:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;"><img src="${fileObj.dataUrl}" style="max-width:100%;max-height:100vh;" /></body>`
        : `<body style="margin:0;height:100vh;"><iframe src="${fileObj.dataUrl}" style="width:100%;height:100%;border:none;"></iframe></body>`
    );
  }

  window.renderAdminEcpSubmissions = function () {
    const tbody = findAdminEcpTbody();
    if (!tbody) return;

    const searchInput =
      document.getElementById('adminEcpSearchInput') ||
      document.querySelector('input[placeholder*="Search teacher"]');
    const filterSelect =
      document.getElementById('adminEcpFilterSelect') ||
      Array.from(document.querySelectorAll('select')).find(s =>
        Array.from(s.options).some(o => /All Teachers/i.test(o.textContent || ''))
      );

    const q = String(searchInput?.value || '').trim().toLowerCase();
    const filterVal = filterSelect?.value || 'ALL';

    const teachersMap = new Map();
    const addTeacher = (id, name, pos) => {
      const cleanId = String(id || '').trim();
      if (!cleanId) return;
      const existing = teachersMap.get(cleanId);
      teachersMap.set(cleanId, {
        id: cleanId,
        name: String(name || existing?.name || `Teacher ${cleanId}`).trim(),
        position: String(pos || existing?.position || 'Faculty Member').trim()
      });
    };

    try {
      const teachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
      if (Array.isArray(teachers)) {
        teachers.forEach(t => addTeacher(t.id || t.employee_id || t.depedId, t.fullname || t.name, t.position));
      }
    } catch (_) {}

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      const prefix = key && ['les_ecp_docs_', 'les_ipcrf_docs_'].find(value => key.startsWith(value));
      if (prefix) {
        addTeacher(getEcpTeacherIds(key.slice(prefix.length))[0]);
      }
    }

    const rows = Array.from(teachersMap.values())
      .map(t => {
        const docs = readAdminEcpDocs(t.id);
        const uploaded = [];
        ECP_REQUIREMENTS.forEach(item => {
          const doc = matchAdminDoc(docs, item);
          if (doc) uploaded.push({ item, doc });
        });
        return {
          ...t,
          uploaded,
          uploadedCount: uploaded.length,
          totalCount: ECP_REQUIREMENTS.length
        };
      })
      .filter(r => {
        const textOk =
          !q ||
          r.name.toLowerCase().includes(q) ||
          r.id.toLowerCase().includes(q) ||
          r.position.toLowerCase().includes(q);
        if (!textOk) return false;
        if (filterVal === 'WITH_UPLOADS') return r.uploadedCount > 0;
        if (filterVal === 'COMPLETE') return r.uploadedCount === r.totalCount;
        if (filterVal === 'INCOMPLETE') return r.uploadedCount < r.totalCount;
        return true;
      });

    tbody.replaceChildren();

    if (rows.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 4;
      td.className = 'p-8 text-center text-gray-400 italic text-xs';
      td.textContent = 'Walang nahanap na teacher ECP submission.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    rows.forEach(r => {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-gray-50/80 align-top border-b border-gray-200';

      const td1 = document.createElement('td');
      td1.className = 'p-3.5 border-r border-gray-200 min-w-[180px]';
      td1.innerHTML = `<p class="font-black text-slate-900 text-xs">${r.name}</p><p class="text-[10px] text-gray-500 mt-0.5">${r.id} • ${r.position}</p>`;

      const td2 = document.createElement('td');
      td2.className = 'p-3.5 border-r border-gray-200 whitespace-nowrap';
      td2.innerHTML = `<span class="px-2.5 py-1 rounded-full bg-orange-50 text-brand-orange border border-orange-200 font-extrabold text-[11px]">${r.uploadedCount} / ${r.totalCount} Uploaded</span>`;

      const td3 = document.createElement('td');
      td3.className = 'p-3.5 border-r border-gray-200';
      if (r.uploaded.length === 0) {
        td3.innerHTML = `<span class="text-gray-400 italic text-[11px]">No files uploaded yet.</span>`;
      } else {
        const list = document.createElement('div');
        list.className = 'space-y-1.5';
        r.uploaded.forEach(({ item, doc }) => {
          const itemBox = document.createElement('div');
          itemBox.className = 'flex items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5';

          const info = document.createElement('div');
          info.className = 'min-w-0';
          info.innerHTML = `<p class="font-bold text-slate-800 text-[11px]">${item.label}</p><p class="text-[10px] text-gray-500 truncate">${doc.name || 'Uploaded File'}${doc.uploadedAt ? ` • ${doc.uploadedAt}` : ''}</p>`;

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-900 text-white font-bold text-[10px] shrink-0';
          btn.textContent = 'View File';
          btn.addEventListener('click', () => previewAdminFile(doc));

          itemBox.append(info, btn);
          list.appendChild(itemBox);
        });
        td3.appendChild(list);
      }

      const td4 = document.createElement('td');
      td4.className = 'p-3.5 text-center whitespace-nowrap';
      const isComplete = r.uploadedCount === r.totalCount;
      td4.innerHTML = isComplete
        ? `<span class="px-2.5 py-1 rounded bg-emerald-100 text-emerald-800 font-black text-[10px] uppercase">Complete</span>`
        : r.uploadedCount > 0
          ? `<span class="px-2.5 py-1 rounded bg-amber-100 text-amber-800 font-black text-[10px] uppercase">In Progress</span>`
          : `<span class="px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-bold text-[10px] uppercase">Pending</span>`;

      tr.append(td1, td2, td3, td4);
      tbody.appendChild(tr);
    });
  };

  document.addEventListener('DOMContentLoaded', window.renderAdminEcpSubmissions);
  window.addEventListener('focus', window.renderAdminEcpSubmissions);
  window.addEventListener('storage', (e) => {
    if (
      !e.key ||
      e.key.startsWith('les_ecp_docs_') ||
      e.key.startsWith('les_ipcrf_docs_') ||
      e.key === 'les_teachers' ||
      e.key === 'les_current_user'
    ) {
      window.renderAdminEcpSubmissions();
    }
  });
})();

const ECP_REQUIREMENTS = [
  { key: 'pds_work_exp', label: 'PDS / Work Experience', aliases: ['pds', 'work_experience'] },
  { key: 'prc_license', label: 'PRC License / ID', aliases: ['prc', 'prc_id'] },
  { key: 'coc_level', label: 'Certificate of Competency Level', aliases: ['competency_cert', 'certificate_of_competency'] },
  { key: 'tor_diploma', label: 'TOR / Diploma', aliases: ['tor', 'diploma'] },
  { key: 'service_records', label: 'Service Records', aliases: ['service_record'] },
  { key: 'latest_appointment', label: 'Latest Appointment', aliases: ['appointment'] },
  { key: 'cert_completion', label: 'Certificate of Completion', aliases: ['completion_cert', 'certificate_of_completion'] },
  { key: 'ipcrf_rating', label: 'IPCRF / Performance Rating', aliases: ['ipcrf', 'performance_rating'] }
];

function getEcpTeacherRecord(teacherId) {
  const cleanId = String(teacherId || '').trim();
  if (!cleanId) return null;

  try {
    const storedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    if (!Array.isArray(storedTeachers)) return null;
    return storedTeachers.find(teacher =>
      [teacher.id, teacher.employee_id, teacher.depedId, teacher.email]
        .some(value => String(value || '').trim() === cleanId)
    ) || null;
  } catch (error) {
    console.error('Unable to read teacher records for ECP:', error);
    return null;
  }
}

function getEcpTeacherId() {
  let user = typeof currentUser !== 'undefined' && currentUser ? currentUser : null;
  if (!user) {
    try {
      user = JSON.parse(localStorage.getItem('les_current_user') || 'null');
    } catch (error) {
      console.error('Unable to read the current user for ECP:', error);
    }
  }

  const candidates = [
    user?.id,
    user?.employee_id,
    user?.depedId,
    user?.email,
    window.currentLoggedTeacherId
  ].map(value => String(value || '').trim()).filter(Boolean);

  for (const candidate of candidates) {
    const teacher = getEcpTeacherRecord(candidate);
    if (teacher) {
      return String(teacher.id || teacher.employee_id || teacher.depedId || candidate).trim();
    }
  }

  return candidates[0] || 'default_teacher';
}

function getEcpTeacherIds(teacherId) {
  const cleanId = String(teacherId || '').trim() || 'default_teacher';
  const teacher = getEcpTeacherRecord(cleanId);
  if (!teacher) return [cleanId];

  const canonicalId = String(teacher.id || teacher.employee_id || teacher.depedId || cleanId).trim();
  return Array.from(new Set([
    canonicalId,
    teacher.id,
    teacher.employee_id,
    teacher.depedId,
    teacher.email,
    cleanId
  ].map(value => String(value || '').trim()).filter(Boolean)));
}

function loadEcpDocuments(teacherId) {
  const teacherIds = getEcpTeacherIds(teacherId || getEcpTeacherId());
  const orderedIds = [...teacherIds.slice(1), teacherIds[0]];
  const docs = {};

  for (const prefix of ['les_ipcrf_docs_', 'les_ecp_docs_']) {
    for (const id of orderedIds) {
      try {
        const parsed = JSON.parse(localStorage.getItem(`${prefix}${id}`) || '{}');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.assign(docs, parsed);
        }
      } catch (error) {
        console.error(`Unable to read ECP documents for ${id}:`, error);
      }
    }
  }

  ECP_REQUIREMENTS.forEach(item => {
    if (docs[item.key]) return;
    const legacyDoc = item.aliases.map(alias => docs[alias]).find(Boolean);
    if (legacyDoc) docs[item.key] = legacyDoc;
  });

  return docs;
}

function renderTeacherEcpVertical() {
  const tbody = document.getElementById('ecp-vertical-tbody');
  const badge = document.getElementById('ecpProgressBadge');
  if (!tbody) return;

  const teacherId = getEcpTeacherId();
  const docs = loadEcpDocuments(teacherId);
  const ecpItems = ECP_REQUIREMENTS;

  let uploadedCount = 0;
  tbody.replaceChildren();

  ecpItems.forEach(item => {
    const file = docs[item.key];
    const isUploaded = Boolean(file && file.dataUrl);
    if (isUploaded) uploadedCount++;

    const tr = document.createElement('tr');
    tr.className = 'hover:bg-gray-50/80 align-middle';

    // Column 1: Requirement name + Pending/Uploaded badge
    const reqTd = document.createElement('td');
    reqTd.className = 'p-3 border-r border-gray-200';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'flex flex-col gap-1';

    const title = document.createElement('span');
    title.className = 'font-bold text-slate-900 text-xs';
    title.textContent = item.label;

    const statusBadge = document.createElement('span');
    statusBadge.className = isUploaded
      ? 'w-fit px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold'
      : 'w-fit px-2 py-0.5 rounded bg-gray-100 text-gray-500 text-[10px] font-semibold';
    statusBadge.textContent = isUploaded ? 'Uploaded' : 'Pending';

    titleWrap.append(title, statusBadge);
    reqTd.appendChild(titleWrap);

    // Column 2: Upload File button
    const uploadTd = document.createElement('td');
    uploadTd.className = 'p-3 border-r border-gray-200 text-center';

    const uploadBtn = document.createElement('button');
    uploadBtn.type = 'button';
    uploadBtn.className = 'px-4 py-1.5 rounded-md bg-brand-orange hover:bg-orange-600 text-white font-bold text-xs transition shadow-sm';
    uploadBtn.textContent = 'Upload File';
    uploadBtn.addEventListener('click', () => {
      if (typeof triggerEcpUpload === 'function') {
        triggerEcpUpload(item.key);
      }
    });
    uploadTd.appendChild(uploadBtn);

    // Column 3: See upload file
    const seeTd = document.createElement('td');
    seeTd.className = 'p-3';

    if (isUploaded) {
      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'text-brand-orange hover:underline font-bold text-xs';
      viewBtn.textContent = file.name || 'View file';
      viewBtn.addEventListener('click', () => {
        if (typeof viewAdminTeacherEcpFile === 'function') {
          viewAdminTeacherEcpFile(teacherId, item.key);
        }
      });
      seeTd.appendChild(viewBtn);
    } else {
      const noFile = document.createElement('span');
      noFile.className = 'text-gray-400 italic text-xs';
      noFile.textContent = 'No file yet';
      seeTd.appendChild(noFile);
    }

    tr.append(reqTd, uploadTd, seeTd);
    tbody.appendChild(tr);
  });

  if (badge) {
    badge.textContent = `${uploadedCount} / ${ecpItems.length} Uploaded`;
  }
}

document.addEventListener('DOMContentLoaded', renderTeacherEcpVertical);
window.addEventListener('focus', renderTeacherEcpVertical);
window.addEventListener('storage', event => {
  if (
    !event.key ||
    event.key.startsWith('les_ecp_docs_') ||
    event.key.startsWith('les_ipcrf_docs_') ||
    event.key === 'les_teachers' ||
    event.key === 'les_current_user'
  ) {
    renderTeacherEcpVertical();
  }
});
window.addEventListener('ecp:documents-changed', renderTeacherEcpVertical);



window.updatePassword = function() {
  const isAdminView =
    (typeof currentUser !== 'undefined' && currentUser?.role === 'admin') ||
    (typeof currentRole !== 'undefined' && currentRole === 'admin' && !document.getElementById('view-ad-settings')?.classList.contains('hidden'));

  const currentInput = isAdminView
    ? (document.getElementById('admin-current-password') || document.querySelector('#view-ad-settings input[placeholder="Enter your Password"]'))
    : document.getElementById('current-password');
  const newInput = isAdminView
    ? (document.getElementById('admin-new-password') || document.querySelector('#view-ad-settings input[placeholder="At least 8 characters"]'))
    : document.getElementById('new-password');
  const confirmInput = isAdminView
    ? (document.getElementById('admin-confirm-password') || document.querySelector('#view-ad-settings input[placeholder="Re-enter new password"]'))
    : document.getElementById('confirm-password');

  const currentPass = currentInput ? currentInput.value.trim() : '';
  const newPass = newInput ? newInput.value.trim() : '';
  const confirmPass = confirmInput ? confirmInput.value.trim() : '';

  if (!currentPass || !newPass || !confirmPass) {
    alert('Please fill out Current Password, New Password, and Confirm New Password.');
    return;
  }
  if (newPass.length < 8) {
    alert('New password must be at least 8 characters long.');
    return;
  }
  if (newPass !== confirmPass) {
    alert('New password and confirmation do not match.');
    return;
  }

  let sessionUser = typeof currentUser !== 'undefined' && currentUser ? currentUser : null;
  if (!sessionUser) {
    try {
      sessionUser = JSON.parse(localStorage.getItem('les_current_user') || 'null');
    } catch (err) {
      sessionUser = null;
    }
  }

  if (isAdminView) {
    let storedAdmins = [];
    try {
      const parsed = JSON.parse(localStorage.getItem('les_admins') || '[]');
      storedAdmins = Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      storedAdmins = [];
    }

    const adminIndex = storedAdmins.findIndex(a =>
      (sessionUser?.id && String(a.id) === String(sessionUser.id)) ||
      (sessionUser?.fullname && String(a.fullname) === String(sessionUser.fullname))
    );
    const activeAdmin = adminIndex !== -1 ? storedAdmins[adminIndex] : (storedAdmins[0] || sessionUser);

    if (String(activeAdmin?.password || '').trim() && currentPass !== String(activeAdmin.password).trim()) {
      alert('Current password is incorrect.');
      return;
    }

    if (adminIndex !== -1) {
      storedAdmins[adminIndex] = { ...storedAdmins[adminIndex], password: newPass };
    } else if (storedAdmins.length > 0) {
      storedAdmins[0] = { ...storedAdmins[0], password: newPass };
    } else {
      storedAdmins.push({ id: sessionUser?.id || 'admin', fullname: sessionUser?.fullname || 'Principal Admin', password: newPass });
    }

    if (typeof admins !== 'undefined') admins = storedAdmins;
    localStorage.setItem('les_admins', JSON.stringify(storedAdmins));
    if (typeof currentUser !== 'undefined' && currentUser?.role === 'admin') {
      currentUser = { ...currentUser, password: newPass };
    }
  } else {
    let storedTeachers = [];
    try {
      const parsed = JSON.parse(localStorage.getItem('les_teachers') || '[]');
      storedTeachers = Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      storedTeachers = [];
    }

    const targetId = String(
      sessionUser?.id || sessionUser?.employee_id || sessionUser?.depedId || window.currentLoggedTeacherId || ''
    ).trim();
    const teacherIndex = storedTeachers.findIndex(t =>
      [t.id, t.employee_id, t.depedId].some(val => String(val || '').trim() === targetId)
    );
    const activeTeacher = teacherIndex !== -1 ? storedTeachers[teacherIndex] : sessionUser;

    if (String(activeTeacher?.password || '').trim() && currentPass !== String(activeTeacher.password).trim()) {
      alert('Current password is incorrect.');
      return;
    }

    if (teacherIndex !== -1) {
      storedTeachers[teacherIndex] = { ...storedTeachers[teacherIndex], password: newPass };
      if (typeof syncTeachersStorage === 'function') syncTeachersStorage(storedTeachers);
      else localStorage.setItem('les_teachers', JSON.stringify(storedTeachers));
    }

    const updatedSessionUser = { ...(sessionUser || {}), ...(activeTeacher || {}), password: newPass, role: 'teacher' };
    localStorage.setItem('les_current_user', JSON.stringify(updatedSessionUser));
    if (typeof currentUser !== 'undefined' && currentUser) currentUser = updatedSessionUser;
  }

  if (currentInput) currentInput.value = '';
  if (newInput) newInput.value = '';
  if (confirmInput) confirmInput.value = '';
  alert('Password updated successfully!');
};

function getAdminEcpTeachersList() {
  const map = new Map();
  const addEntry = (id, name, position) => {
    const teacherId = String(id || '').trim();
    if (!teacherId) return;
    map.set(teacherId, { id: teacherId, name: String(name || teacherId), position: String(position || 'Faculty Member') });
  };

  try {
    const storedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    if (Array.isArray(storedTeachers)) {
      storedTeachers.forEach(teacher => addEntry(
      teacher.id || teacher.employee_id || teacher.depedId,
        teacher.fullname || teacher.fullName || teacher.name,
        teacher.position
      ));
    }
  } catch (err) {}

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    const prefix = key && ['les_ecp_docs_', 'les_ipcrf_docs_'].find(value => key.startsWith(value));
    if (prefix) {
      const teacherId = getEcpTeacherIds(key.slice(prefix.length))[0];
      if (!map.has(teacherId)) addEntry(teacherId, teacherId, 'Faculty Member');
    }
  }

  return Array.from(map.values());
}

function viewAdminTeacherEcpFile(teacherId, reqKey) {
  const docs = typeof loadEcpDocuments === 'function' ? loadEcpDocuments(teacherId) : {};
  const doc = docs[reqKey];
  if (!doc || !doc.dataUrl) {
    alert('No file available for preview.');
    return;
  }

  const previewWin = window.open('', '_blank');
  if (!previewWin) {
    alert('Please allow pop-ups to preview this file.');
    return;
  }

  previewWin.document.title = doc.name || 'Teacher ECP Document';
  previewWin.document.body.style.cssText = 'margin:0;background:#1e293b;height:100vh;display:flex;align-items:center;justify-content:center;';

  if (String(doc.type || '').startsWith('image/')) {
    const img = previewWin.document.createElement('img');
    img.src = doc.dataUrl;
    img.alt = doc.name || 'Uploaded File';
    img.style.cssText = 'max-width:100%;max-height:100vh;object-fit:contain;';
    previewWin.document.body.appendChild(img);
  } else {
    const frame = previewWin.document.createElement('iframe');
    frame.src = doc.dataUrl;
    frame.title = doc.name || 'Uploaded File';
    frame.style.cssText = 'width:100%;height:100%;border:none;background:#fff;';
    previewWin.document.body.appendChild(frame);
  }
}

function renderAdminEcpSubmissions() {
  const tbody = document.getElementById('admin-ecp-table-body');
  if (!tbody) return;

  const searchQuery = String(document.getElementById('adminEcpSearchInput')?.value || '').trim().toLowerCase();
  const filterMode = document.getElementById('adminEcpFilterSelect')?.value || 'ALL';
  const reqDefs = ECP_REQUIREMENTS;

  const rowsData = getAdminEcpTeachersList()
    .map(teacher => {
      const docs = typeof loadEcpDocuments === 'function' ? loadEcpDocuments(teacher.id) : {};
      const uploadedItems = reqDefs
        .filter(req => Boolean(docs[req.key]?.dataUrl))
        .map(req => ({ req, file: docs[req.key] }));

      return {
        ...teacher,
        docs,
        uploadedItems,
        uploadedCount: uploadedItems.length,
        totalCount: reqDefs.length
      };
    })
    .filter(item => {
      const matchesSearch =
        !searchQuery ||
        item.name.toLowerCase().includes(searchQuery) ||
        item.id.toLowerCase().includes(searchQuery) ||
        item.position.toLowerCase().includes(searchQuery);

      if (!matchesSearch) return false;
      if (filterMode === 'WITH_UPLOADS') return item.uploadedCount > 0;
      if (filterMode === 'COMPLETE') return item.totalCount > 0 && item.uploadedCount === item.totalCount;
      if (filterMode === 'INCOMPLETE') return item.uploadedCount < item.totalCount;
      return true;
    });

  tbody.replaceChildren();

  if (rowsData.length === 0) {
    const emptyRow = document.createElement('tr');
    const emptyCell = document.createElement('td');
    emptyCell.colSpan = 4;
    emptyCell.className = 'p-8 text-center text-gray-400 italic';
    emptyCell.textContent = 'No matching teacher ECP submissions found.';
    emptyRow.appendChild(emptyCell);
    tbody.appendChild(emptyRow);
    return;
  }

  rowsData.forEach(entry => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-gray-50/80 align-top';

    // Column 1: Teacher info
    const infoTd = document.createElement('td');
    infoTd.className = 'p-3.5 border-r border-gray-200 min-w-[180px]';
    const nameEl = document.createElement('p');
    nameEl.className = 'font-black text-slate-900 text-xs';
    nameEl.textContent = entry.name;
    const metaEl = document.createElement('p');
    metaEl.className = 'text-[10px] text-gray-500 mt-0.5';
    metaEl.textContent = `${entry.id} • ${entry.position}`;
    infoTd.append(nameEl, metaEl);

    // Column 2: Progress counter
    const progTd = document.createElement('td');
    progTd.className = 'p-3.5 border-r border-gray-200 whitespace-nowrap';
    const progBadge = document.createElement('span');
    progBadge.className = 'px-2.5 py-1 rounded-full bg-orange-50 text-brand-orange border border-orange-200 font-extrabold text-[11px]';
    progBadge.textContent = `${entry.uploadedCount} / ${entry.totalCount} Uploaded`;
    progTd.appendChild(progBadge);

    // Column 3: Uploaded files list with View buttons
    const filesTd = document.createElement('td');
    filesTd.className = 'p-3.5 border-r border-gray-200';
    if (entry.uploadedItems.length === 0) {
      const noFiles = document.createElement('span');
      noFiles.className = 'text-gray-400 italic text-[11px]';
      noFiles.textContent = 'No files uploaded yet.';
      filesTd.appendChild(noFiles);
    } else {
      const listWrap = document.createElement('div');
      listWrap.className = 'space-y-1.5';
      entry.uploadedItems.forEach(({ req, file }) => {
        const row = document.createElement('div');
        row.className = 'flex flex-wrap items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5';

        const labelBlock = document.createElement('div');
        labelBlock.className = 'min-w-0';
        const reqTitle = document.createElement('p');
        reqTitle.className = 'font-bold text-slate-800 text-[11px]';
        reqTitle.textContent = req.label;
        const fileMeta = document.createElement('p');
        fileMeta.className = 'text-[10px] text-gray-500 truncate';
        fileMeta.textContent = `${file.name}${file.uploadedAt ? ` • ${file.uploadedAt}` : ''}`;
        labelBlock.append(reqTitle, fileMeta);

        const viewBtn = document.createElement('button');
        viewBtn.type = 'button';
        viewBtn.className = 'px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-900 text-white font-bold text-[10px] shrink-0 transition';
        viewBtn.textContent = 'View File';
        viewBtn.addEventListener('click', () => viewAdminTeacherEcpFile(entry.id, req.key));

        row.append(labelBlock, viewBtn);
        listWrap.appendChild(row);
      });
      filesTd.appendChild(listWrap);
    }

    // Column 4: Status badge
    const statusTd = document.createElement('td');
    statusTd.className = 'p-3.5 text-center whitespace-nowrap';
    const isComplete = entry.totalCount > 0 && entry.uploadedCount === entry.totalCount;
    const statusSpan = document.createElement('span');
    statusSpan.className = isComplete
      ? 'px-2.5 py-1 rounded bg-emerald-100 text-emerald-800 font-black text-[10px] uppercase'
      : entry.uploadedCount > 0
        ? 'px-2.5 py-1 rounded bg-amber-100 text-amber-800 font-black text-[10px] uppercase'
        : 'px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-bold text-[10px] uppercase';
    statusSpan.textContent = isComplete ? 'Complete' : entry.uploadedCount > 0 ? 'In Progress' : 'Pending';
    statusTd.appendChild(statusSpan);

    tr.append(infoTd, progTd, filesTd, statusTd);
    tbody.appendChild(tr);
  });
}

// Live updates across tabs, window focus, and tab switches
window.addEventListener('storage', (event) => {
  if (
    !event.key ||
    event.key.startsWith('les_ecp_docs_') ||
    event.key.startsWith('les_ipcrf_docs_') ||
    event.key === 'les_teachers' ||
    event.key === 'les_current_user'
  ) {
    renderAdminEcpSubmissions();
  }
});
window.addEventListener('ecp:documents-changed', renderAdminEcpSubmissions);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) renderAdminEcpSubmissions();
});

window.addEventListener('focus', renderAdminEcpSubmissions);
document.addEventListener('DOMContentLoaded', renderAdminEcpSubmissions);

function saveEcpDocument(teacherId, reqKey, fileObj) {
  const cleanId = getEcpTeacherIds(teacherId)[0];
  const storageKey = `les_ecp_docs_${cleanId}`;
  const existing = loadEcpDocuments(cleanId);
  existing[reqKey] = fileObj;

  try {
    localStorage.setItem(storageKey, JSON.stringify(existing));
    window.dispatchEvent(new CustomEvent('ecp:documents-changed', {
      detail: { teacherId: cleanId }
    }));
    return true;
  } catch (err) {
    console.error('Failed saving ECP document:', err);
    alert('Hindi na-save ang file—maaaring puno na ang browser storage (localStorage limit). Subukan ang mas maliit na file.');
    return false;
  }
}

window.triggerEcpUpload = function(reqKey) {
  if (!reqKey) return;

  const teacherId =
    getEcpTeacherId();

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx';
  fileInput.style.display = 'none';

  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.remove();
    if (!file) return;

    // Keep files reasonable for localStorage (e.g., up to ~3MB)
    const maxBytes = 3 * 1024 * 1024;
    if (file.size > maxBytes) {
      alert('File is too large for browser storage. Please choose a file under 3 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const record = {
        name: file.name,
        type: file.type || 'application/octet-stream',
        size: file.size,
        dataUrl: reader.result,
        uploadedAt: new Date().toLocaleString()
      };

      if (!saveEcpDocument(teacherId, reqKey, record)) return;
    };

    reader.onerror = () => {
      alert('Failed to read the selected file.');
    };

    reader.readAsDataURL(file);
  });

  document.body.appendChild(fileInput);
  fileInput.click();
};

(function () {
  const CERT_KEY = 'les_certificate_records';
  const CERT_TICK = 'les_certificate_last_update';

  function readFileData(file) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve(null);
      if (file.size > 2.5 * 1024 * 1024) {
        return reject(new Error('Dapat 2.5 MB o mas mababa ang file.'));
      }
      const reader = new FileReader();
      reader.onload = () => resolve({
        name: file.name,
        type: file.type || 'application/octet-stream',
        size: file.size,
        dataUrl: reader.result,
        uploadedAt: new Date().toLocaleString()
      });
      reader.onerror = () => reject(new Error('Hindi mabasa ang file.'));
      reader.readAsDataURL(file);
    });
  }

  function loadCerts() {
    try {
      const raw = localStorage.getItem(CERT_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveCerts(list) {
    localStorage.setItem(CERT_KEY, JSON.stringify(list));
    localStorage.setItem(CERT_TICK, String(Date.now()));
    renderAdminCertificates();
    renderTeacherCertificates();
  }

  function getTeachersList() {
    const map = new Map();
    const add = (id, name, pos) => {
      const k = String(id || '').trim();
      if (!k) return;
      const old = map.get(k);
      map.set(k, {
        id: k,
        name: String(name || old?.name || ('Teacher ' + k)).trim(),
        position: String(pos || old?.position || 'Faculty Member').trim()
      });
    };

    try {
      const ts = JSON.parse(localStorage.getItem('les_teachers') || '[]');
      if (Array.isArray(ts)) {
        ts.forEach(t => add(t.id || t.employee_id || t.depedId, t.fullname || t.name, t.position));
      }
    } catch (_) {}

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('les_ecp_docs_')) {
        add(key.slice('les_ecp_docs_'.length));
      }
    }

    loadCerts().forEach(r => {
      if (r.teacherId) add(r.teacherId, r.teacherName, r.teacherPosition);
    });

    return Array.from(map.values());
  }

  function getCurrentTeacher() {
    let u = null;
    try {
      if (typeof currentUser !== 'undefined' && currentUser) u = currentUser;
      else u = JSON.parse(localStorage.getItem('les_current_user') || 'null');
    } catch (_) {}

    const id = String(u?.id || u?.employee_id || u?.depedId || window.currentLoggedTeacherId || '').trim();
    const found = getTeachersList().find(t => t.id === id);
    return {
      id,
      name: String(u?.fullname || u?.name || found?.name || (id ? 'Teacher ' + id : 'Teacher')).trim(),
      position: String(u?.position || found?.position || 'Faculty Member').trim()
    };
  }

  function ensureCertUIInsideSection() {
    const sec = document.getElementById('view-ad-certificates');
    if (!sec) return null;

    if (!document.getElementById('admin-certificates-tbody')) {
      sec.innerHTML = `
        <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 bg-gray-50 p-4 rounded-xl shadow-sm border border-gray-200 mb-4">
          <div>
            <h2 class="text-xl font-black text-slate-800 tracking-tight uppercase">CERTIFICATE MANAGEMENT</h2>
            <p class="text-xs font-semibold text-gray-500">Assign seminars/certificates and view uploaded PDF/image files from teachers in real time</p>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs font-bold">
            <input type="text" id="adminCertSearchInput" oninput="renderAdminCertificates()" placeholder="Search teacher, seminar, or ID..." class="px-3 py-1.5 bg-white border border-gray-300 rounded-lg outline-none">
            <select id="adminCertFilterSelect" onchange="renderAdminCertificates()" class="px-3 py-1.5 bg-white border border-gray-300 rounded-lg outline-none">
              <option value="ALL">All Records</option>
              <option value="UPLOADED">File Uploaded by Teacher</option>
              <option value="AWAITING_UPLOAD">Awaiting Teacher Upload</option>
              <option value="VERIFIED">Verified</option>
            </select>
          </div>
        </div>

        <form id="adminCertAssignForm" onsubmit="handleAdminAssignCertificate(event)" class="bg-white border border-gray-300 rounded-2xl shadow-sm p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end mb-4">
          <div>
            <label class="block text-[11px] font-black text-gray-700 uppercase mb-1">Teacher</label>
            <select id="adminCertTeacherSelect" required class="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-gray-50 outline-none">
              <option value="">Select Teacher...</option>
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-black text-gray-700 uppercase mb-1">Seminar / Training / Event</label>
            <input type="text" id="adminCertSeminarInput" required placeholder="e.g., DepEd Digital Literacy Seminar" class="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-gray-50 outline-none">
          </div>
          <div>
            <label class="block text-[11px] font-black text-gray-700 uppercase mb-1">Optional Admin File (PDF/Image)</label>
            <input type="file" id="adminCertFileInput" accept=".pdf,.png,.jpg,.jpeg,.webp" class="w-full px-2.5 py-1.5 text-[11px] border border-gray-300 rounded-lg bg-gray-50 outline-none">
          </div>
          <button type="submit" class="w-full py-2 px-4 rounded-lg bg-brand-orange hover:bg-orange-600 text-white font-black text-xs uppercase transition">
            Save / Assign Seminar
          </button>
        </form>

        <div class="bg-white border border-gray-300 rounded-2xl shadow-sm overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="bg-gray-100 border-b border-gray-300 font-black text-gray-700 uppercase">
                  <th class="p-3.5 border-r border-gray-200">Teacher / ID</th>
                  <th class="p-3.5 border-r border-gray-200">Seminar / Certificate Title</th>
                  <th class="p-3.5 border-r border-gray-200">Uploaded Certificate (PDF / Image)</th>
                  <th class="p-3.5 border-r border-gray-200 text-center">Status</th>
                  <th class="p-3.5 text-center">Actions</th>
                </tr>
              </thead>
              <tbody id="admin-certificates-tbody" class="divide-y divide-gray-200 font-semibold text-gray-700"></tbody>
            </table>
          </div>
        </div>
      `;
    }
    return sec;
  }

  function populateTeacherSelect() {
    const sel = document.getElementById('adminCertTeacherSelect');
    if (!sel) return;
    const prev = sel.value;
    const list = getTeachersList();
    sel.innerHTML = '<option value="">Select Teacher...</option><option value="__ALL_TEACHERS__">All Teachers</option>';
    list.forEach(t => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.name} (${t.id})`;
      sel.appendChild(opt);
    });
    if (prev && Array.from(sel.options).some(o => o.value === prev)) sel.value = prev;
  }

  window.openCertFilePreview = function (fileObj) {
    if (!fileObj || !fileObj.dataUrl) return alert('Walang file data.');
    const w = window.open('', '_blank');
    if (!w) return alert('I-allow ang pop-ups para makita ang file.');
    const isImg = String(fileObj.type || '').startsWith('image/') || /^data:image\//i.test(fileObj.dataUrl);
    w.document.write(
      isImg
        ? `<body style="margin:0;background:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;"><img src="${fileObj.dataUrl}" style="max-width:100%;max-height:100vh;object-fit:contain;"/></body>`
        : `<body style="margin:0;height:100vh;"><iframe src="${fileObj.dataUrl}" style="width:100%;height:100%;border:none;"></iframe></body>`
    );
    w.document.close();
  };

  window.handleAdminAssignCertificate = async function (e) {
    e.preventDefault();
    const tid = String(document.getElementById('adminCertTeacherSelect')?.value || '').trim();
    const seminar = String(document.getElementById('adminCertSeminarInput')?.value || '').trim();
    const file = document.getElementById('adminCertFileInput')?.files?.[0] || null;
    if (!tid || !seminar) return alert('Pumili ng teacher at ilagay ang seminar title.');

    let adminFile = null;
    try {
      adminFile = await readFileData(file);
    } catch (err) {
      return alert(err.message);
    }

    const targets = tid === '__ALL_TEACHERS__'
      ? getTeachersList()
      : [getTeachersList().find(t => t.id === tid) || { id: tid, name: 'Teacher ' + tid, position: 'Faculty Member' }];

    const recs = loadCerts();
    const now = new Date().toLocaleString();
    targets.forEach((t, i) => {
      recs.unshift({
        id: `cert_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        teacherId: t.id,
        teacherName: t.name,
        teacherPosition: t.position,
        seminarTitle: seminar,
        adminFile,
        teacherFile: null,
        status: adminFile ? 'UPLOADED' : 'AWAITING_UPLOAD',
        createdAt: now,
        updatedAt: Date.now()
      });
    });

    saveCerts(recs);
    document.getElementById('adminCertAssignForm')?.reset();
  };

  window.handleTeacherAddCertificate = async function (e) {
    e.preventDefault();
    const title = String(document.getElementById('teacherNewCertTitle')?.value || '').trim();
    const file = document.getElementById('teacherNewCertFile')?.files?.[0] || null;
    if (!title || !file) return alert('Ilagay ang seminar title at pumili ng PDF o image.');

    let doc = null;
    try {
      doc = await readFileData(file);
    } catch (err) {
      return alert(err.message);
    }

    const tc = getCurrentTeacher();
    const recs = loadCerts();
    recs.unshift({
      id: `cert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      teacherId: tc.id,
      teacherName: tc.name,
      teacherPosition: tc.position,
      seminarTitle: title,
      adminFile: null,
      teacherFile: doc,
      status: 'UPLOADED',
      createdAt: new Date().toLocaleString(),
      updatedAt: Date.now()
    });

    saveCerts(recs);
    document.getElementById('teacherAddCertForm')?.reset();
  };

  window.triggerTeacherCertUpload = function (recId) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.pdf,.png,.jpg,.jpeg,.webp';
    inp.style.display = 'none';
    inp.addEventListener('change', async () => {
      const f = inp.files?.[0];
      inp.remove();
      if (!f) return;
      let doc = null;
      try {
        doc = await readFileData(f);
      } catch (err) {
        return alert(err.message);
      }
      const tc = getCurrentTeacher();
      const updated = loadCerts().map(r =>
        r.id === recId
          ? {
              ...r,
              teacherId: r.teacherId || tc.id,
              teacherName: r.teacherName || tc.name,
              teacherPosition: r.teacherPosition || tc.position,
              teacherFile: doc,
              status: r.status === 'VERIFIED' ? 'VERIFIED' : 'UPLOADED',
              updatedAt: Date.now()
            }
          : r
      );
      saveCerts(updated);
    });
    document.body.appendChild(inp);
    inp.click();
  };

  window.markCertificateVerified = function (recId) {
    saveCerts(loadCerts().map(r => (r.id === recId ? { ...r, status: 'VERIFIED', updatedAt: Date.now() } : r)));
  };

  window.deleteCertificateEntry = function (recId) {
    saveCerts(loadCerts().filter(r => r.id !== recId));
  };

  window.renderAdminCertificates = function () {
    ensureCertUIInsideSection();
    populateTeacherSelect();
    const tbody = document.getElementById('admin-certificates-tbody');
    if (!tbody) return;

    const q = String(document.getElementById('adminCertSearchInput')?.value || '').trim().toLowerCase();
    const f = document.getElementById('adminCertFilterSelect')?.value || 'ALL';

    const rows = loadCerts().filter(r => {
      const hasUp = Boolean(r.teacherFile && r.teacherFile.dataUrl);
      if (f === 'UPLOADED' && !hasUp) return false;
      if (f === 'AWAITING_UPLOAD' && hasUp) return false;
      if (f === 'VERIFIED' && r.status !== 'VERIFIED') return false;
      if (!q) return true;
      return (
        String(r.teacherName || '').toLowerCase().includes(q) ||
        String(r.teacherId || '').toLowerCase().includes(q) ||
        String(r.seminarTitle || '').toLowerCase().includes(q) ||
        String(r.teacherFile?.name || '').toLowerCase().includes(q)
      );
    });

    tbody.innerHTML = '';
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="p-8 text-center text-gray-400 italic text-xs">Walang seminar o certificate record na nakalagay.</td></tr>';
      return;
    }

    rows.forEach(r => {
      const hasUp = Boolean(r.teacherFile && r.teacherFile.dataUrl);
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-gray-50/80 align-top border-b border-gray-200';

      const statusCls = r.status === 'VERIFIED' ? 'bg-emerald-100 text-emerald-800' : hasUp ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800';
      const statusTxt = r.status === 'VERIFIED' ? 'VERIFIED' : hasUp ? 'UPLOADED' : 'PENDING UPLOAD';

      tr.innerHTML = `
        <td class="p-3.5 border-r border-gray-200 min-w-[170px]">
          <p class="font-black text-slate-900 text-xs">${r.teacherName || ('Teacher ' + r.teacherId)}</p>
          <p class="text-[10px] text-gray-500 mt-0.5">ID: ${r.teacherId} • ${r.teacherPosition || 'Faculty Member'}</p>
        </td>
        <td class="p-3.5 border-r border-gray-200 min-w-[200px]">
          <p class="font-bold text-slate-800 text-xs">${r.seminarTitle}</p>
          <p class="text-[10px] text-gray-500 mt-0.5">${r.createdAt || ''}</p>
        </td>
        <td class="p-3.5 border-r border-gray-200 min-w-[230px] cert-files-cell"></td>
        <td class="p-3.5 border-r border-gray-200 text-center whitespace-nowrap">
          <span class="px-2.5 py-1 rounded-full ${statusCls} text-[10px] font-black uppercase">${statusTxt}</span>
        </td>
        <td class="p-3.5 text-center whitespace-nowrap cert-actions-cell"></td>
      `;

      const filesCell = tr.querySelector('.cert-files-cell');
      if (hasUp) {
        const box = document.createElement('div');
        box.className = 'flex items-center justify-between gap-2 bg-emerald-50/70 border border-emerald-200 rounded-lg px-2.5 py-1.5';
        box.innerHTML = `<div class="min-w-0"><p class="font-bold text-emerald-900 text-[10px] uppercase">Teacher Upload</p><p class="text-[11px] font-semibold text-slate-800 truncate">${r.teacherFile.name}</p></div><button type="button" class="px-2.5 py-1 rounded bg-slate-800 text-white font-bold text-[10px] shrink-0">View File</button>`;
        box.querySelector('button').addEventListener('click', () => window.openCertFilePreview(r.teacherFile));
        filesCell.appendChild(box);
      } else {
        filesCell.innerHTML = '<p class="text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 text-[11px] italic">Naghihintay ng PDF o image upload mula sa teacher...</p>';
      }

      if (r.adminFile && r.adminFile.dataUrl) {
        const abox = document.createElement('div');
        abox.className = 'flex items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 mt-2';
        abox.innerHTML = `<div class="min-w-0"><p class="font-bold text-slate-700 text-[10px] uppercase">Admin Attachment</p><p class="text-[11px] text-gray-600 truncate">${r.adminFile.name}</p></div><button type="button" class="px-2 py-1 rounded bg-gray-200 text-slate-800 font-bold text-[10px] shrink-0">Preview</button>`;
        abox.querySelector('button').addEventListener('click', () => window.openCertFilePreview(r.adminFile));
        filesCell.appendChild(abox);
      }

      const actCell = tr.querySelector('.cert-actions-cell');
      if (hasUp && r.status !== 'VERIFIED') {
        const vb = document.createElement('button');
        vb.type = 'button';
        vb.className = 'px-2.5 py-1 rounded bg-emerald-600 text-white font-bold text-[10px] mr-1.5';
        vb.textContent = 'Verify';
        vb.addEventListener('click', () => window.markCertificateVerified(r.id));
        actCell.appendChild(vb);
      }
      const db = document.createElement('button');
      db.type = 'button';
      db.className = 'px-2.5 py-1 rounded bg-rose-100 text-rose-800 font-bold text-[10px]';
      db.textContent = 'Delete';
      db.addEventListener('click', () => window.deleteCertificateEntry(r.id));
      actCell.appendChild(db);

      tbody.appendChild(tr);
    });
  };

  window.renderTeacherCertificates = function () {
    const grid = document.getElementById('teacher-certificates-grid');
    const badge = document.getElementById('teacherCertSummaryBadge');
    if (!grid) return;

    const tc = getCurrentTeacher();
    const mine = loadCerts().filter(r => String(r.teacherId || '').trim() === tc.id);
    const upCount = mine.filter(r => Boolean(r.teacherFile && r.teacherFile.dataUrl)).length;
    if (badge) badge.textContent = `${upCount} / ${mine.length} Uploaded`;

    grid.innerHTML = '';
    if (!mine.length) {
      grid.innerHTML = '<div class="col-span-full p-8 text-center text-gray-400 italic text-xs border border-dashed border-gray-200 rounded-xl">Wala pang seminar na naka-assign. Pwede ka ring mag-upload ng certificate sa itaas.</div>';
      return;
    }

    mine.forEach(r => {
      const hasUp = Boolean(r.teacherFile && r.teacherFile.dataUrl);
      const card = document.createElement('div');
      card.className = 'border border-gray-200 rounded-xl p-4 bg-gray-50/50 flex flex-col justify-between gap-3';
      const statusCls = r.status === 'VERIFIED' ? 'bg-emerald-100 text-emerald-800' : hasUp ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800';
      const statusLbl = r.status === 'VERIFIED' ? 'Verified' : hasUp ? 'Uploaded' : 'Needs File';

      card.innerHTML = `
        <div>
          <div class="flex items-start justify-between gap-2">
            <p class="font-bold text-slate-900 text-xs">${r.seminarTitle}</p>
            <span class="px-2 py-0.5 rounded-full ${statusCls} text-[10px] font-black uppercase shrink-0">${statusLbl}</span>
          </div>
          <p class="text-[10px] text-gray-500 mt-1">${r.createdAt || ''}</p>
        </div>
        <div class="text-xs bg-white border border-gray-200 rounded-lg p-2.5">
          ${hasUp ? `<span class="font-bold text-brand-orange">${r.teacherFile.name}</span>` : `<span class="text-gray-400 italic">Wala pang na-upload na PDF o image.</span>`}
        </div>
        <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-200 tc-cert-btns"></div>
      `;

      const btns = card.querySelector('.tc-cert-btns');
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'px-3 py-1.5 rounded-md bg-brand-orange text-white font-bold text-xs';
      upBtn.textContent = hasUp ? 'Replace File (PDF/Img)' : 'Upload File (PDF/Img)';
      upBtn.addEventListener('click', () => window.triggerTeacherCertUpload(r.id));
      btns.appendChild(upBtn);

      if (hasUp) {
        const vw = document.createElement('button');
        vw.type = 'button';
        vw.className = 'px-3 py-1.5 rounded-md bg-slate-800 text-white font-bold text-xs';
        vw.textContent = 'View File';
        vw.addEventListener('click', () => window.openCertFilePreview(r.teacherFile));
        btns.appendChild(vw);
      }

      grid.appendChild(card);
    });
  };

  function showAdminCertTab() {
    const teacherPortal = document.getElementById('teacher-portal-wrapper');
    const teacherIsActive =
      (typeof currentUser !== 'undefined' && currentUser?.role === 'teacher') ||
      (teacherPortal && !teacherPortal.classList.contains('hidden'));
    if (teacherIsActive) return;

    const sec = ensureCertUIInsideSection();
    if (!sec) return;
    document.querySelectorAll('.admin-view').forEach(v => {
      if (v !== sec) {
        v.classList.add('hidden');
        v.style.display = 'none';
      }
    });
    let parent = sec.parentElement;
    while (parent && parent !== document.body) {
      parent.classList.remove('hidden');
      if (getComputedStyle(parent).display === 'none') parent.style.display = 'block';
      parent = parent.parentElement;
    }
    sec.classList.remove('hidden');
    sec.style.display = 'block';
    renderAdminCertificates();
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button, a');
    if (!btn) return;
    if (!btn.closest('#admin-portal-wrapper') || btn.closest('#teacher-portal-wrapper')) return;
    const label = (btn.textContent || '').trim().toLowerCase();
    if (label === 'certificate' || label === 'certificate management' || btn.id === 'nav-ad-certificates') {
      setTimeout(showAdminCertTab, 0);
    }
  });

  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === CERT_KEY || e.key === CERT_TICK || e.key === 'les_teachers' || e.key === 'les_current_user') {
      renderAdminCertificates();
      renderTeacherCertificates();
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    ensureCertUIInsideSection();
    renderAdminCertificates();
    renderTeacherCertificates();
  });
})();

window.showAdminCertificationView = function () {
  document.querySelectorAll('.admin-view').forEach(el => el.classList.add('hidden'));
  const target = document.getElementById('view-ad-certificates');
  if (target) target.classList.remove('hidden');
  if (typeof window.renderAdminCertificates === 'function') {
    window.renderAdminCertificates();
  }
};

(function () {
  function forceHideAdminCertInTeacherPortal() {
    const adminCert = document.getElementById('view-ad-certificates');
    if (adminCert) {
      adminCert.classList.add('hidden');
      adminCert.style.setProperty('display', 'none', 'important');
    }
  }

  function showOnlyActiveTeacherView(tabName) {
    const wrapper = document.getElementById('teacher-portal-wrapper');
    if (!wrapper) return;

    wrapper.querySelectorAll('.teacher-view').forEach(view => {
      const isActive = view.id === `view-${tabName}`;
      view.classList.toggle('hidden', !isActive);
      view.style.display = isActive ? 'block' : 'none';
    });

    const activeView = document.getElementById(`view-${tabName}`);
    if (activeView && wrapper.contains(activeView)) {
      activeView.classList.remove('hidden');
      activeView.style.display = 'block';
    }
  }

  // Kapag nag-click sa loob ng Teacher portal sidebar/nav
  document.addEventListener('click', (e) => {
    const teacherNavBtn = e.target.closest('#teacher-portal-wrapper aside button, #teacher-portal-wrapper aside a, #teacher-portal-wrapper nav button, #teacher-portal-wrapper nav a');
    if (!teacherNavBtn) return;
    forceHideAdminCertInTeacherPortal();
    setTimeout(forceHideAdminCertInTeacherPortal, 0);
    setTimeout(forceHideAdminCertInTeacherPortal, 50);
  }, true);

  // I-wrap din ang switchTeacherTab para siguradong natatago ang #view-ad-certificates
  const prevSwitchTeacherTab = window.switchTeacherTab;
  if (typeof prevSwitchTeacherTab === 'function') {
    window.switchTeacherTab = function (tabName) {
      const cleanTab = String(tabName || '').trim();
      const res = prevSwitchTeacherTab.apply(this, arguments);
      forceHideAdminCertInTeacherPortal();
      showOnlyActiveTeacherView(cleanTab);
      forceHideAdminCertInTeacherPortal();
      return res;
    };
  }
})();
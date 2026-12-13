// ==================== GLOBAL STATE & CONSTANTS ====================
let currentUser = null;
let currentRole = 'teacher';
let calendarDate = new Date();
let uploadedMemoFile = null;
let uploadedMemoFileReadPromise = Promise.resolve();
let currentAuthMode = 'login';

const DEFAULT_ADMIN_ACCOUNT = {
  id: 'ADMIN-001',
  fullname: 'School Administrator',
  password: 'AdminPassword123',
  position: 'Principal / Administrator',
  role: 'admin'
};

let admins = (() => {
  try {
    const parsed = JSON.parse(localStorage.getItem('les_admins') || 'null');
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch (e) {}
  const initial = [DEFAULT_ADMIN_ACCOUNT];
  localStorage.setItem('les_admins', JSON.stringify(initial));
  return initial;
})();

window.currentLoggedTeacherId = window.currentLoggedTeacherId || '1234';

const DEFAULT_PAYROLL_DATA = {
  grossPay: 0,
  allowances: 0,
  deductions: 0,
};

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

const SG_TO_RANK_MAP = {
  'SG-11': 'Teacher I',
  'SG-12': 'Teacher II',
  'SG-13': 'Teacher III',
  'SG-14': 'Head Teacher I',
  'SG-15': 'Head Teacher II',
  'SG-16': 'Head Teacher III',
  'SG-17': 'Teacher VII',
  'SG-18': 'Master Teacher I',
  'SG-19': 'Master Teacher II',
  'SG-20': 'Master Teacher III'
};

const RANK_TO_SG_MAP = {
  'teacher i': 'SG-11',
  'teacher ii': 'SG-12',
  'teacher iii': 'SG-13',
  'head teacher i': 'SG-14',
  'head teacher ii': 'SG-15',
  'head teacher iii': 'SG-16',
  'teacher vii': 'SG-17',
  'master teacher i': 'SG-18',
  'master teacher ii': 'SG-19',
  'master teacher iii': 'SG-20'
};

function extractSgCode(rawVal) {
  const match = String(rawVal || '').toUpperCase().match(/SG-\d+/);
  return match ? match[0] : '';
}

function resolveTeacherRank(rawRank, rawGrade, fallbackRank = 'Teacher I') {
  const cleanedRank = String(rawRank || '')
    .replace(/\(sg-\d+\)/i, '')
    .replace(/\/?\s*step\s*\d+/i, '')
    .trim();

  if (cleanedRank && !/^sg-\d+$/i.test(cleanedRank)) {
    return cleanedRank;
  }

  const sgCode = extractSgCode(rawGrade || rawRank);
  if (sgCode && SG_TO_RANK_MAP[sgCode]) {
    return SG_TO_RANK_MAP[sgCode];
  }

  return String(fallbackRank || 'Teacher I').trim() || 'Teacher I';
}

function resolveTeacherSg(rawGrade, rawRank, fallbackSg = 'SG-11') {
  const directSg = extractSgCode(rawGrade);
  if (directSg) return directSg;

  const gradeFromPos = extractSgCode(rawRank);
  if (gradeFromPos) return gradeFromPos;

  const cleanRankKey = String(rawRank || '')
    .replace(/\(sg-\d+\)/i, '')
    .replace(/\/?\s*step\s*\d+/i, '')
    .trim()
    .toLowerCase();

  if (cleanRankKey && RANK_TO_SG_MAP[cleanRankKey]) {
    return RANK_TO_SG_MAP[cleanRankKey];
  }

  return extractSgCode(fallbackSg) || String(fallbackSg || 'SG-11').trim();
}

// ==================== NUMERICAL SORT FOR TEACHER EMPLOYEE ID ====================
(function installNumericalTeacherSort() {
  if (window.__numericalTeacherSortInstalled) return;
  window.__numericalTeacherSortInstalled = true;

  function extractTrailingNumber(idStr) {
    const m = String(idStr || '').trim().match(/(\d+)\s*$/);
    return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
  }

  function compareTeacherIdsNumerical(aId, bId) {
    const aStr = String(aId || '').trim();
    const bStr = String(bId || '').trim();
    const prefixA = aStr.replace(/\d+\s*$/, '').toLowerCase();
    const prefixB = bStr.replace(/\d+\s*$/, '').toLowerCase();

    if (prefixA !== prefixB) {
      return prefixA.localeCompare(prefixB);
    }

    const numA = extractTrailingNumber(aStr);
    const numB = extractTrailingNumber(bStr);
    if (numA !== numB) {
      return numA - numB;
    }

    return aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: 'base' });
  }

  function sortTeacherArrayInPlace(arr) {
    if (!Array.isArray(arr)) return;
    arr.sort((a, b) => {
      const idA = a && (a.id || a.employee_id || a.login_id || '');
      const idB = b && (b.id || b.employee_id || b.login_id || '');
      return compareTeacherIdsNumerical(idA, idB);
    });
  }

  function sortRenderedTeacherTableRows() {
    const rows = Array.from(document.querySelectorAll('table tbody tr'));
    if (!rows.length) return;

    const teacherRows = rows.filter((tr) => {
      const firstCellText = (tr.cells && tr.cells[0] ? tr.cells[0].innerText || tr.cells[0].textContent : '').trim();
      return /[A-Za-z]+-\d{4}-\d+/.test(firstCellText);
    });

    if (teacherRows.length < 2) return;
    const tbody = teacherRows[0].parentElement;
    if (!tbody) return;

    const sorted = teacherRows.slice().sort((trA, trB) => {
      const idA = (trA.cells[0]?.innerText || trA.cells[0]?.textContent || '').trim();
      const idB = (trB.cells[0]?.innerText || trB.cells[0]?.textContent || '').trim();
      return compareTeacherIdsNumerical(idA, idB);
    });

    const alreadyOrdered = sorted.every((el, idx) => el === teacherRows[idx]);
    if (!alreadyOrdered) {
      sorted.forEach((tr) => tbody.appendChild(tr));
    }
  }

  function applyNumericalTeacherOrder() {
    try {
      if (typeof teachers !== 'undefined' && Array.isArray(teachers)) {
        sortTeacherArrayInPlace(teachers);
      }
    } catch (_) {}

    if (Array.isArray(window.teachers)) {
      sortTeacherArrayInPlace(window.teachers);
    }

    try {
      const raw = localStorage.getItem('les_teachers');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          sortTeacherArrayInPlace(parsed);
          localStorage.setItem('les_teachers', JSON.stringify(parsed));
        }
      }
    } catch (_) {}

    sortRenderedTeacherTableRows();
  }

  window.applyNumericalTeacherOrder = applyNumericalTeacherOrder;

  setInterval(applyNumericalTeacherOrder, 700);
})();

// ==================== GLOBAL SEARCH ====================
// 1. Admin Global Search (Filters tables, rows, and cards in the active admin view)
function handleAdminGlobalSearch(query) {
  const searchTerm = query.toLowerCase().trim();
  
  // Find the currently visible admin view section
  const activeSection = document.querySelector('.admin-view:not(.hidden)');
  if (!activeSection) return;

  // Search through table rows inside the active section
  const tableRows = activeSection.querySelectorAll('tbody tr');
  if (tableRows.length > 0) {
    tableRows.forEach(row => {
      const rowText = row.textContent.toLowerCase();
      if (rowText.includes(searchTerm) || searchTerm === '') {
        row.style.display = '';
      } else {
        row.style.display = 'none';
      }
    });
    return;
  }

  // If no tables, search through cards, list items, or grid blocks
  const searchableCards = activeSection.querySelectorAll('.grid > div, .divide-y > div, li');
  searchableCards.forEach(card => {
    const cardText = card.textContent.toLowerCase();
    if (cardText.includes(searchTerm) || searchTerm === '') {
      card.style.display = '';
    } else {
      card.style.display = 'none';
    }
  });
}

// 2. Teacher Global Search (Filters tables, rows, and cards in the active teacher view)
function handleTeacherGlobalSearch(query) {
  const searchTerm = query.toLowerCase().trim();
  
  // Find the currently visible teacher view section
  const activeSection = document.querySelector('.teacher-view:not(.hidden)');
  if (!activeSection) return;

  // Search through table rows inside the active section
  const tableRows = activeSection.querySelectorAll('tbody tr');
  if (tableRows.length > 0) {
    tableRows.forEach(row => {
      const rowText = row.textContent.toLowerCase();
      if (rowText.includes(searchTerm) || searchTerm === '') {
        row.style.display = '';
      } else {
        row.style.display = 'none';
      }
    });
    return;
  }

  // If no tables, search through cards or list items
  const searchableCards = activeSection.querySelectorAll('.grid > div, .divide-y > div, li');
  searchableCards.forEach(card => {
    const cardText = card.textContent.toLowerCase();
    if (cardText.includes(searchTerm) || searchTerm === '') {
      card.style.display = '';
    } else {
      card.style.display = 'none';
    }
  });
}

// ==================== REAL TIME CLOCK ====================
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

// ==================== CAM SCANNER CODE ====================
let mediaStream = null;
let capturedScannedDataUrl = null;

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

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert('Camera API is not supported in this browser.');
      return;
    }

    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' }
    });

    if (video) {
      video.srcObject = mediaStream;
      video.classList.remove('hidden');
    }
    if (placeholder) placeholder.classList.add('hidden');
    if (preview) preview.classList.add('hidden');
    if (btnCapture) btnCapture.disabled = false;
  } catch (err) {
    alert('Unable to access camera. Please check permissions.');
  }
}

function capturePhoto() {
  const video = document.getElementById('scannerVideo');
  const canvas = document.getElementById('scannerCanvas');
  const preview = document.getElementById('scannedImagePreview');
  const placeholder = document.getElementById('scannerPlaceholder');
  const btnCapture = document.getElementById('btnCapture');

  if (!video || !canvas) {
    alert('Scanner video or canvas element not found.');
    return;
  }

  if (!mediaStream || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    alert('Camera feed is not ready yet. Please wait a moment and try again.');
    return;
  }

  const width = video.videoWidth;
  const height = video.videoHeight;

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    alert('Unable to initialize canvas context.');
    return;
  }

  ctx.drawImage(video, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  capturedScannedDataUrl = dataUrl;
  window.lastScannedImageDataUrl = dataUrl;

  if (preview) {
    preview.src = dataUrl;
    preview.classList.remove('hidden');
  }
  if (placeholder) {
    placeholder.classList.add('hidden');
  }

  stopCamera();
  if (btnCapture) {
    btnCapture.disabled = true;
  }
}

function downloadCapturedPicture() {
  const imageData = capturedScannedDataUrl || window.lastScannedImageDataUrl;
  if (!imageData) {
    alert('Please capture a document photo first.');
    return;
  }

  const rawTitle = String(document.getElementById('scannedDocTitle')?.value || '').trim();
  const baseName =
    rawTitle
      .replace(/\.(jpg|jpeg|png|webp|pdf)$/i, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || `Scanned_Document_${Date.now()}`;

  const link = document.createElement('a');
  link.href = imageData;
  link.download = `${baseName}.jpg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function stopCamera() {
  if (mediaStream) {
    mediaStream.getTracks().forEach(track => track.stop());
    mediaStream = null;
  }
  const video = document.getElementById('scannerVideo');
  if (video) video.classList.add('hidden');
}

window.openCamScanner = openCamScanner;
window.closeCamScanner = closeCamScanner;
window.startCamera = startCamera;
window.capturePhoto = capturePhoto;
window.downloadCapturedPicture = downloadCapturedPicture;
window.stopCamera = stopCamera;

// ==================== SHARED HELPERS ====================
function switchAccountUI(newAccount) {
  if (!newAccount || typeof newAccount !== 'object') return;

  const teacherList =
    typeof getTeacherListSafe === 'function' ? getTeacherListSafe() : [];

  const candidateId = String(
    newAccount.id ||
      newAccount.employee_id ||
      newAccount.employeeId ||
      newAccount.depedId ||
      newAccount.teacherId ||
      ''
  ).trim();

  const matchedTeacher =
    (candidateId && typeof matchesTeacherRecord === 'function'
      ? teacherList.find(t => matchesTeacherRecord(t, candidateId))
      : null) || {};

  let savedTeacherProfile = {};
  if (candidateId) {
    try {
      savedTeacherProfile =
        JSON.parse(localStorage.getItem(`les_teacher_profile_${candidateId}`) || '{}') || {};
    } catch (_) {
      savedTeacherProfile = {};
    }
  }

  const normalizedAccount = {
    ...matchedTeacher,
    ...savedTeacherProfile,
    ...newAccount,
    id: candidateId || matchedTeacher.id || '',
    employee_id:
      newAccount.employee_id ||
      matchedTeacher.employee_id ||
      candidateId ||
      ''
  };

  window.currentUser = normalizedAccount;
  window.activeUser = normalizedAccount;
  if (typeof currentUser !== 'undefined') {
    currentUser = normalizedAccount;
  }
  if (candidateId) {
    window.currentLoggedTeacherId = candidateId;
  }

  localStorage.setItem('activeUser', JSON.stringify(normalizedAccount));
  localStorage.setItem('currentUser', JSON.stringify(normalizedAccount));
  localStorage.setItem('les_current_user', JSON.stringify(normalizedAccount));

  const fullName = String(
    normalizedAccount.full_name ||
      normalizedAccount.fullName ||
      normalizedAccount.fullname ||
      normalizedAccount.name ||
      ''
  ).trim();
  if (!fullName) return;

  const parts = fullName.split(/\s+/).filter(Boolean);
  const initials = parts.slice(0, 2).map(p => p[0].toUpperCase()).join('') || 'TU';
  const avatarUrl = String(
    normalizedAccount.photo ||
      normalizedAccount.avatar_url ||
      normalizedAccount.avatar ||
      ''
  ).trim();

  const headerName = document.querySelector(
    '#headerUserName, .header-user-name, [data-header-username], #teacher-header-name, [data-header-name]'
  );
  if (headerName) headerName.textContent = fullName;

  const headerAvatar = document.querySelector(
    '#headerUserAvatar, .header-user-avatar, [data-header-avatar]'
  );
  if (headerAvatar) {
    headerAvatar.innerHTML = avatarUrl
      ? `<img src="${avatarUrl}" alt="${escapeAdminRequestText(fullName)}" class="w-full h-full object-cover rounded-full block" />`
      : initials;
  }

  const profName = document.getElementById('prof-display-name');
  if (profName) profName.textContent = fullName.toUpperCase();

  const profAvatar = document.getElementById('prof-avatar-container') || document.getElementById('prof-avatar');
  if (profAvatar) {
    profAvatar.innerHTML = avatarUrl
      ? `<img src="${avatarUrl}" alt="${escapeAdminRequestText(fullName)}" class="w-full h-full object-cover rounded-full block" />`
      : `<span id="prof-display-avatar-text">${initials}</span>`;
  }
}

function onAccountSelected(selectedUser) {
  switchAccountUI(selectedUser);
  if (typeof renderTeacherProfileView === 'function') {
    renderTeacherProfileView();
  }
}

function syncHeaderAvatar(photoSrc, displayName = 'Teacher') {
  // Palitan ang selector na ito kung iba ang ID o class ng avatar sa upper-right header mo
  const headerAvatar = document.querySelector(
    '#header-avatar, #topbar-avatar, #user-avatar, header [id*="avatar"], .header-avatar'
  );
  applyAvatarImage(headerAvatar, photoSrc, `${displayName} profile photo`);
}

function parseAmount(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(/[^0-9.-]+/g, '');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function formatCurrency(amount) {
  const num = parseAmount(amount);
  return '₱' + num.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function escapeAdminRequestText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function syncTeachersStorage(list) {
  if (!Array.isArray(list)) return;
  try {
    localStorage.setItem('les_teachers', JSON.stringify(list));
  } catch (err) {
    console.error('Failed to sync les_teachers:', err);
  }
}

function getCurrentTeacherIdentity() {
  let user = null;
  if (typeof currentUser !== 'undefined' && currentUser && typeof currentUser === 'object') {
    user = currentUser;
  } else if (typeof getActiveSessionUser === 'function') {
    user = getActiveSessionUser();
  }

  if (!user || typeof user !== 'object') {
    try {
      const parsed = JSON.parse(localStorage.getItem('les_current_user') || 'null');
      if (parsed && typeof parsed === 'object') user = parsed;
    } catch (err) {
      user = null;
    }
  }

  const teacherId = String(
    user?.id ||
      user?.teacherId ||
      user?.employeeId ||
      user?.employee_id ||
      user?.depedId ||
      window.currentLoggedTeacherId ||
      ''
  ).trim();

  const teacherName = String(
    user?.name ||
      user?.fullName ||
      user?.fullname ||
      user?.teacherName ||
      teacherId ||
      'Teacher User'
  ).trim();

  return { teacherId, teacherName };
}

function isForCurrentTeacher(item, currentTeacherId) {
  if (!currentTeacherId) return false;
  const itemTeacherId = String(
    item?.teacherId || item?.recipientId || item?.employeeId || ''
  ).trim();
  return itemTeacherId !== '' && itemTeacherId === currentTeacherId;
}

function renderTeacherProfile() {
  const profile =
    typeof getTeacherProfileData === 'function' ? getTeacherProfileData() : null;
  if (!profile) return;

  const displayName = String(profile.name || profile.fullname || 'Teacher User').trim();
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('') || 'TU';

  const nameEl =
    document.getElementById('teacher-header-name') ||
    document.querySelector('[data-header-name]');
  if (nameEl) {
    nameEl.textContent = displayName;
  }

  const avatarEl =
    document.getElementById('teacher-header-initials') ||
    document.querySelector('[data-header-avatar="true"]') ||
    document.querySelector('[data-header-avatar]');

  if (avatarEl) {
    const photoSrc = String(
      profile.photo || profile.avatar_url || profile.avatar || ''
    ).trim();
    const isValidPhoto =
      photoSrc.startsWith('data:image/') ||
      photoSrc.startsWith('https://') ||
      photoSrc.startsWith('http://');

    if (isValidPhoto) {
      const safeName =
        typeof escapeAdminRequestText === 'function'
          ? escapeAdminRequestText(displayName)
          : displayName;
      avatarEl.innerHTML = `<img src="${photoSrc}" alt="${safeName}" class="w-full h-full object-cover rounded-full block" />`;
    } else {
      avatarEl.textContent = initials;
    }
  }
}
window.renderTeacherProfile = renderTeacherProfile;

// ==================== TEACHER GMAIL OTP VERIFICATION (8-DIGIT) ====================
const TEACHER_OTP_STORAGE_PREFIX = 'les_teacher_otp_email_';
const TEACHER_OTP_CHALLENGE_PREFIX = 'les_teacher_otp_challenge_';
const TEACHER_OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes

let activeOtpModalState = null;
let activeOtpCountdownTimer = null;

function isValidOtpGmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || clean.endsWith('@tedmas.local')) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

function normalizeTeacherKey(teacherLike) {
  if (!teacherLike) return '';
  if (typeof teacherLike === 'string') return teacherLike.trim();
  return String(
    teacherLike.id ||
    teacherLike.employee_id ||
    teacherLike.depedId ||
    teacherLike.login_id ||
    ''
  ).trim();
}

function getActiveTeacherRecord() {
  let user =
    (typeof getCurrentUserSafe === 'function' && getCurrentUserSafe()) ||
    (typeof currentUser !== 'undefined' && currentUser) ||
    window.currentUser ||
    null;

  if (!user) {
    try {
      user = JSON.parse(localStorage.getItem('les_current_user') || 'null');
    } catch (_) {
      user = null;
    }
  }
  return user;
}

function getRegisteredTeacherOtpEmail(teacherLike) {
  const target = teacherLike || getActiveTeacherRecord();
  const teacherId = normalizeTeacherKey(target);

  if (teacherId) {
    try {
      const saved = localStorage.getItem(`${TEACHER_OTP_STORAGE_PREFIX}${teacherId}`);
      if (isValidOtpGmail(saved)) return saved.trim().toLowerCase();
    } catch (_) {}
  }

  if (target && typeof target === 'object') {
    const candidates = [
      target.otpEmail,
      target.otp_email,
      target.verificationEmail,
      target.email,
      target.data?.otpEmail,
      target.data?.otp_email,
      target.data?.email
    ];
    for (const candidate of candidates) {
      if (isValidOtpGmail(candidate)) {
        return String(candidate).trim().toLowerCase();
      }
    }
  }

  return '';
}

function setRegisteredTeacherOtpEmail(teacherLike, email) {
  const target = teacherLike || getActiveTeacherRecord();
  const teacherId = normalizeTeacherKey(target);
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!teacherId) throw new Error('Missing teacher ID for OTP email registration.');
  if (!isValidOtpGmail(cleanEmail)) {
    throw new Error('Please enter a valid non-@tedmas.local email address for OTP verification.');
  }

  localStorage.setItem(`${TEACHER_OTP_STORAGE_PREFIX}${teacherId}`, cleanEmail);

  try {
    const rawList = localStorage.getItem('les_teachers');
    if (rawList) {
      const list = JSON.parse(rawList);
      if (Array.isArray(list)) {
        const updated = list.map(t => {
          const tId = normalizeTeacherKey(t);
          if (tId === teacherId) {
            return Object.assign({}, t, {
              email: cleanEmail,
              otpEmail: cleanEmail,
              otp_email: cleanEmail,
              otpVerified: true
            });
          }
          return t;
        });
        localStorage.setItem('les_teachers', JSON.stringify(updated));
      }
    }
  } catch (_) {}

  return cleanEmail;
}

function isTeacherTwoFactorEnabled(teacherLike) {
  const target = teacherLike || getActiveTeacherRecord();
  if (!target || typeof target !== 'object') return false;

  const rawFlag =
    target.two_factor_enabled ??
    target.twoFactorEnabled ??
    target.gmailOtpEnabled ??
    target.data?.two_factor_enabled ??
    target.data?.twoFactorEnabled ??
    target.data?.gmailOtpEnabled ??
    false;

  return Boolean(rawFlag);
}

function persistTeacherTwoFactorState(teacherLike, enabled, otpEmail) {
  const target = teacherLike || getActiveTeacherRecord() || {};
  const isEnabled = Boolean(enabled);
  const cleanEmail = isValidOtpGmail(otpEmail)
    ? String(otpEmail).trim().toLowerCase()
    : getRegisteredTeacherOtpEmail(target);

  const idCandidates = [
    target.id,
    target.employee_id,
    target.depedId,
    target.login_id
  ]
    .map(v => String(v || '').trim())
    .filter(Boolean);

  try {
    const rawList = localStorage.getItem('les_teachers');
    if (rawList) {
      const list = JSON.parse(rawList);
      if (Array.isArray(list)) {
        const updatedList = list.map(item => {
          const itemIds = [item?.id, item?.employee_id, item?.depedId, item?.login_id]
            .map(v => String(v || '').trim())
            .filter(Boolean);
          const matched = idCandidates.some(cid => itemIds.includes(cid));
          if (!matched) return item;

          return {
            ...item,
            ...(cleanEmail ? { email: cleanEmail, otpEmail: cleanEmail, otp_email: cleanEmail, otpVerified: true } : {}),
            two_factor_enabled: isEnabled,
            twoFactorEnabled: isEnabled,
            gmailOtpEnabled: isEnabled,
            data: {
              ...(item.data && typeof item.data === 'object' ? item.data : {}),
              ...(cleanEmail ? { email: cleanEmail, otpEmail: cleanEmail, otp_email: cleanEmail } : {}),
              twoFactorEnabled: isEnabled,
              two_factor_enabled: isEnabled,
              gmailOtpEnabled: isEnabled
            }
          };
        });
        localStorage.setItem('les_teachers', JSON.stringify(updatedList));
        if (typeof teachers !== 'undefined') teachers = updatedList;
      }
    }
  } catch (err) {
    console.error('Failed updating 2FA state in les_teachers:', err);
  }

  for (const keyId of [...new Set(idCandidates)]) {
    const storageKey = `les_teacher_profile_${keyId}`;
    try {
      const existing = JSON.parse(localStorage.getItem(storageKey) || '{}') || {};
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          ...existing,
          ...(cleanEmail ? { email: cleanEmail, otpEmail: cleanEmail, otp_email: cleanEmail, otpVerified: true } : {}),
          two_factor_enabled: isEnabled,
          twoFactorEnabled: isEnabled,
          gmailOtpEnabled: isEnabled,
          data: {
            ...(existing.data && typeof existing.data === 'object' ? existing.data : {}),
            ...(cleanEmail ? { email: cleanEmail, otpEmail: cleanEmail, otp_email: cleanEmail } : {}),
            twoFactorEnabled: isEnabled,
            two_factor_enabled: isEnabled,
            gmailOtpEnabled: isEnabled
          }
        })
      );
    } catch (err) {
      console.error(`Failed updating 2FA state in ${storageKey}:`, err);
    }
  }

  const nextUser = {
    ...target,
    ...(cleanEmail ? { email: cleanEmail, otpEmail: cleanEmail, otp_email: cleanEmail, otpVerified: true } : {}),
    two_factor_enabled: isEnabled,
    twoFactorEnabled: isEnabled,
    gmailOtpEnabled: isEnabled,
    data: {
      ...(target.data && typeof target.data === 'object' ? target.data : {}),
      ...(cleanEmail ? { email: cleanEmail, otpEmail: cleanEmail, otp_email: cleanEmail } : {}),
      twoFactorEnabled: isEnabled,
      two_factor_enabled: isEnabled,
      gmailOtpEnabled: isEnabled
    }
  };

  try {
    localStorage.setItem('les_current_user', JSON.stringify(nextUser));
  } catch (_) {}

  if (typeof currentUser !== 'undefined') currentUser = nextUser;
  window.currentUser = nextUser;

  return nextUser;
}

async function syncTwoFactorToSupabase(userRecord, enabled, otpEmail) {
  const client =
    (window.TedMasBackend && typeof window.TedMasBackend.getClient === 'function' && window.TedMasBackend.getClient()) ||
    (typeof supabaseClient !== 'undefined' && supabaseClient) ||
    null;

  const authUserId = userRecord?.auth_id || userRecord?.uid || userRecord?.authUserId || null;
  if (!client || !authUserId) return;

  const cleanEmail = isValidOtpGmail(otpEmail) ? String(otpEmail).trim().toLowerCase() : null;
  const payload = {
    two_factor_enabled: Boolean(enabled),
    ...(cleanEmail ? { email: cleanEmail } : {})
  };

  try {
    await client.from('profiles').update(payload).eq('id', authUserId);
  } catch (err) {
    console.warn('Supabase 2FA sync skipped/failed:', err);
  }
}

function updateTwoFactorToggleVisual() {
  const toggleEl = document.getElementById('toggle-2fa');
  if (!toggleEl) return;

  const trackEl =
    document.getElementById('toggle-2fa-track') ||
    (toggleEl.nextElementSibling && toggleEl.nextElementSibling.matches('div')
      ? toggleEl.nextElementSibling
      : null);

  const isChecked = Boolean(toggleEl.checked);
  if (trackEl) {
    trackEl.style.backgroundColor = isChecked ? '#10b981' : '#d1d5db';
    trackEl.classList.toggle('bg-emerald-500', isChecked);
    trackEl.classList.toggle('bg-gray-300', !isChecked);
  }
}

// Settings 2FA save/toggle only — hindi nagpapadala ng OTP dito
async function toggleTwoFactor(enabled) {
  const toggleEl = document.getElementById('toggle-2fa');
  const wantEnabled = Boolean(enabled);
  const activeTeacher = getActiveTeacherRecord();

  if (wantEnabled) {
    const otpEmail = getRegisteredTeacherOtpEmail(activeTeacher);
    if (!otpEmail) {
      if (toggleEl) toggleEl.checked = false;
      updateTwoFactorToggleVisual();
      alert('Please set and save your Gmail address in Edit Profile first before enabling 8-digit Gmail OTP.');
      return;
    }

    try {
      setRegisteredTeacherOtpEmail(activeTeacher, otpEmail);
    } catch (_) {}

    const updatedUser = persistTeacherTwoFactorState(activeTeacher, true, otpEmail);
    await syncTwoFactorToSupabase(updatedUser, true, otpEmail);
    updateTwoFactorToggleVisual();
    alert(`2FA saved. 8-digit Gmail OTP will be required at the Login Portal for ${otpEmail}.`);
    return;
  }

  const currentEmail = getRegisteredTeacherOtpEmail(activeTeacher);
  const updatedUser = persistTeacherTwoFactorState(activeTeacher, false, currentEmail);
  await syncTwoFactorToSupabase(updatedUser, false, currentEmail);
  updateTwoFactorToggleVisual();
  alert('Two-Factor Authentication (8-digit Gmail OTP) is now DISABLED.');
}

function syncTwoFactorToggleState() {
  const toggleEl = document.getElementById('toggle-2fa');
  if (!toggleEl) return;
  toggleEl.checked = isTeacherTwoFactorEnabled(getActiveTeacherRecord());
  updateTwoFactorToggleVisual();
}

function generateEightDigitOtp() {
  const arr = new Uint32Array(1);
  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    window.crypto.getRandomValues(arr);
    return String(10000000 + (arr[0] % 90000000));
  }
  return String(Math.floor(10000000 + Math.random() * 90000000));
}

window.TEDMAS_OTP_MAILER_URL =
  'https://script.google.com/macros/s/AKfycbzKoSuMOsVa6sjVzbb3vavpQxQUCBQMyM6OkehFRthdV-6gJVpLcUmmu7uTfT9iLOUsYg/exec';
async function sendTeacherOtpEmail({ email, code, teacherId, fullname }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!isValidOtpGmail(cleanEmail)) {
    throw new Error('No valid personal Gmail address found for OTP delivery.');
  }

  if (!window.TEDMAS_OTP_MAILER_URL) {
    throw new Error('Missing TEDMAS_OTP_MAILER_URL.');
  }

  await fetch(window.TEDMAS_OTP_MAILER_URL, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      to: cleanEmail,
      otp: String(code || '').trim(),
      teacherId: teacherId || '',
      fullname: fullname || 'Teacher',
      purpose: 'teacher_login_otp'
    })
  });

  console.info(`[TedMas OTP] Dispatched to ${cleanEmail} via Longos TedMaS Portal mailer.`);
  return { deliveredVia: 'google_apps_script' };
}

async function issueTeacherOtpChallenge(teacherLike) {
  const target = teacherLike || getActiveTeacherRecord();
  const teacherId = normalizeTeacherKey(target) || 'teacher';
  const email = getRegisteredTeacherOtpEmail(target);
  if (!email) {
    throw new Error('No registered Gmail address found. Please add your Gmail in Edit Profile first.');
  }

  const code = generateEightDigitOtp();
  const challenge = {
    code,
    email,
    expiresAt: Date.now() + TEACHER_OTP_EXPIRY_MS,
    attempts: 0
  };

  sessionStorage.setItem(`${TEACHER_OTP_CHALLENGE_PREFIX}${teacherId}`, JSON.stringify(challenge));

  await sendTeacherOtpEmail({
    email,
    code,
    teacherId,
    fullname: target && target.fullname ? target.fullname : teacherId
  });

  return { email, code, expiresInSeconds: TEACHER_OTP_EXPIRY_MS / 1000 };
}

function verifyTeacherOtpCode(teacherLike, enteredCode) {
  const target = teacherLike || getActiveTeacherRecord();
  const teacherId = normalizeTeacherKey(target) || 'teacher';
  const key = `${TEACHER_OTP_CHALLENGE_PREFIX}${teacherId}`;
  const raw = sessionStorage.getItem(key);

  if (!raw) {
    return { ok: false, error: 'No active OTP request found. Please request a new code.' };
  }

  let challenge;
  try {
    challenge = JSON.parse(raw);
  } catch (_) {
    sessionStorage.removeItem(key);
    return { ok: false, error: 'Invalid OTP session. Please request a new code.' };
  }

  if (Date.now() > Number(challenge.expiresAt || 0)) {
    sessionStorage.removeItem(key);
    return { ok: false, error: 'OTP has expired. Please request a new code.' };
  }

  if (Number(challenge.attempts || 0) >= 5) {
    sessionStorage.removeItem(key);
    return { ok: false, error: 'Too many invalid attempts. Please request a new OTP.' };
  }

  const cleanInput = String(enteredCode || '').trim();
  if (!cleanInput || cleanInput !== String(challenge.code)) {
    challenge.attempts = Number(challenge.attempts || 0) + 1;
    sessionStorage.setItem(key, JSON.stringify(challenge));
    return { ok: false, error: 'Incorrect 8-digit OTP code. Please try again.' };
  }

  sessionStorage.removeItem(key);
  return { ok: true, email: challenge.email };
}

function stopTeacherOtpCountdown() {
  if (activeOtpCountdownTimer) {
    clearInterval(activeOtpCountdownTimer);
    activeOtpCountdownTimer = null;
  }
}

function startTeacherOtpCountdown(expiresAtMs) {
  stopTeacherOtpCountdown();
  const timerEl = document.getElementById('teacherOtpTimerText');
  if (!timerEl) return;

  const updateTick = () => {
    const remainingMs = Math.max(0, Number(expiresAtMs || 0) - Date.now());
    const totalSec = Math.ceil(remainingMs / 1000);
    const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');

    if (totalSec <= 0) {
      timerEl.textContent = 'Code expired. Click Resend Code.';
      timerEl.classList.add('text-red-600');
      timerEl.classList.remove('text-gray-500');
      stopTeacherOtpCountdown();
      return;
    }

    timerEl.textContent = `Code expires in ${mins}:${secs}`;
    timerEl.classList.remove('text-red-600');
    timerEl.classList.add('text-gray-500');
  };

  updateTick();
  activeOtpCountdownTimer = setInterval(updateTick, 1000);
}

function showTeacherOtpModalError(message) {
  const errEl = document.getElementById('teacherOtpErrorBox');
  if (!errEl) return;
  if (!message) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
    return;
  }
  errEl.textContent = message;
  errEl.classList.remove('hidden');
}

function closeTeacherOtpModal() {
  stopTeacherOtpCountdown();
  const modal = document.getElementById('teacherOtpModal');
  const input = document.getElementById('teacherOtpCodeInput');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
  if (input) input.value = '';
  showTeacherOtpModalError('');
}

function cancelTeacherOtpModal() {
  closeTeacherOtpModal();
  if (activeOtpModalState && typeof activeOtpModalState.resolve === 'function') {
    const resolver = activeOtpModalState.resolve;
    activeOtpModalState = null;
    resolver({ verified: false, error: 'OTP verification cancelled.' });
  }
}

async function resendTeacherOtpFromModal() {
  if (!activeOtpModalState || !activeOtpModalState.teacherRecord) return;
  const resendBtn = document.getElementById('resendTeacherOtpBtn');
  const input = document.getElementById('teacherOtpCodeInput');
  const previewEl = document.getElementById('teacherOtpCodePreview');

  if (resendBtn) {
    resendBtn.disabled = true;
    resendBtn.textContent = 'Sending...';
  }
  showTeacherOtpModalError('');

  try {
    const issued = await issueTeacherOtpChallenge(activeOtpModalState.teacherRecord);
    if (previewEl && issued.code) previewEl.textContent = issued.code;
    const expiresAt = Date.now() + Number(issued.expiresInSeconds || 300) * 1000;
    startTeacherOtpCountdown(expiresAt);
    if (input) {
      input.value = '';
      input.focus();
    }
  } catch (err) {
    showTeacherOtpModalError(err && err.message ? err.message : 'Failed to resend 8-digit code.');
  } finally {
    if (resendBtn) {
      resendBtn.disabled = false;
      resendBtn.textContent = 'Resend Code';
    }
  }
}

function submitTeacherOtpModal(event) {
  if (event && typeof event.preventDefault === 'function') {
    event.preventDefault();
  }
  if (!activeOtpModalState) return;

  const input = document.getElementById('teacherOtpCodeInput');
  const code = input ? String(input.value || '').trim() : '';

  if (!/^\d{8}$/.test(code)) {
    showTeacherOtpModalError('Please enter the complete 8-digit verification code.');
    if (input) input.focus();
    return;
  }

  const result = verifyTeacherOtpCode(activeOtpModalState.teacherRecord, code);
  if (!result.ok) {
    showTeacherOtpModalError(result.error || 'Incorrect 8-digit code. Please try again.');
    if (input) {
      input.select();
      input.focus();
    }
    return;
  }

  const resolver = activeOtpModalState.resolve;
  activeOtpModalState = null;
  closeTeacherOtpModal();
  if (typeof resolver === 'function') {
    resolver({ verified: true, email: result.email });
  }
}

async function enforceTeacherLoginOtp(teacherRecord, options = {}) {
  const twoFactorEnabled = options.required !== undefined
    ? Boolean(options.required)
    : isTeacherTwoFactorEnabled(teacherRecord);
  const registeredEmail = getRegisteredTeacherOtpEmail(teacherRecord);

  if (!twoFactorEnabled || !registeredEmail) {
    return { verified: true, skipped: true };
  }

  // Panatilihing nasa Login Portal (#login-view) habang nagve-verify ng OTP
  document.getElementById('app-container')?.classList.add('hidden');
  document.getElementById('login-view')?.classList.remove('hidden');

  const issued = await issueTeacherOtpChallenge(teacherRecord);

  const loginView = document.getElementById('login-view');
  let modal = document.getElementById('teacherOtpModal');

  if (modal && loginView && modal.parentElement !== loginView) {
    loginView.appendChild(modal);
  }

  const emailDisplay = document.getElementById('otpTargetEmailDisplay');
  const previewEl = document.getElementById('teacherOtpCodePreview');
  const input = document.getElementById('teacherOtpCodeInput');

  if (!modal || !input) {
    for (let i = 0; i < 3; i++) {
      const codeInput = prompt(`Enter the 8-digit OTP sent to ${registeredEmail} (Code: ${issued.code}):`);
      if (codeInput === null) return { verified: false, error: 'OTP verification cancelled.' };
      const res = verifyTeacherOtpCode(teacherRecord, codeInput);
      if (res.ok) return { verified: true, email: res.email };
      alert(res.error);
    }
    return { verified: false, error: 'OTP verification failed.' };
  }

  if (emailDisplay) emailDisplay.textContent = registeredEmail;
  if (previewEl && issued.code) previewEl.textContent = issued.code;
  showTeacherOtpModalError('');
  input.value = '';

  modal.classList.remove('hidden');
  modal.classList.add('flex');
  startTeacherOtpCountdown(Date.now() + Number(issued.expiresInSeconds || 300) * 1000);
  setTimeout(() => input.focus(), 50);

  return new Promise((resolve) => {
    activeOtpModalState = {
      teacherRecord,
      registeredEmail,
      resolve
    };
  });
}
document.addEventListener('DOMContentLoaded', () => {
  syncTwoFactorToggleState();

  const emailInput = document.getElementById('inputDepEdEmail');
  if (emailInput) {
    emailInput.setAttribute('autocomplete', 'email');
    const activeUser = getActiveTeacherRecord();
    const existingOtpEmail = getRegisteredTeacherOtpEmail(activeUser);
    if (existingOtpEmail && !emailInput.value) {
      emailInput.value = existingOtpEmail;
    }
  }
});

// ==================== 1A. AUTHENTICATION & LOGIN FLOW ====================
function togglePasswordVisibility(inputId = 'auth-password', iconId = 'toggleAuthPasswordIcon') {
  const input = document.getElementById(inputId);
  const icon = document.getElementById(iconId);
  if (!input) return;

  const isHidden = input.type === 'password';
  input.type = isHidden ? 'text' : 'password';

  if (icon) {
    icon.classList.toggle('fa-eye', !isHidden);
    icon.classList.toggle('fa-eye-slash', isHidden);
  }
}
window.togglePasswordVisibility = togglePasswordVisibility;

function checkInitialSetupState() {
  try {
    const rawUsers = localStorage.getItem('les_users');
    const rawTeachers = localStorage.getItem('les_teachers');
    if (!rawUsers) {
      localStorage.setItem('les_users', JSON.stringify([]));
    }
    if (!rawTeachers) {
      localStorage.setItem('les_teachers', JSON.stringify([]));
    }

    if (!Array.isArray(admins) || admins.length === 0) {
      admins = [DEFAULT_ADMIN_ACCOUNT];
      localStorage.setItem('les_admins', JSON.stringify(admins));
    }
  } catch (err) {
    console.error('Failed to initialize localStorage keys:', err);
  }

  if (typeof getActiveSessionUser === 'function') {
    getActiveSessionUser();
  }
  if (typeof setAuthMode === 'function') {
    setAuthMode('login');
  }
}

function setAuthMode() {
  currentAuthMode = 'login';
  const fieldFullname = document.getElementById('field-fullname');
  const roleSelectorContainer = document.getElementById('role-selector-container');
  const submitBtn = document.getElementById('auth-submit-btn');

  if (fieldFullname) fieldFullname.classList.add('hidden');
  if (roleSelectorContainer) roleSelectorContainer.classList.remove('hidden');
  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.innerText = 'Sign In';
    submitBtn.dataset.origText = 'Sign In';
  }
  if (typeof onLoginRoleChange === 'function') {
    onLoginRoleChange();
  }
}

function onLoginRoleChange() {
  const roleSelector = document.getElementById('login-role');
  const loginIdLabel = document.getElementById('login-id-label');
  const loginIdInput = document.getElementById('auth-id');
  if (!roleSelector) return;

  const role = roleSelector.value;
  currentRole = role;
  if (loginIdLabel) {
    loginIdLabel.innerText = role === 'admin' ? 'Admin ID / Username' : 'Teacher Employee ID';
  }
  if (loginIdInput) {
    loginIdInput.value = '';
  }
}

function runAuthRenderSafely(fnName) {
  const fn = window[fnName] ?? (typeof globalThis[fnName] === 'function' ? globalThis[fnName] : null);
  if (typeof fn !== 'function') return;
  try {
    fn();
  } catch (err) {
    console.error(`Error in ${fnName}:`, err);
  }
}

function resolveTeacherOtpConfig(profile, profileData, teacherId, authEmail) {
  const isCleanGmail = email => {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean || clean.endsWith('@tedmas.local')) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
  };

  let savedOtpEmail = '';
  try {
    const keys = [teacherId, profile?.login_id, profileData?.employee_id, profileData?.depedId]
      .filter(Boolean)
      .map(k => String(k).trim());
    for (const keyId of keys) {
      const fromStorage = localStorage.getItem(`les_teacher_otp_email_${keyId}`);
      if (isCleanGmail(fromStorage)) {
        savedOtpEmail = fromStorage.trim().toLowerCase();
        break;
      }
    }
  } catch (_) {}

  let localTeacherObj = {};
  try {
    const rawList = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    if (Array.isArray(rawList)) {
      const targetId = String(teacherId || '').trim().toLowerCase();
      const found = rawList.find(t => {
        const candidates = [t?.id, t?.employee_id, t?.depedId, t?.login_id]
          .map(v => String(v || '').trim().toLowerCase())
          .filter(Boolean);
        return targetId && candidates.includes(targetId);
      });
      if (found) localTeacherObj = found;
    }
  } catch (_) {}

  let localProfileObj = {};
  try {
    if (teacherId) {
      localProfileObj = JSON.parse(localStorage.getItem(`les_teacher_profile_${teacherId}`) || '{}') || {};
    }
  } catch (_) {}

  let localCurrentUserObj = {};
  try {
    localCurrentUserObj = JSON.parse(localStorage.getItem('les_current_user') || 'null') || {};
  } catch (_) {}

  const matchesCurrentUser =
    String(localCurrentUserObj?.id || localCurrentUserObj?.employee_id || localCurrentUserObj?.depedId || '')
      .trim()
      .toLowerCase() === String(teacherId || '').trim().toLowerCase();

  const effectiveCurrentUser = matchesCurrentUser ? localCurrentUserObj : {};

  const emailCandidates = [
    savedOtpEmail,
    profile?.email,
    profileData?.otpEmail,
    profileData?.otp_email,
    profileData?.email,
    localProfileObj?.otpEmail,
    localProfileObj?.otp_email,
    localProfileObj?.email,
    localTeacherObj?.otpEmail,
    localTeacherObj?.otp_email,
    localTeacherObj?.email,
    effectiveCurrentUser?.otpEmail,
    effectiveCurrentUser?.otp_email,
    effectiveCurrentUser?.email,
    authEmail
  ];

  const resolvedEmail =
    emailCandidates.map(e => String(e || '').trim().toLowerCase()).find(isCleanGmail) || '';

  const twoFactorEnabled = Boolean(
    profile?.two_factor_enabled ??
    profileData?.two_factor_enabled ??
    profileData?.twoFactorEnabled ??
    profileData?.gmailOtpEnabled ??
    localProfileObj?.two_factor_enabled ??
    localProfileObj?.twoFactorEnabled ??
    localProfileObj?.gmailOtpEnabled ??
    localTeacherObj?.two_factor_enabled ??
    localTeacherObj?.twoFactorEnabled ??
    localTeacherObj?.gmailOtpEnabled ??
    effectiveCurrentUser?.two_factor_enabled ??
    effectiveCurrentUser?.twoFactorEnabled ??
    effectiveCurrentUser?.gmailOtpEnabled ??
    false
  );

  return {
    twoFactorEnabled: twoFactorEnabled && Boolean(resolvedEmail),
    email: resolvedEmail
  };
}

async function handleLogout(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();

  try {
    if (typeof stopTeacherOtpCountdown === 'function') {
      stopTeacherOtpCountdown();
    }
  } catch (_) {}

  try {
    document.getElementById('teacherOtpModal')?.classList.add('hidden');
    document.getElementById('teacherOtpModal')?.classList.remove('flex');
    document.getElementById('login-otp-modal')?.remove();
  } catch (_) {}

  try {
    const sb =
      (window.TedMasBackend &&
        typeof window.TedMasBackend.getClient === 'function' &&
        window.TedMasBackend.getClient()) ||
      window.supabaseClient ||
      window.sb ||
      null;

    if (sb && sb.auth && typeof sb.auth.signOut === 'function') {
      await sb.auth.signOut();
    }
  } catch (err) {
    console.warn('[TedMas] signOut warning:', err);
  }

  try {
    localStorage.removeItem('les_current_user');
    localStorage.removeItem('currentUser');
    localStorage.removeItem('activeUser');
    sessionStorage.clear();
  } catch (_) {}

  if (typeof currentUser !== 'undefined') currentUser = null;
  if (typeof currentRole !== 'undefined') currentRole = null;
  window.currentUser = null;
  window.activeUser = null;
  window.currentLoggedTeacherId = null;

  try {
    if (typeof resetPortalState === 'function') {
      resetPortalState();
    }
  } catch (err) {
    console.warn('[TedMas] resetPortalState warning:', err);
  }

  const appContainer = document.getElementById('app-container');
  const loginView = document.getElementById('login-view');
  const teacherWrapper = document.getElementById('teacher-portal-wrapper');
  const adminWrapper = document.getElementById('admin-portal-wrapper');

  if (teacherWrapper) {
    teacherWrapper.classList.add('hidden');
    teacherWrapper.style.display = 'none';
  }
  if (adminWrapper) {
    adminWrapper.classList.add('hidden');
    adminWrapper.style.display = 'none';
  }
  if (appContainer) {
    appContainer.classList.add('hidden');
  }
  if (loginView) {
    loginView.classList.remove('hidden');
    loginView.style.display = '';
  }

  const authForm = document.getElementById('auth-form');
  if (authForm && typeof authForm.reset === 'function') {
    authForm.reset();
  }
}
window.handleLogout = handleLogout;
window.logout = handleLogout;

async function handleAuthSubmit(e) {
  e.preventDefault();

  const idInput = document.getElementById('auth-id')?.value.trim() || '';
  const passInput = document.getElementById('auth-password')?.value.trim() || '';
  const roleSelector = document.getElementById('login-role');
  const submitBtn = document.getElementById('auth-submit-btn');
  const originalBtnText = (submitBtn && submitBtn.dataset.origText) || (submitBtn && submitBtn.innerText && !/signing/i.test(submitBtn.innerText) ? submitBtn.innerText : 'Sign In');

  if (submitBtn && !submitBtn.dataset.origText) {
    submitBtn.dataset.origText = originalBtnText;
  }

  const rawRole = roleSelector
    ? String(roleSelector.value || '').trim().toLowerCase()
    : String(currentRole || 'admin').toLowerCase();
  const selectedRole = rawRole.includes('teacher') ? 'teacher' : 'admin';

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerText = 'Signing in...';
  }

  try {
    if (currentAuthMode === 'register') {
      const fullnameInput = document.getElementById('setup-fullname')?.value.trim() || '';
      if (!fullnameInput || !idInput || !passInput) {
        alert('Please fill out all registration fields.');
        return;
      }

      const currentAdmins = Array.isArray(admins) ? admins : [];
      const newAdmin = { id: idInput, fullname: fullnameInput, password: passInput };
      currentAdmins.push(newAdmin);
      if (typeof admins !== 'undefined') admins = currentAdmins;
      localStorage.setItem('les_admins', JSON.stringify(currentAdmins));

      alert('Administrator account created successfully! You may now sign in.');
      document.getElementById('auth-form')?.reset();
      if (typeof setAuthMode === 'function') setAuthMode('login');
      return;
    }

    if (selectedRole === 'admin') {
      const adminList = Array.isArray(admins) ? admins : [];
      const matchedAdmin = adminList.find(a => a.id === idInput && a.password === passInput);
      if (!matchedAdmin) {
        alert('Invalid Admin credentials. Please check your ID or complete Admin Setup.');
        return;
      }

      if (typeof resetPortalState === 'function') {
        try { resetPortalState(); } catch (err) { console.warn('[TedMas] resetPortalState skipped:', err); }
      }

      currentRole = 'admin';
      currentUser = { ...matchedAdmin, role: 'admin' };
      window.currentUser = currentUser;
      localStorage.setItem('les_current_user', JSON.stringify(currentUser));
      localStorage.setItem('tedmas_active_role', 'admin');
      localStorage.setItem('tedmas_active_id', String(matchedAdmin.id || ''));

      const adminWrapper = document.getElementById('admin-portal-wrapper');
      if (adminWrapper) {
        adminWrapper.classList.remove('hidden');
        adminWrapper.style.display = 'block';
      }

      document.getElementById('login-view')?.classList.add('hidden');
      document.getElementById('app-container')?.classList.remove('hidden');
      document.getElementById('sidebar-admin')?.classList.remove('hidden', '-translate-x-full');

      if (typeof runAuthRenderSafely === 'function') {
        runAuthRenderSafely('renderAdminTeacherTable');
        runAuthRenderSafely('renderAdminMemos');
        runAuthRenderSafely('initAdminChat');
      }
      if (typeof switchAdminTab === 'function') switchAdminTab('ad-dashboard');
      return;
    }

    // ==================== TEACHER LOGIN VIA SUPABASE ====================
    if (!idInput || !passInput) {
      alert('Please enter your Teacher Employee ID and password.');
      return;
    }

    const sb =
      (window.TedMasBackend &&
        typeof window.TedMasBackend.getClient === 'function' &&
        window.TedMasBackend.getClient()) ||
      window.supabaseClient ||
      window.sb ||
      (typeof supabaseClient !== 'undefined' ? supabaseClient : null) ||
      Object.values(window).find(
        v => v && typeof v === 'object' && v.auth && typeof v.from === 'function'
      );

    if (!sb || !sb.auth) {
      alert('Supabase client is not initialized. Check supabase-backend.js.');
      return;
    }

    const cleanId = idInput.trim();
    const loginEmail = cleanId.includes('@')
      ? cleanId.toLowerCase()
      : `${cleanId.toLowerCase()}@tedmas.local`;

    const { data: authData, error: authError } = await sb.auth.signInWithPassword({
      email: loginEmail,
      password: passInput
    });

    if (authError || !authData?.user) {
      alert(authError?.message || 'Teacher account not found or invalid password. Please contact your Admin.');
      return;
    }

    const authUser = authData.user;
    let { data: profile, error: profileError } = await sb
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (profileError) {
      console.warn('[TedMas] profiles lookup warning:', profileError.message);
    }

    if (!profile) {
      const resolvedLoginId = cleanId.includes('@')
        ? cleanId.split('@')[0].toUpperCase()
        : cleanId.toUpperCase();

      const fallbackName =
        authUser.user_metadata?.fullname ||
        authUser.user_metadata?.full_name ||
        resolvedLoginId;

      const { data: createdProfile, error: insertErr } = await sb
        .from('profiles')
        .insert({
          id: authUser.id,
          login_id: resolvedLoginId,
          role: 'teacher',
          fullname: fallbackName,
          status: 'Active',
          data: { employee_id: resolvedLoginId }
        })
        .select('*')
        .maybeSingle();

      profile = (!insertErr && createdProfile) ? createdProfile : {
        id: authUser.id,
        login_id: resolvedLoginId,
        role: 'teacher',
        fullname: fallbackName,
        status: 'Active',
        data: { employee_id: resolvedLoginId }
      };
    }

    const profileData = (profile && typeof profile.data === 'object' && profile.data) ? profile.data : {};
    const resolvedTeacherId = String(
      (profile && profile.login_id) ||
      profileData.employee_id ||
      cleanId
    ).trim().toUpperCase();
    const resolvedFullname = (profile && profile.fullname) || profileData.fullname || resolvedTeacherId;

    const candidateTeacher = {
      ...profileData,
      ...(profile || {}),
      id: resolvedTeacherId,
      employee_id: resolvedTeacherId,
      authUserId: authUser.id,
      auth_id: authUser.id,
      fullname: resolvedFullname,
      name: resolvedFullname,
      role: 'teacher',
      position: profileData.position || 'Teacher I',
      depedId: profileData.depedId || resolvedTeacherId,
      status: (profile && profile.status) || 'Active'
    };

    const resolvedOtpEmail = typeof getRegisteredTeacherOtpEmail === 'function'
      ? getRegisteredTeacherOtpEmail(candidateTeacher)
      : '';
    const twoFactorEnabled = typeof isTeacherTwoFactorEnabled === 'function'
      ? (isTeacherTwoFactorEnabled(candidateTeacher) && Boolean(resolvedOtpEmail))
      : false;

    const normalizedTeacher = {
      ...candidateTeacher,
      email: resolvedOtpEmail || '',
      otpEmail: resolvedOtpEmail || '',
      otp_email: resolvedOtpEmail || '',
      two_factor_enabled: twoFactorEnabled,
      twoFactorEnabled: twoFactorEnabled,
      gmailOtpEnabled: twoFactorEnabled
    };

    if (resolvedOtpEmail && typeof setRegisteredTeacherOtpEmail === 'function') {
      try {
        setRegisteredTeacherOtpEmail(normalizedTeacher, resolvedOtpEmail);
      } catch (_) {}
    }

    // I-verify ang 8-digit Gmail OTP sa mismong Login Portal (#login-view) bago buksan ang portal
    if (twoFactorEnabled && resolvedOtpEmail && typeof enforceTeacherLoginOtp === 'function') {
      document.getElementById('app-container')?.classList.add('hidden');
      document.getElementById('login-view')?.classList.remove('hidden');

      const otpStatus = await enforceTeacherLoginOtp(normalizedTeacher, { required: true });
      if (!otpStatus || !otpStatus.verified) {
        alert(otpStatus?.error || '8-digit Gmail OTP verification is required to access the Teacher Portal.');
        return;
      }
    }

    if (typeof resetPortalState === 'function') {
      try { resetPortalState(); } catch (err) { console.warn('[TedMas] resetPortalState skipped:', err); }
    }

    currentRole = 'teacher';
    currentUser = normalizedTeacher;
    window.currentUser = normalizedTeacher;
    window.activeUser = normalizedTeacher;
    window.currentLoggedTeacherId = resolvedTeacherId;

    localStorage.setItem('les_current_user', JSON.stringify(normalizedTeacher));
    localStorage.setItem('currentUser', JSON.stringify(normalizedTeacher));
    localStorage.setItem('activeUser', JSON.stringify(normalizedTeacher));
    localStorage.setItem('tedmas_active_role', 'teacher');
    localStorage.setItem('tedmas_active_id', resolvedTeacherId);

    // Panatilihing nasa les_teachers ang naka-login na teacher nang hindi binubura ang iba
    try {
      const existingTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
      if (Array.isArray(existingTeachers)) {
        const idx = existingTeachers.findIndex(t => {
          const tId = String(t?.id || t?.employee_id || '').trim().toUpperCase();
          return (tId && tId === resolvedTeacherId) || (t?._uid && t._uid === authUser.id);
        });
        const mergedEntry = {
          ...(idx >= 0 ? existingTeachers[idx] : {}),
          ...normalizedTeacher,
          _uid: authUser.id
        };
        if (idx >= 0) existingTeachers[idx] = mergedEntry;
        else existingTeachers.push(mergedEntry);
        localStorage.setItem('les_teachers', JSON.stringify(existingTeachers));
        if (typeof teachers !== 'undefined') teachers = existingTeachers;
      }
    } catch (_) {}

    const teacherWrapper = document.getElementById('teacher-portal-wrapper');
    const mainEl = document.querySelector('main');
    if (teacherWrapper) {
      if (mainEl && teacherWrapper.parentElement !== mainEl) {
        mainEl.appendChild(teacherWrapper);
      }
      teacherWrapper.classList.remove('hidden');
      teacherWrapper.style.display = 'block';
    }

    document.getElementById('login-view')?.classList.add('hidden');
    document.getElementById('app-container')?.classList.remove('hidden');
    document.getElementById('sidebar-teacher')?.classList.remove('hidden', '-translate-x-full');

    if (typeof switchTeacherTab === 'function') {
      switchTeacherTab('dashboard');
    }

    if (typeof runAuthRenderSafely === 'function') {
      const renderTasks = [
        'updateTeacherHeaderProfile',
        'renderTeacherProfile',
        'renderTeacherProfileView',
        'renderTeacherMemos',
        'renderTeacherDashboardMemos',
        'renderTeacherDashboardActivities',
        'renderTeacherDashboardDeliverables',
        'renderTeacherDTR',
        'syncTwoFactorToggleState',
        'renderTeacherDashboardGreeting'
      ];
      for (const fnName of renderTasks) {
        runAuthRenderSafely(fnName);
      }
    }
  } catch (err) {
    console.error('[TedMas] Sign-in error:', err);
    alert(err?.message || 'An unexpected error occurred during sign-in.');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerText = originalBtnText;
    }
  }
}

// ==================== 1B. PORTAL / TAB SWITCHING & STATS ====================
function refreshNotificationsAndAlerts() {
  const fnNames = [
    'renderTeacherDashboardNotifications',
    'renderDashboardNotifications',
    'renderNotifications',
    'renderAlerts',
    'renderTeacherAlerts',
    'renderAdminAlerts',
    'updateNotificationsBadge',
    'updateNotificationCount'
  ];

  fnNames.forEach((name) => {
    const fn = window[name] ?? (typeof globalThis[name] === 'function' ? globalThis[name] : null);
    if (typeof fn !== 'function') return;
    try {
      fn();
    } catch (err) {
      console.warn(`[TedMas] Notification renderer "${name}" warning:`, err);
    }
  });
}
window.refreshNotificationsAndAlerts = refreshNotificationsAndAlerts;

function resetPortalState() {
  ['admin-portal-wrapper', 'teacher-portal-wrapper'].forEach(id => {
    const wrapper = document.getElementById(id);
    if (wrapper) {
      wrapper.classList.add('hidden');
      wrapper.style.display = '';
    }
  });

  document.querySelectorAll('.admin-view, .teacher-view').forEach(view => {
    view.classList.add('hidden');
    view.style.display = '';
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

  const leaveContainer = document.getElementById('teacher-leave-applications-container');
  if (leaveContainer) leaveContainer.innerHTML = '';

  const notifContainer = document.getElementById('dashboard-notifications-container');
  if (notifContainer) notifContainer.innerHTML = '';

  const dashPendingEl = document.getElementById('dash-pending-leave-count');
  if (dashPendingEl) dashPendingEl.textContent = '0 Pending';
}

function switchAdminTab(tabName) {
  const views = [
    'ad-dashboard',
    'ad-teachers',
    'ad-attendance-dtr',
    'ad-leaves',
    'ad-payroll',
    'ad-memos',
    'ad-messages',
    'ad-settings',
    'ad-ipcrf',
    'ad-certificates',
    'requests'
  ];

  const cleanTab = String(tabName || '').trim();
  const adminSidebar = document.getElementById('sidebar-admin');
  const activeNavClass = 'w-full text-left px-4 py-3 rounded-md bg-brand-orange text-white flex items-center gap-2.5 transition shadow';
  const inactiveNavClass = 'w-full text-left px-4 py-3 rounded-md hover:bg-gray-800 transition text-gray-300 flex items-center gap-2.5';

  // 1. I-reset muna LAHAT ng nav items sa loob ng admin sidebar
  if (adminSidebar) {
    adminSidebar.querySelectorAll('[id^="nav-"]').forEach(nav => {
      nav.className = inactiveNavClass;
      nav.classList.remove('bg-brand-orange', 'text-white', 'shadow', 'active');
      nav.removeAttribute('aria-current');
    });
  }

  // 2. I-toggle ang views at i-highlight lang ang eksaktong target nav
  views.forEach(v => {
    const isMatch = v === cleanTab;
    document.querySelectorAll(`#view-${v}`).forEach(el => {
      el.classList.toggle('hidden', !isMatch);
    });

    const navTargets = adminSidebar
      ? adminSidebar.querySelectorAll(`#nav-${v}`)
      : document.querySelectorAll(`#nav-${v}`);

    navTargets.forEach(nav => {
      if (isMatch) {
        nav.className = activeNavClass;
        nav.setAttribute('aria-current', 'page');
      } else {
        nav.className = inactiveNavClass;
        nav.removeAttribute('aria-current');
      }
    });
  });

  // 3. Patakbuhin ang renderer ng napiling tab
  if (cleanTab === 'ad-dashboard') {
    if (typeof updateAdminDashboardStats === 'function') updateAdminDashboardStats();
    if (typeof refreshNotificationsAndAlerts === 'function') refreshNotificationsAndAlerts();
  } else if (cleanTab === 'ad-teachers') {
    if (typeof renderAdminTeacherTable === 'function') renderAdminTeacherTable();
  } else if (cleanTab === 'ad-attendance-dtr') {
    if (typeof renderAdminAttendanceDtrSection === 'function') {
      renderAdminAttendanceDtrSection();
    }
  } else if (cleanTab === 'ad-leaves') {
    if (typeof renderAdminLeaveRequests === 'function') renderAdminLeaveRequests();
  } else if (cleanTab === 'ad-payroll') {
    if (typeof renderAdminPayrollTable === 'function') renderAdminPayrollTable();
    if (typeof calculateLiveDeductions === 'function') calculateLiveDeductions();
  } else if (cleanTab === 'ad-ipcrf' || cleanTab === 'ad-ecp') {
    if (typeof renderAdminEcpSubmissions === 'function') {
      renderAdminEcpSubmissions();
    }
  } else if (cleanTab === 'ad-certificates') {
    if (typeof window.renderAdminCertificates === 'function') {
      window.renderAdminCertificates();
    }
  } else if (cleanTab === 'ad-messages') {
    if (typeof initAdminChat === 'function') initAdminChat();
  } else if (cleanTab === 'ad-memos') {
    if (typeof renderAdminMemos === 'function') renderAdminMemos();
  } else if (cleanTab === 'requests') {
    if (typeof renderAdminRequests === 'function') renderAdminRequests();
  }
}
window.switchAdminTab = switchAdminTab;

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
        nav.className = 'w-full text-left px-4 py-3 rounded-md bg-brand-orange text-white flex items-center gap-2.5 transition shadow';
      }

      if (cleanTab === 'dashboard') {
        safeCall('renderTeacherDashboardGreeting', 'teacher dashboard greeting');
        safeCall('renderTeacherDashboardStats', 'teacher dashboard stats');
        safeCall('renderTeacherDashboardMemos', 'teacher dashboard memos');
        safeCall('renderTeacherDashboardActivities', 'teacher dashboard activities');
        safeCall('renderTeacherDashboardDeliverables', 'teacher dashboard deliverables');
        refreshNotificationsAndAlerts();
        safeCall('updateTeacherPendingLeaveStat', 'teacher pending leave stat');
        safeCall('renderTeacherLeaveBalances', 'teacher leave balances');
      } else if (cleanTab === 'leave') {
        safeCall('renderTeacherLeaveView', 'teacher leave view');
        safeCall('renderTeacherLeaveBalances', 'teacher leave balances');
        safeCall('updateTeacherPendingLeaveStat', 'teacher pending leave stat');
      } else if (cleanTab === 'payroll') {
        safeCall('renderTeacherPayroll', 'teacher payroll');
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
      } else if (cleanTab === 'settings') {
        safeCall('syncTwoFactorToggleState', '2FA toggle state');
      }
    } else {
      if (el) {
        el.classList.add('hidden');
        el.style.display = 'none';
      }
      if (nav) {
        nav.className = 'w-full text-left px-4 py-3 rounded-md hover:bg-gray-800 transition text-gray-300 flex items-center gap-2.5';
      }
    }
  });

  wrapper.querySelectorAll('.teacher-view').forEach(sec => {
    const isTarget = sec.id === `view-${cleanTab}`;
    sec.classList.toggle('hidden', !isTarget);
    sec.style.display = isTarget ? 'block' : 'none';
  });

  const adminCert = wrapper.querySelector('#view-ad-certificates');
  if (adminCert) {
    adminCert.classList.add('hidden');
    adminCert.style.setProperty('display', 'none', 'important');
  }
}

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

function toggleModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.toggle('hidden');
}

function openAddTeacherModal() {
  const modal = document.getElementById('add-teacher-modal');
  if (modal) modal.classList.remove('hidden');
}

function closeAddTeacherModal() {
  const modal = document.getElementById('add-teacher-modal');
  if (modal) modal.classList.add('hidden');
}

function updateAdminDashboardStats() {
  const safeReadArray = (key) => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(parsed) ? parsed.filter(item => item && typeof item === 'object') : [];
    } catch (err) {
      return [];
    }
  };

  const storedTeachers = safeReadArray('les_teachers');
  const teacherList = storedTeachers.length > 0
    ? storedTeachers
    : (Array.isArray(teachers) ? teachers : []);
  const totalTeachers = teacherList.length;

  const statTeachersEl =
    document.getElementById('stat-total-teachers') ||
    document.getElementById('admin-stat-total-teachers');
  if (statTeachersEl) {
    statTeachersEl.textContent = `${totalTeachers} Teacher${totalTeachers === 1 ? '' : 's'}`;
  }

  const leaveApps = safeReadArray('les_leave_applications');
  const leaveReqs = safeReadArray('les_leave_requests');
  const seenLeaves = new Set();
  let pendingLeaves = 0;

  [...leaveApps, ...leaveReqs].forEach((item, idx) => {
    const statusLower = String(item.status || '').trim().toLowerCase();
    const isPending = statusLower === 'pending' || statusLower.includes('pending');
    if (!isPending) return;

    const uniqueKey = item.id ? String(item.id).trim() : `leave_${idx}_${item.startDate || ''}`;
    if (seenLeaves.has(uniqueKey)) return;
    seenLeaves.add(uniqueKey);
    pendingLeaves++;
  });

  const statLeavesEl =
    document.getElementById('stat-pending-leaves') ||
    document.getElementById('admin-stat-pending-leaves');
  if (statLeavesEl) {
    statLeavesEl.textContent = `${pendingLeaves} Request${pendingLeaves === 1 ? '' : 's'}`;
  }

  const leaveBadge = document.getElementById('pending-leave-badge');
  if (leaveBadge) {
    leaveBadge.textContent = `${pendingLeaves} Pending Request${pendingLeaves === 1 ? '' : 's'}`;
  }

  const pendingTabBtn = document.getElementById('admin-tab-pending');
  if (pendingTabBtn) {
    pendingTabBtn.textContent = `Pending Applications (${pendingLeaves})`;
  }

  const corrections = safeReadArray('les_corrections');
  const pendingDtr = corrections.filter(req => {
    const statusLower = String(req.status || 'pending').trim().toLowerCase();
    return statusLower === 'pending' || statusLower.includes('pending');
  }).length;

  const statDtrEl =
    document.getElementById('stat-pending-dtr') ||
    document.getElementById('admin-stat-pending-dtr');
  if (statDtrEl) {
    statDtrEl.textContent = `${pendingDtr} Request${pendingDtr === 1 ? '' : 's'}`;
  }
}

// ==================== ADD ADMIN PROFILE ====================
const ADMIN_PROFILES_STORAGE_KEY = 'les_admins';

function readStoredAdminProfiles() {
  try {
    const raw = JSON.parse(localStorage.getItem(ADMIN_PROFILES_STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch (err) {
    console.error('Failed to read admin profiles:', err);
    return [];
  }
}

function writeStoredAdminProfiles(admins) {
  try {
    localStorage.setItem(ADMIN_PROFILES_STORAGE_KEY, JSON.stringify(admins));
    window.dispatchEvent(new CustomEvent('les:admins-updated'));
  } catch (err) {
    console.error('Failed to save admin profiles:', err);
  }
}

function openAddAdminModal() {
  const modal = document.getElementById('addAdminProfileModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  const nameInput = document.getElementById('admin-profile-fullname');
  if (nameInput) nameInput.focus();
}

function closeAddAdminModal() {
  const modal = document.getElementById('addAdminProfileModal');
  if (!modal) return;
  modal.classList.add('hidden');
  const form = document.getElementById('addAdminProfileForm');
  if (form) form.reset();
}

// ==================== ADMIN PROFILES SAVE, TABLE & LOGIN ====================
(() => {
  const ADMIN_STORAGE_KEY = 'les_admins';

  function getAdminList() {
    try {
      const parsed = JSON.parse(localStorage.getItem(ADMIN_STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      console.error('Error reading les_admins:', err);
      return [];
    }
  }

  function saveAdminList(list) {
    localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('les:admins-updated'));
  }

  function escAdminHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderAdminProfilesTable() {
    const tbody = document.getElementById('admin-profiles-table-body');
    if (!tbody) return;

    const admins = getAdminList();
    if (admins.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="py-4 text-center text-gray-400 italic">No admin profiles added yet.</td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = admins
      .map((adm) => {
        if (!adm || typeof adm !== 'object') return '';
        const id = String(adm.id || '').trim();
        const fullname = String(adm.fullname || adm.fullName || adm.name || 'Admin').trim();
        const username = String(adm.username || adm.email || '').trim();
        const role = String(adm.role || 'Principal / Admin').trim();
        const status = String(adm.status || 'Active').trim();
        const isActive = status.toLowerCase() === 'active';

        const badge = isActive
          ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">Active</span>'
          : '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-gray-200 text-gray-600">Inactive</span>';

        return `
          <tr class="hover:bg-gray-50">
            <td class="py-3 px-3 font-bold text-slate-800">${escAdminHtml(id)}</td>
            <td class="py-3 px-3 font-bold text-slate-900">${escAdminHtml(fullname)}</td>
            <td class="py-3 px-3 text-gray-600">${escAdminHtml(username)}</td>
            <td class="py-3 px-3 text-gray-700">${escAdminHtml(role)}</td>
            <td class="py-3 px-3">${badge}</td>
            <td class="py-3 px-3 text-right space-x-2">
              <button
                type="button"
                onclick="toggleAdminProfileStatus('${escAdminHtml(id)}')"
                class="text-amber-600 font-bold hover:underline"
              >
                ${isActive ? 'Deactivate' : 'Activate'}
              </button>
              <button
                type="button"
                onclick="deleteAdminProfile('${escAdminHtml(id)}')"
                class="text-red-600 font-bold hover:underline"
              >
                Delete
              </button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function openAddAdminModal() {
    const modal = document.getElementById('addAdminProfileModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    const idInput = document.getElementById('admin-profile-id');
    if (idInput) idInput.focus();
  }

  function closeAddAdminModal() {
    const modal = document.getElementById('addAdminProfileModal');
    if (!modal) return;
    modal.classList.add('hidden');
    const form = document.getElementById('addAdminProfileForm');
    if (form) form.reset();
  }

  function handleAddAdminProfile(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();

    const id = String(document.getElementById('admin-profile-id')?.value || '').trim();
    const role = String(document.getElementById('admin-profile-role')?.value || 'Principal / Admin').trim();
    const fullname = String(document.getElementById('admin-profile-fullname')?.value || '').trim();
    const username = String(document.getElementById('admin-profile-username')?.value || '').trim();
    const password = String(document.getElementById('admin-profile-password')?.value || '');
    const status = String(document.getElementById('admin-profile-status')?.value || 'Active').trim();

    if (!id || !fullname || !username) {
      alert('Pakilagyan ang Admin ID, Full Name, at Username / Email.');
      return;
    }

    const admins = getAdminList();
    const idx = admins.findIndex(
      (a) => a && String(a.id || '').trim().toLowerCase() === id.toLowerCase()
    );

    const record = {
      id,
      fullname,
      fullName: fullname,
      name: fullname,
      username,
      email: username,
      password,
      role,
      status,
      updatedAt: new Date().toISOString()
    };

    if (idx >= 0) {
      admins[idx] = { ...admins[idx], ...record };
    } else {
      record.createdAt = new Date().toISOString();
      admins.push(record);
    }

    saveAdminList(admins);
    renderAdminProfilesTable();
    closeAddAdminModal();

    if (typeof showToast === 'function') {
      showToast(`Admin "${fullname}" saved.`);
    }
  }

  function toggleAdminProfileStatus(adminId) {
    const target = String(adminId || '').trim().toLowerCase();
    if (!target) return;

    const updated = getAdminList().map((a) => {
      if (!a || String(a.id || '').trim().toLowerCase() !== target) return a;
      const nextStatus = String(a.status || 'Active').toLowerCase() === 'active' ? 'Inactive' : 'Active';
      return { ...a, status: nextStatus, updatedAt: new Date().toISOString() };
    });

    saveAdminList(updated);
    renderAdminProfilesTable();
  }
  
  function toggleAdminPasswordVisibility() {
  const input = document.getElementById('admin-profile-password');
  const eyeOpen = document.getElementById('admin-pass-eye-open');
  const eyeClosed = document.getElementById('admin-pass-eye-closed');
  if (!input) return;

  const showText = input.type === 'password';
  input.type = showText ? 'text' : 'password';

  if (eyeOpen) eyeOpen.classList.toggle('hidden', showText);
  if (eyeClosed) eyeClosed.classList.toggle('hidden', !showText);
}
window.toggleAdminPasswordVisibility = toggleAdminPasswordVisibility;

function deleteAdminProfile(adminId) {
    const target = String(adminId || '').trim().toLowerCase();
    if (!target) return;

    const filtered = getAdminList().filter(
      (a) => a && String(a.id || '').trim().toLowerCase() !== target
    );

    saveAdminList(filtered);
    renderAdminProfilesTable();
  }

  function authenticateStoredAdmin(identifier, password) {
    const cleanId = String(identifier || '').trim().toLowerCase();
    const rawPass = String(password || '');
    if (!cleanId) return null;

    const match = getAdminList().find((a) => {
      if (!a) return false;
      const u = String(a.username || '').trim().toLowerCase();
      const em = String(a.email || '').trim().toLowerCase();
      const aid = String(a.id || '').trim().toLowerCase();
      const idMatch = cleanId === u || (em && cleanId === em) || (aid && cleanId === aid);
      if (!idMatch) return false;
      // Kung may naka-save na password, i-check ito; kung blank ang saved password, payagan ang idMatch
      return a.password ? String(a.password) === rawPass : true;
    });

    if (!match) return null;
    if (String(match.status || 'Active').toLowerCase() !== 'active') {
      return { error: 'This admin account is inactive.' };
    }

    const sessionUser = {
      id: match.id,
      name: match.fullname || match.fullName || match.name || match.username,
      fullname: match.fullname || match.fullName || match.name || match.username,
      username: match.username,
      role: 'admin',
      designation: match.role || 'Principal / Admin'
    };

    localStorage.setItem('les_current_user', JSON.stringify(sessionUser));
    return { user: sessionUser };
  }
  window.renderAdminProfilesTable = renderAdminProfilesTable;
  window.openAddAdminModal = openAddAdminModal;
  window.closeAddAdminModal = closeAddAdminModal;
  window.handleAddAdminProfile = handleAddAdminProfile;
  window.toggleAdminProfileStatus = toggleAdminProfileStatus;
  window.deleteAdminProfile = deleteAdminProfile;
  window.authenticateStoredAdmin = authenticateStoredAdmin;

  // Direktang i-attach sa form kung sakaling hindi gumana ang inline onsubmit
  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('addAdminProfileForm');
    if (form && !form.dataset.boundAdminSubmit) {
      form.dataset.boundAdminSubmit = '1';
      form.addEventListener('submit', handleAddAdminProfile);
    }
    renderAdminProfilesTable();
  });

  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === ADMIN_STORAGE_KEY) {
      renderAdminProfilesTable();
    }
  });

  window.addEventListener('les:admins-updated', renderAdminProfilesTable);

  // Kung late na-load ang script pagkatapos ng DOMContentLoaded, i-render agad
  if (document.readyState !== 'loading') {
    const form = document.getElementById('addAdminProfileForm');
    if (form && !form.dataset.boundAdminSubmit) {
      form.dataset.boundAdminSubmit = '1';
      form.addEventListener('submit', handleAddAdminProfile);
    }
    renderAdminProfilesTable();
  }
})();

// ==================== TEACHER PROFILE & IDs MANAGEMENT ====================
let tempProfilePhotoBase64 = null;

function getTeacherListSafe() {
  if (typeof teachers !== 'undefined' && Array.isArray(teachers)) {
    return teachers;
  }
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function getCurrentUserSafe() {
  if (typeof currentUser !== 'undefined' && currentUser && typeof currentUser === 'object') {
    return currentUser;
  }
  try {
    const savedUser = JSON.parse(localStorage.getItem('les_current_user') || 'null');
    return savedUser && typeof savedUser === 'object' ? savedUser : null;
  } catch (error) {
    return null;
  }
}

function getRecordIdentifiers(record) {
  if (!record || typeof record !== 'object') return [];
  return [
    record.id,
    record.employee_id,
    record.employeeId,
    record.depedId,
    record.teacherId,
    record.teacher_id
  ]
    .map(v => String(v || '').trim().toLowerCase())
    .filter(Boolean);
}

function matchesTeacherRecord(record, targetId) {
  const cleanTarget = String(targetId || '').trim().toLowerCase();
  if (!cleanTarget || !record || typeof record !== 'object') return false;
  return getRecordIdentifiers(record).includes(cleanTarget);
}

function resolveActiveTeacherId(activeUser = null, savedUser = {}) {
  const candidates = [
    window.currentLoggedTeacherId,
    activeUser?.id,
    activeUser?.employee_id,
    activeUser?.employeeId,
    activeUser?.depedId,
    activeUser?.teacherId,
    savedUser?.id,
    savedUser?.employee_id,
    savedUser?.employeeId,
    savedUser?.depedId,
    savedUser?.teacherId
  ];

  for (const val of candidates) {
    const clean = String(val || '').trim();
    if (clean) return clean;
  }
  return '';
}

function pickFirstNonEmpty(...vals) {
  for (const v of vals) {
    if (v !== undefined && v !== null) {
      const s = String(v).trim();
      if (
        s !== '' &&
        s.toLowerCase() !== 'undefined' &&
        s.toLowerCase() !== 'null'
      ) {
        return s;
      }
    }
  }
  return '';
}

function getTeacherProfileData() {
  const memUser = typeof currentUser !== 'undefined' && currentUser ? currentUser : null;
  const winUser =
    typeof window !== 'undefined' && (window.currentUser || window.activeUser)
      ? window.currentUser || window.activeUser
      : null;

  let sessionUser = null;
  try {
    if (typeof getActiveSessionUser === 'function') {
      sessionUser = getActiveSessionUser();
    }
  } catch (_) {}

  let lsUser = null;
  try {
    lsUser = JSON.parse(localStorage.getItem('les_current_user') || 'null');
  } catch (_) {}

  let teachersList = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    if (Array.isArray(parsed)) teachersList = parsed;
  } catch (_) {}

  const candidateIds = [
    memUser?.id,
    memUser?.teacherId,
    memUser?.employeeId,
    memUser?.employee_id,
    memUser?.login_id,
    memUser?.depedId,
    winUser?.id,
    winUser?.teacherId,
    winUser?.employeeId,
    winUser?.employee_id,
    winUser?.login_id,
    winUser?.depedId,
    sessionUser?.id,
    sessionUser?.teacherId,
    sessionUser?.employeeId,
    sessionUser?.employee_id,
    sessionUser?.login_id,
    sessionUser?.depedId,
    lsUser?.id,
    lsUser?.teacherId,
    lsUser?.employeeId,
    lsUser?.employee_id,
    lsUser?.login_id,
    lsUser?.depedId,
    typeof window !== 'undefined' ? window.currentLoggedTeacherId : ''
  ]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  const candidateNames = [
    memUser?.fullname,
    memUser?.fullName,
    memUser?.name,
    winUser?.fullname,
    winUser?.fullName,
    winUser?.name,
    sessionUser?.fullname,
    sessionUser?.fullName,
    sessionUser?.name,
    lsUser?.fullname,
    lsUser?.fullName,
    lsUser?.name
  ]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  const matchedTeacher =
    teachersList.find((t) => {
      if (!t || typeof t !== 'object') return false;
      const ids = [t.id, t.teacherId, t.employeeId, t.employee_id, t.login_id, t.depedId]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean);
      const names = [t.fullname, t.fullName, t.name]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean);

      return (
        candidateIds.some((id) => ids.includes(id)) ||
        candidateNames.some((nm) => names.includes(nm))
      );
    }) || null;

  const resolvedId = String(
    matchedTeacher?.id ||
      matchedTeacher?.employee_id ||
      matchedTeacher?.teacherId ||
      sessionUser?.id ||
      sessionUser?.employee_id ||
      memUser?.id ||
      memUser?.employee_id ||
      lsUser?.id ||
      lsUser?.employee_id ||
      ''
  ).trim();

  let dirProfile = {};
  if (resolvedId) {
    try {
      dirProfile =
        JSON.parse(localStorage.getItem(`les_teacher_profile_${resolvedId}`) || '{}') || {};
    } catch (_) {
      dirProfile = {};
    }
  }

  // Prioritize latest saved/directory/matched teacher fields over stale session/user snapshots
  const merged = Object.assign(
    {},
    lsUser || {},
    sessionUser || {},
    winUser || {},
    memUser || {},
    matchedTeacher || {},
    dirProfile || {}
  );

  const displayName = String(
    dirProfile?.fullname ||
      dirProfile?.name ||
      matchedTeacher?.fullname ||
      matchedTeacher?.fullName ||
      matchedTeacher?.name ||
      memUser?.fullname ||
      memUser?.fullName ||
      memUser?.name ||
      sessionUser?.fullname ||
      sessionUser?.fullName ||
      sessionUser?.name ||
      lsUser?.fullname ||
      lsUser?.fullName ||
      lsUser?.name ||
      'Teacher User'
  ).trim();

  const rawRankSource =
    dirProfile?.rank ||
    matchedTeacher?.rank ||
    dirProfile?.position ||
    matchedTeacher?.position ||
    merged.rank ||
    merged.position ||
    'Teacher I';

  const rawGradeSource =
    dirProfile?.salaryGrade ||
    dirProfile?.sg ||
    matchedTeacher?.salaryGrade ||
    matchedTeacher?.sg ||
    merged.salaryGrade ||
    merged.sg ||
    merged.paygrade ||
    'SG-11';

  const normalizedRank = resolveTeacherRank(rawRankSource, rawGradeSource, 'Teacher I');
  const normalizedSg = resolveTeacherSg(rawGradeSource, rawRankSource, 'SG-11');
  const normalizedSalaryGrade = String(rawGradeSource || normalizedSg).trim();
  const normalizedPosition =
    typeof window.formatPositionFromGrade === 'function'
      ? window.formatPositionFromGrade(`${normalizedRank} (${normalizedSg})`, normalizedRank)
      : `${normalizedRank} (${normalizedSg})`;

  const resolvedDepedId = String(
    merged.depedId || merged.deped_id || merged.employee_id || merged.id || ''
  ).trim();

  return Object.assign({}, merged, {
    id: String(merged.id || merged.employee_id || resolvedDepedId || '').trim(),
    employee_id: String(merged.employee_id || merged.id || resolvedDepedId || '').trim(),
    depedId: resolvedDepedId,
    name: displayName,
    fullname: displayName,
    position: normalizedPosition,
    rank: normalizedRank,
    sg: normalizedSg,
    salaryGrade: normalizedSalaryGrade,
    status: String(merged.status || 'Active').trim(),
    station: String(merged.station || 'Longos Elementary School').trim(),
    civilStatus: String(merged.civilStatus || 'Single').trim(),
    contactNumber:
      String(merged.contactNumber || merged.mobile || '').trim() || 'Not Specified',
    gsis: String(merged.gsis || merged.gsisLife || merged.gsisBpNumber || '').trim(),
    pagibig: String(merged.pagibig || '').trim(),
    philhealth: String(merged.philhealth || merged.philHealth || '').trim(),
    tin: String(merged.tin || merged.bir || '').trim()
  });
}
window.getTeacherProfileData = getTeacherProfileData;

function syncHeaderTeacherAvatar() {
  const profile = typeof getTeacherProfileData === 'function' ? getTeacherProfileData() : null;
  if (!profile) return;

  const displayName = String(profile.name || profile.fullname || 'Teacher User').trim();
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part[0].toUpperCase())
      .join('') || 'TU';

  const avatarEl =
    document.getElementById('teacher-header-initials') ||
    document.querySelector('[data-header-avatar]') ||
    document.querySelector('.header-avatar, .user-avatar, .profile-avatar');

  if (!avatarEl) return;

  if (profile.photo) {
    const safeName =
      typeof escapeAdminRequestText === 'function'
        ? escapeAdminRequestText(displayName)
        : displayName;
    avatarEl.innerHTML = `<img src="${profile.photo}" alt="${safeName}" class="w-full h-full object-cover rounded-full block" />`;
  } else {
    avatarEl.textContent = initials;
  }
}

function getProfileFieldEl(id) {
  if (id === 'inputPhilhealth') {
    const matches = [...document.querySelectorAll('#inputPhilhealth')];
    if (matches.length > 1) {
      return (
        matches.find(el => el.type === 'text') ||
        matches[matches.length - 1] ||
        document.getElementById(id)
      );
    }
  }
  return document.getElementById(id);
}

function openEditProfileModal() {
  const data = typeof getTeacherProfileData === 'function' ? getTeacherProfileData() : {};
  const setValue = (id, value) => {
    const element = getProfileFieldEl(id);
    if (element) element.value = value ?? '';
  };
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value || '';
  };

  setText('modal-header-teacher-name', data.name || '');
  setText('modal-header-position', data.position || '');
  setText('modal-header-depedid', data.depedId || data.employee_id || data.id || '');

  const avatar = document.getElementById('modal-profile-avatar-container');
  if (avatar) {
    avatar.replaceChildren();
    if (data.photo) {
      const image = document.createElement('img');
      image.src = data.photo;
      image.alt = `${data.name || 'Teacher'} profile photo`;
      image.className = 'w-full h-full object-cover rounded-full';
      avatar.appendChild(image);
    } else {
      const parts = String(data.name || 'Teacher User').trim().split(/\s+/).filter(Boolean);
      const initials =
        parts.length > 1
          ? `${parts[0][0]}${parts[parts.length - 1][0]}`
          : (parts[0] || 'TC').substring(0, 2);
      const initialsElement = document.createElement('span');
      initialsElement.textContent = initials.toUpperCase();
      avatar.appendChild(initialsElement);
    }
  }
  tempProfilePhotoBase64 = data.photo || null;

  const philValue = data.philhealth ?? data.philHealth ?? '';
  const mobileValue = data.mobile ?? data.contactNumber ?? '';

  setValue('inputDob', data.dob);
  setValue('inputGender', data.gender);
  setValue('inputCivilStatus', data.civilStatus);
  setValue('inputAddress', data.address);
  setValue('inputDepEdEmail', data.email);
  setValue('inputMobile', mobileValue);
  setValue('inputEmergPerson', data.emergPerson);
  setValue('inputEmergMobile', data.emergMobile);
  setValue('inputGsis', data.gsis);
  setValue('inputPagibig', data.pagibig);
  setValue('inputPhilhealth', philValue);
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

function renderTeacherProfileView() {
  const profile =
    typeof getTeacherProfileData === 'function' ? getTeacherProfileData() : null;
  if (!profile) return;

  const fullName = String(
    profile.name || profile.fullname || profile.fullName || 'Teacher User'
  ).trim();

  const depedId = String(
    profile.depedId || profile.employee_id || profile.id || ''
  ).trim();

  const resolvedRank = resolveTeacherRank(profile.rank || profile.position, profile.salaryGrade || profile.sg, 'Teacher I');
  const resolvedSg = resolveTeacherSg(profile.salaryGrade || profile.sg, profile.rank || profile.position, 'SG-11');
  const position = String(profile.position || `${resolvedRank} (${resolvedSg})`).trim();
  const station = String(profile.station || 'Longos Elementary School').trim();
  const civilStatus = String(profile.civilStatus || 'Single').trim();
  const contactNumber =
    String(profile.mobile || profile.contactNumber || '').trim() || 'Not Specified';
  const prcNo = String(profile.prc || profile.prcLicense || 'N/A').trim() || 'N/A';
  const gsisNo =
    String(profile.gsis || profile.gsisLife || profile.gsisBpNumber || 'N/A').trim() ||
    'N/A';
  const philhealthNo =
    String(profile.philhealth || profile.philHealth || '').trim() || 'N/A';
  const tinNo = String(profile.tin || profile.bir || 'N/A').trim() || 'N/A';

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setText('prof-display-name', fullName.toUpperCase());
  setText('prof-deped-id', depedId ? `DepEd ID: ${depedId}` : 'DepEd ID: N/A');
  setText('prof-info-deped-id', depedId || 'N/A');
  setText('prof-info-position', position);
  setText('prof-info-station', station);
  setText('prof-info-civil', civilStatus);
  setText('prof-info-civil-status', civilStatus);
  setText('prof-info-mobile', contactNumber);
  setText('prof-info-contact', contactNumber);
  setText('prof-info-prc', prcNo);
  setText('prof-info-gsis', gsisNo);
  setText('prof-info-philhealth', philhealthNo);
  setText('prof-info-tin', tinNo);
  setText('prof-display-status', String(profile.status || 'Active').trim());

  const initials =
    fullName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('') || 'TU';

  const profileCircle = document.getElementById('prof-avatar-container');
  if (profileCircle) {
    const photoSrc = String(
      profile.photo || profile.avatar_url || profile.avatar || ''
    ).trim();
    const isValidPhoto =
      photoSrc.startsWith('data:image/') ||
      photoSrc.startsWith('https://') ||
      photoSrc.startsWith('http://');

    if (isValidPhoto) {
      const safeName =
        typeof escapeAdminRequestText === 'function'
          ? escapeAdminRequestText(fullName)
          : fullName;
      profileCircle.innerHTML = `<img src="${photoSrc}" alt="${safeName}" class="w-full h-full object-cover rounded-full block" />`;
    } else {
      profileCircle.innerHTML = `<span id="prof-display-avatar-text">${initials}</span>`;
    }
  }

  if (typeof syncHeaderTeacherAvatar === 'function') {
    syncHeaderTeacherAvatar();
  }
}
window.renderTeacherProfileView = renderTeacherProfileView;

function handleSaveTeacherProfile(event) {
  if (event && typeof event.preventDefault === 'function') {
    event.preventDefault();
  }

  const currentData =
    typeof getTeacherProfileData === 'function' ? getTeacherProfileData() : {};

  const getVal = (id, fallback = '') => {
    const el = typeof getProfileFieldEl === 'function'
      ? getProfileFieldEl(id)
      : document.getElementById(id);
    return el ? String(el.value ?? '').trim() : fallback;
  };

  const activeUser = typeof getCurrentUserSafe === 'function' ? getCurrentUserSafe() : null;
  const lookupId =
    typeof resolveActiveTeacherId === 'function'
      ? resolveActiveTeacherId(activeUser, currentData)
      : (currentData.id || currentData.employee_id || currentData.depedId || '');

  const mobileVal = getVal('inputMobile', currentData.mobile || currentData.contactNumber || '');
  const philhealthVal = getVal('inputPhilhealth', currentData.philhealth || currentData.philHealth || '');

  const rawOtpEmail = getVal(
    'inputDepEdEmail',
    currentData.otpEmail || currentData.otp_email || currentData.email || ''
  );
  const cleanOtpEmail = rawOtpEmail ? rawOtpEmail.trim().toLowerCase() : '';

  if (cleanOtpEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanOtpEmail)) {
    alert('Please enter a valid email address for 8-digit OTP verification.');
    return;
  }

  const updatedData = {
    ...currentData,
    id: lookupId || currentData.id || '',
    employee_id: lookupId || currentData.employee_id || currentData.depedId || '',
    depedId: currentData.depedId || lookupId,
    name: currentData.name || 'Teacher User',
    fullname: currentData.fullname || currentData.name || 'Teacher User',
    position: currentData.position || 'Teacher I',
    status: currentData.status || 'Active',
    station: currentData.station || 'Longos Elementary School',
    email: cleanOtpEmail || currentData.email || '',
    otpEmail: cleanOtpEmail || currentData.otpEmail || currentData.otp_email || '',
    otp_email: cleanOtpEmail || currentData.otp_email || currentData.otpEmail || '',
    otpVerified: Boolean(cleanOtpEmail || currentData.otpEmail || currentData.otp_email),
    dob: getVal('inputDob', currentData.dob || ''),
    gender: getVal('inputGender', currentData.gender || 'Female'),
    civilStatus: getVal('inputCivilStatus', currentData.civilStatus || 'Single'),
    address: getVal('inputAddress', currentData.address || ''),
    mobile: mobileVal,
    contactNumber: mobileVal,
    emergPerson: getVal('inputEmergPerson', currentData.emergPerson || ''),
    emergMobile: getVal('inputEmergMobile', currentData.emergMobile || ''),
    gsis: getVal('inputGsis', currentData.gsis || ''),
    pagibig: getVal('inputPagibig', currentData.pagibig || ''),
    philhealth: philhealthVal,
    philHealth: philhealthVal,
    tin: getVal('inputTin', currentData.tin || ''),
    sss: getVal('inputSss', currentData.sss || ''),
    plantilla: getVal('inputPlantilla', currentData.plantilla || ''),
    degree: getVal('inputDegree', currentData.degree || ''),
    postGrad: getVal('inputPostGrad', currentData.postGrad || ''),
    prc: getVal('inputPrc', currentData.prc || ''),
    prcExpiry: getVal('inputPrcExpiry', currentData.prcExpiry || ''),
    photo:
      typeof tempProfilePhotoBase64 !== 'undefined' && tempProfilePhotoBase64 !== null
        ? tempProfilePhotoBase64
        : (currentData.photo || null)
  };

  try {
    const teacherList =
      typeof getTeacherListSafe === 'function' ? [...getTeacherListSafe()] : [];

    const idCandidates = [
      lookupId,
      updatedData.id,
      updatedData.employee_id,
      updatedData.depedId
    ]
      .map(v => String(v || '').trim())
      .filter(Boolean);

    let teacherIndex = -1;
    for (const cid of idCandidates) {
      teacherIndex = teacherList.findIndex(item =>
        typeof matchesTeacherRecord === 'function' ? matchesTeacherRecord(item, cid) : false
      );
      if (teacherIndex !== -1) break;
    }

    if (teacherIndex !== -1) {
      const mergedTeacher = {
        ...teacherList[teacherIndex],
        ...updatedData,
        id: teacherList[teacherIndex].id || lookupId || updatedData.depedId,
        employee_id:
          teacherList[teacherIndex].employee_id ||
          teacherList[teacherIndex].id ||
          lookupId ||
          updatedData.depedId
      };
      teacherList[teacherIndex] = mergedTeacher;
    } else if (idCandidates.length > 0) {
      teacherList.push({
        ...updatedData,
        id: updatedData.id || idCandidates[0],
        employee_id: updatedData.employee_id || idCandidates[0]
      });
    }

    if (idCandidates.length > 0 || teacherIndex !== -1) {
      if (typeof syncTeachersStorage === 'function') {
        syncTeachersStorage(teacherList);
      } else {
        localStorage.setItem('les_teachers', JSON.stringify(teacherList));
      }

      if (typeof teachers !== 'undefined') {
        teachers = teacherList;
      }
    }

    const uniqueKeys = [...new Set(idCandidates)];
    for (const keyId of uniqueKeys) {
      let existingAdminProfile = {};
      try {
        existingAdminProfile =
          JSON.parse(localStorage.getItem(`les_teacher_profile_${keyId}`) || '{}') || {};
      } catch (_) {
        existingAdminProfile = {};
      }

      localStorage.setItem(
        `les_teacher_profile_${keyId}`,
        JSON.stringify({
          ...existingAdminProfile,
          ...updatedData,
          teacherId: keyId
        })
      );
    }

    const activeMatchesThisTeacher =
      !activeUser ||
      (!activeUser.id && !activeUser.employee_id && !activeUser.depedId) ||
      (typeof matchesTeacherRecord === 'function' &&
        idCandidates.some(cid => matchesTeacherRecord(activeUser, cid)));

    let nextUser = activeUser;
    if (activeMatchesThisTeacher) {
      nextUser = { ...(activeUser || {}), ...updatedData, role: 'teacher' };
      localStorage.setItem('les_current_user', JSON.stringify(nextUser));

      if (typeof currentUser !== 'undefined') currentUser = nextUser;
      window.currentUser = nextUser;
    }

    if (cleanOtpEmail && typeof setRegisteredTeacherOtpEmail === 'function') {
      const targetForOtp = updatedData.id || updatedData.employee_id || updatedData.depedId || nextUser;
      setRegisteredTeacherOtpEmail(targetForOtp, cleanOtpEmail);
    }
  } catch (error) {
    console.error('Failed to save teacher profile:', error);
    alert(error && error.message ? error.message : 'Profile could not be saved. Browser storage may be full.');
    return;
  }

  if (typeof closeEditProfileModal === 'function') {
    closeEditProfileModal();
  }

  if (typeof renderTeacherProfileView === 'function') {
    renderTeacherProfileView();
  }

  const mobileEl = document.getElementById('prof-info-mobile');
  if (mobileEl) mobileEl.textContent = mobileVal || 'Not Specified';

  const philEl = document.getElementById('prof-info-philhealth');
  if (philEl) philEl.textContent = philhealthVal || 'N/A';

  if (typeof renderTeacherPortalProfile === 'function' && (lookupId || updatedData.depedId)) {
    renderTeacherPortalProfile(lookupId || updatedData.depedId);
  }

  alert('Profile and ID records updated successfully!');
}

function renderTeacherPortalProfile(teacherId) {
  const cleanId = String(teacherId || '').trim();
  if (!cleanId) return;

  const savedData = localStorage.getItem(`les_teacher_profile_${cleanId}`);
  if (!savedData) return;

  let profile = {};
  try {
    profile = JSON.parse(savedData) || {};
  } catch (_) {
    return;
  }

  const assignmentLabel =
    typeof resolveAssignmentDisplay === 'function'
      ? resolveAssignmentDisplay(profile)
      : String(profile.station || profile.gradeSection || 'Longos Elementary School').trim();

  if (document.getElementById('portalAssignmentDisplay')) {
    document.getElementById('portalAssignmentDisplay').innerText = assignmentLabel;
  }
  if (document.getElementById('portalSalaryGradeDisplay')) {
    document.getElementById('portalSalaryGradeDisplay').innerText = profile.salaryGrade || '—';
  }
  if (document.getElementById('portalGsisDisplay')) {
    document.getElementById('portalGsisDisplay').innerText = profile.gsis || 'N/A';
  }
  if (document.getElementById('portalPrcDisplay')) {
    document.getElementById('portalPrcDisplay').innerText = profile.prc || 'N/A';
  }
}

window.getTeacherListSafe = getTeacherListSafe;
window.getCurrentUserSafe = getCurrentUserSafe;
window.resolveActiveTeacherId = resolveActiveTeacherId;
window.getRecordIdentifiers = getRecordIdentifiers;
window.matchesTeacherRecord = matchesTeacherRecord;
window.getTeacherProfileData = getTeacherProfileData;
window.syncHeaderTeacherAvatar = syncHeaderTeacherAvatar;
window.openEditProfileModal = openEditProfileModal;
window.closeEditProfileModal = closeEditProfileModal;
window.handleProfilePhotoSelected = handleProfilePhotoSelected;
window.renderTeacherProfileView = renderTeacherProfileView;
window.handleSaveTeacherProfile = handleSaveTeacherProfile;
window.renderTeacherPortalProfile = renderTeacherPortalProfile;

// ==================== ADMIN: TEACHER DIRECTORY & PROFILE MANAGEMENT ====================
function resolveAssignmentDisplay(source = {}) {
  const assignmentType = String(source.assignmentType || '').trim();
  const gradeSection = String(source.gradeSection || source.grade_section || '').trim();

  if (assignmentType.toLowerCase() === 'floating') {
    return 'Floating';
  }
  if (gradeSection) {
    return gradeSection;
  }
  if (assignmentType) {
    return assignmentType;
  }
  return String(source.station || 'Longos Elementary School').trim() || 'Floating';
}

// --- Teacher CRUD ---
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
  if (currentList.some(t => String(t.id || t.employee_id || '').trim() === idInput)) {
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

function splitPositionAndSgLines(positionText, salaryGradeText) {
  const combined = `${positionText || ''} ${salaryGradeText || ''}`.trim();
  const sgMatch = combined.match(/SG-\d+|SG\s*\d+/i);
  const sgLine = sgMatch ? sgMatch[0].toUpperCase().replace(/^SG(\d+)$/, 'SG $1') : 'SG 11';
  const rankCandidate = String(positionText || salaryGradeText || '')
    .replace(/\(SG-\d+[^)]*\)/gi, '')
    .replace(/SG-\d+\s*\/\s*Step\s*\d+/gi, '')
    .replace(/SG\s*\d+/gi, '')
    .replace(/[()]/g, '')
    .replace(/\s*-\s*$/, '')
    .trim();
  return { rankLine: rankCandidate || 'Teacher I', sgLine };
}

function formatDirectoryStationText(source = {}) {
  const assignmentType = String(source.assignmentType || '').trim();
  const gradeSection = String(source.gradeSection || source.grade_section || '').trim();
  if (assignmentType.toLowerCase() === 'floating') return 'Floating';
  if (gradeSection) return assignmentType ? `${assignmentType}: ${gradeSection}` : gradeSection;
  const station = typeof resolveAssignmentDisplay === 'function'
    ? resolveAssignmentDisplay(source)
    : String(source.station || 'Floating').trim();
  return station || 'Floating';
}

function resolveEffectiveRankAndGrade(teacher = {}, savedProfile = null, payrollProfile = null) {
  return {
    position: String(savedProfile?.position || payrollProfile?.position || teacher.position || teacher.rank || 'Teacher I').trim(),
    salaryGrade: String(savedProfile?.salaryGrade || payrollProfile?.salaryGrade || payrollProfile?.paygrade || teacher.salaryGrade || teacher.paygrade || teacher.sg || 'SG 11').trim()
  };
}

function getActiveTeacherContextRecord() {
  let teachersList = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    teachersList = Array.isArray(parsed) ? parsed : [];
  } catch (_) {}

  let sessionUser = null;
  try {
    sessionUser = JSON.parse(localStorage.getItem('les_current_user') || 'null');
  } catch (_) {}
  sessionUser = sessionUser || window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);

  const ids = [sessionUser?.id, sessionUser?.employee_id, sessionUser?.teacherId, sessionUser?.depedId]
    .map(v => String(v || '').trim()).filter(Boolean);
  const teacher = teachersList.find(t => [t?.id, t?.employee_id, t?.teacherId, t?.depedId]
    .map(v => String(v || '').trim()).some(id => id && ids.includes(id))) ||
    (ids.length ? null : teachersList[0]) || sessionUser || {};
  const teacherId = String(teacher.id || teacher.employee_id || teacher.teacherId || teacher.depedId || '').trim();
  const teacherName = String(teacher.fullname || teacher.fullName || teacher.name || sessionUser?.fullname || sessionUser?.name || 'Teacher').trim();

  let profile = {};
  if (teacherId) {
    try { profile = JSON.parse(localStorage.getItem(`les_teacher_profile_${teacherId}`) || '{}') || {}; } catch (_) {}
  }
  const payroll = typeof resolveTeacherPayrollProfile === 'function'
    ? resolveTeacherPayrollProfile(teacher, teacherName)
    : null;
  const resolved = resolveEffectiveRankAndGrade(teacher, profile, payroll);
  const salaryGrade = resolved.salaryGrade || 'SG 11';
  const position = typeof formatPositionFromGrade === 'function' && /SG\s*-?\s*\d+/i.test(salaryGrade)
    ? formatPositionFromGrade(salaryGrade, resolved.position)
    : resolved.position;
  return { teacherId, teacherName, position, salaryGrade, record: { ...teacher, ...profile, ...(payroll || {}) } };
}

function persistTeacherRecordEverywhere(updatedFields = {}) {
  const context = getActiveTeacherContextRecord();
  const targetId = String(updatedFields.id || updatedFields.employee_id || updatedFields.teacherId || context.teacherId || '').trim();
  let list = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    list = Array.isArray(parsed) ? parsed : [];
  } catch (_) {}

  const index = targetId ? list.findIndex(t => [t?.id, t?.employee_id, t?.teacherId, t?.depedId]
    .map(v => String(v || '').trim()).includes(targetId)) : -1;
  const merged = { ...(index >= 0 ? list[index] : {}), ...updatedFields };
  if (targetId) {
    merged.id = merged.id || targetId;
    merged.employee_id = merged.employee_id || targetId;
  }
  if (index >= 0) list[index] = merged;
  else if (targetId) list.push(merged);

  try {
    localStorage.setItem('les_teachers', JSON.stringify(list));
    window.teachers = list;
    if (targetId) {
      let profile = {};
      try { profile = JSON.parse(localStorage.getItem(`les_teacher_profile_${targetId}`) || '{}') || {}; } catch (_) {}
      localStorage.setItem(`les_teacher_profile_${targetId}`, JSON.stringify({ ...profile, ...merged }));

      const salaryFields = ['position', 'rank', 'salaryGrade', 'paygrade', 'basicSalary', 'grossSalary', 'allowances', 'gsisLife', 'philhealth', 'pagibig', 'bir', 'gsisEduLoan', 'totalDeductions', 'deductions', 'netPay'];
      if (salaryFields.some(key => updatedFields[key] !== undefined)) {
        const salaryMap = typeof loadPayrollProfilesMap === 'function' ? loadPayrollProfilesMap() : {};
        salaryMap[targetId] = { ...(salaryMap[targetId] || {}), ...updatedFields, teacherId: targetId };
        localStorage.setItem('les_teacher_salary_profile', JSON.stringify(salaryMap));
        localStorage.setItem('les_teacher_payroll_profile', JSON.stringify(salaryMap));
      }

      let session = null;
      try { session = JSON.parse(localStorage.getItem('les_current_user') || 'null'); } catch (_) {}
      const sessionIds = [session?.id, session?.employee_id, session?.teacherId, session?.depedId].map(v => String(v || '').trim());
      if (session && sessionIds.includes(targetId)) {
        const nextUser = { ...session, ...merged };
        localStorage.setItem('les_current_user', JSON.stringify(nextUser));
        window.currentUser = nextUser;
        if (typeof currentUser !== 'undefined') currentUser = nextUser;
      }
    }
  } catch (err) {
    console.warn('Failed to persist teacher record:', err);
  }

  if (typeof window.syncAllTeacherRecordsNow === 'function') window.syncAllTeacherRecordsNow();
  if (typeof renderAdminTeacherTable === 'function') renderAdminTeacherTable();
  if (typeof renderAdminPayrollTable === 'function') renderAdminPayrollTable();
  if (typeof renderTeacherDashboardGreeting === 'function') renderTeacherDashboardGreeting();
  if (typeof renderTeacherProfileView === 'function') renderTeacherProfileView();
  if (typeof renderTeacherPayroll === 'function') renderTeacherPayroll();
  if (typeof renderTeacherEcpVertical === 'function') renderTeacherEcpVertical();
  if (typeof renderAdminEcpSubmissions === 'function') renderAdminEcpSubmissions();
}
window.getActiveTeacherContextRecord = getActiveTeacherContextRecord;
window.persistTeacherRecordEverywhere = persistTeacherRecordEverywhere;
  const context = getActiveTeacherContextRecord();
  const position = context.position || profile.position || 'Teacher I';

function syncTeacherDirectoryViewportVisibility() {
  const isMobile = window.innerWidth < 768;
  const cardContainer = document.getElementById('admin-teacher-card-list');
  const tableWrap = document.querySelector('#view-ad-teachers .dir-table-wrap') ||
    document.querySelector('#view-ad-teachers table')?.parentElement;
  if (cardContainer) cardContainer.style.display = isMobile ? 'block' : 'none';
  if (tableWrap) tableWrap.style.display = isMobile ? 'none' : 'block';
}

function renderAdminTeacherTable() {
  const cardContainer = document.getElementById('admin-teacher-card-list');
  const tbody = document.querySelector('#view-ad-teachers tbody') || document.getElementById('admin-teacher-table-body');
  if (!cardContainer && !tbody) return;

  let storedTeachers = [];
  try {
    const parsedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    storedTeachers = Array.isArray(parsedTeachers) ? parsedTeachers : [];
  } catch (_) {}
  if (typeof teachers !== 'undefined') teachers = storedTeachers;
  if (typeof updateAdminDashboardStats === 'function') updateAdminDashboardStats();

  if (cardContainer) {
    cardContainer.replaceChildren();
    if (!storedTeachers.length) {
      const empty = document.createElement('div');
      empty.className = 'teacher-dir-card text-center text-gray-400 font-semibold text-sm';
      empty.textContent = 'No teachers registered yet. Click "Add teacher".';
      cardContainer.appendChild(empty);
    }
    storedTeachers.forEach(t => {
      const teacherId = String(t.id || t.employee_id || '').trim();
      const teacherName = String(t.fullname || t.name || '').trim();
      let savedProfile = null;
      try { savedProfile = JSON.parse(localStorage.getItem(`les_teacher_profile_${teacherId}`) || 'null'); } catch (_) {}
      const payrollProfile = typeof resolveTeacherPayrollProfile === 'function' ? resolveTeacherPayrollProfile(t, teacherName) : null;
      const { position, salaryGrade } = resolveEffectiveRankAndGrade(t, savedProfile, payrollProfile);
      const { rankLine, sgLine } = splitPositionAndSgLines(position, salaryGrade);
      const stationText = formatDirectoryStationText({ ...t, ...(savedProfile || {}) });
      const appointmentText = String(savedProfile?.appointment || t.appointment || 'Permanent').trim();
      const isProvisional = /provisional|temporary|contractual/i.test(appointmentText);
      const statusText = String(t.status || savedProfile?.accessStatus || 'Active').split('/')[0].trim();

      const card = document.createElement('div');
      card.className = 'teacher-dir-card';
      card.innerHTML = `<div class="teacher-dir-row"><span class="teacher-dir-label">Employee ID</span><span class="teacher-dir-value dir-id"></span></div>
        <div class="teacher-dir-row"><span class="teacher-dir-label">Teacher name</span><span class="teacher-dir-value dir-name"></span></div>
        <div class="teacher-dir-row"><span class="teacher-dir-label">Position / SG</span><div class="teacher-dir-value"><div class="dir-rank"></div><div class="dir-sg"></div></div></div>
        <div class="teacher-dir-row"><span class="teacher-dir-label">Station / assignment</span><span class="teacher-dir-value dir-station"></span></div>
        <div class="teacher-dir-row"><span class="teacher-dir-label">Status</span><div class="teacher-dir-badges"><span class="dir-pill-appt ${isProvisional ? 'is-provisional' : ''}"></span><span class="dir-pill-status"></span></div></div>
        <div class="teacher-dir-row"><span class="teacher-dir-label">Actions</span><div class="teacher-dir-actions"></div></div>`;
      card.querySelector('.dir-id').textContent = teacherId;
      card.querySelector('.dir-name').textContent = teacherName;
      card.querySelector('.dir-rank').textContent = rankLine;
      card.querySelector('.dir-sg').textContent = sgLine;
      card.querySelector('.dir-station').textContent = stationText;
      card.querySelector('.dir-pill-appt').textContent = appointmentText;
      card.querySelector('.dir-pill-status').textContent = statusText;
      const actions = card.querySelector('.teacher-dir-actions');
      const manageBtn = document.createElement('button');
      manageBtn.type = 'button'; manageBtn.className = 'dir-btn-manage'; manageBtn.textContent = 'Manage Profile';
      manageBtn.addEventListener('click', () => openAdminManageProfileModal(teacherId, teacherName, position));
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button'; deleteBtn.className = 'dir-btn-delete'; deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', () => deleteTeacher(teacherId));
      actions.append(manageBtn, deleteBtn);
      cardContainer.appendChild(card);
    });
  }

  if (tbody) {
    tbody.replaceChildren();
    if (!storedTeachers.length) {
      const row = document.createElement('tr');
      row.innerHTML = '<td colspan="6" class="py-4 text-center text-gray-400 font-semibold">No teachers registered yet. Click "+ Add New Teacher".</td>';
      tbody.appendChild(row);
    }
    storedTeachers.forEach(t => {
      const teacherId = String(t.id || t.employee_id || '').trim();
      const teacherName = String(t.fullname || t.name || '').trim();
      let savedProfile = null;
      try { savedProfile = JSON.parse(localStorage.getItem(`les_teacher_profile_${teacherId}`) || 'null'); } catch (_) {}
      const payrollProfile = typeof resolveTeacherPayrollProfile === 'function' ? resolveTeacherPayrollProfile(t, teacherName) : null;
      const { position, salaryGrade } = resolveEffectiveRankAndGrade(t, savedProfile, payrollProfile);
      const stationText = formatDirectoryStationText({ ...t, ...(savedProfile || {}) });
      const row = document.createElement('tr');
      row.className = 'hover:bg-gray-50 border-b border-gray-100 text-xs';
      row.innerHTML = '<td class="py-3.5 font-bold"></td><td class="font-semibold text-slate-900"></td><td></td><td></td><td><span class="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-bold text-[10px]"></span></td><td class="text-right"></td>';
      const cells = row.querySelectorAll('td');
      cells[0].textContent = teacherId; cells[1].textContent = teacherName;
      cells[2].textContent = salaryGrade || position; cells[3].textContent = stationText;
      cells[4].querySelector('span').textContent = String(t.status || 'ACTIVE').toUpperCase();
      const manageBtn = document.createElement('button');
      manageBtn.type = 'button'; manageBtn.className = 'text-brand-orange font-bold hover:underline mr-3'; manageBtn.textContent = 'Manage Profile';
      manageBtn.addEventListener('click', () => openAdminManageProfileModal(teacherId, teacherName, position));
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button'; deleteBtn.className = 'text-red-600 font-bold hover:underline'; deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', () => deleteTeacher(teacherId));
      cells[5].append(manageBtn, deleteBtn);
      tbody.appendChild(row);
    });
  }
  syncTeacherDirectoryViewportVisibility();
}
window.addEventListener('resize', syncTeacherDirectoryViewportVisibility);
document.addEventListener('DOMContentLoaded', syncTeacherDirectoryViewportVisibility);

function deleteTeacher(teacherId) {
  if (!confirm('Are you sure you want to delete this teacher account?')) return;

  let currentList = [];
  try {
    const storedList = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    currentList = Array.isArray(storedList) ? storedList : [];
  } catch (error) {
    currentList = [];
  }
  const filtered = currentList.filter(
    t => String(t.id || t.employee_id || '') !== String(teacherId)
  );
  localStorage.removeItem(`les_teacher_profile_${teacherId}`);
  syncTeachersStorage(filtered);
  renderAdminTeacherTable();
}

// --- Admin Manage Profile Modal ---
function toggleHomeroomSectionInput() {
  const assignmentType = String(
    document.getElementById('adProfAssignmentType')?.value || ''
  ).trim();
  const wrapper = document.getElementById('adProfGradeSectionWrapper');
  const gradeSectionInput = document.getElementById('adProfGradeSection');

  if (!wrapper || !gradeSectionInput) return;

  const isFloating = assignmentType.toLowerCase() === 'floating';
  if (isFloating) {
    gradeSectionInput.required = false;
    gradeSectionInput.disabled = true;
    gradeSectionInput.value = '';
    gradeSectionInput.placeholder = 'Floating';
    wrapper.classList.remove('hidden');
  } else {
    gradeSectionInput.disabled = false;
    gradeSectionInput.required = assignmentType.toLowerCase() === 'homeroom';
    gradeSectionInput.placeholder = 'e.g., Grade 5 - Pamulinawen';
    wrapper.classList.remove('hidden');
  }
}

function openAdminManageProfileModal(teacherId, teacherName, currentPosition) {
  const modal = document.getElementById('adminManageProfileModal');
  if (!modal) return;

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val ?? '';
  };
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.innerText = val ?? '';
  };

  setVal('adProfTeacherId', teacherId);
  setText('adProfName', teacherName);
  setText('adProfPos', currentPosition);

  let profile = {
    employeeId: teacherId,
    assignmentType: 'Homeroom',
    gradeSection: '',
    salaryGrade: 'SG-11 / Step 1 (Teacher I)',
    appointment: 'Permanent',
    accessStatus: 'Active / Enabled'
  };

  try {
    const savedData = localStorage.getItem(`les_teacher_profile_${teacherId}`);
    if (savedData) {
      profile = { ...profile, ...JSON.parse(savedData) };
    }
  } catch (err) {}

  setVal('adProfEmpId', profile.employeeId || teacherId);
  setVal('adProfAssignmentType', profile.assignmentType || 'Homeroom');
  setVal('adProfGradeSection', profile.gradeSection || '');
  setVal('adProfSalaryGrade', profile.salaryGrade || 'SG-11 / Step 1 (Teacher I)');
  setVal('adProfAppointment', profile.appointment || 'Permanent');
  setVal('adProfAccessStatus', profile.accessStatus || 'Active / Enabled');

  if (typeof toggleHomeroomSectionInput === 'function') {
    toggleHomeroomSectionInput();
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
  modal.style.display = 'flex';
}

function closeAdminManageProfileModal() {
  const modal = document.getElementById('adminManageProfileModal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  modal.style.display = '';
}

function formatPositionFromGrade(gradeStr, fallbackPosition = 'Teacher I') {
  const raw = String(gradeStr || '').trim();
  const paren = raw.match(/\(([^)]+)\)/);
  const rank = paren && paren[1] ? paren[1].trim() : fallbackPosition;
  const sgMatch = raw.match(/SG-\d+/i);
  const sg = sgMatch ? sgMatch[0].toUpperCase() : '';
  return sg ? `${rank} (${sg})` : rank;
}

function handleSaveAdminProfileUpdate(event) {
  event.preventDefault();

  const teacherId = String(document.getElementById('adProfTeacherId')?.value || '').trim();
  if (!teacherId) {
    alert('Error: Teacher ID missing.');
    return;
  }

  const assignmentType = String(
    document.getElementById('adProfAssignmentType')?.value || 'Homeroom'
  ).trim();
  const isFloating = assignmentType.toLowerCase() === 'floating';
  const gradeSection = isFloating
    ? ''
    : String(document.getElementById('adProfGradeSection')?.value || '').trim();

  const assignmentLabel = resolveAssignmentDisplay({ assignmentType, gradeSection });
  const selectedSalaryGrade = String(
    document.getElementById('adProfSalaryGrade')?.value || ''
  ).trim();
  const newEmployeeId = String(
    document.getElementById('adProfEmpId')?.value || teacherId
  ).trim();

  let storedTeachers = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    storedTeachers = Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    storedTeachers = [];
  }

  const teacherIndex = storedTeachers.findIndex(teacher =>
    [teacher.id, teacher.employee_id, teacher.depedId]
      .map(v => String(v || '').trim())
      .some(id => id && (id === teacherId || id === newEmployeeId))
  );

  const existingTeacher = teacherIndex !== -1 ? storedTeachers[teacherIndex] : {};
  const nextPosition = formatPositionFromGrade(
    selectedSalaryGrade,
    existingTeacher.position || document.getElementById('adProfPos')?.innerText || 'Teacher I'
  );

  let existingProfile = {};
  try {
    existingProfile =
      JSON.parse(localStorage.getItem(`les_teacher_profile_${teacherId}`) || '{}') || {};
  } catch (_) {
    existingProfile = {};
  }

  const updatedProfile = {
    ...existingProfile,
    teacherId,
    employeeId: newEmployeeId,
    assignmentType,
    gradeSection,
    station: assignmentLabel,
    position: nextPosition,
    salaryGrade: selectedSalaryGrade || existingTeacher.salaryGrade || 'SG-11 / Step 1 (Teacher I)',
    appointment: document.getElementById('adProfAppointment')?.value || 'Permanent',
    accessStatus: document.getElementById('adProfAccessStatus')?.value || 'Active / Enabled'
  };

  try {
    localStorage.setItem(`les_teacher_profile_${teacherId}`, JSON.stringify(updatedProfile));
    if (newEmployeeId && newEmployeeId !== teacherId) {
      localStorage.setItem(`les_teacher_profile_${newEmployeeId}`, JSON.stringify(updatedProfile));
    }

    if (teacherIndex !== -1) {
      storedTeachers[teacherIndex] = {
        ...existingTeacher,
        employee_id: newEmployeeId || existingTeacher.employee_id || teacherId,
        assignmentType: updatedProfile.assignmentType,
        gradeSection: updatedProfile.gradeSection,
        position: nextPosition,
        salaryGrade: updatedProfile.salaryGrade,
        appointment: updatedProfile.appointment,
        accessStatus: updatedProfile.accessStatus,
        station: assignmentLabel
      };
      if (typeof syncTeachersStorage === 'function') {
        syncTeachersStorage(storedTeachers);
      } else {
        localStorage.setItem('les_teachers', JSON.stringify(storedTeachers));
      }
      if (typeof teachers !== 'undefined') teachers = storedTeachers;
    }

    // I-sync ang les_teacher_salary_profile para agad mabago sa Payroll
    if (typeof saveTeacherPayrollProfile === 'function') {
      const existingPayrollProf =
        typeof resolveTeacherPayrollProfile === 'function'
          ? resolveTeacherPayrollProfile(
              teacherId,
              existingTeacher.fullname || existingTeacher.name || ''
            ) || {}
          : {};
      const sgMatch = updatedProfile.salaryGrade.match(/SG-\d+(?:\s*\/\s*Step\s*\d+)?/i);
      const cleanPaygrade = sgMatch ? sgMatch[0].trim() : updatedProfile.salaryGrade;

      saveTeacherPayrollProfile(teacherId, {
        ...existingPayrollProf,
        teacherId,
        teacherName:
          existingTeacher.fullname || existingTeacher.name || existingPayrollProf.teacherName || '',
        position: nextPosition,
        salaryGrade: updatedProfile.salaryGrade,
        paygrade: cleanPaygrade
      });
    }

    // I-sync ang les_current_user lamang kung ang na-edit ay ang kasalukuyang naka-login
    try {
      const activeSession = JSON.parse(localStorage.getItem('les_current_user') || 'null');
      if (activeSession && typeof activeSession === 'object') {
        const activeIds = [
          activeSession.id,
          activeSession.employee_id,
          activeSession.employeeId,
          activeSession.depedId
        ]
          .map(v => String(v || '').trim())
          .filter(Boolean);

        if (activeIds.includes(teacherId) || (newEmployeeId && activeIds.includes(newEmployeeId))) {
          const nextUser = {
            ...activeSession,
            assignmentType: updatedProfile.assignmentType,
            gradeSection: updatedProfile.gradeSection,
            station: assignmentLabel,
            position: nextPosition,
            salaryGrade: updatedProfile.salaryGrade
          };
          localStorage.setItem('les_current_user', JSON.stringify(nextUser));
          if (typeof currentUser !== 'undefined') currentUser = nextUser;
          window.currentUser = nextUser;
        }
      }
    } catch (e) {}
  } catch (error) {
    alert('The personnel profile could not be saved. Browser storage may be full.');
    return;
  }

  closeAdminManageProfileModal();

  renderAdminTeacherTable();
  if (typeof renderAdminPayrollTable === 'function') {
    renderAdminPayrollTable();
  }
  if (typeof renderTeacherPayroll === 'function') {
    renderTeacherPayroll();
  }
  if (typeof renderTeacherDashboardHeader === 'function') {
    renderTeacherDashboardHeader();
  }
  if (typeof renderTeacherPortalProfile === 'function') {
    renderTeacherPortalProfile(teacherId);
  }
  if (typeof renderTeacherProfileView === 'function') {
    renderTeacherProfileView();
  }

  alert('Personnel profile updated and synced!');
}

// ==================== PROFILE AND IDS CARD RENDERER & EDIT PROFILE BINDING ====================
function setFirstMatchingText(root, selectors, value) {
  if (!root) return false;
  for (const sel of selectors) {
    const el = root.querySelector(sel);
    if (el) {
      el.textContent = value;
      return true;
    }
  }
  return false;
}

function setLabelValueText(root, labelRegex, value) {
  if (!root) return false;
  const candidates = Array.from(root.querySelectorAll('div, p, span, td, dt, dd, h3, h4'));
  for (const el of candidates) {
    if (el.children.length > 0) continue;
    const text = String(el.textContent || '').trim();
    if (!labelRegex.test(text)) continue;

    // Karaniwang ang value ay nasa next sibling o parent > div:last-child
    if (el.nextElementSibling && el.nextElementSibling.children.length === 0) {
      el.nextElementSibling.textContent = value;
      return true;
    }
    if (el.parentElement) {
      const leafChildren = Array.from(el.parentElement.querySelectorAll('p, span, div')).filter(
        c => c !== el && c.children.length === 0
      );
      if (leafChildren.length > 0) {
        leafChildren[leafChildren.length - 1].textContent = value;
        return true;
      }
    }
  }
  return false;
}


// ==================== 3. ATTENDANCE (DTR), WEB CLOCK & TIME CORRECTION REQUESTS ====================

let tempDtrForm48Attachment = null;

function getTeacherDtrStorageKey() {
  const identity =
    typeof getActiveTeacherIdentity === 'function'
      ? getActiveTeacherIdentity()
      : null;

  let fallbackUser = null;
  if (!identity) {
    try {
      fallbackUser =
        (typeof currentUser !== 'undefined' && currentUser) ||
        JSON.parse(localStorage.getItem('les_current_user') || 'null');
    } catch (_) {
      fallbackUser = null;
    }
  }

  const rawId =
    identity?.id ||
    fallbackUser?.id ||
    fallbackUser?.teacherId ||
    fallbackUser?.employeeId ||
    fallbackUser?.employee_id ||
    fallbackUser?.depedId ||
    window.currentLoggedTeacherId ||
    'default';

  const cleanId = String(rawId || 'default').trim();
  return `les_teacher_dtr_form48_${cleanId}`;
}

function syncAdminDtrIfAvailable() {
  if (typeof renderAdminAttendanceDtrTable === 'function') {
    try {
      renderAdminAttendanceDtrTable();
    } catch (_) {}
  }
}

function syncAttendanceAdjustmentFieldLabel() {
  const summarySelect = document.getElementById('adminCreditSummarySelect');
  const labelEl = document.getElementById('adminCreditValueLabel');
  const inputEl = document.getElementById('adminCreditValueInput');
  if (!summarySelect || !labelEl || !inputEl) return;

  const selected = String(summarySelect.value || 'Days Present').trim();
  labelEl.textContent = selected;

  if (selected === 'Days Present') {
    inputEl.placeholder = 'E.g., 22 or 20 / 22 Days';
  } else if (selected === 'Accumulated Late') {
    inputEl.placeholder = 'E.g., 15 or 15 Mins';
  } else if (selected === 'Leaves / OB Duty') {
    inputEl.placeholder = 'E.g., 2 or 2 Days';
  } else if (selected === 'Absences') {
    inputEl.placeholder = 'E.g., 0 or 1 Day';
  } else {
    inputEl.placeholder = 'Enter attendance summary value';
  }
}

function handleAdminAttendanceCreditSubmit(event) {
  event.preventDefault();

  const teacherSelect = document.getElementById('adminCreditTeacherSelect');
  const summarySelect = document.getElementById('adminCreditSummarySelect');
  const valueInput = document.getElementById('adminCreditValueInput');

  const teacherId = String(teacherSelect?.value || '').trim();
  const selectedOpt = teacherSelect?.options?.[teacherSelect.selectedIndex];
  const teacherName = String(selectedOpt?.dataset?.teacherName || teacherId || '').trim();
  const summaryField = String(summarySelect?.value || 'Days Present').trim();
  const rawValue = String(valueInput?.value || '').trim();

  if (!teacherId || !rawValue) {
    alert('Please select a teacher and enter an attendance summary value.');
    return;
  }

  let adjustments = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_attendance_credit_adjustments') || '[]');
    if (Array.isArray(parsed)) adjustments = parsed;
  } catch (_) {
    adjustments = [];
  }

  const now = new Date();
  adjustments.unshift({
    id: `att_adj_${Date.now()}`,
    teacherId,
    teacherName,
    summaryField,
    value: rawValue,
    period: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
    updatedAt: now.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    })
  });

  localStorage.setItem('les_attendance_credit_adjustments', JSON.stringify(adjustments));

  if (valueInput) valueInput.value = '';
  syncAttendanceAdjustmentFieldLabel();
  renderAdminAttendanceCreditHistory();

  if (typeof renderTeacherAttendanceView === 'function') {
    renderTeacherAttendanceView();
  }

  alert(`Attendance summary (${summaryField}) updated for ${teacherName}!`);
}

function deleteAdminAttendanceCredit(adjId) {
  if (!adjId) return;
  if (!confirm('Remove this attendance adjustment record?')) return;

  let adjustments = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_attendance_credit_adjustments') || '[]');
    if (Array.isArray(parsed)) adjustments = parsed;
  } catch (_) {
    adjustments = [];
  }

  const next = adjustments.filter(item => item.id !== adjId);
  localStorage.setItem('les_attendance_credit_adjustments', JSON.stringify(next));
  renderAdminAttendanceCreditHistory();

  if (typeof renderTeacherAttendanceView === 'function') {
    renderTeacherAttendanceView();
  }
}

function renderAdminAttendanceCreditHistory() {
  const container = document.getElementById('admin-attendance-credit-history');
  if (!container) return;

  let adjustments = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_attendance_credit_adjustments') || '[]');
    if (Array.isArray(parsed)) adjustments = parsed;
  } catch (_) {
    adjustments = [];
  }

  if (adjustments.length === 0) {
    container.innerHTML =
      '<p class="text-xs text-gray-400 italic">No attendance summary adjustments recorded yet.</p>';
    return;
  }

  const escapeFn =
    typeof safeEscapeHtml === 'function'
      ? safeEscapeHtml
      : str =>
          String(str ?? '').replace(
            /[&<>"']/g,
            m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])
          );

  container.innerHTML = adjustments
    .slice(0, 6)
    .map(
      item => `
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs">
        <div>
          <p class="font-extrabold text-slate-900">
            ${escapeFn(item.teacherName)} • <span class="text-brand-orange">${escapeFn(item.summaryField)}</span>
          </p>
          <p class="text-[11px] text-gray-500">
            Value: <span class="font-bold text-slate-800">${escapeFn(item.value)}</span> • Period: ${escapeFn(item.period || '—')} • ${escapeFn(item.updatedAt || '—')}
          </p>
        </div>
        <button
          type="button"
          onclick="deleteAdminAttendanceCredit('${escapeFn(item.id)}')"
          class="text-rose-600 font-bold hover:underline text-left sm:text-right cursor-pointer"
        >
          Remove
        </button>
      </div>
    `
    )
    .join('');
}

function handleDtrForm48FileSelected(input) {
  const label = document.getElementById('dtrSelectedFileLabel');
  const file = input?.files?.[0];
  tempDtrForm48Attachment = null;

  if (!file) {
    if (label) label.textContent = 'No file selected (Max 5MB recommended)';
    return;
  }

  const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
  if (!allowedTypes.includes(file.type)) {
    alert('Please upload a PDF, JPG, or PNG file for CS Form No. 48.');
    input.value = '';
    if (label) label.textContent = 'No file selected (Max 5MB recommended)';
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    alert('File exceeds the 5MB limit.');
    input.value = '';
    if (label) label.textContent = 'No file selected (Max 5MB recommended)';
    return;
  }

  if (label) label.textContent = `Selected: ${file.name}`;

  const reader = new FileReader();
  reader.onload = event => {
    tempDtrForm48Attachment = {
      name: file.name,
      type: file.type,
      dataUrl: event.target.result
    };
  };
  reader.readAsDataURL(file);
}

function handleSaveTeacherDtrForm48(event) {
  event.preventDefault();

  const periodInput = document.getElementById('dtrMonthPeriodInput');
  const fileInput = document.getElementById('dtrForm48FileInput');
  const period = String(periodInput?.value || '').trim();

  if (!period) {
    alert('Please select a DTR / payroll month.');
    return;
  }

  if (!tempDtrForm48Attachment) {
    alert('Please attach your CS Form No. 48 file first.');
    return;
  }

  const storageKey = getTeacherDtrStorageKey();
  let records = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
    records = Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    records = [];
  }

  const identity =
    typeof getActiveTeacherIdentity === 'function'
      ? getActiveTeacherIdentity()
      : null;

  let fallbackUser = null;
  if (!identity) {
    try {
      fallbackUser =
        (typeof currentUser !== 'undefined' && currentUser) ||
        JSON.parse(localStorage.getItem('les_current_user') || 'null');
    } catch (_) {
      fallbackUser = null;
    }
  }

  const resolvedId = String(
    identity?.id ||
      fallbackUser?.id ||
      fallbackUser?.teacherId ||
      fallbackUser?.employeeId ||
      fallbackUser?.employee_id ||
      window.currentLoggedTeacherId ||
      ''
  ).trim();

  const resolvedName = String(
    identity?.name ||
      fallbackUser?.fullname ||
      fallbackUser?.fullName ||
      fallbackUser?.name ||
      'Teacher User'
  ).trim();

  const newEntry = {
    id: `dtr48_${Date.now()}`,
    teacherId: resolvedId,
    teacherName: resolvedName,
    period,
    fileName: tempDtrForm48Attachment.name,
    fileType: tempDtrForm48Attachment.type,
    fileData: tempDtrForm48Attachment.dataUrl,
    status: 'Submitted for Review',
    submittedAt: new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    })
  };

  records.unshift(newEntry);
  localStorage.setItem(storageKey, JSON.stringify(records));

  tempDtrForm48Attachment = null;
  if (fileInput) fileInput.value = '';
  const label = document.getElementById('dtrSelectedFileLabel');
  if (label) label.textContent = 'No file selected (Max 5MB recommended)';

  renderTeacherDtrSubmissions();
  syncAdminDtrIfAvailable();
  alert('CS Form No. 48 submitted successfully!');
}

function previewTeacherDtrForm48(recordId) {
  const storageKey = getTeacherDtrStorageKey();
  let records = [];
  try {
    records = JSON.parse(localStorage.getItem(storageKey) || '[]') || [];
  } catch (_) {
    records = [];
  }

  const item = records.find(r => r.id === recordId);
  if (!item || !item.fileData) {
    alert('No preview available for this Form 48 file.');
    return;
  }

  const win = window.open('', '_blank');
  if (!win) {
    alert('Please allow pop-ups to preview CS Form No. 48.');
    return;
  }

  if (item.fileType === 'application/pdf') {
    win.document.write(
      `<iframe src="${item.fileData}" style="width:100%;height:100vh;border:none;"></iframe>`
    );
  } else {
    win.document.write(
      `<body style="margin:0;background:#111;display:flex;justify-content:center;align-items:center;min-height:100vh;"><img src="${item.fileData}" style="max-width:100%;max-height:100vh;" /></body>`
    );
  }
}

function deleteTeacherDtrForm48(recordId) {
  if (!confirm('Remove this CS Form No. 48 submission?')) return;

  const storageKey = getTeacherDtrStorageKey();
  let records = [];
  try {
    records = JSON.parse(localStorage.getItem(storageKey) || '[]') || [];
  } catch (_) {
    records = [];
  }

  const nextRecords = records.filter(r => r.id !== recordId);
  localStorage.setItem(storageKey, JSON.stringify(nextRecords));
  renderTeacherDtrSubmissions();
  syncAdminDtrIfAvailable();
}

function renderTeacherDtrSubmissions() {
  const listEl = document.getElementById('teacher-dtr-submissions-list');
  const badgeEl = document.getElementById('teacherDtrStatusBadge');
  const countEl = document.getElementById('dtrSubmissionCountText');
  if (!listEl) return;

  const storageKey = getTeacherDtrStorageKey();
  let records = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
    records = Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    records = [];
  }

  if (countEl) {
    countEl.textContent = `${records.length} record(s)`;
  }

  if (badgeEl) {
    if (records.length > 0) {
      badgeEl.textContent = `${records.length} Submitted`;
      badgeEl.className =
        'px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-extrabold w-fit';
    } else {
      badgeEl.textContent = 'Pending / Not Uploaded';
      badgeEl.className =
        'px-3 py-1 rounded-full bg-orange-50 text-brand-orange border border-orange-200 text-xs font-extrabold w-fit';
    }
  }

  if (records.length === 0) {
    listEl.innerHTML = `
      <div class="p-4 rounded-xl border border-dashed border-gray-200 text-center text-xs text-gray-400 italic">
        No CS Form No. 48 uploaded yet. Select a period and attach your signed Form 48 above.
      </div>
    `;
    return;
  }

  const escapeFn =
    typeof safeEscapeHtml === 'function'
      ? safeEscapeHtml
      : str =>
          String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');

  listEl.innerHTML = records
    .map(
      rec => `
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 rounded-xl border border-gray-200 bg-gray-50/70">
        <div>
          <p class="text-xs font-extrabold text-slate-900">
            Period: ${escapeFn(rec.period)} • <span class="text-brand-orange">${escapeFn(rec.fileName)}</span>
          </p>
          <p class="text-[11px] text-gray-500 mt-0.5">
            Submitted: ${escapeFn(rec.submittedAt)} • Status: <span class="font-bold text-emerald-600" style="color: #059669;">${escapeFn(rec.status)}</span>
          </p>
        </div>
        <div class="flex items-center gap-3 text-xs font-bold">
          <button
            type="button"
            onclick="previewTeacherDtrForm48('${escapeFn(rec.id)}')"
            class="text-blue-600 hover:underline cursor-pointer"
          >
            Preview
          </button>
          <button
            type="button"
            onclick="deleteTeacherDtrForm48('${escapeFn(rec.id)}')"
            class="text-red-600 hover:underline cursor-pointer"
          >
            Remove
          </button>
        </div>
      </div>
    `
    )
    .join('');
}

function formatAttendanceMetricText(fieldType, rawValue) {
  const val = String(rawValue ?? '').trim();
  if (!val) return null;

  if (fieldType === 'Days Present') {
    return /day/i.test(val) ? val : `${val} / 22 Days`;
  }
  if (fieldType === 'Accumulated Late') {
    return /min/i.test(val) ? val : `${val} Mins`;
  }
  if (fieldType === 'Leaves / OB Duty' || fieldType === 'Absences') {
    return /day/i.test(val) ? val : `${val} Day${Number(val) === 1 ? '' : 's'}`;
  }
  return val;
}

function renderTeacherAttendanceView() {
  let user = typeof currentUser !== 'undefined' ? currentUser : null;
  if (!user) {
    try {
      user = JSON.parse(localStorage.getItem('les_current_user') || '{}');
    } catch (error) {
      user = {};
    }
  }

  const now = new Date();
  const activeMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const monthLabel = document.getElementById('dtr-summary-month');
  const teacherLabel = document.getElementById('dtr-summary-teacher');
  if (monthLabel) {
    monthLabel.textContent = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }
  if (teacherLabel) {
    teacherLabel.textContent = user?.name || user?.fullName || user?.fullname || 'Teacher User';
  }

  const periodInput = document.getElementById('dtrMonthPeriodInput');
  if (periodInput && !periodInput.value) {
    periodInput.value = activeMonthStr;
  }

  const identity =
    typeof getActiveTeacherIdentity === 'function'
      ? getActiveTeacherIdentity()
      : { id: '', name: '' };

  const teacherId = String(
    identity.id || user?.id || user?.teacherId || user?.employeeId || ''
  )
    .trim()
    .toLowerCase();
  const teacherName = String(
    identity.name || user?.fullname || user?.fullName || user?.name || ''
  )
    .trim()
    .toLowerCase();

  // Default values (walang automatic 20 absences)
  let daysPresentText = '0 / 22 Days';
  let lateText = '0 Mins';
  let leavesObText = '0 Days';
  let absencesText = '0 Days';

  let adjustments = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_attendance_credit_adjustments') || '[]');
    if (Array.isArray(parsed)) adjustments = parsed;
  } catch (_) {
    adjustments = [];
  }

  const teacherAdjustments = adjustments.filter(item => {
    if (!item || typeof item !== 'object') return false;
    const itemTid = String(item.teacherId || '').trim().toLowerCase();
    const itemName = String(item.teacherName || '').trim().toLowerCase();
    return (teacherId && itemTid === teacherId) || (teacherName && itemName === teacherName);
  });

  // Kunin ang pinakabagong adjustment bawat Attendance Summary field
  const latestByField = new Map();
  teacherAdjustments.forEach(item => {
    const field = String(item.summaryField || '').trim();
    if (field && !latestByField.has(field)) {
      latestByField.set(field, item.value);
    }
  });

  if (latestByField.has('Days Present')) {
    daysPresentText =
      formatAttendanceMetricText('Days Present', latestByField.get('Days Present')) || daysPresentText;
  }
  if (latestByField.has('Accumulated Late')) {
    lateText =
      formatAttendanceMetricText('Accumulated Late', latestByField.get('Accumulated Late')) || lateText;
  }
  if (latestByField.has('Leaves / OB Duty')) {
    leavesObText =
      formatAttendanceMetricText('Leaves / OB Duty', latestByField.get('Leaves / OB Duty')) ||
      leavesObText;
  }
  if (latestByField.has('Absences')) {
    absencesText =
      formatAttendanceMetricText('Absences', latestByField.get('Absences')) || absencesText;
  }

  const mPresent = document.getElementById('metric-days-present');
  const mLate = document.getElementById('metric-late-mins');
  const mLeaves = document.getElementById('metric-leaves');
  const mAbsences = document.getElementById('metric-absences');

  if (mPresent) mPresent.textContent = daysPresentText;
  if (mLate) mLate.textContent = lateText;
  if (mLeaves) mLeaves.textContent = leavesObText;
  if (mAbsences) mAbsences.textContent = absencesText;

  renderTeacherDtrSubmissions();
  renderCorrectionRequests();
}

function exportCSForm48() {
  const storageKey = typeof getTeacherDtrStorageKey === 'function' ? getTeacherDtrStorageKey() : null;
  if (storageKey) {
    try {
      const records = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (Array.isArray(records) && records.length > 0 && typeof previewTeacherDtrForm48 === 'function') {
        previewTeacherDtrForm48(records[0].id);
        return;
      }
    } catch (_) {}
  }
  window.print();
}

// --- Correction Requests ---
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
  const user = (typeof currentUser !== 'undefined' && currentUser) || (() => {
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
  try {
    requests = JSON.parse(localStorage.getItem('les_corrections') || '[]');
  } catch (error) {
    requests = [];
  }
  if (!Array.isArray(requests)) requests = [];

  container.replaceChildren();

  const user =
    (typeof currentUser !== 'undefined' && currentUser) ||
    (() => {
      try {
        return JSON.parse(localStorage.getItem('les_current_user') || '{}');
      } catch (error) {
        return {};
      }
    })();

  const teacherId = user.id || window.currentLoggedTeacherId;
  const visibleRequests = requests.filter(
    request => !request.teacherId || request.teacherId === teacherId
  );

  if (visibleRequests.length === 0) {
    container.innerHTML =
      '<p class="text-xs text-gray-400 italic text-center py-2">No time Correction Requests</p>';
    return;
  }

  visibleRequests.forEach(request => {
    const card = document.createElement('div');
    card.className =
      'p-4 bg-gray-50 rounded-xl border border-gray-200 text-xs font-semibold flex justify-between items-start';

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
    const statusClass =
      statusValue === 'APPROVED'
        ? 'text-emerald-600'
        : statusValue === 'REJECTED'
          ? 'text-red-600'
          : 'text-amber-600';
    status.className = `font-black ${statusClass} uppercase text-[11px]`;
    status.textContent = statusValue;

    details.append(heading, reason);
    card.append(details, status);
    container.appendChild(card);
  });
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

// ==================== ADMIN: ATTENDANCE & DTR (CS FORM NO. 48) ====================

let tempAdminDtrAttachment = null;

function switchAdminSection(sectionKey) {
  const sections = document.querySelectorAll('.admin-content-section, [data-admin-section]');
  sections.forEach(sec => {
    const matches =
      sec.dataset.adminSection === sectionKey || sec.id === `admin-section-${sectionKey}`;
    sec.classList.toggle('hidden', !matches);
  });

  document.querySelectorAll('.admin-nav-btn, [data-admin-nav]').forEach(btn => {
    const isActive = btn.dataset.adminNav === sectionKey;
    btn.classList.toggle('bg-orange-50', isActive);
    btn.classList.toggle('text-brand-orange', isActive);
    btn.classList.toggle('text-slate-600', !isActive);
  });

  if (sectionKey === 'attendance-dtr') {
    renderAdminAttendanceDtrSection();
  }
}

function extractTeacherIdAndName(rawTeacher, fallbackIndex = 0) {
  const t = rawTeacher && typeof rawTeacher === 'object' ? rawTeacher : {};
  const id = String(
    t.id ||
      t.teacherId ||
      t.teacher_id ||
      t.employee_id ||
      t.employeeId ||
      t.depedId ||
      t.deped_id ||
      t.uid ||
      ''
  ).trim();

  const name = String(
    t.fullname ||
      t.fullName ||
      t.name ||
      t.teacherName ||
      t.teacher_name ||
      ''
  ).trim();

  const position = String(
    t.position || t.rank || t.designation || t.salaryGrade || 'Faculty'
  ).trim();

  return {
    id: id || (name ? name.toLowerCase().replace(/\s+/g, '_') : `teacher_${fallbackIndex}`),
    name: name || id || `Faculty Member ${fallbackIndex + 1}`,
    position
  };
}

function getAllRegisteredTeachersForDtr() {
  const merged = new Map();

  const addTeacherEntry = (entry, idx = 0) => {
    const info = extractTeacherIdAndName(entry, idx);
    if (!info.id && !info.name) return;
    const key = info.id.toLowerCase();
    const existing = merged.get(key) || {};
    merged.set(key, {
      id: info.id || existing.id,
      name: info.name || existing.name,
      position: info.position || existing.position || 'Faculty'
    });
  };

  try {
    const rawStored = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    if (Array.isArray(rawStored)) {
      rawStored.forEach((t, i) => addTeacherEntry(t, i));
    } else if (rawStored && typeof rawStored === 'object') {
      Object.values(rawStored).forEach((t, i) => addTeacherEntry(t, i));
    }
  } catch (_) {}

  if (typeof teachers !== 'undefined' && Array.isArray(teachers)) {
    teachers.forEach((t, i) => addTeacherEntry(t, i));
  }

  // Isama rin ang mga teacher na may naka-save nang Form 48 submissions
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith('les_teacher_dtr_form48_')) continue;
    const keySuffixId = key.replace('les_teacher_dtr_form48_', '').trim();

    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(parsed) && parsed.length > 0) {
        parsed.forEach((rec, idx) => {
          addTeacherEntry(
            {
              id: rec?.teacherId || keySuffixId,
              name: rec?.teacherName || keySuffixId,
              position: rec?.position || 'Faculty'
            },
            idx
          );
        });
      } else if (keySuffixId && keySuffixId !== 'default') {
        addTeacherEntry({ id: keySuffixId, name: keySuffixId }, i);
      }
    } catch (_) {}
  }

  return Array.from(merged.values());
}

function getAllTeacherDtrForm48Submissions() {
  const collected = [];
  const teachersList = getAllRegisteredTeachersForDtr();
  const byIdMap = new Map();
  const byNameMap = new Map();

  teachersList.forEach(t => {
    if (t.id) byIdMap.set(String(t.id).toLowerCase(), t);
    if (t.name) byNameMap.set(String(t.name).toLowerCase(), t);
  });

  const seenKeys = new Set();

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith('les_teacher_dtr_form48_')) continue;

    seenKeys.add(key);
    const keyTeacherId = key.replace('les_teacher_dtr_form48_', '').trim();

    let records = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(parsed)) records = parsed;
    } catch (_) {
      records = [];
    }

    records.forEach(rec => {
      if (!rec || typeof rec !== 'object') return;
      const rawId = String(rec.teacherId || keyTeacherId || '').trim();
      const rawName = String(rec.teacherName || '').trim();

      const matchedMeta =
        byIdMap.get(rawId.toLowerCase()) ||
        byNameMap.get(rawName.toLowerCase()) ||
        byNameMap.get(keyTeacherId.toLowerCase()) ||
        {};

      const finalName =
        rawName && rawName !== 'Teacher User'
          ? rawName
          : matchedMeta.name || rawName || 'Faculty Member';
      const finalId = rawId || matchedMeta.id || keyTeacherId || 'N/A';
      const finalPos = String(rec.position || matchedMeta.position || 'Faculty').trim();

      collected.push({
        ...rec,
        storageKey: key,
        teacherId: finalId,
        teacherName: finalName,
        position: finalPos
      });
    });
  }

  if (!seenKeys.size) {
    try {
      const fallbackList = JSON.parse(localStorage.getItem('les_dtr_form48_submissions') || '[]');
      if (Array.isArray(fallbackList)) {
        fallbackList.forEach(rec => {
          if (!rec || typeof rec !== 'object') return;
          const resolvedId = String(rec.teacherId || 'default').trim();
          collected.push({
            ...rec,
            storageKey: `les_teacher_dtr_form48_${resolvedId}`,
            teacherId: resolvedId,
            teacherName: String(rec.teacherName || 'Faculty Member').trim(),
            position: String(rec.position || 'Faculty').trim()
          });
        });
      }
    } catch (_) {}
  }

  return collected;
}

function populateAdminDtrTeacherSelect() {
  const selectEl = document.getElementById('adminDtrTeacherSelect');
  if (!selectEl) return;

  const previousVal = selectEl.value;
  const teachersList = getAllRegisteredTeachersForDtr();

  const escapeFn =
    typeof safeEscapeHtml === 'function'
      ? safeEscapeHtml
      : str =>
          String(str ?? '').replace(
            /[&<>"']/g,
            m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])
          );

  const optionsHtml = ['<option value="">-- Choose Faculty Member --</option>'];
  teachersList.forEach(t => {
    optionsHtml.push(
      `<option value="${escapeFn(t.id)}" data-teacher-name="${escapeFn(t.name)}">${escapeFn(t.name)}${
        t.id ? ` (${escapeFn(t.id)})` : ''
      }${t.position ? ` • ${escapeFn(t.position)}` : ''}</option>`
    );
  });

  selectEl.innerHTML = optionsHtml.join('');
  if (previousVal && selectEl.querySelector(`option[value="${CSS.escape(previousVal)}"]`)) {
    selectEl.value = previousVal;
  }

  const periodInput = document.getElementById('adminDtrPeriodInput');
  if (periodInput && !periodInput.value) {
    const now = new Date();
    periodInput.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
}

function populateAdminCreditTeacherSelect() {
  const selectEl = document.getElementById('adminCreditTeacherSelect');
  if (!selectEl) return;

  const prevVal = selectEl.value;
  const teachersList = getAllRegisteredTeachersForDtr();

  const escapeFn =
    typeof safeEscapeHtml === 'function'
      ? safeEscapeHtml
      : str =>
          String(str ?? '').replace(
            /[&<>"']/g,
            m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])
          );

  const options = ['<option value="">-- Choose Faculty Member --</option>'];
  teachersList.forEach(t => {
    options.push(
      `<option value="${escapeFn(t.id)}" data-teacher-name="${escapeFn(t.name)}">${escapeFn(t.name)}${
        t.id ? ` (${escapeFn(t.id)})` : ''
      }${t.position ? ` • ${escapeFn(t.position)}` : ''}</option>`
    );
  });

  selectEl.innerHTML = options.join('');
  if (prevVal && selectEl.querySelector(`option[value="${CSS.escape(prevVal)}"]`)) {
    selectEl.value = prevVal;
  }
}

function handleAdminDtrFileSelected(input) {
  const label = document.getElementById('adminDtrFileLabel');
  const file = input?.files?.[0];
  tempAdminDtrAttachment = null;

  if (!file) {
    if (label) label.textContent = 'No file selected';
    return;
  }

  const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
  if (!allowedTypes.includes(file.type)) {
    alert('Please select a PDF, JPG, or PNG file for CS Form No. 48.');
    input.value = '';
    if (label) label.textContent = 'No file selected';
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    alert('File exceeds the 5MB limit.');
    input.value = '';
    if (label) label.textContent = 'No file selected';
    return;
  }

  if (label) label.textContent = `Selected: ${file.name}`;

  const reader = new FileReader();
  reader.onload = event => {
    tempAdminDtrAttachment = {
      name: file.name,
      type: file.type,
      dataUrl: event.target.result
    };
  };
  reader.readAsDataURL(file);
}

function handleAdminUploadTeacherDtr(event) {
  event.preventDefault();

  const selectEl = document.getElementById('adminDtrTeacherSelect');
  const periodInput = document.getElementById('adminDtrPeriodInput');
  const fileInput = document.getElementById('adminDtrFileInput');
  const label = document.getElementById('adminDtrFileLabel');

  const teacherId = String(selectEl?.value || '').trim();
  const selectedOption = selectEl?.options?.[selectEl.selectedIndex];
  const teacherName = String(
    selectedOption?.dataset?.teacherName || teacherId || 'Faculty Member'
  ).trim();
  const period = String(periodInput?.value || '').trim();

  if (!teacherId || !period) {
    alert('Please select a teacher and a DTR period.');
    return;
  }

  if (!tempAdminDtrAttachment) {
    alert('Please attach a CS Form No. 48 file first.');
    return;
  }

  const storageKey = `les_teacher_dtr_form48_${teacherId}`;
  let existing = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(parsed)) existing = parsed;
  } catch (_) {
    existing = [];
  }

  const newEntry = {
    id: `dtr48_adm_${Date.now()}`,
    teacherId,
    teacherName,
    period,
    fileName: tempAdminDtrAttachment.name,
    fileType: tempAdminDtrAttachment.type,
    fileData: tempAdminDtrAttachment.dataUrl,
    status: 'Approved by Admin',
    submittedAt: new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    })
  };

  existing.unshift(newEntry);
  localStorage.setItem(storageKey, JSON.stringify(existing));

  tempAdminDtrAttachment = null;
  if (fileInput) fileInput.value = '';
  if (label) label.textContent = 'No file selected';

  renderAdminAttendanceDtrTable();
  if (typeof renderTeacherDtrSubmissions === 'function') {
    renderTeacherDtrSubmissions();
  }
  alert(`CS Form No. 48 uploaded for ${teacherName}!`);
}

function previewAdminDtrForm48(storageKey, recordId) {
  if (!storageKey || !recordId) return;
  let records = [];
  try {
    records = JSON.parse(localStorage.getItem(storageKey) || '[]') || [];
  } catch (_) {
    records = [];
  }
  const item = records.find(r => r.id === recordId);
  if (!item || !item.fileData) {
    alert('No file preview available for this record.');
    return;
  }

  const win = window.open('', '_blank');
  if (!win) {
    alert('Please allow pop-ups to preview CS Form No. 48.');
    return;
  }

  if (item.fileType === 'application/pdf') {
    win.document.write(
      `<iframe src="${item.fileData}" style="width:100%;height:100vh;border:none;"></iframe>`
    );
  } else {
    win.document.write(
      `<body style="margin:0;background:#111;display:flex;justify-content:center;align-items:center;min-height:100vh;"><img src="${item.fileData}" style="max-width:100%;max-height:100vh;" /></body>`
    );
  }
}

function updateAdminDtrStatus(storageKey, recordId, nextStatusLabel) {
  if (!storageKey || !recordId) return;
  let records = [];
  try {
    records = JSON.parse(localStorage.getItem(storageKey) || '[]') || [];
  } catch (_) {
    records = [];
  }

  const updated = records.map(r => (r.id === recordId ? { ...r, status: nextStatusLabel } : r));
  localStorage.setItem(storageKey, JSON.stringify(updated));
  renderAdminAttendanceDtrTable();
  if (typeof renderTeacherDtrSubmissions === 'function') {
    renderTeacherDtrSubmissions();
  }
}

function deleteAdminDtrForm48(storageKey, recordId) {
  if (!storageKey || !recordId) return;
  if (!confirm('Delete this CS Form No. 48 submission?')) return;

  let records = [];
  try {
    records = JSON.parse(localStorage.getItem(storageKey) || '[]') || [];
  } catch (_) {
    records = [];
  }

  const filtered = records.filter(r => r.id !== recordId);
  localStorage.setItem(storageKey, JSON.stringify(filtered));
  renderAdminAttendanceDtrTable();
  if (typeof renderTeacherDtrSubmissions === 'function') {
    renderTeacherDtrSubmissions();
  }
}

function normalizeDtrStatusCategory(statusText) {
  const s = String(statusText || '').toUpperCase();
  if (s.includes('APPROV') || s.includes('VERIF')) return 'APPROVED';
  if (s.includes('REJECT') || s.includes('RETURN')) return 'REJECTED';
  return 'PENDING';
}

function renderAdminAttendanceDtrTable() {
  populateAdminDtrTeacherSelect();
  populateAdminCreditTeacherSelect();
  if (typeof syncAttendanceAdjustmentFieldLabel === 'function') {
    syncAttendanceAdjustmentFieldLabel();
  }
  if (typeof renderAdminAttendanceCreditHistory === 'function') {
    renderAdminAttendanceCreditHistory();
  }

  const tbody = document.getElementById('admin-dtr-submissions-tbody');
  const searchVal = String(document.getElementById('adminDtrSearchInput')?.value || '')
    .trim()
    .toLowerCase();
  const filterVal = String(document.getElementById('adminDtrStatusFilter')?.value || 'ALL').toUpperCase();

  const allRecords = getAllTeacherDtrForm48Submissions();

  let pendingCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;

  allRecords.forEach(rec => {
    const cat = normalizeDtrStatusCategory(rec.status);
    if (cat === 'APPROVED') approvedCount++;
    else if (cat === 'REJECTED') rejectedCount++;
    else pendingCount++;
  });

  const metricTotal = document.getElementById('adminDtrMetricTotal');
  const metricPending = document.getElementById('adminDtrMetricPending');
  const metricApproved = document.getElementById('adminDtrMetricApproved');
  const metricRejected = document.getElementById('adminDtrMetricRejected');
  const summaryPill = document.getElementById('adminDtrSummaryPill');
  const sidebarBadge = document.getElementById('adminDtrPendingBadge');

  if (metricTotal) metricTotal.textContent = String(allRecords.length);
  if (metricPending) metricPending.textContent = String(pendingCount);
  if (metricApproved) metricApproved.textContent = String(approvedCount);
  if (metricRejected) metricRejected.textContent = String(rejectedCount);
  if (summaryPill)
    summaryPill.textContent = `${allRecords.length} Submission${allRecords.length === 1 ? '' : 's'}`;
  if (sidebarBadge) sidebarBadge.textContent = String(pendingCount);

  if (!tbody) return;

  const filtered = allRecords.filter(rec => {
    const cat = normalizeDtrStatusCategory(rec.status);
    const matchesStatus = filterVal === 'ALL' || cat === filterVal;
    const hay = `${rec.teacherName} ${rec.teacherId} ${rec.period} ${rec.fileName}`.toLowerCase();
    const matchesSearch = !searchVal || hay.includes(searchVal);
    return matchesStatus && matchesSearch;
  });

  const escapeFn =
    typeof safeEscapeHtml === 'function'
      ? safeEscapeHtml
      : str =>
          String(str ?? '').replace(
            /[&<>"']/g,
            m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])
          );

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="py-6 px-4 text-center text-gray-400 italic">
          No CS Form No. 48 submissions match your current filter.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered
    .map(rec => {
      const cat = normalizeDtrStatusCategory(rec.status);
      const badgeClass =
        cat === 'APPROVED'
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : cat === 'REJECTED'
            ? 'bg-rose-50 text-rose-700 border-rose-200'
            : 'bg-amber-50 text-amber-700 border-amber-200';

      const safeKey = escapeFn(rec.storageKey);
      const safeId = escapeFn(rec.id);

      return `
        <tr class="hover:bg-orange-50/30 transition">
          <td class="py-3.5 px-4">
            <p class="font-extrabold text-slate-900">${escapeFn(rec.teacherName)}</p>
            <p class="text-[11px] text-gray-500">${escapeFn(rec.teacherId)} • ${escapeFn(rec.position)}</p>
          </td>
          <td class="py-3.5 px-4 font-bold text-slate-800">${escapeFn(rec.period || '—')}</td>
          <td class="py-3.5 px-4">
            <span class="text-brand-orange font-bold">${escapeFn(rec.fileName || 'Form 48')}</span>
          </td>
          <td class="py-3.5 px-4 text-gray-500">${escapeFn(rec.submittedAt || '—')}</td>
          <td class="py-3.5 px-4 text-center">
            <span class="px-2.5 py-1 rounded-full border text-[10px] font-extrabold uppercase ${badgeClass}">
              ${escapeFn(rec.status || 'Submitted for Review')}
            </span>
          </td>
          <td class="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
            <button
              type="button"
              onclick="previewAdminDtrForm48('${safeKey}', '${safeId}')"
              class="text-blue-600 font-bold hover:underline cursor-pointer"
            >
              Preview
            </button>
            <button
              type="button"
              onclick="updateAdminDtrStatus('${safeKey}', '${safeId}', 'Approved')"
              class="text-emerald-600 font-bold hover:underline cursor-pointer"
            >
              Approve
            </button>
            <button
              type="button"
              onclick="updateAdminDtrStatus('${safeKey}', '${safeId}', 'Rejected')"
              class="text-amber-600 font-bold hover:underline cursor-pointer"
            >
              Reject
            </button>
            <button
              type="button"
              onclick="deleteAdminDtrForm48('${safeKey}', '${safeId}')"
              class="text-rose-600 font-bold hover:underline cursor-pointer"
            >
              Delete
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderAdminAttendanceDtrSection() {
  renderAdminAttendanceDtrTable();
}

window.renderAdminAttendanceDtrTable = renderAdminAttendanceDtrTable;
window.renderAdminAttendanceDtrSection = renderAdminAttendanceDtrSection;

// ==================== SESSION, PROFILE & SETUP ====================
function getActiveSessionUser() {
  let storedUser = null;
  try {
    const parsed = JSON.parse(localStorage.getItem('les_current_user') || 'null');
    if (parsed && typeof parsed === 'object') {
      storedUser = parsed;
    }
  } catch (err) {
    console.error('Unable to parse les_current_user:', err);
  }

  if (typeof currentUser !== 'undefined' && currentUser && typeof currentUser === 'object') {
    const activeId = String(window.currentLoggedTeacherId || '').trim().toLowerCase();
    const currentId = String(
      currentUser.id || currentUser.employee_id || currentUser.depedId || ''
    ).trim().toLowerCase();
    const storedId = String(
      storedUser?.id || storedUser?.employee_id || storedUser?.depedId || ''
    ).trim().toLowerCase();

    if (activeId && currentId && currentId !== activeId && storedUser && storedId === activeId) {
      currentUser = storedUser;
      window.currentUser = storedUser;
      return storedUser;
    }
    return currentUser;
  }

  if (storedUser) {
    if (typeof currentUser !== 'undefined') currentUser = storedUser;
    window.currentUser = storedUser;
    return storedUser;
  }

  return null;
}

function updateTeacherHeaderProfile() {
  const context = getActiveTeacherContextRecord();
  const profile =
    typeof getTeacherProfileData === 'function' ? getTeacherProfileData() : null;
    const displayPos = context.position || profile?.position || 'Teacher I';

  const displayName =
    String(
      profile?.name ||
        profile?.fullName ||
        profile?.fullname ||
        'Teacher User'
    ).trim() || 'Teacher User';

  const statusText = String(profile?.status || 'Active').trim();

  const nameElement = document.getElementById('teacher-header-name');
  if (nameElement) {
    nameElement.textContent = displayName;
  }

  const initialsElement = document.getElementById('teacher-header-initials');
  if (initialsElement) {
    const parts = displayName.split(/\s+/).filter(Boolean);
    const initials =
      parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
        : displayName.substring(0, 2).toUpperCase() || 'TC';
    initialsElement.textContent = initials;
  }

  ['header-teacher-name', 'teacher-portal-name', 'payroll-teacher-name'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = displayName;
  });

  const posEl = document.getElementById('teacher-portal-position');
  if (posEl) {
    posEl.textContent = `${displayPos} • ${statusText} Status`;
  }

  if (typeof syncHeaderTeacherAvatar === 'function') {
    syncHeaderTeacherAvatar();
  }
}
window.updateTeacherHeaderProfile = updateTeacherHeaderProfile;

// ==================== CHAT MSG FOR BOTH ADMIN AND TEACHERS ====================

const LES_CHATS_STORAGE_KEY = 'les_chats';
const LES_LEGACY_ADMIN_CHATS_KEY = 'les_admin_chats';
const LES_CHAT_TABLE = 'chat_messages';

let activeChatTeacherKey = '';
if (typeof window.currentActiveTeacherId === 'undefined') {
  window.currentActiveTeacherId = '';
}
if (typeof activeAdminChatTeacherId === 'undefined') {
  var activeAdminChatTeacherId = '';
}

let lesChatRealtimeChannel = null;
let lesRecordsChatChannel = null;
let lesChatSyncInProgress = false;
let lesChatInitializedOnce = false;

function createChatMessageId(prefix = 'msg') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function getSafeStoredTeachers() {
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function readUnifiedChats() {
  let chats = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(LES_CHATS_STORAGE_KEY) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      chats = parsed;
    } else if (Array.isArray(parsed)) {
      parsed.forEach((msg, idx) => {
        const key = String(msg.teacherId || msg.teacherKey || `teacher_${idx}`).trim();
        if (!key) return;
        if (!chats[key]) {
          chats[key] = {
            teacherId: key,
            teacherName: msg.teacherName || key,
            messages: []
          };
        }
        chats[key].messages.push({
          id: msg.id || createChatMessageId('msg'),
          sender: msg.sender || (msg.senderRole === 'admin' ? 'admin' : 'teacher'),
          senderName: msg.senderName || '',
          text: msg.text || msg.message || '',
          timestamp: msg.timestamp || msg.time || msg.timeLabel || ''
        });
      });
    }
  } catch (err) {
    chats = {};
  }

  try {
    const legacy = JSON.parse(localStorage.getItem(LES_LEGACY_ADMIN_CHATS_KEY) || '{}');
    if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
      Object.entries(legacy).forEach(([key, list]) => {
        if (!Array.isArray(list) || list.length === 0) return;
        const cleanKey = String(key || '').trim();
        if (!cleanKey) return;
        if (!chats[cleanKey]) {
          chats[cleanKey] = {
            teacherId: cleanKey,
            teacherName: cleanKey,
            messages: []
          };
        }
        const existingIds = new Set(chats[cleanKey].messages.map(m => m.id).filter(Boolean));
        list.forEach((m, i) => {
          if (m.id && existingIds.has(m.id)) return;
          chats[cleanKey].messages.push({
            id: m.id || `legacy_${cleanKey}_${i}`,
            sender: m.sender === 'teacher' ? 'teacher' : 'admin',
            senderName: m.senderName || (m.sender === 'teacher' ? cleanKey : 'Principal Admin'),
            text: m.text || m.message || '',
            timestamp: m.timestamp || m.timeLabel || m.time || ''
          });
        });
      });
    }
  } catch (err) {
    // Ignore legacy parse errors
  }

  return chats;
}

function writeUnifiedChats(chats) {
  const safeChats = chats && typeof chats === 'object' && !Array.isArray(chats) ? chats : {};
  localStorage.setItem(LES_CHATS_STORAGE_KEY, JSON.stringify(safeChats));
}

function getCurrentTeacherChatIdSafe() {
  if (typeof getCurrentTeacherChatId === 'function') {
    const id = getCurrentTeacherChatId();
    if (id) return String(id).trim();
  }
  const sessionUser = typeof getActiveSessionUser === 'function' ? getActiveSessionUser() : null;
  if (sessionUser) {
    return String(sessionUser.id || sessionUser.teacherId || sessionUser.employeeId || '').trim();
  }
  return '';
}

function getCurrentTeacherChatNameSafe(teacherId) {
  const teachers = getSafeStoredTeachers();
  const found = teachers.find(t => String(t.id || t.employeeId || '').trim() === String(teacherId || '').trim());
  if (found) return found.fullname || found.name || teacherId;

  const sessionUser = typeof getActiveSessionUser === 'function' ? getActiveSessionUser() : null;
  if (sessionUser && (sessionUser.fullname || sessionUser.name)) {
    return sessionUser.fullname || sessionUser.name;
  }
  return teacherId || 'Teacher';
}

function getActiveChatTeacherKey() {
  if (window.currentActiveTeacherId && String(window.currentActiveTeacherId).trim()) {
    activeChatTeacherKey = String(window.currentActiveTeacherId).trim();
    return activeChatTeacherKey;
  }

  if (activeChatTeacherKey && String(activeChatTeacherKey).trim()) {
    return String(activeChatTeacherKey).trim();
  }

  const nameEl = document.getElementById('admin-active-chat-name');
  const avatarEl = document.getElementById('admin-active-chat-avatar');
  const currentName = nameEl ? nameEl.textContent.trim() : '';

  if (currentName && currentName !== 'Select a Teacher') {
    const teachers = getSafeStoredTeachers();
    const matched = teachers.find(t => {
      const fullName = String(t.fullname || t.name || '').trim();
      const empId = String(t.id || t.employeeId || t.depedId || '').trim();
      return fullName === currentName || empId === currentName;
    });

    if (matched) {
      const key = String(matched.id || matched.employeeId || matched.depedId || matched.fullname || matched.name).trim();
      activeChatTeacherKey = key;
      window.currentActiveTeacherId = key;
      return key;
    }

    activeChatTeacherKey = currentName;
    return currentName;
  }

  if (avatarEl && avatarEl.dataset && avatarEl.dataset.teacherKey) {
    activeChatTeacherKey = String(avatarEl.dataset.teacherKey).trim();
    return activeChatTeacherKey;
  }

  return '';
}

function getTeacherAdminMessages(teacherKey = getActiveChatTeacherKey()) {
  const key = String(teacherKey || '').trim();
  if (!key) return [];
  const chats = readUnifiedChats();
  const thread = chats[key];
  return Array.isArray(thread?.messages) ? thread.messages : [];
}

function forceHideAdminCertInTeacherPortal() {
  const teacherWrapper = document.getElementById('teacher-portal-wrapper');
  const sessionUser = typeof getActiveSessionUser === 'function' ? getActiveSessionUser() : null;
  const isTeacherActive =
    sessionUser?.role === 'teacher' ||
    (teacherWrapper && !teacherWrapper.classList.contains('hidden'));

  if (!isTeacherActive) return;

  const adminCertSection = document.getElementById('view-ad-certificates');
  if (adminCertSection) {
    adminCertSection.classList.add('hidden');
    adminCertSection.style.display = 'none';
  }
}

function getTeacherChatFeedEl() {
  return (
    document.getElementById('teacherChatFeed') ||
    document.getElementById('teacher-chat-messages') ||
    document.getElementById('teacherChatMessages')
  );
}

function handleTeacherMessageScroll() {
  const feed = getTeacherChatFeedEl();
  if (!feed) return;

  const isNearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight <= 48;
  feed.dataset.userScrolledUp = isNearBottom ? '0' : '1';
}

function bindTeacherMessageScroll() {
  const feed = getTeacherChatFeedEl();
  if (!feed || feed.dataset.boundMessageScroll === '1') return;
  feed.dataset.boundMessageScroll = '1';
  feed.addEventListener('scroll', handleTeacherMessageScroll, { passive: true });
}

function initAdminChat() {
  const storedTeachers = getSafeStoredTeachers();
  const chats = readUnifiedChats();

  storedTeachers.forEach(teacher => {
    const tId = String(teacher.id || teacher.employeeId || '').trim();
    if (!tId) return;
    const tName = teacher.fullname || teacher.name || tId;

    if (!chats[tId]) {
      chats[tId] = {
        teacherId: tId,
        teacherName: tName,
        messages: []
      };
    } else {
      chats[tId].teacherId = tId;
      chats[tId].teacherName = tName || chats[tId].teacherName || tId;
      if (!Array.isArray(chats[tId].messages)) chats[tId].messages = [];
    }
  });

  writeUnifiedChats(chats);
  renderAdminContacts(document.getElementById('adminChatSearch')?.value || '');
}

function renderAdminContacts(query = '') {
  const sidebar = document.getElementById('admin-contacts-sidebar');
  if (!sidebar) return;
  sidebar.replaceChildren();

  const chats = readUnifiedChats();
  const normalizedQuery = String(query || '').trim().toLowerCase();
  const activeId = getActiveChatTeacherKey();

  const threads = Object.values(chats).filter(chat =>
    `${chat.teacherName || ''} ${chat.teacherId || ''}`.toLowerCase().includes(normalizedQuery)
  );

  if (threads.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'p-4 text-center text-gray-400 italic';
    empty.textContent = 'No registered teachers found. Add a teacher to start a conversation.';
    sidebar.appendChild(empty);
    return;
  }

  threads.forEach(chat => {
    const isSelected = String(chat.teacherId) === String(activeId);
    const contact = document.createElement('button');
    contact.type = 'button';
    contact.className = `w-full p-4 text-left hover:bg-orange-50 cursor-pointer transition ${
      isSelected ? 'bg-orange-50/60 border-l-4 border-brand-orange' : ''
    }`;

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

function renderAdminChatThread(teacherId) {
  const container =
    document.getElementById('admin-chat-messages-container') ||
    document.getElementById('admin-chat-messages') ||
    document.getElementById('adminChatMessages');

  if (!container) return;
  container.replaceChildren();

  const chats = readUnifiedChats();
  const chat = chats[teacherId];
  const displayName = chat?.teacherName || teacherId || 'Teacher';
  const messages = Array.isArray(chat?.messages) ? chat.messages : [];

  if (messages.length === 0) {
    const emptyState = document.createElement('div');
    emptyState.className = 'text-center text-gray-400 italic py-12 text-xs';
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-comments text-2xl mb-1 text-gray-300 block';
    const message = document.createElement('p');
    message.textContent = `No messages yet with ${displayName}. Send a message below to start the conversation!`;
    emptyState.append(icon, message);
    container.appendChild(emptyState);
    return;
  }

  messages.forEach(msg => {
    const isAdmin = msg.sender === 'admin';
    const wrapper = document.createElement('div');
    wrapper.className = `flex ${isAdmin ? 'justify-end' : 'justify-start'}`;

    const bubble = document.createElement('div');
    bubble.className = `${
      isAdmin
        ? 'bg-brand-orange text-white rounded-tr-sm'
        : 'bg-gray-100 text-gray-800 rounded-tl-sm border border-gray-200'
    } p-3 rounded-2xl max-w-[80%] shadow-sm text-xs`;

    const text = document.createElement('p');
    text.className = 'whitespace-pre-line break-words';
    text.textContent = msg.text || '';

    const timestamp = document.createElement('span');
    timestamp.className = `${isAdmin ? 'text-orange-100' : 'text-gray-400'} text-[9px] mt-1 block`;
    timestamp.textContent = msg.timestamp || msg.time || msg.timeLabel || '';

    bubble.append(text, timestamp);
    wrapper.appendChild(bubble);
    container.appendChild(wrapper);
  });

  if (typeof scrollToBottomMessenger === 'function') {
    scrollToBottomMessenger();
  } else {
    container.scrollTop = container.scrollHeight;
  }
}

function renderAdminChatMessages() {
  const teacherId = getActiveChatTeacherKey();
  if (teacherId) {
    renderAdminChatThread(teacherId);
  }
}

function selectAdminChat(teacherId) {
  const cleanId = String(teacherId || '').trim();
  if (!cleanId) return;

  window.currentActiveTeacherId = cleanId;
  activeAdminChatTeacherId = cleanId;
  activeChatTeacherKey = cleanId;

  renderAdminContacts(document.getElementById('adminChatSearch')?.value || '');

  const chats = readUnifiedChats();
  const chat = chats[cleanId];
  const displayName = chat?.teacherName || cleanId;

  const nameEl = document.getElementById('admin-active-chat-name');
  if (nameEl) nameEl.textContent = displayName;

  const avatarEl = document.getElementById('admin-active-chat-avatar');
  if (avatarEl) {
    avatarEl.dataset.teacherKey = cleanId;
    avatarEl.textContent = String(displayName)
      .split(/\s+/)
      .map(part => part[0] || '')
      .join('')
      .substring(0, 2)
      .toUpperCase();
  }

  renderAdminChatThread(cleanId);
}

function appendAdminMessageToThread(teacherId, text) {
  const cleanId = String(teacherId || '').trim();
  const cleanText = String(text || '').trim();
  if (!cleanId || !cleanText) return false;

  const chats = readUnifiedChats();
  if (!chats[cleanId]) {
    chats[cleanId] = {
      teacherId: cleanId,
      teacherName: getCurrentTeacherChatNameSafe(cleanId),
      messages: []
    };
  }
  if (!Array.isArray(chats[cleanId].messages)) {
    chats[cleanId].messages = [];
  }

  chats[cleanId].messages.push({
    id: createChatMessageId('msg'),
    sender: 'admin',
    senderName: 'Principal Admin',
    text: cleanText,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  });

  writeUnifiedChats(chats);
  return true;
}

window.sendAdminMessage = function() {
  const input = document.getElementById('admin-chat-input');
  if (!input) return;

  const text = input.value.trim();
  const teacherId = getActiveChatTeacherKey();

  if (!teacherId) {
    alert('Please select a teacher from the sidebar or start a new chat first.');
    return;
  }
  if (!text) return;

  appendAdminMessageToThread(teacherId, text);
  input.value = '';
  input.focus();

  syncAllLiveChats();
};

function sendAdminChatMessage(arg) {
  if (typeof arg === 'string') {
    const cleanText = arg.trim();
    if (!cleanText) return;
    const teacherId = getActiveChatTeacherKey();
    if (!teacherId) return;
    appendAdminMessageToThread(teacherId, cleanText);
    syncAllLiveChats();
    return;
  }
  window.sendAdminMessage();
}

window.startChatWithTeacher = function(teacherId, teacherName) {
  const cleanId = String(teacherId || '').trim();
  if (!cleanId) return;

  const chats = readUnifiedChats();
  if (!chats[cleanId]) {
    chats[cleanId] = {
      teacherId: cleanId,
      teacherName: teacherName || cleanId,
      messages: []
    };
    writeUnifiedChats(chats);
  }

  if (typeof window.closeNewChatSearchModal === 'function') {
    window.closeNewChatSearchModal();
  }
  initAdminChat();
  selectAdminChat(cleanId);
};

// --- Teacher Chat & Search Modal ---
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
  container.replaceChildren();

  let storedTeachers = getSafeStoredTeachers();
  if (storedTeachers.length === 0) {
    const chats = readUnifiedChats();
    storedTeachers = Object.values(chats)
      .map(chat => ({
        id: chat.teacherId,
        fullname: chat.teacherName || chat.teacherId,
        position: chat.position || '',
        station: chat.station || 'Longos Elementary School'
      }))
      .filter(teacher => teacher.id || teacher.fullname);
  }

  const normalizedQuery = String(query || '').trim().toLowerCase();

  if (storedTeachers.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'p-6 text-center text-gray-400 italic';
    empty.textContent = 'No registered teachers found in the Directory.';
    container.appendChild(empty);
    return;
  }

  const filtered = storedTeachers.filter(t =>
    String(t.fullname || t.name || '').toLowerCase().includes(normalizedQuery) ||
    String(t.id || t.employeeId || '').toLowerCase().includes(normalizedQuery) ||
    String(t.position || '').toLowerCase().includes(normalizedQuery)
  );

  if (filtered.length === 0) {
    const none = document.createElement('div');
    none.className = 'p-6 text-center text-gray-400 italic';
    none.textContent = 'No matching teachers found.';
    container.appendChild(none);
    return;
  }

  filtered.forEach(t => {
    const tId = t.id || t.employeeId || '';
    const tName = t.fullname || t.name || 'Teacher';

    const item = document.createElement('div');
    item.className = 'p-3 hover:bg-orange-50 cursor-pointer transition flex items-center justify-between';

    const info = document.createElement('div');
    const title = document.createElement('p');
    title.className = 'font-bold text-slate-900';
    title.textContent = tName;

    if (tId) {
      const idSpan = document.createElement('span');
      idSpan.className = 'font-normal text-gray-500 text-[10px] ml-1';
      idSpan.textContent = `(${tId})`;
      title.appendChild(idSpan);
    }

    const sub = document.createElement('p');
    sub.className = 'text-gray-500 text-[10px]';
    sub.textContent = `${t.position || ''} • ${t.station || 'Longos Elementary School'}`;

    info.append(title, sub);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'px-2.5 py-1 bg-brand-orange text-white font-bold rounded text-[10px] shadow-sm pointer-events-none';
    btn.textContent = 'Chat';

    item.append(info, btn);
    item.addEventListener('click', function(e) {
      e.stopPropagation();
      window.startChatWithTeacher(tId, tName);
    });
    container.appendChild(item);
  });
}

function filterGlobalTeacherDirectory(query) {
  renderGlobalTeacherDirectory(query);
}

function renderTeacherAdminChat() {
  bindTeacherMessageScroll();
  const feed = getTeacherChatFeedEl();
  const previewEl = document.getElementById('teacherChatPreviewText');
  const teacherId = getCurrentTeacherChatIdSafe();

  const chats = readUnifiedChats();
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
    feed.dataset.userScrolledUp = '0';
    return;
  }

  messages.forEach(msg => {
    const isTeacher = msg.sender === 'teacher';
    const wrapper = document.createElement('div');
    wrapper.className = isTeacher ? 'flex justify-end' : 'flex justify-start';

    const bubble = document.createElement('div');
    bubble.className = isTeacher
      ? 'bg-brand-orange text-white p-3 rounded-2xl rounded-tr-sm max-w-md shadow-sm text-xs'
      : 'bg-gray-100 text-gray-800 p-3 rounded-2xl rounded-tl-sm max-w-md shadow-sm text-xs';

    const body = document.createElement('p');
    body.className = 'whitespace-pre-line break-words';
    body.textContent = msg.text || '';

    const time = document.createElement('span');
    time.className = `text-[9px] ${isTeacher ? 'text-orange-100' : 'text-gray-400'} mt-1 block`;
    time.textContent = msg.timestamp || msg.time || msg.timeLabel || '';

    bubble.append(body, time);
    wrapper.appendChild(bubble);
    feed.appendChild(wrapper);
  });

  if (feed.dataset.userScrolledUp !== '1') {
    feed.scrollTop = feed.scrollHeight;
  }
}

window.sendTeacherMessage = function() {
  const input = document.getElementById('teacherChatInput');
  if (!input) return;

  const text = input.value.trim();
  if (!text) return;

  const teacherId = getCurrentTeacherChatIdSafe();
  if (!teacherId) {
    alert('Unable to identify active teacher account. Please log in again.');
    return;
  }

  const chats = readUnifiedChats();
  if (!chats[teacherId]) {
    chats[teacherId] = {
      teacherId,
      teacherName: getCurrentTeacherChatNameSafe(teacherId),
      messages: []
    };
  }
  if (!Array.isArray(chats[teacherId].messages)) {
    chats[teacherId].messages = [];
  }

  chats[teacherId].messages.push({
    id: createChatMessageId('msg'),
    sender: 'teacher',
    senderName: getCurrentTeacherChatNameSafe(teacherId),
    text,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  });

  writeUnifiedChats(chats);
  input.value = '';
  input.focus();

  const feed = getTeacherChatFeedEl();
  if (feed) feed.dataset.userScrolledUp = '0';

  syncAllLiveChats();
};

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

  inputEl.value = text;
  window.sendTeacherMessage();
}

function syncAllLiveChats() {
  renderTeacherAdminChat();
  renderAdminContacts(document.getElementById('adminChatSearch')?.value || '');

  const activeTeacherId = getActiveChatTeacherKey();
  if (activeTeacherId) {
    renderAdminChatThread(activeTeacherId);
  }
}

// ==================== REAL-TIME SUPABASE CHAT SYNC (public.records -> les_chats) ====================

function getLesSupabaseClient() {
  return window.supabaseClient || window.supabase || null;
}

function normalizeSupabaseChatRow(row = {}) {
  const teacherId = String(
    row.teacher_id ?? row.teacherId ?? row.recipient_id ?? row.conversation_id ?? ''
  ).trim();

  const rawSender = String(row.sender ?? row.sender_role ?? row.role ?? 'teacher').toLowerCase();
  const sender = rawSender === 'admin' ? 'admin' : 'teacher';

  const createdAt = row.created_at ? new Date(row.created_at) : new Date();
  const fallbackTime = Number.isNaN(createdAt.getTime())
    ? new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : createdAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return {
    teacherId,
    teacherName: String(row.teacher_name ?? row.teacherName ?? teacherId).trim() || teacherId,
    message: {
      id: String(row.id ?? row.message_id ?? createChatMessageId('sb')),
      sender,
      senderName:
        String(
          row.sender_name ??
            row.senderName ??
            (sender === 'admin' ? 'Principal Admin' : row.teacher_name || teacherId)
        ).trim(),
      text: String(row.text ?? row.message ?? row.body ?? '').trim(),
      timestamp: String(row.timestamp ?? row.time ?? fallbackTime).trim(),
      created_at: row.created_at || new Date().toISOString()
    }
  };
}

function upsertMessageIntoLocalChats(teacherId, teacherName, msg) {
  const cleanId = String(teacherId || '').trim();
  if (!cleanId || !msg || !msg.text) return false;

  const chats = readUnifiedChats();
  if (!chats[cleanId]) {
    chats[cleanId] = {
      teacherId: cleanId,
      teacherName: teacherName || getCurrentTeacherChatNameSafe(cleanId) || cleanId,
      messages: []
    };
  } else if (teacherName && (!chats[cleanId].teacherName || chats[cleanId].teacherName === cleanId)) {
    chats[cleanId].teacherName = teacherName;
  }

  if (!Array.isArray(chats[cleanId].messages)) {
    chats[cleanId].messages = [];
  }

  const alreadyExists = chats[cleanId].messages.some(existing => {
    if (msg.id && existing.id && String(existing.id) === String(msg.id)) {
      return true;
    }
    return (
      String(existing.text || '').trim() === msg.text &&
      String(existing.sender || '') === msg.sender &&
      String(existing.timestamp || '') === msg.timestamp
    );
  });

  if (alreadyExists) return false;

  chats[cleanId].messages.push(msg);
  writeUnifiedChats(chats);
  return true;
}

window.syncChatThreadToPublicRecords = async function(teacherId) {
  const cleanId = String(teacherId || '').trim();
  const client = getLesSupabaseClient();
  if (!cleanId || !client || typeof client.from !== 'function') return;

  const chats = readUnifiedChats();
  const thread = chats[cleanId];
  if (!thread) return;

  try {
    const { data: existingRow, error: selErr } = await client
      .from('records')
      .select('collection, scope, rec_id, kind, pos, owner_login, data')
      .eq('collection', 'les_chats')
      .eq('rec_id', cleanId)
      .maybeSingle();

    if (selErr) {
      console.warn('public.records select warning:', selErr);
    }

    const baseData = existingRow?.data && typeof existingRow.data === 'object'
      ? existingRow.data
      : {};

    const mergedData = {
      ...baseData,
      __msgs: true,
      teacherId: cleanId,
      teacherName: thread.teacherName || baseData.teacherName || cleanId,
      messages: Array.isArray(thread.messages) ? thread.messages : []
    };

    if (existingRow) {
      const { error: updErr } = await client
        .from('records')
        .update({ data: mergedData })
        .eq('collection', 'les_chats')
        .eq('rec_id', cleanId);

      if (updErr) {
        console.warn('public.records les_chats update failed:', updErr);
      }
    } else {
      const { error: insErr } = await client
        .from('records')
        .insert([{
          collection: 'les_chats',
          scope: '',
          rec_id: cleanId,
          kind: 'o',
          pos: 0,
          owner_login: cleanId,
          data: mergedData
        }]);

      if (insErr) {
        console.warn('public.records les_chats insert failed:', insErr);
      }
    }
  } catch (err) {
    console.warn('public.records les_chats sync error:', err);
  }
};

const syncChatThreadToPublicRecords = window.syncChatThreadToPublicRecords;

async function publishChatMessageToSupabase(teacherId) {
  await window.syncChatThreadToPublicRecords(teacherId);
}

function extractMessagesFromRecordPayload(row = {}) {
  const recId = String(row.rec_id || row.owner_login || '').trim();
  const payload = row.data && typeof row.data === 'object' ? row.data : {};
  const teacherId = String(payload.teacherId || payload.teacher_id || recId).trim();
  const teacherName = String(payload.teacherName || payload.teacher_name || teacherId).trim();

  const rawMsgs = Array.isArray(payload.messages)
    ? payload.messages
    : Array.isArray(payload.items)
      ? payload.items
      : [];

  return { teacherId, teacherName, messages: rawMsgs };
}

function applyRealtimeRecordChatRow(row = {}) {
  if (String(row.collection || '').trim() !== 'les_chats') return;

  const { teacherId, teacherName, messages } = extractMessagesFromRecordPayload(row);
  if (!teacherId) return;

  let changed = false;
  messages.forEach(msg => {
    if (!msg || !msg.text) return;
    const normalizedMsg = {
      id: String(msg.id || '').trim() || createChatMessageId('rt'),
      sender: msg.sender === 'admin' ? 'admin' : 'teacher',
      senderName: msg.senderName || (msg.sender === 'admin' ? 'Principal Admin' : teacherName || teacherId),
      text: String(msg.text || '').trim(),
      timestamp: msg.timestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    if (upsertMessageIntoLocalChats(teacherId, teacherName, normalizedMsg)) {
      changed = true;
    }
  });

  if (changed || typeof syncAllLiveChats === 'function') {
    syncAllLiveChats();
  }
}

async function fetchSupabaseChatMessages(teacherId = '') {
  const client = getLesSupabaseClient();
  if (!client || typeof client.from !== 'function' || lesChatSyncInProgress) return;

  lesChatSyncInProgress = true;
  try {
    let query = client
      .from('records')
      .select('collection, scope, rec_id, kind, pos, owner_login, data')
      .eq('collection', 'les_chats');

    if (teacherId) {
      query = query.eq('rec_id', String(teacherId).trim());
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) return;

    data.forEach(row => {
      applyRealtimeRecordChatRow(row);
    });
  } catch (err) {
    console.warn('Supabase public.records chat fetch failed:', err);
  } finally {
    lesChatSyncInProgress = false;
  }
}

function startPublicRecordsChatRealtime() {
  const client = getLesSupabaseClient();
  if (!client || typeof client.channel !== 'function') return;

  if (lesRecordsChatChannel && typeof client.removeChannel === 'function') {
    client.removeChannel(lesRecordsChatChannel);
    lesRecordsChatChannel = null;
  }

  lesRecordsChatChannel = client
    .channel('realtime:public-records-les-chats')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'records',
        filter: 'collection=eq.les_chats'
      },
      payload => {
        const nextRow = payload?.new || payload?.record;
        if (nextRow) {
          applyRealtimeRecordChatRow(nextRow);
        }
      }
    )
    .subscribe(status => {
      console.log('les_chats realtime channel status:', status);
    });
}

(function attachWindowLesChatsAutoSync() {
  if (typeof writeUnifiedChats !== 'function') return;
  if (writeUnifiedChats.__windowSyncAttached) return;

  const origWriteUnifiedChats = writeUnifiedChats;
  writeUnifiedChats = function(chats) {
    const res = origWriteUnifiedChats.apply(this, arguments);
    try {
      const safeChats = chats && typeof chats === 'object' ? chats : {};
      const ids = new Set(
        [
          window.currentActiveTeacherId,
          typeof activeAdminChatTeacherId !== 'undefined' ? activeAdminChatTeacherId : '',
          typeof activeChatTeacherKey !== 'undefined' ? activeChatTeacherKey : '',
          typeof getCurrentTeacherChatIdSafe === 'function' ? getCurrentTeacherChatIdSafe() : '',
          ...Object.keys(safeChats)
        ]
          .map(v => String(v || '').trim())
          .filter(Boolean)
      );

      ids.forEach(id => {
        if (
          safeChats[id] &&
          Array.isArray(safeChats[id].messages) &&
          typeof window.syncChatThreadToPublicRecords === 'function'
        ) {
          window.syncChatThreadToPublicRecords(id);
        }
      });
    } catch (err) {
      console.warn('Window les_chats auto-sync failed:', err);
    }
    return res;
  };
  writeUnifiedChats.__windowSyncAttached = true;
})();

const baseSelectAdminChat = selectAdminChat;
selectAdminChat = function(teacherId) {
  const result = baseSelectAdminChat.apply(this, arguments);
  if (teacherId) {
    fetchSupabaseChatMessages(String(teacherId).trim());
  }
  return result;
};

window.addEventListener('storage', event => {
  if (!event.key || event.key === LES_CHATS_STORAGE_KEY || event.key === LES_LEGACY_ADMIN_CHATS_KEY) {
    syncAllLiveChats();
  }
});

function initAllLesChatSystems() {
  if (lesChatInitializedOnce) return;
  lesChatInitializedOnce = true;

  bindTeacherMessageScroll();
  startPublicRecordsChatRealtime();
  fetchSupabaseChatMessages();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAllLesChatSystems, { once: true });
} else {
  initAllLesChatSystems();
}

// ==================== FULL MANUAL + AUTO DELETE CONVO (HEADER ONLY) ====================
(function installFullManualAndAutoDeleteConvo() {
  if (window.__fullManualAndAutoDeleteConvoInstalled) return;
  window.__fullManualAndAutoDeleteConvoInstalled = true;

  let knownTeacherIds = new Set();
  let watcherInitialized = false;
  let isPurging = false;

  function getSupabaseClientSafe() {
    return window.supabaseClient || window.sb || window.supabase || null;
  }

  function removeSidebarDeleteButtons() {
    document.querySelectorAll('.btn-sidebar-delete-convo').forEach((btn) => btn.remove());
  }

  function cleanId(val) {
    return String(val || '').trim();
  }

  function extractNumberAndPrefix(str) {
    const s = cleanId(str);
    const numMatch = s.match(/(\d+)\s*$/);
    const num = numMatch ? parseInt(numMatch[1], 10) : null;
    const prefix = s.replace(/\d+\s*$/, '').replace(/[^a-zA-Z]/g, '').toUpperCase();
    return { num, prefix };
  }

  function findMatchingChatKeys(chatsObj, candidate) {
    if (!chatsObj || typeof chatsObj !== 'object' || Array.isArray(chatsObj)) return [];
    const target = cleanId(candidate);
    if (!target) return [];
    const targetLower = target.toLowerCase();
    const targetParts = extractNumberAndPrefix(target);

    const matched = new Set();

    Object.entries(chatsObj).forEach(([key, val]) => {
      const kStr = cleanId(key);
      const kLower = kStr.toLowerCase();
      const tId = val && typeof val === 'object' ? cleanId(val.teacherId || val.teacher_id || val.id) : '';
      const tName = val && typeof val === 'object' ? cleanId(val.teacherName || val.teacher_name || val.name || val.full_name) : '';

      if (
        kStr === target ||
        kLower === targetLower ||
        (tId && tId.toLowerCase() === targetLower) ||
        (tName && tName.toLowerCase() === targetLower)
      ) {
        matched.add(key);
        return;
      }

      const kParts = extractNumberAndPrefix(kStr);
      if (
        targetParts.num !== null &&
        kParts.num !== null &&
        targetParts.num === kParts.num &&
        (targetParts.prefix === 'LES' || targetParts.prefix === 'PES') &&
        (kParts.prefix === 'LES' || kParts.prefix === 'PES')
      ) {
        matched.add(key);
      }
    });

    return Array.from(matched);
  }

  function resolveActiveIdentifier(explicitId) {
    if (explicitId && cleanId(explicitId)) {
      return cleanId(explicitId);
    }

    if (window.currentActiveTeacherId && cleanId(window.currentActiveTeacherId)) {
      return cleanId(window.currentActiveTeacherId);
    }

    try {
      if (typeof activeAdminChatTeacherId !== 'undefined' && cleanId(activeAdminChatTeacherId)) {
        return cleanId(activeAdminChatTeacherId);
      }
    } catch (_) {}

    try {
      if (typeof selectedTeacherId !== 'undefined' && cleanId(selectedTeacherId)) {
        return cleanId(selectedTeacherId);
      }
    } catch (_) {}

    const nameEl = document.getElementById('admin-active-chat-name');
    const nameText = cleanId(nameEl && nameEl.textContent);
    if (nameText && nameText !== 'Select a Teacher') {
      return nameText;
    }

    return '';
  }

  function removeFromLocalStorageChats(identifier, matchedKeys) {
    const targetLower = cleanId(identifier).toLowerCase();
    const keysSet = new Set(Array.isArray(matchedKeys) ? matchedKeys : []);
    let changed = false;

    try {
      const raw = localStorage.getItem('les_chats') || '{}';
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        Object.keys(parsed).forEach((k) => {
          if (keysSet.has(k) || k === identifier || cleanId(k).toLowerCase() === targetLower) {
            delete parsed[k];
            changed = true;
          }
        });
        if (changed) {
          localStorage.setItem('les_chats', JSON.stringify(parsed));
        }
      }
    } catch (err) {
      console.warn('[DeleteConvo] localStorage les_chats error:', err);
    }

    return changed;
  }

  async function deleteFromSupabaseRecords(targetKeys) {
    const client = getSupabaseClientSafe();
    if (!client || typeof client.from !== 'function') {
      return { ok: false, reason: 'No Supabase client found' };
    }

    const keys = Array.isArray(targetKeys) ? targetKeys.filter(Boolean) : [];
    const results = [];

    for (const targetKey of keys) {
      try {
        const mainRes = await client
          .from('records')
          .delete()
          .eq('collection', 'les_chats')
          .eq('rec_id', targetKey);

        if (mainRes.error) {
          console.warn('[DeleteConvo] records (les_chats) error:', mainRes.error.message || mainRes.error);
        }

        const subRes = await client
          .from('records')
          .delete()
          .eq('collection', 'les_chats#m')
          .like('rec_id', `${targetKey}::%`);

        if (subRes.error) {
          console.warn('[DeleteConvo] records (les_chats#m) error:', subRes.error.message || subRes.error);
        }

        results.push({ targetKey, mainRes, subRes });
      } catch (err) {
        console.warn('[DeleteConvo] Supabase delete error:', err);
        results.push({ targetKey, error: err });
      }
    }

    const hasError = results.some(
      (r) => Boolean(r.error || (r.mainRes && r.mainRes.error) || (r.subRes && r.subRes.error))
    );
    return { ok: !hasError, results };
  }

  function refreshChatUiAfterDelete(identifier, matchedKeys) {
    const targetLower = cleanId(identifier).toLowerCase();
    const keysLower = new Set((Array.isArray(matchedKeys) ? matchedKeys : []).map((k) => cleanId(k).toLowerCase()));

    const isSame = (val) => {
      const s = cleanId(val).toLowerCase();
      return Boolean(s) && (s === targetLower || keysLower.has(s));
    };

    if (isSame(window.currentActiveTeacherId)) {
      window.currentActiveTeacherId = '';
    }

    try {
      if (typeof activeAdminChatTeacherId !== 'undefined' && isSame(activeAdminChatTeacherId)) {
        activeAdminChatTeacherId = '';
      }
    } catch (_) {}

    const nameEl = document.getElementById('admin-active-chat-name');
    const avatarEl = document.getElementById('admin-active-chat-avatar');
    const msgBox = document.getElementById('admin-chat-messages-container');

    if (nameEl && isSame(nameEl.textContent)) {
      nameEl.textContent = 'Select a Teacher';
      if (avatarEl) avatarEl.textContent = '--';
      if (msgBox) {
        msgBox.innerHTML =
          '<div class="text-center text-gray-400 italic py-20">' +
          '<i class="fa-solid fa-comments text-3xl mb-2 text-gray-300"></i>' +
          '<p>Select Faculty member from the sidebar to view messages</p>' +
          '</div>';
      }
    }

    const sidebar = document.getElementById('admin-contacts-sidebar');
    if (sidebar) {
      Array.from(sidebar.children).forEach((row) => {
        const attrId = cleanId(row.getAttribute('data-teacher-id') || row.getAttribute('data-id'));
        const firstLine = cleanId((row.innerText || row.textContent || '').split('\n')[0]);
        if (isSame(attrId) || isSame(firstLine)) {
          row.remove();
        }
      });
    }

    ['renderAdminContactsSidebar', 'renderAdminChatList', 'renderAdminChats', 'filterAdminContacts'].forEach((fnName) => {
      if (typeof window[fnName] === 'function') {
        try {
          if (fnName === 'filterAdminContacts') {
            const searchEl = document.getElementById('adminChatSearch');
            window[fnName](searchEl ? searchEl.value : '');
          } else {
            window[fnName]();
          }
        } catch (_) {}
      }
    });
  }

  async function purgeConversationSilently(identifier) {
    const rawId = cleanId(identifier);
    if (!rawId || isPurging) return { ok: false, deletedKeys: [] };

    isPurging = true;
    try {
      let chatsObj = {};
      try {
        chatsObj = JSON.parse(localStorage.getItem('les_chats') || '{}') || {};
      } catch (_) {
        chatsObj = {};
      }

      const matched = findMatchingChatKeys(chatsObj, rawId);
      const keysToDelete = matched.length ? matched : [rawId];

      removeFromLocalStorageChats(rawId, keysToDelete);
      const dbRes = await deleteFromSupabaseRecords(keysToDelete);
      refreshChatUiAfterDelete(rawId, keysToDelete);

      console.log('[DeleteConvo] Purged conversation for:', rawId, keysToDelete, dbRes);
      return { ok: true, deletedKeys: keysToDelete, dbRes };
    } finally {
      isPurging = false;
    }
  }

  async function deleteAdminConversation(explicitId) {
    const identifier = resolveActiveIdentifier(explicitId);
    if (!identifier) {
      alert('Pumili muna ng conversation na ide-delete.');
      return false;
    }

    const confirmed = confirm(`Permanently delete the conversation for "${identifier}"?`);
    if (!confirmed) return false;

    const result = await purgeConversationSilently(identifier);
    return Boolean(result && result.ok);
  }

  window.deleteAdminConversation = deleteAdminConversation;
  window.deleteTeacherConversationManual = deleteAdminConversation;
  window.purgeConversationForTeacher = purgeConversationSilently;

  // ==================== AUTO-DELETE WHEN TEACHER IS REMOVED ====================
  function collectKnownTeacherIds() {
    const ids = new Set();

    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith('les_teacher_profile_')) {
        const suffix = cleanId(k.replace('les_teacher_profile_', ''));
        if (suffix && !['ADMIN-001', 'Dev-Host-01', '4321', 'PES-2026'].includes(suffix)) {
          ids.add(suffix);
        }
      }
    });

    ['les_teachers', 'les_users'].forEach((lsKey) => {
      try {
        const raw = localStorage.getItem(lsKey);
        if (!raw) return;
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return;
        arr.forEach((item) => {
          if (!item || typeof item !== 'object') return;
          const role = cleanId(item.role).toLowerCase();
          if (lsKey === 'les_users' && role && !['teacher', 'faculty'].includes(role)) return;
          const id = cleanId(item.id || item.employee_id || item.login_id || item.username);
          if (id) ids.add(id);
        });
      } catch (_) {}
    });

    return ids;
  }

  function checkTeacherDeletions() {
    const currentIds = collectKnownTeacherIds();

    if (!watcherInitialized) {
      knownTeacherIds = currentIds;
      watcherInitialized = true;
      return;
    }

    if (currentIds.size > 0) {
      knownTeacherIds.forEach((prevId) => {
        if (!currentIds.has(prevId)) {
          purgeConversationSilently(prevId);
        }
      });
    }

    knownTeacherIds = currentIds;
  }

  const storageProto = typeof Storage !== 'undefined' ? Storage.prototype : null;
  if (storageProto && typeof storageProto.removeItem === 'function' && !storageProto.removeItem.__fullAutoDeleteHook) {
    const origRemoveItem = storageProto.removeItem;
    storageProto.removeItem = function (key) {
      const out = origRemoveItem.apply(this, arguments);
      if (this === window.localStorage && typeof key === 'string' && key.startsWith('les_teacher_profile_')) {
        const removedId = cleanId(key.replace('les_teacher_profile_', ''));
        if (removedId) {
          purgeConversationSilently(removedId);
        }
      }
      return out;
    };
    storageProto.removeItem.__fullAutoDeleteHook = true;
  }

  // ==================== HEADER-ONLY DELETE BUTTON ====================
  function syncHeaderDeleteButton() {
    removeSidebarDeleteButtons();

    const nameEl = document.getElementById('admin-active-chat-name');
    if (!nameEl) return;

    const headerBar = nameEl.closest('.border-b') || (nameEl.parentElement && nameEl.parentElement.parentElement);
    if (!headerBar) return;

    let btn = document.getElementById('btnDeleteActiveAdminConvo');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'btnDeleteActiveAdminConvo';
      btn.type = 'button';
      btn.innerHTML = '<i class="fa-solid fa-trash mr-1"></i>Delete Convo';
      btn.className =
        'px-3 py-1.5 rounded-lg border border-red-300 bg-red-50 text-red-700 hover:bg-red-100 text-xs font-bold cursor-pointer transition shrink-0';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        deleteAdminConversation();
      });
      headerBar.appendChild(btn);
    }

    const currentText = cleanId(nameEl.textContent);
    const hasActiveTeacher = Boolean(currentText && currentText !== 'Select a Teacher');
    btn.style.display = hasActiveTeacher ? 'inline-flex' : 'none';
    btn.style.alignItems = 'center';
  }

  function startWatcher() {
    syncHeaderDeleteButton();
    checkTeacherDeletions();
    setInterval(() => {
      syncHeaderDeleteButton();
      checkTeacherDeletions();
    }, 600);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startWatcher);
  } else {
    startWatcher();
  }
})();

// ==================== PAYROLL FOR BOTH ADMIN AND TEACHER ====================
const PAYROLL_PROFILE_KEY = 'les_teacher_salary_profile';
const PAYROLL_LEGACY_PROFILE_KEY = 'les_teacher_payroll_profile';
const PAYROLL_DEDUCTION_KEYS = ['gsisLife', 'philhealth', 'pagibig', 'bir', 'gsisEduLoan'];

const FALLBACK_PAYROLL_DEFAULTS =
  typeof DEFAULT_PAYROLL_DATA !== 'undefined' && DEFAULT_PAYROLL_DATA
    ? DEFAULT_PAYROLL_DATA
    : {
        periodLabel: 'OCTOBER 1 - 31, 2026',
        grossPay: 31705,
        allowances: 0,
        deductions: 0
      };

function safeParseAmount(value) {
  if (typeof parseAmount === 'function') {
    const val = parseAmount(value);
    return Number.isFinite(val) ? val : 0;
  }
  const cleaned = parseFloat(String(value ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(cleaned) ? cleaned : 0;
}

function safeFormatPeso(amount) {
  if (typeof formatCurrency === 'function') {
    return formatCurrency(amount);
  }
  const num = safeParseAmount(amount);
  return `₱${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function safeEscapeHtml(text) {
  if (typeof escapeAdminRequestText === 'function') {
    return escapeAdminRequestText(text);
  }
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTeacherIdCandidates(record) {
  if (!record || typeof record !== 'object') return [];
  return [
    record.id,
    record.teacherId,
    record.employeeId,
    record.employee_id,
    record.depedId
  ]
    .map(v => String(v || '').trim())
    .filter(Boolean);
}

function getTeacherNameCandidates(record) {
  if (!record || typeof record !== 'object') return [];
  return [
    record.teacherName,
    record.fullname,
    record.fullName,
    record.name
  ]
    .map(v => String(v || '').trim())
    .filter(Boolean);
}

function getTeacherCandidateIds(teacher) {
  return [...getTeacherIdCandidates(teacher), ...getTeacherNameCandidates(teacher)];
}

function doesRecordMatchTeacher(record, targetId = '', targetName = '') {
  if (!record || typeof record !== 'object') return false;
  const cleanId = String(targetId || '').trim().toLowerCase();
  const cleanName = String(targetName || '').trim().toLowerCase();

  const recIds = getTeacherIdCandidates(record).map(v => v.toLowerCase());
  const recNames = getTeacherNameCandidates(record).map(v => v.toLowerCase());

  if (cleanId && recIds.includes(cleanId)) {
    return true;
  }
  if (!cleanId && cleanName && (recNames.includes(cleanName) || recIds.includes(cleanName))) {
    return true;
  }
  return false;
}

function loadPayrollProfilesMap() {
  const merged = {};

  const mergeSource = (raw) => {
    if (!raw || typeof raw !== 'object') return;

    if (Array.isArray(raw)) {
      raw.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const key = String(
          item.teacherId || item.id || item.employeeId || item.employee_id || item.depedId || item.name || `profile_${idx}`
        ).trim();
        if (!key) return;
        merged[key] = { ...(merged[key] || {}), ...item, teacherId: key };
      });
      return;
    }

    const isDirectProfileMap = Object.values(raw).some(
      v => v && typeof v === 'object' && !Array.isArray(v)
    );

    if (isDirectProfileMap) {
      Object.entries(raw).forEach(([k, v]) => {
        if (!v || typeof v !== 'object' || Array.isArray(v)) return;
        const cleanKey = String(v.teacherId || v.id || v.employeeId || v.employee_id || v.depedId || k).trim();
        if (!cleanKey) return;
        merged[cleanKey] = { ...(merged[cleanKey] || {}), ...v, teacherId: cleanKey };
      });
      return;
    }

    const singleKey = String(
      raw.teacherId || raw.id || raw.employeeId || raw.employee_id || raw.depedId || ''
    ).trim();
    if (singleKey) {
      merged[singleKey] = { ...(merged[singleKey] || {}), ...raw, teacherId: singleKey };
    }
  };

  try {
    const legacyRaw = JSON.parse(localStorage.getItem(PAYROLL_LEGACY_PROFILE_KEY) || 'null');
    const primaryRaw = JSON.parse(localStorage.getItem(PAYROLL_PROFILE_KEY) || 'null');
    mergeSource(legacyRaw);
    mergeSource(primaryRaw);
  } catch (err) {
    console.error('Failed to read payroll profiles:', err);
  }

  return merged;
}

function resolveTeacherPayrollProfile(teacherOrId, fallbackName = '') {
  const profilesMap = loadPayrollProfilesMap();
  let targetId = '';
  let targetName = String(fallbackName || '').trim();

  if (teacherOrId && typeof teacherOrId === 'object') {
    targetId = getTeacherIdCandidates(teacherOrId)[0] || '';
    if (!targetName) {
      targetName = getTeacherNameCandidates(teacherOrId)[0] || '';
    }
  } else if (teacherOrId) {
    targetId = String(teacherOrId).trim();
  }

  if (targetId && profilesMap[targetId]) {
    return profilesMap[targetId];
  }

  if (targetId) {
    const lowerId = targetId.toLowerCase();
    const exactIdMatch = Object.values(profilesMap).find(prof => {
      const profIds = getTeacherIdCandidates(prof).map(v => v.toLowerCase());
      return profIds.includes(lowerId);
    });
    if (exactIdMatch) return exactIdMatch;
  }

  if (targetName) {
    const lowerName = targetName.toLowerCase();
    const nameMatch = Object.values(profilesMap).find(prof => {
      const profNames = [
        ...getTeacherNameCandidates(prof),
        ...getTeacherIdCandidates(prof)
      ].map(v => v.toLowerCase());
      return profNames.includes(lowerName);
    });
    if (nameMatch) return nameMatch;
  }

  return null;
}

function saveTeacherPayrollProfile(teacherId, profileData = {}) {
  const cleanId = String(teacherId || profileData.teacherId || '').trim();
  if (!cleanId) return null;

  const profilesMap = loadPayrollProfilesMap();
  const updatedProfile = {
    ...(profilesMap[cleanId] || {}),
    ...profileData,
    teacherId: cleanId,
    updatedAt: new Date().toISOString()
  };

  profilesMap[cleanId] = updatedProfile;

  localStorage.setItem(PAYROLL_PROFILE_KEY, JSON.stringify(profilesMap));
  localStorage.setItem(PAYROLL_LEGACY_PROFILE_KEY, JSON.stringify(profilesMap));

  return updatedProfile;
}

window.saveTeacherPayrollProfile = saveTeacherPayrollProfile;

function switchAdminPayrollTab(tab) {
  const summaryDiv = document.getElementById('ad-pay-tab-summary');
  const bulkDiv = document.getElementById('ad-pay-tab-bulk');
  const btnSummary = document.getElementById('btn-ad-pay-summary');
  const btnBulk = document.getElementById('btn-ad-pay-bulk');

  if (!summaryDiv || !bulkDiv || !btnSummary || !btnBulk) return;

  summaryDiv.classList.add('hidden');
  bulkDiv.classList.add('hidden');

  btnSummary.className = 'px-4 py-2 bg-gray-200 text-gray-700 rounded-lg transition hover:bg-gray-300';
  btnBulk.className = 'px-4 py-2 bg-gray-200 text-gray-700 rounded-lg transition hover:bg-gray-300';

  if (tab === 'summary') {
    summaryDiv.classList.remove('hidden');
    btnSummary.className = 'px-4 py-2 bg-brand-orange text-white rounded-lg transition shadow-sm';
    renderAdminPayrollTable();
  } else if (tab === 'bulk') {
    bulkDiv.classList.remove('hidden');
    btnBulk.className = 'px-4 py-2 bg-brand-orange text-white rounded-lg transition shadow-sm';
  }
}

function renderAdminPayrollTable() {
  const tbody = document.getElementById('admin-payroll-table-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  let storedTeachers = [];
  try {
    const parsedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    storedTeachers = Array.isArray(parsedTeachers) ? parsedTeachers : [];
  } catch (error) {
    storedTeachers = [];
  }

  if (storedTeachers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="py-4 text-center text-gray-400 italic">No registered faculty records found for payroll. Add teachers via the Teacher Directory.</td></tr>`;
    return;
  }

  storedTeachers.forEach(t => {
    try {
      const teacherId = getTeacherIdCandidates(t)[0] || '';
      const teacherName = getTeacherNameCandidates(t)[0] || 'Teacher';
      const savedProfile = resolveTeacherPayrollProfile(t, teacherName);
      const sourceRecord = savedProfile || t;

      let teacherProfileOverride = null;
      if (teacherId) {
        try {
          teacherProfileOverride = JSON.parse(localStorage.getItem(`les_teacher_profile_${teacherId}`) || 'null');
        } catch (_) {
          teacherProfileOverride = null;
        }
      }

      const position = String(
        t.position ||
        teacherProfileOverride?.position ||
        savedProfile?.position ||
        'Faculty Teacher'
      ).trim();

      const salaryGradeDisplay = String(
        t.salaryGrade ||
        teacherProfileOverride?.salaryGrade ||
        savedProfile?.paygrade ||
        savedProfile?.salaryGrade ||
        'SG-11 / Step 1 (₱31,705.00)'
      ).trim();

      const hasCustomDeductions = PAYROLL_DEDUCTION_KEYS.some(
        key => sourceRecord[key] !== undefined && sourceRecord[key] !== null && sourceRecord[key] !== ''
      );

      const basicSalary =
        safeParseAmount(sourceRecord.basicSalary ?? sourceRecord.grossSalary) ||
        safeParseAmount(FALLBACK_PAYROLL_DEFAULTS.grossPay) ||
        31705;

      const totalDeductions = hasCustomDeductions
        ? +PAYROLL_DEDUCTION_KEYS.reduce((sum, key) => sum + safeParseAmount(sourceRecord[key]), 0).toFixed(2)
        : safeParseAmount(sourceRecord.totalDeductions ?? sourceRecord.deductions ?? 0);

      const allowances = safeParseAmount(sourceRecord.allowances ?? FALLBACK_PAYROLL_DEFAULTS.allowances);
      const netPay = +(basicSalary + allowances - totalDeductions).toFixed(2);

      const tr = document.createElement('tr');
      tr.className = 'hover:bg-white/60 border-b border-gray-200 text-xs';
      tr.innerHTML = `
        <td class="py-3.5">
          <p class="font-bold text-slate-900">${safeEscapeHtml(teacherName)}</p>
          <p class="text-[10px] text-gray-500">${safeEscapeHtml(teacherId)} • ${safeEscapeHtml(position)}</p>
        </td>
        <td>${safeEscapeHtml(salaryGradeDisplay)}</td>
        <td class="font-bold text-slate-800">${safeFormatPeso(basicSalary)}</td>
        <td class="text-red-600 font-bold">${safeFormatPeso(totalDeductions)}</td>
        <td class="text-emerald-600 font-black">${safeFormatPeso(netPay)}</td>
        <td class="text-right space-x-2">
          <button
            type="button"
            data-teacher-id="${safeEscapeHtml(teacherId)}"
            data-teacher-name="${safeEscapeHtml(teacherName)}"
            data-salary-grade="${safeEscapeHtml(salaryGradeDisplay)}"
            onclick="openAdminSalaryAdjustModal(this.dataset.teacherId, this.dataset.teacherName, this.dataset.salaryGrade)"
            class="text-blue-600 font-bold hover:underline"
          >
            <i class="fa-solid fa-pen-to-square mr-1"></i> Edit Deductions
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    } catch (rowErr) {
      console.warn('Skipped payroll row due to error:', rowErr);
    }
  });
}

function renderTeacherPayroll() {
  const sessionUser =
    typeof getActiveSessionUser === 'function'
      ? getActiveSessionUser() || {}
      : JSON.parse(localStorage.getItem('les_current_user') || '{}') || {};

  const currentUserId = String(
    sessionUser.id ||
      sessionUser.teacherId ||
      sessionUser.employeeId ||
      sessionUser.employee_id ||
      sessionUser.depedId ||
      window.currentLoggedTeacherId ||
      ''
  ).trim();

  const currentUserName = String(
    sessionUser.name ||
      sessionUser.fullName ||
      sessionUser.fullname ||
      sessionUser.teacherName ||
      ''
  ).trim();

  let matchedTeacher = null;
  try {
    const teachersList = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    if (Array.isArray(teachersList)) {
      matchedTeacher =
        teachersList.find(t => doesRecordMatchTeacher(t, currentUserId, currentUserName)) || null;
    }
  } catch (error) {
    matchedTeacher = null;
  }

  const savedProfile = resolveTeacherPayrollProfile(
    matchedTeacher || currentUserId,
    currentUserName || getTeacherNameCandidates(matchedTeacher)[0] || ''
  );

  const activeProfile = savedProfile || {};
  const hasSavedProfile = Object.keys(activeProfile).length > 0;

  const sessionMatchesTarget =
    (currentUserId && getTeacherIdCandidates(sessionUser).some(v => v.toLowerCase() === currentUserId.toLowerCase())) ||
    (!currentUserId && currentUserName && getTeacherNameCandidates(sessionUser).some(v => v.toLowerCase() === currentUserName.toLowerCase()));
  const safeSession = sessionMatchesTarget ? sessionUser : {};

  let gsisLife = safeParseAmount(activeProfile.gsisLife ?? matchedTeacher?.gsisLife ?? safeSession.gsisLife ?? 0);
  let philhealth = safeParseAmount(activeProfile.philhealth ?? matchedTeacher?.philhealth ?? safeSession.philhealth ?? 0);
  let pagibig = safeParseAmount(activeProfile.pagibig ?? matchedTeacher?.pagibig ?? safeSession.pagibig ?? 0);
  let bir = safeParseAmount(activeProfile.bir ?? matchedTeacher?.bir ?? safeSession.bir ?? 0);
  let gsisEduLoan = safeParseAmount(activeProfile.gsisEduLoan ?? matchedTeacher?.gsisEduLoan ?? safeSession.gsisEduLoan ?? 0);

  const itemizedDeductions = +(gsisLife + philhealth + pagibig + bir + gsisEduLoan).toFixed(2);
  const hasAnyItemizedDeduction = PAYROLL_DEDUCTION_KEYS.some(
    key =>
      (activeProfile[key] !== undefined && activeProfile[key] !== null && activeProfile[key] !== '') ||
      (matchedTeacher && matchedTeacher[key] !== undefined && matchedTeacher[key] !== null && matchedTeacher[key] !== '')
  );

  const basicSalary = hasSavedProfile
    ? safeParseAmount(
        activeProfile.basicSalary ??
          activeProfile.grossSalary ??
          matchedTeacher?.basicSalary ??
          matchedTeacher?.grossSalary ??
          FALLBACK_PAYROLL_DEFAULTS.grossPay
      )
    : safeParseAmount(
        matchedTeacher?.basicSalary ??
          matchedTeacher?.grossSalary ??
          safeSession.grossPay ??
          FALLBACK_PAYROLL_DEFAULTS.grossPay
      );

  const allowances = safeParseAmount(
    activeProfile.allowances ?? matchedTeacher?.allowances ?? safeSession.allowances ?? FALLBACK_PAYROLL_DEFAULTS.allowances
  );

  const grossPay = +(basicSalary + allowances).toFixed(2);

  const rawTotalDeductions = hasAnyItemizedDeduction
    ? itemizedDeductions
    : safeParseAmount(
        activeProfile.totalDeductions ??
          activeProfile.deductions ??
          matchedTeacher?.totalDeductions ??
          matchedTeacher?.deductions ??
          safeSession.deductions ??
          FALLBACK_PAYROLL_DEFAULTS.deductions
      );

  const totalDeductions = +rawTotalDeductions.toFixed(2);

  if (!hasAnyItemizedDeduction && totalDeductions > 0) {
    gsisLife = totalDeductions;
  }

  const netPay = +(grossPay - totalDeductions).toFixed(2);

  const periodLabel =
    activeProfile.periodLabel ||
    matchedTeacher?.periodLabel ||
    safeSession.periodLabel ||
    FALLBACK_PAYROLL_DEFAULTS.periodLabel;

  const teacherDisplayName =
    activeProfile.teacherName ||
    getTeacherNameCandidates(matchedTeacher)[0] ||
    currentUserName ||
    'Teacher User';

  const teacherContext = getActiveTeacherContextRecord();
  const paygradeLabel =
    activeProfile.paygrade ||
    activeProfile.salaryGrade ||
    matchedTeacher?.paygrade ||
    matchedTeacher?.salaryGrade ||
    safeSession.paygrade ||
    safeSession.salaryGrade ||
    teacherContext.salaryGrade ||
    'SG 11';

  const setTextForIds = (ids, text) => {
    ids.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    });
  };

  setTextForIds(['payroll-period', 'teacherPortalPeriod'], periodLabel);
  setTextForIds(['payroll-teacher-name', 'teacherPortalName'], teacherDisplayName);
  setTextForIds(['payroll-paygrade', 'teacherPortalPaygrade'], paygradeLabel);

  setTextForIds(['payroll-basic-pay', 'teacherPortalBasicPay'], safeFormatPeso(basicSalary));
  setTextForIds(['payroll-allowances', 'teacherPortalAllowances'], safeFormatPeso(allowances));
  setTextForIds(['payroll-gross', 'teacherPortalGross'], safeFormatPeso(grossPay));
  setTextForIds(['payroll-deductions', 'teacherPortalTotalDeductions'], safeFormatPeso(totalDeductions));
  setTextForIds(['payroll-net', 'teacherPortalNetPay'], safeFormatPeso(netPay));
  setTextForIds(['teacherPortalFooterTotal'], safeFormatPeso(totalDeductions));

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
        <td class="p-3 font-bold text-gray-900">${safeEscapeHtml(item)}</td>
        <td class="p-3 text-gray-500">${safeEscapeHtml(classification)}</td>
        <td class="p-3 text-right text-gray-900 font-bold">${safeFormatPeso(amount)}</td>
      </tr>
    `
      )
      .join('');
  }
}
window.renderTeacherPortalPayroll = renderTeacherPayroll;
window.renderTeacherPayroll = renderTeacherPayroll;
window.renderAdminPayrollTable = renderAdminPayrollTable;
window.switchAdminPayrollTab = switchAdminPayrollTab;

function downloadOfficialPayslipPDF() {
  const getText = (ids, fallback = '—') => {
    for (const id of ids) {
      const el = document.getElementById(id);
      const val = el ? String(el.textContent || '').trim() : '';
      if (val) return val;
    }
    return fallback;
  };

  const period = getText(['payroll-period', 'teacherPortalPeriod'], FALLBACK_PAYROLL_DEFAULTS.periodLabel);
  const teacherName = getText(
    ['payroll-teacher-name', 'teacherPortalName', 'header-teacher-name', 'teacher-portal-name'],
    'Teacher User'
  );
  const paygrade = getText(['payroll-paygrade', 'teacherPortalPaygrade'], 'SG-11 / Step 1');
  const grossSalary = getText(['payroll-gross', 'teacherPortalGross'], safeFormatPeso(FALLBACK_PAYROLL_DEFAULTS.grossPay));
  const totalDeductions = getText(
    ['payroll-deductions', 'teacherPortalTotalDeductions'],
    safeFormatPeso(FALLBACK_PAYROLL_DEFAULTS.deductions)
  );
  const netPay = getText(['payroll-net', 'teacherPortalNetPay'], safeFormatPeso(FALLBACK_PAYROLL_DEFAULTS.grossPay));

  const deductionRows = [];
  const tbody = document.getElementById('teacherPortalDeductionsTable');
  if (tbody) {
    tbody.querySelectorAll('tr').forEach(tr => {
      const cells = tr.querySelectorAll('td');
      if (cells.length >= 3) {
        deductionRows.push({
          item: String(cells[0].textContent || '').trim(),
          classification: String(cells[1].textContent || '').trim(),
          amount: String(cells[2].textContent || '').trim()
        });
      }
    });
  }

  if (deductionRows.length === 0) {
    [
      ['GSIS Life & Retirement (9%)', 'Statutory Obligation', 'PHP 0.00'],
      ['PhilHealth Contribution', 'Statutory Obligation', 'PHP 0.00'],
      ['Pag-IBIG Contribution', 'Statutory Obligation', 'PHP 0.00'],
      ['BIR Withholding Tax', 'Statutory Obligation', 'PHP 0.00'],
      ['GSIS Educational Loan', 'Other Deductions / Loan', 'PHP 0.00']
    ].forEach(([item, classification, amount]) => deductionRows.push({ item, classification, amount }));
  }

  const pdfSafe = str =>
    String(str ?? '')
      .replace(/₱/g, 'PHP ')
      .replace(/•/g, '-')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');

  const lines = [];
  const addText = (x, y, text, font = 'F1', size = 10) => {
    lines.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Td (${pdfSafe(text)}) Tj ET`);
  };
  const addLine = (x1, y1, x2, y2, width = 0.8) => {
    lines.push(`${width} w ${x1} ${y1} m ${x2} ${y2} l S`);
  };
  const addBox = (x, y, w, h, fillGray = null) => {
    if (fillGray !== null) {
      lines.push(`${fillGray} g ${x} ${y} ${w} ${h} re f 0 g`);
    }
    lines.push(`0.7 w ${x} ${y} ${w} ${h} re S`);
  };

  addText(45, 745, 'LONGOS ELEMENTARY SCHOOL', 'F2', 16);
  addText(45, 727, 'OFFICIAL MONTHLY PAYSLIP & DEDUCTIONS STATEMENT', 'F1', 10);
  addLine(45, 717, 567, 717, 1.2);

  addText(45, 697, `Teacher Name: ${teacherName}`, 'F2', 10);
  addText(340, 697, `Paygrade: ${paygrade}`, 'F2', 10);
  addText(45, 681, `Payroll Period: ${period}`, 'F1', 10);
  addText(340, 681, 'Status: Active', 'F1', 10);

  addBox(45, 610, 165, 52, 0.96);
  addText(55, 644, 'GROSS SALARY', 'F2', 8);
  addText(55, 622, grossSalary, 'F2', 12);

  addBox(223, 610, 165, 52, 0.96);
  addText(233, 644, 'TOTAL DEDUCTIONS', 'F2', 8);
  addText(233, 622, totalDeductions, 'F2', 12);

  addBox(401, 610, 166, 52, 0.99);
  addText(411, 644, 'NET TAKE-HOME PAY', 'F2', 8);
  addText(411, 622, netPay, 'F2', 12);

  addText(45, 582, 'STATUTORY & OTHER DEDUCTIONS BREAKDOWN', 'F2', 10);
  addBox(45, 554, 522, 22, 0.92);
  addText(53, 561, 'DEDUCTION ITEM', 'F2', 9);
  addText(285, 561, 'CLASSIFICATION', 'F2', 9);
  addText(475, 561, 'AMOUNT', 'F2', 9);

  let rowY = 532;
  deductionRows.forEach(r => {
    addBox(45, rowY - 6, 522, 22, null);
    addText(53, rowY + 1, r.item, 'F1', 9);
    addText(285, rowY + 1, r.classification, 'F1', 9);
    addText(475, rowY + 1, r.amount, 'F2', 9);
    rowY -= 22;
  });

  addBox(45, rowY - 6, 522, 24, 0.95);
  addText(53, rowY + 2, 'TOTAL STATUTORY & OTHER DEDUCTIONS', 'F2', 9);
  addText(475, rowY + 2, totalDeductions, 'F2', 10);

  addText(45, 110, 'Generated electronically from Longos ES Teacher Portal.', 'F1', 8);
  addText(380, 75, '______________________________', 'F1', 9);
  addText(395, 62, 'School Cashier / Principal', 'F1', 9);

  const streamContent = lines.join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach(obj => {
    offsets.push(pdf.length);
    pdf += obj;
  });

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  const blob = new Blob([pdf], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const safeSlug = String(teacherName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'teacher';
  const link = document.createElement('a');
  link.href = url;
  link.download = `payslip-${safeSlug}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function viewPayslipPDF(period) {
  alert(`Opening Official Payslip PDF archive for ${period}...`);
}

function printSchoolPayrollReport() {
  const storedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
  if (!Array.isArray(storedTeachers) || storedTeachers.length === 0) {
    alert('No faculty records available to print.');
    return;
  }

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert('Print the Payroll report.');
    return;
  }

  let htmlContent = `
    <html>
      <head>
        <title>Longos Elementary School - Faculty Payroll Summary</title>
        <style>
          @page { size: letter; margin: 0.5in; }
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
          <p><strong>Period:</strong> ${safeEscapeHtml(FALLBACK_PAYROLL_DEFAULTS.periodLabel)}</p>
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
    const teacherId = getTeacherIdCandidates(t)[0] || '';
    const teacherName = getTeacherNameCandidates(t)[0] || '';
    const savedProfile = resolveTeacherPayrollProfile(t, teacherName);
    const src = savedProfile || t;

    const sumDeductions = +PAYROLL_DEDUCTION_KEYS.reduce((acc, k) => acc + safeParseAmount(src[k]), 0).toFixed(2);
    const hasItemized = PAYROLL_DEDUCTION_KEYS.some(
      k => src[k] !== undefined && src[k] !== null && src[k] !== ''
    );

    const basicVal = safeParseAmount(src.basicSalary ?? src.grossSalary ?? FALLBACK_PAYROLL_DEFAULTS.grossPay);
    const allowancesVal = safeParseAmount(src.allowances ?? FALLBACK_PAYROLL_DEFAULTS.allowances);
    const dedVal = hasItemized
      ? sumDeductions
      : src.totalDeductions !== undefined && src.totalDeductions !== null
        ? safeParseAmount(src.totalDeductions)
        : safeParseAmount(FALLBACK_PAYROLL_DEFAULTS.deductions);
    const netVal = +(basicVal + allowancesVal - dedVal).toFixed(2);

    htmlContent += `
      <tr>
        <td>${safeEscapeHtml(teacherId)}</td>
        <td><b>${safeEscapeHtml(teacherName)}</b></td>
        <td>${safeEscapeHtml(t.position || '')}</td>
        <td>${safeEscapeHtml(src.paygrade || src.salaryGrade || t.salaryGrade || 'SG-11 / Step 1')}</td>
        <td>${safeFormatPeso(basicVal)}</td>
        <td>${safeFormatPeso(dedVal)}</td>
        <td><b>${safeFormatPeso(netVal)}</b></td>
      </tr>
    `;
  });

  htmlContent += `
          </tbody>
        </table>
        <div class="footer">
          <div><p>Prepared by:</p><br><br><p><b>School Cashier / Administrative Officer</b></p></div>
          <div><p>Approved by:</p><br><br><p><b>School Principal</b></p></div>
        </div>
      </body>
    </html>
  `;

  printWindow.document.write(htmlContent);
  printWindow.document.close();
  printWindow.onload = function () {
    printWindow.focus();
    printWindow.print();
  };
}

function downloadPersonnelRoster() {
  let storedTeachers = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    storedTeachers = Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error('Failed to parse les_teachers:', error);
    storedTeachers = [];
  }

  if (storedTeachers.length === 0) {
    alert('No teacher records available to download in the directory roster.');
    return;
  }

  const pdfSafe = str =>
    String(str ?? '')
      .replace(/₱/g, 'PHP ')
      .replace(/•/g, '-')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');

  const truncateText = (str, maxLen) => {
    const clean = String(str ?? '').trim();
    if (clean.length <= maxLen) return clean;
    return clean.slice(0, Math.max(0, maxLen - 3)) + '...';
  };

  const lines = [];
  const addText = (x, y, text, font = 'F1', size = 9) => {
    lines.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Td (${pdfSafe(text)}) Tj ET`);
  };
  const addLine = (x1, y1, x2, y2, width = 0.8) => {
    lines.push(`${width} w ${x1} ${y1} m ${x2} ${y2} l S`);
  };
  const addBox = (x, y, w, h, fillGray = null) => {
    if (fillGray !== null) {
      lines.push(`${fillGray} g ${x} ${y} ${w} ${h} re f 0 g`);
    }
    lines.push(`0.7 w ${x} ${y} ${w} ${h} re S`);
  };

  // Header
  addText(45, 745, 'LONGOS ELEMENTARY SCHOOL MANAGEMENT SYSTEM', 'F2', 14);
  addText(45, 728, 'OFFICIAL FACULTY & STAFF DIRECTORY ROSTER', 'F1', 10);
  addText(45, 713, `Total Registered Teachers: ${storedTeachers.length}`, 'F1', 9);
  addLine(45, 704, 567, 704, 1.2);

  // Table Header
  addBox(45, 676, 522, 20, 0.92);
  addText(52, 683, 'EMP ID', 'F2', 8);
  addText(105, 683, 'FULL NAME', 'F2', 8);
  addText(235, 683, 'POSITION / RANK', 'F2', 8);
  addText(375, 683, 'STATION', 'F2', 8);
  addText(495, 683, 'STATUS', 'F2', 8);

  // Table Rows
  let rowY = 656;
  storedTeachers.forEach(t => {
    if (!t || typeof t !== 'object') return;
    if (rowY < 140) return;

    const teacherId =
      typeof getTeacherIdCandidates === 'function'
        ? (getTeacherIdCandidates(t)[0] || '')
        : String(t.id || t.employee_id || t.teacherId || t.depedId || '').trim();
    const teacherName =
      typeof getTeacherNameCandidates === 'function'
        ? (getTeacherNameCandidates(t)[0] || '')
        : String(t.fullname || t.fullName || t.name || '').trim();
    const position = String(t.position || t.salaryGrade || '').trim();
    const station = String(t.station || 'Longos Elementary School').trim();
    const status = String(t.status || 'ACTIVE').trim();

    addBox(45, rowY - 5, 522, 20, null);
    addText(52, rowY + 1, truncateText(teacherId, 8), 'F2', 8);
    addText(105, rowY + 1, truncateText(teacherName, 22), 'F2', 8);
    addText(235, rowY + 1, truncateText(position, 25), 'F1', 8);
    addText(375, rowY + 1, truncateText(station, 21), 'F1', 8);
    addText(495, rowY + 1, truncateText(status, 11), 'F2', 8);

    rowY -= 20;
  });

  // Footer
  addText(45, 105, 'Generated electronically from Longos ES Management System.', 'F1', 8);
  addText(45, 72, '______________________________', 'F1', 9);
  addText(45, 59, 'Administrative Officer / HR Personnel', 'F1', 8);
  addText(365, 72, '______________________________', 'F1', 9);
  addText(365, 59, 'School Principal', 'F1', 8);

  const streamContent = lines.join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach(obj => {
    offsets.push(pdf.length);
    pdf += obj;
  });

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  const blob = new Blob([pdf], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'longos-es-personnel-roster.pdf';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printPersonnelRoster() {
  downloadPersonnelRoster();
}

window.downloadPersonnelRoster = downloadPersonnelRoster;
window.printPersonnelRoster = printPersonnelRoster;

// ==================== DEDUCTION MANAGEMENT ====================
function getGradeSalaryFromSelect(selectEl) {
  if (!selectEl) return safeParseAmount(FALLBACK_PAYROLL_DEFAULTS.grossPay) || 31705;
  const opt = selectEl.selectedOptions?.[0] || selectEl.options?.[selectEl.selectedIndex];
  const fromAttr = safeParseAmount(opt?.getAttribute('data-salary'));
  if (fromAttr > 0) return fromAttr;
  const match = String(selectEl.value || '').match(/₱([\d,]+(?:\.\d{1,2})?)/);
  return match ? safeParseAmount(match[1]) : (safeParseAmount(FALLBACK_PAYROLL_DEFAULTS.grossPay) || 31705);
}

function openAdminSalaryAdjustModal(teacherId, teacherName, grade) {
  const modal = document.getElementById('adminSalaryAdjustModal');
  if (!modal) return;

  let storedTeachers = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    storedTeachers = Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    storedTeachers = [];
  }

  const cleanId = String(teacherId || '').trim();
  const cleanName = String(teacherName || '').trim();

  const currentTeacher =
    storedTeachers.find(t => doesRecordMatchTeacher(t, cleanId, cleanName)) || null;

  const savedProfile = resolveTeacherPayrollProfile(currentTeacher || cleanId, cleanName) || {};

  const resolvedId = String(
    cleanId ||
      savedProfile.teacherId ||
      getTeacherIdCandidates(currentTeacher)[0] ||
      cleanName ||
      'T-001'
  ).trim();

  const resolvedName = String(
    cleanName ||
      savedProfile.teacherName ||
      getTeacherNameCandidates(currentTeacher)[0] ||
      'Teacher User'
  ).trim();

  const resolvedGrade = String(
    savedProfile.paygrade ||
      savedProfile.salaryGrade ||
      grade ||
      currentTeacher?.salaryGrade ||
      currentTeacher?.paygrade ||
      'SG-11 / Step 1 (₱31,705.00)'
  ).trim();

  const idInput = document.getElementById('adjustTeacherId');
  const nameEl = document.getElementById('adjustTeacherName');
  const gradeDisplayEl = document.getElementById('adjustSalaryGradeDisplay');
  const gradeSelect = document.getElementById('inputSalaryGrade');

  if (idInput) idInput.value = resolvedId;
  if (nameEl) nameEl.textContent = resolvedName;
  if (gradeDisplayEl) gradeDisplayEl.textContent = resolvedGrade;

  if (gradeSelect) {
    const matchedOpt = Array.from(gradeSelect.options).find(
      opt =>
        opt.value === resolvedGrade ||
        opt.value.toLowerCase().startsWith(resolvedGrade.split(' (')[0].toLowerCase())
    );
    if (matchedOpt) {
      gradeSelect.value = matchedOpt.value;
    } else if (resolvedGrade) {
      const salVal = safeParseAmount(
        savedProfile.basicSalary ?? savedProfile.grossSalary ?? FALLBACK_PAYROLL_DEFAULTS.grossPay ?? 31705
      );
      const customOpt = document.createElement('option');
      customOpt.value = resolvedGrade;
      customOpt.setAttribute('data-salary', String(salVal));
      customOpt.textContent = resolvedGrade;
      gradeSelect.prepend(customOpt);
      gradeSelect.value = resolvedGrade;
    }
  }

  const setNumInput = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = safeParseAmount(val);
  };

  setNumInput('inputGsisLife', savedProfile.gsisLife ?? currentTeacher?.gsisLife ?? 0);
  setNumInput('inputPhilhealth', savedProfile.philhealth ?? currentTeacher?.philhealth ?? 0);
  setNumInput('inputPagibig', savedProfile.pagibig ?? currentTeacher?.pagibig ?? 0);
  setNumInput('inputBir', savedProfile.bir ?? currentTeacher?.bir ?? 0);
  setNumInput('inputGsisEduLoan', savedProfile.gsisEduLoan ?? currentTeacher?.gsisEduLoan ?? 0);

  calculateLiveDeductions();
  modal.classList.remove('hidden');
}

function closeAdminSalaryAdjustModal() {
  const modal = document.getElementById('adminSalaryAdjustModal');
  if (modal) modal.classList.add('hidden');
}

function handleSaveSalaryAdjust(event) {
  if (event) event.preventDefault();

  try {
    const teacherId = String(document.getElementById('adjustTeacherId')?.value || 'T-001').trim();
    const teacherName = String(document.getElementById('adjustTeacherName')?.textContent || 'Teacher User').trim();
    const gradeSelect = document.getElementById('inputSalaryGrade');

    if (!gradeSelect) {
      alert('Error: Salary grade element not found.');
      return;
    }

    const selectedOption = gradeSelect.options[gradeSelect.selectedIndex];
    const paygradeLabel = selectedOption ? selectedOption.value : 'SG-11 / Step 1 (₱31,705.00)';
    const basicSalary = getGradeSalaryFromSelect(gradeSelect);

    const gsisLife = safeParseAmount(document.getElementById('inputGsisLife')?.value);
    const philhealth = safeParseAmount(document.getElementById('inputPhilhealth')?.value);
    const pagibig = safeParseAmount(document.getElementById('inputPagibig')?.value);
    const bir = safeParseAmount(document.getElementById('inputBir')?.value);
    const gsisEduLoan = safeParseAmount(document.getElementById('inputGsisEduLoan')?.value);

    const totalDeductions = +(gsisLife + philhealth + pagibig + bir + gsisEduLoan).toFixed(2);
    const existingProfile = resolveTeacherPayrollProfile(teacherId, teacherName) || {};
    const allowances = safeParseAmount(existingProfile.allowances ?? FALLBACK_PAYROLL_DEFAULTS.allowances);
    const netPay = +(basicSalary + allowances - totalDeductions).toFixed(2);

    const savedProfile = saveTeacherPayrollProfile(teacherId || teacherName, {
      ...existingProfile,
      teacherId: teacherId || teacherName,
      teacherName,
      paygrade: paygradeLabel,
      salaryGrade: paygradeLabel,
      basicSalary,
      grossSalary: basicSalary + allowances,
      allowances,
      gsisLife,
      philhealth,
      pagibig,
      bir,
      gsisEduLoan,
      totalDeductions,
      deductions: totalDeductions,
      netPay
    });

    try {
      const storedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
      if (Array.isArray(storedTeachers) && savedProfile) {
        const updatedTeachers = storedTeachers.map(t => {
          if (!doesRecordMatchTeacher(t, savedProfile.teacherId, savedProfile.teacherName)) {
            return t;
          }

          return {
            ...t,
            salaryGrade: savedProfile.salaryGrade,
            paygrade: savedProfile.paygrade,
            basicSalary: savedProfile.basicSalary,
            grossSalary: savedProfile.grossSalary,
            allowances: savedProfile.allowances,
            gsisLife: savedProfile.gsisLife,
            philhealth: savedProfile.philhealth,
            pagibig: savedProfile.pagibig,
            bir: savedProfile.bir,
            gsisEduLoan: savedProfile.gsisEduLoan,
            totalDeductions: savedProfile.totalDeductions,
            netPay: savedProfile.netPay
          };
        });
        localStorage.setItem('les_teachers', JSON.stringify(updatedTeachers));
      }
    } catch (syncErr) {
      console.error('Failed to sync teacher record:', syncErr);
    }

    closeAdminSalaryAdjustModal();

    if (typeof renderAdminPayrollTable === 'function') {
      renderAdminPayrollTable();
    }
    if (typeof renderTeacherPayroll === 'function') {
      renderTeacherPayroll();
    }

    window.dispatchEvent(new CustomEvent('les:payroll-updated', { detail: savedProfile }));
    alert('Successfully saved and updated.');
  } catch (error) {
    console.error('Save error:', error);
    alert('Error saving adjustments.');
  }
}

function calculateLiveDeductions() {
  const gsisLife = safeParseAmount(document.getElementById('inputGsisLife')?.value);
  const philhealth = safeParseAmount(document.getElementById('inputPhilhealth')?.value);
  const pagibig = safeParseAmount(document.getElementById('inputPagibig')?.value);
  const bir = safeParseAmount(document.getElementById('inputBir')?.value);
  const gsisEduLoan = safeParseAmount(document.getElementById('inputGsisEduLoan')?.value);
  const totalDeductions = +(gsisLife + philhealth + pagibig + bir + gsisEduLoan).toFixed(2);

  const liveTotalEl = document.getElementById('liveTotalDeductions');
  if (liveTotalEl) {
    liveTotalEl.textContent = safeFormatPeso(totalDeductions);
  }

  const gradeSelect = document.getElementById('inputSalaryGrade');
  const selectedOption = gradeSelect ? gradeSelect.options[gradeSelect.selectedIndex] : null;
  const basicSalary = getGradeSalaryFromSelect(gradeSelect);
  const paygradeLabel = selectedOption ? selectedOption.value : 'SG-11 / Step 1 (₱31,705.00)';
  const netPay = +(basicSalary - totalDeductions).toFixed(2);

  const gradeDisplayEl = document.getElementById('adjustSalaryGradeDisplay');
  if (gradeDisplayEl && gradeSelect) {
    gradeDisplayEl.textContent = `${paygradeLabel} • Net: ${safeFormatPeso(netPay)}`;
  }

  // I-preview lang sa modal/teacher view kung naka-login ang teacher na ine-edit sa modal
  const modal = document.getElementById('adminSalaryAdjustModal');
  const isModalOpen = modal && !modal.classList.contains('hidden');
  if (!isModalOpen) return;

  const editingTeacherId = String(document.getElementById('adjustTeacherId')?.value || '').trim();
  const editingTeacherName = String(document.getElementById('adjustTeacherName')?.textContent || '').trim();

  const sessionUser =
    typeof getActiveSessionUser === 'function'
      ? getActiveSessionUser() || {}
      : JSON.parse(localStorage.getItem('les_current_user') || '{}') || {};

  const activeUserId = String(
    sessionUser.id ||
      sessionUser.teacherId ||
      sessionUser.employeeId ||
      sessionUser.employee_id ||
      sessionUser.depedId ||
      window.currentLoggedTeacherId ||
      ''
  ).trim();

  const activeUserName = String(
    sessionUser.name ||
      sessionUser.fullName ||
      sessionUser.fullname ||
      sessionUser.teacherName ||
      ''
  ).trim();

  const isSameLoggedTeacher =
    (editingTeacherId && activeUserId && editingTeacherId.toLowerCase() === activeUserId.toLowerCase()) ||
    (!editingTeacherId && editingTeacherName && activeUserName && editingTeacherName.toLowerCase() === activeUserName.toLowerCase());

  if (!isSameLoggedTeacher) return;

  const setText = (ids, value) => {
    ids
      .map(id => document.getElementById(id))
      .filter(Boolean)
      .forEach(element => {
        element.textContent = value;
      });
  };

  setText(['teacherPortalGross', 'payroll-gross'], safeFormatPeso(basicSalary));
  setText(['teacherPortalTotalDeductions', 'payroll-deductions'], safeFormatPeso(totalDeductions));
  setText(['teacherPortalNetPay', 'payroll-net'], safeFormatPeso(netPay));
  setText(['teacherPortalFooterTotal'], safeFormatPeso(totalDeductions));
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
    tableBody.innerHTML = rows
      .map(
        ([item, classification, amount]) => `
      <tr>
        <td class="p-3 font-bold text-gray-900">${safeEscapeHtml(item)}</td>
        <td class="p-3 text-gray-500">${safeEscapeHtml(classification)}</td>
        <td class="p-3 text-right text-gray-900 font-bold">${safeFormatPeso(amount)}</td>
      </tr>
    `
      )
      .join('');
  }
}

window.openAdminSalaryAdjustModal = openAdminSalaryAdjustModal;
window.closeAdminSalaryAdjustModal = closeAdminSalaryAdjustModal;
window.handleSaveSalaryAdjust = handleSaveSalaryAdjust;
window.calculateLiveDeductions = calculateLiveDeductions;

document.addEventListener('DOMContentLoaded', () => {
  if (typeof renderAdminPayrollTable === 'function') {
    renderAdminPayrollTable();
  }
  if (typeof renderTeacherPayroll === 'function') {
    renderTeacherPayroll();
  }
});

// ==================== LEAVE & SERVICE CREDITS ====================
function getActiveTeacherKey() {
  const active =
    window.currentUser ||
    (typeof currentUser !== 'undefined' ? currentUser : null) ||
    window.activeUser ||
    (() => {
      try {
        return JSON.parse(localStorage.getItem('les_current_user') || 'null');
      } catch (_) {
        return null;
      }
    })() ||
    {};

  return String(
    active.id ||
    active.employee_id ||
    active.depedId ||
    window.currentLoggedTeacherId ||
    ''
  ).trim();
}

function readLeaveRecordsSafe() {
  const keys = ['les_leave_applications', 'les_leave_requests'];
  const merged = [];
  const seen = new Set();

  keys.forEach((key) => {
    try {
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(list)) return;
      list.forEach((item, index) => {
        if (!item || typeof item !== 'object') return;
        const dedupeKey = String(
          item.id ||
          item.trackingId ||
          `${key}_${index}_${item.startDate || ''}`
        );
        if (seen.has(dedupeKey)) return;
        seen.add(dedupeKey);
        merged.push(item);
      });
    } catch (err) {
      console.error(`Failed to read ${key}:`, err);
    }
  });

  return merged;
}

function isLeaveOwnedByActiveTeacher(item, activeTeacherKey) {
  if (!activeTeacherKey || !item || typeof item !== 'object') return false;
  const recordOwnerKey = String(
    item.teacherId ||
    item.teacher_id ||
    item.employeeId ||
    item.employee_id ||
    item.depedId ||
    ''
  ).trim();

  return recordOwnerKey !== '' && recordOwnerKey === activeTeacherKey;
}

function getOwnTeacherLeaves() {
  const activeKey = getActiveTeacherKey();
  return readLeaveRecordsSafe().filter((item) =>
    isLeaveOwnedByActiveTeacher(item, activeKey)
  );
}

function getLeaveExplanationText(item) {
  if (!item || typeof item !== 'object') return 'No explanation provided.';
  const raw =
    item.reason ??
    item.explanation ??
    item.leaveReason ??
    item.remarksReason ??
    item.details ??
    '';
  const cleaned = String(raw).trim();
  return cleaned || 'No explanation provided.';
}

function getAllLeaveRecordsForAdmin() {
  const readList = key => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(parsed) ? parsed.filter(r => r && typeof r === 'object') : [];
    } catch (err) {
      return [];
    }
  };

  const merged = [];
  const seen = new Set();

  [...readList('les_leave_applications'), ...readList('les_leave_requests')].forEach((item, idx) => {
    const key = item.id
      ? String(item.id).trim()
      : `row_${idx}_${item.teacherId || ''}_${item.startDate || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(item);
  });

  return merged;
}

function renderAdminPendingLeaves() {
  const container = document.getElementById('admin-pending-leave-container');
  const badge = document.getElementById('pending-leave-badge');
  const btnPendingTab = document.getElementById('btn-ad-leave-pending');

  if (!container) return;
  container.innerHTML = '';

  const allLeaves = getAllLeaveRecordsForAdmin();
  const pendingList = allLeaves.filter(req => {
    const st = String(req.status || 'PENDING').trim().toUpperCase();
    return st === 'PENDING' || st.includes('PENDING');
  });

  if (badge) {
    badge.innerText = `${pendingList.length} Pending Request${pendingList.length === 1 ? '' : 's'}`;
  }

  if (btnPendingTab) {
    const isActive = !document.getElementById('ad-leave-tab-pending')?.classList.contains('hidden');
    btnPendingTab.className = isActive
      ? 'px-4 py-2 bg-brand-orange text-white rounded-lg transition shadow-sm'
      : 'px-4 py-2 bg-gray-200 text-gray-700 rounded-lg transition hover:bg-gray-300';
    btnPendingTab.innerText = `Pending Applications (${pendingList.length})`;
  }

  if (pendingList.length === 0) {
    container.innerHTML = `
      <div class="p-8 bg-white rounded-2xl border border-gray-300 shadow-sm text-center text-gray-400 italic">
        <i class="fa-solid fa-inbox text-3xl mb-2 text-gray-300"></i>
        <p>No pending leave applications requiring school head review.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = pendingList.map(req => {
    const safeId = escapeAdminRequestText(req.id ?? '');
    const safeTeacher = escapeAdminRequestText(req.teacherName || req.name || 'Teacher');
    const safeType = escapeAdminRequestText(req.type || req.leaveType || 'Leave');
    const safeDateRange = escapeAdminRequestText(
      req.dateRange ||
      (req.startDate && req.endDate ? `${req.startDate} to ${req.endDate}` : (req.startDate || req.endDate || 'N/A'))
    );
    const safeReason = escapeAdminRequestText(getLeaveExplanationText(req));
    const safeAttachment = req.attachmentName || req.attachment
      ? `<span class="text-xs font-medium text-indigo-600"><i class="fa-solid fa-paperclip mr-1"></i>${escapeAdminRequestText(req.attachmentName || req.attachment)}</span>`
      : `<span class="text-xs text-gray-400">No attachment</span>`;

    return `
      <div class="p-5 bg-white rounded-2xl border border-gray-200 shadow-sm space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="font-semibold text-gray-800">${safeTeacher}</h4>
            <p class="text-xs text-gray-500">${safeType} • ${safeDateRange}</p>
          </div>
          <span class="px-2.5 py-1 text-xs font-semibold rounded-full bg-amber-100 text-amber-800">Pending</span>
        </div>

        <div class="p-3 bg-gray-50 rounded-xl border border-gray-200">
          <p class="text-[11px] font-bold uppercase text-gray-500 mb-1">Reason / Explanation</p>
          <p class="text-sm text-gray-800 whitespace-pre-line break-words">${safeReason}</p>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
          <div>${safeAttachment}</div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              data-action="approve-pending-leave"
              data-leave-id="${safeId}"
              class="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition"
            >
              Approve
            </button>
            <button
              type="button"
              data-action="reject-pending-leave"
              data-leave-id="${safeId}"
              class="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 transition"
            >
              Reject
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function handleAdminLeaveAction(requestId, actionStatus) {
  const remarksInput = document.getElementById(`adminLeaveRemarks-${requestId}`);
  const remarks = remarksInput ? remarksInput.value.trim() : '';

  let leaveRequests = JSON.parse(localStorage.getItem('les_leave_requests')) || [];
  const reqIndex = leaveRequests.findIndex(r => r.id === requestId);

  if (reqIndex !== -1) {
    leaveRequests[reqIndex].status = actionStatus;
    leaveRequests[reqIndex].adminRemarks = remarks;
    localStorage.setItem('les_leave_requests', JSON.stringify(leaveRequests));
  }

  alert(`Leave request has been successfully ${actionStatus.toUpperCase()}!`);
  renderAdminPendingLeaves();
}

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

  const selectEl = document.getElementById('serviceCreditTeacherSelect');
  const teacherId = String(selectEl?.value || '').trim();
  const selectedOptionText = String(selectEl?.selectedOptions?.[0]?.textContent || '').trim();
  const creditType = document.getElementById('leaveCreditTypeSelect')?.value || 'serviceCredits';
  const adjustmentType = document.getElementById('creditAdjustmentTypeInput')?.value || 'Add';
  const amount = parseFloat(document.getElementById('creditDaysInput')?.value) || 0;
  const memoRef = document.getElementById('creditMemoInput')?.value.trim() || '';

  if (!teacherId) {
    alert('Please select a teacher from the dropdown.');
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0) {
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

  const readJsonSafe = (key, fallback) => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || 'null');
      return parsed !== null ? parsed : fallback;
    } catch (error) {
      return fallback;
    }
  };

  // Resolve canonical teacher id and name from les_teachers if available
  const teachersList = readJsonSafe('les_teachers', []);
  const matchedTeacher = Array.isArray(teachersList)
    ? teachersList.find(t => {
        if (!t || typeof t !== 'object') return false;
        const ids = [t.id, t.teacherId, t.employeeId, t.employee_id, t.depedId]
          .map(v => String(v || '').trim().toLowerCase())
          .filter(Boolean);
        const names = [t.fullname, t.fullName, t.name]
          .map(v => String(v || '').trim().toLowerCase())
          .filter(Boolean);
        const targetLower = teacherId.toLowerCase();
        const optLower = selectedOptionText.toLowerCase();
        return ids.includes(targetLower) || (optLower && names.includes(optLower));
      })
    : null;

  const canonicalTeacherId = String(matchedTeacher?.id || teacherId).trim();
  const teacherName = String(
    matchedTeacher?.fullname ||
      matchedTeacher?.fullName ||
      matchedTeacher?.name ||
      (selectedOptionText && !selectedOptionText.startsWith('--') ? selectedOptionText : '') ||
      canonicalTeacherId
  ).trim();

  let rawCredits = readJsonSafe('les_teacher_credits', {});
  if (!rawCredits || typeof rawCredits !== 'object' || Array.isArray(rawCredits)) {
    rawCredits = {};
  }

  // Migrate legacy flat structure only if it was never per-teacher mapped yet
  const isLegacyFlat =
    ['serviceCredits', 'sickLeave', 'spl', 'vacationLeave'].some(k =>
      Object.prototype.hasOwnProperty.call(rawCredits, k)
    ) && !rawCredits[canonicalTeacherId];

  const creditsMap = isLegacyFlat ? {} : { ...rawCredits };

  const defaultBucket = () => ({
    serviceCredits: 0,
    sickLeave: 0,
    spl: 0,
    vacationLeave: 0
  });

  const existingBucket =
    creditsMap[canonicalTeacherId] && typeof creditsMap[canonicalTeacherId] === 'object'
      ? { ...defaultBucket(), ...creditsMap[canonicalTeacherId] }
      : defaultBucket();

  const adding = adjustmentType.toLowerCase().includes('add');
  const currentCredits = Number(existingBucket[creditType]) || 0;
  existingBucket[creditType] = adding
    ? creditType === 'spl'
      ? Math.min(3, currentCredits + amount)
      : currentCredits + amount
    : Math.max(0, currentCredits - amount);

  existingBucket.teacherId = canonicalTeacherId;
  existingBucket.teacherName = teacherName;
  existingBucket.updatedAt = new Date().toISOString();

  creditsMap[canonicalTeacherId] = existingBucket;

  try {
    localStorage.setItem('les_teacher_credits', JSON.stringify(creditsMap));

    let notifications = readJsonSafe('les_teacher_notifications', []);
    if (!Array.isArray(notifications)) notifications = [];
    notifications.unshift({
      id: 'notif_credit_' + Date.now(),
      teacherId: canonicalTeacherId,
      teacherName,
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

  alert(`Successfully updated ${creditTypeLabels[creditType]} for ${teacherName}! Changes synced to Teacher Portal.`);
  event.target.reset();
  if (typeof populateServiceCreditTeacherSelect === 'function') populateServiceCreditTeacherSelect();
  if (typeof renderTeacherLeaveBalances === 'function') renderTeacherLeaveBalances();
  if (typeof renderTeacherDashboardNotifications === 'function') renderTeacherDashboardNotifications();
}

function getActiveTeacherCredits() {
  const defaultBucket = {
    serviceCredits: 0,
    sickLeave: 0,
    spl: 0,
    vacationLeave: 0
  };

  const identity =
    typeof getActiveTeacherIdentity === 'function'
      ? getActiveTeacherIdentity()
      : { id: '', name: '' };

  const activeId = String(identity.id || '').trim().toLowerCase();
  const activeName = String(identity.name || '').trim().toLowerCase();
  if (!activeId && !activeName) return defaultBucket;

  let creditsMap;
  try {
    creditsMap = JSON.parse(localStorage.getItem('les_teacher_credits') || '{}');
  } catch (err) {
    return defaultBucket;
  }
  if (!creditsMap || typeof creditsMap !== 'object' || Array.isArray(creditsMap)) {
    return defaultBucket;
  }

  // Direct key match first
  if (identity.id && creditsMap[identity.id] && typeof creditsMap[identity.id] === 'object') {
    return { ...defaultBucket, ...creditsMap[identity.id] };
  }

  // Fallback match by id or teacherName inside stored entries
  const matchedEntry = Object.entries(creditsMap).find(([key, bucket]) => {
    if (!bucket || typeof bucket !== 'object') return false;
    const keyLower = String(key || '').trim().toLowerCase();
    const bucketId = String(bucket.teacherId || bucket.id || '').trim().toLowerCase();
    const bucketName = String(bucket.teacherName || bucket.fullname || bucket.name || '').trim().toLowerCase();

    return (
      (activeId && (keyLower === activeId || bucketId === activeId)) ||
      (activeName && (keyLower === activeName || bucketName === activeName))
    );
  });

  return matchedEntry ? { ...defaultBucket, ...matchedEntry[1] } : defaultBucket;
}

function handlePostServiceCredit(event) {
  handleServiceCreditAdjustment(event);
}

function saveAdminCreditAdjustment(service, sick, spl, vacation) {
  const teacherId = String(
    document.getElementById('serviceCreditTeacherSelect')?.value ||
    (typeof getActiveTeacherKey === 'function' ? getActiveTeacherKey() : '') ||
    ''
  ).trim();

  if (!teacherId) {
    alert('Please select a teacher first.');
    return;
  }

  let creditsMap = {};
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teacher_credits') || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const isFlat = ['serviceCredits', 'sickLeave', 'spl', 'vacationLeave'].some(k =>
        Object.prototype.hasOwnProperty.call(parsed, k)
      ) && !parsed[teacherId];
      creditsMap = isFlat ? {} : { ...parsed };
    }
  } catch (_) {
    creditsMap = {};
  }

  creditsMap[teacherId] = {
    ...(creditsMap[teacherId] && typeof creditsMap[teacherId] === 'object' ? creditsMap[teacherId] : {}),
    teacherId,
    serviceCredits: parseFloat(service) || 0,
    sickLeave: parseFloat(sick) || 15,
    spl: parseInt(spl, 10) || 3,
    vacationLeave: parseFloat(vacation) || 15,
    updatedAt: new Date().toISOString()
  };

  localStorage.setItem('les_teacher_credits', JSON.stringify(creditsMap));
  if (typeof renderTeacherLeaveBalances === 'function') renderTeacherLeaveBalances();
  alert('Teacher Leave Credits updated successfully!');
}

function renderTeacherLeaveBalances() {
  const DEFAULT_LEAVE_CREDITS = {
    serviceCredits: 0,
    sickLeaveCredits: 0,
    splRemaining: 0,
    vacationCredits: 0
  };

  const identity =
    typeof getActiveTeacherIdentity === 'function'
      ? getActiveTeacherIdentity()
      : { id: '', name: '' };

  const activeId = String(identity.id || '').trim().toLowerCase();
  const activeName = String(identity.name || '').trim().toLowerCase();

  let rawCredits = {};
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teacher_credits') || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      rawCredits = parsed;
    }
  } catch (error) {
    rawCredits = {};
  }

  let matchedBucket = {};
  if (activeId || activeName) {
    if (identity.id && rawCredits[identity.id] && typeof rawCredits[identity.id] === 'object') {
      matchedBucket = rawCredits[identity.id];
    } else {
      const foundEntry = Object.entries(rawCredits).find(([key, val]) => {
        if (!val || typeof val !== 'object') return false;
        const keyLower = String(key || '').trim().toLowerCase();
        const bucketId = String(val.teacherId || val.id || '').trim().toLowerCase();
        const bucketName = String(val.teacherName || val.fullname || val.name || '').trim().toLowerCase();

        return (
          (activeId && (keyLower === activeId || bucketId === activeId)) ||
          (activeName && (keyLower === activeName || bucketName === activeName))
        );
      });
      matchedBucket = foundEntry ? foundEntry[1] : {};
    }
  }

  const teacherLeave = { ...DEFAULT_LEAVE_CREDITS, ...matchedBucket };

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

function renderAdminLeaveRequests() {
  const tbody =
    document.getElementById('admin-leave-table-body') ||
    document.getElementById('admin-leave-requests-tbody');

  if (typeof syncAdminLeaveCounters === 'function') syncAdminLeaveCounters();
  if (typeof updateAdminDashboardStats === 'function') updateAdminDashboardStats();
  if (!tbody) return;

  const merged = getAllLeaveRecordsForAdmin();

  if (!merged.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="p-8 text-center text-sm text-gray-400 italic">
          No leave applications recorded yet.
        </td>
      </tr>`;
    return;
  }

  tbody.innerHTML = merged.map(app => {
    const safeId = escapeAdminRequestText(app.id ?? '');
    const safeTeacher = escapeAdminRequestText(app.teacherName || app.name || 'Teacher');
    const safeType = escapeAdminRequestText(app.type || app.leaveType || 'Leave');
    const safeReason = escapeAdminRequestText(getLeaveExplanationText(app));
    const daysVal = app.days ?? app.daysCount ?? 1;
    const safeDays = escapeAdminRequestText(`${daysVal} ${Number(daysVal) > 1 ? 'Days' : 'Day'}`);
    const safeStart = escapeAdminRequestText(app.startDate || '');
    const safeEnd = escapeAdminRequestText(app.endDate || '');
    const rawStatus = String(app.status || 'PENDING SCHOOL HEAD REVIEW').trim();
    const safeStatus = escapeAdminRequestText(rawStatus);
    const safeAttachmentName = escapeAdminRequestText(app.attachmentName || app.attachment || 'View File');

    const dateLabel = safeStart && safeEnd
      ? `${safeStart} to ${safeEnd}`
      : (safeStart || safeEnd || 'Recent');

    const statusUpper = rawStatus.toUpperCase();
    const badgeClass = statusUpper === 'APPROVED'
      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
      : (statusUpper.includes('REJECT') || statusUpper.includes('DISAPPROV'))
        ? 'bg-rose-100 text-rose-800 border border-rose-200'
        : 'bg-amber-100 text-amber-800 border border-amber-200';

    const attachmentHtml = app.attachmentData
      ? `<button type="button" onclick="previewAttachment('${safeId}')" class="text-xs font-bold text-brand-orange hover:underline">${safeAttachmentName}</button>`
      : `<span class="text-xs text-gray-400">None</span>`;

    const isPending = typeof isPendingLeaveStatus === 'function'
      ? isPendingLeaveStatus(rawStatus)
      : statusUpper.includes('PENDING');

    const actionHtml = isPending
      ? `
        <div class="flex items-center justify-center gap-2">
          <button type="button" onclick="actionLeaveAdmin('${safeId}', 'APPROVED')" class="px-2.5 py-1 text-xs font-bold rounded bg-emerald-600 text-white hover:bg-emerald-700 transition">Approve</button>
          <button type="button" onclick="actionLeaveAdmin('${safeId}', 'DISAPPROVED')" class="px-2.5 py-1 text-xs font-bold rounded bg-rose-600 text-white hover:bg-rose-700 transition">Disapprove</button>
        </div>`
      : `<span class="text-[11px] text-gray-400 italic">Processed</span>`;

    return `
      <tr class="hover:bg-gray-50 transition align-top">
        <td class="p-3.5 border-r border-gray-200 font-bold text-slate-900">${safeTeacher}</td>
        <td class="p-3.5 border-r border-gray-200">
          <p class="font-bold text-slate-800">${safeType} <span class="text-gray-400 font-normal">(${safeDays})</span></p>
          <p class="text-[11px] text-gray-600 mt-1 whitespace-pre-line break-words"><span class="font-semibold text-gray-500">Explanation:</span> ${safeReason}</p>
        </td>
        <td class="p-3.5 border-r border-gray-200">${dateLabel}</td>
        <td class="p-3.5 border-r border-gray-200">${attachmentHtml}</td>
        <td class="p-3.5 border-r border-gray-200 text-center">
          <span class="px-2.5 py-1 text-[10px] font-black rounded-full uppercase ${badgeClass}">${safeStatus}</span>
        </td>
        <td class="p-3.5 text-center">${actionHtml}</td>
      </tr>`;
  }).join('');
}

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
  const applications = getAllLeaveRecordsForAdmin();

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
    card.className = 'p-4 bg-orange-50/40 rounded-xl border border-orange-200 flex justify-between items-start text-xs gap-3';

    const details = document.createElement('div');
    details.className = 'space-y-1 min-w-0';

    const heading = document.createElement('p');
    const teacher = document.createElement('strong');
    teacher.className = 'text-slate-900';
    teacher.textContent = app.teacherName || 'Teacher User';
    const leaveType = document.createElement('span');
    leaveType.className = 'text-brand-orange font-bold';
    leaveType.textContent = ` — ${app.type || app.leaveType || 'Leave'} (${app.days ?? app.daysCount ?? 1} Days)`;
    heading.append(teacher, leaveType);

    const dates = document.createElement('p');
    dates.className = 'text-gray-500';
    dates.textContent = `Dates: ${app.startDate || '—'} to ${app.endDate || '—'}`;

    const reasonEl = document.createElement('p');
    reasonEl.className = 'text-slate-700 bg-white/80 border border-orange-100 rounded-lg p-2 mt-1 whitespace-pre-line break-words';
    reasonEl.textContent = `Explanation: ${getLeaveExplanationText(app)}`;

    details.append(heading, dates, reasonEl);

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

function actionLeaveAdmin(id, status) {
  let remarks = '';
  if (status === 'DISAPPROVED') {
    remarks = prompt('Enter disapproval remarks for the applicant:', 'Exceeds allowable team absence limit.');
    if (remarks === null) return;
  } else {
    remarks = 'Approved by Principal Administrator.';
  }

  let applications;
  try {
    applications = JSON.parse(localStorage.getItem('les_leave_applications') || '[]');
  } catch (error) {
    applications = [];
  }
  if (!Array.isArray(applications)) applications = [];

  let matchedApp = null;
  applications = applications.map(app => {
    if (app.id !== id) return app;
    const updated = {
      ...app,
      status,
      remarks,
      approvedBy: `Principal Admin (${new Date().toLocaleDateString()})`
    };
    matchedApp = updated;
    return updated;
  });
  if (!matchedApp) return;

  try {
    localStorage.setItem('les_leave_applications', JSON.stringify(applications));
  } catch (error) {
    alert('The leave decision could not be saved.');
    return;
  }

  const app = matchedApp;
  const targetTeacherId = String(
    app?.teacherId ||
    app?.teacher_id ||
    app?.employeeId ||
    app?.employee_id ||
    app?.depedId ||
    ''
  ).trim();

  const notifItem = {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    teacherId: targetTeacherId,
    recipientId: targetTeacherId,
    title: status === 'APPROVED' ? 'Leave Application Approved' : 'Leave Application Disapproved',
    message: `Your leave request (${app.trackingId || app.id}) has been ${status.toLowerCase()}. Remarks: ${remarks}`,
    date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    read: false
  };

  let notifications;
  try {
    notifications = JSON.parse(localStorage.getItem('les_teacher_notifications') || '[]');
  } catch (error) {
    notifications = [];
  }
  if (!Array.isArray(notifications)) notifications = [];
  notifications.unshift(notifItem);
  localStorage.setItem('les_teacher_notifications', JSON.stringify(notifications));

  alert(`Application ${id} has been ${status.toLowerCase()}! Teacher notification sent.`);
  renderAdminLeaveRequests();
  renderAdminLeaveManagement();
  if (typeof renderTeacherDashboardNotifications === 'function') renderTeacherDashboardNotifications();
}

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

  const identity =
    typeof getActiveTeacherIdentity === 'function'
      ? getActiveTeacherIdentity()
      : { id: '', name: '', sessionUser: null };

  let baseUser =
    identity.sessionUser ||
    window.currentUser ||
    (typeof currentUser !== 'undefined' ? currentUser : null) ||
    {};

  if (!baseUser || typeof baseUser !== 'object') {
    try {
      baseUser = JSON.parse(localStorage.getItem('les_current_user') || '{}') || {};
    } catch (error) {
      baseUser = {};
    }
  }

  const resolvedId = String(
    identity.id ||
      baseUser.id ||
      baseUser.employee_id ||
      baseUser.depedId ||
      window.currentLoggedTeacherId ||
      ''
  ).trim();

  const resolvedName = String(
    identity.name ||
      baseUser.fullname ||
      baseUser.fullName ||
      baseUser.name ||
      ''
  ).trim();

  const user = {
    ...baseUser,
    id: baseUser.id || resolvedId,
    teacherId: resolvedId,
    employee_id: baseUser.employee_id || resolvedId,
    depedId: baseUser.depedId || resolvedId,
    fullname: baseUser.fullname || resolvedName,
    teacherName: resolvedName
  };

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
  const currentDate = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
  const file = fileInput?.files?.[0];

  const afterSaveRefresh = () => {
    if (typeof renderTeacherLeaveApplications === 'function') {
      renderTeacherLeaveApplications();
    }
    if (typeof updateTeacherPendingLeaveStat === 'function') {
      updateTeacherPendingLeaveStat();
    }
    if (typeof renderTeacherDashboardNotifications === 'function') {
      renderTeacherDashboardNotifications();
    }
  };

  const save = (fileName = 'N/A', fileDataUrl = null) => {
    if (typeof saveLeaveRecord === 'function') {
      saveLeaveRecord(
        trackingId,
        user,
        leaveType,
        days,
        startDate,
        endDate,
        reason,
        fileName,
        fileDataUrl,
        currentDate,
        form
      );
    }
    afterSaveRefresh();
  };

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
  const safeUser = user && typeof user === 'object' ? user : {};
  const resolvedTeacherId = String(
    safeUser.teacherId ||
      safeUser.id ||
      safeUser.employee_id ||
      safeUser.depedId ||
      window.currentLoggedTeacherId ||
      ''
  ).trim();

  const resolvedEmployeeId = String(
    safeUser.employee_id ||
      safeUser.employeeId ||
      safeUser.depedId ||
      resolvedTeacherId
  ).trim();

  const resolvedTeacherName = String(
    safeUser.teacherName ||
      safeUser.name ||
      safeUser.fullName ||
      safeUser.fullname ||
      'Teacher User'
  ).trim();

  const newLeave = {
    id,
    teacherId: resolvedTeacherId,
    employee_id: resolvedEmployeeId,
    depedId: resolvedEmployeeId,
    teacherName: resolvedTeacherName,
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

  if (typeof closeFileLeaveModal === 'function') closeFileLeaveModal();
  if (form) form.reset();

  if (typeof renderTeacherLeaveView === 'function') renderTeacherLeaveView();
  if (typeof renderTeacherLeaveApplications === 'function') renderTeacherLeaveApplications();
  if (typeof updateTeacherPendingLeaveStat === 'function') updateTeacherPendingLeaveStat();
  if (typeof renderTeacherDashboardNotifications === 'function') renderTeacherDashboardNotifications();
  if (typeof renderAdminLeaveRequests === 'function') renderAdminLeaveRequests();
  if (typeof renderAdminLeaveManagement === 'function') renderAdminLeaveManagement();
}

function switchAdminLeaveTab(tabName) {
  const tabs = {
    pending: {
      pane: document.getElementById('admin-leave-content-pending') || document.getElementById('ad-leave-tab-pending'),
      button: document.getElementById('admin-tab-pending') || document.getElementById('btn-ad-leave-pending')
    },
    credits: {
      pane: document.getElementById('admin-leave-content-credits') || document.getElementById('ad-leave-tab-credits'),
      button: document.getElementById('admin-tab-credits') || document.getElementById('btn-ad-leave-credits')
    },
    calendar: {
      pane: document.getElementById('admin-leave-content-calendar') || document.getElementById('ad-leave-tab-calendar'),
      button: document.getElementById('admin-tab-calendar') || document.getElementById('btn-ad-leave-calendar')
    }
  };

  const activeTab = tabs[tabName] ? tabName : 'pending';
  const inactiveButtonClass = 'px-4 py-2 rounded-xl bg-gray-100 text-gray-700 font-bold hover:bg-gray-200 transition text-xs';
  const activeButtonClass = 'px-4 py-2 rounded-xl bg-brand-orange text-white font-bold transition shadow-sm text-xs';

  Object.entries(tabs).forEach(([name, tab]) => {
    if (tab.pane) tab.pane.classList.toggle('hidden', name !== activeTab);
    if (tab.button) tab.button.className = name === activeTab ? activeButtonClass : inactiveButtonClass;
  });

  if (activeTab === 'pending') {
    renderAdminPendingLeaves();
  } else if (activeTab === 'credits') {
    populateServiceCreditTeacherSelect();
  }
}

function renderTeacherLeaveView() {
  const container = document.getElementById('teacher-leave-applications-container');
  if (!container) return;

  const readJsonSafe = (key, fallback) => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || 'null');
      return parsed !== null ? parsed : fallback;
    } catch (error) {
      console.error(`Failed to read ${key}:`, error);
      return fallback;
    }
  };

  let savedApplications = readJsonSafe('les_leave_applications', null);
  if (!Array.isArray(savedApplications)) {
    savedApplications = [];
  }

  const activeIdentity =
    typeof getActiveTeacherIdentity === 'function'
      ? getActiveTeacherIdentity()
      : {};
  const fallbackIdentity =
    typeof getCurrentTeacherIdentity === 'function'
      ? getCurrentTeacherIdentity()
      : {};

  const rawId = String(activeIdentity.id || fallbackIdentity.teacherId || '').trim();
  const rawName = String(activeIdentity.name || fallbackIdentity.teacherName || '').trim();

  const teachersList = readJsonSafe('les_teachers', []);
  const matchedTeacherAccount = Array.isArray(teachersList)
    ? teachersList.find(t => {
        if (!t || typeof t !== 'object') return false;
        const tIds = [t.id, t.teacherId, t.employeeId, t.employee_id, t.depedId]
          .map(v => String(v || '').trim().toLowerCase())
          .filter(Boolean);
        const tNames = [t.fullname, t.fullName, t.name]
          .map(v => String(v || '').trim().toLowerCase())
          .filter(Boolean);

        return (
          (rawId && tIds.includes(rawId.toLowerCase())) ||
          (rawName && (tNames.includes(rawName.toLowerCase()) || tIds.includes(rawName.toLowerCase())))
        );
      })
    : null;

  const allowedIds = new Set(
    [
      rawId,
      fallbackIdentity.teacherId,
      matchedTeacherAccount?.id,
      matchedTeacherAccount?.teacherId,
      matchedTeacherAccount?.employeeId,
      matchedTeacherAccount?.employee_id,
      matchedTeacherAccount?.depedId
    ]
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const allowedNames = new Set(
    [
      rawName,
      fallbackIdentity.teacherName,
      matchedTeacherAccount?.fullname,
      matchedTeacherAccount?.fullName,
      matchedTeacherAccount?.name
    ]
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const hasIdentityFilter = allowedIds.size > 0 || allowedNames.size > 0;

  const myApplications = savedApplications.filter(app => {
    if (!app || typeof app !== 'object' || !hasIdentityFilter) return false;

    const appIds = [
      app.teacherId,
      app.teacher_id,
      app.employeeId,
      app.employee_id,
      app.depedId,
      app.userId
    ]
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean);

    const appNames = [
      app.teacherName,
      app.fullname,
      app.fullName,
      app.name
    ]
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean);

    if (appIds.some(idVal => allowedIds.has(idVal))) return true;
    if (appNames.some(nameVal => allowedNames.has(nameVal))) return true;
    return false;
  });

  container.replaceChildren();

  if (myApplications.length === 0) {
    container.innerHTML =
      '<div class="p-8 text-center text-gray-400 italic bg-white rounded-xl border border-gray-200">No active or past leave applications found. Click "File New Leave Request (CS Form 6)" to submit a request.</div>';
    return;
  }

  const escapeText = (val) => {
    if (typeof escapeAdminRequestText === 'function') return escapeAdminRequestText(val);
    if (typeof safeEscapeHtml === 'function') return safeEscapeHtml(val);
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  myApplications.forEach(app => {
    const status = String(app.status || 'PENDING SCHOOL HEAD REVIEW').toUpperCase();
    const statusColor =
      status === 'APPROVED'
        ? 'text-emerald-600'
        : ['DISAPPROVED', 'REJECTED'].includes(status)
        ? 'text-red-600'
        : 'text-amber-500';

    const daysVal = app.days ?? app.daysCount ?? 1;
    const daysLabel = `${daysVal} ${Number(daysVal) > 1 ? 'Days' : 'Day'}`;

    const card = document.createElement('article');
    card.className = 'border border-gray-300 rounded-2xl p-6 bg-white shadow-sm text-xs font-bold space-y-4';
    card.innerHTML = `
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="space-y-2">
          <div class="flex gap-2"><span class="text-slate-500 uppercase">Tracking ID:</span><span class="text-slate-900 font-extrabold">${escapeText(app.id || '')}</span></div>
          <div class="flex gap-2"><span class="text-slate-500 uppercase">Type &amp; Duration:</span><span class="text-brand-orange font-black">${escapeText(app.type || app.leaveType || 'Leave')} (${escapeText(daysLabel)})</span></div>
          <div class="flex gap-2"><span class="text-slate-500 uppercase">Inclusive Dates:</span><span class="text-slate-800">${escapeText(app.startDate || 'Recent')} to ${escapeText(app.endDate || 'Recent')}</span></div>
          <div class="flex gap-2"><span class="text-slate-500 uppercase">Status:</span><span class="${statusColor} font-black uppercase">${escapeText(status)}</span></div>
        </div>
        <div class="space-y-2">
          <div class="flex gap-2"><span class="text-slate-500 uppercase">Attachment:</span><span class="text-blue-600">${escapeText(app.attachment && app.attachment !== 'N/A' ? app.attachment : 'N/A')}</span></div>
          ${app.approvedBy ? `<div class="flex gap-2"><span class="text-slate-500 uppercase">Actioned By:</span><span class="text-emerald-700">${escapeText(app.approvedBy)}</span></div>` : ''}
          ${app.remarks ? `<div class="p-2 bg-red-50 rounded border border-red-200 text-red-700 text-[11px]"><strong>Remarks:</strong> ${escapeText(app.remarks)}</div>` : ''}
        </div>
      </div>
      <div class="flex flex-wrap gap-3 pt-2 border-t border-gray-100">
        <button type="button" class="leave-preview px-4 py-2 rounded-xl border border-gray-300 text-slate-800 font-bold hover:bg-gray-50 transition"><i class="fa-solid fa-file-pdf text-red-500 mr-1"></i> View CS Form 6 Preview</button>
        ${status === 'PENDING SCHOOL HEAD REVIEW' ? '<button type="button" class="leave-cancel px-4 py-2 rounded-xl border border-red-300 text-red-600 font-bold hover:bg-red-50 transition"><i class="fa-solid fa-ban mr-1"></i> Cancel Application</button>' : ''}
      </div>`;

    card.querySelector('.leave-preview').addEventListener('click', () => alert(`CS Form 6 Official Preview for ${app.id}`));
    const cancelButton = card.querySelector('.leave-cancel');
    if (cancelButton) {
      cancelButton.addEventListener('click', () => {
        if (typeof cancelLeaveApplication === 'function') {
          cancelLeaveApplication(app.id);
        }
      });
    }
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

// ==================== MEMOS, BROADCASTS & DASHBOARD ====================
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

function getBroadcastStorageKey(type = 'memo') {
  const normalized = String(type || 'memo').toLowerCase();
  if (normalized === 'activity' || normalized === 'activities') return 'les_activities';
  if (normalized === 'deliverable' || normalized === 'deliverables') return 'les_deliverables';
  return 'les_memos';
}

function refreshAllBroadcastViews() {
  if (typeof renderAdminMemos === 'function') renderAdminMemos();
  if (typeof renderTeacherMemos === 'function') renderTeacherMemos();
  if (typeof renderModalMemos === 'function') renderModalMemos();
  if (typeof renderTeacherDashboardMemos === 'function') renderTeacherDashboardMemos();
  if (typeof renderTeacherDashboardActivities === 'function') renderTeacherDashboardActivities();
  if (typeof renderTeacherDashboardDeliverables === 'function') renderTeacherDashboardDeliverables();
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
    const storageKey = getBroadcastStorageKey(broadcastType);
    const entries = JSON.parse(localStorage.getItem(storageKey) || '[]');
    entries.unshift(newEntry);
    localStorage.setItem(storageKey, JSON.stringify(entries));

    e.target.reset();
    closeBroadcastMemoModal();
    refreshAllBroadcastViews();
    alert('Broadcast successfully published!');
  } catch (error) {
    alert(error.message || 'The broadcast or attachment could not be saved. The file may be too large for browser storage.');
  }
}

function openMemoAttachment(memoId) {
  const storedMemos = JSON.parse(localStorage.getItem('les_memos')) || [];
  const memo = storedMemos.find(item => item.id === memoId);

  if (!memo || !memo.attachmentData) {
    alert('No file data available for preview.');
    return;
  }

  const win = window.open();
  if (!win) {
    alert('Please allow pop-ups to preview this attachment.');
    return;
  }

  win.document.title = memo.attachment || 'Memo Attachment';
  win.document.body.style.cssText = 'margin:0;background:#eee;height:100vh';
  const iframe = win.document.createElement('iframe');
  iframe.src = memo.attachmentData;
  iframe.title = memo.attachment || 'Memo Attachment';
  iframe.style.cssText = 'width:100%;height:100%;border:none';
  win.document.body.appendChild(iframe);
}

function retractMemo(memoId) {
  if (confirm('Are you sure you want to retract and delete this memorandum?')) {
    let memos = JSON.parse(localStorage.getItem('les_memos')) || [];
    memos = memos.filter(m => m.id !== memoId);
    localStorage.setItem('les_memos', JSON.stringify(memos));
    refreshAllBroadcastViews();
    alert('Memorandum has been successfully retracted.');
  }
}

function deleteBroadcast(id, type = 'memo', options = {}) {
  const targetId = String(id ?? '').trim();
  if (!targetId) return false;

  const { skipConfirm = false } = options;
  if (!skipConfirm && !confirm('Are you sure you want to delete this broadcast item?')) {
    return false;
  }

  const orderedKeys = [
    getBroadcastStorageKey(type),
    'les_memos',
    'les_activities',
    'les_deliverables'
  ].filter((k, idx, arr) => arr.indexOf(k) === idx);

  let removed = false;
  for (const key of orderedKeys) {
    let items = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(parsed)) items = parsed;
    } catch (err) {
      console.error(`Failed to read ${key}:`, err);
      continue;
    }

    const nextItems = items.filter(item => String(item?.id ?? '') !== targetId);
    if (nextItems.length !== items.length) {
      localStorage.setItem(key, JSON.stringify(nextItems));
      removed = true;
      break;
    }
  }

  if (!removed) {
    console.warn(`Broadcast item "${targetId}" not found.`);
    return false;
  }

  refreshAllBroadcastViews();
  return true;
}

function deleteBroadcastItem(id, type) {
  return deleteBroadcast(id, type);
}

document.addEventListener('click', function(e) {
  const btn = e.target.closest('[data-action="delete-broadcast"]');
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();

  const itemId = btn.dataset.itemId;
  const itemType = btn.dataset.itemType || 'memo';
  deleteBroadcast(itemId, itemType);
});

function renderAdminMemos() {
  const container = document.getElementById('admin-memo-container');
  if (!container) return;

  const readBroadcasts = key => {
    try {
      const records = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(records) ? records.filter(r => r && typeof r === 'object') : [];
    } catch (error) {
      return [];
    }
  };

  const allBroadcasts = [
    ...readBroadcasts('les_memos'),
    ...readBroadcasts('les_activities'),
    ...readBroadcasts('les_deliverables')
  ];

  if (allBroadcasts.length === 0) {
    container.innerHTML = `
      <div class="p-8 text-center text-gray-400 italic bg-white rounded-xl border border-gray-200">
        <i class="fa-solid fa-bullhorn text-2xl mb-2 text-gray-300 block"></i>
        No active or broadcasted memoranda found. Click "Broadcast New Memo" to dispatch circulars.
      </div>`;
    return;
  }

  const escapeFn = typeof safeEscapeHtml === 'function'
    ? safeEscapeHtml
    : (typeof escapeAdminRequestText === 'function'
        ? escapeAdminRequestText
        : val => String(val ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;'));

  let html = '';
  allBroadcasts.forEach(item => {
    const categoryUpper = String(item.category || 'ROUTINE').toUpperCase();
    let badgeColor = 'bg-blue-50 text-blue-700 border-blue-200';
    if (categoryUpper === 'URGENT') badgeColor = 'bg-red-50 text-red-700 border-red-200';
    if (categoryUpper === 'IMPORTANT') badgeColor = 'bg-amber-50 text-amber-700 border-amber-200';

    const safeTitle = escapeFn(item.title || 'Untitled');
    const safeCategory = escapeFn(categoryUpper);
    const safeType = escapeFn(item.type || 'memo');
    const safeBody = escapeFn(item.content || item.description || '');
    const safeTarget = escapeFn(item.target || 'All');
    const safeDate = escapeFn(item.date || 'Recent');
    const safeId = escapeFn(item.id ?? '');

    html += `
      <div class="p-4 bg-white rounded-xl border border-gray-200 shadow-sm flex justify-between items-start gap-3">
        <div class="space-y-1 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h4 class="font-bold text-slate-800 text-sm">${safeTitle}</h4>
            <span class="text-[9px] px-2 py-0.5 rounded border font-bold uppercase ${badgeColor}">${safeCategory}</span>
            <span class="text-[9px] px-2 py-0.5 rounded border bg-gray-100 text-gray-600 font-bold uppercase">Type: ${safeType}</span>
          </div>
          <p class="text-xs text-gray-600 whitespace-pre-line break-words">${safeBody}</p>
          <p class="text-[10px] text-gray-400">Target: ${safeTarget} | Date: ${safeDate}</p>
        </div>
        <button
          type="button"
          data-action="delete-broadcast"
          data-item-id="${safeId}"
          data-item-type="${safeType}"
          class="text-red-500 hover:text-red-700 p-1.5 transition text-xs font-bold flex items-center gap-1 shrink-0"
          title="Delete"
        >
          <i class="fa-solid fa-trash"></i>
        </button>
      </div>
    `;
  });

  container.innerHTML = html;
}

function renderTeacherMemos() {
  const container = document.getElementById('teacher-memos-container');
  if (!container) return;

  let storedMemos = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_memos') || '[]');
    if (Array.isArray(parsed)) storedMemos = parsed;
  } catch (error) {
    storedMemos = [];
  }

  container.replaceChildren();
  if (storedMemos.length === 0) {
    const emptyState = document.createElement('div');
    emptyState.className = 'p-4 bg-white rounded-lg border border-gray-200 text-gray-400 italic text-center';
    emptyState.textContent = 'No school memos posted yet.';
    container.appendChild(emptyState);
    return;
  }

  storedMemos.forEach(memo => {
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

  let storedMemos = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_memos') || '[]');
    if (Array.isArray(parsed)) storedMemos = parsed;
  } catch (error) {
    storedMemos = [];
  }

  container.replaceChildren();
  if (storedMemos.length === 0) {
    const emptyState = document.createElement('div');
    emptyState.className = 'p-4 bg-white rounded-lg border border-gray-200 text-gray-400 italic text-center';
    emptyState.textContent = 'No school memos posted yet.';
    container.appendChild(emptyState);
    return;
  }

  storedMemos.forEach(memo => {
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

function initTeacherDashboard() {
  startLiveClock();
  renderTeacherDashboardHeader();
  renderTeacherDashboardStats();
  renderTeacherDashboardMemos();
  renderTeacherDashboardActivities();
  renderTeacherDashboardDeliverables();
  renderTeacherDashboardNotifications();
}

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

// ==================== TEACHER PORTAL STAT CARDS WIRING ====================
function renderTeacherDashboardHeader() {
  const { id, name, sessionUser } = getActiveTeacherIdentity();

  let storedTeachers = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    if (Array.isArray(parsed)) storedTeachers = parsed;
  } catch (e) {
    storedTeachers = [];
  }

  const cleanId = String(id || '').trim().toLowerCase();
  const cleanName = String(name || '').trim().toLowerCase();

  const matchedTeacher =
    storedTeachers.find(t =>
      [t.id, t.teacherId, t.employeeId, t.employee_id, t.depedId]
        .map(v => String(v || '').trim().toLowerCase())
        .filter(Boolean)
        .includes(cleanId)
    ) ||
    (cleanName
      ? storedTeachers.find(t =>
          String(t.fullname || t.fullName || t.name || '').trim().toLowerCase() === cleanName
        )
      : null) ||
    null;

  let savedProfile = {};
  const resolvedId = String(
    id ||
      matchedTeacher?.id ||
      matchedTeacher?.employee_id ||
      matchedTeacher?.depedId ||
      ''
  ).trim();

  if (resolvedId) {
    try {
      savedProfile = JSON.parse(localStorage.getItem(`les_teacher_profile_${resolvedId}`) || '{}') || {};
    } catch (e) {
      savedProfile = {};
    }
  }

  const displayName =
    String(
      name ||
        matchedTeacher?.fullname ||
        matchedTeacher?.fullName ||
        matchedTeacher?.name ||
        savedProfile?.fullname ||
        'Teacher User'
    ).trim();

  const rawGradeOrPos = String(
    savedProfile?.salaryGrade ||
      savedProfile?.position ||
      matchedTeacher?.salaryGrade ||
      matchedTeacher?.position ||
      sessionUser?.salaryGrade ||
      sessionUser?.position ||
      'Faculty Member'
  ).trim();

  const position =
    typeof formatPositionFromGrade === 'function'
      ? formatPositionFromGrade(
          rawGradeOrPos,
          matchedTeacher?.position || sessionUser?.position || 'Faculty Member'
        )
      : rawGradeOrPos;

  const assignmentLabel =
    typeof formatTeacherAssignmentLabel === 'function'
      ? formatTeacherAssignmentLabel({ ...matchedTeacher, ...sessionUser, ...savedProfile })
      : String(
          savedProfile?.station ||
            savedProfile?.gradeSection ||
            sessionUser?.station ||
            matchedTeacher?.station ||
            'Longos Elementary School'
        ).trim();

  const welcomeHeading = document.getElementById('teacher-welcome-heading');
  const positionEl = document.getElementById('teacher-portal-position');
  const stationEl = document.getElementById('teacher-portal-station');

  if (welcomeHeading) welcomeHeading.innerText = `Good Morning, ${displayName}!`;
  if (positionEl) positionEl.innerText = `${position} • Active Status`;
  if (stationEl) stationEl.innerText = assignmentLabel;
}

function updateTeacherPendingLeaveStat() {
  const { id, name } = getActiveTeacherIdentity();
  const activeId = String(id || '').trim().toLowerCase();
  const activeName = String(name || '').trim().toLowerCase();

  const keys = ['les_leave_applications', 'les_leave_requests'];
  const merged = [];
  const seen = new Set();

  keys.forEach((key) => {
    try {
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(list)) return;
      list.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const dedupeKey = String(item.id || item.trackingId || `${key}_${idx}_${item.startDate || ''}`);
        if (seen.has(dedupeKey)) return;
        seen.add(dedupeKey);
        merged.push(item);
      });
    } catch (e) {
      console.error(`Failed to read ${key}:`, e);
    }
  });

  const ownPendingCount = merged.filter((item) => {
    const isPending = String(item.status || '').toLowerCase().includes('pending');
    if (!isPending) return false;

    const ownerId = String(
      item.teacherId ||
        item.teacher_id ||
        item.employeeId ||
        item.employee_id ||
        item.depedId ||
        ''
    ).trim().toLowerCase();

    const ownerName = String(
      item.teacherName || item.fullname || item.fullName || item.name || ''
    ).trim().toLowerCase();

    if (activeId && ownerId) return ownerId === activeId;
    if (activeName && ownerName) return ownerName === activeName;
    return false;
  }).length;

  const dashPendingEl = document.getElementById('dash-pending-leave-count');
  if (dashPendingEl) {
    dashPendingEl.textContent = `${ownPendingCount} Pending`;
  }
}

function getActiveTeacherIdentity() {
  let sessionUser = {};
  try {
    sessionUser =
      typeof getActiveSessionUser === 'function'
        ? getActiveSessionUser() || {}
        : JSON.parse(localStorage.getItem('les_current_user') || '{}') || {};
  } catch (e) {
    sessionUser = {};
  }

  const id = String(
    sessionUser.id ||
      sessionUser.teacherId ||
      sessionUser.employeeId ||
      sessionUser.employee_id ||
      sessionUser.depedId ||
      window.currentLoggedTeacherId ||
      ''
  ).trim();

  const name = String(
    sessionUser.name ||
      sessionUser.fullName ||
      sessionUser.fullname ||
      sessionUser.teacherName ||
      ''
  ).trim();

  return { id, name, sessionUser };
}

function renderTeacherDashboardStats() {
  const { id: teacherId, name: teacherName, sessionUser } = getActiveTeacherIdentity();
  const lowerId = teacherId.toLowerCase();
  const lowerName = teacherName.toLowerCase();

  const matchesCurrentTeacher = (item) => {
    if (!item || typeof item !== 'object') return false;
    const itemIds = [
      item.teacherId,
      item.employeeId,
      item.employee_id,
      item.depedId,
      item.userId,
      item.id
    ]
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean);

    const itemNames = [
      item.teacherName,
      item.fullname,
      item.fullName,
      item.name
    ]
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean);

    if (lowerId && itemIds.includes(lowerId)) return true;
    if (lowerName && (itemNames.includes(lowerName) || itemIds.includes(lowerName))) return true;
    return false;
  };

  // 1. ATTENDANCE from 'les_dtr_logs'
  let presentDays = null;
  let totalDays = null;
  try {
    const dtrRaw = JSON.parse(localStorage.getItem('les_dtr_logs') || 'null');
    if (Array.isArray(dtrRaw)) {
      const mine = dtrRaw.filter(matchesCurrentTeacher);
      if (mine.length > 0) {
        const uniqueDates = new Set(
          mine.map(r => String(r.date || r.logDate || r.day || '').trim()).filter(Boolean)
        );
        totalDays = uniqueDates.size > 0 ? uniqueDates.size : mine.length;

        const presentDates = new Set(
          mine
            .filter(r => {
              const st = String(r.status || r.state || r.type || '').toLowerCase();
              return (
                r.present === true ||
                st.includes('present') ||
                st.includes('time in') ||
                st.includes('time-in') ||
                st === 'in' ||
                st === 'p' ||
                Boolean(r.timeIn || r.amIn || r.inTime)
              );
            })
            .map(r => String(r.date || r.logDate || r.day || '').trim())
            .filter(Boolean)
        );
        presentDays = presentDates.size > 0 ? presentDates.size : mine.filter(r => {
          const st = String(r.status || r.state || '').toLowerCase();
          return st.includes('present') || r.present === true || Boolean(r.timeIn || r.amIn || r.inTime);
        }).length;
      }
    } else if (dtrRaw && typeof dtrRaw === 'object') {
      const rec = dtrRaw[teacherId] || dtrRaw[teacherName] || null;
      if (rec && typeof rec === 'object') {
        presentDays = rec.presentDays ?? rec.present ?? null;
        totalDays = rec.totalDays ?? rec.days ?? null;
      }
    }
  } catch (err) {
    console.error('Attendance (les_dtr_logs) read error:', err);
  }

  const attendanceEl = document.getElementById('teacher-stat-attendance');
  if (attendanceEl) {
    attendanceEl.textContent =
      presentDays !== null && totalDays !== null
        ? `${presentDays} / ${totalDays} Days`
        : '-- / -- Days';
  }

  // 2. SERVICE CREDITS from 'les_teacher_credits'
  let serviceCredits = 0;
  let foundCredits = false;
  try {
    const creditsRaw = JSON.parse(localStorage.getItem('les_teacher_credits') || 'null');
    if (Array.isArray(creditsRaw)) {
      const mine = creditsRaw.filter(matchesCurrentTeacher);
      if (mine.length > 0) {
        foundCredits = true;
        serviceCredits = mine.reduce(
          (sum, r) => sum + Number(r.serviceCredits ?? r.days ?? r.credits ?? r.balance ?? r.amount ?? 0),
          0
        );
      }
    } else if (creditsRaw && typeof creditsRaw === 'object') {
      const matchedEntry =
        creditsRaw[teacherId] ||
        creditsRaw[teacherName] ||
        Object.entries(creditsRaw).find(([k, v]) => {
          const kl = String(k || '').trim().toLowerCase();
          return (lowerId && kl === lowerId) || (lowerName && kl === lowerName) || matchesCurrentTeacher(v);
        })?.[1] ||
        null;

      if (typeof matchedEntry === 'number') {
        foundCredits = true;
        serviceCredits = matchedEntry;
      } else if (matchedEntry && typeof matchedEntry === 'object') {
        foundCredits = true;
        serviceCredits = Number(
          matchedEntry.serviceCredits ??
            matchedEntry.days ??
            matchedEntry.credits ??
            matchedEntry.balance ??
            matchedEntry.amount ??
            0
        );
      }
    }

    if (!foundCredits && sessionUser.serviceCredits !== undefined) {
      serviceCredits = Number(sessionUser.serviceCredits) || 0;
    }
  } catch (err) {
    console.error('Service credits (les_teacher_credits) read error:', err);
  }

  const serviceCreditsEl = document.getElementById('teacher-stat-service-credits');
  if (serviceCreditsEl) {
    const safeCredits = Number.isFinite(serviceCredits) ? serviceCredits : 0;
    serviceCreditsEl.textContent = `${safeCredits} Days`;
  }

  // 3. LEAVE REQUESTS from 'les_leave_applications'
  let pendingLeaves = 0;
  try {
    const leavesRaw = JSON.parse(localStorage.getItem('les_leave_applications') || '[]');
    if (Array.isArray(leavesRaw)) {
      pendingLeaves = leavesRaw.filter(item => {
        const statusText = String(item.status || item.reviewStatus || '').toLowerCase();
        const isPending = statusText.includes('pending');
        const belongsToTeacher = (!lowerId && !lowerName) || matchesCurrentTeacher(item);
        return isPending && belongsToTeacher;
      }).length;
    }
  } catch (err) {
    console.error('Leave requests (les_leave_applications) read error:', err);
  }

  const leaveCountEl = document.getElementById('dash-pending-leave-count');
  if (leaveCountEl) {
    leaveCountEl.textContent = `${pendingLeaves} Pending`;
  }

  // 4. BROADCAST MEMOS from 'les_memos'
  let totalMemos = 0;
  let recentMemos = 0;
  try {
    const memosRaw = JSON.parse(localStorage.getItem('les_memos') || '[]');
    if (Array.isArray(memosRaw)) {
      totalMemos = memosRaw.length;
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      recentMemos = memosRaw.filter(m => {
        const ts = Date.parse(m.date || m.createdAt || m.timestamp || '');
        return Number.isFinite(ts) && ts >= sevenDaysAgo;
      }).length;
    }
  } catch (err) {
    console.error('Memos (les_memos) read error:', err);
  }

  const memosTotalEl = document.getElementById('teacher-stat-memos-total');
  const memosRecentEl = document.getElementById('teacher-stat-memos-recent');
  if (memosTotalEl) memosTotalEl.textContent = `${totalMemos} Total`;
  if (memosRecentEl) memosRecentEl.textContent = `${recentMemos} Recent`;
}

window.renderTeacherDashboardStats = renderTeacherDashboardStats;

document.addEventListener('DOMContentLoaded', renderTeacherDashboardStats);
window.addEventListener('storage', renderTeacherDashboardStats);

function renderTeacherDashboardMemos() {
  const container = document.getElementById('dashboard-memo-preview');
  if (!container) return;

  let storedMemos = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('les_memos') || '[]');
    if (Array.isArray(parsed)) storedMemos = parsed;
  } catch (error) {
    storedMemos = [];
  }

  if (storedMemos.length === 0) {
    container.innerHTML = '<div class="p-2 bg-white rounded border border-gray-200 text-gray-400 italic">No recent memos.</div>';
    return;
  }

  const badgeStyles = {
    important: 'bg-red-50 text-red-700 border-red-200',
    routine: 'bg-blue-50 text-blue-700 border-blue-200',
    general: 'bg-gray-100 text-gray-700 border-gray-300'
  };
  container.replaceChildren();

  storedMemos.slice(0, 3).forEach(memo => {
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

// ==================== TEACHER DASHBOARD NOTIFICATIONS & ALERTS ====================
function renderTeacherDashboardGreeting() {
  const headingEl = document.getElementById('teacher-welcome-heading');
  const subtextEl =
    document.getElementById('teacher-welcome-subtext') ||
    document.querySelector('[id*="teacher-welcome-subtext"]') ||
    headingEl?.parentElement?.querySelector('p') ||
    null;

  if (!headingEl && !subtextEl) return;

  const profile =
    typeof getTeacherProfileData === 'function' ? getTeacherProfileData() : null;
  if (!profile) return;

  const displayName = String(profile.fullname || profile.name || 'Faculty').trim();
  const sgLabel = resolveTeacherSg(profile.salaryGrade || profile.sg, profile.rank || profile.position, 'SG-11');
  const rankLabel = resolveTeacherRank(profile.rank || profile.position, profile.salaryGrade || profile.sg, 'Teacher I');
  const statusText = String(profile.status || 'Active').trim();
  const finalSubtext = `${sgLabel} • ${rankLabel} • ${statusText} Status`;

  if (headingEl) {
    headingEl.textContent = `Welcome back, ${displayName}!`;
  }
  if (subtextEl) {
    subtextEl.textContent = finalSubtext;
  }
}
window.renderTeacherDashboardGreeting = renderTeacherDashboardGreeting;

let latestSortedTeacherNotifications = [];
function openAllTeacherNotificationsModal() {
  let modal = document.getElementById('teacherAllNotificationsModal');

  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'teacherAllNotificationsModal';
    modal.className =
      'fixed inset-0 bg-black/70 z-50 flex justify-center items-center p-4 overflow-y-auto hidden';
    modal.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden">
        <div class="bg-gray-50 border-b border-gray-200 px-6 py-4 flex justify-between items-center">
          <div>
            <h3 class="text-base font-black text-slate-800 uppercase tracking-wide">
              All Notifications & Alerts
            </h3>
            <p class="text-[11px] font-semibold text-gray-500">
              Leave updates, memos, salary releases, certificate points, and admin alerts
            </p>
          </div>
          <button
            type="button"
            onclick="closeAllTeacherNotificationsModal()"
            class="text-gray-400 hover:text-gray-700 text-xl font-bold p-1"
          >
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div id="all-notifications-modal-list" class="p-5 overflow-y-auto space-y-2.5 text-xs"></div>
        <div class="bg-gray-50 border-t border-gray-200 px-6 py-3 flex justify-end">
          <button
            type="button"
            onclick="closeAllTeacherNotificationsModal()"
            class="px-5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs transition"
          >
            Close
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }

  const listEl = document.getElementById('all-notifications-modal-list');
  if (listEl) {
    const escapeText = (val) => {
      if (typeof safeEscapeHtml === 'function') return safeEscapeHtml(val);
      return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    };

    if (!latestSortedTeacherNotifications || latestSortedTeacherNotifications.length === 0) {
      listEl.innerHTML = `
        <div class="p-3 bg-gray-50 rounded-lg border border-gray-200 text-gray-500 italic">
          No notifications.
        </div>
      `;
    } else {
      listEl.innerHTML = latestSortedTeacherNotifications
        .map(n => {
          const dateLabel = n.timestamp
            ? new Date(n.timestamp).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric'
              })
            : '';
          return `
            <div class="p-3 bg-gray-50 rounded-xl border border-gray-200 flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-[10px] font-black px-1.5 py-0.5 rounded ${n.badgeClass}">${escapeText(n.badgeText)}</span>
                  <p class="font-bold text-slate-800">${escapeText(n.title)}</p>
                </div>
                <p class="text-[11px] text-gray-600 mt-1 break-words">${escapeText(n.message)}</p>
              </div>
              ${dateLabel ? `<span class="text-[10px] text-gray-400 shrink-0">${escapeText(dateLabel)}</span>` : ''}
            </div>
          `;
        })
        .join('');
    }
  }

  modal.classList.remove('hidden');
}

function closeAllTeacherNotificationsModal() {
  const modal = document.getElementById('teacherAllNotificationsModal');
  if (modal) modal.classList.add('hidden');
}

function wireViewAllNotificationsButton(container) {
  const card = container.closest('.bg-gray-50') || container.parentElement;
  if (!card) return;

  const viewAllEl = Array.from(card.querySelectorAll('span, button, a')).find(
    el => String(el.textContent || '').trim().toLowerCase() === 'view all'
  );

  if (viewAllEl && !viewAllEl.dataset.viewAllWired) {
    viewAllEl.dataset.viewAllWired = 'true';
    viewAllEl.classList.add('cursor-pointer', 'hover:underline');
    viewAllEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof renderTeacherDashboardNotifications === 'function') {
        renderTeacherDashboardNotifications();
      }
      openAllTeacherNotificationsModal();
    });
  }
}

function renderTeacherDashboardNotifications() {
  const container = document.getElementById('dashboard-notifications-container');
  if (!container) return;

  if (typeof wireViewAllNotificationsButton === 'function') {
    wireViewAllNotificationsButton(container);
  }

  const readJson = (key, fallback) => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || 'null');
      return parsed !== null ? parsed : fallback;
    } catch (err) {
      console.error(`Failed to read ${key}:`, err);
      return fallback;
    }
  };

  const identity =
    typeof getActiveTeacherIdentity === 'function'
      ? getActiveTeacherIdentity()
      : { id: '', name: '' };

  const rawId = String(identity.id || '').trim();
  const rawName = String(identity.name || '').trim();

  // Resolve aliases from les_teachers so matching works even if one record has id or fullname only
  const teachersList = readJson('les_teachers', []);
  const matchedTeacherAccount = Array.isArray(teachersList)
    ? teachersList.find(t => {
        if (!t || typeof t !== 'object') return false;
        const tIds = [t.id, t.teacherId, t.employeeId, t.employee_id, t.depedId]
          .map(v => String(v || '').trim().toLowerCase())
          .filter(Boolean);
        const tNames = [t.fullname, t.fullName, t.name]
          .map(v => String(v || '').trim().toLowerCase())
          .filter(Boolean);

        return (
          (rawId && tIds.includes(rawId.toLowerCase())) ||
          (rawName && (tNames.includes(rawName.toLowerCase()) || tIds.includes(rawName.toLowerCase())))
        );
      })
    : null;

  const allowedIds = new Set(
    [
      rawId,
      matchedTeacherAccount?.id,
      matchedTeacherAccount?.teacherId,
      matchedTeacherAccount?.employeeId,
      matchedTeacherAccount?.employee_id,
      matchedTeacherAccount?.depedId
    ]
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const allowedNames = new Set(
    [
      rawName,
      matchedTeacherAccount?.fullname,
      matchedTeacherAccount?.fullName,
      matchedTeacherAccount?.name
    ]
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const hasActiveTeacherFilter = allowedIds.size > 0 || allowedNames.size > 0;

  const escapeText = (val) => {
    if (typeof safeEscapeHtml === 'function') return safeEscapeHtml(val);
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const formatPeso = (val) => {
    if (typeof safeFormatPeso === 'function') return safeFormatPeso(val);
    const num = Number(val) || 0;
    return `₱${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatPts = (val) => {
    const cleaned = parseFloat(String(val ?? 0).replace(/[^0-9.-]/g, ''));
    const num = Number.isFinite(cleaned) && cleaned >= 0 ? +cleaned.toFixed(2) : 0;
    return `${num} ${num === 1 ? 'pt' : 'pts'}`;
  };

  const isTeacherMatch = (item) => {
    if (!item || typeof item !== 'object') return false;
    if (!hasActiveTeacherFilter) return false;

    const ids = [
      item.teacherId,
      item.teacher_id,
      item.employeeId,
      item.employee_id,
      item.depedId,
      item.userId,
      item.recipientId,
      item.targetTeacherId
    ]
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean);

    const names = [
      item.teacherName,
      item.fullname,
      item.fullName,
      item.name,
      item.recipientName,
      item.targetTeacherName
    ]
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean);

    if (ids.some(val => allowedIds.has(val))) return true;
    if (names.some(val => allowedNames.has(val))) return true;
    return false;
  };

  const isMessageOrChatItem = (text, category = '') => {
    const combined = `${category} ${text}`.toLowerCase();
    return (
      combined.includes('chat') ||
      combined.includes('message') ||
      combined.includes('messenger') ||
      combined.includes('dm')
    );
  };

  const notifications = [];
  let ownPendingLeaveCount = 0;

  // 1. LEAVE APPROVAL / STATUS ALERTS ('les_leave_applications' + 'les_leave_requests')
  const leaveSources = [
    ...readJson('les_leave_applications', []),
    ...readJson('les_leave_requests', [])
  ];
  const seenLeaves = new Set();

  if (Array.isArray(leaveSources)) {
    leaveSources.forEach((lv, idx) => {
      if (!lv || typeof lv !== 'object') return;
      const leaveKey = String(lv.trackingId || lv.id || `leave_${idx}`);
      if (seenLeaves.has(leaveKey)) return;
      seenLeaves.add(leaveKey);

      if (!isTeacherMatch(lv)) return;

      const statusRaw = String(lv.status || lv.reviewStatus || lv.decision || '').trim();
      const statusLower = statusRaw.toLowerCase();
      const leaveType = String(lv.leaveType || lv.type || 'Leave').trim();
      const tracking = String(lv.trackingId || lv.id || '').trim();

      let title = 'Leave Application Update';
      let badgeText = statusRaw || 'Updated';
      let badgeClass = 'bg-slate-100 text-slate-700';

      if (statusLower.includes('approv')) {
        title = `${leaveType} Approved`;
        badgeText = 'Approved';
        badgeClass = 'bg-emerald-100 text-emerald-700';
      } else if (statusLower.includes('reject') || statusLower.includes('disapprov') || statusLower.includes('declin')) {
        title = `${leaveType} Not Approved`;
        badgeText = 'Rejected';
        badgeClass = 'bg-red-100 text-red-700';
      } else if (statusLower.includes('pend')) {
        ownPendingLeaveCount++;
        title = `${leaveType} Pending Review`;
        badgeText = 'Pending';
        badgeClass = 'bg-amber-100 text-amber-700';
      }

      const detailParts = [
        tracking ? `Ref: ${tracking}` : '',
        lv.startDate || lv.fromDate
          ? `${lv.startDate || lv.fromDate}${lv.endDate || lv.toDate ? ` to ${lv.endDate || lv.toDate}` : ''}`
          : ''
      ].filter(Boolean);

      const ts =
        Date.parse(lv.updatedAt || lv.approvedAt || lv.dateFiled || lv.createdAt || '') ||
        Date.now() - idx * 1000;

      notifications.push({
        id: `leave-${tracking || idx}`,
        title,
        message: detailParts.length > 0 ? detailParts.join(' • ') : `Status: ${statusRaw || 'Updated'}`,
        badgeText,
        badgeClass,
        timestamp: ts
      });
    });
  }

  const dashPendingEl = document.getElementById('dash-pending-leave-count');
  if (dashPendingEl) {
    dashPendingEl.textContent = `${ownPendingLeaveCount} Pending`;
  }

  // 2. BROADCAST MEMOS ('les_memos')
  const memos = readJson('les_memos', []);
  if (Array.isArray(memos)) {
    memos.forEach((m, idx) => {
      if (!m || typeof m !== 'object') return;
      const memoTitle = String(m.title || m.subject || m.heading || 'New Broadcast Memo').trim();
      const memoBody = String(m.summary || m.content || m.body || m.description || '').trim();
      const ts = Date.parse(m.date || m.createdAt || m.timestamp || '') || Date.now() - idx * 1000;

      notifications.push({
        id: `memo-${m.id || idx}`,
        title: `Memo: ${memoTitle}`,
        message: memoBody || 'A new memo was broadcast by Admin.',
        badgeText: 'Memo',
        badgeClass: 'bg-purple-100 text-purple-700',
        timestamp: ts
      });
    });
  }

  // 3. SALARY / PAYROLL RECEIVED ALERTS
  const salaryMap = readJson('les_teacher_salary_profile', {});
  const legacySalary = readJson('les_teacher_payroll_profile', null);

  let matchedSalaryProfile = null;
  if (salaryMap && typeof salaryMap === 'object') {
    if (Array.isArray(salaryMap)) {
      matchedSalaryProfile = salaryMap.find(p => isTeacherMatch(p)) || null;
    } else {
      matchedSalaryProfile =
        Object.values(salaryMap).find(p => isTeacherMatch(p)) ||
        Array.from(allowedIds).map(k => salaryMap[k]).find(Boolean) ||
        Array.from(allowedNames).map(k => salaryMap[k]).find(Boolean) ||
        null;
    }
  }
  if (!matchedSalaryProfile && legacySalary && typeof legacySalary === 'object' && isTeacherMatch(legacySalary)) {
    matchedSalaryProfile = legacySalary;
  }

  const matchedTeacherRow = Array.isArray(teachersList)
    ? teachersList.find(t => isTeacherMatch(t)) || null
    : null;

  const salarySource = matchedSalaryProfile || matchedTeacherRow;
  if (salarySource) {
    const basicVal = Number(salarySource.basicSalary ?? salarySource.grossSalary ?? 0);
    const dedVal = Number(salarySource.totalDeductions ?? salarySource.deductions ?? 0);
    const netVal =
      salarySource.netPay !== undefined && salarySource.netPay !== null
        ? Number(salarySource.netPay)
        : basicVal - dedVal;

    const hasSalaryReleased =
      Boolean(matchedSalaryProfile) ||
      Boolean(salarySource.salaryReleased || salarySource.payrollReleased || salarySource.disbursed) ||
      basicVal > 0;

    if (hasSalaryReleased) {
      const periodText = String(salarySource.periodLabel || 'Current Payroll Period').trim();
      const ts =
        Date.parse(salarySource.updatedAt || salarySource.releasedAt || salarySource.payDate || '') ||
        Date.now();

      notifications.push({
        id: `salary-${rawId || rawName || 'teacher'}`,
        title: 'Salary / Payslip Available',
        message: `${periodText} • Net Pay: ${formatPeso(netVal)}`,
        badgeText: 'Salary',
        badgeClass: 'bg-emerald-100 text-emerald-700',
        timestamp: ts
      });
    }
  }

  // 4. VERIFIED CERTIFICATE & POINTS ALERTS ('les_certificate_records')
  const certRecords = readJson('les_certificate_records', []);
  if (Array.isArray(certRecords)) {
    certRecords.forEach((cert, idx) => {
      if (!cert || typeof cert !== 'object') return;
      if (!isTeacherMatch(cert)) return;
      if (String(cert.status || '').trim().toUpperCase() !== 'VERIFIED') return;

      const ptsLabel = formatPts(cert.points);
      const seminarTitle = String(cert.seminarTitle || 'Certificate').trim();
      const ts =
        typeof cert.updatedAt === 'number'
          ? cert.updatedAt
          : Date.parse(cert.updatedAt || cert.createdAt || '') || Date.now() - idx * 250;

      notifications.push({
        id: `cert-verified-${cert.id || idx}`,
        title: `Certificate Verified (${ptsLabel})`,
        message: `"${seminarTitle}" verified by Admin • Awarded: ${ptsLabel}`,
        badgeText: 'Certificate',
        badgeClass: 'bg-indigo-100 text-indigo-700',
        timestamp: ts
      });
    });
  }

  // 5. OTHER ADMIN SENT / UPDATED ITEMS (excluding chat/messages)
  const adminFeedSources = [
    ...readJson('les_teacher_notifications', []),
    ...readJson('les_activities', [])
  ];

  if (Array.isArray(adminFeedSources)) {
    adminFeedSources.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') return;

      const textCheck = `${entry.title || ''} ${entry.message || ''} ${entry.description || ''} ${entry.text || ''}`;
      const catCheck = String(entry.type || entry.category || entry.source || '');

      if (isMessageOrChatItem(textCheck, catCheck)) return;

      const hasExplicitRecipient = Boolean(
        entry.teacherId ||
          entry.teacher_id ||
          entry.employeeId ||
          entry.employee_id ||
          entry.recipientId ||
          entry.targetTeacherId ||
          entry.teacherName ||
          entry.recipientName
      );
      if (hasExplicitRecipient && !isTeacherMatch(entry)) {
        return;
      }

      const title = String(entry.title || entry.subject || entry.action || 'Admin Update').trim();
      const message = String(entry.message || entry.description || entry.details || entry.text || '').trim();
      const ts = Date.parse(entry.date || entry.createdAt || entry.timestamp || '') || Date.now() - idx * 500;

      notifications.push({
        id: `admin-${entry.id || idx}`,
        title,
        message: message || 'Updated by School Admin.',
        badgeText: catCheck ? catCheck.toUpperCase().slice(0, 10) : 'Admin',
        badgeClass: 'bg-blue-100 text-blue-700',
        timestamp: ts
      });
    });
  }

  const uniqueMap = new Map();
  notifications.forEach(item => {
    if (!uniqueMap.has(item.id)) {
      uniqueMap.set(item.id, item);
    }
  });

  latestSortedTeacherNotifications = Array.from(uniqueMap.values()).sort(
    (a, b) => (b.timestamp || 0) - (a.timestamp || 0)
  );

  if (latestSortedTeacherNotifications.length === 0) {
    container.innerHTML = `
      <div class="p-2 bg-white rounded border border-gray-200 text-gray-500 italic">
        No notifications.
      </div>
    `;
    return;
  }

  container.innerHTML = latestSortedTeacherNotifications
    .slice(0, 3)
    .map(n => {
      const dateLabel = n.timestamp
        ? new Date(n.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        : '';
      return `
        <div class="p-2.5 bg-white rounded-lg border border-gray-200 flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-[10px] font-black px-1.5 py-0.5 rounded ${n.badgeClass}">${escapeText(n.badgeText)}</span>
              <p class="font-bold text-slate-800 truncate">${escapeText(n.title)}</p>
            </div>
            <p class="text-[11px] text-gray-600 mt-0.5 break-words">${escapeText(n.message)}</p>
          </div>
          ${dateLabel ? `<span class="text-[10px] text-gray-400 shrink-0">${escapeText(dateLabel)}</span>` : ''}
        </div>
      `;
    })
    .join('');
}

window.renderTeacherDashboardNotifications = renderTeacherDashboardNotifications;
window.openAllTeacherNotificationsModal = openAllTeacherNotificationsModal;
window.closeAllTeacherNotificationsModal = closeAllTeacherNotificationsModal;

document.addEventListener('DOMContentLoaded', renderTeacherDashboardNotifications);
window.addEventListener('storage', (e) => {
  if (
    !e.key ||
    [
      'les_leave_applications',
      'les_leave_requests',
      'les_memos',
      'les_teacher_salary_profile',
      'les_teacher_payroll_profile',
      'les_certificate_records',
      'les_certificate_last_update',
      'les_certificate_notifications',
      'les_teacher_notifications',
      'les_activities',
      'les_current_user',
      'les_teachers'
    ].includes(e.key)
  ) {
    renderTeacherDashboardNotifications();
  }
});
window.addEventListener('les:payroll-updated', renderTeacherDashboardNotifications);

//=======================================================================================================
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

// ==================== REAL-TIME ADMIN CALENDAR & SCHEDULE ====================
const ADMIN_CALENDAR_STORAGE_KEY = 'les_admin_calendar_events';

const adminCalendarState = {
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(),
  selectedDateKey: formatAdminDateKey(new Date())
};

function formatAdminDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseAdminDateKey(keyStr) {
  const parts = String(keyStr || '').split('-').map(Number);
  if (parts.length === 3 && parts.every(Number.isFinite)) {
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  return new Date();
}

function readAdminCalendarEvents() {
  try {
    const raw = JSON.parse(localStorage.getItem(ADMIN_CALENDAR_STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch (err) {
    console.error('Failed to read admin calendar events:', err);
    return [];
  }
}

function writeAdminCalendarEvents(events) {
  try {
    localStorage.setItem(ADMIN_CALENDAR_STORAGE_KEY, JSON.stringify(events));
    window.dispatchEvent(new CustomEvent('les:admin-calendar-updated'));
  } catch (err) {
    console.error('Failed to save admin calendar events:', err);
  }
}

function escapeAdminCalHtml(val) {
  if (typeof safeEscapeHtml === 'function') return safeEscapeHtml(val);
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function updateAdminRealtimeClock() {
  const clockEl = document.getElementById('admin-realtime-clock');
  const dateEl = document.getElementById('admin-realtime-date');
  const now = new Date();

  if (clockEl) {
    clockEl.textContent = now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
  }

  if (dateEl) {
    dateEl.textContent = now.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: '2-digit',
      year: 'numeric'
    });
  }
}

function renderAdminCalendar() {
  const monthLabel = document.getElementById('admin-cal-month-label');
  const gridEl = document.getElementById('admin-cal-days-grid');
  const headingEl = document.getElementById('admin-cal-schedule-heading');
  const countEl = document.getElementById('admin-cal-event-count');
  const listEl = document.getElementById('admin-cal-schedule-list');
  const badgeEl = document.getElementById('admin-cal-selected-date-badge');

  if (!gridEl) return;

  const year = adminCalendarState.viewYear;
  const month = adminCalendarState.viewMonth;
  const firstDayOfMonth = new Date(year, month, 1);
  const startWeekday = firstDayOfMonth.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayKey = formatAdminDateKey(new Date());

  if (monthLabel) {
    monthLabel.textContent = firstDayOfMonth
      .toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
      .toUpperCase();
  }

  const allEvents = readAdminCalendarEvents();
  const eventCountByDate = allEvents.reduce((acc, ev) => {
    if (!ev || !ev.dateKey) return acc;
    acc[ev.dateKey] = (acc[ev.dateKey] || 0) + 1;
    return acc;
  }, {});

  const cells = [];

  for (let i = 0; i < startWeekday; i++) {
    cells.push(`<div class="h-9 rounded-lg"></div>`);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateObj = new Date(year, month, day);
    const dateKey = formatAdminDateKey(dateObj);
    const isSelected = dateKey === adminCalendarState.selectedDateKey;
    const isToday = dateKey === todayKey;
    const hasEvents = (eventCountByDate[dateKey] || 0) > 0;

    let btnClasses =
      'h-9 rounded-lg font-bold flex flex-col items-center justify-center relative transition cursor-pointer ';

    if (isSelected) {
      btnClasses += 'bg-slate-800 text-white shadow-sm';
    } else if (isToday) {
      btnClasses += 'bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200';
    } else {
      btnClasses += 'bg-white text-slate-700 border border-gray-200 hover:bg-gray-100';
    }

    const dotColor = isSelected ? 'bg-amber-400' : 'bg-amber-500';
    const eventDot = hasEvents
      ? `<span class="w-1.5 h-1.5 rounded-full ${dotColor} mt-0.5"></span>`
      : '';

    cells.push(`
      <button
        type="button"
        onclick="selectAdminCalendarDate('${dateKey}')"
        class="${btnClasses}"
      >
        <span class="leading-none">${day}</span>
        ${eventDot}
      </button>
    `);
  }

  gridEl.innerHTML = cells.join('');

  const selectedObj = parseAdminDateKey(adminCalendarState.selectedDateKey);
  const formattedSelected = selectedObj.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });

  if (headingEl) {
    headingEl.textContent =
      adminCalendarState.selectedDateKey === todayKey
        ? `TODAY'S SCHEDULE (${formattedSelected})`
        : `SCHEDULE • ${formattedSelected}`;
  }

  if (badgeEl) {
    badgeEl.textContent = formattedSelected;
  }

  const dayEvents = allEvents
    .filter(ev => ev && ev.dateKey === adminCalendarState.selectedDateKey)
    .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));

  if (countEl) {
    countEl.textContent = `${dayEvents.length} ${dayEvents.length === 1 ? 'event' : 'events'}`;
  }

  if (listEl) {
    if (dayEvents.length === 0) {
      listEl.innerHTML = `
        <div class="p-3 bg-white rounded-lg border border-gray-200 text-gray-400 italic">
          No scheduled events for this date. Click "+" to add one.
        </div>
      `;
    } else {
      listEl.innerHTML = dayEvents
        .map(
          ev => `
          <div class="p-3 bg-white rounded-lg border border-gray-200 flex items-center justify-between gap-3">
            <div class="min-w-0 flex items-center gap-2.5">
              <span class="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-bold text-[11px] shrink-0">
                ${escapeAdminCalHtml(ev.time || 'All Day')}
              </span>
              <span class="font-bold text-slate-800 truncate">${escapeAdminCalHtml(ev.title)}</span>
            </div>
            <button
              type="button"
              onclick="deleteAdminCalendarEvent('${escapeAdminCalHtml(ev.id)}')"
              class="text-gray-400 hover:text-red-600 text-xs font-bold px-1.5 py-0.5 transition shrink-0"
              title="Delete event"
            >
              ✕
            </button>
          </div>
        `
        )
        .join('');
    }
  }
}

function selectAdminCalendarDate(dateKey) {
  if (!dateKey) return;
  adminCalendarState.selectedDateKey = dateKey;
  const parsed = parseAdminDateKey(dateKey);
  adminCalendarState.viewYear = parsed.getFullYear();
  adminCalendarState.viewMonth = parsed.getMonth();
  renderAdminCalendar();
}

function shiftAdminCalendarMonth(deltaMonths) {
  const nextDate = new Date(adminCalendarState.viewYear, adminCalendarState.viewMonth + deltaMonths, 1);
  adminCalendarState.viewYear = nextDate.getFullYear();
  adminCalendarState.viewMonth = nextDate.getMonth();
  renderAdminCalendar();
}

function jumpAdminCalendarToday() {
  const now = new Date();
  adminCalendarState.viewYear = now.getFullYear();
  adminCalendarState.viewMonth = now.getMonth();
  adminCalendarState.selectedDateKey = formatAdminDateKey(now);
  renderAdminCalendar();
}

function toggleAdminCalendarForm(forceState) {
  const formEl = document.getElementById('admin-cal-add-form');
  if (!formEl) return;
  const shouldShow =
    typeof forceState === 'boolean' ? forceState : formEl.classList.contains('hidden');
  formEl.classList.toggle('hidden', !shouldShow);
  if (shouldShow) {
    const titleInput = document.getElementById('admin-cal-event-title');
    if (titleInput) titleInput.focus();
  }
}

function handleAddAdminCalendarEvent(e) {
  e.preventDefault();
  const titleInput = document.getElementById('admin-cal-event-title');
  const timeInput = document.getElementById('admin-cal-event-time');
  const title = String(titleInput?.value || '').trim();
  const time = String(timeInput?.value || '').trim();

  if (!title) return;

  const events = readAdminCalendarEvents();
  events.push({
    id: `adm_ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    dateKey: adminCalendarState.selectedDateKey,
    time,
    title,
    createdAt: new Date().toISOString()
  });

  writeAdminCalendarEvents(events);
  if (titleInput) titleInput.value = '';
  if (timeInput) timeInput.value = '';
  toggleAdminCalendarForm(false);
  renderAdminCalendar();
}

function deleteAdminCalendarEvent(eventId) {
  if (!eventId) return;
  const filtered = readAdminCalendarEvents().filter(ev => ev && ev.id !== eventId);
  writeAdminCalendarEvents(filtered);
  renderAdminCalendar();
}

window.renderAdminCalendar = renderAdminCalendar;
window.selectAdminCalendarDate = selectAdminCalendarDate;
window.shiftAdminCalendarMonth = shiftAdminCalendarMonth;
window.jumpAdminCalendarToday = jumpAdminCalendarToday;
window.toggleAdminCalendarForm = toggleAdminCalendarForm;
window.handleAddAdminCalendarEvent = handleAddAdminCalendarEvent;
window.deleteAdminCalendarEvent = deleteAdminCalendarEvent;

document.addEventListener('DOMContentLoaded', () => {
  updateAdminRealtimeClock();
  renderAdminCalendar();
  setInterval(updateAdminRealtimeClock, 1000);
});

window.addEventListener('storage', (e) => {
  if (!e.key || e.key === ADMIN_CALENDAR_STORAGE_KEY) {
    renderAdminCalendar();
  }
});

window.addEventListener('les:admin-calendar-updated', renderAdminCalendar);

// ==================== CALENDAR & SCHEDULES ====================
function renderRealtimeCalendar() {
  const monthYearHeader = document.getElementById('currentMonthYear');
  const daysGrid = document.getElementById('calendarDaysGrid');
  if (!monthYearHeader || !daysGrid) return;

  const today = new Date();
  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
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

function loadSavedSchedules() {
  const itemList = document.getElementById('scheduleItemList');
  if (!itemList) return;
  itemList.innerHTML = '';

  const schedules = JSON.parse(localStorage.getItem('les_teacher_schedules')) || [];
  if (schedules.length === 0) {
    itemList.innerHTML = '<p class="text-gray-400 text-center py-2 italic">No schedule items added.</p>';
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

// ==================== ECP / IPCRF DOCUMENTS ====================
function sanitizeEcpPositionLabel(rawPosition, fallback = 'Faculty Member') {
  const cleaned = String(rawPosition || '')
    .replace(/\s*\(\s*SG[-\s]*\d+(?:\s*\/\s*Step\s*\d+)?(?:\s*\([^)]*\))?\s*\)/gi, '')
    .replace(/\s*•\s*SG[-\s]*\d+\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned || fallback;
}

function refreshEcpViews() {
  if (typeof renderTeacherEcpVertical === 'function') {
    renderTeacherEcpVertical();
  }
  if (typeof renderAdminEcpSubmissions === 'function') {
    renderAdminEcpSubmissions();
  }
}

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

  if (Array.isArray(typeof ECP_REQUIREMENTS !== 'undefined' ? ECP_REQUIREMENTS : null)) {
    ECP_REQUIREMENTS.forEach(item => {
      if (docs[item.key]) return;
      const legacyDoc = (item.aliases || []).map(alias => docs[alias]).find(Boolean);
      if (legacyDoc) docs[item.key] = legacyDoc;
    });
  }

  return docs;
}

function saveEcpDocument(teacherId, reqKey, fileObj) {
  const cleanId = getEcpTeacherIds(teacherId)[0];
  const storageKey = `les_ecp_docs_${cleanId}`;
  const existing = loadEcpDocuments(cleanId);
  existing[reqKey] = fileObj;

  try {
    localStorage.setItem(storageKey, JSON.stringify(existing));
    window.dispatchEvent(new CustomEvent('ecp:documents-changed', {
      detail: { teacherId: cleanId, reqKey }
    }));
    refreshEcpViews();
    return true;
  } catch (err) {
    console.error('Failed saving ECP document:', err);
    alert('Hindi na-save ang file—maaaring puno na ang browser storage (localStorage limit). Subukan ang mas maliit na file.');
    return false;
  }
}

window.triggerEcpUpload = function (reqKey) {
  if (!reqKey) return;

  const teacherId = getEcpTeacherId();
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx';
  fileInput.style.display = 'none';

  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.remove();
    if (!file) return;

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

      saveEcpDocument(teacherId, reqKey, record);
    };

    reader.onerror = () => {
      alert('Failed to read the selected file.');
    };

    reader.readAsDataURL(file);
  });

  document.body.appendChild(fileInput);
  fileInput.click();
};

function renderTeacherEcpVertical() {
  const tbody = document.getElementById('ecp-vertical-tbody');
  const badge = document.getElementById('ecpProgressBadge');
  if (!tbody) return;

  const teacherId = getEcpTeacherId();
  const docs = loadEcpDocuments(teacherId);
  const ecpItems = Array.isArray(typeof ECP_REQUIREMENTS !== 'undefined' ? ECP_REQUIREMENTS : null)
    ? ECP_REQUIREMENTS
    : [];

  let uploadedCount = 0;
  tbody.replaceChildren();

  ecpItems.forEach(item => {
    const file = docs[item.key];
    const isUploaded = Boolean(file && file.dataUrl);
    if (isUploaded) uploadedCount++;

    const tr = document.createElement('tr');
    tr.className = 'hover:bg-gray-50/80 align-middle';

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

    const uploadTd = document.createElement('td');
    uploadTd.className = 'p-3 border-r border-gray-200 text-center';

    const uploadBtn = document.createElement('button');
    uploadBtn.type = 'button';
    uploadBtn.className = 'px-4 py-1.5 rounded-md bg-brand-orange hover:bg-orange-600 text-white font-bold text-xs transition shadow-sm';
    uploadBtn.textContent = 'Upload File';
    uploadBtn.addEventListener('click', () => {
      if (typeof triggerEcpUpload === 'function') triggerEcpUpload(item.key);
    });
    uploadTd.appendChild(uploadBtn);

    const seeTd = document.createElement('td');
    seeTd.className = 'p-3';

    if (isUploaded) {
      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'text-brand-orange hover:underline font-bold text-xs';
      viewBtn.textContent = file.name || 'View file';
      viewBtn.addEventListener('click', () => {
        if (typeof viewAdminTeacherEcpFile === 'function') viewAdminTeacherEcpFile(teacherId, item.key);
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

function getAdminEcpTeachersList() {
  const map = new Map();
  const addEntry = (id, name, position) => {
    const teacherId = String(id || '').trim();
    if (!teacherId) return;
    map.set(teacherId, {
      id: teacherId,
      name: String(name || teacherId),
      position: sanitizeEcpPositionLabel(position, 'Faculty Member')
    });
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

  if (String(doc.type || '').startsWith('image/') || /^data:image\//i.test(doc.dataUrl)) {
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
  const reqDefs = Array.isArray(typeof ECP_REQUIREMENTS !== 'undefined' ? ECP_REQUIREMENTS : null)
    ? ECP_REQUIREMENTS
    : [];

  const rowsData = getAdminEcpTeachersList()
    .map(teacher => {
      const cleanPosition = sanitizeEcpPositionLabel(teacher.position, 'Faculty Member');
      const docs = typeof loadEcpDocuments === 'function' ? loadEcpDocuments(teacher.id) : {};
      const uploadedItems = reqDefs
        .filter(req => Boolean(docs[req.key]?.dataUrl))
        .map(req => ({ req, file: docs[req.key] }));

      return {
        ...teacher,
        position: cleanPosition,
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
    tr.className = 'hover:bg-gray-50/80 align-top border-b border-gray-200';

    const infoTd = document.createElement('td');
    infoTd.className = 'p-3.5 border-r border-gray-200 min-w-[180px]';
    const nameEl = document.createElement('p');
    nameEl.className = 'font-black text-slate-900 text-xs';
    nameEl.textContent = entry.name;
    const metaEl = document.createElement('p');
    metaEl.className = 'text-[10px] text-gray-500 mt-0.5';
    metaEl.textContent = `${entry.id} • ${entry.position}`;
    infoTd.append(nameEl, metaEl);

    const progTd = document.createElement('td');
    progTd.className = 'p-3.5 border-r border-gray-200 whitespace-nowrap';
    const progBadge = document.createElement('span');
    progBadge.className = 'px-2.5 py-1 rounded-full bg-orange-50 text-brand-orange border border-orange-200 font-extrabold text-[11px]';
    progBadge.textContent = `${entry.uploadedCount} / ${entry.totalCount} Uploaded`;
    progTd.appendChild(progBadge);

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

        const actionsWrap = document.createElement('div');
        actionsWrap.className = 'flex items-center gap-1.5 shrink-0';

        const viewBtn = document.createElement('button');
        viewBtn.type = 'button';
        viewBtn.className = 'px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-900 text-white font-bold text-[10px] transition';
        viewBtn.textContent = 'View File';
        viewBtn.addEventListener('click', () => viewAdminTeacherEcpFile(entry.id, req.key));

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] transition';
        deleteBtn.textContent = 'Delete';
        deleteBtn.addEventListener('click', () => deleteAdminTeacherEcpFile(entry.id, req.key));

        actionsWrap.append(viewBtn, deleteBtn);
        row.append(labelBlock, actionsWrap);
        listWrap.appendChild(row);
      });
      filesTd.appendChild(listWrap);
    }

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

function deleteAdminTeacherEcpFile(teacherId, reqKey) {
  const cleanId = String(teacherId || '').trim();
  const cleanKey = String(reqKey || '').trim();
  if (!cleanId || !cleanKey) return;

  const reqDef = typeof ECP_REQUIREMENTS !== 'undefined'
    ? ECP_REQUIREMENTS.find(item => item.key === cleanKey)
    : null;
  const docs = typeof loadEcpDocuments === 'function' ? loadEcpDocuments(cleanId) : {};
  const targetDoc = docs[cleanKey];
  const fileLabel = targetDoc?.name || reqDef?.label || cleanKey;

  const confirmed = confirm(
    `Delete uploaded requirement "${fileLabel}" for ${cleanId}? This action cannot be undone.`
  );
  if (!confirmed) return;

  const keysToRemove = new Set([
    cleanKey,
    ...(Array.isArray(reqDef?.aliases) ? reqDef.aliases : [])
  ]);
  const candidateIds = typeof getEcpTeacherIds === 'function'
    ? getEcpTeacherIds(cleanId)
    : [cleanId];

  for (const prefix of ['les_ecp_docs_', 'les_ipcrf_docs_']) {
    for (const id of candidateIds) {
      const storageKey = `${prefix}${id}`;
      try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;

        let changed = false;
        keysToRemove.forEach(k => {
          if (Object.prototype.hasOwnProperty.call(parsed, k)) {
            delete parsed[k];
            changed = true;
          }
        });

        if (changed) {
          localStorage.setItem(storageKey, JSON.stringify(parsed));
        }
      } catch (err) {
        console.error(`Failed deleting ECP document from ${storageKey}:`, err);
      }
    }
  }

  window.dispatchEvent(new CustomEvent('ecp:documents-changed', {
    detail: { teacherId: candidateIds[0] || cleanId, reqKey: cleanKey }
  }));

  refreshEcpViews();
}


// ==================== PASSWORD SETTINGS ====================
window.updatePassword = function () {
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

    admins = storedAdmins;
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
      syncTeachersStorage(storedTeachers);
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

// ==================== CERTIFICATES MODULE ====================
(function () {
  const CERT_KEY = 'les_certificate_records';
  const CERT_TICK = 'les_certificate_last_update';
  const CERT_NOTIF_KEY = 'les_certificate_notifications';

  function parsePointsValue(val) {
    const num = parseFloat(String(val ?? '0').replace(/[^0-9.-]/g, ''));
    return Number.isFinite(num) && num >= 0 ? +num.toFixed(2) : 0;
  }

  function formatPointsLabel(pts) {
    const clean = parsePointsValue(pts);
    return `${clean} ${clean === 1 ? 'pt' : 'pts'}`;
  }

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

  function loadCertNotifications() {
    try {
      const raw = localStorage.getItem(CERT_NOTIF_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function pushCertificateNotification(certRecord, pts) {
    if (!certRecord) return;
    const list = loadCertNotifications();
    const notif = {
      id: `cert_notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      teacherId: String(certRecord.teacherId || '').trim(),
      teacherName: String(certRecord.teacherName || '').trim(),
      title: `Certificate Verified (${formatPointsLabel(pts)})`,
      message: `Admin verified "${certRecord.seminarTitle}" and awarded ${formatPointsLabel(pts)}.`,
      createdAt: new Date().toLocaleString(),
      timestamp: Date.now(),
      unread: true
    };
    list.unshift(notif);
    localStorage.setItem(CERT_NOTIF_KEY, JSON.stringify(list.slice(0, 100)));

    try {
      const genericKeys = ['les_notifications', 'les_teacher_notifications'];
      genericKeys.forEach(k => {
        const existing = JSON.parse(localStorage.getItem(k) || 'null');
        if (Array.isArray(existing)) {
          existing.unshift(notif);
          localStorage.setItem(k, JSON.stringify(existing.slice(0, 100)));
        }
      });
    } catch (_) {}
  }

  function renderCertificateNotificationsIntoDashboard() {
    const container =
      document.getElementById('dashboard-notifications-container') ||
      document.getElementById('teacher-notifications-container');
    if (!container) return;

    const tc = getCurrentTeacher();
    const mineNotifs = loadCertNotifications().filter(
      n => String(n.teacherId || '').trim().toLowerCase() === String(tc.id || '').trim().toLowerCase()
    );
    if (!mineNotifs.length) return;

    const existingCertNodes = container.querySelectorAll('[data-cert-notif="true"]');
    existingCertNodes.forEach(el => el.remove());

    mineNotifs.slice(0, 3).forEach(n => {
      const item = document.createElement('div');
      item.setAttribute('data-cert-notif', 'true');
      item.className = 'p-2.5 bg-indigo-50/70 rounded-lg border border-indigo-200 text-xs space-y-0.5';
      item.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <span class="font-bold text-indigo-950">${n.title}</span>
          <span class="text-[10px] text-indigo-600 font-semibold">${n.createdAt || 'Just now'}</span>
        </div>
        <p class="text-[11px] text-slate-700">${n.message}</p>
      `;
      container.prepend(item);
    });
  }

  function saveCerts(list) {
    localStorage.setItem(CERT_KEY, JSON.stringify(list));
    localStorage.setItem(CERT_TICK, String(Date.now()));
    renderAdminCertificates();
    renderTeacherCertificates();
    renderCertificateNotificationsIntoDashboard();
    if (typeof window.renderTeacherDashboardNotifications === 'function') {
      try { window.renderTeacherDashboardNotifications(); } catch (_) {}
    }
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

    const id = String(u?.id || u?.employee_id || u?.depedId || window.currentLoggedTeacherId || '1234').trim();
    const found = getTeachersList().find(t => t.id === id);
    return {
      id,
      name: String(u?.fullname || u?.name || found?.name || ('Teacher ' + id)).trim(),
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
            <p class="text-xs font-semibold text-gray-500">Assign seminars/certificates, verify uploads, and set certificate points</p>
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

        <form id="adminCertAssignForm" onsubmit="handleAdminAssignCertificate(event)" class="bg-white border border-gray-300 rounded-2xl shadow-sm p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end mb-4">
          <div>
            <label class="block text-[11px] font-black text-gray-700 uppercase mb-1">Teacher</label>
            <select id="adminCertTeacherSelect" required class="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-gray-50 outline-none">
              <option value="">Select Teacher...</option>
            </select>
          </div>
          <div class="md:col-span-2">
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
                  <th class="p-3.5 border-r border-gray-200 text-center">Points</th>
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
        points: 0,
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
      points: 0,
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
              points: r.status === 'VERIFIED' ? parsePointsValue(r.points) : 0,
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
    const currentList = loadCerts();
    const target = currentList.find(r => r.id === recId);
    if (!target) return;

    const defaultPts = parsePointsValue(target.points);
    const input = prompt(
      `Ilagay ang points para sa "${target.seminarTitle}" (${target.teacherName}):`,
      String(defaultPts)
    );
    if (input === null) return;

    const pts = parsePointsValue(input);
    const updatedRecord = { ...target, points: pts, status: 'VERIFIED', updatedAt: Date.now() };
    pushCertificateNotification(updatedRecord, pts);
    saveCerts(currentList.map(r => (r.id === recId ? updatedRecord : r)));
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
      tbody.innerHTML = '<tr><td colspan="6" class="p-8 text-center text-gray-400 italic text-xs">No seminar or certificate record is listed.</td></tr>';
      return;
    }

    rows.forEach(r => {
      const hasUp = Boolean(r.teacherFile && r.teacherFile.dataUrl);
      const pts = parsePointsValue(r.points);
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-gray-50/80 align-top border-b border-gray-200';

      const statusCls = r.status === 'VERIFIED' ? 'bg-emerald-100 text-emerald-800' : hasUp ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800';
      const statusTxt = r.status === 'VERIFIED' ? 'VERIFIED' : hasUp ? 'UPLOADED' : 'PENDING UPLOAD';
      const ptsBadgeCls = r.status === 'VERIFIED' && pts > 0
        ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
        : 'bg-gray-100 text-gray-600 border border-gray-200';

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
          <span class="px-2.5 py-1 rounded-full ${ptsBadgeCls} text-[10px] font-black">${formatPointsLabel(pts)}</span>
        </td>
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
        filesCell.innerHTML = '<p class="text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 text-[11px] italic">Waiting for a PDF or image upload from the teacher.</p>';
      }

      if (r.adminFile && r.adminFile.dataUrl) {
        const abox = document.createElement('div');
        abox.className = 'flex items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 mt-2';
        abox.innerHTML = `<div class="min-w-0"><p class="font-bold text-slate-700 text-[10px] uppercase">Admin Attachment</p><p class="text-[11px] text-gray-600 truncate">${r.adminFile.name}</p></div><button type="button" class="px-2 py-1 rounded bg-gray-200 text-slate-800 font-bold text-[10px] shrink-0">Preview</button>`;
        abox.querySelector('button').addEventListener('click', () => window.openCertFilePreview(r.adminFile));
        filesCell.appendChild(abox);
      }

      const actCell = tr.querySelector('.cert-actions-cell');
      if (hasUp) {
        const vb = document.createElement('button');
        vb.type = 'button';
        vb.className = r.status === 'VERIFIED'
          ? 'px-2.5 py-1 rounded bg-indigo-600 text-white font-bold text-[10px] mr-1.5'
          : 'px-2.5 py-1 rounded bg-emerald-600 text-white font-bold text-[10px] mr-1.5';
        vb.textContent = r.status === 'VERIFIED' ? 'Edit Points' : 'Verify & Set Points';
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
    const totalEarnedPoints = mine
      .filter(r => r.status === 'VERIFIED')
      .reduce((sum, r) => sum + parsePointsValue(r.points), 0);

    if (badge) {
      badge.textContent = `${upCount} / ${mine.length} Uploaded • ${formatPointsLabel(totalEarnedPoints)} Verified`;
    }

    grid.innerHTML = '';
    if (!mine.length) {
      grid.innerHTML = '<div class="col-span-full p-8 text-center text-gray-400 italic text-xs border border-dashed border-gray-200 rounded-xl">No seminar has been assigned yet. You may also upload a certificate above.</div>';
      return;
    }

    mine.forEach(r => {
      const hasUp = Boolean(r.teacherFile && r.teacherFile.dataUrl);
      const pts = parsePointsValue(r.points);
      const card = document.createElement('div');
      card.className = 'border border-gray-200 rounded-xl p-4 bg-gray-50/50 flex flex-col justify-between gap-3';
      const statusCls = r.status === 'VERIFIED' ? 'bg-emerald-100 text-emerald-800' : hasUp ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800';
      const statusLbl = r.status === 'VERIFIED' ? 'Verified' : hasUp ? 'Uploaded' : 'Needs File';
      const ptsText = r.status === 'VERIFIED'
        ? `${formatPointsLabel(pts)} (Verified by Admin)`
        : `${formatPointsLabel(0)} (Pending Verification)`;

      card.innerHTML = `
        <div>
          <div class="flex items-start justify-between gap-2">
            <p class="font-bold text-slate-900 text-xs">${r.seminarTitle}</p>
            <span class="px-2 py-0.5 rounded-full ${statusCls} text-[10px] font-black uppercase shrink-0">${statusLbl}</span>
          </div>
          <p class="text-[10px] text-gray-500 mt-1">${r.createdAt || ''}</p>
          <p class="text-[11px] font-bold text-indigo-700 mt-1.5">Points: ${ptsText}</p>
        </div>
        <div class="text-xs bg-white border border-gray-200 rounded-lg p-2.5">
          ${hasUp ? `<span class="font-bold text-brand-orange">${r.teacherFile.name}</span>` : '<span class="text-gray-400 italic">No PDF or image has been uploaded yet.</span>'}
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
    if (!e.key || e.key === CERT_KEY || e.key === CERT_TICK || e.key === CERT_NOTIF_KEY || e.key === 'les_teachers' || e.key === 'les_current_user') {
      renderAdminCertificates();
      renderTeacherCertificates();
      renderCertificateNotificationsIntoDashboard();
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    ensureCertUIInsideSection();
    renderAdminCertificates();
    renderTeacherCertificates();
    renderCertificateNotificationsIntoDashboard();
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

// ==================== INITIALIZATION & EVENT LISTENERS ====================
document.addEventListener('DOMContentLoaded', () => {
  if (typeof updateTeacherHeaderProfile === 'function') updateTeacherHeaderProfile();
  if (typeof checkInitialSetupState === 'function') checkInitialSetupState();
  if (typeof renderRealtimeCalendar === 'function') renderRealtimeCalendar();
  if (typeof loadSavedSchedules === 'function') loadSavedSchedules();
  if (typeof renderAdminTeacherTable === 'function') renderAdminTeacherTable();
  if (typeof renderAdminPayrollTable === 'function') renderAdminPayrollTable();
  if (typeof renderTeacherProfileView === 'function') renderTeacherProfileView();
  if (typeof calculateLiveDeductions === 'function') calculateLiveDeductions();
  if (typeof renderTeacherPayroll === 'function') renderTeacherPayroll();
  if (typeof renderTeacherLeaveBalances === 'function') renderTeacherLeaveBalances();
  if (typeof renderTeacherDashboardNotifications === 'function') renderTeacherDashboardNotifications();
  if (typeof renderAdminLeaveManagement === 'function') renderAdminLeaveManagement();
  if (typeof renderTeacherEcpVertical === 'function') renderTeacherEcpVertical();
  if (typeof renderAdminEcpSubmissions === 'function') renderAdminEcpSubmissions();

  // Re-render after initial Supabase hydration window
  setTimeout(() => {
    if (typeof window.syncAllTeacherRecordsNow === 'function') {
      window.syncAllTeacherRecordsNow();
    } else {
      if (typeof renderAdminTeacherTable === 'function') renderAdminTeacherTable();
      if (typeof renderAdminPayrollTable === 'function') renderAdminPayrollTable();
      if (typeof renderTeacherPayroll === 'function') renderTeacherPayroll();
      if (typeof renderTeacherProfileView === 'function') renderTeacherProfileView();
    }
  }, 600);

  const inputEl =
    document.getElementById('teacherChatInput') ||
    document.querySelector('input[placeholder*="Type your message to admin"]');

  if (inputEl) {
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
  }
});

setInterval(() => {
  const now = new Date();
  let h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const clockEl = document.getElementById('live-clock');
  if (clockEl) clockEl.innerText = `${h}:${m} ${ampm}`;

  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const dateEl = document.getElementById('live-date');
  if (dateEl) dateEl.innerText = `${months[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;

  const dayEl = document.getElementById('live-day');
  if (dayEl) dayEl.innerText = days[now.getDay()];
}, 1000);

window.addEventListener('storage', (event) => {
  if (event.key === 'les_chats') {
    syncAllLiveChats();
  }
  if (
    !event.key ||
    event.key.startsWith('les_ecp_docs_') ||
    event.key.startsWith('les_ipcrf_docs_') ||
    event.key === 'les_teachers' ||
    event.key === 'les_current_user'
  ) {
    renderTeacherEcpVertical();
    renderAdminEcpSubmissions();
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    syncAllLiveChats();
    renderAdminEcpSubmissions();
  }
});

window.addEventListener('focus', () => {
  syncAllLiveChats();
  renderTeacherEcpVertical();
  renderAdminEcpSubmissions();
});

window.addEventListener('ecp:documents-changed', () => {
  renderTeacherEcpVertical();
  renderAdminEcpSubmissions();
});

document.addEventListener('click', (e) => {
  const teacherNavBtn = e.target.closest('#teacher-portal-wrapper aside button, #teacher-portal-wrapper aside a, #teacher-portal-wrapper nav button, #teacher-portal-wrapper nav a');
  if (!teacherNavBtn) return;
  forceHideAdminCertInTeacherPortal();
  setTimeout(forceHideAdminCertInTeacherPortal, 0);
  setTimeout(forceHideAdminCertInTeacherPortal, 50);
}, true);

(function installAutomaticTeacherSync() {
  if (window.__lesAutoSyncInstalled) return;
  window.__lesAutoSyncInstalled = true;

  let isSyncing = false;
  const lastKnownTeachersMap = new Map();

  function getTeacherKey(t) {
    return String(t?.id || t?.employee_id || t?.teacherId || t?.depedId || '').trim();
  }

  function snapshotCurrentTeachers() {
    try {
      const list = JSON.parse(localStorage.getItem('les_teachers') || '[]');
      if (!Array.isArray(list)) return;
      list.forEach(t => {
        const key = getTeacherKey(t);
        if (key) lastKnownTeachersMap.set(key, { ...t });
      });
    } catch (_) {}
  }

  function extractSG(str) {
    const m = String(str || '').match(/SG-\d+/i);
    return m ? m[0].toUpperCase() : '';
  }

  function extractRankOrTitle(str) {
    const raw = String(str || '').trim();
    if (!raw) return '';
    const paren = raw.match(/\(([^)]+)\)/);
    if (paren && /teacher|master|principal|head|coordinator/i.test(paren[1])) {
      return paren[1].trim();
    }
    const cleaned = raw
      .replace(/\(SG-\d+[^)]*\)/gi, '')
      .replace(/SG-\d+\s*\/\s*Step\s*\d+/gi, '')
      .replace(/SG-\d+/gi, '')
      .replace(/\s*\/\s*Step\s*\d+/gi, '')
      .replace(/\s*-\s*$/, '')
      .trim();
    return cleaned || raw;
  }

  function normalizeTeacherEntry(entry, prevEntry) {
    if (!entry || typeof entry !== 'object') return entry;

    const prevSG = extractSG(prevEntry?.salaryGrade) || extractSG(prevEntry?.position) || extractSG(prevEntry?.sg);
    const curPosSG = extractSG(entry.position);
    const curGradeSG = extractSG(entry.salaryGrade) || extractSG(entry.sg);

    let activeSG = curGradeSG || curPosSG || prevSG;
    if (curPosSG && prevSG && curPosSG !== prevSG && curGradeSG === prevSG) {
      activeSG = curPosSG;
    } else if (curGradeSG && prevSG && curGradeSG !== prevSG && curPosSG === prevSG) {
      activeSG = curGradeSG;
    } else if (curPosSG && curGradeSG && curPosSG !== curGradeSG) {
      activeSG = curGradeSG;
    }

    const prevRank = extractRankOrTitle(prevEntry?.position);
    const curRank = extractRankOrTitle(entry.position);
    const rankTitle =
      (curRank && prevRank && curRank !== prevRank ? curRank : curRank || prevRank) ||
      'Teacher I';

    const nextPosition = activeSG ? `${rankTitle} (${activeSG})` : rankTitle;

    let nextSalaryGrade = entry.salaryGrade;
    if (activeSG) {
      if (typeof nextSalaryGrade === 'string' && nextSalaryGrade.trim()) {
        nextSalaryGrade = /SG-\d+/i.test(nextSalaryGrade)
          ? nextSalaryGrade.replace(/SG-\d+/i, activeSG)
          : `${activeSG} ${nextSalaryGrade.trim()}`;
      } else {
        nextSalaryGrade = activeSG;
      }
    }

    return {
      ...entry,
      position: nextPosition,
      salaryGrade: nextSalaryGrade,
      ...(activeSG ? { sg: activeSG } : {})
    };
  }

  function safeRun(fnName) {
    const fn = window[fnName] ?? (typeof globalThis[fnName] === 'function' ? globalThis[fnName] : null);
    if (typeof fn !== 'function') return;
    try {
      fn();
    } catch (err) {
      console.warn(`[AutoSync] Skipped ${fnName} due to runtime error:`, err?.message || err);
    }
  }

  function runFullSync(changedKey) {
    if (isSyncing) return;
    isSyncing = true;

    try {
      let rawTeachers = [];
      try {
        rawTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
      } catch (_) {
        rawTeachers = [];
      }

      const syncedTeachers = Array.isArray(rawTeachers)
        ? rawTeachers.map(t => {
            const key = getTeacherKey(t);
            const prev = key ? lastKnownTeachersMap.get(key) : undefined;
            const normalized = normalizeTeacherEntry(t, prev);
            if (key) lastKnownTeachersMap.set(key, { ...normalized });
            return normalized;
          })
        : rawTeachers;

      if (Array.isArray(syncedTeachers)) {
        origSetItem('les_teachers', JSON.stringify(syncedTeachers));
      }

      let curUser = null;
      try {
        curUser = JSON.parse(localStorage.getItem('les_current_user') || 'null');
      } catch (_) {
        curUser = null;
      }

      if (curUser && typeof curUser === 'object') {
        const curIds = [curUser.id, curUser.employee_id, curUser.teacherId, curUser.depedId]
          .map(v => String(v || '').trim())
          .filter(Boolean);

        const matched = Array.isArray(syncedTeachers)
          ? syncedTeachers.find(t =>
              [t?.id, t?.employee_id, t?.teacherId, t?.depedId]
                .map(v => String(v || '').trim())
                .some(id => id && curIds.includes(id))
            )
          : null;

        const mergedUser = normalizeTeacherEntry(
          matched ? { ...curUser, ...matched } : curUser,
          curUser
        );

        origSetItem('les_current_user', JSON.stringify(mergedUser));
        if (typeof currentUser !== 'undefined') currentUser = mergedUser;
        window.currentUser = mergedUser;
        window.activeUser = mergedUser;
      }

      try {
        const salRaw = JSON.parse(localStorage.getItem('les_teacher_salary_profile') || 'null');
        if (salRaw && typeof salRaw === 'object' && !Array.isArray(salRaw) && Array.isArray(syncedTeachers)) {
          let salChanged = false;
          const nextSal = { ...salRaw };

          syncedTeachers.forEach(t => {
            const tid = getTeacherKey(t);
            if (!tid || !nextSal[tid] || typeof nextSal[tid] !== 'object') return;
            const prof = nextSal[tid];
            const sg = extractSG(t.salaryGrade) || extractSG(t.position) || extractSG(t.sg);
            if (!sg) return;

            const updatedProf = { ...prof, position: t.position };
            if (typeof updatedProf.salaryGrade === 'string' && updatedProf.salaryGrade.trim()) {
              updatedProf.salaryGrade = /SG-\d+/i.test(updatedProf.salaryGrade)
                ? updatedProf.salaryGrade.replace(/SG-\d+/i, sg)
                : `${sg} ${updatedProf.salaryGrade.trim()}`;
            } else {
              updatedProf.salaryGrade = t.salaryGrade || sg;
            }

            if (typeof updatedProf.paygrade === 'string' && updatedProf.paygrade.trim()) {
              updatedProf.paygrade = /SG-\d+/i.test(updatedProf.paygrade)
                ? updatedProf.paygrade.replace(/SG-\d+/i, sg)
                : `${sg} ${updatedProf.paygrade.trim()}`;
            } else {
              updatedProf.paygrade = updatedProf.salaryGrade;
            }

            if (JSON.stringify(updatedProf) !== JSON.stringify(prof)) {
              nextSal[tid] = updatedProf;
              salChanged = true;
            }
          });

          if (salChanged) {
            origSetItem('les_teacher_salary_profile', JSON.stringify(nextSal));
          }
        }
      } catch (_) {}

      if (changedKey !== 'les:payroll-updated') {
        try {
          window.dispatchEvent(new Event('les:payroll-updated'));
        } catch (_) {}
      }

      safeRun('renderAdminTeacherTable');
      safeRun('renderAdminPayrollTable');
      safeRun('renderTeacherDashboardGreeting');
      safeRun('renderTeacherPayroll');
      safeRun('renderTeacherProfileView');
      safeRun('renderTeacherEcpVertical');
      safeRun('renderAdminEcpSubmissions');
      safeRun('updateTeacherHeaderProfile');
    } finally {
      isSyncing = false;
    }
  }

  snapshotCurrentTeachers();

  const origSetItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = function (key, value) {
    if (
      !isSyncing &&
      (key === 'les_teachers' ||
        key === 'les_current_user' ||
        key === 'les_teacher_salary_profile' ||
        key === 'currentUser' ||
        key === 'activeUser')
    ) {
      snapshotCurrentTeachers();
      origSetItem(key, value);
      queueMicrotask(() => runFullSync(key));
      return;
    }
    origSetItem(key, value);
  };

  document.addEventListener('submit', () => {
    snapshotCurrentTeachers();
    setTimeout(() => runFullSync('form-submit'), 30);
  }, true);

  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('button, [role="button"]');
    if (!btn) return;
    const label = String(btn.textContent || '').trim().toLowerCase();
    if (/save|update|apply|confirm/.test(label)) {
      snapshotCurrentTeachers();
      setTimeout(() => runFullSync('button-click'), 50);
    }
  }, true);

  window.addEventListener('storage', (e) => {
    if (!e.key || ['les_teachers', 'les_current_user', 'les_teacher_salary_profile'].includes(e.key)) {
      runFullSync(e.key || 'storage');
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      snapshotCurrentTeachers();
      runFullSync('dom-ready');
    });
  } else {
    snapshotCurrentTeachers();
    runFullSync('init');
  }

  window.syncAllTeacherRecordsNow = () => {
    snapshotCurrentTeachers();
    runFullSync('manual-api');
  };
})();

// ==================== MOBILE ADMIN PAYROLL ROSTER CARD RENDERER ====================
function splitPayrollRankAndSg(positionText, salaryGradeText) {
  const combined = `${positionText || ''} ${salaryGradeText || ''}`.trim();
  const sgMatch = combined.match(/SG-\d+|SG\s*\d+/i);
  const sgLine = sgMatch ? sgMatch[0].toUpperCase().replace(/^SG(\d+)$/, 'SG $1') : 'SG 11';

  const rankCandidate = String(positionText || salaryGradeText || '')
    .replace(/\(SG-\d+[^)]*\)/gi, '')
    .replace(/SG-\d+\s*\/\s*Step\s*\d+/gi, '')
    .replace(/SG\s*\d+/gi, '')
    .replace(/[()]/g, '')
    .replace(/\s*-\s*$/, '')
    .trim();

  return {
    rankLine: rankCandidate || 'Teacher I',
    sgLine
  };
}

function syncAdminPayrollViewportVisibility() {
  const isMobile = window.innerWidth < 768;
  const cardContainer = document.getElementById('admin-payroll-card-list');
  const tableWrap =
    document.querySelector('#view-ad-payroll .payroll-table-wrap') ||
    document.querySelector('#view-ad-payroll table')?.parentElement;

  if (cardContainer) {
    cardContainer.style.display = isMobile ? 'block' : 'none';
  }
  if (tableWrap) {
    tableWrap.style.display = isMobile ? 'none' : 'block';
  }
}

function renderAdminPayrollTable() {
  const cardContainer = document.getElementById('admin-payroll-card-list');
  const tbody =
    document.getElementById('admin-payroll-table-body') ||
    document.querySelector('#view-ad-payroll tbody') ||
    document.querySelector('#ad-pay-tab-summary tbody');

  if (!cardContainer && !tbody) return;

  let storedTeachers = [];
  try {
    const parsedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    storedTeachers = Array.isArray(parsedTeachers) ? parsedTeachers : [];
  } catch {
    storedTeachers = [];
  }

  if (storedTeachers.length === 0 && Array.isArray(window.teachers) && window.teachers.length > 0) {
    storedTeachers = window.teachers;
  }

  if (cardContainer) cardContainer.innerHTML = '';
  if (tbody) tbody.innerHTML = '';

  if (storedTeachers.length === 0) {
    if (cardContainer) {
      cardContainer.innerHTML = `<div class="payroll-roster-card text-center text-gray-400 italic text-sm">No registered faculty records found for payroll. Add teachers via the Teacher Directory.</div>`;
    }
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="6" class="py-4 text-center text-gray-400 italic">No registered faculty records found for payroll. Add teachers via the Teacher Directory.</td></tr>`;
    }
    syncAdminPayrollViewportVisibility();
    return;
  }

  const deductionKeys = Array.isArray(window.PAYROLL_DEDUCTION_KEYS)
    ? window.PAYROLL_DEDUCTION_KEYS
    : [];
  const parseAmt =
    typeof safeParseAmount === 'function'
      ? safeParseAmount
      : val => Number(String(val ?? 0).replace(/[^0-9.-]+/g, '')) || 0;
  const fmtPeso =
    typeof safeFormatPeso === 'function'
      ? safeFormatPeso
      : val =>
          `₱${Number(val || 0).toLocaleString('en-PH', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          })}`;
  const escHtml =
    typeof safeEscapeHtml === 'function'
      ? safeEscapeHtml
      : str =>
          String(str ?? '').replace(/[&<>"']/g, ch =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])
          );

  const fallbackGross = parseAmt(window.FALLBACK_PAYROLL_DEFAULTS?.grossPay) || 31705;
  const fallbackAllowances = parseAmt(window.FALLBACK_PAYROLL_DEFAULTS?.allowances) || 0;

  storedTeachers.forEach(t => {
    try {
      const teacherId =
        typeof getTeacherIdCandidates === 'function'
          ? getTeacherIdCandidates(t)[0] || ''
          : String(t.id || t.employee_id || '').trim();
      const teacherName =
        typeof getTeacherNameCandidates === 'function'
          ? getTeacherNameCandidates(t)[0] || 'Teacher'
          : String(t.fullname || t.name || 'Teacher').trim();

      const savedProfile =
        typeof resolveTeacherPayrollProfile === 'function'
          ? resolveTeacherPayrollProfile(t, teacherName)
          : null;

      let teacherProfileOverride = null;
      if (teacherId) {
        try {
          teacherProfileOverride = JSON.parse(
            localStorage.getItem(`les_teacher_profile_${teacherId}`) || 'null'
          );
        } catch {
          teacherProfileOverride = null;
        }
      }

      const sourceRecord = savedProfile || teacherProfileOverride || t;
      const { position, salaryGrade: salaryGradeDisplay } =
        typeof resolveEffectiveRankAndGrade === 'function'
          ? resolveEffectiveRankAndGrade(t, teacherProfileOverride, savedProfile)
          : {
              position: t.position || 'Teacher I',
              salaryGrade: t.salaryGrade || 'SG-11'
            };

      const syncedPosition =
        typeof formatPositionFromGrade === 'function' && /SG-\d+/i.test(salaryGradeDisplay)
          ? formatPositionFromGrade(salaryGradeDisplay, position)
          : position;

      const { rankLine, sgLine } = splitPayrollRankAndSg(syncedPosition, salaryGradeDisplay);

      const hasCustomDeductions = deductionKeys.some(
        key =>
          sourceRecord[key] !== undefined &&
          sourceRecord[key] !== null &&
          sourceRecord[key] !== ''
      );

      const rawBasic =
        sourceRecord.basicSalary !== undefined &&
        sourceRecord.basicSalary !== null &&
        sourceRecord.basicSalary !== ''
          ? sourceRecord.basicSalary
          : sourceRecord.grossSalary;

      const parsedBasic = parseAmt(rawBasic);
      const basicSalary = parsedBasic > 0 ? parsedBasic : fallbackGross;

      const totalDeductions = hasCustomDeductions
        ? +deductionKeys.reduce((sum, key) => sum + parseAmt(sourceRecord[key]), 0).toFixed(2)
        : parseAmt(sourceRecord.totalDeductions ?? sourceRecord.deductions ?? 0);

      const allowances = parseAmt(sourceRecord.allowances ?? fallbackAllowances);
      const netPay = +(basicSalary + allowances - totalDeductions).toFixed(2);

      if (cardContainer) {
        const card = document.createElement('div');
        card.className = 'payroll-roster-card';
        card.innerHTML = `
          <div class="payroll-roster-row">
            <span class="payroll-roster-label">Teacher</span>
            <div class="payroll-roster-value">
              <div class="roster-name"></div>
              <div class="roster-id"></div>
            </div>
          </div>
          <div class="payroll-roster-row">
            <span class="payroll-roster-label">Rank / SG</span>
            <div class="payroll-roster-value">
              <div class="roster-rank"></div>
              <div class="roster-sg"></div>
            </div>
          </div>
          <div class="payroll-roster-row">
            <span class="payroll-roster-label">Basic salary</span>
            <span class="payroll-roster-value roster-basic"></span>
          </div>
          <div class="payroll-roster-row">
            <span class="payroll-roster-label">Deductions</span>
            <span class="payroll-roster-value roster-deductions"></span>
          </div>
          <div class="payroll-roster-row">
            <span class="payroll-roster-label">Net take-home</span>
            <span class="payroll-roster-value font-bold text-slate-900 roster-net"></span>
          </div>
          <div class="payroll-roster-action-wrap"></div>
        `;

        card.querySelector('.roster-name').textContent = teacherName;
        card.querySelector('.roster-id').textContent = teacherId;
        card.querySelector('.roster-rank').textContent = rankLine;
        card.querySelector('.roster-sg').textContent = sgLine;
        card.querySelector('.roster-basic').textContent = fmtPeso(basicSalary);
        card.querySelector('.roster-deductions').textContent = fmtPeso(totalDeductions);
        card.querySelector('.roster-net').textContent = fmtPeso(netPay);

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'payroll-btn-edit';
        editBtn.textContent = 'Edit Deductions';
        editBtn.addEventListener('click', () => {
          if (typeof window.openAdminSalaryAdjustModal === 'function') {
            window.openAdminSalaryAdjustModal(teacherId, teacherName, salaryGradeDisplay);
          }
        });
        card.querySelector('.payroll-roster-action-wrap').appendChild(editBtn);
        cardContainer.appendChild(card);
      }

      if (tbody) {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-white/60 border-b border-gray-200 text-xs';
        tr.innerHTML = `
          <td class="py-3.5">
            <p class="font-bold text-slate-900">${escHtml(teacherName)}</p>
            <p class="text-[10px] text-gray-500">${escHtml(teacherId)} • ${escHtml(syncedPosition)}</p>
          </td>
          <td>${escHtml(salaryGradeDisplay)}</td>
          <td class="font-bold text-slate-800">${escHtml(fmtPeso(basicSalary))}</td>
          <td class="text-red-600 font-bold">${escHtml(fmtPeso(totalDeductions))}</td>
          <td class="text-emerald-600 font-black">${escHtml(fmtPeso(netPay))}</td>
          <td class="text-right space-x-2"></td>
        `;

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'text-blue-600 font-bold hover:underline';
        editBtn.innerHTML = `<i class="fa-solid fa-pen-to-square mr-1"></i> Edit Deductions`;
        editBtn.addEventListener('click', () => {
          if (typeof window.openAdminSalaryAdjustModal === 'function') {
            window.openAdminSalaryAdjustModal(teacherId, teacherName, salaryGradeDisplay);
          }
        });
        tr.lastElementChild.appendChild(editBtn);
        tbody.appendChild(tr);
      }
    } catch (rowErr) {
      console.warn('Skipped payroll row due to error:', rowErr);
    }
  });

  syncAdminPayrollViewportVisibility();
}

window.addEventListener('resize', syncAdminPayrollViewportVisibility);
document.addEventListener('DOMContentLoaded', syncAdminPayrollViewportVisibility);

// ==================== ADMIN PROFILE BUTTON BINDING & DASHBOARD INITIALIZATION ====================
(() => {
  function resolveAnyTeacherId(teacher) {
    return String(
      teacher?.id ||
      teacher?.employee_id ||
      teacher?.teacherId ||
      teacher?.depedId ||
      teacher?.empId ||
      teacher?.email ||
      teacher?.name ||
      teacher?.fullname ||
      ''
    ).trim();
  }

  function bindAdminManageProfileButtons() {
    const view = document.getElementById('view-ad-teachers') || document;
    const buttons = Array.from(view.querySelectorAll('button')).filter((btn) =>
      /manage profile|edit profile/i.test(btn.textContent || '')
    );

    let storedTeachers = [];
    try {
      storedTeachers = JSON.parse(localStorage.getItem('les_teachers') || '[]');
    } catch (e) {
      storedTeachers = [];
    }

    buttons.forEach((btn, idx) => {
      if (btn.dataset.tedmasManageBound === '1') return;
      btn.dataset.tedmasManageBound = '1';
      if (!btn.getAttribute('type')) btn.type = 'button';

      btn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();

        const row = btn.closest('tr, [data-teacher-id], .teacher-card, .card') || btn.parentElement;
        const attrId = String(row?.getAttribute('data-teacher-id') || row?.dataset?.teacherId || '').trim();
        const rowText = String(row?.textContent || '').toLowerCase();

        const matchedTeacher =
          storedTeachers.find((t) => {
            const tid = resolveAnyTeacherId(t);
            const fullName = String(t?.fullname || t?.name || t?.fullName || '').toLowerCase().trim();
            return (attrId && tid === attrId) || (fullName && rowText.includes(fullName));
          }) ||
          storedTeachers[idx] ||
          storedTeachers[0] ||
          null;

        const modal = document.getElementById('adminManageProfileModal');
        if (!modal) return;

        const resolvedId = resolveAnyTeacherId(matchedTeacher);
        if (typeof window.openAdminManageProfileModal === 'function') {
          window.openAdminManageProfileModal(resolvedId);
        }

        modal.classList.remove('hidden');
        modal.style.display = 'flex';

        if (matchedTeacher) {
          const hiddenIdEl = document.getElementById('adProfTeacherId');
          if (hiddenIdEl && !hiddenIdEl.value && resolvedId) {
            hiddenIdEl.value = resolvedId;
          }

          const empIdEl = document.getElementById('adProfEmpId');
          if (empIdEl && !empIdEl.value) {
            empIdEl.value = matchedTeacher.employee_id || matchedTeacher.empId || matchedTeacher.id || '';
          }

          const sgSelect = document.getElementById('adProfSalaryGrade');
          const teacherSg = String(matchedTeacher.sg || matchedTeacher.salaryGrade || '').trim();
          if (sgSelect && teacherSg) {
            const matchedOpt = Array.from(sgSelect.options).find(
              (opt) => opt.value === teacherSg || opt.textContent.includes(teacherSg)
            );
            if (matchedOpt) sgSelect.value = matchedOpt.value;
          }
        }
      });
    });
  }

  function ensureTeacherDashboardInitialized() {
    if (typeof window.initTeacherDashboard === 'function') {
      window.initTeacherDashboard();
    }
    if (typeof window.renderTeacherDashboardNotifications === 'function') {
      window.renderTeacherDashboardNotifications();
    }
    bindAdminManageProfileButtons();
  }

  if (typeof window.renderAdminTeacherTable === 'function' && !window.renderAdminTeacherTable.__tedmasWrapped) {
    const origRenderAdminTeacherTable = window.renderAdminTeacherTable;
    window.renderAdminTeacherTable = function (...args) {
      const result = origRenderAdminTeacherTable.apply(this, args);
      bindAdminManageProfileButtons();
      return result;
    };
    window.renderAdminTeacherTable.__tedmasWrapped = true;
  }

  window.bindAdminManageProfileButtons = bindAdminManageProfileButtons;
  window.ensureTeacherDashboardInitialized = ensureTeacherDashboardInitialized;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureTeacherDashboardInitialized);
  } else {
    ensureTeacherDashboardInitialized();
  }
})();

// ==================== DIRECT CHAT -> public.records SYNC ====================
(function bindDirectChatRecordSync() {
  if (window.__directChatRecordSyncBound) return;
  window.__directChatRecordSyncBound = true;

  async function pushChatThreadToRecords(teacherId) {
    const cleanId = String(teacherId || '').trim();
    const client = window.supabaseClient || window.sb || window.supabase;
    if (!cleanId) {
      console.warn('[DirectRecordSync] Walang nahanap na teacherId.');
      return;
    }
    if (!client || typeof client.from !== 'function') {
      console.warn('[DirectRecordSync] Walang Supabase client.');
      return;
    }

    let chats = {};
    try {
      chats = JSON.parse(localStorage.getItem('les_chats') || '{}');
    } catch (err) {
      console.warn('[DirectRecordSync] JSON parse error sa les_chats:', err);
      return;
    }

    const thread = chats[cleanId];
    if (!thread || !Array.isArray(thread.messages)) {
      console.warn('[DirectRecordSync] Walang thread sa les_chats para sa:', cleanId);
      return;
    }

    const { data: existing, error: selErr } = await client
      .from('records')
      .select('data')
      .eq('collection', 'les_chats')
      .eq('rec_id', cleanId)
      .maybeSingle();

    if (selErr) {
      console.error('[DirectRecordSync] Select error:', selErr);
      return;
    }

    const mergedData = {
      ...(existing?.data && typeof existing.data === 'object' ? existing.data : {}),
      __msgs: true,
      teacherId: cleanId,
      teacherName: thread.teacherName || cleanId,
      messages: thread.messages
    };

    const res = existing
      ? await client
          .from('records')
          .update({ data: mergedData })
          .eq('collection', 'les_chats')
          .eq('rec_id', cleanId)
      : await client
          .from('records')
          .insert([{
            collection: 'les_chats',
            scope: '',
            rec_id: cleanId,
            kind: 'o',
            pos: 0,
            owner_login: cleanId,
            data: mergedData
          }]);

    console.log('[DirectRecordSync] Result para sa', cleanId, 'msgs:', thread.messages.length, res);
  }

  window.pushChatThreadToRecords = pushChatThreadToRecords;

  function resolveTargetTeacherId() {
    if (typeof getCurrentTeacherChatIdSafe === 'function') {
      const tId = getCurrentTeacherChatIdSafe();
      if (tId) return String(tId).trim();
    }
    if (window.currentActiveTeacherId && String(window.currentActiveTeacherId).trim()) {
      return String(window.currentActiveTeacherId).trim();
    }
    if (typeof activeAdminChatTeacherId !== 'undefined' && String(activeAdminChatTeacherId).trim()) {
      return String(activeAdminChatTeacherId).trim();
    }
    if (typeof activeChatTeacherKey !== 'undefined' && String(activeChatTeacherKey).trim()) {
      return String(activeChatTeacherKey).trim();
    }
    return '';
  }

  function wrapSendFn(fnName) {
    const fn = window[fnName];
    if (typeof fn !== 'function' || fn.__recordSyncWrapped) return;

    window[fnName] = function() {
      const beforeId = resolveTargetTeacherId();
      const result = fn.apply(this, arguments);
      setTimeout(() => {
        const afterId = resolveTargetTeacherId() || beforeId;
        pushChatThreadToRecords(afterId);
      }, 200);
      return result;
    };
    window[fnName].__recordSyncWrapped = true;
  }

  setTimeout(() => {
    wrapSendFn('sendTeacherMessage');
    wrapSendFn('sendAdminMessage');
    wrapSendFn('submitTeacherChat');
  }, 300);
})();

// ==================== RELIABLE AUTO-SYNC les_chats -> public.records ====================
(function installReliableLesChatsSync() {
  if (window.__reliableLesChatsSyncInstalled) return;
  window.__reliableLesChatsSyncInstalled = true;

  const pendingTimers = new Map();
  let lastSnapshotJson = '';

  function getClientSafe() {
    return window.supabaseClient || window.sb || window.supabase || null;
  }

  function readChatsSafe() {
    try {
      const raw = localStorage.getItem('les_chats') || '{}';
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  async function upsertTeacherChatThread(teacherId, threadObj) {
    const cleanId = String(teacherId || '').trim();
    const sbClient = getClientSafe();
    if (!cleanId || !sbClient || typeof sbClient.from !== 'function') return;
    if (!threadObj || !Array.isArray(threadObj.messages)) return;

    try {
      const { data: rows, error: selErr } = await sbClient
        .from('records')
        .select('id, scope, data')
        .eq('collection', 'les_chats')
        .eq('rec_id', cleanId);

      if (selErr) {
        console.warn('[ChatAutoSync] Select error for', cleanId, ':', selErr.message || selErr);
        return;
      }

      const existingRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
      const targetScope = existingRow && typeof existingRow.scope === 'string' ? existingRow.scope : '';
      const existingData = existingRow && existingRow.data && typeof existingRow.data === 'object'
        ? existingRow.data
        : {};

      const mergedData = {
        ...existingData,
        __msgs: true,
        teacherId: cleanId,
        teacherName: threadObj.teacherName || existingData.teacherName || cleanId,
        messages: threadObj.messages
      };

      let writeRes;
      if (existingRow && existingRow.id != null) {
        writeRes = await sbClient
          .from('records')
          .update({ data: mergedData })
          .eq('id', existingRow.id);
      } else {
        writeRes = await sbClient
          .from('records')
          .upsert(
            [{
              collection: 'les_chats',
              scope: targetScope,
              rec_id: cleanId,
              kind: 'o',
              pos: 0,
              owner_login: cleanId,
              data: mergedData
            }],
            { onConflict: 'collection,scope,rec_id' }
          );
      }

      if (writeRes.error) {
        console.warn('[ChatAutoSync] Write error for', cleanId, ':', writeRes.error.message || writeRes.error);
      } else {
        console.log('[ChatAutoSync] Saved to public.records ->', cleanId, '| msgs:', threadObj.messages.length);
      }
    } catch (err) {
      console.warn('[ChatAutoSync] Unexpected error for', cleanId, ':', err);
    }
  }
  function queueThreadSync(teacherId, threadObj) {
    const cleanId = String(teacherId || '').trim();
    if (!cleanId || !threadObj || !Array.isArray(threadObj.messages)) return;

    clearTimeout(pendingTimers.get(cleanId));
    const timer = setTimeout(() => {
      pendingTimers.delete(cleanId);
      upsertTeacherChatThread(cleanId, threadObj);
    }, 180);
    pendingTimers.set(cleanId, timer);
  }

  function scanAndSyncChangedThreads(explicitRawJson) {
    let rawJson = typeof explicitRawJson === 'string' ? explicitRawJson : '';
    if (!rawJson) {
      try {
        rawJson = localStorage.getItem('les_chats') || '{}';
      } catch (_) {
        return;
      }
    }

    if (rawJson === lastSnapshotJson) return;
    const prevSnapshotJson = lastSnapshotJson;
    lastSnapshotJson = rawJson;

    let currentChats = {};
    let prevChats = {};
    try { currentChats = JSON.parse(rawJson || '{}'); } catch (_) { return; }
    try { prevChats = JSON.parse(prevSnapshotJson || '{}'); } catch (_) { prevChats = {}; }

    if (!currentChats || typeof currentChats !== 'object') return;

    Object.keys(currentChats).forEach(key => {
      const currThread = currentChats[key];
      const prevThread = prevChats[key];
      if (!currThread || !Array.isArray(currThread.messages)) return;

      const currLen = currThread.messages.length;
      const prevLen = Array.isArray(prevThread?.messages) ? prevThread.messages.length : -1;
      const currLastId = currLen > 0 ? String(currThread.messages[currLen - 1]?.id || '') : '';
      const prevLastId = prevLen > 0 ? String(prevThread.messages[prevLen - 1]?.id || '') : '';
      const currLastText = currLen > 0 ? String(currThread.messages[currLen - 1]?.text || '') : '';
      const prevLastText = prevLen > 0 ? String(prevThread.messages[prevLen - 1]?.text || '') : '';

      if (
        !prevSnapshotJson ||
        currLen !== prevLen ||
        currLastId !== prevLastId ||
        currLastText !== prevLastText
      ) {
        queueThreadSync(key, currThread);
      }
    });
  }

  // 1) Hook Storage.prototype.setItem
  const storageProto = typeof Storage !== 'undefined' ? Storage.prototype : null;
  if (storageProto && typeof storageProto.setItem === 'function' && !storageProto.setItem.__reliableLesChatsHook) {
    const nativeSetItem = storageProto.setItem;
    storageProto.setItem = function(key, value) {
      const ret = nativeSetItem.apply(this, arguments);
      if (this === window.localStorage && key === 'les_chats') {
        scanAndSyncChangedThreads(typeof value === 'string' ? value : undefined);
      }
      return ret;
    };
    storageProto.setItem.__reliableLesChatsHook = true;
  }

  // 2) Lightweight watcher fallback in case a write happens before or outside setItem hook
  try {
    lastSnapshotJson = localStorage.getItem('les_chats') || '{}';
  } catch (_) {
    lastSnapshotJson = '{}';
  }

  setInterval(() => {
    scanAndSyncChangedThreads();
  }, 600);
})();


import { login, registerStudent, logout, initAuthListener } from './auth/auth.js';
import { showToast } from './utils/toast.js';
import { renderStudentRoot } from './students/dashboard.js';
import { renderVendorRoot } from './vendors/dashboard.js';
import { renderAdminRoot } from './admin/dashboard.js';
import { ensureFcmTokenRegistered } from './notifications/fcm.js';

const loadingSection = document.getElementById('ce-loading');
const authSection = document.getElementById('ce-auth');
const studentRoot = document.getElementById('ce-student-root');
const vendorRoot = document.getElementById('ce-vendor-root');
const adminRoot = document.getElementById('ce-admin-root');

const loginBtn = document.getElementById('btn-login');
const logoutBtn = document.getElementById('btn-logout');
const authForm = document.getElementById('auth-form');
const modeLoginBtn = document.getElementById('ce-mode-login');
const modeSignupBtn = document.getElementById('ce-mode-signup');
const nameWrap = document.getElementById('auth-name-wrap');
const nameInput = document.getElementById('auth-name');
const submitBtn = document.getElementById('auth-submit-btn');

let authMode = 'login';
let currentRole = null;

const ROUTES = {
  auth: '#/auth',
  student: '#/student',
  vendor: '#/vendor',
  admin: '#/admin'
};

function showOnly(section) {
  [loadingSection, authSection, studentRoot, vendorRoot, adminRoot].forEach((el) => {
    if (!el) return;
    if (el === section) {
      el.classList.remove('ce-hidden');
    } else {
      el.classList.add('ce-hidden');
    }
  });
}

loginBtn?.addEventListener('click', () => {
  location.hash = ROUTES.auth;
  showOnly(authSection);
});

modeLoginBtn?.addEventListener('click', () => setAuthMode('login'));
modeSignupBtn?.addEventListener('click', () => setAuthMode('signup'));

logoutBtn?.addEventListener('click', async () => {
  try {
    await logout();
    currentRole = null;
    location.hash = ROUTES.auth;
    showToast('Signed out.');
    showOnly(authSection);
  } catch (err) {
    console.error(err);
    showToast('Failed to sign out.');
  }
});

authForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value.trim();
  const campus = document.getElementById('auth-campus').value.trim();
  const fullName = nameInput?.value?.trim() || '';
  const isSignup = authMode === 'signup';

  if (!email || !password || (isSignup && !campus)) {
    showToast('Please fill in all fields.');
    return;
  }

  try {
    if (isSignup) {
      await registerStudent(email, password, campus, { displayName: fullName });
      showToast('Account created. You are now signed in as a student.');
    } else {
      await login(email, password);
      showToast('Signed in.');
    }
  } catch (err) {
    console.error(err);
    showToast(err.message || 'Authentication failed.');
  }
});

function setAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === 'signup';
  modeLoginBtn?.classList.toggle('ce-auth-mode__btn--active', !isSignup);
  modeSignupBtn?.classList.toggle('ce-auth-mode__btn--active', isSignup);
  nameWrap?.classList.toggle('ce-hidden', !isSignup);
  if (nameInput) {
    nameInput.required = isSignup;
  }
  if (submitBtn) {
    submitBtn.textContent = isSignup ? 'Create Account' : 'Sign In';
  }
}

setAuthMode('login');

function routeForRole(role) {
  if (role === 'student') return ROUTES.student;
  if (role === 'vendor') return ROUTES.vendor;
  if (role === 'admin') return ROUTES.admin;
  return ROUTES.auth;
}

function syncRoleRoute(role) {
  const required = routeForRole(role);
  if (location.hash !== required) {
    location.hash = required;
  }
}

window.addEventListener('hashchange', () => {
  if (!currentRole) {
    if (location.hash !== ROUTES.auth) {
      location.hash = ROUTES.auth;
    }
    showOnly(authSection);
    return;
  }

  const required = routeForRole(currentRole);
  if (location.hash !== required) {
    // Prevent cross-role direct URL access.
    location.hash = required;
    return;
  }

  if (currentRole === 'student') showOnly(studentRoot);
  if (currentRole === 'vendor') showOnly(vendorRoot);
  if (currentRole === 'admin') showOnly(adminRoot);
});

// Initialize role-aware auth listener
initAuthListener({
  onStudent(ctx) {
    currentRole = 'student';
    syncRoleRoute(currentRole);
    renderStudentRoot(ctx);
    showOnly(studentRoot);
    ensureFcmTokenRegistered();
  },
  onVendor(ctx) {
    currentRole = 'vendor';
    syncRoleRoute(currentRole);
    renderVendorRoot(ctx);
    showOnly(vendorRoot);
    ensureFcmTokenRegistered();
  },
  onAdmin(ctx) {
    currentRole = 'admin';
    syncRoleRoute(currentRole);
    renderAdminRoot(ctx);
    showOnly(adminRoot);
    ensureFcmTokenRegistered();
  },
  onSignedOut() {
    currentRole = null;
    if (!location.hash) {
      location.hash = ROUTES.auth;
    }
    showOnly(authSection);
  }
});


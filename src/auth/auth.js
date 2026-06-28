import {
  auth,
  functions,
  db,
  serverTimestamp
} from '../services/firebase.js';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  getIdTokenResult,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';
import {
  doc,
  getDoc,
  updateDoc
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js';
import { showToast } from '../utils/toast.js';

const createStudentProfileFn = httpsCallable(functions, 'createStudentProfile');

export async function registerStudent(email, password, campusCode, profile = {}) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  await createStudentProfileFn({
    campusCode: campusCode.trim(),
    displayName: profile.displayName || '',
    phoneNumber: profile.phoneNumber || ''
  });

  return cred.user;
}

export async function login(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function logout() {
  await signOut(auth);
}

export async function getCurrentUserContext() {
  const user = auth.currentUser;
  if (!user) return null;

  const [tokenResult, userSnap] = await Promise.all([
    getIdTokenResult(user),
    getDoc(doc(db, 'users', user.uid))
  ]);

  return {
    user,
    claims: tokenResult.claims,
    profile: userSnap.exists() ? userSnap.data() : null
  };
}

async function ensureUserProfileDocument(user) {
  const userRef = doc(db, 'users', user.uid);
  const snap = await getDoc(userRef);
  if (snap.exists()) {
    return snap.data();
  }
  return null;
}

export async function updateUserProfileFields(fields) {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  const userRef = doc(db, 'users', user.uid);
  await updateDoc(userRef, {
    ...fields,
    updatedAt: serverTimestamp()
  });
}

export function initAuthListener({ onStudent, onVendor, onAdmin, onSignedOut }) {
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      toggleAuthUi(false);
      onSignedOut && onSignedOut();
      return;
    }

    try {
      const ctx = await getCurrentUserContext();
      const ensuredProfile = await ensureUserProfileDocument(user, ctx.claims || {});
      const mergedCtx = {
        ...ctx,
        profile: ctx.profile || ensuredProfile
      };
      const claimRole = mergedCtx.claims?.role || null;
      const profileRole = mergedCtx.profile?.role || null;
      let role = profileRole || claimRole || 'student';

      // Claims can lag briefly after admin role changes.
      // If profile already reflects elevated role, force-refresh token in background.
      if (profileRole && claimRole && profileRole !== claimRole) {
        try {
          const freshTokenResult = await getIdTokenResult(user, true);
          mergedCtx.claims = freshTokenResult.claims || mergedCtx.claims;
        } catch (e) {
          console.error('Token refresh after role change failed', e);
        }
        role = profileRole;
      }
      toggleAuthUi(true);

      if (role === 'student') {
        onStudent && onStudent(mergedCtx);
      } else if (role === 'vendor') {
        onVendor && onVendor(mergedCtx);
      } else if (role === 'admin') {
        onAdmin && onAdmin(mergedCtx);
      } else {
        showToast('Unknown role for this account.');
        onSignedOut && onSignedOut();
      }
    } catch (err) {
      console.error(err);
      showToast('Failed to load user context.');
      onSignedOut && onSignedOut();
    }
  });
}

function toggleAuthUi(isSignedIn) {
  const loginBtn = document.getElementById('btn-login');
  const logoutBtn = document.getElementById('btn-logout');
  if (loginBtn && logoutBtn) {
    if (isSignedIn) {
      loginBtn.classList.add('ce-hidden');
      logoutBtn.classList.remove('ce-hidden');
    } else {
      loginBtn.classList.remove('ce-hidden');
      logoutBtn.classList.add('ce-hidden');
    }
  }
}


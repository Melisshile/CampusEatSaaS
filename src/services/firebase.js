// Firebase initialization and core service exports for Campus Eat
// NOTE: Replace the placeholder config with your Firebase project credentials.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';
import {
  getFirestore,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { getFunctions } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js';
import { getMessaging, isSupported } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js';

// Firebase configuration is injected via public/config.js (git-ignored) as window.__FIREBASE_CONFIG__.
// This keeps real keys out of the tracked source and out of this chat.
const firebaseConfig = window.__FIREBASE_CONFIG__ || {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: ''
};

const app = initializeApp(firebaseConfig);

const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence);

const db = getFirestore(app);
const functions = getFunctions(app);
const storage = getStorage(app);

let messaging = null;
// isSupported returns a promise; we expose a function that resolves to messaging
async function getMessagingIfSupported() {
  if (messaging) return messaging;
  const supported = await isSupported();
  if (!supported) return null;
  messaging = getMessaging(app);
  return messaging;
}

export {
  app,
  auth,
  db,
  functions,
  storage,
  serverTimestamp,
  getMessagingIfSupported
};


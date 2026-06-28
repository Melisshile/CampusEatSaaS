// Sample Firebase web config for Campus Eat.
// Copy this file to public/config.js and paste in your real keys there (from .env or Firebase console).
// Do NOT commit public/config.js to version control.

window.__FIREBASE_CONFIG__ = {
  apiKey: 'FIREBASE_API_KEY',
  authDomain: 'FIREBASE_AUTH_DOMAIN',
  projectId: 'FIREBASE_PROJECT_ID',
  storageBucket: 'FIREBASE_STORAGE_BUCKET',
  messagingSenderId: 'FIREBASE_MESSAGING_SENDER_ID',
  appId: 'FIREBASE_APP_ID'
};

// Web push VAPID key (from Firebase console -> Project Settings -> Cloud Messaging -> Web Push certificates)
// Copy this to public/config.js as well.
window.__FIREBASE_VAPID_KEY__ = 'YOUR_VAPID_KEY';


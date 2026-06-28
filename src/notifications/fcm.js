import { db, auth, getMessagingIfSupported } from '../services/firebase.js';
import {
  doc,
  setDoc,
  arrayUnion,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { getToken } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging.js';
import { showToast } from '../utils/toast.js';

export async function ensureFcmTokenRegistered() {
  try {
    const user = auth.currentUser;
    if (!user) return;

    const messaging = await getMessagingIfSupported();
    if (!messaging) return;

    const vapidKey = (window.__FIREBASE_VAPID_KEY__ || '').trim();
    if (!vapidKey || vapidKey === 'YOUR_VAPID_KEY' || vapidKey === 'PASTE_YOUR_VAPID_KEY_HERE') {
      // Push notifications require a web push VAPID key.
      console.warn('Missing window.__FIREBASE_VAPID_KEY__. Skipping FCM registration.');
      return;
    }
    // Quick sanity check to avoid invalid base64url values crashing getToken with atob errors.
    const base64UrlPattern = /^[A-Za-z0-9\-_]+$/;
    if (!base64UrlPattern.test(vapidKey)) {
      console.warn('Invalid VAPID key format. Skipping FCM registration.');
      return;
    }

    if (!('Notification' in window)) return;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return;

    // Register FCM service worker at root scope for best reliability.
    const swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg
    });

    if (!token) return;

    const userRef = doc(db, 'users', user.uid);
    await setDoc(userRef, {
      id: user.uid,
      fcmTokens: arrayUnion(token),
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (err) {
    console.error('FCM registration failed:', err);
    showToast('Notifications setup failed.');
  }
}


/* Root-level Firebase Messaging service worker.
 * This file is intentionally self-contained for reliable evaluation.
 */

importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js');
importScripts('/public/config.sw.js');

firebase.initializeApp(self.__FIREBASE_CONFIG__ || {});
const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const notificationTitle =
    payload && payload.notification && payload.notification.title
      ? payload.notification.title
      : 'Campus Eat';
  const notificationOptions = {
    body: payload && payload.notification && payload.notification.body ? payload.notification.body : '',
    data: payload && payload.data ? payload.data : {}
  };
  self.registration.showNotification(notificationTitle, notificationOptions);
});


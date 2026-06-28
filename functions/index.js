const functions = require('firebase-functions');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();
const platformStatsRef = db.collection('platformStats').doc('global');

function boolToInt(value) {
  return value ? 1 : 0;
}

function isVendorPending(vendorData) {
  return !!vendorData && vendorData.isApproved !== true;
}

async function updatePlatformStats(changes) {
  const updates = {
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  };

  if (changes.campusesDelta) {
    updates.campusesCount = admin.firestore.FieldValue.increment(changes.campusesDelta);
  }
  if (changes.usersDelta) {
    updates.usersCount = admin.firestore.FieldValue.increment(changes.usersDelta);
  }
  if (changes.ordersDelta) {
    updates.ordersCount = admin.firestore.FieldValue.increment(changes.ordersDelta);
  }
  if (changes.totalVendorsDelta) {
    updates.totalVendors = admin.firestore.FieldValue.increment(changes.totalVendorsDelta);
  }
  if (changes.approvedVendorsDelta) {
    updates.approvedVendors = admin.firestore.FieldValue.increment(changes.approvedVendorsDelta);
  }
  if (changes.pendingVendorsDelta) {
    updates.pendingVendorRequests = admin.firestore.FieldValue.increment(changes.pendingVendorsDelta);
  }

  await platformStatsRef.set(updates, { merge: true });
}

function getAllowedReturnHosts() {
  const cfg = typeof functions.config === 'function' ? functions.config() : {};
  const fromConfig = (cfg?.app?.allowed_return_hosts || '').split(',');
  const fromEnv = (process.env.ALLOWED_RETURN_HOSTS || '').split(',');
  const projectId = process.env.GCLOUD_PROJECT || '';
  const defaults = projectId ? [`${projectId}.web.app`, `${projectId}.firebaseapp.com`] : [];
  return new Set(
    [...fromConfig, ...fromEnv, ...defaults, 'localhost', '127.0.0.1']
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean)
  );
}

function isAllowedReturnUrl(urlValue) {
  try {
    const parsed = new URL(urlValue);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return false;
    }
    return getAllowedReturnHosts().has(parsed.hostname.toLowerCase());
  } catch (_) {
    return false;
  }
}

async function assertAdmin(context) {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Authentication required.');
  }

  if (context.auth.token.role === 'admin') {
    return;
  }

  // Fallback for users whose custom claims are not refreshed yet.
  const userSnap = await db.collection('users').doc(context.auth.uid).get();
  if (!userSnap.exists || userSnap.data()?.role !== 'admin') {
    throw new functions.https.HttpsError('permission-denied', 'Admin privileges required.');
  }
}

// Firestore trigger: when an order status changes, send FCM + store notification.
exports.onOrderStatusChange = functions.firestore
  .document('orders/{orderId}')
  .onUpdate(async (change, context) => {
    const before = change.before.data();
    const after = change.after.data();
    if (!before || !after || before.status === after.status) return null;

    const orderId = context.params.orderId;
    const userId = after.userId;
    const campusId = after.campusId;

    const userSnap = await db.collection('users').doc(userId).get();
    if (!userSnap.exists) return null;

    const userData = userSnap.data();
    const tokens = userData.fcmTokens || [];
    if (!tokens.length) return null;

    const { title, body, type } = buildNotificationForStatus(after.status, after);

    const notifRef = db.collection('notifications').doc();
    await notifRef.set({
      id: notifRef.id,
      campusId,
      userId,
      orderId,
      type,
      title,
      body,
      data: { vendorId: after.vendorId, status: after.status },
      isRead: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    const message = {
      tokens,
      notification: { title, body },
      data: {
        orderId,
        status: after.status,
        type
      }
    };

    return admin.messaging().sendMulticast(message);
  });

// Aggregate simple per-vendor daily stats when orders change.
exports.onOrderWriteUpdateVendorStats = functions.firestore
  .document('orders/{orderId}')
  .onWrite(async (change) => {
    const after = change.after.exists ? change.after.data() : null;
    const before = change.before.exists ? change.before.data() : null;

    // Increment only on transition to completed, not on every completed-order update.
    const movedToCompleted = after && after.status === 'completed' && (!before || before.status !== 'completed');
    if (!movedToCompleted) {
      return null;
    }

    const vendorId = after.vendorId;
    const campusId = after.campusId;
    const totalAmount = Number(after.totalAmount || 0);
    if (!vendorId || !campusId) return null;

    const todayKey = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const statsId = `${vendorId}_${todayKey}`;
    const statsRef = db.collection('vendorDailyStats').doc(statsId);

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(statsRef);
      if (!snap.exists) {
        tx.set(statsRef, {
          id: statsId,
          vendorId,
          campusId,
          dateKey: todayKey,
          ordersCompleted: 1,
          revenue: totalAmount,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
      } else {
        tx.update(statsRef, {
          ordersCompleted: admin.firestore.FieldValue.increment(1),
          revenue: admin.firestore.FieldValue.increment(totalAmount),
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
      }
    });

    return null;
  });

// Keep lightweight platform counters for admin dashboard KPIs.
exports.onCampusWritePlatformStats = functions.firestore
  .document('campuses/{campusId}')
  .onWrite(async (change) => {
    const created = !change.before.exists && change.after.exists;
    const deleted = change.before.exists && !change.after.exists;
    const delta = (created ? 1 : 0) - (deleted ? 1 : 0);
    if (!delta) return null;
    await updatePlatformStats({ campusesDelta: delta });
    return null;
  });

exports.onUserWritePlatformStats = functions.firestore
  .document('users/{userId}')
  .onWrite(async (change) => {
    const created = !change.before.exists && change.after.exists;
    const deleted = change.before.exists && !change.after.exists;
    const delta = (created ? 1 : 0) - (deleted ? 1 : 0);
    if (!delta) return null;
    await updatePlatformStats({ usersDelta: delta });
    return null;
  });

exports.onOrderWritePlatformStats = functions.firestore
  .document('orders/{orderId}')
  .onWrite(async (change) => {
    const created = !change.before.exists && change.after.exists;
    const deleted = change.before.exists && !change.after.exists;
    const delta = (created ? 1 : 0) - (deleted ? 1 : 0);
    if (!delta) return null;
    await updatePlatformStats({ ordersDelta: delta });
    return null;
  });

exports.onVendorWritePlatformStats = functions.firestore
  .document('vendors/{vendorId}')
  .onWrite(async (change) => {
    const before = change.before.exists ? change.before.data() : null;
    const after = change.after.exists ? change.after.data() : null;

    const totalVendorsDelta = boolToInt(!!after) - boolToInt(!!before);
    const approvedVendorsDelta = boolToInt(!!after && after.isApproved === true) - boolToInt(!!before && before.isApproved === true);
    const pendingVendorsDelta = boolToInt(isVendorPending(after)) - boolToInt(isVendorPending(before));

    if (!totalVendorsDelta && !approvedVendorsDelta && !pendingVendorsDelta) {
      return null;
    }

    await updatePlatformStats({
      totalVendorsDelta,
      approvedVendorsDelta,
      pendingVendorsDelta
    });
    return null;
  });

// Callable: set user role and tenant claims (admin only).
exports.setUserRole = functions.https.onCall(async (data, context) => {
  await assertAdmin(context);

  const { userId, role, campusId, vendorId } = data || {};
  if (!userId || !role) {
    throw new functions.https.HttpsError('invalid-argument', 'userId and role are required.');
  }

  // Update Firestore user document
  const userRef = db.collection('users').doc(userId);
  const userSnap = await userRef.get();
  if (!userSnap.exists) {
    throw new functions.https.HttpsError('not-found', 'User document not found.');
  }

  const updates = {
    role,
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  };
  if (campusId) updates.campusId = campusId;
  if (role === 'vendor') {
    if (!vendorId) {
      throw new functions.https.HttpsError('invalid-argument', 'vendorId is required for vendor role.');
    }
    updates.vendorId = vendorId;
  }

  await userRef.update(updates);

  // Set custom claims
  const claims = { role };
  if (campusId) claims.campusId = campusId;
  if (role === 'vendor' && vendorId) claims.vendorId = vendorId;

  await admin.auth().setCustomUserClaims(userId, claims);

  return { success: true };
});

// Callable: create campus (admin only).
exports.createCampus = functions.https.onCall(async (data, context) => {
  await assertAdmin(context);

  const name = (data?.name || '').trim();
  const code = (data?.code || '').trim();
  if (!name || !code) {
    throw new functions.https.HttpsError('invalid-argument', 'Campus name and code are required.');
  }

  const campusRef = db.collection('campuses').doc();
  await campusRef.set({
    id: campusRef.id,
    name,
    code,
    isActive: true,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  });

  return { success: true, id: campusRef.id };
});

async function computePlatformStatsSnapshot() {
  const [campusesSnap, usersSnap, ordersSnap, vendorsSnap] = await Promise.all([
    db.collection('campuses').get(),
    db.collection('users').get(),
    db.collection('orders').get(),
    db.collection('vendors').get()
  ]);

  const totalVendors = vendorsSnap.size;
  let approvedVendors = 0;
  vendorsSnap.forEach((doc) => {
    if (doc.data()?.isApproved === true) approvedVendors += 1;
  });

  return {
    campusesCount: campusesSnap.size,
    usersCount: usersSnap.size,
    ordersCount: ordersSnap.size,
    totalVendors,
    approvedVendors,
    pendingVendorRequests: totalVendors - approvedVendors
  };
}

// Callable: admin-only backfill/reconcile for platform counters.
exports.recomputePlatformStats = functions.https.onCall(async (_data, context) => {
  await assertAdmin(context);
  const snapshot = await computePlatformStatsSnapshot();
  await platformStatsRef.set(
    {
      ...snapshot,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    },
    { merge: true }
  );
  return { success: true, ...snapshot };
});

// Scheduled reconciliation to recover from missed trigger events.
exports.reconcilePlatformStatsDaily = functions.pubsub
  .schedule('every 24 hours')
  .timeZone('UTC')
  .onRun(async () => {
    const snapshot = await computePlatformStatsSnapshot();
    await platformStatsRef.set(
      {
        ...snapshot,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      },
      { merge: true }
    );
    return null;
  });

// Callable: create/refresh student profile with validated campus code.
exports.createStudentProfile = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Authentication required.');
  }

  const userId = context.auth.uid;
  const email = (context.auth.token.email || '').trim();
  const displayName = (data?.displayName || '').trim();
  const phoneNumber = (data?.phoneNumber || '').trim();
  const campusCode = (data?.campusCode || '').trim().toUpperCase();

  if (!campusCode) {
    throw new functions.https.HttpsError('invalid-argument', 'Campus code is required.');
  }

  const campusSnap = await db
    .collection('campuses')
    .where('code', '==', campusCode)
    .where('isActive', '==', true)
    .limit(1)
    .get();

  if (campusSnap.empty) {
    throw new functions.https.HttpsError('not-found', 'Campus code is invalid or inactive.');
  }

  const campus = campusSnap.docs[0].data();
  const campusId = campus.id || campusSnap.docs[0].id;
  const userRef = db.collection('users').doc(userId);

  await userRef.set({
    id: userId,
    authUid: userId,
    email,
    displayName: displayName || '',
    role: 'student',
    campusId,
    vendorId: null,
    phoneNumber: phoneNumber || null,
    fcmTokens: [],
    preferences: {
      dietaryFilters: [],
      defaultVendorId: null
    },
    bankingDetails: {
      country: 'ZA',
      accountHolderName: displayName || '',
      bankName: '',
      accountNumber: '',
      accountType: '',
      branchCode: ''
    },
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  }, { merge: true });

  return { success: true, campusId };
});

// Callable: vendor request submission (authenticated user).
exports.createVendorRequest = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Authentication required.');
  }

  const userId = context.auth.uid;
  const vendorName = (data?.name || '').trim();
  const location = (data?.location || '').trim();

  if (!vendorName) {
    throw new functions.https.HttpsError('invalid-argument', 'Vendor name is required.');
  }

  const userRef = db.collection('users').doc(userId);
  const userSnap = await userRef.get();
  if (!userSnap.exists) {
    throw new functions.https.HttpsError('failed-precondition', 'User profile not found.');
  }
  const user = userSnap.data();
  const phoneNumber = (user.phoneNumber || '').trim();
  const email = (user.email || context.auth.token.email || '').trim();

  if (!phoneNumber) {
    throw new functions.https.HttpsError(
      'failed-precondition',
      'Please update your profile phone number before sending a vendor request.'
    );
  }

  if (!email) {
    throw new functions.https.HttpsError(
      'failed-precondition',
      'Email is missing on your profile.'
    );
  }

  const campusId = (user.campusId || '').trim();
  if (!campusId) {
    throw new functions.https.HttpsError('invalid-argument', 'Campus is required for vendor request.');
  }

  const campusDoc = await db.collection('campuses').doc(campusId).get();
  if (!campusDoc.exists || campusDoc.data()?.isActive !== true) {
    throw new functions.https.HttpsError('failed-precondition', 'Your assigned campus is inactive or missing.');
  }

  // Prevent duplicate active/pending request for same owner.
  const existingReq = await db
    .collection('vendors')
    .where('ownerUserId', '==', userId)
    .where('campusId', '==', campusId)
    .limit(1)
    .get();

  if (!existingReq.empty) {
    const existing = existingReq.docs[0].data();
    if (existing.approvalPhase === 'phase5_declined') {
      const appealUntil = existing.appealUntil;
      const nowMs = Date.now();
      const appealUntilMs =
        appealUntil && appealUntil.toDate ? appealUntil.toDate().getTime() : 0;
      if (appealUntilMs > nowMs) {
        throw new functions.https.HttpsError(
          'already-exists',
          'Your previous request was declined. Please appeal within the allowed period.'
        );
      }
      // Old declined request can be replaced with a fresh request.
      await existingReq.docs[0].ref.delete();
    } else {
      throw new functions.https.HttpsError('already-exists', 'A vendor request already exists for this account.');
    }
  }

  const vendorRef = db.collection('vendors').doc();
  await vendorRef.set({
    id: vendorRef.id,
    campusId,
    name: vendorName,
    description: '',
    location: location || '',
    openingHours: {},
    isActive: true,
    isApproved: false,
    approvalPhase: 'phase1_under_discussion',
    paymentStage: null, // used only when phase3 is active
    declinedAt: null,
    appealUntil: null,
    appealCount: 0,
    ownerUserId: userId,
    ownerEmail: email,
    ownerPhoneNumber: phoneNumber,
    requestSentAt: admin.firestore.FieldValue.serverTimestamp(),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  });

  return { success: true, id: vendorRef.id };
});

// Callable: admin updates vendor request workflow.
exports.updateVendorRequestStatus = functions.https.onCall(async (data, context) => {
  await assertAdmin(context);

  const vendorId = (data?.vendorId || '').trim();
  const phase = (data?.phase || '').trim();
  const paymentStage = data?.paymentStage || null; // 'under_testing' | 'paid' | null
  const action = (data?.action || '').trim(); // '', 'approve', 'decline'

  if (!vendorId) {
    throw new functions.https.HttpsError('invalid-argument', 'vendorId is required.');
  }

  const validPhases = [
    'phase1_under_discussion',
    'phase2_documents_review',
    'phase3_payment_stage',
    'phase4_approved',
    'phase5_declined'
  ];
  if (phase && !validPhases.includes(phase)) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid phase value.');
  }

  const ref = db.collection('vendors').doc(vendorId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new functions.https.HttpsError('not-found', 'Vendor request not found.');
  }
  const vendor = snap.data();

  const updates = {
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  };

  if (phase) {
    updates.approvalPhase = phase;
    if (phase !== 'phase3_payment_stage') {
      updates.paymentStage = null;
    }
  }

  if (phase === 'phase3_payment_stage' && paymentStage) {
    const validPayment = ['under_testing', 'paid'];
    if (!validPayment.includes(paymentStage)) {
      throw new functions.https.HttpsError('invalid-argument', 'Invalid paymentStage.');
    }
    updates.paymentStage = paymentStage;
  }

  if (action === 'decline') {
    updates.isApproved = false;
    updates.approvalPhase = 'phase5_declined';
    updates.declinedAt = admin.firestore.FieldValue.serverTimestamp();
    const appealUntilDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    updates.appealUntil = admin.firestore.Timestamp.fromDate(appealUntilDate);
  }

  if (action === 'approve') {
    // Ensure a payment stage has been selected when approving.
    const finalPaymentStage =
      updates.paymentStage != null ? updates.paymentStage : vendor.paymentStage;
    if (!finalPaymentStage) {
      throw new functions.https.HttpsError(
        'failed-precondition',
        'Select a payment stage (Under testing or Paid) before approving.'
      );
    }
    updates.isApproved = true;
    updates.approvalPhase = 'phase4_approved';
    updates.appealUntil = null;
    updates.declinedAt = null;

    // Assign vendor role and claims.
    await admin.auth().setCustomUserClaims(vendor.ownerUserId, {
      role: 'vendor',
      campusId: vendor.campusId,
      vendorId: vendorId
    });
    await db.collection('users').doc(vendor.ownerUserId).set(
      {
        role: 'vendor',
        campusId: vendor.campusId,
        vendorId: vendorId,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      },
      { merge: true }
    );
  }

  await ref.set(updates, { merge: true });
  return { success: true };
});

// Callable: vendor applicant appeals declined request (within 30 days).
exports.submitVendorAppeal = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Authentication required.');
  }

  const vendorId = (data?.vendorId || '').trim();
  if (!vendorId) {
    throw new functions.https.HttpsError('invalid-argument', 'vendorId is required.');
  }

  const ref = db.collection('vendors').doc(vendorId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new functions.https.HttpsError('not-found', 'Vendor request not found.');
  }
  const vendor = snap.data();
  if (vendor.ownerUserId !== context.auth.uid) {
    throw new functions.https.HttpsError('permission-denied', 'This request does not belong to you.');
  }
  if (vendor.approvalPhase !== 'phase5_declined') {
    throw new functions.https.HttpsError('failed-precondition', 'Only declined requests can be appealed.');
  }

  const appealUntilMs =
    vendor.appealUntil && vendor.appealUntil.toDate ? vendor.appealUntil.toDate().getTime() : 0;
  if (appealUntilMs < Date.now()) {
    throw new functions.https.HttpsError(
      'failed-precondition',
      'Appeal window has expired. Please submit a new vendor request.'
    );
  }

  await ref.set(
    {
      approvalPhase: 'phase1_under_discussion',
      isApproved: false,
      declinedAt: null,
      appealUntil: null,
      appealCount: admin.firestore.FieldValue.increment(1),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  return { success: true };
});

function buildNotificationForStatus(status, order) {
  switch (status) {
    case 'placed':
      return {
        title: 'Order placed',
        body: `Your order at ${order.vendorSnapshot?.name || 'vendor'} has been placed.`,
        type: 'ORDER_PLACED'
      };
    case 'accepted':
      return {
        title: 'Order received',
        body: `${order.vendorSnapshot?.name || 'Your vendor'} has received your order.`,
        type: 'ORDER_RECEIVED'
      };
    case 'preparing':
      return {
        title: 'Order preparing',
        body: 'Your order is now being prepared.',
        type: 'ORDER_PREPARING'
      };
    case 'ready_for_pickup':
      return {
        title: 'Order ready for pickup',
        body: 'Your order is ready. Please pick it up.',
        type: 'ORDER_READY'
      };
    case 'completed':
      return {
        title: 'Order completed',
        body: 'Enjoy your meal!',
        type: 'ORDER_COMPLETED'
      };
    default:
      return {
        title: 'Order update',
        body: 'Your order status has changed.',
        type: 'ORDER_UPDATED'
      };
  }
}

// -------------------------
// Paystack payments
// -------------------------

const https = require('https');
const crypto = require('crypto');

const PAYSTACK_INITIALIZE_URL = 'https://api.paystack.co/transaction/initialize';
const PAYSTACK_VERIFY_URL = 'https://api.paystack.co/transaction/verify/';

function getPaystackSecrets() {
  // Prefer Firebase Functions config; fall back to environment variables.
  const cfg = typeof functions.config === 'function' ? functions.config() : {};
  const secretKey = cfg?.paystack?.secret_key || process.env.PAYSTACK_SECRET_KEY;
  return {
    secretKey
  };
}

function postJSON(url, headers, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request(
      {
        method: 'POST',
        hostname: u.hostname,
        path: u.pathname,
        headers: {
          ...headers
        }
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            resolve({ statusCode: res.statusCode, body: parsed });
          } catch (e) {
            reject(new Error(`Failed to parse Paystack response: ${data}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.write(JSON.stringify(body));
    req.end();
  });
}

function getJSON(url, headers) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request(
      {
        method: 'GET',
        hostname: u.hostname,
        path: u.pathname + u.search,
        headers: {
          ...headers
        }
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            resolve({ statusCode: res.statusCode, body: parsed });
          } catch (e) {
            reject(new Error(`Failed to parse Paystack response: ${data}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function buildPaystackCallbackUrl(region) {
  const projectId = process.env.GCLOUD_PROJECT;
  return `https://${region}-${projectId}.cloudfunctions.net/paystackWebhook`;
}

// Callable: creates Paystack transaction and returns authorization_url.
exports.createPaystackTransaction = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Authentication required.');
  }
  if (context.auth.token.role !== 'student') {
    throw new functions.https.HttpsError('permission-denied', 'Only students can initiate payments.');
  }

  const { orderId, returnUrl } = data || {};
  if (returnUrl && !isAllowedReturnUrl(returnUrl)) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid returnUrl host.');
  }
  if (!orderId) {
    throw new functions.https.HttpsError('invalid-argument', 'orderId is required.');
  }

  const { secretKey } = getPaystackSecrets();
  if (!secretKey) {
    throw new functions.https.HttpsError('failed-precondition', 'Paystack is not configured on the server.');
  }

  const orderRef = db.collection('orders').doc(orderId);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists) {
    throw new functions.https.HttpsError('not-found', 'Order not found.');
  }

  const order = orderSnap.data();
  if (order.userId !== context.auth.uid) {
    throw new functions.https.HttpsError('permission-denied', 'You cannot pay for this order.');
  }

  if (order.paymentStatus && order.paymentStatus !== 'pending') {
    throw new functions.https.HttpsError('failed-precondition', 'Payment already started or completed for this order.');
  }

  const email = order.userSnapshot?.email || context.auth.token.email;
  if (!email) {
    throw new functions.https.HttpsError('failed-precondition', 'Customer email missing for Paystack.');
  }

  const currency = order.currency || 'NGN';
  // Paystack amount is always integer in smallest subunit.
  // For NGN, that is Kobo (x100). If you later add non-NGN, adjust conversion by currency.
  const amountKobo = Math.round(Number(order.totalAmount) * 100);
  if (!Number.isFinite(amountKobo) || amountKobo <= 0) {
    throw new functions.https.HttpsError('invalid-argument', 'Order totalAmount is invalid.');
  }

  const reference = `CE-${orderId.replace(/[^a-zA-Z0-9]/g, '')}-${Date.now()}`;

  // Upsert a payment record (used later by the webhook + triggers).
  const paymentRef = db.collection('payments').doc(orderId);
  await paymentRef.set(
    {
      id: orderId,
      orderId,
      campusId: order.campusId,
      vendorId: order.vendorId,
      userId: order.userId,
      amount: Number(order.totalAmount),
      currency,
      status: 'pending',
      provider: 'paystack',
      providerReference: reference,
      providerPaymentId: null,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  const region = 'us-central1';
  const callbackUrl = buildPaystackCallbackUrl(region);

  const metadata = JSON.stringify({
    orderId,
    campusId: order.campusId,
    vendorId: order.vendorId,
    userId: order.userId,
    returnUrl: returnUrl || null
  });

  const initHeaders = {
    Authorization: `Bearer ${secretKey}`,
    'Content-Type': 'application/json'
  };

  const initPayload = {
    amount: amountKobo,
    email,
    reference,
    currency,
    callback_url: callbackUrl,
    metadata
  };

  const initRes = await postJSON(PAYSTACK_INITIALIZE_URL, initHeaders, initPayload);
  const initData = initRes?.body;

  if (!initData?.data?.authorization_url) {
    throw new functions.https.HttpsError('internal', 'Paystack did not return authorization_url.');
  }

  return {
    authorization_url: initData.data.authorization_url,
    reference: initData.data.reference
  };
});

// Paystack Webhook endpoint.
// This verifies the signature, verifies the charge with Paystack, updates Firestore payment+order,
// then redirects the user back to the app (if returnUrl was provided).
exports.paystackWebhook = functions.region('us-central1').https.onRequest(async (req, res) => {
  try {
    const { secretKey } = getPaystackSecrets();
    if (!secretKey) {
      return res.status(500).send('Paystack is not configured.');
    }

    const signature = req.headers['x-paystack-signature'];
    // Signature verification ideally uses the raw request body.
    // In Firebase Functions, rawBody may not always be available, so we only enforce
    // signature matching when rawBody exists; we still verify transaction status via Paystack.
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : null;
    if (signature && rawBody) {
      const computed = crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex');
      if (computed !== signature) {
        return res.status(401).send('Invalid Paystack signature.');
      }
    }

    const payload = req.body || {};
    const eventType = payload.event;
    const data = payload.data || {};
    const reference = data.reference;

    if (!reference) {
      return res.status(400).send('Missing reference.');
    }

    // Verify transaction status with Paystack (authoritative).
    const verifyHeaders = {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json'
    };

    const verifyRes = await getJSON(PAYSTACK_VERIFY_URL + encodeURIComponent(reference), verifyHeaders);
    const verified = verifyRes?.body?.data;
    if (!verified) {
      return res.status(200).send('No verified data.');
    }

    const isSuccess = verified.status === 'success';

    // Metadata includes orderId and returnUrl.
    let meta = verified.metadata || data.metadata || null;
    if (typeof meta === 'string') {
      try {
        meta = JSON.parse(meta);
      } catch (_) {
        meta = null;
      }
    }

    const orderId = meta?.orderId;
    if (!orderId) {
      return res.status(400).send('Missing orderId in metadata.');
    }

    const paymentRef = db.collection('payments').doc(orderId);
    const orderRef = db.collection('orders').doc(orderId);

    await paymentRef.set(
      {
        id: orderId,
        provider: 'paystack',
        providerReference: verified.reference || reference,
        providerPaymentId: verified.id || null,
        status: isSuccess ? 'succeeded' : 'failed',
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    await orderRef.set(
      {
        paymentStatus: isSuccess ? 'paid' : 'failed',
        paymentId: verified.id || null,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    // If Paystack uses the callback to redirect the browser, returnUrl will guide user back.
    if (meta?.returnUrl && isAllowedReturnUrl(meta.returnUrl)) {
      const url = meta.returnUrl;
      return res.redirect(302, url);
    }

    return res.status(200).send(`OK (${eventType || 'event'})`);
  } catch (err) {
    console.error('Paystack webhook error:', err);
    return res.status(500).send('Webhook error');
  }
});

// When a payment succeeds, notify the student.
exports.onPaymentStatusChange = functions.firestore
  .document('payments/{paymentId}')
  .onUpdate(async (change) => {
    const before = change.before.data();
    const after = change.after.data();
    if (!before || !after) return null;
    if (before.status === after.status) return null;
    if (after.status !== 'succeeded') return null;

    const userId = after.userId;
    const orderId = after.orderId;
    const campusId = after.campusId;
    if (!userId || !orderId || !campusId) return null;

    const userSnap = await db.collection('users').doc(userId).get();
    if (!userSnap.exists) return null;

    const tokens = userSnap.data()?.fcmTokens || [];
    if (!tokens.length) return null;

    const notifRef = db.collection('notifications').doc();
    await notifRef.set({
      id: notifRef.id,
      campusId,
      userId,
      orderId,
      type: 'ORDER_PAYMENT_SUCCESS',
      title: 'Payment successful',
      body: 'Your order has been received. You can now wait for the vendor to start preparing it.',
      data: {
        vendorId: after.vendorId,
        paymentStatus: after.status
      },
      isRead: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    return admin.messaging().sendMulticast({
      tokens,
      notification: {
        title: 'Payment successful',
        body: 'Your order has been received.'
      },
      data: {
        orderId,
        type: 'ORDER_PAYMENT_SUCCESS'
      }
    });
  });


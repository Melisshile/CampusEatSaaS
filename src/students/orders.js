import { db, serverTimestamp } from '../services/firebase.js';
import {
  collection,
  doc,
  runTransaction,
  query,
  where,
  orderBy,
  onSnapshot,
  limit
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { getCurrentUserContext } from '../auth/auth.js';
import { showToast } from '../utils/toast.js';

let cart = [];
const STUDENT_ORDERS_LIMIT = 100;

export function addToCart(item, quantity = 1) {
  const existing = cart.find((c) => c.id === item.id);
  if (existing) {
    existing.quantity += quantity;
  } else {
    cart.push({ ...item, quantity });
  }
}

export function removeFromCart(itemId) {
  cart = cart.filter((c) => c.id !== itemId);
}

export function clearCart() {
  cart = [];
}

export function getCart() {
  return [...cart];
}

export async function placeOrder({ vendorId, campusId, scheduledFor = null, notes = '' }) {
  if (!cart.length) throw new Error('Cart is empty');

  const ctx = await getCurrentUserContext();
  if (!ctx?.user || !ctx.profile) throw new Error('Not authenticated');

  const user = ctx.user;
  const profile = ctx.profile;
  const userId = user.uid;

  const totalAmount = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const itemsCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const ordersRef = collection(db, 'orders');
  const orderItemsRef = collection(db, 'orderItems');

  const orderId = await runTransaction(db, async (transaction) => {
    const orderDocRef = doc(ordersRef);

    const orderData = {
      id: orderDocRef.id,
      campusId,
      vendorId,
      userId,
      status: 'placed',
      scheduledFor,
      totalAmount,
      // Paystack expects a supported currency (commonly NGN for Nigerian campuses).
      // Update this later if you add campus-level currency settings.
      currency: 'NGN',
      paymentStatus: 'pending',
      paymentId: null,
      itemsCount,
      pickupCode: generatePickupCode(),
      notes,
      vendorSnapshot: null,
      userSnapshot: {
        name: profile.displayName || '',
        email: profile.email || user.email
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    transaction.set(orderDocRef, orderData);

    for (const item of cart) {
      const orderItemRef = doc(orderItemsRef);
      transaction.set(orderItemRef, {
        id: orderItemRef.id,
        orderId: orderDocRef.id,
        userId,
        campusId,
        vendorId,
        menuItemId: item.id,
        name: item.name,
        unitPrice: item.price,
        quantity: item.quantity,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }

    return orderDocRef.id;
  });

  clearCart();
  showToast('Order placed successfully.');
  return orderId;
}

export async function initStudentOrdersListener(renderFn) {
  const ctx = await getCurrentUserContext();
  if (!ctx?.user || !ctx.profile) return () => {};

  const ordersRef = collection(db, 'orders');
  const q = query(
    ordersRef,
    where('userId', '==', ctx.user.uid),
    where('campusId', '==', ctx.profile.campusId),
    orderBy('createdAt', 'desc'),
    limit(STUDENT_ORDERS_LIMIT)
  );

  return onSnapshot(q, (snapshot) => {
    const orders = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderFn(orders);
  });
}

function generatePickupCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}


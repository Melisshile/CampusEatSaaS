import { functions } from '../services/firebase.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js';

const createPaystackTransactionFn = httpsCallable(functions, 'createPaystackTransaction');

export async function startPaystackPaymentForOrder(orderId) {
  if (!orderId) throw new Error('Missing orderId');

  // After Paystack payment, our webhook will redirect back to this URL.
  const returnUrl = window.location.origin + window.location.pathname;

  const result = await createPaystackTransactionFn({ orderId, returnUrl });
  const payload = result?.data || {};

  const authorizationUrl = payload.authorization_url;
  if (!authorizationUrl) {
    throw new Error('Paystack authorization URL was not returned.');
  }

  // Redirect the customer to Paystack checkout.
  window.location.href = authorizationUrl;
}


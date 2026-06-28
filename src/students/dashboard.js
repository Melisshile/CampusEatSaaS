import { db, functions, auth } from '../services/firebase.js';
import {
  collection,
  query,
  where,
  orderBy,
  getDocs,
  limit
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { addToCart, getCart, placeOrder, initStudentOrdersListener } from './orders.js';
import { startPaystackPaymentForOrder } from '../payments/paystack.js';
import { showToast } from '../utils/toast.js';
import { updateUserProfileFields } from '../auth/auth.js';
import { buildRoleNav, bindRoleNav } from '../components/roleNav.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STUDENT_PAGE_LIMIT = 50;

export function renderStudentRoot(ctx) {
  const root = document.getElementById('ce-student-root');
  if (!root) return;
  const profile = ctx.profile || {};
  const bank = profile.bankingDetails || {};
  const nav = buildRoleNav([
    { target: 'ce-student-overview-card', label: 'Welcome', icon: '🏠' },
    { target: 'ce-student-vendors-card', label: 'Vendors', icon: '🏪' },
    { target: 'ce-student-orders-card', label: 'Orders', icon: '📦' },
    { target: 'ce-student-profile-card', label: 'Profile', icon: '👤' },
    { target: 'ce-student-cart-card', label: 'Cart', icon: '🛒' }
  ]);

  root.innerHTML = `
    ${nav.top}
    <div class="ce-role-layout">
      <div class="ce-role-main">
        <div id="ce-student-overview-card" class="ce-card ce-student-hero ce-nav-panel">
          <h1>Welcome, ${escapeHtml(ctx.profile?.displayName || ctx.user.email)}</h1>
          <p>Browse campus vendors, add items to your cart, and pick up without queues.</p>
        </div>
        <div id="ce-student-vendors-card" class="ce-card ce-nav-panel">
          <div class="ce-section-title">
            <h2>Vendors</h2>
          </div>
          <div id="ce-student-vendors" class="ce-list"></div>
        </div>
        <div id="ce-student-orders-card" class="ce-card ce-nav-panel">
          <div class="ce-section-title">
            <h2>My Orders</h2>
          </div>
          <div id="ce-student-orders" class="ce-list"></div>
        </div>
      </div>
      <aside class="ce-role-sidebar">
        <div id="ce-student-profile-card" class="ce-card ce-nav-panel">
          <div class="ce-section-title">
            <h2>Profile</h2>
          </div>
          <form id="ce-profile-form">
            <label class="ce-label" for="ce-profile-name">Full Name</label>
            <input class="ce-input" id="ce-profile-name" placeholder="Enter your full name" value="${escapeHtml(profile.displayName || '')}" />
            <label class="ce-label" for="ce-profile-email">Email</label>
            <input class="ce-input" id="ce-profile-email" value="${escapeHtml(profile.email || ctx.user.email || '')}" disabled />
            <label class="ce-label" for="ce-profile-phone">Phone</label>
            <input class="ce-input" id="ce-profile-phone" placeholder="+27..." value="${escapeHtml(profile.phoneNumber || '')}" />
            <label class="ce-label" for="ce-profile-campus">Campus</label>
            <input class="ce-input" id="ce-profile-campus" value="${escapeHtml(profile.campusId || '')}" disabled />
            <label class="ce-label" for="ce-bank-holder">Account Holder Name</label>
            <input class="ce-input" id="ce-bank-holder" placeholder="Name on bank account" value="${escapeHtml(bank.accountHolderName || '')}" />
            <label class="ce-label" for="ce-bank-name">Bank Name</label>
            <input class="ce-input" id="ce-bank-name" placeholder="e.g. FNB, Standard Bank, Nedbank, Absa" value="${escapeHtml(bank.bankName || '')}" />
            <label class="ce-label" for="ce-bank-account-number">Account Number</label>
            <input class="ce-input" id="ce-bank-account-number" placeholder="Bank account number" value="${escapeHtml(bank.accountNumber || '')}" />
            <label class="ce-label" for="ce-bank-account-type">Account Type</label>
            <select class="ce-input" id="ce-bank-account-type">
              <option value="">Select account type</option>
              <option value="Savings" ${bank.accountType === 'Savings' ? 'selected' : ''}>Savings</option>
              <option value="Cheque" ${bank.accountType === 'Cheque' ? 'selected' : ''}>Cheque</option>
              <option value="Transmission" ${bank.accountType === 'Transmission' ? 'selected' : ''}>Transmission</option>
            </select>
            <label class="ce-label" for="ce-bank-branch-code">Branch Code</label>
            <input class="ce-input" id="ce-bank-branch-code" placeholder="6-digit branch code" value="${escapeHtml(bank.branchCode || '')}" />
            <button class="ce-btn ce-btn--primary" style="margin-top:0.5rem;width:100%;">Save Profile</button>
          </form>
          <hr style="margin:0.8rem 0;border:none;border-top:1px solid var(--ce-border);" />
          <div id="ce-vendor-request-status" class="ce-vendor-card__meta" style="margin-bottom:0.6rem;">Checking vendor request status...</div>
          <form id="ce-vendor-request-form">
            <div class="ce-label" style="font-weight:700;">Request Vendor Account</div>
            <label class="ce-label" for="ce-vr-name">Vendor Name</label>
            <input class="ce-input" id="ce-vr-name" placeholder="Your eatery name" />
            <label class="ce-label" for="ce-vr-location">Location</label>
            <input class="ce-input" id="ce-vr-location" placeholder="e.g. Main cafeteria" />
            <button class="ce-btn ce-btn--ghost" style="margin-top:0.5rem;width:100%;">Send Request</button>
            <button id="ce-vendor-appeal-btn" type="button" class="ce-btn ce-btn--primary ce-hidden" style="margin-top:0.45rem;width:100%;">Appeal Declined Request</button>
          </form>
        </div>
        <div id="ce-student-cart-card" class="ce-card ce-cart-summary ce-nav-panel">
          <div class="ce-section-title">
            <h2>Cart</h2>
          </div>
          <div id="ce-cart-items" class="ce-cart-items"></div>
          <div id="ce-cart-footer"></div>
        </div>
      </aside>
    </div>
    ${nav.bottom}
  `;

  bindRoleNav(root);
  if (profile.campusId) {
    loadVendors(profile.campusId);
  } else {
    const container = document.getElementById('ce-student-vendors');
    if (container) {
      container.textContent = 'Campus is not set on your profile. Please contact support/admin.';
    }
  }
  initOrdersSection();
  initProfileForm();
  initVendorRequestForm();
  initVendorRequestStatus(ctx.user.uid, profile.campusId);
}

async function loadVendors(campusId) {
  const container = document.getElementById('ce-student-vendors');
  if (!container) return;
  container.textContent = 'Loading vendors...';

  try {
    const vendorsRef = collection(db, 'vendors');
    const q = query(
      vendorsRef,
      where('campusId', '==', campusId),
      where('isActive', '==', true),
      where('isApproved', '==', true),
      orderBy('name', 'asc'),
      limit(STUDENT_PAGE_LIMIT)
    );
    const snapshot = await getDocs(q);
    if (snapshot.empty) {
      container.textContent = 'No vendors found for this campus yet.';
      return;
    }

    container.innerHTML = '';
    snapshot.forEach((docSnap) => {
      const v = docSnap.data();
      const el = document.createElement('article');
      el.className = 'ce-card ce-vendor-card';
      el.innerHTML = `
        <div class="ce-card-header">
          <div>
            <div class="ce-vendor-card__name">${escapeHtml(v.name)}</div>
            <div class="ce-vendor-card__meta">${escapeHtml(v.location || '')}</div>
          </div>
          <button class="ce-btn ce-btn--ghost" data-vendor-id="${v.id}">View menu</button>
        </div>
      `;
      container.appendChild(el);
      const btn = el.querySelector('button');
      btn.addEventListener('click', () => openVendorMenu(v));
    });
  } catch (err) {
    console.error(err);
    container.textContent = 'Failed to load vendors.';
  }
}

async function openVendorMenu(vendor) {
  const dialog = document.createElement('div');
  dialog.className = 'ce-card';
  dialog.style.position = 'fixed';
  dialog.style.left = '50%';
  dialog.style.top = '50%';
  dialog.style.transform = 'translate(-50%, -50%)';
  dialog.style.zIndex = '50';
  dialog.style.maxWidth = '520px';
  dialog.style.width = '90%';
  dialog.style.maxHeight = '80vh';
  dialog.style.overflow = 'auto';

  dialog.innerHTML = `
    <div class="ce-card-header">
      <div>
        <div class="ce-vendor-card__name">${escapeHtml(vendor.name)}</div>
        <div class="ce-vendor-card__meta">${escapeHtml(vendor.location || '')}</div>
      </div>
      <button class="ce-btn ce-btn--ghost" id="ce-close-menu-modal">&times;</button>
    </div>
    <div id="ce-menu-items" class="ce-list"></div>
  `;

  document.body.appendChild(dialog);
  document.getElementById('ce-close-menu-modal').onclick = () => {
    dialog.remove();
  };

  const itemsContainer = dialog.querySelector('#ce-menu-items');
  itemsContainer.textContent = 'Loading menu...';

  try {
    const itemsRef = collection(db, 'menuItems');
    const q = query(
      itemsRef,
      where('campusId', '==', vendor.campusId),
      where('vendorId', '==', vendor.id),
      where('isAvailable', '==', true),
      orderBy('name', 'asc'),
      limit(STUDENT_PAGE_LIMIT)
    );
    const snapshot = await getDocs(q);
    if (snapshot.empty) {
      itemsContainer.textContent = 'No items available.';
      return;
    }
    itemsContainer.innerHTML = '';
    snapshot.forEach((docSnap) => {
      const item = docSnap.data();
      const el = document.createElement('article');
      el.className = 'ce-menu-item';
      el.innerHTML = `
        <div class="ce-menu-item__main">
          <div class="ce-menu-item__name">${escapeHtml(item.name)}</div>
          <div class="ce-menu-item__desc">${escapeHtml(item.description || '')}</div>
        </div>
        <div class="ce-menu-item__meta">
          <div><strong>R${item.price.toFixed(2)}</strong></div>
          <button class="ce-btn ce-btn--primary ce-btn--sm">Add</button>
        </div>
      `;
      const btn = el.querySelector('button');
      btn.addEventListener('click', () => {
        addToCart(
          {
            id: item.id,
            name: item.name,
            price: item.price,
            vendorId: vendor.id,
            campusId: vendor.campusId
          },
          1
        );
        renderCart(vendor);
      });
      itemsContainer.appendChild(el);
    });
  } catch (err) {
    console.error(err);
    itemsContainer.textContent = 'Failed to load menu.';
  }
}

function renderCart(currentVendor) {
  const itemsContainer = document.getElementById('ce-cart-items');
  const footer = document.getElementById('ce-cart-footer');
  if (!itemsContainer || !footer) return;

  const cart = getCart();
  itemsContainer.innerHTML = '';

  if (!cart.length) {
    itemsContainer.textContent = 'Your cart is empty.';
    footer.innerHTML = '';
    return;
  }

  let total = 0;
  cart.forEach((item) => {
    total += item.price * item.quantity;
    const row = document.createElement('div');
    row.className = 'ce-cart-item';
    row.innerHTML = `
      <div class="ce-cart-item__left">
        <span>${escapeHtml(item.name)}</span>
        <span class="ce-cart-item__qty">×${item.quantity}</span>
      </div>
      <div>R${(item.price * item.quantity).toFixed(2)}</div>
    `;
    itemsContainer.appendChild(row);
  });

  footer.innerHTML = `
    <div class="ce-cart-item">
      <span>Total</span>
      <strong>R${total.toFixed(2)}</strong>
    </div>
    <button id="ce-place-order-btn" class="ce-btn ce-btn--primary" style="width:100%;">Place order</button>
  `;

  document.getElementById('ce-place-order-btn').onclick = async () => {
    try {
      const orderId = await placeOrder({
        vendorId: currentVendor.id,
        campusId: currentVendor.campusId
      });
      await startPaystackPaymentForOrder(orderId);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Failed to place order.');
    }
  };
}

function initOrdersSection() {
  const ordersContainer = document.getElementById('ce-student-orders');
  if (!ordersContainer) return;
  ordersContainer.textContent = 'Loading orders...';

  initStudentOrdersListener((orders) => {
    if (!orders.length) {
      ordersContainer.textContent = 'No orders yet.';
      return;
    }
    ordersContainer.innerHTML = '';
    orders.forEach((o) => {
      const el = document.createElement('article');
      el.className = 'ce-card ce-order-card';
      const paymentStatus = o.paymentStatus || 'pending';
      const paymentBadgeClass =
        paymentStatus === 'paid' ? 'ce-badge--success'
          : paymentStatus === 'failed' ? 'ce-badge--danger'
          : 'ce-badge--info';
      el.innerHTML = `
        <div class="ce-order-card__header">
          <span>Order #${o.id.slice(-6)}</span>
          <span class="ce-badge ce-badge--info">${o.status}</span>
        </div>
        <div class="ce-order-card__meta">
          <span>R${o.totalAmount?.toFixed(2) ?? '0.00'}</span>
          <span>${escapeHtml(o.vendorSnapshot?.name || '')}</span>
        </div>
        <div style="margin-top:0.4rem;">
          <span class="ce-badge ${paymentBadgeClass}">Payment: ${paymentStatus}</span>
        </div>
      `;
      ordersContainer.appendChild(el);
    });
  });
}

function initProfileForm() {
  const form = document.getElementById('ce-profile-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const displayName = document.getElementById('ce-profile-name').value.trim();
    const phoneNumber = document.getElementById('ce-profile-phone').value.trim();
    const accountHolderName = document.getElementById('ce-bank-holder').value.trim();
    const bankName = document.getElementById('ce-bank-name').value.trim();
    const accountNumber = document.getElementById('ce-bank-account-number').value.trim();
    const accountType = document.getElementById('ce-bank-account-type').value.trim();
    const branchCode = document.getElementById('ce-bank-branch-code').value.trim();
    try {
      await updateUserProfileFields({
        displayName,
        phoneNumber,
        bankingDetails: {
          country: 'ZA',
          accountHolderName,
          bankName,
          accountNumber,
          accountType,
          branchCode
        }
      });
      showToast('Profile updated.');
    } catch (err) {
      console.error(err);
      showToast('Failed to update profile.');
    }
  });
}

const createVendorRequestFn = httpsCallable(functions, 'createVendorRequest');
const submitVendorAppealFn = httpsCallable(functions, 'submitVendorAppeal');

let currentVendorRequest = null;
let currentVendorRequestUserId = '';

function initVendorRequestForm() {
  const form = document.getElementById('ce-vendor-request-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('ce-vr-name').value.trim();
    const location = document.getElementById('ce-vr-location').value.trim();
    const campusId = document.getElementById('ce-profile-campus')?.value?.trim() || '';
    const phone = document.getElementById('ce-profile-phone')?.value?.trim() || '';

    if (!name) {
      showToast('Vendor name is required.');
      return;
    }
    if (!phone) {
      showToast('Please add your phone number in profile before sending a request.');
      return;
    }
    if (currentVendorRequest) {
      if (currentVendorRequest.approvalPhase === 'phase5_declined' && isAppealExpired(currentVendorRequest.appealUntil)) {
        // allowed to submit a fresh request after appeal window
      } else {
        showToast('You already have a vendor request in progress. Check status or submit an appeal if declined.');
        return;
      }
    }

    try {
      await createVendorRequestFn({ name, location, campusId });
      form.reset();
      showToast('Vendor request submitted. Admin will review it.');
      initVendorRequestStatus(currentVendorRequestUserId, campusId);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Failed to submit vendor request.');
    }
  });
}

async function initVendorRequestStatus(userId, campusId) {
  currentVendorRequestUserId = userId || '';
  const statusEl = document.getElementById('ce-vendor-request-status');
  const appealBtn = document.getElementById('ce-vendor-appeal-btn');
  if (!statusEl) return;
  if (!userId || !campusId) {
    statusEl.textContent = 'Set your campus in profile to request vendor access.';
    return;
  }

  try {
    const ref = collection(db, 'vendors');
    const q = query(
      ref,
      where('ownerUserId', '==', userId),
      where('campusId', '==', campusId),
      limit(1)
    );
    const snapshot = await getDocs(q);
    if (snapshot.empty) {
      currentVendorRequest = null;
      statusEl.textContent = 'No vendor request yet.';
      appealBtn?.classList.add('ce-hidden');
      return;
    }

    const docSnap = snapshot.docs[0];
    const v = { id: docSnap.id, ...docSnap.data() };
    currentVendorRequest = v;

    const label = phaseToLabel(v.approvalPhase);
    const sentAt = formatRequestTime(v.requestSentAt || v.createdAt);
    if (v.isApproved || v.approvalPhase === 'phase4_approved') {
      statusEl.textContent = `Current request status: ${label}. Switching you to vendor dashboard...`;
      try {
        if (auth.currentUser) {
          await auth.currentUser.getIdToken(true);
        }
      } catch (e) {
        console.error('Failed to refresh token after approval', e);
      }
      setTimeout(() => {
        window.location.hash = '#/vendor';
        window.location.reload();
      }, 1200);
      return;
    }
    statusEl.textContent = `Current request status: ${label} (sent ${sentAt})`;

    const canAppeal = v.approvalPhase === 'phase5_declined' && !isAppealExpired(v.appealUntil);
    if (canAppeal) {
      appealBtn?.classList.remove('ce-hidden');
      appealBtn.onclick = async () => {
        try {
          await submitVendorAppealFn({ vendorId: v.id });
          showToast('Appeal submitted successfully.');
          initVendorRequestStatus(userId, campusId);
        } catch (err) {
          console.error(err);
          showToast(err.message || 'Failed to submit appeal.');
        }
      };
    } else {
      appealBtn?.classList.add('ce-hidden');
    }
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'Failed to load vendor request status.';
  }
}

function isAppealExpired(appealUntil) {
  if (!appealUntil) return true;
  const ms =
    typeof appealUntil.toDate === 'function'
      ? appealUntil.toDate().getTime()
      : appealUntil.seconds
        ? appealUntil.seconds * 1000
        : 0;
  return ms < Date.now();
}

function phaseToLabel(phase) {
  const map = {
    phase1_under_discussion: 'Under Discussion',
    phase2_documents_review: 'Documents Review',
    phase3_payment_stage: 'Payment Stage',
    phase4_approved: 'Approved',
    phase5_declined: 'Declined'
  };
  return map[phase] || 'Under Discussion';
}

function formatRequestTime(ts) {
  if (!ts) return '—';
  try {
    if (typeof ts.toDate === 'function') {
      return ts.toDate().toLocaleString();
    }
    if (ts.seconds) {
      return new Date(ts.seconds * 1000).toLocaleString();
    }
    return new Date(ts).toLocaleString();
  } catch (_) {
    return '—';
  }
}


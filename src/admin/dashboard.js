import { db, functions } from '../services/firebase.js';
import {
  collection,
  query,
  where,
  orderBy,
  getDocs,
  doc,
  getDoc,
  updateDoc,
  limit,
  startAfter
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { showToast } from '../utils/toast.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js';
import { buildRoleNav, bindRoleNav } from '../components/roleNav.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const PAGE_SIZE = 25;
let campusesCursor = null;
let pendingVendorsCursor = null;
let approvedVendorsCursor = null;
let hasMoreCampuses = true;
let hasMorePendingVendors = true;
let hasMoreApprovedVendors = true;

export function renderAdminRoot(ctx) {
  const root = document.getElementById('ce-admin-root');
  if (!root) return;
  const role = ctx.profile?.role || ctx.claims?.role;
  if (role !== 'admin') {
    root.innerHTML = `
      <div class="ce-card">
        <h2>Access denied</h2>
        <p>This dashboard is available to admin users only.</p>
      </div>
    `;
    return;
  }
  const nav = buildRoleNav([
    { target: 'ce-admin-overview-card', label: 'Overview', icon: '🛡️' },
    { target: 'ce-admin-campuses-card', label: 'Campuses', icon: '🏫' },
    { target: 'ce-admin-vendors-card', label: 'Vendors', icon: '🏪' },
    { target: 'ce-admin-create-card', label: 'Create', icon: '➕' }
  ]);

  root.innerHTML = `
    ${nav.top}
    <div class="ce-role-layout">
      <div class="ce-role-main">
        <div id="ce-admin-overview-card" class="ce-card ce-admin-header ce-nav-panel">
          <div>
            <h1>Platform Admin</h1>
            <p>Manage campuses, vendors, and platform analytics.</p>
          </div>
          <div style="margin-top:0.65rem;">
            <button id="ce-admin-recompute-stats-btn" class="ce-btn ce-btn--ghost">Recompute Platform Stats</button>
          </div>
          <div id="ce-admin-kpis" class="ce-vendor-analytics-grid" style="margin-top:0.9rem;"></div>
        </div>
        <div id="ce-admin-campuses-card" class="ce-card ce-admin-section ce-nav-panel">
          <div class="ce-section-title">
            <h2>Campuses</h2>
          </div>
          <div id="ce-admin-campuses" class="ce-list"></div>
        </div>
        <div id="ce-admin-vendors-card" class="ce-card ce-admin-section ce-nav-panel">
          <div class="ce-section-title">
            <h2>Pending Vendors</h2>
          </div>
          <div id="ce-admin-vendors" class="ce-list"></div>
        </div>
        <div id="ce-admin-approved-vendors-card" class="ce-card ce-admin-section ce-nav-panel">
          <div class="ce-section-title">
            <h2>Available Vendors</h2>
          </div>
          <div id="ce-admin-approved-vendors" class="ce-list"></div>
        </div>
      </div>
      <aside class="ce-role-sidebar">
        <div id="ce-admin-create-card" class="ce-card ce-nav-panel">
          <div class="ce-section-title">
            <h2>Create Campus</h2>
          </div>
          <form id="ce-admin-campus-form">
            <label class="ce-label" for="ce-campus-name">Name</label>
            <input id="ce-campus-name" class="ce-input" required />
            <label class="ce-label" for="ce-campus-code">Code</label>
            <input id="ce-campus-code" class="ce-input" required placeholder="e.g. ABC-MAIN" />
            <button class="ce-btn ce-btn--primary" style="margin-top:0.5rem;width:100%;">Create</button>
          </form>
        </div>
      </aside>
    </div>
    ${nav.bottom}
  `;

  bindRoleNav(root);
  campusesCursor = null;
  pendingVendorsCursor = null;
  approvedVendorsCursor = null;
  hasMoreCampuses = true;
  hasMorePendingVendors = true;
  hasMoreApprovedVendors = true;
  loadCampuses();
  loadPendingVendors();
  loadApprovedVendors();
  loadAdminOverview();
  initCampusForm();
  initRecomputeStatsButton();
}

async function loadAdminOverview() {
  const container = document.getElementById('ce-admin-kpis');
  if (!container) return;
  container.innerHTML = `
    <div class="ce-vendor-analytics-item"><div class="ce-label">Campuses</div><strong>—</strong></div>
    <div class="ce-vendor-analytics-item"><div class="ce-label">Total vendors</div><strong>—</strong></div>
    <div class="ce-vendor-analytics-item"><div class="ce-label">Pending requests</div><strong>—</strong></div>
    <div class="ce-vendor-analytics-item"><div class="ce-label">Approved vendors</div><strong>—</strong></div>
    <div class="ce-vendor-analytics-item"><div class="ce-label">Users</div><strong>—</strong></div>
    <div class="ce-vendor-analytics-item"><div class="ce-label">Orders</div><strong>—</strong></div>
  `;
  try {
    const statsSnap = await getDoc(doc(db, 'platformStats', 'global'));
    const stats = statsSnap.exists() ? statsSnap.data() : {};
    const campuses = Number(stats.campusesCount || 0);
    const vendors = Number(stats.totalVendors || 0);
    const pending = Number(stats.pendingVendorRequests || 0);
    const approved = Number(stats.approvedVendors || 0);
    const users = Number(stats.usersCount || 0);
    const orders = Number(stats.ordersCount || 0);

    container.innerHTML = `
      <div class="ce-vendor-analytics-item"><div class="ce-label">Campuses</div><strong>${campuses}</strong></div>
      <div class="ce-vendor-analytics-item"><div class="ce-label">Total vendors</div><strong>${vendors}</strong></div>
      <div class="ce-vendor-analytics-item"><div class="ce-label">Pending requests</div><strong>${pending}</strong></div>
      <div class="ce-vendor-analytics-item"><div class="ce-label">Approved vendors</div><strong>${approved}</strong></div>
      <div class="ce-vendor-analytics-item"><div class="ce-label">Users</div><strong>${users}</strong></div>
      <div class="ce-vendor-analytics-item"><div class="ce-label">Orders</div><strong>${orders}</strong></div>
    `;
  } catch (err) {
    console.error(err);
  }
}

async function loadCampuses({ reset = true } = {}) {
  const container = document.getElementById('ce-admin-campuses');
  if (!container) return;
  if (reset) {
    container.textContent = 'Loading campuses...';
    campusesCursor = null;
    hasMoreCampuses = true;
  }
  if (!hasMoreCampuses && !reset) return;
  try {
    const ref = collection(db, 'campuses');
    const q = campusesCursor
      ? query(ref, orderBy('name', 'asc'), startAfter(campusesCursor), limit(PAGE_SIZE))
      : query(ref, orderBy('name', 'asc'), limit(PAGE_SIZE));
    const snapshot = await getDocs(q);
    if (snapshot.empty && reset) {
      container.textContent = 'No campuses yet.';
      return;
    }
    if (reset) {
      container.innerHTML = '';
    }
    snapshot.forEach((docSnap) => {
      const c = docSnap.data();
      const el = document.createElement('article');
      el.className = 'ce-card';
      el.innerHTML = `
        <div class="ce-card-header">
          <div>
            <strong>${escapeHtml(c.name)}</strong>
            <div class="ce-vendor-card__meta">${escapeHtml(c.code)}</div>
          </div>
          <span class="ce-badge ${c.isActive ? 'ce-badge--success' : 'ce-badge--warning'}">
            ${c.isActive ? 'Active' : 'Inactive'}
          </span>
        </div>
      `;
      container.appendChild(el);
    });
    campusesCursor = snapshot.docs.length ? snapshot.docs[snapshot.docs.length - 1] : campusesCursor;
    hasMoreCampuses = snapshot.docs.length === PAGE_SIZE;
    renderLoadMore(container, hasMoreCampuses, () => loadCampuses({ reset: false }));
  } catch (err) {
    console.error(err);
    container.textContent = 'Failed to load campuses.';
  }
}

async function loadPendingVendors({ reset = true } = {}) {
  const container = document.getElementById('ce-admin-vendors');
  if (!container) return;
  if (reset) {
    container.textContent = 'Loading vendors...';
    pendingVendorsCursor = null;
    hasMorePendingVendors = true;
  }
  if (!hasMorePendingVendors && !reset) return;
  try {
    const ref = collection(db, 'vendors');
    const q = pendingVendorsCursor
      ? query(ref, where('isApproved', '==', false), startAfter(pendingVendorsCursor), limit(PAGE_SIZE))
      : query(ref, where('isApproved', '==', false), limit(PAGE_SIZE));
    const snapshot = await getDocs(q);
    if (snapshot.empty && reset) {
      container.textContent = 'No pending vendors.';
      return;
    }
    if (reset) {
      container.innerHTML = '';
    }
    snapshot.forEach((docSnap) => {
      const v = { id: docSnap.id, ...docSnap.data() };
      const phoneRaw = (v.ownerPhoneNumber || '').replace(/\s+/g, '');
      const whatsappPhone = phoneRaw.replace(/^\+/, '');
      const requestedAt = formatRequestTime(v.requestSentAt || v.createdAt);
      const phaseLabel = phaseToLabel(v.approvalPhase);
      const el = document.createElement('article');
      el.className = 'ce-card ce-vendor-card';
      el.innerHTML = `
        <div class="ce-card-header">
          <div>
            <div class="ce-vendor-card__name">${escapeHtml(v.name)}</div>
            <div class="ce-vendor-card__meta">${escapeHtml(v.campusId)}</div>
            <div class="ce-vendor-card__meta">Status: ${escapeHtml(phaseLabel)}</div>
            <div class="ce-vendor-card__meta">Email: ${escapeHtml(v.ownerEmail || '—')}</div>
            <div class="ce-vendor-card__meta">
              Phone:
              ${
                whatsappPhone
                  ? `<a href="https://wa.me/${encodeURIComponent(whatsappPhone)}" target="_blank" rel="noopener noreferrer">${escapeHtml(v.ownerPhoneNumber)}</a>`
                  : '—'
              }
            </div>
            <div class="ce-vendor-card__meta">Requested: ${escapeHtml(requestedAt)}</div>
          </div>
        </div>
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;margin-top:0.5rem;">
          <select class="ce-input" data-phase style="max-width:260px;">
            ${renderPhaseOptions(v.approvalPhase)}
          </select>
          <label class="ce-badge">
            <input type="radio" name="pay-${v.id}" value="under_testing" ${v.paymentStage === 'under_testing' ? 'checked' : ''}/> Under testing
          </label>
          <label class="ce-badge">
            <input type="radio" name="pay-${v.id}" value="paid" ${v.paymentStage === 'paid' ? 'checked' : ''}/> Paid
          </label>
          <button class="ce-btn ce-btn--ghost" data-save-status>Save Stage</button>
          <button class="ce-btn ce-btn--primary" data-approve>Approve</button>
          <button class="ce-btn ce-btn--danger" data-decline>Decline</button>
        </div>
      `;
      container.appendChild(el);
      const phaseSelect = el.querySelector('[data-phase]');
      const saveBtn = el.querySelector('[data-save-status]');
      const approveBtn = el.querySelector('[data-approve]');
      const declineBtn = el.querySelector('[data-decline]');

      saveBtn?.addEventListener('click', async () => {
        const phase = phaseSelect.value;
        const selectedPay = el.querySelector(`input[name="pay-${v.id}"]:checked`);
        const paymentStage = selectedPay ? selectedPay.value : null;
        await updateVendorStatus(v.id, phase, paymentStage, '', { reload: false });
      });
      approveBtn?.addEventListener('click', async () => {
        const selectedPay = el.querySelector(`input[name="pay-${v.id}"]:checked`);
        if (!selectedPay) {
          showToast('Select a payment stage (Under testing or Paid) before approving.');
          return;
        }
        const phase = phaseSelect.value;
        const paymentStage = selectedPay ? selectedPay.value : null;
        await updateVendorStatus(v.id, phase, paymentStage, 'approve', { reload: true });
      });
      declineBtn?.addEventListener('click', async () => {
        await updateVendorStatus(v.id, 'phase5_declined', null, 'decline', { reload: true });
      });
    });
    pendingVendorsCursor = snapshot.docs.length ? snapshot.docs[snapshot.docs.length - 1] : pendingVendorsCursor;
    hasMorePendingVendors = snapshot.docs.length === PAGE_SIZE;
    renderLoadMore(container, hasMorePendingVendors, () => loadPendingVendors({ reset: false }));
  } catch (err) {
    console.error(err);
    container.textContent = 'Failed to load vendors.';
  }
}

async function loadApprovedVendors({ reset = true } = {}) {
  const container = document.getElementById('ce-admin-approved-vendors');
  if (!container) return;
  if (reset) {
    container.textContent = 'Loading available vendors...';
    approvedVendorsCursor = null;
    hasMoreApprovedVendors = true;
  }
  if (!hasMoreApprovedVendors && !reset) return;
  try {
    const ref = collection(db, 'vendors');
    const q = approvedVendorsCursor
      ? query(ref, where('isApproved', '==', true), orderBy('name', 'asc'), startAfter(approvedVendorsCursor), limit(PAGE_SIZE))
      : query(ref, where('isApproved', '==', true), orderBy('name', 'asc'), limit(PAGE_SIZE));
    const snapshot = await getDocs(q);
    if (snapshot.empty && reset) {
      container.textContent = 'No approved vendors yet.';
      return;
    }
    if (reset) {
      container.innerHTML = '';
    }
    snapshot.forEach((docSnap) => {
      const v = { id: docSnap.id, ...docSnap.data() };
      const el = document.createElement('article');
      el.className = 'ce-card ce-vendor-card';
      el.innerHTML = `
        <div class="ce-card-header">
          <div>
            <div class="ce-vendor-card__name">${escapeHtml(v.name || 'Unnamed vendor')}</div>
            <div class="ce-vendor-card__meta">Campus: ${escapeHtml(v.campusId || '—')}</div>
            <div class="ce-vendor-card__meta">Owner: ${escapeHtml(v.ownerEmail || '—')}</div>
            <div class="ce-vendor-card__meta">Location: ${escapeHtml(v.location || '—')}</div>
          </div>
          <span class="ce-badge ${v.isActive ? 'ce-badge--success' : 'ce-badge--warning'}">
            ${v.isActive ? 'Active' : 'Inactive'}
          </span>
        </div>
        <div style="margin-top:0.5rem;">
          <button class="ce-btn ce-btn--ghost" data-toggle-active>${v.isActive ? 'Deactivate' : 'Activate'}</button>
        </div>
      `;
      container.appendChild(el);
      const toggleBtn = el.querySelector('[data-toggle-active]');
      toggleBtn?.addEventListener('click', async () => {
        try {
          await updateVendorActive(v.id, !v.isActive);
          showToast(`Vendor ${!v.isActive ? 'activated' : 'deactivated'}.`);
          loadApprovedVendors();
        } catch (err) {
          console.error(err);
          showToast('Failed to update vendor availability.');
        }
      });
    });
    approvedVendorsCursor = snapshot.docs.length ? snapshot.docs[snapshot.docs.length - 1] : approvedVendorsCursor;
    hasMoreApprovedVendors = snapshot.docs.length === PAGE_SIZE;
    renderLoadMore(container, hasMoreApprovedVendors, () => loadApprovedVendors({ reset: false }));
  } catch (err) {
    console.error(err);
    container.textContent = 'Failed to load approved vendors.';
  }
}

function renderLoadMore(container, hasMore, onClick) {
  const existing = container.querySelector('[data-load-more]');
  if (existing) existing.remove();
  if (!hasMore) return;
  const wrap = document.createElement('div');
  wrap.style.marginTop = '0.5rem';
  wrap.innerHTML = '<button class="ce-btn ce-btn--ghost" data-load-more>Load more</button>';
  const btn = wrap.querySelector('[data-load-more]');
  btn?.addEventListener('click', onClick);
  container.appendChild(wrap);
}

async function updateVendorActive(vendorId, isActive) {
  const vendorRef = doc(db, 'vendors', vendorId);
  await updateDoc(vendorRef, {
    isActive,
    updatedAt: new Date()
  });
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

function initCampusForm() {
  const form = document.getElementById('ce-admin-campus-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('ce-campus-name').value.trim();
    const code = document.getElementById('ce-campus-code').value.trim();
    if (!name || !code) {
      showToast('Enter a campus name and code.');
      return;
    }
    try {
      await createCampusFn({ name, code });
      form.reset();
      showToast('Campus created.');
      loadCampuses();
    } catch (err) {
      console.error(err);
      showToast('Failed to create campus.');
    }
  });
}

const createCampusFn = httpsCallable(functions, 'createCampus');
const updateVendorRequestStatusFn = httpsCallable(functions, 'updateVendorRequestStatus');
const recomputePlatformStatsFn = httpsCallable(functions, 'recomputePlatformStats');

function initRecomputeStatsButton() {
  const btn = document.getElementById('ce-admin-recompute-stats-btn');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const originalLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Recomputing...';
    try {
      await recomputePlatformStatsFn({});
      await loadAdminOverview();
      showToast('Platform stats recomputed.');
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Failed to recompute platform stats.');
    } finally {
      btn.disabled = false;
      btn.textContent = originalLabel;
    }
  });
}

async function updateVendorStatus(vendorId, phase, paymentStage, action, options = {}) {
  try {
    await updateVendorRequestStatusFn({ vendorId, phase, paymentStage, action });
    showToast(
      action === 'approve'
        ? 'Vendor approved.'
        : action === 'decline'
          ? 'Vendor declined.'
          : 'Vendor stage updated.'
    );
    if (options.reload) {
      loadPendingVendors();
      loadApprovedVendors();
    }
  } catch (err) {
    console.error(err);
    showToast(err.message || 'Failed to update vendor request.');
  }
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

function renderPhaseOptions(current) {
  const phases = [
    { id: 'phase1_under_discussion', label: 'Under Discussion' },
    { id: 'phase2_documents_review', label: 'Documents Review' },
    { id: 'phase3_payment_stage', label: 'Payment Stage' },
    { id: 'phase4_approved', label: 'Approved' },
    { id: 'phase5_declined', label: 'Declined' }
  ];
  return phases
    .map((p) => `<option value="${p.id}" ${current === p.id ? 'selected' : ''}>${p.label}</option>`)
    .join('');
}


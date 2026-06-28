import { db, storage, serverTimestamp } from '../services/firebase.js';
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  doc,
  updateDoc,
  addDoc,
  getDoc,
  getDocs,
  deleteDoc,
  limit
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { showToast } from '../utils/toast.js';
import { buildRoleNav, bindRoleNav } from '../components/roleNav.js';
import {
  ref as storageRef,
  uploadBytes,
  getDownloadURL
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const VENDOR_PAGE_LIMIT = 100;

export function renderVendorRoot(ctx) {
  const root = document.getElementById('ce-vendor-root');
  if (!root) return;

  const vendorId = ctx.profile.vendorId || ctx.claims.vendorId;
  const campusId = ctx.profile.campusId || ctx.claims.campusId;
  if (!vendorId || !campusId) {
    root.innerHTML = `
      <div class="ce-card">
        <h2>Vendor setup incomplete</h2>
        <p>Your account is missing vendor or campus assignment. Please contact an admin.</p>
      </div>
    `;
    return;
  }
  const nav = buildRoleNav([
    { target: 'ce-vendor-overview-card', label: 'Overview', icon: '📊' },
    { target: 'ce-vendor-orders-card', label: 'Orders', icon: '📥' },
    { target: 'ce-vendor-menu-list-card', label: 'Items', icon: '📋' },
    { target: 'ce-vendor-menu-card', label: 'Add Item', icon: '➕' },
    { target: 'ce-vendor-analytics-card', label: 'Stats', icon: '📈' }
  ]);

  root.innerHTML = `
    ${nav.top}
    <div class="ce-role-layout">
      <div class="ce-role-main">
        <div id="ce-vendor-overview-card" class="ce-card ce-vendor-header ce-nav-panel">
          <div>
            <h1>${escapeHtml(ctx.profile?.vendorName || 'Vendor Dashboard')}</h1>
            <p class="ce-vendor-subtitle">Manage your menu and process pickup orders in real time.</p>
          </div>
        </div>
        <div id="ce-vendor-orders-card" class="ce-card ce-vendor-section ce-nav-panel">
          <div class="ce-section-title">
            <h2>Active Orders</h2>
          </div>
          <div id="ce-vendor-orders" class="ce-list"></div>
        </div>
        <div id="ce-vendor-menu-list-card" class="ce-card ce-vendor-section ce-nav-panel">
          <div class="ce-section-title">
            <h2>Menu Inventory</h2>
          </div>
          <div id="ce-vendor-menu-list" class="ce-list"></div>
        </div>
      </div>
      <aside class="ce-role-sidebar">
        <div id="ce-vendor-menu-card" class="ce-card ce-vendor-section ce-nav-panel">
          <div class="ce-section-title">
            <h2>Quick Menu Item</h2>
          </div>
          <form id="ce-vendor-quick-item-form">
            <label class="ce-label" for="ce-item-name">Item name</label>
            <input id="ce-item-name" class="ce-input" required />
            <label class="ce-label" for="ce-item-price">Price</label>
            <input id="ce-item-price" class="ce-input" type="number" min="0" step="0.01" required />
            <label class="ce-label" for="ce-item-description">Description</label>
            <textarea id="ce-item-description" class="ce-input" rows="3" placeholder="Short description of the item"></textarea>
            <label class="ce-label" for="ce-item-prep-time">Prep time (minutes)</label>
            <input id="ce-item-prep-time" class="ce-input" type="number" min="1" step="1" placeholder="e.g. 15" />
            <label class="ce-label" for="ce-item-category">Category</label>
            <input id="ce-item-category" class="ce-input" placeholder="e.g. Burger, Drinks, Wraps" />
            <label class="ce-label" for="ce-item-image">Item image</label>
            <input id="ce-item-image" class="ce-input" type="file" accept="image/*" />
            <label class="ce-label" for="ce-item-available">Availability</label>
            <select id="ce-item-available" class="ce-input">
              <option value="true">Available</option>
              <option value="false">Unavailable</option>
            </select>
            <button class="ce-btn ce-btn--primary" style="margin-top:0.5rem;width:100%;">Add item</button>
          </form>
        </div>
        <div id="ce-vendor-analytics-card" class="ce-card ce-vendor-section ce-nav-panel">
          <div class="ce-section-title">
            <h2>Today</h2>
          </div>
          <div class="ce-vendor-analytics-grid" id="ce-vendor-analytics"></div>
        </div>
      </aside>
    </div>
    ${nav.bottom}
  `;

  bindRoleNav(root);
  initVendorOrders(vendorId, campusId);
  initQuickItemForm(vendorId, campusId);
  loadVendorMenuItems(vendorId, campusId);
  initVendorAnalytics(vendorId, campusId);
}

function initVendorOrders(vendorId, campusId) {
  const container = document.getElementById('ce-vendor-orders');
  if (!container) return;
  container.textContent = 'Listening for orders...';

  const ordersRef = collection(db, 'orders');
  const q = query(
    ordersRef,
    where('vendorId', '==', vendorId),
    where('campusId', '==', campusId),
    where('paymentStatus', '==', 'paid'),
    where('status', 'in', ['placed', 'accepted', 'preparing', 'ready_for_pickup']),
    orderBy('createdAt', 'desc'),
    limit(VENDOR_PAGE_LIMIT)
  );

  onSnapshot(q, (snapshot) => {
    if (snapshot.empty) {
      container.textContent = 'No orders yet.';
      return;
    }
    container.innerHTML = '';
    snapshot.docs.forEach((docSnap) => {
      const o = docSnap.data();
      const el = document.createElement('article');
      el.className = 'ce-card ce-order-card';
      el.innerHTML = `
        <div class="ce-order-card__header">
          <span>Order #${o.id.slice(-6)}</span>
          <span class="ce-badge ce-badge--info">${o.status}</span>
        </div>
        <div class="ce-order-card__meta">
          <span>$${o.totalAmount?.toFixed(2) ?? '0.00'}</span>
          <span>${escapeHtml(o.userSnapshot?.name || '')}</span>
        </div>
        <div style="margin-top:0.5rem;display:flex;gap:0.4rem;flex-wrap:wrap;">
          ${renderStatusButtons(o.status)
            .map(
              (s) => `<button class="ce-btn ce-btn--ghost ce-btn--sm" data-status="${s}">${s}</button>`
            )
            .join('')}
        </div>
      `;
      container.appendChild(el);
      el.querySelectorAll('button[data-status]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const newStatus = btn.dataset.status;
          await updateOrderStatus(o.id, newStatus);
        });
      });
    });
  });
}

function renderStatusButtons(currentStatus) {
  const allowed = ['placed', 'accepted', 'preparing', 'ready_for_pickup', 'completed'];
  const idx = allowed.indexOf(currentStatus);
  if (idx === -1 || idx === allowed.length - 1) return [];
  return allowed.slice(idx + 1, idx + 3);
}

async function updateOrderStatus(orderId, newStatus) {
  try {
    const ref = doc(db, 'orders', orderId);
    await updateDoc(ref, {
      status: newStatus,
      updatedAt: serverTimestamp()
    });
    showToast(`Order ${orderId.slice(-6)} → ${newStatus}`);
  } catch (err) {
    console.error(err);
    showToast('Failed to update order status.');
  }
}

async function uploadMenuItemImage(vendorId, file) {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `vendors/${vendorId}/menu-items/${Date.now()}_${safeName}`;
  const fileRef = storageRef(storage, path);
  await uploadBytes(fileRef, file, { contentType: file.type || 'image/jpeg' });
  return getDownloadURL(fileRef);
}

function initQuickItemForm(vendorId, campusId) {
  const form = document.getElementById('ce-vendor-quick-item-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('ce-item-name').value.trim();
    const price = parseFloat(document.getElementById('ce-item-price').value);
    const description = document.getElementById('ce-item-description')?.value?.trim() || '';
    const prepTimeMinutesRaw = document.getElementById('ce-item-prep-time')?.value;
    const prepTimeMinutes = prepTimeMinutesRaw ? parseInt(prepTimeMinutesRaw, 10) : null;
    const category = document.getElementById('ce-item-category')?.value?.trim() || '';
    const fileInput = document.getElementById('ce-item-image');
    const availabilityInput = document.getElementById('ce-item-available');
    const isAvailable = availabilityInput?.value !== 'false';
    const imageFile = fileInput?.files?.[0] || null;
    if (!name || isNaN(price)) {
      showToast('Enter a valid name and price.');
      return;
    }
    if (imageFile && imageFile.size > 2 * 1024 * 1024) {
      showToast('Image size must be 2MB or less.');
      return;
    }
    try {
      let imageUrl = '';
      if (imageFile) {
        try {
          imageUrl = await uploadMenuItemImage(vendorId, imageFile);
        } catch (uploadErr) {
          console.error('Image upload failed, creating item without image', uploadErr);
          showToast('Image upload failed, creating item without image.');
          imageUrl = '';
        }
      }
      const itemsRef = collection(db, 'menuItems');
      await addDoc(itemsRef, {
        name,
        price,
        description,
        category,
        prepTimeMinutes: Number.isInteger(prepTimeMinutes) ? prepTimeMinutes : null,
        imageUrl,
        campusId,
        vendorId,
        isAvailable,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      form.reset();
      if (availabilityInput) {
        availabilityInput.value = 'true';
      }
      showToast('Menu item created.');
      loadVendorMenuItems(vendorId, campusId);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Failed to create item.');
    }
  });
}

function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function loadVendorMenuItems(vendorId, campusId) {
  const container = document.getElementById('ce-vendor-menu-list');
  if (!container) return;
  container.textContent = 'Loading menu items...';
  try {
    const itemsRef = collection(db, 'menuItems');
    // Show all items owned by this vendor in the Items quick link.
    const q = query(itemsRef, where('vendorId', '==', vendorId), orderBy('name', 'asc'), limit(VENDOR_PAGE_LIMIT));
    const snapshot = await getDocs(q);
    if (snapshot.empty) {
      container.textContent = 'No menu items yet.';
      return;
    }
    container.innerHTML = '';
    snapshot.forEach((docSnap) => {
      const item = { id: docSnap.id, ...docSnap.data() };
      const el = document.createElement('article');
      el.className = 'ce-card ce-menu-item';
      el.innerHTML = `
        <div class="ce-menu-item__main">
          <div class="ce-menu-item__name">${escapeHtml(item.name || 'Unnamed item')}</div>
          <div class="ce-menu-item__desc">${escapeHtml(item.description || 'No description')}</div>
          <div class="ce-vendor-card__meta">Category: ${escapeHtml(item.category || 'General')}</div>
          <div class="ce-vendor-card__meta">Prep: ${item.prepTimeMinutes || '—'} min</div>
        </div>
        <div class="ce-menu-item__meta">
          <div><strong>R${Number(item.price || 0).toFixed(2)}</strong></div>
          <span class="ce-badge ${item.isAvailable ? 'ce-badge--success' : 'ce-badge--warning'}">
            ${item.isAvailable ? 'Available' : 'Unavailable'}
          </span>
          <button class="ce-btn ce-btn--ghost ce-btn--sm" data-toggle-item>
            ${item.isAvailable ? 'Mark unavailable' : 'Mark available'}
          </button>
          <button class="ce-btn ce-btn--ghost ce-btn--sm" data-edit-item>Edit</button>
          <button class="ce-btn ce-btn--danger ce-btn--sm" data-delete-item>Delete</button>
        </div>
        ${
          item.imageUrl
            ? `<div style="width:100%;margin-top:0.6rem;"><img src="${escapeAttr(item.imageUrl)}" alt="${escapeAttr(item.name)}" style="width:100%;max-height:240px;object-fit:contain;border-radius:10px;background:#111;" /></div>`
            : ''
        }
        <div class="ce-hidden" data-edit-panel style="width:100%;margin-top:0.7rem;padding:0.7rem;border:1px solid var(--ce-border);border-radius:10px;">
          <label class="ce-label">Name</label>
          <input class="ce-input" data-edit-name value="${escapeAttr(item.name || '')}" />
          <label class="ce-label">Price (R)</label>
          <input class="ce-input" data-edit-price type="number" min="0" step="0.01" value="${escapeAttr(item.price || 0)}" />
          <label class="ce-label">Description</label>
          <textarea class="ce-input" data-edit-description rows="3">${escapeAttr(item.description || '')}</textarea>
          <label class="ce-label">Category</label>
          <input class="ce-input" data-edit-category value="${escapeAttr(item.category || '')}" />
          <label class="ce-label">Prep time (minutes)</label>
          <input class="ce-input" data-edit-prep type="number" min="1" step="1" value="${escapeAttr(item.prepTimeMinutes || '')}" />
          <label class="ce-label">Availability</label>
          <select class="ce-input" data-edit-available>
            <option value="true" ${item.isAvailable ? 'selected' : ''}>Available</option>
            <option value="false" ${!item.isAvailable ? 'selected' : ''}>Unavailable</option>
          </select>
          <label class="ce-label">Replace image</label>
          <input class="ce-input" data-edit-image type="file" accept="image/*" />
          <label class="ce-label" style="display:flex;gap:0.4rem;align-items:center;margin-top:0.35rem;">
            <input type="checkbox" data-remove-image />
            Remove current image
          </label>
          <button class="ce-btn ce-btn--primary ce-btn--sm" data-save-item style="margin-top:0.55rem;">Save item changes</button>
        </div>
      `;
      container.appendChild(el);
      const toggleBtn = el.querySelector('[data-toggle-item]');
      const editBtn = el.querySelector('[data-edit-item]');
      const deleteBtn = el.querySelector('[data-delete-item]');
      const editPanel = el.querySelector('[data-edit-panel]');
      const saveBtn = el.querySelector('[data-save-item]');
      toggleBtn?.addEventListener('click', async () => {
        try {
          await updateDoc(doc(db, 'menuItems', item.id), {
            isAvailable: !item.isAvailable,
            updatedAt: serverTimestamp()
          });
          showToast('Item availability updated.');
          loadVendorMenuItems(vendorId, campusId);
        } catch (err) {
          console.error(err);
          showToast('Failed to update item.');
        }
      });
      editBtn?.addEventListener('click', async () => {
        editPanel?.classList.toggle('ce-hidden');
        editBtn.textContent = editPanel?.classList.contains('ce-hidden') ? 'Edit' : 'Cancel';
      });
      saveBtn?.addEventListener('click', async () => {
        const name = el.querySelector('[data-edit-name]')?.value?.trim() || '';
        const price = parseFloat(el.querySelector('[data-edit-price]')?.value || '');
        const description = el.querySelector('[data-edit-description]')?.value?.trim() || '';
        const category = el.querySelector('[data-edit-category]')?.value?.trim() || '';
        const prepRaw = el.querySelector('[data-edit-prep]')?.value;
        const prepTimeMinutes = prepRaw ? parseInt(prepRaw, 10) : null;
        const isAvailable = el.querySelector('[data-edit-available]')?.value !== 'false';
        const newImageFile = el.querySelector('[data-edit-image]')?.files?.[0] || null;
        const removeImage = !!el.querySelector('[data-remove-image]')?.checked;
        if (!name) {
          showToast('Name is required.');
          return;
        }
        if (isNaN(price)) {
          showToast('Enter a valid price.');
          return;
        }
        try {
          const updates = {
            name: name.trim(),
            price,
            description: description.trim(),
            category: category.trim(),
            prepTimeMinutes: Number.isInteger(prepTimeMinutes) ? prepTimeMinutes : null,
            isAvailable,
            updatedAt: serverTimestamp()
          };
          if (removeImage) {
            updates.imageUrl = '';
          }
          if (newImageFile) {
            updates.imageUrl = await uploadMenuItemImage(vendorId, newImageFile);
          }
          await updateDoc(doc(db, 'menuItems', item.id), updates);
          showToast('Item updated.');
          loadVendorMenuItems(vendorId, campusId);
        } catch (err) {
          console.error(err);
          showToast('Failed to update item.');
        }
      });
      deleteBtn?.addEventListener('click', async () => {
        const confirmed = confirm(`Delete item "${item.name || ''}"? This cannot be undone.`);
        if (!confirmed) return;
        try {
          await deleteDoc(doc(db, 'menuItems', item.id));
          showToast('Item deleted.');
          loadVendorMenuItems(vendorId, campusId);
        } catch (err) {
          console.error(err);
          showToast('Failed to delete item.');
        }
      });
    });
  } catch (err) {
    console.error(err);
    container.textContent = 'Failed to load menu items.';
  }
}

async function initVendorAnalytics(vendorId, campusId) {
  const el = document.getElementById('ce-vendor-analytics');
  if (!el) return;

  const todayKey = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const statsId = `${vendorId}_${todayKey}`;
  const statsRef = doc(db, 'vendorDailyStats', statsId);

  el.innerHTML = `
    <div class="ce-vendor-analytics-item">
      <div class="ce-label">Orders</div>
      <strong>—</strong>
    </div>
    <div class="ce-vendor-analytics-item">
      <div class="ce-label">Revenue</div>
      <strong>—</strong>
    </div>
    <div class="ce-vendor-analytics-item">
      <div class="ce-label">Avg ticket</div>
      <strong>—</strong>
    </div>
  `;

  try {
    const snap = await getDoc(statsRef);
    if (!snap.exists()) return;
    const data = snap.data();
    const orders = data.ordersCompleted || 0;
    const revenue = data.revenue || 0;
    const avg = orders > 0 ? revenue / orders : 0;

    el.innerHTML = `
      <div class="ce-vendor-analytics-item">
        <div class="ce-label">Orders</div>
        <strong>${orders}</strong>
      </div>
      <div class="ce-vendor-analytics-item">
        <div class="ce-label">Revenue</div>
        <strong>R${revenue.toFixed(2)}</strong>
      </div>
      <div class="ce-vendor-analytics-item">
        <div class="ce-label">Avg ticket</div>
        <strong>R${avg.toFixed(2)}</strong>
      </div>
    `;
  } catch (err) {
    console.error(err);
  }
}


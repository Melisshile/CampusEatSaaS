# Campus Eat SaaS

Campus Eat is a multi-tenant food ordering SaaS platform for campuses.  
Students place pickup orders, vendors manage menus and live orders, and super admins manage campuses/vendors.

## Live Project

- Hosting URL: `https://campus-eat-3b625.web.app`
- Firebase Project: `campus-eat-3b625`

---

## 1) Product Overview

Campus Eat supports:

- **Students/Staff**
  - Browse vendors by campus
  - View menu items
  - Add to cart and place orders
  - Pay via Paystack
  - Track order + payment status
- **Vendors**
  - Manage menu items
  - Receive paid orders in real time
  - Update order status (`placed -> accepted -> preparing -> ready_for_pickup -> completed`)
  - View daily vendor stats
- **Super Admin**
  - Manage campuses
  - Approve vendors
  - Assign vendor role/claims through callable Cloud Function

---

## 2) Tech Stack

### Frontend

- HTML
- CSS (mobile-first)
- Vanilla JavaScript modules
- Firebase Web SDK

### Backend / Infra

- Firebase Authentication
- Firestore
- Cloud Functions (Node.js 20)
- Firebase Cloud Messaging (FCM)
- Firebase Storage
- Firebase Hosting
- Paystack API (payments)

---

## 3) Project Structure

```text
CampusEatSaaS/
  index.html
  firebase.json
  firestore.rules
  firestore.indexes.json
  .gitignore

  public/
    config.js                # local only (git-ignored)
    config.sample.js
    config.sw.js             # local only (git-ignored)
    config.sw.sample.js
    firebase-messaging-sw.js
    styles/
      base.css
      layout.css
      components.css
      students.css
      vendors.css
      admin.css

  src/
    main.js
    auth/
      auth.js
    services/
      firebase.js
    students/
      dashboard.js
      orders.js
    vendors/
      dashboard.js
    admin/
      dashboard.js
    notifications/
      fcm.js
    payments/
      paystack.js
    utils/
      toast.js
      router.js

  functions/
    index.js
    package.json
    storage.rules
```

---

## 4) Multi-Tenant Model

Tenant isolation is enforced using:

- `campusId` on tenant-scoped documents
- `vendorId` for vendor-scoped resources
- Custom claims in Auth token (`role`, `campusId`, `vendorId`)
- Firestore rules that enforce role + tenant checks

Core collections:

- `users`
- `campuses`
- `vendors`
- `menus`
- `menuItems`
- `orders`
- `orderItems`
- `payments`
- `notifications`
- `vendorDailyStats`

---

## 5) Setup (Local)

## Prerequisites

- Node.js installed
- Firebase CLI installed or available via `npx firebase`
- Access to Firebase project `campus-eat-3b625`

## Install Functions deps

```bash
cd functions
npm install
```

## Frontend config

Create local config files from samples:

1. Copy `public/config.sample.js` -> `public/config.js`
2. Copy `public/config.sw.sample.js` -> `public/config.sw.js`
3. Fill values using your Firebase project keys.
4. Set `window.__FIREBASE_VAPID_KEY__` in `public/config.js`.

> `public/config.js` and `public/config.sw.js` are git-ignored.

## Paystack backend config

Set Paystack secret key in Firebase Functions config:

```bash
firebase functions:config:set paystack.secret_key="YOUR_PAYSTACK_SECRET_KEY" --project campus-eat-3b625
```

---

## 6) Deploy

Deploy all:

```bash
firebase deploy --only "firestore:rules,functions,hosting,storage" --project campus-eat-3b625
```

Or deploy parts:

```bash
firebase deploy --only hosting --project campus-eat-3b625
firebase deploy --only functions --project campus-eat-3b625
firebase deploy --only firestore:rules --project campus-eat-3b625
firebase deploy --only storage --project campus-eat-3b625
```

---

## 7) Authentication & Registration Flow

The auth screen supports **explicit modes**:

- **Sign In**
- **Create Account**

### Student Sign-up

- User chooses `Create Account`
- Enters `Full Name`, `Email`, `Password`, `Campus Code`
- Account is created in Firebase Auth
- User profile is created in Firestore `users/{uid}` with role `student`

### Vendor/Admin Accounts

- Usually provisioned by platform admin
- Admin approves vendor and calls `setUserRole` callable to set proper custom claims

---

## 8) How To Use The System (Role Guide)

## A) Student / Staff User Guide

1. Open the app URL and choose **Create Account** (first time) or **Sign In**.
2. Enter campus code.
3. Browse available vendors.
4. Open a vendor menu and add items to cart.
5. Click **Place order**.
6. You are redirected to **Paystack** checkout.
7. Complete payment.
8. Return to app and track:
   - Payment status (`pending`, `paid`, `failed`)
   - Order status (`accepted`, `preparing`, `ready_for_pickup`, etc.)
9. Pick up order when marked ready.

## B) Vendor User Guide

1. Sign in with vendor account.
2. Add/manage menu items from vendor dashboard.
3. Monitor **Active Orders** (paid orders only).
4. Update order states as preparation progresses.
5. Check daily stats in vendor analytics card.

## C) Super Admin User Guide

1. Sign in with admin account.
2. Create and manage campuses.
3. Review pending vendors.
4. Approve vendors.
5. Assign/confirm vendor role claims using backend callable (`setUserRole`).

---

## 9) Payments (Paystack)

Implemented components:

- Callable Function: `createPaystackTransaction`
  - Validates user/order ownership
  - Initializes transaction with Paystack
  - Returns `authorization_url`
- HTTP Function: `paystackWebhook`
  - Verifies transaction via Paystack verify endpoint
  - Updates `payments` and `orders.paymentStatus`
- Trigger: `onPaymentStatusChange`
  - Sends notification when payment succeeds

Frontend payment entrypoint:

- `src/payments/paystack.js`

---

## 10) Notifications

- Client registers FCM token (`src/notifications/fcm.js`)
- Service worker handles background notifications (`public/firebase-messaging-sw.js`)
- Order/payment triggers write to `notifications` collection and send push via FCM

---

## 11) Security Notes

- Firestore rules enforce:
  - Student can read own records only
  - Vendor can access own vendor/campus scope only
  - Admin has global management access
- Storage rules enforce vendor path ownership and admin control for campus assets
- Secrets are kept out of source files and injected via:
  - local git-ignored config files (frontend)
  - Functions config (Paystack secret)

---

## 12) Operational Notes / TODOs

- Upgrade `firebase-functions` SDK to latest stable (current warns as outdated).
- Plan runtime upgrade path before Node 20 decommission date.
- Add automated tests (rules + functions + UI smoke tests).
- Consider adding:
  - refund flow
  - stronger order lifecycle state guardrails in UI
  - campus-level currency configuration

---

## 13) Troubleshooting

## Student cannot receive push notifications

- Ensure `window.__FIREBASE_VAPID_KEY__` is set in `public/config.js`
- Ensure browser notification permission is granted

## Paystack not starting

- Check `paystack.secret_key` is set in Firebase functions config
- Check Cloud Functions logs for `createPaystackTransaction`

## Orders not visible for vendor

- Vendor dashboard shows paid orders only (`paymentStatus == paid`)
- Confirm payment webhook updated order payment status successfully

---

## 14) License & Credits

- App background image credit:
  - Photo by ROMAN ODINTSOV on Pexels:  
    `https://www.pexels.com/photo/meal-in-a-restaurant-5836779/`


# CoCart — Instamart Group Delivery System (Prototype)

A full-stack, student-focused collaborative grocery ordering platform inspired by the Instamart quick-commerce experience. Students living near each other (100m–500m) can form small groups (2–3 members), split delivery-related charges equally, pay individually within a fixed 5-minute window, coordinate via real-time group chat, and receive separately packed orders verified via unique package tokens and individual delivery OTPs.

> **Disclaimer**: This is an academic college project prototype. It is **not** officially affiliated with or integrated with Swiggy or Instamart. All product catalogues, payment processing, shared charges, packaging, and delivery operations are simulated.

---

## Tech Stack

- **Frontend**: React 18, Vite, TypeScript (strict), Tailwind CSS, React Router v7, Lucide React, Axios, Socket.IO Client, Supabase JS Client
- **Backend**: Node.js, Express.js, TypeScript (strict), Socket.IO, Zod, Helmet, CORS
- **Database & Auth**:
  - **Production / Hosted**: Supabase PostgreSQL (17 normalized tables + Row Level Security + Haversine SQL function) & Supabase Auth
  - **Local Development / Test Simulation Fallback**: Automatically uses persistent SQLite (`node:sqlite` with `BEGIN IMMEDIATE` transaction isolation) and signed local JWTs when `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `DATABASE_URL` are not set.

---

## Project Structure

```text
CoCart/
├── supabase/migrations/
│   ├── 001_initial_schema.sql      # Normalized PostgreSQL schema + indexes + Haversine function
│   ├── 002_rls_policies.sql        # Supabase Row Level Security policies
│   └── 003_seed_products.sql       # 24 sample grocery products across 7 categories
├── backend/
│   ├── src/
│   │   ├── config/env.ts           # Zod-validated environment & charge config
│   │   ├── db/                     # SqliteStore (dev/test), PgStore (Supabase), seed data
│   │   ├── middleware/             # JWT/Supabase auth, RBAC, rate limiter, error handler
│   │   ├── services/               # Auth, Cart, Group, Payment, Cancellation, Chat, Order, Packaging, Delivery, ExpiryWorker
│   │   ├── socket/socketServer.ts  # Authenticated Socket.IO rooms & events
│   │   ├── routes/                 # Modular REST API routers
│   │   └── tests/businessRules.test.ts
├── frontend/
│   ├── src/
│   │   ├── context/                # AuthContext, CartContext, SocketContext
│   │   ├── components/             # Navbar, MobileBottomNav, ProductCard, GroupChatPanel, CountdownTimer
│   │   └── pages/                  # All 19 student, creator, admin/packaging & delivery partner pages
└── package.json
```

---

## Local Setup & Running

### Prerequisites
- Node.js `>= 22` (verified on Node `v25.1.0`)
- npm `>= 10`

### 1. Install Dependencies
```bash
npm install
npm run install:all
```

### 2. Configure Environment (Optional for Local Dev)
Copy the example env files if you want to customize ports, charges, or connect hosted Supabase:
```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```
If `SUPABASE_URL` / `DATABASE_URL` are left blank, the backend runs in **Local Development Simulation** mode (`backend/data/cocart.db`) and automatically seeds 24 products and demo accounts:
- **Students**: `anushka@campus.edu`, `shruti@campus.edu`, `mahak@campus.edu`, `rohan@campus.edu`
- **Packaging Admin**: `admin@cocart.local`
- **Delivery Partner**: `delivery@cocart.local`
- **Demo Password**: `Password123!`

### 3. Run Both Servers
```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API & Socket.IO: `http://localhost:4000` (health check: `GET /api/health`)

---

## Automated Tests

Run the full backend integration, concurrency, timer, payment, cancellation, chat, RBAC, and OTP test suite:
```bash
npm test
```
The suite runs in Vitest + Supertest + Socket.IO Client against an isolated in-memory relational SQLite database covering all 40 core business scenarios.

Build check (strict TypeScript + Vite bundle):
```bash
npm run build
```

---

## API Overview

### Authentication & Profile
- `POST /api/auth/register` — Register student + default address & GPS coordinates
- `POST /api/auth/login` — Email/password login
- `POST /api/auth/reset-password` — Reset password (Supabase Auth or local dev)
- `GET /api/auth/me` — Current profile, addresses, pending cancellation fee liability
- `PATCH /api/auth/profile` — Update name, phone, default delivery address & coordinates
- `POST /api/auth/addresses` — Add additional delivery address

### Products & Cart
- `GET /api/products` — List available products (`?category=...&search=...`)
- `GET /api/products/:id` — Product detail
- `GET /api/cart` — Logged-in user's cart, subtotal & simulated applicable charges
- `POST /api/cart/items` — Add product to cart (prices always computed server-side)
- `PATCH /api/cart/items/:id` — Update item quantity
- `DELETE /api/cart/items/:id` — Remove item from cart

### Groups & Join Requests
- `POST /api/groups` — Create group (`selected_duration_minutes`: `10 | 20 | 30`)
- `GET /api/groups/nearby` — Discover open groups within `100..500` metres (Haversine)
- `GET /api/groups/my-active` — Current active group for logged-in user
- `GET /api/groups/:id` — Group dashboard (individual cart values only visible to approved members; combined total never exposed)
- `POST /api/groups/:id/join-request` — Send `PENDING` join request
- `POST /api/groups/:id/leave` — Leave group (free before deadline; records pending fee after deadline)
- `POST /api/groups/:id/close-joining` — Host ends joining timer early (when >= 2 members) and moves everyone to 5-minute payment window
- `GET /api/groups/:id/requests` — Creator's pending/past join requests
- `PATCH /api/join-requests/:id/approve` — Creator atomic approval (enforces max 3 members & unexpired timer)
- `PATCH /api/join-requests/:id/decline` — Creator declines request

### Payments, Cancellation Fees & Chat
- `GET /api/groups/:id/payment-summary` — Individual breakdown + 5-minute deadline
- `POST /api/payments/simulate` — Idempotent simulated payment (`SUCCESS` / `FAILED`)
- `GET /api/payments/:id` — Individual payment record
- `GET /api/cancellation-fees` — Pending & settled cancellation fee history
- `POST /api/cancellation-fees/collect` — Settle pending fees standalone
- `GET /api/groups/:id/messages` — Read chat messages (approved members only)
- `POST /api/groups/:id/messages` — Send chat message (disabled & read-only after all deliveries complete)

### Orders, Packaging (Admin) & Delivery Partner
- `POST /api/orders/individual` — Place a standalone Individual Delivery order with simulated payment
- `POST /api/orders/confirm` — Confirm group order once payments succeed
- `GET /api/orders` & `GET /api/orders/:id` — Individual order details, unique package token & private delivery OTP
- `GET /api/admin/group-orders` — *(Admin)* View confirmed group orders & items
- `POST /api/admin/packages/assign-token` — *(Admin)* Assign/regenerate unique package token
- `PATCH /api/admin/packages/:id/packed` — *(Admin)* Mark package `PACKED`
- `GET /api/delivery/assigned` — *(Delivery Partner)* View assigned group deliveries & tokens
- `POST /api/delivery/:orderId/verify-otp` — *(Delivery Partner)* Verify customer OTP & package token
- `PATCH /api/delivery/:orderId/complete` — *(Delivery Partner)* Mark individual package delivered; completes group & locks chat once all members receive packages

---

## Real-Time Socket.IO Events

Authenticated via Bearer JWT in `socket.handshake.auth.token`:
- `group:created`, `group:updated`, `group:expired`, `group:full`
- `join:requested`, `join:approved`, `join:declined`
- `member:joined`, `member:left`
- `payment:updated`, `payment:completed`
- `chat:message`, `chat:closed`
- `order:confirmed`, `package:packed`, `delivery:updated`, `delivery:completed`

---

## Deployment Guide

### 1. Database & Auth (Supabase)
1. Create a new Supabase project.
2. Open the SQL Editor and run the migrations in order:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_rls_policies.sql`
   - `supabase/migrations/003_seed_products.sql`
   - `supabase/migrations/004_individual_delivery.sql` *(if upgrading an existing database)*
3. Copy your `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and PostgreSQL `DATABASE_URL`.

### 2. Backend (Render)
1. Create a **Web Service** on Render pointing to the `backend` root directory.
2. **Build Command**: `npm install && npm run build`
3. **Start Command**: `npm start`
4. Set environment variables:
   - `NODE_ENV=production`
   - `CORS_ORIGIN=https://<your-vercel-app>.vercel.app`
   - `JWT_SECRET=<strong-random-secret>`
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`
   - `DELIVERY_FEE=40`, `HANDLING_CHARGE=20`, `SURGE_CHARGE=30`

### 3. Frontend (Vercel)
1. Import the repository on Vercel with **Root Directory** set to `frontend`.
2. **Build Command**: `npm run build`, **Output Directory**: `dist` (`vercel.json` is already configured for React Router SPA rewrites).
3. Set environment variables:
   - `VITE_API_URL=https://<your-render-backend>.onrender.com`
   - `VITE_SOCKET_URL=https://<your-render-backend>.onrender.com`
   - `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY`

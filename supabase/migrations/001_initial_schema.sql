-- CoCart (Instamart Group Delivery System) - Initial PostgreSQL Schema
-- Compatible with Supabase PostgreSQL

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. users (synced with auth.users in Supabase Auth; no password hashes stored here)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin', 'delivery_partner')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. addresses
CREATE TABLE IF NOT EXISTS public.addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  address_line TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_addresses_user_id ON public.addresses(user_id);

-- 3. products
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'Fruits and Vegetables',
    'Dairy and Bread',
    'Snacks',
    'Beverages',
    'Instant Food',
    'Personal Care',
    'Household Essentials'
  )),
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  image_url TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '1 unit',
  available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_products_category ON public.products(category);
CREATE INDEX IF NOT EXISTS idx_products_available ON public.products(available);

-- 4. carts
CREATE TABLE IF NOT EXISTS public.carts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CONVERTED', 'ABANDONED')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_carts_one_active_per_user
  ON public.carts(user_id) WHERE status = 'ACTIVE';

-- 5. cart_items
CREATE TABLE IF NOT EXISTS public.cart_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id UUID NOT NULL REFERENCES public.carts(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  UNIQUE (cart_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_cart_items_cart_id ON public.cart_items(cart_id);

-- 6. groups
CREATE TABLE IF NOT EXISTS public.groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN (
    'OPEN',
    'EXPIRED',
    'PAYMENT_PENDING',
    'CONFIRMED',
    'COMPLETED',
    'CANCELLED'
  )),
  selected_duration_minutes INTEGER NOT NULL CHECK (selected_duration_minutes IN (10, 20, 30)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  payment_deadline TIMESTAMPTZ,
  search_radius INTEGER NOT NULL DEFAULT 100 CHECK (search_radius >= 100 AND search_radius <= 500),
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  creator_address_line TEXT
);
CREATE INDEX IF NOT EXISTS idx_groups_status_expires_at ON public.groups(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_groups_creator_id ON public.groups(creator_id);

-- 7. group_members
CREATE TABLE IF NOT EXISTS public.group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  membership_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (membership_status IN (
    'ACTIVE',
    'LEFT',
    'CANCELLED_BY_USER',
    'PAYMENT_FAILED',
    'EXPIRED'
  )),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  individual_cart_value NUMERIC(10, 2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN (
    'PENDING',
    'PAID',
    'FAILED',
    'EXPIRED',
    'REFUNDED'
  )),
  cancellation_status TEXT NOT NULL DEFAULT 'NONE' CHECK (cancellation_status IN (
    'NONE',
    'LEFT_FREE',
    'FEE_PENDING',
    'FEE_PAID'
  )),
  UNIQUE (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_group_members_group_id ON public.group_members(group_id);
CREATE INDEX IF NOT EXISTS idx_group_members_user_id ON public.group_members(user_id);

-- 8. join_requests
CREATE TABLE IF NOT EXISTS public.join_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  requester_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN (
    'PENDING',
    'ACCEPTED',
    'DECLINED',
    'EXPIRED',
    'CANCELLED'
  )),
  requester_cart_value NUMERIC(10, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_join_requests_one_pending
  ON public.join_requests(group_id, requester_id) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_join_requests_group_id ON public.join_requests(group_id);
CREATE INDEX IF NOT EXISTS idx_join_requests_requester_id ON public.join_requests(requester_id);

-- 9. payments
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  product_subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
  shared_charge_share NUMERIC(10, 2) NOT NULL DEFAULT 0,
  cancellation_fee_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  payment_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN (
    'PENDING',
    'PAID',
    'FAILED',
    'EXPIRED',
    'REFUNDED'
  )),
  payment_reference TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ,
  UNIQUE (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_payments_group_id ON public.payments(group_id);
CREATE INDEX IF NOT EXISTS idx_payments_user_id ON public.payments(user_id);

-- 10. shared_charges
CREATE TABLE IF NOT EXISTS public.shared_charges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  charge_type TEXT NOT NULL CHECK (charge_type IN ('DELIVERY_FEE', 'HANDLING_CHARGE', 'SURGE_CHARGE')),
  total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
  description TEXT NOT NULL,
  UNIQUE (group_id, charge_type)
);
CREATE INDEX IF NOT EXISTS idx_shared_charges_group_id ON public.shared_charges(group_id);

-- 11. cancellation_fees
CREATE TABLE IF NOT EXISTS public.cancellation_fees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'WAIVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ,
  payment_reference TEXT,
  UNIQUE (user_id, group_id)
);
CREATE INDEX IF NOT EXISTS idx_cancellation_fees_user_status ON public.cancellation_fees(user_id, status);

-- 12. messages
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_messages_group_created ON public.messages(group_id, created_at);

-- 13. orders
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE,
  delivery_type TEXT NOT NULL DEFAULT 'GROUP' CHECK (delivery_type IN ('INDIVIDUAL', 'GROUP')),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  address_id UUID NOT NULL REFERENCES public.addresses(id) ON DELETE RESTRICT,
  product_subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
  shared_charge_share NUMERIC(10, 2) NOT NULL DEFAULT 0,
  cancellation_fee_paid NUMERIC(10, 2) NOT NULL DEFAULT 0,
  individual_total NUMERIC(10, 2) NOT NULL CHECK (individual_total >= 0),
  payment_reference TEXT,
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN (
    'CONFIRMED',
    'PACKING',
    'PACKED',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'CANCELLED'
  )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_group_id ON public.orders(group_id);

-- 13b. order_items (snapshot of purchased products per order)
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0)
);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);

-- 14. packages
CREATE TABLE IF NOT EXISTS public.packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  packing_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (packing_status IN ('PENDING', 'PACKING', 'PACKED')),
  delivery_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (delivery_status IN ('PENDING', 'OUT_FOR_DELIVERY', 'DELIVERED')),
  packed_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ
);

-- 15. delivery_otps
CREATE TABLE IF NOT EXISTS public.delivery_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  otp_hash TEXT NOT NULL,
  otp_preview_encrypted TEXT,
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL
);

-- 16. notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON public.notifications(user_id, is_read, created_at DESC);

-- Haversine distance helper in metres
CREATE OR REPLACE FUNCTION public.haversine_distance_metres(
  lat1 DOUBLE PRECISION,
  lon1 DOUBLE PRECISION,
  lat2 DOUBLE PRECISION,
  lon2 DOUBLE PRECISION
) RETURNS DOUBLE PRECISION
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT 6371000.0 * 2.0 * ASIN(
    SQRT(
      POWER(SIN(RADIANS(lat2 - lat1) / 2.0), 2) +
      COS(RADIANS(lat1)) * COS(RADIANS(lat2)) *
      POWER(SIN(RADIANS(lon2 - lon1) / 2.0), 2)
    )
  );
$$;

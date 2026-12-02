-- CoCart (Instamart Group Delivery System) - Row Level Security Policies

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.join_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cancellation_fees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Helper: check if current user is an active member of a group
CREATE OR REPLACE FUNCTION public.is_approved_group_member(target_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members gm
    WHERE gm.group_id = target_group_id
      AND gm.user_id = auth.uid()
      AND gm.membership_status = 'ACTIVE'
  );
$$;

-- Helper: get current user's role
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT role FROM public.users WHERE id = auth.uid();
$$;

-- Users: read own profile; update own profile (excluding role escalation via backend)
CREATE POLICY users_select_own ON public.users
  FOR SELECT USING (id = auth.uid() OR public.current_user_role() IN ('admin', 'delivery_partner'));
CREATE POLICY users_update_own ON public.users
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- Addresses: strictly own addresses (delivery partner/admin read via backend service role)
CREATE POLICY addresses_own_all ON public.addresses
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Products: publicly readable by anyone
CREATE POLICY products_public_read ON public.products
  FOR SELECT USING (TRUE);

-- Carts & Cart Items: strictly private to owner
CREATE POLICY carts_own_all ON public.carts
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY cart_items_own_all ON public.cart_items
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.user_id = auth.uid())
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.user_id = auth.uid())
  );

-- Groups: open groups discoverable, or groups user belongs to
CREATE POLICY groups_read ON public.groups
  FOR SELECT USING (
    status = 'OPEN'
    OR creator_id = auth.uid()
    OR public.is_approved_group_member(id)
    OR public.current_user_role() IN ('admin', 'delivery_partner')
  );

-- Group members: only approved members of that group (or admin/delivery) can view
CREATE POLICY group_members_read ON public.group_members
  FOR SELECT USING (
    user_id = auth.uid()
    OR public.is_approved_group_member(group_id)
    OR public.current_user_role() IN ('admin', 'delivery_partner')
  );

-- Join requests: visible to requester or group creator
CREATE POLICY join_requests_read ON public.join_requests
  FOR SELECT USING (
    requester_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.groups g WHERE g.id = group_id AND g.creator_id = auth.uid())
  );

-- Payments: strictly own payments
CREATE POLICY payments_select_own ON public.payments
  FOR SELECT USING (user_id = auth.uid());

-- Shared charges: readable by approved group members
CREATE POLICY shared_charges_read ON public.shared_charges
  FOR SELECT USING (public.is_approved_group_member(group_id));

-- Cancellation fees: strictly own fees
CREATE POLICY cancellation_fees_select_own ON public.cancellation_fees
  FOR SELECT USING (user_id = auth.uid());

-- Messages: only approved group members can read or insert
CREATE POLICY messages_select_members ON public.messages
  FOR SELECT USING (public.is_approved_group_member(group_id));

CREATE POLICY messages_insert_members ON public.messages
  FOR INSERT WITH CHECK (
    sender_id = auth.uid()
    AND public.is_approved_group_member(group_id)
  );

-- Orders & Order Items: strictly own orders (or admin/delivery)
CREATE POLICY orders_select_own ON public.orders
  FOR SELECT USING (
    user_id = auth.uid()
    OR public.current_user_role() IN ('admin', 'delivery_partner')
  );

CREATE POLICY order_items_select_own ON public.order_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.user_id = auth.uid() OR public.current_user_role() IN ('admin', 'delivery_partner'))
    )
  );

-- Packages: owner sees their own package token; admin/delivery see assigned
CREATE POLICY packages_select_authorized ON public.packages
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.user_id = auth.uid() OR public.current_user_role() IN ('admin', 'delivery_partner'))
    )
  );

-- Delivery OTPs: NEVER directly readable via client RLS (handled solely via backend service role)
CREATE POLICY delivery_otps_deny_all ON public.delivery_otps
  FOR ALL USING (FALSE);

-- Notifications: strictly own notifications
CREATE POLICY notifications_own_all ON public.notifications
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

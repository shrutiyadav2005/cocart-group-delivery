-- Migration 004: Enable Individual Delivery orders alongside Group Delivery orders
ALTER TABLE public.orders
  ALTER COLUMN group_id DROP NOT NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_type TEXT NOT NULL DEFAULT 'GROUP'
    CHECK (delivery_type IN ('INDIVIDUAL', 'GROUP'));

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_reference TEXT;

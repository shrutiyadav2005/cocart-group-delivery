export type UserRole = 'student' | 'admin' | 'delivery_partner';

export type GroupStatus =
  | 'OPEN'
  | 'EXPIRED'
  | 'PAYMENT_PENDING'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'CANCELLED';

export type MembershipStatus =
  | 'ACTIVE'
  | 'LEFT'
  | 'CANCELLED_BY_USER'
  | 'PAYMENT_FAILED'
  | 'EXPIRED';

export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED';

export type CancellationMemberStatus = 'NONE' | 'LEFT_FREE' | 'FEE_PENDING' | 'FEE_PAID';

export type JoinRequestStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'CANCELLED';

export type CancellationFeeStatus = 'PENDING' | 'PAID' | 'WAIVED';

export type ChargeType = 'DELIVERY_FEE' | 'HANDLING_CHARGE' | 'SURGE_CHARGE';

export type OrderStatus =
  | 'CONFIRMED'
  | 'PACKING'
  | 'PACKED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type PackingStatus = 'PENDING' | 'PACKING' | 'PACKED';
export type DeliveryStatus = 'PENDING' | 'OUT_FOR_DELIVERY' | 'DELIVERED';

export interface UserRecord {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  password_hash?: string | null;
  created_at: string;
}

export interface AddressRecord {
  id: string;
  user_id: string;
  address_line: string;
  latitude: number;
  longitude: number;
  is_default: boolean;
  created_at: string;
}

export interface ProductRecord {
  id: string;
  name: string;
  description: string;
  category: string;
  price: number;
  image_url: string;
  unit: string;
  available: boolean;
  created_at: string;
}

export interface CartRecord {
  id: string;
  user_id: string;
  status: 'ACTIVE' | 'CONVERTED' | 'ABANDONED';
  updated_at: string;
}

export interface CartItemRecord {
  id: string;
  cart_id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
}

export interface CartItemWithProduct extends CartItemRecord {
  product_name: string;
  product_image_url: string;
  product_unit: string;
  product_category: string;
  line_total: number;
}

export interface GroupRecord {
  id: string;
  creator_id: string;
  title: string | null;
  status: GroupStatus;
  selected_duration_minutes: 10 | 20 | 30;
  created_at: string;
  expires_at: string;
  payment_deadline: string | null;
  search_radius: number;
  latitude: number;
  longitude: number;
  creator_address_line: string | null;
}

export interface GroupMemberRecord {
  id: string;
  group_id: string;
  user_id: string;
  membership_status: MembershipStatus;
  joined_at: string;
  individual_cart_value: number;
  payment_status: PaymentStatus;
  cancellation_status: CancellationMemberStatus;
}

export interface JoinRequestRecord {
  id: string;
  group_id: string;
  requester_id: string;
  status: JoinRequestStatus;
  requester_cart_value: number;
  created_at: string;
  updated_at: string;
}

export interface PaymentRecord {
  id: string;
  group_id: string;
  user_id: string;
  product_subtotal: number;
  shared_charge_share: number;
  cancellation_fee_amount: number;
  amount: number;
  payment_status: PaymentStatus;
  payment_reference: string | null;
  idempotency_key: string | null;
  created_at: string;
  paid_at: string | null;
}

export interface SharedChargeRecord {
  id: string;
  group_id: string;
  charge_type: ChargeType;
  total_amount: number;
  description: string;
}

export interface CancellationFeeRecord {
  id: string;
  user_id: string;
  group_id: string;
  amount: number;
  status: CancellationFeeStatus;
  created_at: string;
  paid_at: string | null;
  payment_reference: string | null;
}

export interface MessageRecord {
  id: string;
  group_id: string;
  sender_id: string;
  message: string;
  created_at: string;
}

export interface OrderRecord {
  id: string;
  group_id: string | null;
  delivery_type: 'INDIVIDUAL' | 'GROUP';
  user_id: string;
  address_id: string;
  product_subtotal: number;
  shared_charge_share: number;
  cancellation_fee_paid: number;
  individual_total: number;
  payment_reference?: string | null;
  status: OrderStatus;
  created_at: string;
}

export interface OrderItemRecord {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
}

export interface PackageRecord {
  id: string;
  order_id: string;
  token: string;
  packing_status: PackingStatus;
  delivery_status: DeliveryStatus;
  packed_at: string | null;
  delivered_at: string | null;
}

export interface DeliveryOtpRecord {
  id: string;
  order_id: string;
  otp_hash: string;
  otp_preview_encrypted: string | null;
  verified_at: string | null;
  expires_at: string;
}

export interface NotificationRecord {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
}

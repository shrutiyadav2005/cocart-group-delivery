export type UserRole = 'student' | 'admin' | 'delivery_partner';

export interface User {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  created_at: string;
}

export interface Address {
  id: string;
  user_id: string;
  address_line: string;
  latitude: number;
  longitude: number;
  is_default: boolean;
  created_at: string;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  category: string;
  price: number;
  image_url: string;
  unit: string;
  available: boolean;
}

export interface CartItem {
  id: string;
  cart_id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
  product_name: string;
  product_image_url: string;
  product_unit: string;
  product_category: string;
  line_total: number;
}

export interface CartResponse {
  cart: { id: string; user_id: string; status: string; updated_at: string };
  items: CartItem[];
  item_count: number;
  subtotal: number;
  applicable_charges: {
    delivery_fee: number;
    handling_charge: number;
    surge_charge: number;
    total_standard_charges: number;
  };
  pending_cancellation_fee_total: number;
}

export type GroupStatus =
  | 'OPEN'
  | 'EXPIRED'
  | 'PAYMENT_PENDING'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'CANCELLED';

export interface GroupMember {
  user_id: string;
  full_name: string;
  is_creator: boolean;
  membership_status: string;
  joined_at: string;
  payment_status?: string;
  individual_cart_value: number | null;
}

export interface JoinRequest {
  id: string;
  group_id: string;
  requester_id: string;
  requester_name: string;
  requester_cart_value: number;
  status: string;
  created_at: string;
}

export interface GroupDetail {
  id: string;
  title: string | null;
  creator_id: string;
  creator_name: string;
  status: GroupStatus;
  display_status: string;
  selected_duration_minutes: 10 | 20 | 30;
  created_at: string;
  expires_at: string;
  payment_deadline: string | null;
  server_time: string;
  search_radius: number;
  max_capacity: number;
  min_members: number;
  approved_members_count: number;
  available_slots: number;
  is_full: boolean;
  viewer_is_creator: boolean;
  viewer_is_approved_member: boolean;
  viewer_membership_status: string | null;
  viewer_has_pending_request: boolean;
  members: GroupMember[];
  pending_requests: JoinRequest[];
}

export interface NearbyGroupCard {
  id: string;
  title: string | null;
  creator_id: string;
  creator_name: string;
  status: GroupStatus;
  selected_duration_minutes: number;
  created_at: string;
  expires_at: string;
  server_time: string;
  approved_members_count: number;
  max_capacity: number;
  available_slots: number;
  distance_metres: number;
  viewer_is_member: boolean;
  viewer_has_pending_request: boolean;
  member_cart_values?: Array<{
    user_id: string;
    full_name: string;
    individual_cart_value: number;
  }>;
}

export interface PaymentSummary {
  group_id: string;
  group_status: GroupStatus;
  payment_deadline: string | null;
  server_time: string;
  member_name: string;
  membership_status: string;
  individual_product_subtotal: number;
  applicable_charges: {
    delivery_fee: number;
    handling_charge: number;
    surge_charge: number;
    total_shared_charges: number;
  };
  shared_charge_share: number;
  cancellation_liability: number;
  pending_cancellation_fees: Array<{
    id: string;
    group_id: string;
    amount: number;
    status: string;
    created_at: string;
  }>;
  final_payable_amount: number;
  payment: {
    id: string;
    payment_status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED';
    payment_reference: string | null;
    paid_at: string | null;
    is_simulated: boolean;
  } | null;
  members_payment_progress: Array<{
    user_id: string;
    full_name: string;
    membership_status: string;
    payment_status: string;
  }>;
}

export interface ChatMessage {
  id: string;
  group_id: string;
  sender_id: string;
  sender_name: string;
  message: string;
  created_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
}

export interface OrderDetail {
  id: string;
  group_id: string | null;
  delivery_type?: 'INDIVIDUAL' | 'GROUP';
  user_id: string;
  address_id: string;
  address_line: string;
  latitude?: number;
  longitude?: number;
  group_title: string | null;
  group_status: GroupStatus | null;
  product_subtotal: number;
  shared_charge_share: number;
  cancellation_fee_paid: number;
  individual_total: number;
  payment_reference?: string | null;
  status: string;
  created_at: string;
  package_token: string | null;
  packing_status: string | null;
  delivery_status: string | null;
  packed_at?: string | null;
  delivered_at?: string | null;
  delivery_otp: string | null;
  otp_verified_at: string | null;
  items: OrderItem[];
}

export interface CancellationFee {
  id: string;
  user_id: string;
  group_id: string;
  group_title: string | null;
  amount: number;
  status: 'PENDING' | 'PAID' | 'WAIVED';
  created_at: string;
  paid_at: string | null;
  payment_reference: string | null;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
}

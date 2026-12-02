import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  MapPin,
  ShieldCheck,
  Truck,
  Users,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { formatCurrency } from '../lib/format';
import { GroupDetail, OrderDetail } from '../types';

type DeliveryOption = 'INDIVIDUAL' | 'GROUP';

export const CheckoutPage: React.FC = () => {
  const { addresses, pendingCancellationFeeTotal, refreshMe } = useAuth();
  const { cartData, items, subtotal, refreshCart } = useCart();
  const { pushToast, refreshNotifications } = useSocket();
  const navigate = useNavigate();

  const [activeGroup, setActiveGroup] = useState<GroupDetail | null>(null);
  const [selectedOption, setSelectedOption] = useState<DeliveryOption>('GROUP');
  const [payingIndividual, setPayingIndividual] = useState<'SUCCESS' | 'FAILED' | null>(null);

  useEffect(() => {
    api
      .get<{ group: GroupDetail | null }>('/groups/my-active')
      .then((res) => setActiveGroup(res.data.group))
      .catch(() => setActiveGroup(null));
  }, []);

  const defaultAddress = addresses.find((a) => a.is_default) ?? addresses[0];
  const charges = cartData?.applicable_charges ?? {
    delivery_fee: 40,
    handling_charge: 20,
    surge_charge: 30,
    total_standard_charges: 90,
  };

  const individualTotalPayable =
    subtotal + charges.total_standard_charges + pendingCancellationFeeTotal;

  const handleIndividualPayment = async (outcome: 'SUCCESS' | 'FAILED') => {
    setPayingIndividual(outcome);
    try {
      const res = await api.post<{
        payment_status: 'PAID' | 'FAILED';
        payment_reference: string | null;
        order: OrderDetail | null;
      }>('/orders/individual', { simulate_outcome: outcome });

      await Promise.all([refreshCart(), refreshMe(), refreshNotifications()]);

      if (res.data.payment_status === 'PAID' && res.data.order) {
        pushToast({
          title: 'Individual Order Confirmed!',
          message: `Token ${res.data.order.package_token ?? ''} • Ref ${res.data.payment_reference ?? ''}`,
          variant: 'success',
        });
        navigate(`/tracking/${res.data.order.id}`);
      } else {
        pushToast({
          title: 'Simulated Payment Failed',
          message: 'Your cart items and any pending cancellation fees remain unchanged.',
          variant: 'error',
        });
      }
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setPayingIndividual(null);
    }
  };

  if (items.length === 0) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-xl font-bold text-slate-900">Your cart is empty</h1>
        <p className="text-sm text-slate-500">Add items before proceeding to checkout.</p>
        <Link
          to="/"
          className="inline-flex items-center gap-2 bg-brand-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold"
        >
          Shop Groceries
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Checkout</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Review your order summary and choose Individual Delivery or Group Delivery
        </p>
      </div>

      {pendingCancellationFeeTotal > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs text-red-900">
            <p className="font-bold">
              Pending Cancellation Fee Liability: {formatCurrency(pendingCancellationFeeTotal)}
            </p>
            <p className="mt-0.5 text-red-700">
              This pending fee from leaving a previous group after its joining deadline will be
              automatically included in your final payable amount on your next order.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Delivery Address + Order Summary + Selectable Delivery Options */}
        <div className="lg:col-span-2 space-y-5">
          {/* Delivery Address */}
          <div className="bg-white rounded-2xl border border-instamart-100 p-5 shadow-card flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-instamart-50 text-instamart-700 flex items-center justify-center shrink-0">
                <MapPin className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Your Individual Delivery Address
                </p>
                <p className="text-sm font-bold text-slate-900 mt-0.5">
                  {defaultAddress?.address_line ?? 'No address saved'}
                </p>
                {defaultAddress && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    GPS: {defaultAddress.latitude.toFixed(5)}, {defaultAddress.longitude.toFixed(5)}
                  </p>
                )}
              </div>
            </div>
            <Link to="/profile" className="text-xs font-bold text-instamart-700 hover:text-brand-600">
              Edit
            </Link>
          </div>

          {/* Existing Order Summary */}
          <div className="bg-white rounded-2xl border border-instamart-100 p-5 shadow-card space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              Order Summary ({items.length} {items.length === 1 ? 'product' : 'products'})
            </h2>
            <div className="divide-y divide-slate-100">
              {items.map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-semibold text-slate-800">{item.product_name}</span>
                    <span className="text-xs text-slate-500 ml-2">× {item.quantity}</span>
                  </div>
                  <span className="font-bold text-slate-900">
                    {formatCurrency(item.line_total)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Selectable Delivery Mode Cards */}
          <div className="space-y-4">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-500">
              Choose Delivery Option
            </h2>

            {/* Option A: Individual Delivery */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setSelectedOption('INDIVIDUAL')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setSelectedOption('INDIVIDUAL');
              }}
              className={`rounded-3xl p-6 transition cursor-pointer space-y-4 ${
                selectedOption === 'INDIVIDUAL'
                  ? 'bg-gradient-to-br from-instamart-50 via-white to-sky-50/40 border-2 border-instamart-600 shadow-card'
                  : 'bg-white border border-slate-200 hover:border-instamart-300 shadow-xs'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                      selectedOption === 'INDIVIDUAL'
                        ? 'bg-instamart-700 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Truck className="w-6 h-6" />
                  </div>
                  <div>
                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-instamart-100 text-instamart-800 text-[10px] font-extrabold uppercase tracking-wider">
                      Option A • Direct Order
                    </span>
                    <h3 className="text-lg font-extrabold text-slate-900 mt-1">
                      Individual Delivery – Pay Full Charges ({formatCurrency(charges.total_standard_charges)})
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      Place your order immediately without creating or joining a group. Full
                      delivery, handling, and surge charges apply.
                    </p>
                  </div>
                </div>
                <CheckCircle2
                  className={`w-6 h-6 shrink-0 ${
                    selectedOption === 'INDIVIDUAL' ? 'text-instamart-700' : 'text-slate-300'
                  }`}
                />
              </div>

              {selectedOption === 'INDIVIDUAL' && (
                <div
                  className="pt-2 space-y-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => void handleIndividualPayment('SUCCESS')}
                      disabled={payingIndividual !== null}
                      className="flex items-center justify-center gap-2 bg-fresh-500 hover:bg-fresh-600 text-white font-bold py-3.5 px-4 rounded-2xl shadow-sm transition disabled:opacity-60"
                    >
                      <CreditCard className="w-4 h-4" />
                      {payingIndividual === 'SUCCESS'
                        ? 'Processing Payment...'
                        : `Pay & Place Order (${formatCurrency(individualTotalPayable)})`}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleIndividualPayment('FAILED')}
                      disabled={payingIndividual !== null}
                      className="flex items-center justify-center gap-2 bg-white border border-red-200 hover:bg-red-50 text-red-600 font-bold py-3.5 px-4 rounded-2xl transition disabled:opacity-60"
                    >
                      <XCircle className="w-4 h-4" />
                      {payingIndividual === 'FAILED'
                        ? 'Simulating Failure...'
                        : 'Simulate Payment Failure'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Option B: Group Delivery */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setSelectedOption('GROUP')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setSelectedOption('GROUP');
              }}
              className={`rounded-3xl p-6 transition cursor-pointer space-y-4 ${
                selectedOption === 'GROUP'
                  ? 'bg-gradient-to-br from-instamart-50 via-white to-brand-50/40 border-2 border-instamart-600 shadow-card'
                  : 'bg-white border border-slate-200 hover:border-instamart-300 shadow-xs'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                      selectedOption === 'GROUP'
                        ? 'bg-instamart-700 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Users className="w-6 h-6" />
                  </div>
                  <div>
                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-brand-500 text-white text-[10px] font-extrabold uppercase tracking-wider">
                      Option B • Recommended • Save up to 67% on fees
                    </span>
                    <h3 className="text-lg font-extrabold text-slate-900 mt-1">
                      Group Delivery – Share Charges (2–3 Nearby Students)
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      Join or create a group within 100m–500m, split the{' '}
                      {formatCurrency(charges.total_standard_charges)} delivery & handling charges
                      equally, pay individually, and receive your own sealed package via OTP.
                    </p>
                  </div>
                </div>
                <CheckCircle2
                  className={`w-6 h-6 shrink-0 ${
                    selectedOption === 'GROUP' ? 'text-brand-600' : 'text-slate-300'
                  }`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="bg-white/90 rounded-xl p-3 border border-brand-200/70">
                  <p className="font-bold text-slate-900">Separate Packages</p>
                  <p className="text-slate-500 mt-0.5">Unique token & private OTP per student</p>
                </div>
                <div className="bg-white/90 rounded-xl p-3 border border-brand-200/70">
                  <p className="font-bold text-slate-900">Private Cart Items</p>
                  <p className="text-slate-500 mt-0.5">Others never see your item list</p>
                </div>
                <div className="bg-white/90 rounded-xl p-3 border border-brand-200/70">
                  <p className="font-bold text-slate-900">2 Members Split</p>
                  <p className="text-slate-500 mt-0.5">
                    ~{formatCurrency(charges.total_standard_charges / 2)} / 3 Members:{' '}
                    ~{formatCurrency(charges.total_standard_charges / 3)}
                  </p>
                </div>
              </div>

              {selectedOption === 'GROUP' && (
                <div onClick={(e) => e.stopPropagation()}>
                  {activeGroup ? (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          activeGroup.status === 'PAYMENT_PENDING'
                            ? `/groups/${activeGroup.id}/payment`
                            : `/groups/${activeGroup.id}`
                        )
                      }
                      className="w-full flex items-center justify-center gap-2 bg-fresh-600 hover:bg-fresh-700 text-white font-bold py-3.5 rounded-2xl shadow-sm transition"
                    >
                      Continue to Your Active Group ({activeGroup.approved_members_count}/3)
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => navigate('/groups/discover')}
                      className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white font-bold py-3.5 rounded-2xl shadow-sm transition"
                    >
                      Select Group Delivery & Find / Create Group
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Dynamic Price & Charges Breakdown */}
        <div className="bg-white rounded-3xl border border-instamart-100 p-6 shadow-card h-fit space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Charge Breakdown</h2>
            <span className="px-2.5 py-0.5 rounded-full bg-instamart-50 text-instamart-700 text-[10px] font-extrabold uppercase">
              {selectedOption === 'INDIVIDUAL' ? 'Individual' : 'Group Split'}
            </span>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Individual Product Subtotal</span>
              <span className="font-bold text-slate-900">{formatCurrency(subtotal)}</span>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {selectedOption === 'INDIVIDUAL'
                  ? 'Full Individual Delivery Charges (Simulated)'
                  : 'Applicable Group-Shared Charges (Simulated)'}
              </p>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Delivery Fee</span>
                <span>{formatCurrency(charges.delivery_fee)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Handling Charge</span>
                <span>{formatCurrency(charges.handling_charge)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Surge Charge</span>
                <span>{formatCurrency(charges.surge_charge)}</span>
              </div>
              <div className="flex justify-between text-xs font-bold text-slate-800 pt-1">
                <span>
                  {selectedOption === 'INDIVIDUAL'
                    ? 'Total Individual Delivery Charges'
                    : 'Total Shared Pool'}
                </span>
                <span>{formatCurrency(charges.total_standard_charges)}</span>
              </div>
            </div>

            {selectedOption === 'GROUP' ? (
              <div className="p-3 rounded-xl bg-fresh-50 border border-fresh-500/20 text-xs text-fresh-700 space-y-1">
                <p className="font-bold">Estimated Your Share with Group Delivery:</p>
                <p>• 2 members: {formatCurrency(charges.total_standard_charges / 2)} each</p>
                <p>• 3 members: {formatCurrency(charges.total_standard_charges / 3)} each</p>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-instamart-50 border border-instamart-200 text-xs text-instamart-800">
                <p className="font-bold">Direct Individual Delivery Selected</p>
                <p className="mt-0.5 text-instamart-700">
                  Your order starts immediately after simulated payment—no waiting for group
                  members.
                </p>
              </div>
            )}

            {pendingCancellationFeeTotal > 0 && (
              <div className="flex justify-between text-xs font-bold text-red-700 pt-1">
                <span>Pending Cancellation Fee</span>
                <span>+{formatCurrency(pendingCancellationFeeTotal)}</span>
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 flex justify-between items-baseline">
              <span className="text-sm font-extrabold text-slate-900">
                {selectedOption === 'INDIVIDUAL' ? 'Total Payable' : 'Est. Total (2–3 Members)'}
              </span>
              <span className="text-xl font-extrabold text-brand-600">
                {selectedOption === 'INDIVIDUAL'
                  ? formatCurrency(individualTotalPayable)
                  : `${formatCurrency(
                      subtotal + charges.total_standard_charges / 3 + pendingCancellationFeeTotal
                    )} – ${formatCurrency(
                      subtotal + charges.total_standard_charges / 2 + pendingCancellationFeeTotal
                    )}`}
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2 text-[11px] text-slate-500 pt-2 border-t border-slate-100">
            <ShieldCheck className="w-4 h-4 text-fresh-600 shrink-0" />
            <span>
              Prototype simulation notice: All prices, delivery charges, and payments are simulated
              for this academic project.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

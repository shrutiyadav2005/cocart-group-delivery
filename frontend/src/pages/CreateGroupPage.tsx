import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Clock, LocateFixed, ShieldAlert, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { requestBrowserLocation } from '../lib/geo';
import { GroupDetail } from '../types';

const DURATION_OPTIONS: Array<{ value: 10 | 20 | 30; label: string; hint: string }> = [
  { value: 10, label: '10 Minutes', hint: 'Quick sprint for immediate orders' },
  { value: 20, label: '20 Minutes', hint: 'Balanced window for hostel floors' },
  { value: 30, label: '30 Minutes', hint: 'Maximum window to fill all 3 slots' },
];

export const CreateGroupPage: React.FC = () => {
  const { addresses } = useAuth();
  const { pushToast } = useSocket();
  const navigate = useNavigate();

  const defaultAddr = addresses.find((a) => a.is_default) ?? addresses[0];

  const [title, setTitle] = useState('');
  const [addressLine, setAddressLine] = useState(defaultAddr?.address_line ?? '');
  const [latitude, setLatitude] = useState(defaultAddr?.latitude ?? 28.686273);
  const [longitude, setLongitude] = useState(defaultAddr?.longitude ?? 77.221783);
  const [searchRadius, setSearchRadius] = useState(100);
  const [duration, setDuration] = useState<10 | 20 | 30>(20);
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLocate = async () => {
    setLocating(true);
    try {
      const coords = await requestBrowserLocation();
      setLatitude(coords.latitude);
      setLongitude(coords.longitude);
      pushToast({ title: 'GPS coordinates updated', variant: 'success' });
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setLocating(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptedPolicy) {
      setError('Please acknowledge the group timer and cancellation policy before creating.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await api.post<{ group: GroupDetail }>('/groups', {
        title: title.trim() || undefined,
        address_line: addressLine.trim(),
        latitude: Number(latitude),
        longitude: Number(longitude),
        search_radius: searchRadius,
        selected_duration_minutes: duration,
      });
      pushToast({
        title: 'Group Created!',
        message: `Your ${duration}-minute joining timer has started.`,
        variant: 'success',
      });
      navigate(`/groups/${res.data.group.id}`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <Link
        to="/groups/discover"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Group Discovery
      </Link>

      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Create Your Own Group</h1>
          <p className="text-xs text-slate-500 mt-1">
            You will be Member #1 (max 3 members total). The joining timer cannot be changed once
            started.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Group Title (Optional)
            </label>
            <input
              type="text"
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Hostel Block A Late-Night Snacks"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
            />
          </div>

          {/* Joining Timer Selection */}
          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Clock className="w-4 h-4 text-brand-600" />
              Select Fixed Joining Timer (Max 30 minutes)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {DURATION_OPTIONS.map((opt) => {
                const selected = duration === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setDuration(opt.value)}
                    className={`p-3.5 rounded-2xl border-2 text-left transition ${
                      selected
                        ? 'border-brand-600 bg-brand-50/70'
                        : 'border-slate-200 hover:border-brand-200 bg-white'
                    }`}
                  >
                    <p className="text-sm font-extrabold text-slate-900">{opt.label}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{opt.hint}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Address & Location */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">Creator Delivery Location</span>
              <button
                type="button"
                onClick={() => void handleLocate()}
                disabled={locating}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 bg-white border border-brand-200 px-2.5 py-1.5 rounded-lg"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                {locating ? 'Locating...' : 'Refresh GPS'}
              </button>
            </div>
            <input
              type="text"
              required
              value={addressLine}
              onChange={(e) => setAddressLine(e.target.value)}
              placeholder="Your hostel/PG delivery address"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Latitude</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={latitude}
                  onChange={(e) => setLatitude(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Longitude</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={longitude}
                  onChange={(e) => setLongitude(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Default Discovery Radius: {searchRadius}m
              </label>
              <select
                value={searchRadius}
                onChange={(e) => setSearchRadius(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
              >
                {[100, 200, 300, 400, 500].map((r) => (
                  <option key={r} value={r}>
                    {r} metres
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Cancellation Policy Disclosure */}
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5 text-xs text-amber-900">
            <div className="flex items-center gap-2 font-bold">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
              Group Timer & Cancellation Policy
            </div>
            <ul className="list-disc pl-4 space-y-1 text-amber-800">
              <li>
                The {duration}-minute timer runs continuously until expiry, even if 3 members join.
              </li>
              <li>
                Minimum <strong>2 members</strong> are required when the timer expires; otherwise
                the group expires automatically with no charge.
              </li>
              <li>
                Leaving <strong>before</strong> the joining timer expires is free. Leaving{' '}
                <strong>after</strong> the timer expires records your share of shared charges as a
                pending cancellation fee added to your next order.
              </li>
            </ul>
            <label className="flex items-center gap-2 pt-1 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={acceptedPolicy}
                onChange={(e) => setAcceptedPolicy(e.target.checked)}
                className="rounded border-amber-400 text-brand-600 focus:ring-brand-500"
              />
              I understand and accept the group delivery policy
            </label>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white font-bold py-3.5 rounded-2xl shadow-sm transition disabled:opacity-60"
          >
            <Users className="w-4 h-4" />
            {busy ? 'Creating Group...' : `Create Group & Start ${duration}m Timer`}
          </button>
        </form>
      </div>
    </div>
  );
};

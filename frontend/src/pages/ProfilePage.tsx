import React, { useState } from 'react';
import { LocateFixed, Save } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { CAMPUS_PRESET_LOCATIONS, requestBrowserLocation } from '../lib/geo';

export const ProfilePage: React.FC = () => {
  const { user, addresses, refreshMe } = useAuth();
  const { pushToast } = useSocket();
  const defaultAddr = addresses.find((a) => a.is_default) ?? addresses[0];

  const [fullName, setFullName] = useState(user?.full_name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [addressLine, setAddressLine] = useState(defaultAddr?.address_line ?? '');
  const [latitude, setLatitude] = useState(defaultAddr?.latitude ?? 28.686273);
  const [longitude, setLongitude] = useState(defaultAddr?.longitude ?? 77.221783);
  const [saving, setSaving] = useState(false);

  const handleLocate = async () => {
    try {
      const coords = await requestBrowserLocation();
      setLatitude(coords.latitude);
      setLongitude(coords.longitude);
      pushToast({ title: 'GPS location updated', variant: 'success' });
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.patch('/auth/profile', {
        full_name: fullName,
        phone,
        address_line: addressLine || undefined,
        latitude: Number(latitude),
        longitude: Number(longitude),
      });
      await refreshMe();
      pushToast({ title: 'Profile & delivery address updated!', variant: 'success' });
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-brand-600">
            Account & Delivery Address
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 mt-0.5">{user?.full_name}</h1>
          <p className="text-xs text-slate-500">
            {user?.email} • Role: <span className="font-semibold">{user?.role}</span>
          </p>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Default Delivery Address
            </label>
            <input
              type="text"
              required
              value={addressLine}
              onChange={(e) => setAddressLine(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">GPS Coordinates</span>
              <button
                type="button"
                onClick={() => void handleLocate()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 bg-white border border-brand-200 px-2.5 py-1 rounded-lg"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                Use Current Location
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                step="any"
                value={latitude}
                onChange={(e) => setLatitude(Number(e.target.value))}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              />
              <input
                type="number"
                step="any"
                value={longitude}
                onChange={(e) => setLongitude(Number(e.target.value))}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CAMPUS_PRESET_LOCATIONS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setLatitude(p.latitude);
                    setLongitude(p.longitude);
                  }}
                  className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-slate-700"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm px-6 py-3 rounded-2xl shadow-sm"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </form>
      </div>
    </div>
  );
};

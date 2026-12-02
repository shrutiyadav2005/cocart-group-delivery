import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LocateFixed, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { extractErrorMessage } from '../lib/api';
import { CAMPUS_PRESET_LOCATIONS, requestBrowserLocation } from '../lib/geo';

export const RegisterPage: React.FC = () => {
  const { register } = useAuth();
  const { pushToast } = useSocket();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [latitude, setLatitude] = useState(28.686273);
  const [longitude, setLongitude] = useState(77.221783);
  const [locating, setLocating] = useState(false);
  const [locHint, setLocHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleUseLocation = async () => {
    setLocating(true);
    setLocHint(null);
    try {
      const coords = await requestBrowserLocation();
      setLatitude(coords.latitude);
      setLongitude(coords.longitude);
      setLocHint('Current GPS coordinates detected.');
    } catch (err) {
      setLocHint(extractErrorMessage(err));
    } finally {
      setLocating(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await register({
        full_name: fullName,
        email,
        password,
        phone,
        address_line: addressLine,
        latitude: Number(latitude),
        longitude: Number(longitude),
      });
      pushToast({ title: 'Account created!', message: 'Welcome to CoCart.', variant: 'success' });
      navigate('/');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8">
        <h1 className="text-xl font-extrabold text-slate-900">Create your Student Account</h1>
        <p className="text-xs text-slate-500 mt-1">
          Order groceries with nearby students and split delivery charges.
        </p>

        {error && (
          <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Anushka Sharma"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Phone Number
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@campus.edu"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Delivery Address (Hostel / PG / Flat)
            </label>
            <input
              type="text"
              required
              value={addressLine}
              onChange={(e) => setAddressLine(e.target.value)}
              placeholder="Hostel Block B, Room 214, North Campus"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
            />
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                Delivery Location Coordinates
              </span>
              <button
                type="button"
                onClick={() => void handleUseLocation()}
                disabled={locating}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-700 bg-white border border-brand-200 px-2.5 py-1.5 rounded-lg"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                {locating ? 'Detecting...' : 'Use Current Location'}
              </button>
            </div>

            {locHint && <p className="text-[11px] text-slate-600">{locHint}</p>}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Latitude
                </label>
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
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Longitude
                </label>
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
              <span className="block text-[11px] text-slate-500 mb-1">
                Or pick a campus fallback preset if location permission is unavailable:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {CAMPUS_PRESET_LOCATIONS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setLatitude(preset.latitude);
                      setLongitude(preset.longitude);
                      if (!addressLine) setAddressLine(preset.label);
                    }}
                    className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:border-brand-300 text-[11px] text-slate-700 font-medium"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 rounded-xl shadow-sm transition disabled:opacity-60"
          >
            <UserPlus className="w-4 h-4" />
            {busy ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <p className="text-center text-xs text-slate-600 mt-5">
          Already registered?{' '}
          <Link to="/login" className="font-bold text-brand-600 hover:text-brand-700">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
};

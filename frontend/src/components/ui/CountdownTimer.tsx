import React, { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { formatCountdown, formatRemainingSeconds } from '../../lib/format';

interface CountdownTimerProps {
  targetIso: string | null | undefined;
  serverTimeIso?: string | null;
  label?: string;
  urgentBelowSeconds?: number;
  onExpire?: () => void;
  size?: 'sm' | 'md' | 'lg';
}

export const CountdownTimer: React.FC<CountdownTimerProps> = ({
  targetIso,
  serverTimeIso,
  label,
  urgentBelowSeconds = 120,
  onExpire,
  size = 'md',
}) => {
  const offsetRef = useRef(0);
  const expiredCalledRef = useRef(false);

  useEffect(() => {
    if (serverTimeIso) {
      offsetRef.current = new Date(serverTimeIso).getTime() - Date.now();
    } else {
      offsetRef.current = 0;
    }
    expiredCalledRef.current = false;
  }, [targetIso, serverTimeIso]);

  const [secondsLeft, setSecondsLeft] = useState(() =>
    formatRemainingSeconds(targetIso, offsetRef.current)
  );

  useEffect(() => {
    const update = () => {
      const rem = formatRemainingSeconds(targetIso, offsetRef.current);
      setSecondsLeft(rem);
      if (rem === 0 && targetIso && !expiredCalledRef.current) {
        expiredCalledRef.current = true;
        onExpire?.();
      }
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [targetIso, onExpire]);

  const isUrgent = secondsLeft > 0 && secondsLeft <= urgentBelowSeconds;
  const isZero = secondsLeft === 0;

  const sizeClasses =
    size === 'lg'
      ? 'text-2xl px-4 py-2.5'
      : size === 'sm'
        ? 'text-xs px-2.5 py-1'
        : 'text-sm px-3 py-1.5';

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-xl font-semibold tabular-nums border ${sizeClasses} ${
        isZero
          ? 'bg-slate-100 text-slate-600 border-slate-200'
          : isUrgent
            ? 'bg-red-50 text-red-700 border-red-200 animate-pulse'
            : 'bg-instamart-50 text-instamart-700 border-instamart-200'
      }`}
    >
      <Clock className={size === 'lg' ? 'w-5 h-5' : 'w-4 h-4'} />
      {label && <span className="font-medium text-xs opacity-85">{label}</span>}
      <span>{isZero ? '00:00' : formatCountdown(secondsLeft)}</span>
    </div>
  );
};

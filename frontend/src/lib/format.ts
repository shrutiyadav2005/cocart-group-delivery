export function formatCurrency(amount: number): string {
  const num = Number(amount || 0);
  return `₹${num % 1 === 0 ? num.toFixed(0) : num.toFixed(2)}`;
}

export function formatRemainingSeconds(targetIso: string | null | undefined, clockOffsetMs = 0): number {
  if (!targetIso) return 0;
  const targetMs = new Date(targetIso).getTime();
  const adjustedNowMs = Date.now() + clockOffsetMs;
  return Math.max(0, Math.floor((targetMs - adjustedNowMs) / 1000));
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeOnly(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

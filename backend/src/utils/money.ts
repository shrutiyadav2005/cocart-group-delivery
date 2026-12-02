/**
 * Converts rupees (float) to integer paise safely.
 */
export function toPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

/**
 * Converts integer paise back to rupees rounded to 2 decimal places.
 */
export function toRupees(paise: number): number {
  return Math.round(paise) / 100;
}

/**
 * Rounds a rupee number cleanly to 2 decimal places.
 */
export function roundRupees(rupees: number): number {
  return Math.round(rupees * 100) / 100;
}

/**
 * Splits a total rupee charge deterministically among `memberIds` (already sorted
 * deterministically, e.g. by joined_at ASC, user_id ASC) using integer paise.
 * Any remainder paise (1 paise per member from index 0..remainder-1) is allocated
 * deterministically so the sum of all shares equals totalRupees exactly.
 */
export function splitSharedCharges(
  totalRupees: number,
  orderedMemberIds: string[]
): Map<string, number> {
  const result = new Map<string, number>();
  const count = orderedMemberIds.length;
  if (count === 0) return result;

  const totalPaise = toPaise(totalRupees);
  const baseSharePaise = Math.floor(totalPaise / count);
  const remainderPaise = totalPaise - baseSharePaise * count;

  orderedMemberIds.forEach((memberId, index) => {
    const extra = index < remainderPaise ? 1 : 0;
    result.set(memberId, toRupees(baseSharePaise + extra));
  });

  return result;
}

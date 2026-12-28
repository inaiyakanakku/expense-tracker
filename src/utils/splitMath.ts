export type SplitInviteStatus = 'joined' | 'invited' | 'not_invited' | 'declined';
export type SplitSettlementStatus = 'unpaid' | 'paid' | 'payer_self';
export type SplitPaymentMethod = 'upi' | 'cash' | 'card' | 'bank' | 'other';

export interface DraftSplitParticipant {
  key: string;
  displayName: string;
  phone?: string | null;
  appUid?: string | null;
  isAppUser: boolean;
  inviteStatus: SplitInviteStatus;
  isPayerSelf?: boolean;
  included: boolean;
}

export interface ResolvedSplitParticipant {
  key: string;
  displayName: string;
  phone: string | null;
  appUid: string | null;
  isAppUser: boolean;
  inviteStatus: SplitInviteStatus;
  isPayerSelf: boolean;
  shareMinor: number;
  settlementStatus: SplitSettlementStatus;
}

export interface SplitSummaryCounts {
  participantCount: number;
  paidCount: number;
  unpaidCount: number;
  appUserCount: number;
  guestCount: number;
  collectedMinor: number;
  pendingMinor: number;
  totalMinor: number;
}

/**
 * Splits `totalMinor` equally across `count` participants using exact integer minor units.
 * Distributes the remainder (`totalMinor % count`) +1 minor unit across the first `remainder` slots
 * so `shares.reduce((a, b) => a + b, 0) === totalMinor` always holds.
 *
 * Example: `calculateEqualShares(422000, 7)` => `[60286, 60286, 60286, 60286, 60286, 60285, 60285]`
 */
export function calculateEqualShares(totalMinor: number, count: number): number[] {
  if (!Number.isInteger(totalMinor) || totalMinor <= 0) {
    throw new Error('totalMinor must be a positive integer.');
  }
  if (!Number.isInteger(count) || count < 2) {
    throw new Error('At least 2 participants are required for a split.');
  }
  const base = Math.floor(totalMinor / count);
  const remainder = totalMinor % count;
  return Array.from({ length: count }, (_, idx) => (idx < remainder ? base + 1 : base));
}

/**
 * Resolves included draft participants into finalized split rows with exact minor-unit shares.
 * Excludes unchecked members without mutating the source array or saved group roster.
 */
export function resolveDraftParticipants(
  totalMinor: number,
  drafts: DraftSplitParticipant[]
): ResolvedSplitParticipant[] {
  const included = drafts.filter((d) => d.included && d.displayName.trim().length > 0);
  if (included.length < 2) {
    throw new Error('At least 2 included participants are required for a split.');
  }
  const shares = calculateEqualShares(totalMinor, included.length);
  return included.map((p, idx) => {
    const isPayerSelf = Boolean(p.isPayerSelf);
    return {
      key: p.key,
      displayName: p.displayName.trim(),
      phone: p.phone?.trim() || null,
      appUid: p.appUid ?? null,
      isAppUser: p.isAppUser || isPayerSelf,
      inviteStatus: isPayerSelf ? 'joined' : p.inviteStatus,
      isPayerSelf,
      shareMinor: shares[idx],
      settlementStatus: isPayerSelf ? 'payer_self' : 'unpaid',
    };
  });
}

/**
 * Computes summary counters across finalized split participants.
 * Excludes `payer_self` from collectible `unpaidCount` / `pendingMinor` (the payer doesn't owe themselves).
 */
export function computeSplitSummary(
  participants: {
    is_app_user: number | boolean;
    share_minor: number;
    paid_minor: number;
    settlement_status: SplitSettlementStatus | string;
  }[]
): SplitSummaryCounts {
  let paidCount = 0;
  let unpaidCount = 0;
  let appUserCount = 0;
  let guestCount = 0;
  let collectedMinor = 0;
  let pendingMinor = 0;
  let totalMinor = 0;

  for (const p of participants) {
    totalMinor += p.share_minor;
    const isAppUser = Boolean(p.is_app_user);
    if (isAppUser) appUserCount += 1;
    else guestCount += 1;

    if (p.settlement_status === 'payer_self') {
      continue;
    }

    if (p.settlement_status === 'paid') {
      paidCount += 1;
      collectedMinor += p.paid_minor > 0 ? p.paid_minor : p.share_minor;
    } else {
      unpaidCount += 1;
      const paidPart = Math.max(0, Math.min(p.share_minor, p.paid_minor || 0));
      collectedMinor += paidPart;
      pendingMinor += Math.max(0, p.share_minor - paidPart);
    }
  }

  return {
    participantCount: participants.length,
    paidCount,
    unpaidCount,
    appUserCount,
    guestCount,
    collectedMinor,
    pendingMinor,
    totalMinor,
  };
}

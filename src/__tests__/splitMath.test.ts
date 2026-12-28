import {
  calculateEqualShares,
  computeSplitSummary,
  resolveDraftParticipants,
} from '../utils/splitMath';
import { normalizePhone } from '../db/repositories/splitGroupRepo';
import { buildUpiDeepLink, buildUpiQuery, isValidUpiVpa, UPI_APP_OPTIONS } from '../utils/upiApps';

describe('splitMath pure helpers', () => {
  it('distributes remainder paise across the first totalMinor % count participants', () => {
    const shares = calculateEqualShares(422000, 7);
    expect(shares).toEqual([60286, 60286, 60286, 60286, 60286, 60285, 60285]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(422000);
  });

  it('throws on invalid amounts or fewer than 2 participants', () => {
    expect(() => calculateEqualShares(0, 3)).toThrow();
    expect(() => calculateEqualShares(1000, 1)).toThrow();
    expect(() => calculateEqualShares(100.5, 2)).toThrow();
  });

  it('excludes unchecked draft participants and marks payer_self correctly', () => {
    const resolved = resolveDraftParticipants(30000, [
      { key: 'me', displayName: 'Me', isAppUser: true, inviteStatus: 'joined', isPayerSelf: true, included: true },
      { key: 'a', displayName: 'Arun', isAppUser: true, inviteStatus: 'joined', included: true },
      { key: 'b', displayName: 'Bala', isAppUser: false, inviteStatus: 'not_invited', included: false },
    ]);
    expect(resolved).toHaveLength(2);
    expect(resolved[0].settlementStatus).toBe('payer_self');
    expect(resolved[0].shareMinor).toBe(15000);
    expect(resolved[1].settlementStatus).toBe('unpaid');
    expect(resolved[1].shareMinor).toBe(15000);
  });

  it('computes summary counts excluding payer_self from unpaid/pending', () => {
    const summary = computeSplitSummary([
      { is_app_user: 1, share_minor: 15000, paid_minor: 15000, settlement_status: 'payer_self' },
      { is_app_user: 1, share_minor: 15000, paid_minor: 15000, settlement_status: 'paid' },
      { is_app_user: 0, share_minor: 15000, paid_minor: 0, settlement_status: 'unpaid' },
    ]);
    expect(summary.participantCount).toBe(3);
    expect(summary.paidCount).toBe(1);
    expect(summary.unpaidCount).toBe(1);
    expect(summary.appUserCount).toBe(2);
    expect(summary.guestCount).toBe(1);
    expect(summary.collectedMinor).toBe(15000);
    expect(summary.pendingMinor).toBe(15000);
    expect(summary.totalMinor).toBe(45000);
  });
});

describe('phone normalization & UPI query builder', () => {
  it('normalizes Indian +91 / 0-prefixed phone numbers to 10 digits', () => {
    expect(normalizePhone('+91 98765-43210')).toBe('9876543210');
    expect(normalizePhone('919876543210')).toBe('9876543210');
    expect(normalizePhone('09876543210')).toBe('9876543210');
    expect(normalizePhone('   ')).toBeNull();
  });

  it('validates UPI VPAs and builds encoded deep links', () => {
    expect(isValidUpiVpa('sundar@okhdfcbank')).toBe(true);
    expect(isValidUpiVpa('not-a-vpa')).toBe(false);

    const query = buildUpiQuery({
      payeeVpa: 'sundar@okhdfcbank',
      payeeName: 'Sundar',
      amountMinor: 60286,
      note: 'Lunch Split',
      transactionRef: 'SPLIT-001',
    });
    expect(query).toContain('pa=sundar%40okhdfcbank');
    expect(query).toContain('am=602.86');
    expect(query).toContain('cu=INR');
    expect(query).toContain('tr=SPLIT-001');

    const gpayUrl = buildUpiDeepLink(UPI_APP_OPTIONS[0], {
      payeeVpa: 'sundar@okhdfcbank',
      payeeName: 'Sundar',
      amountMinor: 60286,
      note: 'Lunch Split',
      transactionRef: 'SPLIT-001',
    });
    expect(gpayUrl.startsWith('tez://upi/pay?')).toBe(true);
  });
});

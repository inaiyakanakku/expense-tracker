import {
  computeFuelEfficiency,
  formatFuelLiters,
  parseFuelLitersToMl,
} from '../utils/fuelMetrics';
import { parseExpenseOrWarrantyText } from '../utils/smartParser';
import { evaluateBudgetStatus } from '../services/budgetService';
import {
  generateInviteCode,
  isValidInviteCode,
  normalizeInviteCode,
} from '../services/householdService';

describe('fuel efficiency metrics', () => {
  it('computes km/L trends, best mileage, and cost per km across fuel logs', () => {
    const summary = computeFuelEfficiency([
      {
        id: 'f1',
        expense_date: '2026-12-01',
        amount_minor: 100000, // ₹1,000
        odometer_km: 10000,
        fuel_liters_ml: 10000, // 10 L
      },
      {
        id: 'f2',
        expense_date: '2026-12-08',
        amount_minor: 100000, // ₹1,000
        odometer_km: 10400, // +400 km on 10 L = 40 km/L
        fuel_liters_ml: 10000,
      },
      {
        id: 'f3',
        expense_date: '2026-12-15',
        amount_minor: 110000, // ₹1,100
        odometer_km: 10900, // +500 km on 10 L = 50 km/L
        fuel_liters_ml: 10000,
      },
    ]);

    expect(summary.fillCount).toBe(3);
    expect(summary.validIntervalCount).toBe(2);
    expect(summary.totalDistanceKm).toBe(900);
    expect(summary.averageKmPerL).toBe(45);
    expect(summary.bestKmPerL).toBe(50);
    expect(summary.latestKmPerL).toBe(50);
    expect(summary.avgCostPerKmMinor).toBe(233); // Math.round(210000 / 900)
  });

  it('parses and formats fuel quantity in integer milliliters', () => {
    expect(parseFuelLitersToMl('12.5')).toBe(12500);
    expect(parseFuelLitersToMl('-5')).toBeNull();
    expect(parseFuelLitersToMl('0')).toBeNull();
    expect(formatFuelLiters(12500)).toBe('12.5 L');
    expect(formatFuelLiters(10000)).toBe('10 L');
    expect(formatFuelLiters(null)).toBeNull();
  });
});

describe('smart SMS / bill / warranty parser', () => {
  it('extracts fuel expense details from a UPI SMS alert', () => {
    const parsed = parseExpenseOrWarrantyText(
      'Rs. 1,500.50 debited via UPI paid to HPCL Petrol on 21/12/2026. Ref 12.5L odo 14500km'
    );
    expect(parsed.amountMinor).toBe(150050);
    expect(parsed.expenseDate).toBe('2026-12-21');
    expect(parsed.paymentMethod).toBe('upi');
    expect(parsed.expenseType).toBe('fuel');
    expect(parsed.fuelLitersMl).toBe(12500);
    expect(parsed.odometerKm).toBe(14500);
    expect(parsed.confidence).toBe('high');
  });

  it('extracts warranty expiry dates from invoice text', () => {
    const parsed = parseExpenseOrWarrantyText(
      'Daikin Split AC Invoice Total: ₹42,000. Warranty valid until 15 Dec 2028.'
    );
    expect(parsed.amountMinor).toBe(4200000);
    expect(parsed.warrantyExpiresOn).toBe('2028-12-15');
  });
});

describe('household invite codes', () => {
  it('generates and validates SC-XXXXXX invite codes', () => {
    const code = generateInviteCode();
    expect(isValidInviteCode(code)).toBe(true);
    expect(normalizeInviteCode(' sc-7k4m9p ')).toBe('SC-7K4M9P');
    expect(isValidInviteCode('sc-7k4m9p')).toBe(true);
    expect(isValidInviteCode('BAD-CODE')).toBe(false);
  });
});

describe('monthly budget status', () => {
  it('classifies ok, warning (>=80%), and over (>100%) budgets accurately', () => {
    expect(evaluateBudgetStatus(50000, null)).toBeNull();
    expect(evaluateBudgetStatus(50000, 100000)?.state).toBe('ok');
    expect(evaluateBudgetStatus(85000, 100000)?.state).toBe('warning');
    const over = evaluateBudgetStatus(120000, 100000);
    expect(over?.state).toBe('over');
    expect(over?.remainingMinor).toBe(-20000);
  });
});

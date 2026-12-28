import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import HomeDashboardScreen from '../app/(tabs)/index';
import AssetsHubScreen from '../app/(tabs)/assets';
import InsightsScreen from '../app/(tabs)/insights';
import AssetDetailScreen from '../app/asset/[id]';
import {
  archiveAsset,
  getAssetDetailBundle,
  getAssetsWithOwnershipStats,
  getDueSoonSchedules,
  getMonthlySpendSummary,
  markScheduleServiced,
  snoozeScheduleByDays,
} from '../db/repositories/assetRepo';
import { getMonthlyCategorySpend, listExpenses } from '../db/repositories/expenseRepo';
import { exportAssetServiceReportPdf } from '../services/exportService';
import { subscribeSyncStatus } from '../services/syncService';

const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({ push: mockPush, back: mockBack }),
    useLocalSearchParams: () => ({ id: 'a1' }),
    useFocusEffect: (cb: () => void) => {
      ReactActual.useEffect(() => {
        cb();
      }, [cb]);
    },
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('../db/repositories/assetRepo', () => ({
  getMonthlySpendSummary: jest.fn(),
  getDueSoonSchedules: jest.fn(),
  getAssetsWithOwnershipStats: jest.fn(),
  getAssetDetailBundle: jest.fn(),
  markScheduleServiced: jest.fn().mockResolvedValue(undefined),
  snoozeScheduleByDays: jest.fn(),
  deactivateSchedule: jest.fn(),
  archiveAsset: jest.fn(),
}));

jest.mock('../db/repositories/expenseRepo', () => ({
  listExpenses: jest.fn(),
  getMonthlyCategorySpend: jest.fn(),
  getFuelExpensesForAsset: jest.fn().mockResolvedValue([]),
}));

jest.mock('../db/repositories/receivableRepo', () => ({
  getReceivableSummary: jest.fn().mockResolvedValue({
    openCount: 0,
    totalPendingMinor: 0,
    totalCollectedMinor: 0,
    monthlyCardEmiMinor: 0,
  }),
}));

jest.mock('../db/repositories/splitRepo', () => ({
  listSplitsSummary: jest.fn().mockResolvedValue([]),
}));

jest.mock('../db/repositories/incomeRepo', () => ({
  getMonthlyIncomeTotal: jest.fn().mockResolvedValue(0),
}));

jest.mock('../db/repositories/recurringRepo', () => ({
  getMonthlyFixedCommitmentTotal: jest.fn().mockResolvedValue(0),
}));

jest.mock('../services/budgetService', () => ({
  getMonthlyBudgetMinor: jest.fn().mockResolvedValue(null),
  evaluateBudgetStatus: jest.fn().mockReturnValue(null),
}));

jest.mock('../services/exportService', () => ({
  exportFullBackupJson: jest.fn(),
  exportExpensesCsv: jest.fn(),
  pickAndRestoreBackupJson: jest.fn(),
  exportAssetServiceReportPdf: jest.fn().mockResolvedValue('file://report.pdf'),
}));

jest.mock('../services/syncService', () => ({
  subscribeSyncStatus: jest.fn(),
  syncNow: jest.fn().mockResolvedValue({ status: 'synced', pushed: 0, pulled: 0 }),
  signInWithEmail: jest.fn(),
  signUpWithEmail: jest.fn(),
  signOutFirebase: jest.fn(),
}));

describe('Core screens UI integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('HomeDashboardScreen toggles All Spend / Assets Only and filters by search', async () => {
    (getMonthlySpendSummary as jest.Mock).mockResolvedValue({
      total_minor: 250000,
      asset_minor: 150000,
      general_minor: 100000,
    });
    (getDueSoonSchedules as jest.Mock).mockResolvedValue([
      {
        schedule_id: 's1',
        title: 'Engine Oil',
        next_due_date: '2026-12-20',
        next_due_km: null,
        asset_id: 'a1',
        asset_name: 'Activa 6G',
        asset_type: 'vehicle_2w',
        current_odometer_km: 12000,
      },
    ]);
    (listExpenses as jest.Mock).mockResolvedValue([
      {
        id: 'e1',
        amount_minor: 150000,
        expense_date: '2026-12-10',
        expense_type: 'routine_service',
        payment_method: 'upi',
        notes: 'Oil change',
        category_name: 'Service & Repairs',
        asset_name: 'Activa 6G',
      },
    ]);

    await render(<HomeDashboardScreen />);

    await waitFor(() => {
      expect(screen.getByText('₹2,500')).toBeTruthy();
      expect(screen.getByText('Engine Oil')).toBeTruthy();
      expect(screen.getByText('Oil change')).toBeTruthy();
    });

    await fireEvent.press(screen.getByText('Assets Only'));
    await waitFor(() => {
      expect(screen.queryByText('₹2,500')).toBeNull();
      expect(screen.getAllByText('₹1,500').length).toBeGreaterThanOrEqual(2);
    });

    await fireEvent.changeText(
      screen.getByPlaceholderText('Search notes, category, or asset...'),
      'Oil'
    );
    await waitFor(() => {
      expect(listExpenses).toHaveBeenLastCalledWith(
        expect.objectContaining({ assetOnly: true, search: 'Oil' })
      );
    });
  });

  it('AssetsHubScreen renders ownership metrics, warranty status, and category filters', async () => {
    (getAssetsWithOwnershipStats as jest.Mock).mockResolvedValue([
      {
        id: 'a1',
        name: 'Living Room AC',
        asset_type: 'split_ac',
        purchase_price_minor: 4000000,
        warranty_expires_on: '2099-01-01',
        routine_service_minor: 120000,
        repair_minor: 50000,
        fuel_minor: 0,
        total_running_minor: 170000,
        next_due_date: '2027-03-01',
      },
      {
        id: 'a2',
        name: 'Activa 6G',
        asset_type: 'vehicle_2w',
        purchase_price_minor: 8500000,
        warranty_expires_on: null,
        routine_service_minor: 0,
        repair_minor: 0,
        fuel_minor: 0,
        total_running_minor: 0,
        next_due_date: null,
      },
    ]);

    await render(<AssetsHubScreen />);

    await waitFor(() => {
      expect(screen.getByText('Living Room AC')).toBeTruthy();
      expect(screen.getByText('Activa 6G')).toBeTruthy();
      expect(screen.getByText('Warranty until 2099-01-01')).toBeTruthy();
      expect(screen.getAllByText('₹1,700').length).toBeGreaterThanOrEqual(2);
    });

    await fireEvent.press(screen.getByText('Appliances'));
    expect(screen.getByText('Living Room AC')).toBeTruthy();
    expect(screen.queryByText('Activa 6G')).toBeNull();

    await fireEvent.press(screen.getByText('Vehicles'));
    expect(screen.getByText('Activa 6G')).toBeTruthy();
    expect(screen.queryByText('Living Room AC')).toBeNull();
  });

  it('AssetDetailScreen supports snooze, PDF export, and archiving', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    (getAssetDetailBundle as jest.Mock).mockResolvedValue({
      asset: {
        id: 'a1',
        name: 'Activa 6G',
        asset_type: 'vehicle_2w',
        brand: 'Honda',
        model: '6G',
        identifier_code: 'TN09AB1234',
        purchase_date: '2025-01-01',
        purchase_price_minor: 8500000,
        warranty_expires_on: '2027-01-01',
        current_odometer_km: 14200,
        service_vendor_name: 'Honda Care',
        service_vendor_phone: '9999988888',
        is_archived: 0,
      },
      schedules: [
        {
          id: 's1',
          title: 'Engine Oil',
          schedule_kind: 'recurring_time',
          interval_months: 4,
          interval_km: 3000,
          last_completed_on: '2026-08-01',
          next_due_date: '2026-12-01',
          next_due_km: 17200,
          snoozed_until: null,
          is_active: 1,
        },
      ],
      history: [],
    });

    await render(<AssetDetailScreen />);

    await waitFor(() => {
      expect(screen.getByText('Activa 6G')).toBeTruthy();
      expect(screen.getByText('Engine Oil')).toBeTruthy();
    });

    await fireEvent.press(screen.getByText('Mark Serviced'));
    expect(markScheduleServiced).toHaveBeenCalledWith('s1', expect.any(String));

    await fireEvent.press(screen.getByText('Snooze 7d'));
    expect(snoozeScheduleByDays).toHaveBeenCalledWith('s1', 7);

    await fireEvent.press(screen.getByText('Export Service Report (PDF)'));
    expect(exportAssetServiceReportPdf).toHaveBeenCalledWith('a1');

    await fireEvent.press(screen.getByText('Archive'));
    const buttons = alertSpy.mock.calls[0][2] as { text: string; onPress?: () => Promise<void> }[];
    await act(async () => {
      await buttons.find((b) => b.text === 'Archive')?.onPress?.();
    });
    expect(archiveAsset).toHaveBeenCalledWith('a1');
    alertSpy.mockRestore();
  });

  it('InsightsScreen flags >=40% repair-vs-replace watch and displays Cloud Sync status', async () => {
    (subscribeSyncStatus as jest.Mock).mockImplementation((cb) => {
      cb({
        configured: true,
        googleConfigured: true,
        isOnline: false,
        isSyncing: false,
        uid: 'u1',
        email: 'user@example.com',
        displayName: 'Test User',
        mobile: '+91 9876543210',
        city: 'Bengaluru',
        photoUrl: null,
        currency: 'INR',
        theme: 'system',
        pendingCount: 3,
        lastSyncedAt: null,
        lastError: null,
      });
      return jest.fn();
    });
    (getMonthlyCategorySpend as jest.Mock).mockResolvedValue([
      { category_name: 'Service & Repairs', total_minor: 500000 },
    ]);
    (getAssetsWithOwnershipStats as jest.Mock).mockResolvedValue([
      {
        id: 'a2',
        name: 'Old Washing Machine',
        asset_type: 'washing_machine',
        purchase_price_minor: 1000000,
        warranty_expires_on: null,
        routine_service_minor: 0,
        repair_minor: 450000,
        fuel_minor: 0,
        total_running_minor: 450000,
        next_due_date: null,
      },
    ]);
    (getDueSoonSchedules as jest.Mock).mockResolvedValue([]);

    await render(<InsightsScreen />);

    await waitFor(() => {
      expect(
        screen.getByText('Old Washing Machine — Repairs at 45% of Purchase Price')
      ).toBeTruthy();
      expect(screen.getByText('Cloud Sync, Data & Backup')).toBeTruthy();
    });
  });
});

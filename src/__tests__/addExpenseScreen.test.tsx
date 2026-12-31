import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AddExpenseScreen from '../app/expense/add';
import { listActiveAssets } from '../db/repositories/assetRepo';
import { createCategory, listCategories } from '../db/repositories/categoryRepo';
import { createExpenseWithAssetSync } from '../db/repositories/expenseRepo';
import { listActiveSchedules } from '../db/repositories/scheduleRepo';

const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useRouter: () => ({ back: mockBack, canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('../db/repositories/categoryRepo', () => ({
  listCategories: jest.fn(),
  createCategory: jest.fn(),
}));

jest.mock('../db/repositories/assetRepo', () => ({
  listActiveAssets: jest.fn(),
}));

jest.mock('../db/repositories/scheduleRepo', () => ({
  listActiveSchedules: jest.fn(),
}));

jest.mock('../db/repositories/splitGroupRepo', () => ({
  listSplitGroupsWithCounts: jest.fn().mockResolvedValue([]),
  getSplitGroupMembers: jest.fn().mockResolvedValue([]),
}));

jest.mock('../db/repositories/splitRepo', () => ({
  getSplitByExpenseId: jest.fn().mockResolvedValue(null),
}));

jest.mock('../db/repositories/expenseRepo', () => ({
  createExpenseWithAssetSync: jest.fn().mockResolvedValue(undefined),
  updateExpenseWithScheduleRecalc: jest.fn().mockResolvedValue(undefined),
  deleteExpenseWithScheduleRecalc: jest.fn().mockResolvedValue(undefined),
  getExpenseById: jest.fn().mockResolvedValue(null),
}));

jest.mock('../services/attachments', () => ({
  saveCompressedReceipt: jest.fn(),
  deleteAttachmentById: jest.fn(),
}));

describe('AddExpenseScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (listCategories as jest.Mock).mockResolvedValue([
      { id: 'cat_groceries', name: 'Groceries', icon: 'shopping-cart', is_system: 1 },
      { id: 'cat_fuel', name: 'Fuel', icon: 'fuel', is_system: 1 },
    ]);
    (listActiveAssets as jest.Mock).mockResolvedValue([
      {
        id: 'a1',
        name: 'Activa 6G',
        asset_type: 'vehicle_2w',
        current_odometer_km: 14000,
      },
    ]);
    (listActiveSchedules as jest.Mock).mockResolvedValue([]);
  });

  it('saves a general expense in minor units (paise) in 2 taps', async () => {
    await render(<AddExpenseScreen />);

    await waitFor(() => {
      expect(screen.getByText('Groceries')).toBeTruthy();
    });

    await fireEvent.changeText(screen.getByPlaceholderText('0'), '120.50');
    await fireEvent.press(screen.getByText('Save Expense'));

    await waitFor(() => {
      expect(createExpenseWithAssetSync).toHaveBeenCalledWith(
        expect.objectContaining({
          categoryId: 'cat_groceries',
          assetId: null,
          amountMinor: 12050,
          expenseType: 'general',
        })
      );
    });
    expect(mockBack).toHaveBeenCalled();
  });

  it('allows creating a custom category inline', async () => {
    (createCategory as jest.Mock).mockResolvedValue({
      id: 'cat_pet',
      name: 'Pet Care',
      icon: 'tag',
      is_system: 0,
    });

    await render(<AddExpenseScreen />);

    await waitFor(() => {
      expect(screen.getByText('+ Category')).toBeTruthy();
    });

    await fireEvent.press(screen.getByText('+ Category'));
    await fireEvent.changeText(
      screen.getByPlaceholderText('New category name (e.g., Pet Care)'),
      'Pet Care'
    );
    await fireEvent.press(screen.getByText('Add'));

    await waitFor(() => {
      expect(createCategory).toHaveBeenCalledWith('Pet Care');
      expect(screen.getByText('Pet Care')).toBeTruthy();
    });
  });

  it('shows a soft warning alert for lower odometer readings and persists on confirmation', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    await render(<AddExpenseScreen />);

    await waitFor(() => {
      expect(screen.getByText('Activa 6G')).toBeTruthy();
    });

    await fireEvent.changeText(screen.getByPlaceholderText('0'), '500');
    await fireEvent.press(screen.getByText('Activa 6G'));
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 14250'), '13500');
    await fireEvent.press(screen.getByText('Save Expense'));

    expect(alertSpy).toHaveBeenCalledWith(
      'Lower odometer reading',
      expect.stringContaining('14,000 km'),
      expect.any(Array)
    );
    expect(createExpenseWithAssetSync).not.toHaveBeenCalled();

    const buttons = alertSpy.mock.calls[0][2] as { text: string; onPress?: () => Promise<void> }[];
    const saveAnyway = buttons.find((b) => b.text === 'Save Anyway');
    await act(async () => {
      await saveAnyway?.onPress?.();
    });

    expect(createExpenseWithAssetSync).toHaveBeenCalledWith(
      expect.objectContaining({
        assetId: 'a1',
        amountMinor: 50000,
        odometerKm: 13500,
        allowLowerOdometer: true,
      })
    );
    alertSpy.mockRestore();
  });
});

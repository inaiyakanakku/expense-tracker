import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AddExpenseScreen from '../app/expense/add';
import { getDb } from '../db/client';
import { createExpenseWithAssetSync } from '../db/repositories/expenseRepo';

const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useRouter: () => ({ back: mockBack }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('../db/client', () => ({
  getDb: jest.fn(),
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
    (getDb as jest.Mock).mockResolvedValue({
      getAllAsync: jest
        .fn()
        .mockResolvedValueOnce([
          { id: 'cat_groceries', name: 'Groceries' },
          { id: 'cat_fuel', name: 'Fuel' },
        ])
        .mockResolvedValueOnce([
          {
            id: 'a1',
            name: 'Activa 6G',
            asset_type: 'vehicle_2w',
            current_odometer_km: 14000,
          },
        ])
        .mockResolvedValueOnce([]),
    });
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

import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import SettingsScreen from '../app/settings';
import { saveCompressedAvatar } from '../services/attachments';
import { subscribeSyncStatus, updateUserProfile } from '../services/syncService';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  launchImageLibraryAsync: jest.fn().mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///tmp/photo.png' }],
  }),
}));

jest.mock('../services/attachments', () => ({
  saveCompressedAvatar: jest.fn().mockResolvedValue('file:///docs/avatars/a1.jpg'),
  deleteLocalAvatarFile: jest.fn(),
}));

jest.mock('../services/syncService', () => ({
  subscribeSyncStatus: jest.fn(),
  updateUserProfile: jest.fn().mockResolvedValue({}),
  syncNow: jest.fn().mockResolvedValue({ status: 'synced', pushed: 0, pulled: 0 }),
  signOutFirebase: jest.fn(),
}));

jest.mock('../services/exportService', () => ({
  exportFullBackupJson: jest.fn(),
  exportExpensesCsv: jest.fn(),
  pickAndRestoreBackupJson: jest.fn(),
}));

describe('SettingsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (subscribeSyncStatus as jest.Mock).mockImplementation((cb) => {
      cb({
        configured: true,
        googleConfigured: true,
        isOnline: true,
        isSyncing: false,
        uid: 'u1',
        email: 'user@example.com',
        displayName: 'Aarav',
        mobile: '+91 9876543210',
        city: 'Chennai',
        photoUrl: null,
        currency: 'INR',
        theme: 'system',
        pendingCount: 0,
        lastSyncedAt: null,
        lastError: null,
      });
      return jest.fn();
    });
  });

  it('switches app theme, uploads profile photo, and saves personal info', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<SettingsScreen />);

    await fireEvent.press(screen.getByText('Dark'));
    expect(updateUserProfile).toHaveBeenCalledWith({ theme: 'dark' });

    await fireEvent.press(screen.getByText('Upload Photo'));
    await waitFor(() => {
      expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalled();
      expect(saveCompressedAvatar).toHaveBeenCalledWith('file:///tmp/photo.png');
      expect(updateUserProfile).toHaveBeenCalledWith({
        localAvatarUri: 'file:///docs/avatars/a1.jpg',
      });
    });

    await fireEvent.changeText(screen.getByPlaceholderText('e.g., Bengaluru'), 'Bengaluru');
    await fireEvent.press(screen.getByText('USD ($)'));
    await fireEvent.press(screen.getByText('Save Settings'));

    await waitFor(() => {
      expect(updateUserProfile).toHaveBeenCalledWith({
        name: 'Aarav',
        mobile: '+91 9876543210',
        city: 'Bengaluru',
        currency: 'USD',
      });
    });
    alertSpy.mockRestore();
  });
});

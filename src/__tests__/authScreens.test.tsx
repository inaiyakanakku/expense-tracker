import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import SignInScreen from '../app/auth/sign-in';
import SignUpScreen from '../app/auth/sign-up';
import { isFirebaseConfigured } from '../services/firebaseClient';
import {
  signInWithEmail,
  signInWithGoogle,
  signUpWithProfile,
} from '../services/syncService';

const mockBack = jest.fn();
const mockCanGoBack = jest.fn(() => true);
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: mockBack,
    canGoBack: mockCanGoBack,
    replace: mockReplace,
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('../services/firebaseClient', () => ({
  isFirebaseConfigured: jest.fn(() => true),
}));

jest.mock('../services/syncService', () => ({
  signInWithEmail: jest.fn().mockResolvedValue({ uid: 'u1' }),
  signUpWithProfile: jest.fn().mockResolvedValue({ uid: 'u1' }),
  signInWithGoogle: jest.fn().mockResolvedValue({ user: { uid: 'u1' }, profile: {} }),
}));

describe('Auth screens', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (isFirebaseConfigured as jest.Mock).mockReturnValue(true);
    mockCanGoBack.mockReturnValue(true);
  });

  it('SignInScreen authenticates with email/password or Google and navigates to sign up', async () => {
    await render(<SignInScreen />);

    await fireEvent.changeText(screen.getByPlaceholderText('you@example.com'), 'user@example.com');
    await fireEvent.changeText(screen.getByPlaceholderText('Enter password'), 'secret12');
    await fireEvent.press(screen.getByText('Sign In'));

    await waitFor(() => {
      expect(signInWithEmail).toHaveBeenCalledWith('user@example.com', 'secret12');
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
    });

    await fireEvent.press(screen.getByText('Continue with Google'));
    await waitFor(() => {
      expect(signInWithGoogle).toHaveBeenCalled();
    });

    await fireEvent.press(screen.getByText("Don't have an account? Create Account"));
    expect(mockReplace).toHaveBeenCalledWith('/auth/sign-up');
  });

  it('SignUpScreen validates and submits Name, Mobile, Email, Password, Currency and supports Google sign-up', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<SignUpScreen />);

    await fireEvent.changeText(screen.getByPlaceholderText('e.g., Aarav Sharma'), 'Aarav Sharma');
    await fireEvent.changeText(
      screen.getByPlaceholderText('e.g., +91 98765 43210'),
      '+1 415 555 0100'
    );
    await fireEvent.changeText(screen.getByPlaceholderText('you@example.com'), 'aarav@example.com');
    await fireEvent.changeText(screen.getByPlaceholderText('Minimum 6 characters'), 'pass1234');
    await fireEvent.press(screen.getByText('USD ($)'));
    await fireEvent.press(screen.getByText('Create Account'));

    await waitFor(() => {
      expect(signUpWithProfile).toHaveBeenCalledWith({
        name: 'Aarav Sharma',
        mobile: '+1 415 555 0100',
        email: 'aarav@example.com',
        password: 'pass1234',
        currency: 'USD',
      });
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
    });

    await fireEvent.press(screen.getByText('Sign Up with Google'));
    await waitFor(() => {
      expect(signInWithGoogle).toHaveBeenCalledWith({
        currency: 'USD',
        mobile: '+1 415 555 0100',
      });
    });

    await fireEvent.press(screen.getByText('Already have an account? Sign In'));
    expect(mockReplace).toHaveBeenCalledWith('/auth/sign-in');
    alertSpy.mockRestore();
  });
});

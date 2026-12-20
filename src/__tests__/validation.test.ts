import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { FormErrorBanner } from '../components/FormErrorBanner';
import {
  validateAmountField,
  validateBoundedText,
  validateEmail,
  validateIntegerField,
  validateIsoDateField,
  validateMobile,
  validatePassword,
} from '../utils/validation';

describe('shared form validation helpers', () => {
  it('validates email, password, and mobile numbers', () => {
    expect(validateEmail('')).toBeTruthy();
    expect(validateEmail('bad-email')).toBeTruthy();
    expect(validateEmail('user@example.com')).toBeNull();

    expect(validatePassword('12345')).toBeTruthy();
    expect(validatePassword('123456')).toBeNull();

    expect(validateMobile('', false)).toBeNull();
    expect(validateMobile('', true)).toBeTruthy();
    expect(validateMobile('123')).toBeTruthy();
    expect(validateMobile('+91 98765 43210', true)).toBeNull();
  });

  it('validates dates, bounded strings, integers, and currency amounts', () => {
    expect(validateIsoDateField('', 'Purchase Date', false)).toBeNull();
    expect(validateIsoDateField('', 'Expense Date', true)).toBeTruthy();
    expect(validateIsoDateField('2026-02-30', 'Expense Date', true)).toBeTruthy();
    expect(validateIsoDateField('2026-12-20', 'Expense Date', true)).toBeNull();

    expect(validateBoundedText('', 'Name', { required: true })).toBeTruthy();
    expect(validateBoundedText('A', 'Name', { required: true, min: 2 })).toBeTruthy();
    expect(validateBoundedText('Activa 6G', 'Name', { required: true, max: 150 })).toBeNull();

    expect(validateIntegerField('12.5', 'Odometer')).toEqual({
      value: null,
      error: 'Odometer must be a whole number.',
    });
    expect(validateIntegerField('0', 'Interval', { required: true, min: 1 }).error).toBeTruthy();
    expect(validateIntegerField('14500', 'Odometer', { min: 0 })).toEqual({
      value: 14500,
      error: null,
    });

    expect(validateAmountField('0', { required: true }).error).toBeTruthy();
    expect(validateAmountField('120.50', { required: true })).toEqual({
      minor: 12050,
      error: null,
    });
    expect(validateAmountField('', { allowZero: true })).toEqual({
      minor: 0,
      error: null,
    });
  });

  it('auto-hides FormErrorBanner after 4 seconds', async () => {
    jest.useFakeTimers();
    try {
      await render(React.createElement(FormErrorBanner, { message: 'Invalid email address.' }));
      expect(screen.getByText('Invalid email address.')).toBeTruthy();

      await act(async () => {
        jest.advanceTimersByTime(4000);
      });
      expect(screen.queryByText('Invalid email address.')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});

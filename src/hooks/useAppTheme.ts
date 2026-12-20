import { useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import {
  ThemeColors,
  ThemeMode,
  darkColors,
  getAppThemeMode,
  lightColors,
  subscribeAppTheme,
} from '../theme/tokens';

export interface AppThemeState {
  mode: ThemeMode;
  resolved: 'light' | 'dark';
  isDark: boolean;
  colors: ThemeColors;
}

export function useAppTheme(): AppThemeState {
  const systemScheme = useColorScheme();
  const [mode, setMode] = useState<ThemeMode>(() => getAppThemeMode());

  useEffect(() => {
    return subscribeAppTheme(setMode);
  }, []);

  const resolved: 'light' | 'dark' =
    mode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : mode;

  return {
    mode,
    resolved,
    isDark: resolved === 'dark',
    colors: resolved === 'dark' ? darkColors : lightColors,
  };
}

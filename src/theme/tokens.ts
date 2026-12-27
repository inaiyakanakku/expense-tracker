import { Platform, ViewStyle } from 'react-native';

export type ThemeMode = 'system' | 'light' | 'dark';

export const lightColors = {
  bg: '#F4F7FB',
  surface: '#FFFFFF',
  surfaceMuted: '#F8FAFC',
  surfaceTint: '#F1F5F9',
  heroBg: '#0F172A',
  heroSurface: '#1E293B',
  heroBorder: '#334155',

  text: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  textSubtle: '#94A3B8',
  textOnDark: '#FFFFFF',
  textOnDarkMuted: '#CBD5E1',

  accent: '#0D9488',
  accentStrong: '#0F766E',
  accentSoft: '#CCFBF1',
  accentLightText: '#5EEAD4',
  accentSurface: '#F0FDFA',
  accentBorder: '#99F6E4',

  border: '#E2E8F0',
  borderStrong: '#CBD5E1',

  successSoft: '#DCFCE7',
  successText: '#166534',
  warningSoft: '#FEF3C7',
  warningBorder: '#FDE68A',
  warningText: '#92400E',
  dangerBg: '#FEF2F2',
  dangerBorder: '#FECACA',
  dangerText: '#991B1B',
  dangerDarkBg: '#3F1D24',
} as const;

export const darkColors: ThemeColors = {
  bg: '#090D16',
  surface: '#111827',
  surfaceMuted: '#1E293B',
  surfaceTint: '#1F2937',
  heroBg: '#111827',
  heroSurface: '#1F2937',
  heroBorder: '#334155',

  text: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  textSubtle: '#64748B',
  textOnDark: '#F8FAFC',
  textOnDarkMuted: '#CBD5E1',

  accent: '#14B8A6',
  accentStrong: '#2DD4BF',
  accentSoft: '#134E4A',
  accentLightText: '#5EEAD4',
  accentSurface: '#0F2928',
  accentBorder: '#115E59',

  border: '#1F2937',
  borderStrong: '#334155',

  successSoft: '#052E16',
  successText: '#86EFAC',
  warningSoft: '#451A03',
  warningBorder: '#92400E',
  warningText: '#FCD34D',
  dangerBg: '#3F1D24',
  dangerBorder: '#7F1D1D',
  dangerText: '#FCA5A5',
  dangerDarkBg: '#4C1D24',
};

export type ThemeColors = {
  [K in keyof typeof lightColors]: string;
};

// Default light palette for static StyleSheet definitions
export const colors = lightColors;

type ThemeListener = (mode: ThemeMode) => void;
let activeThemeMode: ThemeMode = 'system';
const themeListeners = new Set<ThemeListener>();

export function normalizeThemeMode(value: string | null | undefined): ThemeMode {
  if (value === 'light' || value === 'dark' || value === 'system') return value;
  return 'system';
}

export function getAppThemeMode(): ThemeMode {
  return activeThemeMode;
}

export function setAppThemeMode(mode: string | null | undefined): ThemeMode {
  const normalized = normalizeThemeMode(mode);
  if (normalized === activeThemeMode) return activeThemeMode;
  activeThemeMode = normalized;
  for (const listener of themeListeners) {
    listener(normalized);
  }
  return activeThemeMode;
}

export function subscribeAppTheme(listener: ThemeListener): () => void {
  themeListeners.add(listener);
  listener(activeThemeMode);
  return () => {
    themeListeners.delete(listener);
  };
}

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const LAYOUT_MAX_WIDTH = 720;

export const pageContentLayout: ViewStyle = {
  width: '100%',
  maxWidth: LAYOUT_MAX_WIDTH,
  alignSelf: 'center',
};

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export const shadows: Record<'card' | 'floating', ViewStyle> = {
  card: Platform.select({
    ios: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 8,
    },
    android: {
      elevation: 2,
    },
    default: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.06,
      shadowRadius: 8,
    },
  }) as ViewStyle,
  floating: Platform.select({
    ios: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.18,
      shadowRadius: 12,
    },
    android: {
      elevation: 6,
    },
    default: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.18,
      shadowRadius: 12,
    },
  }) as ViewStyle,
};

/**
 * Returns soft shadows in Light mode, and subtle border elevation (no shadows) in Dark mode.
 */
export function getElevationStyle(
  isDark: boolean,
  level: 'card' | 'floating',
  borderColor?: string
): ViewStyle {
  if (isDark) {
    return {
      borderWidth: 1,
      borderColor: borderColor ?? '#243045',
      shadowOpacity: 0,
      shadowRadius: 0,
      elevation: 0,
    };
  }
  return shadows[level];
}

export const tabularNums = ['tabular-nums'] as const;

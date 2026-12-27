import { useEffect, useMemo, useState } from 'react';
import { ViewStyle, useColorScheme } from 'react-native';
import {
  SemanticThemeColors,
  ThemePresetDefinition,
  ThemePresetId,
  getAppThemePresetId,
  getThemePreset,
  subscribeAppThemePreset,
} from '../theme/presets';
import {
  ThemeColors,
  ThemeMode,
  darkColors,
  getAppThemeMode,
  getElevationStyle,
  lightColors,
  subscribeAppTheme,
} from '../theme/tokens';

export interface AppThemeState {
  mode: ThemeMode;
  resolved: 'light' | 'dark';
  isDark: boolean;
  presetId: ThemePresetId;
  preset: ThemePresetDefinition;
  semantic: SemanticThemeColors;
  colors: ThemeColors;
  elevation: {
    card: ViewStyle;
    floating: ViewStyle;
  };
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0;
  const rgb = [0, 2, 4].map((i) => {
    const v = Number.parseInt(clean.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Returns `#FFFFFF` or `#0F172A`, whichever achieves higher WCAG contrast on `bgHex`.
 */
export function getAccessibleTextOnColor(bgHex: string): string {
  const onWhite = getContrastRatio('#FFFFFF', bgHex);
  const onDark = getContrastRatio('#0F172A', bgHex);
  return onWhite >= onDark ? '#FFFFFF' : '#0F172A';
}

export function buildThemeColorsFromSemantic(
  semantic: SemanticThemeColors,
  isDark: boolean
): ThemeColors {
  const base = isDark ? darkColors : lightColors;
  const onPrimary = getAccessibleTextOnColor(semantic.primary);
  return {
    ...base,
    bg: semantic.background,
    surface: semantic.surface,
    surfaceMuted: semantic.card,
    surfaceTint: isDark ? semantic.card : semantic.background,
    // Crisp high-contrast hero card surface across all 15 themes (light & dark)
    heroBg: isDark ? semantic.card : semantic.surface,
    heroSurface: isDark ? semantic.surface : semantic.card,
    heroBorder: semantic.border,
    text: semantic.textPrimary,
    textSecondary: semantic.textSecondary,
    textMuted: semantic.textSecondary,
    textOnDark: onPrimary,
    textOnDarkMuted: semantic.textSecondary,
    accent: semantic.primary,
    accentStrong: semantic.primary,
    accentSoft: isDark ? `${semantic.primary}29` : `${semantic.primary}1F`,
    accentLightText: semantic.primary,
    accentSurface: isDark ? `${semantic.primary}1A` : `${semantic.primary}14`,
    accentBorder: isDark ? `${semantic.primary}55` : `${semantic.primary}40`,
    border: semantic.border,
    borderStrong: semantic.border,
    successText: semantic.income,
    dangerText: semantic.expense,
  };
}

export function useAppTheme(): AppThemeState {
  const systemScheme = useColorScheme();
  const [mode, setMode] = useState<ThemeMode>(() => getAppThemeMode());
  const [presetId, setPresetId] = useState<ThemePresetId>(() => getAppThemePresetId());

  useEffect(() => {
    const unsubMode = subscribeAppTheme(setMode);
    const unsubPreset = subscribeAppThemePreset(setPresetId);
    return () => {
      unsubMode();
      unsubPreset();
    };
  }, []);

  const resolved: 'light' | 'dark' =
    mode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : mode;
  const isDark = resolved === 'dark';

  return useMemo(() => {
    const preset = getThemePreset(presetId);
    const semantic = isDark ? preset.dark : preset.light;
    const colors = buildThemeColorsFromSemantic(semantic, isDark);
    return {
      mode,
      resolved,
      isDark,
      presetId: preset.id,
      preset,
      semantic,
      colors,
      elevation: {
        card: getElevationStyle(isDark, 'card', semantic.border),
        floating: getElevationStyle(isDark, 'floating', semantic.border),
      },
    };
  }, [isDark, mode, presetId, resolved]);
}

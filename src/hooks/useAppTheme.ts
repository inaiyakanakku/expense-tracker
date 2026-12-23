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

export function buildThemeColorsFromSemantic(
  semantic: SemanticThemeColors,
  isDark: boolean
): ThemeColors {
  const base = isDark ? darkColors : lightColors;
  return {
    ...base,
    bg: semantic.background,
    surface: semantic.surface,
    surfaceMuted: semantic.card,
    surfaceTint: isDark ? semantic.card : semantic.background,
    heroBg: isDark ? semantic.surface : '#0F172A',
    heroSurface: isDark ? semantic.card : '#1E293B',
    heroBorder: semantic.border,
    text: semantic.textPrimary,
    textSecondary: semantic.textSecondary,
    textMuted: semantic.textSecondary,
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

import {
  THEME_CATEGORIES,
  THEME_PRESETS,
  getAppThemePresetId,
  getThemePreset,
  normalizeThemePresetId,
  setAppThemePresetId,
} from '../theme/presets';
import { getElevationStyle } from '../theme/tokens';
import {
  buildThemeColorsFromSemantic,
  getAccessibleTextOnColor,
  getContrastRatio,
} from '../hooks/useAppTheme';

const REQUIRED_SEMANTIC_KEYS = [
  'background',
  'surface',
  'card',
  'textPrimary',
  'textSecondary',
  'primary',
  'border',
  'income',
  'expense',
] as const;

describe('15-theme light/dark semantic token system', () => {
  it('defines 3 categories with 5 themes each (15 themes total)', () => {
    expect(THEME_CATEGORIES).toHaveLength(3);
    expect(THEME_PRESETS).toHaveLength(15);
    for (const cat of THEME_CATEGORIES) {
      expect(THEME_PRESETS.filter((p) => p.category === cat.id)).toHaveLength(5);
    }
  });

  it('gives every theme complete light and dark semantic token sets with consistent primary accent', () => {
    for (const preset of THEME_PRESETS) {
      for (const key of REQUIRED_SEMANTIC_KEYS) {
        expect(typeof preset.light[key]).toBe('string');
        expect(preset.light[key].length).toBeGreaterThan(0);
        expect(typeof preset.dark[key]).toBe('string');
        expect(preset.dark[key].length).toBeGreaterThan(0);
      }
      expect(preset.light.primary).toBe(preset.primary);
      expect(preset.dark.primary).toBe(preset.primary);
      expect(preset.light.background).not.toBe(preset.dark.background);
      expect(preset.light.textPrimary).not.toBe(preset.dark.textPrimary);
    }
  });

  it('uses subtle borders without shadows in dark mode and shadows in light mode', () => {
    const darkCard = getElevationStyle(true, 'card', '#302C59');
    expect(darkCard.borderWidth).toBe(1);
    expect(darkCard.borderColor).toBe('#302C59');
    expect(darkCard.shadowOpacity).toBe(0);
    expect(darkCard.elevation).toBe(0);

    const lightCard = getElevationStyle(false, 'card');
    expect(lightCard.borderWidth).toBeUndefined();
  });

  it('maps semantic tokens cleanly into reactive ThemeColors and normalizes unknown presets', () => {
    expect(normalizeThemePresetId('nonexistent')).toBe('aero-teal');
    setAppThemePresetId('lavender-breeze');
    expect(getAppThemePresetId()).toBe('lavender-breeze');

    const preset = getThemePreset('lavender-breeze');
    const darkMapped = buildThemeColorsFromSemantic(preset.dark, true);
    expect(darkMapped.bg).toBe(preset.dark.background);
    expect(darkMapped.accent).toBe(preset.primary);
    expect(darkMapped.successText).toBe(preset.dark.income);
    expect(darkMapped.dangerText).toBe(preset.dark.expense);
  });

  it('meets WCAG AA (>= 4.5:1) contrast for ALL 15 themes in both light and dark modes', () => {
    for (const preset of THEME_PRESETS) {
      for (const mode of ['light', 'dark'] as const) {
        const tokens = preset[mode];
        expect(getContrastRatio(tokens.textPrimary, tokens.background)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(tokens.textPrimary, tokens.surface)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(tokens.textPrimary, tokens.card)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(tokens.textSecondary, tokens.surface)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(tokens.textSecondary, tokens.card)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(tokens.income, tokens.surface)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(tokens.expense, tokens.surface)).toBeGreaterThanOrEqual(4.5);
        const onPrimary = getAccessibleTextOnColor(tokens.primary);
        expect(getContrastRatio(onPrimary, tokens.primary)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

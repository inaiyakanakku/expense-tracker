export type ThemeCategoryId = 'clean_pastel' | 'cute_gamified' | 'ai_voice';

export interface SemanticThemeColors {
  background: string;
  surface: string;
  card: string;
  textPrimary: string;
  textSecondary: string;
  primary: string;
  border: string;
  income: string;
  expense: string;
}

export type ThemePresetId =
  | 'lavender-breeze'
  | 'sage-botanical'
  | 'nordic-sand-clay'
  | 'midnight-violet'
  | 'peach-sorbet'
  | 'kawaii-sketchbook'
  | 'pixel-quest'
  | 'cozy-watercolor'
  | 'cosmic-toon'
  | 'woodland-camp'
  | 'cyber-cyan'
  | 'stealth-obsidian'
  | 'aero-teal'
  | 'neon-synthwave'
  | 'quantum-aurora';

export interface ThemePresetDefinition {
  id: ThemePresetId;
  number: string;
  name: string;
  category: ThemeCategoryId;
  description: string;
  primary: string;
  swatchSecondary: string;
  light: SemanticThemeColors;
  dark: SemanticThemeColors;
}

export const THEME_CATEGORIES: { id: ThemeCategoryId; title: string; subtitle: string }[] = [
  {
    id: 'clean_pastel',
    title: 'Clean Modern & Pastel Minimal',
    subtitle: 'Calming pastel colorways, rounded cards, and serene minimalism',
  },
  {
    id: 'cute_gamified',
    title: 'Cute, Illustrated & Gamified',
    subtitle: 'Warm paper, playful retro hues, and cozy tones',
  },
  {
    id: 'ai_voice',
    title: 'AI-First & Voice Conversational',
    subtitle: 'Futuristic cyan, obsidian gold, and aurora accents',
  },
];

export const DEFAULT_THEME_PRESET_ID: ThemePresetId = 'aero-teal';

export const THEME_PRESETS: ThemePresetDefinition[] = [
  // Category 1: Clean Modern & Pastel Minimal
  {
    id: 'lavender-breeze',
    number: '01',
    name: 'Lavender Breeze',
    category: 'clean_pastel',
    description: 'Soft lilac and pale violet minimalism',
    primary: '#7C6CF0',
    swatchSecondary: '#EBF0FF',
    light: {
      background: '#F4F5FF',
      surface: '#FFFFFF',
      card: '#F9F8FF',
      textPrimary: '#1E1B3A',
      textSecondary: '#5B567D',
      primary: '#7C6CF0',
      border: '#E0DEFA',
      income: '#15803D',
      expense: '#BE123C',
    },
    dark: {
      background: '#111022',
      surface: '#191731',
      card: '#211E3F',
      textPrimary: '#F3F1FF',
      textSecondary: '#B8B3DC',
      primary: '#7C6CF0',
      border: '#302C59',
      income: '#4ADE80',
      expense: '#FB7185',
    },
  },
  {
    id: 'sage-botanical',
    number: '02',
    name: 'Sage Botanical',
    category: 'clean_pastel',
    description: 'Earthy sage green and soft mint',
    primary: '#4E7D5B',
    swatchSecondary: '#E2EDE5',
    light: {
      background: '#F2F7F3',
      surface: '#FFFFFF',
      card: '#F7FBF8',
      textPrimary: '#182A1E',
      textSecondary: '#4B6353',
      primary: '#4E7D5B',
      border: '#D5E5D9',
      income: '#166534',
      expense: '#B91C1C',
    },
    dark: {
      background: '#0F1812',
      surface: '#16241B',
      card: '#1E3024',
      textPrimary: '#EDF7F0',
      textSecondary: '#A8C2B0',
      primary: '#4E7D5B',
      border: '#2A4232',
      income: '#4ADE80',
      expense: '#FCA5A5',
    },
  },
  {
    id: 'nordic-sand-clay',
    number: '03',
    name: 'Nordic Sand & Clay',
    category: 'clean_pastel',
    description: 'Warm oat, terracotta, and soft cream',
    primary: '#D46A4E',
    swatchSecondary: '#F4F1DE',
    light: {
      background: '#F8F5EE',
      surface: '#FFFFFF',
      card: '#FCF9F2',
      textPrimary: '#2A211C',
      textSecondary: '#6B5A50',
      primary: '#D46A4E',
      border: '#E8DFCF',
      income: '#2F6F4E',
      expense: '#B42318',
    },
    dark: {
      background: '#181310',
      surface: '#231C17',
      card: '#2E251F',
      textPrimary: '#FAF3EB',
      textSecondary: '#C8B8AB',
      primary: '#D46A4E',
      border: '#42352C',
      income: '#6EE7B7',
      expense: '#FDA29B',
    },
  },
  {
    id: 'midnight-violet',
    number: '04',
    name: 'Midnight Violet',
    category: 'clean_pastel',
    description: 'Deep violet paired with glowing lilac',
    primary: '#9D86F7',
    swatchSecondary: '#12111A',
    light: {
      background: '#F5F2FC',
      surface: '#FFFFFF',
      card: '#FAF8FF',
      textPrimary: '#1A1629',
      textSecondary: '#5E557A',
      primary: '#9D86F7',
      border: '#E2D9F5',
      income: '#15803D',
      expense: '#BE123C',
    },
    dark: {
      background: '#12111A',
      surface: '#1A1826',
      card: '#221F33',
      textPrimary: '#F4F0FF',
      textSecondary: '#B9B0D6',
      primary: '#9D86F7',
      border: '#322D4A',
      income: '#4ADE80',
      expense: '#FB7185',
    },
  },
  {
    id: 'peach-sorbet',
    number: '05',
    name: 'Peach Sorbet & Blush',
    category: 'clean_pastel',
    description: 'Warm pastel peach and blush cards',
    primary: '#E07A70',
    swatchSecondary: '#FCD5CE',
    light: {
      background: '#FFF5F2',
      surface: '#FFFFFF',
      card: '#FFF9F7',
      textPrimary: '#2D1C19',
      textSecondary: '#6F524C',
      primary: '#E07A70',
      border: '#F5DCD5',
      income: '#15803D',
      expense: '#B42318',
    },
    dark: {
      background: '#1B1211',
      surface: '#261A18',
      card: '#322220',
      textPrimary: '#FFF2EF',
      textSecondary: '#D4B5AE',
      primary: '#E07A70',
      border: '#47312E',
      income: '#4ADE80',
      expense: '#FCA5A5',
    },
  },

  // Category 2: Cute, Illustrated & Gamified
  {
    id: 'kawaii-sketchbook',
    number: '06',
    name: 'Kawaii Sketchbook',
    category: 'cute_gamified',
    description: 'Warm cream paper and soft rose ink',
    primary: '#E56B8F',
    swatchSecondary: '#FAF6E8',
    light: {
      background: '#FAF6E8',
      surface: '#FFFDF7',
      card: '#FFF9EE',
      textPrimary: '#2E2326',
      textSecondary: '#6D585E',
      primary: '#E56B8F',
      border: '#E9DFC9',
      income: '#2E7D32',
      expense: '#C62828',
    },
    dark: {
      background: '#191512',
      surface: '#241F1A',
      card: '#2F2822',
      textPrimary: '#FCF6EC',
      textSecondary: '#CBBCAE',
      primary: '#E56B8F',
      border: '#43382F',
      income: '#66BB6A',
      expense: '#EF9A9A',
    },
  },
  {
    id: 'pixel-quest',
    number: '07',
    name: '8-Bit Pixel Quest',
    category: 'cute_gamified',
    description: 'Crisp retro blue with quest-green pop',
    primary: '#2563EB',
    swatchSecondary: '#7AF23E',
    light: {
      background: '#EFF5FF',
      surface: '#FFFFFF',
      card: '#F5F9FF',
      textPrimary: '#0F1B33',
      textSecondary: '#47597A',
      primary: '#2563EB',
      border: '#CFE0FC',
      income: '#15803D',
      expense: '#DC2626',
    },
    dark: {
      background: '#0A1020',
      surface: '#111A30',
      card: '#182442',
      textPrimary: '#EEF4FF',
      textSecondary: '#9FB3D9',
      primary: '#2563EB',
      border: '#24355E',
      income: '#4ADE80',
      expense: '#F87171',
    },
  },
  {
    id: 'cozy-watercolor',
    number: '08',
    name: 'Cozy Watercolor Journal',
    category: 'cute_gamified',
    description: 'Warm amber, cocoa, and matcha tones',
    primary: '#B07A5F',
    swatchSecondary: '#F4F1DE',
    light: {
      background: '#F7F3EA',
      surface: '#FFFDF8',
      card: '#FAF6EC',
      textPrimary: '#2C231D',
      textSecondary: '#69584C',
      primary: '#B07A5F',
      border: '#E5DAC8',
      income: '#3E6B48',
      expense: '#B43E2F',
    },
    dark: {
      background: '#17120E',
      surface: '#221B15',
      card: '#2D241C',
      textPrimary: '#F7EFE6',
      textSecondary: '#C5B3A3',
      primary: '#B07A5F',
      border: '#413328',
      income: '#6EE7B7',
      expense: '#F59E8E',
    },
  },
  {
    id: 'cosmic-toon',
    number: '09',
    name: 'Cosmic Toon Space',
    category: 'cute_gamified',
    description: 'Playful navy and cosmic indigo accents',
    primary: '#5B4BFF',
    swatchSecondary: '#C8B6FF',
    light: {
      background: '#F2F3FF',
      surface: '#FFFFFF',
      card: '#F7F8FF',
      textPrimary: '#161633',
      textSecondary: '#51517A',
      primary: '#5B4BFF',
      border: '#D9DCFC',
      income: '#059669',
      expense: '#E11D48',
    },
    dark: {
      background: '#0C0D1F',
      surface: '#141630',
      card: '#1D2042',
      textPrimary: '#F0F1FF',
      textSecondary: '#AAB0DA',
      primary: '#5B4BFF',
      border: '#2B2F5E',
      income: '#34D399',
      expense: '#FB7185',
    },
  },
  {
    id: 'woodland-camp',
    number: '10',
    name: 'Woodland Camp Adventures',
    category: 'cute_gamified',
    description: 'Deep forest green and warm amber',
    primary: '#3B6E4C',
    swatchSecondary: '#FCD5CE',
    light: {
      background: '#F3F6F1',
      surface: '#FFFFFF',
      card: '#F8FAF6',
      textPrimary: '#1A261E',
      textSecondary: '#4E6053',
      primary: '#3B6E4C',
      border: '#D7E2D4',
      income: '#166534',
      expense: '#B45309',
    },
    dark: {
      background: '#0F1611',
      surface: '#17211A',
      card: '#1F2D23',
      textPrimary: '#EDF4EE',
      textSecondary: '#A8BCAE',
      primary: '#3B6E4C',
      border: '#2C3F31',
      income: '#4ADE80',
      expense: '#FBBF24',
    },
  },

  // Category 3: AI-First & Voice Conversational
  {
    id: 'cyber-cyan',
    number: '11',
    name: 'Cyber Cyan Copilot',
    category: 'ai_voice',
    description: 'Electric cyan and crisp teal highlights',
    primary: '#00A8B5',
    swatchSecondary: '#00E5FF',
    light: {
      background: '#EEF9FB',
      surface: '#FFFFFF',
      card: '#F4FCFD',
      textPrimary: '#082026',
      textSecondary: '#3C626B',
      primary: '#00A8B5',
      border: '#CBE8EE',
      income: '#047857',
      expense: '#BE123C',
    },
    dark: {
      background: '#061419',
      surface: '#0B1F26',
      card: '#112B35',
      textPrimary: '#E8FBFF',
      textSecondary: '#90BAC4',
      primary: '#00A8B5',
      border: '#1B3F4C',
      income: '#34D399',
      expense: '#FB7185',
    },
  },
  {
    id: 'stealth-obsidian',
    number: '12',
    name: 'Stealth Obsidian & Gold',
    category: 'ai_voice',
    description: 'Matte charcoal with warm champagne gold',
    primary: '#C99E32',
    swatchSecondary: '#0D0D11',
    light: {
      background: '#F6F5F1',
      surface: '#FFFFFF',
      card: '#FAF9F5',
      textPrimary: '#141418',
      textSecondary: '#585862',
      primary: '#C99E32',
      border: '#E4E0D3',
      income: '#15803D',
      expense: '#B91C1C',
    },
    dark: {
      background: '#0D0D11',
      surface: '#15151C',
      card: '#1E1E27',
      textPrimary: '#F7F4EB',
      textSecondary: '#ABA8B4',
      primary: '#C99E32',
      border: '#2E2E3B',
      income: '#4ADE80',
      expense: '#F87171',
    },
  },
  {
    id: 'aero-teal',
    number: '13',
    name: 'Aero Teal Assistant',
    category: 'ai_voice',
    description: 'SpendCare signature crisp teal & slate',
    primary: '#0D9488',
    swatchSecondary: '#CCFBF1',
    light: {
      background: '#F4F7FB',
      surface: '#FFFFFF',
      card: '#FFFFFF',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      primary: '#0D9488',
      border: '#E2E8F0',
      income: '#166534',
      expense: '#991B1B',
    },
    dark: {
      background: '#090D16',
      surface: '#111827',
      card: '#161F30',
      textPrimary: '#F8FAFC',
      textSecondary: '#CBD5E1',
      primary: '#0D9488',
      border: '#243045',
      income: '#4ADE80',
      expense: '#FCA5A5',
    },
  },
  {
    id: 'neon-synthwave',
    number: '14',
    name: 'Neon Synthwave HUD',
    category: 'ai_voice',
    description: 'Vibrant magenta and deep violet HUD',
    primary: '#E11D84',
    swatchSecondary: '#2D0066',
    light: {
      background: '#FDF2F8',
      surface: '#FFFFFF',
      card: '#FFF7FB',
      textPrimary: '#240E2E',
      textSecondary: '#664373',
      primary: '#E11D84',
      border: '#F2D0E3',
      income: '#047857',
      expense: '#B91C1C',
    },
    dark: {
      background: '#12071F',
      surface: '#1C0D30',
      card: '#261340',
      textPrimary: '#FCEEFF',
      textSecondary: '#C8A8DC',
      primary: '#E11D84',
      border: '#3C2161',
      income: '#34D399',
      expense: '#FB7185',
    },
  },
  {
    id: 'quantum-aurora',
    number: '15',
    name: 'Quantum Aurora AI',
    category: 'ai_voice',
    description: 'Aurora blue-violet with luminous glow',
    primary: '#6D4AFF',
    swatchSecondary: '#FF007F',
    light: {
      background: '#F4F1FF',
      surface: '#FFFFFF',
      card: '#F9F7FF',
      textPrimary: '#1A1333',
      textSecondary: '#584E7D',
      primary: '#6D4AFF',
      border: '#DDD6FC',
      income: '#059669',
      expense: '#E11D48',
    },
    dark: {
      background: '#0D091D',
      surface: '#16102E',
      card: '#201842',
      textPrimary: '#F3EEFF',
      textSecondary: '#B3A6DE',
      primary: '#6D4AFF',
      border: '#312563',
      income: '#34D399',
      expense: '#FB7185',
    },
  },
];

export function normalizeThemePresetId(value: string | null | undefined): ThemePresetId {
  if (value && THEME_PRESETS.some((p) => p.id === value)) {
    return value as ThemePresetId;
  }
  return DEFAULT_THEME_PRESET_ID;
}

export function getThemePreset(presetId: string | null | undefined): ThemePresetDefinition {
  const normalized = normalizeThemePresetId(presetId);
  return THEME_PRESETS.find((p) => p.id === normalized) ?? THEME_PRESETS[12];
}

// Reactive active preset store (matches activeThemeMode pattern in tokens.ts)
type PresetListener = (presetId: ThemePresetId) => void;
let activePresetId: ThemePresetId = DEFAULT_THEME_PRESET_ID;
const presetListeners = new Set<PresetListener>();

export function getAppThemePresetId(): ThemePresetId {
  return activePresetId;
}

export function setAppThemePresetId(presetId: string | null | undefined): ThemePresetId {
  const normalized = normalizeThemePresetId(presetId);
  if (normalized === activePresetId) return activePresetId;
  activePresetId = normalized;
  for (const listener of presetListeners) {
    listener(normalized);
  }
  return activePresetId;
}

export function subscribeAppThemePreset(listener: PresetListener): () => void {
  presetListeners.add(listener);
  listener(activePresetId);
  return () => {
    presetListeners.delete(listener);
  };
}

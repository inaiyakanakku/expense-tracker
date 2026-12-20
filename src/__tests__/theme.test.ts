import {
  darkColors,
  getAppThemeMode,
  lightColors,
  normalizeThemeMode,
  setAppThemeMode,
  subscribeAppTheme,
} from '../theme/tokens';
import { deleteLocalAvatarFile, saveCompressedAvatar } from '../services/attachments';

const mockMove = jest.fn().mockResolvedValue(undefined);
const mockDelete = jest.fn();
const mockDirCreate = jest.fn();

jest.mock('expo-file-system', () => {
  class MockDirectory {
    uri: string;
    exists = false;
    constructor(base: { uri: string }, name: string) {
      this.uri = `${base.uri}/${name}`;
    }
    create = mockDirCreate;
  }
  class MockFile {
    uri: string;
    exists = true;
    size = 1024;
    constructor(baseOrUri: string | { uri: string }, name?: string) {
      this.uri =
        typeof baseOrUri === 'string' ? baseOrUri : `${baseOrUri.uri}/${name ?? ''}`;
    }
    move = mockMove;
    delete = mockDelete;
  }
  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: { document: { uri: 'file:///docs' } },
  };
});

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: jest.fn(() => ({
      resize: jest.fn(() => ({
        renderAsync: jest.fn().mockResolvedValue({
          saveAsync: jest.fn().mockResolvedValue({ uri: 'file:///cache/avatar.jpg' }),
        }),
      })),
    })),
  },
}));

describe('theme tokens, preference store, and avatar storage', () => {
  it('normalizes theme mode values safely', () => {
    expect(normalizeThemeMode('dark')).toBe('dark');
    expect(normalizeThemeMode('light')).toBe('light');
    expect(normalizeThemeMode('system')).toBe('system');
    expect(normalizeThemeMode('invalid')).toBe('system');
    expect(normalizeThemeMode(null)).toBe('system');
  });

  it('notifies subscribers when theme mode changes and provides distinct light/dark palettes', () => {
    const listener = jest.fn();
    const unsub = subscribeAppTheme(listener);

    setAppThemeMode('dark');
    expect(getAppThemeMode()).toBe('dark');
    expect(listener).toHaveBeenCalledWith('dark');

    setAppThemeMode('light');
    expect(getAppThemeMode()).toBe('light');
    expect(listener).toHaveBeenCalledWith('light');

    setAppThemeMode('system');
    unsub();

    expect(lightColors.bg).not.toBe(darkColors.bg);
    expect(lightColors.text).not.toBe(darkColors.text);
  });

  it('compresses and deletes local avatar photos under Paths.document/avatars', async () => {
    const savedUri = await saveCompressedAvatar('file:///tmp/picked.png');
    expect(savedUri).toMatch(/^file:\/\/\/docs\/avatars\/.+\.jpg$/);
    expect(mockDirCreate).toHaveBeenCalled();
    expect(mockMove).toHaveBeenCalled();

    deleteLocalAvatarFile(savedUri);
    expect(mockDelete).toHaveBeenCalled();
  });
});

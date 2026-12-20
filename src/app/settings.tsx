import React, { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../constants/currencies';
import { useAppTheme } from '../hooks/useAppTheme';
import { deleteLocalAvatarFile, saveCompressedAvatar } from '../services/attachments';
import {
  SyncStatus,
  signOutFirebase,
  subscribeSyncStatus,
  updateUserProfile,
} from '../services/syncService';
import { ThemeMode, radii, shadows, spacing } from '../theme/tokens';

const THEME_MODES: { key: ThemeMode; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { key: 'light', label: 'Light', icon: 'sunny-outline' },
  { key: 'dark', label: 'Dark', icon: 'moon-outline' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const theme = useAppTheme();
  const { colors } = theme;

  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [city, setCity] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let initialized = false;
    return subscribeSyncStatus((status) => {
      setSyncStatus(status);
      if (!initialized) {
        initialized = true;
        setName(status.displayName ?? '');
        setMobile(status.mobile ?? '');
        setCity(status.city ?? '');
        setCurrency(status.currency ?? 'INR');
        setAvatarUri(status.photoUrl ?? null);
      }
    });
  }, []);

  async function handleThemeSelect(mode: ThemeMode) {
    try {
      await updateUserProfile({ theme: mode });
    } catch (err) {
      Alert.alert('Theme error', err instanceof Error ? err.message : 'Unable to save theme.');
    }
  }

  async function handlePickAvatar() {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', 'Allow photo library access to pick a profile photo.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
      });
      if (res.canceled || !res.assets[0]?.uri) return;

      const previousUri = avatarUri;
      const savedUri = await saveCompressedAvatar(res.assets[0].uri);
      setAvatarUri(savedUri);
      await updateUserProfile({ localAvatarUri: savedUri });
      if (previousUri && previousUri !== savedUri) {
        deleteLocalAvatarFile(previousUri);
      }
    } catch (err) {
      Alert.alert('Photo failed', err instanceof Error ? err.message : 'Unable to save photo.');
    }
  }

  async function handleRemoveAvatar() {
    const previousUri = avatarUri;
    setAvatarUri(null);
    await updateUserProfile({ localAvatarUri: null });
    deleteLocalAvatarFile(previousUri);
  }

  async function handleSaveSettings() {
    setSaving(true);
    try {
      await updateUserProfile({
        name,
        mobile,
        city,
        currency,
      });
      Alert.alert('Saved', 'Your personal information and preferences have been updated.');
    } catch (err) {
      Alert.alert('Save failed', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  }

  const initial = (name || syncStatus?.email || 'U').trim().charAt(0).toUpperCase();

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.bg }]}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: Math.max(36, insets.bottom + 16) },
      ]}
    >
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Appearance</Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.helperText, { color: colors.textMuted }]}>
          Choose how Asset Expense Ledger looks on this device.
        </Text>
        <View style={styles.themeRow}>
          {THEME_MODES.map((item) => {
            const active = theme.mode === item.key;
            return (
              <Pressable
                key={item.key}
                style={[
                  styles.themeChip,
                  {
                    backgroundColor: active ? colors.heroBg : colors.surfaceMuted,
                    borderColor: active ? colors.accent : colors.borderStrong,
                  },
                ]}
                onPress={() => handleThemeSelect(item.key)}
              >
                <Ionicons
                  name={item.icon}
                  size={16}
                  color={active ? colors.accentLightText : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.themeChipText,
                    { color: active ? colors.textOnDark : colors.text },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Text style={[styles.sectionTitle, { color: colors.text }]}>Profile Photo</Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={styles.avatarRow}>
          {avatarUri ? (
            <Image source={{ uri: avatarUri }} style={styles.avatarImg} />
          ) : (
            <View style={[styles.avatarPlaceholder, { backgroundColor: colors.heroBg }]}>
              <Text style={[styles.avatarInitial, { color: colors.textOnDark }]}>{initial}</Text>
            </View>
          )}
          <View style={styles.avatarActions}>
            <Pressable
              style={[styles.secondaryBtn, { backgroundColor: colors.accentSoft }]}
              onPress={handlePickAvatar}
            >
              <Text style={[styles.secondaryBtnText, { color: colors.accentStrong }]}>
                {avatarUri ? 'Change Photo' : 'Upload Photo'}
              </Text>
            </Pressable>
            {avatarUri ? (
              <Pressable
                style={[styles.secondaryBtn, { backgroundColor: colors.dangerBg }]}
                onPress={handleRemoveAvatar}
              >
                <Text style={[styles.secondaryBtnText, { color: colors.dangerText }]}>
                  Remove Photo
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>

      <Text style={[styles.sectionTitle, { color: colors.text }]}>Personal Information</Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.label, { color: colors.textSecondary }]}>Full Name</Text>
        <TextInput
          style={[
            styles.input,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.borderStrong,
              color: colors.text,
            },
          ]}
          value={name}
          onChangeText={setName}
          placeholder="Your full name"
          placeholderTextColor={colors.textSubtle}
        />

        <Text style={[styles.label, { color: colors.textSecondary }]}>Mobile Number</Text>
        <TextInput
          style={[
            styles.input,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.borderStrong,
              color: colors.text,
            },
          ]}
          value={mobile}
          onChangeText={setMobile}
          placeholder="+91 98765 43210"
          placeholderTextColor={colors.textSubtle}
          keyboardType="phone-pad"
        />

        <Text style={[styles.label, { color: colors.textSecondary }]}>City / Location</Text>
        <TextInput
          style={[
            styles.input,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.borderStrong,
              color: colors.text,
            },
          ]}
          value={city}
          onChangeText={setCity}
          placeholder="e.g., Bengaluru"
          placeholderTextColor={colors.textSubtle}
        />

        {syncStatus?.email ? (
          <>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Account Email</Text>
            <View
              style={[
                styles.readonlyBox,
                { backgroundColor: colors.surfaceTint, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.readonlyText, { color: colors.textMuted }]}>
                {syncStatus.email}
              </Text>
            </View>
          </>
        ) : null}

        <Text style={[styles.label, { color: colors.textSecondary }]}>Display Currency</Text>
        <View style={styles.currencyRow}>
          {SUPPORTED_CURRENCIES.map((item) => {
            const active = currency === item.code;
            return (
              <Pressable
                key={item.code}
                style={[
                  styles.currencyChip,
                  {
                    backgroundColor: active ? colors.heroBg : colors.surfaceMuted,
                    borderColor: active ? colors.accent : colors.borderStrong,
                  },
                ]}
                onPress={() => setCurrency(item.code)}
              >
                <Text
                  style={[
                    styles.currencyChipText,
                    { color: active ? colors.textOnDark : colors.text },
                  ]}
                >
                  {item.code} ({item.symbol.trim()})
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
          disabled={saving}
          onPress={handleSaveSettings}
        >
          <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
            {saving ? 'Saving...' : 'Save Settings'}
          </Text>
        </Pressable>
      </View>

      <Text style={[styles.sectionTitle, { color: colors.text }]}>Account</Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        {syncStatus?.uid ? (
          <Pressable
            style={[styles.secondaryBtn, { backgroundColor: colors.surfaceTint }]}
            onPress={() => signOutFirebase()}
          >
            <Text style={[styles.secondaryBtnText, { color: colors.text }]}>Sign Out</Text>
          </Pressable>
        ) : (
          <View style={styles.authRow}>
            <Pressable
              style={[styles.halfBtn, styles.secondaryBtn, { backgroundColor: colors.heroBg }]}
              onPress={() => router.push('/auth/sign-in')}
            >
              <Text style={[styles.secondaryBtnText, { color: colors.textOnDark }]}>Sign In</Text>
            </Pressable>
            <Pressable
              style={[styles.halfBtn, styles.secondaryBtn, { backgroundColor: colors.surfaceTint }]}
              onPress={() => router.push('/auth/sign-up')}
            >
              <Text style={[styles.secondaryBtnText, { color: colors.text }]}>Create Account</Text>
            </Pressable>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: spacing.lg },
  sectionTitle: { fontSize: 14, fontWeight: '700', marginTop: 6, marginBottom: 8 },
  card: {
    borderRadius: radii.lg,
    padding: spacing.lg,
    borderWidth: 1,
    marginBottom: spacing.md,
  },
  helperText: { fontSize: 12, marginBottom: 10 },
  themeRow: { flexDirection: 'row', gap: 8 },
  themeChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  themeChipText: { fontSize: 13, fontWeight: '700' },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  avatarImg: { width: 64, height: 64, borderRadius: radii.pill },
  avatarPlaceholder: {
    width: 64,
    height: 64,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: { fontSize: 24, fontWeight: '800' },
  avatarActions: { flex: 1, gap: 8 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 12,
  },
  readonlyBox: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  readonlyText: { fontSize: 14 },
  currencyRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  currencyChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  currencyChipText: { fontSize: 12, fontWeight: '700' },
  primaryBtn: {
    borderRadius: radii.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  primaryBtnText: { fontSize: 14, fontWeight: '700' },
  secondaryBtn: {
    borderRadius: radii.md,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '700' },
  authRow: { flexDirection: 'row', gap: 8 },
  halfBtn: { flex: 1 },
});

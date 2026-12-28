import React, { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../constants/currencies';
import { useAppTheme } from '../hooks/useAppTheme';
import { deleteLocalAvatarFile, saveCompressedAvatar } from '../services/attachments';
import {
  getMonthlyBudgetMinor,
  setMonthlyBudgetMinor,
} from '../services/budgetService';
import {
  HouseholdInfo,
  createHousehold,
  joinHouseholdByCode,
  leaveHousehold,
  subscribeHouseholdInfo,
} from '../services/householdService';
import {
  ReceiptSyncSummary,
  getReceiptSyncSummary,
  syncPendingReceiptMetadata,
} from '../services/receiptSync';
import {
  exportExpensesCsv,
  exportFullBackupJson,
  pickAndRestoreBackupJson,
} from '../services/exportService';
import {
  SyncStatus,
  signOutFirebase,
  subscribeSyncStatus,
  syncNow,
  updateUserProfile,
} from '../services/syncService';
import {
  THEME_CATEGORIES,
  THEME_PRESETS,
  ThemePresetId,
} from '../theme/presets';
import { saveThemePresetPreference } from '../services/themePreference';
import { getProfileUpiVpa, setProfileUpiVpa } from '../services/upiPreferences';
import { ThemeMode, pageContentLayout, radii, shadows, spacing } from '../theme/tokens';
import { validateAmountField, validateBoundedText, validateMobile } from '../utils/validation';

const THEME_MODES: { key: ThemeMode; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'light', label: 'Light', icon: 'sunny-outline' },
  { key: 'dark', label: 'Dark', icon: 'moon-outline' },
  { key: 'system', label: 'System Default', icon: 'phone-portrait-outline' },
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
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [household, setHousehold] = useState<HouseholdInfo | null>(null);
  const [householdNameInput, setHouseholdNameInput] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [householdBusy, setHouseholdBusy] = useState(false);
  const [receiptSummary, setReceiptSummary] = useState<ReceiptSyncSummary | null>(null);
  const [syncingReceipts, setSyncingReceipts] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
  const [savingBudget, setSavingBudget] = useState(false);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [upiVpa, setUpiVpa] = useState('');
  const [savingUpi, setSavingUpi] = useState(false);
  const [dataBusy, setDataBusy] = useState<'sync' | 'json' | 'csv' | 'restore' | null>(null);

  useEffect(() => {
    const unsub = subscribeHouseholdInfo(setHousehold);
    getReceiptSyncSummary().then(setReceiptSummary).catch(() => {});
    getMonthlyBudgetMinor()
      .then((minor) => {
        if (minor != null) setBudgetInput((minor / 100).toString());
      })
      .catch(() => {});
    getProfileUpiVpa()
      .then((vpa) => {
        if (vpa) setUpiVpa(vpa);
      })
      .catch(() => {});
    return unsub;
  }, []);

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

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => {
      setFeedback(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [feedback]);

  async function handleSaveUpiVpa() {
    setFeedback(null);
    setSavingUpi(true);
    try {
      const saved = await setProfileUpiVpa(upiVpa);
      setUpiVpa(saved ?? '');
      setFeedback({
        kind: 'ok',
        text: saved ? `Default UPI ID saved (${saved}).` : 'Default UPI ID cleared.',
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to save UPI ID.',
      });
    } finally {
      setSavingUpi(false);
    }
  }

  async function handleSaveBudget() {
    setFeedback(null);
    const trimmed = budgetInput.trim();
    if (!trimmed) {
      setSavingBudget(true);
      try {
        await setMonthlyBudgetMinor(null);
        setFeedback({ kind: 'ok', text: 'Monthly budget cleared.' });
      } finally {
        setSavingBudget(false);
      }
      return;
    }
    const { minor, error } = validateAmountField(trimmed, { required: true });
    if (error || minor == null) {
      setFeedback({ kind: 'err', text: error ?? 'Enter a valid budget amount.' });
      return;
    }
    setSavingBudget(true);
    try {
      await setMonthlyBudgetMinor(minor);
      setFeedback({ kind: 'ok', text: 'Monthly budget cap saved.' });
    } finally {
      setSavingBudget(false);
    }
  }

  async function handleCreateHousehold() {
    setFeedback(null);
    setHouseholdBusy(true);
    try {
      const created = await createHousehold(householdNameInput);
      setHouseholdNameInput('');
      setFeedback({ kind: 'ok', text: `Household created. Invite code: ${created.inviteCode}` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to create household.',
      });
    } finally {
      setHouseholdBusy(false);
    }
  }

  async function handleJoinHousehold() {
    setFeedback(null);
    setHouseholdBusy(true);
    try {
      const joined = await joinHouseholdByCode(inviteCodeInput);
      setInviteCodeInput('');
      setFeedback({ kind: 'ok', text: `Joined ${joined.name}.` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to join household.',
      });
    } finally {
      setHouseholdBusy(false);
    }
  }

  async function handleLeaveHousehold() {
    setFeedback(null);
    setHouseholdBusy(true);
    try {
      await leaveHousehold();
      setFeedback({ kind: 'ok', text: 'Left household. Local data kept safely on device.' });
    } finally {
      setHouseholdBusy(false);
    }
  }

  async function handleSyncReceipts() {
    setFeedback(null);
    setSyncingReceipts(true);
    try {
      const res = await syncPendingReceiptMetadata();
      const summary = await getReceiptSyncSummary();
      setReceiptSummary(summary);
      if (res.skipped) {
        setFeedback({ kind: 'err', text: 'Sign in first to sync receipt metadata to the cloud.' });
      } else {
        setFeedback({ kind: 'ok', text: `Synced ${res.pushed} receipt record(s).` });
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Receipt sync failed.',
      });
    } finally {
      setSyncingReceipts(false);
    }
  }

  async function handlePresetSelect(presetId: ThemePresetId) {
    try {
      await saveThemePresetPreference(presetId);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to apply theme preset.',
      });
    }
  }

  async function handleThemeSelect(mode: ThemeMode) {
    try {
      await updateUserProfile({ theme: mode });
    } catch (err) {
      Alert.alert('Theme error', err instanceof Error ? err.message : 'Unable to save theme.');
    }
  }

  async function handlePickAvatar() {
    setFeedback(null);
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          const msg = 'Allow photo library access to pick a profile photo.';
          setFeedback({ kind: 'err', text: msg });
          Alert.alert('Permission needed', msg);
          return;
        }
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: Platform.OS !== 'web',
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
      setFeedback({ kind: 'ok', text: 'Profile photo updated.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save photo.';
      setFeedback({ kind: 'err', text: msg });
      Alert.alert('Photo failed', msg);
    }
  }

  async function handleRemoveAvatar() {
    const previousUri = avatarUri;
    setAvatarUri(null);
    await updateUserProfile({ localAvatarUri: null });
    deleteLocalAvatarFile(previousUri);
    setFeedback({ kind: 'ok', text: 'Profile photo removed.' });
  }

  async function handleSaveSettings() {
    setFeedback(null);
    const nameErr = validateBoundedText(name, 'Full name', { max: 120 });
    if (nameErr) {
      setFeedback({ kind: 'err', text: nameErr });
      Alert.alert('Invalid name', nameErr);
      return;
    }
    const mobileErr = validateMobile(mobile, false);
    if (mobileErr) {
      setFeedback({ kind: 'err', text: mobileErr });
      Alert.alert('Invalid mobile', mobileErr);
      return;
    }
    const cityErr = validateBoundedText(city, 'City', { max: 100 });
    if (cityErr) {
      setFeedback({ kind: 'err', text: cityErr });
      Alert.alert('Invalid city', cityErr);
      return;
    }

    setSaving(true);
    try {
      await updateUserProfile({
        name,
        mobile,
        city,
        currency,
      });
      setFeedback({ kind: 'ok', text: 'Personal information and preferences saved.' });
      Alert.alert('Saved', 'Your personal information and preferences have been updated.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save settings.';
      setFeedback({ kind: 'err', text: msg });
      Alert.alert('Save failed', msg);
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
      {feedback ? (
        <View
          style={[
            styles.feedbackBanner,
            {
              backgroundColor: feedback.kind === 'ok' ? colors.accentSoft : colors.dangerBg,
              borderColor: feedback.kind === 'ok' ? colors.accentBorder : colors.dangerBorder,
            },
          ]}
        >
          <Text
            style={[
              styles.feedbackText,
              { color: feedback.kind === 'ok' ? colors.accentStrong : colors.dangerText },
            ]}
          >
            {feedback.text}
          </Text>
        </View>
      ) : null}
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.helperText, { color: colors.textMuted }]}>
          Choose Light, Dark, or System Default, then pick from 15 curated themes.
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
                    backgroundColor: active ? colors.accent : colors.surfaceMuted,
                    borderColor: active ? colors.accent : colors.border,
                  },
                ]}
                onPress={() => handleThemeSelect(item.key)}
              >
                <Ionicons
                  name={item.icon}
                  size={15}
                  color={active ? colors.textOnDark : colors.textSecondary}
                />
                <Text
                  numberOfLines={1}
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

        <Text style={[styles.label, { color: colors.textSecondary, marginTop: 12 }]}>
          Theme Palette
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Select theme palette"
          style={[
            styles.selectBox,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.borderStrong,
            },
          ]}
          onPress={() => setThemeModalOpen(true)}
        >
          <View style={styles.swatchRow}>
            <View style={[styles.swatchDot, { backgroundColor: theme.preset.primary }]} />
            <View
              style={[
                styles.swatchDot,
                {
                  backgroundColor: theme.semantic.background,
                  borderWidth: 1,
                  borderColor: theme.semantic.border,
                },
              ]}
            />
            <View style={[styles.swatchDot, { backgroundColor: theme.semantic.income }]} />
            <View style={[styles.swatchDot, { backgroundColor: theme.semantic.expense }]} />
          </View>
          <Text numberOfLines={1} style={[styles.selectText, { color: colors.text }]}>
            {theme.preset.number}. {theme.preset.name}
          </Text>
          <Ionicons name="chevron-down" size={18} color={colors.textSecondary} />
        </Pressable>

        <Modal
          visible={themeModalOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setThemeModalOpen(false)}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setThemeModalOpen(false)}
          >
            <Pressable
              style={[
                styles.modalSheet,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
              onPress={() => {}}
            >
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>
                  Choose Theme (15)
                </Text>
                <Pressable
                  accessibilityLabel="Close theme selector"
                  onPress={() => setThemeModalOpen(false)}
                  style={{ padding: 4 }}
                >
                  <Ionicons name="close" size={22} color={colors.textSecondary} />
                </Pressable>
              </View>
              <ScrollView style={styles.modalList} showsVerticalScrollIndicator={false}>
                {THEME_CATEGORIES.map((category) => {
                  const items = THEME_PRESETS.filter((p) => p.category === category.id);
                  return (
                    <View key={category.id} style={styles.modalCatBlock}>
                      <Text style={[styles.presetCatTitle, { color: colors.textMuted }]}>
                        {category.title}
                      </Text>
                      {items.map((preset) => {
                        const selected = theme.presetId === preset.id;
                        const modeTokens = theme.isDark ? preset.dark : preset.light;
                        return (
                          <Pressable
                            key={preset.id}
                            accessibilityLabel={`Select ${preset.name} theme`}
                            style={[
                              styles.modalOption,
                              {
                                backgroundColor: selected ? modeTokens.card : 'transparent',
                                borderColor: selected ? preset.primary : colors.border,
                              },
                            ]}
                            onPress={() => {
                              setThemeModalOpen(false);
                              void handlePresetSelect(preset.id);
                            }}
                          >
                            <View style={styles.swatchRow}>
                              <View style={[styles.swatchDot, { backgroundColor: preset.primary }]} />
                              <View
                                style={[
                                  styles.swatchDot,
                                  {
                                    backgroundColor: modeTokens.background,
                                    borderWidth: 1,
                                    borderColor: modeTokens.border,
                                  },
                                ]}
                              />
                              <View style={[styles.swatchDot, { backgroundColor: modeTokens.income }]} />
                              <View style={[styles.swatchDot, { backgroundColor: modeTokens.expense }]} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text
                                numberOfLines={1}
                                style={[styles.modalOptionTitle, { color: colors.text }]}
                              >
                                {preset.number}. {preset.name}
                              </Text>
                              <Text
                                numberOfLines={1}
                                style={[styles.modalOptionSub, { color: colors.textMuted }]}
                              >
                                {preset.description}
                              </Text>
                            </View>
                            {selected ? (
                              <Ionicons name="checkmark-circle" size={20} color={preset.primary} />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  );
                })}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>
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

      <Text style={[styles.sectionTitle, { color: colors.text }]}>Default UPI ID (VPA)</Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.helperText, { color: colors.textMuted }]}>
          Used to generate UPI payment links and QR invites when splitting bills (INR).
        </Text>
        <TextInput
          style={[
            styles.input,
            {
              color: colors.text,
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.borderStrong,
            },
          ]}
          value={upiVpa}
          onChangeText={setUpiVpa}
          placeholder="e.g. yourname@okhdfcbank"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Pressable
          style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
          disabled={savingUpi}
          onPress={handleSaveUpiVpa}
        >
          <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
            {savingUpi ? 'Saving...' : 'Save UPI ID'}
          </Text>
        </Pressable>
      </View>

      <Text style={[styles.sectionTitle, { color: colors.text }]}>Monthly Budget Cap</Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.helperText, { color: colors.textMuted }]}>
          Shows a progress bar and warning alert at 80% / 100% on the Ledger dashboard. Leave blank to disable.
        </Text>
        <TextInput
          style={[
            styles.input,
            {
              color: colors.text,
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.borderStrong,
            },
          ]}
          value={budgetInput}
          onChangeText={setBudgetInput}
          placeholder="e.g. 40000"
          placeholderTextColor={colors.textMuted}
          keyboardType="decimal-pad"
        />
        <Pressable
          style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
          disabled={savingBudget}
          onPress={handleSaveBudget}
        >
          <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
            {savingBudget ? 'Saving...' : 'Save Budget Cap'}
          </Text>
        </Pressable>
      </View>

      <Text style={[styles.sectionTitle, { color: colors.text }]}>Household & Family Sharing</Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        {household ? (
          <View style={{ gap: 8 }}>
            <Text style={[styles.label, { color: colors.textSecondary, marginTop: 0 }]}>
              {household.name} ({household.role})
            </Text>
            <Text style={[styles.helperText, { color: colors.text, fontWeight: '700', marginBottom: 0 }]}>
              Invite Code: {household.inviteCode}
            </Text>
            <Text style={[styles.helperText, { color: colors.textMuted, marginBottom: 4 }]}>
              {household.syncedToCloud
                ? 'Synced with cloud household group.'
                : 'Saved locally — sign in to share across phones.'}
            </Text>
            <Pressable
              style={[styles.secondaryBtn, { backgroundColor: colors.surfaceTint }]}
              disabled={householdBusy}
              onPress={handleLeaveHousehold}
            >
              <Text style={[styles.secondaryBtnText, { color: colors.dangerText }]}>
                Leave Household
              </Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={[styles.helperText, { color: colors.textMuted, marginBottom: 0 }]}>
              Share vehicles, appliances, and maintenance alerts with family using an invite code.
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.borderStrong,
                },
              ]}
              value={householdNameInput}
              onChangeText={setHouseholdNameInput}
              placeholder="New household name (e.g. Sundar Home)"
              placeholderTextColor={colors.textMuted}
            />
            <Pressable
              style={[styles.primaryBtn, { backgroundColor: colors.accent, marginTop: 0 }]}
              disabled={householdBusy}
              onPress={handleCreateHousehold}
            >
              <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
                Create Household
              </Text>
            </Pressable>
            <TextInput
              style={[
                styles.input,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.borderStrong,
                },
              ]}
              value={inviteCodeInput}
              onChangeText={setInviteCodeInput}
              placeholder="Join with invite code (e.g. SC-7K4M9P)"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="characters"
            />
            <Pressable
              style={[styles.secondaryBtn, { backgroundColor: colors.heroBg }]}
              disabled={householdBusy}
              onPress={handleJoinHousehold}
            >
              <Text style={[styles.secondaryBtnText, { color: colors.textOnDark }]}>
                Join Household
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      <Text style={[styles.sectionTitle, { color: colors.text }]}>
        Cloud Sync (Firebase)
      </Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <View
            style={{
              paddingHorizontal: 10,
              paddingVertical: 3,
              borderRadius: 99,
              backgroundColor: syncStatus?.isOnline ? colors.accentSoft : colors.dangerBg,
            }}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: '700',
                color: syncStatus?.isOnline ? colors.accentStrong : colors.dangerText,
              }}
            >
              {syncStatus?.isOnline ? 'Online' : 'Offline'}
            </Text>
          </View>
          <Text style={[styles.helperText, { color: colors.textMuted, marginBottom: 0, flex: 1 }]}>
            Pending changes: {syncStatus?.pendingCount ?? 0}
            {syncStatus?.lastSyncedAt
              ? ` · Last synced ${syncStatus.lastSyncedAt.slice(0, 16).replace('T', ' ')}`
              : ''}
          </Text>
        </View>
        {syncStatus?.lastError ? (
          <Text style={[styles.helperText, { color: colors.dangerText }]}>
            Last error: {syncStatus.lastError}
          </Text>
        ) : null}
        <Pressable
          style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
          disabled={dataBusy !== null || syncStatus?.isSyncing}
          onPress={async () => {
            setDataBusy('sync');
            try {
              const res = await syncNow('manual');
              if (res.status === 'offline') {
                setFeedback({
                  kind: 'err',
                  text: 'Offline — changes stay queued locally until online.',
                });
              } else if (res.status === 'error') {
                setFeedback({ kind: 'err', text: res.error ?? 'Cloud sync failed.' });
              } else if (res.status === 'synced') {
                setFeedback({
                  kind: 'ok',
                  text: `Synced! Pushed ${res.pushed}, pulled ${res.pulled}.`,
                });
              }
            } finally {
              setDataBusy(null);
            }
          }}
        >
          <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
            {syncStatus?.isSyncing || dataBusy === 'sync' ? 'Syncing...' : 'Sync Now'}
          </Text>
        </Pressable>
      </View>

      <Text style={[styles.sectionTitle, { color: colors.text }]}>Data &amp; Backup</Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.helperText, { color: colors.textMuted }]}>
          Keep offline backups of your ledger, splits, assets, and schedules or export a CSV for spreadsheets.
        </Text>
        <View style={{ gap: 8 }}>
          <Pressable
            style={[styles.primaryBtn, { backgroundColor: colors.accent, marginTop: 0 }]}
            disabled={dataBusy !== null}
            onPress={async () => {
              setDataBusy('json');
              try {
                await exportFullBackupJson();
              } catch (err) {
                setFeedback({
                  kind: 'err',
                  text: err instanceof Error ? err.message : 'Unable to export JSON backup.',
                });
              } finally {
                setDataBusy(null);
              }
            }}
          >
            <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
              {dataBusy === 'json' ? 'Exporting JSON...' : 'Export JSON Backup'}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.secondaryBtn, { backgroundColor: colors.surfaceTint }]}
            disabled={dataBusy !== null}
            onPress={async () => {
              setDataBusy('csv');
              try {
                await exportExpensesCsv();
              } catch (err) {
                setFeedback({
                  kind: 'err',
                  text: err instanceof Error ? err.message : 'Unable to export CSV ledger.',
                });
              } finally {
                setDataBusy(null);
              }
            }}
          >
            <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
              {dataBusy === 'csv' ? 'Exporting CSV...' : 'Export CSV Ledger'}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.secondaryBtn, { backgroundColor: colors.surfaceTint }]}
            disabled={dataBusy !== null}
            onPress={async () => {
              setDataBusy('restore');
              try {
                const summary = await pickAndRestoreBackupJson();
                if (!summary) return;
                setFeedback({
                  kind: 'ok',
                  text: `Restored ${summary.assets} assets, ${summary.schedules} schedules, and ${summary.expenses} expenses.`,
                });
              } catch (err) {
                setFeedback({
                  kind: 'err',
                  text: err instanceof Error ? err.message : 'Unable to restore backup file.',
                });
              } finally {
                setDataBusy(null);
              }
            }}
          >
            <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
              {dataBusy === 'restore' ? 'Restoring...' : 'Restore Backup'}
            </Text>
          </Pressable>
        </View>
      </View>

      <Text style={[styles.sectionTitle, { color: colors.text }]}>Receipt Cloud Sync</Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.helperText, { color: colors.textMuted }]}>
          {receiptSummary
            ? `${receiptSummary.synced} of ${receiptSummary.total} receipt(s) synced (${receiptSummary.pending} local/pending).`
            : 'Loading receipt sync status...'}
        </Text>
        <Pressable
          style={[styles.secondaryBtn, { backgroundColor: colors.surfaceTint }]}
          disabled={syncingReceipts}
          onPress={handleSyncReceipts}
        >
          <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
            {syncingReceipts ? 'Syncing Receipts...' : 'Sync Receipt Metadata'}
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

      <View
        style={[
          styles.brandFooterCard,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={styles.brandFooterBadge}>
          <Image
            source={require('../../assets/images/spendcare-logo.png')}
            style={styles.brandFooterLogo}
            resizeMode="contain"
          />
        </View>
        <View style={styles.brandFooterTextCol}>
          <Text style={[styles.brandFooterTitle, { color: colors.text }]}>SpendCare</Text>
          <Text style={[styles.brandFooterSub, { color: colors.textMuted }]}>
            Expense & Asset Maintenance Tracker • v1.0.0
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: spacing.lg,
    ...pageContentLayout,
  },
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
  themeChipText: { fontSize: 12, fontWeight: '700' },
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  selectText: { flex: 1, fontSize: 14, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalSheet: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '82%',
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  modalList: { flexGrow: 0 },
  modalCatBlock: { marginBottom: 12, gap: 6 },
  presetCatTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  modalOptionTitle: { fontSize: 13, fontWeight: '700' },
  modalOptionSub: { fontSize: 11, marginTop: 1 },
  swatchRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  swatchDot: { width: 12, height: 12, borderRadius: 6 },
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
  feedbackBanner: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  feedbackText: { fontSize: 13, fontWeight: '600' },
  brandFooterCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.md,
    marginTop: 4,
  },
  brandFooterBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#F2F7FF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  brandFooterLogo: {
    width: 36,
    height: 36,
  },
  brandFooterTextCol: {
    flex: 1,
  },
  brandFooterTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  brandFooterSub: {
    fontSize: 12,
    marginTop: 2,
  },
});

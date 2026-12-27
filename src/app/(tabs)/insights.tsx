import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../constants/currencies';
import { getAssetsWithOwnershipStats, getDueSoonSchedules } from '../../db/repositories/assetRepo';
import { CategorySpendRow, getMonthlyCategorySpend } from '../../db/repositories/expenseRepo';
import {
  RecurringBillRow,
  createRecurringBill,
  deleteRecurringBill,
  listRecurringBills,
  markRecurringBillPaid,
} from '../../db/repositories/recurringRepo';
import { useCurrency } from '../../hooks/useCurrency';
import { useAppTheme } from '../../hooks/useAppTheme';
import {
  exportExpensesCsv,
  exportFullBackupJson,
  pickAndRestoreBackupJson,
} from '../../services/exportService';
import {
  HouseholdInfo,
  subscribeHouseholdInfo,
} from '../../services/householdService';
import {
  SyncStatus,
  signInWithGoogle,
  signOutFirebase,
  subscribeSyncStatus,
  syncNow,
  updateUserProfile,
} from '../../services/syncService';
import { colors, pageContentLayout, radii, shadows, spacing, tabularNums } from '../../theme/tokens';
import { formatAuthError } from '../../utils/authErrors';
import {
  getDueStatus,
  getLocalDatePlusDays,
  getLocalDateStr,
  getLocalYearMonth,
  shiftYearMonth,
} from '../../utils/dates';
import { formatMoney, parseAmountToMinor } from '../../utils/money';

export default function InsightsScreen() {
  const router = useRouter();
  const currency = useCurrency();
  const { colors: themeColors } = useAppTheme();
  const [yearMonth, setYearMonth] = useState(() => getLocalYearMonth());

  const [categoryRows, setCategoryRows] = useState<CategorySpendRow[]>([]);
  const [repairWatch, setRepairWatch] = useState<
    { id: string; name: string; repair_minor: number; purchase_price_minor: number; ratioPct: number }[]
  >([]);
  const [queue, setQueue] = useState<
    { schedule_id: string; asset_id: string; asset_name: string; title: string; next_due_date: string | null }[]
  >([]);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState<
    'json' | 'csv' | 'restore' | 'sync' | 'auth' | 'profile' | null
  >(null);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    configured: false,
    googleConfigured: false,
    isOnline: true,
    isSyncing: false,
    uid: null,
    email: null,
    displayName: null,
    mobile: null,
    city: null,
    photoUrl: null,
    currency: currency.code,
    theme: 'system',
    pendingCount: 0,
    lastSyncedAt: null,
    lastError: null,
  });
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileMobile, setProfileMobile] = useState('');
  const [profileCurrency, setProfileCurrency] = useState<CurrencyCode>(currency.code);
  const [household, setHousehold] = useState<HouseholdInfo | null>(null);
  const [recurringBills, setRecurringBills] = useState<RecurringBillRow[]>([]);
  const [showAddBill, setShowAddBill] = useState(false);
  const [billTitle, setBillTitle] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billDueDate, setBillDueDate] = useState(() => getLocalDateStr());
  const [billInterval, setBillInterval] = useState('1');

  useEffect(() => {
    return subscribeHouseholdInfo(setHousehold);
  }, []);

  useEffect(() => {
    return subscribeSyncStatus((status) => {
      setSyncStatus(status);
      setProfileName((prev) => (editingProfile ? prev : status.displayName ?? ''));
      setProfileMobile((prev) => (editingProfile ? prev : status.mobile ?? ''));
      setProfileCurrency((prev) => (editingProfile ? prev : status.currency ?? currency.code));
    });
  }, [currency.code, editingProfile]);

  const loadInsights = useCallback(async () => {
    const todayStr = getLocalDateStr();
    const horizonDate = getLocalDatePlusDays(45);

    const [catBreakdown, assetsStats, upcomingRows, billRows] = await Promise.all([
      getMonthlyCategorySpend(yearMonth),
      getAssetsWithOwnershipStats(),
      getDueSoonSchedules(horizonDate, 500, todayStr),
      listRecurringBills().catch(() => [] as RecurringBillRow[]),
    ]);

    setCategoryRows(catBreakdown);
    setRecurringBills(billRows);

    const flagged = assetsStats
      .filter((a) => a.purchase_price_minor > 0 && a.repair_minor > 0)
      .map((a) => ({
        id: a.id,
        name: a.name,
        repair_minor: a.repair_minor,
        purchase_price_minor: a.purchase_price_minor,
        ratioPct: Math.round((a.repair_minor / a.purchase_price_minor) * 100),
      }))
      .filter((item) => item.ratioPct >= 40)
      .sort((a, b) => b.ratioPct - a.ratioPct);

    setRepairWatch(flagged);
    setQueue(upcomingRows);
  }, [yearMonth]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadInsights().catch(() => {
        if (active) setRefreshing(false);
      });
      return () => {
        active = false;
      };
    }, [loadInsights])
  );

  async function handleAddRecurringBill() {
    const amountMinor = parseAmountToMinor(billAmount);
    const intervalMonths = Number.parseInt(billInterval.trim() || '1', 10);
    if (!billTitle.trim() || amountMinor == null || amountMinor <= 0) {
      Alert.alert('Invalid bill', 'Enter a bill name and positive amount.');
      return;
    }
    try {
      await createRecurringBill({
        title: billTitle,
        amountMinor,
        intervalMonths: Number.isInteger(intervalMonths) && intervalMonths > 0 ? intervalMonths : 1,
        nextDueDate: billDueDate.trim(),
      });
      setBillTitle('');
      setBillAmount('');
      setShowAddBill(false);
      await loadInsights();
    } catch (err) {
      Alert.alert('Failed to add bill', err instanceof Error ? err.message : 'Unable to save bill.');
    }
  }

  async function handlePayRecurringBill(bill: RecurringBillRow) {
    try {
      const nextDue = await markRecurringBillPaid(bill, getLocalDateStr());
      await loadInsights();
      Alert.alert('Bill logged', `${bill.title} recorded as an expense. Next due: ${nextDue}`);
    } catch (err) {
      Alert.alert('Update failed', err instanceof Error ? err.message : 'Unable to log bill.');
    }
  }

  async function handleDeleteRecurringBill(billId: string) {
    try {
      await deleteRecurringBill(billId);
      await loadInsights();
    } catch (err) {
      Alert.alert('Delete failed', err instanceof Error ? err.message : 'Unable to delete bill.');
    }
  }

  async function onRefresh() {
    setRefreshing(true);
    try {
      await loadInsights();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleGoogleQuickSignIn() {
    setBusyAction('auth');
    try {
      await signInWithGoogle();
      await loadInsights();
    } catch (err) {
      const msg = formatAuthError(err, 'Unable to sign in with Google.');
      if (!msg.toLowerCase().includes('cancelled')) {
        Alert.alert('Google Sign-In failed', msg);
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveProfile() {
    setBusyAction('profile');
    try {
      await updateUserProfile({
        name: profileName,
        mobile: profileMobile,
        currency: profileCurrency,
      });
      setEditingProfile(false);
    } catch (err) {
      Alert.alert(
        'Profile update failed',
        err instanceof Error ? err.message : 'Unable to save profile details.'
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleQuickCurrencyChange(code: CurrencyCode) {
    setBusyAction('profile');
    try {
      await updateUserProfile({ currency: code });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncNow() {
    setBusyAction('sync');
    try {
      const res = await syncNow('manual');
      await loadInsights();
      if (res.status === 'offline') {
        Alert.alert('Offline', 'Changes stay queued locally and will sync when you are online.');
      } else if (res.status === 'error') {
        Alert.alert('Sync error', res.error ?? 'Unable to complete cloud sync.');
      } else if (res.status === 'synced') {
        Alert.alert('Sync complete', `Pushed ${res.pushed} and pulled ${res.pulled} records.`);
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSignOut() {
    setBusyAction('auth');
    try {
      await signOutFirebase();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExportJson() {
    setBusyAction('json');
    try {
      await exportFullBackupJson();
    } catch (err) {
      Alert.alert(
        'Backup export failed',
        err instanceof Error ? err.message : 'Unable to export JSON backup.'
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExportCsv() {
    setBusyAction('csv');
    try {
      await exportExpensesCsv();
    } catch (err) {
      Alert.alert(
        'CSV export failed',
        err instanceof Error ? err.message : 'Unable to export CSV ledger.'
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRestoreBackup() {
    setBusyAction('restore');
    try {
      const summary = await pickAndRestoreBackupJson();
      if (!summary) return;
      await loadInsights();
      Alert.alert(
        'Backup restored',
        `Imported ${summary.assets} assets, ${summary.schedules} schedules, and ${summary.expenses} expenses.`
      );
    } catch (err) {
      Alert.alert(
        'Restore failed',
        err instanceof Error ? err.message : 'Unable to restore backup file.'
      );
    } finally {
      setBusyAction(null);
    }
  }

  const maxCategoryMinor = useMemo(
    () => Math.max(1, ...categoryRows.map((r) => r.total_minor)),
    [categoryRows]
  );

  const totalCategoryMinor = useMemo(
    () => categoryRows.reduce((sum, r) => sum + r.total_minor, 0),
    [categoryRows]
  );
  const isCurrentMonth = yearMonth === getLocalYearMonth();
  const userInitial = (syncStatus.displayName || syncStatus.email || 'U')
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: themeColors.bg }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <Text style={[styles.heading, { color: themeColors.text }]}>Insights & Reminders</Text>

      <Text style={[styles.sectionTitle, { color: themeColors.text }]}>
        Repair-vs-Replace Watch
      </Text>
      {repairWatch.length === 0 ? (
        <View
          style={[
            styles.card,
            { backgroundColor: themeColors.surface, borderColor: themeColors.border },
          ]}
        >
          <Text style={[styles.muted, { color: themeColors.textSecondary }]}>
            No assets have exceeded 40% of their purchase price in cumulative repairs.
          </Text>
        </View>
      ) : (
        repairWatch.map((item) => (
          <Pressable
            key={item.id}
            style={styles.alertCard}
            onPress={() => router.push({ pathname: '/asset/[id]', params: { id: item.id } })}
          >
            <Text style={styles.alertTitle}>
              {item.name} — Repairs at {item.ratioPct}% of Purchase Price
            </Text>
            <Text style={styles.alertSub}>
              Repairs: {formatMoney(item.repair_minor)} vs. Purchase:{' '}
              {formatMoney(item.purchase_price_minor)}
            </Text>
          </Pressable>
        ))
      )}

      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: themeColors.text }]}>
          Spending by Category ({yearMonth})
        </Text>
        <View style={styles.monthStepper}>
          <Pressable
            accessibilityLabel="Previous month"
            style={styles.monthBtn}
            onPress={() => setYearMonth((m) => shiftYearMonth(m, -1))}
          >
            <Ionicons name="chevron-back" size={14} color={colors.textSecondary} />
          </Pressable>
          <Pressable
            accessibilityLabel="Next month"
            disabled={isCurrentMonth}
            style={[styles.monthBtn, isCurrentMonth && styles.monthBtnDisabled]}
            onPress={() => setYearMonth((m) => shiftYearMonth(m, 1))}
          >
            <Ionicons
              name="chevron-forward"
              size={14}
              color={isCurrentMonth ? colors.textSubtle : colors.textSecondary}
            />
          </Pressable>
        </View>
      </View>
      <View style={[styles.card, shadows.card]}>
        {categoryRows.length === 0 ? (
          <Text style={styles.muted}>Log expenses this month to see category breakdowns.</Text>
        ) : (
          categoryRows.map((row) => {
            const widthPct = Math.max(4, Math.round((row.total_minor / maxCategoryMinor) * 100));
            const sharePct =
              totalCategoryMinor > 0
                ? Math.round((row.total_minor / totalCategoryMinor) * 100)
                : 0;
            return (
              <View key={row.category_name ?? 'other'} style={styles.barBlock}>
                <View style={styles.barHeader}>
                  <Text style={styles.barLabel}>
                    {row.category_name ?? 'Other'}{' '}
                    <Text style={styles.barSharePct}>({sharePct}%)</Text>
                  </Text>
                  <Text style={styles.barValue}>{formatMoney(row.total_minor)}</Text>
                </View>
                <View style={styles.track}>
                  <View style={[styles.fill, { width: `${widthPct}%` }]} />
                </View>
              </View>
            );
          })
        )}
      </View>

      <Text style={[styles.sectionTitle, { color: themeColors.text }]}>
        Upcoming Reminders (Next 45 Days)
      </Text>
      {queue.length === 0 ? (
        <View
          style={[
            styles.card,
            { backgroundColor: themeColors.surface, borderColor: themeColors.border },
          ]}
        >
          <Text style={[styles.muted, { color: themeColors.textSecondary }]}>
            No upcoming maintenance or renewal alerts in this window.
          </Text>
        </View>
      ) : (
        queue.map((item) => {
          const dueStatus = getDueStatus(item.next_due_date);
          const isUrgent =
            dueStatus?.kind === 'overdue' || dueStatus?.kind === 'due_today';
          return (
            <Pressable
              key={item.schedule_id}
              style={styles.queueRow}
              onPress={() =>
                router.push({
                  pathname: '/expense/add',
                  params: {
                    preselectedAssetId: item.asset_id,
                    preselectedScheduleId: item.schedule_id,
                  },
                })
              }
            >
              <View style={styles.queueLeft}>
                <Text style={styles.queueTitle}>
                  {item.asset_name} · {item.title}
                </Text>
                <View style={styles.queueMetaRow}>
                  <Text style={styles.queueDate}>
                    Due: {item.next_due_date ?? 'Mileage threshold'}
                  </Text>
                  {dueStatus ? (
                    <Text
                      style={[
                        styles.queueStatusText,
                        isUrgent ? styles.queueStatusUrgent : styles.queueStatusSoon,
                      ]}
                    >
                      {dueStatus.label}
                    </Text>
                  ) : null}
                </View>
              </View>
              <Text style={[styles.queueCta, { color: themeColors.accent }]}>Log →</Text>
            </Pressable>
          );
        })
      )}

      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { marginTop: 0, marginBottom: 0 }]}>
          Recurring Bills & Subscriptions
        </Text>
        <Pressable onPress={() => setShowAddBill((prev) => !prev)}>
          <Text style={styles.addLinkText}>{showAddBill ? 'Cancel' : '+ Add Bill'}</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        {showAddBill ? (
          <View style={styles.billForm}>
            <TextInput
              style={styles.authInput}
              value={billTitle}
              onChangeText={setBillTitle}
              placeholder="Bill name (e.g. Broadband, Rent, EMI)"
            />
            <View style={styles.billFormRow}>
              <TextInput
                style={[styles.authInput, { flex: 1 }]}
                value={billAmount}
                onChangeText={setBillAmount}
                placeholder="Amount"
                keyboardType="decimal-pad"
              />
              <TextInput
                style={[styles.authInput, { width: 84 }]}
                value={billInterval}
                onChangeText={setBillInterval}
                placeholder="Months"
                keyboardType="number-pad"
              />
            </View>
            <TextInput
              style={styles.authInput}
              value={billDueDate}
              onChangeText={setBillDueDate}
              placeholder="Next due date (YYYY-MM-DD)"
            />
            <Pressable style={styles.billAddBtn} onPress={handleAddRecurringBill}>
              <Text style={styles.billAddBtnText}>Save Recurring Bill</Text>
            </Pressable>
          </View>
        ) : null}

        {recurringBills.length === 0 ? (
          <Text style={styles.muted}>
            Track rent, EMIs, broadband, or subscriptions and log them in one tap.
          </Text>
        ) : (
          recurringBills.map((bill) => (
            <View key={bill.id} style={styles.billRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.queueTitle}>{bill.title}</Text>
                <Text style={styles.queueDate}>
                  {formatMoney(bill.amount_minor)} · Every {bill.interval_months} mo · Due {bill.next_due_date}
                </Text>
              </View>
              <Pressable
                style={styles.billPayBtn}
                onPress={() => handlePayRecurringBill(bill)}
              >
                <Text style={styles.billPayBtnText}>Paid</Text>
              </Pressable>
              <Pressable
                accessibilityLabel={`Delete ${bill.title}`}
                style={styles.billDelBtn}
                onPress={() => handleDeleteRecurringBill(bill.id)}
              >
                <Ionicons name="trash-outline" size={16} color={colors.dangerText} />
              </Pressable>
            </View>
          ))
        )}
      </View>

      <Text style={[styles.sectionTitle, { color: themeColors.text }]}>
        Cloud Sync (Firebase)
      </Text>
      <View
        style={[
          styles.card,
          { backgroundColor: themeColors.surface, borderColor: themeColors.border },
        ]}
      >
        <View style={styles.syncHeaderRow}>
          <View
            style={[
              styles.statusPill,
              syncStatus.isOnline ? styles.statusOnline : styles.statusOffline,
            ]}
          >
            <Text
              style={[
                styles.statusPillText,
                syncStatus.isOnline ? styles.statusOnlineText : styles.statusOfflineText,
              ]}
            >
              {syncStatus.isOnline ? 'Online' : 'Offline'}
            </Text>
          </View>
          <Text style={styles.syncMeta}>
            Pending changes: {syncStatus.pendingCount}
            {syncStatus.lastSyncedAt
              ? ` · Last synced ${syncStatus.lastSyncedAt.slice(0, 16).replace('T', ' ')}`
              : ''}
          </Text>
        </View>

        <Pressable
          style={[
            styles.householdRow,
            { backgroundColor: themeColors.surfaceMuted, borderColor: themeColors.border },
          ]}
          onPress={() => router.push('/settings')}
        >
          <Ionicons name="people-outline" size={16} color={themeColors.accentStrong} />
          <Text style={[styles.householdRowText, { color: themeColors.text }]}>
            {household
              ? `Household: ${household.name} · ${household.inviteCode}`
              : 'Family Sharing: Not set up yet'}
          </Text>
          <Text style={[styles.householdRowCta, { color: themeColors.accentStrong }]}>
            {household ? 'Manage →' : 'Set up →'}
          </Text>
        </Pressable>

        {!syncStatus.configured ? (
          <Text style={styles.muted}>
            Firebase SDK config is not set yet. Local SQLite storage works offline; add
            EXPO_PUBLIC_FIREBASE_* keys in .env to enable cloud sync.
          </Text>
        ) : syncStatus.uid ? (
          <View style={styles.backupActions}>
            <View style={styles.profileHeader}>
              {syncStatus.photoUrl ? (
                <Image source={{ uri: syncStatus.photoUrl }} style={styles.avatarPhoto} />
              ) : (
                <View style={styles.avatarCircle}>
                  <Text style={styles.avatarText}>{userInitial}</Text>
                </View>
              )}
              <View style={styles.profileInfo}>
                <Text style={styles.signedInText}>
                  Signed in as{' '}
                  {syncStatus.displayName
                    ? `${syncStatus.displayName} (${syncStatus.email ?? syncStatus.uid})`
                    : syncStatus.email ?? syncStatus.uid}
                </Text>
                <Text style={styles.profileMeta}>
                  Mobile: {syncStatus.mobile ?? 'Not added'}
                  {syncStatus.city ? ` · ${syncStatus.city}` : ''} · Currency:{' '}
                  {syncStatus.currency ?? currency.code}
                </Text>
              </View>
            </View>
            {syncStatus.lastError ? (
              <Text style={styles.syncErrorText}>Last error: {syncStatus.lastError}</Text>
            ) : null}

            {editingProfile ? (
              <View style={styles.profileEditor}>
                <TextInput
                  style={styles.authInput}
                  value={profileName}
                  onChangeText={setProfileName}
                  placeholder="Full Name"
                  autoCapitalize="words"
                />
                <TextInput
                  style={styles.authInput}
                  value={profileMobile}
                  onChangeText={setProfileMobile}
                  placeholder="Mobile Number"
                  keyboardType="phone-pad"
                />
                <View style={styles.currencyRow}>
                  {SUPPORTED_CURRENCIES.map((item) => {
                    const active = profileCurrency === item.code;
                    return (
                      <Pressable
                        key={item.code}
                        style={[styles.currencyChip, active && styles.currencyChipActive]}
                        onPress={() => setProfileCurrency(item.code)}
                      >
                        <Text
                          style={[
                            styles.currencyChipText,
                            active && styles.currencyChipTextActive,
                          ]}
                        >
                          {item.code} ({item.symbol.trim()})
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.twoActionRow}>
                  <Pressable
                    style={[styles.backupBtnSecondary, styles.halfBtn]}
                    disabled={busyAction !== null}
                    onPress={() => setEditingProfile(false)}
                  >
                    <Text style={styles.backupBtnSecondaryText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.backupBtnPrimary, styles.halfBtn]}
                    disabled={busyAction !== null}
                    onPress={handleSaveProfile}
                  >
                    <Text style={styles.backupBtnPrimaryText}>
                      {busyAction === 'profile' ? 'Saving...' : 'Save Profile'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable
                style={styles.backupBtnSecondary}
                disabled={busyAction !== null}
                onPress={() => {
                  setProfileName(syncStatus.displayName ?? '');
                  setProfileMobile(syncStatus.mobile ?? '');
                  setProfileCurrency(syncStatus.currency ?? currency.code);
                  setEditingProfile(true);
                }}
              >
                <Text style={styles.backupBtnSecondaryText}>Edit Profile & Currency</Text>
              </Pressable>
            )}

            <Pressable
              style={[styles.backupBtnPrimary, { backgroundColor: themeColors.accent }]}
              disabled={busyAction !== null || syncStatus.isSyncing}
              onPress={handleSyncNow}
            >
              <Text style={[styles.backupBtnPrimaryText, { color: themeColors.textOnDark }]}>
                {syncStatus.isSyncing || busyAction === 'sync' ? 'Syncing...' : 'Sync Now'}
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.backupBtnSecondary,
                {
                  backgroundColor: themeColors.surfaceMuted,
                  borderWidth: 1,
                  borderColor: themeColors.border,
                },
              ]}
              disabled={busyAction !== null}
              onPress={handleSignOut}
            >
              <Text style={[styles.backupBtnSecondaryText, { color: themeColors.text }]}>
                Sign Out
              </Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.backupActions}>
            <Text style={[styles.backupSub, { color: themeColors.textSecondary }]}>
              Sign in or create an account to automatically sync your local SQLite ledger and
              currency preference across devices.
            </Text>
            <View style={styles.twoActionRow}>
              <Pressable
                style={[
                  styles.backupBtnPrimary,
                  styles.halfBtn,
                  { backgroundColor: themeColors.accent },
                ]}
                disabled={busyAction !== null}
                onPress={() => router.push('/auth/sign-in')}
              >
                <Text style={[styles.backupBtnPrimaryText, { color: themeColors.textOnDark }]}>
                  Sign In
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.backupBtnSecondary,
                  styles.halfBtn,
                  {
                    backgroundColor: themeColors.surfaceMuted,
                    borderWidth: 1,
                    borderColor: themeColors.border,
                  },
                ]}
                disabled={busyAction !== null}
                onPress={() => router.push('/auth/sign-up')}
              >
                <Text style={[styles.backupBtnSecondaryText, { color: themeColors.text }]}>
                  Sign Up
                </Text>
              </Pressable>
            </View>
            <Pressable
              style={[
                styles.googleQuickBtn,
                {
                  backgroundColor: themeColors.surface,
                  borderColor: themeColors.border,
                },
              ]}
              disabled={busyAction !== null}
              onPress={handleGoogleQuickSignIn}
            >
              <Text style={styles.googleBadge}>G</Text>
              <Text style={[styles.googleQuickBtnText, { color: themeColors.text }]}>
                {busyAction === 'auth' ? 'Connecting Google...' : 'Continue with Google'}
              </Text>
            </Pressable>

            <Text style={[styles.currencyLabel, { color: themeColors.textSecondary }]}>
              Display Currency
            </Text>
            <View style={styles.currencyRow}>
              {SUPPORTED_CURRENCIES.map((item) => {
                const active = currency.code === item.code;
                return (
                  <Pressable
                    key={item.code}
                    style={[
                      styles.currencyChip,
                      {
                        backgroundColor: active ? themeColors.accent : themeColors.surfaceMuted,
                        borderColor: active ? themeColors.accent : themeColors.border,
                      },
                    ]}
                    disabled={busyAction !== null}
                    onPress={() => handleQuickCurrencyChange(item.code)}
                  >
                    <Text
                      style={[
                        styles.currencyChipText,
                        { color: active ? themeColors.textOnDark : themeColors.textSecondary },
                      ]}
                    >
                      {item.code} ({item.symbol.trim()})
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      </View>

      <Text style={[styles.sectionTitle, { color: themeColors.text }]}>Data & Backup</Text>
      <View
        style={[
          styles.card,
          { backgroundColor: themeColors.surface, borderColor: themeColors.border },
        ]}
      >
        <Text style={[styles.backupSub, { color: themeColors.textSecondary }]}>
          Keep offline backups of your ledger, asset templates, and schedules or export a CSV for
          spreadsheets.
        </Text>
        <View style={styles.backupActions}>
          <Pressable
            style={[styles.backupBtnPrimary, { backgroundColor: themeColors.accent }]}
            disabled={busyAction !== null}
            onPress={handleExportJson}
          >
            <Text style={[styles.backupBtnPrimaryText, { color: themeColors.textOnDark }]}>
              {busyAction === 'json' ? 'Exporting JSON...' : 'Export JSON Backup'}
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.backupBtnSecondary,
              {
                backgroundColor: themeColors.surfaceMuted,
                borderWidth: 1,
                borderColor: themeColors.border,
              },
            ]}
            disabled={busyAction !== null}
            onPress={handleExportCsv}
          >
            <Text style={[styles.backupBtnSecondaryText, { color: themeColors.text }]}>
              {busyAction === 'csv' ? 'Exporting CSV...' : 'Export CSV Ledger'}
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.backupBtnSecondary,
              {
                backgroundColor: themeColors.surfaceMuted,
                borderWidth: 1,
                borderColor: themeColors.border,
              },
            ]}
            disabled={busyAction !== null}
            onPress={handleRestoreBackup}
          >
            <Text style={[styles.backupBtnSecondaryText, { color: themeColors.text }]}>
              {busyAction === 'restore' ? 'Restoring...' : 'Restore Backup'}
            </Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, paddingBottom: 44, ...pageContentLayout },
  heading: { fontSize: 22, fontWeight: '800', color: colors.text, marginBottom: spacing.md },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  monthStepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  monthBtn: {
    width: 28,
    height: 28,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthBtnDisabled: { opacity: 0.45 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
  },
  alertCard: {
    backgroundColor: colors.dangerBg,
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    marginBottom: 10,
  },
  alertTitle: { fontSize: 13, fontWeight: '700', color: colors.dangerText },
  alertSub: { fontSize: 12, color: '#7F1D1D', marginTop: 4 },
  muted: { fontSize: 13, color: colors.textMuted },
  barBlock: { marginBottom: spacing.md },
  barHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 },
  barLabel: { fontSize: 13, fontWeight: '600', color: '#1E293B' },
  barSharePct: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  barValue: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    fontVariant: [...tabularNums],
  },
  track: { height: 8, backgroundColor: colors.border, borderRadius: 6, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.accent, borderRadius: 6 },
  queueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  queueLeft: { flex: 1, paddingRight: 10 },
  queueTitle: { fontSize: 13, fontWeight: '700', color: colors.text },
  queueMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  queueDate: { fontSize: 12, color: colors.textMuted },
  queueStatusText: {
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  queueStatusUrgent: { backgroundColor: colors.dangerBg, color: colors.dangerText },
  queueStatusSoon: { backgroundColor: colors.accentSoft, color: colors.accentStrong },
  queueCta: { fontSize: 13, fontWeight: '700', color: colors.accent },
  syncHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: 10,
    flexWrap: 'wrap',
  },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radii.pill },
  statusOnline: { backgroundColor: colors.accentSoft },
  statusOffline: { backgroundColor: colors.warningSoft },
  statusPillText: { fontSize: 11, fontWeight: '700' },
  statusOnlineText: { color: colors.accentStrong },
  statusOfflineText: { color: colors.warningText },
  syncMeta: { fontSize: 11, color: colors.textSecondary, flex: 1 },
  householdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 10,
    paddingVertical: 9,
    marginBottom: 10,
  },
  householdRowText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  householdRowCta: {
    fontSize: 12,
    fontWeight: '700',
  },
  addLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.accentStrong,
  },
  billForm: {
    gap: 8,
    marginBottom: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  billFormRow: {
    flexDirection: 'row',
    gap: 8,
  },
  billAddBtn: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 10,
    alignItems: 'center',
  },
  billAddBtnText: {
    color: colors.textOnDark,
    fontSize: 13,
    fontWeight: '700',
  },
  billRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceTint,
  },
  billPayBtn: {
    backgroundColor: colors.accentSoft,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  billPayBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.accentStrong,
  },
  billDelBtn: {
    padding: 6,
  },
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: radii.pill,
    backgroundColor: colors.heroBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPhoto: {
    width: 38,
    height: 38,
    borderRadius: radii.pill,
  },
  avatarText: { color: colors.textOnDark, fontSize: 15, fontWeight: '800' },
  profileInfo: { flex: 1 },
  signedInText: { fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 2 },
  profileMeta: { fontSize: 12, color: colors.textSecondary },
  syncErrorText: { fontSize: 12, color: colors.dangerText, marginBottom: 4 },
  profileEditor: { gap: spacing.sm, marginTop: 4, marginBottom: 4 },
  twoActionRow: { flexDirection: 'row', gap: spacing.sm },
  halfBtn: { flex: 1 },
  googleQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingVertical: 11,
  },
  googleBadge: { fontSize: 15, fontWeight: '800', color: '#EA4335' },
  googleQuickBtnText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  currencyLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginTop: 4 },
  currencyRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  currencyChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  currencyChipActive: { backgroundColor: colors.heroBg, borderColor: colors.heroBg },
  currencyChipText: { fontSize: 11, fontWeight: '600', color: '#334155' },
  currencyChipTextActive: { color: colors.textOnDark, fontWeight: '700' },
  authInput: {
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: colors.text,
  },
  backupSub: { fontSize: 12, color: colors.textSecondary, marginBottom: 8, lineHeight: 18 },
  backupActions: { gap: spacing.sm },
  backupBtnPrimary: {
    backgroundColor: colors.heroBg,
    paddingVertical: 12,
    borderRadius: radii.md,
    alignItems: 'center',
  },
  backupBtnPrimaryText: { color: colors.textOnDark, fontSize: 13, fontWeight: '700' },
  backupBtnSecondary: {
    backgroundColor: colors.surfaceTint,
    paddingVertical: 12,
    borderRadius: radii.md,
    alignItems: 'center',
  },
  backupBtnSecondaryText: { color: colors.text, fontSize: 13, fontWeight: '700' },
});

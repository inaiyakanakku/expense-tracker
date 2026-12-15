import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { getDb } from '../../db/client';
import { getAssetsWithOwnershipStats, getDueSoonSchedules } from '../../db/repositories/assetRepo';
import {
  exportExpensesCsv,
  exportFullBackupJson,
  pickAndRestoreBackupJson,
} from '../../services/exportService';
import {
  SyncStatus,
  signInWithEmail,
  signOutFirebase,
  signUpWithEmail,
  subscribeSyncStatus,
  syncNow,
} from '../../services/syncService';
import { getLocalDatePlusDays, getLocalDateStr, getLocalYearMonth } from '../../utils/dates';
import { formatInr } from '../../utils/money';

interface CategorySpendRow {
  category_name: string | null;
  total_minor: number;
}

export default function InsightsScreen() {
  const router = useRouter();
  const [yearMonth, setYearMonth] = useState(() => getLocalYearMonth());

  const [categoryRows, setCategoryRows] = useState<CategorySpendRow[]>([]);
  const [repairWatch, setRepairWatch] = useState<
    { id: string; name: string; repair_minor: number; purchase_price_minor: number; ratioPct: number }[]
  >([]);
  const [queue, setQueue] = useState<
    { schedule_id: string; asset_id: string; asset_name: string; title: string; next_due_date: string | null }[]
  >([]);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState<'json' | 'csv' | 'restore' | 'sync' | 'auth' | null>(null);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    configured: false,
    isOnline: true,
    isSyncing: false,
    uid: null,
    email: null,
    pendingCount: 0,
    lastSyncedAt: null,
    lastError: null,
  });
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [isSignUpMode, setIsSignUpMode] = useState(false);

  useEffect(() => {
    return subscribeSyncStatus(setSyncStatus);
  }, []);

  const loadInsights = useCallback(async () => {
    const currentYearMonth = getLocalYearMonth();
    const todayStr = getLocalDateStr();
    const horizonDate = getLocalDatePlusDays(45);
    setYearMonth(currentYearMonth);

    const db = await getDb();

    const [catBreakdown, assetsStats, upcomingRows] = await Promise.all([
      db.getAllAsync<CategorySpendRow>(
        `SELECT c.name AS category_name, COALESCE(SUM(e.amount_minor), 0) AS total_minor
         FROM expenses e
         LEFT JOIN categories c ON c.id = e.category_id
         WHERE e.expense_date LIKE ? || '%'
         GROUP BY e.category_id, c.name
         ORDER BY total_minor DESC`,
        [currentYearMonth]
      ),
      getAssetsWithOwnershipStats(),
      getDueSoonSchedules(horizonDate, 500, todayStr),
    ]);

    setCategoryRows(catBreakdown);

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
  }, []);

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

  async function onRefresh() {
    setRefreshing(true);
    try {
      await loadInsights();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleAuthSubmit() {
    if (!emailInput.trim() || passwordInput.length < 6) {
      Alert.alert('Invalid credentials', 'Enter a valid email and at least 6 characters.');
      return;
    }
    setBusyAction('auth');
    try {
      if (isSignUpMode) {
        await signUpWithEmail(emailInput, passwordInput);
      } else {
        await signInWithEmail(emailInput, passwordInput);
      }
      setPasswordInput('');
      await loadInsights();
    } catch (err) {
      Alert.alert(
        isSignUpMode ? 'Sign-up failed' : 'Sign-in failed',
        err instanceof Error ? err.message : 'Unable to authenticate with Firebase.'
      );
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

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <Text style={styles.heading}>Insights & Reminders</Text>

      <Text style={styles.sectionTitle}>Repair-vs-Replace Watch</Text>
      {repairWatch.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.muted}>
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
              Repairs: {formatInr(item.repair_minor)} vs. Purchase:{' '}
              {formatInr(item.purchase_price_minor)}
            </Text>
          </Pressable>
        ))
      )}

      <Text style={styles.sectionTitle}>Spending by Category ({yearMonth})</Text>
      <View style={styles.card}>
        {categoryRows.length === 0 ? (
          <Text style={styles.muted}>Log expenses this month to see category breakdowns.</Text>
        ) : (
          categoryRows.map((row) => {
            const widthPct = Math.max(4, Math.round((row.total_minor / maxCategoryMinor) * 100));
            return (
              <View key={row.category_name ?? 'other'} style={styles.barBlock}>
                <View style={styles.barHeader}>
                  <Text style={styles.barLabel}>{row.category_name ?? 'Other'}</Text>
                  <Text style={styles.barValue}>{formatInr(row.total_minor)}</Text>
                </View>
                <View style={styles.track}>
                  <View style={[styles.fill, { width: `${widthPct}%` }]} />
                </View>
              </View>
            );
          })
        )}
      </View>

      <Text style={styles.sectionTitle}>Upcoming Reminders (Next 45 Days)</Text>
      {queue.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.muted}>No upcoming maintenance or renewal alerts in this window.</Text>
        </View>
      ) : (
        queue.map((item) => (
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
              <Text style={styles.queueDate}>Due: {item.next_due_date ?? 'Mileage threshold'}</Text>
            </View>
            <Text style={styles.queueCta}>Log →</Text>
          </Pressable>
        ))
      )}

      <Text style={styles.sectionTitle}>Cloud Sync (Firebase)</Text>
      <View style={styles.card}>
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

        {!syncStatus.configured ? (
          <Text style={styles.muted}>
            Firebase SDK config is not set yet. Local SQLite storage works offline; add
            EXPO_PUBLIC_FIREBASE_* keys in .env to enable cloud sync.
          </Text>
        ) : syncStatus.uid ? (
          <View style={styles.backupActions}>
            <Text style={styles.signedInText}>Signed in as {syncStatus.email ?? syncStatus.uid}</Text>
            {syncStatus.lastError ? (
              <Text style={styles.syncErrorText}>Last error: {syncStatus.lastError}</Text>
            ) : null}
            <Pressable
              style={styles.backupBtnPrimary}
              disabled={busyAction !== null || syncStatus.isSyncing}
              onPress={handleSyncNow}
            >
              <Text style={styles.backupBtnPrimaryText}>
                {syncStatus.isSyncing || busyAction === 'sync' ? 'Syncing...' : 'Sync Now'}
              </Text>
            </Pressable>
            <Pressable
              style={styles.backupBtnSecondary}
              disabled={busyAction !== null}
              onPress={handleSignOut}
            >
              <Text style={styles.backupBtnSecondaryText}>Sign Out</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.backupActions}>
            <Text style={styles.backupSub}>
              Sign in to automatically sync your local SQLite ledger across devices whenever you
              are online.
            </Text>
            <TextInput
              style={styles.authInput}
              value={emailInput}
              onChangeText={setEmailInput}
              placeholder="Email"
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <TextInput
              style={styles.authInput}
              value={passwordInput}
              onChangeText={setPasswordInput}
              placeholder="Password (min 6 chars)"
              secureTextEntry
            />
            <Pressable
              style={styles.backupBtnPrimary}
              disabled={busyAction !== null}
              onPress={handleAuthSubmit}
            >
              <Text style={styles.backupBtnPrimaryText}>
                {busyAction === 'auth'
                  ? 'Please wait...'
                  : isSignUpMode
                  ? 'Create Sync Account'
                  : 'Sign In & Sync'}
              </Text>
            </Pressable>
            <Pressable
              style={styles.switchModeBtn}
              onPress={() => setIsSignUpMode((prev) => !prev)}
            >
              <Text style={styles.switchModeText}>
                {isSignUpMode ? 'Already have an account? Sign In' : 'New user? Create Account'}
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      <Text style={styles.sectionTitle}>Data & Backup</Text>
      <View style={styles.card}>
        <Text style={styles.backupSub}>
          Keep offline backups of your ledger, asset templates, and schedules or export a CSV for
          spreadsheets.
        </Text>
        <View style={styles.backupActions}>
          <Pressable
            style={styles.backupBtnPrimary}
            disabled={busyAction !== null}
            onPress={handleExportJson}
          >
            <Text style={styles.backupBtnPrimaryText}>
              {busyAction === 'json' ? 'Exporting JSON...' : 'Export JSON Backup'}
            </Text>
          </Pressable>
          <Pressable
            style={styles.backupBtnSecondary}
            disabled={busyAction !== null}
            onPress={handleExportCsv}
          >
            <Text style={styles.backupBtnSecondaryText}>
              {busyAction === 'csv' ? 'Exporting CSV...' : 'Export CSV Ledger'}
            </Text>
          </Pressable>
          <Pressable
            style={styles.backupBtnSecondary}
            disabled={busyAction !== null}
            onPress={handleRestoreBackup}
          >
            <Text style={styles.backupBtnSecondaryText}>
              {busyAction === 'restore' ? 'Restoring...' : 'Restore Backup'}
            </Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 16, paddingBottom: 40 },
  heading: { fontSize: 20, fontWeight: '700', color: '#0F172A', marginBottom: 12 },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 8,
    marginBottom: 8,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 12,
  },
  alertCard: {
    backgroundColor: '#FEF2F2',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    marginBottom: 10,
  },
  alertTitle: { fontSize: 13, fontWeight: '700', color: '#991B1B' },
  alertSub: { fontSize: 12, color: '#7F1D1D', marginTop: 4 },
  muted: { fontSize: 13, color: '#64748B' },
  barBlock: { marginBottom: 12 },
  barHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  barLabel: { fontSize: 13, fontWeight: '600', color: '#1E293B' },
  barValue: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  track: { height: 8, backgroundColor: '#E2E8F0', borderRadius: 6, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: '#0D9488', borderRadius: 6 },
  queueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 8,
  },
  queueLeft: { flex: 1, paddingRight: 10 },
  queueTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  queueDate: { fontSize: 12, color: '#64748B', marginTop: 2 },
  queueCta: { fontSize: 13, fontWeight: '700', color: '#0D9488' },
  syncHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    flexWrap: 'wrap',
  },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  statusOnline: { backgroundColor: '#CCFBF1' },
  statusOffline: { backgroundColor: '#FEF3C7' },
  statusPillText: { fontSize: 11, fontWeight: '700' },
  statusOnlineText: { color: '#0F766E' },
  statusOfflineText: { color: '#92400E' },
  syncMeta: { fontSize: 11, color: '#475569', flex: 1 },
  signedInText: { fontSize: 13, fontWeight: '600', color: '#0F172A', marginBottom: 4 },
  syncErrorText: { fontSize: 12, color: '#991B1B', marginBottom: 4 },
  authInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: '#0F172A',
  },
  switchModeBtn: { alignItems: 'center', paddingVertical: 6 },
  switchModeText: { fontSize: 12, fontWeight: '600', color: '#0D9488' },
  backupSub: { fontSize: 12, color: '#475569', marginBottom: 8, lineHeight: 18 },
  backupActions: { gap: 8 },
  backupBtnPrimary: {
    backgroundColor: '#0F172A',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  backupBtnPrimaryText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  backupBtnSecondary: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  backupBtnSecondaryText: { color: '#0F172A', fontSize: 13, fontWeight: '700' },
});

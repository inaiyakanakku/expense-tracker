import React, { useCallback, useState } from 'react';
import {
  Alert,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AssetDetailRow,
  AssetScheduleRow,
  AssetTimelineExpenseRow,
  archiveAsset,
  deactivateSchedule,
  getAssetDetailBundle,
  snoozeScheduleByDays,
} from '../../db/repositories/assetRepo';
import { exportAssetServiceReportPdf } from '../../services/exportService';
import { useCurrency } from '../../hooks/useCurrency';
import { formatInr } from '../../utils/money';

export default function AssetDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  useCurrency();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [asset, setAsset] = useState<AssetDetailRow | null>(null);
  const [schedules, setSchedules] = useState<AssetScheduleRow[]>([]);
  const [history, setHistory] = useState<AssetTimelineExpenseRow[]>([]);
  const [exportingPdf, setExportingPdf] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    const bundle = await getAssetDetailBundle(id);
    setAsset(bundle.asset);
    setSchedules(bundle.schedules);
    setHistory(bundle.history);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      loadDetail().catch(() => {});
    }, [loadDetail])
  );

  async function handleSnoozeSchedule(scheduleId: string) {
    try {
      await snoozeScheduleByDays(scheduleId, 7);
      await loadDetail();
    } catch (err) {
      Alert.alert(
        'Snooze failed',
        err instanceof Error ? err.message : 'Unable to snooze schedule.'
      );
    }
  }

  function handleRemoveSchedule(schedule: AssetScheduleRow) {
    Alert.alert(
      'Remove Schedule',
      `Deactivate "${schedule.title}" reminder for this asset?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await deactivateSchedule(schedule.id);
              await loadDetail();
            } catch (err) {
              Alert.alert(
                'Remove failed',
                err instanceof Error ? err.message : 'Unable to remove schedule.'
              );
            }
          },
        },
      ]
    );
  }

  function handleArchiveAsset() {
    if (!asset) return;
    Alert.alert(
      'Archive Asset',
      `Archive "${asset.name}"? Its expense history stays in your ledger, and its reminders will stop.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: async () => {
            try {
              await archiveAsset(asset.id);
              router.back();
            } catch (err) {
              Alert.alert(
                'Archive failed',
                err instanceof Error ? err.message : 'Unable to archive asset.'
              );
            }
          },
        },
      ]
    );
  }

  async function handleExportPdf() {
    if (!asset) return;
    setExportingPdf(true);
    try {
      await exportAssetServiceReportPdf(asset.id);
    } catch (err) {
      Alert.alert(
        'Export failed',
        err instanceof Error ? err.message : 'Unable to generate PDF service report.'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  if (!asset) {
    return (
      <View style={styles.centered}>
        <Text style={styles.mutedText}>Loading asset details...</Text>
      </View>
    );
  }

  const runningSpendMinor = history.reduce((sum, item) => sum + item.amount_minor, 0);
  const totalOwnershipMinor = asset.purchase_price_minor + runningSpendMinor;

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.heroCard}>
          <View style={styles.heroHeaderRow}>
            <View style={styles.heroTitleCol}>
              <Text style={styles.assetName}>{asset.name}</Text>
              <Text style={styles.metaSub}>
                {[asset.brand, asset.model, asset.identifier_code].filter(Boolean).join(' · ') ||
                  asset.asset_type.replace('_', ' ')}
              </Text>
            </View>
            <View style={styles.heroActionGroup}>
              <Pressable
                style={styles.heroMiniBtn}
                onPress={() =>
                  router.push({ pathname: '/asset/edit', params: { id: asset.id } })
                }
              >
                <Text style={styles.heroMiniBtnText}>Edit</Text>
              </Pressable>
              <Pressable
                style={[styles.heroMiniBtn, styles.heroArchiveBtn]}
                onPress={handleArchiveAsset}
              >
                <Text style={styles.heroArchiveText}>Archive</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.statsGrid}>
            <View style={styles.statCell}>
              <Text style={styles.statLabel}>Running Spend</Text>
              <Text style={styles.statValue}>{formatInr(runningSpendMinor)}</Text>
            </View>
            <View style={styles.statCell}>
              <Text style={styles.statLabel}>Total Ownership</Text>
              <Text style={styles.statValue}>{formatInr(totalOwnershipMinor)}</Text>
            </View>
            <View style={styles.statCell}>
              <Text style={styles.statLabel}>Warranty Ends</Text>
              <Text style={styles.statValue}>{asset.warranty_expires_on ?? '—'}</Text>
            </View>
            <View style={styles.statCell}>
              <Text style={styles.statLabel}>Odometer</Text>
              <Text style={styles.statValue}>
                {asset.current_odometer_km != null
                  ? `${asset.current_odometer_km.toLocaleString()} km`
                  : '—'}
              </Text>
            </View>
          </View>

          {asset.service_vendor_phone ? (
            <Pressable
              style={styles.vendorRow}
              onPress={() => Linking.openURL(`tel:${asset.service_vendor_phone}`)}
            >
              <Text style={styles.vendorText}>
                Service Contact: {asset.service_vendor_name ?? 'Technician'} (
                {asset.service_vendor_phone}) — Tap to Call
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            style={styles.exportPdfBtn}
            disabled={exportingPdf}
            onPress={handleExportPdf}
          >
            <Text style={styles.exportPdfBtnText}>
              {exportingPdf ? 'Generating Service PDF...' : 'Export Service Report (PDF)'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Maintenance & Renewal Schedules</Text>
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/asset/schedule-new',
                params: { assetId: asset.id, assetName: asset.name },
              })
            }
          >
            <Text style={styles.addScheduleLink}>+ Custom Schedule</Text>
          </Pressable>
        </View>

        {schedules.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.mutedText}>No active schedules yet.</Text>
          </View>
        ) : (
          schedules.map((sched) => (
            <View key={sched.id} style={styles.scheduleCard}>
              <View style={styles.scheduleTop}>
                <Text style={styles.scheduleTitle}>{sched.title}</Text>
                <Text style={styles.scheduleDue}>
                  {sched.next_due_date ? `Next: ${sched.next_due_date}` : 'Mileage-based'}
                </Text>
              </View>
              <Text style={styles.scheduleSub}>
                Last done: {sched.last_completed_on ?? 'Not logged'}
                {sched.next_due_km != null
                  ? ` · Target: ${sched.next_due_km.toLocaleString()} km`
                  : ''}
                {sched.snoozed_until ? ` · Snoozed until ${sched.snoozed_until}` : ''}
              </Text>
              <View style={styles.actionRow}>
                <Pressable
                  style={styles.logBtn}
                  onPress={() =>
                    router.push({
                      pathname: '/expense/add',
                      params: {
                        preselectedAssetId: asset.id,
                        preselectedScheduleId: sched.id,
                      },
                    })
                  }
                >
                  <Text style={styles.logBtnText}>Log Expense & Reset</Text>
                </Pressable>
                <Pressable style={styles.snoozeBtn} onPress={() => handleSnoozeSchedule(sched.id)}>
                  <Text style={styles.snoozeBtnText}>Snooze 7d</Text>
                </Pressable>
                <Pressable
                  style={styles.removeBtn}
                  onPress={() => handleRemoveSchedule(sched)}
                >
                  <Text style={styles.removeBtnText}>Remove</Text>
                </Pressable>
              </View>
            </View>
          ))
        )}

        <Text style={styles.sectionTitle}>Service & Expense Timeline ({history.length})</Text>
        {history.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.mutedText}>No expenses or bills recorded for this asset yet.</Text>
          </View>
        ) : (
          history.map((tx) => (
            <Pressable
              key={tx.id}
              style={styles.historyCard}
              onPress={() =>
                router.push({
                  pathname: '/expense/add',
                  params: { expenseId: tx.id },
                })
              }
            >
              <View style={styles.historyTop}>
                <View>
                  <Text style={styles.historyTitle}>
                    {tx.category_name ?? tx.expense_type.replace('_', ' ')}
                  </Text>
                  <Text style={styles.historyDate}>
                    {tx.expense_date}
                    {tx.odometer_km != null ? ` · ${tx.odometer_km.toLocaleString()} km` : ''}
                  </Text>
                </View>
                <Text style={styles.historyAmount}>{formatInr(tx.amount_minor)}</Text>
              </View>
              {tx.notes ? <Text style={styles.historyNotes}>{tx.notes}</Text> : null}
              {tx.attachment_uri ? (
                <Image
                  source={{ uri: tx.attachment_uri }}
                  style={styles.receiptThumb}
                  resizeMode="cover"
                />
              ) : null}
            </Pressable>
          ))
        )}
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
        <Pressable
          style={styles.primaryFab}
          onPress={() =>
            router.push({
              pathname: '/expense/add',
              params: { preselectedAssetId: asset.id },
            })
          }
        >
          <Text style={styles.primaryFabText}>+ Log Expense for {asset.name}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  mutedText: { fontSize: 13, color: '#64748B' },
  scrollContent: { padding: 16, paddingBottom: 100 },
  heroCard: {
    backgroundColor: '#0F172A',
    borderRadius: 18,
    padding: 18,
    marginBottom: 18,
  },
  heroHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  heroTitleCol: { flex: 1 },
  heroActionGroup: { flexDirection: 'row', gap: 6 },
  heroMiniBtn: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  heroMiniBtnText: { color: '#E2E8F0', fontSize: 11, fontWeight: '700' },
  heroArchiveBtn: { backgroundColor: '#3F1D24' },
  heroArchiveText: { color: '#FECACA', fontSize: 11, fontWeight: '700' },
  assetName: { fontSize: 22, fontWeight: '700', color: '#FFFFFF' },
  metaSub: { fontSize: 12, color: '#94A3B8', marginTop: 4, marginBottom: 14 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statCell: {
    width: '47%',
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 10,
  },
  statLabel: { fontSize: 11, color: '#94A3B8' },
  statValue: { fontSize: 15, fontWeight: '700', color: '#FFFFFF', marginTop: 2 },
  vendorRow: {
    marginTop: 12,
    backgroundColor: '#134E4A',
    padding: 10,
    borderRadius: 10,
  },
  vendorText: { fontSize: 12, fontWeight: '600', color: '#CCFBF1' },
  exportPdfBtn: {
    marginTop: 10,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  exportPdfBtnText: { color: '#E2E8F0', fontSize: 12, fontWeight: '700' },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#0F172A', marginBottom: 8 },
  addScheduleLink: { fontSize: 13, fontWeight: '700', color: '#0D9488', marginBottom: 8 },
  scheduleCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 10,
  },
  scheduleTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  scheduleTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A', flex: 1 },
  scheduleDue: { fontSize: 12, fontWeight: '700', color: '#0D9488' },
  scheduleSub: { fontSize: 12, color: '#64748B', marginTop: 4, marginBottom: 10 },
  actionRow: { flexDirection: 'row', gap: 8 },
  logBtn: {
    flex: 1,
    backgroundColor: '#0F172A',
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  logBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  snoozeBtn: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    justifyContent: 'center',
  },
  snoozeBtnText: { color: '#334155', fontSize: 12, fontWeight: '600' },
  removeBtn: {
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 9,
    justifyContent: 'center',
  },
  removeBtnText: { color: '#991B1B', fontSize: 12, fontWeight: '600' },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 16,
  },
  historyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 10,
  },
  historyTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  historyTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A', textTransform: 'capitalize' },
  historyDate: { fontSize: 12, color: '#64748B', marginTop: 2 },
  historyAmount: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  historyNotes: { fontSize: 12, color: '#475569', marginTop: 6 },
  receiptThumb: { width: '100%', height: 140, borderRadius: 10, marginTop: 10 },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  primaryFab: {
    backgroundColor: '#0D9488',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryFabText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});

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
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAssetTypeIcon } from '../../constants/uiIcons';
import {
  AssetDetailRow,
  AssetScheduleRow,
  AssetTimelineExpenseRow,
  archiveAsset,
  deactivateSchedule,
  getAssetDetailBundle,
  markScheduleServiced,
  snoozeScheduleByDays,
} from '../../db/repositories/assetRepo';
import { exportAssetServiceReportPdf } from '../../services/exportService';
import { getFuelExpensesForAsset } from '../../db/repositories/expenseRepo';
import { useCurrency } from '../../hooks/useCurrency';
import { useAppTheme } from '../../hooks/useAppTheme';
import { colors, pageContentLayout, radii, spacing, tabularNums } from '../../theme/tokens';
import { getDueStatus, getLocalDateStr } from '../../utils/dates';
import {
  FuelEfficiencySummary,
  computeFuelEfficiency,
} from '../../utils/fuelMetrics';
import { formatInr } from '../../utils/money';

export default function AssetDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  useCurrency();
  const { colors: themeColors, elevation } = useAppTheme();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [asset, setAsset] = useState<AssetDetailRow | null>(null);
  const [schedules, setSchedules] = useState<AssetScheduleRow[]>([]);
  const [history, setHistory] = useState<AssetTimelineExpenseRow[]>([]);
  const [fuelSummary, setFuelSummary] = useState<FuelEfficiencySummary | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    const [bundle, fuelRows] = await Promise.all([
      getAssetDetailBundle(id),
      getFuelExpensesForAsset(id),
    ]);
    setAsset(bundle.asset);
    setSchedules(bundle.schedules);
    setHistory(bundle.history);
    if (
      bundle.asset &&
      (bundle.asset.asset_type === 'vehicle_2w' || bundle.asset.asset_type === 'vehicle_4w')
    ) {
      setFuelSummary(computeFuelEfficiency(fuelRows));
    } else {
      setFuelSummary(null);
    }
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

  async function handleMarkServiced(scheduleId: string) {
    try {
      await markScheduleServiced(scheduleId, getLocalDateStr());
      await loadDetail();
    } catch (err) {
      Alert.alert(
        'Update failed',
        err instanceof Error ? err.message : 'Unable to mark schedule serviced.'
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
    <View style={[styles.container, { backgroundColor: themeColors.bg }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View
          style={[
            styles.heroCard,
            elevation.card,
            {
              backgroundColor: themeColors.heroBg,
              borderWidth: 1,
              borderColor: themeColors.border,
              borderTopWidth: 4,
              borderTopColor: themeColors.accent,
            },
          ]}
        >
          <View style={styles.heroHeaderRow}>
            <View
              style={[
                styles.heroIconBadge,
                { backgroundColor: themeColors.accentSoft },
              ]}
            >
              <Ionicons
                name={getAssetTypeIcon(asset.asset_type)}
                size={22}
                color={themeColors.accent}
              />
            </View>
            <View style={styles.heroTitleCol}>
              <Text style={[styles.assetName, { color: themeColors.text }]}>{asset.name}</Text>
              <Text style={[styles.metaSub, { color: themeColors.textSecondary }]}>
                {[asset.brand, asset.model, asset.identifier_code].filter(Boolean).join(' · ') ||
                  asset.asset_type.replace('_', ' ')}
              </Text>
            </View>
            <View style={styles.heroActionGroup}>
              <Pressable
                style={[
                  styles.heroMiniBtn,
                  {
                    backgroundColor: themeColors.heroSurface,
                    borderColor: themeColors.border,
                    borderWidth: 1,
                  },
                ]}
                onPress={() =>
                  router.push({ pathname: '/asset/edit', params: { id: asset.id } })
                }
              >
                <Text style={[styles.heroMiniBtnText, { color: themeColors.text }]}>Edit</Text>
              </Pressable>
              <Pressable
                style={[styles.heroMiniBtn, styles.heroArchiveBtn]}
                onPress={handleArchiveAsset}
              >
                <Text style={[styles.heroArchiveText, { color: themeColors.dangerText }]}>
                  Archive
                </Text>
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

        {fuelSummary && fuelSummary.fillCount > 0 ? (
          <View
            style={[
              styles.fuelCard,
              { backgroundColor: themeColors.surface, borderColor: themeColors.border },
            ]}
          >
            <View style={styles.fuelHeaderRow}>
              <Ionicons name="speedometer-outline" size={18} color={themeColors.accentStrong} />
              <Text style={[styles.fuelTitle, { color: themeColors.text }]}>Fuel Efficiency</Text>
              <Text style={[styles.fuelMeta, { color: themeColors.textMuted }]}>
                {fuelSummary.fillCount} fill-ups
              </Text>
            </View>
            <View style={styles.fuelMetricsRow}>
              <View style={[styles.fuelStat, { backgroundColor: themeColors.surfaceMuted }]}>
                <Text style={[styles.fuelStatLabel, { color: themeColors.textMuted }]}>
                  Avg Mileage
                </Text>
                <Text style={[styles.fuelStatVal, { color: themeColors.text }]}>
                  {fuelSummary.averageKmPerL != null ? `${fuelSummary.averageKmPerL} km/L` : '—'}
                </Text>
              </View>
              <View style={[styles.fuelStat, { backgroundColor: themeColors.surfaceMuted }]}>
                <Text style={[styles.fuelStatLabel, { color: themeColors.textMuted }]}>Best</Text>
                <Text style={[styles.fuelStatVal, { color: themeColors.text }]}>
                  {fuelSummary.bestKmPerL != null ? `${fuelSummary.bestKmPerL} km/L` : '—'}
                </Text>
              </View>
              <View style={[styles.fuelStat, { backgroundColor: themeColors.surfaceMuted }]}>
                <Text style={[styles.fuelStatLabel, { color: themeColors.textMuted }]}>
                  Cost / km
                </Text>
                <Text style={[styles.fuelStatVal, { color: themeColors.text }]}>
                  {fuelSummary.avgCostPerKmMinor != null
                    ? formatInr(fuelSummary.avgCostPerKmMinor)
                    : '—'}
                </Text>
              </View>
            </View>
            <Text style={[styles.fuelHint, { color: themeColors.textMuted }]}>
              {fuelSummary.validIntervalCount > 0
                ? `${fuelSummary.totalDistanceKm.toLocaleString()} km tracked · ${fuelSummary.totalLiters} L total`
                : 'Log odometer + liters on 2 consecutive fuel fills to see km/L trends.'}
            </Text>
          </View>
        ) : null}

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
          schedules.map((sched) => {
            const dueStatus = getDueStatus(sched.next_due_date);
            const isUrgent =
              dueStatus?.kind === 'overdue' || dueStatus?.kind === 'due_today';

            return (
              <View key={sched.id} style={styles.scheduleCard}>
                <View style={styles.scheduleTop}>
                  <Text style={styles.scheduleTitle}>{sched.title}</Text>
                  <Text style={styles.scheduleDue}>
                    {sched.next_due_date ? `Next: ${sched.next_due_date}` : 'Mileage-based'}
                  </Text>
                </View>
                {dueStatus ? (
                  <View
                    style={[
                      styles.duePill,
                      isUrgent ? styles.duePillUrgent : styles.duePillSoon,
                    ]}
                  >
                    <Text
                      style={[
                        styles.duePillText,
                        isUrgent ? styles.duePillTextUrgent : styles.duePillTextSoon,
                      ]}
                    >
                      {dueStatus.label}
                    </Text>
                  </View>
                ) : null}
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
                  <Pressable
                    style={styles.markServicedBtn}
                    onPress={() => handleMarkServiced(sched.id)}
                  >
                    <Text style={styles.markServicedText}>Mark Serviced</Text>
                  </Pressable>
                  <Pressable
                    style={styles.snoozeBtn}
                    onPress={() => handleSnoozeSchedule(sched.id)}
                  >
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
            );
          })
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

      <View
        style={[
          styles.bottomBar,
          {
            backgroundColor: themeColors.surface,
            borderTopColor: themeColors.border,
            paddingBottom: Math.max(16, insets.bottom + 8),
          },
        ]}
      >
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
  container: { flex: 1, backgroundColor: colors.bg },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  mutedText: { fontSize: 13, color: colors.textMuted },
  scrollContent: { padding: spacing.lg, paddingBottom: 110, ...pageContentLayout },
  heroCard: {
    backgroundColor: colors.heroBg,
    borderRadius: radii.xl,
    padding: 18,
    marginBottom: 18,
  },
  heroHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  heroIconBadge: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    backgroundColor: colors.heroSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitleCol: { flex: 1 },
  heroActionGroup: { flexDirection: 'row', gap: 6 },
  heroMiniBtn: {
    backgroundColor: colors.heroSurface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.sm,
  },
  heroMiniBtnText: { color: colors.textOnDarkMuted, fontSize: 11, fontWeight: '700' },
  heroArchiveBtn: { backgroundColor: colors.dangerDarkBg },
  heroArchiveText: { color: colors.dangerBorder, fontSize: 11, fontWeight: '700' },
  assetName: { fontSize: 22, fontWeight: '800', color: colors.textOnDark },
  metaSub: { fontSize: 12, color: colors.textSubtle, marginTop: 4, marginBottom: 14 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statCell: {
    width: '47%',
    backgroundColor: colors.heroSurface,
    borderRadius: radii.md,
    padding: 10,
  },
  statLabel: { fontSize: 11, color: colors.textSubtle },
  statValue: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textOnDark,
    marginTop: 2,
    fontVariant: [...tabularNums],
  },
  vendorRow: {
    marginTop: 12,
    backgroundColor: '#134E4A',
    padding: 10,
    borderRadius: 10,
  },
  vendorText: { fontSize: 12, fontWeight: '600', color: colors.accentSoft },
  exportPdfBtn: {
    marginTop: 10,
    backgroundColor: colors.heroSurface,
    borderWidth: 1,
    borderColor: colors.heroBorder,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  exportPdfBtnText: { color: colors.textOnDarkMuted, fontSize: 12, fontWeight: '700' },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: 8 },
  addScheduleLink: { fontSize: 13, fontWeight: '700', color: colors.accent, marginBottom: 8 },
  scheduleCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 10,
  },
  scheduleTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  scheduleTitle: { fontSize: 14, fontWeight: '700', color: colors.text, flex: 1 },
  scheduleDue: { fontSize: 12, fontWeight: '700', color: colors.accent },
  duePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    marginTop: 6,
  },
  duePillUrgent: { backgroundColor: colors.dangerBg },
  duePillSoon: { backgroundColor: colors.accentSoft },
  duePillText: { fontSize: 11, fontWeight: '700' },
  duePillTextUrgent: { color: colors.dangerText },
  duePillTextSoon: { color: colors.accentStrong },
  scheduleSub: { fontSize: 12, color: colors.textMuted, marginTop: 6, marginBottom: 10 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  logBtn: {
    flexGrow: 1,
    backgroundColor: colors.heroBg,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  logBtnText: { color: colors.textOnDark, fontSize: 12, fontWeight: '700' },
  markServicedBtn: {
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    justifyContent: 'center',
  },
  markServicedText: { color: colors.accentStrong, fontSize: 12, fontWeight: '700' },
  snoozeBtn: {
    backgroundColor: colors.surfaceTint,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    justifyContent: 'center',
  },
  snoozeBtnText: { color: '#334155', fontSize: 12, fontWeight: '600' },
  removeBtn: {
    backgroundColor: colors.dangerBg,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 9,
    justifyContent: 'center',
  },
  removeBtnText: { color: colors.dangerText, fontSize: 12, fontWeight: '600' },
  emptyBox: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  historyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 10,
  },
  historyTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  historyTitle: { fontSize: 14, fontWeight: '700', color: colors.text, textTransform: 'capitalize' },
  historyDate: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  historyAmount: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    fontVariant: [...tabularNums],
  },
  historyNotes: { fontSize: 12, color: colors.textSecondary, marginTop: 6 },
  receiptThumb: { width: '100%', height: 140, borderRadius: 10, marginTop: 10 },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  primaryFab: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryFabText: { color: colors.textOnDark, fontSize: 14, fontWeight: '700' },
  fuelCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  fuelHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  fuelTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  fuelMeta: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  fuelMetricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  fuelStat: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    padding: 10,
  },
  fuelStatLabel: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
  },
  fuelStatVal: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
    marginTop: 2,
    fontVariant: [...tabularNums],
  },
  fuelHint: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 8,
  },
});

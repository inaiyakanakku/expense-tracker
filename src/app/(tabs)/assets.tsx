import React, { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { getAssetTypeIcon } from '../../constants/uiIcons';
import { getAssetsWithOwnershipStats } from '../../db/repositories/assetRepo';
import { useCurrency } from '../../hooks/useCurrency';
import { useAppTheme } from '../../hooks/useAppTheme';
import { colors, pageContentLayout, radii, shadows, spacing, tabularNums } from '../../theme/tokens';
import { getLocalDatePlusDays, getLocalDateStr } from '../../utils/dates';
import { formatInr } from '../../utils/money';

type AssetFilter = 'all' | 'appliances' | 'vehicles' | 'warranty_expiring';

const ASSET_FILTERS: { key: AssetFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'appliances', label: 'Appliances' },
  { key: 'vehicles', label: 'Vehicles' },
  { key: 'warranty_expiring', label: 'Warranty Expiring' },
];

const VEHICLE_TYPES = new Set(['vehicle_2w', 'vehicle_4w']);

interface AssetSummaryRow {
  id: string;
  name: string;
  asset_type: string;
  purchase_price_minor: number;
  warranty_expires_on: string | null;
  routine_service_minor: number;
  repair_minor: number;
  fuel_minor: number;
  total_running_minor: number;
  next_due_date: string | null;
}

function getWarrantyStatus(warrantyExpiresOn: string | null): {
  label: string;
  active: boolean;
} {
  if (!warrantyExpiresOn) return { label: 'No warranty date', active: false };
  const todayStr = getLocalDateStr();
  if (warrantyExpiresOn >= todayStr) {
    return { label: `Warranty until ${warrantyExpiresOn}`, active: true };
  }
  return { label: `Warranty ended ${warrantyExpiresOn}`, active: false };
}

export default function AssetsHubScreen() {
  const router = useRouter();
  useCurrency();
  const { colors: themeColors, elevation } = useAppTheme();
  const [assets, setAssets] = useState<AssetSummaryRow[]>([]);
  const [activeFilter, setActiveFilter] = useState<AssetFilter>('all');
  const [refreshing, setRefreshing] = useState(false);

  const loadAssets = useCallback(async () => {
    const rows = await getAssetsWithOwnershipStats();
    setAssets(rows);
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadAssets().catch(() => {
        if (active) setRefreshing(false);
      });
      return () => {
        active = false;
      };
    }, [loadAssets])
  );

  async function onRefresh() {
    setRefreshing(true);
    try {
      await loadAssets();
    } finally {
      setRefreshing(false);
    }
  }

  const portfolioTotals = useMemo(() => {
    return assets.reduce(
      (acc, item) => {
        acc.running += item.total_running_minor;
        acc.totalCost += item.purchase_price_minor + item.total_running_minor;
        return acc;
      },
      { running: 0, totalCost: 0 }
    );
  }, [assets]);

  const filteredAssets = useMemo(() => {
    const todayStr = getLocalDateStr();
    const expiryHorizon = getLocalDatePlusDays(60);
    return assets.filter((item) => {
      if (activeFilter === 'appliances') return !VEHICLE_TYPES.has(item.asset_type);
      if (activeFilter === 'vehicles') return VEHICLE_TYPES.has(item.asset_type);
      if (activeFilter === 'warranty_expiring') {
        return (
          item.warranty_expires_on != null &&
          item.warranty_expires_on >= todayStr &&
          item.warranty_expires_on <= expiryHorizon
        );
      }
      return true;
    });
  }, [activeFilter, assets]);

  return (
    <View style={[styles.container, { backgroundColor: themeColors.bg }]}>
      <FlatList
        data={filteredAssets}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListHeaderComponent={
          <View>
            <View style={styles.headerRow}>
              <View style={styles.headerText}>
                <Text style={[styles.heading, { color: themeColors.text }]}>
                  Vehicles & Appliances
                </Text>
                <Text style={[styles.subHeading, { color: themeColors.textMuted }]}>
                  Track running costs, warranties, and upcoming services
                </Text>
              </View>
              <Pressable
                style={({ pressed }) => [
                  styles.addBtn,
                  { backgroundColor: themeColors.accent },
                  pressed && styles.pressed,
                ]}
                onPress={() => router.push('/asset/new')}
              >
                <Text style={styles.addBtnText}>+ Add Asset</Text>
              </Pressable>
            </View>

            {assets.length > 0 ? (
              <View
                style={[
                  styles.summaryStrip,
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
                <View style={styles.summaryCell}>
                  <Text style={[styles.summaryLabel, { color: themeColors.textSecondary }]}>
                    Tracked
                  </Text>
                  <Text style={[styles.summaryVal, { color: themeColors.text }]}>
                    {assets.length}
                  </Text>
                </View>
                <View style={[styles.summaryDivider, { backgroundColor: themeColors.border }]} />
                <View style={styles.summaryCell}>
                  <Text style={[styles.summaryLabel, { color: themeColors.textSecondary }]}>
                    Running Spend
                  </Text>
                  <Text style={[styles.summaryVal, { color: themeColors.text }]}>
                    {formatInr(portfolioTotals.running)}
                  </Text>
                </View>
                <View style={[styles.summaryDivider, { backgroundColor: themeColors.border }]} />
                <View style={styles.summaryCell}>
                  <Text style={[styles.summaryLabel, { color: themeColors.textSecondary }]}>
                    Portfolio TCO
                  </Text>
                  <Text style={[styles.summaryVal, { color: themeColors.text }]}>
                    {formatInr(portfolioTotals.totalCost)}
                  </Text>
                </View>
              </View>
            ) : null}

            {assets.length > 0 ? (
              <View style={styles.filterRow}>
                {ASSET_FILTERS.map((f) => {
                  const selected = activeFilter === f.key;
                  return (
                    <Pressable
                      key={f.key}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: selected ? themeColors.accent : themeColors.surface,
                          borderColor: selected ? themeColors.accent : themeColors.border,
                        },
                      ]}
                      onPress={() => setActiveFilter(f.key)}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          {
                            color: selected ? themeColors.textOnDark : themeColors.textSecondary,
                          },
                        ]}
                      >
                        {f.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View
            style={[
              styles.emptyCard,
              elevation.card,
              {
                backgroundColor: themeColors.surface,
                borderColor: themeColors.border,
                borderWidth: 1,
              },
            ]}
          >
            <View
              style={[
                styles.emptyIconCircle,
                { backgroundColor: themeColors.accentSoft },
              ]}
            >
              <Ionicons name="car-sport-outline" size={28} color={themeColors.accent} />
            </View>
            <Text style={[styles.emptyTitle, { color: themeColors.text }]}>
              No assets tracked yet
            </Text>
            <Text style={[styles.emptyBody, { color: themeColors.textSecondary }]}>
              Add a scooter, car, split AC, RO purifier, or inverter using a preset template to
              auto-schedule service reminders.
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.primaryCta,
                { backgroundColor: themeColors.accent },
                pressed && styles.pressed,
              ]}
              onPress={() => router.push('/asset/new')}
            >
              <Text style={[styles.primaryCtaText, { color: themeColors.textOnDark }]}>
                Add Your First Asset
              </Text>
            </Pressable>
          </View>
        }
        renderItem={({ item }) => {
          const warranty = getWarrantyStatus(item.warranty_expires_on);
          const totalWithPurchaseMinor = item.purchase_price_minor + item.total_running_minor;

          return (
            <Pressable
              style={({ pressed }) => [
                styles.card,
                shadows.card,
                { backgroundColor: themeColors.surface, borderColor: themeColors.border },
                pressed && styles.pressed,
              ]}
              onPress={() =>
                router.push({ pathname: '/asset/[id]', params: { id: item.id } })
              }
            >
              <View style={styles.cardTop}>
                <View style={styles.assetIconBox}>
                  <Ionicons
                    name={getAssetTypeIcon(item.asset_type)}
                    size={20}
                    color={colors.accentStrong}
                  />
                </View>
                <View style={styles.cardTitleBlock}>
                  <Text style={[styles.assetName, { color: themeColors.text }]}>{item.name}</Text>
                  <Text style={[styles.assetType, { color: themeColors.textMuted }]}>
                    {item.asset_type.replace('_', ' ')}
                  </Text>
                </View>
                <View
                  style={[
                    styles.badge,
                    warranty.active ? styles.badgeActive : styles.badgeNeutral,
                  ]}
                >
                  <Text
                    style={[
                      styles.badgeText,
                      warranty.active ? styles.badgeTextActive : styles.badgeTextNeutral,
                    ]}
                  >
                    {warranty.label}
                  </Text>
                </View>
              </View>

              <View style={styles.metricsRow}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Running Spend</Text>
                  <Text style={styles.metricValue}>{formatInr(item.total_running_minor)}</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Total Cost (w/ Price)</Text>
                  <Text style={styles.metricValue}>{formatInr(totalWithPurchaseMinor)}</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Next Due</Text>
                  <Text style={styles.metricValue}>{item.next_due_date ?? '—'}</Text>
                </View>
              </View>

              <View style={styles.cardFooter}>
                <Text style={styles.breakdownHint}>
                  Service: {formatInr(item.routine_service_minor)} · Repairs:{' '}
                  {formatInr(item.repair_minor)}
                  {item.fuel_minor > 0 ? ` · Fuel: ${formatInr(item.fuel_minor)}` : ''}
                </Text>
                <Text style={styles.openLink}>History →</Text>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  listContent: { padding: spacing.lg, paddingBottom: 40, ...pageContentLayout },
  pressed: { opacity: 0.85 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    gap: 10,
  },
  headerText: { flex: 1 },
  heading: { fontSize: 20, fontWeight: '800', color: colors.text },
  subHeading: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  addBtn: {
    backgroundColor: colors.heroBg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.md,
  },
  addBtnText: { color: colors.textOnDark, fontSize: 13, fontWeight: '700' },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.heroBg,
    borderRadius: radii.lg,
    paddingVertical: 14,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  summaryCell: { flex: 1, alignItems: 'center' },
  summaryDivider: { width: 1, height: 28, backgroundColor: colors.heroSurface },
  summaryLabel: { fontSize: 11, color: colors.textOnDarkMuted },
  summaryVal: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textOnDark,
    marginTop: 2,
    fontVariant: [...tabularNums],
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  filterChipActive: {
    backgroundColor: colors.heroBg,
    borderColor: colors.heroBg,
  },
  filterChipText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  filterChipTextActive: { color: colors.textOnDark, fontWeight: '700' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  assetIconBox: {
    width: 38,
    height: 38,
    borderRadius: radii.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleBlock: { flex: 1 },
  assetName: { fontSize: 16, fontWeight: '700', color: colors.text },
  assetType: {
    fontSize: 12,
    color: colors.textMuted,
    textTransform: 'capitalize',
    marginTop: 1,
  },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radii.sm },
  badgeActive: { backgroundColor: colors.accentSoft },
  badgeNeutral: { backgroundColor: colors.surfaceTint },
  badgeText: { fontSize: 11, fontWeight: '600' },
  badgeTextActive: { color: colors.accentStrong },
  badgeTextNeutral: { color: colors.textSecondary },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    padding: 10,
    marginBottom: 10,
  },
  metricBox: { flex: 1 },
  metricLabel: { fontSize: 11, color: colors.textMuted },
  metricValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    marginTop: 2,
    fontVariant: [...tabularNums],
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  breakdownHint: { fontSize: 11, color: colors.textSecondary, flex: 1, paddingRight: 8 },
  openLink: { fontSize: 12, fontWeight: '700', color: colors.accent },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    marginTop: 12,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 6 },
  emptyBody: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 16,
  },
  primaryCta: {
    backgroundColor: colors.accent,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  primaryCtaText: { color: colors.textOnDark, fontSize: 14, fontWeight: '700' },
});

import React, { useCallback, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { getAssetsWithOwnershipStats } from '../../db/repositories/assetRepo';
import { useCurrency } from '../../hooks/useCurrency';
import { getLocalDateStr } from '../../utils/dates';
import { formatInr } from '../../utils/money';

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
  const [assets, setAssets] = useState<AssetSummaryRow[]>([]);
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

  return (
    <View style={styles.container}>
      <FlatList
        data={assets}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListHeaderComponent={
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              <Text style={styles.heading}>Vehicles & Appliances</Text>
              <Text style={styles.subHeading}>
                Track running costs, warranties, and upcoming services
              </Text>
            </View>
            <Pressable style={styles.addBtn} onPress={() => router.push('/asset/new')}>
              <Text style={styles.addBtnText}>+ Add Asset</Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No assets tracked yet</Text>
            <Text style={styles.emptyBody}>
              Add a scooter, car, split AC, RO purifier, or inverter using a preset template to
              auto-schedule service reminders.
            </Text>
            <Pressable style={styles.primaryCta} onPress={() => router.push('/asset/new')}>
              <Text style={styles.primaryCtaText}>Add Your First Asset</Text>
            </Pressable>
          </View>
        }
        renderItem={({ item }) => {
          const warranty = getWarrantyStatus(item.warranty_expires_on);
          const totalWithPurchaseMinor = item.purchase_price_minor + item.total_running_minor;

          return (
            <Pressable
              style={styles.card}
              onPress={() =>
                router.push({ pathname: '/asset/[id]', params: { id: item.id } })
              }
            >
              <View style={styles.cardTop}>
                <View style={styles.cardTitleBlock}>
                  <Text style={styles.assetName}>{item.name}</Text>
                  <Text style={styles.assetType}>{item.asset_type.replace('_', ' ')}</Text>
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
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  listContent: { padding: 16, paddingBottom: 40 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    gap: 10,
  },
  headerText: { flex: 1 },
  heading: { fontSize: 20, fontWeight: '700', color: '#0F172A' },
  subHeading: { fontSize: 12, color: '#64748B', marginTop: 2 },
  addBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  addBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 12,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 12,
  },
  cardTitleBlock: { flex: 1 },
  assetName: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  assetType: { fontSize: 12, color: '#64748B', textTransform: 'capitalize', marginTop: 2 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  badgeActive: { backgroundColor: '#CCFBF1' },
  badgeNeutral: { backgroundColor: '#F1F5F9' },
  badgeText: { fontSize: 11, fontWeight: '600' },
  badgeTextActive: { color: '#0F766E' },
  badgeTextNeutral: { color: '#475569' },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  metricBox: { flex: 1 },
  metricLabel: { fontSize: 11, color: '#64748B' },
  metricValue: { fontSize: 14, fontWeight: '700', color: '#0F172A', marginTop: 2 },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  breakdownHint: { fontSize: 11, color: '#475569', flex: 1, paddingRight: 8 },
  openLink: { fontSize: 12, fontWeight: '700', color: '#0D9488' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    marginTop: 12,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', marginBottom: 6 },
  emptyBody: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 16,
  },
  primaryCta: {
    backgroundColor: '#0D9488',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
  },
  primaryCtaText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});

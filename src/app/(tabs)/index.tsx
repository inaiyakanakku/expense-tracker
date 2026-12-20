import React, { useCallback, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { getDueSoonSchedules, getMonthlySpendSummary } from '../../db/repositories/assetRepo';
import { ExpenseListItem, listExpenses } from '../../db/repositories/expenseRepo';
import { useCurrency } from '../../hooks/useCurrency';
import { getLocalDatePlusDays, getLocalDateStr, getLocalYearMonth } from '../../utils/dates';
import { formatInr } from '../../utils/money';

type SpendFilterMode = 'all' | 'asset_only';

const PAGE_SIZE = 25;

interface DueSoonItem {
  schedule_id: string;
  title: string;
  next_due_date: string | null;
  next_due_km: number | null;
  asset_id: string;
  asset_name: string;
  asset_type: string;
  current_odometer_km: number | null;
}

export default function HomeDashboardScreen() {
  const router = useRouter();
  useCurrency();
  const [yearMonth, setYearMonth] = useState(() => getLocalYearMonth());

  const [filterMode, setFilterMode] = useState<SpendFilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [summary, setSummary] = useState({
    total_minor: 0,
    asset_minor: 0,
    general_minor: 0,
  });
  const [dueSoon, setDueSoon] = useState<DueSoonItem[]>([]);
  const [expenses, setExpenses] = useState<ExpenseListItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadDashboard = useCallback(async () => {
    const currentYearMonth = getLocalYearMonth();
    const todayStr = getLocalDateStr();
    const dueCutoffDate = getLocalDatePlusDays(21);
    setYearMonth(currentYearMonth);

    const [spendRes, dueRes, recentRows] = await Promise.all([
      getMonthlySpendSummary(currentYearMonth),
      getDueSoonSchedules(dueCutoffDate, 500, todayStr),
      listExpenses({
        assetOnly: filterMode === 'asset_only',
        search: searchQuery,
        limit: PAGE_SIZE,
        offset: 0,
      }),
    ]);

    if (spendRes) setSummary(spendRes);
    setDueSoon(dueRes);
    setExpenses(recentRows);
    setHasMore(recentRows.length === PAGE_SIZE);
  }, [filterMode, searchQuery]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadDashboard().catch(() => {
        if (active) setRefreshing(false);
      });
      return () => {
        active = false;
      };
    }, [loadDashboard])
  );

  async function onRefresh() {
    setRefreshing(true);
    try {
      await loadDashboard();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const nextRows = await listExpenses({
        assetOnly: filterMode === 'asset_only',
        search: searchQuery,
        limit: PAGE_SIZE,
        offset: expenses.length,
      });
      setExpenses((prev) => [...prev, ...nextRows]);
      setHasMore(nextRows.length === PAGE_SIZE);
    } finally {
      setLoadingMore(false);
    }
  }

  const displayedSpendMinor =
    filterMode === 'all' ? summary.total_minor : summary.asset_minor;

  return (
    <View style={styles.container}>
      <FlatList
        data={expenses}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListHeaderComponent={
          <View>
            <View style={styles.summaryCard}>
              <View style={styles.summaryTopRow}>
                <Text style={styles.monthLabel}>Month: {yearMonth}</Text>
                <View style={styles.toggleGroup}>
                  <Pressable
                    onPress={() => setFilterMode('all')}
                    style={[styles.toggleBtn, filterMode === 'all' && styles.toggleBtnActive]}
                  >
                    <Text
                      style={[
                        styles.toggleText,
                        filterMode === 'all' && styles.toggleTextActive,
                      ]}
                    >
                      All Spend
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setFilterMode('asset_only')}
                    style={[
                      styles.toggleBtn,
                      filterMode === 'asset_only' && styles.toggleBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.toggleText,
                        filterMode === 'asset_only' && styles.toggleTextActive,
                      ]}
                    >
                      Assets Only
                    </Text>
                  </Pressable>
                </View>
              </View>

              <Text style={styles.totalAmount}>{formatInr(displayedSpendMinor)}</Text>
              <Text style={styles.subBreakdown}>
                General: {formatInr(summary.general_minor)} · Vehicles & Appliances:{' '}
                {formatInr(summary.asset_minor)}
              </Text>
            </View>

            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Due Soon</Text>
              <Pressable onPress={() => router.push('/(tabs)/assets')}>
                <Text style={styles.linkText}>All Assets</Text>
              </Pressable>
            </View>

            {dueSoon.length === 0 ? (
              <View style={styles.emptyDueCard}>
                <Text style={styles.emptyDueText}>
                  No maintenance or renewals due within the next 21 days.
                </Text>
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.dueStrip}
              >
                {dueSoon.map((item) => {
                  const kmLeft =
                    item.next_due_km != null && item.current_odometer_km != null
                      ? item.next_due_km - item.current_odometer_km
                      : null;

                  return (
                    <Pressable
                      key={item.schedule_id}
                      style={styles.dueCard}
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
                      <Text style={styles.dueAssetName} numberOfLines={1}>
                        {item.asset_name}
                      </Text>
                      <Text style={styles.dueScheduleTitle} numberOfLines={2}>
                        {item.title}
                      </Text>
                      <Text style={styles.dueMeta}>
                        {item.next_due_date ? `Due ${item.next_due_date}` : 'Mileage trigger'}
                        {kmLeft != null && kmLeft <= 500 ? ` · ${kmLeft} km left` : ''}
                      </Text>
                      <Text style={styles.dueCta}>Tap to Log Service →</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            <Text style={[styles.sectionTitle, styles.recentHeading]}>
              {filterMode === 'all' ? 'Recent Expenses' : 'Recent Asset & Service Expenses'}
            </Text>

            <TextInput
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search notes, category, or asset..."
              placeholderTextColor="#94A3B8"
              clearButtonMode="while-editing"
            />
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyListBox}>
            <Text style={styles.emptyListText}>
              {searchQuery.trim()
                ? 'No matching expenses found.'
                : 'No expenses recorded yet.'}
            </Text>
          </View>
        }
        ListFooterComponent={
          hasMore ? (
            <Pressable
              style={styles.loadMoreBtn}
              disabled={loadingMore}
              onPress={handleLoadMore}
            >
              <Text style={styles.loadMoreText}>
                {loadingMore ? 'Loading more...' : 'Load More Expenses'}
              </Text>
            </Pressable>
          ) : undefined
        }
        renderItem={({ item }) => (
          <Pressable
            style={styles.txRow}
            onPress={() =>
              router.push({
                pathname: '/expense/add',
                params: { expenseId: item.id },
              })
            }
          >
            <View style={styles.txLeft}>
              <Text style={styles.txCategory}>{item.category_name ?? 'Expense'}</Text>
              <View style={styles.txMetaRow}>
                <Text style={styles.txDate}>{item.expense_date}</Text>
                {item.asset_name ? (
                  <View style={styles.assetTag}>
                    <Text style={styles.assetTagText}>{item.asset_name}</Text>
                  </View>
                ) : null}
              </View>
              {item.notes ? (
                <Text style={styles.txNote} numberOfLines={1}>
                  {item.notes}
                </Text>
              ) : null}
            </View>
            <Text style={styles.txAmount}>{formatInr(item.amount_minor)}</Text>
          </Pressable>
        )}
      />

      <Pressable style={styles.fab} onPress={() => router.push('/expense/add')}>
        <Text style={styles.fabText}>+ Add Expense</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  listContent: { padding: 16, paddingBottom: 100 },
  summaryCard: {
    backgroundColor: '#0F172A',
    borderRadius: 18,
    padding: 18,
    marginBottom: 20,
  },
  summaryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  monthLabel: { color: '#94A3B8', fontSize: 13, fontWeight: '600' },
  toggleGroup: {
    flexDirection: 'row',
    backgroundColor: '#1E293B',
    borderRadius: 10,
    padding: 2,
  },
  toggleBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  toggleBtnActive: { backgroundColor: '#0D9488' },
  toggleText: { color: '#CBD5E1', fontSize: 12, fontWeight: '600' },
  toggleTextActive: { color: '#FFFFFF' },
  totalAmount: { color: '#FFFFFF', fontSize: 32, fontWeight: '700', marginBottom: 4 },
  subBreakdown: { color: '#CBD5E1', fontSize: 12 },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  recentHeading: { marginTop: 18, marginBottom: 8 },
  searchInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: '#0F172A',
    marginBottom: 10,
  },
  linkText: { fontSize: 13, fontWeight: '600', color: '#0D9488' },
  dueStrip: { gap: 10, paddingRight: 8 },
  dueCard: {
    width: 210,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    justifyContent: 'space-between',
  },
  dueAssetName: { fontSize: 12, fontWeight: '700', color: '#0D9488', marginBottom: 4 },
  dueScheduleTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A', marginBottom: 6 },
  dueMeta: { fontSize: 12, color: '#64748B', marginBottom: 8 },
  dueCta: { fontSize: 12, fontWeight: '700', color: '#0F172A' },
  emptyDueCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyDueText: { fontSize: 13, color: '#64748B' },
  txRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 8,
  },
  txLeft: { flex: 1, paddingRight: 12 },
  txCategory: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  txMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  txDate: { fontSize: 12, color: '#64748B' },
  assetTag: {
    backgroundColor: '#CCFBF1',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  assetTagText: { fontSize: 11, fontWeight: '600', color: '#0F766E' },
  txNote: { fontSize: 12, color: '#475569', marginTop: 4 },
  txAmount: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  emptyListBox: { paddingVertical: 28, alignItems: 'center' },
  emptyListText: { fontSize: 13, color: '#64748B' },
  loadMoreBtn: {
    marginTop: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  loadMoreText: { fontSize: 13, fontWeight: '600', color: '#0F172A' },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    backgroundColor: '#0F172A',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 28,
    elevation: 4,
  },
  fabText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});

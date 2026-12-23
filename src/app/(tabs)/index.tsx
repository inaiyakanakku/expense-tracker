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
import Ionicons from '@expo/vector-icons/Ionicons';
import { getAssetTypeIcon, getCategoryIcon } from '../../constants/uiIcons';
import { getDueSoonSchedules, getMonthlySpendSummary } from '../../db/repositories/assetRepo';
import { ExpenseListItem, listExpenses } from '../../db/repositories/expenseRepo';
import { useCurrency } from '../../hooks/useCurrency';
import { useAppTheme } from '../../hooks/useAppTheme';
import { evaluateBudgetStatus, getMonthlyBudgetMinor } from '../../services/budgetService';
import { colors, radii, shadows, spacing, tabularNums } from '../../theme/tokens';
import {
  getDueStatus,
  getLocalDatePlusDays,
  getLocalDateStr,
  getLocalYearMonth,
  shiftYearMonth,
} from '../../utils/dates';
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
  const { colors: themeColors } = useAppTheme();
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
  const [monthlyBudgetMinor, setMonthlyBudgetMinor] = useState<number | null>(null);

  const loadDashboard = useCallback(async () => {
    const todayStr = getLocalDateStr();
    const dueCutoffDate = getLocalDatePlusDays(21);

    const [spendRes, dueRes, recentRows, budgetMinor] = await Promise.all([
      getMonthlySpendSummary(yearMonth),
      getDueSoonSchedules(dueCutoffDate, 500, todayStr),
      listExpenses({
        assetOnly: filterMode === 'asset_only',
        search: searchQuery,
        limit: PAGE_SIZE,
        offset: 0,
      }),
      getMonthlyBudgetMinor().catch(() => null),
    ]);

    if (spendRes) setSummary(spendRes);
    setDueSoon(dueRes);
    setExpenses(recentRows);
    setHasMore(recentRows.length === PAGE_SIZE);
    setMonthlyBudgetMinor(budgetMinor);
  }, [filterMode, searchQuery, yearMonth]);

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
  const assetSharePct =
    summary.total_minor > 0
      ? Math.min(100, Math.round((summary.asset_minor / summary.total_minor) * 100))
      : 0;
  const isCurrentMonth = yearMonth === getLocalYearMonth();
  const budgetStatus = evaluateBudgetStatus(summary.total_minor, monthlyBudgetMinor);

  return (
    <View style={[styles.container, { backgroundColor: themeColors.bg }]}>
      <FlatList
        data={expenses}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListHeaderComponent={
          <View>
            <View style={[styles.summaryCard, shadows.card]}>
              <View style={styles.summaryTopRow}>
                <View style={styles.monthStepper}>
                  <Pressable
                    accessibilityLabel="Previous month"
                    style={({ pressed }) => [styles.monthBtn, pressed && styles.pressed]}
                    onPress={() => setYearMonth((m) => shiftYearMonth(m, -1))}
                  >
                    <Ionicons name="chevron-back" size={14} color={colors.textOnDarkMuted} />
                  </Pressable>
                  <Text style={styles.monthLabel}>Month: {yearMonth}</Text>
                  <Pressable
                    accessibilityLabel="Next month"
                    disabled={isCurrentMonth}
                    style={({ pressed }) => [
                      styles.monthBtn,
                      isCurrentMonth && styles.monthBtnDisabled,
                      pressed && styles.pressed,
                    ]}
                    onPress={() => setYearMonth((m) => shiftYearMonth(m, 1))}
                  >
                    <Ionicons
                      name="chevron-forward"
                      size={14}
                      color={isCurrentMonth ? colors.textMuted : colors.textOnDarkMuted}
                    />
                  </Pressable>
                </View>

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

              <View style={styles.splitTrack}>
                <View style={[styles.splitFillAsset, { width: `${assetSharePct}%` }]} />
              </View>

              <Text style={styles.subBreakdown}>
                General: {formatInr(summary.general_minor)} · Vehicles & Appliances:{' '}
                {formatInr(summary.asset_minor)}
              </Text>

              {budgetStatus ? (
                <View style={styles.budgetWrap}>
                  <View style={styles.budgetHeaderRow}>
                    <Text style={styles.budgetLabel}>
                      Budget: {formatInr(budgetStatus.budgetMinor)} ({budgetStatus.percentUsed}%)
                    </Text>
                    <Text
                      style={[
                        styles.budgetStateText,
                        budgetStatus.state === 'over'
                          ? styles.budgetOver
                          : budgetStatus.state === 'warning'
                          ? styles.budgetWarn
                          : styles.budgetOk,
                      ]}
                    >
                      {budgetStatus.state === 'over'
                        ? `Over by ${formatInr(Math.abs(budgetStatus.remainingMinor))}`
                        : `${formatInr(budgetStatus.remainingMinor)} left`}
                    </Text>
                  </View>
                  <View style={styles.budgetTrack}>
                    <View
                      style={[
                        styles.budgetFill,
                        {
                          width: `${Math.min(100, budgetStatus.percentUsed)}%`,
                          backgroundColor:
                            budgetStatus.state === 'over'
                              ? '#EF4444'
                              : budgetStatus.state === 'warning'
                              ? '#F59E0B'
                              : '#14B8A6',
                        },
                      ]}
                    />
                  </View>
                </View>
              ) : null}
            </View>

            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, { color: themeColors.text }]}>Due Soon</Text>
              <Pressable onPress={() => router.push('/(tabs)/assets')}>
                <Text style={styles.linkText}>All Assets</Text>
              </Pressable>
            </View>

            {dueSoon.length === 0 ? (
              <View style={styles.emptyDueCard}>
                <Ionicons name="checkmark-circle-outline" size={18} color={colors.accent} />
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
                  const dueStatus = getDueStatus(item.next_due_date);
                  const isUrgent =
                    dueStatus?.kind === 'overdue' || dueStatus?.kind === 'due_today';

                  return (
                    <Pressable
                      key={item.schedule_id}
                      style={({ pressed }) => [
                        styles.dueCard,
                        shadows.card,
                        pressed && styles.pressed,
                      ]}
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
                      <View style={styles.dueHeaderRow}>
                        <View style={styles.dueIconBadge}>
                          <Ionicons
                            name={getAssetTypeIcon(item.asset_type)}
                            size={14}
                            color={colors.accentStrong}
                          />
                        </View>
                        <Text style={styles.dueAssetName} numberOfLines={1}>
                          {item.asset_name}
                        </Text>
                      </View>
                      <Text style={styles.dueScheduleTitle} numberOfLines={2}>
                        {item.title}
                      </Text>
                      {dueStatus ? (
                        <View
                          style={[
                            styles.dueStatusPill,
                            isUrgent ? styles.dueStatusUrgent : styles.dueStatusSoon,
                          ]}
                        >
                          <Text
                            style={[
                              styles.dueStatusText,
                              isUrgent
                                ? styles.dueStatusTextUrgent
                                : styles.dueStatusTextSoon,
                            ]}
                          >
                            {dueStatus.label}
                          </Text>
                        </View>
                      ) : null}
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

            <Text style={[styles.sectionTitle, styles.recentHeading, { color: themeColors.text }]}>
              {filterMode === 'all' ? 'Recent Expenses' : 'Recent Asset & Service Expenses'}
            </Text>

            <View
              style={[
                styles.searchWrap,
                { backgroundColor: themeColors.surface, borderColor: themeColors.border },
              ]}
            >
              <Ionicons name="search-outline" size={16} color={themeColors.textSubtle} />
              <TextInput
                style={[styles.searchInput, { color: themeColors.text }]}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search notes, category, or asset..."
                placeholderTextColor={colors.textSubtle}
                clearButtonMode="while-editing"
              />
              {searchQuery.length > 0 ? (
                <Pressable onPress={() => setSearchQuery('')}>
                  <Ionicons name="close-circle" size={18} color={colors.textSubtle} />
                </Pressable>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyListBox}>
            <Ionicons name="receipt-outline" size={28} color={colors.textSubtle} />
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
              style={({ pressed }) => [styles.loadMoreBtn, pressed && styles.pressed]}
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
            style={({ pressed }) => [
              styles.txRow,
              shadows.card,
              { backgroundColor: themeColors.surface, borderColor: themeColors.border },
              pressed && styles.pressed,
            ]}
            onPress={() =>
              router.push({
                pathname: '/expense/add',
                params: { expenseId: item.id },
              })
            }
          >
            <View style={styles.txIconBadge}>
              <Ionicons
                name={getCategoryIcon(item.category_name)}
                size={18}
                color={item.asset_name ? colors.accentStrong : colors.textSecondary}
              />
            </View>
            <View style={styles.txLeft}>
              <Text style={[styles.txCategory, { color: themeColors.text }]}>
                {item.category_name ?? 'Expense'}
              </Text>
              <View style={styles.txMetaRow}>
                <Text style={styles.txDate}>{item.expense_date}</Text>
                {item.payment_method ? (
                  <Text style={styles.paymentPill}>{item.payment_method}</Text>
                ) : null}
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
            <Text style={[styles.txAmount, { color: themeColors.text }]}>
              {formatInr(item.amount_minor)}
            </Text>
          </Pressable>
        )}
      />

      <Pressable
        style={({ pressed }) => [styles.fab, shadows.floating, pressed && styles.pressed]}
        onPress={() => router.push('/expense/add')}
      >
        <Text style={styles.fabText}>+ Add Expense</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  listContent: { padding: spacing.lg, paddingBottom: 104 },
  pressed: { opacity: 0.85 },
  summaryCard: {
    backgroundColor: colors.heroBg,
    borderRadius: radii.xl,
    padding: 18,
    marginBottom: spacing.xl,
  },
  summaryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    gap: spacing.sm,
  },
  monthStepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  monthBtn: {
    width: 24,
    height: 24,
    borderRadius: radii.pill,
    backgroundColor: colors.heroSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthBtnDisabled: { opacity: 0.4 },
  monthLabel: { color: colors.textOnDarkMuted, fontSize: 12, fontWeight: '600' },
  toggleGroup: {
    flexDirection: 'row',
    backgroundColor: colors.heroSurface,
    borderRadius: radii.md,
    padding: 3,
  },
  toggleBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radii.sm },
  toggleBtnActive: { backgroundColor: colors.accent },
  toggleText: { color: colors.textOnDarkMuted, fontSize: 12, fontWeight: '600' },
  toggleTextActive: { color: colors.textOnDark },
  totalAmount: {
    color: colors.textOnDark,
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.5,
    fontVariant: [...tabularNums],
    marginBottom: 10,
  },
  splitTrack: {
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.heroSurface,
    overflow: 'hidden',
    marginBottom: 8,
  },
  splitFillAsset: {
    height: '100%',
    backgroundColor: colors.accentLightText,
    borderRadius: radii.pill,
  },
  subBreakdown: { color: colors.textOnDarkMuted, fontSize: 12 },
  budgetWrap: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
  },
  budgetHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  budgetLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textOnDarkMuted,
  },
  budgetStateText: {
    fontSize: 11,
    fontWeight: '700',
  },
  budgetOk: { color: '#5EEAD4' },
  budgetWarn: { color: '#FCD34D' },
  budgetOver: { color: '#FCA5A5' },
  budgetTrack: {
    height: 6,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  budgetFill: {
    height: '100%',
    borderRadius: 99,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  recentHeading: { marginTop: 18, marginBottom: 8 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.text,
    paddingVertical: 0,
  },
  linkText: { fontSize: 13, fontWeight: '700', color: colors.accent },
  dueStrip: { gap: 10, paddingRight: 8 },
  dueCard: {
    width: 215,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'space-between',
  },
  dueHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  dueIconBadge: {
    width: 24,
    height: 24,
    borderRadius: radii.sm,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dueAssetName: { fontSize: 12, fontWeight: '700', color: colors.accent, flex: 1 },
  dueScheduleTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: 6 },
  dueStatusPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    marginBottom: 6,
  },
  dueStatusUrgent: { backgroundColor: colors.dangerBg },
  dueStatusSoon: { backgroundColor: colors.accentSoft },
  dueStatusText: { fontSize: 10, fontWeight: '700' },
  dueStatusTextUrgent: { color: colors.dangerText },
  dueStatusTextSoon: { color: colors.accentStrong },
  dueMeta: { fontSize: 12, color: colors.textMuted, marginBottom: 8 },
  dueCta: { fontSize: 12, fontWeight: '700', color: colors.text },
  emptyDueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyDueText: { fontSize: 13, color: colors.textMuted, flex: 1 },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
    gap: spacing.md,
  },
  txIconBadge: {
    width: 38,
    height: 38,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txLeft: { flex: 1 },
  txCategory: { fontSize: 14, fontWeight: '700', color: colors.text },
  txMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  txDate: { fontSize: 12, color: colors.textMuted },
  paymentPill: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
    backgroundColor: colors.surfaceTint,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  assetTag: {
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  assetTagText: { fontSize: 11, fontWeight: '600', color: colors.accentStrong },
  txNote: { fontSize: 12, color: colors.textSecondary, marginTop: 4 },
  txAmount: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
    fontVariant: [...tabularNums],
  },
  emptyListBox: { paddingVertical: 32, alignItems: 'center', gap: spacing.sm },
  emptyListText: { fontSize: 13, color: colors.textMuted },
  loadMoreBtn: {
    marginTop: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  loadMoreText: { fontSize: 13, fontWeight: '600', color: colors.text },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    backgroundColor: colors.heroBg,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: radii.pill,
  },
  fabText: { color: colors.textOnDark, fontSize: 15, fontWeight: '700' },
});

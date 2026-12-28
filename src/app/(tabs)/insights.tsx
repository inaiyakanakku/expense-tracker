import React, { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  getAssetsWithOwnershipStats,
  getDueSoonSchedules,
  getMonthlySpendSummary,
} from '../../db/repositories/assetRepo';
import { CategorySpendRow, getMonthlyCategorySpend } from '../../db/repositories/expenseRepo';
import { getMonthlyIncomeTotal } from '../../db/repositories/incomeRepo';
import { ReceivableSummary, getReceivableSummary } from '../../db/repositories/receivableRepo';
import { getMonthlyFixedCommitmentTotal } from '../../db/repositories/recurringRepo';
import { SplitListSummaryItem, listSplitsSummary } from '../../db/repositories/splitRepo';
import { useCurrency } from '../../hooks/useCurrency';
import { useAppTheme } from '../../hooks/useAppTheme';
import { evaluateBudgetStatus, getMonthlyBudgetMinor } from '../../services/budgetService';
import { colors, pageContentLayout, radii, shadows, spacing, tabularNums } from '../../theme/tokens';
import {
  getDueStatus,
  getLocalDatePlusDays,
  getLocalDateStr,
  getLocalYearMonth,
  shiftYearMonth,
} from '../../utils/dates';
import { formatMoney } from '../../utils/money';

const EMPTY_REC_SUMMARY: ReceivableSummary = {
  openCount: 0,
  totalPendingMinor: 0,
  totalCollectedMinor: 0,
  monthlyCardEmiMinor: 0,
};

export default function InsightsScreen() {
  const router = useRouter();
  useCurrency();
  const { colors: themeColors, elevation } = useAppTheme();
  const [yearMonth, setYearMonth] = useState(() => getLocalYearMonth());

  const [incomeMinor, setIncomeMinor] = useState(0);
  const [spendSummary, setSpendSummary] = useState({
    total_minor: 0,
    asset_minor: 0,
    general_minor: 0,
  });
  const [fixedMonthlyMinor, setFixedMonthlyMinor] = useState(0);
  const [monthlyBudgetMinor, setMonthlyBudgetMinor] = useState<number | null>(null);
  const [recSummary, setRecSummary] = useState<ReceivableSummary>(EMPTY_REC_SUMMARY);
  const [splits, setSplits] = useState<SplitListSummaryItem[]>([]);

  const [categoryRows, setCategoryRows] = useState<CategorySpendRow[]>([]);
  const [repairWatch, setRepairWatch] = useState<
    { id: string; name: string; repair_minor: number; purchase_price_minor: number; ratioPct: number }[]
  >([]);
  const [queue, setQueue] = useState<
    { schedule_id: string; asset_id: string; asset_name: string; title: string; next_due_date: string | null }[]
  >([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadInsights = useCallback(async () => {
    const todayStr = getLocalDateStr();
    const horizonDate = getLocalDatePlusDays(45);

    const [
      incTotal,
      spendRes,
      fixedTotal,
      budgetMinor,
      rSummary,
      splitRows,
      catBreakdown,
      assetsStats,
      upcomingRows,
    ] = await Promise.all([
      getMonthlyIncomeTotal(yearMonth).catch(() => 0),
      getMonthlySpendSummary(yearMonth).catch(() => ({
        total_minor: 0,
        asset_minor: 0,
        general_minor: 0,
      })),
      getMonthlyFixedCommitmentTotal().catch(() => 0),
      getMonthlyBudgetMinor().catch(() => null),
      getReceivableSummary().catch(() => EMPTY_REC_SUMMARY),
      listSplitsSummary().catch(() => []),
      getMonthlyCategorySpend(yearMonth),
      getAssetsWithOwnershipStats(),
      getDueSoonSchedules(horizonDate, 500, todayStr),
    ]);

    setIncomeMinor(incTotal);
    if (spendRes) setSpendSummary(spendRes);
    setFixedMonthlyMinor(fixedTotal);
    setMonthlyBudgetMinor(budgetMinor);
    setRecSummary(rSummary);
    setSplits(splitRows);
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

  async function onRefresh() {
    setRefreshing(true);
    try {
      await loadInsights();
    } finally {
      setRefreshing(false);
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

  // Cashflow & Balance metrics
  const balanceMinor = incomeMinor - spendSummary.total_minor;
  const maxCashflowBar = Math.max(1, incomeMinor, spendSummary.total_minor);
  const incomeBarPct =
    incomeMinor > 0 ? Math.max(4, Math.round((incomeMinor / maxCashflowBar) * 100)) : 0;
  const spentBarPct =
    spendSummary.total_minor > 0
      ? Math.max(4, Math.round((spendSummary.total_minor / maxCashflowBar) * 100))
      : 0;
  const savingsRatePct =
    incomeMinor > 0 ? Math.round((balanceMinor / incomeMinor) * 100) : null;
  const budgetStatus = evaluateBudgetStatus(spendSummary.total_minor, monthlyBudgetMinor);

  // Collections & Splits metrics
  const splitPendingMinor = useMemo(
    () => splits.reduce((acc, s) => acc + s.pendingMinor, 0),
    [splits]
  );
  const splitCollectedMinor = useMemo(
    () => splits.reduce((acc, s) => acc + s.collectedMinor, 0),
    [splits]
  );
  const splitUnpaidCount = useMemo(
    () => splits.reduce((acc, s) => acc + s.unpaidCount, 0),
    [splits]
  );
  const totalPendingCollectMinor = splitPendingMinor + recSummary.totalPendingMinor;
  const totalCollectedMinor = splitCollectedMinor + recSummary.totalCollectedMinor;
  const totalReceivablePool = totalPendingCollectMinor + totalCollectedMinor;
  const collectedPct =
    totalReceivablePool > 0
      ? Math.min(100, Math.round((totalCollectedMinor / totalReceivablePool) * 100))
      : 0;

  // Expense Mix (General vs Assets)
  const generalSharePct =
    spendSummary.total_minor > 0
      ? Math.round((spendSummary.general_minor / spendSummary.total_minor) * 100)
      : 0;
  const assetSharePct =
    spendSummary.total_minor > 0 ? Math.max(0, 100 - generalSharePct) : 0;

  const isCurrentMonth = yearMonth === getLocalYearMonth();

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: themeColors.bg }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {/* Header + Month Stepper */}
      <View style={styles.headerRow}>
        <Text style={[styles.heading, { color: themeColors.text }]}>Insights</Text>
        <View style={styles.monthStepper}>
          <Pressable
            accessibilityLabel="Previous month"
            style={[
              styles.monthBtn,
              { backgroundColor: themeColors.surface, borderColor: themeColors.border },
            ]}
            onPress={() => setYearMonth((m) => shiftYearMonth(m, -1))}
          >
            <Ionicons name="chevron-back" size={15} color={themeColors.text} />
          </Pressable>
          <Text style={[styles.monthLabel, { color: themeColors.text }]}>{yearMonth}</Text>
          <Pressable
            accessibilityLabel="Next month"
            disabled={isCurrentMonth}
            style={[
              styles.monthBtn,
              { backgroundColor: themeColors.surface, borderColor: themeColors.border },
              isCurrentMonth && styles.monthBtnDisabled,
            ]}
            onPress={() => setYearMonth((m) => shiftYearMonth(m, 1))}
          >
            <Ionicons
              name="chevron-forward"
              size={15}
              color={isCurrentMonth ? themeColors.textSubtle : themeColors.text}
            />
          </Pressable>
        </View>
      </View>

      {/* Cashflow & Balance Hero Card */}
      <View
        style={[
          styles.heroCard,
          elevation.card,
          {
            backgroundColor: themeColors.heroBg,
            borderColor: themeColors.border,
            borderWidth: 1,
            paddingTop: 0,
            overflow: 'hidden',
          },
        ]}
      >
        <View
          style={{
            height: 4,
            backgroundColor: themeColors.accent,
            marginHorizontal: -spacing.lg,
            marginBottom: spacing.md,
          }}
        />
        <View style={styles.heroHeaderRow}>
          <Text style={[styles.heroEyebrow, { color: themeColors.textSecondary }]}>
            Balance Left With You
          </Text>
          {savingsRatePct != null ? (
            <View
              style={[
                styles.ratePill,
                {
                  backgroundColor:
                    balanceMinor >= 0 ? themeColors.accentSoft : colors.dangerBg,
                },
              ]}
            >
              <Text
                style={[
                  styles.ratePillText,
                  {
                    color:
                      balanceMinor >= 0 ? themeColors.accentStrong : colors.dangerText,
                  },
                ]}
              >
                {savingsRatePct >= 0 ? `${savingsRatePct}% saved` : `${Math.abs(savingsRatePct)}% over`}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          style={[
            styles.heroBalance,
            {
              color: balanceMinor >= 0 ? themeColors.text : themeColors.dangerText,
            },
          ]}
        >
          {formatMoney(balanceMinor)}
        </Text>

        {/* Income vs Spent KPI grid */}
        <View style={styles.kpiGrid}>
          <View
            style={[
              styles.kpiCell,
              {
                backgroundColor: themeColors.heroSurface,
                borderColor: themeColors.border,
              },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: themeColors.textSecondary }]}>Income</Text>
            <Text style={[styles.kpiValue, { color: themeColors.successText }]}>
              {formatMoney(incomeMinor)}
            </Text>
          </View>
          <View
            style={[
              styles.kpiCell,
              {
                backgroundColor: themeColors.heroSurface,
                borderColor: themeColors.border,
              },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: themeColors.textSecondary }]}>Spent</Text>
            <Text style={[styles.kpiValue, { color: themeColors.dangerText }]}>
              {formatMoney(spendSummary.total_minor)}
            </Text>
          </View>
          <View
            style={[
              styles.kpiCell,
              {
                backgroundColor: themeColors.heroSurface,
                borderColor: themeColors.border,
              },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: themeColors.textSecondary }]}>Fixed/mo</Text>
            <Text style={[styles.kpiValue, { color: themeColors.text }]}>
              {formatMoney(fixedMonthlyMinor)}
            </Text>
          </View>
        </View>

        {/* Visual Income vs Spent Chart */}
        <View style={styles.chartBlock}>
          <View style={styles.chartRow}>
            <Text style={[styles.chartLabel, { color: themeColors.textSecondary }]}>In</Text>
            <View style={[styles.chartTrack, { backgroundColor: themeColors.border }]}>
              <View
                style={[
                  styles.chartFill,
                  { width: `${incomeBarPct}%`, backgroundColor: themeColors.successText },
                ]}
              />
            </View>
            <Text style={[styles.chartAmt, { color: themeColors.text }]}>
              {formatMoney(incomeMinor)}
            </Text>
          </View>
          <View style={styles.chartRow}>
            <Text style={[styles.chartLabel, { color: themeColors.textSecondary }]}>Out</Text>
            <View style={[styles.chartTrack, { backgroundColor: themeColors.border }]}>
              <View
                style={[
                  styles.chartFill,
                  {
                    width: `${spentBarPct}%`,
                    backgroundColor:
                      balanceMinor < 0 ? themeColors.dangerText : themeColors.accent,
                  },
                ]}
              />
            </View>
            <Text style={[styles.chartAmt, { color: themeColors.text }]}>
              {formatMoney(spendSummary.total_minor)}
            </Text>
          </View>
        </View>

        {budgetStatus ? (
          <View style={[styles.budgetWrap, { borderTopColor: themeColors.border }]}>
            <View style={styles.barHeader}>
              <Text style={[styles.budgetText, { color: themeColors.textSecondary }]}>
                Monthly Budget: {formatMoney(budgetStatus.budgetMinor)} ({budgetStatus.percentUsed}%)
              </Text>
              <Text
                style={[
                  styles.budgetText,
                  {
                    fontWeight: '700',
                    color:
                      budgetStatus.state === 'over'
                        ? themeColors.dangerText
                        : themeColors.successText,
                  },
                ]}
              >
                {budgetStatus.state === 'over'
                  ? `Over ${formatMoney(Math.abs(budgetStatus.remainingMinor))}`
                  : `${formatMoney(budgetStatus.remainingMinor)} left`}
              </Text>
            </View>
            <View style={[styles.track, { backgroundColor: themeColors.border }]}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${Math.min(100, budgetStatus.percentUsed)}%`,
                    backgroundColor:
                      budgetStatus.state === 'over'
                        ? themeColors.dangerText
                        : themeColors.accent,
                  },
                ]}
              />
            </View>
          </View>
        ) : null}
      </View>

      {/* Collections & Splits Chart Card */}
      <Text style={[styles.sectionTitle, { color: themeColors.text }]}>
        Collections &amp; Splits
      </Text>
      <Pressable
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: themeColors.surface, borderColor: themeColors.border },
        ]}
        onPress={() => router.push('/(tabs)/splits')}
      >
        <View style={styles.barHeader}>
          <View>
            <Text style={[styles.collectEyebrow, { color: themeColors.textMuted }]}>
              Total Pending to Collect
            </Text>
            <Text
              style={[
                styles.collectTotal,
                {
                  color:
                    totalPendingCollectMinor > 0
                      ? themeColors.dangerText
                      : themeColors.successText,
                },
              ]}
            >
              {formatMoney(totalPendingCollectMinor)}
            </Text>
          </View>
          <Text style={[styles.queueCta, { color: themeColors.accentStrong }]}>
            Manage →
          </Text>
        </View>

        <View style={styles.barBlock}>
          <View style={styles.barHeader}>
            <Text style={[styles.smallMeta, { color: themeColors.textSecondary }]}>
              Collected: {formatMoney(totalCollectedMinor)}
            </Text>
            <Text style={[styles.smallMeta, { color: themeColors.textMuted }]}>
              {totalReceivablePool > 0 ? `${collectedPct}% collected` : 'No dues yet'}
            </Text>
          </View>
          <View style={[styles.track, { backgroundColor: themeColors.surfaceMuted }]}>
            <View
              style={[
                styles.fill,
                { width: `${collectedPct}%`, backgroundColor: themeColors.successText },
              ]}
            />
          </View>
        </View>

        <View style={styles.twoCol}>
          <View
            style={[
              styles.miniStatBox,
              { backgroundColor: themeColors.surfaceMuted, borderColor: themeColors.border },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: themeColors.textMuted }]}>Split Bills</Text>
            <Text style={[styles.miniStatVal, { color: themeColors.text }]}>
              {formatMoney(splitPendingMinor)}
            </Text>
            <Text style={[styles.miniStatSub, { color: themeColors.textMuted }]}>
              {splitUnpaidCount} unpaid · {splits.length} total
            </Text>
          </View>
          <View
            style={[
              styles.miniStatBox,
              { backgroundColor: themeColors.surfaceMuted, borderColor: themeColors.border },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: themeColors.textMuted }]}>
              Friends &amp; Loans
            </Text>
            <Text style={[styles.miniStatVal, { color: themeColors.text }]}>
              {formatMoney(recSummary.totalPendingMinor)}
            </Text>
            <Text style={[styles.miniStatSub, { color: themeColors.textMuted }]}>
              {recSummary.openCount} open due(s)
            </Text>
          </View>
        </View>
      </Pressable>

      {/* Expense Mix Chart */}
      <Text style={[styles.sectionTitle, { color: themeColors.text }]}>
        Expense Mix ({yearMonth})
      </Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: themeColors.surface, borderColor: themeColors.border },
        ]}
      >
        <View style={[styles.stackedTrack, { backgroundColor: themeColors.surfaceMuted }]}>
          {spendSummary.total_minor > 0 ? (
            <>
              <View
                style={{
                  width: `${generalSharePct}%`,
                  height: '100%',
                  backgroundColor: themeColors.accent,
                }}
              />
              <View
                style={{
                  width: `${assetSharePct}%`,
                  height: '100%',
                  backgroundColor: themeColors.successText,
                }}
              />
            </>
          ) : null}
        </View>
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: themeColors.accent }]} />
            <Text style={[styles.smallMeta, { color: themeColors.text }]}>
              General: {formatMoney(spendSummary.general_minor)} ({generalSharePct}%)
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: themeColors.successText }]} />
            <Text style={[styles.smallMeta, { color: themeColors.text }]}>
              Assets: {formatMoney(spendSummary.asset_minor)} ({assetSharePct}%)
            </Text>
          </View>
        </View>
      </View>

      {/* Spending by Category */}
      <Text style={[styles.sectionTitle, { color: themeColors.text }]}>
        Spending by Category ({yearMonth})
      </Text>
      <View
        style={[
          styles.card,
          shadows.card,
          { backgroundColor: themeColors.surface, borderColor: themeColors.border },
        ]}
      >
        {categoryRows.length === 0 ? (
          <Text style={[styles.muted, { color: themeColors.textSecondary }]}>
            Log expenses this month to see category breakdowns.
          </Text>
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
                  <Text style={[styles.barLabel, { color: themeColors.text }]}>
                    {row.category_name ?? 'Other'}{' '}
                    <Text style={[styles.barSharePct, { color: themeColors.textMuted }]}>
                      ({sharePct}%)
                    </Text>
                  </Text>
                  <Text style={[styles.barValue, { color: themeColors.text }]}>
                    {formatMoney(row.total_minor)}
                  </Text>
                </View>
                <View style={[styles.track, { backgroundColor: themeColors.surfaceMuted }]}>
                  <View
                    style={[
                      styles.fill,
                      { width: `${widthPct}%`, backgroundColor: themeColors.accent },
                    ]}
                  />
                </View>
              </View>
            );
          })
        )}
      </View>

      {/* Repair-vs-Replace Watch */}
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

      {/* Upcoming Reminders */}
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
              style={[
                styles.queueRow,
                { backgroundColor: themeColors.surface, borderColor: themeColors.border },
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
              <View style={styles.queueLeft}>
                <Text style={[styles.queueTitle, { color: themeColors.text }]}>
                  {item.asset_name} · {item.title}
                </Text>
                <View style={styles.queueMetaRow}>
                  <Text style={[styles.queueDate, { color: themeColors.textMuted }]}>
                    Due: {item.next_due_date ?? 'Mileage threshold'}
                  </Text>
                  {dueStatus ? (
                    <Text
                      style={[
                        styles.queueStatusText,
                        isUrgent ? styles.queueStatusUrgent : { color: themeColors.accentStrong },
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

      {/* Link to Settings */}
      <Pressable
        style={[
          styles.settingsLinkCard,
          { backgroundColor: themeColors.surface, borderColor: themeColors.border },
        ]}
        onPress={() => router.push('/settings')}
      >
        <Ionicons name="settings-outline" size={18} color={themeColors.accentStrong} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.settingsLinkTitle, { color: themeColors.text }]}>
            Cloud Sync, Data &amp; Backup
          </Text>
          <Text style={[styles.settingsLinkSub, { color: themeColors.textMuted }]}>
            Manage Firebase sync, JSON/CSV exports, restore &amp; preferences in Settings
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={themeColors.textMuted} />
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: 44, ...pageContentLayout },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  heading: { fontSize: 22, fontWeight: '800' },
  monthStepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  monthLabel: { fontSize: 13, fontWeight: '700', fontVariant: [...tabularNums] },
  monthBtn: {
    width: 28,
    height: 28,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthBtnDisabled: { opacity: 0.4 },
  heroCard: {
    borderRadius: radii.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  heroHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heroEyebrow: { fontSize: 12, fontWeight: '700' },
  ratePill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  ratePillText: { fontSize: 11, fontWeight: '700' },
  heroBalance: {
    fontSize: 32,
    fontWeight: '800',
    fontVariant: [...tabularNums],
    marginTop: 2,
    marginBottom: 12,
  },
  kpiGrid: { flexDirection: 'row', gap: 8 },
  kpiCell: {
    flex: 1,
    borderRadius: radii.md,
    borderWidth: 1,
    padding: 10,
  },
  kpiLabel: { fontSize: 11, fontWeight: '600' },
  kpiValue: {
    fontSize: 13,
    fontWeight: '800',
    marginTop: 3,
    fontVariant: [...tabularNums],
  },
  chartBlock: { marginTop: 12, gap: 6 },
  chartRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chartLabel: { width: 26, fontSize: 11, fontWeight: '700' },
  chartTrack: { flex: 1, height: 8, borderRadius: radii.pill, overflow: 'hidden' },
  chartFill: { height: '100%', borderRadius: radii.pill },
  chartAmt: {
    width: 78,
    textAlign: 'right',
    fontSize: 11,
    fontWeight: '700',
    fontVariant: [...tabularNums],
  },
  budgetWrap: { marginTop: 12, paddingTop: 10, borderTopWidth: 1 },
  budgetText: { fontSize: 11, fontWeight: '600' },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  collectEyebrow: { fontSize: 11, fontWeight: '600' },
  collectTotal: {
    fontSize: 22,
    fontWeight: '800',
    fontVariant: [...tabularNums],
    marginTop: 2,
    marginBottom: 10,
  },
  twoCol: { flexDirection: 'row', gap: 8, marginTop: 6 },
  miniStatBox: {
    flex: 1,
    borderRadius: radii.md,
    borderWidth: 1,
    padding: 10,
  },
  miniStatVal: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: [...tabularNums],
    marginTop: 2,
  },
  miniStatSub: { fontSize: 11, marginTop: 2 },
  stackedTrack: {
    flexDirection: 'row',
    height: 12,
    borderRadius: radii.pill,
    overflow: 'hidden',
    marginBottom: 10,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  smallMeta: { fontSize: 12, fontWeight: '600' },
  muted: { fontSize: 13, lineHeight: 19 },
  alertCard: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  alertTitle: { fontSize: 14, fontWeight: '700', color: colors.dangerText },
  alertSub: { fontSize: 12, color: colors.dangerText, marginTop: 3 },
  barBlock: { marginBottom: 10 },
  barHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  barLabel: { fontSize: 13, fontWeight: '600' },
  barSharePct: { fontSize: 12, fontWeight: '500' },
  barValue: { fontSize: 13, fontWeight: '700', fontVariant: [...tabularNums] },
  track: { height: 8, borderRadius: radii.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radii.pill },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  queueLeft: { flex: 1 },
  queueTitle: { fontSize: 14, fontWeight: '700' },
  queueMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 },
  queueDate: { fontSize: 12 },
  queueStatusText: { fontSize: 11, fontWeight: '700' },
  queueStatusUrgent: { color: colors.dangerText },
  queueCta: { fontSize: 13, fontWeight: '700' },
  settingsLinkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  settingsLinkTitle: { fontSize: 14, fontWeight: '700' },
  settingsLinkSub: { fontSize: 12, marginTop: 2 },
});

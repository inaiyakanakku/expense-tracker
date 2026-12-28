import React, { useCallback, useState } from 'react';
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
import Ionicons from '@expo/vector-icons/Ionicons';
import { getMonthlySpendSummary } from '../../db/repositories/assetRepo';
import {
  INCOME_SOURCE_OPTIONS,
  IncomeEntryRow,
  IncomeSourceType,
  createIncomeEntry,
  deleteIncomeEntry,
  getMonthlyIncomeTotal,
  listIncomeEntries,
} from '../../db/repositories/incomeRepo';
import { getReceivableSummary } from '../../db/repositories/receivableRepo';
import {
  BILL_KIND_OPTIONS,
  BillKind,
  RecurringBillRow,
  createRecurringBill,
  deleteRecurringBill,
  getMonthlyFixedCommitmentTotal,
  listRecurringBills,
  markRecurringBillPaid,
} from '../../db/repositories/recurringRepo';
import { listSplitsSummary } from '../../db/repositories/splitRepo';
import { useAppTheme } from '../../hooks/useAppTheme';
import { useCurrency } from '../../hooks/useCurrency';
import { pageContentLayout, radii, spacing, tabularNums } from '../../theme/tokens';
import {
  getLocalDateStr,
  getLocalYearMonth,
  shiftYearMonth,
} from '../../utils/dates';
import { formatMoney, parseAmountToMinor } from '../../utils/money';

type PlanSection = 'fixed' | 'income';

export default function PlanScreen() {
  useCurrency();
  const router = useRouter();
  const { colors, elevation } = useAppTheme();

  const [yearMonth, setYearMonth] = useState(() => getLocalYearMonth());
  const [section, setSection] = useState<PlanSection>('fixed');
  const [refreshing, setRefreshing] = useState(false);

  // Summary KPIs
  const [incomeTotal, setIncomeTotal] = useState(0);
  const [expenseTotal, setExpenseTotal] = useState(0);
  const [fixedTotal, setFixedTotal] = useState(0);
  const [toCollectTotal, setToCollectTotal] = useState(0);

  // Lists
  const [bills, setBills] = useState<RecurringBillRow[]>([]);
  const [incomeEntries, setIncomeEntries] = useState<IncomeEntryRow[]>([]);
  const [showCompletedBills, setShowCompletedBills] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Fixed / EMI form state
  const [showBillForm, setShowBillForm] = useState(false);
  const [billKind, setBillKind] = useState<BillKind>('emi');
  const [billTitle, setBillTitle] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billDueDate, setBillDueDate] = useState(() => getLocalDateStr());
  const [billInterval, setBillInterval] = useState('1');
  const [billTotalMonths, setBillTotalMonths] = useState('');
  const [billPaidMonths, setBillPaidMonths] = useState('0');

  // Income form state
  const [showIncomeForm, setShowIncomeForm] = useState(false);
  const [incSourceType, setIncSourceType] = useState<IncomeSourceType>('salary');
  const [incSourceName, setIncSourceName] = useState('');
  const [incAmount, setIncAmount] = useState('');
  const [incDate, setIncDate] = useState(() => getLocalDateStr());
  const [incNotes, setIncNotes] = useState('');

  function showToast(msg: string) {
    setFeedback(msg);
    setTimeout(() => {
      setFeedback((prev) => (prev === msg ? null : prev));
    }, 4000);
  }

  const loadPlan = useCallback(async () => {
    const [incSum, spendSum, fixedSum, rSum, billRows, incRows, splitRows] =
      await Promise.all([
        getMonthlyIncomeTotal(yearMonth),
        getMonthlySpendSummary(yearMonth),
        getMonthlyFixedCommitmentTotal(),
        getReceivableSummary(),
        listRecurringBills(showCompletedBills),
        listIncomeEntries(yearMonth),
        listSplitsSummary(),
      ]);
    const splitPending = splitRows.reduce((acc, s) => acc + s.pendingMinor, 0);
    setIncomeTotal(incSum);
    setExpenseTotal(spendSum?.total_minor ?? 0);
    setFixedTotal(fixedSum);
    setToCollectTotal(rSum.totalPendingMinor + splitPending);
    setBills(billRows);
    setIncomeEntries(incRows);
  }, [showCompletedBills, yearMonth]);

  useFocusEffect(
    useCallback(() => {
      loadPlan().catch(() => {});
    }, [loadPlan])
  );

  async function onRefresh() {
    setRefreshing(true);
    try {
      await loadPlan();
    } finally {
      setRefreshing(false);
    }
  }

  // --- Handlers: Fixed / EMIs ---
  async function handleSaveBill() {
    const amountMinor = parseAmountToMinor(billAmount);
    if (!billTitle.trim() || amountMinor == null || amountMinor <= 0) {
      Alert.alert('Invalid entry', 'Enter a name and positive monthly amount.');
      return;
    }
    const supportsTenure = billKind === 'emi' || billKind === 'chit_gold';
    const intervalMonths = Math.max(1, Number.parseInt(billInterval.trim() || '1', 10) || 1);
    const totalInst =
      supportsTenure && billTotalMonths.trim()
        ? Number.parseInt(billTotalMonths.trim(), 10)
        : null;
    const paidInst = supportsTenure
      ? Math.max(0, Number.parseInt(billPaidMonths.trim() || '0', 10) || 0)
      : 0;
    try {
      await createRecurringBill({
        title: billTitle,
        amountMinor,
        intervalMonths,
        nextDueDate: billDueDate.trim(),
        billKind,
        totalInstallments: totalInst && totalInst > 0 ? totalInst : null,
        paidInstallments: paidInst,
      });
      setBillTitle('');
      setBillAmount('');
      setBillTotalMonths('');
      setBillPaidMonths('0');
      setShowBillForm(false);
      await loadPlan();
      showToast('Fixed payment schedule added.');
    } catch (err) {
      Alert.alert('Save failed', err instanceof Error ? err.message : 'Unable to save schedule.');
    }
  }

  async function handlePayBill(bill: RecurringBillRow) {
    try {
      const res = await markRecurringBillPaid(bill, getLocalDateStr());
      await loadPlan();
      showToast(
        res.completed
          ? `${bill.title} completed! Final installment logged.`
          : `${bill.title} logged. Next due: ${res.nextDueDate}`
      );
    } catch (err) {
      Alert.alert('Update failed', err instanceof Error ? err.message : 'Unable to mark paid.');
    }
  }

  async function handleDeleteBill(id: string) {
    await deleteRecurringBill(id);
    await loadPlan();
  }

  // --- Handlers: Income ---
  async function handleSaveIncome() {
    const amountMinor = parseAmountToMinor(incAmount);
    if (!incSourceName.trim() || amountMinor == null || amountMinor <= 0) {
      Alert.alert('Invalid income', 'Enter a source name and positive amount.');
      return;
    }
    try {
      await createIncomeEntry({
        sourceName: incSourceName,
        sourceType: incSourceType,
        amountMinor,
        receivedDate: incDate.trim(),
        notes: incNotes.trim() || null,
      });
      setIncSourceName('');
      setIncAmount('');
      setIncNotes('');
      setShowIncomeForm(false);
      await loadPlan();
      showToast('Income recorded.');
    } catch (err) {
      Alert.alert('Save failed', err instanceof Error ? err.message : 'Unable to save income.');
    }
  }

  async function handleDeleteIncome(id: string) {
    await deleteIncomeEntry(id);
    await loadPlan();
  }

  const netMinor = incomeTotal - expenseTotal;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      keyboardShouldPersistTaps="handled"
    >
      {/* Monthly Cashflow Hero Card */}
      <View
        style={[
          styles.heroCard,
          elevation.card,
          {
            backgroundColor: colors.heroBg,
            borderColor: colors.border,
            borderWidth: 1,
            paddingTop: 0,
            overflow: 'hidden',
          },
        ]}
      >
        <View
          style={{
            height: 4,
            backgroundColor: colors.accent,
            marginHorizontal: -spacing.lg,
            marginBottom: spacing.md,
          }}
        />
        <View style={styles.monthRow}>
          <Pressable
            accessibilityLabel="Previous month"
            style={[
              styles.monthBtn,
              {
                backgroundColor: colors.heroSurface,
                borderWidth: 1,
                borderColor: colors.border,
              },
            ]}
            onPress={() => setYearMonth((m) => shiftYearMonth(m, -1))}
          >
            <Ionicons name="chevron-back" size={16} color={colors.text} />
          </Pressable>
          <Text style={[styles.monthTitle, { color: colors.text }]}>{yearMonth} Cashflow</Text>
          <Pressable
            accessibilityLabel="Next month"
            style={[
              styles.monthBtn,
              {
                backgroundColor: colors.heroSurface,
                borderWidth: 1,
                borderColor: colors.border,
              },
            ]}
            onPress={() => setYearMonth((m) => shiftYearMonth(m, 1))}
          >
            <Ionicons name="chevron-forward" size={16} color={colors.text} />
          </Pressable>
        </View>

        <View style={styles.kpiGrid}>
          <View
            style={[
              styles.kpiCell,
              {
                backgroundColor: colors.heroSurface,
                borderWidth: 1,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Income</Text>
            <Text style={[styles.kpiValue, { color: colors.successText }]}>
              {formatMoney(incomeTotal)}
            </Text>
          </View>
          <View
            style={[
              styles.kpiCell,
              {
                backgroundColor: colors.heroSurface,
                borderWidth: 1,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Spent</Text>
            <Text style={[styles.kpiValue, { color: colors.text }]}>
              {formatMoney(expenseTotal)}
            </Text>
          </View>
          <View
            style={[
              styles.kpiCell,
              {
                backgroundColor: colors.heroSurface,
                borderWidth: 1,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Net</Text>
            <Text
              style={[
                styles.kpiValue,
                { color: netMinor >= 0 ? colors.successText : colors.dangerText },
              ]}
            >
              {formatMoney(netMinor)}
            </Text>
          </View>
        </View>

        <View style={styles.heroFooter}>
          <Text style={[styles.heroFootText, { color: colors.textSecondary }]}>
            Fixed/mo: {formatMoney(fixedTotal)}
          </Text>
          <Pressable onPress={() => router.push('/(tabs)/splits')}>
            <Text style={[styles.heroFootText, { color: colors.accentStrong }]}>
              To Collect: {formatMoney(toCollectTotal)} →
            </Text>
          </Pressable>
        </View>
      </View>

      {feedback ? (
        <View
          style={[
            styles.toast,
            { backgroundColor: colors.accentSoft, borderColor: colors.accent },
          ]}
        >
          <Text style={[styles.toastText, { color: colors.accentStrong }]}>{feedback}</Text>
        </View>
      ) : null}

      {/* Section Switcher: Fixed & EMIs / Income */}
      <View
        style={[
          styles.segmentRow,
          { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
        ]}
      >
        {(
          [
            {
              key: 'fixed',
              label: `Fixed & EMIs${bills.length > 0 ? ` (${bills.length})` : ''}`,
              icon: 'calendar-outline' as const,
            },
            {
              key: 'income',
              label: `Income${incomeEntries.length > 0 ? ` (${incomeEntries.length})` : ''}`,
              icon: 'trending-up-outline' as const,
            },
          ] as {
            key: PlanSection;
            label: string;
            icon: React.ComponentProps<typeof Ionicons>['name'];
          }[]
        ).map((item) => {
          const active = section === item.key;
          return (
            <Pressable
              key={item.key}
              style={[
                styles.segmentBtn,
                active && [
                  styles.segmentBtnActive,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ],
              ]}
              onPress={() => setSection(item.key)}
            >
              <Ionicons
                name={item.icon}
                size={15}
                color={active ? colors.accentStrong : colors.textMuted}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.segmentText,
                  { color: active ? colors.text : colors.textMuted },
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* SECTION 1: Fixed Commitments & EMIs */}
      {section === 'fixed' ? (
        <View style={styles.sectionWrap}>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Monthly Fixed & EMI Schedules
            </Text>
            <Pressable onPress={() => setShowBillForm((v) => !v)}>
              <Text style={[styles.actionLink, { color: colors.accentStrong }]}>
                {showBillForm ? 'Cancel' : '+ Add Fixed'}
              </Text>
            </Pressable>
          </View>

          {showBillForm ? (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 8 }}
              >
                {BILL_KIND_OPTIONS.map((opt) => {
                  const active = billKind === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? colors.heroBg : colors.surfaceMuted,
                          borderColor: active ? colors.accent : colors.borderStrong,
                        },
                      ]}
                      onPress={() => {
                        setBillKind(opt.key);
                        if (opt.key !== 'emi' && opt.key !== 'chit_gold') {
                          setBillTotalMonths('');
                          setBillPaidMonths('0');
                        }
                      }}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: active ? colors.textOnDark : colors.text },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <TextInput
                style={[
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.borderStrong,
                  },
                ]}
                value={billTitle}
                onChangeText={setBillTitle}
                placeholder="Name (e.g. Car EMI, Chess Class, Chit, Gold, Jio)"
                placeholderTextColor={colors.textMuted}
              />
              <View style={styles.twoCol}>
                <TextInput
                  style={[
                    styles.input,
                    styles.half,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceMuted,
                      borderColor: colors.borderStrong,
                    },
                  ]}
                  value={billAmount}
                  onChangeText={setBillAmount}
                  placeholder="Monthly amount"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                />
                <TextInput
                  style={[
                    styles.input,
                    styles.half,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceMuted,
                      borderColor: colors.borderStrong,
                    },
                  ]}
                  value={billDueDate}
                  onChangeText={setBillDueDate}
                  placeholder="Next due YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              {billKind === 'emi' || billKind === 'chit_gold' ? (
                <View style={styles.twoCol}>
                  <TextInput
                    style={[
                      styles.input,
                      styles.half,
                      {
                        color: colors.text,
                        backgroundColor: colors.surfaceMuted,
                        borderColor: colors.borderStrong,
                      },
                    ]}
                    value={billTotalMonths}
                    onChangeText={setBillTotalMonths}
                    placeholder="Total months (12, 18...)"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                  />
                  <TextInput
                    style={[
                      styles.input,
                      styles.half,
                      {
                        color: colors.text,
                        backgroundColor: colors.surfaceMuted,
                        borderColor: colors.borderStrong,
                      },
                    ]}
                    value={billPaidMonths}
                    onChangeText={setBillPaidMonths}
                    placeholder="Already paid (0)"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                  />
                </View>
              ) : (
                <Text style={[styles.muted, { color: colors.textMuted, marginBottom: 8 }]}>
                  Ongoing schedule — no end date. Automatically rolls forward each time you mark Paid.
                </Text>
              )}
              <TextInput
                style={[
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.borderStrong,
                  },
                ]}
                value={billInterval}
                onChangeText={setBillInterval}
                placeholder="Repeat every N months (default 1)"
                placeholderTextColor={colors.textMuted}
                keyboardType="number-pad"
              />
              <Pressable
                style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                onPress={handleSaveBill}
              >
                <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
                  Save Schedule
                </Text>
              </Pressable>
            </View>
          ) : null}

          {bills.length === 0 ? (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.muted, { color: colors.textMuted }]}>
                Add EMIs (12/18 mo), child class fees (Chess, Abacus, Dance), mobile, broadband, chit funds, or gold investments.
              </Text>
            </View>
          ) : (
            bills.map((bill) => {
              const hasTenure = bill.total_installments != null && bill.total_installments > 0;
              const pct = hasTenure
                ? Math.min(
                    100,
                    Math.round((bill.paid_installments / bill.total_installments!) * 100)
                  )
                : 0;
              const remaining = hasTenure
                ? Math.max(0, bill.total_installments! - bill.paid_installments)
                : null;
              const kindLabel =
                BILL_KIND_OPTIONS.find((k) => k.key === bill.bill_kind)?.label ?? 'Fixed';
              return (
                <View
                  key={bill.id}
                  style={[
                    styles.card,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.itemTitle, { color: colors.text }]}>
                        {bill.title}
                      </Text>
                      <Text style={[styles.itemSub, { color: colors.textMuted }]}>
                        {kindLabel} · {formatMoney(bill.amount_minor)} · Due {bill.next_due_date}
                      </Text>
                    </View>
                    {bill.is_active ? (
                      <Pressable
                        style={[styles.pillBtn, { backgroundColor: colors.accentSoft }]}
                        onPress={() => handlePayBill(bill)}
                      >
                        <Text style={[styles.pillBtnText, { color: colors.accentStrong }]}>
                          Paid
                        </Text>
                      </Pressable>
                    ) : (
                      <Text style={[styles.doneTag, { color: colors.accentStrong }]}>Done</Text>
                    )}
                    <Pressable style={{ padding: 6 }} onPress={() => handleDeleteBill(bill.id)}>
                      <Ionicons name="trash-outline" size={16} color={colors.dangerText} />
                    </Pressable>
                  </View>

                  {hasTenure ? (
                    <View style={styles.progressWrap}>
                      <Text style={[styles.progressLabel, { color: colors.textMuted }]}>
                        {bill.paid_installments} / {bill.total_installments} mo paid · {remaining}{' '}
                        left
                      </Text>
                      <View style={[styles.track, { backgroundColor: colors.surfaceMuted }]}>
                        <View
                          style={[
                            styles.fill,
                            { width: `${pct}%`, backgroundColor: colors.accent },
                          ]}
                        />
                      </View>
                    </View>
                  ) : (
                    <Text
                      style={[styles.progressLabel, { color: colors.textMuted, marginTop: 4 }]}
                    >
                      Ongoing · no end date
                      {bill.paid_installments > 0 ? ` (${bill.paid_installments} paid)` : ''}
                    </Text>
                  )}
                </View>
              );
            })
          )}

          <Pressable onPress={() => setShowCompletedBills((v) => !v)}>
            <Text style={[styles.toggleLink, { color: colors.textMuted }]}>
              {showCompletedBills ? 'Hide completed EMIs' : 'Show completed EMIs'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* SECTION 2: Multiple Income Sources */}
      {section === 'income' ? (
        <View style={styles.sectionWrap}>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Income Sources ({yearMonth})
            </Text>
            <Pressable onPress={() => setShowIncomeForm((v) => !v)}>
              <Text style={[styles.actionLink, { color: colors.accentStrong }]}>
                {showIncomeForm ? 'Cancel' : '+ Add Income'}
              </Text>
            </Pressable>
          </View>

          {showIncomeForm ? (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 8 }}
              >
                {INCOME_SOURCE_OPTIONS.map((opt) => {
                  const active = incSourceType === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? colors.heroBg : colors.surfaceMuted,
                          borderColor: active ? colors.accent : colors.borderStrong,
                        },
                      ]}
                      onPress={() => setIncSourceType(opt.key)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: active ? colors.textOnDark : colors.text },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <TextInput
                style={[
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.borderStrong,
                  },
                ]}
                value={incSourceName}
                onChangeText={setIncSourceName}
                placeholder="Source name (e.g. Company Salary, Freelance)"
                placeholderTextColor={colors.textMuted}
              />
              <View style={styles.twoCol}>
                <TextInput
                  style={[
                    styles.input,
                    styles.half,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceMuted,
                      borderColor: colors.borderStrong,
                    },
                  ]}
                  value={incAmount}
                  onChangeText={setIncAmount}
                  placeholder="Amount"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                />
                <TextInput
                  style={[
                    styles.input,
                    styles.half,
                    {
                      color: colors.text,
                      backgroundColor: colors.surfaceMuted,
                      borderColor: colors.borderStrong,
                    },
                  ]}
                  value={incDate}
                  onChangeText={setIncDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              <TextInput
                style={[
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.borderStrong,
                  },
                ]}
                value={incNotes}
                onChangeText={setIncNotes}
                placeholder="Notes (optional)"
                placeholderTextColor={colors.textMuted}
              />
              <Pressable
                style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                onPress={handleSaveIncome}
              >
                <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
                  Save Income
                </Text>
              </Pressable>
            </View>
          ) : null}

          {incomeEntries.length === 0 ? (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.muted, { color: colors.textMuted }]}>
                No income entries for {yearMonth} yet. Collected split &amp; friend repayments also appear here automatically.
              </Text>
            </View>
          ) : (
            incomeEntries.map((entry) => (
              <View
                key={entry.id}
                style={[
                  styles.card,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.itemTitle, { color: colors.text }]}>
                      {entry.source_name}
                    </Text>
                    <Text style={[styles.itemSub, { color: colors.textMuted }]}>
                      {entry.received_date}
                      {entry.source_type === 'friend_repayment' ? ' · Friend Repayment' : ''}
                      {entry.notes ? ` · ${entry.notes}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.incomeAmount, { color: colors.accentStrong }]}>
                    +{formatMoney(entry.amount_minor)}
                  </Text>
                  <Pressable style={{ padding: 6 }} onPress={() => handleDeleteIncome(entry.id)}>
                    <Ionicons name="trash-outline" size={16} color={colors.dangerText} />
                  </Pressable>
                </View>
              </View>
            ))
          )}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: spacing.lg,
    paddingBottom: 40,
    ...pageContentLayout,
  },
  heroCard: {
    borderRadius: radii.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  monthBtn: {
    padding: 6,
    borderRadius: 99,
  },
  monthTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  kpiGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiCell: {
    flex: 1,
    borderRadius: radii.md,
    padding: 10,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  kpiValue: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 3,
    fontVariant: [...tabularNums],
  },
  heroFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  heroFootText: {
    fontSize: 12,
    fontWeight: '600',
  },
  toast: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
  },
  toastText: { fontSize: 13, fontWeight: '700' },
  segmentRow: {
    flexDirection: 'row',
    borderRadius: radii.md,
    borderWidth: 1,
    padding: 4,
    gap: 4,
    marginBottom: 14,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
  },
  segmentBtnActive: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '700',
  },
  sectionWrap: { gap: 10 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800' },
  actionLink: { fontSize: 13, fontWeight: '700' },
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.md,
    gap: 6,
  },
  chip: {
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 6,
  },
  chipText: { fontSize: 12, fontWeight: '700' },
  input: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    marginBottom: 8,
  },
  twoCol: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  primaryBtn: {
    borderRadius: radii.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryBtnText: { fontSize: 13, fontWeight: '700' },
  muted: { fontSize: 12, lineHeight: 18 },
  itemTitle: { fontSize: 14, fontWeight: '700' },
  itemSub: { fontSize: 12, marginTop: 2 },
  incomeAmount: { fontSize: 14, fontWeight: '800', fontVariant: [...tabularNums] },
  pillBtn: {
    borderRadius: radii.sm,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  pillBtnText: { fontSize: 12, fontWeight: '700' },
  doneTag: { fontSize: 12, fontWeight: '700', paddingHorizontal: 8 },
  progressWrap: { marginTop: 6, gap: 4 },
  progressLabel: { fontSize: 11 },
  track: { height: 6, borderRadius: 99, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 99 },
  toggleLink: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    paddingVertical: 6,
  },
});

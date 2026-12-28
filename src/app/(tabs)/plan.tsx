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
  SplitGroupWithCounts,
  archiveSplitGroup,
  createSplitGroup,
  listSplitGroupsWithCounts,
} from '../../db/repositories/splitGroupRepo';
import {
  SplitListSummaryItem,
  listSplitsSummary,
} from '../../db/repositories/splitRepo';
import {
  INCOME_SOURCE_OPTIONS,
  IncomeEntryRow,
  IncomeSourceType,
  createIncomeEntry,
  deleteIncomeEntry,
  getMonthlyIncomeTotal,
  listIncomeEntries,
} from '../../db/repositories/incomeRepo';
import {
  ReceivableKind,
  ReceivablePaymentRow,
  ReceivableRow,
  ReceivableSummary,
  createReceivable,
  deleteReceivable,
  getPaymentsForReceivable,
  getReceivableSummary,
  listReceivables,
  recordReceivablePayment,
} from '../../db/repositories/receivableRepo';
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
import { useAppTheme } from '../../hooks/useAppTheme';
import { useCurrency } from '../../hooks/useCurrency';
import { pageContentLayout, radii, spacing, tabularNums } from '../../theme/tokens';
import {
  getLocalDateStr,
  getLocalYearMonth,
  shiftYearMonth,
} from '../../utils/dates';
import { formatMoney, parseAmountToMinor } from '../../utils/money';

type PlanSection = 'fixed' | 'income' | 'friends';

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
  const [recSummary, setRecSummary] = useState<ReceivableSummary>({
    openCount: 0,
    totalPendingMinor: 0,
    totalCollectedMinor: 0,
    monthlyCardEmiMinor: 0,
  });

  // Lists
  const [bills, setBills] = useState<RecurringBillRow[]>([]);
  const [incomeEntries, setIncomeEntries] = useState<IncomeEntryRow[]>([]);
  const [receivables, setReceivables] = useState<ReceivableRow[]>([]);
  const [splits, setSplits] = useState<SplitListSummaryItem[]>([]);
  const [splitGroups, setSplitGroups] = useState<SplitGroupWithCounts[]>([]);
  const [showSettled, setShowSettled] = useState(false);
  const [showCompletedBills, setShowCompletedBills] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Split Group form state
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupMemberName, setGroupMemberName] = useState('');
  const [groupMemberPhone, setGroupMemberPhone] = useState('');
  const [draftGroupMembers, setDraftGroupMembers] = useState<
    { displayName: string; phone: string | null }[]
  >([]);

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

  // Friend / Receivable form state
  const [showRecForm, setShowRecForm] = useState(false);
  const [recKind, setRecKind] = useState<ReceivableKind>('loan');
  const [recPerson, setRecPerson] = useState('');
  const [recTitle, setRecTitle] = useState('');
  const [recTotalAmount, setRecTotalAmount] = useState('');
  const [recMonths, setRecMonths] = useState('12');
  const [recDueDate, setRecDueDate] = useState(() => getLocalDateStr());

  // Inline payment collection state
  const [collectingId, setCollectingId] = useState<string | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectDate, setCollectDate] = useState(() => getLocalDateStr());
  const [collectNotes, setCollectNotes] = useState('');
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [historyMap, setHistoryMap] = useState<Record<string, ReceivablePaymentRow[]>>({});

  function showToast(msg: string) {
    setFeedback(msg);
    setTimeout(() => {
      setFeedback((prev) => (prev === msg ? null : prev));
    }, 4000);
  }

  const loadPlan = useCallback(async () => {
    const [incSum, spendSum, fixedSum, rSum, billRows, incRows, recRows, splitRows, groupRows] =
      await Promise.all([
        getMonthlyIncomeTotal(yearMonth),
        getMonthlySpendSummary(yearMonth),
        getMonthlyFixedCommitmentTotal(),
        getReceivableSummary(),
        listRecurringBills(showCompletedBills),
        listIncomeEntries(yearMonth),
        listReceivables(showSettled),
        listSplitsSummary(),
        listSplitGroupsWithCounts(false),
      ]);
    setIncomeTotal(incSum);
    setExpenseTotal(spendSum?.total_minor ?? 0);
    setFixedTotal(fixedSum);
    setRecSummary(rSum);
    setBills(billRows);
    setIncomeEntries(incRows);
    setReceivables(recRows);
    setSplits(splitRows);
    setSplitGroups(groupRows);
  }, [showCompletedBills, showSettled, yearMonth]);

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

  // --- Handlers: Friends & Dues ---
  async function handleSaveReceivable() {
    const principalMinor = parseAmountToMinor(recTotalAmount);
    if (!recPerson.trim() || !recTitle.trim() || principalMinor == null || principalMinor <= 0) {
      Alert.alert('Invalid entry', 'Enter friend name, description, and total amount.');
      return;
    }
    const totalMonths =
      recKind === 'card_emi' ? Number.parseInt(recMonths.trim() || '12', 10) || 12 : null;
    try {
      await createReceivable({
        personName: recPerson,
        title: recTitle,
        kind: recKind,
        principalMinor,
        totalMonths,
        nextDueDate: recDueDate.trim() || null,
      });
      setRecPerson('');
      setRecTitle('');
      setRecTotalAmount('');
      setShowRecForm(false);
      await loadPlan();
      showToast('Friend due added.');
    } catch (err) {
      Alert.alert('Save failed', err instanceof Error ? err.message : 'Unable to save entry.');
    }
  }

  function openCollectForm(rec: ReceivableRow) {
    if (collectingId === rec.id) {
      setCollectingId(null);
      return;
    }
    const remaining = Math.max(0, rec.principal_minor - rec.collected_minor);
    const defaultAmt =
      rec.kind === 'card_emi' && rec.monthly_emi_minor
        ? Math.min(remaining, rec.monthly_emi_minor)
        : remaining;
    setCollectingId(rec.id);
    setCollectAmount((defaultAmt / 100).toString());
    setCollectDate(getLocalDateStr());
    setCollectNotes('');
  }

  async function handleRecordPayment(rec: ReceivableRow) {
    const amountMinor = parseAmountToMinor(collectAmount);
    if (amountMinor == null || amountMinor <= 0) {
      Alert.alert('Invalid amount', 'Enter a positive collected amount.');
      return;
    }
    try {
      const res = await recordReceivablePayment({
        receivableId: rec.id,
        amountMinor,
        paidDate: collectDate.trim(),
        notes: collectNotes.trim() || null,
        recordAsIncome: true,
      });
      setCollectingId(null);
      if (expandedHistoryId === rec.id) {
        const rows = await getPaymentsForReceivable(rec.id);
        setHistoryMap((prev) => ({ ...prev, [rec.id]: rows }));
      }
      await loadPlan();
      showToast(
        res.settled
          ? `${rec.person_name} settled in full! Added to Income.`
          : `Collected ${formatMoney(amountMinor)} (${formatMoney(res.remainingMinor)} pending). Added to Income.`
      );
    } catch (err) {
      Alert.alert('Payment failed', err instanceof Error ? err.message : 'Unable to record payment.');
    }
  }

  async function handleToggleHistory(recId: string) {
    if (expandedHistoryId === recId) {
      setExpandedHistoryId(null);
      return;
    }
    const rows = await getPaymentsForReceivable(recId);
    setHistoryMap((prev) => ({ ...prev, [recId]: rows }));
    setExpandedHistoryId(recId);
  }

  async function handleDeleteReceivable(id: string) {
    await deleteReceivable(id);
    await loadPlan();
  }

  // --- Handlers: Split Groups ---
  function handleAddDraftGroupMember() {
    const name = groupMemberName.trim();
    if (!name) return;
    setDraftGroupMembers((prev) => [
      ...prev,
      { displayName: name, phone: groupMemberPhone.trim() || null },
    ]);
    setGroupMemberName('');
    setGroupMemberPhone('');
  }

  async function handleSaveSplitGroup() {
    if (!groupName.trim()) {
      Alert.alert('Group name required', 'Enter a name like Lunch Gang or Cricket Team.');
      return;
    }
    try {
      await createSplitGroup({
        name: groupName.trim(),
        members: draftGroupMembers,
      });
      setGroupName('');
      setGroupMemberName('');
      setGroupMemberPhone('');
      setDraftGroupMembers([]);
      setShowGroupForm(false);
      await loadPlan();
      showToast('Split group created.');
    } catch (err) {
      Alert.alert('Save failed', err instanceof Error ? err.message : 'Unable to create group.');
    }
  }

  function handleArchiveGroup(group: SplitGroupWithCounts) {
    Alert.alert(
      'Archive Group',
      `Archive "${group.name}"? Past splits created from this group will not be affected.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: async () => {
            await archiveSplitGroup(group.id);
            await loadPlan();
            showToast(`Archived ${group.name}.`);
          },
        },
      ]
    );
  }

  const totalSplitPendingMinor = splits.reduce((acc, s) => acc + s.pendingMinor, 0);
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
        <View style={{ height: 4, backgroundColor: colors.accent, marginHorizontal: -spacing.lg, marginBottom: spacing.md }} />
        <View style={styles.monthRow}>
          <Pressable
            accessibilityLabel="Previous month"
            style={[styles.monthBtn, { backgroundColor: colors.heroSurface, borderWidth: 1, borderColor: colors.border }]}
            onPress={() => setYearMonth((m) => shiftYearMonth(m, -1))}
          >
            <Ionicons name="chevron-back" size={16} color={colors.text} />
          </Pressable>
          <Text style={[styles.monthTitle, { color: colors.text }]}>{yearMonth} Cashflow</Text>
          <Pressable
            accessibilityLabel="Next month"
            style={[styles.monthBtn, { backgroundColor: colors.heroSurface, borderWidth: 1, borderColor: colors.border }]}
            onPress={() => setYearMonth((m) => shiftYearMonth(m, 1))}
          >
            <Ionicons name="chevron-forward" size={16} color={colors.text} />
          </Pressable>
        </View>

        <View style={styles.kpiGrid}>
          <View style={[styles.kpiCell, { backgroundColor: colors.heroSurface, borderWidth: 1, borderColor: colors.border }]}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Income</Text>
            <Text style={[styles.kpiValue, { color: colors.successText }]}>
              {formatMoney(incomeTotal)}
            </Text>
          </View>
          <View style={[styles.kpiCell, { backgroundColor: colors.heroSurface, borderWidth: 1, borderColor: colors.border }]}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Spent</Text>
            <Text style={[styles.kpiValue, { color: colors.text }]}>
              {formatMoney(expenseTotal)}
            </Text>
          </View>
          <View style={[styles.kpiCell, { backgroundColor: colors.heroSurface, borderWidth: 1, borderColor: colors.border }]}>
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
          <Text style={[styles.heroFootText, { color: colors.textSecondary }]}>
            To Collect: {formatMoney(recSummary.totalPendingMinor + totalSplitPendingMinor)}
          </Text>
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

      {/* Section Switcher */}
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
            {
              key: 'friends',
              label: `Friends & Dues${receivables.length > 0 ? ` (${receivables.length})` : ''}`,
              icon: 'people-outline' as const,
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
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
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
                style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                value={billTitle}
                onChangeText={setBillTitle}
                placeholder="Name (e.g. Car EMI, Chess Class, Chit, Gold, Jio)"
                placeholderTextColor={colors.textMuted}
              />
              <View style={styles.twoCol}>
                <TextInput
                  style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                  value={billAmount}
                  onChangeText={setBillAmount}
                  placeholder="Monthly amount"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                />
                <TextInput
                  style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                  value={billDueDate}
                  onChangeText={setBillDueDate}
                  placeholder="Next due YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              {billKind === 'emi' || billKind === 'chit_gold' ? (
                <View style={styles.twoCol}>
                  <TextInput
                    style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                    value={billTotalMonths}
                    onChangeText={setBillTotalMonths}
                    placeholder="Total months (12, 18...)"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                  />
                  <TextInput
                    style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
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
                style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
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
                ? Math.min(100, Math.round((bill.paid_installments / bill.total_installments!) * 100))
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
                    <Pressable
                      style={{ padding: 6 }}
                      onPress={() => handleDeleteBill(bill.id)}
                    >
                      <Ionicons name="trash-outline" size={16} color={colors.dangerText} />
                    </Pressable>
                  </View>

                  {hasTenure ? (
                    <View style={styles.progressWrap}>
                      <Text style={[styles.progressLabel, { color: colors.textMuted }]}>
                        {bill.paid_installments} / {bill.total_installments} mo paid · {remaining} left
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
                    <Text style={[styles.progressLabel, { color: colors.textMuted, marginTop: 4 }]}>
                      Ongoing · no end date{bill.paid_installments > 0 ? ` (${bill.paid_installments} paid)` : ''}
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
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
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
                style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                value={incSourceName}
                onChangeText={setIncSourceName}
                placeholder="Source name (e.g. Company Salary, Freelance)"
                placeholderTextColor={colors.textMuted}
              />
              <View style={styles.twoCol}>
                <TextInput
                  style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                  value={incAmount}
                  onChangeText={setIncAmount}
                  placeholder="Amount"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                />
                <TextInput
                  style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                  value={incDate}
                  onChangeText={setIncDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              <TextInput
                style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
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
                No income entries for {yearMonth} yet. Collected friend repayments also appear here automatically.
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
                  <Pressable
                    style={{ padding: 6 }}
                    onPress={() => handleDeleteIncome(entry.id)}
                  >
                    <Ionicons name="trash-outline" size={16} color={colors.dangerText} />
                  </Pressable>
                </View>
              </View>
            ))
          )}
        </View>
      ) : null}

      {/* SECTION 3: Friends & Dues (Partial Loans + Friend Card EMIs) */}
      {section === 'friends' ? (
        <View style={styles.sectionWrap}>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Friends & Dues ({formatMoney(recSummary.totalPendingMinor)} pending)
            </Text>
            <Pressable onPress={() => setShowRecForm((v) => !v)}>
              <Text style={[styles.actionLink, { color: colors.accentStrong }]}>
                {showRecForm ? 'Cancel' : '+ Add Due'}
              </Text>
            </Pressable>
          </View>

          {showRecForm ? (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.twoCol}>
                {(
                  [
                    { key: 'loan', label: 'Lump-Sum Loan' },
                    { key: 'card_emi', label: 'Friend Card EMI' },
                  ] as { key: ReceivableKind; label: string }[]
                ).map((k) => {
                  const active = recKind === k.key;
                  return (
                    <Pressable
                      key={k.key}
                      style={[
                        styles.chip,
                        styles.half,
                        {
                          alignItems: 'center',
                          backgroundColor: active ? colors.heroBg : colors.surfaceMuted,
                          borderColor: active ? colors.accent : colors.borderStrong,
                        },
                      ]}
                      onPress={() => setRecKind(k.key)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: active ? colors.textOnDark : colors.text },
                        ]}
                      >
                        {k.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput
                style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                value={recPerson}
                onChangeText={setRecPerson}
                placeholder="Friend name (e.g. Ravi)"
                placeholderTextColor={colors.textMuted}
              />
              <TextInput
                style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                value={recTitle}
                onChangeText={setRecTitle}
                placeholder={
                  recKind === 'card_emi'
                    ? 'Item (e.g. iPhone 15 Card EMI)'
                    : 'Reason (e.g. Personal Loan)'
                }
                placeholderTextColor={colors.textMuted}
              />
              <View style={styles.twoCol}>
                <TextInput
                  style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                  value={recTotalAmount}
                  onChangeText={setRecTotalAmount}
                  placeholder="Total amount (e.g. 10000)"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                />
                {recKind === 'card_emi' ? (
                  <TextInput
                    style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                    value={recMonths}
                    onChangeText={setRecMonths}
                    placeholder="EMI months (12)"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                  />
                ) : (
                  <TextInput
                    style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                    value={recDueDate}
                    onChangeText={setRecDueDate}
                    placeholder="Due YYYY-MM-DD"
                    placeholderTextColor={colors.textMuted}
                  />
                )}
              </View>
              {recKind === 'card_emi' ? (
                <TextInput
                  style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                  value={recDueDate}
                  onChangeText={setRecDueDate}
                  placeholder="First EMI due date (YYYY-MM-DD)"
                  placeholderTextColor={colors.textMuted}
                />
              ) : null}
              <Pressable
                style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                onPress={handleSaveReceivable}
              >
                <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
                  Save Friend Due
                </Text>
              </Pressable>
            </View>
          ) : null}

          {receivables.length === 0 ? (
            <View
              style={[
                styles.emptyStateCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={[styles.emptyIconBadge, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="people-outline" size={28} color={colors.accentStrong} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                No pending dues from friends
              </Text>
              <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                Track money lent with partial repayments or items bought on your credit card on EMI. Every collected payment automatically counts as Income.
              </Text>
              <View style={styles.emptyBtnRow}>
                <Pressable
                  style={[styles.emptyPrimaryBtn, { backgroundColor: colors.accent }]}
                  onPress={() => {
                    setRecKind('loan');
                    setShowRecForm(true);
                  }}
                >
                  <Ionicons name="cash-outline" size={16} color={colors.textOnDark} />
                  <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
                    Add Loan (Partial Pay)
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.emptySecondaryBtn,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong },
                  ]}
                  onPress={() => {
                    setRecKind('card_emi');
                    setShowRecForm(true);
                  }}
                >
                  <Ionicons name="card-outline" size={16} color={colors.text} />
                  <Text style={[styles.secondaryBtnLabel, { color: colors.text }]}>
                    Add Friend Card EMI
                  </Text>
                </Pressable>
              </View>
              <View style={styles.exampleRow}>
                <View style={[styles.exampleChip, { backgroundColor: colors.surfaceMuted }]}>
                  <Text style={[styles.exampleText, { color: colors.textMuted }]}>
                    Loan: ₹10k → ₹2k + ₹6k + ₹2k
                  </Text>
                </View>
                <View style={[styles.exampleChip, { backgroundColor: colors.surfaceMuted }]}>
                  <Text style={[styles.exampleText, { color: colors.textMuted }]}>
                    Card EMI: ₹3,000 × 12 mo
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            receivables.map((rec) => {
              const remaining = Math.max(0, rec.principal_minor - rec.collected_minor);
              const pct =
                rec.principal_minor > 0
                  ? Math.min(100, Math.round((rec.collected_minor / rec.principal_minor) * 100))
                  : 0;
              const isCollecting = collectingId === rec.id;
              const showHist = expandedHistoryId === rec.id;
              const histRows = historyMap[rec.id] ?? [];

              return (
                <View
                  key={rec.id}
                  style={[
                    styles.card,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View
                      style={[
                        styles.friendAvatar,
                        { backgroundColor: colors.accentSoft },
                      ]}
                    >
                      <Text style={[styles.friendAvatarText, { color: colors.accentStrong }]}>
                        {rec.person_name.trim().charAt(0).toUpperCase() || '?'}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.itemTitle, { color: colors.text }]}>
                        {rec.person_name} · {rec.title}
                      </Text>
                      <Text style={[styles.itemSub, { color: colors.textMuted }]}>
                        {rec.kind === 'card_emi' ? 'Card EMI' : 'Loan'} · Total{' '}
                        {formatMoney(rec.principal_minor)}
                        {rec.kind === 'card_emi' && rec.monthly_emi_minor
                          ? ` · ${formatMoney(rec.monthly_emi_minor)}/mo`
                          : ''}
                        {rec.next_due_date ? ` · Due ${rec.next_due_date}` : ''}
                      </Text>
                    </View>
                    {!rec.is_settled ? (
                      <Pressable
                        style={[styles.pillBtn, { backgroundColor: colors.accentSoft }]}
                        onPress={() => openCollectForm(rec)}
                      >
                        <Text style={[styles.pillBtnText, { color: colors.accentStrong }]}>
                          Collect
                        </Text>
                      </Pressable>
                    ) : (
                      <Text style={[styles.doneTag, { color: colors.accentStrong }]}>Settled</Text>
                    )}
                    <Pressable
                      style={{ padding: 6 }}
                      onPress={() => handleDeleteReceivable(rec.id)}
                    >
                      <Ionicons name="trash-outline" size={16} color={colors.dangerText} />
                    </Pressable>
                  </View>

                  <View style={styles.progressWrap}>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.progressLabel, { color: colors.textMuted }]}>
                        Collected {formatMoney(rec.collected_minor)}
                        {rec.kind === 'card_emi' && rec.total_months
                          ? ` (${rec.paid_months}/${rec.total_months} mo)`
                          : ''}
                      </Text>
                      <Text
                        style={[
                          styles.progressLabel,
                          { color: remaining > 0 ? colors.dangerText : colors.accentStrong, fontWeight: '700' },
                        ]}
                      >
                        {remaining > 0 ? `${formatMoney(remaining)} pending` : 'Paid in full'}
                      </Text>
                    </View>
                    <View style={[styles.track, { backgroundColor: colors.surfaceMuted }]}>
                      <View
                        style={[
                          styles.fill,
                          { width: `${pct}%`, backgroundColor: colors.accent },
                        ]}
                      />
                    </View>
                  </View>

                  {isCollecting ? (
                    <View style={[styles.inlineBox, { borderTopColor: colors.border }]}>
                      <View style={styles.twoCol}>
                        <TextInput
                          style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                          value={collectAmount}
                          onChangeText={setCollectAmount}
                          placeholder="Amount collected"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="decimal-pad"
                        />
                        <TextInput
                          style={[styles.input, styles.half, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                          value={collectDate}
                          onChangeText={setCollectDate}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={colors.textMuted}
                        />
                      </View>
                      <TextInput
                        style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong }]}
                        value={collectNotes}
                        onChangeText={setCollectNotes}
                        placeholder="Note (e.g. Partial payment via GPay)"
                        placeholderTextColor={colors.textMuted}
                      />
                      <Pressable
                        style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                        onPress={() => handleRecordPayment(rec)}
                      >
                        <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
                          Record Payment (Counts as Income)
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}

                  <Pressable
                    style={{ marginTop: 8 }}
                    onPress={() => handleToggleHistory(rec.id)}
                  >
                    <Text style={[styles.historyLink, { color: colors.accentStrong }]}>
                      {showHist ? 'Hide payment history' : 'View payment history'}
                    </Text>
                  </Pressable>

                  {showHist ? (
                    <View style={[styles.historyList, { borderTopColor: colors.border }]}>
                      {histRows.length === 0 ? (
                        <Text style={[styles.itemSub, { color: colors.textMuted }]}>
                          No payments collected yet.
                        </Text>
                      ) : (
                        histRows.map((p) => (
                          <View key={p.id} style={styles.historyRow}>
                            <Text style={[styles.itemSub, { color: colors.text }]}>
                              {p.paid_date}
                              {p.notes ? ` · ${p.notes}` : ''}
                            </Text>
                            <Text style={[styles.itemSub, { color: colors.accentStrong, fontWeight: '700' }]}>
                              +{formatMoney(p.amount_minor)}
                            </Text>
                          </View>
                        ))
                      )}
                    </View>
                  ) : null}
                </View>
              );
            })
          )}

          <Pressable onPress={() => setShowSettled((v) => !v)}>
            <Text style={[styles.toggleLink, { color: colors.textMuted }]}>
              {showSettled ? 'Hide settled dues' : 'Show settled dues'}
            </Text>
          </Pressable>

          {/* Active & Past Split Bills */}
          <View style={[styles.rowBetween, { marginTop: 12 }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Split Bills ({formatMoney(totalSplitPendingMinor)} pending)
            </Text>
            <Pressable onPress={() => router.push('/expense/add')}>
              <Text style={[styles.actionLink, { color: colors.accentStrong }]}>
                + Split Expense
              </Text>
            </Pressable>
          </View>

          {splits.length === 0 ? (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.muted, { color: colors.textMuted }]}>
                No split bills yet. Expand &quot;Split with others&quot; when adding an expense to split equally and track UPI settlements.
              </Text>
            </View>
          ) : (
            splits.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => router.push({ pathname: '/split/[id]', params: { id: s.id } })}
                style={[
                  styles.card,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.itemTitle, { color: colors.text }]}>{s.title}</Text>
                    <Text style={[styles.itemSub, { color: colors.textMuted }]}>
                      Total {formatMoney(s.total_amount_minor)} · {s.participant_count} people ·{' '}
                      {s.paidCount} paid / {s.unpaidCount} unpaid
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text
                      style={[
                        styles.incomeAmount,
                        {
                          color:
                            s.pendingMinor > 0 ? colors.dangerText : colors.accentStrong,
                        },
                      ]}
                    >
                      {s.pendingMinor > 0 ? formatMoney(s.pendingMinor) : 'Settled'}
                    </Text>
                    {s.pendingMinor > 0 ? (
                      <Text style={[styles.itemSub, { color: colors.textMuted }]}>pending</Text>
                    ) : null}
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </View>
              </Pressable>
            ))
          )}

          {/* Reusable Split Groups Manager */}
          <View style={[styles.rowBetween, { marginTop: 12 }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Split Groups ({splitGroups.length})
            </Text>
            <Pressable onPress={() => setShowGroupForm((v) => !v)}>
              <Text style={[styles.actionLink, { color: colors.accentStrong }]}>
                {showGroupForm ? 'Cancel' : '+ New Group'}
              </Text>
            </Pressable>
          </View>

          {showGroupForm ? (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <TextInput
                style={[
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.borderStrong,
                  },
                ]}
                value={groupName}
                onChangeText={setGroupName}
                placeholder="Group name (e.g. Lunch Gang, Cricket Team)"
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
                  value={groupMemberName}
                  onChangeText={setGroupMemberName}
                  placeholder="Member name"
                  placeholderTextColor={colors.textMuted}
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
                  value={groupMemberPhone}
                  onChangeText={setGroupMemberPhone}
                  placeholder="Phone (optional)"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="phone-pad"
                />
              </View>
              <Pressable
                style={[
                  styles.emptySecondaryBtn,
                  {
                    alignSelf: 'flex-start',
                    marginBottom: 8,
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.borderStrong,
                  },
                ]}
                onPress={handleAddDraftGroupMember}
              >
                <Ionicons name="person-add-outline" size={14} color={colors.text} />
                <Text style={[styles.secondaryBtnLabel, { color: colors.text }]}>
                  Add Member
                </Text>
              </Pressable>

              {draftGroupMembers.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                  {draftGroupMembers.map((m, idx) => (
                    <Pressable
                      key={`${m.displayName}_${idx}`}
                      onPress={() =>
                        setDraftGroupMembers((prev) => prev.filter((_, i) => i !== idx))
                      }
                      style={[
                        styles.chip,
                        {
                          marginRight: 0,
                          backgroundColor: colors.accentSoft,
                          borderColor: colors.accent,
                        },
                      ]}
                    >
                      <Text style={[styles.chipText, { color: colors.accentStrong }]}>
                        {m.displayName} ✕
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              <Pressable
                style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                onPress={handleSaveSplitGroup}
              >
                <Text style={[styles.primaryBtnText, { color: colors.textOnDark }]}>
                  Save Group
                </Text>
              </Pressable>
            </View>
          ) : null}

          {splitGroups.length === 0 ? (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.muted, { color: colors.textMuted }]}>
                Create reusable groups (e.g. Lunch Gang, Flatmates) to quickly pick members when splitting bills.
              </Text>
            </View>
          ) : (
            splitGroups.map((g) => (
              <View
                key={g.id}
                style={[
                  styles.card,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.itemTitle, { color: colors.text }]}>{g.name}</Text>
                    <Text style={[styles.itemSub, { color: colors.textMuted }]}>
                      {g.active_member_count} members · {g.app_user_count} on app · {g.guest_count} guest
                    </Text>
                  </View>
                  <Pressable
                    style={{ padding: 6 }}
                    onPress={() => handleArchiveGroup(g)}
                  >
                    <Ionicons name="archive-outline" size={16} color={colors.textMuted} />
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
    backgroundColor: '#0F172A',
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
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  monthTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  kpiGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiCell: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: radii.md,
    padding: 10,
  },
  kpiLabel: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  kpiValue: {
    color: '#FFFFFF',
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
    color: '#CBD5E1',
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
  emptyStateCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 10,
  },
  emptyIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 460,
  },
  emptyBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginTop: 6,
  },
  emptyPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radii.md,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  emptySecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  secondaryBtnLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  exampleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
  },
  exampleChip: {
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  exampleText: {
    fontSize: 11,
    fontWeight: '600',
  },
  friendAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendAvatarText: {
    fontSize: 15,
    fontWeight: '800',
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
  inlineBox: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  historyLink: { fontSize: 12, fontWeight: '600' },
  historyList: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    gap: 4,
  },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  toggleLink: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    paddingVertical: 6,
  },
});

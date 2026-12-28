import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  SplitDetailBundle,
  SplitParticipantRow,
  getSplitDetail,
  markParticipantPaid,
  undoParticipantPaid,
} from '../../db/repositories/splitRepo';
import { useAppTheme } from '../../hooks/useAppTheme';
import { useCurrency } from '../../hooks/useCurrency';
import { getProfileUpiVpa } from '../../services/upiPreferences';
import { pageContentLayout, radii, spacing, tabularNums } from '../../theme/tokens';
import { getLocalDateStr } from '../../utils/dates';
import { formatMoney } from '../../utils/money';
import { SplitPaymentMethod } from '../../utils/splitMath';
import {
  UpiAppOption,
  buildUpiDeepLink,
  getAvailableUpiApps,
  launchUpiApp,
} from '../../utils/upiApps';

type FilterKey = 'all' | 'unpaid' | 'paid' | 'app' | 'guest';

const MANUAL_METHODS: { key: SplitPaymentMethod; label: string }[] = [
  { key: 'upi', label: 'UPI' },
  { key: 'cash', label: 'Cash' },
  { key: 'bank', label: 'Bank' },
  { key: 'card', label: 'Card' },
  { key: 'other', label: 'Other' },
];

export default function SplitDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const currency = useCurrency();
  const { colors, elevation } = useAppTheme();

  const [bundle, setBundle] = useState<SplitDetailBundle | null>(null);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [payeeVpa, setPayeeVpa] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // UPI Picker Modal
  const [upiModalPart, setUpiModalPart] = useState<SplitParticipantRow | null>(null);
  const [upiApps, setUpiApps] = useState<UpiAppOption[]>([]);
  const pendingUpiPartRef = useRef<SplitParticipantRow | null>(null);

  // Manual Settlement Modal
  const [manualModalPart, setManualModalPart] = useState<SplitParticipantRow | null>(null);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    const [detail, vpa] = await Promise.all([
      getSplitDetail(id),
      getProfileUpiVpa().catch(() => null),
    ]);
    setBundle(detail);
    setPayeeVpa(vpa);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void loadDetail();
    }, [loadDetail])
  );

  // Prompt confirmation when returning from UPI app (NEVER auto-mark paid!)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && pendingUpiPartRef.current) {
        const part = pendingUpiPartRef.current;
        pendingUpiPartRef.current = null;
        Alert.alert(
          'Confirm UPI Settlement',
          `Did ${part.display_name} complete the ${formatMoney(part.share_minor)} UPI payment?`,
          [
            { text: 'Not Yet', style: 'cancel' },
            {
              text: 'Mark as Paid',
              onPress: async () => {
                try {
                  await markParticipantPaid(part.id, 'upi', getLocalDateStr());
                  await loadDetail();
                  setFeedback(`${part.display_name} marked Paid via UPI (credited to Income).`);
                } catch (err) {
                  Alert.alert('Error', err instanceof Error ? err.message : 'Unable to mark paid.');
                }
              },
            },
          ]
        );
      }
    });
    return () => sub.remove();
  }, [loadDetail]);

  const filteredParticipants = useMemo(() => {
    const rows = bundle?.participants ?? [];
    return rows.filter((p) => {
      if (filter === 'unpaid') return p.settlement_status === 'unpaid';
      if (filter === 'paid') return p.settlement_status === 'paid';
      if (filter === 'app') return Boolean(p.is_app_user);
      if (filter === 'guest') return !p.is_app_user;
      return true;
    });
  }, [bundle?.participants, filter]);

  async function handleInvite(part: SplitParticipantRow) {
    const split = bundle?.split;
    if (!split) return;
    const shareText = formatMoney(part.share_minor);
    let message = `Hi ${part.display_name}, your share for "${split.title}" on SpendCare is ${shareText}.`;
    if (payeeVpa && currency.code === 'INR') {
      const link = buildUpiDeepLink(
        { id: 'generic', name: 'UPI', scheme: 'upi://pay' },
        {
          payeeVpa,
          payeeName: 'SpendCare',
          amountMinor: part.share_minor,
          note: split.title,
          transactionRef: `SC-${part.id.slice(0, 12)}`,
        }
      );
      message += `\n\nPay via UPI (${payeeVpa}): ${link}`;
    }
    try {
      await Share.share({ message });
    } catch {
      // User dismissed share sheet.
    }
  }

  async function handleOpenUpiPicker(part: SplitParticipantRow) {
    if (!payeeVpa) {
      Alert.alert(
        'Set Default UPI ID',
        'Add your Default UPI ID (VPA) in Settings before sending or launching UPI payments.'
      );
      return;
    }
    if (Platform.OS === 'web') {
      setFeedback(`Web fallback: copy UPI ID ${payeeVpa} (${formatMoney(part.share_minor)}).`);
      return;
    }
    const available = await getAvailableUpiApps();
    if (available.length === 0) {
      Alert.alert(
        'No UPI app detected',
        `Share or pay manually to UPI ID: ${payeeVpa}`
      );
      return;
    }
    setUpiApps(available);
    setUpiModalPart(part);
  }

  async function handleLaunchUpi(app: UpiAppOption) {
    const part = upiModalPart;
    const split = bundle?.split;
    setUpiModalPart(null);
    if (!part || !split || !payeeVpa) return;

    pendingUpiPartRef.current = part;
    const ok = await launchUpiApp(app, {
      payeeVpa,
      payeeName: 'SpendCare',
      amountMinor: part.share_minor,
      note: split.title,
      transactionRef: `SC-${part.id.slice(0, 12)}`,
    });
    if (!ok) {
      pendingUpiPartRef.current = null;
      Alert.alert('Unable to launch app', `Try another UPI app or pay ${payeeVpa} manually.`);
    }
  }

  async function handleManualPaid(part: SplitParticipantRow, method: SplitPaymentMethod) {
    setManualModalPart(null);
    try {
      await markParticipantPaid(part.id, method, getLocalDateStr());
      await loadDetail();
      setFeedback(`${part.display_name} marked Paid (${method.toUpperCase()}).`);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to mark paid.');
    }
  }

  async function handleUndo(part: SplitParticipantRow) {
    try {
      await undoParticipantPaid(part.id);
      await loadDetail();
      setFeedback(`${part.display_name} reset to Unpaid (linked income removed).`);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to undo payment.');
    }
  }

  const showUpiOption = currency.code === 'INR';

  if (!bundle?.split) {
    return (
      <View style={[styles.container, { backgroundColor: colors.bg, justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: colors.textSecondary }}>Split record not found.</Text>
      </View>
    );
  }

  const { split, summary } = bundle;

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ title: split.title }} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(40, insets.bottom + 20) },
        ]}
      >
        <View
          style={[
            styles.heroCard,
            elevation.card,
            { backgroundColor: colors.heroBg, borderColor: colors.border },
          ]}
        >
          <View style={[styles.accentStripe, { backgroundColor: colors.accent }]} />
          <Text style={[styles.heroTitle, { color: colors.text }]}>{split.title}</Text>
          <View style={styles.kpiRow}>
            <View style={[styles.kpiCell, { backgroundColor: colors.heroSurface, borderColor: colors.border }]}>
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Total</Text>
              <Text style={[styles.kpiVal, { color: colors.text }]}>
                {formatMoney(summary.totalMinor)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: colors.heroSurface, borderColor: colors.border }]}>
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Paid</Text>
              <Text style={[styles.kpiVal, { color: colors.successText }]}>
                {summary.paidCount}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: colors.heroSurface, borderColor: colors.border }]}>
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Unpaid</Text>
              <Text style={[styles.kpiVal, { color: colors.dangerText }]}>
                {summary.unpaidCount}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: colors.heroSurface, borderColor: colors.border }]}>
              <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Pending</Text>
              <Text style={[styles.kpiVal, { color: colors.dangerText }]}>
                {formatMoney(summary.pendingMinor)}
              </Text>
            </View>
          </View>
        </View>

        {feedback ? (
          <View
            style={[
              styles.feedbackBanner,
              { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
            ]}
          >
            <Text style={[styles.feedbackText, { color: colors.accentStrong }]}>{feedback}</Text>
          </View>
        ) : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
          {(
            [
              { key: 'all', label: `All (${bundle.participants.length})` },
              { key: 'unpaid', label: `Unpaid (${summary.unpaidCount})` },
              { key: 'paid', label: `Paid (${summary.paidCount})` },
              { key: 'app', label: `On App (${summary.appUserCount})` },
              { key: 'guest', label: `Not on App (${summary.guestCount})` },
            ] as { key: FilterKey; label: string }[]
          ).map((chip) => {
            const active = filter === chip.key;
            return (
              <Pressable
                key={chip.key}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.accent : colors.surface,
                    borderColor: active ? colors.accent : colors.border,
                  },
                ]}
                onPress={() => setFilter(chip.key)}
              >
                <Text
                  style={[
                    styles.filterText,
                    { color: active ? colors.textOnDark : colors.textSecondary },
                  ]}
                >
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {filteredParticipants.map((part) => {
          const isSelf = part.settlement_status === 'payer_self';
          const isPaid = part.settlement_status === 'paid';
          return (
            <View
              key={part.id}
              style={[
                styles.partCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.partTop}>
                <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]}>
                  <Text style={[styles.avatarText, { color: colors.accentStrong }]}>
                    {part.display_name.trim().charAt(0).toUpperCase() || '?'}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.partName, { color: colors.text }]}>
                    {part.display_name}
                  </Text>
                  <View style={styles.badgeRow}>
                    <Text
                      style={[
                        styles.metaBadge,
                        {
                          backgroundColor: colors.surfaceMuted,
                          color: colors.textSecondary,
                        },
                      ]}
                    >
                      {part.is_app_user ? 'App User' : 'Not on App'}
                    </Text>
                    {isSelf ? (
                      <Text
                        style={[
                          styles.metaBadge,
                          { backgroundColor: colors.accentSoft, color: colors.accentStrong },
                        ]}
                      >
                        Payer (You)
                      </Text>
                    ) : isPaid ? (
                      <Text
                        style={[
                          styles.metaBadge,
                          { backgroundColor: colors.accentSoft, color: colors.successText },
                        ]}
                      >
                        Paid · {(part.payment_method ?? 'manual').toUpperCase()} · {part.paid_on ?? ''}
                      </Text>
                    ) : (
                      <Text
                        style={[
                          styles.metaBadge,
                          { backgroundColor: colors.dangerBg, color: colors.dangerText },
                        ]}
                      >
                        Unpaid
                      </Text>
                    )}
                  </View>
                </View>
                <Text style={[styles.shareVal, { color: colors.text }]}>
                  {formatMoney(part.share_minor)}
                </Text>
              </View>

              {!isSelf ? (
                <View style={styles.actionRow}>
                  {isPaid ? (
                    <Pressable
                      style={[
                        styles.actionBtn,
                        { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
                      ]}
                      onPress={() => void handleUndo(part)}
                    >
                      <Ionicons name="arrow-undo-outline" size={14} color={colors.text} />
                      <Text style={[styles.actionBtnText, { color: colors.text }]}>Undo</Text>
                    </Pressable>
                  ) : (
                    <>
                      {!part.is_app_user ? (
                        <Pressable
                          style={[
                            styles.actionBtn,
                            { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
                          ]}
                          onPress={() => void handleInvite(part)}
                        >
                          <Ionicons name="share-outline" size={14} color={colors.text} />
                          <Text style={[styles.actionBtnText, { color: colors.text }]}>
                            Invite
                          </Text>
                        </Pressable>
                      ) : null}
                      {showUpiOption ? (
                        <Pressable
                          style={[
                            styles.actionBtn,
                            { backgroundColor: colors.accent, borderColor: colors.accent },
                          ]}
                          onPress={() => void handleOpenUpiPicker(part)}
                        >
                          <Ionicons name="phone-portrait-outline" size={14} color={colors.textOnDark} />
                          <Text style={[styles.actionBtnText, { color: colors.textOnDark }]}>
                            {Platform.OS === 'web' ? 'Copy UPI' : 'Pay via UPI'}
                          </Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        style={[
                          styles.actionBtn,
                          { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
                        ]}
                        onPress={() => setManualModalPart(part)}
                      >
                        <Ionicons name="checkmark-outline" size={14} color={colors.accentStrong} />
                        <Text style={[styles.actionBtnText, { color: colors.accentStrong }]}>
                          Mark Paid
                        </Text>
                      </Pressable>
                    </>
                  )}
                </View>
              ) : null}
            </View>
          );
        })}
      </ScrollView>

      {/* UPI App Picker Modal */}
      <Modal
        visible={upiModalPart != null}
        transparent
        animationType="fade"
        onRequestClose={() => setUpiModalPart(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setUpiModalPart(null)}>
          <Pressable
            style={[styles.modalSheet, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>Choose UPI App</Text>
            {upiApps.map((app) => (
              <Pressable
                key={app.id}
                style={[styles.modalOption, { borderColor: colors.border }]}
                onPress={() => void handleLaunchUpi(app)}
              >
                <Text style={[styles.modalOptionText, { color: colors.text }]}>{app.name}</Text>
                <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Manual Settlement Method Modal */}
      <Modal
        visible={manualModalPart != null}
        transparent
        animationType="fade"
        onRequestClose={() => setManualModalPart(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setManualModalPart(null)}>
          <Pressable
            style={[styles.modalSheet, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              Mark {manualModalPart?.display_name} Paid Via
            </Text>
            {MANUAL_METHODS.map((m) => (
              <Pressable
                key={m.key}
                style={[styles.modalOption, { borderColor: colors.border }]}
                onPress={() => manualModalPart && void handleManualPaid(manualModalPart, m.key)}
              >
                <Text style={[styles.modalOptionText, { color: colors.text }]}>{m.label}</Text>
                <Ionicons name="checkmark-circle-outline" size={18} color={colors.accent} />
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: spacing.lg, ...pageContentLayout },
  heroCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    overflow: 'hidden',
    padding: spacing.lg,
    paddingTop: 0,
    marginBottom: spacing.md,
  },
  accentStripe: {
    height: 4,
    marginHorizontal: -spacing.lg,
    marginBottom: spacing.md,
  },
  heroTitle: { fontSize: 18, fontWeight: '800', marginBottom: 12 },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiCell: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: 8,
    alignItems: 'center',
  },
  kpiLabel: { fontSize: 11, fontWeight: '600' },
  kpiVal: { fontSize: 13, fontWeight: '800', marginTop: 2, fontVariant: [...tabularNums] },
  feedbackBanner: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  feedbackText: { fontSize: 13, fontWeight: '600' },
  filterScroll: { marginBottom: 12 },
  filterChip: {
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 8,
  },
  filterText: { fontSize: 12, fontWeight: '700' },
  partCard: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.md,
    marginBottom: 10,
    gap: 10,
  },
  partTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 15, fontWeight: '800' },
  partName: { fontSize: 14, fontWeight: '700' },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  metaBadge: {
    fontSize: 11,
    fontWeight: '600',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  shareVal: { fontSize: 15, fontWeight: '800', fontVariant: [...tabularNums] },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  actionBtnText: { fontSize: 12, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalSheet: {
    width: '100%',
    maxWidth: 400,
    borderWidth: 1,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: 8,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', marginBottom: 4 },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  modalOptionText: { fontSize: 14, fontWeight: '700' },
});

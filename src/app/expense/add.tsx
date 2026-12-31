import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FormErrorBanner } from '../../components/FormErrorBanner';
import { useCurrency } from '../../hooks/useCurrency';
import { useAppTheme } from '../../hooks/useAppTheme';
import { colors, pageContentLayout, radii, shadows, spacing, tabularNums } from '../../theme/tokens';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import {
  ActiveAssetOption,
  listActiveAssets,
} from '../../db/repositories/assetRepo';
import {
  CategoryRecord,
  createCategory,
  listCategories,
} from '../../db/repositories/categoryRepo';
import {
  createExpenseWithAssetSync,
  deleteExpenseWithScheduleRecalc,
  getExpenseById,
  updateExpenseWithScheduleRecalc,
} from '../../db/repositories/expenseRepo';
import {
  ActiveScheduleOption,
  listActiveSchedules,
} from '../../db/repositories/scheduleRepo';
import {
  SplitGroupWithCounts,
  getSplitGroupMembers,
  listSplitGroupsWithCounts,
} from '../../db/repositories/splitGroupRepo';
import { getSplitByExpenseId } from '../../db/repositories/splitRepo';
import {
  deleteAttachmentById,
  saveCompressedReceipt,
} from '../../services/attachments';
import { ExpenseType } from '../../types/models';
import { getLocalDateStr } from '../../utils/dates';
import { parseFuelLitersToMl } from '../../utils/fuelMetrics';
import { formatMoney, parseRupeesToMinor } from '../../utils/money';
import { parseExpenseOrWarrantyText } from '../../utils/smartParser';
import {
  DraftSplitParticipant,
  calculateEqualShares,
} from '../../utils/splitMath';
import {
  validateAmountField,
  validateBoundedText,
  validateIntegerField,
  validateIsoDateField,
} from '../../utils/validation';

const ASSET_EXPENSE_TYPES: {
  key: Exclude<ExpenseType, 'general'>;
  label: string;
  mappedCategoryId: string;
}[] = [
  { key: 'routine_service', label: 'Routine Service', mappedCategoryId: 'cat_service_repairs' },
  { key: 'fuel', label: 'Fuel', mappedCategoryId: 'cat_fuel' },
  { key: 'repair', label: 'Repair / Part', mappedCategoryId: 'cat_service_repairs' },
  { key: 'insurance_amc', label: 'Insurance / AMC', mappedCategoryId: 'cat_insurance_amc' },
];

const PAYMENT_METHODS = ['UPI', 'Card', 'Cash', 'Bank'] as const;

function createPayerSelfDraft(): DraftSplitParticipant {
  return {
    key: 'payer_self',
    displayName: 'You',
    isAppUser: true,
    inviteStatus: 'joined',
    isPayerSelf: true,
    included: true,
  };
}

export default function AddExpenseScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const currency = useCurrency();
  const { colors: themeColors } = useAppTheme();
  const params = useLocalSearchParams<{
    expenseId?: string;
    preselectedAssetId?: string;
    preselectedScheduleId?: string;
  }>();

  const editingExpenseId = params.expenseId ?? null;
  const isEditing = Boolean(editingExpenseId);

  const [amountInput, setAmountInput] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    params.preselectedAssetId || params.preselectedScheduleId
      ? 'cat_service_repairs'
      : 'cat_groceries'
  );
  const [expenseDate, setExpenseDate] = useState(() => getLocalDateStr());
  const [paymentMethod, setPaymentMethod] = useState<string>('UPI');

  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(
    params.preselectedAssetId ?? null
  );
  const [expenseType, setExpenseType] = useState<ExpenseType>(
    params.preselectedScheduleId
      ? 'routine_service'
      : params.preselectedAssetId
      ? 'routine_service'
      : 'general'
  );
  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(
    params.preselectedScheduleId ?? null
  );
  const [odometerInput, setOdometerInput] = useState('');
  const [fuelLitersInput, setFuelLitersInput] = useState('');
  const [notes, setNotes] = useState('');
  const [showSmartFill, setShowSmartFill] = useState(false);
  const [smartText, setSmartText] = useState('');
  const [smartFillSummary, setSmartFillSummary] = useState<string | null>(null);

  const [existingAttachmentId, setExistingAttachmentId] = useState<string | null>(null);
  const [existingAttachmentUri, setExistingAttachmentUri] = useState<string | null>(null);
  const [removeExistingAttachment, setRemoveExistingAttachment] = useState(false);
  const [newReceiptUri, setNewReceiptUri] = useState<string | null>(null);

  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [assets, setAssets] = useState<ActiveAssetOption[]>([]);
  const [schedules, setSchedules] = useState<ActiveScheduleOption[]>([]);
  const [showNewCategoryInput, setShowNewCategoryInput] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingEdit, setIsLoadingEdit] = useState(isEditing);
  const [formError, setFormError] = useState<string | null>(null);

  // Split with others state (collapsed by default to preserve 3-second logging)
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitGroups, setSplitGroups] = useState<SplitGroupWithCounts[]>([]);
  const [selectedSplitGroupId, setSelectedSplitGroupId] = useState<string | null>(null);
  const [draftParticipants, setDraftParticipants] = useState<DraftSplitParticipant[]>([
    createPayerSelfDraft(),
  ]);
  const [adhocName, setAdhocName] = useState('');
  const [adhocPhone, setAdhocPhone] = useState('');
  const [existingSplitId, setExistingSplitId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [catRows, assetRows, schedRows, groupRows, existing, existingSplit] =
          await Promise.all([
            listCategories(),
            listActiveAssets(),
            listActiveSchedules(),
            listSplitGroupsWithCounts(false),
            editingExpenseId ? getExpenseById(editingExpenseId) : Promise.resolve(null),
            editingExpenseId ? getSplitByExpenseId(editingExpenseId) : Promise.resolve(null),
          ]);
        if (!active) return;
        setCategories(catRows);
        setAssets(assetRows);
        setSchedules(schedRows);
        setSplitGroups(groupRows);
        setExistingSplitId(existingSplit?.id ?? null);

        if (existing) {
          setAmountInput((existing.amount_minor / 100).toString());
          if (existing.category_id) setSelectedCategoryId(existing.category_id);
          setExpenseDate(existing.expense_date);
          if (existing.payment_method) {
            const matchedMethod = PAYMENT_METHODS.find(
              (m) => m.toLowerCase() === existing.payment_method?.toLowerCase()
            );
            if (matchedMethod) setPaymentMethod(matchedMethod);
          }
          setSelectedAssetId(existing.asset_id);
          setExpenseType(existing.expense_type);
          setSelectedScheduleId(existing.schedule_id);
          setOdometerInput(existing.odometer_km != null ? String(existing.odometer_km) : '');
          setFuelLitersInput(
            existing.fuel_liters_ml != null ? String(existing.fuel_liters_ml / 1000) : ''
          );
          setNotes(existing.notes ?? '');
          setExistingAttachmentId(existing.attachment_id);
          setExistingAttachmentUri(existing.attachment_uri);
        } else if (catRows.length > 0) {
          setSelectedCategoryId((prev) =>
            catRows.some((c) => c.id === prev) ? prev : catRows[0].id
          );
        }
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Unable to load expense form data.';
        setFormError(msg);
        Alert.alert('Load failed', msg);
      } finally {
        if (active) setIsLoadingEdit(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [editingExpenseId]);

  const selectedAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? null,
    [assets, selectedAssetId]
  );

  const assetSchedules = useMemo(
    () => schedules.filter((s) => s.asset_id === selectedAssetId),
    [schedules, selectedAssetId]
  );

  const isVehicle =
    selectedAsset?.asset_type === 'vehicle_2w' || selectedAsset?.asset_type === 'vehicle_4w';

  const includedDrafts = useMemo(
    () => draftParticipants.filter((p) => p.included && p.displayName.trim().length > 0),
    [draftParticipants]
  );

  const parsedAmountForSplit = useMemo(
    () => parseRupeesToMinor(amountInput),
    [amountInput]
  );

  const liveSplitPreview = useMemo(() => {
    if (!splitEnabled || includedDrafts.length < 2) return null;
    if (parsedAmountForSplit == null || parsedAmountForSplit <= 0) return null;
    try {
      const shares = calculateEqualShares(parsedAmountForSplit, includedDrafts.length);
      return includedDrafts.map((p, idx) => ({
        key: p.key,
        displayName: p.displayName,
        isPayerSelf: Boolean(p.isPayerSelf),
        shareMinor: shares[idx],
      }));
    } catch {
      return null;
    }
  }, [includedDrafts, parsedAmountForSplit, splitEnabled]);

  async function handleSelectSplitGroup(groupId: string | null) {
    setSelectedSplitGroupId(groupId);
    if (!groupId) {
      setDraftParticipants([createPayerSelfDraft()]);
      return;
    }
    try {
      const members = await getSplitGroupMembers(groupId, false);
      const copied: DraftSplitParticipant[] = [
        createPayerSelfDraft(),
        ...members.map((m) => ({
          key: `gm_${m.id}`,
          displayName: m.display_name,
          phone: m.phone,
          appUid: m.app_uid,
          isAppUser: Boolean(m.is_app_user),
          inviteStatus: m.invite_status,
          included: true,
        })),
      ];
      setDraftParticipants(copied);
    } catch (err) {
      Alert.alert(
        'Load group failed',
        err instanceof Error ? err.message : 'Unable to load group members.'
      );
    }
  }

  function handleToggleDraftParticipant(key: string) {
    setDraftParticipants((prev) =>
      prev.map((p) => (p.key === key && !p.isPayerSelf ? { ...p, included: !p.included } : p))
    );
  }

  function handleAddAdhocParticipant() {
    const trimmed = adhocName.trim();
    if (!trimmed) {
      setFormError('Enter a participant name to add.');
      return;
    }
    setFormError(null);
    setDraftParticipants((prev) => [
      ...prev,
      {
        key: `adhoc_${Crypto.randomUUID()}`,
        displayName: trimmed,
        phone: adhocPhone.trim() || null,
        isAppUser: false,
        inviteStatus: 'not_invited',
        included: true,
      },
    ]);
    setAdhocName('');
    setAdhocPhone('');
  }

  function handleSelectAsset(assetId: string | null) {
    setSelectedAssetId(assetId);
    if (!assetId) {
      setExpenseType('general');
      setSelectedScheduleId(null);
      setOdometerInput('');
      return;
    }
    const defaultType = expenseType === 'general' ? 'routine_service' : expenseType;
    setExpenseType(defaultType);
    const match = ASSET_EXPENSE_TYPES.find((t) => t.key === defaultType);
    if (match) setSelectedCategoryId(match.mappedCategoryId);
  }

  function handleSelectAssetExpenseType(typeKey: Exclude<ExpenseType, 'general'>) {
    setExpenseType(typeKey);
    const match = ASSET_EXPENSE_TYPES.find((t) => t.key === typeKey);
    if (match) setSelectedCategoryId(match.mappedCategoryId);

    if (typeKey === 'fuel' || typeKey === 'repair') {
      setSelectedScheduleId(null);
    }
  }

  async function launchCamera() {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow camera access to attach a service or purchase bill.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setNewReceiptUri(result.assets[0].uri);
      setRemoveExistingAttachment(false);
    }
  }

  async function launchLibrary() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow photo library access to pick a bill image.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setNewReceiptUri(result.assets[0].uri);
      setRemoveExistingAttachment(false);
    }
  }

  function handlePickReceipt() {
    if (Platform.OS === 'web') {
      void launchLibrary();
      return;
    }
    Alert.alert('Attach Bill / Receipt', 'Choose image source', [
      { text: 'Take Photo', onPress: () => void launchCamera() },
      { text: 'Choose from Library', onPress: () => void launchLibrary() },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function handleAddCustomCategory() {
    setFormError(null);
    const catErr = validateBoundedText(newCategoryName, 'Category name', {
      required: true,
      max: 100,
    });
    if (catErr) {
      setFormError(catErr);
      Alert.alert('Category name', catErr);
      return;
    }
    try {
      const created = await createCategory(newCategoryName.trim());
      setCategories((prev) => [...prev, created]);
      setSelectedCategoryId(created.id);
      setNewCategoryName('');
      setShowNewCategoryInput(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create category.';
      setFormError(msg);
      Alert.alert('Failed to add category', msg);
    }
  }

  function handleApplySmartParse() {
    setFormError(null);
    const parsed = parseExpenseOrWarrantyText(smartText);
    if (parsed.matchedFields.length === 0) {
      setFormError('Could not detect any expense fields. Include an amount or date.');
      return;
    }
    if (parsed.amountMinor != null) {
      setAmountInput((parsed.amountMinor / 100).toString());
    }
    if (parsed.expenseDate) {
      setExpenseDate(parsed.expenseDate);
    }
    if (parsed.paymentMethod) {
      const map: Record<string, string> = {
        upi: 'UPI',
        card: 'Card',
        cash: 'Cash',
        bank_transfer: 'Bank',
      };
      const label = map[parsed.paymentMethod];
      if (label) setPaymentMethod(label);
    }
    if (parsed.expenseType && parsed.expenseType !== 'general') {
      setExpenseType(parsed.expenseType);
      const match = ASSET_EXPENSE_TYPES.find((t) => t.key === parsed.expenseType);
      if (match) setSelectedCategoryId(match.mappedCategoryId);
    }
    if (parsed.odometerKm != null) {
      setOdometerInput(String(parsed.odometerKm));
    }
    if (parsed.fuelLitersMl != null) {
      setFuelLitersInput(String(parsed.fuelLitersMl / 1000));
    }
    if (parsed.merchantName && !notes.trim()) {
      setNotes(parsed.merchantName);
    }
    setSmartFillSummary(`Filled: ${parsed.matchedFields.join(', ')} (${parsed.confidence} confidence)`);
  }

  function safeGoBack() {
    if (typeof router.canGoBack === 'function' && router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  }

  async function persistExpense(parsedOdometer: number | null, allowLowerOdometer: boolean) {
    const amountMinor = parseRupeesToMinor(amountInput);
    if (amountMinor == null || amountMinor <= 0) {
      throw new Error('Invalid expense amount.');
    }

    const parsedFuelLitersMl =
      selectedAssetId && expenseType === 'fuel' ? parseFuelLitersToMl(fuelLitersInput) : null;

    const expenseId = editingExpenseId ?? Crypto.randomUUID();
    const resolvedCategory =
      categories.length === 0 || categories.some((c) => c.id === selectedCategoryId)
        ? selectedCategoryId
        : categories[0].id;
    const categoryName =
      categories.find((c) => c.id === resolvedCategory)?.name ?? 'Shared Expense';
    const shouldCreateSplit = !isEditing && splitEnabled;

    const payload = {
      id: expenseId,
      categoryId: resolvedCategory,
      assetId: selectedAssetId,
      scheduleId: selectedAssetId ? selectedScheduleId : null,
      amountMinor,
      expenseDate: expenseDate.trim(),
      expenseType: selectedAssetId ? expenseType : ('general' as ExpenseType),
      paymentMethod: paymentMethod.toLowerCase(),
      odometerKm: parsedOdometer,
      fuelLitersMl: parsedFuelLitersMl,
      notes: notes.trim() || null,
      allowLowerOdometer,
      split: shouldCreateSplit
        ? {
            groupId: selectedSplitGroupId,
            title: notes.trim() || categoryName,
            participants: draftParticipants,
          }
        : null,
    };

    if (isEditing) {
      await updateExpenseWithScheduleRecalc(payload);
    } else {
      await createExpenseWithAssetSync(payload);
    }

    if ((removeExistingAttachment || newReceiptUri) && existingAttachmentId) {
      await deleteAttachmentById(existingAttachmentId);
    }

    if (newReceiptUri) {
      try {
        await saveCompressedReceipt(newReceiptUri, expenseId, selectedAssetId);
      } catch (attachErr) {
        Alert.alert(
          'Expense saved, receipt failed',
          attachErr instanceof Error
            ? `Your expense was saved, but the receipt photo could not be attached: ${attachErr.message}`
            : 'Your expense was saved, but the receipt photo could not be attached.'
        );
      }
    }

    safeGoBack();
  }

  async function handleSave() {
    setFormError(null);
    const { error: amtErr } = validateAmountField(amountInput, { required: true });
    if (amtErr) {
      setFormError(amtErr);
      Alert.alert('Enter amount', amtErr);
      return;
    }

    const dateErr = validateIsoDateField(expenseDate, 'Expense Date', true);
    if (dateErr) {
      setFormError(dateErr);
      Alert.alert('Invalid date', dateErr);
      return;
    }

    const { value: parsedOdometer, error: odoErr } = validateIntegerField(
      odometerInput,
      'Odometer',
      { min: 0 }
    );
    if (odoErr) {
      setFormError(odoErr);
      Alert.alert('Invalid odometer', odoErr);
      return;
    }

    if (!isEditing && splitEnabled && includedDrafts.length < 2) {
      const splitErr = 'Select or add at least 2 participants (including You) to split this expense.';
      setFormError(splitErr);
      Alert.alert('Split participants', splitErr);
      return;
    }

    if (
      selectedAsset?.current_odometer_km != null &&
      parsedOdometer != null &&
      parsedOdometer < selectedAsset.current_odometer_km
    ) {
      Alert.alert(
        'Lower odometer reading',
        `Last recorded reading for ${selectedAsset.name} is ${selectedAsset.current_odometer_km.toLocaleString()} km. Save ${parsedOdometer.toLocaleString()} km anyway?`,
        [
          { text: 'Edit', style: 'cancel' },
          {
            text: 'Save Anyway',
            onPress: async () => {
              setIsSaving(true);
              try {
                await persistExpense(parsedOdometer, true);
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'Unable to save expense.';
                setFormError(msg);
                Alert.alert('Save failed', msg);
              } finally {
                setIsSaving(false);
              }
            },
          },
        ]
      );
      return;
    }

    setIsSaving(true);
    try {
      await persistExpense(parsedOdometer, false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save expense.';
      setFormError(msg);
      Alert.alert('Save failed', msg);
    } finally {
      setIsSaving(false);
    }
  }

  function handleDelete() {
    if (!editingExpenseId) return;
    Alert.alert(
      'Delete Expense',
      'Delete this expense? Any linked maintenance schedule will automatically recalculate.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setIsSaving(true);
            try {
              await deleteExpenseWithScheduleRecalc(editingExpenseId);
              safeGoBack();
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Unable to delete expense.';
              setFormError(msg);
              Alert.alert('Delete failed', msg);
            } finally {
              setIsSaving(false);
            }
          },
        },
      ]
    );
  }

  const displayedReceiptUri =
    newReceiptUri ?? (!removeExistingAttachment ? existingAttachmentUri : null);

  return (
    <View style={[styles.container, { backgroundColor: themeColors.bg }]}>
      <Stack.Screen options={{ title: isEditing ? 'Edit Expense' : 'Add Expense' }} />
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <FormErrorBanner message={formError} />
        <View
          style={[
            styles.amountCard,
            shadows.card,
            { backgroundColor: themeColors.surface, borderColor: themeColors.border },
          ]}
        >
          <Text style={[styles.label, { color: themeColors.textMuted }]}>
            Amount ({currency.symbol.trim()})
          </Text>
          <View style={styles.amountInputRow}>
            <Text style={[styles.currencyPrefix, { color: themeColors.textMuted }]}>
              {currency.symbol.trim()}
            </Text>
            <TextInput
              style={[styles.amountInput, { color: themeColors.text }]}
              value={amountInput}
              onChangeText={setAmountInput}
              placeholder="0"
              placeholderTextColor="#9CA3AF"
              keyboardType="decimal-pad"
              autoFocus={!isEditing}
            />
          </View>
          <View style={styles.quickAmtRow}>
            {[100, 500, 1000].map((inc) => (
              <Pressable
                key={inc}
                style={styles.quickAmtChip}
                onPress={() => {
                  const curr = Number.parseFloat(amountInput || '0');
                  const next = (Number.isFinite(curr) ? curr : 0) + inc;
                  setAmountInput(String(next));
                }}
              >
                <Text style={styles.quickAmtText}>+{inc}</Text>
              </Pressable>
            ))}
            {amountInput.length > 0 ? (
              <Pressable style={styles.quickAmtClear} onPress={() => setAmountInput('')}>
                <Text style={styles.quickAmtClearText}>Clear</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.metaRow}>
            <TextInput
              style={styles.dateInput}
              value={expenseDate}
              onChangeText={setExpenseDate}
              placeholder="YYYY-MM-DD"
            />
            <View style={styles.pillRow}>
              {PAYMENT_METHODS.map((method) => (
                <Pressable
                  key={method}
                  onPress={() => setPaymentMethod(method)}
                  style={[styles.miniPill, paymentMethod === method && styles.miniPillActive]}
                >
                  <Text
                    style={[
                      styles.miniPillText,
                      paymentMethod === method && styles.miniPillTextActive,
                    ]}
                  >
                    {method}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Category</Text>
        <View style={styles.wrapRow}>
          {categories.map((cat) => {
            const active = selectedCategoryId === cat.id;
            return (
              <Pressable
                key={cat.id}
                onPress={() => setSelectedCategoryId(cat.id)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{cat.name}</Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => setShowNewCategoryInput((prev) => !prev)}
            style={styles.chip}
          >
            <Text style={styles.addCatChipText}>+ Category</Text>
          </Pressable>
        </View>

        {showNewCategoryInput ? (
          <View style={styles.newCategoryRow}>
            <TextInput
              style={[styles.textInput, styles.newCategoryInput]}
              value={newCategoryName}
              onChangeText={setNewCategoryName}
              placeholder="New category name (e.g., Pet Care)"
            />
            <Pressable style={styles.newCategoryBtn} onPress={handleAddCustomCategory}>
              <Text style={styles.newCategoryBtnText}>Add</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Link to Vehicle or Appliance (Optional)</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.horizontalList}>
          <Pressable
            onPress={() => handleSelectAsset(null)}
            style={[styles.chip, selectedAssetId === null && styles.chipActive]}
          >
            <Text style={[styles.chipText, selectedAssetId === null && styles.chipTextActive]}>
              None (General)
            </Text>
          </Pressable>
          {assets.map((asset) => {
            const active = selectedAssetId === asset.id;
            return (
              <Pressable
                key={asset.id}
                onPress={() => handleSelectAsset(asset.id)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{asset.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {selectedAsset && (
          <View style={styles.assetPanel}>
            <Text style={styles.subLabel}>Expense Type for {selectedAsset.name}</Text>
            <View style={styles.wrapRow}>
              {ASSET_EXPENSE_TYPES.map((item) => {
                const active = expenseType === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => handleSelectAssetExpenseType(item.key)}
                    style={[styles.chip, active && styles.chipAccent]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {assetSchedules.length > 0 &&
              (expenseType === 'routine_service' || expenseType === 'insurance_amc') && (
                <>
                  <Text style={styles.subLabel}>Reset Service / Renewal Reminder</Text>
                  <View style={styles.wrapRow}>
                    <Pressable
                      onPress={() => setSelectedScheduleId(null)}
                      style={[styles.chip, selectedScheduleId === null && styles.chipActive]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          selectedScheduleId === null && styles.chipTextActive,
                        ]}
                      >
                        Do not reset
                      </Text>
                    </Pressable>
                    {assetSchedules.map((sched) => {
                      const active = selectedScheduleId === sched.id;
                      return (
                        <Pressable
                          key={sched.id}
                          onPress={() => setSelectedScheduleId(sched.id)}
                          style={[styles.chip, active && styles.chipAccent]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {sched.title}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )}

            {isVehicle && (
              <View style={styles.fieldBlock}>
                <Text style={styles.subLabel}>
                  Odometer (km)
                  {selectedAsset.current_odometer_km != null
                    ? ` · Last: ${selectedAsset.current_odometer_km.toLocaleString()} km`
                    : ''}
                </Text>
                <TextInput
                  style={styles.textInput}
                  value={odometerInput}
                  onChangeText={setOdometerInput}
                  placeholder="e.g. 14250"
                  keyboardType="number-pad"
                />
              </View>
            )}

            {expenseType === 'fuel' && (
              <View style={styles.fieldBlock}>
                <Text style={styles.subLabel}>Fuel Quantity (L) · optional for km/L</Text>
                <TextInput
                  style={styles.textInput}
                  value={fuelLitersInput}
                  onChangeText={setFuelLitersInput}
                  placeholder="e.g. 12.5"
                  keyboardType="decimal-pad"
                />
              </View>
            )}
          </View>
        )}

        {isEditing && existingSplitId ? (
          <Pressable
            style={[
              styles.smartBox,
              {
                backgroundColor: themeColors.accentSoft,
                borderColor: themeColors.accent,
                marginBottom: 14,
              },
            ]}
            onPress={() =>
              router.push({ pathname: '/split/[id]', params: { id: existingSplitId } })
            }
          >
            <View style={styles.smartToggleRow}>
              <Ionicons name="people-outline" size={16} color={themeColors.accentStrong} />
              <Text style={[styles.smartToggleText, { color: themeColors.accentStrong }]}>
                View Split Details & Settlements
              </Text>
              <Ionicons name="chevron-forward" size={16} color={themeColors.accentStrong} />
            </View>
          </Pressable>
        ) : null}

        {!isEditing ? (
          <View
            style={[
              styles.smartBox,
              { backgroundColor: themeColors.surface, borderColor: themeColors.border, marginBottom: 14 },
            ]}
          >
            <Pressable
              style={styles.smartToggleRow}
              onPress={() => setSplitEnabled((prev) => !prev)}
            >
              <Ionicons name="people-outline" size={16} color={themeColors.accentStrong} />
              <Text style={[styles.smartToggleText, { color: themeColors.text }]}>
                Split with others{splitEnabled && includedDrafts.length >= 2 ? ` (${includedDrafts.length})` : ''}
              </Text>
              <Ionicons
                name={splitEnabled ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={themeColors.textMuted}
              />
            </Pressable>

            {splitEnabled ? (
              <View style={styles.smartBody}>
                {splitGroups.length > 0 ? (
                  <>
                    <Text style={[styles.subLabel, { color: themeColors.textSecondary, marginTop: 2 }]}>
                      Saved Group (Optional)
                    </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <Pressable
                        onPress={() => void handleSelectSplitGroup(null)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor:
                              selectedSplitGroupId === null
                                ? themeColors.heroBg
                                : themeColors.surfaceMuted,
                            borderColor:
                              selectedSplitGroupId === null
                                ? themeColors.accent
                                : themeColors.borderStrong,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            {
                              color:
                                selectedSplitGroupId === null
                                  ? themeColors.textOnDark
                                  : themeColors.text,
                            },
                          ]}
                        >
                          Ad-hoc
                        </Text>
                      </Pressable>
                      {splitGroups.map((g) => {
                        const active = selectedSplitGroupId === g.id;
                        return (
                          <Pressable
                            key={g.id}
                            onPress={() => void handleSelectSplitGroup(g.id)}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: active
                                  ? themeColors.heroBg
                                  : themeColors.surfaceMuted,
                                borderColor: active
                                  ? themeColors.accent
                                  : themeColors.borderStrong,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.chipText,
                                {
                                  color: active ? themeColors.textOnDark : themeColors.text,
                                },
                              ]}
                            >
                              {g.name} ({g.active_member_count})
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </>
                ) : null}

                <Text style={[styles.subLabel, { color: themeColors.textSecondary, marginTop: 4 }]}>
                  Add Participant
                </Text>
                <View style={styles.newCategoryRow}>
                  <TextInput
                    style={[
                      styles.textInput,
                      {
                        flex: 1.2,
                        backgroundColor: themeColors.surfaceMuted,
                        borderColor: themeColors.borderStrong,
                        color: themeColors.text,
                      },
                    ]}
                    value={adhocName}
                    onChangeText={setAdhocName}
                    placeholder="Name"
                    placeholderTextColor={themeColors.textMuted}
                  />
                  <TextInput
                    style={[
                      styles.textInput,
                      {
                        flex: 1,
                        backgroundColor: themeColors.surfaceMuted,
                        borderColor: themeColors.borderStrong,
                        color: themeColors.text,
                      },
                    ]}
                    value={adhocPhone}
                    onChangeText={setAdhocPhone}
                    placeholder="Phone (opt)"
                    placeholderTextColor={themeColors.textMuted}
                    keyboardType="phone-pad"
                  />
                  <Pressable
                    style={[styles.newCategoryBtn, { backgroundColor: themeColors.accent }]}
                    onPress={handleAddAdhocParticipant}
                  >
                    <Text style={[styles.newCategoryBtnText, { color: themeColors.textOnDark }]}>
                      Add
                    </Text>
                  </Pressable>
                </View>

                <Text style={[styles.subLabel, { color: themeColors.textSecondary, marginTop: 0 }]}>
                  Include / Exclude for this bill ({includedDrafts.length} included)
                </Text>
                <View style={styles.wrapRow}>
                  {draftParticipants.map((p) => {
                    const isSelf = Boolean(p.isPayerSelf);
                    const active = p.included;
                    return (
                      <Pressable
                        key={p.key}
                        disabled={isSelf}
                        onPress={() => handleToggleDraftParticipant(p.key)}
                        style={[
                          styles.chip,
                          {
                            marginRight: 0,
                            backgroundColor: active
                              ? themeColors.accentSoft
                              : themeColors.surfaceMuted,
                            borderColor: active
                              ? themeColors.accent
                              : themeColors.borderStrong,
                            opacity: active ? 1 : 0.6,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            {
                              color: active
                                ? themeColors.accentStrong
                                : themeColors.textMuted,
                              fontWeight: active ? '700' : '500',
                            },
                          ]}
                        >
                          {active ? '✓ ' : '✕ '}
                          {p.displayName}
                          {isSelf ? ' (Payer)' : p.isAppUser ? '' : ' · Guest'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {liveSplitPreview ? (
                  <View
                    style={[
                      styles.splitPreviewBox,
                      {
                        backgroundColor: themeColors.surfaceMuted,
                        borderColor: themeColors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.subLabel, { color: themeColors.text, marginTop: 0 }]}>
                      Equal Share Preview
                    </Text>
                    {liveSplitPreview.map((row) => (
                      <View key={row.key} style={styles.splitPreviewRow}>
                        <Text style={[styles.splitPreviewName, { color: themeColors.text }]}>
                          {row.displayName}
                          {row.isPayerSelf ? ' (You)' : ''}
                        </Text>
                        <Text
                          style={[
                            styles.splitPreviewAmt,
                            { color: themeColors.accentStrong },
                          ]}
                        >
                          {formatMoney(row.shareMinor)}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={[styles.smartSummary, { color: themeColors.textMuted }]}>
                    {includedDrafts.length < 2
                      ? 'Include at least 2 participants to preview equal shares.'
                      : 'Enter an amount above to preview exact shares.'}
                  </Text>
                )}
              </View>
            ) : null}
          </View>
        ) : null}

        <View
          style={[
            styles.smartBox,
            { backgroundColor: themeColors.surface, borderColor: themeColors.border },
          ]}
        >
          <Pressable
            style={styles.smartToggleRow}
            onPress={() => setShowSmartFill((prev) => !prev)}
          >
            <Ionicons name="sparkles-outline" size={16} color={themeColors.accentStrong} />
            <Text style={[styles.smartToggleText, { color: themeColors.text }]}>
              Smart Fill from SMS / Bill Text
            </Text>
            <Ionicons
              name={showSmartFill ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={themeColors.textMuted}
            />
          </Pressable>
          {showSmartFill ? (
            <View style={styles.smartBody}>
              <TextInput
                style={[
                  styles.smartInput,
                  {
                    backgroundColor: themeColors.surfaceMuted,
                    borderColor: themeColors.borderStrong,
                    color: themeColors.text,
                  },
                ]}
                value={smartText}
                onChangeText={setSmartText}
                placeholder="Paste bank/UPI SMS or fuel bill (e.g. Rs. 1500 paid to HPCL on 21/12/2026 via UPI 14.2L 14500km)"
                placeholderTextColor={themeColors.textMuted}
                multiline
              />
              <Pressable
                style={[styles.smartBtn, { backgroundColor: themeColors.accent }]}
                onPress={handleApplySmartParse}
              >
                <Text style={[styles.smartBtnText, { color: themeColors.textOnDark }]}>
                  Parse & Auto-Fill
                </Text>
              </Pressable>
              {smartFillSummary ? (
                <Text style={[styles.smartSummary, { color: themeColors.accentStrong }]}>
                  {smartFillSummary}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        <View style={styles.footerFields}>
          <TextInput
            style={styles.textInput}
            value={notes}
            onChangeText={setNotes}
            placeholder="Note (e.g., Synthetic oil + air filter, RO membrane)"
          />

          {displayedReceiptUri ? (
            <View style={styles.receiptPreviewCard}>
              <Image
                source={{ uri: displayedReceiptUri }}
                style={styles.receiptPreview}
                resizeMode="cover"
              />
              <View style={styles.receiptActionRow}>
                <Pressable onPress={handlePickReceipt} style={styles.receiptActionBtn}>
                  <Text style={styles.receiptActionText}>Replace Bill</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setNewReceiptUri(null);
                    setRemoveExistingAttachment(true);
                  }}
                  style={[styles.receiptActionBtn, styles.receiptRemoveBtn]}
                >
                  <Text style={styles.receiptRemoveText}>Remove</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable onPress={handlePickReceipt} style={styles.attachButton}>
              <Ionicons name="camera-outline" size={18} color={colors.accentStrong} />
              <Text style={styles.attachButtonText}>+ Attach Bill / Receipt Photo</Text>
            </Pressable>
          )}

          {isEditing && !isLoadingEdit ? (
            <Pressable
              onPress={handleDelete}
              disabled={isSaving}
              style={styles.deleteButton}
            >
              <Text style={styles.deleteButtonText}>Delete Expense</Text>
            </Pressable>
          ) : null}
        </View>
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
        {formError ? <FormErrorBanner message={formError} /> : null}
        <Pressable
          onPress={handleSave}
          disabled={isSaving || isLoadingEdit}
          style={[
            styles.saveButton,
            { backgroundColor: themeColors.accent },
            (isSaving || isLoadingEdit) && styles.saveButtonDisabled,
          ]}
        >
          <Text style={[styles.saveButtonText, { color: themeColors.textOnDark }]}>
            {isSaving
              ? 'Saving...'
              : isEditing
              ? 'Update Expense'
              : selectedScheduleId
              ? 'Save & Update Next Due Date'
              : 'Save Expense'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scrollContent: { padding: spacing.lg, paddingBottom: 120, ...pageContentLayout },
  amountCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 18,
  },
  label: { fontSize: 12, fontWeight: '700', color: colors.textMuted, marginBottom: 4 },
  amountInputRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  currencyPrefix: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.textMuted,
  },
  amountInput: {
    flex: 1,
    fontSize: 38,
    fontWeight: '800',
    color: colors.text,
    fontVariant: [...tabularNums],
    paddingVertical: 4,
  },
  quickAmtRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
    marginBottom: 8,
  },
  quickAmtChip: {
    backgroundColor: colors.accentSurface,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  quickAmtText: { fontSize: 11, fontWeight: '700', color: colors.accentStrong },
  quickAmtClear: {
    backgroundColor: colors.surfaceTint,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  quickAmtClearText: { fontSize: 11, fontWeight: '600', color: colors.textSecondary },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    gap: spacing.sm,
  },
  dateInput: {
    backgroundColor: colors.surfaceTint,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radii.sm,
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  pillRow: { flexDirection: 'row', gap: 6 },
  miniPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceTint,
  },
  miniPillActive: { backgroundColor: colors.heroBg },
  miniPillText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  miniPillTextActive: { color: colors.textOnDark },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: 8 },
  subLabel: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, marginBottom: 6, marginTop: 8 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  horizontalList: { marginBottom: 14 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    marginRight: 8,
  },
  chipActive: { backgroundColor: colors.heroBg, borderColor: colors.heroBg },
  chipAccent: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontSize: 13, fontWeight: '500', color: '#334155' },
  chipTextActive: { color: colors.textOnDark, fontWeight: '600' },
  addCatChipText: { fontSize: 13, fontWeight: '700', color: colors.accent },
  newCategoryRow: { flexDirection: 'row', gap: 8, marginBottom: 14, alignItems: 'center' },
  newCategoryInput: { flex: 1 },
  newCategoryBtn: {
    backgroundColor: colors.accent,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: radii.md,
  },
  newCategoryBtnText: { color: colors.textOnDark, fontSize: 13, fontWeight: '700' },
  assetPanel: {
    backgroundColor: colors.accentSurface,
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    marginBottom: 16,
  },
  fieldBlock: { marginTop: 6 },
  footerFields: { gap: 10 },
  textInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
  },
  attachButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 13,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  attachButtonText: { fontSize: 13, fontWeight: '600', color: colors.accentStrong },
  receiptPreviewCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  receiptPreview: { width: '100%', height: 160, borderRadius: radii.sm },
  receiptActionRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  receiptActionBtn: {
    flex: 1,
    backgroundColor: colors.surfaceTint,
    paddingVertical: 8,
    borderRadius: radii.sm,
    alignItems: 'center',
  },
  receiptActionText: { fontSize: 12, fontWeight: '600', color: colors.text },
  receiptRemoveBtn: { backgroundColor: colors.dangerBg },
  receiptRemoveText: { fontSize: 12, fontWeight: '600', color: colors.dangerText },
  deleteButton: {
    marginTop: 6,
    borderRadius: radii.md,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  deleteButtonText: { fontSize: 14, fontWeight: '700', color: colors.dangerText },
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
  saveButton: {
    backgroundColor: colors.heroBg,
    borderRadius: radii.md,
    paddingVertical: 15,
    alignItems: 'center',
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: colors.textOnDark, fontSize: 16, fontWeight: '700' },
  smartBox: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  smartToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  smartToggleText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  smartBody: {
    marginTop: 10,
    gap: 8,
  },
  smartInput: {
    minHeight: 72,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    padding: 10,
    fontSize: 13,
    textAlignVertical: 'top',
    backgroundColor: colors.surfaceMuted,
    color: colors.text,
  },
  smartBtn: {
    backgroundColor: colors.accent,
    borderRadius: radii.sm,
    paddingVertical: 9,
    alignItems: 'center',
  },
  smartBtnText: {
    color: colors.textOnDark,
    fontSize: 13,
    fontWeight: '700',
  },
  smartSummary: {
    fontSize: 12,
    color: colors.accentStrong,
    fontWeight: '600',
  },
  splitPreviewBox: {
    borderWidth: 1,
    borderRadius: radii.sm,
    padding: 10,
    gap: 4,
  },
  splitPreviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  splitPreviewName: {
    fontSize: 12,
    fontWeight: '600',
  },
  splitPreviewAmt: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: [...tabularNums],
  },
});

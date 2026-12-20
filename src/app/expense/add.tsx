import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCurrency } from '../../hooks/useCurrency';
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
  deleteAttachmentById,
  saveCompressedReceipt,
} from '../../services/attachments';
import { ExpenseType } from '../../types/models';
import { getLocalDateStr, isValidIsoDate } from '../../utils/dates';
import { parseRupeesToMinor } from '../../utils/money';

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

export default function AddExpenseScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const currency = useCurrency();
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
  const [notes, setNotes] = useState('');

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

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [catRows, assetRows, schedRows, existing] = await Promise.all([
          listCategories(),
          listActiveAssets(),
          listActiveSchedules(),
          editingExpenseId ? getExpenseById(editingExpenseId) : Promise.resolve(null),
        ]);
        if (!active) return;
        setCategories(catRows);
        setAssets(assetRows);
        setSchedules(schedRows);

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
          setNotes(existing.notes ?? '');
          setExistingAttachmentId(existing.attachment_id);
          setExistingAttachmentUri(existing.attachment_uri);
        }
      } catch (err) {
        if (!active) return;
        Alert.alert(
          'Load failed',
          err instanceof Error ? err.message : 'Unable to load expense form data.'
        );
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
    Alert.alert('Attach Bill / Receipt', 'Choose image source', [
      { text: 'Take Photo', onPress: () => void launchCamera() },
      { text: 'Choose from Library', onPress: () => void launchLibrary() },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function handleAddCustomCategory() {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      Alert.alert('Category name', 'Enter a name for the new category.');
      return;
    }
    try {
      const created = await createCategory(trimmed);
      setCategories((prev) => [...prev, created]);
      setSelectedCategoryId(created.id);
      setNewCategoryName('');
      setShowNewCategoryInput(false);
    } catch (err) {
      Alert.alert(
        'Failed to add category',
        err instanceof Error ? err.message : 'Unable to create category.'
      );
    }
  }

  async function persistExpense(parsedOdometer: number | null, allowLowerOdometer: boolean) {
    const amountMinor = parseRupeesToMinor(amountInput);
    if (amountMinor == null || amountMinor <= 0) {
      throw new Error('Invalid expense amount.');
    }

    const expenseId = editingExpenseId ?? Crypto.randomUUID();
    const payload = {
      id: expenseId,
      categoryId: selectedCategoryId,
      assetId: selectedAssetId,
      scheduleId: selectedAssetId ? selectedScheduleId : null,
      amountMinor,
      expenseDate: expenseDate.trim(),
      expenseType: selectedAssetId ? expenseType : ('general' as ExpenseType),
      paymentMethod: paymentMethod.toLowerCase(),
      odometerKm: parsedOdometer,
      notes: notes.trim() || null,
      allowLowerOdometer,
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

    router.back();
  }

  async function handleSave() {
    const amountMinor = parseRupeesToMinor(amountInput);
    if (amountMinor == null || amountMinor <= 0) {
      Alert.alert('Enter amount', 'Please enter a valid expense amount greater than zero.');
      return;
    }

    const trimmedDate = expenseDate.trim();
    if (!isValidIsoDate(trimmedDate)) {
      Alert.alert('Invalid date', 'Enter a valid calendar date in YYYY-MM-DD format.');
      return;
    }

    const parsedOdometer =
      odometerInput.trim().length > 0 ? Number.parseInt(odometerInput.trim(), 10) : null;

    if (parsedOdometer != null && (!Number.isFinite(parsedOdometer) || parsedOdometer < 0)) {
      Alert.alert('Invalid odometer', 'Enter a valid positive odometer reading in km.');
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
                Alert.alert(
                  'Save failed',
                  err instanceof Error ? err.message : 'Unable to save expense.'
                );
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
      Alert.alert('Save failed', err instanceof Error ? err.message : 'Unable to save expense.');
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
              router.back();
            } catch (err) {
              Alert.alert(
                'Delete failed',
                err instanceof Error ? err.message : 'Unable to delete expense.'
              );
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
    <View style={styles.container}>
      <Stack.Screen options={{ title: isEditing ? 'Edit Expense' : 'Add Expense' }} />
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.amountCard}>
          <Text style={styles.label}>Amount ({currency.symbol.trim()})</Text>
          <TextInput
            style={styles.amountInput}
            value={amountInput}
            onChangeText={setAmountInput}
            placeholder="0"
            placeholderTextColor="#9CA3AF"
            keyboardType="decimal-pad"
            autoFocus={!isEditing}
          />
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
          </View>
        )}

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

      <View style={[styles.bottomBar, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
        <Pressable
          onPress={handleSave}
          disabled={isSaving || isLoadingEdit}
          style={[styles.saveButton, (isSaving || isLoadingEdit) && styles.saveButtonDisabled]}
        >
          <Text style={styles.saveButtonText}>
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
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollContent: { padding: 16, paddingBottom: 110 },
  amountCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 18,
  },
  label: { fontSize: 13, fontWeight: '600', color: '#64748B', marginBottom: 4 },
  amountInput: { fontSize: 36, fontWeight: '700', color: '#0F172A', paddingVertical: 4 },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    gap: 8,
  },
  dateInput: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    fontSize: 13,
    color: '#0F172A',
  },
  pillRow: { flexDirection: 'row', gap: 6 },
  miniPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  miniPillActive: { backgroundColor: '#0F172A' },
  miniPillText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  miniPillTextActive: { color: '#FFFFFF' },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: '#1E293B', marginBottom: 8 },
  subLabel: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 6, marginTop: 8 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  horizontalList: { marginBottom: 14 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    marginRight: 8,
  },
  chipActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  chipAccent: { backgroundColor: '#0D9488', borderColor: '#0D9488' },
  chipText: { fontSize: 13, fontWeight: '500', color: '#334155' },
  chipTextActive: { color: '#FFFFFF', fontWeight: '600' },
  addCatChipText: { fontSize: 13, fontWeight: '700', color: '#0D9488' },
  newCategoryRow: { flexDirection: 'row', gap: 8, marginBottom: 14, alignItems: 'center' },
  newCategoryInput: { flex: 1 },
  newCategoryBtn: {
    backgroundColor: '#0D9488',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
  },
  newCategoryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  assetPanel: {
    backgroundColor: '#F0FDFA',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#99F6E4',
    marginBottom: 16,
  },
  fieldBlock: { marginTop: 6 },
  footerFields: { gap: 10 },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
  },
  attachButton: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#64748B',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  attachButtonText: { fontSize: 13, fontWeight: '600', color: '#334155' },
  receiptPreviewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  receiptPreview: { width: '100%', height: 160, borderRadius: 8 },
  receiptActionRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  receiptActionBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  receiptActionText: { fontSize: 12, fontWeight: '600', color: '#0F172A' },
  receiptRemoveBtn: { backgroundColor: '#FEF2F2' },
  receiptRemoveText: { fontSize: 12, fontWeight: '600', color: '#991B1B' },
  deleteButton: {
    marginTop: 6,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  deleteButtonText: { fontSize: 14, fontWeight: '700', color: '#991B1B' },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  saveButton: {
    backgroundColor: '#0F172A',
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});

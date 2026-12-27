import React, { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FormErrorBanner } from '../../components/FormErrorBanner';
import { SmartFillCard } from '../../components/SmartFillCard';
import { ASSET_TEMPLATES } from '../../constants/assetTemplates';
import { createAssetFromTemplate } from '../../db/seed';
import { useCurrency } from '../../hooks/useCurrency';
import { useAppTheme } from '../../hooks/useAppTheme';
import { pageContentLayout, spacing } from '../../theme/tokens';
import { addMonthsClamped, getLocalDateStr, isValidIsoDate } from '../../utils/dates';
import {
  validateAmountField,
  validateBoundedText,
  validateIntegerField,
  validateIsoDateField,
  validateMobile,
} from '../../utils/validation';

export default function AddAssetScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const currency = useCurrency();
  const { colors: themeColors } = useAppTheme();
  const todayStr = useMemo(() => getLocalDateStr(), []);

  const [selectedType, setSelectedType] = useState<string>(ASSET_TEMPLATES[0].assetType);
  const [customName, setCustomName] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [identifierCode, setIdentifierCode] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayStr);
  const [purchasePriceRupees, setPurchasePriceRupees] = useState('');
  const [warrantyExpiresOn, setWarrantyExpiresOn] = useState(() =>
    addMonthsClamped(todayStr, ASSET_TEMPLATES[0].defaultWarrantyMonths)
  );
  const [odometerKm, setOdometerKm] = useState('');
  const [lastServicedOn, setLastServicedOn] = useState(todayStr);
  const [vendorName, setVendorName] = useState('');
  const [vendorPhone, setVendorPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const activeTemplate = useMemo(
    () => ASSET_TEMPLATES.find((t) => t.assetType === selectedType) ?? ASSET_TEMPLATES[0],
    [selectedType]
  );

  function handleSelectTemplate(assetType: string) {
    setSelectedType(assetType);
    const tpl = ASSET_TEMPLATES.find((t) => t.assetType === assetType);
    if (tpl && isValidIsoDate(purchaseDate.trim())) {
      setWarrantyExpiresOn(addMonthsClamped(purchaseDate.trim(), tpl.defaultWarrantyMonths));
    }
  }

  function handlePurchaseDateChange(value: string) {
    setPurchaseDate(value);
    if (isValidIsoDate(value.trim())) {
      setWarrantyExpiresOn(
        addMonthsClamped(value.trim(), activeTemplate.defaultWarrantyMonths)
      );
    }
  }

  async function handleSave() {
    setFormError(null);
    const resolvedName = customName.trim() || activeTemplate.label;
    const nameErr = validateBoundedText(resolvedName, 'Display name', {
      required: true,
      max: 150,
    });
    if (nameErr) {
      setFormError(nameErr);
      Alert.alert('Name required', nameErr);
      return;
    }

    const { minor: priceMinor, error: priceErr } = validateAmountField(
      purchasePriceRupees,
      { allowZero: true }
    );
    if (priceErr) {
      setFormError(priceErr);
      Alert.alert('Invalid price', priceErr);
      return;
    }

    const purchaseErr = validateIsoDateField(purchaseDate, 'Purchase Date', false);
    if (purchaseErr) {
      setFormError(purchaseErr);
      Alert.alert('Invalid purchase date', purchaseErr);
      return;
    }

    const warrantyErr = validateIsoDateField(warrantyExpiresOn, 'Warranty Ends', false);
    if (warrantyErr) {
      setFormError(warrantyErr);
      Alert.alert('Invalid warranty date', warrantyErr);
      return;
    }

    const lastServiceErr = validateIsoDateField(lastServicedOn, 'Last Serviced Date', false);
    if (lastServiceErr) {
      setFormError(lastServiceErr);
      Alert.alert('Invalid service date', lastServiceErr);
      return;
    }

    const { value: parsedOdo, error: odoErr } = activeTemplate.tracksOdometer
      ? validateIntegerField(odometerKm, 'Odometer', { min: 0 })
      : { value: null, error: null };
    if (odoErr) {
      setFormError(odoErr);
      Alert.alert('Invalid odometer', odoErr);
      return;
    }

    const phoneErr = validateMobile(vendorPhone, false);
    if (phoneErr) {
      setFormError(phoneErr);
      Alert.alert('Invalid phone', phoneErr);
      return;
    }

    setSaving(true);
    try {
      await createAssetFromTemplate({
        assetType: activeTemplate.assetType,
        customName: resolvedName,
        brand: brand.trim() || undefined,
        model: model.trim() || undefined,
        identifierCode: identifierCode.trim() || undefined,
        purchaseDate: purchaseDate.trim() || undefined,
        purchasePriceMinor: priceMinor,
        warrantyExpiresOn: warrantyExpiresOn.trim() || undefined,
        currentOdometerKm: parsedOdo ?? undefined,
        lastServicedOn: lastServicedOn.trim() || undefined,
        serviceVendorName: vendorName.trim() || undefined,
        serviceVendorPhone: vendorPhone.trim() || undefined,
      });
      router.back();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save asset.';
      setFormError(msg);
      Alert.alert('Save failed', msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: themeColors.bg }]}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <FormErrorBanner message={formError} />
        <SmartFillCard
          onParsed={(draft) => {
            if (draft.amountMinor != null) {
              setPurchasePriceRupees((draft.amountMinor / 100).toString());
            }
            if (draft.expenseDate) {
              setPurchaseDate(draft.expenseDate);
              if (!draft.warrantyExpiresOn) {
                setWarrantyExpiresOn(
                  addMonthsClamped(draft.expenseDate, activeTemplate.defaultWarrantyMonths)
                );
              }
            }
            if (draft.warrantyExpiresOn) {
              setWarrantyExpiresOn(draft.warrantyExpiresOn);
            }
            if (draft.odometerKm != null && activeTemplate.tracksOdometer) {
              setOdometerKm(String(draft.odometerKm));
            }
          }}
        />
        <Text style={styles.sectionTitle}>1. Choose Preset Type</Text>
        <View style={styles.wrapRow}>
          {ASSET_TEMPLATES.map((tpl) => {
            const isSelected = tpl.assetType === selectedType;
            return (
              <Pressable
                key={tpl.assetType}
                onPress={() => handleSelectTemplate(tpl.assetType)}
                style={[styles.chip, isSelected && styles.chipActive]}
              >
                <Text style={[styles.chipText, isSelected && styles.chipTextActive]}>
                  {tpl.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.previewBox}>
          <Text style={styles.previewTitle}>Included Maintenance Rules</Text>
          {activeTemplate.schedules.map((s) => (
            <Text key={s.title} style={styles.previewItem}>
              • {s.title}
              {s.intervalMonths ? ` (every ${s.intervalMonths} mo)` : ''}
              {s.intervalKm ? ` / ${s.intervalKm.toLocaleString()} km` : ''}
            </Text>
          ))}
        </View>

        <Text style={styles.sectionTitle}>2. Asset Details</Text>
        <TextInput
          style={styles.input}
          value={customName}
          onChangeText={setCustomName}
          placeholder={`Display name (default: ${activeTemplate.label})`}
        />

        <View style={styles.twoCol}>
          <TextInput
            style={[styles.input, styles.halfInput]}
            value={brand}
            onChangeText={setBrand}
            placeholder="Brand (e.g., TVS, LG)"
          />
          <TextInput
            style={[styles.input, styles.halfInput]}
            value={model}
            onChangeText={setModel}
            placeholder="Model / Capacity"
          />
        </View>

        <TextInput
          style={styles.input}
          value={identifierCode}
          onChangeText={setIdentifierCode}
          placeholder={
            activeTemplate.tracksOdometer
              ? 'Registration / Plate No. (optional)'
              : 'Serial No. / Warranty ID (optional)'
          }
        />

        {activeTemplate.tracksOdometer && (
          <TextInput
            style={styles.input}
            value={odometerKm}
            onChangeText={setOdometerKm}
            placeholder="Current Odometer (km)"
            keyboardType="number-pad"
          />
        )}

        <Text style={styles.sectionTitle}>3. Purchase, Warranty & Last Service</Text>
        <View style={styles.twoCol}>
          <View style={styles.halfInput}>
            <Text style={styles.fieldLabel}>Purchase Date</Text>
            <TextInput
              style={styles.input}
              value={purchaseDate}
              onChangeText={handlePurchaseDateChange}
              placeholder="YYYY-MM-DD"
            />
          </View>
          <View style={styles.halfInput}>
            <Text style={styles.fieldLabel}>Purchase Price ({currency.symbol.trim()})</Text>
            <TextInput
              style={styles.input}
              value={purchasePriceRupees}
              onChangeText={setPurchasePriceRupees}
              placeholder="0"
              keyboardType="decimal-pad"
            />
          </View>
        </View>

        <View style={styles.twoCol}>
          <View style={styles.halfInput}>
            <Text style={styles.fieldLabel}>Warranty Ends</Text>
            <TextInput
              style={styles.input}
              value={warrantyExpiresOn}
              onChangeText={setWarrantyExpiresOn}
              placeholder="YYYY-MM-DD"
            />
          </View>
          <View style={styles.halfInput}>
            <Text style={styles.fieldLabel}>Last Serviced Date</Text>
            <TextInput
              style={styles.input}
              value={lastServicedOn}
              onChangeText={setLastServicedOn}
              placeholder="YYYY-MM-DD"
            />
          </View>
        </View>

        <Text style={styles.sectionTitle}>4. Service Contact (Optional)</Text>
        <View style={styles.twoCol}>
          <TextInput
            style={[styles.input, styles.halfInput]}
            value={vendorName}
            onChangeText={setVendorName}
            placeholder="Service center / technician"
          />
          <TextInput
            style={[styles.input, styles.halfInput]}
            value={vendorPhone}
            onChangeText={setVendorPhone}
            placeholder="Phone number"
            keyboardType="phone-pad"
          />
        </View>
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
        <Pressable
          style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
          disabled={saving}
          onPress={handleSave}
        >
          <Text style={styles.saveBtnText}>
            {saving ? 'Creating...' : 'Save Asset & Schedule Reminders'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollContent: { padding: spacing.lg, paddingBottom: 100, ...pageContentLayout },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 8,
    marginBottom: 8,
  },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 4 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  chipActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  chipText: { fontSize: 12, fontWeight: '500', color: '#334155' },
  chipTextActive: { color: '#FFFFFF', fontWeight: '700' },
  previewBox: {
    backgroundColor: '#F0FDFA',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#99F6E4',
    marginBottom: 12,
  },
  previewTitle: { fontSize: 12, fontWeight: '700', color: '#0F766E', marginBottom: 4 },
  previewItem: { fontSize: 12, color: '#134E4A', marginTop: 2 },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    marginBottom: 10,
  },
  twoCol: { flexDirection: 'row', gap: 10 },
  halfInput: { flex: 1 },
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
  saveBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
  },
  saveBtnDisabled: { opacity: 0.6 },
  saveBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});

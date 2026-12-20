import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAssetDetailBundle, updateAssetDetails } from '../../db/repositories/assetRepo';
import { useCurrency } from '../../hooks/useCurrency';
import { isValidIsoDate } from '../../utils/dates';
import { parseRupeesToMinor } from '../../utils/money';

export default function EditAssetScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const currency = useCurrency();
  const { id } = useLocalSearchParams<{ id?: string }>();

  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [identifierCode, setIdentifierCode] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [purchasePriceRupees, setPurchasePriceRupees] = useState('');
  const [warrantyExpiresOn, setWarrantyExpiresOn] = useState('');
  const [odometerKm, setOdometerKm] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [vendorPhone, setVendorPhone] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!id) {
        if (active) setLoading(false);
        return;
      }
      try {
        const bundle = await getAssetDetailBundle(id);
        if (!active || !bundle.asset) return;
        const a = bundle.asset;
        setName(a.name);
        setBrand(a.brand ?? '');
        setModel(a.model ?? '');
        setIdentifierCode(a.identifier_code ?? '');
        setPurchaseDate(a.purchase_date ?? '');
        setPurchasePriceRupees(
          a.purchase_price_minor > 0 ? (a.purchase_price_minor / 100).toString() : ''
        );
        setWarrantyExpiresOn(a.warranty_expires_on ?? '');
        setOdometerKm(a.current_odometer_km != null ? String(a.current_odometer_km) : '');
        setVendorName(a.service_vendor_name ?? '');
        setVendorPhone(a.service_vendor_phone ?? '');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id]);

  async function handleSave() {
    if (!id) return;
    if (!name.trim()) {
      Alert.alert('Name required', 'Enter a display name for this asset.');
      return;
    }

    const priceMinor = purchasePriceRupees.trim()
      ? parseRupeesToMinor(purchasePriceRupees)
      : 0;
    if (priceMinor == null) {
      Alert.alert('Invalid price', 'Enter a valid purchase price in rupees.');
      return;
    }

    const trimmedPurchase = purchaseDate.trim();
    if (trimmedPurchase && !isValidIsoDate(trimmedPurchase)) {
      Alert.alert('Invalid purchase date', 'Use YYYY-MM-DD format.');
      return;
    }

    const trimmedWarranty = warrantyExpiresOn.trim();
    if (trimmedWarranty && !isValidIsoDate(trimmedWarranty)) {
      Alert.alert('Invalid warranty date', 'Use YYYY-MM-DD format.');
      return;
    }

    const parsedOdo = odometerKm.trim()
      ? Number.parseInt(odometerKm.trim(), 10)
      : null;
    if (parsedOdo != null && (!Number.isFinite(parsedOdo) || parsedOdo < 0)) {
      Alert.alert('Invalid odometer', 'Enter a valid positive odometer reading.');
      return;
    }

    setSaving(true);
    try {
      await updateAssetDetails({
        id,
        name: name.trim(),
        brand: brand.trim() || null,
        model: model.trim() || null,
        identifierCode: identifierCode.trim() || null,
        purchaseDate: trimmedPurchase || null,
        purchasePriceMinor: priceMinor,
        warrantyExpiresOn: trimmedWarranty || null,
        currentOdometerKm: parsedOdo,
        serviceVendorName: vendorName.trim() || null,
        serviceVendorPhone: vendorPhone.trim() || null,
      });
      router.back();
    } catch (err) {
      Alert.alert('Update failed', err instanceof Error ? err.message : 'Unable to update asset.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Display Name</Text>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Asset name" />

        <View style={styles.twoCol}>
          <View style={styles.half}>
            <Text style={styles.label}>Brand</Text>
            <TextInput style={styles.input} value={brand} onChangeText={setBrand} placeholder="Brand" />
          </View>
          <View style={styles.half}>
            <Text style={styles.label}>Model</Text>
            <TextInput style={styles.input} value={model} onChangeText={setModel} placeholder="Model" />
          </View>
        </View>

        <Text style={styles.label}>Plate / Serial No.</Text>
        <TextInput
          style={styles.input}
          value={identifierCode}
          onChangeText={setIdentifierCode}
          placeholder="Optional identifier"
        />

        <Text style={styles.label}>Current Odometer (km)</Text>
        <TextInput
          style={styles.input}
          value={odometerKm}
          onChangeText={setOdometerKm}
          placeholder="Leave blank if not a vehicle"
          keyboardType="number-pad"
        />

        <View style={styles.twoCol}>
          <View style={styles.half}>
            <Text style={styles.label}>Purchase Date</Text>
            <TextInput
              style={styles.input}
              value={purchaseDate}
              onChangeText={setPurchaseDate}
              placeholder="YYYY-MM-DD"
            />
          </View>
          <View style={styles.half}>
            <Text style={styles.label}>Purchase Price ({currency.symbol.trim()})</Text>
            <TextInput
              style={styles.input}
              value={purchasePriceRupees}
              onChangeText={setPurchasePriceRupees}
              placeholder="0"
              keyboardType="decimal-pad"
            />
          </View>
        </View>

        <Text style={styles.label}>Warranty Ends (YYYY-MM-DD)</Text>
        <TextInput
          style={styles.input}
          value={warrantyExpiresOn}
          onChangeText={setWarrantyExpiresOn}
          placeholder="YYYY-MM-DD"
        />

        <View style={styles.twoCol}>
          <View style={styles.half}>
            <Text style={styles.label}>Service Center / Tech</Text>
            <TextInput
              style={styles.input}
              value={vendorName}
              onChangeText={setVendorName}
              placeholder="Vendor name"
            />
          </View>
          <View style={styles.half}>
            <Text style={styles.label}>Service Phone</Text>
            <TextInput
              style={styles.input}
              value={vendorPhone}
              onChangeText={setVendorPhone}
              placeholder="Phone"
              keyboardType="phone-pad"
            />
          </View>
        </View>
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
        <Pressable
          style={[styles.saveBtn, (saving || loading) && styles.saveBtnDisabled]}
          disabled={saving || loading}
          onPress={handleSave}
        >
          <Text style={styles.saveBtnText}>
            {loading ? 'Loading...' : saving ? 'Saving...' : 'Save Changes'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollContent: { padding: 16, paddingBottom: 100 },
  label: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 4 },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    marginBottom: 12,
  },
  twoCol: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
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

import React, { useState } from 'react';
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
import { createCustomSchedule } from '../../db/repositories/assetRepo';
import { ScheduleKind } from '../../types/models';
import { getLocalDateStr, isValidIsoDate } from '../../utils/dates';

const SCHEDULE_KINDS: { key: ScheduleKind; label: string }[] = [
  { key: 'recurring_time', label: 'Recurring Time' },
  { key: 'recurring_odometer', label: 'Odometer Interval' },
  { key: 'fixed_date', label: 'Fixed Date' },
];

export default function NewCustomScheduleScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    assetId?: string;
    assetName?: string;
  }>();

  const [title, setTitle] = useState('');
  const [scheduleKind, setScheduleKind] = useState<ScheduleKind>('recurring_time');
  const [intervalMonths, setIntervalMonths] = useState('6');
  const [intervalKm, setIntervalKm] = useState('');
  const [fixedDueDate, setFixedDueDate] = useState(() => getLocalDateStr());
  const [lastCompletedOn, setLastCompletedOn] = useState(() => getLocalDateStr());
  const [leadDays, setLeadDays] = useState('15');
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (!params.assetId) {
      Alert.alert('Missing asset', 'No asset selected for this schedule.');
      return;
    }

    if (!title.trim()) {
      Alert.alert('Title required', 'Enter a reminder title (e.g., Tyre Replacement).');
      return;
    }

    const parsedLead = Number.parseInt(leadDays.trim() || '15', 10);
    if (!Number.isFinite(parsedLead) || parsedLead < 0) {
      Alert.alert('Invalid lead days', 'Enter a non-negative number of reminder lead days.');
      return;
    }

    let months: number | null = null;
    let km: number | null = null;
    let fixedDate: string | null = null;
    let lastDate: string | null = null;

    if (scheduleKind === 'recurring_time') {
      months = Number.parseInt(intervalMonths.trim(), 10);
      if (!Number.isFinite(months) || months <= 0) {
        Alert.alert('Invalid interval', 'Enter interval months greater than zero.');
        return;
      }
      if (intervalKm.trim()) {
        km = Number.parseInt(intervalKm.trim(), 10);
        if (!Number.isFinite(km) || km <= 0) {
          Alert.alert('Invalid km', 'Enter a positive odometer interval or leave blank.');
          return;
        }
      }
      if (lastCompletedOn.trim()) {
        if (!isValidIsoDate(lastCompletedOn.trim())) {
          Alert.alert('Invalid date', 'Use YYYY-MM-DD for last completed date.');
          return;
        }
        lastDate = lastCompletedOn.trim();
      }
    } else if (scheduleKind === 'recurring_odometer') {
      km = Number.parseInt(intervalKm.trim(), 10);
      if (!Number.isFinite(km) || km <= 0) {
        Alert.alert('Invalid km', 'Enter an odometer interval in km greater than zero.');
        return;
      }
    } else if (scheduleKind === 'fixed_date') {
      if (!isValidIsoDate(fixedDueDate.trim())) {
        Alert.alert('Invalid due date', 'Use YYYY-MM-DD for the fixed due date.');
        return;
      }
      fixedDate = fixedDueDate.trim();
    }

    setSaving(true);
    try {
      await createCustomSchedule({
        assetId: params.assetId,
        title: title.trim(),
        scheduleKind,
        intervalMonths: months,
        intervalKm: km,
        fixedDueDate: fixedDate,
        leadDays: parsedLead,
        lastCompletedOn: lastDate,
      });
      router.back();
    } catch (err) {
      Alert.alert(
        'Save failed',
        err instanceof Error ? err.message : 'Unable to save custom schedule.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {params.assetName ? (
          <Text style={styles.assetHeading}>For {params.assetName}</Text>
        ) : null}

        <Text style={styles.label}>Schedule Title</Text>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder="e.g., Tyre Replacement, Extended Warranty, Battery Check"
          autoFocus
        />

        <Text style={styles.label}>Schedule Type</Text>
        <View style={styles.chipRow}>
          {SCHEDULE_KINDS.map((item) => {
            const active = scheduleKind === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setScheduleKind(item.key)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {scheduleKind === 'recurring_time' && (
          <>
            <Text style={styles.label}>Repeat Every (Months)</Text>
            <TextInput
              style={styles.input}
              value={intervalMonths}
              onChangeText={setIntervalMonths}
              keyboardType="number-pad"
              placeholder="e.g., 6"
            />
            <Text style={styles.label}>Optional Odometer Interval (km)</Text>
            <TextInput
              style={styles.input}
              value={intervalKm}
              onChangeText={setIntervalKm}
              keyboardType="number-pad"
              placeholder="Leave blank if time-only"
            />
            <Text style={styles.label}>Last Completed Date (YYYY-MM-DD)</Text>
            <TextInput
              style={styles.input}
              value={lastCompletedOn}
              onChangeText={setLastCompletedOn}
              placeholder="YYYY-MM-DD"
            />
          </>
        )}

        {scheduleKind === 'recurring_odometer' && (
          <>
            <Text style={styles.label}>Repeat Every (km)</Text>
            <TextInput
              style={styles.input}
              value={intervalKm}
              onChangeText={setIntervalKm}
              keyboardType="number-pad"
              placeholder="e.g., 5000"
            />
          </>
        )}

        {scheduleKind === 'fixed_date' && (
          <>
            <Text style={styles.label}>Fixed Due Date (YYYY-MM-DD)</Text>
            <TextInput
              style={styles.input}
              value={fixedDueDate}
              onChangeText={setFixedDueDate}
              placeholder="YYYY-MM-DD"
            />
          </>
        )}

        <Text style={styles.label}>Remind Me Before (Lead Days)</Text>
        <TextInput
          style={styles.input}
          value={leadDays}
          onChangeText={setLeadDays}
          keyboardType="number-pad"
          placeholder="15"
        />
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
        <Pressable
          style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
          disabled={saving}
          onPress={handleSave}
        >
          <Text style={styles.saveBtnText}>
            {saving ? 'Saving...' : 'Save Custom Schedule'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollContent: { padding: 16, paddingBottom: 100 },
  assetHeading: { fontSize: 13, fontWeight: '700', color: '#0D9488', marginBottom: 12 },
  label: { fontSize: 13, fontWeight: '600', color: '#334155', marginBottom: 6 },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    marginBottom: 14,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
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

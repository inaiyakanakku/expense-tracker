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
import { FormErrorBanner } from '../../components/FormErrorBanner';
import { useAppTheme } from '../../hooks/useAppTheme';
import { pageContentLayout, spacing } from '../../theme/tokens';
import { createCustomSchedule } from '../../db/repositories/assetRepo';
import { ScheduleKind } from '../../types/models';
import { getLocalDateStr } from '../../utils/dates';
import {
  validateBoundedText,
  validateIntegerField,
  validateIsoDateField,
} from '../../utils/validation';

const SCHEDULE_KINDS: { key: ScheduleKind; label: string }[] = [
  { key: 'recurring_time', label: 'Recurring Time' },
  { key: 'recurring_odometer', label: 'Odometer Interval' },
  { key: 'fixed_date', label: 'Fixed Date' },
];

export default function NewCustomScheduleScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors: themeColors } = useAppTheme();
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
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSave() {
    setFormError(null);
    if (!params.assetId) {
      const msg = 'No asset selected for this schedule.';
      setFormError(msg);
      Alert.alert('Missing asset', msg);
      return;
    }

    const titleErr = validateBoundedText(title, 'Schedule title', { required: true, max: 150 });
    if (titleErr) {
      setFormError(titleErr);
      Alert.alert('Title required', titleErr);
      return;
    }

    const { value: parsedLead, error: leadErr } = validateIntegerField(
      leadDays.trim() || '15',
      'Lead days',
      { required: true, min: 0 }
    );
    if (leadErr || parsedLead == null) {
      const msg = leadErr ?? 'Invalid lead days.';
      setFormError(msg);
      Alert.alert('Invalid lead days', msg);
      return;
    }

    let months: number | null = null;
    let km: number | null = null;
    let fixedDate: string | null = null;
    let lastDate: string | null = null;

    if (scheduleKind === 'recurring_time') {
      const monthsRes = validateIntegerField(intervalMonths, 'Interval months', {
        required: true,
        min: 1,
      });
      if (monthsRes.error || monthsRes.value == null) {
        const msg = monthsRes.error ?? 'Enter interval months greater than zero.';
        setFormError(msg);
        Alert.alert('Invalid interval', msg);
        return;
      }
      months = monthsRes.value;

      const kmRes = validateIntegerField(intervalKm, 'Odometer interval (km)', { min: 1 });
      if (kmRes.error) {
        setFormError(kmRes.error);
        Alert.alert('Invalid km', kmRes.error);
        return;
      }
      km = kmRes.value;

      const lastErr = validateIsoDateField(lastCompletedOn, 'Last Completed Date', false);
      if (lastErr) {
        setFormError(lastErr);
        Alert.alert('Invalid date', lastErr);
        return;
      }
      lastDate = lastCompletedOn.trim() || null;
    } else if (scheduleKind === 'recurring_odometer') {
      const kmRes = validateIntegerField(intervalKm, 'Odometer interval (km)', {
        required: true,
        min: 1,
      });
      if (kmRes.error || kmRes.value == null) {
        const msg = kmRes.error ?? 'Enter an odometer interval in km greater than zero.';
        setFormError(msg);
        Alert.alert('Invalid km', msg);
        return;
      }
      km = kmRes.value;
    } else if (scheduleKind === 'fixed_date') {
      const fixedErr = validateIsoDateField(fixedDueDate, 'Fixed Due Date', true);
      if (fixedErr) {
        setFormError(fixedErr);
        Alert.alert('Invalid due date', fixedErr);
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
      const msg = err instanceof Error ? err.message : 'Unable to save custom schedule.';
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
  scrollContent: { padding: spacing.lg, paddingBottom: 100, ...pageContentLayout },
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

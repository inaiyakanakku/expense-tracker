import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '../hooks/useAppTheme';
import { radii } from '../theme/tokens';
import { ParsedExpenseDraft, parseExpenseOrWarrantyText } from '../utils/smartParser';

export function SmartFillCard({
  title = 'Smart Fill from Invoice / Warranty Text',
  placeholder = 'Paste invoice or warranty text (e.g. Daikin Split AC Total: ₹42,000. Warranty valid until 15 Dec 2028.)',
  onParsed,
}: {
  title?: string;
  placeholder?: string;
  onParsed: (draft: ParsedExpenseDraft) => void;
}) {
  const { colors } = useAppTheme();
  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState('');
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleParse() {
    setError(null);
    setSummary(null);
    const parsed = parseExpenseOrWarrantyText(text);
    if (parsed.matchedFields.length === 0) {
      setError('Could not detect any fields. Include a price, date, or warranty expiry.');
      return;
    }
    onParsed(parsed);
    setSummary(`Filled: ${parsed.matchedFields.join(', ')} (${parsed.confidence} confidence)`);
  }

  return (
    <View
      style={[
        styles.box,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Pressable style={styles.toggleRow} onPress={() => setExpanded((prev) => !prev)}>
        <Ionicons name="sparkles-outline" size={16} color={colors.accentStrong} />
        <Text style={[styles.toggleText, { color: colors.text }]}>{title}</Text>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={16}
          color={colors.textMuted}
        />
      </Pressable>
      {expanded ? (
        <View style={styles.body}>
          <TextInput
            style={[
              styles.input,
              {
                color: colors.text,
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.borderStrong,
              },
            ]}
            value={text}
            onChangeText={setText}
            placeholder={placeholder}
            placeholderTextColor={colors.textMuted}
            multiline
          />
          <Pressable
            style={[styles.btn, { backgroundColor: colors.accent }]}
            onPress={handleParse}
          >
            <Text style={[styles.btnText, { color: colors.textOnDark }]}>
              Parse & Auto-Fill
            </Text>
          </Pressable>
          {error ? (
            <Text style={[styles.feedback, { color: colors.dangerText }]}>{error}</Text>
          ) : null}
          {summary ? (
            <Text style={[styles.feedback, { color: colors.accentStrong }]}>{summary}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  toggleText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  body: {
    marginTop: 10,
    gap: 8,
  },
  input: {
    minHeight: 68,
    borderWidth: 1,
    borderRadius: radii.sm,
    padding: 10,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  btn: {
    borderRadius: radii.sm,
    paddingVertical: 9,
    alignItems: 'center',
  },
  btnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  feedback: {
    fontSize: 12,
    fontWeight: '600',
  },
});

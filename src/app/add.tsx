import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { asc, isNull } from 'drizzle-orm';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { db } from '@/db/client';
import { categories } from '@/db/schema';
import { addTransaction } from '@/features/transactions/repository';
import { DEFAULT_CURRENCY } from '@/lib/constants';
import { formatDayLabel, todayKey } from '@/lib/dates';
import {
  parseAmountToMinor,
  type AmountParseError,
} from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

const AMOUNT_ERRORS: Record<AmountParseError, string> = {
  empty: 'Enter an amount first.',
  invalid: 'Use a number like 12.50.',
  zero: 'Amount must be greater than zero.',
  too_large: 'That amount is too large.',
};

export default function AddTransactionScreen() {
  const { data } = useLiveQuery(
    db
      .select()
      .from(categories)
      .where(isNull(categories.deletedAt))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
  );

  const categoryRows = useMemo(() => data ?? [], [data]);

  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeCategoryId =
    selectedCategoryId ?? categoryRows[0]?.id ?? null;

  const handleSave = async () => {
    if (saving) {
      return;
    }

    const parsed = parseAmountToMinor(amount);
    if (!parsed.ok) {
      setError(AMOUNT_ERRORS[parsed.error]);
      return;
    }

    setError(null);
    setSaving(true);

    try {
      await addTransaction({
        amountMinor: parsed.amountMinor,
        categoryId: activeCategoryId,
        occurredOn: todayKey(),
        note,
        currency: DEFAULT_CURRENCY,
      });
      router.back();
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not save expense',
      );
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <Text style={styles.amountLabel}>Amount ({DEFAULT_CURRENCY})</Text>
        <TextInput
          autoFocus
          value={amount}
          onChangeText={(value) => {
            setAmount(value);
            if (error) {
              setError(null);
            }
          }}
          placeholder="0.00"
          placeholderTextColor={colors.border}
          keyboardType="decimal-pad"
          maxLength={12}
          style={styles.amountInput}
          accessibilityLabel="Expense amount"
        />
        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <Text style={styles.sectionLabel}>Category</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}>
          {categoryRows.map((category) => {
            const selected = activeCategoryId === category.id;

            return (
              <Pressable
                key={category.id}
                onPress={() => setSelectedCategoryId(category.id)}
                style={[
                  styles.chip,
                  {
                    borderColor: selected ? category.color : colors.border,
                    backgroundColor: selected
                      ? `${category.color}1A`
                      : colors.surface,
                  },
                ]}>
                <Text style={styles.chipEmoji}>{category.emoji}</Text>
                <Text
                  style={[
                    styles.chipLabel,
                    selected && { color: category.color },
                  ]}>
                  {category.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Text style={styles.sectionLabel}>Date</Text>
        <View style={styles.infoRow}>
          <Ionicons
            name="calendar-outline"
            size={20}
            color={colors.textMuted}
          />
          <Text style={styles.infoText}>
            Today, {formatDayLabel(todayKey())}
          </Text>
          <Text style={styles.badge}>Picker in M2</Text>
        </View>

        <Text style={styles.sectionLabel}>Note</Text>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="What was it for? (optional)"
          placeholderTextColor={colors.textMuted}
          maxLength={200}
          style={styles.noteInput}
          returnKeyType="done"
        />

        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={() => {
            void handleSave();
          }}
          style={({ pressed }) => [
            styles.saveButton,
            pressed && styles.saveButtonPressed,
            saving && styles.saveButtonDisabled,
          ]}>
          <Text style={styles.saveLabel}>
            {saving ? 'Saving…' : 'Save expense'}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  amountLabel: {
    marginTop: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  amountInput: {
    marginTop: spacing.xs,
    paddingVertical: spacing.sm,
    fontSize: 48,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -1,
  },
  errorText: {
    color: colors.danger,
    fontSize: typography.caption,
    marginBottom: spacing.sm,
  },
  sectionLabel: {
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  chipRow: {
    gap: spacing.sm,
    paddingRight: spacing.lg,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1.5,
  },
  chipEmoji: {
    fontSize: 16,
  },
  chipLabel: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.text,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  infoText: {
    flex: 1,
    fontSize: typography.body,
    color: colors.text,
  },
  badge: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  noteInput: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    fontSize: typography.body,
    color: colors.text,
  },
  saveButton: {
    marginTop: spacing.xxl,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  saveButtonPressed: {
    backgroundColor: '#4338CA',
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
});

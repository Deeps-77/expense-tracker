import DateTimePicker from '@react-native-community/datetimepicker';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { asc, isNull } from 'drizzle-orm';
import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
} from 'react-native';

import { db } from '@/db/client';
import { categories } from '@/db/schema';
import {
  dateKeyToDate,
  formatDayLabel,
  todayKey,
  toDateKey,
} from '@/lib/dates';
import {
  formatAmountInput,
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

export interface TransactionFormValues {
  amountMinor: number;
  categoryId: string | null;
  occurredOn: string;
  note: string;
}

interface TransactionFormProps {
  /** Currency code shown on the amount field, e.g. "INR". */
  currency: string;
  initialAmountMinor?: number;
  initialCategoryId?: string | null;
  initialOccurredOn?: string;
  initialNote?: string | null;
  submitLabel: string;
  autoFocusAmount?: boolean;
  onSubmit: (values: TransactionFormValues) => Promise<void>;
  onDelete?: () => void;
}

export function TransactionForm({
  currency,
  initialAmountMinor,
  initialCategoryId,
  initialOccurredOn,
  initialNote,
  submitLabel,
  autoFocusAmount = true,
  onSubmit,
  onDelete,
}: TransactionFormProps) {
  const { data } = useLiveQuery(
    db
      .select()
      .from(categories)
      .where(isNull(categories.deletedAt))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
  );

  const categoryRows = useMemo(() => data ?? [], [data]);

  const [amount, setAmount] = useState(() =>
    initialAmountMinor == null ? '' : formatAmountInput(initialAmountMinor),
  );
  const [note, setNote] = useState(initialNote ?? '');
  const [occurredOn, setOccurredOn] = useState(
    initialOccurredOn ?? todayKey(),
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    initialCategoryId ?? null,
  );
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeCategoryId =
    selectedCategoryId ?? categoryRows[0]?.id ?? null;

  const today = todayKey();
  const dateLabel =
    occurredOn === today
      ? `Today · ${formatDayLabel(occurredOn)}`
      : dateKeyToDate(occurredOn).toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });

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
      await onSubmit({
        amountMinor: parsed.amountMinor,
        categoryId: activeCategoryId,
        occurredOn,
        note,
      });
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
        <Text style={styles.amountLabel}>Amount ({currency})</Text>
        <TextInput
          autoFocus={autoFocusAmount}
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
                accessibilityRole="button"
                accessibilityState={{ selected }}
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Date: ${dateLabel}. Tap to change.`}
          onPress={() => setShowDatePicker(true)}
          style={({ pressed }) => [
            styles.dateRow,
            pressed && styles.dateRowPressed,
          ]}>
          <Ionicons
            name="calendar-outline"
            size={20}
            color={colors.textMuted}
          />
          <Text style={styles.dateText}>{dateLabel}</Text>
          <Ionicons
            name="chevron-down"
            size={18}
            color={colors.textMuted}
          />
        </Pressable>
        {showDatePicker ? (
          <DateTimePicker
            value={dateKeyToDate(occurredOn)}
            mode="date"
            display="default"
            onValueChange={(_event, date) => {
              setShowDatePicker(false);
              setOccurredOn(toDateKey(date));
            }}
            onDismiss={() => setShowDatePicker(false)}
          />
        ) : null}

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
            {saving ? 'Saving…' : submitLabel}
          </Text>
        </Pressable>

        {onDelete ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete expense"
            disabled={saving}
            onPress={onDelete}
            style={({ pressed }) => [
              styles.deleteButton,
              pressed && styles.deleteButtonPressed,
            ]}>
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
            <Text style={styles.deleteLabel}>Delete expense</Text>
          </Pressable>
        ) : null}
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
  dateRow: {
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
  dateRowPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  dateText: {
    flex: 1,
    fontSize: typography.body,
    color: colors.text,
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
  deleteButton: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  deleteButtonPressed: {
    backgroundColor: '#FEE2E2',
  },
  deleteLabel: {
    color: colors.danger,
    fontSize: typography.body,
    fontWeight: '600',
  },
});

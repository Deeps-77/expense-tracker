import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  budgetLimitQuery,
  setBudgetLimitForMonth,
  softDeleteBudgetLimit,
} from '@/features/budgets/repository';
import { useCurrency } from '@/features/settings/useCurrency';
import type { BudgetLimit } from '@/db/schema';
import { formatMonthLabel } from '@/lib/dates';
import {
  AMOUNT_ERROR_MESSAGES,
  formatAmountInput,
  parseAmountToMinor,
} from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

interface BudgetFormProps {
  initialMonthKey: string;
}

export function BudgetForm({ initialMonthKey }: BudgetFormProps) {
  const { data, error, updatedAt } = useLiveQuery(
    budgetLimitQuery(initialMonthKey),
    [initialMonthKey],
  );

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>Could not load budget</Text>
        <Text style={styles.errorBody}>{error.message}</Text>
      </View>
    );
  }

  if (updatedAt === undefined) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const overallBudget = data?.find((row) => row.categoryId == null && row.accountId == null) ?? null;

  return (
    <BudgetEditor
      initialMonthKey={initialMonthKey}
      initialBudget={overallBudget}
    />
  );
}

interface BudgetEditorProps {
  initialMonthKey: string;
  initialBudget: BudgetLimit | null;
}

function BudgetEditor({ initialMonthKey, initialBudget }: BudgetEditorProps) {
  const preferredCurrency = useCurrency();
  const currency = initialBudget?.currency ?? preferredCurrency;

  const [amount, setAmount] = useState(() =>
    initialBudget ? formatAmountInput(initialBudget.amountMinor) : '',
  );
  const [rollover, setRollover] = useState(initialBudget?.rollover ?? false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (saving) return;

    const parsed = parseAmountToMinor(amount);
    if (!parsed.ok) {
      setError(AMOUNT_ERROR_MESSAGES[parsed.error]);
      return;
    }

    setError(null);
    setSaving(true);

    try {
      await setBudgetLimitForMonth(
        initialMonthKey,
        parsed.amountMinor,
        currency,
        null,
        null,
        rollover,
      );
      router.back();
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not save budget',
      );
      setSaving(false);
    }
  };

  const confirmDelete = () => {
    Alert.alert(
      'Remove budget?',
      `The budget for ${formatMonthLabel(
        initialMonthKey,
      )} will be removed. Your expenses are kept.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            void softDeleteBudgetLimit(initialMonthKey)
              .then(() => router.back())
              .catch((reason: unknown) => {
                Alert.alert(
                  'Could not remove budget',
                  reason instanceof Error
                    ? reason.message
                    : 'Please try again.',
                );
              });
          },
        },
      ],
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>Monthly budget</Text>
        <Text style={styles.monthTitle}>
          {formatMonthLabel(initialMonthKey)}
        </Text>
        <Text style={styles.subtitle}>
          One limit for the whole month. Only {currency} expenses count toward
          it.
        </Text>

        <Text style={styles.amountLabel}>Budget amount ({currency})</Text>
        <TextInput
          autoFocus={!initialBudget}
          value={amount}
          onChangeText={(value) => {
            setAmount(value);
            if (error) setError(null);
          }}
          placeholder="0.00"
          placeholderTextColor={colors.border}
          keyboardType="decimal-pad"
          maxLength={12}
          style={styles.amountInput}
          accessibilityLabel={`Budget amount in ${currency}`}
        />
        <Text style={styles.hint}>
          Home compares spending for this month with the limit and shows what
          is left.
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ checked: rollover }}
          onPress={() => setRollover(!rollover)}
          style={({ pressed }) => [
            styles.rolloverRow,
            pressed && styles.rolloverPressed,
          ]}>
          <View style={[styles.checkbox, rollover && styles.checkboxChecked]}>
            {rollover ? (
              <Ionicons name="checkmark" size={14} color={colors.white} />
            ) : null}
          </View>
          <View style={styles.rolloverText}>
            <Text style={styles.rolloverLabel}>Carry leftover into next month</Text>
            <Text style={styles.rolloverHint}>
              Unspent budget rolls forward to the next month.
            </Text>
          </View>
        </Pressable>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={() => { void handleSave(); }}
          style={({ pressed }) => [
            styles.saveButton,
            pressed && styles.saveButtonPressed,
            saving && styles.saveButtonDisabled,
          ]}>
          <Text style={styles.saveLabel}>
            {saving
              ? 'Saving…'
              : initialBudget
                ? 'Update budget'
                : 'Save budget'}
          </Text>
        </Pressable>

        {initialBudget ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove monthly budget"
            disabled={saving}
            onPress={confirmDelete}
            style={({ pressed }) => [
              styles.deleteButton,
              pressed && styles.deleteButtonPressed,
            ]}>
            <Ionicons
              name="trash-outline"
              size={18}
              color={colors.danger}
            />
            <Text style={styles.deleteLabel}>Remove budget</Text>
          </Pressable>
        ) : null}

        <Text style={styles.footnote}>
          To set a budget for another month, pick that month on the Budgets
          tab first and open the budget card there.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  errorTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  errorBody: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  eyebrow: {
    marginTop: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  monthTitle: {
    marginTop: 2,
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: spacing.xs,
    fontSize: typography.body,
    color: colors.textMuted,
    lineHeight: 22,
  },
  amountLabel: {
    marginTop: spacing.xl,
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
  hint: {
    marginTop: spacing.xs,
    fontSize: typography.caption,
    color: colors.textMuted,
    lineHeight: 18,
  },
  rolloverRow: {
    marginTop: spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rolloverPressed: { opacity: 0.7 },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  rolloverText: { flex: 1, gap: 2 },
  rolloverLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  rolloverHint: {
    fontSize: typography.caption,
    color: colors.textMuted,
    lineHeight: 18,
  },
  errorText: {
    marginTop: spacing.md,
    color: colors.danger,
    fontSize: typography.caption,
  },
  saveButton: {
    marginTop: spacing.xxl,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  saveButtonPressed: { backgroundColor: '#4338CA' },
  saveButtonDisabled: { opacity: 0.6 },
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
  deleteButtonPressed: { backgroundColor: '#FEE2E2' },
  deleteLabel: {
    color: colors.danger,
    fontSize: typography.body,
    fontWeight: '600',
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});

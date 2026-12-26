import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { Account } from '@/db/schema';
import {
  planAccountBalanceCorrection,
  type MonthlyOpeningBalanceLike,
  type TrendTransactionLike,
} from '@/features/accounts/balances';
import { formatMonthLabel } from '@/lib/dates';
import {
  AMOUNT_ERROR_MESSAGES,
  formatAmountInput,
  formatMoneyMinor,
  formatSignedMoneyMinor,
  parseAmountToMinor,
} from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

interface CorrectBalanceModalProps {
  account: Account;
  /** Calendar month whose month-start anchor will be updated. */
  monthKey: string;
  transactions: readonly TrendTransactionLike[];
  openingBalances: readonly MonthlyOpeningBalanceLike[];
  onClose: () => void;
  /** Persists the correction; the modal closes itself on success. */
  onSubmit: (targetBalanceMinor: number) => Promise<void>;
}

/**
 * Manual balance correction sheet. It always writes to the month-start anchor
 * for the given month, leaving transactions and earlier months untouched.
 */
export function CorrectBalanceModal({
  account,
  monthKey,
  transactions,
  openingBalances,
  onClose,
  onSubmit,
}: CorrectBalanceModalProps) {
  const initialPlan = useMemo(
    () =>
      planAccountBalanceCorrection(
        account,
        transactions,
        monthKey,
        0,
        openingBalances,
      ),
    [account, transactions, monthKey, openingBalances],
  );
  const [targetInput, setTargetInput] = useState(() =>
    formatAmountInput(Math.abs(initialPlan.currentBalanceMinor)),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const parsed = parseAmountToMinor(targetInput, { allowZero: true });
  const targetBalanceMinor = parsed.ok
    ? account.isLiability
      ? -parsed.amountMinor
      : parsed.amountMinor
    : null;

  const plan = useMemo(() => {
    if (targetBalanceMinor == null) {
      return null;
    }
    try {
      return planAccountBalanceCorrection(
        account,
        transactions,
        monthKey,
        targetBalanceMinor,
        openingBalances,
      );
    } catch {
      return null;
    }
  }, [
    account,
    transactions,
    monthKey,
    targetBalanceMinor,
    openingBalances,
  ]);

  const handleSave = async () => {
    if (saving) {
      return;
    }
    if (!parsed.ok) {
      setError(AMOUNT_ERROR_MESSAGES[parsed.error]);
      return;
    }
    if (!plan || targetBalanceMinor == null) {
      setError('Enter a valid balance.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await onSubmit(targetBalanceMinor);
      onClose();
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not correct balance.',
      );
      setSaving(false);
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!saving) {
          onClose();
        }
      }}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            if (!saving) {
              onClose();
            }
          }}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Text style={styles.title}>Correct balance</Text>
            <Text style={styles.description}>
              Set the balance at the end of {formatMonthLabel(monthKey)}. This
              updates this month’s opening anchor; it does not change
              transactions or earlier months.
            </Text>

            <View style={styles.currentRow}>
              <Text style={styles.currentLabel}>Current balance</Text>
              <Text
                style={[
                  styles.currentValue,
                  initialPlan.currentBalanceMinor < 0 && styles.negativeValue,
                ]}>
                {formatMoneyMinor(
                  initialPlan.currentBalanceMinor,
                  account.currency,
                )}
              </Text>
            </View>

            <Text style={styles.inputLabel}>
              {account.isLiability
                ? `Amount owed (${account.currency})`
                : `Target balance (${account.currency})`}
            </Text>
            <TextInput
              autoFocus
              value={targetInput}
              onChangeText={(value) => {
                setTargetInput(value);
                if (error) {
                  setError(null);
                }
              }}
              placeholder="0.00"
              placeholderTextColor={colors.border}
              keyboardType="decimal-pad"
              maxLength={14}
              style={styles.input}
              accessibilityLabel={
                account.isLiability ? 'Amount owed' : 'Target balance'
              }
            />
            {account.isLiability ? (
              <Text style={styles.hint}>
                Enter the amount you owe; it is stored as a negative balance.
              </Text>
            ) : null}

            {plan && targetBalanceMinor != null ? (
              <View style={styles.preview}>
                <View style={styles.previewRow}>
                  <Text style={styles.previewLabel}>New balance</Text>
                  <Text
                    style={[
                      styles.previewValue,
                      targetBalanceMinor < 0 && styles.negativeValue,
                    ]}>
                    {formatMoneyMinor(targetBalanceMinor, account.currency)}
                  </Text>
                </View>
                <View style={styles.previewRow}>
                  <Text style={styles.previewLabel}>Change</Text>
                  <Text
                    style={[
                      styles.previewValue,
                      plan.adjustmentMinor > 0 && styles.positiveValue,
                      plan.adjustmentMinor < 0 && styles.negativeValue,
                    ]}>
                    {formatSignedMoneyMinor(
                      plan.adjustmentMinor,
                      account.currency,
                    )}
                  </Text>
                </View>
              </View>
            ) : null}

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel balance correction"
                disabled={saving}
                onPress={onClose}
                style={({ pressed }) => [
                  styles.cancelButton,
                  pressed && styles.buttonPressed,
                ]}>
                <Text style={styles.cancelLabel}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save balance correction"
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
                  {saving ? 'Saving…' : 'Save correction'}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  title: {
    fontSize: typography.heading,
    fontWeight: '800',
    color: colors.text,
  },
  description: {
    marginTop: spacing.xs,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
  currentRow: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  currentLabel: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  currentValue: {
    fontSize: typography.body,
    fontWeight: '800',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  negativeValue: {
    color: colors.danger,
  },
  positiveValue: {
    color: colors.success,
  },
  inputLabel: {
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  hint: {
    marginTop: spacing.xs,
    fontSize: typography.caption,
    color: colors.textMuted,
    lineHeight: 18,
  },
  preview: {
    marginTop: spacing.md,
    gap: spacing.xs,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  previewLabel: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  previewValue: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  errorText: {
    marginTop: spacing.md,
    color: colors.danger,
    fontSize: typography.caption,
  },
  actions: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  cancelButton: {
    flex: 1,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
  },
  cancelLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  saveButton: {
    flex: 1.4,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    alignItems: 'center',
    backgroundColor: colors.primary,
  },
  saveButtonPressed: {
    backgroundColor: '#4338CA',
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.white,
  },
  buttonPressed: {
    opacity: 0.75,
  },
});

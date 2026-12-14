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
  View,
} from 'react-native';

import { db } from '@/db/client';
import { categories } from '@/db/schema';
import { accountsQuery } from '@/features/accounts/repository';
import {
  dateKeyToDate,
  formatDayLabel,
  todayKey,
  toDateKey,
} from '@/lib/dates';
import {
  formatAmountInput,
  parseAmountToMinor,
  AMOUNT_ERROR_MESSAGES,
} from '@/lib/money';
import type { EntryType } from '@/features/transactions/types';
import { useCurrency } from '@/features/settings/useCurrency';
import { colors, radius, spacing, typography } from '@/ui/theme';

export type FormTransactionType = EntryType | 'transfer';

export interface TransactionFormValues {
  type: FormTransactionType;
  accountId: string;
  transferAccountId: string | null;
  amountMinor: number;
  categoryId: string | null;
  occurredOn: string;
  note: string;
}

interface TransactionFormProps {
  initialType?: FormTransactionType;
  initialAccountId?: string;
  initialTransferAccountId?: string | null;
  initialAmountMinor?: number;
  initialCategoryId?: string | null;
  initialOccurredOn?: string;
  initialNote?: string | null;
  submitLabel: string;
  autoFocusAmount?: boolean;
  /** Existing transfers cannot be converted into a different entry type. */
  lockType?: boolean;
  /** Existing income/expense entries cannot be converted into a transfer. */
  lockTransfer?: boolean;
  onSubmit: (values: TransactionFormValues) => Promise<void>;
  onDelete?: () => void;
}

const TYPE_OPTIONS: readonly {
  value: FormTransactionType;
  label: string;
  icon: 'arrow-down-circle-outline' | 'arrow-up-circle-outline' | 'swap-horizontal-outline';
}[] = [
  { value: 'expense', label: 'Expense', icon: 'arrow-down-circle-outline' },
  { value: 'income', label: 'Income', icon: 'arrow-up-circle-outline' },
  { value: 'transfer', label: 'Transfer', icon: 'swap-horizontal-outline' },
];

export function TransactionForm({
  initialType,
  initialAccountId,
  initialTransferAccountId,
  initialAmountMinor,
  initialCategoryId,
  initialOccurredOn,
  initialNote,
  submitLabel,
  autoFocusAmount = true,
  lockType = false,
  lockTransfer = false,
  onSubmit,
  onDelete,
}: TransactionFormProps) {
  const preferredCurrency = useCurrency();
  const { data: categoryData } = useLiveQuery(
    db
      .select()
      .from(categories)
      .where(isNull(categories.deletedAt))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
  );
  const { data: accountData } = useLiveQuery(
    accountsQuery({ includeArchived: true }),
  );

  const categoryRows = useMemo(() => categoryData ?? [], [categoryData]);
  // Archived accounts stay available only when they own the entry being
  // edited; otherwise archiving would silently move an old entry elsewhere.
  const accountRows = useMemo(
    () =>
      (accountData ?? []).filter(
        (account) =>
          !account.archived ||
          account.id === initialAccountId ||
          account.id === initialTransferAccountId,
      ),
    [accountData, initialAccountId, initialTransferAccountId],
  );

  const [type, setType] = useState<FormTransactionType>(
    initialType ?? 'expense',
  );
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    initialAccountId ?? null,
  );
  const [selectedTransferAccountId, setSelectedTransferAccountId] = useState<
    string | null
  >(initialTransferAccountId ?? null);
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

  // Selections are derived rather than synced in effects: until the user taps
  // a chip, the first account and the first valid destination are the choice.
  const sourceAccount =
    accountRows.find((account) => account.id === selectedAccountId) ??
    accountRows[0] ??
    null;
  const currency = sourceAccount?.currency ?? preferredCurrency;
  const destinationAccounts = accountRows.filter(
    (account) =>
      account.id !== sourceAccount?.id && account.currency === currency,
  );
  const destinationAccount =
    destinationAccounts.find(
      (account) => account.id === selectedTransferAccountId,
    ) ??
    destinationAccounts[0] ??
    null;

  const activeCategoryId =
    selectedCategoryId ??
    (type === 'expense' ? (categoryRows[0]?.id ?? null) : null);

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

    if (!sourceAccount) {
      setError('Choose an account first.');
      return;
    }

    const parsed = parseAmountToMinor(amount);
    if (!parsed.ok) {
      setError(AMOUNT_ERROR_MESSAGES[parsed.error]);
      return;
    }

    if (type === 'transfer') {
      if (!destinationAccount) {
        setError(
          destinationAccounts.length === 0
            ? `Add another ${currency} account to make a transfer.`
            : 'Choose the account receiving the money.',
        );
        return;
      }
      if (destinationAccount.id === sourceAccount.id) {
        setError('Choose two different accounts.');
        return;
      }
    }

    setError(null);
    setSaving(true);

    try {
      await onSubmit({
        type,
        accountId: sourceAccount.id,
        transferAccountId:
          type === 'transfer' ? (destinationAccount?.id ?? null) : null,
        amountMinor: parsed.amountMinor,
        categoryId: type === 'transfer' ? null : activeCategoryId,
        occurredOn,
        note,
      });
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not save entry',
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
        <View style={styles.typeRow}>
          {TYPE_OPTIONS.map((option) => {
            const selected = type === option.value;
            const disabled =
              lockType || (lockTransfer && option.value === 'transfer');
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                onPress={() => setType(option.value)}
                style={[
                  styles.typeOption,
                  selected && styles.typeOptionSelected,
                  disabled && !selected && styles.typeOptionDisabled,
                ]}>
                <Ionicons
                  name={option.icon}
                  size={18}
                  color={selected ? colors.primary : colors.textMuted}
                />
                <Text
                  style={[
                    styles.typeLabel,
                    selected && styles.typeLabelSelected,
                  ]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.amountLabel}>
          Amount ({currency})
        </Text>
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
          accessibilityLabel={`Amount in ${currency}`}
        />
        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <Text style={styles.sectionLabel}>
          {type === 'transfer' ? 'From account' : 'Account'}
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}>
          {accountRows.map((account) => {
            const selected = sourceAccount?.id === account.id;
            return (
              <Pressable
                key={account.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setSelectedAccountId(account.id)}
                style={[
                  styles.accountChip,
                  {
                    borderColor: selected ? account.color : colors.border,
                    backgroundColor: selected
                      ? `${account.color}14`
                      : colors.surface,
                  },
                ]}>
                <Text style={styles.chipEmoji}>{account.icon}</Text>
                <View>
                  <Text
                    style={[
                      styles.chipLabel,
                      selected && { color: account.color },
                    ]}>
                    {account.name}
                  </Text>
                  <Text style={styles.accountChipMeta}>
                    {account.currency}
                    {account.archived ? ' · archived' : ''}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        {type === 'transfer' ? (
          <>
            <Text style={styles.sectionLabel}>To account</Text>
            {destinationAccounts.length === 0 ? (
              <View style={styles.notice}>
                <Ionicons
                  name="information-circle-outline"
                  size={18}
                  color={colors.warning}
                />
                <Text style={styles.noticeText}>
                  Add another {currency} account before transferring. Currency
                  conversion is not supported yet.
                </Text>
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}>
                {destinationAccounts.map((account) => {
                  const selected =
                    destinationAccount?.id === account.id;
                  return (
                    <Pressable
                      key={account.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setSelectedTransferAccountId(account.id)}
                      style={[
                        styles.accountChip,
                        {
                          borderColor: selected
                            ? account.color
                            : colors.border,
                          backgroundColor: selected
                            ? `${account.color}14`
                            : colors.surface,
                        },
                      ]}>
                      <Text style={styles.chipEmoji}>{account.icon}</Text>
                      <View>
                        <Text
                          style={[
                            styles.chipLabel,
                            selected && { color: account.color },
                          ]}>
                          {account.name}
                        </Text>
                        <Text style={styles.accountChipMeta}>
                          {account.currency}
                          {account.archived ? ' · archived' : ''}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </>
        ) : (
          <>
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
                        borderColor: selected
                          ? category.color
                          : colors.border,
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
          </>
        )}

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
            maximumDate={new Date(2100, 0, 1)}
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
          placeholder={
            type === 'transfer'
              ? 'What is this transfer for? (optional)'
              : 'What was it for? (optional)'
          }
          placeholderTextColor={colors.textMuted}
          maxLength={200}
          style={styles.noteInput}
          returnKeyType="done"
        />

        {type === 'transfer' && sourceAccount ? (
          <Text style={styles.transferHint}>
            {sourceAccount.name} →{' '}
            {destinationAccount?.name ?? 'choose an account'}{' '}
            · {formatDayLabel(occurredOn)}
          </Text>
        ) : null}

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
            accessibilityLabel="Delete entry"
            disabled={saving}
            onPress={onDelete}
            style={({ pressed }) => [
              styles.deleteButton,
              pressed && styles.deleteButtonPressed,
            ]}>
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
            <Text style={styles.deleteLabel}>
              Delete {type === 'transfer' ? 'transfer' : 'entry'}
            </Text>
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
  typeRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: 3,
  },
  typeOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  typeOptionSelected: {
    backgroundColor: colors.surface,
  },
  typeOptionDisabled: {
    opacity: 0.4,
  },
  typeLabel: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  typeLabelSelected: {
    color: colors.primary,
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
  accountChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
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
  accountChipMeta: {
    fontSize: 10,
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  noticeText: {
    flex: 1,
    fontSize: typography.caption,
    color: colors.textMuted,
    lineHeight: 18,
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
  transferHint: {
    marginTop: spacing.md,
    fontSize: typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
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

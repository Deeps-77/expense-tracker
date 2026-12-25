import Ionicons from '@/ui/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useState } from 'react';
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

import type { Account } from '@/db/schema';
import {
  ACCOUNT_TYPES,
  accountOpeningBalancesQuery,
  accountTypeOption,
  softDeleteAccountOpeningBalanceForMonth,
  type AccountType,
} from '@/features/accounts/repository';
import { CURRENCY_OPTIONS } from '@/lib/constants';
import {
  currentMonthKey,
  formatMonthLabel,
  shiftMonthKey,
} from '@/lib/dates';
import {
  AMOUNT_ERROR_MESSAGES,
  formatAmountInput,
  parseAmountToMinor,
} from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

export interface AccountFormValues {
  name: string;
  type: AccountType;
  institution: string;
  currency: string;
  openingBalanceMinor: number;
  openingBalanceDate: string | null;
  openingMonth: string;
  creditLimitMinor: number | null;
}

interface AccountFormProps {
  initial?: Account | null;
  defaultCurrency: string;
  submitLabel: string;
  archived?: boolean;
  onSubmit: (values: AccountFormValues) => Promise<void>;
  onArchive?: () => void;
  onDelete?: () => void;
}

export function AccountForm({
  initial,
  defaultCurrency,
  submitLabel,
  archived = false,
  onSubmit,
  onArchive,
  onDelete,
}: AccountFormProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [type, setType] = useState<AccountType>(
    (initial?.type as AccountType | undefined) ?? 'bank',
  );
  const [institution, setInstitution] = useState(initial?.institution ?? '');
  const [currency, setCurrency] = useState(initial?.currency ?? defaultCurrency);
  const [openingMonth, setOpeningMonth] = useState<string>(
    () => initial?.openingBalanceDate?.slice(0, 7) ?? currentMonthKey(),
  );
  const { data: savedOpeningData } = useLiveQuery(
    accountOpeningBalancesQuery(initial?.id ?? '__none__'),
    [initial?.id],
  );
  const savedOpeningBalances = initial ? (savedOpeningData ?? []) : [];
  // The account's opening month is stored on the account itself. Legacy
  // versions also wrote an identical anchor row for it, which is not a
  // statement correction and should not be shown as one.
  const correctionBalances = savedOpeningBalances.filter(
    (row) =>
      !(
        initial?.openingBalanceDate &&
        row.month === initial.openingBalanceDate.slice(0, 7) &&
        row.amountMinor === initial.openingBalanceMinor
      ),
  );

  const [openingAmount, setOpeningAmount] = useState(() =>
    initial ? formatAmountInput(Math.abs(initial.openingBalanceMinor)) : '',
  );

  const switchOpeningMonth = (nextMonth: string) => {
    setOpeningMonth(nextMonth);
    if (error) setError(null);
  };
  const [creditLimit, setCreditLimit] = useState(() =>
    initial?.creditLimitMinor
      ? formatAmountInput(initial.creditLimitMinor)
      : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const typeOption = accountTypeOption(type);
  const isLiability = typeOption.liability;

  const handleSave = async () => {
    if (saving) return;

    if (!name.trim()) {
      setError('Give the account a name.');
      return;
    }

    let openingBalanceMinor = 0;
    if (openingAmount.trim()) {
      const parsed = parseAmountToMinor(openingAmount, { allowZero: true });
      if (!parsed.ok) {
        setError(AMOUNT_ERROR_MESSAGES[parsed.error]);
        return;
      }
      openingBalanceMinor = parsed.amountMinor;
    }
    if (isLiability) {
      openingBalanceMinor = -openingBalanceMinor;
    }

    let creditLimitMinor: number | null = null;
    if (type === 'credit_card' && creditLimit.trim()) {
      const parsed = parseAmountToMinor(creditLimit);
      if (!parsed.ok) {
        setError(`Credit limit: ${AMOUNT_ERROR_MESSAGES[parsed.error]}`);
        return;
      }
      creditLimitMinor = parsed.amountMinor;
    }

    setError(null);
    setSaving(true);

    try {
      await onSubmit({
        name: name.trim(),
        type,
        institution,
        currency,
        openingBalanceMinor,
        openingBalanceDate: `${openingMonth}-01`,
        openingMonth,
        creditLimitMinor,
      });
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not save account',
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
        <View
          style={[
            styles.hero,
            { backgroundColor: `${typeOption.color}14` },
          ]}>
          <View
            style={[styles.heroIcon, { backgroundColor: typeOption.color }]}>
            <Text style={styles.heroEmoji}>{typeOption.emoji}</Text>
          </View>
          <View style={styles.heroBody}>
            <Text style={styles.heroTitle}>
              {name.trim() || 'New account'}
            </Text>
            <Text style={styles.heroHint}>{typeOption.hint}</Text>
          </View>
        </View>

        <Text style={styles.sectionLabel}>Account type</Text>
        <View style={styles.typeGrid}>
          {ACCOUNT_TYPES.map((option) => {
            const selected = option.value === type;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setType(option.value)}
                style={[
                  styles.typeChip,
                  selected && {
                    borderColor: option.color,
                    backgroundColor: `${option.color}14`,
                  },
                ]}>
                <Text style={styles.typeEmoji}>{option.emoji}</Text>
                <Text
                  style={[
                    styles.typeLabel,
                    selected && { color: option.color },
                  ]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionLabel}>Name</Text>
        <TextInput
          value={name}
          onChangeText={(value) => {
            setName(value);
            if (error) setError(null);
          }}
          placeholder="e.g. HDFC Savings"
          placeholderTextColor={colors.textMuted}
          maxLength={60}
          style={styles.input}
          accessibilityLabel="Account name"
        />

        <Text style={styles.sectionLabel}>Bank or provider (optional)</Text>
        <TextInput
          value={institution}
          onChangeText={setInstitution}
          placeholder="e.g. HDFC Bank"
          placeholderTextColor={colors.textMuted}
          maxLength={60}
          style={styles.input}
          accessibilityLabel="Bank or provider"
        />

        <Text style={styles.sectionLabel}>Currency</Text>
        <View style={styles.currencyRow}>
          {CURRENCY_OPTIONS.map((option) => {
            const selected = option.code === currency;
            return (
              <Pressable
                key={option.code}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setCurrency(option.code)}
                style={[
                  styles.currencyChip,
                  selected && styles.currencyChipSelected,
                ]}>
                <Text
                  style={[
                    styles.currencyCode,
                    selected && styles.currencyCodeSelected,
                  ]}>
                  {option.code}
                </Text>
                <Text style={styles.currencyName}>{option.name}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionLabel}>
          {isLiability
            ? `Starting amount owed (${currency})`
            : `Opening balance (${currency})`}
        </Text>
        <Text style={styles.hint}>
          Enter this once when you first add entries to the account. Later
          months carry forward automatically.
        </Text>
        <TextInput
          value={openingAmount}
          onChangeText={(value) => {
            setOpeningAmount(value);
            if (error) setError(null);
          }}
          placeholder="0.00"
          placeholderTextColor={colors.border}
          keyboardType="decimal-pad"
          maxLength={14}
          style={[styles.amountInput, styles.openingAmountInput]}
          accessibilityLabel={
            isLiability ? 'Starting amount owed' : 'Opening balance'
          }
        />
        <Text style={styles.asOfLabel}>Balance as of</Text>
        <View style={styles.monthBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={() => switchOpeningMonth(shiftMonthKey(openingMonth, -1))}
            style={styles.monthArrow}>
            <Ionicons name="chevron-back" size={18} color={colors.text} />
          </Pressable>
          <Text style={styles.monthTitle}>{formatMonthLabel(openingMonth)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            onPress={() => switchOpeningMonth(shiftMonthKey(openingMonth, 1))}
            style={styles.monthArrow}>
            <Ionicons name="chevron-forward" size={18} color={colors.text} />
          </Pressable>
        </View>

        {correctionBalances.length > 0 ? (
          <View style={styles.savedOpeningList}>
            <Text style={styles.savedOpeningTitle}>Balance corrections</Text>
            <Text style={styles.hint}>
              Optional balance points from imported statements. Remove one to
              let the previous month’s balance carry forward instead.
            </Text>
            {correctionBalances.map((row) => (
              <View key={row.id} style={styles.savedOpeningRow}>
                <View style={styles.savedOpeningInfo}>
                  <Text style={styles.savedOpeningMonth}>
                    {formatMonthLabel(row.month)}
                  </Text>
                  <Text style={styles.savedOpeningAmount}>
                    {formatAmountInput(Math.abs(row.amountMinor))} {currency}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${formatMonthLabel(row.month)} balance correction`}
                  onPress={() => {
                    if (!initial) return;
                    void softDeleteAccountOpeningBalanceForMonth(
                      initial.id,
                      row.month,
                    );
                  }}
                  hitSlop={8}>
                  <Ionicons
                    name="trash-outline"
                    size={16}
                    color={colors.danger}
                  />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        {type === 'credit_card' ? (
          <>
            <Text style={styles.sectionLabel}>
              Credit limit ({currency}, optional)
            </Text>
            <TextInput
              value={creditLimit}
              onChangeText={setCreditLimit}
              placeholder="0.00"
              placeholderTextColor={colors.border}
              keyboardType="decimal-pad"
              maxLength={14}
              style={styles.amountInput}
              accessibilityLabel="Credit limit"
            />
          </>
        ) : null}

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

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

        {onArchive ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              archived ? 'Restore account' : 'Archive account'
            }
            disabled={saving}
            onPress={onArchive}
            style={({ pressed }) => [
              styles.archiveButton,
              pressed && styles.archiveButtonPressed,
            ]}>
            <Ionicons
              name={archived ? 'refresh-outline' : 'archive-outline'}
              size={18}
              color={colors.primary}
            />
            <Text style={styles.archiveLabel}>
              {archived ? 'Restore account' : 'Archive account'}
            </Text>
          </Pressable>
        ) : null}

        {onDelete ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete account"
            disabled={saving}
            onPress={onDelete}
            style={({ pressed }) => [
              styles.deleteButton,
              pressed && styles.deleteButtonPressed,
            ]}>
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
            <Text style={styles.deleteLabel}>Delete account</Text>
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
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  heroIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroEmoji: {
    fontSize: 24,
  },
  heroBody: {
    flex: 1,
    gap: 2,
  },
  heroTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
  },
  heroHint: {
    fontSize: typography.caption,
    color: colors.textMuted,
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
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  typeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  typeEmoji: {
    fontSize: 16,
  },
  typeLabel: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.text,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    fontSize: typography.body,
    color: colors.text,
  },
  openingAmountInput: {
    marginTop: spacing.sm,
  },
  asOfLabel: {
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  savedOpeningTitle: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  monthArrow: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  savedOpeningList: {
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  savedOpeningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  savedOpeningInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginRight: spacing.md,
  },
  savedOpeningMonth: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.text,
  },
  savedOpeningAmount: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  currencyRow: {
    gap: spacing.sm,
  },
  currencyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  currencyChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  currencyCode: {
    width: 42,
    fontSize: typography.caption,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  currencyCodeSelected: {
    color: colors.primary,
  },
  currencyName: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  amountInput: {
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
  archiveButton: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
  },
  archiveButtonPressed: {
    opacity: 0.7,
  },
  archiveLabel: {
    color: colors.primary,
    fontSize: typography.body,
    fontWeight: '600',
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

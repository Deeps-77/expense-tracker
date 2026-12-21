import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  computeBudgetProgress,
  type BudgetStatus,
} from '@/features/budgets/progress';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

interface BudgetSummaryCardProps {
  /** Null when the month has no budget yet. */
  budgetMinor: number | null;
  spentMinor: number;
  currency: string;
  /** True when other currencies exist in the month but are not counted. */
  otherCurrencies?: boolean;
  /** Label for the trailing call to action, e.g. "Edit" or "View". */
  actionLabel?: string;
  onPress: () => void;
}

const STATUS_COLOR: Record<BudgetStatus, string> = {
  safe: colors.primary,
  warning: colors.warning,
  over: colors.danger,
};

export function BudgetSummaryCard({
  budgetMinor,
  spentMinor,
  currency,
  otherCurrencies = false,
  actionLabel = 'Edit',
  onPress,
}: BudgetSummaryCardProps) {
  if (budgetMinor === null) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Set a monthly budget"
        onPress={onPress}
        style={({ pressed }) => [
          styles.card,
          styles.prompt,
          pressed && styles.pressed,
        ]}>
        <View style={styles.promptIcon}>
          <Ionicons name="flag-outline" size={18} color={colors.primary} />
        </View>
        <View style={styles.promptBody}>
          <Text style={styles.promptTitle}>Set a monthly budget</Text>
          <Text style={styles.promptHint}>
            Track how much is left before you overspend.
          </Text>
        </View>
        <Ionicons
          name="chevron-forward"
          size={18}
          color={colors.textMuted}
        />
      </Pressable>
    );
  }

  const progress = computeBudgetProgress(spentMinor, budgetMinor);
  const color = STATUS_COLOR[progress.status];
  const percentUsed = Math.round(progress.ratio * 100);
  const overBudget = progress.remainingMinor < 0;
  const footerAmount = overBudget
    ? `${formatMoneyMinor(-progress.remainingMinor, currency)} over`
    : `${formatMoneyMinor(progress.remainingMinor, currency)} left`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Monthly budget. ${formatMoneyMinor(
        progress.spentMinor,
        currency,
      )} spent of ${formatMoneyMinor(
        progress.budgetMinor,
        currency,
      )}. ${percentUsed}% used, ${footerAmount}. Tap to ${actionLabel.toLowerCase()}.`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.header}>
        <Text style={styles.title}>Monthly budget</Text>
        <View style={styles.editRow}>
          <Text style={styles.editText}>{actionLabel}</Text>
          <Ionicons
            name="chevron-forward"
            size={16}
            color={colors.textMuted}
          />
        </View>
      </View>

      <View style={styles.amountRow}>
        <Text style={styles.spent}>
          {formatMoneyMinor(progress.spentMinor, currency)}
        </Text>
        <Text style={styles.budget}>
          of {formatMoneyMinor(progress.budgetMinor, currency)}
        </Text>
      </View>

      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            {
              width: `${progress.barRatio * 100}%`,
              backgroundColor: color,
            },
          ]}
        />
      </View>

      <View style={styles.footer}>
        <Text style={[styles.percent, { color }]}>{percentUsed}% used</Text>
        <Text style={[styles.remaining, overBudget && { color }]}>
          {footerAmount}
        </Text>
      </View>

      {otherCurrencies ? (
        <Text style={styles.note}>
          Only {currency} expenses count toward this budget.
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  pressed: {
    opacity: 0.75,
  },
  prompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  promptIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptBody: {
    flex: 1,
    gap: 2,
  },
  promptTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  promptHint: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  editText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  amountRow: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs,
  },
  spent: {
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  budget: {
    fontSize: typography.caption,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  track: {
    marginTop: spacing.md,
    height: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  footer: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  percent: {
    fontSize: typography.caption,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  remaining: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  note: {
    marginTop: spacing.sm,
    fontSize: 11,
    color: colors.textMuted,
  },
});

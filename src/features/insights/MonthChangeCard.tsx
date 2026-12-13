import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import type { MonthComparison } from '@/features/insights/aggregate';
import { formatMonthLabel } from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

interface MonthChangeCardProps {
  comparison: MonthComparison;
  currency: string;
  previousMonthKey: string;
}

const DIRECTION = {
  up: {
    icon: 'trending-up',
    color: colors.danger,
    tint: `${colors.danger}1A`,
  },
  down: {
    icon: 'trending-down',
    color: colors.success,
    tint: `${colors.success}1A`,
  },
  flat: {
    icon: 'remove',
    color: colors.textMuted,
    tint: `${colors.textMuted}1A`,
  },
} as const;

/**
 * Month-over-month summary. Spending more is tinted with the danger color and
 * spending less with success, so the badge reads as "bad/good" at a glance.
 */
export function MonthChangeCard({
  comparison,
  currency,
  previousMonthKey,
}: MonthChangeCardProps) {
  const { currentMinor, previousMinor, changeRatio, direction } = comparison;
  const style = DIRECTION[direction];

  const badgeText =
    changeRatio === null
      ? 'New'
      : `${changeRatio > 0 ? '+' : ''}${Math.round(changeRatio * 100)}%`;

  const baselineLabel =
    previousMinor > 0
      ? `vs ${formatMoneyMinor(previousMinor, currency)} in ${formatMonthLabel(
          previousMonthKey,
        )}`
      : `No spending in ${formatMonthLabel(previousMonthKey)} to compare`;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Month over month</Text>
        <View style={[styles.badge, { backgroundColor: style.tint }]}>
          <Ionicons name={style.icon} size={14} color={style.color} />
          <Text style={[styles.badgeText, { color: style.color }]}>
            {badgeText}
          </Text>
        </View>
      </View>

      <Text style={styles.amount}>
        {formatMoneyMinor(currentMinor, currency)}
      </Text>
      <Text style={styles.baseline}>{baselineLabel}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  title: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
  },
  badgeText: {
    fontSize: typography.caption,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  amount: {
    marginTop: spacing.sm,
    fontSize: 26,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  baseline: {
    marginTop: 2,
    fontSize: typography.caption,
    color: colors.textMuted,
  },
});

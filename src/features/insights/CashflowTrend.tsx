import { StyleSheet, Text, View } from 'react-native';

import { formatMonthLabel } from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

export interface CashflowMonthPoint {
  monthKey: string;
  incomeMinor: number;
  expenseMinor: number;
}

interface CashflowTrendProps {
  points: readonly CashflowMonthPoint[];
  currency: string;
}

/**
 * Six-month income-vs-expense strip. Each month gets a pair of proportional
 * bars (green income, red expense) plus the net saved figure, so the trend
 * reads at a glance without mixing currencies.
 */
export function CashflowTrend({ points, currency }: CashflowTrendProps) {
  const maxMinor = Math.max(
    1,
    ...points.flatMap((point) => [point.incomeMinor, point.expenseMinor]),
  );

  const accessibilityLabel = points
    .map((point) => {
      const saved = point.incomeMinor - point.expenseMinor;
      return `${formatMonthLabel(point.monthKey)}: income ${formatMoneyMinor(
        point.incomeMinor,
        currency,
      )}, expenses ${formatMoneyMinor(
        point.expenseMinor,
        currency,
      )}, saved ${formatMoneyMinor(saved, currency)}`;
    })
    .join('. ');

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Cashflow trend. ${accessibilityLabel}`}
      style={styles.container}>
      {points.map((point) => {
        const savedMinor = point.incomeMinor - point.expenseMinor;
        return (
          <View key={point.monthKey} style={styles.monthBlock}>
            <View style={styles.monthHeader}>
              <Text style={styles.monthLabel}>
                {formatMonthLabel(point.monthKey)}
              </Text>
              <Text
                style={[
                  styles.savedLabel,
                  savedMinor < 0 && styles.savedNegative,
                ]}>
                {savedMinor >= 0 ? '+' : ''}
                {formatMoneyMinor(savedMinor, currency)}
              </Text>
            </View>
            <View style={styles.barRow}>
              <Text style={styles.barKind}>In</Text>
              <View style={styles.track}>
                <View
                  style={[
                    styles.fill,
                    styles.incomeFill,
                    {
                      width: `${Math.round(
                        (point.incomeMinor / maxMinor) * 100,
                      )}%`,
                    },
                  ]}
                />
              </View>
              <Text style={styles.barAmount}>
                {formatMoneyMinor(point.incomeMinor, currency)}
              </Text>
            </View>
            <View style={styles.barRow}>
              <Text style={styles.barKind}>Out</Text>
              <View style={styles.track}>
                <View
                  style={[
                    styles.fill,
                    styles.expenseFill,
                    {
                      width: `${Math.round(
                        (point.expenseMinor / maxMinor) * 100,
                      )}%`,
                    },
                  ]}
                />
              </View>
              <Text style={styles.barAmount}>
                {formatMoneyMinor(point.expenseMinor, currency)}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
    marginTop: spacing.md,
  },
  monthBlock: {
    gap: 4,
  },
  monthHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  monthLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
  },
  savedLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.success,
    fontVariant: ['tabular-nums'],
  },
  savedNegative: {
    color: colors.danger,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  barKind: {
    width: 24,
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  track: {
    flex: 1,
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  incomeFill: {
    backgroundColor: colors.success,
  },
  expenseFill: {
    backgroundColor: colors.danger,
  },
  barAmount: {
    width: 92,
    textAlign: 'right',
    fontSize: 11,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
});

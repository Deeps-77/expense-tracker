import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';

import { formatMonthLabel } from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, spacing, typography } from '@/ui/theme';

export interface NetWorthSparklinePoint {
  monthKey: string;
  netMinor: number;
}

interface NetWorthSparklineProps {
  points: readonly NetWorthSparklinePoint[];
  currency: string;
  /** Accessibility label prefix; defaults to "Net worth". */
  title?: string;
  emptyText?: string;
}

const WIDTH = 320;
const HEIGHT = 96;
const PADDING = 10;

/**
 * A small line chart of month-end net worth for one currency. Values are
 * scaled to the visible range with padding; a single point renders as a dot.
 */
export function NetWorthSparkline({
  points,
  currency,
  title = 'Net worth',
  emptyText = 'No account history yet.',
}: NetWorthSparklineProps) {
  if (points.length === 0) {
    return <Text style={styles.emptyText}>{emptyText}</Text>;
  }

  const values = points.map((point) => point.netMinor);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  const span = range === 0 ? Math.max(Math.abs(max), 1) : range;

  const xFor = (index: number) =>
    points.length === 1
      ? WIDTH / 2
      : PADDING +
        (index * (WIDTH - PADDING * 2)) / (points.length - 1);
  const yFor = (value: number) => {
    const ratio = (value - min) / span;
    return HEIGHT - PADDING - ratio * (HEIGHT - PADDING * 2);
  };

  const linePoints = points
    .map((point, index) => `${xFor(index)},${yFor(point.netMinor)}`)
    .join(' ');
  const first = points[0];
  const last = points[points.length - 1];
  const changeMinor = last.netMinor - first.netMinor;

  const accessibilityLabel = `${title}. Now ${formatMoneyMinor(
    last.netMinor,
    currency,
  )}. ${changeMinor >= 0 ? 'Up' : 'Down'} ${formatMoneyMinor(
    Math.abs(changeMinor),
    currency,
  )} since ${formatMonthLabel(first.monthKey)}.`;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={styles.container}>
      <Svg width={WIDTH} height={HEIGHT}>
        {points.length > 1 ? (
          <Polyline
            points={linePoints}
            fill="none"
            stroke={colors.primary}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ) : null}
        {points.map((point, index) => (
          <Circle
            key={point.monthKey}
            cx={xFor(index)}
            cy={yFor(point.netMinor)}
            r={index === points.length - 1 ? 4 : 3}
            fill={
              index === points.length - 1 ? colors.primary : colors.surface
            }
            stroke={colors.primary}
            strokeWidth={2}
          />
        ))}
      </Svg>
      <View style={styles.footer}>
        <View style={styles.footerItem}>
          <Text style={styles.footerLabel}>
            {formatMonthLabel(first.monthKey)}
          </Text>
          <Text style={styles.footerValue}>
            {formatMoneyMinor(first.netMinor, currency)}
          </Text>
        </View>
        <Text
          style={[
            styles.changeLabel,
            changeMinor < 0 && styles.changeNegative,
          ]}>
          {changeMinor >= 0 ? '+' : ''}
          {formatMoneyMinor(changeMinor, currency)}
        </Text>
        <View style={[styles.footerItem, styles.footerItemRight]}>
          <Text style={styles.footerLabel}>
            {formatMonthLabel(last.monthKey)}
          </Text>
          <Text style={styles.footerValue}>
            {formatMoneyMinor(last.netMinor, currency)}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: spacing.md,
    alignItems: 'center',
  },
  emptyText: {
    marginTop: spacing.md,
    fontSize: typography.body,
    color: colors.textMuted,
  },
  footer: {
    marginTop: spacing.sm,
    width: WIDTH,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  footerItem: {
    gap: 1,
  },
  footerItemRight: {
    alignItems: 'flex-end',
  },
  footerLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  footerValue: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  changeLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.success,
    fontVariant: ['tabular-nums'],
  },
  changeNegative: {
    color: colors.danger,
  },
});

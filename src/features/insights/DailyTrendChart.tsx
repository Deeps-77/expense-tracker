import { useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  highestSpendDay,
  type DailySpendPoint,
} from '@/features/insights/aggregate';
import { formatDayLabel } from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, spacing, typography } from '@/ui/theme';

const CHART_HEIGHT = 128;
const MIN_BAR_HEIGHT = 3;

interface DailyTrendChartProps {
  points: readonly DailySpendPoint[];
  currency: string;
}

/**
 * One bar per calendar day. The highest-spend day is selected by default;
 * tapping another bar updates the readout above the chart.
 */
export function DailyTrendChart({ points, currency }: DailyTrendChartProps) {
  const highest = useMemo(() => highestSpendDay(points), [points]);
  const [selectedDay, setSelectedDay] = useState<number | null>(
    () => highest?.day ?? null,
  );

  const maxAmount = useMemo(
    () => Math.max(1, ...points.map((point) => point.amountMinor)),
    [points],
  );

  const selectedPoint =
    points.find((point) => point.day === selectedDay) ?? highest ?? points[0];

  const axisDays = useMemo(() => {
    if (points.length === 0) {
      return [];
    }

    return Array.from(
      new Set([1, 8, 15, 22, points.length].filter((day) => day <= points.length)),
    );
  }, [points.length]);

  if (!selectedPoint) {
    return null;
  }

  return (
    <View>
      <View style={styles.readout}>
        <View>
          <Text style={styles.readoutLabel}>Selected day</Text>
          <Text style={styles.readoutDay}>
            {formatDayLabel(selectedPoint.dateKey)}
          </Text>
        </View>
        <Text style={styles.readoutAmount}>
          {formatMoneyMinor(selectedPoint.amountMinor, currency)}
        </Text>
      </View>

      <View style={styles.bars}>
        {points.map((point) => {
          const selected = point.day === selectedPoint.day;
          const height =
            point.amountMinor === 0
              ? MIN_BAR_HEIGHT
              : Math.max(
                  MIN_BAR_HEIGHT + 2,
                  Math.round(
                    (point.amountMinor / maxAmount) * (CHART_HEIGHT - 6),
                  ),
                );

          const barColor =
            point.amountMinor === 0
              ? colors.surfaceMuted
              : selected
                ? colors.primary
                : colors.primaryMuted;

          return (
            <Pressable
              key={point.dateKey}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${formatDayLabel(
                point.dateKey,
              )}: ${formatMoneyMinor(point.amountMinor, currency)}`}
              onPress={() => setSelectedDay(point.day)}
              style={styles.barColumn}>
              <View
                style={[styles.bar, { height, backgroundColor: barColor }]}
              />
            </Pressable>
          );
        })}
      </View>

      <View style={styles.axis}>
        {axisDays.map((day) => (
          <Text key={day} style={styles.axisLabel}>
            {day}
          </Text>
        ))}
      </View>

      <Text style={styles.hint}>Tap a bar to inspect that day.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  readout: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  readoutLabel: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  readoutDay: {
    marginTop: 2,
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  readoutAmount: {
    fontSize: typography.heading,
    fontWeight: '800',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    height: CHART_HEIGHT,
  },
  barColumn: {
    flex: 1,
    height: CHART_HEIGHT,
    justifyContent: 'flex-end',
  },
  bar: {
    width: '100%',
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  axis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  axisLabel: {
    fontSize: 10,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  hint: {
    marginTop: spacing.md,
    fontSize: typography.caption,
    color: colors.textMuted,
  },
});

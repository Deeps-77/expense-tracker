import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { type CategoryBreakdownItem } from '@/features/insights/aggregate';
import { formatMoneyMinor } from '@/lib/money';
import { colors, typography } from '@/ui/theme';

const STROKE_WIDTH = 26;
const SEGMENT_GAP = 3;

interface CategoryDonutProps {
  slices: readonly CategoryBreakdownItem[];
  totalMinor: number;
  currency: string;
  size?: number;
}

/**
 * Donut built from stroked SVG circles. Each category gets a dash segment of
 * the circumference proportional to its share; the small gap keeps adjacent
 * categories visually distinct.
 */
export function CategoryDonut({
  slices,
  totalMinor,
  currency,
  size = 208,
}: CategoryDonutProps) {
  const center = size / 2;
  const radius = (size - STROKE_WIDTH) / 2;
  const circumference = 2 * Math.PI * radius;

  const segments = slices.map((slice, index) => {
    const arcLength = slice.share * circumference;
    const precedingArc = slices
      .slice(0, index)
      .reduce(
        (sum, previous) => sum + previous.share * circumference,
        0,
      );

    return {
      ...slice,
      dashLength: Math.max(arcLength - SEGMENT_GAP, 1),
      dashOffset: -precedingArc,
    };
  });

  const top = slices[0];
  const accessibilityLabel = top
    ? `Donut chart. ${formatMoneyMinor(totalMinor, currency)} total. Top category ${top.name} at ${Math.round(top.share * 100)} percent.`
    : `Donut chart. No spending yet.`;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={colors.surfaceMuted}
          strokeWidth={STROKE_WIDTH}
          fill="none"
        />
        {segments.map((segment) => (
          <Circle
            key={segment.categoryId}
            cx={center}
            cy={center}
            r={radius}
            stroke={segment.color}
            strokeWidth={STROKE_WIDTH}
            fill="none"
            strokeDasharray={[
              segment.dashLength,
              circumference - segment.dashLength,
            ]}
            strokeDashoffset={segment.dashOffset}
            transform={`rotate(-90 ${center} ${center})`}
          />
        ))}
      </Svg>

      <View style={styles.center} pointerEvents="none">
        <Text style={styles.centerLabel}>Spent</Text>
        <Text
          style={styles.centerAmount}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}>
          {formatMoneyMinor(totalMinor, currency)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 44,
  },
  centerLabel: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  centerAmount: {
    marginTop: 2,
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
});

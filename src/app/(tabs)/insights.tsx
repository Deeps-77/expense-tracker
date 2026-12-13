import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, radius, spacing, typography } from '@/ui/theme';

const UPCOMING = [
  { icon: 'pie-chart-outline', label: 'Spending by category' },
  { icon: 'trending-up-outline', label: 'Daily spending trend' },
  { icon: 'swap-horizontal-outline', label: 'Month-over-month change' },
] as const;

export default function InsightsScreen() {
  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.content}>
        <Text style={styles.title}>Insights</Text>
        <Text style={styles.subtitle}>
          Charts land in milestone 4. The queries feeding them are already in
          the database layer.
        </Text>

        <View style={styles.card}>
          {UPCOMING.map((item, index) => (
            <View
              key={item.label}
              style={[
                styles.row,
                index < UPCOMING.length - 1 && styles.rowDivider,
              ]}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name={item.icon}
                  size={20}
                  color={colors.primary}
                />
              </View>
              <Text style={styles.rowLabel}>{item.label}</Text>
              <Text style={styles.soon}>soon</Text>
            </View>
          ))}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
    padding: spacing.lg,
  },
  title: {
    marginTop: spacing.md,
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: spacing.sm,
    marginBottom: spacing.xl,
    fontSize: typography.body,
    lineHeight: 22,
    color: colors.textMuted,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.lg,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: {
    flex: 1,
    fontSize: typography.body,
    color: colors.text,
    fontWeight: '500',
  },
  soon: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
});

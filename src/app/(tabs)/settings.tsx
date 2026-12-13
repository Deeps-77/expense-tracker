import Constants from 'expo-constants';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DEFAULT_CURRENCY } from '@/lib/constants';
import { colors, radius, spacing, typography } from '@/ui/theme';

const INFO_ROWS = [
  { label: 'Currency', value: DEFAULT_CURRENCY },
  { label: 'Storage', value: 'On device · SQLite' },
  { label: 'Sync', value: 'Not enabled' },
  { label: 'Version', value: Constants.expoConfig?.version ?? '1.0.0' },
] as const;

export default function SettingsScreen() {
  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.content}>
        <Text style={styles.title}>Settings</Text>

        <View style={styles.card}>
          {INFO_ROWS.map((row, index) => (
            <View
              key={row.label}
              style={[
                styles.row,
                index < INFO_ROWS.length - 1 && styles.rowDivider,
              ]}>
              <Text style={styles.label}>{row.label}</Text>
              <Text style={styles.value}>{row.value}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.footnote}>
          Data stays on this device. The schema already uses client-generated
          UUIDs and soft deletes, so cloud sync can be added later without a
          migration.
        </Text>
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
    marginBottom: spacing.xl,
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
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
    justifyContent: 'space-between',
    paddingVertical: spacing.lg,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  label: {
    fontSize: typography.body,
    color: colors.text,
  },
  value: {
    fontSize: typography.body,
    color: colors.textMuted,
    fontWeight: '500',
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});

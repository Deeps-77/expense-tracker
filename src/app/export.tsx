import Ionicons from '@expo/vector-icons/Ionicons';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { transactionsToCsv } from '@/features/export/csv';
import { listTransactionsForExport } from '@/features/export/repository';
import {
  currentMonthKey,
  formatMonthLabel,
  todayKey,
} from '@/lib/dates';
import { colors, radius, spacing, typography } from '@/ui/theme';

type ExportScope = 'all' | 'month';

const SCOPES = [
  {
    value: 'all' as const,
    title: 'All time',
    description: 'Every transaction, oldest first',
  },
  {
    value: 'month' as const,
    title: 'This month',
    description: 'Only the current calendar month',
  },
];

export default function ExportScreen() {
  const [scope, setScope] = useState<ExportScope>('all');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const monthKey = currentMonthKey();

  const handleExport = async () => {
    if (exporting) {
      return;
    }

    if (Platform.OS === 'web') {
      setError('CSV export is available in the Android and iOS app.');
      return;
    }

    setError(null);
    setExporting(true);

    try {
      const rows = await listTransactionsForExport(
        scope === 'month' ? monthKey : null,
      );

      if (rows.length === 0) {
        Alert.alert(
          'Nothing to export',
          'There are no transactions in this range yet.',
        );
        return;
      }

      const csv = transactionsToCsv(rows);
      const filename = `expense-tracker-${
        scope === 'month' ? monthKey : 'all'
      }-${todayKey()}.csv`;
      const file = new File(Paths.cache, filename);

      file.create({ overwrite: true });
      // Excel on Windows needs the BOM to read UTF-8 notes correctly.
      await file.write(`\uFEFF${csv}`);

      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert(
          'Sharing is not available',
          'This device cannot open a share sheet.',
        );
        return;
      }

      await Sharing.shareAsync(file.uri, {
        mimeType: 'text/csv',
        dialogTitle: 'Export transactions',
        UTI: 'public.comma-separated-values-text',
      });
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not export data',
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      <Text style={styles.eyebrow}>Export</Text>
      <Text style={styles.title}>CSV spreadsheet</Text>
      <Text style={styles.subtitle}>
        Create a CSV of your transactions and share it with Excel, Google
        Sheets, or any app that accepts files.
      </Text>

      <Text style={styles.sectionLabel}>What to include</Text>
      <View style={styles.card}>
        {SCOPES.map((option, index) => {
          const selected = scope === option.value;

          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setScope(option.value)}
              style={({ pressed }) => [
                styles.optionRow,
                index < SCOPES.length - 1 && styles.rowDivider,
                pressed && styles.rowPressed,
              ]}>
              <View
                style={[
                  styles.radio,
                  selected && styles.radioSelected,
                ]}>
                {selected ? <View style={styles.radioDot} /> : null}
              </View>
              <View style={styles.optionText}>
                <Text style={styles.optionTitle}>{option.title}</Text>
                <Text style={styles.optionDescription}>
                  {option.value === 'month'
                    ? `${formatMonthLabel(monthKey)} only`
                    : option.description}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.infoCard}>
        <Ionicons
          name="document-text-outline"
          size={18}
          color={colors.primary}
        />
        <Text style={styles.infoText}>
          Columns: date, type, category, amount, currency, and note. Amounts
          are decimal values with two places.
        </Text>
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Create and share CSV"
        disabled={exporting}
        onPress={() => {
          void handleExport();
        }}
        style={({ pressed }) => [
          styles.exportButton,
          pressed && styles.exportButtonPressed,
          exporting && styles.exportButtonDisabled,
        ]}>
        <Ionicons name="share-outline" size={19} color={colors.white} />
        <Text style={styles.exportLabel}>
          {exporting ? 'Preparing file…' : 'Create and share CSV'}
        </Text>
      </Pressable>

      <Text style={styles.footnote}>
        The file is written to the app cache and passed to the share sheet on
        your device. Nothing is uploaded anywhere.
      </Text>
    </ScrollView>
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
  eyebrow: {
    marginTop: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  title: {
    marginTop: 2,
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: spacing.xs,
    fontSize: typography.body,
    color: colors.textMuted,
    lineHeight: 22,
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
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowPressed: {
    opacity: 0.6,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: {
    borderColor: colors.primary,
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  optionText: {
    flex: 1,
    gap: 2,
  },
  optionTitle: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  optionDescription: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  infoCard: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  infoText: {
    flex: 1,
    fontSize: typography.caption,
    color: colors.text,
    lineHeight: 19,
  },
  errorText: {
    marginTop: spacing.lg,
    color: colors.danger,
    fontSize: typography.caption,
    lineHeight: 18,
  },
  exportButton: {
    marginTop: spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
  },
  exportButtonPressed: {
    backgroundColor: '#4338CA',
  },
  exportButtonDisabled: {
    opacity: 0.6,
  },
  exportLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});

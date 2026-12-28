import Ionicons from '@/ui/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router } from 'expo-router';
import { useMemo } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { parseAppliedBalanceCorrections } from '@/features/statements/balanceCorrections';
import {
  statementImportsQuery,
  undoStatementImport,
  type StatementImportListItem,
} from '@/features/statements/repository';
import { formatMonthLabel } from '@/lib/dates';
import { colors, radius, spacing, typography } from '@/ui/theme';

const FORMAT_LABELS: Record<StatementImportListItem['format'], string> = {
  pdf: 'PDF',
  excel: 'Excel',
  csv: 'CSV',
};

function formatImportedAt(epochMs: number): string {
  return new Date(epochMs).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function ImportRow({ item }: { item: StatementImportListItem }) {
  const balanceCorrections = parseAppliedBalanceCorrections(item.diagnostics);
  const balanceNote =
    balanceCorrections.length > 0
      ? ` Balance corrections for ${balanceCorrections
          .map((correction) => formatMonthLabel(correction.month))
          .join(', ')} will also be reverted.`
      : '';
  const confirmUndo = () => {
    Alert.alert(
      'Undo this import?',
      `The ${item.importedCount} ${
        item.importedCount === 1 ? 'entry' : 'entries'
      } added from “${item.fileName}” will be deleted, including any edits made after the import.${balanceNote} This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Undo import',
          style: 'destructive',
          onPress: () => {
            void undoStatementImport(item.id)
              .then((removed) => {
                Alert.alert(
                  'Import undone',
                  `${removed} ${
                    removed === 1 ? 'entry was' : 'entries were'
                  } removed from ${item.accountName ?? 'the account'}.`,
                );
              })
              .catch((reason: unknown) => {
                Alert.alert(
                  'Could not undo import',
                  reason instanceof Error
                    ? reason.message
                    : 'Please try again.',
                );
              });
          },
        },
      ],
    );
  };

  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <View
          style={[
            styles.accountIcon,
            {
              backgroundColor: `${item.accountColor ?? colors.primary}1A`,
            },
          ]}>
          <Text style={styles.accountEmoji}>{item.accountIcon ?? '🏦'}</Text>
        </View>
        <View style={styles.cardBody}>
          <Text style={styles.fileName} numberOfLines={2}>
            {item.fileName}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {item.accountName ?? 'Deleted account'} ·{' '}
            {formatImportedAt(item.createdAt)}
          </Text>
        </View>
        <View style={styles.formatBadge}>
          <Text style={styles.formatBadgeText}>
            {FORMAT_LABELS[item.format]}
          </Text>
        </View>
      </View>

      <View style={styles.statsRow}>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{item.importedCount}</Text>
          <Text style={styles.statLabel}>imported</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{item.skippedCount}</Text>
          <Text style={styles.statLabel}>skipped</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{item.rowCount}</Text>
          <Text style={styles.statLabel}>rows read</Text>
        </View>
        {item.pageCount != null ? (
          <View style={styles.stat}>
            <Text style={styles.statValue}>{item.pageCount}</Text>
            <Text style={styles.statLabel}>
              {item.pageCount === 1 ? 'page' : 'pages'}
            </Text>
          </View>
        ) : null}
      </View>

      {balanceCorrections.length > 0 ? (
        <Text style={styles.balanceNote}>
          {`Balances updated: ${balanceCorrections
            .map((correction) => formatMonthLabel(correction.month))
            .join(', ')}`}
        </Text>
      ) : null}

      {item.importedCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Undo import of ${item.fileName}`}
          onPress={confirmUndo}
          style={({ pressed }) => [
            styles.undoButton,
            pressed && styles.undoButtonPressed,
          ]}>
          <Ionicons name="arrow-undo-outline" size={16} color={colors.danger} />
          <Text style={styles.undoLabel}>Undo import</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function StatementHistoryScreen() {
  const { data, error } = useLiveQuery(statementImportsQuery());
  const imports = useMemo(() => data ?? [], [data]);

  return (
    <FlatList
      style={styles.flex}
      contentContainerStyle={styles.content}
      data={imports}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <ImportRow item={item} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text style={styles.heading}>Statement imports</Text>
          <Text style={styles.subheading}>
            Every file imported into an account. Undo removes the entries that
            file created.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/import-statement')}
            style={({ pressed }) => [
              styles.importButton,
              pressed && styles.importButtonPressed,
            ]}>
            <Ionicons
              name="cloud-upload-outline"
              size={18}
              color={colors.primary}
            />
            <Text style={styles.importLabel}>Import a statement</Text>
          </Pressable>
          {error ? (
            <Text style={styles.errorText}>{error.message}</Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        data === undefined ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyEmoji}>📄</Text>
            <Text style={styles.emptyTitle}>No imports yet</Text>
            <Text style={styles.emptyBody}>
              Import a PDF, Excel, or CSV statement from an account and it will
              appear here with an undo option.
            </Text>
          </View>
        )
      }
    />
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
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  heading: {
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },
  subheading: {
    fontSize: typography.body,
    color: colors.textMuted,
    lineHeight: 22,
  },
  importButton: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    paddingVertical: spacing.md,
  },
  importButtonPressed: {
    opacity: 0.7,
  },
  importLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.primary,
  },
  errorText: {
    marginTop: spacing.sm,
    color: colors.danger,
    fontSize: typography.caption,
  },
  loading: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
  },
  card: {
    marginTop: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  accountIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountEmoji: {
    fontSize: 20,
  },
  cardBody: {
    flex: 1,
    gap: 2,
  },
  fileName: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  meta: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  formatBadge: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.pill,
    paddingVertical: 3,
    paddingHorizontal: spacing.sm,
  },
  formatBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  statsRow: {
    marginTop: spacing.md,
    flexDirection: 'row',
    gap: spacing.lg,
  },
  stat: {
    gap: 1,
  },
  statValue: {
    fontSize: typography.body,
    fontWeight: '800',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 10,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  balanceNote: {
    marginTop: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.primary,
  },
  undoButton: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    backgroundColor: '#FEF2F2',
  },
  undoButtonPressed: {
    opacity: 0.7,
  },
  undoLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.danger,
  },
  empty: {
    marginTop: spacing.lg,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.xl,
  },
  emptyEmoji: {
    fontSize: 40,
    marginBottom: spacing.sm,
  },
  emptyTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  emptyBody: {
    marginTop: spacing.xs,
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
});

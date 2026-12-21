import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  assignExclusiveRole,
  mappingHasAmount,
  mappingHasDate,
  type PdfColumnCluster,
  type PdfColumnMapping,
  type PdfColumnRole,
} from '@/features/statements/parsers/pdfColumns';
import type { RawStatementRow } from '@/features/statements/types';
import { colors, radius, spacing, typography } from '@/ui/theme';

const ROLE_META: Record<
  PdfColumnRole,
  { label: string; description: string; color: string; tint: string }
> = {
  date: {
    label: 'Date',
    description: 'Transaction date used for each row',
    color: '#2563EB',
    tint: '#DBEAFE',
  },
  valueDate: {
    label: 'Value date',
    description: 'Bank value date — used only if no Date column',
    color: '#3B82F6',
    tint: '#EFF6FF',
  },
  description: {
    label: 'Description',
    description: 'Narration, merchant, or particulars',
    color: '#7C3AED',
    tint: '#EDE9FE',
  },
  debit: {
    label: 'Debit',
    description: 'Money out (withdrawals)',
    color: '#DC2626',
    tint: '#FEE2E2',
  },
  credit: {
    label: 'Credit',
    description: 'Money in (deposits)',
    color: '#059669',
    tint: '#D1FAE5',
  },
  amount: {
    label: 'Amount',
    description: 'Single amount column, direction from Dr/Cr',
    color: '#0D9488',
    tint: '#CCFBF1',
  },
  balance: {
    label: 'Balance',
    description: 'Running balance after the row',
    color: '#D97706',
    tint: '#FEF3C7',
  },
  reference: {
    label: 'Ref / Chq',
    description: 'Cheque or reference number — not imported',
    color: '#64748B',
    tint: '#F1F5F9',
  },
  type: {
    label: 'Dr / Cr',
    description: 'Indicator column saying debit or credit',
    color: '#0891B2',
    tint: '#CFFAFE',
  },
  ignore: {
    label: 'Ignore',
    description: 'Skip this column entirely',
    color: '#94A3B8',
    tint: '#F8FAFC',
  },
};

const ROLE_ORDER: PdfColumnRole[] = [
  'date',
  'description',
  'debit',
  'credit',
  'amount',
  'balance',
  'valueDate',
  'reference',
  'type',
  'ignore',
];

const COLUMN_WIDTH = 112;
const SAMPLE_ROWS = 3;

interface ColumnMapperProps {
  clusters: readonly PdfColumnCluster[];
  mapping: PdfColumnMapping;
  previewRows: readonly RawStatementRow[];
  appliedTemplateName?: string | null;
  busy?: boolean;
  onChange: (mapping: PdfColumnMapping) => void;
  onApply: (saveTemplate: { name: string } | null) => void;
  onCancel: () => void;
}

function roleOf(
  mapping: PdfColumnMapping,
  cluster: PdfColumnCluster,
): PdfColumnRole {
  return mapping[cluster.id] ?? cluster.guessedRole ?? 'ignore';
}

function formatPreviewAmount(row: RawStatementRow): string {
  if (row.debitRaw != null) return `${row.debitRaw} Dr`;
  if (row.creditRaw != null) return `${row.creditRaw} Cr`;
  if (row.amountRaw != null) return String(row.amountRaw);
  return '';
}

export function ColumnMapper({
  appliedTemplateName,
  busy = false,
  clusters,
  mapping,
  onChange,
  onApply,
  onCancel,
  previewRows,
}: ColumnMapperProps) {
  const [activeClusterId, setActiveClusterId] = useState<string | null>(null);
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState(appliedTemplateName ?? '');

  const roles = useMemo(() => new Set(Object.values(mapping)), [mapping]);
  const hasDate = mappingHasDate(mapping);
  const hasAmount = mappingHasAmount(mapping);
  const hasDescription = roles.has('description');
  const canApply =
    hasDate && hasAmount && previewRows.length > 0 && !busy;

  const activeCluster =
    clusters.find((cluster) => cluster.id === activeClusterId) ?? null;

  const assignRole = (clusterId: string, role: PdfColumnRole) => {
    onChange(assignExclusiveRole(clusters, mapping, clusterId, role));
    setActiveClusterId(null);
  };

  const apply = () => {
    if (!canApply) return;
    const name = templateName.trim();
    onApply(saveAsTemplate && name ? { name } : null);
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Map columns to fields</Text>
      <Text style={styles.hint}>
        Tap a column header to tell the app what it contains. The guesses below
        come from the statement header — correct anything that looks wrong.
      </Text>

      {appliedTemplateName ? (
        <View style={styles.templateBadge}>
          <Ionicons name="bookmark" size={12} color={colors.primary} />
          <Text style={styles.templateBadgeText}>
            {`Template “${appliedTemplateName}” applied`}
          </Text>
        </View>
      ) : null}

      <View style={styles.statusRow}>
        <StatusPill label="Date" ok={hasDate} />
        <StatusPill label="Amount" ok={hasAmount} />
        <StatusPill label="Description" ok={hasDescription} soft />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tableScroll}>
        <View>
          <View style={styles.tableRow}>
            {clusters.map((cluster, index) => {
              const role = roleOf(mapping, cluster);
              const meta = ROLE_META[role];
              return (
                <Pressable
                  key={cluster.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Column ${index + 1}, currently ${meta.label}. Tap to change.`}
                  onPress={() => setActiveClusterId(cluster.id)}
                  style={[
                    styles.headerCell,
                    { backgroundColor: meta.tint, borderColor: meta.color },
                  ]}>
                  <View
                    style={[styles.roleDot, { backgroundColor: meta.color }]}
                  />
                  <Text
                    style={[styles.headerRole, { color: meta.color }]}
                    numberOfLines={1}>
                    {meta.label}
                  </Text>
                  <Text style={styles.headerLabel} numberOfLines={1}>
                    {cluster.headerLabel || `Column ${index + 1}`}
                  </Text>
                  <Ionicons
                    name="chevron-down"
                    size={11}
                    color={meta.color}
                  />
                </Pressable>
              );
            })}
          </View>

          {Array.from({ length: SAMPLE_ROWS }).map((_, rowIndex) => (
            <View
              key={`sample-${rowIndex}`}
              style={[
                styles.tableRow,
                rowIndex % 2 === 1 && styles.tableRowAlt,
              ]}>
              {clusters.map((cluster) => (
                <View key={cluster.id} style={styles.dataCell}>
                  <Text style={styles.dataCellText} numberOfLines={1}>
                    {cluster.samples[rowIndex] ?? ''}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>

      {!hasDate || !hasAmount ? (
        <View style={styles.warningRow}>
          <Ionicons name="alert-circle" size={14} color={colors.danger} />
          <Text style={styles.warningText}>
            {!hasDate
              ? 'Tap the date column and choose Date.'
              : 'Tap an amount column and choose Debit, Credit, or Amount.'}
          </Text>
        </View>
      ) : null}

      <View style={styles.previewHeader}>
        <Text style={styles.previewTitle}>Preview</Text>
        <Text style={styles.previewCount}>
          {`${previewRows.length} ${previewRows.length === 1 ? 'row' : 'rows'}`}
        </Text>
      </View>
      {previewRows.length === 0 ? (
        <Text style={styles.previewEmpty}>
          No rows match this mapping yet. Check the Date and amount fields.
        </Text>
      ) : (
        previewRows.slice(0, 4).map((row, index) => (
          <View key={`preview-${index}`} style={styles.previewRow}>
            <Text style={styles.previewDate} numberOfLines={1}>
              {String(row.dateRaw)}
            </Text>
            <Text style={styles.previewDesc} numberOfLines={1}>
              {row.description}
            </Text>
            <Text style={styles.previewAmount} numberOfLines={1}>
              {formatPreviewAmount(row)}
            </Text>
          </View>
        ))
      )}

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: saveAsTemplate }}
        onPress={() => setSaveAsTemplate((value) => !value)}
        style={styles.templateToggle}
        hitSlop={6}>
        <Ionicons
          name={saveAsTemplate ? 'checkbox' : 'square-outline'}
          size={18}
          color={saveAsTemplate ? colors.primary : colors.textMuted}
        />
        <Text style={styles.templateToggleText}>
          Save this mapping for future imports from this account
        </Text>
      </Pressable>
      {saveAsTemplate ? (
        <TextInput
          value={templateName}
          onChangeText={setTemplateName}
          placeholder="Template name, e.g. SBI Savings"
          placeholderTextColor={colors.textMuted}
          style={styles.templateInput}
        />
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !canApply }}
        disabled={!canApply}
        onPress={apply}
        style={[styles.applyButton, !canApply && styles.applyButtonDisabled]}>
        <Text style={styles.applyText}>
          {busy
            ? 'Applying…'
            : previewRows.length > 0
              ? `Apply mapping · ${previewRows.length} rows`
              : 'Apply mapping'}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={onCancel}
        hitSlop={8}
        style={styles.cancelButton}>
        <Text style={styles.cancelText}>Cancel</Text>
      </Pressable>

      <Modal
        visible={activeCluster !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveClusterId(null)}>
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setActiveClusterId(null)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>
              {activeCluster?.headerLabel ||
                (activeCluster
                  ? `Column ${clusters.indexOf(activeCluster) + 1}`
                  : 'Column')}
            </Text>
            {activeCluster && activeCluster.samples.length > 0 ? (
              <Text style={styles.sheetSamples} numberOfLines={2}>
                {activeCluster.samples.join(' · ')}
              </Text>
            ) : null}
            <ScrollView style={styles.sheetList}>
              {ROLE_ORDER.map((role) => {
                const meta = ROLE_META[role];
                const selected =
                  activeCluster != null &&
                  roleOf(mapping, activeCluster) === role;
                return (
                  <Pressable
                    key={role}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() =>
                      activeCluster && assignRole(activeCluster.id, role)
                    }
                    style={({ pressed }) => [
                      styles.sheetOption,
                      pressed && styles.sheetOptionPressed,
                    ]}>
                    <View
                      style={[styles.roleDot, { backgroundColor: meta.color }]}
                    />
                    <View style={styles.sheetOptionBody}>
                      <Text style={styles.sheetOptionLabel}>{meta.label}</Text>
                      <Text style={styles.sheetOptionDescription}>
                        {meta.description}
                      </Text>
                    </View>
                    {selected ? (
                      <Ionicons
                        name="checkmark-circle"
                        size={20}
                        color={colors.primary}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function StatusPill({
  label,
  ok,
  soft = false,
}: {
  label: string;
  ok: boolean;
  soft?: boolean;
}) {
  if (soft && !ok) {
    return (
      <View style={[styles.statusPill, styles.statusPillNeutral]}>
        <Text style={styles.statusPillNeutralText}>{`${label} (optional)`}</Text>
      </View>
    );
  }
  return (
    <View
      style={[
        styles.statusPill,
        ok ? styles.statusPillOk : styles.statusPillMissing,
      ]}>
      <Ionicons
        name={ok ? 'checkmark-circle' : 'alert-circle'}
        size={13}
        color={ok ? '#059669' : colors.danger}
      />
      <Text
        style={[
          styles.statusPillText,
          { color: ok ? '#059669' : colors.danger },
        ]}>
        {label}
      </Text>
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
    gap: spacing.sm,
  },
  title: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  hint: {
    fontSize: typography.caption,
    lineHeight: 18,
    color: colors.textMuted,
  },
  templateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  templateBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primary,
  },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  statusPillOk: {
    backgroundColor: '#D1FAE5',
  },
  statusPillMissing: {
    backgroundColor: '#FEE2E2',
  },
  statusPillNeutral: {
    backgroundColor: colors.surfaceMuted,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusPillNeutralText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },
  tableScroll: {
    paddingVertical: spacing.xs,
  },
  tableRow: {
    flexDirection: 'row',
  },
  tableRowAlt: {
    backgroundColor: colors.surfaceMuted,
  },
  headerCell: {
    width: COLUMN_WIDTH - 6,
    marginRight: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
    alignItems: 'flex-start',
    gap: 1,
  },
  roleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  headerRole: {
    fontSize: 12,
    fontWeight: '800',
  },
  headerLabel: {
    fontSize: 10,
    color: colors.textMuted,
  },
  dataCell: {
    width: COLUMN_WIDTH,
    paddingVertical: 5,
    paddingHorizontal: 4,
  },
  dataCellText: {
    fontSize: 10,
    color: colors.textMuted,
  },
  warningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  warningText: {
    flex: 1,
    fontSize: typography.caption,
    lineHeight: 18,
    color: colors.danger,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  previewTitle: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
  },
  previewCount: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primary,
  },
  previewEmpty: {
    fontSize: typography.caption,
    lineHeight: 18,
    color: colors.textMuted,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  previewDate: {
    width: 74,
    fontSize: 11,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  previewDesc: {
    flex: 1,
    fontSize: 11,
    color: colors.text,
  },
  previewAmount: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  templateToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  templateToggleText: {
    flex: 1,
    fontSize: typography.caption,
    color: colors.text,
  },
  templateInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.body,
    color: colors.text,
  },
  applyButton: {
    alignItems: 'center',
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.primary,
  },
  applyButtonDisabled: {
    opacity: 0.45,
  },
  applyText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.white,
  },
  cancelButton: {
    alignSelf: 'center',
    paddingVertical: spacing.xs,
  },
  cancelText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    maxHeight: '80%',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  sheetTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
  },
  sheetSamples: {
    fontSize: typography.caption,
    color: colors.textMuted,
    marginTop: 2,
    marginBottom: spacing.sm,
  },
  sheetList: {
    flexGrow: 0,
  },
  sheetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  sheetOptionPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  sheetOptionBody: {
    flex: 1,
    gap: 1,
  },
  sheetOptionLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  sheetOptionDescription: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
});

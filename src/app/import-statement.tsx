import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { categoriesQuery } from '@/features/categories/repository';
import { useCurrency } from '@/features/settings/useCurrency';
import {
  detectStatementFormat,
  parseStatementFile,
  preparePdfImport,
  statementFromPdfMapping,
  type PdfImportPreparation,
} from '@/features/statements/parseStatement';
import {
  buildRowsFromMapping,
  columnFingerprint,
  type PdfColumnRole,
} from '@/features/statements/parsers/pdfColumns';
import { loadPdfTemplates, upsertPdfTemplate } from '@/features/statements/templates';
import { readPickedAsset } from '@/features/statements/readPickedAsset';
import { importStatementExpenses } from '@/features/statements/repository';
import type {
  ExtractedExpense,
  ParsedStatement,
} from '@/features/statements/types';
import { formatDayLabel, formatMonthLabel } from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

const COLUMN_ROLE_OPTIONS: { value: PdfColumnRole; label: string }[] = [
  { value: 'date', label: 'Date' },
  { value: 'valueDate', label: 'Value date' },
  { value: 'description', label: 'Description' },
  { value: 'debit', label: 'Debit' },
  { value: 'credit', label: 'Credit' },
  { value: 'amount', label: 'Amount' },
  { value: 'balance', label: 'Balance' },
  { value: 'reference', label: 'Ref/Chq' },
  { value: 'type', label: 'Dr/Cr' },
  { value: 'ignore', label: 'Ignore' },
];

export default function ImportStatementScreen() {
  const defaultCurrency = useCurrency();
  const { data: categoryData } = useLiveQuery(categoriesQuery());
  const existingCategories = useMemo(() => categoryData ?? [], [categoryData]);

  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedStatement | null>(null);
  const [expenses, setExpenses] = useState<ExtractedExpense[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [pdfPreparation, setPdfPreparation] =
    useState<PdfImportPreparation | null>(null);
  const [columnMapping, setColumnMapping] = useState<
    Record<string, PdfColumnRole>
  >({});
  const [showMapping, setShowMapping] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);

  const selectedExpenses = useMemo(
    () => expenses.filter((item) => item.selected),
    [expenses],
  );

  const totals = useMemo(() => {
    const byCurrency = new Map<string, number>();
    for (const item of selectedExpenses) {
      byCurrency.set(
        item.currency,
        (byCurrency.get(item.currency) ?? 0) + item.amountMinor,
      );
    }
    return Array.from(byCurrency.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    );
  }, [selectedExpenses]);

  const fallbackCount = useMemo(
    () => selectedExpenses.filter((item) => item.fellBackToOther).length,
    [selectedExpenses],
  );

  const pdfDiagnostics = parsed?.pdfDiagnostics ?? null;

  const mappingPreviewRows = useMemo(() => {
    if (!pdfPreparation || !showMapping) return [];
    return buildRowsFromMapping(
      pdfPreparation.pages,
      pdfPreparation.clusters,
      columnMapping,
    );
  }, [pdfPreparation, showMapping, columnMapping]);

  const mappingRoles = useMemo(
    () => new Set(Object.values(columnMapping)),
    [columnMapping],
  );
  const mappingHasDate = mappingRoles.has('date');
  const mappingHasAmount =
    mappingRoles.has('debit') ||
    mappingRoles.has('credit') ||
    mappingRoles.has('amount');

  const openMappingPanel = () => {
    if (!pdfPreparation) return;
    setColumnMapping(pdfPreparation.mapping);
    setTemplateName(pdfPreparation.template?.name ?? '');
    setShowMapping(true);
  };

  const applyMapping = async (saveTemplate: boolean) => {
    if (!pdfPreparation || savingTemplate) return;
    if (!mappingHasDate || !mappingHasAmount) return;
    setSavingTemplate(true);
    try {
      if (saveTemplate && templateName.trim()) {
        await upsertPdfTemplate({
          id: pdfPreparation.template?.id,
          name: templateName.trim(),
          fingerprint: columnFingerprint(pdfPreparation.clusters),
          mapping: columnMapping,
        });
      }
      const statement = statementFromPdfMapping(
        pdfPreparation.pages,
        pdfPreparation.clusters,
        columnMapping,
        existingCategories,
        defaultCurrency,
        parsed?.pdfDiagnostics,
      );
      setParsed(statement);
      setExpenses(statement.expenses);
      setShowMapping(false);
      if (statement.expenses.length === 0) {
        setError(
          'No expense rows could be extracted with this mapping. Check that Date and an amount column are assigned.',
        );
      } else {
        setError(null);
      }
    } catch {
      setError('Could not save the column template. Rows were not changed.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const pickFile = async () => {
    if (loading || importing) return;
    setError(null);

    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'text/csv',
          'text/comma-separated-values',
          'application/pdf',
          'application/vnd.ms-excel',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          '*/*',
        ],
        // On Android, copying to cache puts files in an unscoped DocumentPicker
        // directory that Expo Go's FileSystem rejects; content:// URIs are
        // directly readable. iOS still needs a local cache copy.
        copyToCacheDirectory: Platform.OS === 'ios',
      });

      if (result.canceled || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      const format = detectStatementFormat(asset.name, asset.mimeType);
      if (!format) {
        setFileName(asset.name);
        setParsed(null);
        setPdfPreparation(null);
        setShowMapping(false);
        setExpenses([]);
        setError(
          'Unsupported file format. Choose a PDF, Excel (.xlsx/.xls), or CSV file.',
        );
        return;
      }

      setLoading(true);
      setFileName(asset.name);

      const content = await readPickedAsset(asset, format);
      let statement;
      if (format === 'pdf' && content.bytes) {
        const templates = await loadPdfTemplates().catch(() => []);
        const prep = await preparePdfImport(
          content.bytes,
          existingCategories,
          defaultCurrency,
          { templates },
        );
        statement = prep.statement;
        setPdfPreparation(prep);
        setColumnMapping(prep.mapping);
        setTemplateName(prep.template?.name ?? '');
        const diag = statement.pdfDiagnostics;
        setShowMapping(
          prep.template == null &&
            (statement.expenses.length === 0 ||
              !diag?.headerFound ||
              diag.confidence < 0.6),
        );
      } else {
        setPdfPreparation(null);
        setShowMapping(false);
        statement = await parseStatementFile(
          {
            name: asset.name,
            mimeType: asset.mimeType,
            ...content,
          },
          existingCategories,
          defaultCurrency,
        );
      }

      setParsed(statement);
      setExpenses(statement.expenses);

      if (statement.expenses.length === 0) {
        setError(
          'No expense rows could be extracted. Check that the statement has Date and Amount/Debit columns.',
        );
      }
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not read statement.',
      );
      setParsed(null);
      setExpenses([]);
    } finally {
      setLoading(false);
    }
  };

  const toggleRow = (tempId: string) => {
    setExpenses((prev) =>
      prev.map((row) =>
        row.tempId === tempId ? { ...row, selected: !row.selected } : row,
      ),
    );
  };

  const toggleAll = () => {
    const allSelected = selectedExpenses.length === expenses.length;
    setExpenses((prev) =>
      prev.map((row) => ({ ...row, selected: !allSelected })),
    );
  };

  const assignExistingCategory = (categoryId: string) => {
    const target = existingCategories.find((c) => c.id === categoryId);
    if (!target || !editingRowId) return;

    const isOther =
      target.id === 'cat_other' ||
      target.name.trim().toLowerCase() === 'other' ||
      target.name.trim().toLowerCase() === 'others';

    setExpenses((prev) =>
      prev.map((row) =>
        row.tempId === editingRowId
          ? {
              ...row,
              categoryId: target.id,
              pendingCategoryKey: null,
              categoryName: target.name,
              categoryEmoji: target.emoji,
              categoryColor: target.color,
              fellBackToOther: isOther,
            }
          : row,
      ),
    );
    setEditingRowId(null);
  };

  const handleImport = async () => {
    if (!parsed || selectedExpenses.length === 0 || importing) return;
    setImporting(true);
    setError(null);

    try {
      const result = await importStatementExpenses(
        expenses,
        parsed.newCategories,
      );
      const catPart =
        result.createdCategoriesCount > 0
          ? ` and created ${result.createdCategoriesCount} ${
              result.createdCategoriesCount === 1 ? 'category' : 'categories'
            }`
          : '';
      Alert.alert(
        'Statement imported',
        `Added ${result.importedCount} ${
          result.importedCount === 1 ? 'expense' : 'expenses'
        }${catPart}.`,
        [{ text: 'Done', onPress: () => router.back() }],
      );
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not import expenses.',
      );
      setImporting(false);
    }
  };

  return (
    <View style={styles.flex}>
      <FlatList
        data={expenses}
        keyExtractor={(item) => item.tempId}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              disabled={loading || importing}
              onPress={() => {
                void pickFile();
              }}
              style={({ pressed }) => [
                styles.uploadCard,
                pressed && styles.uploadCardPressed,
              ]}>
              <View style={styles.uploadIcon}>
                {loading ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Ionicons
                    name="cloud-upload-outline"
                    size={26}
                    color={colors.primary}
                  />
                )}
              </View>
              <Text style={styles.uploadTitle}>
                {fileName ? fileName : 'Choose a statement file'}
              </Text>
              <Text style={styles.uploadHint}>
                Supports PDF, Excel (.xlsx, .xls), and CSV
              </Text>
            </Pressable>

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            {pdfDiagnostics && expenses.length === 0 ? (
              <View style={styles.diagnosticsCard}>
                <Text style={styles.diagnosticsTitle}>
                  Extraction details
                </Text>
                <Text selectable style={styles.diagnosticsLine}>
                  {`Pages: ${pdfDiagnostics.pageCount} · Text lines: ${pdfDiagnostics.lineCount}`}
                </Text>
                <Text selectable style={styles.diagnosticsLine}>
                  {`Date-like lines: ${pdfDiagnostics.dateLineCount} · Amount-like lines: ${pdfDiagnostics.amountLineCount}`}
                </Text>
                <Text selectable style={styles.diagnosticsLine}>
                  {pdfDiagnostics.headerFound
                    ? `Header recognised: ${pdfDiagnostics.headerLabels.join(', ') || pdfDiagnostics.headerKinds.join(', ')}`
                    : pdfDiagnostics.inferredColumns
                      ? 'Header not recognised; columns inferred from cell positions'
                      : 'No table header found'}
                </Text>
                <Text selectable style={styles.diagnosticsLine}>
                  {`Transaction rows matched: ${pdfDiagnostics.rowCandidateCount} · Confidence: ${Math.round(pdfDiagnostics.confidence * 100)}%`}
                </Text>
                {pdfDiagnostics.balanceMatchRate != null ? (
                  <Text selectable style={styles.diagnosticsLine}>
                    {`Running-balance matches: ${Math.round(pdfDiagnostics.balanceMatchRate * 100)}%`}
                  </Text>
                ) : null}
                {pdfDiagnostics.reasons.map((reason) => (
                  <Text
                    key={reason}
                    selectable
                    style={styles.diagnosticsLine}>
                    {`• ${reason}`}
                  </Text>
                ))}
                <Text style={styles.diagnosticsHint}>
                  Long-press the details above to copy them if you need help
                  with this format.
                </Text>
              </View>
            ) : null}

            {pdfPreparation && showMapping ? (
              <View style={styles.mappingCard}>
                <Text style={styles.mappingTitle}>Map columns</Text>
                <Text style={styles.mappingHint}>
                  Assign each detected column below. Changes preview live —
                  the header guesses are only suggestions.
                </Text>
                {pdfPreparation.template ? (
                  <Text style={styles.mappingHint}>
                    {`Saved template applied: ${pdfPreparation.template.name}`}
                  </Text>
                ) : null}
                {pdfPreparation.clusters.map((cluster, index) => (
                  <View key={cluster.id} style={styles.mappingColumn}>
                    <Text style={styles.mappingColumnTitle}>
                      {cluster.headerLabel || `Column ${index + 1}`}
                    </Text>
                    {cluster.samples.length > 0 ? (
                      <Text style={styles.mappingSamples} numberOfLines={2}>
                        {cluster.samples.join(' · ')}
                      </Text>
                    ) : null}
                    <View style={styles.chipRow}>
                      {COLUMN_ROLE_OPTIONS.map((option) => {
                        const selected =
                          columnMapping[cluster.id] === option.value;
                        return (
                          <Pressable
                            key={option.value}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            onPress={() =>
                              setColumnMapping((prev) => ({
                                ...prev,
                                [cluster.id]: option.value,
                              }))
                            }
                            style={[
                              styles.roleChip,
                              selected && styles.roleChipSelected,
                            ]}>
                            <Text
                              style={[
                                styles.roleChipText,
                                selected && styles.roleChipTextSelected,
                              ]}>
                              {option.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ))}
                {!mappingHasDate || !mappingHasAmount ? (
                  <Text style={styles.mappingWarning}>
                    Assign a Date column and at least one amount column
                    (Debit, Credit, or Amount) to continue.
                  </Text>
                ) : null}
                <Text style={styles.mappingPreviewTitle}>
                  {`${mappingPreviewRows.length} transaction rows found`}
                </Text>
                {mappingPreviewRows.slice(0, 5).map((row, rowIndex) => (
                  <Text
                    key={`${row.dateRaw}-${rowIndex}`}
                    style={styles.mappingPreviewLine}
                    numberOfLines={1}>
                    {`${row.dateRaw} · ${row.description} · ${row.debitRaw ?? row.creditRaw ?? row.amountRaw ?? ''}`}
                  </Text>
                ))}
                <TextInput
                  value={templateName}
                  onChangeText={setTemplateName}
                  placeholder="Template name (e.g. SBI Savings)"
                  placeholderTextColor={colors.textMuted}
                  style={styles.templateInput}
                />
                <View style={styles.mappingButtons}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={!mappingHasDate || !mappingHasAmount || savingTemplate}
                    onPress={() => void applyMapping(false)}
                    style={[
                      styles.mappingSecondaryButton,
                      (!mappingHasDate || !mappingHasAmount) &&
                        styles.mappingButtonDisabled,
                    ]}>
                    <Text style={styles.mappingSecondaryText}>
                      Use mapping
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={
                      !mappingHasDate ||
                      !mappingHasAmount ||
                      savingTemplate ||
                      !templateName.trim()
                    }
                    onPress={() => void applyMapping(true)}
                    style={[
                      styles.mappingPrimaryButton,
                      (!mappingHasDate ||
                        !mappingHasAmount ||
                        !templateName.trim()) &&
                        styles.mappingButtonDisabled,
                    ]}>
                    <Text style={styles.mappingPrimaryText}>
                      {savingTemplate ? 'Saving…' : 'Save template & use'}
                    </Text>
                  </Pressable>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowMapping(false)}
                  hitSlop={8}
                  style={styles.mappingCancel}>
                  <Text style={styles.mappingCancelText}>Cancel</Text>
                </Pressable>
              </View>
            ) : null}

            {parsed && expenses.length > 0 ? (
              <View style={styles.summaryCard}>
                <View style={styles.summaryTop}>
                  <Text style={styles.formatBadge}>
                    {parsed.format.toUpperCase()}
                  </Text>
                  <Text style={styles.summaryCount}>
                    {selectedExpenses.length} of {expenses.length} selected
                  </Text>
                  <Pressable onPress={toggleAll} hitSlop={8}>
                    <Text style={styles.toggleAllText}>
                      {selectedExpenses.length === expenses.length
                        ? 'Deselect all'
                        : 'Select all'}
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.totalsRow}>
                  {totals.map(([code, amount]) => (
                    <Text key={code} style={styles.totalAmount}>
                      {formatMoneyMinor(amount, code)}
                    </Text>
                  ))}
                </View>

                {parsed.months.length > 0 ? (
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Months:</Text>
                    <Text style={styles.metaValue}>
                      {parsed.months
                        .map((m) => formatMonthLabel(m))
                        .join(', ')}
                    </Text>
                  </View>
                ) : null}

                {parsed.newCategories.length > 0 ? (
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>New categories:</Text>
                    <Text style={styles.metaValue}>
                      {parsed.newCategories
                        .map((c) => `${c.emoji} ${c.name}`)
                        .join(', ')}
                    </Text>
                  </View>
                ) : null}

                {fallbackCount > 0 ? (
                  <Text style={styles.fallbackHint}>
                    {fallbackCount}{' '}
                    {fallbackCount === 1 ? 'expense' : 'expenses'} fell back to
                    Other — tap any category pill to adjust.
                  </Text>
                ) : null}

                {pdfPreparation && parsed.format === 'pdf' ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={openMappingPanel}
                    hitSlop={8}>
                    <Text style={styles.adjustColumnsText}>
                      {pdfPreparation.template
                        ? `Template “${pdfPreparation.template.name}” applied — Adjust columns`
                        : 'Adjust columns'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.row, !item.selected && styles.rowUnselected]}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: item.selected }}
              onPress={() => toggleRow(item.tempId)}
              style={styles.checkbox}>
              <Ionicons
                name={item.selected ? 'checkbox' : 'square-outline'}
                size={22}
                color={item.selected ? colors.primary : colors.textMuted}
              />
            </Pressable>

            <View style={styles.rowBody}>
              <View style={styles.rowTopLine}>
                <Text style={styles.rowNote} numberOfLines={1}>
                  {item.note || 'Expense'}
                </Text>
                <Text style={styles.rowAmount}>
                  {formatMoneyMinor(item.amountMinor, item.currency)}
                </Text>
              </View>

              <View style={styles.rowBottomLine}>
                <Text style={styles.rowDate}>
                  {formatDayLabel(item.occurredOn)} · {item.monthKey}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Category ${item.categoryName}. Tap to change.`}
                  onPress={() => setEditingRowId(item.tempId)}
                  style={[
                    styles.catPill,
                    {
                      borderColor: item.categoryColor,
                      backgroundColor: `${item.categoryColor}1A`,
                    },
                  ]}>
                  <Text style={styles.catEmoji}>{item.categoryEmoji}</Text>
                  <Text
                    style={[styles.catName, { color: item.categoryColor }]}
                    numberOfLines={1}>
                    {item.categoryName}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      />

      {selectedExpenses.length > 0 ? (
        <View style={styles.footer}>
          <Pressable
            accessibilityRole="button"
            disabled={importing}
            onPress={() => {
              void handleImport();
            }}
            style={({ pressed }) => [
              styles.importButton,
              pressed && styles.importButtonPressed,
              importing && styles.importButtonDisabled,
            ]}>
            <Text style={styles.importLabel}>
              {importing
                ? 'Importing…'
                : `Import ${selectedExpenses.length} ${
                    selectedExpenses.length === 1 ? 'expense' : 'expenses'
                  }`}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <Modal
        visible={editingRowId !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingRowId(null)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setEditingRowId(null)}>
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            <Text style={styles.modalTitle}>Choose category</Text>
            <ScrollView style={styles.modalList}>
              {existingCategories.map((cat) => (
                <Pressable
                  key={cat.id}
                  onPress={() => assignExistingCategory(cat.id)}
                  style={({ pressed }) => [
                    styles.modalRow,
                    pressed && styles.modalRowPressed,
                  ]}>
                  <Text style={styles.modalEmoji}>{cat.emoji}</Text>
                  <Text style={styles.modalName}>{cat.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: 110,
  },
  header: {
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  uploadCard: {
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    padding: spacing.xl,
  },
  uploadCardPressed: {
    backgroundColor: colors.primarySoft,
  },
  uploadIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  uploadTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  uploadHint: {
    fontSize: typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
  },
  errorText: {
    color: colors.danger,
    fontSize: typography.caption,
    lineHeight: 18,
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  formatBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  summaryCount: {
    flex: 1,
    fontSize: typography.caption,
    color: colors.textMuted,
    fontWeight: '600',
  },
  toggleAllText: {
    fontSize: typography.caption,
    color: colors.primary,
    fontWeight: '600',
  },
  totalsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  totalAmount: {
    fontSize: typography.heading,
    fontWeight: '800',
    color: colors.text,
  },
  metaRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  metaLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
  },
  metaValue: {
    flex: 1,
    fontSize: typography.caption,
    color: colors.text,
  },
  fallbackHint: {
    fontSize: typography.caption,
    color: colors.textMuted,
    lineHeight: 18,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  rowUnselected: {
    opacity: 0.45,
  },
  checkbox: {
    paddingRight: spacing.xs,
  },
  rowBody: {
    flex: 1,
    gap: spacing.xs,
  },
  rowTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowNote: {
    flex: 1,
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  rowAmount: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  rowBottomLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowDate: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  catPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    maxWidth: 150,
  },
  catEmoji: {
    fontSize: 12,
  },
  catName: {
    fontSize: 12,
    fontWeight: '600',
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: spacing.lg,
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  importButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  importButtonPressed: {
    backgroundColor: '#4338CA',
  },
  importButtonDisabled: {
    opacity: 0.6,
  },
  importLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  mappingCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  mappingTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  mappingHint: {
    fontSize: typography.caption,
    lineHeight: 18,
    color: colors.textMuted,
  },
  mappingColumn: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  mappingColumnTitle: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
  },
  mappingSamples: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  roleChip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  roleChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  roleChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  roleChipTextSelected: {
    color: colors.primary,
  },
  mappingWarning: {
    fontSize: typography.caption,
    lineHeight: 18,
    color: colors.danger,
  },
  mappingPreviewTitle: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.sm,
  },
  mappingPreviewLine: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  templateInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.body,
    color: colors.text,
    marginTop: spacing.sm,
  },
  mappingButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  mappingPrimaryButton: {
    flex: 1,
    alignItems: 'center',
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.primary,
  },
  mappingPrimaryText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.white,
  },
  mappingSecondaryButton: {
    flex: 1,
    alignItems: 'center',
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.primary,
  },
  mappingSecondaryText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primary,
  },
  mappingButtonDisabled: {
    opacity: 0.45,
  },
  mappingCancel: {
    alignSelf: 'center',
    paddingVertical: spacing.xs,
  },
  mappingCancelText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  adjustColumnsText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.primary,
    marginTop: spacing.xs,
  },
  diagnosticsCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  diagnosticsTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  diagnosticsLine: {
    fontSize: typography.caption,
    lineHeight: 18,
    color: colors.textMuted,
  },
  diagnosticsHint: {
    fontSize: typography.caption,
    lineHeight: 18,
    color: colors.textMuted,
    fontStyle: 'italic',
    marginTop: spacing.xs,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    maxHeight: '70%',
  },
  modalTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.md,
  },
  modalList: {
    flexGrow: 0,
  },
  modalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  modalRowPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  modalEmoji: {
    fontSize: 20,
  },
  modalName: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
});

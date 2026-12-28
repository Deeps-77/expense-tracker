import Ionicons from '@/ui/Ionicons';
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
  View,
} from 'react-native';

import { categoriesQuery } from '@/features/categories/repository';
import { accountsQuery } from '@/features/accounts/repository';
import { useCurrency } from '@/features/settings/useCurrency';
import { isLlmConfigured } from '@/features/llm/configSchema';
import { categorizeExpensesWithAi } from '@/features/statements/aiCategorizer';
import { deriveStatementBalanceAnchors } from '@/features/statements/balanceCorrections';
import { ColumnMapper } from '@/features/statements/components/ColumnMapper';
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
  mappingHasAmount,
  mappingHasDate,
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
import { isCurrencyCode } from '@/lib/constants';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

export default function ImportStatementScreen() {
  const defaultCurrency = useCurrency();
  const { data: categoryData } = useLiveQuery(categoriesQuery());
  const existingCategories = useMemo(() => categoryData ?? [], [categoryData]);
  const { data: accountData } = useLiveQuery(accountsQuery());
  const accountRows = useMemo(() => accountData ?? [], [accountData]);

  const [accountId, setAccountId] = useState<string | null>(null);
  const activeAccount =
    accountRows.find((account) => account.id === accountId) ??
    accountRows[0] ??
    null;
  const preferredCurrency = activeAccount?.currency ?? defaultCurrency;
  const importCurrency = isCurrencyCode(preferredCurrency)
    ? preferredCurrency
    : defaultCurrency;

  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedStatement | null>(null);
  const [expenses, setExpenses] = useState<ExtractedExpense[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [pdfPreparation, setPdfPreparation] =
    useState<PdfImportPreparation | null>(null);
  const [aiCategorizing, setAiCategorizing] = useState(false);
  const [aiCategoryStatus, setAiCategoryStatus] = useState<string | null>(null);
  const [columnMapping, setColumnMapping] = useState<
    Record<string, PdfColumnRole>
  >({});
  const [showMapping, setShowMapping] = useState(false);
  const [applyingMapping, setApplyingMapping] = useState(false);
  const [applyStatementBalances, setApplyStatementBalances] = useState(false);

  const selectedExpenses = useMemo(
    () => expenses.filter((item) => item.selected),
    [expenses],
  );

  /**
   * A parsed file belongs to the account it was read for. Switching accounts
   * after a file is selected clears the preview instead of silently importing
   * one account's statement into another.
   */
  const switchAccount = (nextAccountId: string) => {
    if (nextAccountId === activeAccount?.id) return;
    const hadFile = fileName != null || parsed != null;
    setAccountId(nextAccountId);
    if (hadFile) {
      setFileName(null);
      setParsed(null);
      setExpenses([]);
      setPdfPreparation(null);
      setColumnMapping({});
      setShowMapping(false);
      setApplyStatementBalances(false);
      setError(
        'Account changed. Choose the statement file again for this account.',
      );
    }
  };

  const expenseTotals = useMemo(() => {
    const byCurrency = new Map<string, number>();
    for (const item of selectedExpenses) {
      if (item.type !== 'expense') continue;
      byCurrency.set(
        item.currency,
        (byCurrency.get(item.currency) ?? 0) + item.amountMinor,
      );
    }
    return Array.from(byCurrency.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    );
  }, [selectedExpenses]);

  const incomeTotals = useMemo(() => {
    const byCurrency = new Map<string, number>();
    for (const item of selectedExpenses) {
      if (item.type !== 'income') continue;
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
  const detectedBalances = parsed?.balances ?? null;
  const balanceAnchors = useMemo(
    () =>
      deriveStatementBalanceAnchors(detectedBalances, {
        isLiability: activeAccount?.isLiability ?? false,
      }),
    [detectedBalances, activeAccount?.isLiability],
  );
  const showBalanceOption =
    parsed != null &&
    expenses.length > 0 &&
    detectedBalances != null &&
    balanceAnchors.length > 0;

  const mappingPreviewRows = useMemo(() => {
    if (!pdfPreparation || !showMapping) return [];
    return buildRowsFromMapping(
      pdfPreparation.pages,
      pdfPreparation.clusters,
      columnMapping,
    );
  }, [pdfPreparation, showMapping, columnMapping]);

  const runAiCategorization = async (
    targetExpenses: readonly ExtractedExpense[],
    manualTrigger: boolean,
  ) => {
    if (aiCategorizing || targetExpenses.length === 0) return;

    const llmConfig = await (await import('@/features/llm/config'))
      .loadLlmConfig()
      .catch(() => null);
    if (!llmConfig || !isLlmConfigured(llmConfig)) {
      if (manualTrigger) {
        setAiCategoryStatus(
          'Set up Ollama or an AI server in Settings → Local LLM first.',
        );
      }
      return;
    }

    setAiCategorizing(true);
    if (manualTrigger) {
      setAiCategoryStatus(null);
    }
    try {
      const result = await categorizeExpensesWithAi(
        targetExpenses,
        existingCategories,
        { llmConfig },
      );
      setExpenses(result.expenses);
      if (result.updatedCount > 0) {
        setAiCategoryStatus(
          `AI categorized ${result.updatedCount} ${
            result.updatedCount === 1 ? 'entry' : 'entries'
          }.`,
        );
      } else if (manualTrigger) {
        setAiCategoryStatus(
          'No additional entries could be matched — tap any category pill to adjust.',
        );
      }
    } catch (reason: unknown) {
      if (manualTrigger) {
        setAiCategoryStatus(
          reason instanceof Error
            ? `AI categorization failed: ${reason.message}`
            : 'AI categorization failed — tap any category pill to adjust.',
        );
      }
    } finally {
      setAiCategorizing(false);
    }
  };

  const openMappingPanel = () => {
    if (!pdfPreparation) return;
    setColumnMapping(pdfPreparation.mapping);
    setShowMapping(true);
  };

  const applyMapping = async (saveTemplate: { name: string } | null) => {
    if (!pdfPreparation || applyingMapping) return;
    if (!mappingHasDate(columnMapping) || !mappingHasAmount(columnMapping)) {
      return;
    }

    setApplyingMapping(true);
    let saveWarning: string | null = null;
    try {
      if (saveTemplate) {
        const applied = pdfPreparation.template;
        // A global template is shared; saving edits from an account import
        // creates that account's own copy instead of rewriting the global one.
        const updateApplied =
          applied?.accountId != null &&
          applied.accountId === activeAccount?.id;
        try {
          await upsertPdfTemplate({
            id: updateApplied ? applied.id : undefined,
            accountId: activeAccount?.id ?? null,
            name: saveTemplate.name,
            fingerprint: columnFingerprint(pdfPreparation.clusters),
            mapping: columnMapping,
          });
        } catch {
          saveWarning =
            'The rows were extracted, but the template could not be saved.';
        }
      }
      const statement = statementFromPdfMapping(
        pdfPreparation.pages,
        pdfPreparation.clusters,
        columnMapping,
        existingCategories,
        importCurrency,
        parsed?.pdfDiagnostics,
      );
      setAiCategoryStatus(null);
      setApplyStatementBalances(false);
      setParsed(statement);
      setExpenses(statement.expenses);
      setShowMapping(false);
      setError(
        saveWarning ??
          (statement.expenses.length === 0
            ? 'No transaction rows could be extracted with this mapping. Check that Date and an amount column are assigned.'
            : null),
      );
    } catch {
      setError('Could not apply this mapping. Rows were not changed.');
    } finally {
      setApplyingMapping(false);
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
        setApplyStatementBalances(false);
        setExpenses([]);
        setError(
          'Unsupported file format. Choose a PDF, Excel (.xlsx/.xls), or CSV file.',
        );
        return;
      }

      setLoading(true);
      setFileName(asset.name);
      setApplyStatementBalances(false);
      setAiCategoryStatus(null);

      const content = await readPickedAsset(asset, format);
      let statement;
      if (format === 'pdf' && content.bytes) {
        const templates = await loadPdfTemplates(activeAccount?.id).catch(
          () => [],
        );
        const prep = await preparePdfImport(
          content.bytes,
          existingCategories,
          importCurrency,
          { templates },
        );
        statement = prep.statement;
        setPdfPreparation(prep);
        setColumnMapping(prep.mapping);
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
          importCurrency,
        );
      }

      setParsed(statement);
      setExpenses(statement.expenses);

      if (statement.expenses.length === 0) {
        setError(
          'No transaction rows could be extracted. Check that the statement has Date and Amount/Debit columns.',
        );
      } else {
        void runAiCategorization(statement.expenses, false);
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

  /** Lets the user correct a row the parser classified the wrong way round. */
  const toggleRowType = (tempId: string) => {
    setExpenses((prev) =>
      prev.map((row) =>
        row.tempId === tempId
          ? { ...row, type: row.type === 'income' ? 'expense' : 'income' }
          : row,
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
    if (!activeAccount) {
      setError('Choose an account before importing.');
      return;
    }
    setImporting(true);
    setError(null);

    try {
      const result = await importStatementExpenses(
        expenses,
        parsed.newCategories,
        {
          accountId: activeAccount.id,
          fileName: fileName ?? 'statement',
          format: parsed.format,
          templateId: pdfPreparation?.template?.id ?? null,
          rowCount: expenses.length,
          parserSkippedRows: parsed.skippedRows,
          diagnostics: parsed.pdfDiagnostics,
          balanceAnchors: applyStatementBalances ? balanceAnchors : undefined,
        },
      );
      const balancePart =
        result.appliedBalanceCount > 0
          ? ` Statement ${result.appliedBalanceCount === 1 ? 'balance was' : 'balances were'} updated for the selected month-start${result.appliedBalanceCount === 1 ? '' : 's'}.`
          : '';
      const catPart =
        result.createdCategoriesCount > 0
          ? ` and created ${result.createdCategoriesCount} ${
              result.createdCategoriesCount === 1 ? 'category' : 'categories'
            }`
          : '';
      const duplicatePart =
        result.duplicateCount > 0
          ? ` ${result.duplicateCount} ${
              result.duplicateCount === 1 ? 'duplicate was' : 'duplicates were'
            } skipped.`
          : '';
      const countPart =
        result.importedCount === 0
          ? ''
          : result.incomeCount > 0 && result.expenseCount > 0
            ? ` (${result.expenseCount} ${result.expenseCount === 1 ? 'expense' : 'expenses'}, ${result.incomeCount} income)`
            : result.incomeCount > 0
              ? ` (${result.incomeCount} ${result.incomeCount === 1 ? 'income entry' : 'income entries'})`
              : '';
      Alert.alert(
        result.importedCount > 0 ? 'Statement imported' : 'No new entries',
        `Added ${result.importedCount} ${
          result.importedCount === 1 ? 'entry' : 'entries'
        }${countPart} to ${activeAccount.name}${catPart}.${duplicatePart}${balancePart}`,
        [
          { text: 'Done', onPress: () => router.back() },
          {
            text: 'History',
            onPress: () => router.replace('/statement-history'),
          },
        ],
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

            <View style={styles.accountPicker}>
              <Text style={styles.accountPickerLabel}>Import into</Text>
              {accountRows.length === 0 ? (
                <Text style={styles.accountPickerHint}>
                  Create an account before importing a statement.
                </Text>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.accountChips}>
                  {accountRows.map((account) => {
                    const selected = activeAccount?.id === account.id;
                    return (
                      <Pressable
                        key={account.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => switchAccount(account.id)}
                        style={[
                          styles.accountChip,
                          {
                            borderColor: selected
                              ? account.color
                              : colors.border,
                            backgroundColor: selected
                              ? `${account.color}14`
                              : colors.surface,
                          },
                        ]}>
                        <Text style={styles.accountChipEmoji}>
                          {account.icon}
                        </Text>
                        <View>
                          <Text
                            style={[
                              styles.accountChipName,
                              selected && { color: account.color },
                            ]}
                            numberOfLines={1}>
                            {account.name}
                          </Text>
                          <Text style={styles.accountChipCurrency}>
                            {account.currency}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
            </View>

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
              <ColumnMapper
                appliedTemplateName={pdfPreparation.template?.name ?? null}
                busy={applyingMapping}
                clusters={pdfPreparation.clusters}
                mapping={columnMapping}
                previewRows={mappingPreviewRows}
                onChange={setColumnMapping}
                onApply={(saveTemplate) => {
                  void applyMapping(saveTemplate);
                }}
                onCancel={() => setShowMapping(false)}
              />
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
                  {expenseTotals.map(([code, amount]) => (
                    <Text key={`expense-${code}`} style={styles.totalAmount}>
                      {`Expenses ${formatMoneyMinor(amount, code)}`}
                    </Text>
                  ))}
                  {incomeTotals.map(([code, amount]) => (
                    <Text
                      key={`income-${code}`}
                      style={[styles.totalAmount, styles.totalIncome]}>
                      {`Income +${formatMoneyMinor(amount, code)}`}
                    </Text>
                  ))}
                </View>
                {incomeTotals.length > 0 ? (
                  <Text style={styles.fallbackHint}>
                    Credits import as income, not expenses. Tap any Cr/Dr
                    badge if a direction looks wrong.
                  </Text>
                ) : null}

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
                    {fallbackCount === 1 ? 'entry' : 'entries'} fell back to
                    Other — tap any category pill to adjust.
                  </Text>
                ) : null}

                <View style={styles.aiCategorizeSection}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={aiCategorizing || importing}
                    onPress={() => {
                      void runAiCategorization(expenses, true);
                    }}
                    style={({ pressed }) => [
                      styles.aiCategorizeButton,
                      pressed && styles.aiCategorizePressed,
                      aiCategorizing && styles.aiCategorizeDisabled,
                    ]}>
                    {aiCategorizing ? (
                      <ActivityIndicator
                        size="small"
                        color={colors.primary}
                      />
                    ) : (
                      <Ionicons
                        name="sparkles-outline"
                        size={16}
                        color={colors.primary}
                      />
                    )}
                    <Text style={styles.aiCategorizeLabel}>
                      {aiCategorizing
                        ? 'Categorizing with AI…'
                        : 'Auto-categorize with AI'}
                    </Text>
                  </Pressable>
                </View>

                {aiCategoryStatus ? (
                  <Text style={styles.aiStatusText}>{aiCategoryStatus}</Text>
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

            {showBalanceOption && detectedBalances ? (
              <View style={styles.balanceCard}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: applyStatementBalances }}
                  onPress={() => setApplyStatementBalances((prev) => !prev)}
                  style={styles.balanceToggleRow}>
                  <Ionicons
                    name={applyStatementBalances ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={
                      applyStatementBalances ? colors.primary : colors.textMuted
                    }
                  />
                  <View style={styles.balanceToggleBody}>
                    <Text style={styles.balanceTitle}>
                      Apply statement balances
                    </Text>
                    <Text style={styles.fallbackHint}>
                      Optional. Start {activeAccount?.name ?? 'the account'}{' '}
                      from the balance(s) printed on this statement instead of
                      carrying forward the current balances. Useful when
                      importing a previous month’s statement.
                    </Text>
                  </View>
                </Pressable>

                {detectedBalances.periodStart || detectedBalances.periodEnd ? (
                  <Text style={styles.balanceMeta}>
                    {`Statement period: ${
                      detectedBalances.periodStart
                        ? formatDayLabel(detectedBalances.periodStart)
                        : '…'
                    } – ${
                      detectedBalances.periodEnd
                        ? formatDayLabel(detectedBalances.periodEnd)
                        : '…'
                    }`}
                  </Text>
                ) : null}

                {balanceAnchors.map((anchor) => (
                  <View
                    key={`${anchor.kind}-${anchor.month}`}
                    style={styles.balanceRow}>
                    <Text style={styles.balanceRowLabel}>
                      {`${formatMonthLabel(anchor.month)} starting balance`}
                    </Text>
                    <Text style={styles.balanceRowAmount}>
                      {formatMoneyMinor(
                        anchor.amountMinor,
                        activeAccount?.currency ?? importCurrency,
                      )}
                    </Text>
                  </View>
                ))}

                <Text style={styles.fallbackHint}>
                  {applyStatementBalances
                    ? 'These month-start balances will be saved when entries are imported. You can remove them later from the account.'
                    : 'Current account balances will not be changed.'}
                </Text>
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
                  {item.note || (item.type === 'income' ? 'Income' : 'Expense')}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${item.type === 'income' ? 'Income (credit)' : 'Expense (debit)'}. Tap to switch.`}
                  onPress={() => toggleRowType(item.tempId)}
                  hitSlop={6}
                  style={[
                    styles.typeBadge,
                    item.type === 'income'
                      ? styles.typeBadgeIncome
                      : styles.typeBadgeExpense,
                  ]}>
                  <Text
                    style={[
                      styles.typeBadgeText,
                      item.type === 'income'
                        ? styles.typeBadgeTextIncome
                        : styles.typeBadgeTextExpense,
                    ]}>
                    {item.type === 'income' ? 'Cr' : 'Dr'}
                  </Text>
                </Pressable>
                <Text
                  style={[
                    styles.rowAmount,
                    item.type === 'income' && styles.rowAmountIncome,
                  ]}>
                  {item.type === 'income' ? '+' : ''}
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
                    selectedExpenses.length === 1 ? 'entry' : 'entries'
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
  accountPicker: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  accountPickerLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  accountPickerHint: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  accountChips: {
    gap: spacing.sm,
    paddingRight: spacing.lg,
  },
  accountChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1.5,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    maxWidth: 200,
  },
  accountChipEmoji: {
    fontSize: 18,
  },
  accountChipName: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
  },
  accountChipCurrency: {
    fontSize: 10,
    color: colors.textMuted,
    letterSpacing: 0.4,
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
  totalIncome: {
    color: colors.success,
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
  rowAmountIncome: {
    color: colors.success,
  },
  typeBadge: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderWidth: 1,
  },
  typeBadgeExpense: {
    backgroundColor: '#FEE2E2',
    borderColor: colors.danger,
  },
  typeBadgeIncome: {
    backgroundColor: '#D1FAE5',
    borderColor: colors.success,
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  typeBadgeTextExpense: {
    color: colors.danger,
  },
  typeBadgeTextIncome: {
    color: colors.success,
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
  aiCategorizeSection: {
    marginTop: spacing.xs,
    gap: spacing.xs,
  },
  aiCategorizeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.pill,
  },
  aiCategorizePressed: {
    opacity: 0.75,
  },
  aiCategorizeDisabled: {
    opacity: 0.6,
  },
  aiCategorizeLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primary,
  },
  aiStatusText: {
    marginTop: spacing.xs,
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.primary,
  },
  adjustColumnsText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.primary,
    marginTop: spacing.xs,
  },
  balanceCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  balanceToggleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  balanceToggleBody: {
    flex: 1,
    gap: spacing.xs,
  },
  balanceTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  balanceMeta: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  balanceRowLabel: {
    flex: 1,
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.text,
  },
  balanceRowAmount: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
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


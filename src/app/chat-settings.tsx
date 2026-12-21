import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import {
  CHAT_MODEL_PLACEHOLDER,
  DEFAULT_CHAT_CONFIG,
  chatConfigToForm,
  clearChatConfig,
  isChatConfigured,
  loadChatConfig,
  parseChatConfigForm,
  saveChatConfig,
  type ChatConfigErrors,
  type ChatConfigFormValues,
} from '@/features/chat/config';
import { loadLlmConfig } from '@/features/llm/config';
import { isLlmConfigured } from '@/features/llm/configSchema';
import { colors, radius, spacing, typography } from '@/ui/theme';

interface FieldProps {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  secureTextEntry?: boolean;
  keyboardType?: TextInputProps['keyboardType'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  maxLength?: number;
  trailing?: ReactNode;
  accessibilityLabel?: string;
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  hint,
  error,
  secureTextEntry,
  keyboardType,
  autoCapitalize = 'none',
  maxLength,
  trailing,
  accessibilityLabel,
}: FieldProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputShell, error && styles.inputShellError]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          secureTextEntry={secureTextEntry}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          spellCheck={false}
          maxLength={maxLength}
          style={styles.input}
          accessibilityLabel={accessibilityLabel ?? label}
        />
        {trailing}
      </View>
      {error ? (
        <Text style={styles.fieldError}>{error}</Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

export default function ChatSettingsScreen() {
  const [form, setForm] = useState<ChatConfigFormValues>(() =>
    chatConfigToForm(DEFAULT_CHAT_CONFIG),
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [errors, setErrors] = useState<ChatConfigErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [stored, setStored] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [localLlmActive, setLocalLlmActive] = useState(false);

  useEffect(() => {
    let cancelled = false;

    Promise.all([loadChatConfig(), loadLlmConfig().catch(() => null)])
      .then(([config, llmConfig]) => {
        if (cancelled) return;
        setForm(chatConfigToForm(config));
        setLocalLlmActive(
          llmConfig ? isLlmConfigured(llmConfig) : false,
        );
        setStored(
          isChatConfigured(config) ||
            config.accountId.length > 0 ||
            config.apiToken.length > 0 ||
            config.model.length > 0,
        );
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setLoadError(
          reason instanceof Error
            ? reason.message
            : 'Could not load AI settings.',
        );
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const updateField = <K extends keyof ChatConfigFormValues>(
    key: K,
    value: ChatConfigFormValues[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key as keyof ChatConfigErrors];
      return next;
    });
    setSaveError(null);
  };

  const handleSave = async () => {
    if (saving) return;

    const parsed = parseChatConfigForm(form, {
      requireCloudflare: !localLlmActive,
    });
    if (Object.keys(parsed.errors).length > 0) {
      setErrors(parsed.errors);
      setSaveError('Fix the highlighted fields before saving.');
      return;
    }

    setErrors({});
    setSaveError(null);
    setSaving(true);

    try {
      await saveChatConfig(parsed.config);
      router.back();
    } catch (reason: unknown) {
      setSaveError(
        reason instanceof Error ? reason.message : 'Could not save AI settings.',
      );
      setSaving(false);
    }
  };

  const confirmRemove = () => {
    Alert.alert(
      'Remove AI settings?',
      'The Cloudflare account ID, API token, model and tuning values will be deleted from this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            if (saving) return;
            setSaving(true);
            clearChatConfig()
              .then(() => {
                setForm(chatConfigToForm(DEFAULT_CHAT_CONFIG));
                setStored(false);
                setErrors({});
                router.back();
              })
              .catch((reason: unknown) => {
                setSaveError(
                  reason instanceof Error
                    ? reason.message
                    : 'Could not remove AI settings.',
                );
                setSaving(false);
              });
          },
        },
      ],
    );
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const retryLoad = () => {
    setLoading(true);
    setLoadError(null);
    setReloadKey((value) => value + 1);
  };

  if (loadError) {
    return (
      <View style={styles.centered}>
        <Text style={styles.loadErrorTitle}>Could not load AI settings</Text>
        <Text style={styles.loadErrorBody}>{loadError}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={retryLoad}
          style={({ pressed }) => [
            styles.retryButton,
            pressed && styles.buttonPressed,
          ]}>
          <Text style={styles.retryLabel}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <Text style={styles.intro}>
          Tune the finance assistant and optionally connect Cloudflare Workers
          AI as a fallback. A local LLM configured in Local LLM settings is used
          first.
        </Text>

        <Text style={styles.sectionLabel}>Local LLM</Text>
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open Local LLM settings"
            onPress={() => router.push('/llm-settings')}
            style={({ pressed }) => [
              styles.linkRow,
              pressed && styles.linkRowPressed,
            ]}>
            <View style={styles.linkIconCircle}>
              <Ionicons
                name="hardware-chip-outline"
                size={18}
                color={colors.primary}
              />
            </View>
            <View style={styles.linkText}>
              <Text style={styles.label}>Local LLM (Ollama)</Text>
              <Text style={styles.hint}>
                {localLlmActive
                  ? 'Configured. Chat uses this before Cloudflare.'
                  : 'Connect Ollama or an OpenAI-compatible server.'}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>
        </View>

        <Text style={styles.sectionLabel}>Cloudflare Workers AI (fallback)</Text>
        <View style={styles.card}>
          <Field
            label="Cloudflare account ID"
            value={form.accountId}
            onChangeText={(value) => updateField('accountId', value)}
            placeholder="Account ID"
            hint="In the Cloudflare dashboard, open Workers AI → Use REST API to copy it."
            error={errors.accountId}
            maxLength={64}
          />
          <View style={styles.divider} />
          <Field
            label="API token"
            value={form.apiToken}
            onChangeText={(value) => updateField('apiToken', value)}
            placeholder="Workers AI API token"
            hint="Create a Workers AI token in Cloudflare. Use the eye button to check it."
            error={errors.apiToken}
            secureTextEntry={!showToken}
            maxLength={256}
            accessibilityLabel="API token"
            trailing={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showToken ? 'Hide API token' : 'Show API token'}
                onPress={() => setShowToken((value) => !value)}
                hitSlop={8}
                style={styles.tokenToggle}>
                <Ionicons
                  name={showToken ? 'eye-off-outline' : 'eye-outline'}
                  size={18}
                  color={colors.textMuted}
                />
              </Pressable>
            }
          />
          <View style={styles.divider} />
          <Field
            label="Model ID"
            value={form.model}
            onChangeText={(value) => updateField('model', value)}
            placeholder={CHAT_MODEL_PLACEHOLDER}
            hint="Any Workers AI text model ID. Example shown in grey above."
            error={errors.model}
            maxLength={128}
          />
        </View>

        <Text style={styles.sectionLabel}>Answer tuning</Text>
        <View style={styles.card}>
          <View style={styles.fieldRow}>
            <View style={styles.halfField}>
              <Field
                label="Temperature"
                value={form.temperature}
                onChangeText={(value) => updateField('temperature', value)}
                placeholder="0.2"
                hint="0–2. Lower is more focused."
                error={errors.temperature}
                keyboardType="decimal-pad"
                maxLength={5}
              />
            </View>
            <View style={styles.halfField}>
              <Field
                label="Max answer tokens"
                value={form.maxTokens}
                onChangeText={(value) => updateField('maxTokens', value)}
                placeholder="512"
                hint="64–4096."
                error={errors.maxTokens}
                keyboardType="number-pad"
                maxLength={5}
              />
            </View>
          </View>
          <View style={styles.fieldRow}>
            <View style={styles.halfField}>
              <Field
                label="Previous messages"
                value={form.historyLimit}
                onChangeText={(value) => updateField('historyLimit', value)}
                placeholder="8"
                hint="0–40 sent with each question."
                error={errors.historyLimit}
                keyboardType="number-pad"
                maxLength={3}
              />
            </View>
            <View style={styles.halfField}>
              <Field
                label="Months of history"
                value={form.contextMonths}
                onChangeText={(value) => updateField('contextMonths', value)}
                placeholder="6"
                hint="1–24 months included."
                error={errors.contextMonths}
                keyboardType="number-pad"
                maxLength={2}
              />
            </View>
          </View>
          <Field
            label="Recent transactions"
            value={form.recentTransactionsLimit}
            onChangeText={(value) =>
              updateField('recentTransactionsLimit', value)
            }
            placeholder="10"
            hint="0–50 individual entries included; 0 hides them."
            error={errors.recentTransactionsLimit}
            keyboardType="number-pad"
            maxLength={2}
          />
          <View style={styles.switchRow}>
            <View style={styles.switchText}>
              <Text style={styles.label}>Include transaction notes</Text>
              <Text style={styles.hint}>
                Off by default. When on, notes on recent transactions are sent
                to Cloudflare with the snapshot.
              </Text>
            </View>
            <Switch
              value={form.includeNotes}
              onValueChange={(value) => updateField('includeNotes', value)}
              trackColor={{ false: colors.border, true: colors.primaryMuted }}
              thumbColor={form.includeNotes ? colors.primary : colors.white}
              accessibilityLabel="Include transaction notes"
            />
          </View>
        </View>

        <Text style={styles.sectionLabel}>Privacy</Text>
        <View style={styles.card}>
          <Text style={styles.privacyText}>
            When you send a message, the app builds a snapshot from your local
            data — account balances, net worth, monthly income and category
            totals, current budgets, savings goals and, if enabled, recent
            transactions — and sends it with your question and recent chat
            messages to your active provider: a configured local LLM first,
            otherwise Cloudflare Workers AI. Transaction notes stay on this
            device unless you turn them on above. The API token is stored only
            in the app&apos;s local database and is sent only to Cloudflare.
          </Text>
        </View>

        {saveError ? <Text style={styles.saveError}>{saveError}</Text> : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save AI settings"
          disabled={saving}
          onPress={() => {
            void handleSave();
          }}
          style={({ pressed }) => [
            styles.saveButton,
            pressed && !saving && styles.saveButtonPressed,
            saving && styles.saveButtonDisabled,
          ]}>
          {saving ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <Text style={styles.saveLabel}>Save</Text>
          )}
        </Pressable>

        {stored ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove saved AI settings"
            disabled={saving}
            onPress={confirmRemove}
            style={({ pressed }) => [
              styles.removeButton,
              pressed && styles.removeButtonPressed,
            ]}>
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
            <Text style={styles.removeLabel}>Remove saved settings</Text>
          </Pressable>
        ) : null}

        <Text style={styles.footnote}>
          Chat messages are kept in memory only and clear when the app restarts.
          Cloudflare usage counts against your Workers AI free-tier allowance.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  loadErrorTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  loadErrorBody: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: spacing.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  retryLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  buttonPressed: {
    opacity: 0.8,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  intro: {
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
    padding: spacing.lg,
    gap: spacing.md,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  linkRowPressed: {
    opacity: 0.6,
  },
  linkIconCircle: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: {
    flex: 1,
    gap: 2,
  },
  field: {
    gap: 4,
  },
  fieldRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  halfField: {
    flex: 1,
  },
  label: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: 0.2,
  },
  inputShell: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  inputShellError: {
    borderColor: colors.danger,
  },
  input: {
    flex: 1,
    paddingVertical: spacing.sm,
    fontSize: typography.body,
    color: colors.text,
  },
  tokenToggle: {
    paddingLeft: spacing.sm,
  },
  hint: {
    fontSize: typography.caption,
    color: colors.textMuted,
    lineHeight: 17,
  },
  fieldError: {
    fontSize: typography.caption,
    color: colors.danger,
    lineHeight: 17,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.xs,
  },
  switchText: {
    flex: 1,
    gap: 2,
  },
  privacyText: {
    fontSize: typography.caption,
    color: colors.textMuted,
    lineHeight: 19,
  },
  saveError: {
    marginTop: spacing.lg,
    color: colors.danger,
    fontSize: typography.caption,
    textAlign: 'center',
  },
  saveButton: {
    marginTop: spacing.xl,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
  },
  saveButtonPressed: {
    backgroundColor: '#4338CA',
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  removeButton: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  removeButtonPressed: {
    backgroundColor: '#FEE2E2',
  },
  removeLabel: {
    color: colors.danger,
    fontSize: typography.body,
    fontWeight: '600',
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});

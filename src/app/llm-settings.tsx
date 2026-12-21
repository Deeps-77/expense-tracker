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
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import {
  DEFAULT_LLM_CONFIG,
  LLM_PROVIDERS,
  clearLlmConfig,
  listLlmModels,
  llmProviderInfo,
  loadLlmConfig,
  modelMatches,
  normalizeLlmConfig,
  saveLlmConfig,
  testLlmConnection,
  validateLlmConfig,
  type LlmConfig,
  type LlmConfigErrors,
  type LlmProviderId,
} from '@/features/llm';
import { colors, radius, spacing, typography } from '@/ui/theme';

const MODEL_PREVIEW_LIMIT = 8;

interface FormValues {
  provider: LlmProviderId;
  baseUrl: string;
  apiKey: string;
  model: string;
}

type Status = { tone: 'success' | 'error'; message: string } | null;

function toForm(config: LlmConfig): FormValues {
  return {
    provider: config.provider,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    model: config.model,
  };
}

function toConfig(form: FormValues): LlmConfig {
  return normalizeLlmConfig({
    provider: form.provider,
    baseUrl: form.baseUrl,
    apiKey: form.apiKey,
    model: form.model,
  });
}

function errorMessage(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}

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

export default function LlmSettingsScreen() {
  const [form, setForm] = useState<FormValues>(() =>
    toForm(DEFAULT_LLM_CONFIG),
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [errors, setErrors] = useState<LlmConfigErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [stored, setStored] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [models, setModels] = useState<string[]>([]);
  const [showAllModels, setShowAllModels] = useState(false);

  useEffect(() => {
    let cancelled = false;

    loadLlmConfig()
      .then((config) => {
        if (cancelled) return;
        setForm(toForm(config));
        setStored(
          config.baseUrl.length > 0 ||
            config.apiKey.length > 0 ||
            config.model.length > 0,
        );
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setLoadError(
          errorMessage(reason, 'Could not load Local LLM settings.'),
        );
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const updateField = <K extends keyof FormValues>(
    key: K,
    value: FormValues[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key as keyof LlmConfigErrors];
      return next;
    });
    setSaveError(null);
    setStatus(null);
    if (key === 'provider' || key === 'baseUrl' || key === 'apiKey') {
      setModels([]);
      setShowAllModels(false);
    }
  };

  const validateCurrent = (requireModel: boolean): LlmConfig | null => {
    const config = toConfig(form);
    const validation = validateLlmConfig(config, { requireModel });
    setErrors(validation);
    if (Object.keys(validation).length > 0) {
      const firstError = Object.values(validation).find(Boolean);
      setStatus({
        tone: 'error',
        message: firstError ?? 'Fix the highlighted fields first.',
      });
      return null;
    }
    return config;
  };

  const handleLoadModels = async () => {
    if (loadingModels || testing || saving) return;

    const config = validateCurrent(false);
    if (!config) return;

    setLoadingModels(true);
    setStatus(null);

    try {
      const nextModels = await listLlmModels(config);
      setModels(nextModels);
      setShowAllModels(false);
      setStatus({
        tone: 'success',
        message:
          nextModels.length > 0
            ? `Connected. Found ${nextModels.length} model${
                nextModels.length === 1 ? '' : 's'
              }. Tap one to use it.`
            : 'Connected, but the server reports no models. Install or load a model first.',
      });
    } catch (reason: unknown) {
      setModels([]);
      setShowAllModels(false);
      setStatus({
        tone: 'error',
        message: errorMessage(reason, 'Could not load models from the server.'),
      });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleTestConnection = async () => {
    if (testing || loadingModels || saving) return;

    const config = validateCurrent(false);
    if (!config) return;

    setTesting(true);
    setStatus(null);

    try {
      const result = await testLlmConnection(config, { timeoutMs: 45_000 });
      setModels(result.models);
      setShowAllModels(false);

      if (result.modelTested) {
        const reply = (result.reply ?? '').replace(/\s+/g, ' ').trim();
        const preview =
          reply.length > 80 ? `${reply.slice(0, 77)}...` : reply;
        setStatus({
          tone: 'success',
          message: preview
            ? `Connected. ${result.modelTested} replied: ${preview}`
            : `Connected. ${result.modelTested} replied successfully.`,
        });
      } else if (result.models.length > 0) {
        setStatus({
          tone: 'success',
          message: `Connected. Found ${result.models.length} models. Choose one and test again to verify it.`,
        });
      } else {
        setStatus({
          tone: 'success',
          message:
            'Connected, but the server reports no models. Install or load a model first.',
        });
      }
    } catch (reason: unknown) {
      setStatus({
        tone: 'error',
        message: errorMessage(reason, 'Could not connect to the LLM server.'),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (saving) return;

    const config = validateCurrent(true);
    if (!config) return;

    setErrors({});
    setSaveError(null);
    setSaving(true);

    try {
      await saveLlmConfig(config);
      router.back();
    } catch (reason: unknown) {
      setSaveError(errorMessage(reason, 'Could not save Local LLM settings.'));
      setSaving(false);
    }
  };

  const confirmRemove = () => {
    Alert.alert(
      'Remove Local LLM settings?',
      'The server URL, password / API key, and model will be deleted from this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            if (saving) return;
            setSaving(true);
            clearLlmConfig()
              .then(() => {
                setForm(toForm(DEFAULT_LLM_CONFIG));
                setStored(false);
                setErrors({});
                setStatus(null);
                setModels([]);
                setShowAllModels(false);
                router.back();
              })
              .catch((reason: unknown) => {
                setSaveError(
                  errorMessage(reason, 'Could not remove Local LLM settings.'),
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
        <Text style={styles.loadErrorTitle}>Could not load Local LLM settings</Text>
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

  const providerInfo = llmProviderInfo(form.provider);
  const visibleModels = showAllModels
    ? models
    : models.slice(0, MODEL_PREVIEW_LIMIT);
  const busy = saving || testing || loadingModels;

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
          Connect Ollama or another OpenAI-compatible model server. Settings
          stay on this device and are used by Chat.
        </Text>

        <Text style={styles.sectionLabel}>Provider</Text>
        <View style={styles.providerRow}>
          {LLM_PROVIDERS.map((provider) => {
            const selected = form.provider === provider.id;
            return (
              <Pressable
                key={provider.id}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${provider.label} provider`}
                onPress={() => updateField('provider', provider.id)}
                style={({ pressed }) => [
                  styles.providerOption,
                  selected && styles.providerOptionSelected,
                  pressed && styles.providerOptionPressed,
                ]}>
                <View style={styles.providerTitleRow}>
                  <Text
                    style={[
                      styles.providerTitle,
                      selected && styles.providerTitleSelected,
                    ]}>
                    {provider.label}
                  </Text>
                  {selected ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={18}
                      color={colors.primary}
                    />
                  ) : null}
                </View>
                <Text style={styles.providerDescription}>
                  {provider.description}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionLabel}>Server</Text>
        <View style={styles.card}>
          <Field
            label="Server URL"
            value={form.baseUrl}
            onChangeText={(value) => updateField('baseUrl', value)}
            placeholder={providerInfo.urlPlaceholder}
            hint={providerInfo.urlHint}
            error={errors.baseUrl}
            keyboardType="url"
            maxLength={2048}
          />
          <View style={styles.divider} />
          <Field
            label="Password / API key (optional)"
            value={form.apiKey}
            onChangeText={(value) => updateField('apiKey', value)}
            placeholder="Leave blank if the server has no auth"
            hint="Sent as a Bearer token. Local servers without authentication can leave this blank."
            error={errors.apiKey}
            secureTextEntry={!showKey}
            maxLength={1024}
            accessibilityLabel="Password or API key"
            trailing={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  showKey ? 'Hide password or API key' : 'Show password or API key'
                }
                onPress={() => setShowKey((value) => !value)}
                hitSlop={8}
                style={styles.keyToggle}>
                <Ionicons
                  name={showKey ? 'eye-off-outline' : 'eye-outline'}
                  size={18}
                  color={colors.textMuted}
                />
              </Pressable>
            }
          />
          <View style={styles.divider} />
          <Field
            label="Model"
            value={form.model}
            onChangeText={(value) => updateField('model', value)}
            placeholder={providerInfo.modelPlaceholder}
            hint={providerInfo.modelHint}
            error={errors.model}
            maxLength={200}
          />
        </View>

        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Load available models from the server"
            disabled={busy}
            onPress={() => {
              void handleLoadModels();
            }}
            style={({ pressed }) => [
              styles.secondaryButton,
              busy && styles.buttonDisabled,
              pressed && !busy && styles.secondaryButtonPressed,
            ]}>
            {loadingModels ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Ionicons name="list-outline" size={16} color={colors.primary} />
            )}
            <Text style={styles.secondaryLabel}>Load models</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Test LLM connection"
            disabled={busy}
            onPress={() => {
              void handleTestConnection();
            }}
            style={({ pressed }) => [
              styles.secondaryButton,
              busy && styles.buttonDisabled,
              pressed && !busy && styles.secondaryButtonPressed,
            ]}>
            {testing ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Ionicons
                name="pulse-outline"
                size={16}
                color={colors.primary}
              />
            )}
            <Text style={styles.secondaryLabel}>Test connection</Text>
          </Pressable>
        </View>

        {status ? (
          <View
            style={[
              styles.statusBox,
              status.tone === 'error'
                ? styles.statusBoxError
                : styles.statusBoxSuccess,
            ]}>
            <Ionicons
              name={
                status.tone === 'error'
                  ? 'alert-circle-outline'
                  : 'checkmark-circle-outline'
              }
              size={18}
              color={
                status.tone === 'error' ? colors.danger : colors.success
              }
            />
            <Text
              style={[
                styles.statusText,
                status.tone === 'error'
                  ? styles.statusTextError
                  : styles.statusTextSuccess,
              ]}>
              {status.message}
            </Text>
          </View>
        ) : null}

        {models.length > 0 ? (
          <View style={styles.modelsCard}>
            <View style={styles.modelsHeader}>
              <Text style={styles.label}>Available models</Text>
              <Text style={styles.modelCount}>{models.length}</Text>
            </View>
            {visibleModels.map((model, index) => {
              const selected = modelMatches(form.model, model);
              return (
                <Pressable
                  key={model}
                  accessibilityRole="button"
                  accessibilityLabel={`Use model ${model}`}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setForm((prev) => ({ ...prev, model }));
                    setErrors((prev) => {
                      if (!('model' in prev)) return prev;
                      const next = { ...prev };
                      delete next.model;
                      return next;
                    });
                    setSaveError(null);
                    setStatus(null);
                  }}
                  style={({ pressed }) => [
                    styles.modelRow,
                    index < visibleModels.length - 1 && styles.modelDivider,
                    selected && styles.modelRowSelected,
                    pressed && styles.modelRowPressed,
                  ]}>
                  <Text
                    style={[
                      styles.modelName,
                      selected && styles.modelNameSelected,
                    ]}
                    numberOfLines={1}>
                    {model}
                  </Text>
                  {selected ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={18}
                      color={colors.primary}
                    />
                  ) : null}
                </Pressable>
              );
            })}
            {models.length > MODEL_PREVIEW_LIMIT ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  showAllModels ? 'Show fewer models' : 'Show all models'
                }
                onPress={() => setShowAllModels((value) => !value)}
                style={({ pressed }) => [
                  styles.showAllButton,
                  pressed && styles.buttonPressed,
                ]}>
                <Text style={styles.showAllLabel}>
                  {showAllModels
                    ? 'Show fewer'
                    : `Show all ${models.length}`}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.sectionLabel}>How it is used</Text>
        <View style={styles.card}>
          <Text style={styles.infoText}>
            Chat uses this local model first when the URL and model are valid.
            If it is not configured, Chat falls back to Cloudflare Workers AI.
            The same saved connection is available to other AI features in the
            app. Android builds allow HTTP so local network servers can be
            reached.
          </Text>
        </View>

        {saveError ? <Text style={styles.saveError}>{saveError}</Text> : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save Local LLM settings"
          disabled={busy}
          onPress={() => {
            void handleSave();
          }}
          style={({ pressed }) => [
            styles.saveButton,
            pressed && !busy && styles.saveButtonPressed,
            busy && styles.buttonDisabled,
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
            accessibilityLabel="Remove saved Local LLM settings"
            disabled={busy}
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
          Chat messages are kept in memory only and clear when the app
          restarts. The server URL, password / API key, and model are stored in
          the app&apos;s local database.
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
  providerRow: {
    gap: spacing.sm,
  },
  providerOption: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 2,
  },
  providerOptionSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  providerOptionPressed: {
    opacity: 0.8,
  },
  providerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  providerTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  providerTitleSelected: {
    color: colors.primary,
  },
  providerDescription: {
    fontSize: typography.caption,
    color: colors.textMuted,
    lineHeight: 17,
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
  field: {
    gap: 4,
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
  keyToggle: {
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
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  secondaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  secondaryButtonPressed: {
    backgroundColor: colors.primarySoft,
  },
  secondaryLabel: {
    color: colors.primary,
    fontSize: typography.caption,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  statusBoxSuccess: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  statusBoxError: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  statusText: {
    flex: 1,
    fontSize: typography.caption,
    lineHeight: 18,
  },
  statusTextSuccess: {
    color: colors.success,
  },
  statusTextError: {
    color: colors.danger,
  },
  modelsCard: {
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  modelsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.sm,
  },
  modelCount: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
  },
  modelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  modelDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  modelRowSelected: {
    backgroundColor: colors.primarySoft,
  },
  modelRowPressed: {
    opacity: 0.7,
  },
  modelName: {
    flex: 1,
    fontSize: typography.caption,
    color: colors.text,
  },
  modelNameSelected: {
    color: colors.primary,
    fontWeight: '700',
  },
  showAllButton: {
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  showAllLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primary,
  },
  infoText: {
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

import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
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
} from 'react-native';

import { useCurrency } from '@/features/settings/useCurrency';
import {
  addContribution,
  contributionsQuery,
  createGoal,
  getGoal,
  softDeleteContribution,
  softDeleteGoal,
  updateGoal,
} from '@/features/goals/repository';
import { toDateKey } from '@/lib/dates';
import {
  AMOUNT_ERROR_MESSAGES,
  formatAmountInput,
  parseAmountToMinor,
} from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

const EMOJI_OPTIONS = ['🎯', '🚨', '🏖️', '🚗', '🏠', '💍', '📱', '✈️', '🎓', '💼'];

export default function GoalFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEditing = !!id;

  if (isEditing) {
    return <GoalEditor goalId={id!} />;
  }
  return <GoalEditor goalId={null} />;
}

function GoalEditor({ goalId }: { goalId: string | null }) {
  const preferredCurrency = useCurrency();
  const [loading, setLoading] = useState(!!goalId);
  const [loaded, setLoaded] = useState(false);
  const [currency, setCurrency] = useState<string>(preferredCurrency);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [isEmergency, setIsEmergency] = useState(false);
  const [emoji, setEmoji] = useState('🎯');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Load existing goal once on mount.
  useEffect(() => {
    if (!goalId || loaded) return;
    let cancelled = false;
    void getGoal(goalId).then((goal) => {
      if (cancelled) return;
      if (goal) {
        setName(goal.name);
        setTarget(formatAmountInput(goal.targetMinor));
        setCurrency(goal.currency);
        setEmoji(goal.emoji);
        setIsEmergency(goal.isEmergency ?? false);
      }
      setLoading(false);
      setLoaded(true);
    });
    return () => { cancelled = true; };
  }, [goalId, loaded]);

  const { data: contributionData } = useLiveQuery(
    contributionsQuery(goalId ?? ''),
    [goalId ?? ''],
  );
  const contributions = goalId ? (contributionData ?? []) : [];

  const [contributionAmount, setContributionAmount] = useState('');
  const [contributing, setContributing] = useState(false);

  const handleSave = async () => {
    if (saving) return;
    if (!name.trim()) {
      setError('Give your goal a name.');
      return;
    }
    const parsed = parseAmountToMinor(target);
    if (!parsed.ok) {
      setError(AMOUNT_ERROR_MESSAGES[parsed.error]);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      if (goalId) {
        await updateGoal(goalId, {
          name,
          targetMinor: parsed.amountMinor,
          currency,
          emoji,
          isEmergency,
        });
      } else {
        await createGoal({
          name,
          targetMinor: parsed.amountMinor,
          currency,
          emoji,
          isEmergency,
        });
      }
      router.back();
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not save goal.',
      );
      setSaving(false);
    }
  };

  const confirmDelete = () => {
    if (!goalId) return;
    Alert.alert(
      'Delete this goal?',
      `“${name}” and its contributions will be removed. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void softDeleteGoal(goalId)
              .then(() => router.back())
              .catch(() => {
                Alert.alert('Could not delete goal', 'Please try again.');
              });
          },
        },
      ],
    );
  };

  const handleContribute = async () => {
    if (!goalId || contributing) return;
    const parsed = parseAmountToMinor(contributionAmount);
    if (!parsed.ok) {
      setError(AMOUNT_ERROR_MESSAGES[parsed.error]);
      return;
    }
    setError(null);
    setContributing(true);
    try {
      await addContribution(
        goalId,
        parsed.amountMinor,
        toDateKey(new Date()),
      );
      setContributionAmount('');
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not add contribution.',
      );
    } finally {
      setContributing(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const savedMinor = contributions.reduce((sum, c) => sum + c.amountMinor, 0);

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{goalId ? 'Edit goal' : 'New savings goal'}</Text>

        <Text style={styles.label}>Icon</Text>
        <View style={styles.emojiRow}>
          {EMOJI_OPTIONS.map((e) => (
            <Pressable
              key={e}
              accessibilityRole="button"
              accessibilityState={{ selected: emoji === e }}
              onPress={() => setEmoji(e)}
              style={[
                styles.emojiChip,
                emoji === e && styles.emojiChipSelected,
              ]}>
              <Text style={styles.emojiText}>{e}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Goal name</Text>
        <TextInput
          value={name}
          onChangeText={(v) => { setName(v); if (error) setError(null); }}
          placeholder="Emergency fund, Trip to Japan…"
          placeholderTextColor={colors.textMuted}
          maxLength={60}
          style={styles.textInput}
          accessibilityLabel="Goal name"
        />

        <Text style={styles.label}>Target amount ({currency})</Text>
        <TextInput
          value={target}
          onChangeText={(v) => { setTarget(v); if (error) setError(null); }}
          placeholder="0.00"
          placeholderTextColor={colors.border}
          keyboardType="decimal-pad"
          maxLength={12}
          style={styles.amountInput}
          accessibilityLabel={`Target amount in ${currency}`}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ checked: isEmergency }}
          onPress={() => setIsEmergency(!isEmergency)}
          style={({ pressed }) => [
            styles.checkRow,
            pressed && styles.checkRowPressed,
          ]}>
          <View style={[styles.checkbox, isEmergency && styles.checkboxChecked]}>
            {isEmergency ? (
              <Ionicons name="checkmark" size={14} color={colors.white} />
            ) : null}
          </View>
          <View style={styles.checkText}>
            <Text style={styles.checkLabel}>This is my emergency fund</Text>
            <Text style={styles.checkHint}>
              A common target is 3–6 months of expenses.
            </Text>
          </View>
        </Pressable>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={() => { void handleSave(); }}
          style={({ pressed }) => [
            styles.saveButton,
            pressed && styles.saveButtonPressed,
            saving && styles.saveButtonDisabled,
          ]}>
          <Text style={styles.saveLabel}>
            {saving ? 'Saving…' : goalId ? 'Update goal' : 'Create goal'}
          </Text>
        </Pressable>

        {goalId ? (
          <>
            <Text style={styles.sectionTitle}>Contributions</Text>
            <View style={styles.card}>
              <Text style={styles.savedLabel}>
                Saved so far:{' '}
                <Text style={styles.savedValue}>
                  {formatAmountInput(savedMinor)} {currency}
                </Text>
              </Text>
              <View style={styles.contributeRow}>
                <TextInput
                  value={contributionAmount}
                  onChangeText={setContributionAmount}
                  placeholder="Amount to add"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                  maxLength={12}
                  style={styles.contributeInput}
                  accessibilityLabel="Contribution amount"
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={contributing}
                  onPress={() => { void handleContribute(); }}
                  style={({ pressed }) => [
                    styles.contributeButton,
                    pressed && styles.contributeButtonPressed,
                    contributing && styles.contributeButtonDisabled,
                  ]}>
                  <Text style={styles.contributeLabel}>
                    {contributing ? '…' : 'Add'}
                  </Text>
                </Pressable>
              </View>

              {contributions.map((c) => (
                <View key={c.id} style={styles.contributionRow}>
                  <Text style={styles.contributionDate}>
                    {c.occurredOn}
                  </Text>
                  <Text style={styles.contributionAmount}>
                    {formatAmountInput(c.amountMinor)} {currency}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Delete contribution"
                    hitSlop={8}
                    onPress={() => {
                      void softDeleteContribution(c.id);
                    }}>
                    <Ionicons name="trash-outline" size={16} color={colors.danger} />
                  </Pressable>
                </View>
              ))}
            </View>

            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={confirmDelete}
              style={({ pressed }) => [
                styles.deleteButton,
                pressed && styles.deleteButtonPressed,
              ]}>
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
              <Text style={styles.deleteLabel}>Delete goal</Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  title: {
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },
  label: {
    marginTop: spacing.lg,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  emojiRow: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  emojiChip: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  emojiText: { fontSize: 22 },
  textInput: {
    marginTop: spacing.xs,
    paddingVertical: spacing.sm,
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  amountInput: {
    marginTop: spacing.xs,
    paddingVertical: spacing.sm,
    fontSize: 36,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },
  checkRow: {
    marginTop: spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  checkRowPressed: { opacity: 0.7 },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  checkText: { flex: 1, gap: 2 },
  checkLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  checkHint: {
    fontSize: typography.caption,
    color: colors.textMuted,
    lineHeight: 18,
  },
  errorText: {
    marginTop: spacing.md,
    color: colors.danger,
    fontSize: typography.caption,
  },
  saveButton: {
    marginTop: spacing.xxl,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  saveButtonPressed: { backgroundColor: '#4338CA' },
  saveButtonDisabled: { opacity: 0.6 },
  saveLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  sectionTitle: {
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
  },
  savedLabel: {
    fontSize: typography.body,
    color: colors.textMuted,
  },
  savedValue: {
    fontWeight: '800',
    color: colors.text,
  },
  contributeRow: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  contributeInput: {
    flex: 1,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.background,
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  contributeButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  contributeButtonPressed: { opacity: 0.7 },
  contributeButtonDisabled: { opacity: 0.6 },
  contributeLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  contributionRow: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  contributionDate: {
    flex: 1,
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  contributionAmount: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  deleteButton: {
    marginTop: spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  deleteButtonPressed: { backgroundColor: '#FEE2E2' },
  deleteLabel: {
    color: colors.danger,
    fontSize: typography.body,
    fontWeight: '600',
  },
});

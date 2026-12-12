import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { extractLastGrapheme } from '@/features/categories/emoji';
import type { CategoryInput } from '@/features/categories/repository';
import { colors, radius, spacing, typography } from '@/ui/theme';

const EMOJI_OPTIONS = [
  '🍔',
  '🚌',
  '🧾',
  '🛍️',
  '💊',
  '🎉',
  '🏠',
  '📚',
  '🏷️',
  '☕',
  '✈️',
  '🎁',
  '💼',
  '🐾',
  '🎬',
  '⛽',
];

const COLOR_OPTIONS = [
  '#F97316',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#10B981',
  '#F59E0B',
  '#14B8A6',
  '#6366F1',
  '#64748B',
  '#EF4444',
  '#84CC16',
  '#0EA5E9',
];

interface CategoryFormProps {
  initial?: CategoryInput;
  submitLabel: string;
  onSubmit: (input: CategoryInput) => Promise<void>;
  onDelete?: () => void;
}

export function CategoryForm({
  initial,
  submitLabel,
  onSubmit,
  onDelete,
}: CategoryFormProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [emoji, setEmoji] = useState(initial?.emoji ?? EMOJI_OPTIONS[0]);
  const [customEmoji, setCustomEmoji] = useState(() =>
    initial && !EMOJI_OPTIONS.includes(initial.emoji) ? initial.emoji : '',
  );
  const [color, setColor] = useState(initial?.color ?? COLOR_OPTIONS[0]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const colorOptions =
    initial && !COLOR_OPTIONS.includes(initial.color)
      ? [initial.color, ...COLOR_OPTIONS]
      : COLOR_OPTIONS;

  const handleSave = async () => {
    if (saving) {
      return;
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Give the category a name.');
      return;
    }

    setError(null);
    setSaving(true);

    try {
      await onSubmit({ name: trimmedName, emoji, color });
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not save category',
      );
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <View style={styles.preview}>
          <View
            style={[styles.previewEmojiCircle, { backgroundColor: `${color}1A` }]}>
            <Text style={styles.previewEmoji}>{emoji}</Text>
          </View>
          <View style={styles.previewBody}>
            <Text style={styles.previewLabel}>Preview</Text>
            <Text style={styles.previewName} numberOfLines={1}>
              {name.trim() || 'Category name'}
            </Text>
          </View>
        </View>

        <Text style={styles.sectionLabel}>Name</Text>
        <TextInput
          autoFocus
          value={name}
          onChangeText={(value) => {
            setName(value);
            if (error) {
              setError(null);
            }
          }}
          placeholder="e.g. Groceries"
          placeholderTextColor={colors.textMuted}
          maxLength={30}
          style={styles.nameInput}
          returnKeyType="done"
          accessibilityLabel="Category name"
        />
        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <Text style={styles.sectionLabel}>Emoji</Text>
        <View style={styles.optionGrid}>
          {EMOJI_OPTIONS.map((option) => {
            const selected = emoji === option && !customEmoji;

            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityLabel={`Emoji ${option}`}
                accessibilityState={{ selected }}
                onPress={() => {
                  setEmoji(option);
                  setCustomEmoji('');
                }}
                style={[
                  styles.emojiOption,
                  {
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected
                      ? colors.primarySoft
                      : colors.surface,
                  },
                ]}>
                <Text style={styles.emojiOptionText}>{option}</Text>
              </Pressable>
            );
          })}
        </View>
        <View
          style={[
            styles.customEmojiRow,
            customEmoji ? styles.customEmojiRowActive : null,
          ]}>
          <Text style={styles.customEmojiLabel}>Or custom emoji</Text>
          <TextInput
            value={customEmoji}
            onChangeText={(value) => {
              const next = extractLastGrapheme(value);
              setCustomEmoji(next);
              if (next) {
                setEmoji(next);
              }
            }}
            placeholder="😊"
            placeholderTextColor={colors.textMuted}
            style={styles.customEmojiInput}
            accessibilityLabel="Custom emoji"
            returnKeyType="done"
          />
        </View>

        <Text style={styles.sectionLabel}>Color</Text>
        <View style={styles.optionGrid}>
          {colorOptions.map((option) => {
            const selected = color === option;

            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityLabel={`Color ${option}`}
                accessibilityState={{ selected }}
                onPress={() => setColor(option)}
                style={[
                  styles.colorOption,
                  { backgroundColor: option },
                  selected && styles.colorOptionSelected,
                ]}>
                {selected ? (
                  <Ionicons name="checkmark" size={18} color={colors.white} />
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={() => {
            void handleSave();
          }}
          style={({ pressed }) => [
            styles.saveButton,
            pressed && styles.saveButtonPressed,
            saving && styles.saveButtonDisabled,
          ]}>
          <Text style={styles.saveLabel}>
            {saving ? 'Saving…' : submitLabel}
          </Text>
        </Pressable>

        {onDelete ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete category"
            disabled={saving}
            onPress={onDelete}
            style={({ pressed }) => [
              styles.deleteButton,
              pressed && styles.deleteButtonPressed,
            ]}>
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
            <Text style={styles.deleteLabel}>Delete category</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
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
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  previewEmojiCircle: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewEmoji: {
    fontSize: 26,
  },
  previewBody: {
    flex: 1,
    gap: 2,
  },
  previewLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  previewName: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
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
  nameInput: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    fontSize: typography.body,
    color: colors.text,
  },
  errorText: {
    marginTop: spacing.sm,
    color: colors.danger,
    fontSize: typography.caption,
  },
  optionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  emojiOption: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiOptionText: {
    fontSize: 22,
  },
  customEmojiRow: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  customEmojiRowActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  customEmojiLabel: {
    fontSize: typography.body,
    color: colors.text,
  },
  customEmojiInput: {
    minWidth: 52,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    fontSize: 22,
    textAlign: 'center',
    color: colors.text,
  },
  colorOption: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorOptionSelected: {
    borderWidth: 3,
    borderColor: colors.white,
    elevation: 3,
  },
  saveButton: {
    marginTop: spacing.xxl,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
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
  deleteButton: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  deleteButtonPressed: {
    backgroundColor: '#FEE2E2',
  },
  deleteLabel: {
    color: colors.danger,
    fontSize: typography.body,
    fontWeight: '600',
  },
});

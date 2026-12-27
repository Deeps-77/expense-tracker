import Ionicons from '@/ui/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing, typography } from '@/ui/theme';

import type { PinLength } from './pinRules';

interface PinPadProps {
  length: PinLength;
  value: string;
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  disabled?: boolean;
  message?: string | null;
  messageTone?: 'muted' | 'error';
  helperText?: string | null;
}

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

/**
 * Masked PIN display plus the custom numeric keypad shared by unlock, setup,
 * and Settings checks. Input is intentionally never shown as plain digits.
 */
export function PinPad({
  length,
  value,
  onDigit,
  onBackspace,
  disabled = false,
  message,
  messageTone = 'muted',
  helperText,
}: PinPadProps) {
  const filled = Math.min(value.length, length);

  return (
    <View style={styles.container}>
      <View
        accessible
        accessibilityLabel={`${filled} of ${length} digits entered`}
        style={styles.dots}
        accessibilityElementsHidden>
        {Array.from({ length }, (_, index) => (
          <View
            key={index}
            style={[
              styles.dot,
              index < filled && styles.dotFilled,
              messageTone === 'error' && message ? styles.dotError : null,
            ]}
          />
        ))}
      </View>

      <View style={styles.messageArea}>
        {message ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[
              styles.message,
              messageTone === 'error' && styles.messageError,
            ]}>
            {message}
          </Text>
        ) : null}
      </View>

      <View style={styles.keypad}>
        {KEYPAD_ROWS.map((row) => (
          <View key={row.join('')} style={styles.keyRow}>
            {row.map((digit) => (
              <PinKey
                key={digit}
                label={digit}
                onPress={() => onDigit(digit)}
                disabled={disabled}
              />
            ))}
          </View>
        ))}
        <View style={styles.keyRow}>
          <View style={styles.keySpacer} />
          <PinKey
            label="0"
            onPress={() => onDigit('0')}
            disabled={disabled}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete digit"
            disabled={disabled || value.length === 0}
            onPress={onBackspace}
            style={({ pressed }) => [
              styles.key,
              styles.backspaceKey,
              pressed && !disabled && value.length > 0 && styles.keyPressed,
              (disabled || value.length === 0) && styles.keyDisabled,
            ]}>
            <Ionicons
              name="backspace-outline"
              size={24}
              color={colors.textMuted}
            />
          </Pressable>
        </View>
      </View>

      {helperText ? <Text style={styles.helperText}>{helperText}</Text> : null}
    </View>
  );
}

interface PinKeyProps {
  label: string;
  onPress: () => void;
  disabled: boolean;
}

function PinKey({ label, onPress, disabled }: PinKeyProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.key,
        pressed && !disabled && styles.keyPressed,
        disabled && styles.keyDisabled,
      ]}>
      <Text style={styles.keyLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    width: '100%',
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    minHeight: 28,
    marginTop: spacing.md,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.textMuted,
    backgroundColor: 'transparent',
  },
  dotFilled: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  dotError: {
    borderColor: colors.danger,
  },
  messageArea: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  message: {
    fontSize: typography.caption,
    lineHeight: 18,
    color: colors.textMuted,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  messageError: {
    color: colors.danger,
  },
  keypad: {
    alignItems: 'center',
    gap: spacing.md,
  },
  keyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  key: {
    width: 76,
    height: 58,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  keySpacer: {
    width: 76,
    height: 58,
  },
  backspaceKey: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
  },
  keyPressed: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryMuted,
  },
  keyDisabled: {
    opacity: 0.45,
  },
  keyLabel: {
    fontSize: 24,
    fontWeight: '600',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  helperText: {
    marginTop: spacing.lg,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
    textAlign: 'center',
    paddingHorizontal: spacing.md,
  },
});

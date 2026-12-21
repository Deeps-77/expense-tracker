import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { setCurrencySetting } from '@/features/settings/repository';
import { useCurrency } from '@/features/settings/useCurrency';
import { CURRENCY_OPTIONS, type CurrencyCode } from '@/lib/constants';
import { colors, radius, spacing, typography } from '@/ui/theme';

export default function CurrencyScreen() {
  const currency = useCurrency();
  const [saving, setSaving] = useState<CurrencyCode | null>(null);

  const choose = async (code: CurrencyCode) => {
    if (saving || code === currency) {
      return;
    }

    setSaving(code);
    try {
      await setCurrencySetting(code);
      router.back();
    } catch (reason: unknown) {
      Alert.alert(
        'Could not change currency',
        reason instanceof Error ? reason.message : 'Please try again.',
      );
      setSaving(null);
    }
  };

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      <View style={styles.card}>
        {CURRENCY_OPTIONS.map((option, index) => {
          const selected = currency === option.code;
          const busy = saving === option.code;

          return (
            <Pressable
              key={option.code}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled: saving !== null }}
              accessibilityLabel={`${option.name} (${option.code})`}
              disabled={saving !== null}
              onPress={() => {
                void choose(option.code);
              }}
              style={({ pressed }) => [
                styles.row,
                index < CURRENCY_OPTIONS.length - 1 && styles.rowDivider,
                selected && styles.rowSelected,
                pressed && styles.rowPressed,
              ]}>
              <View
                style={[
                  styles.symbolCircle,
                  selected && styles.symbolCircleSelected,
                ]}>
                <Text
                  style={[styles.symbol, selected && styles.symbolSelected]}>
                  {option.symbol}
                </Text>
              </View>
              <View style={styles.optionBody}>
                <Text
                  style={[
                    styles.optionName,
                    selected && styles.optionNameSelected,
                  ]}>
                  {option.name}
                </Text>
                <Text style={styles.optionCode}>{option.code}</Text>
              </View>
              {busy ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : selected ? (
                <Ionicons
                  name="checkmark-circle"
                  size={22}
                  color={colors.primary}
                />
              ) : (
                <Ionicons
                  name="ellipse-outline"
                  size={22}
                  color={colors.border}
                />
              )}
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.footnote}>
        New expenses use this currency. Existing expenses keep the currency
        they were saved in.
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
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowSelected: {
    backgroundColor: colors.primarySoft,
  },
  rowPressed: {
    opacity: 0.6,
  },
  symbolCircle: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  symbolCircleSelected: {
    backgroundColor: colors.white,
  },
  symbol: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
  },
  symbolSelected: {
    color: colors.primary,
  },
  optionBody: {
    flex: 1,
    gap: 2,
  },
  optionName: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  optionNameSelected: {
    color: colors.primary,
    fontWeight: '700',
  },
  optionCode: {
    fontSize: typography.caption,
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});

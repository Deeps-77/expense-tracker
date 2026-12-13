import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { asc, isNull } from 'drizzle-orm';
import { router } from 'expo-router';
import { useMemo } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { db } from '@/db/client';
import { categories } from '@/db/schema';
import { colors, radius, spacing, typography } from '@/ui/theme';

export default function CategoriesScreen() {
  const { data, error } = useLiveQuery(
    db
      .select()
      .from(categories)
      .where(isNull(categories.deletedAt))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
  );

  const rows = useMemo(() => data ?? [], [data]);

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/category-form')}
        style={({ pressed }) => [
          styles.addRow,
          pressed && styles.addRowPressed,
        ]}>
        <View style={styles.addIcon}>
          <Ionicons name="add" size={22} color={colors.primary} />
        </View>
        <Text style={styles.addLabel}>New category</Text>
      </Pressable>

      <Text style={styles.sectionLabel}>
        {rows.length} {rows.length === 1 ? 'category' : 'categories'}
      </Text>

      {error ? <Text style={styles.errorText}>{error.message}</Text> : null}

      <View style={styles.card}>
        {rows.map((category, index) => (
          <Pressable
            key={category.id}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${category.name}`}
            onPress={() =>
              router.push({
                pathname: '/category-form',
                params: { id: category.id },
              })
            }
            style={({ pressed }) => [
              styles.row,
              index < rows.length - 1 && styles.rowDivider,
              pressed && styles.rowPressed,
            ]}>
            <View
              style={[
                styles.emojiCircle,
                { backgroundColor: `${category.color}1A` },
              ]}>
              <Text style={styles.emoji}>{category.emoji}</Text>
            </View>
            <Text style={styles.name}>{category.name}</Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>
        ))}
      </View>

      <Text style={styles.footnote}>
        Deleting a category hides it from the add-expense screen. Existing
        expenses keep their label, and deletes are soft so a future sync can
        replicate them.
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
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    padding: spacing.md,
  },
  addRowPressed: {
    backgroundColor: colors.primarySoft,
  },
  addIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.primary,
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
  errorText: {
    marginBottom: spacing.sm,
    color: colors.danger,
    fontSize: typography.caption,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowPressed: {
    opacity: 0.6,
  },
  emojiCircle: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoji: {
    fontSize: 20,
  },
  name: {
    flex: 1,
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});

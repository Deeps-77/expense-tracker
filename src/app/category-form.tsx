import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { and, eq, isNull } from 'drizzle-orm';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { db } from '@/db/client';
import { categories } from '@/db/schema';
import { CategoryForm } from '@/features/categories/CategoryForm';
import {
  createCategory,
  softDeleteCategory,
  updateCategory,
  type CategoryInput,
} from '@/features/categories/repository';
import { colors, spacing, typography } from '@/ui/theme';

export default function CategoryFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const categoryId = id ?? null;

  const { data, error } = useLiveQuery(
    db
      .select()
      .from(categories)
      .where(
        and(
          eq(categories.id, categoryId ?? ''),
          isNull(categories.deletedAt),
        ),
      )
      .limit(1),
    [categoryId],
  );

  const category = data?.[0];

  const handleSubmit = async (input: CategoryInput) => {
    if (categoryId) {
      await updateCategory(categoryId, input);
    } else {
      await createCategory(input);
    }
    router.back();
  };

  const confirmDelete = () => {
    if (!categoryId) {
      return;
    }

    Alert.alert(
      'Delete category?',
      'Existing expenses keep this category, but it will no longer be available for new expenses.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void softDeleteCategory(categoryId)
              .then(() => router.back())
              .catch((reason: unknown) => {
                Alert.alert(
                  'Could not delete category',
                  reason instanceof Error ? reason.message : 'Please try again.',
                );
              });
          },
        },
      ],
    );
  };

  let content;

  if (!categoryId) {
    content = (
      <CategoryForm submitLabel="Add category" onSubmit={handleSubmit} />
    );
  } else if (error) {
    content = (
      <View style={styles.centered}>
        <Text style={styles.title}>Could not load category</Text>
        <Text style={styles.body}>{error.message}</Text>
      </View>
    );
  } else if (data === undefined) {
    content = (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  } else if (!category) {
    content = (
      <View style={styles.centered}>
        <Text style={styles.title}>Category not found</Text>
        <Text style={styles.body}>It may have been deleted.</Text>
      </View>
    );
  } else {
    content = (
      <CategoryForm
        key={category.id}
        initial={{
          name: category.name,
          emoji: category.emoji,
          color: category.color,
        }}
        submitLabel="Save changes"
        onSubmit={handleSubmit}
        onDelete={confirmDelete}
      />
    );
  }

  return (
    <>
      <Stack.Screen
        options={{ title: categoryId ? 'Edit category' : 'New category' }}
      />
      {content}
    </>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  title: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  body: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
});

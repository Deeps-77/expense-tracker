import { and, asc, eq, isNull, max } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import { categories, type Category } from '@/db/schema';

export interface CategoryInput {
  name: string;
  emoji: string;
  color: string;
}

/**
 * Default categories use stable IDs so seeding is idempotent on every launch:
 * INSERT … ON CONFLICT DO NOTHING. A soft-deleted category keeps its ID and
 * will not be recreated.
 */
export const DEFAULT_CATEGORIES = [
  { id: 'cat_food', name: 'Food & Drink', emoji: '🍔', color: '#F97316' },
  { id: 'cat_transport', name: 'Transport', emoji: '🚌', color: '#3B82F6' },
  { id: 'cat_bills', name: 'Bills', emoji: '🧾', color: '#8B5CF6' },
  { id: 'cat_shopping', name: 'Shopping', emoji: '🛍️', color: '#EC4899' },
  { id: 'cat_health', name: 'Health', emoji: '💊', color: '#10B981' },
  { id: 'cat_fun', name: 'Fun', emoji: '🎉', color: '#F59E0B' },
  { id: 'cat_home', name: 'Home', emoji: '🏠', color: '#14B8A6' },
  { id: 'cat_education', name: 'Education', emoji: '📚', color: '#6366F1' },
  { id: 'cat_salary', name: 'Salary', emoji: '💰', color: '#059669' },
  { id: 'cat_interest', name: 'Interest', emoji: '🏦', color: '#0EA5E9' },
  { id: 'cat_gift', name: 'Gifts', emoji: '🎁', color: '#EC4899' },
  { id: 'cat_other', name: 'Other', emoji: '🏷️', color: '#64748B' },
] as const;

export async function seedDefaultCategories(): Promise<void> {
  const now = Date.now();
  await db
    .insert(categories)
    .values(
      DEFAULT_CATEGORIES.map((category, index) => ({
        id: category.id,
        name: category.name,
        emoji: category.emoji,
        color: category.color,
        sortOrder: index,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing();
}

export function categoriesQuery() {
  return db
    .select()
    .from(categories)
    .where(isNull(categories.deletedAt))
    .orderBy(asc(categories.sortOrder), asc(categories.name));
}

export async function listCategories(): Promise<Category[]> {
  return categoriesQuery();
}

export async function getCategoryById(id: string): Promise<Category | null> {
  const [row] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, id), isNull(categories.deletedAt)))
    .limit(1);

  return row ?? null;
}

export async function createCategory(input: CategoryInput): Promise<string> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Category name is required');
  }

  const [highest] = await db
    .select({ sortOrder: max(categories.sortOrder) })
    .from(categories);
  const now = Date.now();
  const id = randomUUID();

  await db.insert(categories).values({
    id,
    name,
    emoji: input.emoji,
    color: input.color,
    sortOrder: (highest?.sortOrder ?? -1) + 1,
    createdAt: now,
    updatedAt: now,
  });

  return id;
}

export async function updateCategory(
  id: string,
  input: CategoryInput,
): Promise<void> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Category name is required');
  }

  await db
    .update(categories)
    .set({
      name,
      emoji: input.emoji,
      color: input.color,
      updatedAt: Date.now(),
    })
    .where(eq(categories.id, id));
}

/**
 * Soft-deletes a category. Existing transactions keep their `category_id`
 * and still show the old name; the category just disappears from pickers.
 */
export async function softDeleteCategory(id: string): Promise<void> {
  const now = Date.now();
  await db
    .update(categories)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(categories.id, id));
}

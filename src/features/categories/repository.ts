import { asc, isNull } from 'drizzle-orm';

import { db } from '@/db/client';
import { categories, type Category } from '@/db/schema';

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

export async function listCategories(): Promise<Category[]> {
  return db
    .select()
    .from(categories)
    .where(isNull(categories.deletedAt))
    .orderBy(asc(categories.sortOrder), asc(categories.name));
}

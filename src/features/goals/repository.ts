import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import { goalContributions, savingsGoals, type SavingsGoal } from '@/db/schema';

export interface GoalWithProgress {
  id: string;
  name: string;
  targetMinor: number;
  currency: string;
  accountId: string | null;
  targetDate: string | null;
  isEmergency: boolean;
  emoji: string;
  color: string;
  status: SavingsGoal['status'];
  savedMinor: number;
  createdAt: number;
  updatedAt: number;
}

/** All goals with their contributed total, newest first. */
export function goalsQuery() {
  return db
    .select({
      id: savingsGoals.id,
      name: savingsGoals.name,
      targetMinor: savingsGoals.targetMinor,
      currency: savingsGoals.currency,
      accountId: savingsGoals.accountId,
      targetDate: savingsGoals.targetDate,
      isEmergency: savingsGoals.isEmergency,
      emoji: savingsGoals.emoji,
      color: savingsGoals.color,
      status: savingsGoals.status,
      savedMinor: sql<number>`COALESCE(SUM(${goalContributions.amountMinor}), 0)`.mapWith(Number),
      createdAt: savingsGoals.createdAt,
      updatedAt: savingsGoals.updatedAt,
    })
    .from(savingsGoals)
    .leftJoin(
      goalContributions,
      and(
        eq(goalContributions.goalId, savingsGoals.id),
        isNull(goalContributions.deletedAt),
      ),
    )
    .where(isNull(savingsGoals.deletedAt))
    .groupBy(savingsGoals.id)
    .orderBy(desc(savingsGoals.updatedAt));
}

export async function getGoal(goalId: string): Promise<SavingsGoal | null> {
  const [row] = await db
    .select()
    .from(savingsGoals)
    .where(and(eq(savingsGoals.id, goalId), isNull(savingsGoals.deletedAt)))
    .limit(1);
  return row ?? null;
}

export async function createGoal(input: {
  name: string;
  targetMinor: number;
  currency: string;
  accountId?: string | null;
  targetDate?: string | null;
  isEmergency?: boolean;
  emoji?: string;
  color?: string;
}): Promise<string> {
  if (!Number.isSafeInteger(input.targetMinor) || input.targetMinor <= 0) {
    throw new Error('Target must be a positive amount.');
  }
  const id = randomUUID();
  const now = Date.now();
  await db.insert(savingsGoals).values({
    id,
    name: input.name.trim(),
    targetMinor: input.targetMinor,
    currency: input.currency,
    accountId: input.accountId ?? null,
    targetDate: input.targetDate ?? null,
    isEmergency: input.isEmergency ?? false,
    emoji: input.emoji ?? '🎯',
    color: input.color ?? '#0EA5E9',
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export async function updateGoal(
  goalId: string,
  input: {
    name?: string;
    targetMinor?: number;
    currency?: string;
    accountId?: string | null;
    targetDate?: string | null;
    isEmergency?: boolean;
    emoji?: string;
    color?: string;
    status?: SavingsGoal['status'];
  },
): Promise<void> {
  if (
    input.targetMinor != null &&
    (!Number.isSafeInteger(input.targetMinor) || input.targetMinor <= 0)
  ) {
    throw new Error('Target must be a positive amount.');
  }
  await db
    .update(savingsGoals)
    .set({
      ...(input.name != null ? { name: input.name.trim() } : {}),
      ...(input.targetMinor != null ? { targetMinor: input.targetMinor } : {}),
      ...(input.currency != null ? { currency: input.currency } : {}),
      ...(input.accountId !== undefined ? { accountId: input.accountId } : {}),
      ...(input.targetDate !== undefined ? { targetDate: input.targetDate } : {}),
      ...(input.isEmergency != null ? { isEmergency: input.isEmergency } : {}),
      ...(input.emoji != null ? { emoji: input.emoji } : {}),
      ...(input.color != null ? { color: input.color } : {}),
      ...(input.status != null ? { status: input.status } : {}),
      updatedAt: Date.now(),
    })
    .where(eq(savingsGoals.id, goalId));
}

export async function softDeleteGoal(goalId: string): Promise<void> {
  const now = Date.now();
  await db.transaction(async (tx) => {
    await tx
      .update(savingsGoals)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(savingsGoals.id, goalId));
    await tx
      .update(goalContributions)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(goalContributions.goalId, goalId));
  });
}

/** Contributions for a single goal, newest first. */
export function contributionsQuery(goalId: string) {
  return db
    .select()
    .from(goalContributions)
    .where(
      and(
        eq(goalContributions.goalId, goalId),
        isNull(goalContributions.deletedAt),
      ),
    )
    .orderBy(desc(goalContributions.occurredOn), desc(goalContributions.createdAt));
}

export async function addContribution(
  goalId: string,
  amountMinor: number,
  occurredOn: string,
  note?: string | null,
): Promise<string> {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Contribution must be a positive amount.');
  }
  const id = randomUUID();
  const now = Date.now();
  await db.insert(goalContributions).values({
    id,
    goalId,
    amountMinor,
    occurredOn,
    note: note?.trim() || null,
    createdAt: now,
    updatedAt: now,
  });
  // Bump goal status if fully funded.
  const rows = await goalsQuery();
  const goal = rows.find((g) => g.id === goalId);
  if (goal && goal.savedMinor >= goal.targetMinor && goal.status === 'active') {
    await db
      .update(savingsGoals)
      .set({ status: 'achieved', updatedAt: now })
      .where(eq(savingsGoals.id, goalId));
  }
  return id;
}

export async function softDeleteContribution(contributionId: string): Promise<void> {
  const now = Date.now();
  await db
    .update(goalContributions)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(goalContributions.id, contributionId));
}

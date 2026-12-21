import { useLocalSearchParams } from 'expo-router';

import { BudgetForm } from '@/features/budgets/BudgetForm';
import { currentMonthKey, isMonthKey } from '@/lib/dates';

export default function BudgetScreen() {
  const { month, accountId } = useLocalSearchParams<{
    month?: string;
    accountId?: string;
  }>();
  const initialMonthKey = isMonthKey(month) ? month : currentMonthKey();
  const initialAccountId =
    typeof accountId === 'string' && accountId.length > 0 ? accountId : null;

  return (
    <BudgetForm
      key={`${initialMonthKey}:${initialAccountId ?? 'all'}`}
      initialMonthKey={initialMonthKey}
      initialAccountId={initialAccountId}
    />
  );
}

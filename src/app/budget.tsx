import { useLocalSearchParams } from 'expo-router';

import { BudgetForm } from '@/features/budgets/BudgetForm';
import { currentMonthKey, isMonthKey } from '@/lib/dates';

export default function BudgetScreen() {
  const { month } = useLocalSearchParams<{ month?: string }>();
  const initialMonthKey = isMonthKey(month) ? month : currentMonthKey();

  return (
    <BudgetForm key={initialMonthKey} initialMonthKey={initialMonthKey} />
  );
}

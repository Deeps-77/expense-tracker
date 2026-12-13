import { router } from 'expo-router';

import { useCurrency } from '@/features/settings/useCurrency';
import { addTransaction } from '@/features/transactions/repository';
import {
  TransactionForm,
  type TransactionFormValues,
} from '@/features/transactions/TransactionForm';

export default function AddTransactionScreen() {
  const currency = useCurrency();

  const handleSubmit = async (values: TransactionFormValues) => {
    await addTransaction({
      ...values,
      currency,
    });
    router.back();
  };

  return (
    <TransactionForm
      currency={currency}
      submitLabel="Save expense"
      onSubmit={handleSubmit}
    />
  );
}

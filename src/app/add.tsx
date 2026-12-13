import { router } from 'expo-router';

import { addTransaction } from '@/features/transactions/repository';
import {
  TransactionForm,
  type TransactionFormValues,
} from '@/features/transactions/TransactionForm';
import { DEFAULT_CURRENCY } from '@/lib/constants';

export default function AddTransactionScreen() {
  const handleSubmit = async (values: TransactionFormValues) => {
    await addTransaction({
      ...values,
      currency: DEFAULT_CURRENCY,
    });
    router.back();
  };

  return <TransactionForm submitLabel="Save expense" onSubmit={handleSubmit} />;
}

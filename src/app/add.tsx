import { router, Stack, useLocalSearchParams } from 'expo-router';

import {
  addTransaction,
  addTransfer,
} from '@/features/transactions/repository';
import {
  TransactionForm,
  type FormTransactionType,
  type TransactionFormValues,
} from '@/features/transactions/TransactionForm';

export default function AddTransactionScreen() {
  const { type, accountId } = useLocalSearchParams<{
    type?: string;
    accountId?: string;
  }>();
  const initialType: FormTransactionType =
    type === 'transfer' ? 'transfer' : type === 'income' ? 'income' : 'expense';
  const initialAccountId =
    typeof accountId === 'string' && accountId.length > 0
      ? accountId
      : undefined;

  const handleSubmit = async (values: TransactionFormValues) => {
    if (values.type === 'transfer') {
      if (!values.transferAccountId) {
        throw new Error('Choose the account receiving the money.');
      }
      await addTransfer({
        fromAccountId: values.accountId,
        toAccountId: values.transferAccountId,
        amountMinor: values.amountMinor,
        occurredOn: values.occurredOn,
        note: values.note,
      });
    } else {
      await addTransaction({
        accountId: values.accountId,
        amountMinor: values.amountMinor,
        categoryId: values.categoryId,
        occurredOn: values.occurredOn,
        note: values.note,
        type: values.type,
      });
    }
    router.back();
  };

  return (
    <>
      <Stack.Screen
        options={{
          title:
            initialType === 'transfer'
              ? 'Add transfer'
              : initialType === 'income'
                ? 'Add income'
                : 'Add expense',
        }}
      />
      <TransactionForm
        initialType={initialType}
        initialAccountId={initialAccountId}
        submitLabel={
          initialType === 'transfer' ? 'Save transfer' : 'Save entry'
        }
        onSubmit={handleSubmit}
      />
    </>
  );
}

import { useLocalSearchParams } from 'expo-router';

import { AccountDetail } from '@/features/accounts/AccountDetail';

export default function AccountDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const accountId = typeof id === 'string' ? id : '';
  return <AccountDetail accountId={accountId} />;
}

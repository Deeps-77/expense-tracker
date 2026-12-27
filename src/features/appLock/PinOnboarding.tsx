import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors } from '@/ui/theme';

import { useAppLock } from './AppLockProvider';
import { PinSetupFlow } from './PinSetupFlow';

/** One-time first-open offer. Skipping is remembered on this device. */
export function PinOnboarding() {
  const { skipOnboarding, saveNewPin } = useAppLock();

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <PinSetupFlow
        heading="Protect this app with a PIN?"
        exitLabel="Skip for now"
        onExit={skipOnboarding}
        onComplete={saveNewPin}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
});

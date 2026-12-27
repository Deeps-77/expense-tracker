import Ionicons from '@/ui/Ionicons';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, radius, spacing, typography } from '@/ui/theme';

import { useAppLock } from './AppLockProvider';
import { PinVerify } from './PinVerify';

/**
 * Full-screen gate drawn above the navigator while the app is locked. The
 * navigator stays mounted underneath so pending share/picker/sign-in flows are
 * not lost when the user leaves and returns to the app.
 */
export function PinUnlockScreen() {
  const { pinLength, unlock } = useAppLock();

  if (pinLength === null) {
    return null;
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.eyebrow}>Expense Tracker</Text>
        <View style={styles.heroIcon}>
          <Ionicons
            name="lock-closed-outline"
            size={30}
            color={colors.primary}
          />
        </View>
        <Text style={styles.title}>App locked</Text>
        <Text style={styles.subtitle}>
          Enter your {pinLength}-digit PIN to continue.
        </Text>

        <View style={styles.pad}>
          <PinVerify
            length={pinLength}
            onVerified={unlock}
            helperText="Your PIN stays on this device."
            showForgotPin
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
  },
  eyebrow: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: spacing.lg,
  },
  heroIcon: {
    width: 64,
    height: 64,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: spacing.xs,
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  pad: {
    alignItems: 'center',
    marginTop: spacing.md,
    width: '100%',
  },
});

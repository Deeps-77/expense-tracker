import Ionicons from '@/ui/Ionicons';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { colors, radius, spacing, typography } from '@/ui/theme';

import { useAppLock } from './AppLockProvider';
import { PIN_RECOVERY_SUMMARY } from './pinMessages';
import { PinSetupFlow } from './PinSetupFlow';
import { PinVerify } from './PinVerify';

type Mode =
  | { name: 'overview' }
  | { name: 'verify'; intent: 'change' | 'disable' }
  | { name: 'setup' };

/** Settings screen for enabling, changing, or turning off the local PIN. */
export function AppLockScreen() {
  const { pinLength, saveNewPin, disablePin, supported } = useAppLock();
  const [mode, setMode] = useState<Mode>({ name: 'overview' });
  const [disabling, setDisabling] = useState(false);

  const handleDisable = async () => {
    setDisabling(true);
    try {
      await disablePin();
      setMode({ name: 'overview' });
      Alert.alert(
        'App lock turned off',
        'The app will no longer ask for a PIN when it opens or returns from the background.',
      );
    } catch (reason: unknown) {
      setMode({ name: 'overview' });
      Alert.alert(
        'Could not turn off app lock',
        reason instanceof Error ? reason.message : 'Please try again.',
      );
    } finally {
      setDisabling(false);
    }
  };

  const handleVerified = (intent: 'change' | 'disable') => {
    if (intent === 'change') {
      setMode({ name: 'setup' });
      return;
    }

    Alert.alert(
      'Turn off app lock?',
      'The app will no longer ask for a PIN when it opens or returns from the background.',
      [
        {
          text: 'Cancel',
          style: 'cancel',
          onPress: () => setMode({ name: 'overview' }),
        },
        {
          text: 'Turn off',
          style: 'destructive',
          onPress: () => {
            void handleDisable();
          },
        },
      ],
    );
  };

  if (!supported) {
    return (
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <View style={styles.heroIcon}>
          <Ionicons
            name="lock-open-outline"
            size={28}
            color={colors.primary}
          />
        </View>
        <Text style={styles.title}>App lock is unavailable here</Text>
        <Text style={styles.subtitle}>
          App lock uses secure device storage and is available in the Android
          and iOS app builds. The rest of the app works normally.
        </Text>
      </ScrollView>
    );
  }

  if (mode.name === 'setup') {
    const wasEnabled = pinLength !== null;
    return (
      <PinSetupFlow
        heading={wasEnabled ? 'Change your PIN' : 'Set up app lock'}
        exitLabel="Cancel"
        onExit={() => setMode({ name: 'overview' })}
        onComplete={async (pin, length) => {
          await saveNewPin(pin, length);
          setMode({ name: 'overview' });
          Alert.alert(
            wasEnabled ? 'PIN updated' : 'App lock turned on',
            'The app will ask for your PIN the next time it opens or returns from the background.',
          );
        }}
      />
    );
  }

  if (mode.name === 'verify' && pinLength !== null) {
    const changing = mode.intent === 'change';
    return (
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.verifyContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.heroIcon}>
          <Ionicons
            name="lock-closed-outline"
            size={28}
            color={colors.primary}
          />
        </View>
        <Text style={styles.title}>
          {changing ? 'Enter your current PIN' : 'Confirm it is you'}
        </Text>
        <Text style={styles.subtitle}>
          {changing
            ? 'Confirm your current PIN before choosing a new one.'
            : 'Enter your current PIN before turning off app lock.'}
        </Text>
        <View style={styles.verifyPad}>
          <PinVerify
            length={pinLength}
            onVerified={() => handleVerified(mode.intent)}
            showForgotPin
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          disabled={disabling}
          onPress={() => setMode({ name: 'overview' })}
          style={({ pressed }) => [
            styles.textButton,
            pressed && styles.textButtonPressed,
          ]}>
          <Text style={styles.textButtonLabel}>Cancel</Text>
        </Pressable>
      </ScrollView>
    );
  }

  const enabled = pinLength !== null;

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      <View style={styles.heroIcon}>
        <Ionicons
          name={enabled ? 'lock-closed-outline' : 'lock-open-outline'}
          size={28}
          color={colors.primary}
        />
      </View>
      <Text style={styles.title}>
        {enabled ? 'App lock is on' : 'App lock is off'}
      </Text>
      <Text style={styles.subtitle}>
        {enabled
          ? `A ${pinLength}-digit PIN is required when the app opens or returns from the background.`
          : 'Add an optional PIN for a privacy gate when opening the app.'}
      </Text>

      <View style={styles.card}>
        <InfoRow
          icon="keypad-outline"
          title="Locks on launch and resume"
          body="The app starts locked and locks again whenever it leaves the foreground."
          divider
        />
        <InfoRow
          icon="shield-checkmark-outline"
          title="Privacy gate, not encryption"
          body="Local database files and Google Drive backups are not encrypted by the PIN."
        />
      </View>

      <View style={styles.warningBox}>
        <Ionicons
          name="information-circle-outline"
          size={18}
          color={colors.warning}
          style={styles.warningIcon}
        />
        <Text style={styles.warningText}>{PIN_RECOVERY_SUMMARY}</Text>
      </View>

      {enabled ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change PIN"
            disabled={disabling}
            onPress={() => setMode({ name: 'verify', intent: 'change' })}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.primaryButtonPressed,
              disabling && styles.buttonDisabled,
            ]}>
            <Text style={styles.primaryLabel}>Change PIN</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Turn off app lock"
            disabled={disabling}
            onPress={() => setMode({ name: 'verify', intent: 'disable' })}
            style={({ pressed }) => [
              styles.dangerButton,
              pressed && styles.dangerButtonPressed,
              disabling && styles.buttonDisabled,
            ]}>
            {disabling ? (
              <ActivityIndicator color={colors.danger} />
            ) : (
              <Text style={styles.dangerLabel}>Turn off app lock</Text>
            )}
          </Pressable>
        </>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Set up app lock"
          onPress={() => setMode({ name: 'setup' })}
          style={({ pressed }) => [
            styles.primaryButton,
            pressed && styles.primaryButtonPressed,
          ]}>
          <Text style={styles.primaryLabel}>Set up app lock</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

interface InfoRowProps {
  icon: 'keypad-outline' | 'shield-checkmark-outline';
  title: string;
  body: string;
  divider?: boolean;
}

function InfoRow({ icon, title, body, divider = false }: InfoRowProps) {
  return (
    <View style={[styles.infoRow, divider && styles.divider]}>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <View style={styles.infoText}>
        <Text style={styles.infoTitle}>{title}</Text>
        <Text style={styles.infoBody}>{body}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  verifyContent: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  heroIcon: {
    width: 60,
    height: 60,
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
    lineHeight: 22,
    textAlign: 'center',
  },
  card: {
    alignSelf: 'stretch',
    marginTop: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.lg,
  },
  divider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  infoIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoText: {
    flex: 1,
    gap: 2,
  },
  infoTitle: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  infoBody: {
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
  warningBox: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: '#FFFBEB',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FDE68A',
  },
  warningIcon: {
    marginTop: 1,
  },
  warningText: {
    flex: 1,
    fontSize: typography.caption,
    lineHeight: 19,
    color: '#92400E',
  },
  primaryButton: {
    alignSelf: 'stretch',
    marginTop: spacing.xl,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  primaryButtonPressed: {
    backgroundColor: '#4338CA',
  },
  primaryLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  dangerButton: {
    alignSelf: 'stretch',
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.danger,
    minHeight: 52,
    justifyContent: 'center',
  },
  dangerButtonPressed: {
    backgroundColor: '#FEF2F2',
  },
  dangerLabel: {
    color: colors.danger,
    fontSize: typography.body,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  verifyPad: {
    alignItems: 'center',
    alignSelf: 'stretch',
    marginTop: spacing.md,
  },
  textButton: {
    marginTop: spacing.lg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  textButtonPressed: {
    opacity: 0.6,
  },
  textButtonLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.primary,
  },
});

import DateTimePicker from '@react-native-community/datetimepicker';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import {
  cancelDailyReminder,
  ensureNotificationPermission,
  scheduleDailyReminder,
} from '@/features/reminders/notifications';
import { formatReminderTime } from '@/features/reminders/reminder';
import { saveReminderSettings } from '@/features/reminders/repository';
import { useReminderSettings } from '@/features/reminders/useReminderSettings';
import { colors, radius, spacing, typography } from '@/ui/theme';

/**
 * Waits for the settings query before mounting the editor, so switches and
 * time fields are initialized once with the persisted values.
 */
export function ReminderForm() {
  const { enabled, hour, minute, loaded, error } = useReminderSettings();

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>Could not load reminder</Text>
        <Text style={styles.errorBody}>{error.message}</Text>
      </View>
    );
  }

  if (!loaded) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <ReminderEditor
      initialEnabled={enabled}
      initialHour={hour}
      initialMinute={minute}
    />
  );
}

interface ReminderEditorProps {
  initialEnabled: boolean;
  initialHour: number;
  initialMinute: number;
}

function ReminderEditor({
  initialEnabled,
  initialHour,
  initialMinute,
}: ReminderEditorProps) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [time, setTime] = useState(
    () => new Date(2000, 0, 1, initialHour, initialMinute),
  );
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    if (saving) {
      return;
    }

    setError(null);
    setSaving(true);

    try {
      const hour = time.getHours();
      const minute = time.getMinutes();

      if (enabled) {
        const granted = await ensureNotificationPermission();
        if (!granted) {
          setError(
            'Notifications are blocked for this app. Enable them in your device settings, then try again.',
          );
          setSaving(false);
          return;
        }

        await scheduleDailyReminder(hour, minute);
      } else {
        await cancelDailyReminder();
      }

      await saveReminderSettings(enabled, hour, minute);
      router.back();
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : 'Could not save reminder',
      );
      setSaving(false);
    }
  };

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      <Text style={styles.eyebrow}>Daily reminder</Text>
      <Text style={styles.title}>A nudge to log expenses</Text>
      <Text style={styles.subtitle}>
        One local notification a day. No account or server is involved, and
        nothing leaves this device.
      </Text>

      <View style={styles.card}>
        <View style={[styles.row, styles.rowDivider]}>
          <View style={styles.rowText}>
            <Text style={styles.label}>Remind me daily</Text>
            <Text style={styles.hint}>
              {enabled
                ? `Every day at ${formatReminderTime(
                    time.getHours(),
                    time.getMinutes(),
                  )}`
                : 'Off — no notifications are scheduled'}
            </Text>
          </View>
          <Switch
            value={enabled}
            onValueChange={setEnabled}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.white}
            ios_backgroundColor={colors.border}
            accessibilityLabel="Daily reminder"
          />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Reminder time: ${formatReminderTime(
            time.getHours(),
            time.getMinutes(),
          )}`}
          disabled={!enabled}
          onPress={() => setShowTimePicker(true)}
          style={({ pressed }) => [
            styles.row,
            !enabled && styles.rowDisabled,
            pressed && styles.rowPressed,
          ]}>
          <View style={styles.rowLead}>
            <View style={styles.iconCircle}>
              <Ionicons
                name="time-outline"
                size={18}
                color={colors.primary}
              />
            </View>
            <View style={styles.rowText}>
              <Text style={styles.label}>Time</Text>
              <Text style={styles.hint}>
                {enabled
                  ? 'Tap to change when the reminder fires'
                  : 'Turn the reminder on to pick a time'}
              </Text>
            </View>
          </View>
          <Text style={styles.value}>
            {formatReminderTime(time.getHours(), time.getMinutes())}
          </Text>
          <Ionicons
            name="chevron-forward"
            size={18}
            color={colors.textMuted}
          />
        </Pressable>
      </View>

      {showTimePicker ? (
        <DateTimePicker
          value={time}
          mode="time"
          display="default"
          onValueChange={(_event, date) => {
            setShowTimePicker(false);
            setTime(date);
          }}
          onDismiss={() => setShowTimePicker(false)}
        />
      ) : null}

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <Pressable
        accessibilityRole="button"
        disabled={saving}
        onPress={() => {
          void handleSave();
        }}
        style={({ pressed }) => [
          styles.saveButton,
          pressed && styles.saveButtonPressed,
          saving && styles.saveButtonDisabled,
        ]}>
        <Text style={styles.saveLabel}>
          {saving ? 'Saving…' : 'Save reminder'}
        </Text>
      </Pressable>

      <Text style={styles.footnote}>
        Android may deliver repeating reminders a few minutes late when the
        device is in power-saving mode. You can turn the reminder off here at
        any time.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  errorTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  errorBody: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  eyebrow: {
    marginTop: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  title: {
    marginTop: 2,
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: spacing.xs,
    fontSize: typography.body,
    color: colors.textMuted,
    lineHeight: 22,
  },
  card: {
    marginTop: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowPressed: {
    opacity: 0.6,
  },
  rowDisabled: {
    opacity: 0.55,
  },
  rowLead: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontSize: typography.body,
    color: colors.text,
    fontWeight: '500',
  },
  hint: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: {
    fontSize: typography.body,
    color: colors.textMuted,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  errorText: {
    marginTop: spacing.lg,
    color: colors.danger,
    fontSize: typography.caption,
    lineHeight: 18,
  },
  saveButton: {
    marginTop: spacing.xxl,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  saveButtonPressed: {
    backgroundColor: '#4338CA',
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});

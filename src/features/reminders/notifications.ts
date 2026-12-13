import * as Notifications from 'expo-notifications';
import {
  AndroidImportance,
  IosAuthorizationStatus,
} from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * Local daily reminder backed by expo-notifications. Remote push is not used,
 * so this works in Expo Go on Android; only local notifications are scheduled.
 */

export const REMINDER_CHANNEL_ID = 'daily-reminder';
export const REMINDER_NOTIFICATION_ID = 'daily-reminder';
export const REMINDER_TITLE = 'Log today’s expenses';
export const REMINDER_BODY = 'A quick check keeps your budget on track.';

/** Shows scheduled reminders if the app happens to be open when they fire. */
export function registerNotificationHandler(): void {
  if (Platform.OS === 'web') {
    return;
  }

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  // Android 13 prompts for notification permission only after a channel
  // exists, so create it before asking.
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    name: 'Daily reminder',
    importance: AndroidImportance.DEFAULT,
  });
}

function isGranted(
  status: Notifications.NotificationPermissionsStatus,
): boolean {
  return (
    status.granted ||
    status.ios?.status === IosAuthorizationStatus.PROVISIONAL
  );
}

/** Asks for notification permission if needed; false means reminders cannot run. */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }

  await ensureAndroidChannel();

  const current = await Notifications.getPermissionsAsync();
  if (isGranted(current)) {
    return true;
  }
  if (!current.canAskAgain) {
    return false;
  }

  const requested = await Notifications.requestPermissionsAsync();
  return isGranted(requested);
}

/** Replaces any existing daily reminder with a new time. */
export async function scheduleDailyReminder(
  hour: number,
  minute: number,
): Promise<void> {
  if (Platform.OS === 'web') {
    throw new Error('Daily reminders are not available on web.');
  }

  await ensureAndroidChannel();
  await Notifications.cancelScheduledNotificationAsync(
    REMINDER_NOTIFICATION_ID,
  );

  await Notifications.scheduleNotificationAsync({
    identifier: REMINDER_NOTIFICATION_ID,
    content: {
      title: REMINDER_TITLE,
      body: REMINDER_BODY,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      channelId: REMINDER_CHANNEL_ID,
    },
  });
}

export async function cancelDailyReminder(): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  await Notifications.cancelScheduledNotificationAsync(
    REMINDER_NOTIFICATION_ID,
  );
}

import Ionicons from '@/ui/Ionicons';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useAppLock } from '@/features/appLock/AppLockProvider';
import { formatReminderTime } from '@/features/reminders/reminder';
import { useReminderSettings } from '@/features/reminders/useReminderSettings';
import { useCurrency } from '@/features/settings/useCurrency';
import { currentMonthKey } from '@/lib/dates';
import { colors, radius, spacing, typography } from '@/ui/theme';

const INFO_ROWS = [
  { label: 'Storage', value: 'On device · SQLite' },
  { label: 'Version', value: Constants.expoConfig?.version ?? '1.0.0' },
] as const;

export default function SettingsScreen() {
  const currency = useCurrency();
  const reminder = useReminderSettings();
  const appLock = useAppLock();
  const appLockValue =
    appLock.pinLength === null ? 'Off' : `On · ${appLock.pinLength} digits`;

  return (
    <ScrollView
      style={styles.safeArea}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      <Text style={styles.sectionLabel}>Preferences</Text>
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Currency: ${currency}. Tap to change.`}
            onPress={() => router.push('/currency')}
            style={({ pressed }) => [
              styles.row,
              styles.rowDivider,
              pressed && styles.rowPressed,
            ]}>
            <View style={styles.rowLead}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="cash-outline"
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>Currency</Text>
                <Text style={styles.hint}>Used for new expenses</Text>
              </View>
            </View>
            <Text style={styles.value}>{currency}</Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Set monthly budget"
            onPress={() =>
              router.push({
                pathname: '/budget',
                params: { month: currentMonthKey() },
              })
            }
            style={({ pressed }) => [
              styles.row,
              styles.rowDivider,
              pressed && styles.rowPressed,
            ]}>
            <View style={styles.rowLead}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="flag-outline"
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>Monthly budget</Text>
                <Text style={styles.hint}>Set a limit and track progress</Text>
              </View>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Daily reminder settings"
            onPress={() => router.push('/reminder')}
            style={({ pressed }) => [
              styles.row,
              styles.rowDivider,
              pressed && styles.rowPressed,
            ]}>
            <View style={styles.rowLead}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="notifications-outline"
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>Daily reminder</Text>
                <Text style={styles.hint}>A daily nudge to log expenses</Text>
              </View>
            </View>
            <Text style={styles.value}>
              {reminder.enabled
                ? formatReminderTime(reminder.hour, reminder.minute)
                : 'Off'}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Manage categories"
            onPress={() => router.push('/categories')}
            style={({ pressed }) => [
              styles.row,
              styles.rowDivider,
              pressed && styles.rowPressed,
            ]}>
            <View style={styles.rowLead}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="pricetags-outline"
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>Categories</Text>
                <Text style={styles.hint}>Add, rename, or remove</Text>
              </View>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`App lock: ${appLockValue}. Tap to manage.`}
            onPress={() => router.push('/app-lock')}
            style={({ pressed }) => [
              styles.row,
              pressed && styles.rowPressed,
            ]}>
            <View style={styles.rowLead}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="lock-closed-outline"
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>App lock</Text>
                <Text style={styles.hint}>
                  Optional PIN privacy gate on this device
                </Text>
              </View>
            </View>
            <Text style={styles.value}>{appLockValue}</Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>
        </View>

        <Text style={styles.sectionLabel}>AI</Text>
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Local LLM settings"
            onPress={() => router.push('/llm-settings')}
            style={({ pressed }) => [
              styles.row,
              pressed && styles.rowPressed,
            ]}>
            <View style={styles.rowLead}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="hardware-chip-outline"
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>Local LLM</Text>
                <Text style={styles.hint}>
                  Connect Ollama or another model server
                </Text>
              </View>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>
        </View>

        <Text style={styles.sectionLabel}>Data</Text>
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Export transactions as CSV"
            onPress={() => router.push('/export')}
            style={({ pressed }) => [
              styles.row,
              styles.rowDivider,
              pressed && styles.rowPressed,
            ]}>
            <View style={styles.rowLead}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="download-outline"
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>Export CSV</Text>
                <Text style={styles.hint}>
                  Share a spreadsheet of transactions
                </Text>
              </View>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Google Drive backup"
            onPress={() => router.push('/google-drive-backup')}
            style={({ pressed }) => [
              styles.row,
              pressed && styles.rowPressed,
            ]}>
            <View style={styles.rowLead}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="cloud-outline"
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>Google Drive backup</Text>
                <Text style={styles.hint}>
                  Optional backup and restore
                </Text>
              </View>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>
        </View>

        <Text style={styles.sectionLabel}>Statements</Text>
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Import statement"
            onPress={() => router.push('/import-statement')}
            style={({ pressed }) => [
              styles.row,
              styles.rowDivider,
              pressed && styles.rowPressed,
            ]}>
            <View style={styles.rowLead}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="document-text-outline"
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>Import statement</Text>
                <Text style={styles.hint}>PDF, Excel, or CSV</Text>
              </View>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Statement import history"
            onPress={() => router.push('/statement-history')}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
            <View style={styles.rowLead}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="time-outline"
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>Import history</Text>
                <Text style={styles.hint}>Review or undo past imports</Text>
              </View>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.textMuted}
            />
          </Pressable>
        </View>

        <Text style={styles.sectionLabel}>About</Text>
        <View style={styles.card}>
          {INFO_ROWS.map((row, index) => (
            <View
              key={row.label}
              style={[
                styles.row,
                index < INFO_ROWS.length - 1 && styles.rowDivider,
              ]}>
              <Text style={styles.label}>{row.label}</Text>
              <Text style={styles.value}>{row.value}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.footnote}>
          Data stays on this device unless you back it up to Google Drive. App
          lock is a privacy gate on this device only; it does not encrypt local
          files or Google Drive backups.
        </Text>
      </ScrollView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  sectionLabel: {
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowPressed: {
    opacity: 0.6,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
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
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: typography.body,
    color: colors.text,
  },
  hint: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  value: {
    fontSize: typography.body,
    color: colors.textMuted,
    fontWeight: '500',
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});

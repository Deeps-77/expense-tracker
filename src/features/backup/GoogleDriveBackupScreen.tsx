import Ionicons from '@/ui/Ionicons';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { colors, radius, spacing, typography } from '@/ui/theme';

import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  getGoogleDriveSetupIssue,
  googleDriveTokenProvider,
  restoreGoogleDriveSession,
  type GoogleAccount,
} from './googleAuth';
import {
  deleteAllBackupFiles,
  downloadBackupSnapshot,
  listBackupFiles,
  sortBackupFilesNewestFirst,
  uploadBackup,
  type DriveBackupFile,
} from './driveClient';
import {
  loadLocalSafetyRecord,
  type LocalSafetyRecord,
} from './localSafety';
import { createBackupSnapshot } from './repository';
import { restoreBackupFromDrive, undoLastRestore } from './service';
import {
  serializeBackupSnapshot,
  summarizeBackup,
  type BackupSnapshot,
  type BackupSummary,
} from './snapshot';

type BusyOperation =
  | 'connecting'
  | 'disconnecting'
  | 'backing-up'
  | 'downloading'
  | 'restoring'
  | 'undoing'
  | 'deleting';

interface RestorePreview {
  file: DriveBackupFile;
  snapshot: BackupSnapshot;
  summary: BackupSummary;
}

function messageFor(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message.length > 0
    ? reason.message
    : fallback;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown date';
  }
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatBytes(size: string | null): string | null {
  if (!size) {
    return null;
  }
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes < 0) {
    return null;
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const SUMMARY_LABELS: { key: keyof BackupSummary; label: string }[] = [
  { key: 'transactions', label: 'transactions' },
  { key: 'accounts', label: 'accounts' },
  { key: 'categories', label: 'categories' },
  { key: 'budgetLimits', label: 'budget limits' },
  { key: 'budgets', label: 'legacy budgets' },
  { key: 'savingsGoals', label: 'goals' },
  { key: 'goalContributions', label: 'goal contributions' },
  { key: 'statementImports', label: 'imports' },
  { key: 'statementTemplates', label: 'templates' },
];

/** Optional manual backup/restore with Google Drive's hidden app-data folder. */
export function GoogleDriveBackupScreen() {
  const setupIssue = getGoogleDriveSetupIssue();
  const [checkingSession, setCheckingSession] = useState(true);
  const [account, setAccount] = useState<GoogleAccount | null>(null);
  const [files, setFiles] = useState<DriveBackupFile[]>([]);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [safety, setSafety] = useState<LocalSafetyRecord | null>(null);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [busy, setBusy] = useState<BusyOperation | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
        if (active) {
          setCheckingSession(false);
        }
        return;
      }

      try {
        const record = await loadLocalSafetyRecord();
        if (active) {
          setSafety(record);
        }
      } catch (reason: unknown) {
        if (active) {
          setError(
            `The saved restore point could not be read: ${messageFor(
              reason,
              'unknown error',
            )}`,
          );
        }
      }

      if (setupIssue) {
        if (active) {
          setCheckingSession(false);
        }
        return;
      }

      try {
        const restored = await restoreGoogleDriveSession();
        if (!active) {
          return;
        }
        if (!restored) {
          return;
        }
        setAccount(restored);
        try {
          const list = await listBackupFiles(googleDriveTokenProvider);
          if (active) {
            setFiles(list);
          }
        } catch (reason: unknown) {
          if (active) {
            setFilesError(
              messageFor(reason, 'Could not load backups from Google Drive.'),
            );
          }
        }
      } catch (reason: unknown) {
        if (active) {
          setError(
            messageFor(reason, 'Could not check the Google sign-in session.'),
          );
        }
      } finally {
        if (active) {
          setCheckingSession(false);
        }
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [setupIssue]);

  const refreshBackups = useCallback(async () => {
    setFilesError(null);
    setRefreshing(true);
    try {
      const list = await listBackupFiles(googleDriveTokenProvider);
      setFiles(sortBackupFilesNewestFirst(list));
    } catch (reason: unknown) {
      setFilesError(
        messageFor(reason, 'Could not load backups from Google Drive.'),
      );
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleConnect = async () => {
    if (busy || setupIssue) {
      return;
    }
    setBusy('connecting');
    setError(null);
    setNotice(null);
    try {
      const connected = await connectGoogleDrive();
      if (!connected) {
        setNotice('Google sign-in was cancelled.');
        return;
      }
      setAccount(connected);
      setPreview(null);
      await refreshBackups();
      setNotice(
        `Connected to ${connected.email ?? 'your Google account'} for Drive backup.`,
      );
    } catch (reason: unknown) {
      setError(messageFor(reason, 'Could not connect Google Drive.'));
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = async () => {
    setBusy('disconnecting');
    setError(null);
    setNotice(null);
    try {
      await disconnectGoogleDrive();
      setAccount(null);
      setFiles([]);
      setFilesError(null);
      setPreview(null);
      setNotice(
        'Disconnected Google Drive. Local data and cloud backups were not deleted.',
      );
    } catch (reason: unknown) {
      setError(
        messageFor(reason, 'Could not disconnect the Google account.'),
      );
    } finally {
      setBusy(null);
    }
  };

  const confirmDisconnect = () => {
    Alert.alert(
      'Disconnect Google Drive?',
      'This clears Google sign-in on this device. Your local financial data and any backups already stored in Google Drive are not deleted. The app keeps working without Google.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: () => {
            void handleDisconnect();
          },
        },
      ],
    );
  };

  const handleBackup = async () => {
    if (!account || busy) {
      return;
    }
    setBusy('backing-up');
    setError(null);
    setNotice(null);
    try {
      const snapshot = createBackupSnapshot();
      const serialized = serializeBackupSnapshot(snapshot);
      const result = await uploadBackup(
        googleDriveTokenProvider,
        serialized,
        snapshot.exportedAt,
      );
      await refreshBackups();
      const cleaned =
        result.deletedCount > 0
          ? ` Removed ${result.deletedCount} older backup${
              result.deletedCount === 1 ? '' : 's'
            }.`
          : '';
      const cleanupWarning =
        result.cleanupFailedCount > 0
          ? ` ${result.cleanupFailedCount} older backup${
              result.cleanupFailedCount === 1 ? '' : 's'
            } could not be removed and will be retried next time.`
          : '';
      setNotice(`Backup uploaded and verified.${cleaned}${cleanupWarning}`);
    } catch (reason: unknown) {
      setError(messageFor(reason, 'Could not back up to Google Drive.'));
    } finally {
      setBusy(null);
    }
  };

  const handlePreviewRestore = async (file: DriveBackupFile) => {
    if (busy) {
      return;
    }
    setBusy('downloading');
    setDownloadingId(file.id);
    setError(null);
    setNotice(null);
    try {
      const snapshot = await downloadBackupSnapshot(
        googleDriveTokenProvider,
        file.id,
      );
      setPreview({
        file,
        snapshot,
        summary: summarizeBackup(snapshot),
      });
    } catch (reason: unknown) {
      setPreview(null);
      setError(
        `This backup could not be used for restore: ${messageFor(
          reason,
          'the file is invalid',
        )}`,
      );
    } finally {
      setDownloadingId(null);
      setBusy(null);
    }
  };

  const handleRestore = async () => {
    if (!preview || busy) {
      return;
    }
    setBusy('restoring');
    setError(null);
    setNotice(null);
    try {
      const result = await restoreBackupFromDrive(
        preview.snapshot,
        preview.file.name,
      );
      setSafety(result.safety);
      setPreview(null);
      Alert.alert(
        'Backup restored',
        'Local financial data was replaced. A safety snapshot was saved on this device; you can undo the restore from Google Drive backup.',
      );
    } catch (reason: unknown) {
      setError(
        `Restore failed. Local data was left unchanged: ${messageFor(
          reason,
          'unknown error',
        )}`,
      );
    } finally {
      setBusy(null);
    }
  };

  const confirmRestore = () => {
    if (!preview) {
      return;
    }
    const transactionCount = preview.summary.transactions;
    Alert.alert(
      'Replace local data?',
      `Your current financial data will be replaced by this backup (${transactionCount} transaction${
        transactionCount === 1 ? '' : 's'
      }). App lock, reminders, and local LLM settings stay on this device. A safety snapshot is saved first so the restore can be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Replace local data',
          style: 'destructive',
          onPress: () => {
            void handleRestore();
          },
        },
      ],
    );
  };

  const handleUndo = async () => {
    if (busy) {
      return;
    }
    setBusy('undoing');
    setError(null);
    setNotice(null);
    try {
      await undoLastRestore();
      setSafety(null);
      setPreview(null);
      Alert.alert(
        'Restore undone',
        'Local financial data is back to the state before the last restore.',
      );
    } catch (reason: unknown) {
      setError(
        `Undo failed. Local data was left unchanged: ${messageFor(
          reason,
          'unknown error',
        )}`,
      );
    } finally {
      setBusy(null);
    }
  };

  const confirmUndo = () => {
    if (!safety) {
      return;
    }
    Alert.alert(
      'Undo last restore?',
      `Replace current local data with the safety snapshot saved at ${formatDateTime(
        safety.savedAt,
      )}? App lock, reminders, and local LLM settings stay on this device.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Undo restore',
          style: 'destructive',
          onPress: () => {
            void handleUndo();
          },
        },
      ],
    );
  };

  const handleDeleteCloudBackups = async () => {
    if (!account || busy) {
      return;
    }
    setBusy('deleting');
    setError(null);
    setNotice(null);
    try {
      const result = await deleteAllBackupFiles(googleDriveTokenProvider);
      setPreview(null);
      await refreshBackups();
      setNotice(
        result.deletedCount === 0
          ? 'There were no cloud backups to delete.'
          : `Deleted ${result.deletedCount} cloud backup${
              result.deletedCount === 1 ? '' : 's'
            }. Local data was not changed.`,
      );
    } catch (reason: unknown) {
      setError(messageFor(reason, 'Could not delete cloud backups.'));
      await refreshBackups();
    } finally {
      setBusy(null);
    }
  };

  const confirmDeleteCloudBackups = () => {
    if (!account || busy) {
      return;
    }
    const target = account.email
      ? `the Google Drive app folder for ${account.email}`
      : 'your Google Drive app folder';
    Alert.alert(
      'Delete all cloud backups?',
      `This permanently deletes every Expense Tracker backup in ${target}. Local data, settings, and Google sign-in are not changed. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete cloud backups',
          style: 'destructive',
          onPress: () => {
            void handleDeleteCloudBackups();
          },
        },
      ],
    );
  };

  const disabled = busy !== null;

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      <Text style={styles.eyebrow}>Optional backup</Text>
      <Text style={styles.title}>Google Drive backup</Text>
      <Text style={styles.subtitle}>
        Save a manual backup to the hidden app folder in your Google Drive and
        restore it on this or another device. Everything else in the app works
        without connecting Google.
      </Text>

      {setupIssue ? (
        <View style={styles.warningBanner}>
          <Ionicons
            name="information-circle-outline"
            size={20}
            color={colors.warning}
            style={styles.bannerIcon}
          />
          <Text style={styles.warningBannerText}>{setupIssue}</Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBanner}>
          <Ionicons
            name="alert-circle-outline"
            size={20}
            color={colors.danger}
            style={styles.bannerIcon}
          />
          <Text style={styles.errorBannerText}>{error}</Text>
        </View>
      ) : null}

      {notice ? (
        <View style={styles.noticeBanner}>
          <Ionicons
            name="checkmark-circle-outline"
            size={20}
            color={colors.success}
            style={styles.bannerIcon}
          />
          <Text style={styles.noticeBannerText}>{notice}</Text>
        </View>
      ) : null}

      {preview ? (
        <View style={styles.previewCard}>
          <Text style={styles.eyebrowInside}>Restore preview</Text>
          <Text style={styles.previewTitle}>Replace local data?</Text>
          <Text style={styles.previewMeta}>
            Backed up {formatDateTime(preview.snapshot.exportedAt)} · App
            version {preview.snapshot.appVersion}
          </Text>
          <View style={styles.chips}>
            {SUMMARY_LABELS.filter(
              ({ key }) => preview.summary[key] > 0,
            ).map(({ key, label }) => (
              <View key={key} style={styles.chip}>
                <Text style={styles.chipText}>
                  {preview.summary[key]} {label}
                </Text>
              </View>
            ))}
            {SUMMARY_LABELS.every(({ key }) => preview.summary[key] === 0) ? (
              <Text style={styles.previewMeta}>
                This backup contains no financial records.
              </Text>
            ) : null}
          </View>
          <Text style={styles.previewWarning}>
            All current accounts, opening balances, categories, transactions,
            budgets, goals, statement imports, and portable preferences
            (currency) will be replaced. App lock, reminders, local LLM
            settings, Google sign-in, and the PIN stay on this device. A local
            safety snapshot is saved before the replace, so you can undo it.
          </Text>
          <View style={styles.buttonRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel restore preview"
              disabled={disabled}
              onPress={() => setPreview(null)}
              style={({ pressed }) => [
                styles.secondaryButton,
                styles.flexButton,
                pressed && styles.secondaryButtonPressed,
                disabled && styles.buttonDisabled,
              ]}>
              <Text style={styles.secondaryLabel}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Replace local data with this backup"
              disabled={disabled}
              onPress={confirmRestore}
              style={({ pressed }) => [
                styles.dangerButton,
                styles.flexButton,
                pressed && styles.dangerButtonPressed,
                disabled && styles.buttonDisabled,
              ]}>
              {busy === 'restoring' ? (
                <ActivityIndicator color={colors.danger} />
              ) : (
                <Text style={styles.dangerLabel}>Replace local data</Text>
              )}
            </Pressable>
          </View>
        </View>
      ) : null}

      {safety ? (
        <View style={styles.safetyCard}>
          <View style={styles.safetyHeader}>
            <View style={styles.iconCircle}>
              <Ionicons
                name="arrow-undo-outline"
                size={18}
                color={colors.primary}
              />
            </View>
            <View style={styles.safetyText}>
              <Text style={styles.cardTitle}>Undo last restore</Text>
              <Text style={styles.hint}>
                Safety snapshot from {formatDateTime(safety.savedAt)} before
                restoring {safety.sourceLabel}.
              </Text>
            </View>
          </View>
          <Text style={styles.safetyBody}>
            Stored only on this device. Undoing puts the pre-restore financial
            data back without touching app lock, reminders, or Google sign-in.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Undo last restore"
            disabled={disabled}
            onPress={confirmUndo}
            style={({ pressed }) => [
              styles.secondaryButton,
              pressed && styles.secondaryButtonPressed,
              disabled && styles.buttonDisabled,
            ]}>
            {busy === 'undoing' ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <>
                <Ionicons
                  name="arrow-undo-outline"
                  size={18}
                  color={colors.primary}
                />
                <Text style={styles.secondaryLabel}>Undo last restore</Text>
              </>
            )}
          </Pressable>
        </View>
      ) : null}

      <Text style={styles.sectionLabel}>Google account</Text>
      <View style={styles.card}>
        {checkingSession ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.hint}>Checking Google sign-in...</Text>
          </View>
        ) : account ? (
          <>
            <View style={styles.accountRow}>
              <View style={styles.accountIcon}>
                <Ionicons
                  name="logo-google"
                  size={20}
                  color={colors.primary}
                />
              </View>
              <View style={styles.accountText}>
                <Text style={styles.cardTitle}>
                  {account.email ?? account.name ?? 'Google account'}
                </Text>
                <Text style={styles.hint}>
                  Connected for Drive backup on this device
                </Text>
              </View>
            </View>

            <Text style={styles.bodyText}>
              Each backup creates a new file in the app&apos;s hidden Google
              Drive folder. After the upload is verified, older backups beyond
              the latest three are removed.
            </Text>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back up now to Google Drive"
              disabled={disabled}
              onPress={() => {
                void handleBackup();
              }}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
                disabled && styles.buttonDisabled,
              ]}>
              {busy === 'backing-up' ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons
                    name="cloud-upload-outline"
                    size={20}
                    color={colors.white}
                  />
                  <Text style={styles.primaryLabel}>Backup now</Text>
                </>
              )}
            </Pressable>

            <View style={styles.buttonRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Refresh cloud backups"
                disabled={disabled || refreshing}
                onPress={() => {
                  void refreshBackups();
                }}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  styles.flexButton,
                  pressed && styles.secondaryButtonPressed,
                  (disabled || refreshing) && styles.buttonDisabled,
                ]}>
                {refreshing ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <>
                    <Ionicons
                      name="refresh-outline"
                      size={18}
                      color={colors.primary}
                    />
                    <Text style={styles.secondaryLabel}>Refresh</Text>
                  </>
                )}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Disconnect Google Drive"
                disabled={disabled}
                onPress={confirmDisconnect}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  styles.flexButton,
                  pressed && styles.secondaryButtonPressed,
                  disabled && styles.buttonDisabled,
                ]}>
                {busy === 'disconnecting' ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <>
                    <Ionicons
                      name="log-out-outline"
                      size={18}
                      color={colors.primary}
                    />
                    <Text style={styles.secondaryLabel}>Disconnect</Text>
                  </>
                )}
              </Pressable>
            </View>
          </>
        ) : (
          <>
            <View style={styles.accountRow}>
              <View style={styles.accountIcon}>
                <Ionicons
                  name="cloud-outline"
                  size={20}
                  color={colors.primary}
                />
              </View>
              <View style={styles.accountText}>
                <Text style={styles.cardTitle}>Not connected</Text>
                <Text style={styles.hint}>
                  Sign in with Google to back up and restore through Drive.
                </Text>
              </View>
            </View>
            <Text style={styles.bodyText}>
              Google sign-in only requests your basic account email and the
              hidden Drive app-data folder used for backups.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Connect Google Drive"
              disabled={disabled || Boolean(setupIssue)}
              onPress={() => {
                void handleConnect();
              }}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
                (disabled || Boolean(setupIssue)) && styles.buttonDisabled,
              ]}>
              {busy === 'connecting' ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons
                    name="logo-google"
                    size={20}
                    color={colors.white}
                  />
                  <Text style={styles.primaryLabel}>Connect Google Drive</Text>
                </>
              )}
            </Pressable>
          </>
        )}
      </View>

      {account ? (
        <>
          <Text style={styles.sectionLabel}>Cloud backups</Text>
          <View style={styles.card}>
            {filesError ? (
              <Text style={styles.inlineError}>{filesError}</Text>
            ) : null}
            {files.length === 0 ? (
              <Text style={styles.emptyText}>
                {refreshing
                  ? 'Loading backups...'
                  : 'No backups yet. Tap Backup now to create the first one.'}
              </Text>
            ) : (
              files.map((file, index) => {
                const size = formatBytes(file.size);
                return (
                  <View
                    key={file.id}
                    style={[
                      styles.fileRow,
                      index < files.length - 1 && styles.rowDivider,
                    ]}>
                    <View style={styles.fileInfo}>
                      <Text style={styles.fileTitle} numberOfLines={1}>
                        {formatDateTime(file.createdTime)}
                      </Text>
                      <Text
                        style={styles.fileMeta}
                        numberOfLines={1}
                        ellipsizeMode="middle">
                        {size ? `${size} · ` : ''}
                        {file.name}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Preview restore from backup ${file.name}`}
                      disabled={disabled}
                      onPress={() => {
                        void handlePreviewRestore(file);
                      }}
                      style={({ pressed }) => [
                        styles.smallButton,
                        pressed && styles.secondaryButtonPressed,
                        disabled && styles.buttonDisabled,
                      ]}>
                      {downloadingId === file.id ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Text style={styles.smallButtonLabel}>Preview</Text>
                      )}
                    </Pressable>
                  </View>
                );
              })
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete all cloud backups"
            disabled={disabled}
            onPress={confirmDeleteCloudBackups}
            style={({ pressed }) => [
              styles.deleteButton,
              pressed && styles.dangerButtonPressed,
              disabled && styles.buttonDisabled,
            ]}>
            {busy === 'deleting' ? (
              <ActivityIndicator color={colors.danger} />
            ) : (
              <>
                <Ionicons
                  name="trash-outline"
                  size={18}
                  color={colors.danger}
                />
                <Text style={styles.dangerLabel}>Delete cloud backups</Text>
              </>
            )}
          </Pressable>
        </>
      ) : null}

      <Text style={styles.sectionLabel}>How backups work</Text>
      <View style={styles.infoCard}>
        <InfoRow
          icon="shield-checkmark-outline"
          title="Readable files, not encrypted"
          body="Backups are readable JSON stored in your Google account's hidden Drive app folder. Google account access protects them; there is no passphrase encryption, and the app lock PIN does not encrypt backups."
        />
        <InfoRow
          icon="time-outline"
          title="Manual backups for now"
          body="Backups only run when you tap Backup now. Automatic backup can be added later."
        />
        <InfoRow
          icon="lock-closed-outline"
          title="Device-only data stays local"
          body="Google sign-in credentials, app lock PIN data, reminders, local LLM configuration and API keys, and other device-only settings are never included in a backup."
        />
      </View>
    </ScrollView>
  );
}

function InfoRow({
  icon,
  title,
  body,
}: {
  icon: 'shield-checkmark-outline' | 'time-outline' | 'lock-closed-outline';
  title: string;
  body: string;
}) {
  return (
    <View style={styles.infoRow}>
      <View style={styles.iconCircle}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <View style={styles.infoText}>
        <Text style={styles.cardTitleSmall}>{title}</Text>
        <Text style={styles.hint}>{body}</Text>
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
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  eyebrow: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  eyebrowInside: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  title: {
    marginTop: spacing.xs,
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: spacing.sm,
    fontSize: typography.body,
    lineHeight: 22,
    color: colors.textMuted,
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
    paddingVertical: spacing.md,
  },
  previewCard: {
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.primaryMuted,
    padding: spacing.lg,
  },
  previewTitle: {
    marginTop: spacing.xs,
    fontSize: typography.heading,
    fontWeight: '800',
    color: colors.text,
  },
  previewMeta: {
    marginTop: spacing.xs,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
  previewWarning: {
    marginTop: spacing.md,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  chipText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.primary,
  },
  safetyCard: {
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  safetyHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  safetyText: {
    flex: 1,
    gap: 2,
  },
  safetyBody: {
    marginTop: spacing.md,
    marginBottom: spacing.md,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: '#FFFBEB',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FDE68A',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: '#FEF2F2',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FECACA',
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: '#ECFDF5',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#A7F3D0',
  },
  bannerIcon: {
    marginTop: 1,
    marginRight: spacing.sm,
  },
  warningBannerText: {
    flex: 1,
    fontSize: typography.caption,
    lineHeight: 19,
    color: '#92400E',
  },
  errorBannerText: {
    flex: 1,
    fontSize: typography.caption,
    lineHeight: 19,
    color: '#991B1B',
  },
  noticeBannerText: {
    flex: 1,
    fontSize: typography.caption,
    lineHeight: 19,
    color: '#065F46',
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  accountIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountText: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  cardTitleSmall: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  hint: {
    fontSize: typography.caption,
    lineHeight: 18,
    color: colors.textMuted,
  },
  bodyText: {
    marginTop: spacing.sm,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  primaryButton: {
    marginTop: spacing.md,
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  primaryButtonPressed: {
    backgroundColor: '#4338CA',
  },
  primaryLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  secondaryButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  secondaryButtonPressed: {
    backgroundColor: colors.primarySoft,
  },
  secondaryLabel: {
    color: colors.primary,
    fontSize: typography.body,
    fontWeight: '700',
  },
  dangerButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  dangerButtonPressed: {
    backgroundColor: '#FEF2F2',
  },
  dangerLabel: {
    color: colors.danger,
    fontSize: typography.body,
    fontWeight: '700',
  },
  deleteButton: {
    marginTop: spacing.md,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  flexButton: {
    flex: 1,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  inlineError: {
    paddingVertical: spacing.md,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.danger,
  },
  emptyText: {
    paddingVertical: spacing.lg,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  fileInfo: {
    flex: 1,
    gap: 2,
  },
  fileTitle: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  fileMeta: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  smallButton: {
    minWidth: 84,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.primaryMuted,
  },
  smallButtonLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primary,
  },
  infoCard: {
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
    paddingVertical: spacing.md,
  },
  infoText: {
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
});

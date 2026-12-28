import { Alert } from 'react-native';

export const PIN_RECOVERY_SUMMARY =
  'If you forget your PIN, it cannot be recovered. You would need to clear the app data or reinstall the app, then restore from a Google Drive backup if you made one.';

export function showForgotPinAlert(): void {
  Alert.alert(
    'Forgot your PIN?',
    'There is no PIN recovery or Google sign-in bypass. To use the app again, clear its data or uninstall and reinstall it. Only data you backed up to Google Drive can be restored; anything not backed up will be lost.',
    [{ text: 'OK' }],
  );
}

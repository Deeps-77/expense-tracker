# Google Drive backup setup (OAuth client IDs)

This is a one-time developer setup for the optional Google Drive backup/restore feature. End users do not configure anything; once the app is built with the right ID, they only see Google's normal account picker and permission screen.

- **App package:** `com.deeps77.expensetracker`
- **EAS project:** `expense-tracker` (owner `deeps-007`)
- **Environment variable:** `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
- **Drive scope:** `https://www.googleapis.com/auth/drive.appdata`

The Web Client ID is a public identifier embedded in the app bundle, not a secret. Never put a client secret in the app or commit `.env.local`.

## 1. Create or select the Google Cloud project

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create a project named **Expense Tracker** (or select an existing project for this app).
3. Make sure the project is selected in the top bar.

## 2. Enable the Google Drive API

1. Go to **APIs & Services → Library**.
2. Search for **Google Drive API**.
3. Open it and click **Enable**.

## 3. Configure the OAuth consent screen

Google Cloud may show this area as **Google Auth Platform** or **OAuth consent screen**.

1. **Branding / Audience**
   - App name: `Expense Tracker`
   - User type: **External**
   - Add a support email and developer contact email.
2. **Testing**
   - While in **Testing** status, add every Google account that will test sign-in under **Test users**.
3. **Data Access / Scopes**
   - Add `https://www.googleapis.com/auth/drive.appdata`.
   - Basic sign-in also uses `openid` and `email`; those are included by the app's sign-in request.
4. When ready for real users, publish the OAuth app as required by the console and complete any verification steps it requests.

## 4. Create the Web Client ID

1. Go to **Google Auth Platform → Clients → Create client** (or **APIs & Services → Credentials → Create credentials → OAuth client ID**).
2. Application type: **Web application**.
3. Name: `Expense Tracker Web Client`.
4. Leave redirect URIs and JavaScript origins blank; the native Google Sign-In flow only needs the client ID.
5. Click **Create**.
6. Copy the **Client ID**. It looks like:

   ```text
   123456789012-abc123def456.apps.googleusercontent.com
   ```

   Ignore the client secret; the app does not use it.

## 5. Get the Android signing SHA-1

Google verifies the installed Android app by package name plus signing certificate SHA-1.

### EAS preview/production builds

View the EAS-managed keystore:

- **Expo dashboard:** `expo.dev → deeps-007 → expense-tracker → Credentials → Android → Keystore → SHA-1`
- **CLI:**

  ```powershell
  npx eas-cli@latest login
  npx eas-cli@latest credentials -p android
  ```

If no keystore exists yet, run a preview build or configure Android credentials first so EAS generates one. If preview and production use the same EAS keystore, one Android client covers both.

### Optional: local debug builds

For `npx expo run:android`, also register the debug keystore SHA-1. On Windows:

```powershell
keytool -list -v -keystore "$env:USERPROFILE\.android\debug.keystore" -alias androiddebugkey -storepass android -keypass android
```

### Google Play App Signing

If distributing through Google Play later, add the **Play app signing key SHA-1** from Play Console as an additional Android OAuth client.

## 6. Create the Android OAuth client

1. Go to **Google Auth Platform → Clients → Create client**.
2. Application type: **Android**.
3. Name: `Expense Tracker Android`.
4. Package name: `com.deeps77.expensetracker`.
5. Paste the SHA-1 fingerprint.
6. Click **Create**.

The Android client ID does not go into the app code; Google matches the installed APK automatically.

## 7. Configure `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`

### Local builds

Create `.env.local` in the repository root (already ignored by Git):

```env
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
```

This is used by local `npx expo run:android` / development builds.

### EAS cloud builds

EAS cloud builds do **not** read `.env.local`. Add the variable to the Expo project's environment variables for **both** `preview` and `production`, with **Plain text** visibility:

```powershell
npx eas-cli@latest env:set --name EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID --value "your-web-client-id.apps.googleusercontent.com" --environment preview --visibility plaintext
npx eas-cli@latest env:set --name EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID --value "your-web-client-id.apps.googleusercontent.com" --environment production --visibility plaintext
```

Or add it in the dashboard under **Project → Environment variables**. Optionally set `"environment": "preview"` / `"production"` explicitly on the build profiles in `eas.json`.

`EXPO_PUBLIC_*` values are inlined at bundle time. After changing the ID, create a new build.

## 8. Build and verify

```powershell
npm run build:apk
```

Install the APK on a physical Android phone with Google Play Services, then:

1. Open **Settings → Google Drive backup**.
2. Confirm there is no "not configured" banner.
3. Tap **Connect Google Drive**, choose a Google account, and approve access.
4. Tap **Backup now** and verify the backup appears in the list.

For local native builds, `npx expo run:android` with `.env.local` can be used instead. Google Sign-In does not work in Expo Go.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| "Google Drive backup is not configured in this build" | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` was missing from the build environment. Set it for the EAS environment and rebuild. |
| `DEVELOPER_ERROR` | Package name/SHA-1 mismatch with the installed APK, or the Web Client ID doesn't match the Google Cloud project. |
| Access blocked / sign-in denied | The account isn't in **Test users** while the OAuth app is in Testing, or the consent screen isn't configured. |
| Sign-in works but Drive calls fail | Google Drive API is disabled, or the `drive.appdata` scope wasn't approved. |
| Preview works but Play build fails | Play App Signing uses a different signing SHA-1; create an Android OAuth client for the Play app signing key too. |

## Quick checklist

- [ ] Google Drive API enabled
- [ ] OAuth consent screen configured with `drive.appdata`
- [ ] Test users added (while Testing)
- [ ] Web OAuth client created; client ID copied
- [ ] Android OAuth client created with package + signing SHA-1
- [ ] `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` set in `.env.local` for local builds
- [ ] `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` set for EAS `preview` and `production`
- [ ] New APK built and verified on a physical Android device

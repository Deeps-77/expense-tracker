# Expense Tracker

Android-first, local-first expense tracker built with Expo (SDK 58), React Native, TypeScript, Drizzle ORM, and SQLite.

**Current status: Milestone 12 with optional app lock and Google Drive backup** — multiple bank/cash/credit accounts, income and transfers alongside expenses, net worth by currency, a five-tab finance layout, PDF/Excel/CSV statement import with a visual column mapper, per-account saved templates, import history with undo, monthly budgets with category and account breakdowns, and savings goals with contributions and an emergency-fund flag, plus a cashflow trend, net-worth history sparkline, by-account spending, category management, currency choice, month navigation, search/filters, insights charts, CSV export, daily reminder, an optional 4- or 6-digit PIN app lock, and optional manual Google Drive backup/restore. Data stays on-device unless you choose to upload a manual backup to Google Drive; the schema is sync-ready even though continuous sync is not enabled yet.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Expo SDK 58 + React Native 0.88, TypeScript (strict) |
| Navigation | Expo Router (JavaScript tabs + Stack modal) |
| Database | SQLite via `expo-sqlite`, Drizzle ORM, drizzle-kit migrations |
| Charts | `react-native-svg` (custom donut + daily bars, no chart library) |
| Export | `expo-file-system` to write the CSV, `expo-sharing` for the share sheet |
| Reminders | `expo-notifications` (local notifications only, no push server) |
| Google Drive backup | `react-native-nitro-google-signin` + Google Drive REST API (hidden `appDataFolder`) |
| App lock | Custom PIN pad, salted SHA-256 hash + throttling in `expo-secure-store` |
| IDs | Client-generated UUID v4 (`expo-crypto`) |
| Testing | Jest 30 + `jest-expo` |

## Getting started

**Prerequisites:** Node.js 20+ (developed on Node 26), npm, Git, and the [Expo Go](https://expo.dev/go) app on an Android phone.

```bash
git clone https://github.com/deeps-77/expense-tracker.git
cd expense-tracker
npm install
npx expo start
```

Install **Expo Go** on an Android phone and scan the QR code to try the core offline app; `expo-sqlite`, `expo-crypto`, the native date picker, `react-native-svg`, local notifications, the file system, sharing, and vector icons are bundled in Expo Go. **Google Drive backup uses native Google Sign-In and does not run in Expo Go.** Use a development or preview build (`npx expo run:android` or the EAS preview APK) to test Google sign-in, backup/restore, and the app-lock lifecycle on a device. The core finance app still works in Expo Go without signing in to Google or setting a PIN.

## Using the app

- **Tabs** — **Home** (net worth, this month's income/expenses, accounts, recent entries), **Accounts**, **Transactions**, **Budgets**, and **Insights**. Settings is the gear on Home.
- **Add** — tap **+**, choose **Expense**, **Income**, or **Transfer**, then pick the account, amount, category (not for transfers), and date. Transfers move money between two accounts in the same currency and never count as spending.
- **Accounts** — add a bank, cash, wallet, credit-card, investment, or loan account with its own currency and a one-time starting balance. Enter the opening balance once when you first add entries or import a statement; later months carry the previous month's closing balance forward automatically. Credit cards and loans are liabilities: enter the amount owed and it subtracts from net worth. An account with history can be archived instead of deleted, and the last active account is protected.
- **Net worth** — Home and Accounts total assets minus liabilities, grouped by currency. Amounts are never converted between currencies; accounts in different currencies get separate cards.
- **Edit/Delete** — tap any entry to change its type, account, amount, category, date, or note. Long-press a row to delete it. Deleting a transfer removes both sides because it is one row.
- **Categories** — **Settings → Categories** to add, rename, recolor, or delete categories. Deleting a category hides it from new entries; existing entries keep their label.
- **Search & filters** — the Transactions tab filters by month, search text, type, one or more categories, one or more accounts, and sort order. The account filter includes incoming transfers.
- **Statement import** — **Accounts → Import** or **Settings → Import statement**. Pick the destination account first, then a digital PDF, Excel (`.xlsx`/`.xls`), or CSV file. When a PDF layout is not recognised, the column mapper lets you assign Date, Description, Debit, Credit, and Balance by tapping the column headers, previews the rows, and can save the mapping as an account-specific template. Opening and closing balances detected on the statement are shown in the preview with an optional **Apply statement balances** toggle (off by default); turn it on when importing a previous month's statement so that month and the following month start from the statement's printed balances. Re-importing the same statement skips rows that are already in that account, and **Settings → Import history** shows every import with counts and an **Undo import** action that also reverts any statement balance corrections. Scanned/image-only PDFs show a clear "no text" error instead.
- **Currency** — **Settings → Currency** sets the default for new accounts (INR until changed). Each account keeps one currency, and transactions inherit their account's currency.
- **Insights** — a month switcher, category donut with legend, daily spending bars, a month-over-month card, spending by account, a six-month **cashflow trend** (income vs expenses per month), and a **net worth** month-end sparkline. Categories are ordered by spend and currencies are never mixed.
- **Budgets** — the Budgets tab picks a month and shows spend against the overall monthly limit, with a progress bar that turns amber at 80% and red when over. Category and account budgets appear as breakdowns when set, and Home shows an alert card when you are near or over. A budget keeps its currency, and transfers/investments never count as spending. The budget form also supports carrying leftover into the next month.
- **Savings goals** — create a goal from the Budgets tab with a target, icon, and optional emergency-fund flag. Add contributions as you save; progress is shown on the Budgets tab and the goal flips to *achieved* when fully funded.
- **CSV export** — **Settings → Export CSV** builds a spreadsheet of every transaction or the current month and opens the Android share sheet. The file is written to the app cache; nothing is uploaded.
- **Daily reminder** - **Settings → Daily reminder** schedules one local notification per day. Android 13+ asks for notification permission on first save; no account or server is involved.
- **App lock** — optional under **Settings → App lock**. On first open, choose a 4- or 6-digit PIN or skip. When enabled, the app asks for the PIN on every cold start and every return from the background, including after Google sign-in or the document picker; pending flows continue after unlocking. The custom keypad masks input and submits automatically; repeated wrong PINs trigger an escalating cooldown that survives restarts. Changing or turning off the lock requires the current PIN. The PIN is a privacy gate on this device, not database encryption, and there is no PIN recovery or Google sign-in bypass: a forgotten PIN requires clearing app data or reinstalling, then restoring a Drive backup if one exists. Only a salted PIN hash and throttling state are stored in Android/iOS secure storage, never the plaintext PIN.
- **Google Drive backup** — optional under **Settings → Google Drive backup**. Connect a Google account (only `openid`, `email`, and the hidden Drive app-data scope), tap **Backup now** to create a new timestamped JSON file, preview a cloud backup with its record counts, and **Replace local data** to restore it after confirmation. A local safety snapshot is saved before restoring so **Undo last restore** can put the previous data back. The three newest backups are kept; older ones are deleted only after a new upload is read back and verified. **Delete cloud backups** is separate from **Disconnect**, and disconnecting leaves local data and cloud files intact. Backups are readable JSON protected by Google account access (no passphrase encryption), and Google credentials, PIN data, reminders, local LLM config/API keys, and other device-only settings are excluded. The rest of the app works without Google sign-in, Drive, or a client ID.
- **Local LLM** - **Settings → Local LLM** connects Ollama or an OpenAI-compatible server (LM Studio, llama.cpp, vLLM, LocalAI, OpenAI, and others). Enter the server URL, optional password / API key, and model; load the server's installed models and test the connection. Chat uses the local model first and falls back to Cloudflare Workers AI when no local LLM is configured. On a computer, use its LAN IP (for example `http://192.168.1.20:11434`) and make sure Ollama listens on `0.0.0.0`. Android builds allow cleartext HTTP for LAN servers; keep them on a trusted network or put HTTPS in front when exposing them.

All deletes are soft (`deleted_at`), so nothing is physically removed — that keeps the door open for sync and tombstones later.

## Optional Google Drive setup

For a full walkthrough with CLI commands and troubleshooting, see [`docs/google-drive-backup-setup.md`](docs/google-drive-backup-setup.md).

Google Drive backup is disabled gracefully until a Google OAuth Web Client ID is present at bundle time. No `google-services.json` or Google Services Gradle plugin is required on Android; the app passes the Web Client ID explicitly to native Google Sign-In.

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project and enable the **Google Drive API**.
2. Configure the OAuth consent screen. While the app is in testing, add the Google accounts you will use as test users.
3. Create an OAuth client ID of type **Web application** and use its client ID as `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
4. Create an OAuth client ID of type **Android** with package name `com.deeps77.expensetracker` and the SHA-1 fingerprint of the keystore used to sign the installed build. For EAS preview/production builds, get the keystore SHA-1 with `npx eas-cli@latest credentials`; debug/local builds also need the debug keystore SHA-1.
5. Set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in `.env.local` for local native builds and in the EAS project's environment variables for cloud builds, then rebuild the native app. Changing the value later requires a rebuild because it is inlined into the bundle.
6. Install the new build, open **Settings → Google Drive backup**, tap **Connect Google Drive**, and allow Drive access. If sign-in reports a configuration error, check the package name, signing SHA-1, Drive API, and Web Client ID.

Android-first: an iOS build would additionally need an iOS OAuth client and reversed-client-ID URL scheme configuration. Without these settings, Google Drive backup stays disabled and the rest of the app works normally.

## Scripts

```bash
npm start             # start the dev server
npm run android       # start and open on an Android emulator/device
npm run typecheck     # tsc --noEmit
npm run lint          # ESLint (Expo flat config)
npm test              # Jest unit tests
npm run db:generate   # generate a migration after changing the schema
npm run build:apk     # EAS cloud build → installable Android APK
npm run build:aab     # EAS cloud build → Play Store app bundle
```

## Building an APK

The Android package is `com.deeps77.expensetracker`; it is permanent once the app is published. Builds run in the cloud with EAS, so no Android Studio is required.

```bash
npx eas-cli@latest login   # one-time, uses your Expo account
npm run build:apk
```

The first build asks EAS to generate an Android keystore — accept it and let EAS store the credentials. When the build finishes, open the printed URL, download the `.apk`, and install it on an Android phone (allow "install unknown apps" if prompted). `eas.json` defines the `preview` profile as an APK and the `production` profile as an AAB for Google Play.

Android builds are restricted to `arm64-v8a` via the `expo-build-properties` plugin in `app.json`, keeping the APK smaller. Install it on a physical 64-bit ARM phone; it will not run on x86/x86_64 emulators.

Release builds also enable cleartext HTTP (`usesCleartextTraffic`) so the app can reach local Ollama and OpenAI-compatible servers on your LAN. Keep those servers on a trusted network; use HTTPS if exposing them beyond it.

The preview APK is size-optimized for internal sideloading: R8 minification, resource shrinking, PNG crunching, bundle compression, and legacy (compressed native library) packaging; unused native modules are excluded from autolinking; only one icon font (a 22 KB Ionicons subset) and the referenced app images are bundled; PDF text extraction skips unused image decoders; and statement import uses the compact SheetJS build. The native Google Sign-In/Nitro modules and SecureStore add some size compared with earlier milestones; a fresh preview build is required after they are added.

## Collaborating

The repository is public, but only invited collaborators can push to it. The owner can add teammates via **GitHub → Settings → Collaborators → Add people**.

**Workflow**

1. Pull the latest `main` and create a feature branch, e.g. `git checkout -b feat/date-picker`.
2. Keep changes focused and run `npm run typecheck && npm run lint && npm test` before pushing.
3. Open a pull request and get one review before merging.
4. Prefer squash merges so `main` stays readable.

**Rules of the road**

- Never hand-edit generated schema DDL — edit `src/db/schema.ts` and run `npm run db:generate`. Data backfills inside a generated migration (as in `0001`) are the one deliberate exception; validate them against a copy of the old schema before committing.
- Screens go through repositories in `src/features/*`; no SQL in components.
- The money/date invariants in [Data model](#data-model) are non-negotiable.
- Never commit `node_modules`, `.expo`, `dist`, or credentials.

**Testing on a phone**

Each developer runs `npx expo start` on their own machine and scans the QR code with Expo Go for the core finance features. If you are not on the same Wi-Fi, use `npx expo start --tunnel`. For Google Drive backup and native app-lock verification, build and install a development or preview build (`npx expo run:android` or `npm run build:apk`) on a physical phone; Google Sign-In is not available in Expo Go. The app is local-first, so every device keeps its own SQLite database, Google session, and PIN during development — data is not shared between teammates unless each person connects their own Google account and restores a backup.

## Project structure

```
src/
  app/                        # Expo Router routes only
    _layout.tsx               # Stack + migration/seed + app-lock splash gate
    (tabs)/_layout.tsx        # five-tab bar
    (tabs)/index.tsx          # Home: net worth, month cashflow, accounts, recent
    (tabs)/accounts.tsx       # accounts, balances, net worth, archive
    (tabs)/transactions.tsx   # ledger with type/account/category filters
    budgets.tsx               # monthly budget progress + savings goals
    (tabs)/insights.tsx       # category donut, daily trend, cashflow trend, net worth, by-account
    goal-form.tsx             # create/edit savings goal + contributions
    settings.tsx              # preferences, Local LLM, import/export, reminders, app info
    llm-settings.tsx          # Ollama / OpenAI-compatible URL, auth, model list, test
    chat-settings.tsx         # Cloudflare fallback + assistant answer tuning
    (tabs)/chat.tsx           # spending assistant chat
    account-form.tsx          # add/edit/archive an account
    add.tsx                   # add expense/income/transfer modal
    edit/[id].tsx             # edit/delete an entry modal
    currency.tsx              # currency picker modal
    budget.tsx                # set/remove a month's budget
    categories.tsx            # category list modal
    category-form.tsx         # new/edit-category modal
    export.tsx                # CSV export modal
    import-statement.tsx      # file picker, column mapper, import preview
    statement-history.tsx     # past imports with undo
    reminder.tsx              # daily reminder modal
    app-lock.tsx              # optional PIN status, change, and turn off
    google-drive-backup.tsx   # Google Drive backup/restore screen
  db/
    schema.ts                 # Drizzle table definitions
    client.ts                 # SQLite connection (WAL, FK, change listener)
    migrations/               # generated by drizzle-kit — commit these
  features/
    accounts/repository.ts    # CRUD, archive, live balances
    accounts/balances.ts      # net-worth grouped by currency
    accounts/AccountForm.tsx
    transactions/repository.ts    # ledger queries, add/update, transfers
    transactions/filters.ts       # search/type/account/category/sort helpers
    transactions/types.ts         # entry vs ledger transaction types
    transactions/TransactionForm.tsx
    categories/repository.ts  # seed, create, update, soft delete
    categories/CategoryForm.tsx
    statements/               # parsers, PDF text extraction, column mapping
    statements/templates.ts   # per-account saved column templates
    statements/repository.ts  # import write, history, undo
    insights/aggregate.ts     # pure currency/category/daily/month comparison
    insights/CashflowTrend.tsx # per-month income vs expense bars
    insights/NetWorthSparkline.tsx # month-end net worth line chart
    insights/CategoryDonut.tsx
    insights/DailyTrendChart.tsx
    insights/MonthChangeCard.tsx
    budgets/repository.ts     # budget-limit lookup/upsert/soft-delete (v2)
    budgets/progress.ts       # pure spend-vs-budget math and thresholds
    budgets/BudgetSummaryCard.tsx
    budgets/BudgetForm.tsx
    goals/repository.ts       # savings-goal CRUD, contributions, progress
    settings/repository.ts    # key/value settings incl. currency
    settings/useCurrency.ts   # live currency preference
    export/csv.ts             # pure RFC 4180 CSV builder
    export/repository.ts      # one-shot transaction export query
    reminders/reminder.ts     # pure time parsing/formatting helpers
    reminders/repository.ts   # persisted reminder preference
    reminders/useReminderSettings.ts
    reminders/notifications.ts # local notification scheduling + permission
    reminders/ReminderForm.tsx
    llm/configSchema.ts       # pure local LLM config validation
    llm/config.ts             # persisted local LLM connection
    llm/client.ts             # Ollama + OpenAI-compatible model list/chat client
    chat/ragAdapter.ts        # spending snapshot + local/Cloudflare selection
    appLock/                  # PIN rules, keypad/setup/verify, SecureStore repo, lock provider
    backup/snapshot.ts        # backup format v1 validation, summaries, and size helpers
    backup/repository.ts      # read portable data + transactional replace
    backup/driveClient.ts     # Drive list/upload/verify/download/delete REST client
    backup/googleAuth.ts      # native Google Sign-In + Drive token provider
    backup/service.ts         # restore + local safety snapshot undo
  lib/
    money.ts                  # parse/format integer minor units
    dates.ts                  # local calendar-date helpers
    constants.ts
  ui/theme.ts                 # colors, spacing, radii, type scale
```

## Data model

- `accounts` — name, type (`bank`, `cash`, `wallet`, `credit_card`, `investment`, `loan`), currency, one-time opening balance (and its as-of date), liability flag, credit limit, archive flag, timestamps, `deleted_at`
- `account_opening_balances` — optional month-start balance corrections (for example from imported statements), applied as carry-forward anchors; soft-deleted via `deleted_at`
- `transactions` — `account_id`, type (`expense`, `income`, `transfer`, `investment`, `adjustment`), `amount_minor`, `currency`, `category_id`, `transfer_account_id` (transfers only), status, fingerprint, `occurred_on` (`YYYY-MM-DD`), note, timestamps, `deleted_at`
- `categories` — name, emoji, color, sort order, timestamps, `deleted_at`
- `budgets` — legacy per-month limit, kept for reference; the app now uses `budget_limits`
- `budget_limits`, `savings_goals`, `goal_contributions` — category/account budgets, goals, emergency fund
- `statement_templates`, `statement_imports` — import mappings and history
- `settings` — key/value; only the portable `currency` preference travels in backups. Reminders, local LLM config/API keys, chat tuning, and legacy column templates stay device-only.

A transfer is a **single row**: money leaves `account_id` and arrives in `transfer_account_id`, so the two balances cannot drift apart. Credit-card and loan balances are stored signed (money owed is negative), making net worth a plain sum.

**Rules that keep the app correct and sync-ready:**

1. Money is always stored as integer minor units. Never use floats.
2. Calendar dates are local `YYYY-MM-DD` strings, not timestamps — no timezone drift at month boundaries.
3. All IDs are client-generated UUIDs (no autoincrement), so rows can be created offline and merged later.
4. Deletes are soft. Reads filter `deleted_at IS NULL`.
5. Each account has exactly one currency; transactions inherit it and are never converted.
6. Screens never write SQL directly — they call repositories in `src/features/*`.
7. Every syncable table has `created_at` / `updated_at` (epoch ms).

## Migrations

Edit `src/db/schema.ts`, then:

```bash
npm run db:generate
```

This produces SQL in `src/db/migrations/` plus a `migrations.js` bundle. Commit all generated files. Migrations are applied at startup by `useMigrations` in `src/app/_layout.tsx`; the app shows a loading state until they finish and the default categories are seeded.

The `.sql` import pipeline requires both `babel.config.js` (`babel-plugin-inline-import`) and `metro.config.js` (adds `sql` to source extensions).

## Roadmap

- [x] **M0** Project setup, TypeScript, router, theme
- [x] **M1** Schema, migrations, seed, repositories, add + list vertical slice, unit tests
- [x] **M2** Edit/delete UI, category management, native date picker, currency selection
- [x] **M3** Month navigation, search, filters
- [x] **M4** Insights charts (category donut, daily trend, month-over-month)
- [x] **M5** Monthly budgets + progress
- [x] **M6** CSV export, daily reminder, settings
- [x] **M7** PDF statement import, text extraction, visual column mapper, saved templates
- [x] **M8** Accounts, income, transfers, net worth, five-tab finance layout, statement import history groundwork
- [x] **M9** Per-account import templates, import history with undo, duplicate skipping
- [x] **M10** Balance reconciliation and richer duplicate review *(deferred; diagnostics show balance match rate)*
- [x] **M11** Category budgets, savings goals, emergency fund, budget alerts
- [x] **M12** Account/category analytics, income-vs-expense trends, net worth history sparkline
- [x] **M12.1** Optional 4/6-digit app lock PIN and manual Google Drive backup/restore
- [ ] **M13** App icon, EAS Build (APK/AAB), Play Console release

## Known next steps

- Build a native preview APK with `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` and the release keystore SHA-1 registered, then verify Google Drive backup/restore and the app-lock lifecycle (including external sign-in/picker returns and PIN cooldowns) on a physical Android device.
- Verify the share sheet and reminder delivery on a physical Android device.
- Replace the Expo template icon/splash assets before releasing.
- `drizzle-orm@0.45.4` is stable v0; Drizzle v1 is in RC. Upgrade deliberately, not automatically.

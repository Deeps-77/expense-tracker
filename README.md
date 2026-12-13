# Expense Tracker

Android-first, local-first expense tracker built with Expo (SDK 58), React Native, TypeScript, Drizzle ORM, and SQLite.

**Current status: Milestone 6** — scaffold, sync-ready data layer, add/edit/delete expenses, native date picker, category management, configurable currency (INR/USD/EUR/GBP), month navigation, search, filters, live insights charts, monthly budgets with progress, CSV export, and a local daily reminder. The schema is designed to be sync-ready even though sync itself is not enabled yet.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Expo SDK 58 + React Native 0.88, TypeScript (strict) |
| Navigation | Expo Router (JavaScript tabs + Stack modal) |
| Database | SQLite via `expo-sqlite`, Drizzle ORM, drizzle-kit migrations |
| Charts | `react-native-svg` (custom donut + daily bars, no chart library) |
| Export | `expo-file-system` to write the CSV, `expo-sharing` for the share sheet |
| Reminders | `expo-notifications` (local notifications only, no push server) |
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

Install **Expo Go** on an Android phone and scan the QR code. No Android Studio or native build is required for this milestone — `expo-sqlite`, `expo-crypto`, the native date picker, `react-native-svg`, local notifications, the file system, sharing, and vector icons are all bundled in Expo Go. Only remote push notifications would require a development build; this app schedules local notifications exclusively.

## Using the app

- **Add** — tap the **+** button, enter an amount, pick a category and date, and optionally add a note.
- **Edit** — tap any expense row to change its amount, category, date, or note.
- **Delete** — tap **Delete expense** on the edit screen, or long-press a row on Home.
- **Categories** — **Settings → Categories** to add, rename, recolor, or delete categories. Deleting a category hides it from new expenses; existing expenses keep their label.
- **Dates & Month navigation** — the date picker defaults to today and can backdate an expense. Use the month arrows (and **This month** shortcut) on Home to browse any month, or toggle **All months** in the filter panel.
- **Search & Filters** — search expenses by note or category name, filter by one or more categories via the horizontal chip bar, and sort by newest, oldest, highest, or lowest amount.
- **Currency** — **Settings → Currency** switches between INR, USD, EUR, and GBP (USD is the initial default). The choice applies to new expenses; existing transactions keep the currency they were saved in. If a month has mixed currencies, Home shows a total per currency instead of adding unlike units.
- **Insights** — the Insights tab has its own month switcher, a category donut with a legend, a daily spending bar chart, and a month-over-month card. Tap a bar to see that day's total. Categories are ordered by spend, and months with more than one currency get currency chips so chart data is never mixed. The comparison only uses the selected currency and the immediately preceding month.
- **Monthly budget** — pick a month on Home and tap **Set a monthly budget** (or use **Settings → Monthly budget** for the current month). Enter one limit; Home then shows spend against it, a progress bar, and how much is left or over. The bar turns amber at 80% and red when the limit is exceeded. A budget keeps the currency it was saved in, and only expenses in that currency count toward it.
- **CSV export** — **Settings → Export CSV** builds a spreadsheet of all transactions or the current month and opens the Android share sheet. The file is written to the app cache; nothing is uploaded. Columns are date, type, category, amount, currency, and note, with RFC 4180 escaping and a UTF-8 BOM for Excel.
- **Daily reminder** — **Settings → Daily reminder** turns on one local notification per day at a chosen time. Android 13+ asks for notification permission on first save. The reminder is scheduled on-device and can be changed or turned off at any time; no account or server is involved.

All deletes are soft (`deleted_at`), so nothing is physically removed — that keeps the door open for sync and tombstones later.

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

## Collaborating

The repository is public, but only invited collaborators can push to it. The owner can add teammates via **GitHub → Settings → Collaborators → Add people**.

**Workflow**

1. Pull the latest `main` and create a feature branch, e.g. `git checkout -b feat/date-picker`.
2. Keep changes focused and run `npm run typecheck && npm run lint && npm test` before pushing.
3. Open a pull request and get one review before merging.
4. Prefer squash merges so `main` stays readable.

**Rules of the road**

- Never hand-edit files under `src/db/migrations/` — edit `src/db/schema.ts` and run `npm run db:generate`.
- Screens go through repositories in `src/features/*`; no SQL in components.
- The money/date invariants in [Data model](#data-model) are non-negotiable.
- Never commit `node_modules`, `.expo`, `dist`, or credentials.

**Testing on a phone**

Each developer runs `npx expo start` on their own machine and scans the QR code with Expo Go. If you are not on the same Wi-Fi, use `npx expo start --tunnel`. The app is local-first, so every device keeps its own SQLite database during development — data is not shared between teammates.

## Project structure

```
src/
  app/                        # Expo Router routes only
    _layout.tsx               # Stack + migration/seed gate
    (tabs)/_layout.tsx        # JS tab bar
    (tabs)/index.tsx          # Home: month total + transactions
    (tabs)/insights.tsx       # category donut + daily trend
    (tabs)/settings.tsx       # preferences, export, reminders, app info
    add.tsx                   # add-expense modal
    edit/[id].tsx             # edit/delete-expense modal
    currency.tsx              # currency picker modal
    budget.tsx                # set/remove a month's budget
    categories.tsx            # category list modal
    category-form.tsx         # new/edit-category modal
    export.tsx                # CSV export modal
    reminder.tsx              # daily reminder modal
  db/
    schema.ts                 # Drizzle table definitions
    client.ts                 # SQLite connection (WAL, FK, change listener)
    migrations/               # generated by drizzle-kit — commit these
  features/
    transactions/repository.ts
    transactions/filters.ts          # search, category, and sort filter helpers
    transactions/TransactionForm.tsx   # shared add/edit form + date picker
    categories/repository.ts  # seed, create, update, soft delete
    categories/CategoryForm.tsx
    insights/aggregate.ts     # pure currency/category/daily/month comparison
    insights/CategoryDonut.tsx
    insights/DailyTrendChart.tsx
    insights/MonthChangeCard.tsx
    budgets/repository.ts     # live budget lookup, upsert, soft delete
    budgets/progress.ts       # pure spend-vs-budget math and thresholds
    budgets/BudgetSummaryCard.tsx
    budgets/BudgetForm.tsx
    settings/repository.ts    # key/value settings incl. currency
    settings/useCurrency.ts   # live currency preference
    export/csv.ts             # pure RFC 4180 CSV builder
    export/repository.ts      # one-shot transaction export query
    reminders/reminder.ts     # pure time parsing/formatting helpers
    reminders/repository.ts   # persisted reminder preference
    reminders/useReminderSettings.ts
    reminders/notifications.ts # local notification scheduling + permission
    reminders/ReminderForm.tsx
  lib/
    money.ts                  # parse/format integer minor units
    dates.ts                  # local calendar-date helpers
    constants.ts
  ui/theme.ts                 # colors, spacing, radii, type scale
```

## Data model

- `transactions` — `amount_minor` (integer cents), `currency`, `category_id`, `occurred_on` (`YYYY-MM-DD`), `note`, timestamps, `deleted_at`
- `categories` — name, emoji, color, sort order, timestamps, `deleted_at`
- `budgets` — month key (`YYYY-MM`) primary key, limit in minor units
- `settings` — key/value

**Rules that keep the app correct and sync-ready:**

1. Money is always stored as integer minor units. Never use floats.
2. Expense dates are local calendar strings, not timestamps — no timezone drift at month boundaries.
3. All IDs are client-generated UUIDs (no autoincrement), so rows can be created offline and merged later.
4. Deletes are soft. Reads filter `deleted_at IS NULL`.
5. Screens never write SQL directly — they call repositories in `src/features/*`.
6. Every syncable table has `created_at` / `updated_at` (epoch ms).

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
- [ ] **M7** App icon, EAS Build (APK/AAB), Play Console release

## Known next steps

- Verify the share sheet and reminder delivery on a physical Android device.
- Replace the Expo template icon/splash assets before releasing.
- `drizzle-orm@0.45.4` is stable v0; Drizzle v1 is in RC. Upgrade deliberately, not automatically.

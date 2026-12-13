import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';

import * as schema from './schema';

export const DATABASE_NAME = 'expense-tracker.db';

export const expoDb = openDatabaseSync(DATABASE_NAME, {
  // Required by Drizzle's `useLiveQuery` to rerun queries on writes.
  enableChangeListener: true,
});

expoDb.execSync('PRAGMA journal_mode = WAL;');
expoDb.execSync('PRAGMA foreign_keys = ON;');

export const db = drizzle(expoDb, { schema });

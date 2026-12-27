import {SqliteDatabase} from './driver';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SCHEMA_VERSION = 1;

function verify(db: SqliteDatabase): void {
  const integrity = db.pragma('integrity_check') as Array<Record<string, unknown>>;
  if (integrity.length !== 1 || Object.values(integrity[0])[0] !== 'ok') throw new Error('Database integrity check failed');
  if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Database foreign key check failed');
  const version = db.pragma('user_version', { simple: true });
  if (version !== SCHEMA_VERSION) throw new Error(`Incompatible database schema version: ${version}`);
  const rows = db.prepare('SELECT version, name FROM schema_migration ORDER BY version').all() as Array<{version: number; name: string}>;
  if (rows.length !== 1 || rows[0].version !== 1 || rows[0].name !== '001_core_schema') throw new Error('Database migration history is incompatible');
}

/** The caller owns the returned connection and must close it. */
export function openDatabase(file: string, migrationSql?: string): SqliteDatabase {
  const db = new SqliteDatabase(file);
  try {
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL');
    const version = db.prepare('SELECT sqlite_version() AS version, json_valid(?) AS json').get('{}') as {version: string; json: number};
    const parts = version.version.split('.').map(Number);
    if (parts[0] < 3 || (parts[0] === 3 && parts[1] < 38) || version.json !== 1) throw new Error('SQLite 3.38 or newer with JSON support is required');
    const current = db.pragma('user_version', { simple: true });
    if (current === 0) {
      const objects = db.prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get();
      if (objects) throw new Error('Unversioned database is not empty');
      try {
        db.exec(migrationSql ?? readFileSync(resolve(__dirname, '../../../../migrations/001_core_schema.sql'), 'utf8'));
      } catch (error) {
        if (db.inTransaction) db.exec('ROLLBACK');
        throw error;
      }
    } else if (current !== SCHEMA_VERSION) {
      throw new Error(`Incompatible database schema version: ${current}`);
    }
    verify(db);
    return db;
  } catch (error) {
    db.close();
    throw new Error(`Unable to open database: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/** Future migrations must call this on a unique destination before changing an existing database. */
export async function backupBeforeMigration(db: SqliteDatabase, destination: string): Promise<void> {
  if (existsSync(destination)) throw new Error('Backup destination already exists');
  await db.backup(destination);
  const copy = new SqliteDatabase(destination, { readonly: true, fileMustExist: true });
  try { verify(copy); } finally { copy.close(); }
}

export function immediateTransaction<T>(db: SqliteDatabase, action: () => T): T {
  return db.transaction(action).immediate();
}

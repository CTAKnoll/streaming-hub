import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../../src/infrastructure/sqlite/database';

export function temporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), 'hub-db-'));
  const file = join(directory, 'test.sqlite');
  const db = openDatabase(file);
  return { db, file, directory, cleanup: () => { if (db.open) db.close(); rmSync(directory, { recursive: true, force: true }); } };
}

import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedBase } from './seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..', '..');
export const DATA_DIR = process.env.JOMAA_DATA_DIR ?? path.join(ROOT, 'data');
export const DB_FILE = path.join(DATA_DIR, 'jomaa.db');
const MIGRATIONS_DIR = path.resolve(here, '..', 'migrations');

export type DB = Database.Database;

export function openDb(file = DB_FILE): DB {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  seedBase(db);
  return db;
}

/** Runs migrations/NNN_name.sql files in order, tracked with PRAGMA user_version. */
function migrate(db: DB) {
  const current = db.pragma('user_version', { simple: true }) as number;
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort();
  for (const f of files) {
    const version = parseInt(f, 10);
    if (version <= current) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${version}`);
    })();
    console.log(`[db] applied migration ${f}`);
  }
}

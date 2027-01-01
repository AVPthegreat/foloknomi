// Accounts and game history in SQLite (Node's built-in node:sqlite, no native modules).
// The file lives in STATE_DIR (outside the app folder); without it the database is in memory.
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, createStore } from './store.js';

export { publicUser, meUser } from './store.js';

export function openDb(file = ':memory:', { now = Date.now } = {}) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };

  return createStore({ prepare: (sql) => db.prepare(sql), tx, close: () => db.close(), raw: db }, { now });
}

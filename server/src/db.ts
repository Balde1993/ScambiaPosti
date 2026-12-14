import { DatabaseSync } from 'node:sqlite';

export type DB = DatabaseSync;

/** Opens (or creates) the database and applies the schema. Use ':memory:' in tests. */
export function openDb(path: string): DB {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id                 TEXT PRIMARY KEY,
      email              TEXT NOT NULL UNIQUE,
      display_name       TEXT,
      seat_pref          TEXT NOT NULL DEFAULT 'indifferente',
      willing            INTEGER NOT NULL DEFAULT 1,
      same_type_only     INTEGER NOT NULL DEFAULT 1,
      show_initials_only INTEGER NOT NULL DEFAULT 0,
      notify_proposals   INTEGER NOT NULL DEFAULT 1,
      notify_gate        INTEGER NOT NULL DEFAULT 1,
      quiet_nights       INTEGER NOT NULL DEFAULT 0,
      wipe_after_flight  INTEGER NOT NULL DEFAULT 1,
      locale             TEXT NOT NULL DEFAULT 'it',
      created_at         INTEGER NOT NULL
    );

    -- One pending code per email. Only a keyed hash of the code is stored.
    CREATE TABLE IF NOT EXISTS login_codes (
      email      TEXT PRIMARY KEY,
      code_hash  TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts   INTEGER NOT NULL DEFAULT 0,
      sent_at    INTEGER NOT NULL,
      locale     TEXT NOT NULL DEFAULT 'it'
    );

    -- Opaque bearer tokens; only their SHA-256 is stored, so a leaked database cannot be replayed.
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash   TEXT PRIMARY KEY,
      user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at   INTEGER NOT NULL,
      expires_at   INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

    -- Rate limiting of code emails, by email and by IP.
    CREATE TABLE IF NOT EXISTS send_log (
      key TEXT NOT NULL,
      at  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS send_log_key ON send_log(key, at);

    -- One row per real flight (carrier + number + date). The matcher's whole state for the
    -- flight (passengers, proposals, refusals) is kept as JSON and updated in a transaction.
    CREATE TABLE IF NOT EXISTS flights (
      id          TEXT PRIMARY KEY,
      carrier     TEXT NOT NULL,
      number      TEXT NOT NULL,
      date        TEXT NOT NULL,
      origin      TEXT NOT NULL,
      destination TEXT NOT NULL,
      demo        INTEGER NOT NULL DEFAULT 0,
      state       TEXT NOT NULL,
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL
    );

    -- Which account is which passenger. Passengers without a row here are demo "bots".
    -- One account can hold several passengers of a flight (its own pass + a companion's).
    CREATE TABLE IF NOT EXISTS flight_members (
      flight_id TEXT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
      user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pax_id    INTEGER NOT NULL,
      joined_at INTEGER NOT NULL,
      pass_hash TEXT,
      PRIMARY KEY (flight_id, pax_id)
    );
  `);
  allowSeveralPassengersPerAccount(db);
  db.exec('CREATE INDEX IF NOT EXISTS flight_members_user ON flight_members(user_id, joined_at)');
  // Columns added after the first version: bring databases created earlier up to date.
  addColumn(db, 'users', 'locale', "TEXT NOT NULL DEFAULT 'it'");
  addColumn(db, 'login_codes', 'locale', "TEXT NOT NULL DEFAULT 'it'");
  // Keyed hash of the boarding pass (flight, name, booking code): recognises the same pass on another account.
  addColumn(db, 'flight_members', 'pass_hash', 'TEXT');
  // Guest accounts (no email yet): their email column holds a placeholder that is never a valid address.
  addColumn(db, 'users', 'guest', 'INTEGER NOT NULL DEFAULT 0');
  // Accounts reached with "Sign in with Google / Apple": the provider's stable id.
  addColumn(db, 'users', 'google_sub', 'TEXT');
  addColumn(db, 'users', 'apple_sub', 'TEXT');
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub ON users(google_sub);
           CREATE UNIQUE INDEX IF NOT EXISTS users_apple_sub ON users(apple_sub);`);
  // Devices that receive push notifications. Tied to the session: signing out stops them.
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_tokens (
      token        TEXT PRIMARY KEY,
      user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
      updated_at   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS push_tokens_user ON push_tokens(user_id);
    CREATE INDEX IF NOT EXISTS push_tokens_session ON push_tokens(session_hash);
  `);
  return db;
}

/**
 * Databases created before: flight_members was keyed by (flight, account), one passenger each.
 * SQLite can't change a primary key, so the table is rebuilt keyed by (flight, passenger).
 */
function allowSeveralPassengersPerAccount(db: DB) {
  const cols = db.prepare('PRAGMA table_info(flight_members)').all() as { name: string; pk: number }[];
  if (!cols.some((c) => c.name === 'user_id' && c.pk > 0)) return;
  const hasHash = cols.some((c) => c.name === 'pass_hash');
  db.exec(`
    BEGIN;
    CREATE TABLE flight_members_new (
      flight_id TEXT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
      user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pax_id    INTEGER NOT NULL,
      joined_at INTEGER NOT NULL,
      pass_hash TEXT,
      PRIMARY KEY (flight_id, pax_id)
    );
    INSERT INTO flight_members_new (flight_id, user_id, pax_id, joined_at, pass_hash)
      SELECT flight_id, user_id, pax_id, joined_at, ${hasHash ? 'pass_hash' : 'NULL'} FROM flight_members;
    DROP TABLE flight_members;
    ALTER TABLE flight_members_new RENAME TO flight_members;
    COMMIT;
  `);
}

function addColumn(db: DB, table: string, column: string, type: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

/** For tests: runs the flight_members migration on a bare database. */
export const migrateForTest = (db: DB) => allowSeveralPassengersPerAccount(db);

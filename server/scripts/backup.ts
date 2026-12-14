/**
 * Copy of the database while the server is running (SQLite "VACUUM INTO": consistent, no lock
 * on the live file), kept as data/backups/scambiaposti-YYYY-MM-DD.db. Keeps the last KEEP copies.
 *
 *   node --disable-warning=ExperimentalWarning scripts/backup.ts
 *
 * The server's .env and DATA_DIR are read like the server does. Run it daily (see deploy/).
 */
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEEP = Number(process.env.BACKUP_KEEP ?? 14);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
const dataDir = process.env.DATA_DIR ?? join(root, 'data');
const dir = process.env.BACKUP_DIR ?? join(dataDir, 'backups');
mkdirSync(dir, { recursive: true });

const file = join(dir, `scambiaposti-${new Date().toISOString().slice(0, 10)}.db`);
rmSync(file, { force: true });
const db = new DatabaseSync(join(dataDir, 'scambiaposti.db'));
db.exec('PRAGMA busy_timeout = 5000');
db.prepare('VACUUM INTO ?').run(file);
db.close();

const old = readdirSync(dir).filter((f) => /^scambiaposti-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -KEEP);
for (const f of old) rmSync(join(dir, f));
console.log(`Backup: ${file}${old.length ? ` (eliminati ${old.length} vecchi)` : ''}`);

import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFileSync, mkdirSync } from 'node:fs';
import dotenv from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env.local'), quiet: true });
dotenv.config({ path: path.join(root, '.env'), quiet: true });
const dialect = process.env.DB_DIALECT || 'pg';
// Additive, idempotent setup for existing installations previously initialized by db:push.
if (dialect === 'pg') {
  const { Client } = await import('pg');
  const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000 });
  try {
    await client.connect();
    await client.query('BEGIN');
    for (const migration of ['0003_reading_documents', '0004_reading_imports', '0005_reading_web']) await client.query(readFileSync(path.join(root, `libs/database/drizzle/${migration}.sql`), 'utf8'));
    await client.query('COMMIT');
    console.log('Reading storage ready (PostgreSQL). Existing data preserved.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Reading storage setup failed:', error.code || error.name);
    process.exitCode = 1;
  } finally { await client.end(); }
} else if (dialect === 'sqlite') {
  const { default: Database } = await import('better-sqlite3');
  const file = path.resolve(root, process.env.SQLITE_DB_PATH || 'data/local.sqlite');
  mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  try {
    sqlite.transaction(() => { for (const migration of ['0003_reading_documents', '0004_reading_imports', '0005_reading_web']) sqlite.exec(readFileSync(path.join(root, `libs/database/drizzle-sqlite/${migration}.sql`), 'utf8')); })();
    console.log('Reading storage ready (SQLite). Existing data preserved.');
  } finally { sqlite.close(); }
} else {
  throw new Error('Apply the SQLite migration through Wrangler for D1.');
}

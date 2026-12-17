import mysql from 'mysql2/promise';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { connect, ensureDatabase, login } from './mysql.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const BASELINE_MIGRATION = '0001_initial_schema.sql';

/** Bring the database up to date. One program at a time: the server, the scheduler and a run can start together. */
export async function runMigrations(pool, dbName) {
  const conn = await pool.getConnection();
  const lock = `navlen_migrate_${dbName}`.slice(0, 64);
  try {
    await conn.query('SELECT GET_LOCK(?, 120)', [lock]);
    return await migrate(pool, dbName);
  } finally {
    await conn.query('SELECT RELEASE_LOCK(?)', [lock]).catch(() => {});
    conn.release();
  }
}

async function migrate(pool, dbName) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const [appliedRows] = await pool.query(`SELECT filename FROM schema_migrations`);
  const applied = new Set(appliedRows.map((r) => r.filename));

  const all = (await readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  // Baseline: if a populated schema exists but schema_migrations is empty, this DB
  // pre-dates the migration system. Only the initial snapshot describes that legacy
  // schema, so mark just that one applied; later migrations still run below.
  let baselined = false;
  if (applied.size === 0) {
    const [tables] = await pool.query(
      `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'jobs' LIMIT 1`,
      [dbName]
    );
    if (tables.length && all.includes(BASELINE_MIGRATION)) {
      await pool.execute(`INSERT INTO schema_migrations (filename) VALUES (?)`, [BASELINE_MIGRATION]);
      applied.add(BASELINE_MIGRATION);
      baselined = true;
      console.log(`[migrate] baselined ${BASELINE_MIGRATION} (pre-existing schema detected)`);
    }
  }

  const pending = all.filter((f) => !applied.has(f));
  if (pending.length === 0) return { baselined, total: applied.size, ran: 0 };

  // multipleStatements lets a single .sql file batch multiple DDL statements.
  const conn = await connect({ database: dbName, multipleStatements: true });
  try {
    for (const f of pending) {
      const sql = await readFile(join(MIGRATIONS_DIR, f), 'utf8');
      console.log(`[migrate] applying ${f}`);
      await conn.query(sql);
      await conn.execute(`INSERT INTO schema_migrations (filename) VALUES (?)`, [f]);
    }
  } finally {
    await conn.end();
  }

  return { baselined, total: applied.size + pending.length, ran: pending.length };
}

// CLI entrypoint: `npm run migrate`
// (argv[1] is undefined under `node -e` and some tools, which used to crash every import of db.js)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dbName = process.env.MYSQL_DATABASE;
  if (!dbName) {
    console.error('MYSQL_DATABASE env not set — run with --env-file=.env or via `npm run migrate`');
    process.exit(1);
  }
  await ensureDatabase(dbName);
  const pool = mysql.createPool({ ...login(), database: dbName });
  try {
    const r = await runMigrations(pool, dbName);
    console.log(
      `[migrate] done — ran ${r.ran}, total applied ${r.total}${r.baselined ? ' (baselined)' : ''}`
    );
  } finally {
    await pool.end();
  }
}

import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  host: process.env.PGHOST,
  port: process.env.PGPORT ? Number(process.env.PGPORT) : undefined,
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : undefined,
});

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [734294103]);
    const history = await client.query<{ exists: string | null }>(
      `SELECT to_regclass('public.flyway_schema_history') AS exists`,
    );
    if (!history.rows[0]?.exists) {
      const currentSchema = await client.query<{ exists: string | null }>(
        `SELECT to_regclass('public.system_metadata') AS exists`,
      );
      if (currentSchema.rows[0]?.exists) {
        throw new Error('PharmaGuard tables exist without Flyway history; refusing to guess which migrations have been applied.');
      }
      await client.query(`
        CREATE TABLE flyway_schema_history (
          installed_rank INTEGER PRIMARY KEY,
          version VARCHAR(50),
          description VARCHAR(200) NOT NULL,
          type VARCHAR(20) NOT NULL,
          script VARCHAR(1000) NOT NULL,
          checksum INTEGER,
          installed_by VARCHAR(100) NOT NULL,
          installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          execution_time INTEGER NOT NULL,
          success BOOLEAN NOT NULL
        )
      `);
    }

    const directory = resolve(process.cwd(), 'src', 'main', 'resources', 'db', 'migration');
    const filenames = (await readdir(directory))
      .filter((name) => /^V\d+__.+\.sql$/.test(name))
      .sort((a, b) => Number(a.match(/^V(\d+)/)?.[1]) - Number(b.match(/^V(\d+)/)?.[1]));
    const appliedRows = await client.query<{ version: string; success: boolean }>(
      'SELECT version, success FROM flyway_schema_history WHERE version IS NOT NULL',
    );
    const applied = new Map(appliedRows.rows.map((row) => [row.version, row.success]));
    const actor = process.env.PGUSER ?? process.env.USER ?? 'pharmaguard';

    for (const filename of filenames) {
      const version = filename.match(/^V(\d+)/)?.[1];
      if (!version) continue;
      if (applied.get(version) === false) throw new Error(`Migration V${version} previously failed; resolve it before retrying.`);
      if (applied.has(version)) {
        console.log(`Skipping already applied V${version}.`);
        continue;
      }

      const sql = await readFile(resolve(directory, filename), 'utf8');
      const started = Date.now();
      await client.query('BEGIN');
      try {
        await client.query(sql);
        const installedRank = await client.query<{ next_rank: number }>(
          'SELECT COALESCE(MAX(installed_rank), 0) + 1 AS next_rank FROM flyway_schema_history',
        );
        const nextRank = installedRank.rows[0]?.next_rank;
        if (typeof nextRank !== 'number') throw new Error('Unable to allocate a database migration rank.');
        const description = filename.replace(/^V\d+__/, '').replace(/\.sql$/, '').replace(/_/g, ' ');
        await client.query(
          `INSERT INTO flyway_schema_history
           (installed_rank,version,description,type,script,checksum,installed_by,execution_time,success)
           VALUES ($1,$2,$3,'SQL',$4,NULL,$5,$6,TRUE)`,
          [nextRank, version, description, filename, actor, Date.now() - started],
        );
        await client.query('COMMIT');
        console.log(`Applied V${version}: ${description}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [734294103]);
    } finally {
      client.release();
      await pool.end();
    }
  }
}

migrate().catch((error: unknown) => {
  console.error('Database migration failed:', error);
  process.exitCode = 1;
});

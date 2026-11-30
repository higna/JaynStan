import type { Pool } from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function runMigrations(pool: Pool, migrationDir: string, onApplied?: (file: string) => void): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version varchar(200) PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const files = (await readdir(migrationDir)).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(20261130)');
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
      if (applied.rowCount) {
        await client.query('COMMIT');
        continue;
      }
      await client.query(await readFile(join(migrationDir, file), 'utf8'));
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      await client.query('COMMIT');
      onApplied?.(file);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

export async function listMigrations(pool: Pool, migrationDir: string) {
  const files = (await readdir(migrationDir)).filter((file) => file.endsWith('.sql')).sort();
  const table = await pool.query<{ exists: boolean }>("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists");
  if (!table.rows[0].exists) return files.map((file) => ({ name: file, status: 'pending' as const, appliedAt: null }));

  const applied = await pool.query<{ version: string; applied_at: Date }>(
    'SELECT version, applied_at FROM schema_migrations WHERE version = ANY($1::varchar[])', [files],
  );
  const byName = new Map(applied.rows.map((row) => [row.version, row.applied_at]));
  return files.map((file) => ({
    name: file,
    status: byName.has(file) ? 'applied' as const : 'pending' as const,
    appliedAt: byName.get(file) ?? null,
  }));
}

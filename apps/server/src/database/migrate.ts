import { Pool } from 'pg';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { listMigrations, runMigrations } from './migration-runner.js';

const action = process.argv[2] ?? 'run';
const migrationDir = action === 'generate'
  ? resolve(process.cwd(), 'src/database/migrations')
  : join(dirname(fileURLToPath(import.meta.url)), 'migrations');

async function main() {
  if (action === 'generate') {
    const input = process.argv.slice(3).join(' ').trim();
    if (!input) throw new Error('Provide a descriptive migration name.');
    const existing = await readdir(migrationDir);
    const name = input.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').toLowerCase();
    if (!name) throw new Error('Migration name must include letters or numbers.');
    const latest = existing.map((file) => Number(file.match(/^(\d+)_/)?.[1] ?? 0)).reduce((max, value) => Math.max(max, value), 0);
    const sequence = String(latest + 1).padStart(3, '0');
    const path = join(migrationDir, `${sequence}_${name}.sql`);
    await writeFile(path, '-- Add this migration\'s SQL statements below.\n', { flag: 'wx' });
    console.log(`Created ${path}`);
    return;
  }

  if (!['run', 'show'].includes(action)) throw new Error(`Unknown migration command: ${action}`);
  const envPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../.env');
  try {
    const envText = await readFile(envPath, 'utf8');
    for (const line of envText.split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match || process.env[match[1]]) continue;
      const value = match[2].replace(/^(['"])(.*)\1$/, '$2').replace(/\s+#.*$/, '').trim();
      process.env[match[1]] = value;
    }
  } catch {
    // Deployment environments provide variables directly.
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required to run database migrations.');
  const pool = new Pool({ connectionString });
  try {
    if (action === 'run') {
      await runMigrations(pool, migrationDir, (file) => console.log(`Applied ${file}`));
      console.log('Migrations are up to date.');
    } else {
      for (const migration of await listMigrations(pool, migrationDir)) {
        console.log(`${migration.status.padEnd(7)} ${migration.name}${migration.appliedAt ? ` · ${migration.appliedAt.toISOString()}` : ''}`);
      }
    }
  } finally {
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

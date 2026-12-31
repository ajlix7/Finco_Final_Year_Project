import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { jest } from '@jest/globals';
import { pool } from '../../src/shared/db/pool.js';

// The rollback fixture cannot share uncommitted rows across sessions. Keep real
// commits (including immutable journals) confined to one disposable namespace.
export async function withApprovalSchema(work) {
  const schema = 'approval_test_' + randomBytes(12).toString('hex');
  const owner = new pg.Client({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
  const app = new pg.Pool({
    connectionString: process.env.TEST_DATABASE_URL,
    options: `-c search_path=${schema} -c statement_timeout=8000`,
    max: 4,
  });
  await owner.connect();
  let created = false;
  let connection;
  try {
    const identity = 'SELECT current_database() AS db, current_user AS role';
    expect((await owner.query(identity)).rows).toEqual([{ db: 'finco_test', role: 'finco_owner' }]);
    expect((await app.query(identity)).rows).toEqual([{ db: 'finco_test', role: 'finco_app' }]);
    await owner.query(`CREATE SCHEMA ${schema}`);
    created = true;
    await owner.query(`SET search_path TO ${schema}`);
    await owner.query(`GRANT USAGE ON SCHEMA ${schema} TO finco_app`);
    // Migration 011 references the migration runner's table and public schema.
    await owner.query('CREATE TABLE pgmigrations (id serial PRIMARY KEY)');
    const directory = new URL('../../migrations/', import.meta.url);
    for (const file of readdirSync(directory)
      .filter((name) => name.endsWith('.sql'))
      .sort()) {
      const sql = readFileSync(new URL(file, directory), 'utf8');
      const [up, down] = sql.split('-- Down Migration');
      if (!down) throw new Error(`Missing migration boundary in ${file}`);
      await owner.query(file.startsWith('011_') ? up.replace(/\bpublic\b/g, schema) : up);
    }
    expect((await app.query('SELECT current_schema() AS name')).rows).toEqual([{ name: schema }]);
    // Keep the production BEGIN/COMMIT/ROLLBACK implementation, changing only
    // where it obtains its restricted connections for this test.
    connection = jest.spyOn(pool, 'connect').mockImplementation(() => app.connect());
    await work(app);
  } finally {
    connection?.mockRestore();
    await app.end();
    try {
      if (created) await owner.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await owner.end();
    }
  }
}

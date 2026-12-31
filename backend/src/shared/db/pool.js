import { readFileSync } from 'node:fs';
import pg from 'pg';
import { config } from '../../config/index.js';
import { logger } from '../logger.js';

// One connection pool for the whole API. The pool opens connections only
// when a query runs, so the app can start before the database is reachable.
export function poolOptions(settings) {
  const connectionString = settings.DATABASE_URL;
  if (settings.NODE_ENV !== 'production') return { connectionString };

  // pg can replace the entire TLS options object with URL parameters.
  const url = new URL(connectionString);
  if (!url.hostname || [...url.searchParams.keys()].some((key) => /^ssl|^host$/i.test(key))) {
    throw new Error('Use a production database hostname without host or SSL query overrides');
  }
  const ssl = { minVersion: 'TLSv1.2', rejectUnauthorized: true };
  if (settings.DATABASE_CA_FILE) ssl.ca = readFileSync(settings.DATABASE_CA_FILE);
  return { connectionString, ssl };
}

export const pool = new pg.Pool(poolOptions(config));

pool.on('error', (err) => {
  logger.error({ err }, 'Unexpected error on an idle database connection');
});

/**
 * Runs `work` inside one database transaction.
 * Every query in `work` must use the `client` it receives, so that a posting
 * and its audit entry are committed together or not at all.
 *
 * @template T
 * @param {(client: pg.PoolClient) => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

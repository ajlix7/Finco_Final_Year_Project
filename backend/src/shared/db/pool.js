import pg from 'pg';
import { config } from '../../config/index.js';
import { logger } from '../logger.js';

// One connection pool for the whole API. The pool opens connections only
// when a query runs, so the app can start before the database is reachable.
export const pool = new pg.Pool({ connectionString: config.DATABASE_URL });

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

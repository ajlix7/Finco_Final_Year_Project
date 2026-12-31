import { pool } from '../../shared/db/pool.js';
import { logger } from '../../shared/logger.js';

/**
 * Records one sign-in attempt in sign_in_events (kept out of the hash chain,
 * as agreed). A logging failure is reported but never blocks a sign-in.
 */
export async function logSignIn({ email, userId, ip, userAgent, outcome }) {
  try {
    await pool.query(
      `INSERT INTO sign_in_events (email, user_id, ip, user_agent, outcome)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        String(email ?? '').slice(0, 254),
        userId ?? null,
        ip ?? null,
        userAgent ? String(userAgent).slice(0, 300) : null,
        outcome,
      ],
    );
  } catch (err) {
    logger.error({ err, outcome }, 'Could not record a sign-in event');
  }
}

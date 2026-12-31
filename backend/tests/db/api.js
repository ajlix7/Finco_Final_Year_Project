import { createApp } from '../../src/app.js';
import { checkNow } from './helpers.js';

// Supertest requests share the test's outer rollback. Give each request its
// own transaction boundary, including deferred checks and failed-action rollback.
export function testApp(db, options = {}) {
  return createApp({
    database: db,
    ...options,
    transaction: async (work) => {
      await db.query('SAVEPOINT api_request');
      try {
        const result = await work(db);
        await checkNow(db);
        return result;
      } catch (err) {
        await db.query('ROLLBACK TO SAVEPOINT api_request');
        throw err;
      } finally {
        await db.query('RELEASE SAVEPOINT api_request');
      }
    },
  });
}

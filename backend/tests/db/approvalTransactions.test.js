import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { withTransaction } from '../../src/shared/db/pool.js';
import {
  approve,
  assignedBill,
  issueToken,
  postFixture,
  routedClaim,
  snapshot,
} from './approvalFixtures.js';
import { addUser, describeDb, hasOwnerUrl, seedBase } from './helpers.js';
import { withApprovalSchema } from './isolatedSchema.js';

const describeTransactions = hasOwnerUrl ? describeDb : describe.skip;

async function readyForFinal(db, route) {
  const { base, path } = await withTransaction(async (client) => {
    const base = await seedBase(client);
    return { base, path: await route(client, base) };
  });
  const first = await approve(db, createApp(), path, base.users.line_manager);
  expect(first.body).toEqual({ status: 'awaiting_approval', currentLevel: 2 });
  return { base, path };
}

// Wait for actual PostgreSQL lock contention, regardless of request scheduling.
// A sequential replay cannot satisfy this assertion.
async function waitForCompetitor(client) {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const waiting = await client.query(
      `SELECT pid FROM pg_locks
       WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`,
    );
    if (waiting.rowCount > 0) return;
    await delay(10);
  }
  throw new Error('No second connection waited on the approving transaction');
}

describeTransactions('TC-4.3-03 and TC-4.1-02 committed approval transactions', () => {
  it.each([
    ['claim', routedClaim, 'expense_claim'],
    ['bill', assignedBill, 'supplier_bill'],
  ])(
    'serialises two eligible GMs approving the same %s',
    async (_kind, route, source) => {
      await withApprovalSchema(async (db) => {
        const { base, path } = await readyForFinal(db, route);
        const reviewers = [base.users.general_manager, await addUser(db, 'general_manager')];
        const posts = [];
        const app = createApp({
          readOverBudget: async () => false,
          postApproved: async (client, record) => {
            posts.push(record);
            await waitForCompetitor(client);
            return postFixture(client, base, record);
          },
        });
        const results = await Promise.all(reviewers.map((user) => approve(db, app, path, user)));
        expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
        const winner = results.findIndex((res) => res.status === 200);
        expect(results[1 - winner].body.error.code).toBe('APPROVAL_CONFLICT');
        const entryId = results[winner].body.entryId;
        const final = await snapshot(db);
        const id = path.split('/')[3];
        expect(posts).toEqual([{ source, id, actorId: reviewers[winner] }]);
        expect(final.steps).toMatchObject([
          { decision: 'approved', approver_id: base.users.line_manager },
          { decision: 'approved', approver_id: reviewers[winner] },
        ]);
        expect(final.journals).toMatchObject([
          { id: entryId, source_type: source, source_id: id, status: 'posted' },
        ]);
        expect(final.lines).toMatchObject([{ entry_id: entryId }, { entry_id: entryId }]);
        expect(final.numbers).toEqual([{ next_value: '2' }]);
        if (source === 'expense_claim') {
          expect(final.claims).toMatchObject([
            { status: 'approved', current_level: null, posting_entry_id: entryId },
          ]);
        } else {
          expect(final.bills).toMatchObject([
            { status: 'approved', current_level: null, entry_id: entryId },
          ]);
        }
      });
    },
    15000,
  );

  it.each([
    ['claim', 'exception after posting', 500],
    ['bill', 'exception after posting', 500],
    ['claim', 'draft journal', 409],
    ['bill', 'wrong source', 409],
    ['claim', 'unbalanced journal at commit', 500],
  ])(
    'rolls back the %s on %s and permits a clean retry',
    async (kind, failure, status) => {
      const route = kind === 'claim' ? routedClaim : assignedBill;
      await withApprovalSchema(async (db) => {
        const { base, path } = await readyForFinal(db, route);
        const token = await issueToken(db, base.users.general_manager);
        const submit = (app) => request(app).post(path).auth(token, { type: 'bearer' });
        const session = async () =>
          (
            await db.query(
              'SELECT last_used_at, expires_at FROM refresh_tokens WHERE user_id = $1',
              [base.users.general_manager],
            )
          ).rows;
        const before = await snapshot(db);
        const idle = await session();
        let attemptedEntry;
        const app = createApp({
          readOverBudget: async () => false,
          postApproved: async (client, record) => {
            attemptedEntry = await postFixture(
              client,
              base,
              failure === 'wrong source' ? { ...record, source: 'expense_claim' } : record,
              {
                status: failure === 'draft journal' ? 'draft' : 'posted',
                credit: failure === 'unbalanced journal at commit' ? 1 : 1200000,
              },
            );
            if (failure === 'exception after posting')
              throw new Error('Injected failure after writing both lines');
            return attemptedEntry;
          },
        });
        const failed = await submit(app);
        expect(attemptedEntry).toBeDefined();
        expect(failed.status).toBe(status);
        expect(failed.body.error.code).toBe(
          status === 409 ? 'APPROVAL_CONFLICT' : 'INTERNAL_ERROR',
        );
        expect(await snapshot(db)).toEqual(before);
        expect(await session()).toEqual(idle);

        const retry = await submit(
          createApp({
            readOverBudget: async () => false,
            postApproved: (client, record) => postFixture(client, base, record),
          }),
        );
        expect(retry.status).toBe(200);
        const final = await snapshot(db);
        expect(final.steps[1].decision).toBe('approved');
        expect(final.journals).toMatchObject([
          { id: retry.body.entryId, status: 'posted', entry_no: 'JE-0001' },
        ]);
        expect(final.lines).toHaveLength(2);
      });
    },
    15000,
  );
});

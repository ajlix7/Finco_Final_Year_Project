import request from 'supertest';
import { routeClaim } from '../../src/modules/approvals/index.js';
import { addClaim, addUser, describeDb, expectDbError, seedBase, withRollback } from './helpers.js';
import { testApp } from './api.js';

import { approve, issueToken, postFixture, routedClaim, snapshot } from './approvalFixtures.js';

describeDb('TC-4.3-03 and TC-4.1-02 approval actions', () => {
  it('uses saved flags, requires a reason and leaves a blocked claim without steps', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const { claimant, line_manager: manager } = base.users;
      await db.query('UPDATE users SET line_manager_id = $1 WHERE id = $2', [manager, claimant]);
      await db.query(
        `INSERT INTO settings (key, value) VALUES
           ('approval_threshold_a_kobo', '2000000'), ('approval_threshold_b_kobo', '3000000'),
           ('over_budget_policy', '"block"')`,
      );
      const id = await addClaim(db, base, claimant);
      await db.query("INSERT INTO anomaly_flags (claim_id, source) VALUES ($1, 'rules')", [id]);
      const inconsistent = routeClaim(db, id, { screening: 'clear', overBudget: false });
      await expect(inconsistent).rejects.toMatchObject({ code: 'ROUTING_INCOMPLETE' });
      const route = await routeClaim(db, id, { screening: 'flagged', overBudget: false });
      expect(route.levels).toEqual([1, 2]);
      const path = `/api/claims/${id}/approve`;
      const app = testApp(db);
      const before = await snapshot(db);
      expect((await approve(db, app, path, manager)).status).toBe(400);
      expect(await snapshot(db)).toEqual(before);
      const result = await approve(db, app, path, manager, { overrideReason: 'Checked invoice' });
      expect(result.body.currentLevel).toBe(2);

      const blocked = await addClaim(db, base, claimant);
      const outcome = await routeClaim(db, blocked, { screening: 'clear', overBudget: true });
      expect(outcome.status).toBe('blocked');
      const steps = await db.query('SELECT id FROM approval_steps WHERE claim_id = $1', [blocked]);
      expect(steps.rowCount).toBe(0);
      expect((await snapshot(db)).journals).toEqual(before.journals);
    });
  });

  it('posts once, only after separate reviewers approve in order', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const path = await routedClaim(db, base);
      const { line_manager: lm, general_manager: gm } = base.users;
      const app = testApp(db, {
        readOverBudget: async () => false,
        postApproved: (client, record) => postFixture(client, base, record),
      });
      const before = await snapshot(db);
      expect((await approve(db, app, path, gm, { level: 2 })).status).toBe(403);
      expect(await snapshot(db)).toEqual(before);
      expect((await approve(db, app, path, lm)).body.currentLevel).toBe(2);
      const pending = await snapshot(db);
      expect(pending.journals).toEqual(before.journals);
      expect((await approve(db, testApp(db), path, gm)).status).toBe(503);
      expect(await snapshot(db)).toEqual(pending);
      const noBudget = testApp(db, { postApproved: async () => null });
      const unavailable = await approve(db, noBudget, path, gm);
      expect(unavailable.body.error.code).toBe('BUDGET_UNAVAILABLE');
      const noJournal = testApp(db, {
        readOverBudget: async () => false,
        postApproved: async () => null,
      });
      expect((await approve(db, noJournal, path, gm)).status).toBe(409);
      expect(await snapshot(db)).toEqual(pending);
      expect((await approve(db, app, path, gm)).body.status).toBe('approved');
      expect((await approve(db, app, path, gm)).status).toBe(409);
      expect((await snapshot(db)).journals).toHaveLength(before.journals.length + 1);
    });
  });

  it('renews an active session only on a permitted business action', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const path = await routedClaim(db, base);
      const app = testApp(db);
      const user = base.users.line_manager;
      const token = await issueToken(db, user);
      await db.query(
        "UPDATE refresh_tokens SET last_used_at = now() - interval '14 minutes' WHERE user_id = $1",
        [user],
      );
      await request(app).post(path).auth(token, { type: 'bearer' }).expect(200);
      const renewed = await db.query(
        `SELECT id FROM refresh_tokens WHERE user_id = $1
         AND last_used_at > clock_timestamp() - interval '1 minute'
         AND expires_at > clock_timestamp() + interval '14 minutes'`,
        [user],
      );
      expect(renewed.rowCount).toBe(1);
    });
  });

  it('keeps the CEO step pending after GM approval above B', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const path = await routedClaim(db, base, { aboveB: true });
      const app = testApp(db);
      const { line_manager: lm, general_manager: gm, chief_executive: ceo } = base.users;
      const other = await addUser(db, 'line_manager');
      const before = await snapshot(db);
      expect((await approve(db, app, path, other)).status).toBe(403);
      expect((await approve(db, app, path, ceo)).status).toBe(403);
      expect(await snapshot(db)).toEqual(before);
      expect((await approve(db, app, path, lm)).body.currentLevel).toBe(2);
      expect((await approve(db, app, path, gm)).body.currentLevel).toBe(3);
      expect((await approve(db, app, path, ceo)).status).toBe(503);
      expect((await snapshot(db)).journals).toEqual(before.journals);
    });
  });

  it('protects the routed header, lines, receipts and route snapshot from edits', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const path = await routedClaim(db, base);
      const id = path.split('/')[3];
      for (const sql of [
        'UPDATE expense_claims SET total_kobo = 3000000 WHERE id = $1',
        "UPDATE expense_claim_lines SET description = 'changed' WHERE claim_id = $1",
        `INSERT INTO attachments
           (claim_line_id, kind, storage_key, mime_type, size_bytes, sha256, uploaded_by)
         SELECT l.id, 'receipt', 'sample', 'image/png', 4, repeat('0', 64), c.claimant_id
         FROM expense_claim_lines l JOIN expense_claims c ON l.claim_id = c.id WHERE c.id = $1`,
      ]) {
        await expectDbError(db, () => db.query(sql, [id]), /FR-05/);
      }
      await expectDbError(
        db,
        () =>
          db.query('UPDATE claim_approval_routes SET over_budget = true WHERE claim_id = $1', [id]),
        /permission denied/,
      );
    });
  });

  it.each(['threshold', 'steps', 'manager', 'flags', 'budget'])(
    'rejects a stale route after a change to %s without posting',
    async (change) => {
      await withRollback(async (db) => {
        const base = await seedBase(db);
        const path = await routedClaim(db, base);
        const id = path.split('/')[3];
        const app = testApp(db);
        expect((await approve(db, app, path, base.users.line_manager)).status).toBe(200);
        if (change === 'threshold') {
          await db.query(
            "UPDATE settings SET value = '1100000' WHERE key = 'approval_threshold_b_kobo'",
          );
        } else if (change === 'steps') {
          await db.query(
            `INSERT INTO approval_steps (claim_id, level, required_role)
             VALUES ($1, 3, 'chief_executive')`,
            [id],
          );
        } else if (change === 'manager') {
          await db.query('UPDATE users SET line_manager_id = NULL WHERE id = $1', [
            base.users.claimant,
          ]);
        } else if (change === 'flags') {
          await db.query("INSERT INTO anomaly_flags (claim_id, source) VALUES ($1, 'rules')", [id]);
        }
        let posts = 0;
        const finalApp = testApp(db, {
          readOverBudget: async () => change === 'budget',
          postApproved: async () => ++posts,
        });
        const before = await snapshot(db);
        const result = await approve(db, finalApp, path, base.users.general_manager);
        expect(result.status).toBe(409);
        expect(result.body.error.code).toBe('ROUTING_INCOMPLETE');
        expect(posts).toBe(0);
        expect(await snapshot(db)).toEqual(before);
      });
    },
  );

  it('blocks the same person at another level even after a role change', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const path = await routedClaim(db, base);
      const app = testApp(db);
      const manager = base.users.line_manager;
      expect((await approve(db, app, path, manager)).status).toBe(200);
      await db.query("UPDATE users SET role = 'general_manager' WHERE id = $1", [manager]);
      const before = await snapshot(db);
      expect((await approve(db, app, path, manager)).status).toBe(403);
      expect(await snapshot(db)).toEqual(before);
    });
  });

  it('requires a new round and blocks a previous reviewer at another level', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const path = await routedClaim(db, base);
      const id = path.split('/')[3];
      const app = testApp(db);
      const { claimant, line_manager: first } = base.users;
      expect((await approve(db, app, path, first)).status).toBe(200);
      await db.query(
        `UPDATE approval_steps SET decision = 'returned', reason = 'Please clarify',
           decided_at = now(), approver_id = $2 WHERE claim_id = $1 AND level = 2`,
        [id, base.users.general_manager],
      );
      await db.query(
        "UPDATE expense_claims SET status = 'returned', current_level = NULL WHERE id = $1",
        [id],
      );
      await expectDbError(
        db,
        () =>
          db.query("UPDATE expense_claims SET status = 'awaiting_approval' WHERE id = $1", [id]),
        /FR-33/,
      );
      const second = await addUser(db, 'line_manager');
      await db.query("UPDATE users SET role = 'general_manager' WHERE id = $1", [first]);
      await db.query('UPDATE users SET line_manager_id = $1 WHERE id = $2', [second, claimant]);
      await db.query(
        `UPDATE expense_claims SET status = 'awaiting_approval', round = 2, purpose = 'Taxi trip'
         WHERE id = $1`,
        [id],
      );
      await routeClaim(db, id, { screening: 'clear', overBudget: false });
      expect((await approve(db, app, path, second)).status).toBe(200);
      const before = await snapshot(db);
      expect((await approve(db, app, path, first)).status).toBe(403);
      await expectDbError(
        db,
        () =>
          db.query(
            `UPDATE approval_steps SET decision = 'approved', decided_at = now(), approver_id = $2
             WHERE claim_id = $1 AND round = 2 AND level = 2`,
            [id, first],
          ),
        /BR-02/,
      );
      expect(await snapshot(db)).toEqual(before);
    });
  });

  it.each(['claim', 'bill'])('blocks approval of a self-entered %s', async (kind) => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const actor = base.users.general_manager;
      let id;
      if (kind === 'claim') {
        id = await addClaim(db, base, actor);
        await db.query('UPDATE expense_claims SET current_level = 2 WHERE id = $1', [id]);
      } else {
        const supplier = await db.query(
          "INSERT INTO suppliers (name) VALUES ('Test') RETURNING id",
        );
        const bill = await db.query(
          `INSERT INTO supplier_bills (ref_no, supplier_id, bill_date, due_date, subtotal_kobo,
             total_kobo, created_by, current_level)
           VALUES ('B-1', $1, CURRENT_DATE, CURRENT_DATE, 100, 100, $2, 2) RETURNING id`,
          [supplier.rows[0].id, actor],
        );
        id = bill.rows[0].id;
      }
      await db.query(
        `INSERT INTO approval_steps
           (${kind}_id, level, required_role, approver_id, decision, decided_at)
         VALUES ($1, 1, 'line_manager', $2, 'approved', now()),
                ($1, 2, 'general_manager', NULL, 'pending', NULL)`,
        [id, base.users.line_manager],
      );
      const before = await snapshot(db);
      const path = `/api/${kind}s/${id}/approve`;
      const res = await approve(db, testApp(db), path, actor, { approverId: base.users.claimant });
      expect(res.status).toBe(403);
      expect(await snapshot(db)).toEqual(before);
    });
  });
});

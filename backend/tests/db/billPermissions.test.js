import { testApp } from './api.js';
import { approve, assignedBill, postFixture, snapshot } from './approvalFixtures.js';
import { addUser, describeDb, seedBase, withRollback } from './helpers.js';

describeDb('TC-4.1-02 supplier bill approvals', () => {
  it('only permits the assigned approvers in order, then posts once', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const {
        line_manager: manager,
        general_manager: gm,
        chief_executive: ceo,
        claimant,
        bookkeeper,
      } = base.users;
      const path = await assignedBill(db, base, { gm });
      const posts = [];
      const app = testApp(db, {
        postApproved: (client, record) => {
          posts.push(record);
          return postFixture(client, base, record);
        },
      });
      const before = await snapshot(db);
      const id = before.bills[0].id;
      for (const user of [
        claimant,
        bookkeeper,
        gm,
        ceo,
        await addUser(db, 'administrator'),
        await addUser(db, 'verifier'),
        await addUser(db, 'line_manager'),
      ]) {
        const result = await approve(db, app, path, user, {
          approverId: manager,
          role: 'line_manager',
          level: 1,
        });
        expect(result.status).toBe(403);
        expect(await snapshot(db)).toEqual(before);
      }
      expect((await approve(db, app, path, manager)).body).toEqual({
        status: 'awaiting_approval',
        currentLevel: 2,
      });
      const pending = await snapshot(db);
      expect(pending.steps).toMatchObject([
        { decision: 'approved', approver_id: manager },
        { decision: 'pending', approver_id: gm },
      ]);
      expect(pending.journals).toEqual(before.journals);
      expect(pending.lines).toEqual(before.lines);
      for (const user of [manager, ceo, await addUser(db, 'general_manager')]) {
        expect((await approve(db, app, path, user, { approverId: gm })).status).toBe(403);
        expect(await snapshot(db)).toEqual(pending);
      }
      expect(posts).toHaveLength(0);
      const result = await approve(db, app, path, gm);
      expect(result.status).toBe(200);
      const entry = result.body.entryId;
      const final = await snapshot(db);
      expect(final.bills).toMatchObject([
        { status: 'approved', current_level: null, entry_id: entry },
      ]);
      expect(final.steps[1]).toMatchObject({ decision: 'approved', approver_id: gm });
      expect(final.journals).toMatchObject([
        { id: entry, status: 'posted', source_type: 'supplier_bill', source_id: id },
      ]);
      expect((await approve(db, app, path, gm)).status).toBe(409);
      expect(await snapshot(db)).toEqual(final);
      expect(posts).toEqual([{ source: 'supplier_bill', id, actorId: gm }]);
    });
  });

  it('refuses an unassigned first step even if the caller supplies their own ID', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const path = await assignedBill(db, base, { manager: null });
      const before = await snapshot(db);
      const manager = base.users.line_manager;
      const result = await approve(db, testApp(db), path, manager, { approverId: manager });
      expect(result.status).toBe(403);
      expect(await snapshot(db)).toEqual(before);
    });
  });

  it('blocks a promoted first reviewer at an unassigned GM step and allows a separate GM', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const path = await assignedBill(db, base);
      const { line_manager: first, general_manager: second } = base.users;
      const app = testApp(db, {
        postApproved: (client, record) => postFixture(client, base, record),
      });
      expect((await approve(db, app, path, first)).status).toBe(200);
      await db.query("UPDATE users SET role = 'general_manager' WHERE id = $1", [first]);
      const before = await snapshot(db);
      // Use a fresh session so a stale token cannot mask the separation-of-duties check.
      const denied = await approve(db, app, path, first);
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe('APPROVAL_FORBIDDEN');
      expect(await snapshot(db)).toEqual(before);
      expect((await approve(db, app, path, second)).body.status).toBe('approved');
    });
  });
});

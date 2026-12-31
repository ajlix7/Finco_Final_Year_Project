# Sprint 2 backend integration

## SCRUM-100 · NFR-05

The default `API_TRANSPORT=https` requires `TLS_CERT_FILE` (PEM certificate
chain) and `TLS_KEY_FILE` (matching PEM key). Keep both outside the repository.
Direct HTTPS requires TLS 1.2 or later and has no HTTP fallback.

For a TLS-terminating proxy, explicitly select `API_TRANSPORT=proxy` and set
`TRUSTED_PROXY_CIDRS` to the verified ingress IPs or networks, comma separated.
Restrict access to the listener to that ingress. The proxy must overwrite
`X-Forwarded-Proto` with `https` and supply the client IP in `X-Forwarded-For`.
These checks also apply to health requests. Confirm the edge TLS minimum,
header handling, trusted addresses and health checks on the deployment.
The proxy listener receives HTTP. If the internal hop must use TLS under
NFR-05, deploy with encrypted ingress to the direct HTTPS listener.

With `NODE_ENV=production`, the API verifies the PostgreSQL certificate and
requires TLS 1.2 or later. Use a hostname in `DATABASE_URL` and omit SSL or
host query overrides. Set `DATABASE_CA_FILE` for a private CA if needed.

Migration 012 adds the issue-time user version to `refresh_tokens`. Older rows
without a version cannot authenticate. A role, active status or password change
invalidates existing sessions. Account provisioning should use `hashPassword`
from the identity module. It accepts nonempty passwords up to 72 UTF-8 bytes
and hashes at bcrypt cost 12. Existing lower-cost hashes cannot sign in.

| Method and path              | Access                 | Input or result                                                  |
| ---------------------------- | ---------------------- | ---------------------------------------------------------------- |
| GET /health                  | Public                 | Health status                                                    |
| POST /api/auth/login         | Public, rate limited   | Send email and password. Returns token and user with id and role |
| GET /api/auth/session        | Any authenticated role | Returns current id and role                                      |
| POST /api/auth/logout        | Any authenticated role | Revokes the current session                                      |
| POST /api/claims/:id/approve | Current claim approver | Send overrideReason for an open flag                             |
| POST /api/bills/:id/approve  | Current bill approver  | Requires an existing route and assigned first reviewer           |

Protected calls use `Authorization: Bearer <token>`. The token is opaque and
only its SHA-256 digest is stored. This uses the existing token table without
implementing the JWT refresh flow mentioned in migration 001. After 15 idle
minutes, sign in again. Polling the session endpoint leaves the deadline
unchanged. Only successful interactive actions renew it. Register protected
endpoints in the route list in `src/app.js` with explicit roles and opt in to
activity renewal for user actions. Unknown API routes return 404.

## SCRUM-104 and SCRUM-52 · FR-05 and FR-02

Claim submission should call `routeClaim(client, claimId, { screening, overBudget })`
inside its transaction after saving the lines and flags. Supply server results
only. Screening must be `clear` or `flagged` and match the open flags.
`overBudget` must be a boolean. Unavailable checks must leave the claim unposted.

Configure these scalar values in the existing settings table.

| Key                       | Meaning                               |
| ------------------------- | ------------------------------------- |
| approval_threshold_a_kobo | Whole kobo, below B                   |
| approval_threshold_b_kobo | Whole kobo, above A                   |
| over_budget_policy        | JSON string, either block or escalate |

No threshold values are seeded. Pending TBD-01, strict greater-than triggers
each threshold. Blocking takes precedence over escalation. Every unblocked
claim needs its own line manager. Flagged claims also need the GM. Escalation
adds the CEO even if the GM step is absent. Unassigned GM and CEO steps use
the required role. Explicit assignments restrict the decision to that person.
Bill level 1 must be assigned by the bill workflow once OPEN-02 is resolved.

Migration 013 records the route for each submitted round. Routed claims must
be returned before material edits, including edits to lines or receipts.
Resubmit in a higher round with a null current level, then call `routeClaim`
in the same transaction. Pre-migration pending approvals lack a route snapshot
and must go through this process. Past approvals prevent the same reviewer
from approving a different level of that claim or bill even in a later round.

Each decision compares the claim, assigned manager, open flag IDs, required
levels and current policy with the saved route. Provide `readOverBudget(client, id)`
to `createApp` to check the live budget in the transaction. It must return a
boolean and coordinate concurrent spending through the budgets module.
Intermediate decisions can use the submission result until this is wired.
A changed outcome requires rerouting. A missing budget reader prevents final
claim posting.

The approve actions read the record and steps under lock. The request cannot
choose the actor, level, route or posting. For a final decision, supply
`postApproved(client, { source, id, actorId })` to `createApp`. It must post
on the supplied transaction and return the posted journal ID for the same
source. Until wired, the final action returns 503 and leaves the step pending.
The approval step records the decision and any override reason. The FR-13
audit writer and FR-19 flag resolution still need integration before rollout.

## Backend verification

- For a full run, set `REQUIRE_ACCEPTANCE_ENV=true`. Jest setup then requires
  both test database URLs and both localhost TLS test files. Use an isolated
  test database with migrations through 013. The ordinary development suite
  can still skip missing database or certificate fixtures.
- CI generates a one-day certificate in the runner's temporary directory and
  requires the acceptance environment. TC-NFR-05 verifies a TLS 1.2 handshake
  and the server's protocol-version alert for a recorded TLS 1.1 ClientHello.
  Verify the hosted endpoint and proxy configuration separately.
- The transaction tests require both URLs to target the same `finco_test`.
  For each case, `finco_owner` creates a disposable schema, applies the SQL
  migrations there and removes the schema after the test. The API uses
  `finco_app` connections to commit and roll back decisions. The concurrency
  tests wait for a competing connection to block before allowing one posting.
- TC-4.3-03 uses test budget and posting functions. It checks rollback after
  journal writes and deferred balance checks, followed by a successful retry.
  Repeat with the real budget and ledger services once connected.
- TC-4.1-02 compares records, approval steps, journal headers, lines and the
  journal number counter before and after forbidden requests. Bill tests use
  prepared steps pending OPEN-02. Repeat with the complete submission flows.

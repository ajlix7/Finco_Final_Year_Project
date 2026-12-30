# FincoERP: open items (development)

Items the team still needs to agree, found during development.
The SRS has its own list (TBD-01 to TBD-16, SRS Appendix C). Items here use
the prefix OPEN- so the numbers do not clash. Each item names the SRS TBD it
relates to, if any.

When an item is agreed, move it to "Decided" with the date and who agreed it.

## Open

### OPEN-01: Overspent advance: one claim or one claim per category?

- **Related:** FR-04.2, FR-31, SRS TBD-02
- **Raised:** 29 Dec 2026, during database design
- **Context:** When a claimant spends more than their cash advance, the system
  prompts them to submit the extra amount as a normal expense claim (see
  "Decided" below). If the extra spending covers more than one expense category,
  it is not yet agreed whether this is:
  - **A.** one claim with several lines (one line per category), or
  - **B.** a separate claim for each category.
- **Effect on the database:** none. The claim header and lines design supports
  both options.
- **Effect on the app:** the retirement screen, approval routing (routing uses
  the claim total, so A and B can route differently), and detection.
- **Owner:** to be agreed
- **Decision:** to be agreed

### OPEN-02: Who approves a supplier bill at level 1?

- **Related:** FR-26, BR-04, SRS TBD-04
- **Raised:** 23 Dec 2026, during the access design
- **Context:** Bills follow the claim approval routing, which starts with the
  line manager. A bill is entered by the bookkeeper, not by the person who
  incurred the cost. It is not agreed whether level 1 is the bookkeeper's line
  manager, the line manager of the department that incurred the cost, or
  whether bills start at the general manager.
- **Effect on the database:** none. Approval steps store the level and the
  approver.
- **Decision:** to be agreed

### OPEN-03: Who may void an approved claim or bill?

- **Related:** FR-14
- **Raised:** 23 Dec 2026, during the access design
- **Context:** FR-14 requires an "authorised void" with a reason, but does not
  say which role is authorised. Proposed: the bookkeeper, with a written reason,
  posted as a reversing entry.
- **Effect on the database:** none. Void reason, user and time are stored on
  each record.
- **Decision:** to be agreed

### OPEN-04: Who approves the chief executive's own claims?

- **Related:** FR-02, SRS TBD-01
- **Raised:** 23 Dec 2026, during the access design
- **Context:** No one may approve their own claim (BR-01), and the chief
  executive is the highest approval level.
- **Effect on the database:** none.
- **Decision:** to be agreed

## Decided

| Date | Item | Decision | Agreed by |
|---|---|---|---|
| 29 Dec 2026 | Advance overspend (part of SRS TBD-02) | The retirement must balance: lines total + unused cash returned = advance amount. If the claimant spent more than the advance, the system prompts them to submit the extra amount as a normal expense claim. | Scrum master |

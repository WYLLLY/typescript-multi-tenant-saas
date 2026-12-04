# M4 work API and acceptance contract

Scope: M4 only. Existing identity, directory and org/team administration contracts
are preserved. All requests enter the HTTPS BFF and the private Nest API remains
the sole domain authority. Plain text only. Organization/team/project IDs are
immutable once assigned. A project is removed from active work by archival;
task/comment removal is logical. No project hard delete route.

## Public shapes

- Project: `{id, organizationId, teamId, title, description, archivedAt,
version, createdAt, updatedAt}`.
- Task: `{id, organizationId, teamId, projectId, number, title, description,
status, priority, dueDate, assigneeUserId, createdByUserId, version,
createdAt, updatedAt}`. dueDate is YYYY-MM-DD or null, never a timezone shift.
- Comment: `{id, taskId, authorUserId, authorName, body, deletedAt, editedAt,
version, createdAt, updatedAt}`. Tombstone body is null; deleted text never
  appears in responses. Lists include redacted tombstones; a deleted task returns404.
- List: `{items, nextCursor: string|null}`. No cross-scope totals or counts.
- Assignee: `{userId, displayName}`; current project-team members only.
- Task DELETE: `{id, deleted:true, version}`, without former task content.
  Comment DELETE returns its redacted Comment tombstone.

Page length is at most the requested limit and may be smaller: a512KiB serialized
response budget (including envelope/cursor headroom) bounds multibyte and JSON-
escaped text below the BFF1MiB cap. Never truncate a field. If rows remain, the
cursor uses the last INCLUDED row, not the last fetched row; even a large first
entry makes progress. Verify full large/multibyte pagination without loss/repeat.

Successful versioned reads/writes return ETag `"<version>"`. PATCH, task/comment
DELETE and project lifecycle require If-Match (428 absent,412 stale).
POST creates require Idempotency-Key; actor/org/route scoped24h canonical body
hash, mismatches409 and current authorization rechecked before replay. Creates
return201, other operations200. Errors use existing Problem Details envelope.

Concurrent same-key creates serialize within the authenticated transaction
before the first insertion (including comment creates under Org SHARE). Replay
resolves the stored resource ID to its current live, authorized DTO; it never
allocates again or exposes a historical body. Deleted task/comment replay returns
404, including when a cached successful result contains the former body. Parent
and resource scope/lifecycle are rechecked before any replay response.

## Endpoints under /api/v1/organizations/:org

| Endpoint                     | Methods            | Input / query                                                                                                                                                     |
| ---------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| /projects                    | GET, POST          | GET: teamId?, q?, archived=active(default)/archived/all, limit?, cursor?; POST: teamId,title,description?                                                         |
| /projects/:project           | GET, PATCH         | PATCH: title?,description?; at least one field                                                                                                                    |
| /projects/:project/archive   | POST               | empty object                                                                                                                                                      |
| /projects/:project/restore   | POST               | empty object; active parent and quota required                                                                                                                    |
| /projects/:project/assignees | GET                | `{items: Assignee[]}`                                                                                                                                             |
| /projects/:project/tasks     | GET, POST          | GET: q?,status?,priority?,assigneeUserId?(UUID or unassigned),dueFrom?,dueTo?,limit?,cursor?; POST: title,description?,status?,priority?,dueDate?,assigneeUserId? |
| /tasks                       | GET                | same task filters plus teamId?,projectId?; active/archived project work remains readable, deleted tasks excluded                                                  |
| /tasks/:task                 | GET, PATCH, DELETE | PATCH: title?,description?,status?,priority?,dueDate?,assigneeUserId?; at least one field                                                                         |
| /tasks/:task/comments        | GET, POST          | GET: limit?,cursor?; POST: body                                                                                                                                   |
| /comments/:comment           | PATCH, DELETE      | PATCH: body                                                                                                                                                       |

Title1–160 non-whitespace; description0–10000; comment1–10000 non-whitespace.
Status TODO/IN_PROGRESS/DONE, free transitions. Priority LOW/MEDIUM/HIGH.
Nullable dueDate/assigneeUserId may be explicitly cleared; other optional fields
reject null. Dates must be real Gregorian dates, including leap-day validation.
Unknown JSON/query fields and invalid/duplicate query values return422.
NUL text is rejected422 before PostgreSQL encoding, including q and body fields.
q is trimmed, maximum100 characters, and matches a literal case-insensitive
title/description substring; SQL wildcard characters are escaped.
Bound limit1–100, default25.

## Authorization, locking and pagination

OWNER/ADMIN access all organization work. MEMBER/VIEWER require current project
team membership on each direct/nested read and every query before filtering or
pagination. Out-of-scope objects return404. MEMBER writes own-team work and
edits/deletes only own comments; OWNER/ADMIN may moderate. VIEWER cannot write.
Directory visibility from M3 grants no work-content access. Assignees must have
current membership in the exact task team. No work emails are exposed.

Identity/session -> Org -> fresh membership -> Team -> Project -> Task -> Comment.
An optional scoped transaction idempotency/advisory lock comes after Org and
before parents; all callers use the same order and never upgrade Org SHARE.
Ordinary writes take Org SHARE, parent SHARE and edited resource UPDATE;
structural project create/archive/restore, task-number allocation and task delete
take Org UPDATE from entry to serialize quotas/lifecycle/deletion. No shared lock
upgrade. Every state-changing write increments version/updatedAt and audits in
the same transaction. Parent archive permits reads and forbids child writes;
team restore does not restore projects. Task delete hides its comments and
serializes with comment creation/edit. Comment edit/delete rechecks its author
permission after all relevant waits. No external calls inside transactions.

Keyset order createdAt DESC,id DESC, with exact PostgreSQL timestamp precision
preserved inside the cursor. HMAC-SHA256 cursor is server-secret signed, bounded
in length, bound to user/org/resource/filter set (including limit), expires1h.
Tampering, foreign scope/filter or expiration returns422. Cursor pagination
never freezes authorization: each page rechecks current rights. No offset or
client-supplied SQL. A new task increments the organization's number atomically
under Org UPDATE; no reused number after logical deletion.

## UI and verification

Organization work navigation: project list (team/search/archive filters), project
detail/task table with pagination and filters, keyboard Kanban status alternative,
task detail/forms/comments, explicit archive/delete confirmations and conflict
reload. Query keys include principal/session/org/project/task/filter/cursor.
Use full navigation on org/principal changes, no persisted private work cache.
All mutation success waits for server acknowledgment; preserve create intent on
unknown/manual retry, no automatic retry. Escaped text, labelled controls,
keyboard focus, loading/empty/403/404/409/412 states and mobile360 support.

Backend DTO/response schemas and route metadata generate the M4 OpenAPI artifact
and TypeScript work contract consumed by UI. Contract generation must be
reproducible, not a separately hand-maintained public Prisma model.

Required actual-PG proofs: four roles, two orgs/two same-org teams, shared user,
crossed IDs; unauthorized search/filters/assignees/comments; stale/missing ETags;
same-timestamp multi-page rows and altered cursors; last project quota; concurrent
task-number uniqueness; idempotent replay after rights removal; audit rollback;
controlled create/archive in both orders, edit/archive, comment/task-delete and
comment-edit/delete races. Real HTTPS browser journey must exercise work CRUD,
search/filter/pagination, status keyboard action, comments/tombstone, conflict,
archive and actual scope refusal without network response mocks.

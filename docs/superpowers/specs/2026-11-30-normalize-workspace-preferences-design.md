# Normalize Workspace Preference Storage Design

## Intent

Move the remaining whole-document preference blobs from `users` into relational
tables. The account's sidebar arrangement, dashboard widget layout, quick links,
and notification read/dismissed state must remain available offline in the
browser and synchronise across the user's devices without one preference type
blocking an unrelated one.

## Goals

- Persist each preference type in tables with per-user ownership, validation and
  deterministic ordering.
- Keep the current public profile routes and UI behaviour working during the
  migration.
- Backfill every valid legacy JSON value at upgrade time; malformed legacy data
  must result in the same safe empty/default state the product currently shows.
- Use a separate optimistic revision for each preference domain, so a menu save
  cannot cause a dashboard or notification save to return a false conflict.
- Keep the legacy columns for one release as a rollback target. A downgrade
  rebuilds their JSON from the new tables before dropping tables.

## Non-goals

- This does not migrate `camera_config`, other profile fields, or browser-only
  caches.
- This does not redesign the profile, sidebar, dashboard or notification UI.
- This does not change access rules, route paths, rate limits or authentication.

## Constraints

- Stay on SQLAlchemy 2.0 declarative models (`Base`, `Mapped`,
  `mapped_column`), the convention this repository already uses.
- Add no dependencies.
- Retain the existing `POST /profile/quick-links`, `POST /profile/main-menu`,
  `POST /profile/dashboard-layout`, `GET /profile/notification-state`, and
  `PUT /profile/notification-state` routes.
- Preserve account-scoped localStorage as an offline/first-paint cache, never
  as the authoritative remote data store.
- Reuse server-side normalisers for both the migration and the API, and cap
  notification ids at the existing 500-item limit.

## Approaches considered

1. **Four domain tables plus per-domain revisions (chosen).** Each preference
   has columns that match its actual shape and a revision row per user/domain.
   This enables direct validation, stable ordering and narrow conflict handling.
2. **One generic `user_preferences` key/value table.** It reduces migration
   surface area but keeps opaque JSON, so it does not solve validation or make
   future queries safer.
3. **Retain `users` JSON columns.** It is least invasive but preserves the
   shared `profile_version` conflict and whole-document overwrites.

The user selected approach 1 because it gives the best long-term reliability
while retaining the existing API contract.

## Data design

Add `WorkspacePreferenceRevision` with unique `(user_id, domain)`, an integer
`revision` starting at zero, and `updated_at`. Its domains are `main_menu`,
`dashboard_layout`, `quick_links`, and `notification_state`.

Add the following account-owned tables, all with `user_id` foreign keys using
`ON DELETE CASCADE`, SQLAlchemy delete-orphan relationships, and deterministic
order indexes:

| Table | Row identity and fields | Ordering / uniqueness |
| --- | --- | --- |
| `user_main_menu_items` | `item_id`, `position`, `enabled` | unique `(user_id, item_id)`; index `(user_id, position)` |
| `user_dashboard_widgets` | `widget_id`, `position`, `width`, `visible` | unique `(user_id, widget_id)`; index `(user_id, position)` |
| `user_quick_links` | client `link_id`, `position`, `label`, `url`, `icon`, nullable `color`, nullable staging/development URLs | unique `(user_id, link_id)`; index `(user_id, position)` |
| `user_notification_states` | `notification_id`, `is_read`, `is_dismissed` | unique `(user_id, notification_id)`; index `(user_id, notification_id)` |

The menu and dashboard tables intentionally have one row per known item/widget;
unknown or invalid entries are discarded by the existing normalisation rules.
Notification state has one row per id and replaces the current paired id lists.

## Server behaviour

Profile widget endpoints load and serialise the tables into their current
request/response shapes. `/profile/me` additionally exposes a
`preference_versions` map so a newly hydrated client has every base revision
before it performs its first write. Writes accept the existing `base_version`
field, but compare it only with the domain's revision. Successful writes replace
rows for that domain atomically, increment that domain's revision, and return
the new revision in `X-Preference-Version` plus the existing response body.

`profile_version` remains for legacy callers and unreworked blob fields; these
four new paths stop claiming it. The frontend stores and sends the relevant
domain revision after a GET or successful mutation. A 409 returns the current
domain revision and requires the same reload/retry behaviour already used for
profile state.

All persistence stays transactional: the endpoint owns the one commit after a
service replaces rows, revision and audit entry. Services must not commit
internally, avoiding partial writes and the current nested-commit pattern.

## Migration and rollback

The Alembic upgrade creates tables and indexes, then calls one synchronous
backfill service. That service reads each legacy `users` JSON column, runs the
same normalisers used by the API, inserts valid rows, and creates a revision row
only when data exists. It is idempotent: a database already populated by a
partial deploy does not duplicate rows.

The downgrade rebuilds `users.main_menu`, `dashboard_layout`, `quick_links`,
and `notification_state` from table rows before dropping indexes/tables. Legacy
columns are not removed in this release, so deployment rollback retains writes
made after the upgrade.

## Client compatibility

`AuthUser` continues to expose the legacy serialized properties during the
transition, so existing first-paint and offline code remains functional. The
dashboard hook, profile quick-link actions, sidebar menu sync, and notification
bell add `base_version` when known; they read a returned/header revision after
a successful save. Missing versions remain accepted for old tabs and older
clients.

## Verification

- Unit-test each parser/serialiser, replacement service and migration
  backfill/rebuild round-trip.
- Exercise endpoint success, invalid input, isolation between users, conflict
  only within the same domain, and downgrade preservation.
- Add frontend tests proving outgoing writes include their known revision and
  409 handling does not overwrite local offline state.
- Run targeted backend/frontend tests, then the repository's backend lint/type/
  Alembic checks and frontend test/type/lint checks. Update internal status,
  architecture, roadmap and changelog only from results obtained in this run.

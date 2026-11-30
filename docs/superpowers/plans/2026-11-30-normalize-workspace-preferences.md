# Normalize Workspace Preference Storage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace four per-user JSON preference blobs with relational tables and per-domain optimistic revisions without changing user-facing routes.

**Architecture:** Four ordered/state tables hold the actual values and a fifth table holds one revision per user/domain. A service normalises, replaces and serialises each domain; endpoints keep their public payload shape while `/profile/me` supplies all revision numbers. The additive migration backfills legacy JSON and rebuilds it on downgrade.

**Tech Stack:** Python 3.11+, FastAPI, Pydantic v2, SQLAlchemy 2.0 async ORM, Alembic, Next.js 16, React 19, TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-normalize-workspace-preferences-design.md`

## Global Constraints

- Use existing SQLAlchemy 2.0 declarative conventions; add no packages.
- Retain the five existing profile route paths and account-scoped browser caches.
- Preserve legacy `users` JSON columns for exactly one release as a rollback target.
- Maintain one atomic transaction for row replacements, revisions and audit rows.
- Do not use the global `profile_version` for these four migrated domains.

## Review Focus

- A save with a stale revision for `main_menu` returns 409, while a concurrent `dashboard_layout` save succeeds; cover in Task 3.
- Duplicate, malformed and over-limit notification ids do not create unbounded or duplicate rows; cover in Task 2.
- A migration re-run after partial completion neither duplicates ordered rows nor overwrites nonempty new-table data; cover in Task 4.
- A downgrade restores records written after the upgrade, not merely the original legacy JSON; cover in Task 4.
- An old client without `base_version` remains compatible, while a new client hydrates and sends its domain-specific version; cover in Tasks 3 and 5.

---

## File structure

| File | Responsibility |
| --- | --- |
| `backend/app/models/workspace_preferences.py` | ORM models for four domains and per-domain revisions |
| `backend/app/services/workspace_preferences_service.py` | Normalisation, serialisation, scoped conflict/version and row replacement |
| `backend/app/schemas/user.py` | Typed request/response contracts and profile revision map |
| `backend/app/api/v1/endpoints/profile.py` | Hydrate `/profile/me` with serialised domain state and revisions |
| `backend/app/api/v1/endpoints/profile_widgets.py` | Delegate existing routes to service and return scoped conflict information |
| `backend/alembic/versions/20261130_1200_workspace_preferences.py` | Additive tables, backfill and rollback rebuild |
| `backend/tests/test_workspace_preferences.py` | Service and endpoint behaviour |
| `backend/tests/test_workspace_preferences_migration.py` | Upgrade/downgrade and idempotency coverage |
| `frontend/src/types/index.ts` | `preference_versions` AuthUser type |
| `frontend/src/lib/api/schemas.ts` | Zod parsing for the version map |
| `frontend/src/components/Auth/AuthProvider.tsx` | Preserve hydrated revisions in cached/auth profile state |
| `frontend/src/hooks/useDashboardLayout.ts` | Send/store dashboard revision and handle 409 safely |
| `frontend/src/lib/api/quickLinks.ts` | Send/store quick-link revision and expose a conflict result |
| `frontend/src/app/(main)/profile/page.tsx` | Keep quick-link and menu mutations scoped to their revisions |
| `frontend/src/components/Layout/NotificationBell.tsx` | Use notification revision and merge/reload after conflicts |
| `frontend/src/**/__tests__` / existing tests | Client request and conflict coverage alongside owning modules |
| `docs/internal/{architecture,status,changelog}.md`, `docs/product/roadmap-features.md` | Update only verified behaviour, current findings/numbers, history and roadmap scope |

### Task 1: Add relational preference models and schemas

**Files:**
- Create: `backend/app/models/workspace_preferences.py`
- Modify: `backend/app/models/__init__.py`
- Modify: `backend/app/models/user.py`
- Modify: `backend/app/schemas/user.py`
- Test: `backend/tests/test_workspace_preferences.py`

**Interfaces:**
- Produces `WorkspacePreferenceRevision`, `MainMenuItemRow`, `DashboardWidgetRow`, `QuickLinkRow`, and `NotificationStateRow`.
- Produces `PreferenceVersions: dict[Literal[...], int]` for `UserResponse`.

- [ ] **Step 1: Write failing model/schema tests**

```python
def test_preference_rows_are_unique_per_user_and_ordered():
    # Same client id is allowed for two accounts but rejected in one account.
    ...

def test_profile_response_accepts_preference_versions():
    assert UserResponse.model_validate({..., "preference_versions": {"quick_links": 3}})
```

- [ ] **Step 2: Run the focused tests to verify failure**

Run: `cd backend && ./venv/Scripts/python.exe -m pytest tests/test_workspace_preferences.py -q`

Expected: FAIL because the models and response field do not exist.

- [ ] **Step 3: Implement models and schema contracts**

Use `Mapped`/`mapped_column`, foreign-key cascades, unique constraints and `(user_id, position)` indexes. Add delete-orphan relationships to `User`; constrain ids, URLs, labels and positions to the existing normalisers' limits.

- [ ] **Step 4: Run focused tests to verify pass**

Run: `cd backend && ./venv/Scripts/python.exe -m pytest tests/test_workspace_preferences.py -q`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/models backend/app/schemas/user.py backend/tests/test_workspace_preferences.py
git commit -m "feat: add workspace preference tables"
```

### Task 2: Implement normalisation, replacement and serialisation service

**Files:**
- Create: `backend/app/services/workspace_preferences_service.py`
- Test: `backend/tests/test_workspace_preferences.py`

**Interfaces:**
- Consumes: Task 1 ORM models and existing `parse_quick_links`/menu/dashboard normalisers.
- Produces `WorkspacePreferencesService.replace_<domain>(user_id, payload, base_version)` and `get_<domain>(user_id)` methods; methods do not commit.

- [ ] **Step 1: Write failing service tests**

```python
async def test_replace_quick_links_returns_a_scoped_revision_and_serialized_rows(): ...
async def test_notification_state_deduplicates_and_caps_ids_at_500(): ...
async def test_replace_rejects_only_a_stale_revision_for_its_own_domain(): ...
```

- [ ] **Step 2: Run focused service tests to verify failure**

Run: `cd backend && ./venv/Scripts/python.exe -m pytest tests/test_workspace_preferences.py -q`

Expected: FAIL because the service is absent.

- [ ] **Step 3: Implement `WorkspacePreferencesService`**

Use one shared private revision claim helper that locks/updates only `(user_id, domain)`. Replace rows in input order, parse legacy shape safely, deduplicate by natural client ids, and return serialized public payloads plus the current revision. Do not call `commit()`.

- [ ] **Step 4: Run focused service tests to verify pass**

Run: `cd backend && ./venv/Scripts/python.exe -m pytest tests/test_workspace_preferences.py -q`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/workspace_preferences_service.py backend/tests/test_workspace_preferences.py
git commit -m "feat: persist workspace preferences by domain"
```

### Task 3: Move profile reads and writes to the service without breaking routes

**Files:**
- Modify: `backend/app/api/v1/endpoints/profile.py`
- Modify: `backend/app/api/v1/endpoints/profile_widgets.py`
- Modify: `backend/app/schemas/user.py`
- Modify: `backend/tests/test_profile_version_and_quota.py`
- Modify: `backend/tests/test_workspace_preferences.py`

**Interfaces:**
- Consumes: Task 2 service output.
- Produces: existing routes backed by tables, `/profile/me.preference_versions`, `X-Preference-Version`, and 409 for only the stale domain.

- [ ] **Step 1: Write failing endpoint tests**

```python
async def test_profile_me_returns_table_backed_preference_values_and_versions(client): ...
async def test_menu_stale_version_is_409_but_dashboard_version_is_independent(client): ...
async def test_legacy_mutation_without_base_version_still_succeeds(client): ...
```

- [ ] **Step 2: Run focused endpoint tests to verify failure**

Run: `cd backend && ./venv/Scripts/python.exe -m pytest tests/test_profile_version_and_quota.py tests/test_workspace_preferences.py -q`

Expected: FAIL because handlers still read/write `User` blobs and global version.

- [ ] **Step 3: Implement the endpoint delegation**

Keep HTTP methods, bodies, success messages, access checks and rate limits. Load preference rows when hydrating `/me`; serialise them into the current legacy fields and attach `preference_versions`. Replace `_claim_profile_version` with the service's scoped revision handling for these four routes only. Return `X-Preference-Version` on GET/success/409; notification JSON also adds `preference_version` while preserving its existing keys.

- [ ] **Step 4: Run focused endpoint tests to verify pass**

Run: `cd backend && ./venv/Scripts/python.exe -m pytest tests/test_profile_version_and_quota.py tests/test_workspace_preferences.py -q`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/api/v1/endpoints/profile.py backend/app/api/v1/endpoints/profile_widgets.py backend/app/schemas/user.py backend/tests
git commit -m "feat: serve profile preferences from tables"
```

### Task 4: Add reversible, idempotent data migration

**Files:**
- Create: `backend/alembic/versions/20261130_1200_workspace_preferences.py`
- Modify: `backend/app/services/workspace_preferences_service.py`
- Create: `backend/tests/test_workspace_preferences_migration.py`

**Interfaces:**
- Consumes: Task 2 parser/serializer helpers exposed for a synchronous Alembic connection.
- Produces: `backfill_workspace_preferences_from_json(conn)` and `rebuild_workspace_preferences_json(conn)`.

- [ ] **Step 1: Write failing migration tests**

```python
def test_backfill_is_idempotent_and_preserves_valid_legacy_preferences(connection): ...
def test_rebuild_restores_rows_created_after_upgrade(connection): ...
def test_malformed_legacy_json_becomes_safe_empty_state(connection): ...
```

- [ ] **Step 2: Run migration tests to verify failure**

Run: `cd backend && ./venv/Scripts/python.exe -m pytest tests/test_workspace_preferences_migration.py -q`

Expected: FAIL because migration helpers do not exist.

- [ ] **Step 3: Implement additive migration and rollback rebuild**

Create all five tables/indexes conditionally for SQLite partial-retry safety, backfill only absent table data, and rebuild legacy JSON from current rows before every downgrade drop. Do not drop legacy `users` columns.

- [ ] **Step 4: Run migration tests and Alembic validation**

Run: `cd backend && ./venv/Scripts/python.exe -m pytest tests/test_workspace_preferences_migration.py -q; $env:DATABASE_URL='sqlite+aiosqlite:///./_preferences_check.db'; ./venv/Scripts/python.exe -m alembic upgrade head; ./venv/Scripts/python.exe -m alembic check; Remove-Item -LiteralPath _preferences_check.db`

Expected: tests PASS; upgrade and check exit 0.

- [ ] **Step 5: Commit**

```bash
git add backend/alembic/versions backend/app/services/workspace_preferences_service.py backend/tests/test_workspace_preferences_migration.py
git commit -m "feat: migrate workspace preference JSON to tables"
```

### Task 5: Send and retain scoped revisions in the frontend

**Files:**
- Modify: `frontend/src/types/index.ts`
- Modify: `frontend/src/lib/api/schemas.ts`
- Modify: `frontend/src/components/Auth/AuthProvider.tsx`
- Modify: `frontend/src/hooks/useDashboardLayout.ts`
- Modify: `frontend/src/lib/api/quickLinks.ts`
- Modify: `frontend/src/app/(main)/profile/page.tsx`
- Modify: `frontend/src/components/Layout/NotificationBell.tsx`
- Test: `frontend/src/hooks/useDashboardLayout.test.ts`
- Test: `frontend/src/components/Layout/NotificationBell.test.tsx`
- Create: `frontend/src/lib/api/quickLinks.test.ts`

**Interfaces:**
- Consumes: `AuthUser.preference_versions` and server `X-Preference-Version`/409 response.
- Produces: domain-specific `base_version` requests and conflict-safe updates to the local cached profile.

- [ ] **Step 1: Write failing frontend tests**

```ts
it('posts dashboard_layout with the hydrated dashboard_layout revision', async () => { ... });
it('persists quick links with only the quick_links revision', async () => { ... });
it('keeps offline notification ids when a stale notification revision conflicts', async () => { ... });
```

- [ ] **Step 2: Run focused frontend tests to verify failure**

Run: `cd frontend && npx vitest run src/hooks/useDashboardLayout.test.ts src/components/Layout/NotificationBell.test.tsx src/lib/api/quickLinks.test.ts`

Expected: FAIL because requests have no scoped `base_version`.

- [ ] **Step 3: Implement revision-aware request helpers and conflict recovery**

Parse `preference_versions` from `/me`; add the corresponding `base_version` to each mutation; update only that map entry from the response header/body. On 409, preserve local offline cache, refetch/merge only the affected domain and surface the existing error path rather than retrying a stale whole document.

- [ ] **Step 4: Run focused frontend tests to verify pass**

Run: `cd frontend && npx vitest run src/hooks/useDashboardLayout.test.ts src/components/Layout/NotificationBell.test.tsx src/lib/api/quickLinks.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/types/index.ts frontend/src/lib/api/schemas.ts frontend/src/components/Auth/AuthProvider.tsx frontend/src/hooks/useDashboardLayout.ts frontend/src/lib/api/quickLinks.ts frontend/src/app/(main)/profile/page.tsx frontend/src/components/Layout/NotificationBell.tsx frontend/src/**/*.test.*
git commit -m "feat: sync workspace preference revisions"
```

### Task 6: Verify and update controlled project records

**Files:**
- Modify: `docs/internal/architecture.md`
- Modify: `docs/internal/status.md`
- Modify: `docs/internal/changelog.md`
- Modify: `docs/product/roadmap-features.md`

**Interfaces:**
- Consumes: verified results from Tasks 1–5.
- Produces: current architecture, status, history and roadmap that match shipped behaviour.

- [ ] **Step 1: Run the complete relevant verification suite**

Run: `cd backend && ./venv/Scripts/python.exe -m pytest -q; ./venv/Scripts/python.exe -m flake8 app; ./venv/Scripts/python.exe -m mypy app; $env:DATABASE_URL='sqlite+aiosqlite:///./_check.db'; ./venv/Scripts/python.exe -m alembic upgrade head; ./venv/Scripts/python.exe -m alembic check; Remove-Item -LiteralPath _check.db; cd ../frontend && npx vitest run; npx tsc --noEmit; npx eslint .`

Expected: all commands exit 0; record only observed counts and interpreter version.

- [ ] **Step 2: Update project documents from verified evidence**

Describe relational ownership and scoped revisions in architecture; replace the JSON-blob open finding in status/roadmap; append one dated changelog entry with commit SHA and command results. Preserve owners and no stale claims.

- [ ] **Step 3: Run docs link/fence check and diff check**

Run: `git diff --check; ./backend/venv/Scripts/python.exe -c "import re; from pathlib import Path; files=['README.md','QUICK_START.md','docs/internal/architecture.md','docs/internal/status.md','docs/internal/changelog.md','docs/internal/project-analysis.md','docs/product/roadmap-features.md']; bad=[]; [(bad.append((f, link)) if not link.startswith(('http','mailto:','#')) and not (Path(f).parent / link).resolve().exists() else None) for f in files for link in re.findall(r'\\]\\(([^)#]+?)(?:#[^)]*)?\\)', Path(f).read_text(encoding='utf-8'))]; print('broken links:', bad or 'none')"`

Expected: `git diff --check` exits 0 and `broken links: none`.

- [ ] **Step 4: Commit**

```bash
git add docs/internal docs/product/roadmap-features.md
git commit -m "docs: record workspace preference normalization"
```

## Self-review

- **Spec coverage:** Tasks 1–4 cover schema, validation, scoped revisions, backfill and rollback; Task 5 covers current clients and offline behaviour; Task 6 covers verification and controlled docs.
- **Step scan:** Every task has a failing test, focused execution, minimal implementation, passing proof and a commit boundary.
- **Type consistency:** The service owns `replace_<domain>`/`get_<domain>` contracts; API exposes `preference_versions`; clients carry that map in `AuthUser`.
- **Review focus:** Each listed risk is explicitly assigned to Tasks 2–5.
- **Proportion:** The plan specifies interfaces and tests, leaving implementation bodies to the executor.

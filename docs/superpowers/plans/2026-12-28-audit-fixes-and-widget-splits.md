# Audit Fixes, Widget Splits & Operator Remediation Plan

> **For agentic workers:** Tracks the concrete fixes executed locally on 2026-12-28 alongside the remaining operator/infrastructure actions that cannot be executed from a local Windows checkout.

**Goal:** Resolve the code-level security/scaling/hygiene issues and documentation drift found in the 2026-12-28 audit, split the five largest dashboard widgets into cohesive sub-modules, and record exact follow-up steps for Linux/cloud-only blockers.

**Architecture:** Preserve every public API route, widget default/named export, and existing test contract. Follow existing repository split patterns (`components/Camera/CameraForm/*`, `components/Layout/notifications/*`, `services/ws_bus.py`).

**Tech Stack:** FastAPI, SQLAlchemy 2.1 async, Redis (optional), Next.js 16 App Router, React 19, TypeScript 6, Tailwind CSS 4, MediaMTX + Caddy.

## Global Constraints

- Do not run `pip-compile` on Windows; regenerate `requirements.lock` / `requirements-dev.lock` via GitHub Actions **Lockfile** workflow on Linux/cp314.
- Keep `auth-surface-rules` invariants: `get_real_client_ip`, no secrets in user payloads, settings-derived cookie lifetimes, closed CSRF exemption list, generic 5xx errors.
- Keep `frontend` token policy: CSS custom properties from `globals.css`, `lucide-react` icons, no net increase in untranslated Thai code points (`check:i18n`).
- Do not break live CCTV playback (`<video>` / `hls.js`) without a coordinated signed-token/edge-auth rollout.

## Local Execution Tasks

### Task 1: Backend fixes & hygiene
- [x] `backend/app/services/ws_tickets.py`: add optional Redis backing (`art:ws:ticket:{ticket}`, `SET EX` + atomic `GETDEL`) with `start()`/`stop()` lifecycle, `shared` property, and `issue_async()`/`redeem_async()` (keeping sync `issue()`/`redeem()` for existing tests).
- [x] `backend/app/main.py`: wire `ws_tickets.start()`/`stop()` in lifespan, include `ws_tickets.shared` in `log_shared_state_limitations()` / `REQUIRE_SHARED_STATE`, gate `root()["docs"]` on `_docs_enabled`, fix stale `# 3.10 floor` and scheduler numbering comments.
- [x] `backend/app/api/dependencies.py`: use `ws_tickets.redeem_async()` in `authenticate_websocket`; support `Authorization: Bearer` header in `_access_session_id()` so `require_step_up` matches `get_current_user`.
- [x] `backend/app/api/v1/endpoints/auth.py`: move admin new-request mail into `BackgroundTasks` (passing plain strings, never `db`) to avoid inline SMTP timing side-channel in `approval` mode; add `await db.rollback()` in `register()` error handlers.
- [x] `backend/app/core/secret_box.py`: update docstring/warning log from `"AI API key"` to RTSP credentials and VAPID keys.
- [x] `backend/app/core/config.py`: remove leftover empty `Terms / PDPA consent` comment block.
- [x] Remove orphan local `.pyc` files from deleted AI modules (`ai.cpython-*`, `ai_usage.cpython-*`, `test_ai_*`).
- [x] Add regression tests covering Redis/shared-state `ws_tickets`, `require_step_up` with Bearer token, `root()` docs field, and `register()` background admin notification.

### Task 2: MediaMTX safe hardening & Service Worker cleanup
- [x] `mediamtx/start.sh`: safely single-quote `source` in generated YAML and warn at startup when `CCTV_ALLOWED_ORIGINS=*`.
- [x] `frontend/src/utils/swCacheRules.ts` + `frontend/src/app/sw.ts`: add `normalizeNotificationUrl()` (relative/same-origin guard) tested via Vitest; parse `event.data.json()` once in `push` handler; match exact URL/pathname in `notificationclick`.

### Task 3: Split five large dashboard widget files
- [x] `PremierLeagueWidget.tsx` → `components/Widgets/premierLeague/` (`types.ts`, `MatchRow.tsx`, `StandingsTable.tsx`); drop unused `CalendarDays` and `formatFullDay`.
- [x] `FinanceWidget.tsx` → `components/Widgets/finance/` (`storage.ts`, `FinanceSummaryStrip.tsx`, `FinanceForm.tsx`, `FinanceEntryList.tsx`).
- [x] `WeatherWidget.tsx` → `components/Widgets/weather/` (`useWeatherData.ts`, `CitySelector.tsx`, `WeatherMetrics.tsx`).
- [x] `QuickNotesWidget.tsx` → `components/Widgets/quickNotes/` (`storage.ts`, `QuickNoteRow.tsx`); keep `resetQuickNotesCache` re-export.
- [x] `CalendarWidget.tsx` → `components/Widgets/calendar/` (`model.ts`, `CalendarGrid.tsx`, `CalendarDayInspector.tsx`); drop unused `holidayTitle` import.

### Task 4: Sync docs & i18n baseline
- [x] Fix drift in `docs/internal/architecture.md`, `DESIGN.md`, `README.md`, `docs/internal/status.md`, and append a dated entry in `docs/internal/changelog.md`.
- [x] Confirm total Thai code points did not increase before updating `frontend/scripts/i18n-baseline.json`.

### Task 5: Verification
- [x] Backend: `pytest -q`, `flake8 app`, `mypy app`, `alembic upgrade head && alembic check` on throwaway SQLite.
- [x] Frontend: `npx vitest run`, `npx tsc --noEmit`, `npx eslint .`, `npm run check:i18n`, `npm run build`, `npm run check:bundle`.
- [x] Repo guards: `check_requirements_caps.py`, `check_runtime_lock.py`, `check_docs_links.py`, `check_skills_routing.mjs`, `check_skills_lock.mjs`.

## Operator / Infrastructure Follow-Ups (Not Executed Locally)

| Priority | Item | Action Required |
|---|---|---|
| **P0 (Blocker)** | Stale backend lockfiles (`cp311`, `fastapi==0.165.0` vs `.in` `0.168.3`) | Push to GitHub, run **Actions → Lockfile → Run workflow**, download `requirements-lock` artifact, replace `backend/requirements.lock` and `backend/requirements-dev.lock`, and commit. |
| **P1 (Security)** | MediaMTX `/_playback/get` and live HLS `/{stream_key}/index.m3u8` lack per-viewer auth | Recommended design: enable MediaMTX `authMethod: http` pointing to a lightweight FastAPI internal endpoint (`/api/v1/cameras/internal/auth`) that verifies a short-lived HMAC-signed query token (`?token=<exp>.<sig>`) minted by `GET /cameras` and `GET /cameras/{id}/playback`. Keep `CCTV_ALLOWED_ORIGINS` pinned to the deployed Vercel origin instead of `*`. |
| **P1 (Ops)** | Render `plan: free` CCTV service uses ephemeral disk with `CCTV_RECORD_ALWAYS=1` | Either upgrade to a Render plan with a mounted persistent disk at `/recordings`, or set `CCTV_RECORD_ALWAYS=0` so the edge only pulls on demand and avoids recording to ephemeral storage. |
| **P2 (Security)** | DB TLS uses `verify-ca` (`check_hostname=False`) for legacy Aiven compatibility | Once confirmed on Supabase (whose cert carries the pooler/db hostname), enable `check_hostname=True` / `sslmode=verify-full` (optionally gated by `DB_SSL_VERIFY_HOSTNAME`). |
| **P2 (Cleanup)** | Legacy JSON columns on `users` (`quick_notes`, `finance_*`, `watchlist`, `personal_reminders`) | After production rollout completes its rollback window, ship one Alembic migration dropping the unused legacy columns and remove them from `PROFILE_COLUMNS` / `User` model. |
| **P2 (Refactor)** | Remaining large non-widget files | Consider splitting in a follow-up PR: `frontend/src/app/login/page.tsx` (918 lines), `frontend/src/components/Admin/UserManagement.tsx` (795 lines), `backend/app/services/user_service.py` (777 lines), `backend/app/services/auth_service.py` (770 lines), `backend/app/api/v1/endpoints/profile.py` (700 lines). |
| **P3 (Trade-off)** | `fetchWithAuth.ts` `primeSession()` calls `/auth/refresh` on hard reload | Intentional so expired `HttpOnly` access tokens do not log red `401` lines in DevTools; revisit only if `RATE_LIMIT_AUTH_PER_MINUTE` causes friction (e.g., expose non-secret `access_exp` timestamp in response metadata). |
| **P3 (i18n)** | Dual i18n style (`messages.ts` vs inline `tr()`) | Continue ratcheting down with `npm run check:i18n`; migrate to `messages.ts` only if adding a 3rd locale. |

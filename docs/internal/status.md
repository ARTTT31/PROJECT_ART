# Workspace — Current Status

**Verified:** December 4, 2026 · `main` · Windows dev machine, Python 3.14.6 local, Node 26 ·
scheduled database dump, self-service account deletion, `Retry-After` on 429, camera playback,
camera-share bell/WS/Web Push alerts, per-account holiday calendars (`users.company_holidays`),
docker-compose (Postgres + Redis), `/system/metrics`, i18n and bundle guardrails, and the removal
of the retired AI Copilot (storage, config and docs)

The 2026-12-04 pass finished the frontend copy sweep: 91 files now pass screen copy through
`tr('ไทย', 'English')` — dashboard, admin, audit, notifications, profile cards, camera dialogs, every
widget, the shared toasts and the date pickers — and the `check:i18n` baseline was re-recorded after
it. Verified: frontend **537 passed / 83 files**, `tsc` clean, `eslint` clean (0 errors, 0 warnings),
`npm run check:i18n` green. The backend was not touched by this pass, so its rows below still come
from the 2026-12-03 run.

This pass measured **817 passed / 84.32%** backend and **537 passed / 83 files** frontend on this
tree (after adding camera-share notification, per-account holiday isolation, and mobile notification
row tests). Both totals reflect what this machine actually ran.

The 2026-12-01 pass re-ran both suites after the holiday widget moved to the bundled public
calendar, the holiday PDF import learned to name which failure it hit, and the CSP allow-list
gained the Vercel Toolbar socket: backend **828 passed / 85.31%**, frontend **538 passed / 81
files**. `flake8`, `tsc` and `eslint` were re-checked on the changed files only; `mypy`,
`alembic check`, `npm run build` and Playwright are still from the 2026-11-29 pass.

The later 2026-11-29 pass split `auth.py` (1,660 lines) and `profile.py` (1,459) into focused
modules, moved quick notes, planner reminders and the watchlist out of the legacy JSON columns into
`user_quick_notes` / `user_reminders` / `user_watchlist` (additive migration + backfill), and added
route-level tests for `dashboard`, `profile`, `camera` and `notifications`: backend **813 passed /
85.62%**, frontend **535 passed / 81 files**, `flake8`, `mypy` (92 files), `tsc`, `eslint`,
`alembic upgrade head` + `alembic check` and `npm run build` all clean. The earlier 2026-11-29 pass
(camera wall + page audience) re-ran both suites after the admin/2FA work: backend **807 passed**,
frontend **526 passed / 78 files**, coverage not re-measured then (85.38% from the finance pass).

The 2026-11-28 pass added production TLS/email fail-closed checks and re-ran the backend suite, which then measured 796 passed (+17 against the 779 recorded on 11-27). The 2026-11-27 pass re-ran both suites to check the numbers this file reports and fixed the drift that check exposed. The finance table migration that followed re-ran the backend suite, `flake8`, `mypy` and the Alembic round trip: backend measured **796 passed / 85.38%**, frontend **498 passed / 74 files** (untouched by the 11-28 change, still from the 11-23 run). Those are history now — the 2026-11-29 run above supersedes the test counts. Build was re-run on 2026-11-29; Playwright has not been re-run since the 2026-11-22 pass.

The 2026-11-22 passes were the AI Copilot prompt/chip change, the Phase 4 session-IP work and a
small correctness sweep (session expiry from settings, model ranking, `architecture.md` drift) — see
`changelog.md`. They re-ran both suites, `flake8`, `mypy`, `tsc`, `eslint`, `npm run build` and
Playwright. The 2026-11-21 theme sweep re-ran the frontend checks only. The frontend suite was re-run
nine times on 2026-11-23 — the IP-free device lists, the #418 branding fix, the #418 menu fix,
the grouped signed-in device list, its "ออกจากทุกอุปกรณ์" button, the own-device warnings, the
redirect to /login once your own session is revoked, then that redirect for a partly failed
batch, the /audit action-label guard, then the filtered CSV export, the revoke entry's victim details, the two-way label guard and the /audit → /admin account link, its page-level test, the five investigation-loop items, then the /audit row-anchor sync, the optional revoke reason, the anchored-row scroll, its visible-row guard and the linked-row page lookup and its clear-filters action (latest: 498 passed / 74
files, unchanged by the /audit view-and-export logging because it added labels only). The backend suite was also re-run for the self-revoke audit entry, the filtered CSV
export, the revoke reason, the anchor page lookup and the view/export audit rows, and again for the finance table migration (**779 passed**, coverage **85.00%** at the time; the 11-28 pass measures **796 / 85.38%**); its lint, type and migration rows are current, every deployed check
is still from the 2026-11-22 pass.

> **CCTV is active again (2026-11-29).** The 2026-11-24 pause is over: the camera page now plays a
> stream as soon as a camera is selected (no "play stream" step), shows 1, 2 or 4 cameras at once,
> and caps the rendition per tile size so four simultaneous HLS streams stay affordable on Render.
> Cameras themselves live in `user_cameras` and are reached through `/api/v1/cameras`; the pause
> note that used to sit here is history (see `changelog.md`, 2026-11-29).
>
> **Playback now plays what the edge serves (2026-12-03).** "ภาพย้อนหลัง" was pointing at a
> `/{path}/index.m3u8` under `/_playback`, which MediaMTX's playback server does not have — it
> exposes `/list` and `/get` only, and `/get` answers fMP4 that a `<video>` plays natively. The
> dialog uses that, can play a whole day as one stream, and recording is continuous by default
> (`CCTV_RECORD_ALWAYS=1`) because a source stopped by `sourceOnDemand` records nothing.

> **What this file is.** The single place that states what is true *right now*: verified numbers, what
> that verification covered, and every known gap with its status. `architecture.md` explains how the
> system works; `changelog.md` explains how it got here. If a number here disagrees with another
> document, this file wins and the other document is wrong.

---

## 1. Verified state

| Check | Command | Result |
|---|---|---|
| Backend tests | `cd backend && ./venv/Scripts/python.exe -m pytest -q` | **822 passed / 84.49%** (2026-12-03 run, Python 3.14.6) |
| Backend lint | `./venv/Scripts/python.exe -m flake8 app` | clean |
| Backend types | `./venv/Scripts/python.exe -m mypy app` | clean, 94 source files |
| Migrations | `alembic upgrade head` + `alembic check` on a throwaway SQLite file | full chain applies, **no drift** |
| Frontend tests | `cd frontend && npx vitest run` | **537 passed**, 83 files (2026-12-04) |
| Bundle budget | `cd frontend && npm run check:bundle` | total 3634 KB across 80 chunks, largest 567 KB (within `bundle-budget.json`) |
| i18n ratchet | `cd frontend && npm run check:i18n` | green after `--write` re-recorded the baseline (130 files, 43,115 Thai code points — the Thai half of a `tr()` pair counts) |
| Frontend types | `npx tsc --noEmit` | clean |
| Frontend lint | `npx eslint .` | clean (0 errors, 0 warnings) |
| Frontend build | `npm run build` | succeeds (2026-12-02) |
| Dependency audit | `pip-audit -r backend/requirements.lock` + `pip-audit -r backend/requirements-dev.lock` + `npm audit --omit=dev` | not re-run in this pass (clean on prior 2026-12-02 pass) |
| Docs links | link & fence check across 7 markdown docs | 7 files, links and fences OK |

The CI job runs the suite on 3.11 **and with no `.env`**; the numbers above are this machine's
(3.14.6 with the local `.env`). Both differences matter: 3.11 measures ~8 points lower than 3.14, and a local `.env` silently
changes behaviour the suite can assert on — that is exactly how `test_ai_settings.py` passed here and
failed in CI (the test sent `http://` and expected the private-address error, which a `DEBUG=False`
CI only reaches after the earlier https-scheme rejection). The skipped test is
`test_security_headers.py`'s docs check, which skips itself when `DEBUG=False`. Re-measure with
`mv .env .env.bak` before running whenever a test asserts on configuration-driven behaviour.

Playwright was re-run against the dev server already serving this checkout: **9 passed, 8 skipped**
(the 4 signed-in axe scans skip without `E2E_USER_*`, the 4 live-backend specs skip without a running
API). **Still not run**: the live register→login E2E, the signed-in axe sweep, `pip-audit`, and every
deployed-only check in §5. Two
interpreter differences matter when reading coverage: Python 3.11 (what CI runs) measures lower than
3.14 on this suite, and the gate is deliberately 75 rather than 80.

## 2. Open findings from the November 10, 2026 audit

Both fix plans exist and are tracked in `docs/product/roadmap-features.md` (Phase 2b / 2c). Every row
below is **closed**; they stay listed as the record of what was found. The security set shipped on
2026-11-12 (P1, P3, P5, P6, P7, and the server half of P2). `backend/scripts/admin/check_password.py`
no longer exists.

### Security and data integrity — [`plans/2026-11-10-security-hardening.md`](../superpowers/plans/2026-11-10-security-hardening.md)

| ID | Finding | Severity | Status |
|---|---|---|---|
| P1 | Auth/admin paths read `request.client.host` (the Render proxy), so the `(email, IP)` login backoff collapses to per-email — anyone can lock a known account out — and audit rows, session rows and "new device" mails record the proxy IP | High | **Closed** — all auth, user, profile, system and planner paths read `get_real_client_ip(request)` behind trusted proxies |
| P2 | Notes, finance, reminders, watchlist, menu and layout are whole-document JSON columns replaced on every write; concurrent devices silently lose rows. Finance is the only one with tombstones | High | **Closed** — `users.profile_version` bumps on every blob write. Frontend widgets (`QuickNotesWidget`, `FinanceWidget`) send `base_version` and handle 409 + `X-Profile-Version` optimistic concurrency conflicts. Finance left the blob on 2026-11-27 (`finance_entries` / `finance_settings` / `finance_deleted_entries`, `FinanceService`); quick notes, planner reminders and the watchlist left it on 2026-11-29 (`user_quick_notes` / `user_reminders` / `user_watchlist`, `PersonalItemsService`). Menu, layout, quick links and notification state are still whole-document columns |
| P3 | `/ai/chat` is limited per IP only (30/min); a deployment key has no per-account daily budget | Medium | **Closed, then removed** — the quota shipped (`ai_usage` + `AI_DAILY_MESSAGE_LIMIT`) and became dead code when the Copilot was withdrawn on 2026-12-02; table, model, service, config key and the four `users.ai_*` columns are gone (migration `20261202_remove_ai_copilot`). The only model call left is the deployment-wide holiday vision import |
| P4 | Frontend CSP keeps `script-src 'unsafe-inline'` (inline theme bootstrap and Next's RSC payload scripts) and a blanket `img-src http:` | Medium | **Closed (img-src) / accepted (script-src, camera fetch)** — the blanket `http:` fallback is gone, so `img-src` is `https:` plus exactly the `NEXT_PUBLIC_CAMERA_IMG_ORIGINS` allow-list. `connect-src`/`media-src` now allow `https:` (2026-11-29): a camera URL is account data typed into `/profile`, so an exact build-time allow-list blocked every self-hosted camera (manifest refused, dead tile). Scripts remain `'self'`-only, which is what keeps the wider fetch surface from becoming an exfiltration path. `script-src 'unsafe-inline'` remains and is recorded as an accepted constraint in §4: Next writes the RSC payload as inline scripts on every server-rendered page, so replacing it needs a middleware nonce plus a deploy-verified pass over Google GSI and the service worker |
| P5 | `backend/scripts/admin/*` ship default admin credentials (`admin@art.com` / `Admin@123`) | Medium | **Closed** — `check_password.py` deleted; the create scripts prompt (no defaults) or demand `ADMIN_EMAIL`/`ADMIN_PASSWORD`, and never echo the password |
| P6 | Rate limit, login backoff and the WebSocket registry are process-local unless Redis is configured; nothing stops a multi-instance deploy from running silently wrong | Medium | **Closed** — `REQUIRE_SHARED_STATE=true` turns the startup `[SCALING]` notice into a `RuntimeError` when the process is still process-local |
| P7 | Cookie `Max-Age` values are hardcoded (`30*60`, `7*24*60*60`) instead of derived from `ACCESS_TOKEN_EXPIRE_MINUTES` / `REFRESH_TOKEN_EXPIRE_DAYS` | Low | **Closed** — `settings.ACCESS_COOKIE_MAX_AGE` / `REFRESH_COOKIE_MAX_AGE` drive every `set_cookie` |

### UX and usability — [`plans/2026-11-10-ux-usability-pass.md`](../superpowers/plans/2026-11-10-ux-usability-pass.md)

| ID | Finding | Size | Status |
|---|---|---|---|
| U1 | Camera stream list is cached under an unscoped key and survives logout, so the next account on a shared browser sees the previous account's cameras | S | **Closed** — cached under `scopedStorageKey('camera-config')`, the legacy bare key is migrated once then deleted, and `clearOfflineData()` purges it |
| U2 | Notification read/dismissed state is localStorage-only — clearing on the phone leaves the desktop badge lit | M | **Closed** — `GET/PUT /profile/notification-state`; the bell merges the account copy on mount, pushes a debounced merged set, and keeps localStorage as the offline fallback |
| U3 | Route skeletons for async pages | S–M | **Closed** — All data routes under `(main)` have `loading.tsx` skeletons (`camera`, `dashboard`, `profile`, `admin`, `audit`, `notifications`, `share-target`) |
| U4 | Four widgets render a blank card when their API fails, with no message or retry | S | **Closed** — `WidgetState.tsx` handles empty, loading, and error states with accessible retry buttons |
| U5 | The unlayered `button { border-radius: 9999px }` now lives in `@layer base`, so a utility wins and the four `!` radius overrides are gone — radii below 18px all come from the `apple-*` scale (`apple-widget` 14px was added for tiles). Still no shared `Button` primitive (`components/ui/` has Dialog, PageHeader, SegmentedControl, Select, Switch) | M | **Closed** — Shared `Button.tsx` primitive added to `components/ui/` with Apple HIG tokens, sizes, and aria-label enforcement |
| U6 | Toasts are bottom-centre on a phone (clearing the notch and sticky header) and top-right from `sm` up | S | Closed |
| U7 | axe covers only `/login`, `/register`, `/verify-email`; no signed-in surface is audited | M | **Spec shipped** — `tests/a11y-authenticated.spec.ts` scans `/dashboard`, `/notifications`, `/profile`, `/camera`; it skips itself unless `E2E_USER_EMAIL`/`E2E_USER_PASSWORD` are set, so **it has not been run here** |
| U8 | Small widgets are half-width from `md`, squeezing charts at 768px | M | **Closed** — half-width started at `lg`; the mapping is `utils/widgetGrid.ts` with a test that pins "no `md:` anywhere" |
| U9 | The dashboard grip is padded to a ~30px target (grip 14px, plus pointer padding) and keeps its slim look | S | Closed |
| U10 | The widget manager states how reordering works (drag the edge grip, or Tab to it and press Space then the arrow keys) | S | Closed |
| U11 | Autosave confirms nothing — no signal that the server accepted the change | M | **Closed** — Visual indicators (saving spinner, saved confirmation, sync status, and conflict notification) verified in `QuickNotesWidget` and `FinanceWidget` |
| U12 | Quick notes cannot be undone after delete (finance entries can) | S | **Closed** — deleting a line offers an 8-second undo that restores it at its original position |
| U13 | All enabled widgets mount on page entry (13 `dynamic()` imports) | M | **Closed** — `useNearViewport` keeps the sortable node, drag handle and grid span mounted and defers only the card's children (skeleton until the card is within 400px of the viewport), so dnd-kit's ref and keyboard sorting are untouched and each `dynamic()` chunk now loads when its card approaches |
| U14 | The bell re-derives weather/oil numbers from the same caches the widgets fetch, duplicating work and risking different values | M | **Closed** — `frontend/src/lib/widgetSnapshot.ts` owns the weather cache-version order (`V7`→`V6`→`V5`) and the oil price/previous-price comparison; the bell reads one `readWorkspaceSnapshot()` instead of carrying its own key chain and loop |

## 3. Open infrastructure risk

| Item | Status |
|---|---|
| Backend CI was red from 2026-11-10 to 2026-11-11 | **Closed** — two causes, both fixed: 3.11 coverage had fallen to 74.32% under the 75 gate (three new test modules restored it) and `test_ai_settings_rejects_private_base_url` only passed when a local `.env` set `DEBUG` (it now uses an `https://` URL, and a new test pins the non-debug scheme rejection). Verified at 620 passed / 76.48% on 3.11 with no `.env`. See `changelog.md`. |
| Frontend CI job failed once on `94c9ede` with every later step skipped | **Closed** — the same job passed end to end on `612243a` (387 tests, build, smoke, a11y, live E2E), so the failure was a flake and not a deterministically broken test. Nothing was changed for it; if it recurs, name the test from the run log. |

## 4. Accepted constraints

These are decisions, not defects — recorded so they are not re-litigated as bugs:

| Constraint | Detail |
|---|---|
| Single instance by default | Rate limiting and the WebSocket registry are process-local; Redis paths exist (`SLOWAPI_STORAGE_URI`, `WS_BROADCAST_REDIS_URL`) and startup logs a `[SCALING]` notice. |
| Third-party market data has no SLA | Yahoo Finance / Frankfurter / Thai Gold / Bangchak / Open-Meteo may throttle; widgets show the last known value or an empty block instead of failing the page. |
| Partial i18n | Screen copy is an inline `tr('ไทย', 'English')` pair (swept across 91 files on 2026-12-04) while shared navigation/page/widget labels live in `lib/i18n/messages.ts`. `check:i18n` ratchets the remaining Thai per file, so the count only falls; a third language would need the catalogue, not the inline pairs. |
| Partial frontend coverage | 537 unit tests across 83 files. Route-level tests exist for `login`, `register`, `forgot-password`, `share-target`, `admin`, `audit`, `dashboard`, `profile`, `camera`, `notifications`, and since 2026-12-02 `verify-email`, `reset-password` and `login-success`. |
| Whole-document JSON blobs | Menu, dashboard layout, quick links and notification state are still whole-document columns; conflict detection is `profile_version`. Quick notes, finance, reminders and the watchlist are real tables now. The legacy JSON columns stay for one release as each migration's rollback target. |
| One colour token layer | Components must not use Tailwind palette utilities (`bg-emerald-50`, `text-slate-500`, `dark:`) — those bind to the palette and to `prefers-color-scheme`, not to `data-theme`. Every surface, ink, accent and status colour comes from the semantic tokens in `globals.css` (`--surface*`, `--ink*`, `--danger*`, `--warning*`, `--success*`, `--info*`, `--accent*`), which both themes and the twelve accents override in one place. The ramp re-tone that used to mask this was removed on 2026-11-21. |
| No password-reset email in CI | Password recovery is shipped, but delivery depends on `EMAIL_BACKEND` being configured on Render — unverified from a local checkout. |
| No AI chat / per-account model key | Removed 2026-12-02 together with `/api/v1/ai/*`, `ai_usage` and `users.ai_*`. The planner's holiday import still calls a deployment-wide vision model (`GEMINI_API_KEY` / `AI_API_KEY`); with no key it answers `422` rather than guessing. |
| Inline scripts in the frontend CSP (`script-src 'unsafe-inline'`) | Next writes the RSC payload as inline `<script>` tags on every server-rendered page, and the static theme bootstrap is inline too. Removing `'unsafe-inline'` needs a per-request nonce issued in middleware, which also has to keep Google GSI and the Serwist service worker working; that is a separate, deploy-verified change. Every other CSP directive is pinned. |

## 5. Deployed-only checks that remain open

These need the real environment and cannot be closed locally:

1. ~~Notification WebSocket origin on the deployed frontend~~ **Closed 2026-11-12** — the code was the bug, not the variable: the security cookie belongs to the frontend origin, so a cross-origin `wss://` upgrade arrived unauthenticated and was closed with `1008`. The bell now redeems a single-use ticket (`POST /api/v1/ws/ticket`) before a cross-origin upgrade. What remains is one look at the deployed console after the next deploy.
2. Render boot log for the CSP/CORS posture, and a curl of the served CSP header.
3. `EMAIL_BACKEND` on Render (password reset + new-device notices actually arrive).
4. Pointing `SLOWAPI_STORAGE_URI` at Redis and confirming shared buckets across instances, if the
   deployment ever runs more than one instance.
5. `alembic upgrade head` against the production database before the backend deploy (Render's
   `preDeployCommand` runs it; confirm it did).
6. Session IPs behind Vercel: set `TRUST_VERCEL_PROXY=true` on Render **only if** the origin is
   reachable solely through the Vercel rewrite, then sign in from a phone and confirm the row in
   Profile → Security (and the admin session list) shows the carrier address instead of a Vercel edge
   address.

## 6. Document ownership

| Question | Owner |
|---|---|
| How is the system built? | `docs/internal/architecture.md` |
| What is true right now, what is broken? | this file |
| When did a behaviour change, and why? | `docs/internal/changelog.md` |
| What exists in the product, what is planned? | `docs/product/roadmap-features.md` |
| Users, personality, anti-references | `PRODUCT.md` |
| Colour, type, radii, motion | `DESIGN.md` + `design-system/workspace/MASTER.md` |
| How do I run it / deploy it? | `README.md`, `docs/setup/*` |

Rule that keeps this set honest: **a dated narrative belongs in `changelog.md` only.** When a change
lands, update `status.md` (numbers and gaps) and `architecture.md` (if the shape changed), then append
to `changelog.md`. Do not add a new dated section to `status.md`.

## 7. How to refresh this file

```bash
cd backend && ./venv/Scripts/python.exe -m pytest -q           # count + coverage
cd backend && ./venv/Scripts/python.exe -m flake8 app
cd backend && ./venv/Scripts/python.exe -m mypy app
cd backend && DATABASE_URL="sqlite+aiosqlite:///./_check.db" \
  ./venv/Scripts/python.exe -m alembic upgrade head && \
  ./venv/Scripts/python.exe -m alembic check && rm -f _check.db
cd frontend && npx vitest run
cd frontend && npx tsc --noEmit && npx eslint .
```

Update the **Verified** line, the table in §1, and any finding whose status changed. If a finding
shipped, move it out of §2 and add the pass to `changelog.md` with its evidence.

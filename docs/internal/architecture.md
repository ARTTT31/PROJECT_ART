# Workspace — Architecture

**Last updated:** December 30, 2026 · describes `main`

> **What this file is.** How the system is built and wired *today*. It contains no history and no
> test counts: the verified state and open findings live in [`status.md`](status.md), the dated
> record of changes lives in [`changelog.md`](changelog.md). If a claim here goes stale, fix it
> here rather than adding another dated section.

---

## 1. Shape of the system

| Layer | Runs on | Technology |
|---|---|---|
| Web app | Vercel | Next.js 16 App Router (webpack), React 19, TypeScript 6, Tailwind CSS 4 |
| API | Render (single uvicorn process) | FastAPI 0.168, Starlette 1.11, SQLAlchemy 2.1 async, Alembic |
| Database | Supabase (PostgreSQL) | PostgreSQL in production, SQLite in tests and CI |
| Object storage | — | none: avatars are re-encoded to WebP and stored as base64 text on the user row |

Production is not containerised: there is no worker queue, no cache server and no cron. Background
work is an in-process loop plus opportunistic cleanups (§9). Rate limiting and the WebSocket
registry default to process memory; Redis is the supported upgrade path for both. `docker-compose.yml`
exists for local full-stack runs (Postgres 16, Redis 7, backend, frontend) and is not part of the
Render/Vercel deployment.

### Request path

```
browser ──▶ Next.js (Vercel) ──▶ FastAPI /api/v1/* (Render) ──▶ PostgreSQL (Supabase)
                 │                        │
                 └── /api rewrite ─────────┘  (server-side API_INTERNAL_URL)
```

- The browser either calls the API origin directly (`NEXT_PUBLIC_API_URL`) or goes through the
  Next.js `/api` rewrite, which keeps the backend address server-only (`API_INTERNAL_URL`).
- Auth cookies (`access_token`, `refresh_token`) are `HttpOnly`, and `SameSite=None; Secure` in
  production — so every browser call is cross-origin with credentials.
- `NEXT_PUBLIC_WS_URL` overrides the notification socket origin when the rewrite drops WebSocket
  upgrades; otherwise it falls back to `NEXT_PUBLIC_API_URL`, then the page origin.

---

## 2. Frontend

```
frontend/src/
├── app/
│   ├── (main)/            dashboard · profile · admin · audit · camera · notifications · share-target
│   ├── login · register · verify-email · forgot-password · reset-password · login-success
│   ├── branding-icon/     generated PWA icon route
│   └── quick-link-icon/   quick-link favicon proxy route
├── components/            Admin · Auth · Branding · Camera · Dashboard · Layout · Onboarding
│                          PWA · Profile · Toast · Widgets · ui
├── hooks/                 useAuth · useDashboardLayout · useEnabledPages · usePreferences
│                          usePwaInstall · useWebPush · useQuickLinkEnvironment · useNearViewport
│                          camera/ (useCameraStreams · useCameraForm · useCameraWall · useCameraShares)
│                          notifications/ (useSmartAlerts · useNotificationFeed · useNotificationReadState)
├── lib/                   api/ · audit/ · branding/ · camera/ · finance/ · i18n/ · notifications/
│                          offline/ · pwa/ + brandingPresets, csv, pageTitleStore, quickNotes, widgetSnapshot
└── utils/                 pure helpers (dates, holidays, quick links, user agent, camera URL, navDirection, …)
```

**Data fetching.** `lib/api/fetchWithAuth.ts` is the single HTTP wrapper: credentials, `X-CSRF-TOKEN`
from the readable `csrf_token` cookie, and a single-flight refresh that renews the access token on
`401` and before it expires. There is deliberately no query-cache layer — each widget owns its own
request, cache and error state.

**Session context.** `components/Auth/AuthProvider.tsx` owns the session (`/auth/session` +
`/profile/me`), the signed `user` cookie used for fast hydration, and the 15-minute keep-alive
refresh. `hooks/useAuth.ts` is the only way components read it.

**Dashboard.** `app/(main)/dashboard/page.tsx` renders a dnd-kit sortable grid of widgets sized S/M/L.
The widget list, sizes and order are a per-account `dashboard_layout` blob persisted through
`useDashboardLayout` (debounced, cloud value wins over localStorage). `WidgetManagerDialog` is the
dialog for showing/hiding and grouping widgets.

**Widgets** (`components/Widgets/`) each resolve their own data through the backend proxy and degrade
independently (14 widgets): notes, price calc, market (FX/gold/SET), finance, watchlist, currency
converter, holidays, weather + PM 2.5, oil price, fuel calculator (`fuelcalc`), QR code, Pomodoro,
calendar/planner, Premier League (`epl`).

**Offline.** `lib/offline/localStore.ts` keeps a per-account (`offlineScope()`) copy of the blob-shaped
resources plus a pending-snapshot outbox; widgets write locally first and replay on `online`/mount.
Service-worker `BackgroundSync` is intentionally unused: the CSRF double-submit token and the rotating
auth cookie cannot be replayed from a worker.

**PWA.** `@serwist/next` with explicit runtime caching rules in `utils/swCacheRules.ts`; install
prompt via `usePwaInstall`, badges via `utils/appBadge`, push subscription via `useWebPush`. The
manifest is `app/manifest.ts` and sets `start_url: "/"` with `scope: "/"`: iOS Safari before 17.2
ignores `scope` and derives the app boundary from `start_url`, so a narrower start URL sent other
routes to an in-app Safari view. `app/page.tsx` sends a signed-in cookie to `/dashboard` and
everyone else to `/login`. iOS launch images are declared through `appleWebApp.startupImage` in
`app/layout.tsx`, built from `src/lib/pwa/splash-devices.json` and drawn into `public/splash/` by
`scripts/generate-splash.mjs`.

**Presentation.** Tailwind 4 with three-layer tokens in `app/globals.css` (`--surface`, `--ink`,
`--accent`, `--hairline`), radii 18/11/full, Apple HIG states, `lucide-react` icons only. The master
document is [`design-system/workspace/MASTER.md`](../../design-system/workspace/MASTER.md).

**i18n.** `lib/i18n/messages.ts` holds a `th`/`en` catalogue used by part of the component tree; the
rest hardcodes Thai copy. See `status.md` for the current split.

---

## 3. Backend

```
backend/app/
├── main.py                 app assembly, middleware order, startup/shutdown, scheduler bootstrap
├── api/v1/router.py        mounts every endpoint module under /api/v1
├── api/v1/endpoints/       auth (+ auth_shared/account/session/google/google_helpers, auth_2fa)
│                           users (+ users_sessions/trash)
│                           profile (+ profile_shared/media/widgets/alerts) · audit · oil_prices
│                           market · weather · football · system · planner · notifications
│                           websockets · cameras (+ cameras_shared/shares)
├── core/                   runtime infrastructure only: config · database · security · rate_limit
│                           observability · middleware · cookies · totp
│                           secret_box · url_safety · turnstile · disposable_email · utils
│                           page_settings · brand_logo
├── domain/                 pure business rules, no I/O: branding · company_holidays
│                           quick_links · quick_notes · personal_lists · personal_reminders
├── models/                 SQLAlchemy 2.0 declarative tables (app/models/base.py)
├── schemas/                Pydantic v2 request/response models
├── services/               auth · user · account_emails · audit · session_cleanup · scheduler_state
│                           email · notification_dispatcher · digest · fuel_warning · web_push
│                           weather_cache · weather_provider · market_provider · football_provider
│                           oil_prices_provider · ws_bus · ws_tickets · registration_policy
│                           finance · personal_items · cctv · bandwidth · metrics
│                           holiday_vision · ai_provider (vision only)
└── alembic/versions/       the only schema authority
```

There is no AI chat endpoint. The only model call in the service is the holiday PDF/image import
(`planner` → `services/ai_provider.py`), which reads a scanned page with a deployment-wide key.

| Prefix | Owns |
|---|---|
| `/auth` | login, register, verify-email, refresh, csrf, session, logout, Google OAuth, 2FA, forgot/reset password |
| `/users` | admin user CRUD, trash/restore/purge, pending approvals, live sessions, 2FA reset |
| `/profile` | `/me`, quick notes, finance, watchlist, fuel history, layout, main menu, camera config, external channels, avatar, sessions |
| `/audit` | admin activity log with search/pagination |
| `/market`, `/oil-prices`, `/football`, `/weather` | authenticated-or-anonymous upstream proxies (see §7) |
| `/planner` | per-account holiday calendar (`/planner/holidays`, stored in `users.company_holidays`, PDF/vision import) and personal reminders (`/planner/reminders`, `user_reminders`) |
| `/notifications` | notification log / history |
| `/ws` | `/notifications` WebSocket (admin broadcasts plus targeted per-user `target_user_id` delivery such as camera-share invites) |
| `/cameras` | per-account RTSP/HLS cameras (`user_cameras`): list, probe, create, `POST /{id}/activate`, share offers (`pending` → accept/decline/revoke), daily playback (`GET /{id}/playback`), delete |
| `/system` | admin-only health report, plus `PUT /pages/{page_id}/audience` — who may open a page (writes `users.accessible_pages`; the workspace switch and this list must both allow it) |

Middleware order is reversed by Starlette — the last added is the outermost — so the effective order
is **request-id → CORS → CSP → CSRF → rate limiting → routers**: a CSRF rejection still travels back
out through CSP and CORS (a browser-readable 403) and already carries a correlation id.
`X-Request-ID` is echoed on every response and stamped `rid=…` on every log line
(`core/observability.py`).

---

## 4. Data model and persistence

Two persistence styles coexist:

1. **Relational tables** — `users`, `sessions`, `trusted_devices`, `audit_logs`, `email_tokens`,
   `system_settings`, `notification_logs`, `weather_cache`, `finance_entries`, `finance_settings`,
   `finance_deleted_entries`, `user_quick_notes`, `user_reminders`, `user_watchlist` and
   `user_cameras` (encrypted camera URLs).
2. **Whole-document JSON columns on `users`** — dashboard layout, main menu order, quick links, the
   camera *layout* (which camera, name, colour), accessible pages, notification/channel settings,
   notification read/dismissed state, web-push subscriptions, per-account imported
   `company_holidays`, and `fuel_history` (`FuelCalcWidget`, max 50 entries). Quick notes, planner
   reminders and the watchlist left this set on 2026-11-29.

The JSON columns are replaced wholesale on write and are last-write-wins between devices; every such
write bumps `users.profile_version`, so a client that sent `base_version` gets a `409` (with
`X-Profile-Version`) instead of overwriting rows it never saw. Finance keeps that whole-list `PUT`
contract but its entries, budget and tombstones are real tables since 2026-11-27
([plan](../superpowers/plans/2026-11-27-finance-table-migration.md)): one row per entry with a
`Numeric(14,2)` amount and the stored list order in `position`, read and written by
`app/services/finance_service.py`. Its old `users.finance_*` columns stay for one release as the
rollback target and nothing reads or writes them; `alembic downgrade` rebuilds them from the tables
before dropping the revision.

Quick notes, planner reminders and the watchlist followed the same path on 2026-11-29:
`user_quick_notes` (client id + text + done), `user_reminders` (dated entry with kind/note) and
`user_watchlist` (normalised symbol + optional label), each with `position` and a per-account
unique key, all read and written by `app/services/personal_items_service.py`. Their legacy
`users.*` columns are the rollback target in the same way, and the PDPA export reads the tables.
The module split is layout-only: `auth.py` keeps login/registration and mounts `auth_account.py`,
`auth_session.py` and `auth_google.py`; `profile.py` keeps the core account endpoints and mounts
`profile_widgets.py` and `profile_alerts.py`, with `profile_media.py` and `profile_shared.py`
holding the helpers. Public paths are unchanged.

Every schema change is an Alembic revision; the suite builds its schema from the models, so CI runs
`alembic upgrade head` **and** `alembic check` to catch drift. Startup never creates columns in
production (`AUTO_CREATE_TABLES` is a local convenience only).

`secret_box.py` seals stored secrets with a Fernet key derived from `SECRET_KEY`. Currently used for
per-account RTSP camera credentials (`user_cameras.rtsp_url_encrypted`) and VAPID private keys.

---

## 5. Authentication and sessions

| Concern | Implementation |
|---|---|
| Tokens | PyJWT, HS256. Access 30 min, refresh 7 days, both `HttpOnly` cookies. Cookie `Max-Age` values come from `settings.ACCESS_COOKIE_MAX_AGE` / `REFRESH_COOKIE_MAX_AGE`, and the session row's `expires_at` from `REFRESH_TOKEN_EXPIRE_DAYS` (P7 closed). |
| CSRF | Double-submit: readable `csrf_token` cookie must be echoed in `X-CSRF-TOKEN` for authenticated browser writes. `/login`, `/register`, `/refresh`, `/csrf`, `/forgot-password`, `/reset-password` are exempt so a session can be established or recovered. |
| Fast hydration | `user` cookie is HMAC-signed with `SECRET_KEY`; the frontend Zod-validates its shape and re-verifies against `/auth/session`. |
| 2FA | TOTP (RFC 6238 implemented in `core/totp.py`), QR + manual secret, 10 single-use recovery codes, `totp_required` login step that mints no session before the code checks out, admin `reset-2fa` escape hatch. |
| Step-up | Password change, sign-out-everywhere, data export and forgetting every trusted browser need a code typed within `STEP_UP_TTL_SECONDS` (300). `POST /auth/step-up` verifies TOTP or a recovery code and sets a signed `step_up` cookie bound to the access token's `sid`; `app.api.dependencies.require_step_up` enforces it and passes accounts without 2FA through. |
| Lockout | 5 failed attempts → 30 minutes, keyed `(email, IP)` with the address from `get_real_client_ip(request)`, so the key is the caller's and not the platform proxy's (P1 closed). |
| Sessions | `sessions` rows carry IP, user agent, device label, last activity and expiry. Users manage their own devices; admins see every live session and can force one out (`ADMIN_REVOKE_SESSION`). |
| Recovery | `forgot-password` mails a single-use link (SHA-256 hash stored, 30-minute TTL, 1-minute cooldown, identical answer for unknown addresses); redeeming it clears lockout and revokes every session. |
| Client IP | `core/rate_limit.get_real_client_ip()` is the only resolver: it trusts `X-Forwarded-For` only when the direct peer is a trusted proxy, walks the chain right-to-left, and (when `TRUST_VERCEL_PROXY` is on) reads the address Vercel's edge recorded instead of stopping at the edge itself. Every auth, user, profile, system and planner call site uses it. |

**Authorization** is `role` (`admin`/`user`) plus per-user `accessible_pages`. `NULL` means the default
set (`dashboard`, `profile`), never "everything". The sidebar and profile page hide what a user cannot
reach and page-scoped APIs enforce it server-side.

---

## 6. Notifications and realtime

- **Derived and server alerts.** `NotificationBell` builds alerts from widgets' data (holidays,
  PM 2.5, oil prices, welcome), hydrates durable server notifications from `/api/v1/notifications`
  (camera-share invites, daily/market digests), and syncs read/dismissed ids through
  `GET/PUT /api/v1/profile/notification-state` (U2, closed) plus `/api/v1/notifications/read-all`,
  with localStorage kept as the offline fallback.
- **WebSocket.** `/api/v1/ws/notifications` authenticates during the handshake (cookie, `Bearer`, or
  single-use `POST /ws/ticket`), rejects anonymous clients with `1008`, caps the registry at 200
  connections / 3 per user and closes over-capacity handshakes with `1013`. Admin broadcasts fan out
  to every socket while targeted payloads (`target_user_id`, e.g. camera-share invites) deliver only
  to that user's sockets; `WS_BROADCAST_REDIS_URL` fans broadcasts and single-use `ws_tickets`
  across instances, otherwise both stay process-local.
- **Web Push.** VAPID keys resolve at startup (env → DB → generated), the private key is sealed with
  `secret_box`, and a user keeps up to five device subscriptions. Endpoints are validated before they
  are stored; a missing VAPID key no longer produces a fake subscription.
- **External channels.** Webhook/LINE targets pass `core/url_safety.ensure_public_http_url` (http(s)
  only, DNS resolution, public addresses only) and outbound clients do not follow redirects.
  Dispatching is admin-only.

---

## 7. External data and caching

Provider calls, retry/Retry-After handling and provider-shape conversion live in
`services/weather_provider.py`, `services/market_provider.py`,
`services/football_provider.py` and `services/oil_prices_provider.py`; the endpoint modules keep
the routes, rate limits, response models and the cache flow.

| Data | Primary | Fallback |
|---|---|---|
| Weather forecast | Open-Meteo | MET Norway (`api.met.no`), normalised into the Open-Meteo shape |
| Air quality (PM 2.5) | Open-Meteo | cached value |
| Reverse geocode | BigDataCloud | OpenStreetMap Nominatim, then raw coordinates |
| Oil prices | Bangchak open API | maintained constants |
| FX / gold / SET / quotes | Frankfurter, Thai Gold API, Yahoo Finance | last known value |

Every proxy uses the same degradation ladder: **L1** in-process dict (200 entries, eviction of expired
first) → **L2** `weather_cache` table (30-day prune-on-write, newest row per namespace always kept) →
stale payload flagged `_stale: true`. Upstream `429`/5xx get a bounded retry (0.6 s, 1.8 s); 4xx is
re-raised immediately. The weather, AQI, geocode and oil endpoints are unauthenticated by design (the
login screen renders them) and therefore rate-limited per client address.

---

## 8. AI: holiday vision import only

- **There is no chat endpoint and no per-account key.** `/api/v1/ai/*`, the Copilot drawer, the daily
  quota table (`ai_usage`) and the four `users.ai_*` columns were removed on 2026-12-02; a request to
  `/api/v1/ai/chat` is a plain `404`.
- The one remaining model call is the planner's holiday import: `POST /planner/holidays/import` with a
  scanned PDF or a photo sends each page to a vision-capable model through
  `services/ai_provider.py` (`resolve_ai_provider()` → `GEMINI_API_KEY` / `AI_API_KEY`).
- That key belongs to the deployment and is never exposed to the browser. With no key configured the
  endpoint answers `422` and asks for a text-based PDF instead of pretending the import worked.
- A text-layer PDF never touches the model: it is parsed locally.
- `AI_MAX_OUTPUT_TOKENS` (1800) and a 25 s timeout bound one page; the provider URL is validated by
  `core/url_safety.ensure_public_http_url` so a config value cannot turn this into an SSRF probe.

---

## 9. Background work and lifecycle

- **Scheduler.** A single in-process loop claims each time window with a conditional `UPDATE` on
  `system_settings` (`services/scheduler_state.claim_slot`), so the claim survives a restart and does
  not duplicate. Windows include daily briefing, fuel warning (17:00–17:59 Asia/Bangkok) and session
  cleanup (`SESSION_CLEANUP_INTERVAL_HOURS`, `0` disables it for an external cron).
- **Opportunistic cleanups.** Expired trash users purge when an admin loads the user list; expired
  weather rows prune on write; expired finance tombstones clear on load.
- **Startup.** Refuses to boot on a weak `SECRET_KEY` in production, on an unverified remote PostgreSQL connection (or an explicit `sslmode=disable`) unless `ALLOW_INSECURE_DB_TLS=true` is set for a throwaway environment, and on a mail backend that cannot deliver when `REQUIRE_EMAIL_VERIFICATION` is on. Alembic uses the same CA policy (`verify-ca` + `sslrootcert`). It also masks key-like values in `SystemSetting.__repr__`, resolves VAPID keys, and logs a `[SCALING]` notice for every process-local mechanism that a multi-instance deploy would silently break.

---

## 10. Operations

| Surface | Behaviour |
|---|---|
| `GET /health` | Liveness plus a real `SELECT 1` behind a 5 s timeout; always `200`, reports `healthy`/`degraded` and DB latency |
| `GET /health/ready` | `200` only when the database answers, `503` otherwise — point the platform health check here |
| `GET /api/v1/system/health` | Admin-only CPU/memory/disk/DB report |
| Security headers | Per-path CSP (`default-src 'none'` except `/docs`, `/redoc`, `/openapi.json`), HSTS, `nosniff`, `DENY`; the frontend CSP lives in `frontend/next.config.js` |
| Errors | 5xx never echo exception text; the traceback goes to the log via `logger.exception` and the client gets a generic Thai message |
| Sentry | Opt-in via `SENTRY_DSN`; source maps upload only when `SENTRY_AUTH_TOKEN`/`ORG`/`PROJECT` are all set |
| CI (`.github/workflows/ci.yml`) | backend: flake8, mypy, `alembic upgrade head` + `check` on throwaway SQLite, pytest with an 80% coverage gate, blocking `pip-audit` (+ weekly cron). frontend: ESLint, `tsc --noEmit`, Vitest, `next build`, bundle budget, i18n ratchet, Playwright smoke, axe on the auth pages, axe on signed-in pages, live register→login E2E. `db-backup.yml` runs the scheduled dump separately |

---

## 11. Where to change what

| Task | Start here |
|---|---|
| New dashboard widget | `frontend/src/components/Widgets/` + the registry in `dashboard/page.tsx`, layout ids in `useDashboardLayout` |
| New API route | `backend/app/api/v1/endpoints/` + mount in `api/v1/router.py`; schema in `schemas/`, logic in `services/` |
| Schema change | model in `models/` → `alembic revision --autogenerate` → `alembic check` |
| New stored blob | column on `users` + `UserService.update_*` writer + the widget's cache-first read |
| Design token / radius | `frontend/src/app/globals.css` + `design-system/workspace/MASTER.md` |
| Auth / session behaviour | `backend/app/api/v1/endpoints/auth.py` + `services/auth_service.py`, then `AuthProvider`/`fetchWithAuth` |

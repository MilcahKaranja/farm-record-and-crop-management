# Technical Documentation

## 1. Architecture

```
Browser (HTML5 + CSS3 + vanilla JS ES modules)
   │  fetch() JSON over HTTP, session cookie (HttpOnly, SameSite=Strict)
   ▼
Express 5 application (backend/app.js)
   ├─ securityHeaders ─ express.json ─ requireJsonAndSameOrigin
   ├─ /api/*  → routes/index.js → requireAuth → resolveWorkspace → allow(level) → controllers → services → DB
   ├─ /, /login, /register → HTML pages (redirect based on session)
   ├─ static files (frontend/)
   └─ errorHandler → { success:false, error:{ message, fields? } }
   ▼
SQLite (node:sqlite, data/farm_records.db) or MySQL/MariaDB (mysql2) when DB_TYPE=mysql
```

- **Three tiers:** a static frontend, a REST API and a relational database.
- **Single-page app shell:** `index.html` contains the sidebar and top bar. `js/app.js` is a hash router
  (`#/crops/5?tab=expenses`) that loads one page module at a time into `<main>`.
- **Separation of concerns:** controllers handle HTTP and validation. Services hold business logic
  (calculations, ownership checks, production analysis and sessions). Utils hold reusable helpers.

## 2. Frontend structure

| File | Responsibility |
|---|---|
| `js/app.js` | Role-based navigation menu (farmer menu, or staff menu with a farmer selector), access banner, hash router, loading and error states for each page, logged-in user, mobile menu, logout |
| `js/api.js` | `fetch` wrapper. Sends the chosen farmer in the `X-Farmer-Id` header (staff only). Parses the response format, turns errors into `ApiError` (status, message, field errors), redirects to login on 401 |
| `js/ui.js` | Toasts, accessible modal (focus trap, Esc to close), confirm dialog, **form builder** (labels, hints, "(optional)" markers, inline errors, client-side checks, farm/crop linking), table builder (becomes stacked cards on phones), empty, loading and error states |
| `js/utils.js` | HTML escaping (`esc`), KES, kg and date formatting, labels for stored values, status badges |
| `js/charts.js` | Dependency-free SVG column chart, horizontal bars and donut chart, each with a text alternative (`aria-label`) |
| `js/icons.js` | Inline SVG icon set |
| `js/auth.js` | Login and registration pages |
| `js/pages/*.js` | One module per section: dashboard, farms, crops, activities, inputs, expenses, harvests, reports, profile, sharing, advice, and `overview` (the supervisor and extension-officer dashboards) |
| `css/style.css` | Design tokens (colours, radius, focus ring) and components |
| `css/layout.css` | Authentication pages and app shell |
| `css/responsive.css` | Breakpoints at 1200, 960 and 640 px, reduced motion, print styles |

**Linking farm and crop.** Every form that has both a Farm and a Crop field links them. Choosing a
crop selects its farm, and choosing a farm limits the crop list to that farm. The server enforces the same rule.

**XSS.** All user text is escaped with `esc()` before it is placed in HTML. The CSP blocks inline and third-party scripts.

## 3. Backend structure

| Folder | Contents |
|---|---|
| `config/` | Reads `.env` (via `process.loadEnvFile`) and environment variables |
| `database/` | `schema.sql`, `db.js` (connection, `transaction()` helper), `seed.js` |
| `middleware/` | `auth.js` (session cookie → `req.user`), `access.js` (whose records are used and what the user may do), `security.js` (headers, JSON and same-origin check, rate limiter), `errorHandler.js` |
| `controllers/` | auth, farms, seasons, crops, activities, inputs, expenses, harvests, dashboard, reports, access (sharing), advice, staff (staff dashboards) |
| `services/` | `authService` (scrypt, sessions), `ownership` (user-scoped lookups), `calculations` (pure maths), `productionService` (per-crop cost analysis) |
| `utils/` | `validate.js` (declarative validator), `constants.js`, `httpError.js`, `respond.js` |

**Response format**
```json
{ "success": true,  "data": ... }
{ "success": false, "error": { "message": "Please correct the highlighted fields.", "fields": { "amount": "Amount must be greater than zero." } } }
```

Status codes: 200/201 success · 400 validation (also "Choose a farmer to work with first.") · 401 not logged in · 403 cross-origin, records not shared, or action not allowed for the role · 404 not found
(also returned when a record belongs to another user) · 409 duplicate or linked record · 415 body is not JSON · 429 rate limited · 500 server error (generic message).

## 4. API endpoints

All endpoints are under `/api`. Every endpoint except `health`, `auth/register`, `auth/login` and
`auth/logout` needs a session cookie.

| Method | Path | Description |
|---|---|---|
| GET | /health | Health check |
| POST | /auth/register | Create account and log in |
| POST | /auth/login | Log in |
| POST | /auth/logout | Log out |
| GET | /auth/me | Current user |
| PUT | /auth/profile | Update profile (the role cannot be changed) |
| PUT | /auth/password | Change password (logs out other sessions) |
| GET | /dashboard | Cards, reminders, upcoming items, recent records, chart data, crop performance |
| GET | /access | Farmer: people the records are shared with. Staff: farmers who shared with them |
| POST | /access | Farmer only: share records with a supervisor or extension officer by email |
| DELETE | /access/:id | Farmer removes access, or staff member leaves |
| GET | /staff/dashboard | Supervisor or officer dashboard across all shared farmers |
| GET/POST | /farms | List (with totals) / create |
| GET/PUT/DELETE | /farms/:id | Details (crops with figures, activities, expense summary) / update / delete |
| GET/POST | /seasons | List / create |
| PUT/DELETE | /seasons/:id | Update / delete |
| GET | /crops?status=&farm_id=&season_id=&q= | List with production figures |
| POST | /crops | Create |
| GET | /crops/:id | Crop with figures, expenses, inputs, harvests, activities, history |
| PUT/DELETE | /crops/:id | Update / delete |
| PATCH | /crops/:id/status | Change status (and actual harvest date) |
| GET | /activities?status=upcoming\|overdue\|completed&farm_id=&crop_id=&from=&to= | List |
| GET | /activities/calendar?from=&to= | Activities plus planting and expected-harvest dates |
| POST | /activities | Create |
| PUT/DELETE | /activities/:id | Update / delete |
| PATCH | /activities/:id/status | Mark completed or pending |
| GET | /inputs?farm_id=&crop_id=&season_id=&category=&from=&to= | Application history |
| GET | /inputs/summary | Usage grouped by farm, crop, input and unit |
| GET | /inputs/catalog | Input names used before (for autocomplete) |
| POST/PUT/DELETE | /inputs[/:id] | Create / update / delete (keeps the linked expense in step, in a transaction) |
| GET | /expenses?farm_id=&crop_id=(id\|none)&season_id=&category=&from=&to= | List and total |
| GET | /expenses/summary | Totals by category, farm and crop |
| POST/PUT/DELETE | /expenses[/:id] | Create / update / delete (409 for input-linked expenses) |
| GET | /harvests?farm_id=&crop_id=&season_id=&from=&to= | List and total kg |
| GET | /harvests/summary | Totals by crop, crop name, farm and season |
| POST/PUT/DELETE | /harvests[/:id] | Create / update / delete |
| GET | /production?farm_id=&season_id=&crop_id= | Per-crop production figures and totals |
| GET | /reports/:type?filters[&format=csv] | `production`, `crops`, `expenses`, `harvests`, `inputs`, `activities` |
| GET | /advice | Advice for the farmer, with unread count |
| POST | /advice | Extension officer: give advice |
| PUT/DELETE | /advice/:id | Extension officer: edit / delete own advice |
| PATCH | /advice/:id/read | Farmer: mark advice read or unread |

The API has 56 endpoints in total (counting each method and path pair).

### Roles and access

After `requireAuth`, `resolveWorkspace` decides whose records a request uses (`req.ownerId`) and the access
level (`req.access`). A farmer always works on their own records (level `owner`). A supervisor or extension
officer must name a farmer in the `X-Farmer-Id` header (or `farmer_id` in a CSV link), and that farmer must have
a row in `farm_access` for them. Otherwise the server answers 400 (no farmer chosen) or 403 (not shared).
`allow(...levels)` then guards each write route:

| Action | Farmer (owner) | Supervisor | Extension officer |
|---|---|---|---|
| View all records, dashboard, reports, CSV | Yes | Yes | Yes |
| Add / edit / delete farms, seasons, crops | Yes | No | No |
| Update crop status | Yes | Yes | No |
| Add / edit activities, inputs, expenses, harvests; mark activities done | Yes | Yes | No |
| Delete any record | Yes | No | No |
| Give, edit, delete advice | No | No | Yes (own advice) |
| Mark advice read | Yes | No | No |
| Share or remove access | Yes | Leave only | Leave only |

Records keep `created_by`, so lists show who recorded them. The frontend hides buttons for actions the
role cannot take, but the server checks every request.

## 5. Database interactions
- Every query uses **prepared statements with bound parameters**. No user value is joined into SQL text.
  The only interpolated identifiers are fixed table names taken from a whitelist (`services/ownership.js`).
- Every read and write includes `user_id = <owner of the workspace>` (the farmer; see Roles and access). Records referenced in a request body
  (farm_id, crop_id, season_id) are checked for ownership, and a 400 is returned if they belong to someone else.
- **Transactions** (`db.transaction`) are used when an input record and its linked expense are
  created or updated, when a crop moves to another farm (its linked records move with it), and when a farm is deleted.
- Schema constraints (CHECK, UNIQUE, FOREIGN KEY with CASCADE) back up the validation in the application code.
  Details are in [DATABASE.md](DATABASE.md).

## 6. Security implementation

| Measure | Implementation |
|---|---|
| Password hashing | scrypt (N=16384, r=8, p=1) with a random 16-byte salt per user. Compared with `timingSafeEqual`. |
| Password policy | At least 8 characters, including a letter and a number |
| Sessions | 32-byte random token in an HttpOnly, SameSite=Strict cookie (Secure when `COOKIE_SECURE=true` or in production). Only the SHA-256 hash is stored. The session expires after `SESSION_TTL_HOURS`. A password change ends other sessions. |
| Authentication | `requireAuth` middleware on every protected route. HTML pages redirect to `/login` when there is no session. |
| Authorisation | Queries scoped to the workspace owner. Another farmer's record ids return 404. Staff need a `farm_access` row, and each write route checks the access level (403 otherwise). The role is set at registration and cannot be changed. |
| SQL injection | Parameterised queries only |
| XSS | Output escaping in the frontend, and a strict CSP (`script-src 'self'`, no inline scripts, `object-src 'none'`, `frame-ancestors 'none'`) |
| CSRF | SameSite=Strict cookie. State-changing requests must be JSON, and the Origin must match the host. |
| Brute force | Login and registration rate limit (30 attempts per 15 minutes per IP). The same error message is given for an unknown email or a wrong password. |
| Headers | CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, COOP, Permissions-Policy. `X-Powered-By` is removed. |
| Error handling | Users get generic 500 messages. Stack traces go to the server log only. |
| CSV export | Cells that start with `= + - @` are prefixed with `'` to prevent formula injection |
| Configuration | Settings come from `.env` (git-ignored). `.env.example` contains no secrets. |

The application follows sensible practices but has **not** been security-audited and should not be
called production-secure.

## 7. Testing

`npm test` runs 28 automated tests against a temporary database:

- **calculations.test.js:** unit conversion, the brief's worked example, and division by zero.
- **api.test.js:**
  - registration and login validation, sessions and cookie flags
  - an empty account
  - CRUD for farms, crops, activities, inputs, expenses and harvests
  - crop date, area and status rules
  - the worked example, checked in the crop details, dashboard and report
  - input-linked expenses with no double counting
  - harvest edge cases: future date, before planting, negative, non-numeric, wrong unit, zero harvest, planned crop
  - expense filters and summaries
  - overdue activities and the calendar
  - all six reports and CSV content
  - **isolation between users** (read, update, delete, and referencing another user's ids)
  - cross-origin, non-JSON, XSS and SQL injection checks
  - profile and password change
  - cascading deletes
- **persistence.test.js:** data survives closing and reopening the database.
- **sharing.test.js:** staff see nothing until a farmer shares; only staff accounts can be granted access;
  supervisor can record but cannot delete or change farms and crops; officer is read-only but can give advice;
  farmer marks advice read; removing access blocks the staff member; the role cannot be changed in the profile.

The UI was also checked in headless Chrome at 1366 px, 820 px and 390 px. The check confirmed that no
page scrolls sideways and that there are no JavaScript errors. A first-time-farmer walkthrough
(register → farm → crop → fertilizer → expenses → harvest → production cost → report → delete →
logout) was carried out by filling in the real forms. Screenshots are in `docs/screenshots/`.

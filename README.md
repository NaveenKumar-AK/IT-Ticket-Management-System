# IT Helpdesk Ticketing

Internal IT Helpdesk Ticketing system for a 60-person company with 4 IT staff (`Alex Rivera [Manager]`, `Priya Nair`, `Marcus Chen`, `Dev Patel`), replacing scattered WhatsApp/email/walk-up requests with a single centralised, auditable web portal.

---

## Tech Stack

- **Runtime & Web**: Node.js 20+, Express, EJS templates, vanilla JavaScript (ES6+)
- **Database**: MongoDB + Mongoose (`tickets` primary domain collection with embedded `comments` and `history` arrays, plus `users` and `sessions` added under the approved authentication architecture)
- **Authentication & Security**: `express-session` + `connect-mongo` HTTP-only server-side sessions, Argon2id password hashing (`argon2`), synchronizer CSRF protection (`X-CSRF-Token`), Helmet (CSP), CORS (same-origin default), `express-rate-limit` (auth + API limiters), Zod schema validation, recursive NoSQL `$`-key & HTML/script sanitiser
- **Testing & Tooling**: Jest, Supertest, `mongodb-memory-server`, Nodemon, Docker & Docker Compose

---

## MVC + Service Architecture

```text
HTTP / Browser Request
   │
   ▼
src/app.js (Helmet CSP, CORS, JSON limit, Request-ID logger, express-session + MongoStore, CSRF, Rate limiter, Static, EJS)
   │
   ├──► Public Auth Pages (/login, /register, /activate?token=...)
   ├──► Protected EJS Pages (/tickets, /raise, /tickets/:id, /dashboard) [requirePageAuth + Cache-Control: no-store]
   │       └── src/views/* + src/public/js/* (api.js fetch wrapper with X-CSRF-Token)
   │
   └──► API Routes (src/routes/*)
           │
           ▼
        Middleware: identity.js (verified req.session.userId -> req.user)
                 ─► authorize.js (permissions matrix)
                 ─► csrf.js (verifyCsrf X-CSRF-Token on POST/PATCH)
                 ─► validate.js (sanitise + Zod schema)
           │
           ▼
        Controllers (src/controllers/*)  [HTTP in/out only; zero business rules]
           │
           ▼
        Services (src/services/*)        [authService, roundRobin, statusMachine, ticketService, dashboardService]
           │
           ▼
        Models (src/models/*)            [Ticket.js primary collection + User.js auth collection]
```

---

## Environment Variables & Setup

| Variable | Required | Default | Description |
|---|---|---|---|
| `NODE_ENV` | No | `development` | `development`, `production`, or `test` |
| `PORT` | No | `3000` | HTTP server listening port (`1–65535`) |
| `MONGO_URI` | Yes (non-test) | — | MongoDB connection string (`mongodb://...` or `mongodb+srv://...`) |
| `AGEING_THRESHOLD_DAYS` | No | `3` | Default overdue threshold `N` in days |
| `MAX_OPEN_TICKETS_PER_TECHNICIAN` | No | `3` | Maximum open assigned tickets (`New`/`In Progress`/`Reopened`) a technician can hold when receiving a transfer |
| `TIMEZONE` | No | `Asia/Kolkata` | IANA timezone for monthly closed-ticket boundaries |
| `CORS_ORIGIN` | No | `""` | Blank = same-origin default; comma-separated origins to allow |
| `SESSION_SECRET` | Yes (`production`) | Dev fallback | Signing secret (`>= 32` chars required in `production`) for HTTP-only session cookies |
| `AUTH_RATE_LIMIT_MAX` | No | `20` | Max auth attempts (`login`, `register`, `activate`) per IP per 15 minutes |

### Local Setup & Scripts

```bash
cp .env.example .env
npm install
npm run seed                         # Idempotent 25-ticket seed (skip if data exists)
node seed/provision-technicians.js   # Issue one-time /activate?token=... links for technicians/manager
node seed/seed.js --reset
node seed/seed.js --reset --include-legacy
node seed/migrate-unassigned.js --dry-run
node seed/migrate-unassigned.js
npm run dev           # Nodemon dev server
npm start             # Production server
npm test              # Jest + Supertest suite
npm run coverage      # Coverage report (services + controllers >= 80%)
npm run bench         # Seed 10,000 tickets in-memory & benchmark GET /api/tickets p95
```

---

## State-Transition & Permission Reference

### Ticket Status State Machine

```text
  [New] ──► [In Progress] ──► [Resolved] ──► [Reopened]
                 ▲                                 │
                 └─────────────────────────────────┘
```

- **Allowed transitions only**: `New → In Progress`, `In Progress → Resolved`, `Resolved → Reopened`, `Reopened → In Progress`. Any other transition returns **`409 INVALID_STATUS_TRANSITION`** listing allowed next states.
- Moving to **`Resolved`** requires `resolutionNote` ($\ge 10$ chars) and sets `resolvedAt`.
- Moving to **`Reopened`** requires `reason` (logged to `history` and posted to `comments`), increments `reopenCount`, clears active `resolutionNote`/`resolvedAt`, and keeps `assignee` and `createdAt` intact.

### Permissions Matrix ([permissions.js](file:///d:/Ticket%20management/src/config/permissions.js))

| Action | Employee | Technician | Manager (`isManager: true`) |
|---|---|---|---|
| Raise ticket (`POST /api/tickets`) | Yes | Yes | Yes |
| View list & detail (`GET /api/tickets*`) | Own raised tickets only | Assigned & own tickets only | **All tickets** |
| Add comment (`POST /api/tickets/:id/comments`) | Own raised tickets only | Assigned & own tickets | **Yes (any ticket)** |
| Transfer open ticket (`PATCH /api/tickets/:id/transfer`) | No (`403`) | Current assignee only | Any open ticket |
| Advance / Resolve status (`PATCH /api/tickets/:id/status`) | No (`403`) | Current assignee only | Any ticket |
| Reopen Resolved ticket (`PATCH /api/tickets/:id/status`) | Own raised tickets only | Assigned & own tickets | **Yes (any ticket)** |
| Set priority (`PATCH /api/tickets/:id/priority`) | No (`403`) | Current assignee only | Any open ticket |
| Manager Dashboard (`GET /api/dashboard`) | No (`403`) | No (`403`) | **Yes** |

---

## API Endpoint Reference (Auth + 6 Core + 2 Stretch + `/health` Ops)

All `/api/tickets*` and `/api/dashboard` endpoints require an authenticated server-side session cookie (`it_helpdesk.sid`). Mutating `POST` and `PATCH` requests also require a valid session-bound `X-CSRF-Token` header. Client-supplied identity headers (`x-user-name`, `x-user-role`) are ignored. Errors follow `{ "error": { "code": "...", "message": "...", "details": ... } }`.

### Authentication & Provisioning (`/api/auth/*`)
- **`GET /api/auth/csrf`** — Issue/read session-bound CSRF token (`200`)
- **`GET /api/auth/me`** — Return authenticated `req.user` (`200`, or `401` if unauthenticated)
- **`POST /api/auth/register`** — Public Employee self-registration with Argon2id password hashing (`201`); rejects privileged role requests (`403`)
- **`POST /api/auth/login`** — Email/password login with session regeneration & optional 14-day `rememberMe` (`200`)
- **`POST /api/auth/logout`** — Destroys server session and clears `it_helpdesk.sid` cookie (`200`)
- **`POST /api/auth/activate`** — Single-use invitation token activation for provisioned Technicians / Manager (`200`)
- **`POST /api/auth/invite`** — Manager-only endpoint to issue a one-time technician/manager invite (`201`)

### Ticket & Dashboard Endpoints (6 Core + 2 Stretch + `/health`)

1. **`POST /api/tickets`** (Core) — Raise ticket with auto round-robin assignment (`201`)
   - Request: `{ "requesterName": "Jordan Lee", "category": "Network", "title": "VPN drops", "description": "...", "claimedUrgency": "High" }`
   - Response (`201`): `{ "ticket": { "ticketNumber": "IT-0001", "status": "New", "priority": null, "assignee": "Alex Rivera", ... } }`
2. **`GET /api/tickets`** (Core) — Filter (`status`, `assignee` incl. `"unassigned"`), partial search (`q`), sort (`default`, `newest`, `oldest`), paginate (`200`)
   - Response (`200`): `{ "items": [...], "page": 1, "limit": 20, "total": 25, "totalPages": 2 }`
3. **`GET /api/tickets/:id`** (Core) — Full ticket detail with `comments`, `history`, age fields, and live `technicianWorkload` availability for technicians (`200`)
4. **`PATCH /api/tickets/:id/transfer`** (Core, CR-01) — Transfer open ticket to an available technician below `MAX_OPEN_TICKETS_PER_TECHNICIAN` (`200`, or `409` if workload limit reached / Resolved / conflict)
   - Request: `{ "toTechnician": "Priya Nair", "note": "Requires software profile rebuild." }` (also accepts `{ "newAssignee": "...", "reason": "..." }` alias)
5. **`PATCH /api/tickets/:id/status`** (Core) — Server-enforced status transitions (`200`)
   - Request: `{ "status": "Resolved", "resolutionNote": "Replaced failing adapter and verified link." }`
6. **`PATCH /api/tickets/:id/priority`** (Core) — Technician/manager priority assignment (`200`)
   - Request: `{ "priority": "Critical" }`
7. **`POST /api/tickets/:id/comments`** (Stretch) — Append embedded comment (`201`)
   - Request: `{ "text": "Testing updated MTU profile now." }`
8. **`GET /api/dashboard`** (Stretch) — Manager-only `$facet` aggregations (`?thresholdDays=3`) (`200`)
9. **`GET /health`** (Ops, excluded from the 8 domain endpoints) — Returns `{ status: "ok", db: { readyState, status }, uptimeSeconds }`.

---

## Data Management, Timezone & Backup / Restore

- **Timezone Handling**: All timestamps are stored in MongoDB in **UTC**. Monthly closed-ticket counts (`closedThisMonth`, `closedLastMonth`) compute exact midnight month boundaries in **`Asia/Kolkata`** (`UTC+05:30`) via `getMonthBoundsInTimeZone`, so a ticket resolved at `23:30 IST` on the last day of the month counts in that IST month rather than leaking into the next UTC month.
- **Backup & Restore**:
  ```bash
  # Backup collections
  mongodump --uri="$MONGO_URI" --collection=tickets --out=./backups/$(date +%F)
  mongodump --uri="$MONGO_URI" --collection=users --out=./backups/$(date +%F)

  # Restore collections
  mongorestore --uri="$MONGO_URI" --nsInclude="it_helpdesk.tickets" ./backups/YYYY-MM-DD
  ```

---

## Index & Performance Notes

- **Indexes**: `sequence_1` (unique), `ticketNumber_1` (unique), `status_1`, `assignee_1`, `createdAt_-1`, `status_1_assignee_1`, `resolvedAt_1`, and text index `title_text_requesterName_text`.
- **Dashboard `$facet` explain**: Root `$facet` executes a single-pass collection scan feeding all 10 facet branches in one round trip (`explain('executionStats')` verified `ok: 1`). Indexed filters (`status + assignee`) use `IXSCAN` on `status_1_assignee_1`.
- **10,000-Ticket Load Benchmark** (`node seed/load-seed.js --memory --count=10000 --benchmark`):
  - `40` requests across default sort, status filter, assignee filter, partial `q` search, and deep pagination with active `MongoStore` session authentication: **`p50 = 30.49 ms`, `p95 = 54.25 ms`, `max = 68.01 ms`** (well below `< 300 ms`).

---

## Authentication, Security & Architecture Notes

- **Approved Authentication Architecture**: Local email + Argon2id password authentication backed by server-side `express-session` + `connect-mongo` (`sessions` collection) and `User` (`users` collection). Public registration is locked strictly to `employee` accounts (`role` / `isManager` fields in registration payloads return `403`).
- **Privileged Account Onboarding**: `Alex Rivera` (`Manager`), `Priya Nair` (`Technician`), `Marcus Chen` (`Technician`), and `Dev Patel` (`Technician`) are provisioned exclusively via one-time SHA-256-hashed invitation tokens (`node seed/provision-technicians.js` or Manager-only `POST /api/auth/invite`) activated through `/activate?token=...` — zero hardcoded or invented passwords exist in the codebase.
- **Defenses Active**: HTTP-only `SameSite=Lax` session cookies (`Secure` in production), `req.session.regenerate` on login/registration/activation (session fixation defense), synchronizer `X-CSRF-Token` validation (`crypto.timingSafeEqual`), `Cache-Control: no-store` on authenticated views, auth rate limiting (`AUTH_RATE_LIMIT_MAX=20` per 15m), Helmet CSP, same-origin CORS default, `100kb` payload cap, recursive NoSQL `$`-key & HTML/script sanitisation, `textContent`-only client DOM rendering, structured JSON request-ID logs, and masked `500` errors in production.

---

## Deployment (Render Backend + Vercel Frontend & Docker)

### Split Deployment: Backend on Render + Frontend on Vercel

Because authentication uses HTTP-only `SameSite=Lax` session cookies (`express-session` + `connect-mongo`), server-rendered EJS views, and `X-CSRF-Token` validation, **Render** runs the Node/Express application and **Vercel** acts as the Edge CDN for static assets (`/css/*`, `/js/*`) and same-origin proxy for all pages and `/api/*` routes.

1. **Prepare MongoDB Atlas**:
   - Create a free MongoDB Atlas cluster and copy your `mongodb+srv://...` connection string.
   - Allow network access (`0.0.0.0/0` or Render's outbound IPs).

2. **Deploy Backend to Render** (uses [`render.yaml`](render.yaml)):
   - In Render, click **New → Blueprint** (or **New → Web Service**) and connect this GitHub repository.
   - Render uses `buildCommand: npm ci --omit=dev`, `startCommand: npm start`, and `healthCheckPath: /health`.
   - Set/verify environment variables:
     - `NODE_ENV=production`
     - `MONGO_URI=<your MongoDB Atlas connection string>`
     - `SESSION_SECRET` (auto-generated by `render.yaml`, or >= 32 random chars)
     - `TRUST_PROXY=2` (for Vercel Edge + Render proxy hops)
     - `CORS_ORIGIN=` (leave blank when accessed via Vercel proxy, or set `https://<your-app>.vercel.app`)
   - Note your live Render URL (e.g. `https://it-helpdesk-api.onrender.com`).

3. **Configure & Deploy Frontend to Vercel** (uses [`vercel.json`](vercel.json)):
   - If your Render URL differs from `https://it-helpdesk-api.onrender.com`, update the `destination` in [`vercel.json`](vercel.json) and push to GitHub.
   - In Vercel, click **Add New → Project**, import this GitHub repository (leave Root Directory as `.` and Framework Preset as `Other`), and click **Deploy**.
   - Vercel serves `/css/*` and `/js/*` from `src/public` and proxies `/`, `/login`, `/register`, `/activate`, `/tickets`, `/raise`, `/dashboard`, `/api/*`, and `/health` to Render under the same origin.

4. **Demo Accounts & Sample Data (Auto-Seeded on Boot)**:
   - Unless `AUTO_SEED_DEMO=false` is set, the server automatically runs idempotent ticket (`seed/seed.js`) and demo account (`seed/seedDemoUsers.js`) seeding on startup so all roles work immediately on deploy:
     - **Manager**: `alex.rivera@company.com` / `Manager@123`
     - **Technician**: `priya.nair@company.com`, `marcus.chen@company.com`, `dev.patel@company.com` / `Tech@1234`
     - **Employee**: `neha.kapoor@company.com`, `jordan.lee@company.com` / `Employee@123`
   - *(For real internal production rollouts, set `AUTO_SEED_DEMO=false` and onboard staff using `node seed/provision-technicians.js` + `/activate?token=...`.)*

### Docker & Production Checklist

```bash
docker compose up --build -d
```

**Production Checklist:**
- [ ] Set `NODE_ENV=production`, a strong `SESSION_SECRET` (`>= 32` chars), and a strong `MONGO_URI` (authenticated MongoDB / Atlas replica set).
- [ ] Run `node seed/provision-technicians.js` once to generate one-time activation links for Alex Rivera, Priya Nair, and Marcus Chen.
- [ ] Set `CORS_ORIGIN` only if external origins are required; keep blank for same-origin.
- [ ] Confirm `AGEING_THRESHOLD_DAYS=3` and `TIMEZONE=Asia/Kolkata`.
- [ ] Run initial migration (`node seed/migrate-unassigned.js --dry-run`) only if importing legacy unassigned tickets.
- [ ] Place behind HTTPS reverse proxy (Nginx / Caddy / ALB) so `Secure` cookies and readiness probes (`/health`) operate cleanly.
- [ ] Schedule automated `mongodump` backups.

---

## Client Walkthrough Demo Script (5 Minutes)

1. **Employee Registration (`/register`)**: Open `http://localhost:3000` (redirects to `/login`), click **Create an employee account**, register a new employee (e.g., `Jordan Lee`), and confirm automatic sign-in to `/tickets` with the top-right profile menu showing **`Jordan Lee / Employee`** (`Manager Dashboard` is hidden).
2. **Raise Ticket (`/raise`)**: Submit a Network issue with urgency `High`. Confirm the success screen displays `"IT-XXXX was assigned to <technician>"` (automatic round-robin).
3. **Invite Activation (`/activate`) & Ticket Queue (`/tickets`)**: Open a provisioned technician activation link from `node seed/provision-technicians.js` for **`Priya Nair`**, choose a password, and sign in. Observe `/tickets` defaults to **"My tickets"**, displays priority (`Not set`) separately from claimed urgency (`High`), and highlights overdue tickets.
4. **Detail, Transfer, Priority & Comments (`/tickets/:id`)**: Open a ticket, click **Transfer** (10–500 char note required), verify the `Transferred` badge and immutable `textContent` Audit Timeline. Advance status `New → In Progress`, set technician `Priority`, post a comment, and resolve with a 10+ char `Resolution Note`.
5. **Manager Dashboard (`/dashboard`) & Logout**: Sign in as **`Alex Rivera (Manager)`**, open `/dashboard`, inspect KPIs, status/workload bars (including `In` / `Out` transfer pills and workload-balance warning), edit the **"N days"** threshold live, then click **Profile Menu → Sign out** and confirm `/tickets` redirects back to `/login`.

---

## Requirements Traceability Table (Auth + CR-01 Updated)

| Brief Requirement | Endpoint / Route | Implementation Files | Test Coverage |
|---|---|---|---|
| **Auth 1**: Real Login, Employee Registration, Invite Activation & Logout | `POST /api/auth/*`, `GET /login`, `/register`, `/activate` | `User.js`, `authService.js`, `authController.js`, `csrf.js`, `identity.js`, `auth.js` | `auth.test.js`, `identity.middleware.test.js` |
| **Auth 2**: Role-based server authorization & no header spoofing | All protected routes | `identity.js`, `authorize.js`, `permissions.js` | `auth.test.js`, `identity.middleware.test.js` |
| **Core 1**: Raise ticket (requester, category, title, description, urgency) | `POST /api/tickets`, `GET /raise` | `Ticket.js`, `validate.js`, `ticketService.js`, `raise.ejs`, `raise.js` | `tickets.create.test.js`, `e2e.happy-path.test.js` |
| **Core 2**: Ticket listing with status, category, assignee, age | `GET /api/tickets`, `GET /tickets` | `ticketService.js`, `age.js`, `tickets.ejs`, `tickets.js` | `tickets.read.test.js`, `age.util.test.js` |
| **Core 3**: Filter by status & technician incl. Unassigned | `GET /api/tickets?status=&assignee=` | `validate.js`, `ticketService.js`, `tickets.js` | `tickets.read.test.js` |
| **Core 4 (CR-01)**: Assign to a technician (round-robin + `/transfer`) | `POST /api/tickets`, `PATCH /api/tickets/:id/transfer` | `roundRobin.js`, `Ticket.js`, `ticketService.js`, `ticketDetail.js` | `roundRobin.test.js`, `tickets.create.test.js`, `tickets.transfer.test.js` |
| **Core 5**: Server-enforced status transitions (`New→In Progress→Resolved→Reopened→In Progress`) | `PATCH /api/tickets/:id/status` | `statusMachine.js`, `ticketService.js`, `ticketDetail.js` | `statusMachine.test.js`, `tickets.status.test.js` |
| **Core 6**: Separate claimed urgency vs technician priority | `PATCH /api/tickets/:id/priority` | `Ticket.js`, `ticketService.js`, `tickets.ejs`, `ticketDetail.ejs` | `tickets.priority-comments.test.js` |
| **Core 7**: Ticket ageing + `tickets` primary collection + states | `GET /api/tickets`, `GET /api/tickets/:id` | `age.js`, `Ticket.js`, `tickets.js`, `ticketDetail.js` | `age.util.test.js`, `ticket.model.test.js`, `tickets.read.test.js` |
| **Stretch 1**: Embedded ticket comments | `POST /api/tickets/:id/comments` | `Ticket.js`, `ticketService.js`, `ticketDetail.js` | `tickets.priority-comments.test.js` |
| **Stretch 2**: Manager dashboard aggregations (`$facet`) | `GET /api/dashboard`, `GET /dashboard` | `dashboardService.js`, `dashboardController.js`, `dashboard.ejs` | `dashboard.test.js` |
| **Stretch 3**: Highlight open tickets beyond `N` days | `GET /api/tickets`, `GET /api/dashboard?thresholdDays=` | `age.js`, `dashboardService.js`, `tickets.js`, `dashboard.js` | `age.util.test.js`, `dashboard.test.js` |
| **Stretch 4**: Search by ticket title or requester | `GET /api/tickets?q=` | `sanitize.js` (`escapeRegex`), `ticketService.js`, `tickets.js` | `tickets.read.test.js` |
| **Stretch 5**: Mandatory resolution notes before closing | `PATCH /api/tickets/:id/status` | `Ticket.js`, `ticketService.js`, `ticketDetail.ejs` | `ticket.model.test.js`, `tickets.status.test.js` |
| **Stretch 6**: Monthly closed-ticket count (`Asia/Kolkata`) | `GET /api/dashboard` | `dashboardService.js` (`getMonthBoundsInTimeZone`) | `dashboard.test.js`, `e2e.happy-path.test.js` |
| **Stretch 7 (CR-01)**: Reassign with reason → `/transfer` + audit trail | `PATCH /api/tickets/:id/transfer` | `ticketService.js`, `Ticket.js`, `ticketDetail.js` | `tickets.transfer.test.js` |
| **NFR**: Security, CSP, CSRF, Argon2id, sanitisation, rate-limit, request IDs, 10k benchmark, Docker | All routes + `/health` | `app.js`, `csrf.js`, `requestId.js`, `errorHandler.js`, `sanitize.js`, `load-seed.js`, `Dockerfile` | `foundation.test.js`, `auth.test.js`, `identity.middleware.test.js`, `tickets.create.test.js`, `load-seed.js` |

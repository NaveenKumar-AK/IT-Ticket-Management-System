# IT Helpdesk Ticketing

Internal IT Helpdesk Ticketing system for a 60-person company with 3 IT technicians (`Alex Rivera [Manager]`, `Priya Nair`, `Marcus Chen`), replacing scattered WhatsApp/email/walk-up requests with a single centralised, auditable web portal.

---

## Tech Stack

- **Runtime & Web**: Node.js 20+, Express, EJS templates, vanilla JavaScript (ES6+)
- **Database**: MongoDB + Mongoose (strictly **one primary collection**: `tickets`, with embedded `comments` and `history` arrays)
- **Security & Validation**: Helmet (CSP), CORS (same-origin default), `express-rate-limit`, Zod schema validation, recursive NoSQL `$`-key & HTML/script sanitiser
- **Testing & Tooling**: Jest, Supertest, `mongodb-memory-server`, Nodemon, Docker & Docker Compose

---

## MVC + Service Architecture

```text
HTTP / Browser Request
   │
   ▼
src/app.js (Helmet CSP, CORS, JSON limit, Request-ID logger, Rate limiter, Static, EJS)
   │
   ├──► EJS Pages (/tickets, /raise, /tickets/:id, /dashboard)
   │       └── src/views/* + src/public/js/* (api.js fetch wrapper)
   │
   └──► API Routes (src/routes/*)
           │
           ▼
        Middleware: identity.js (x-user-name, x-user-role)
                 ─► authorize.js (permissions matrix)
                 ─► validate.js (sanitise + Zod schema)
           │
           ▼
        Controllers (src/controllers/*)  [HTTP in/out only; zero business rules]
           │
           ▼
        Services (src/services/*)        [roundRobin, statusMachine, ticketService, dashboardService]
           │
           ▼
        Model (src/models/Ticket.js)     [Single "tickets" collection + indexes + append-only guard]
```

---

## Environment Variables & Setup

| Variable | Required | Default | Description |
|---|---|---|---|
| `NODE_ENV` | No | `development` | `development`, `production`, or `test` |
| `PORT` | No | `3000` | HTTP server listening port (`1–65535`) |
| `MONGO_URI` | Yes (non-test) | — | MongoDB connection string (`mongodb://...` or `mongodb+srv://...`) |
| `AGEING_THRESHOLD_DAYS` | No | `3` | Default overdue threshold `N` in days |
| `TIMEZONE` | No | `Asia/Kolkata` | IANA timezone for monthly closed-ticket boundaries |
| `CORS_ORIGIN` | No | `""` | Blank = same-origin default; comma-separated origins to allow |

### Local Setup & Scripts

```bash
cp .env.example .env
npm install
npm run seed          # Idempotent 25-ticket seed (skip if data exists)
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
| View list & detail (`GET /api/tickets*`) | Yes | Yes | Yes |
| Add comment (`POST /api/tickets/:id/comments`) | Yes | Yes | Yes |
| Transfer open ticket (`PATCH /api/tickets/:id/transfer`) | No (`403`) | Current assignee only | Any open ticket |
| Advance / Resolve status (`PATCH /api/tickets/:id/status`) | No (`403`) | Current assignee only | Any ticket |
| Reopen Resolved ticket (`PATCH /api/tickets/:id/status`) | Yes | Yes | Yes |
| Set priority (`PATCH /api/tickets/:id/priority`) | No (`403`) | Current assignee only | Any open ticket |
| Manager Dashboard (`GET /api/dashboard`) | No (`403`) | No (`403`) | **Yes** |

---

## API Endpoint Reference (6 Core + 2 Stretch + `/health` Ops)

All `/api/*` endpoints require `x-user-name` and `x-user-role` (`employee` | `technician`) headers. Errors follow `{ "error": { "code": "...", "message": "...", "details": ... } }`.

1. **`POST /api/tickets`** (Core) — Raise ticket with auto round-robin assignment (`201`)
   - Request: `{ "requesterName": "Jordan Lee", "category": "Network", "title": "VPN drops", "description": "...", "claimedUrgency": "High" }`
   - Response (`201`): `{ "ticket": { "ticketNumber": "IT-0001", "status": "New", "priority": null, "assignee": "Alex Rivera", ... } }`
2. **`GET /api/tickets`** (Core) — Filter (`status`, `assignee` incl. `"unassigned"`), partial search (`q`), sort (`default`, `newest`, `oldest`), paginate (`200`)
   - Response (`200`): `{ "items": [...], "page": 1, "limit": 20, "total": 25, "totalPages": 2 }`
3. **`GET /api/tickets/:id`** (Core) — Full ticket detail with `comments`, `history`, and age fields (`200`)
4. **`PATCH /api/tickets/:id/transfer`** (Core, CR-01) — Transfer open ticket to another technician (`200`)
   - Request: `{ "toTechnician": "Priya Nair", "note": "Requires software profile rebuild." }`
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
  # Backup tickets collection
  mongodump --uri="$MONGO_URI" --collection=tickets --out=./backups/$(date +%F)

  # Restore tickets collection
  mongorestore --uri="$MONGO_URI" --nsInclude="it_helpdesk.tickets" ./backups/YYYY-MM-DD
  ```

---

## Index & Performance Notes

- **Indexes**: `sequence_1` (unique), `ticketNumber_1` (unique), `status_1`, `assignee_1`, `createdAt_-1`, `status_1_assignee_1`, `resolvedAt_1`, and text index `title_text_requesterName_text`.
- **Dashboard `$facet` explain**: Root `$facet` executes a single-pass collection scan feeding all 10 facet branches in one round trip (`explain('executionStats')` verified `ok: 1`). Indexed filters (`status + assignee`) use `IXSCAN` on `status_1_assignee_1`.
- **10,000-Ticket Load Benchmark** (`node seed/load-seed.js --memory --count=10000 --benchmark`):
  - `40` requests across default sort, status filter, assignee filter, partial `q` search, and deep pagination: **`p50 = 27.12 ms`, `p95 = 51.52 ms`, `max = 59.42 ms`** (well below `< 300 ms`).

---

## Security & Known Limitations

- **Header-Identity Limitation**: Per spec, there is no real password/token login; identity relies on client-sent `x-user-name` and `x-user-role` headers. While forged technician names are rejected (`401`) and role permissions are enforced server-side, a user could still spoof another seeded technician's header via `curl` or DevTools. **Recommendation for production rollout**: integrate corporate SSO (OIDC / SAML / Google Workspace) and derive `req.user` from a signed HTTP-only session cookie or verified JWT.
- **Defenses Active**: Helmet CSP, same-origin CORS default, `100kb` JSON payload cap, `/api` rate limiting (`300 req / 15m`), recursive NoSQL `$`-key & HTML/script sanitisation, `textContent`-only client DOM rendering, structured JSON request-ID logs, and masked `500` errors in production (zero stack traces leaked).

---

## Docker & Production Checklist

```bash
docker compose up --build -d
```

**Production Checklist:**
- [ ] Set `NODE_ENV=production` and a strong `MONGO_URI` (authenticated MongoDB / Atlas replica set).
- [ ] Set `CORS_ORIGIN` only if external origins are required; keep blank for same-origin.
- [ ] Confirm `AGEING_THRESHOLD_DAYS=3` and `TIMEZONE=Asia/Kolkata`.
- [ ] Run initial seed or migration (`node seed/migrate-unassigned.js --dry-run`) if importing legacy tickets.
- [ ] Place behind HTTPS reverse proxy (Nginx / Caddy / ALB) and wire `/health` into readiness probes.
- [ ] Schedule automated `mongodump` backups.

---

## Client Walkthrough Demo Script (5 Minutes)

1. **Identity Switcher**: Start in the top bar as **Employee (`Jordan Lee`)**; notice `Manager Dashboard` is hidden in the sidebar.
2. **Raise Ticket (`/raise`)**: Submit a Network issue with urgency `High`. Confirm the success screen displays `"IT-XXXX was assigned to Alex Rivera"` (automatic round-robin). Raise two more tickets to show `Priya Nair` and `Marcus Chen` receiving the next two tickets.
3. **Ticket Queue (`/tickets`)**: Switch identity to **`Priya Nair`**. Observe the queue defaults to **"My tickets"**, displays priority (`Not set`) separately from claimed urgency (`High`), and highlights overdue tickets. Switch to **"All tickets"** and test the **"Unassigned (Legacy)"** filter.
4. **Detail, Transfer, Priority & Comments (`/tickets/:id`)**: Open a ticket, click **Transfer** (10–500 char note required), verify the `Transferred` badge and immutable `textContent` Audit Timeline. Advance status `New → In Progress`, set technician `Priority`, post a comment, resolve with a 10+ char `Resolution Note`, and switch back to **Employee** to demonstrate reopening with a reason.
5. **Manager Dashboard (`/dashboard`)**: Switch to **`Alex Rivera (Manager)`**, open `/dashboard`, inspect KPIs, status/workload bars (including `In` / `Out` transfer pills and workload-balance warning), edit the **"N days"** threshold live, and click an ageing ticket link.

---

## Requirements Traceability Table (CR-01 Updated)

| Brief Requirement | Endpoint / Route | Implementation Files | Test Coverage |
|---|---|---|---|
| **Core 1**: Raise ticket (requester, category, title, description, urgency) | `POST /api/tickets`, `GET /raise` | `Ticket.js`, `validate.js`, `ticketService.js`, `raise.ejs`, `raise.js` | `tickets.create.test.js`, `e2e.happy-path.test.js` |
| **Core 2**: Ticket listing with status, category, assignee, age | `GET /api/tickets`, `GET /tickets` | `ticketService.js`, `age.js`, `tickets.ejs`, `tickets.js` | `tickets.read.test.js`, `age.util.test.js` |
| **Core 3**: Filter by status & technician incl. Unassigned | `GET /api/tickets?status=&assignee=` | `validate.js`, `ticketService.js`, `tickets.js` | `tickets.read.test.js` |
| **Core 4 (CR-01)**: Assign to a technician (round-robin + `/transfer`) | `POST /api/tickets`, `PATCH /api/tickets/:id/transfer` | `roundRobin.js`, `Ticket.js`, `ticketService.js`, `ticketDetail.js` | `roundRobin.test.js`, `tickets.create.test.js`, `tickets.transfer.test.js` |
| **Core 5**: Server-enforced status transitions (`New→In Progress→Resolved→Reopened→In Progress`) | `PATCH /api/tickets/:id/status` | `statusMachine.js`, `ticketService.js`, `ticketDetail.js` | `statusMachine.test.js`, `tickets.status.test.js` |
| **Core 6**: Separate claimed urgency vs technician priority | `PATCH /api/tickets/:id/priority` | `Ticket.js`, `ticketService.js`, `tickets.ejs`, `ticketDetail.ejs` | `tickets.priority-comments.test.js` |
| **Core 7**: Ticket ageing + single MongoDB `tickets` collection + states | `GET /api/tickets`, `GET /api/tickets/:id` | `age.js`, `Ticket.js`, `tickets.js`, `ticketDetail.js` | `age.util.test.js`, `ticket.model.test.js`, `tickets.read.test.js` |
| **Stretch 1**: Embedded ticket comments | `POST /api/tickets/:id/comments` | `Ticket.js`, `ticketService.js`, `ticketDetail.js` | `tickets.priority-comments.test.js` |
| **Stretch 2**: Manager dashboard aggregations (`$facet`) | `GET /api/dashboard`, `GET /dashboard` | `dashboardService.js`, `dashboardController.js`, `dashboard.ejs` | `dashboard.test.js` |
| **Stretch 3**: Highlight open tickets beyond `N` days | `GET /api/tickets`, `GET /api/dashboard?thresholdDays=` | `age.js`, `dashboardService.js`, `tickets.js`, `dashboard.js` | `age.util.test.js`, `dashboard.test.js` |
| **Stretch 4**: Search by ticket title or requester | `GET /api/tickets?q=` | `sanitize.js` (`escapeRegex`), `ticketService.js`, `tickets.js` | `tickets.read.test.js` |
| **Stretch 5**: Mandatory resolution notes before closing | `PATCH /api/tickets/:id/status` | `Ticket.js`, `ticketService.js`, `ticketDetail.ejs` | `ticket.model.test.js`, `tickets.status.test.js` |
| **Stretch 6**: Monthly closed-ticket count (`Asia/Kolkata`) | `GET /api/dashboard` | `dashboardService.js` (`getMonthBoundsInTimeZone`) | `dashboard.test.js`, `e2e.happy-path.test.js` |
| **Stretch 7 (CR-01)**: Reassign with reason → `/transfer` + audit trail | `PATCH /api/tickets/:id/transfer` | `ticketService.js`, `Ticket.js`, `ticketDetail.js` | `tickets.transfer.test.js` |
| **NFR**: Security, CSP, sanitisation, rate-limit, request IDs, 10k benchmark, Docker | All routes + `/health` | `app.js`, `requestId.js`, `errorHandler.js`, `sanitize.js`, `load-seed.js`, `Dockerfile` | `foundation.test.js`, `identity.middleware.test.js`, `tickets.create.test.js`, `load-seed.js` |

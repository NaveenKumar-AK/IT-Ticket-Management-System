# IT Helpdesk Ticketing

Internal IT Helpdesk Ticketing system for a 60-person company with 3 IT technicians, built with Node.js, Express, Mongoose, MongoDB, and EJS.

## Folder Structure

```text
/src
  /config      # env validation, MongoDB connection/retry, domain constants, permissions matrix
  /models      # Mongoose schema (single "tickets" collection)
  /services    # Business rules & round-robin routing (no req/res objects)
  /controllers # Thin HTTP adapters calling services
  /routes      # Express routes + middleware wiring
  /middleware  # Auth-lite identity, authorization, Zod validation, 404 & error handler
  /views       # EJS templates & layout partials
  /public      # Static CSS & client-side vanilla JS
  /utils       # AppError, asyncHandler, input sanitiser
  app.js       # Express app configuration
  server.js    # DB boot + HTTP listener + graceful shutdown
/tests         # Jest + Supertest suites
/seed          # Sample data seeder & legacy unassigned migration script
.env.example
package.json
README.md
```

## Setup & Commands

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env

# 3. Start development server (with nodemon)
npm run dev

# 4. Start production server
npm start

# 5. Run automated tests
npm test

# 6. Seed sample data (--reset to wipe and reseed, --include-legacy for 1 unassigned test ticket)
npm run seed
node seed/seed.js --reset
node seed/seed.js --reset --include-legacy

# 7. Migrate legacy unassigned open tickets round-robin (--dry-run to preview)
node seed/migrate-unassigned.js --dry-run
node seed/migrate-unassigned.js
```

## Workflow & Roles (CR-01)

- **Roles**: `employee` and `technician` (3 seeded technicians, with `Alex Rivera` flagged `isManager: true`).
- **Round-Robin Auto-Assignment**: Every new ticket receives a unique numeric `sequence`, derived `ticketNumber` (`IT-0001`), and automatic round-robin `assignee` (`T1 -> T2 -> T3 -> T1...`), recorded with `'created'` and `'auto_assigned'` history entries.
- **Ticket Transfers**: `PATCH /api/tickets/:id/transfer` allows the current assignee (or the IT manager) to transfer an open ticket (`New`, `In Progress`, `Reopened`) to another technician with a mandatory 10–500 character note, logged as `'transferred'` in the append-only audit trail.

## Operational Endpoints

- `GET /health` — Operations health check (excluded from the domain API endpoints) returning service status, uptime, and current MongoDB connection state (`readyState` and `status`).

## Dashboard Aggregation & Index Explain Notes

- `GET /api/dashboard?thresholdDays=N` (manager-only) executes a single MongoDB `$facet` aggregation over the `tickets` collection (`countsByStatus`, `countsByTechnician`, `transfersIn`/`transfersOut`, `unassignedCount` + `oldestUnassigned`, `ageingTickets`, `closedThisMonth`/`closedLastMonth` using `Asia/Kolkata` calendar month boundaries, and `averageResolution`).
- **Index & `explain('executionStats')` behavior**:
  - When `$facet` runs as the root stage of an aggregation, MongoDB executes a single `COLLSCAN` pass across `tickets` to feed all 10 facet sub-pipelines in one round trip (verified via `Ticket.aggregate(pipeline).explain('executionStats')` returning `ok: 1`).
  - Supporting indexes (`status_1`, `assignee_1`, `status_1_assignee_1`, `createdAt_-1`, `resolvedAt_1`, `sequence_1`, and `title_text_requesterName_text`) directly accelerate `GET /api/tickets`, `GET /api/tickets/:id`, atomic `findOneAndUpdate` preconditions, and standalone `resolvedAt` / `status + assignee` queries.

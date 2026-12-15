# IT Helpdesk Ticketing

Internal IT Helpdesk Ticketing system for a 60-person company with 3 IT technicians, built with Node.js, Express, Mongoose, MongoDB, and EJS.

## Folder Structure

```text
/src
  /config      # env validation, MongoDB connection/retry, domain constants
  /models      # Mongoose schemas (single "tickets" collection)
  /services    # Business rules (no req/res objects)
  /controllers # Thin HTTP adapters calling services
  /routes      # Express routes + middleware wiring
  /middleware  # Auth-lite, validation, 404 & centralised error handler
  /views       # EJS templates & layout partials
  /public      # Static CSS & client-side vanilla JS
  /utils       # AppError, asyncHandler, pure formatters
  app.js       # Express app configuration
  server.js    # DB boot + HTTP listener + graceful shutdown
/tests         # Jest + Supertest suites
/seed          # Sample data seeder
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

# 6. Seed sample data
npm run seed
```

## Operational Endpoints

- `GET /health` — Operations health check (excluded from the 8 domain API endpoints) returning service status, uptime, and current MongoDB connection state (`readyState` and `status`).

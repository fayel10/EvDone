# EvDone - Event Management System
CSE-212 Database Management Systems, Group 5 (University of Asia Pacific).
React + Tailwind frontend, Express API, MySQL database (8 tables: VENUE, VENDOR, EVENT, ATTENDEE, TASK, BUDGET, SCHEDULE + EVENT_VENDOR for REQUIRES).

**Pages:** Home - Explore Events - Event Details/Booking - Admin Dashboard (login, overview, CRUD for all 8 tables).

## Requirements
- Node.js 18+ (https://nodejs.org) - MySQL 8.0.16+ running locally (MySQL Installer / XAMPP is not enough: it ships MariaDB; use MySQL 8).

## Windows quick start
1. Unzip, then double-click **setup.bat** (installs packages, opens `backend\.env` to edit, builds UI, creates + seeds the database).
2. In `backend\.env` set `DB_USER`, `DB_PASSWORD` (your MySQL login), `JWT_SECRET` (any 32+ random characters), `ADMIN_PASSWORD`. Avoid `#` in values.
3. Double-click **start.bat** and open http://localhost:5000. Admin: http://localhost:5000/#/admin (user `admin`, your `ADMIN_PASSWORD`).

## Manual commands (cmd or PowerShell, from the project folder)
```
npm run install:all
copy backend\.env.example backend\.env      (then edit it)
npm run build
npm run db:setup          (DROPS and recreates all tables, loads sample data; add -- --no-seed for empty tables)
npm start                 (http://localhost:5000)
```
Development with hot reload: `npm start` in `backend`, and `npm run dev` in `frontend` (http://localhost:5173).
Alternative DB setup without Node: run `database/schema.sql` then `database/seed.sql` in MySQL Workbench / the mysql client (create database `evdone` first and `USE evdone`).

## Tests (server running + DB set up)
```
set ADMIN_PASSWORD=your_admin_password
npm test
```
`e2e/smoke.mjs` is an optional Playwright browser check (needs `playwright-core` and a Chromium path in `CHROME`).

## Rules enforced
- Venue double booking: `UNIQUE(VENUE_ID, EVENT_DATE)` plus overlap check of SCHEDULE date ranges at the same venue.
- Capacity: bookings and admin attendee changes are refused when the venue is full (row-locked transaction, safe under concurrency); no booking for past events; one registration per phone per event.
- Vendors: only AVAILABLE vendors can be assigned, and not to two events on the same date.
- Admin API needs a JWT (8h). Passwords/secrets live only in `backend/.env` (never committed).

## Project layout
`backend/src/server.js` API - `backend/src/setupDb.js` DB setup - `database/schema.sql`, `seed.sql` - `frontend/src/App.jsx` UI - `backend/tests/api.test.js`.

## Live demo hosting (Render / Railway)
- Needs a MySQL 8 database (Railway MySQL, Aiven free MySQL, etc.). Create it, then set these environment variables on the web service: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL=true` (if the host needs TLS), `JWT_SECRET`, `ADMIN_PASSWORD`.
- Build command: `npm run install:all && npm run build`. Start command: `npm start`.
- Run `npm run db:setup` once (from your PC with the cloud `DB_*` values in `backend/.env`, or from the host's shell) to create the tables and sample data.
- The frontend is shipped as a pre-built file (`frontend/EvDone-standalone.html`); `npm run build` copies it to `frontend/dist`, which the server serves.

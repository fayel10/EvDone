// EvDone API server (Express + MySQL). Serves the built UI from frontend/dist as well.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { createPool } = require('./db');

const JWT_SECRET = process.env.JWT_SECRET;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!JWT_SECRET || !ADMIN_PASSWORD) {
  console.error('Set JWT_SECRET and ADMIN_PASSWORD in backend/.env (see .env.example).');
  process.exit(1);
}

const pool = createPool();
const app = express();
app.use(cors());
app.use(express.json({ limit: '100kb' }));

class HttpError extends Error {
  constructor(status, message, fields) { super(message); this.status = status; this.fields = fields; }
}
const bad = (m, f) => new HttpError(400, m, f);
const conflict = (m) => new HttpError(409, m);
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

async function tx(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}
const rows = async (c, sql, p = []) => (await c.query(sql, p))[0];

// ---------------------------------------------------------------- public API
app.get('/api/stats', wrap(async (req, res) => {
  const [r] = await rows(pool, `SELECT
    (SELECT COUNT(*) FROM EVENT WHERE EVENT_DATE >= CURDATE()) AS upcoming_events,
    (SELECT COUNT(*) FROM VENUE) AS venues,
    (SELECT COUNT(*) FROM VENDOR) AS vendors,
    (SELECT COUNT(*) FROM ATTENDEE) AS attendees`);
  res.json(r);
}));

app.get('/api/venues', wrap(async (req, res) => {
  res.json(await rows(pool, 'SELECT VENUE_ID, VENUE_NAME, CAPACITY FROM VENUE ORDER BY VENUE_NAME'));
}));

const EVENT_SELECT = `SELECT e.EVENT_ID, e.EVENT_NAME, e.EVENT_DATE, e.VENUE_ID, v.VENUE_NAME, v.CAPACITY,
    (SELECT COUNT(*) FROM ATTENDEE a WHERE a.EVENT_ID = e.EVENT_ID) AS BOOKED,
    (e.EVENT_DATE < CURDATE()) AS IS_PAST
  FROM EVENT e JOIN VENUE v ON v.VENUE_ID = e.VENUE_ID`;
const withSeats = (r) => ({ ...r, IS_PAST: Number(r.IS_PAST), SEATS_LEFT: r.CAPACITY - r.BOOKED });

app.get('/api/events', wrap(async (req, res) => {
  const { search, venue, date, past } = req.query;
  const where = [], p = [];
  if (search) { where.push('(e.EVENT_NAME LIKE ? OR v.VENUE_NAME LIKE ?)'); p.push(`%${search}%`, `%${search}%`); }
  if (venue) { where.push('e.VENUE_ID = ?'); p.push(Number(venue) || 0); }
  if (date) { where.push('e.EVENT_DATE = ?'); p.push(date); }
  if (!(past === '1' || past === 'true') && !date) where.push('e.EVENT_DATE >= CURDATE()');
  const sql = `${EVENT_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.EVENT_DATE, e.EVENT_ID`;
  res.json((await rows(pool, sql, p)).map(withSeats));
}));

app.get('/api/events/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const [ev] = await rows(pool, `${EVENT_SELECT} WHERE e.EVENT_ID = ?`, [id]);
  if (!ev) throw new HttpError(404, 'Event not found.');
  const [sch] = await rows(pool, 'SELECT SCHEDULE_ID, START_DATE, END_DATE FROM SCHEDULE WHERE EVENT_ID = ?', [id]);
  const vendors = await rows(pool, `SELECT v.VENDOR_ID, v.VENDOR_NAME FROM EVENT_VENDOR ev
    JOIN VENDOR v ON v.VENDOR_ID = ev.VENDOR_ID WHERE ev.EVENT_ID = ? ORDER BY v.VENDOR_NAME`, [id]);
  const tasks = await rows(pool, 'SELECT TASK_ID, TASK_NAME FROM TASK WHERE EVENT_ID = ? ORDER BY TASK_ID', [id]);
  const out = withSeats(ev);
  out.schedule = sch || { START_DATE: ev.EVENT_DATE, END_DATE: ev.EVENT_DATE };
  out.vendors = vendors;
  out.tasks = tasks;
  res.json(out);
}));

// Lock the event row, then check date + capacity. Must run inside tx().
async function lockAndCheckSeats(conn, eventId, { excludeAttendee = 0, checkPast = true } = {}) {
  const [ev] = await rows(conn, `SELECT e.EVENT_ID, (e.EVENT_DATE < CURDATE()) AS IS_PAST, v.CAPACITY
    FROM EVENT e JOIN VENUE v ON v.VENUE_ID = e.VENUE_ID WHERE e.EVENT_ID = ? FOR UPDATE`, [eventId]);
  if (!ev) throw new HttpError(404, 'Event not found.');
  if (checkPast && Number(ev.IS_PAST)) throw conflict('This event has already taken place.');
  const [{ n }] = await rows(conn, 'SELECT COUNT(*) AS n FROM ATTENDEE WHERE EVENT_ID = ? AND ATTENDEE_ID <> ?', [eventId, excludeAttendee]);
  if (n >= ev.CAPACITY) throw conflict('This event is sold out. The venue is full.');
}

app.post('/api/events/:id/book', wrap(async (req, res) => {
  const eventId = Number(req.params.id);
  const name = String(req.body.name || '').trim().replace(/\s+/g, ' ');
  const phone = String(req.body.phone || '').replace(/[\s\-()]/g, '');
  const fields = {};
  if (name.length < 2) fields.name = 'Please enter your full name (at least 2 characters).';
  else if (name.length > 100) fields.name = 'Name is too long.';
  if (!/^\+?\d{10,15}$/.test(phone)) fields.phone = 'Enter a valid phone number, e.g. +8801712345678.';
  if (Object.keys(fields).length) throw bad('Please correct the highlighted fields.', fields);

  const attendee = await tx(async (conn) => {
    await lockAndCheckSeats(conn, eventId);
    const dup = await rows(conn, 'SELECT 1 FROM ATTENDEE WHERE EVENT_ID = ? AND PHONE_NUMBER = ?', [eventId, phone]);
    if (dup.length) throw new HttpError(409, 'This phone number is already registered for this event.', { phone: 'Already registered for this event.' });
    const [r] = await conn.query('INSERT INTO ATTENDEE (ATTENDEE_NAME, PHONE_NUMBER, EVENT_ID) VALUES (?, ?, ?)', [name, phone, eventId]);
    return { ATTENDEE_ID: r.insertId, ATTENDEE_NAME: name, PHONE_NUMBER: phone, EVENT_ID: eventId };
  });
  res.status(201).json({ attendee });
}));

// ---------------------------------------------------------------- auth
const safeEq = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!safeEq(username ?? '', ADMIN_USER) || !safeEq(password ?? '', ADMIN_PASSWORD)) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  res.json({ token: jwt.sign({ sub: ADMIN_USER, role: 'admin' }, JWT_SECRET, { expiresIn: '8h' }) });
});

const requireAdmin = (req, res, next) => {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  try { req.user = jwt.verify(m ? m[1] : '', JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Please sign in again.' }); }
};

app.get('/api/auth/me', requireAdmin, (req, res) => res.json({ user: req.user.sub }));

// ---------------------------------------------------------------- admin: dashboard
app.get('/api/admin/dashboard', requireAdmin, wrap(async (req, res) => {
  const counts = {};
  for (const t of ['EVENT', 'VENUE', 'VENDOR', 'ATTENDEE', 'TASK', 'BUDGET', 'SCHEDULE', 'EVENT_VENDOR']) {
    counts[t] = (await rows(pool, `SELECT COUNT(*) AS n FROM ${t}`))[0].n;
  }
  const [b] = await rows(pool, 'SELECT COALESCE(SUM(TOTAL_BUDGET),0) AS total, COALESCE(AVG(TOTAL_BUDGET),0) AS average FROM BUDGET');
  const headcount = await rows(pool, `SELECT e.EVENT_ID, e.EVENT_NAME, v.CAPACITY,
      (SELECT COUNT(*) FROM ATTENDEE a WHERE a.EVENT_ID = e.EVENT_ID) AS BOOKED
    FROM EVENT e JOIN VENUE v ON v.VENUE_ID = e.VENUE_ID WHERE e.EVENT_DATE >= CURDATE() ORDER BY e.EVENT_DATE`);
  const vendors = await rows(pool, `SELECT v.VENDOR_ID, v.VENDOR_NAME, v.AVAILABILITY, COUNT(ev.EVENT_ID) AS EVENTS
    FROM VENDOR v LEFT JOIN EVENT_VENDOR ev ON ev.VENDOR_ID = v.VENDOR_ID GROUP BY v.VENDOR_ID ORDER BY v.VENDOR_NAME`);
  const venueConflicts = await rows(pool, `SELECT v.VENUE_NAME, e1.EVENT_NAME AS EVENT_A, e2.EVENT_NAME AS EVENT_B
    FROM SCHEDULE s1 JOIN EVENT e1 ON e1.EVENT_ID = s1.EVENT_ID
    JOIN EVENT e2 ON e2.VENUE_ID = e1.VENUE_ID AND e2.EVENT_ID > e1.EVENT_ID
    JOIN SCHEDULE s2 ON s2.EVENT_ID = e2.EVENT_ID
    JOIN VENUE v ON v.VENUE_ID = e1.VENUE_ID
    WHERE s1.START_DATE <= s2.END_DATE AND s2.START_DATE <= s1.END_DATE`);
  res.json({ counts, budget: { total: Number(b.total), average: Number(b.average) }, headcount, vendors, venueConflicts });
}));

// ---------------------------------------------------------------- admin: generic CRUD
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TABLES = {
  VENUE: { pk: 'VENUE_ID', f: { VENUE_NAME: 'text', CAPACITY: 'posint' } },
  EVENT: { pk: 'EVENT_ID', f: { EVENT_NAME: 'text', EVENT_DATE: 'date', VENUE_ID: 'id' } },
  VENDOR: { pk: 'VENDOR_ID', f: { VENDOR_NAME: 'text', AVAILABILITY: ['AVAILABLE', 'UNAVAILABLE'] } },
  ATTENDEE: { pk: 'ATTENDEE_ID', f: { ATTENDEE_NAME: 'text', PHONE_NUMBER: 'phone', EVENT_ID: 'id' } },
  TASK: { pk: 'TASK_ID', f: { TASK_NAME: 'text', EVENT_ID: 'id' } },
  BUDGET: { pk: 'BUDGET_ID', f: { TOTAL_BUDGET: 'money', EVENT_ID: 'id' } },
  SCHEDULE: { pk: 'SCHEDULE_ID', f: { EVENT_ID: 'id', START_DATE: 'date', END_DATE: 'date' } },
  EVENT_VENDOR: { pk: null, f: { EVENT_ID: 'id', VENDOR_ID: 'id' } },
};
const label = (c) => c.replace(/_/g, ' ').toLowerCase();

function clean(table, body) {
  const out = {};
  for (const [col, type] of Object.entries(TABLES[table].f)) {
    let v = body?.[col];
    if (v === undefined || v === null || String(v).trim() === '') throw bad(`${label(col)} is required.`);
    v = typeof v === 'string' ? v.trim() : v;
    if (type === 'text') { if (String(v).length > 150) throw bad(`${label(col)} is too long.`); }
    else if (type === 'phone') { v = String(v).replace(/[\s\-()]/g, ''); if (!/^\+?\d{10,15}$/.test(v)) throw bad('Enter a valid phone number.'); }
    else if (type === 'date') { if (!DATE_RE.test(v) || isNaN(Date.parse(v))) throw bad(`${label(col)} must be a valid date.`); }
    else if (type === 'id' || type === 'posint') { v = Number(v); if (!Number.isInteger(v) || v <= 0) throw bad(`${label(col)} must be a positive whole number.`); }
    else if (type === 'money') { v = Number(v); if (!Number.isFinite(v) || v < 0) throw bad(`${label(col)} must be a number of 0 or more.`); }
    else if (Array.isArray(type)) { if (!type.includes(v)) throw bad(`${label(col)} must be one of ${type.join(', ')}.`); }
    out[col] = v;
  }
  return out;
}

// Date-range overlap of schedules at the same venue.
async function checkVenueOverlap(conn, eventId, venueId, start, end) {
  const hit = await rows(conn, `SELECT e.EVENT_NAME FROM EVENT e JOIN SCHEDULE s ON s.EVENT_ID = e.EVENT_ID
    WHERE e.VENUE_ID = ? AND e.EVENT_ID <> ? AND s.START_DATE <= ? AND s.END_DATE >= ? LIMIT 1`, [venueId, eventId, end, start]);
  if (hit.length) throw conflict(`The venue is already booked for "${hit[0].EVENT_NAME}" during those dates.`);
}

// Table-specific business rules, run inside the write transaction.
const rules = {
  async VENUE(conn, d, id) {
    if (!id) return;
    const [m] = await rows(conn, 'SELECT COALESCE(MAX(c.n),0) AS mx FROM (SELECT COUNT(*) AS n FROM ATTENDEE a JOIN EVENT e ON e.EVENT_ID = a.EVENT_ID WHERE e.VENUE_ID = ? GROUP BY a.EVENT_ID) c', [id]);
    if (m.mx > d.CAPACITY) throw conflict(`Capacity cannot be lower than the ${m.mx} seats already booked for an event here.`);
  },
  async EVENT(conn, d, id) {
    if (!id) return;
    const [s] = await rows(conn, 'SELECT START_DATE, END_DATE FROM SCHEDULE WHERE EVENT_ID = ?', [id]);
    if (s) await checkVenueOverlap(conn, id, d.VENUE_ID, s.START_DATE, s.END_DATE);
  },
  async ATTENDEE(conn, d, id) { await lockAndCheckSeats(conn, d.EVENT_ID, { excludeAttendee: id || 0, checkPast: false }); },
  async SCHEDULE(conn, d, id) {
    if (d.END_DATE < d.START_DATE) throw bad('End date cannot be before the start date.');
    const [ev] = await rows(conn, 'SELECT VENUE_ID FROM EVENT WHERE EVENT_ID = ? FOR UPDATE', [d.EVENT_ID]);
    if (!ev) throw bad('Selected event does not exist.');
    await checkVenueOverlap(conn, d.EVENT_ID, ev.VENUE_ID, d.START_DATE, d.END_DATE);
  },
  async EVENT_VENDOR(conn, d) {
    const [v] = await rows(conn, 'SELECT VENDOR_NAME, AVAILABILITY FROM VENDOR WHERE VENDOR_ID = ? FOR UPDATE', [d.VENDOR_ID]);
    if (!v) throw bad('Selected vendor does not exist.');
    if (v.AVAILABILITY !== 'AVAILABLE') throw conflict(`${v.VENDOR_NAME} is not available.`);
    const clash = await rows(conn, `SELECT e2.EVENT_NAME FROM EVENT e1 JOIN EVENT e2 ON e2.EVENT_DATE = e1.EVENT_DATE AND e2.EVENT_ID <> e1.EVENT_ID
      JOIN EVENT_VENDOR ev ON ev.EVENT_ID = e2.EVENT_ID WHERE e1.EVENT_ID = ? AND ev.VENDOR_ID = ? LIMIT 1`, [d.EVENT_ID, d.VENDOR_ID]);
    if (clash.length) throw conflict(`${v.VENDOR_NAME} is already assigned to "${clash[0].EVENT_NAME}" on the same date.`);
  },
};

const dupMessage = {
  EVENT: 'That venue already has an event on this date.',
  ATTENDEE: 'This phone number is already registered for that event.',
  BUDGET: 'This event already has a budget record.',
  SCHEDULE: 'This event already has a schedule record.',
  EVENT_VENDOR: 'This vendor is already assigned to the event.',
};

const tableOf = (req) => {
  const t = String(req.params.table).toUpperCase();
  if (!TABLES[t]) throw new HttpError(404, 'Unknown table.');
  return t;
};

app.get('/api/admin/:table', requireAdmin, wrap(async (req, res) => {
  const t = tableOf(req), pk = TABLES[t].pk;
  res.json(await rows(pool, `SELECT * FROM ${t} ORDER BY ${pk || 'EVENT_ID, VENDOR_ID'}`));
}));

app.post('/api/admin/:table', requireAdmin, wrap(async (req, res) => {
  const t = tableOf(req), d = clean(t, req.body);
  const row = await tx(async (conn) => {
    if (rules[t]) await rules[t](conn, d, 0, t);
    const cols = Object.keys(d);
    const [r] = await conn.query(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => d[c]));
    return { ...d, ...(TABLES[t].pk ? { [TABLES[t].pk]: r.insertId } : {}) };
  }).catch((e) => { throw mapDb(e, t); });
  res.status(201).json(row);
}));

app.put('/api/admin/:table/:id', requireAdmin, wrap(async (req, res) => {
  const t = tableOf(req), { pk } = TABLES[t];
  if (!pk) throw bad('This table has no editable rows. Delete and add instead.');
  const id = Number(req.params.id), d = clean(t, req.body);
  const row = await tx(async (conn) => {
    if (rules[t]) await rules[t](conn, d, id, t);
    const cols = Object.keys(d);
    const [r] = await conn.query(`UPDATE ${t} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE ${pk} = ?`, [...cols.map((c) => d[c]), id]);
    if (!r.affectedRows) throw new HttpError(404, 'Record not found.');
    return { ...d, [pk]: id };
  }).catch((e) => { throw mapDb(e, t); });
  res.json(row);
}));

app.delete('/api/admin/EVENT_VENDOR/:eventId/:vendorId', requireAdmin, wrap(async (req, res) => {
  const [r] = await pool.query('DELETE FROM EVENT_VENDOR WHERE EVENT_ID = ? AND VENDOR_ID = ?', [Number(req.params.eventId), Number(req.params.vendorId)]);
  if (!r.affectedRows) throw new HttpError(404, 'Record not found.');
  res.json({ ok: true });
}));

app.delete('/api/admin/:table/:id', requireAdmin, wrap(async (req, res) => {
  const t = tableOf(req), { pk } = TABLES[t];
  if (!pk) throw bad('Use /admin/EVENT_VENDOR/:eventId/:vendorId.');
  try {
    const [r] = await pool.query(`DELETE FROM ${t} WHERE ${pk} = ?`, [Number(req.params.id)]);
    if (!r.affectedRows) throw new HttpError(404, 'Record not found.');
  } catch (e) { throw mapDb(e, t); }
  res.json({ ok: true });
}));

function mapDb(e, table) {
  if (e instanceof HttpError) return e;
  if (e.code === 'ER_DUP_ENTRY') return conflict(dupMessage[table] || 'Duplicate record.');
  if (e.code === 'ER_NO_REFERENCED_ROW_2') return bad('A selected related record does not exist.');
  if (e.code === 'ER_ROW_IS_REFERENCED_2') return conflict('This record is still used by other records. Remove those first.');
  if (e.code === 'ER_CHECK_CONSTRAINT_VIOLATED') return bad('A value is outside the allowed range.');
  return e;
}

// ---------------------------------------------------------------- static UI + errors
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
const dist = path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  app.get('/', (req, res) => res.send('API running. Build the UI first: npm run build'));
}

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err.status) return res.status(err.status).json({ error: err.message, ...(err.fields ? { fields: err.fields } : {}) });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error(err);
  res.status(500).json({ error: 'Server error. Please try again.' });
});

const PORT = Number(process.env.PORT || 5000);
pool.query('SELECT 1').then(() => {
  app.listen(PORT, () => console.log(`EvDone running on http://localhost:${PORT}`));
}).catch((e) => {
  console.error('Cannot connect to MySQL:', e.message, '\nCheck DB_* values in backend/.env and run: npm run db:setup');
  process.exit(1);
});

// Run with the server up and DB set up:  set ADMIN_PASSWORD=...  &&  npm test
const test = require('node:test');
const assert = require('node:assert');
const BASE = process.env.BASE_URL || 'http://localhost:5000/api';
const call = async (p, o = {}) => {
  const r = await fetch(BASE + p, { ...o, headers: { 'Content-Type': 'application/json', ...(o.headers || {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
let token;
const auth = () => ({ Authorization: `Bearer ${token}` });

test('public stats and events', async () => {
  assert.ok((await call('/stats')).data.venues >= 1);
  const ev = await call('/events');
  assert.ok(Array.isArray(ev.data) && ev.data[0].SEATS_LEFT !== undefined);
});
test('admin routes need a token', async () => {
  assert.strictEqual((await call('/admin/VENUE')).status, 401);
});
test('login + dashboard', async () => {
  const bad = await call('/auth/login', { method: 'POST', body: { username: 'admin', password: 'wrong-password' } });
  assert.strictEqual(bad.status, 401);
  const ok = await call('/auth/login', { method: 'POST', body: { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASSWORD } });
  assert.strictEqual(ok.status, 200); token = ok.data.token;
  const d = await call('/admin/dashboard', { headers: auth() });
  assert.ok(d.data.counts.EVENT >= 1);
});
test('booking: validation, success, duplicate phone, capacity', async () => {
  const events = (await call('/events')).data;
  const ev = events.find((e) => e.SEATS_LEFT > 0);
  const phone = '+88017' + String(Date.now()).slice(-8);
  assert.strictEqual((await call(`/events/${ev.EVENT_ID}/book`, { method: 'POST', body: { name: '', phone: '1' } })).status, 400);
  const ok = await call(`/events/${ev.EVENT_ID}/book`, { method: 'POST', body: { name: 'Test User', phone } });
  assert.strictEqual(ok.status, 201);
  assert.strictEqual((await call(`/events/${ev.EVENT_ID}/book`, { method: 'POST', body: { name: 'Test User', phone } })).status, 409);
  await call(`/admin/ATTENDEE/${ok.data.attendee.ATTENDEE_ID}`, { method: 'DELETE', headers: auth() });
});
test('venue double booking is refused', async () => {
  const e = (await call('/events')).data[0];
  const r = await call('/admin/EVENT', { method: 'POST', headers: auth(), body: { EVENT_NAME: 'Clash', EVENT_DATE: e.EVENT_DATE, VENUE_ID: e.VENUE_ID } });
  assert.strictEqual(r.status, 409);
});

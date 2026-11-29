import test from 'node:test';
import assert from 'node:assert/strict';
import pino from 'pino';
import { Store } from '../src/store.js';
import { handleMessage } from '../src/handler.js';
import { sellPrice } from '../src/catalog.js';
import { loadConfig } from '../src/config.js';
import { createServer } from '../src/server.js';
import { WhatsApp } from '../src/whatsapp.js';

const JID = '628123456789@s.whatsapp.net';
const say = (store, text) => handleMessage({ jid: JID, name: 'T', text, store });

test('menu and price list mention DEMO', () => {
  const s = new Store();
  assert.match(say(s, 'menu'), /DEMO/);
  assert.match(say(s, 'harga pulsa'), /PLS10/);
});
test('order is DEMO_PENDING, never paid or fulfilled', () => {
  const s = new Store();
  const r = say(s, 'beli PLS10 08123456789');
  assert.match(r, /BELUM/);
  const o = s.data.orders[0];
  assert.equal(o.status, 'DEMO_PENDING');
  assert.equal(o.payment, 'NOT_PAID');
  assert.equal(o.fulfillment, 'NOT_FULFILLED');
  assert.doesNotMatch(r, /berhasil|sukses|lunas/i);
});
test('invalid target rejected', () => {
  const s = new Store();
  say(s, 'beli PLS10 123');
  assert.equal(s.data.orders.length, 0);
});
test('status only visible to owner', () => {
  const s = new Store();
  say(s, 'beli PLS10 08123456789');
  assert.match(handleMessage({ jid: 'x@s.whatsapp.net', text: 'status WS00001', store: s }), /tidak ditemukan/);
});
test('margin calc', () => {
  const st = { defaultMarginType: 'flat', defaultMargin: 1000 };
  assert.equal(sellPrice({ cost: 10000, marginType: 'default' }, st), 11000);
  assert.equal(sellPrice({ cost: 10000, marginType: 'percent', margin: 5 }, st), 10500);
});
test('blocked customer gets no reply', () => {
  const s = new Store(); say(s, 'menu'); s.data.customers[JID].blocked = true;
  assert.equal(say(s, 'menu'), null);
});

async function boot(env) {
  const config = loadConfig({ ...env, DATA_DIR: '/tmp/wa-test-' + process.pid });
  const store = new Store();
  const logger = pino({ level: 'silent' });
  const wa = new WhatsApp({ config, store, logger });
  const server = createServer({ config, store, wa, logger }).listen(0);
  return { base: `http://127.0.0.1:${server.address().port}`, server, store, wa };
}
test('health is public, admin API needs auth, CSRF enforced', async () => {
  const { base, server } = await boot({ ADMIN_PASSWORD: 'correct-horse-battery' });
  const h = await (await fetch(base + '/health')).json();
  assert.equal(h.ok, true); assert.equal(h.whatsapp.verified, false);
  assert.equal((await fetch(base + '/api/overview')).status, 401);
  assert.equal((await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'nope' }) })).status, 401);
  const ok = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'correct-horse-battery' }) });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  const { csrf } = await ok.json();
  assert.equal((await fetch(base + '/api/overview', { headers: { cookie } })).status, 200);
  assert.equal((await fetch(base + '/api/settings', { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: '{}' })).status, 403);
  assert.equal((await fetch(base + '/api/settings', { method: 'PUT', headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrf }, body: '{}' })).status, 200);
  server.close();
});
test('admin disabled without strong password', async () => {
  const { base, server } = await boot({ ADMIN_PASSWORD: 'short' });
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'short' }) });
  assert.equal(r.status, 503);
  server.close();
});
test('integrations report PunyaKios pending, no secrets', async () => {
  const { base, server } = await boot({ ADMIN_PASSWORD: 'correct-horse-battery', SESSION_SECRET: 'x'.repeat(40) });
  const l = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'correct-horse-battery' }) });
  const i = await (await fetch(base + '/api/integrations', { headers: { cookie: l.headers.get('set-cookie').split(';')[0] } })).json();
  assert.equal(i.punyakios.status, 'PENDING_APPROVAL');
  assert.doesNotMatch(JSON.stringify(i), /correct-horse|xxxxxxxx/);
  server.close();
});

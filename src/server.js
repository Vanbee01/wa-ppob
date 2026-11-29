import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuth } from './auth.js';
import { CATEGORIES, sellPrice, validateProduct } from './catalog.js';

const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const startedAt = Date.now();

export function createServer({ config, store, wa, logger }) {
  const app = express();
  const auth = createAuth(config);
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:'], scriptSrc: ["'self'"], styleSrc: ["'self'"], frameAncestors: ["'none'"] } } }));
  app.use(express.json({ limit: '50kb' }));
  app.use((req, res, next) => {
    res.on('finish', () => { if (req.path !== '/health') logger.info({ m: req.method, p: req.path, s: res.statusCode }, 'http'); });
    next();
  });

  // Public, no secrets. 200 = process alive. WhatsApp state is informational only.
  app.get('/health', (req, res) => {
    const s = wa.status();
    res.json({ ok: true, uptimeSec: Math.round((Date.now() - startedAt) / 1000), mode: 'DEMO', adminEnabled: config.adminEnabled, whatsapp: { state: s.state, verified: s.verified } });
  });

  app.post('/api/login', (req, res) => {
    if (!config.adminEnabled) return res.status(503).json({ error: 'Admin login disabled: set ADMIN_PASSWORD (min 12 chars).' });
    if (auth.throttled(req.ip)) return res.status(429).json({ error: 'Too many attempts, try again later.' });
    const { username, password } = req.body || {};
    if (!auth.check(username, password)) {
      auth.fail(req.ip); store.log('auth', 'Failed admin login', { ip: req.ip });
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    const { cookie, csrf } = auth.issue();
    res.setHeader('Set-Cookie', auth.cookieHeader(cookie, 8 * 3600));
    store.log('auth', 'Admin logged in', { ip: req.ip });
    res.json({ ok: true, csrf });
  });
  app.post('/api/logout', (req, res) => { res.setHeader('Set-Cookie', auth.cookieHeader('', 0)); res.json({ ok: true }); });
  app.get('/api/session', (req, res) => {
    const s = auth.session(req);
    res.json(s ? { authenticated: true, csrf: s.csrf, store: config.storeName } : { authenticated: false, adminEnabled: config.adminEnabled });
  });

  const api = express.Router();
  api.use(auth.require);
  const d = store.data;

  api.get('/overview', (req, res) => {
    const orders = d.orders;
    const day = Date.now() - 864e5;
    res.json({
      mode: 'DEMO', whatsapp: wa.status(),
      totals: { orders: orders.length, last24h: orders.filter((o) => Date.parse(o.createdAt) > day).length, customers: Object.keys(d.customers).length, products: d.products.length, activeProducts: d.products.filter((p) => p.active).length },
      realRevenue: 0, // no real payments are processed
      pendingDemo: orders.filter((o) => o.status === 'DEMO_PENDING').length,
      recent: orders.slice(-5).reverse().map(maskOrder),
    });
  });
  api.get('/transactions', (req, res) => res.json({ orders: d.orders.slice(-200).reverse().map(maskOrder) }));
  api.post('/transactions/:id/cancel', async (req, res) => {
    const o = d.orders.find((x) => x.id === req.params.id);
    if (!o) return res.status(404).json({ error: 'not found' });
    if (o.status !== 'DEMO_PENDING') return res.status(409).json({ error: 'only DEMO_PENDING orders can be cancelled' });
    const reason = String(req.body?.reason || 'Dibatalkan oleh admin').trim().slice(0, 180);
    o.status = 'CANCELLED'; o.cancelReason = reason; o.updatedAt = new Date().toISOString();
    store.log('admin', `Order ${o.id} cancelled`, { reason }); store.save(); store.flush();
    const notice = [`Halo, pesanan *${o.id}* untuk *${o.productName}* telah dibatalkan.`, `Alasan: ${reason}`, 'Jika Anda merasa ini kekeliruan, silakan balas chat ini untuk bantuan WAYLANSTORE.', '', 'Status pembayaran tetap BELUM DIBAYAR jika belum ada pembayaran yang diterima.'].join('\\n');
    const notification = await wa.notifyOrderCustomer(o, notice).catch((e) => { logger.error({ err: e.message, orderId: o.id }, 'customer notification failed'); return { sent: false }; });
    res.json({ ok: true, notificationSent: notification.sent });
  });
  api.get('/customers', (req, res) => res.json({ customers: Object.values(d.customers).map((c) => ({ ...c, jid: undefined, id: c.jid, phone: phoneOf(c.jid) })) }));
  api.post('/customers/:id/block', (req, res) => {
    const c = d.customers[req.params.id];
    if (!c) return res.status(404).json({ error: 'not found' });
    c.blocked = Boolean(req.body?.blocked); store.log('admin', `Customer ${c.blocked ? 'blocked' : 'unblocked'}`); store.save();
    res.json({ ok: true });
  });

  api.get('/products', (req, res) => res.json({ categories: CATEGORIES, settings: d.settings, products: d.products.map((p) => { const price = sellPrice(p, d.settings); return { ...p, price, profit: price - p.cost }; }) }));
  api.put('/products/:sku', (req, res) => {
    const body = { ...(req.body || {}), sku: req.params.sku };
    const errs = validateProduct(body);
    if (errs.length) return res.status(400).json({ error: errs.join('; ') });
    const clean = { sku: body.sku, category: body.category, name: String(body.name), cost: Number(body.cost), marginType: body.marginType, margin: Number(body.margin), active: Boolean(body.active), targetHint: String(body.targetHint || 'nomor tujuan').slice(0, 40), sample: false };
    const i = d.products.findIndex((p) => p.sku === clean.sku);
    if (i >= 0) d.products[i] = { ...d.products[i], ...clean, sample: d.products[i].sample && d.products[i].cost === clean.cost }; else d.products.push(clean);
    store.log('admin', `Product ${clean.sku} saved`); store.save();
    res.json({ ok: true });
  });
  api.delete('/products/:sku', (req, res) => {
    d.products = d.products.filter((p) => p.sku !== req.params.sku); store.data.products = d.products;
    store.log('admin', `Product ${req.params.sku} deleted`); store.save();
    res.json({ ok: true });
  });

  api.get('/integrations', (req, res) => res.json({
    whatsapp: { ...wa.status(), library: 'Baileys (unofficial)', risk: 'Unofficial automation can get the WhatsApp number restricted or banned. Reply only to inbound messages; never send bulk or unsolicited messages.', authDir: config.authDir, persistentHint: 'Mount a Railway volume at /data and set DATA_DIR=/data' },
    punyakios: { status: 'PENDING_APPROVAL', configured: false, note: 'Account under review. No API keys, no endpoints wired. All orders stay DEMO/PENDING and nothing is fulfilled.' },
    payment: { status: 'NOT_CONFIGURED', note: 'No payment gateway. No payment is ever marked as received.' },
  }));
  api.get('/whatsapp/qr', (req, res) => res.json({ state: wa.state, qr: wa.qrDataUrl }));
  api.post('/whatsapp/start', async (req, res) => { await wa.start(); store.log('admin', 'WhatsApp pairing/start requested'); res.json(wa.status()); });
  api.post('/whatsapp/restart', async (req, res) => { await wa.restart(); store.log('admin', 'WhatsApp restart requested'); res.json(wa.status()); });
  api.post('/whatsapp/logout', async (req, res) => { await wa.logout(); res.json(wa.status()); });

  api.get('/settings', (req, res) => res.json({ settings: d.settings, storeName: config.storeName, warnings: config.warnings }));
  api.put('/settings', (req, res) => {
    const b = req.body || {};
    const s = d.settings;
    if (typeof b.botReplies === 'boolean') s.botReplies = b.botReplies;
    if (['flat', 'percent'].includes(b.defaultMarginType)) s.defaultMarginType = b.defaultMarginType;
    if (Number.isFinite(b.defaultMargin) && b.defaultMargin >= 0 && b.defaultMargin <= 1e6) s.defaultMargin = b.defaultMargin;
    if (Number.isInteger(b.rateLimitPerMin) && b.rateLimitPerMin >= 1 && b.rateLimitPerMin <= 120) s.rateLimitPerMin = b.rateLimitPerMin;
    if (typeof b.welcome === 'string') s.welcome = b.welcome.slice(0, 300);
    store.log('admin', 'Settings updated'); store.save();
    res.json({ ok: true, settings: s });
  });
  api.get('/activity', (req, res) => res.json({ activity: d.activity.slice(-300).reverse() }));
  api.use((req, res) => res.status(404).json({ error: 'not found' }));
  app.use('/api', api);

  app.use(express.static(pub, { index: 'index.html' }));
  app.use((err, req, res, next) => { logger.error({ err: err.message }, 'unhandled'); res.status(err.status || 500).json({ error: 'server error' }); });
  return app;
}

const phoneOf = (jid) => { const n = jid.split('@')[0]; return jid.endsWith('@s.whatsapp.net') ? n.slice(0, 4) + '****' + n.slice(-3) : 'hidden (LID)'; };
const maskOrder = (o) => ({ ...o, jid: undefined, customer: phoneOf(o.jid) });

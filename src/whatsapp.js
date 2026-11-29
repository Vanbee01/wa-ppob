import fs from 'node:fs';
import QRCode from 'qrcode';
import { handleMessage } from './handler.js';
import { CATEGORIES, sellPrice, rupiah } from './catalog.js';

// Inbound-only WhatsApp client (Baileys, UNOFFICIAL). There is deliberately no
// public method to send to an arbitrary number: replies go only to the JID of a
// message we just received.
export class WhatsApp {
  constructor({ config, store, logger }) {
    Object.assign(this, { config, store, logger });
    this.state = 'idle'; // idle | connecting | qr | open | closed | logged_out
    this.qrDataUrl = null;
    this.sock = null;
    this.retries = 0;
    this.timer = null;
    this.stopped = true;
    this.lastInboundAt = null;
    this.lastOutboundAt = null;
    this.lastError = null;
    this.lastClose = null;
    this.hits = new Map();
  }

  // "verified" only after a real inbound message AND a real reply sent in this process.
  get verified() { return Boolean(this.lastInboundAt && this.lastOutboundAt); }

  status() {
    return {
      state: this.state,
      hasQr: Boolean(this.qrDataUrl),
      socketOpen: this.state === 'open',
      verified: this.verified,
      lastInboundAt: this.lastInboundAt,
      lastOutboundAt: this.lastOutboundAt,
      lastClose: this.lastClose,
      lastError: this.lastError,
      retries: this.retries,
      paired: fs.existsSync(this.config.authDir) && fs.readdirSync(this.config.authDir).includes('creds.json'),
    };
  }

  async start() {
    this.stopped = false;
    clearTimeout(this.timer);
    if (this.sock) return;
    this.state = 'connecting';
    try {
      const baileys = await import('@whiskeysockets/baileys');
      const makeWASocket = baileys.default?.default || baileys.default || baileys.makeWASocket;
      const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = baileys;
      fs.mkdirSync(this.config.authDir, { recursive: true, mode: 0o700 });
      const { state, saveCreds } = await useMultiFileAuthState(this.config.authDir);
      let version;
      try { ({ version } = await fetchLatestBaileysVersion()); } catch { /* use bundled default */ }
      const sock = makeWASocket({
        auth: state, version, logger: this.logger.child({ mod: 'baileys' }, { level: 'warn' }),
        browser: Browsers.ubuntu('WAYLANSTORE'), printQRInTerminal: false,
        markOnlineOnConnect: false, syncFullHistory: false,
      });
      this.sock = sock;
      sock.ev.on('creds.update', saveCreds);
      sock.ev.on('connection.update', async (u) => {
        if (sock !== this.sock) return;
        if (u.qr) {
          this.qrDataUrl = await QRCode.toDataURL(u.qr, { margin: 1, width: 320 });
          this.state = 'qr';
          this.store.log('wa', 'QR ready, waiting for scan');
        }
        if (u.connection === 'open') {
          this.state = 'open'; this.qrDataUrl = null; this.retries = 0; this.lastError = null;
          this.store.log('wa', 'Socket open (not yet verified by a real message test)');
        }
        if (u.connection === 'close') {
          const code = u.lastDisconnect?.error?.output?.statusCode;
          this.sock = null; this.qrDataUrl = null; this.lastClose = { code: code ?? null, at: new Date().toISOString() };
          if (code === DisconnectReason.loggedOut) {
            this.state = 'logged_out';
            fs.rmSync(this.config.authDir, { recursive: true, force: true });
            this.store.log('wa', 'Logged out from phone; auth cleared. Start pairing again.');
            return;
          }
          this.state = 'closed';
          this.store.log('wa', `Connection closed (code ${code ?? 'n/a'}); reconnecting`);
          this.scheduleReconnect(code === DisconnectReason.restartRequired);
        }
      });
      sock.ev.on('messages.upsert', (ev) => this.onMessages(ev).catch((e) => this.logger.error({ err: e.message }, 'message handler failed')));
    } catch (e) {
      this.sock = null; this.state = 'closed'; this.lastError = e.message;
      this.logger.error({ err: e.message }, 'whatsapp start failed');
      this.scheduleReconnect(false);
    }
  }

  scheduleReconnect(immediate) {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.retries += 1;
    const delay = immediate ? 500 : Math.min(60_000, 2000 * 2 ** Math.min(this.retries, 5));
    this.timer = setTimeout(() => this.start(), delay);
  }

  rateLimited(jid) {
    const limit = this.store.data.settings.rateLimitPerMin;
    const now = Date.now();
    const arr = (this.hits.get(jid) || []).filter((t) => now - t < 60_000);
    arr.push(now);
    this.hits.set(jid, arr);
    return arr.length > limit;
  }

  async onMessages({ messages, type }) {
    if (type !== 'notify') return; // ignore history sync
    for (const m of messages) {
      const jid = m.key?.remoteJid;
      if (!jid || m.key.fromMe) continue;
      if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) continue; // no groups, status, newsletters
      const text = m.message?.conversation || m.message?.extendedTextMessage?.text
        || m.message?.listResponseMessage?.singleSelectReply?.selectedRowId
        || m.message?.buttonsResponseMessage?.selectedButtonId
        || m.message?.templateButtonReplyMessage?.selectedId;
      if (!text) continue;
      const command = resolveMenuSelection(text);
      this.lastInboundAt = new Date().toISOString();
      if (this.rateLimited(jid)) continue;
      const reply = handleMessage({ jid, name: m.pushName, text: command, store: this.store });
      this.store.log('inbound', 'Message received', { jid: maskJid(jid) });
      if (!reply || !this.store.data.settings.botReplies || !this.sock) continue;
      const interactive = buildInteractiveReply(command, this.store);
      await this.sock.sendMessage(jid, interactive || { text: reply }, { quoted: m });
      this.lastOutboundAt = new Date().toISOString();
      this.store.log('outbound', 'Reply sent to inbound message', { jid: maskJid(jid) });
    }
  }

  // Send an order update only to the WhatsApp JID already stored on that order.
  async notifyOrderCustomer(order, message) {
    const saved = this.store.data.orders.find((o) => o.id === order?.id && o.jid === order?.jid);
    if (!saved || !saved.jid || !this.sock || this.state !== 'open' || !this.store.data.settings.botReplies) {
      this.store.log('notification', `Order ${order?.id || 'unknown'} customer notification skipped (WhatsApp unavailable or replies disabled)`);
      return { sent: false };
    }
    await this.sock.sendMessage(saved.jid, { text: String(message).slice(0, 1500) });
    this.lastOutboundAt = new Date().toISOString();
    this.store.log('notification', `Order ${saved.id} update sent to customer`, { jid: maskJid(saved.jid) });
    return { sent: true };
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    const s = this.sock; this.sock = null;
    try { s?.end(undefined); } catch { /* ignore */ }
    this.state = 'idle'; this.qrDataUrl = null;
  }

  async restart() { await this.stop(); this.retries = 0; await this.start(); }

  // Unlink this device and delete stored credentials.
  async logout() {
    const s = this.sock;
    await this.stop();
    try { await s?.logout(); } catch { /* may already be closed */ }
    fs.rmSync(this.config.authDir, { recursive: true, force: true });
    this.state = 'logged_out';
    this.store.log('wa', 'Admin logged out WhatsApp session; credentials deleted');
  }
}

const MENU_CATEGORIES = ['pulsa', 'data', 'pln', 'ewallet', 'game', 'voucher', 'steam', 'playstation', 'googleplay', 'pdam'];

function resolveMenuSelection(value) {
  const id = String(value || '');
  if (id === 'menu_prices') return 'harga';
  if (id === 'menu_buy') return 'beli';
  if (id === 'menu_status') return 'status';
  if (id === 'menu_help') return 'bantuan';
  if (id.startsWith('price_')) return 'harga ' + id.slice(6);
  if (id.startsWith('buycat_')) return 'beli-cat ' + id.slice(7);
  if (id.startsWith('buy_')) return 'beli ' + id.slice(4);
  return id;
}

function listPayload(title, description, rows) {
  if (!rows.length) return null;
  return {
    title: 'WAYLANSTORE',
    text: title,
    footer: description || 'Pilih salah satu pilihan di bawah.',
    buttonText: 'Buka Menu',
    sections: [{ title: 'Pilihan tersedia', rows: rows.slice(0, 10) }],
  };
}

function buildInteractiveReply(command, store) {
  const parts = String(command || '').trim().toLowerCase().split(/\\s+/);
  const cmd = parts[0];
  if (['menu', 'halo', 'hai', 'hi', 'start', 'help', 'bantuan'].includes(cmd)) {
    return listPayload('Selamat datang di WAYLANSTORE 👋\\nPilih layanan yang kamu butuhkan.', 'Menu cepat WAYLANSTORE', [
      { title: '🛍️ Beli produk', rowId: 'menu_buy', description: 'Pilih kategori dan produk' },
      { title: '💰 Lihat daftar harga', rowId: 'menu_prices', description: 'Cek harga produk' },
      { title: '📦 Cek status pesanan', rowId: 'menu_status', description: 'Lihat perkembangan pesanan' },
      { title: 'ℹ️ Bantuan', rowId: 'menu_help', description: 'Cara menggunakan bot' },
    ]);
  }
  if ((cmd === 'harga' && !parts[1]) || (cmd === 'beli' && !parts[1])) {
    const buying = cmd === 'beli';
    const rows = MENU_CATEGORIES.map((id) => {
      const cat = CATEGORIES.find((c) => c.id === id);
      return cat && { title: cat.label, rowId: (buying ? 'buycat_' : 'price_') + id, description: buying ? 'Lihat produk untuk dibeli' : 'Lihat daftar harga' };
    }).filter(Boolean);
    return listPayload(buying ? 'Pilih kategori produk' : 'Pilih kategori harga', 'Kategori populer', rows);
  }
  if (cmd === 'beli-cat' && parts[1]) {
    const products = store.data.products.filter((p) => p.active && p.category === parts[1]).slice(0, 10);
    return listPayload('Pilih produk yang ingin dibeli', 'Setelah memilih, kirim ID/nomor tujuan', products.map((p) => ({
      title: p.name.slice(0, 24), rowId: 'buy_' + p.sku, description: p.sku + ' • ' + rupiah(sellPrice(p, store.data.settings)),
    })));
  }
  return null;
}

export function maskJid(jid) {
  const [id, host] = String(jid).split('@');
  return id.length > 6 ? id.slice(0, 4) + '***' + id.slice(-3) + '@' + host : jid;
}

import fs from 'node:fs';
import QRCode from 'qrcode';
import { handleMessage } from './handler.js';
import baileysHelper from 'baileys_helper';
const { sendInteractiveMessage } = baileysHelper;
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
      const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers, normalizeMessageContent } = baileys;
      this.normalizeMessageContent = normalizeMessageContent;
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

  async onMessages({ messages }) {
    // Process both notify and append events, but ignore our own messages below.
    for (const m of messages || []) {
      try {
        const jid = m.key?.remoteJid;
        if (!jid || m.key.fromMe) continue;
        if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) continue;
        const normalized = this.normalizeMessageContent ? this.normalizeMessageContent(m.message) : m.message;
        const text = extractIncomingText(normalized);
        if (!text) {
          this.store.log('wa', 'Incoming message ignored: no text/button payload', { messageType: Object.keys(normalized || {}).join(',') });
          continue;
        }
        const command = resolveMenuSelection(text);
        this.lastInboundAt = new Date().toISOString();
        this.store.log('inbound', 'Message received', { jid: maskJid(jid), command: String(command).slice(0, 60) });
        if (this.rateLimited(jid)) {
          this.store.log('wa', 'Inbound rate limit reached', { jid: maskJid(jid) });
          continue;
        }
        const reply = handleMessage({ jid, name: m.pushName, text: command, store: this.store });
        if (!reply || !this.store.data.settings.botReplies || !this.sock) continue;
        const interactive = buildInteractiveReply(command, this.store);
        if (interactive) {
          // Keep the complete command-handler reply; interactive quick replies are additive.
          interactive.text = String(reply) + '\n\n' + interactive.text;
          try {
            await sendInteractiveMessage(this.sock, jid, interactive, { quoted: m });
            // Always include a compact text fallback so the menu remains usable on clients
            // that suppress native-flow buttons. Numeric choices are handled below.
            const choices = interactive.interactiveButtons.map((b) => {
              const p = JSON.parse(b.buttonParamsJson);
              const id = p.id;
              const command = id === 'menu_buy' ? 'beli' : id === 'menu_prices' ? 'harga' : id === 'menu_status' ? 'status' : id.startsWith('price_') ? 'harga ' + id.slice(6) : id.startsWith('buycat_') ? 'beli-cat ' + id.slice(7) : id.startsWith('buy_') ? 'beli ' + id.slice(4) : id;
              return `• ${p.display_text} — balas: ${command}`;
            }).join('\n');
            await this.sock.sendMessage(jid, { text: interactive.text + '\n\n' + choices }, { quoted: m });
          } catch (error) {
            this.logger.error({ err: error.message }, 'interactive button send failed; sending text menu fallback');
            const choices = interactive.interactiveButtons.map((b) => {
              const p = JSON.parse(b.buttonParamsJson);
              const id = p.id;
              const command = id === 'menu_buy' ? 'beli' : id === 'menu_prices' ? 'harga' : id === 'menu_status' ? 'status' : id.startsWith('price_') ? 'harga ' + id.slice(6) : id.startsWith('buycat_') ? 'beli-cat ' + id.slice(7) : id.startsWith('buy_') ? 'beli ' + id.slice(4) : id;
              return `• ${p.display_text} — balas: ${command}`;
            }).join('\n');
            await this.sock.sendMessage(jid, { text: interactive.text + '\n\n' + choices }, { quoted: m });
          }
        } else {
          await this.sock.sendMessage(jid, { text: reply }, { quoted: m });
        }
        this.lastOutboundAt = new Date().toISOString();
        this.store.log('outbound', 'Reply sent to inbound message', { jid: maskJid(jid) });
      } catch (error) {
        this.logger.error({ err: error.message, stack: error.stack }, 'failed processing inbound WhatsApp message');
        this.store.log('wa_error', 'Failed processing inbound message', { error: String(error.message).slice(0, 180) });
      }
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

function extractIncomingText(message) {
  if (!message) return '';
  const direct = message.conversation
    || message.extendedTextMessage?.text
    || message.listResponseMessage?.singleSelectReply?.selectedRowId
    || message.buttonsResponseMessage?.selectedButtonId
    || message.templateButtonReplyMessage?.selectedId;
  if (direct) return String(direct);

  // WhatsApp native-flow quick replies return their selected id inside paramsJson.
  const params = message.interactiveResponseMessage?.nativeFlowResponse?.paramsJson;
  if (params) {
    try {
      const parsed = JSON.parse(params);
      const selected = parsed.id || parsed.selectedId || parsed.row_id;
      if (selected) return String(selected);
    } catch {
      // Ignore malformed button payloads and let the normal text fallback handle it.
    }
  }
  return message.interactiveResponseMessage?.body?.text
    || message.nativeFlowResponseMessage?.paramsJson
    || '';
}

function resolveMenuSelection(value) {
  const id = String(value || '').trim();
  if (id === '1') return 'beli';
  if (id === '2') return 'harga';
  if (id === '3') return 'status';
  if (id === 'menu_prices') return 'harga';
  if (id === 'menu_buy') return 'beli';
  if (id === 'menu_status') return 'status';
  if (id === 'menu_help') return 'bantuan';
  if (id.startsWith('price_')) return 'harga ' + id.slice(6);
  if (id.startsWith('buycat_')) return 'beli-cat ' + id.slice(7);
  if (id.startsWith('buy_')) return 'beli ' + id.slice(4);
  return id;
}


function quickReplyPayload(text, footer, actions) {
  return {
    text,
    footer: footer || 'WAYLANSTORE • Pilih tombol di bawah',
    interactiveButtons: actions.slice(0, 3).map((a) => ({
      name: 'quick_reply',
      buttonParamsJson: JSON.stringify({ display_text: a.label.slice(0, 25), id: a.id }),
    })),
  };
}

function buildInteractiveReply(command, store) {
  const parts = String(command || '').trim().toLowerCase().split(/\s+/);
  const cmd = parts[0];
  if (['menu', 'halo', 'hai', 'hi', 'start', 'help', 'bantuan'].includes(cmd)) {
    return quickReplyPayload(
      'Selamat datang di WAYLANSTORE 👋\nPilih layanan dengan menekan tombol:',
      'Layanan pelanggan otomatis',
      [
        { label: '🛍️ Beli Produk', id: 'menu_buy' },
        { label: '💰 Cek Harga', id: 'menu_prices' },
        { label: '📦 Cek Pesanan', id: 'menu_status' },
      ],
    );
  }
  if ((cmd === 'harga' && !parts[1]) || (cmd === 'beli' && !parts[1])) {
    const buying = cmd === 'beli';
    const preferred = buying ? ['pulsa', 'data', 'game'] : ['pulsa', 'data', 'game'];
    const rows = preferred.map((id) => {
      const cat = CATEGORIES.find((x) => x.id === id);
      return cat && { label: cat.label, id: (buying ? 'buycat_' : 'price_') + id };
    }).filter(Boolean);
    return quickReplyPayload(
      buying ? 'Pilih kategori produk:' : 'Pilih kategori untuk melihat harga:',
      'Kategori cepat: Pulsa, Paket Data, Game. Untuk kategori lain, ketik harga lalu nama kategori.',
      rows,
    );
  }
  if (cmd === 'beli-cat' && parts[1]) {
    const products = store.data.products.filter((p) => p.active && p.category === parts[1]).slice(0, 3);
    if (!products.length) return null;
    return quickReplyPayload(
      'Pilih produk. Setelah itu kirim nomor atau ID tujuan:',
      'Harga katalog masih DEMO dan belum dapat dipakai untuk transaksi nyata.',
      products.map((p) => ({ label: p.sku + ' • ' + p.name, id: 'buy_' + p.sku })),
    );
  }
  return null;
}

export function maskJid(jid) {
  const [id, host] = String(jid).split('@');
  return id.length > 6 ? id.slice(0, 4) + '***' + id.slice(-3) + '@' + host : jid;
}

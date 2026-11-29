import fs from 'node:fs';
import path from 'node:path';
import { seedProducts, defaultSettings } from './catalog.js';

const MAX_LOG = 1000;
const MAX_ORDERS = 5000;

export class Store {
  constructor(dataDir) {
    this.file = dataDir ? path.join(dataDir, 'db.json') : null;
    this.data = { products: seedProducts(), orders: [], customers: {}, walletLedger: [], activity: [], settings: defaultSettings(), seq: 0 };
    if (this.file) {
      fs.mkdirSync(dataDir, { recursive: true });
      if (fs.existsSync(this.file)) {
        try {
          const loaded = JSON.parse(fs.readFileSync(this.file, 'utf8'));
          this.data = {
            ...this.data, ...loaded,
            walletLedger: loaded.walletLedger || [],
            products: [...(loaded.products || []), ...seedProducts().filter((p) => !(loaded.products || []).some((old) => old.sku === p.sku))],
            settings: { ...defaultSettings(), ...(loaded.settings || {}) },
          };
        } catch (e) {
          fs.copyFileSync(this.file, this.file + '.corrupt-' + Date.now());
        }
      }
    }
    this._timer = null;
  }
  save() {
    if (!this.file || this._timer) return;
    this._timer = setTimeout(() => { this._timer = null; this.flush(); }, 200);
    this._timer.unref?.();
  }
  flush() {
    if (!this.file) return;
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }
  log(type, message, meta = {}) {
    const entry = { at: new Date().toISOString(), type, message, meta };
    this.data.activity.push(entry);
    if (this.data.activity.length > MAX_LOG) this.data.activity.splice(0, this.data.activity.length - MAX_LOG);
    this.save();
    return entry;
  }
  customer(jid, name) {
    const c = this.data.customers[jid] || { jid, name: '', firstSeen: new Date().toISOString(), messages: 0, orders: 0, blocked: false };
    if (name && !c.name) c.name = String(name).slice(0, 60);
    this.data.customers[jid] = c;
    return c;
  }
  addOrder(order) {
    this.data.seq += 1;
    const o = { id: 'WS' + String(this.data.seq).padStart(5, '0'), createdAt: new Date().toISOString(), ...order };
    this.data.orders.push(o);
    if (this.data.orders.length > MAX_ORDERS) this.data.orders.splice(0, this.data.orders.length - MAX_ORDERS);
    this.save();
    return o;
  }
}

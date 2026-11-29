import { CATEGORIES, sellPrice, rupiah } from './catalog.js';

const DEMO_NOTE = '_Mode DEMO: belum ada pembayaran maupun pengisian otomatis. Pesanan hanya dicatat dan menunggu konfirmasi admin._';

// Pure function: (text, context) -> reply string | null. Never sends anything itself.
export function handleMessage({ jid, name, text, store }) {
  const settings = store.data.settings;
  const cust = store.customer(jid, name);
  cust.messages += 1;
  cust.lastSeen = new Date().toISOString();
  store.save();
  if (cust.blocked) return null;
  const t = String(text || '').trim().replace(/\s+/g, ' ').slice(0, 300);
  if (!t) return null;
  const lower = t.toLowerCase();
  const [cmd, ...rest] = lower.split(' ');

  // "menu" anywhere in the message always opens the main menu.
  if (hasWord(lower, 'menu') || ['halo', 'hai', 'hi', 'start', 'help', 'bantuan'].includes(cmd)) return menu(store, settings);
  if (['harga', 'list', 'produk'].includes(cmd)) return priceList(store, settings, rest.join(' '));
  if (cmd === 'beli-cat') return productList(store, settings, rest[0]);
  if (cmd === 'beli' || cmd === 'order') return order(store, settings, cust, t.split(' ').slice(1));
  if (cmd === 'status' || cmd === 'cek') return status(store, jid, rest[0]);

  // A category word/label anywhere in a natural sentence opens that category's price list.
  const mentionedCategory = findMentionedCategory(lower);
  if (mentionedCategory) return priceList(store, settings, mentionedCategory.id);

  return "Maaf kode tidak dikenali, mohon masukan kata 'menu' untuk memulai";
}

function hasWord(text, word) {
  return new RegExp('(^|[^a-z0-9])' + word.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\function menu(store, settings) {') + '([^a-z0-9]|$)', 'i').test(text);
}

function findMentionedCategory(text) {
  const normalized = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const categories = [...CATEGORIES].sort((a, b) => b.label.length - a.label.length);
  for (const category of categories) {
    const aliases = [category.id, category.label.toLowerCase()];
    for (const alias of aliases) {
      const phrase = alias.replace(/[^a-z0-9]+/g, ' ').trim();
      if (phrase && (' ' + normalized + ' ').includes(' ' + phrase + ' ')) return category;
    }
  }
  const aliases = {
    'paket data': 'data', 'internet': 'data', 'kuota': 'data',
    'token listrik': 'pln', 'listrik': 'pln',
    'dompet digital': 'ewallet', 'e wallet': 'ewallet', 'wallet': 'ewallet',
    'top up game': 'game', 'games': 'game',
    'play station': 'playstation', 'google play': 'googleplay',
  };
  for (const [alias, id] of Object.entries(aliases)) {
    const phrase = alias.replace(/[^a-z0-9]+/g, ' ').trim();
    if ((' ' + normalized + ' ').includes(' ' + phrase + ' ')) return CATEGORIES.find((x) => x.id === id);
  }
  return null;
}

function menu(store, settings) {
  const cats = CATEGORIES.filter((c) => c.enabled).map((c) => `• ${c.label}`).join('\n');
  return [
    settings.welcome || `Selamat datang di *${process.env.STORE_NAME || 'WAYLANSTORE'}*.`,
    '',
    'Kategori:',
    cats,
    '',
    'Perintah:',
    '• *harga* — daftar semua produk',
    '• *harga pulsa* — per kategori (pulsa, data, pln, ewallet, game)',
    '• *beli <KODE> <nomor tujuan>* — contoh: beli PLS10 08123456789',
    '• *status <ID pesanan>*',
    '',
    DEMO_NOTE,
  ].join('\n');
}

function productList(store, settings, catArg) {
  const cat = CATEGORIES.find((c) => c.id === String(catArg || '').toLowerCase());
  if (!cat) return 'Kategori tidak ditemukan. Ketik *harga* untuk melihat kategori.';
  const items = store.data.products.filter((p) => p.active && p.category === cat.id);
  if (!items.length) return 'Belum ada produk aktif pada kategori ini.';
  return [
    `*Produk ${cat.label}*`,
    ...items.slice(0, 30).map((p) => `• *${p.sku}* — ${p.name}: ${rupiah(sellPrice(p, settings))}\n  Pesan: beli ${p.sku} <nomor/ID tujuan>`),
    '',
    'Katalog masih DEMO; belum ada pembayaran atau pengisian otomatis.',
  ].join('\n');
}

function priceList(store, settings, catArg) {
  const cat = catArg ? CATEGORIES.find((c) => c.id === catArg || c.label.toLowerCase().startsWith(catArg)) : null;
  if (catArg && !cat) return 'Kategori tidak ditemukan. Pilih: ' + CATEGORIES.filter((c) => c.enabled).map((c) => c.id).join(', ');
  const items = store.data.products.filter((p) => p.active && (!cat || p.category === cat.id));
  if (!items.length) return 'Belum ada produk aktif.';
  const lines = [];
  for (const c of CATEGORIES) {
    const group = items.filter((p) => p.category === c.id);
    if (!group.length) continue;
    lines.push(`*${c.label}*`);
    for (const p of group) lines.push(`${p.sku} — ${p.name}: ${rupiah(sellPrice(p, settings))}`);
    lines.push('');
  }
  lines.push('Harga contoh/DEMO, belum harga final.');
  return lines.join('\n');
}

export function validTarget(product, target) {
  const clean = String(target || '').replace(/[\s-]/g, '');
  if (product.category === 'game') return /^[A-Za-z0-9()]{4,24}$/.test(clean);
  if (product.category === 'pln') return /^\d{11,12}$/.test(clean);
  return /^(\+?62|0)8\d{7,12}$/.test(clean);
}

function order(store, settings, cust, args) {
  const sku = (args[0] || '').toUpperCase();
  const target = args.slice(1).join('');
  if (!sku || !target) return 'Format: *beli <KODE> <nomor tujuan>*\nContoh: beli PLS10 08123456789';
  const product = store.data.products.find((p) => p.sku.toUpperCase() === sku && p.active);
  if (!product) return `Kode ${sku} tidak ditemukan. Ketik *harga* untuk daftar.`;
  if (!validTarget(product, target)) return `⚠️ ID/nomor tujuan untuk *${product.name}* tidak sesuai format (${product.targetHint}). Pesanan belum dibuat dan tidak ada pembayaran yang diproses. Periksa kembali ID/nomor tujuan, lalu kirim ulang dengan format: *beli ${sku} <ID/nomor yang benar>*.`;
  const open = store.data.orders.filter((o) => o.jid === cust.jid && o.status === 'DEMO_PENDING').length;
  if (open >= 5) return 'Anda punya terlalu banyak pesanan menunggu. Hubungi admin.';
  const price = sellPrice(product, settings);
  const o = store.addOrder({
    jid: cust.jid, sku: product.sku, productName: product.name, category: product.category,
    target, cost: product.cost, price, status: 'DEMO_PENDING', payment: 'NOT_PAID', fulfillment: 'NOT_FULFILLED', mode: 'DEMO',
  });
  cust.orders += 1;
  store.log('order', `Demo order ${o.id} ${o.sku}`, { id: o.id });
  return [
    `Pesanan DEMO dicatat: *${o.id}*`,
    `${o.productName} → ${o.target}`,
    `Harga: ${rupiah(price)}`,
    '',
    'Status: *MENUNGGU (DEMO)* — pembayaran: BELUM; pengisian: BELUM.',
    DEMO_NOTE,
  ].join('\n');
}

function status(store, jid, id) {
  if (!id) return 'Format: *status <ID pesanan>*';
  const o = store.data.orders.find((x) => x.id.toLowerCase() === id.toLowerCase() && x.jid === jid);
  if (!o) return 'Pesanan tidak ditemukan.';
  return `Pesanan *${o.id}*: ${o.productName} → ${o.target}\nStatus: ${o.status}\nPembayaran: ${o.payment}\nPengisian: ${o.fulfillment}\n${DEMO_NOTE}`;
}

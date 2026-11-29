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

  if (hasWord(lower, 'menu') || ['halo', 'hai', 'hi', 'start', 'help', 'bantuan'].includes(cmd)) return menu(store, settings);
  if (['daftar', 'register'].includes(cmd)) return registerCustomer(cust, rest.join(' '), store);
  if (['profil', 'akun', 'me'].includes(cmd)) return profile(cust, store);
  if (['saldo', 'balance'].includes(cmd)) return walletBalance(cust, store);
  if (['deposit', 'isi-saldo'].includes(cmd)) return demoDeposit(cust, rest[0], store);
  if (['transfer', 'kirim-saldo'].includes(cmd)) return demoTransfer(cust, rest[0], rest[1], store);
  if (['referral', 'ref', 'kode-referral'].includes(cmd)) return referralInfo(cust, store);
  if (['reseller', 'upgrade-reseller'].includes(cmd)) return requestLevel(cust, 'RESELLER', store);
  if (['vip', 'upgrade-vip'].includes(cmd)) return requestLevel(cust, 'VIP', store);
  if (['riwayat', 'history', 'mutasi'].includes(cmd)) return history(jid, store);
  if (['kategori', 'category'].includes(cmd)) return categoryList(store);
  if (['listgame', 'games', 'daftargame'].includes(cmd)) return gameList(store);
  if (['cs', 'bantuanadmin', 'owner'].includes(cmd)) return 'Untuk bantuan WAYLANSTORE, silakan balas pesan ini dan admin akan menindaklanjuti jika tersedia.';
  if (['harga', 'list', 'produk', 'cari'].includes(cmd)) return priceList(store, settings, rest.join(' '));
  if (cmd === 'beli-cat') return productList(store, settings, rest.join(' '));
  if (cmd === 'beli' || cmd === 'order') return order(store, settings, cust, t.split(' ').slice(1));
  if (cmd === 'status' || cmd === 'cek') return status(store, jid, rest[0]);

  const gameAlias = GAME_SHORTCUTS[cmd];
  if (gameAlias) return gameCommand(store, settings, cust, gameAlias, rest);
  const mentionedCategory = findMentionedCategory(lower);
  if (mentionedCategory) return priceList(store, settings, mentionedCategory.id);

  return "Maaf kode tidak dikenali, mohon masukan kata 'menu' untuk memulai";
}

function hasWord(text, word) {
  return String(text || '').toLowerCase().split(/[^a-z0-9]+/).includes(String(word).toLowerCase());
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
    'top up game': 'game', 'games': 'game', 'mobile legends': 'game',
    'free fire': 'game', 'pubg mobile': 'game', 'pubg': 'game',
    'genshin impact': 'game', 'roblox': 'game', 'valorant': 'game',
    'call of duty': 'game', 'honor of kings': 'game', 'arena of valor': 'game',
    'play station': 'playstation', 'google play': 'googleplay',
  };
  for (const [alias, id] of Object.entries(aliases)) {
    const phrase = alias.replace(/[^a-z0-9]+/g, ' ').trim();
    if ((' ' + normalized + ' ').includes(' ' + phrase + ' ')) return CATEGORIES.find((x) => x.id === id);
  }
  return null;
}

const GAME_SHORTCUTS = {
  ml: ['mobile legends', 'ml'], mobilelegends: ['mobile legends', 'ml'],
  ff: ['free fire', 'ff'], freefire: ['free fire', 'ff'],
  pubg: ['pubg', 'pubg'], genshin: ['genshin', 'genshin'],
  roblox: ['roblox', 'roblox'], valo: ['valorant', 'valorant'],
  cod: ['call of duty', 'cod'], hok: ['honor of kings', 'hok'],
  aov: ['arena of valor', 'aov'], steam: ['steam', 'steam'],
  gplay: ['google play', 'googleplay'], zzz: ['zenless', 'zzz'],
  wuwa: ['wuthering', 'wuwa'],
};

function registerCustomer(cust, input, store) {
  const parts = String(input || '').trim().split(/\s+/).filter(Boolean);
  const last = parts.length > 1 ? parts[parts.length - 1].toUpperCase() : '';
  const referral = /^WS[A-Z0-9]{6}$/.test(last) ? last : '';
  const name = referral ? parts.slice(0, -1).join(' ') : parts.join(' ');
  if (!name) return "Format: *daftar Nama Kamu* atau *daftar Nama Kamu KODE_REFERRAL*";
  if (cust.registered) return 'Akun kamu sudah terdaftar. Ketik *profil* untuk melihat akun.';
  cust.name = name.slice(0, 60);
  cust.registered = true;
  cust.registeredAt = new Date().toISOString();
  ensureWallet(cust, store);
  let extra = '';
  if (referral) {
    const inviter = Object.values(store.data.customers).find((x) => x.jid !== cust.jid && x.referralCode === referral);
    if (inviter && !cust.referredBy) {
      ensureWallet(inviter, store);
      cust.referredBy = inviter.referralCode;
      inviter.demoBalance += 1000;
      cust.demoBalance += 1000;
      addWalletEntry(store, inviter, 'DEMO_REFERRAL_BONUS', 1000, 'Bonus referral demo');
      addWalletEntry(store, cust, 'DEMO_REFERRAL_BONUS', 1000, 'Bonus daftar referral demo');
      extra = '\nBonus simulasi Rp1.000 untuk kamu dan pengundang.';
    } else extra = '\nKode referral tidak valid; pendaftaran tetap berhasil tanpa bonus.';
  }
  store.save();
  return `Pendaftaran DEMO berhasil, *${cust.name}*!\nSaldo demo: ${rupiah(cust.demoBalance)} (tidak bernilai uang).${extra}\nKetik *menu* untuk melihat layanan.`;
}

function profile(cust, store) {
  ensureWallet(cust, store);
  const orders = store.data.orders.filter((o) => o.jid === cust.jid);
  const success = orders.filter((o) => o.status === 'SUCCESS' || o.status === 'SUKSES').length;
  return [
    '*PROFIL WAYLANSTORE*',
    `Nama: ${cust.name || 'Belum diatur'}`,
    `Status akun: ${cust.registered ? 'Terdaftar' : 'Belum mendaftar'}`,
    `Saldo demo: ${rupiah(Number(cust.demoBalance) || 0)}`,
    `Level demo: ${cust.demoLevel || 'REGULER'}`,
    `Kode referral: ${cust.referralCode || createReferralCode(store)}`,
    `Pesan diterima: ${cust.messages}`,
    `Total pesanan: ${orders.length}`,
    `Pesanan sukses tercatat: ${success}`,
    '',
    cust.registered ? 'Ketik *riwayat* untuk melihat pesanan.' : 'Ketik *daftar Nama Kamu* untuk mendaftar.',
  ].join('\n');
}

function history(jid, store) {
  const rows = store.data.orders.filter((o) => o.jid === jid).slice(-10).reverse();
  const ledger = (store.data.walletLedger || []).filter((x) => x.jid === jid).slice(-10).reverse();
  const out = ['*RIWAYAT WAYLANSTORE*'];
  if (rows.length) out.push('*Pesanan*', ...rows.map((o) => `• *${o.id}* — ${o.productName} | ${rupiah(o.price)} | ${o.status}`));
  if (ledger.length) out.push('*Mutasi saldo demo*', ...ledger.map((x) => `• ${x.type}: ${x.amount >= 0 ? '+' : ''}${rupiah(x.amount)} — ${x.note}`));
  if (!rows.length && !ledger.length) return 'Belum ada riwayat pesanan atau mutasi saldo demo.';
  return out.join('\n');
}

function ensureWallet(cust, store) {
  if (!Number.isFinite(Number(cust.demoBalance))) cust.demoBalance = 0;
  if (!cust.referralCode) cust.referralCode = createReferralCode(store);
  if (!cust.demoLevel) cust.demoLevel = 'REGULER';
  store.save();
}

function createReferralCode(store) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do { code = 'WS' + Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join(''); }
  while (Object.values(store.data.customers).some((x) => x.referralCode === code));
  return code;
}

function addWalletEntry(store, cust, type, amount, note) {
  store.data.walletLedger ||= [];
  store.data.walletLedger.push({ id: 'WL' + Date.now().toString(36).toUpperCase(), jid: cust.jid, type, amount, note, mode: 'DEMO', createdAt: new Date().toISOString() });
  if (store.data.walletLedger.length > 5000) store.data.walletLedger.splice(0, store.data.walletLedger.length - 5000);
  store.save();
}

function walletBalance(cust, store) {
  ensureWallet(cust, store);
  return `Saldo demo: *${rupiah(cust.demoBalance)}*\nLevel: ${cust.demoLevel}\nSaldo hanya simulasi, tidak bernilai uang dan tidak dapat ditarik.`;
}

function demoDeposit(cust, amountArg, store) {
  const amount = Number(String(amountArg || '').replace(/[^0-9]/g, ''));
  if (!Number.isSafeInteger(amount) || amount < 1000 || amount > 10000000) return 'Format: *deposit 50000* (Rp1.000–Rp10.000.000, simulasi).';
  ensureWallet(cust, store);
  cust.demoBalance += amount;
  addWalletEntry(store, cust, 'DEMO_DEPOSIT', amount, 'Simulasi saldo; bukan pembayaran sungguhan');
  store.log('wallet_demo', 'Demo wallet credited', { jid: cust.jid, amount });
  return `DEPOSIT DEMO BERHASIL\nSaldo simulasi bertambah ${rupiah(amount)}.\nSaldo sekarang: *${rupiah(cust.demoBalance)}*.\nTidak ada uang sungguhan diterima; saldo tidak dapat ditarik.`;
}

function demoTransfer(cust, codeArg, amountArg, store) {
  const code = String(codeArg || '').toUpperCase();
  const amount = Number(String(amountArg || '').replace(/[^0-9]/g, ''));
  if (!code || !Number.isSafeInteger(amount) || amount < 1000) return 'Format: *transfer KODE_REFERRAL 10000* (minimal Rp1.000 saldo demo).';
  ensureWallet(cust, store);
  if (cust.demoBalance < amount) return 'Saldo demo tidak cukup. Ketik *deposit 50000* untuk simulasi.';
  const receiver = Object.values(store.data.customers).find((x) => x.jid !== cust.jid && x.referralCode === code);
  if (!receiver) return 'Kode penerima tidak ditemukan. Minta penerima mengirim *referral*.';
  ensureWallet(receiver, store);
  cust.demoBalance -= amount; receiver.demoBalance += amount;
  addWalletEntry(store, cust, 'DEMO_TRANSFER_OUT', -amount, 'Transfer demo ke ' + code);
  addWalletEntry(store, receiver, 'DEMO_TRANSFER_IN', amount, 'Transfer demo dari pelanggan');
  store.log('wallet_demo', 'Demo wallet transfer', { amount });
  return `Transfer DEMO berhasil: ${rupiah(amount)} ke ${receiver.name || 'pelanggan'}.\nSaldo demo kamu: *${rupiah(cust.demoBalance)}*. Tidak ada uang sungguhan berpindah.`;
}

function referralInfo(cust, store) {
  ensureWallet(cust, store);
  const count = Object.values(store.data.customers).filter((x) => x.referredBy === cust.referralCode).length;
  return `*REFERRAL DEMO*\nKode kamu: *${cust.referralCode}*\nTeman mendaftar dengan: *daftar Nama KODE*\nReferral berhasil: ${count}\nBonus simulasi Rp1.000 untuk masing-masing pihak. Saldo tidak bernilai uang.`;
}

function requestLevel(cust, level, store) {
  ensureWallet(cust, store);
  if (cust.demoLevel === level) return `Akun kamu sudah ${level} (DEMO).`;
  cust.demoLevel = level; cust.levelUpdatedAt = new Date().toISOString();
  store.log('level_demo', 'Demo customer level changed', { jid: cust.jid, level }); store.save();
  return `Upgrade ${level} DEMO berhasil disimulasikan.\nLevel akun: *${level}*.\nBelum memberi harga khusus atau manfaat transaksi nyata.`;
}

function categoryList(store) {
  return ['*KATEGORI WAYLANSTORE*', ...CATEGORIES.filter((c) => c.enabled).map((c) => {
    const n = store.data.products.filter((p) => p.active && p.category === c.id).length;
    return `• ${c.label} (${n} produk) — ketik: ${c.id}`;
  }), '', 'Ketik *harga nama kategori* untuk melihat produk.'].join('\n');
}

function gameList(store) {
  const names = [...new Set(store.data.products.filter((p) => p.active && ['game','steam','playstation','xbox','nintendo','googleplay','razer'].includes(p.category)).map((p) => p.name))];
  return ['*TOP UP GAME & VOUCHER GAME*', ...names.slice(0, 60).map((n) => '• ' + n), '', 'Shortcut: *ml, ff, pubg, genshin, roblox, valo, cod, hok, aov*.', 'Ketik shortcut untuk melihat harga.'].join('\n');
}

function gameCommand(store, settings, cust, spec, args) {
  const [needle, category] = spec;
  const items = store.data.products.filter((p) => p.active && ['game','steam','playstation','xbox','nintendo','googleplay','razer'].includes(p.category)
    && (p.name + ' ' + p.sku + ' ' + p.category).toLowerCase().includes(needle));
  if (!args.length) return renderProducts(items, settings, `TOP UP ${needle.toUpperCase()}`);
  const sku = args[0].toUpperCase();
  const p = items.find((x) => x.sku.toUpperCase() === sku);
  if (!p) return renderProducts(items, settings, `TOP UP ${needle.toUpperCase()}`);
  return order(store, settings, cust, [sku, ...args.slice(1)]);
}

function renderProducts(items, settings, title) {
  if (!items.length) return `Belum ada produk ${title}. Katalog PunyaKios belum terhubung; produk contoh tidak menjamin ketersediaan.`;
  return [`*${title}*`, ...items.slice(0, 35).map((p) => `• *${p.sku}* — ${p.name}: ${rupiah(sellPrice(p, settings))}`), '', '_Harga contoh/DEMO. Produk dan harga resmi menunggu katalog PunyaKios._'].join('\n');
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
    '• *daftar Nama* — daftar pelanggan demo',
    '• *saldo* / *deposit 50000* — dompet demo',
    '• *transfer KODE_REFERRAL 10000* — transfer saldo demo',
    '• *referral* — kode referral demo',
    '• *reseller* / *vip* — simulasi upgrade level',
    '• *profil* / *riwayat*',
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
  const q = String(catArg || '').trim().toLowerCase();
  const aliases = { internet: 'data', kuota: 'data', listrik: 'pln', 'token listrik': 'pln', games: 'game', 'top up game': 'game', 'dompet digital': 'ewallet', wallet: 'ewallet', 'paket data': 'data' };
  const key = aliases[q] || q;
  const cat = key ? CATEGORIES.find((c) => c.id === key || c.label.toLowerCase() === key || c.label.toLowerCase().includes(key)) : null;
  const items = store.data.products.filter((p) => p.active && (!q || (cat ? p.category === cat.id : (p.category + ' ' + p.name + ' ' + p.sku).toLowerCase().includes(q))));
  if (!items.length) return q ? `Produk "${catArg}" belum tersedia. Katalog resmi PunyaKios belum terhubung.` : 'Belum ada produk aktif.';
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

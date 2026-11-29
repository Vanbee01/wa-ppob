// WAYLANSTORE catalog. Seed costs are placeholders until an approved supplier catalog is connected.
export const CATEGORIES = [
  { id: 'pulsa', label: 'Pulsa Reguler', enabled: true },
  { id: 'data', label: 'Paket Data', enabled: true },
  { id: 'sms', label: 'Paket SMS & Telepon', enabled: true },
  { id: 'pln', label: 'Token PLN Prabayar', enabled: true },
  { id: 'plnpost', label: 'PLN Pascabayar', enabled: true },
  { id: 'pdam', label: 'PDAM', enabled: true },
  { id: 'bpjs', label: 'BPJS', enabled: true },
  { id: 'telkom', label: 'Telkom & IndiHome', enabled: true },
  { id: 'tv', label: 'TV Kabel', enabled: true },
  { id: 'pgn', label: 'PGN Gas', enabled: true },
  { id: 'finance', label: 'Multifinance & Angsuran', enabled: true },
  { id: 'ewallet', label: 'Top Up E-Wallet', enabled: true },
  { id: 'voucher', label: 'Voucher Digital', enabled: true },
  { id: 'masaaktif', label: 'Masa Aktif', enabled: true },
  { id: 'game', label: 'Top Up Game', enabled: true },
  { id: 'steam', label: 'Steam Wallet', enabled: true },
  { id: 'playstation', label: 'PlayStation', enabled: true },
  { id: 'xbox', label: 'Xbox', enabled: true },
  { id: 'nintendo', label: 'Nintendo eShop', enabled: true },
  { id: 'googleplay', label: 'Google Play', enabled: true },
  { id: 'razer', label: 'Razer Gold', enabled: true },
];

export function defaultSettings() {
  return { botReplies: true, defaultMarginType: 'flat', defaultMargin: 1000, rateLimitPerMin: 12, welcome: '' };
}

const s = (sku, category, name, cost, targetHint = 'nomor/ID tujuan') => ({ sku, category, name, cost, marginType: 'default', margin: 0, active: true, targetHint, sample: true });

export function seedProducts() {
  return [
    s('PLS5','pulsa','Pulsa 5.000',5000,'nomor HP'), s('PLS10','pulsa','Pulsa 10.000',10000,'nomor HP'),
    s('PLS20','pulsa','Pulsa 20.000',20000,'nomor HP'), s('PLS25','pulsa','Pulsa 25.000',25000,'nomor HP'),
    s('PLS50','pulsa','Pulsa 50.000',50000,'nomor HP'), s('PLS100','pulsa','Pulsa 100.000',100000,'nomor HP'),
    s('DATA1','data','Paket Data 1GB',10000,'nomor HP'), s('DATA3','data','Paket Data 3GB',20000,'nomor HP'),
    s('DATA5','data','Paket Data 5GB',30000,'nomor HP'), s('DATA10','data','Paket Data 10GB',50000,'nomor HP'),
    s('SMS1','sms','Paket SMS',5000,'nomor HP'), s('TELP1','sms','Paket Telepon',10000,'nomor HP'),
    s('PLN20','pln','Token PLN 20.000',20000,'nomor meter 11-12 digit'), s('PLN50','pln','Token PLN 50.000',50000,'nomor meter 11-12 digit'),
    s('PLN100','pln','Token PLN 100.000',100000,'nomor meter 11-12 digit'), s('PLN200','pln','Token PLN 200.000',200000,'nomor meter 11-12 digit'),
    s('PLNPAS','plnpost','Tagihan PLN Pascabayar',100000,'ID pelanggan PLN'), s('PDAM01','pdam','Tagihan PDAM',100000,'ID pelanggan PDAM'),
    s('BPJS01','bpjs','Iuran BPJS Kesehatan',150000,'nomor peserta BPJS'), s('TELKOM1','telkom','Tagihan Telkom/IndiHome',250000,'ID pelanggan'),
    s('TVKBL1','tv','Tagihan TV Kabel',150000,'ID pelanggan'), s('PGN01','pgn','Tagihan PGN Gas',100000,'ID pelanggan'),
    s('FIN01','finance','Angsuran Multifinance',300000,'nomor kontrak pelanggan'),
    s('DANA10','ewallet','DANA 10.000',10000,'nomor HP'), s('DANA25','ewallet','DANA 25.000',25000,'nomor HP'),
    s('OVO10','ewallet','OVO 10.000',10000,'nomor HP'), s('GOPAY20','ewallet','GoPay 20.000',20000,'nomor HP'),
    s('SPAY20','ewallet','ShopeePay 20.000',20000,'nomor HP'), s('LINKAJA20','ewallet','LinkAja 20.000',20000,'nomor HP'),
    s('VCR100','voucher','Voucher Digital 100.000',100000,'nomor/akun tujuan'), s('AKTIF7','masaaktif','Masa Aktif 7 Hari',5000,'nomor HP'),
    s('ML86','game','Mobile Legends 86 Diamonds',22000,'User ID dan Zone ID'), s('ML172','game','Mobile Legends 172 Diamonds',44000,'User ID dan Zone ID'),
    s('FF70','game','Free Fire 70 Diamonds',10000,'Player ID'), s('FF140','game','Free Fire 140 Diamonds',20000,'Player ID'),
    s('PUBG60','game','PUBG Mobile 60 UC',15000,'Player ID'), s('ROB80','game','Roblox 80 Robux',18000,'Username/ID'),
    s('GEN60','game','Genshin Impact 60 Genesis Crystals',16000,'UID dan server'),
    s('VAL125','game','Valorant Points 125',20000,'Riot ID'), s('STEAM20','steam','Steam Wallet 20.000',22000,'Steam account'),
    s('PSN100','playstation','PlayStation Store 100.000',110000,'region/account'), s('XBOX100','xbox','Xbox Gift Card 100.000',110000,'region/account'),
    s('NINT100','nintendo','Nintendo eShop 100.000',110000,'region/account'), s('GP50','googleplay','Google Play 50.000',55000,'region/account'),
    s('RZR50','razer','Razer Gold 50.000',55000,'Razer account'),
  ];
}

export function sellPrice(product, settings) {
  const type = product.marginType === 'default' ? settings.defaultMarginType : product.marginType;
  const m = product.marginType === 'default' ? settings.defaultMargin : product.margin;
  const cost = Number(product.cost) || 0;
  const price = type === 'percent' ? Math.ceil(cost * (1 + m / 100)) : cost + m;
  return Math.max(price, 0);
}

export function validateProduct(p) {
  const errs = [];
  if (!/^[A-Za-z0-9-]{2,24}$/.test(p.sku || '')) errs.push('sku must be 2-24 chars A-Z 0-9 -');
  if (!CATEGORIES.some((c) => c.id === p.category)) errs.push('unknown category');
  if (!p.name || String(p.name).length > 80) errs.push('name required (max 80)');
  if (!(Number(p.cost) >= 0) || Number(p.cost) > 100_000_000) errs.push('cost invalid');
  if (!['default', 'flat', 'percent'].includes(p.marginType)) errs.push('marginType invalid');
  if (!Number.isFinite(Number(p.margin)) || Number(p.margin) < 0 || Number(p.margin) > 1_000_000) errs.push('margin invalid');
  return errs;
}

export const rupiah = (n) => 'Rp' + Number(n).toLocaleString('id-ID');

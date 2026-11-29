// SAMPLE catalog. Costs/prices below are placeholders, NOT supplier prices.
// Real costs must be entered by the admin after a supplier (PunyaKios) is approved.
export const CATEGORIES = [
  { id: 'pulsa', label: 'Pulsa', enabled: true },
  { id: 'data', label: 'Paket Data', enabled: true },
  { id: 'pln', label: 'Token PLN', enabled: true },
  { id: 'ewallet', label: 'E-Wallet', enabled: true },
  { id: 'game', label: 'Voucher Game', enabled: true },
  { id: 'tagihan', label: 'Tagihan (segera hadir)', enabled: false },
];

export function defaultSettings() {
  return { botReplies: true, defaultMarginType: 'flat', defaultMargin: 1000, rateLimitPerMin: 12, welcome: '' };
}

const s = (sku, category, name, cost, targetHint) => ({ sku, category, name, cost, marginType: 'default', margin: 0, active: true, targetHint, sample: true });

export function seedProducts() {
  return [
    s('PLS5', 'pulsa', 'Pulsa 5.000', 5000, 'nomor HP'),
    s('PLS10', 'pulsa', 'Pulsa 10.000', 10000, 'nomor HP'),
    s('PLS25', 'pulsa', 'Pulsa 25.000', 25000, 'nomor HP'),
    s('DATA3', 'data', 'Data 3GB 30 hari', 20000, 'nomor HP'),
    s('DATA10', 'data', 'Data 10GB 30 hari', 50000, 'nomor HP'),
    s('PLN20', 'pln', 'Token PLN 20.000', 20000, 'nomor meter'),
    s('PLN50', 'pln', 'Token PLN 50.000', 50000, 'nomor meter'),
    s('EW-DANA25', 'ewallet', 'Saldo DANA 25.000', 25000, 'nomor HP'),
    s('EW-GOPAY50', 'ewallet', 'Saldo GoPay 50.000', 50000, 'nomor HP'),
    s('GM-ML86', 'game', 'Mobile Legends 86 Diamonds', 22000, 'ID (Zone)'),
    s('GM-FF70', 'game', 'Free Fire 70 Diamonds', 10000, 'ID pemain'),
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

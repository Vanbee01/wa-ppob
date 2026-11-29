let csrf = '';
const $ = (s) => document.querySelector(s);
const TABS = ['Overview', 'Transactions', 'Customers', 'Products', 'Integrations', 'Settings', 'Activity'];
let tab = 'Overview', timer;

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e[k] = v;
  }
  for (const k of kids.flat()) e.append(k instanceof Node ? k : document.createTextNode(k ?? ''));
  return e;
}
async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, { method, headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { showLogin(); throw new Error('unauthorized'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const fmtTime = (t) => (t ? new Date(t).toLocaleString() : '—');
const rp = (n) => 'Rp' + Number(n).toLocaleString('id-ID');
const badge = (t, cls = '') => h('span', { className: 'badge ' + cls }, t);
const table = (head, rows) => h('div', { className: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))))));
const card = (title, ...kids) => h('div', { className: 'card' }, h('h3', {}, title), ...kids);

function showLogin() { $('#app').hidden = true; $('#login').hidden = false; clearInterval(timer); }
function showApp() {
  $('#login').hidden = true; $('#app').hidden = false;
  $('#nav').replaceChildren(...TABS.map((t) => h('button', { className: t === tab ? 'on' : '', onclick: () => { tab = t; showApp(); } }, h('span',{className:'nav-icon'},({Overview:'◫',Transactions:'↗',Customers:'♙',Products:'▦',Integrations:'⌘',Settings:'⚙',Activity:'◷'})[t]), h('span',{},t), t==='Overview'?badge('LIVE','ok'):'')));
  $('#pageTitle').textContent = tab === 'Overview' ? 'Dashboard overview' : tab;
  render(); clearInterval(timer); timer = setInterval(() => { if (tab === 'Overview' || tab === 'Integrations' || tab === 'Activity') render(); }, 5000);
}
async function render() {
  const v = $('#view');
  try {
    const node = await views[tab]();
    if (document.activeElement && v.contains(document.activeElement) && ['INPUT', 'SELECT'].includes(document.activeElement.tagName)) return;
    v.replaceChildren(node);
  } catch (e) { if (e.message !== 'unauthorized') v.replaceChildren(h('p', { className: 'err' }, e.message)); }
}
const waBadge = (w) => w.verified ? badge('VERIFIED (inbound + reply seen)', 'ok') : w.socketOpen ? badge('Socket open — NOT verified yet', 'warn') : badge(w.state.toUpperCase(), w.state === 'qr' ? 'warn' : 'bad');

const views = {
  async Overview() {
    const o = await api('/overview');
    const stat = (l, v) => h('div', { className: 'card stat' }, h('b', {}, v), l);
    const metrics=[['Total orders',o.totals.orders,'↗','All time'],['Orders today',o.totals.last24h,'◷','Last 24 hours'],['Customers',o.totals.customers,'♙','Registered users'],['Active products',o.totals.activeProducts,'▦','Available catalog']];
    const bars=Array.from({length:7},(_,i)=>{const n=o.recent.filter(x=>new Date(x.createdAt||Date.now()).getDay()===i).length;return h('div',{className:'chart-col'},h('div',{className:'chart-bar',style:`height:${Math.max(8,n*22+8)}px`}),h('small',{},['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][i]));});
    return h('div',{className:'dashboard-grid'},
      h('div',{className:'dashboard-primary'},
        h('div',{className:'welcome-row'},h('div',{},h('h2',{},'Welcome back 👋'),h('p',{className:'muted'},'Here is what is happening with your store today.')),badge('DEMO DATA','warn')),
        h('div',{className:'metric-grid'},metrics.map(([label,value,ico,sub])=>h('div',{className:'metric-card'},h('div',{className:'metric-top'},h('span',{},label),h('span',{className:'metric-icon'},ico)),h('strong',{},value),h('small',{},sub)))),
        h('div',{className:'panel chart-panel'},h('div',{className:'panel-heading'},h('div',{},h('h3',{},'Order activity'),h('p',{className:'muted'},'Recent order distribution · demo data')),badge('LAST 7 DAYS')),h('div',{className:'chart-area'},bars),h('div',{className:'chart-foot'},h('span',{},'Orders recorded'),h('b',{},o.totals.orders+' total'))),
        h('div',{className:'panel'},h('div',{className:'panel-heading'},h('h3',{},'Recent transactions'),h('button',{className:'text-btn',onclick:()=>{tab='Transactions';showApp();}},'View all →')),table(['ORDER ID','PRODUCT','STATUS'],o.recent.map(r=>[r.id,r.productName,badge(r.status,'warn')])))),
      h('aside',{className:'dashboard-rail'},
        h('div',{className:'balance-card'},h('div',{className:'balance-head'},h('span',{},'STORE REVENUE'),badge('DEMO','warn')),h('p',{},'Real revenue'),h('strong',{},rp(o.realRevenue)),h('small',{},'No payment gateway connected')),
        h('div',{className:'panel quick-panel'},h('h3',{},'Quick overview'),h('div',{className:'quick-line'},h('span',{},'Pending orders'),h('b',{},o.pendingDemo)),h('div',{className:'quick-line'},h('span',{},'Active products'),h('b',{},o.totals.activeProducts)),h('div',{className:'quick-line'},h('span',{},'Customers'),h('b',{},o.totals.customers))),
        h('div',{className:'panel status-panel'},h('div',{className:'panel-heading'},h('h3',{},'WhatsApp status'),waBadge(o.whatsapp)),h('p',{className:'muted'},'Last inbound'),h('b',{},fmtTime(o.whatsapp.lastInboundAt)),h('p',{className:'muted'},'Last reply'),h('b',{},fmtTime(o.whatsapp.lastOutboundAt)),h('p',{className:'muted'},'Verification only occurs after a real inbound message receives a reply.')),
        h('div',{className:'panel shortcut-panel'},h('h3',{},'Quick actions'),...['Transactions','Customers','Products','Integrations'].map(t=>h('button',{className:'shortcut',onclick:()=>{tab=t;showApp();}},t+'  →'))))
    );
  },
  async Transactions() {
    const { orders } = await api('/transactions');
    return card('Transactions (all DEMO — none paid or fulfilled)', table(['ID', 'Time', 'Customer', 'Product', 'Target', 'Price', 'Status', 'Payment', 'Fulfillment', ''],
      orders.map((o) => [o.id, fmtTime(o.createdAt), o.customer, o.productName, o.target, rp(o.price), badge(o.status, 'warn'), o.payment, o.fulfillment,
        o.status === 'DEMO_PENDING' ? h('button', { className: 'danger', onclick: async () => { const reason = prompt('Alasan pembatalan untuk diberitahukan ke pelanggan:', 'ID/nomor tujuan perlu diperiksa'); if (reason === null) return; await api(`/transactions/${o.id}/cancel`, 'POST', { reason }); render(); } }, 'Cancel') : ''])));
  },
  async Customers() {
    const { customers } = await api('/customers');
    return card('Customers', table(['Phone', 'Name', 'Messages', 'Orders', 'Last seen', ''],
      customers.map((c) => [c.phone, c.name, c.messages, c.orders, fmtTime(c.lastSeen), h('button', { className: c.blocked ? '' : 'danger', onclick: async () => { await api(`/customers/${encodeURIComponent(c.id)}/block`, 'POST', { blocked: !c.blocked }); render(); } }, c.blocked ? 'Unblock' : 'Block')])));
  },
  async Products() {
    const { products, categories, settings } = await api('/products');
    const rows = products.map((p) => {
      const f = { cost: h('input', { type: 'number', value: p.cost, min: 0, size: 8 }), mt: h('select', {}, ['default', 'flat', 'percent'].map((x) => h('option', { value: x, selected: x === p.marginType }, x))), m: h('input', { type: 'number', value: p.margin, min: 0, size: 6 }), a: h('input', { type: 'checkbox', checked: p.active }) };
      return [p.sku, categories.find((c) => c.id === p.category)?.label, p.name + (p.sample ? ' (sample)' : ''), f.cost, f.mt, f.m, rp(p.price) + ` (+${rp(p.profit)})`, f.a,
        h('button', { onclick: async () => { try { await api('/products/' + p.sku, 'PUT', { ...p, cost: +f.cost.value, marginType: f.mt.value, margin: +f.m.value, active: f.a.checked }); render(); } catch (e) { alert(e.message); } } }, 'Save')];
    });
    const nf = { sku: h('input', { placeholder: 'SKU' }), cat: h('select', {}, categories.map((c) => h('option', { value: c.id }, c.label))), name: h('input', { placeholder: 'Name' }), cost: h('input', { type: 'number', placeholder: 'Cost' }) };
    return h('div', {},
      card('Products, pricing & margins', h('p', { className: 'muted' }, `Default margin: ${settings.defaultMarginType === 'flat' ? rp(settings.defaultMargin) : settings.defaultMargin + '%'}. Items marked "sample" use placeholder costs, not supplier prices.`),
        table(['SKU', 'Category', 'Name', 'Cost', 'Margin type', 'Margin', 'Sell price (profit)', 'Active', ''], rows)),
      card('Add product', h('div', { className: 'row' }, nf.sku, nf.cat, nf.name, nf.cost, h('button', { onclick: async () => { try { await api('/products/' + nf.sku.value, 'PUT', { category: nf.cat.value, name: nf.name.value, cost: +nf.cost.value, marginType: 'default', margin: 0, active: true }); render(); } catch (e) { alert(e.message); } } }, 'Add'))));
  },
  async Integrations() {
    const i = await api('/integrations'); const w = i.whatsapp;
    const qr = w.state === 'qr' ? (await api('/whatsapp/qr')).qr : null;
    const act = (p, label, cls) => h('button', { className: cls || '', onclick: async () => { if (cls === 'danger' && !confirm('This unlinks the WhatsApp session and deletes stored credentials. Continue?')) return; await api(p, 'POST'); setTimeout(render, 800); } }, label);
    return h('div', {},
      card('WhatsApp (Baileys, unofficial)', h('p', {}, waBadge(w), ' paired credentials stored: ', w.paired ? 'yes' : 'no'),
        h('p', { className: 'err' }, i.whatsapp.risk),
        h('p', { className: 'muted' }, `last inbound ${fmtTime(w.lastInboundAt)} · last reply ${fmtTime(w.lastOutboundAt)} · retries ${w.retries}` + (w.lastClose ? ` · last close code ${w.lastClose.code}` : '') + (w.lastError ? ` · error: ${w.lastError}` : '')),
        qr ? h('div', {}, h('img', { className: 'qr', src: qr, alt: 'WhatsApp pairing QR' }), h('p', {}, 'WhatsApp Business → Settings → Linked devices → Link a device.')) : '',
        h('div', { className: 'row' }, act('/whatsapp/start', 'Start / show QR'), act('/whatsapp/restart', 'Restart'), act('/whatsapp/logout', 'Logout & delete session', 'danger')),
        h('p', { className: 'muted' }, 'Auth path: ' + w.authDir + '. ' + w.persistentHint + '. "Verified" appears only after a real customer message was received and answered.')),
      card('PunyaKios (supplier)', badge(i.punyakios.status, 'warn'), h('p', {}, i.punyakios.note)),
      card('Payment', badge(i.payment.status, 'warn'), h('p', {}, i.payment.note)));
  },
  async Settings() {
    const { settings: s, storeName, warnings } = await api('/settings');
    const f = { r: h('input', { type: 'checkbox', checked: s.botReplies }), t: h('select', {}, ['flat', 'percent'].map((x) => h('option', { value: x, selected: x === s.defaultMarginType }, x))), m: h('input', { type: 'number', value: s.defaultMargin }), l: h('input', { type: 'number', value: s.rateLimitPerMin }), w: h('input', { value: s.welcome, size: 50, maxLength: 300 }) };
    const lab = (t, el) => h('p', {}, h('label', {}, t + ' '), el);
    return h('div', {}, card('Settings — ' + storeName, lab('Bot replies to inbound messages', f.r), lab('Default margin type', f.t), lab('Default margin', f.m), lab('Max messages/min per customer', f.l), lab('Custom welcome text', f.w),
      h('button', { onclick: async () => { try { await api('/settings', 'PUT', { botReplies: f.r.checked, defaultMarginType: f.t.value, defaultMargin: +f.m.value, rateLimitPerMin: +f.l.value, welcome: f.w.value }); alert('Saved'); } catch (e) { alert(e.message); } } }, 'Save')),
      warnings.length ? card('Configuration warnings', h('ul', {}, warnings.map((x) => h('li', {}, x)))) : '');
  },
  async Activity() {
    const { activity } = await api('/activity');
    return card('Activity log', table(['Time', 'Type', 'Message'], activity.map((a) => [fmtTime(a.at), a.type, a.message])));
  },
};

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const fd = new FormData(e.target);
  const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(fd)) });
  const j = await r.json();
  if (!r.ok) { $('#loginErr').textContent = j.error; return; }
  csrf = j.csrf; e.target.reset(); $('#loginErr').textContent = ''; showApp();
});
const doLogout=async()=>{await fetch('/api/logout',{method:'POST'});showLogin();}; $('#logout').addEventListener('click',doLogout); $('#logoutTop').addEventListener('click',doLogout);
(async () => {
  const s = await (await fetch('/api/session')).json();
  if (s.authenticated) { csrf = s.csrf; showApp(); } else { showLogin(); if (s.adminEnabled === false) $('#loginErr').textContent = 'Admin login disabled: ADMIN_PASSWORD is not set on the server.'; }
})();

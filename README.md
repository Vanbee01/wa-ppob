# WAYLANSTORE WhatsApp PPOB

Node.js bot + admin dashboard for selling pulsa, data, PLN token, e-wallet and game vouchers over WhatsApp, using **Baileys** linked to an existing WhatsApp Business number (QR pairing). No Meta Cloud API, no new number.

## Status: DEMO / PENDING

- PunyaKios is under review; no API keys exist. **No supplier or payment API is called and no endpoint is invented.**
- Customer orders are recorded as `DEMO_PENDING` with payment `NOT_PAID` and fulfillment `NOT_FULFILLED`. Nothing is ever marked paid or delivered. Admin can only cancel demo orders.
- Seed product costs are **placeholders**, not supplier prices. Bills (tagihan) is listed as "coming soon", disabled.

## WARNING: account restriction risk

Baileys is an **unofficial** WhatsApp Web client. WhatsApp can restrict or permanently ban numbers that use unofficial automation, with no recourse. Mitigations built in: the bot only **replies to inbound** customer direct messages (no groups, no broadcasts, no API to message arbitrary numbers), per-customer rate limit, blocklist, and a switch to disable replies. You accept the risk by using it. Consider the official WhatsApp Business Platform for production.

## Features

Dashboard (`/`): Overview, Transactions, Customers, Products (pricing/margins: flat or percent, default or per product), Integrations (WhatsApp QR pairing, start/restart/logout, PunyaKios and payment status), Settings, Activity log.

Customer commands: `menu`, `harga [kategori]`, `beli <KODE> <tujuan>`, `status <ID>`.

Health: `GET /health` (public, no secrets) returns process status and WhatsApp state. HTTP 200 means the process is up, not that WhatsApp is connected. `verified: true` appears only after a real inbound message was received and answered in the current process.

Logs: JSON to stdout (pino), visible in Railway logs; business events in the dashboard Activity log. Cookies are not logged.

## Security

Admin login with `ADMIN_PASSWORD` (>= 12 chars, otherwise login disabled), timing-safe compare, login throttling (8 failures / 15 min / IP), HMAC-signed HttpOnly SameSite=Strict session cookie (Secure in production, 8h), CSRF token on all writes, Helmet + strict CSP. Customer numbers are masked in the dashboard. Secrets live only in env vars; the WhatsApp auth folder grants full control of the account, so keep it on a private volume.

## Run locally

```
npm install
cp .env.example .env   # fill ADMIN_PASSWORD and SESSION_SECRET, set DATA_DIR=./data
export $(grep -v '^#' .env | xargs) && npm start
npm test && npm run build
```

## Deploy on Railway

1. Service `waylanstore-bot` deploys this repo (`main`), start command `npm start`, healthcheck `/health`.
2. Variables: `ADMIN_PASSWORD`, `SESSION_SECRET`, `DATA_DIR=/data`, `NODE_ENV=production`.
3. **Volume**: attach a volume to the service mounted at `/data`. Without it, the WhatsApp session and database vanish on each deploy and you must re-scan. Keep a single replica (a WhatsApp session can only be linked to one running instance).
4. Generate a public domain, open it, log in, go to Integrations, press **Start / show QR**, then scan: WhatsApp Business > Linked devices > Link a device.
5. Test: from another phone send `menu` to the business number and confirm a reply. Only then treat the integration as working.

Reconnect: on connection loss the client retries with exponential backoff (max 60s); a phone-side logout deletes stored credentials and requires re-pairing. After a restart, a paired session reconnects automatically.

## Next steps (after PunyaKios approval)

Add credentials as env vars, implement the supplier client against the official docs, add real payment confirmation, and only then introduce paid/fulfilled states.

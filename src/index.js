import fs from 'node:fs';
import pino from 'pino';
import { loadConfig } from './config.js';
import { Store } from './store.js';
import { WhatsApp } from './whatsapp.js';
import { createServer } from './server.js';

const config = loadConfig();
const logger = pino({ level: config.logLevel, redact: ['req.headers.cookie', 'password'] });
fs.mkdirSync(config.dataDir, { recursive: true });
const store = new Store(config.dataDir);
const wa = new WhatsApp({ config, store, logger });
config.warnings.forEach((w) => logger.warn(w));
store.log('system', 'App started in DEMO mode');

const app = createServer({ config, store, wa, logger });
const server = app.listen(config.port, '0.0.0.0', () => {
  logger.info(`WAYLANSTORE listening on :${config.port}, data dir ${config.dataDir}`);
  if (config.waAutoStart && fs.existsSync(`${config.authDir}/creds.json`)) wa.start();
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => { await wa.stop(); store.flush(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); });
}
process.on('unhandledRejection', (e) => logger.error({ err: String(e) }, 'unhandledRejection'));

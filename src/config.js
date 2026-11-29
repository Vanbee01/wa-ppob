import path from 'node:path';
import crypto from 'node:crypto';

export function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || './data');
  const warnings = [];
  let sessionSecret = env.SESSION_SECRET || '';
  if (sessionSecret.length < 32) {
    if (sessionSecret) warnings.push('SESSION_SECRET is shorter than 32 chars; ignoring it.');
    else warnings.push('SESSION_SECRET not set; using a random one (admin sessions reset on every restart).');
    sessionSecret = crypto.randomBytes(32).toString('hex');
  }
  const adminPassword = env.ADMIN_PASSWORD || '';
  const adminEnabled = adminPassword.length >= 12;
  if (!adminEnabled) warnings.push('ADMIN_PASSWORD missing or shorter than 12 chars: admin login is DISABLED.');
  return {
    port: Number(env.PORT) || 8080,
    dataDir,
    authDir: path.join(dataDir, 'wa-auth'),
    isProd: env.NODE_ENV === 'production',
    adminUser: env.ADMIN_USERNAME || 'admin',
    adminPassword,
    adminEnabled,
    sessionSecret,
    waAutoStart: (env.WA_AUTO_START ?? 'true') !== 'false',
    storeName: env.STORE_NAME || 'WAYLANSTORE',
    logLevel: env.LOG_LEVEL || 'info',
    warnings,
  };
}

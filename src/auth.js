import crypto from 'node:crypto';

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
export const safeEqual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

const TTL = 8 * 3600 * 1000;

export function createAuth(config) {
  const sign = (p) => crypto.createHmac('sha256', config.sessionSecret).update(p).digest('base64url');
  const attempts = new Map();

  function issue() {
    const csrf = crypto.randomBytes(16).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ exp: Date.now() + TTL, csrf })).toString('base64url');
    return { cookie: payload + '.' + sign(payload), csrf };
  }
  function parse(req) {
    const raw = /(?:^|;\s*)ws_session=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    if (!raw) return null;
    const [payload, sig] = raw.split('.');
    if (!payload || !sig || !safeEqual(sig, sign(payload))) return null;
    try {
      const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
      return d.exp > Date.now() ? d : null;
    } catch { return null; }
  }
  function throttled(ip) {
    const now = Date.now();
    const a = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60_000);
    attempts.set(ip, a);
    return a.length >= 8;
  }
  function fail(ip) { attempts.get(ip)?.push(Date.now()) ?? attempts.set(ip, [Date.now()]); }

  return {
    throttled, fail, issue,
    check(user, pass) {
      // evaluate both to keep timing uniform
      const u = safeEqual(user || '', config.adminUser);
      const p = safeEqual(pass || '', config.adminPassword);
      return u && p;
    },
    cookieHeader(value, maxAge) {
      return `ws_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${config.isProd ? '; Secure' : ''}`;
    },
    // middleware for /api (except login)
    require(req, res, next) {
      const s = parse(req);
      if (!s) return res.status(401).json({ error: 'unauthorized' });
      if (!['GET', 'HEAD'].includes(req.method) && !safeEqual(req.get('x-csrf-token') || '', s.csrf)) {
        return res.status(403).json({ error: 'bad csrf token' });
      }
      req.session = s;
      next();
    },
    session: parse,
  };
}

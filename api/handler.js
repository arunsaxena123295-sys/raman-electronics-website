/**
 * Vercel Node.js Serverless API handler for Raman Weightronics / Vanguard Catalog.
 * Supports:
 *  - GET  /api/content         (reads Upstash/KV REST override if configured, else static data/site-content.json)
 *  - PUT  /api/content         (authenticated admin -> persists to Upstash/KV REST)
 *  - POST /api/login           (verifies ADMIN_USERNAME / ADMIN_PASSWORD -> signed HttpOnly cookie)
 *  - GET  /api/session         (verifies signed HttpOnly session cookie)
 *  - POST /api/logout          (clears session cookie)
 *  - POST /api/upload          (authenticated admin -> stores image in Upstash/KV REST, serves at /api/uploads/<id>)
 *  - GET  /api/uploads/<id>    (serves uploaded image binary from Upstash/KV REST)
 *  - POST /api/change-password (guides admin to update ADMIN_PASSWORD in Vercel Dashboard env vars)
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const COOKIE_NAME = 'vg_admin_session';
const KV_CONTENT_KEY = 'site:content';
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(body);
}

function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function timingSafeEqualStr(a, b) {
  const ha = crypto.createHash('sha256').update(String(a || '')).digest();
  const hb = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function signSessionToken(username, secret) {
  const exp = Date.now() + 12 * 3600 * 1000;
  const payloadStr = Buffer.from(JSON.stringify({ username, exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payloadStr).digest('base64url');
  return `${payloadStr}.${sig}`;
}

function verifySessionToken(req) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return null;
  const token = getCookie(req, COOKIE_NAME);
  if (!token || !token.includes('.')) return null;

  const dotIdx = token.indexOf('.');
  const payloadStr = token.slice(0, dotIdx);
  const sigStr = token.slice(dotIdx + 1);
  if (!payloadStr || !sigStr) return null;

  try {
    const expectedSig = crypto.createHmac('sha256', secret).update(payloadStr).digest();
    const actualSig = Buffer.from(sigStr, 'base64url');
    if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(payloadStr, 'base64url').toString('utf8'));
    if (!payload.username || !payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function getRedisConfig() {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
  if (!url || !token) return null;
  return { url, token };
}

async function redisGet(key) {
  const cfg = getRedisConfig();
  if (!cfg) return null;
  const resp = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${cfg.token}` }
  });
  if (!resp.ok) {
    throw new Error(`Redis GET failed (${resp.status})`);
  }
  const data = await resp.json();
  return data ? data.result : null;
}

async function redisSet(key, value) {
  const cfg = getRedisConfig();
  if (!cfg) return false;
  const resp = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(['SET', key, value])
  });
  if (!resp.ok) {
    throw new Error(`Redis SET failed (${resp.status})`);
  }
  return true;
}

function readStaticContent() {
  const candidates = [
    path.join(process.cwd(), 'data', 'site-content.json'),
    path.resolve(__dirname, '..', 'data', 'site-content.json')
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf8');
    }
  }
  return null;
}

async function readRequestText(req, maxBytes = MAX_BODY_BYTES) {
  if (typeof req.body === 'string') return req.body;
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return JSON.stringify(req.body);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('PayloadTooLarge');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function getCookieFlags(req) {
  const isHttps = req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL === '1';
  return `HttpOnly; ${isHttps ? 'Secure; ' : ''}SameSite=Lax; Path=/`;
}

module.exports = async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const routeFromQuery = urlObj.searchParams.get('route');
    const routeFromPath = urlObj.pathname.replace(/^\/api\/?/, '');
    const rawRoute = routeFromQuery !== null ? routeFromQuery : routeFromPath === 'handler' ? '' : routeFromPath;
    const route = rawRoute.replace(/^\/+|\/+$/g, '');
    const routeParts = route ? route.split('/') : [];
    const method = (req.method || 'GET').toUpperCase();

    // 1. GET /api/content
    if (route === 'content' && method === 'GET') {
      if (getRedisConfig()) {
        try {
          const stored = await redisGet(KV_CONTENT_KEY);
          if (stored) {
            return sendJson(res, 200, typeof stored === 'string' ? stored : JSON.stringify(stored));
          }
        } catch (err) {
          console.error('Failed reading content from Redis:', err);
        }
      }
      const raw = readStaticContent();
      if (!raw) return sendJson(res, 404, { error: 'Content not found' });
      return sendJson(res, 200, raw);
    }

    // 2. PUT /api/content
    if (route === 'content' && method === 'PUT') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Authentication required' });
      if (!getRedisConfig()) {
        return sendJson(res, 503, {
          error:
            'Configure KV_REST_API_URL & KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN) in Vercel Environment Variables to save online edits.'
        });
      }
      const bodyText = await readRequestText(req);
      let parsed;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
      if (!parsed || !parsed.company || !parsed.blocks || !parsed.categories || !parsed.products) {
        return sendJson(res, 400, { error: 'Invalid content schema' });
      }
      await redisSet(KV_CONTENT_KEY, JSON.stringify(parsed));
      return sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
    }

    // 3. POST /api/login
    if (route === 'login' && method === 'POST') {
      const adminUser = process.env.ADMIN_USERNAME;
      const adminPass = process.env.ADMIN_PASSWORD;
      const sessionSecret = process.env.SESSION_SECRET;
      if (!adminUser || !adminPass || !sessionSecret) {
        return sendJson(res, 503, {
          error:
            'Vercel admin authentication is not configured. Set ADMIN_USERNAME, ADMIN_PASSWORD, and SESSION_SECRET in Vercel Project Settings -> Environment Variables.'
        });
      }
      const bodyText = await readRequestText(req, 65536);
      let creds = {};
      try {
        creds = JSON.parse(bodyText || '{}');
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
      const userOk = timingSafeEqualStr(String(creds.username || '').trim(), adminUser);
      const passOk = timingSafeEqualStr(String(creds.password || ''), adminPass);
      if (!userOk || !passOk) {
        return sendJson(res, 401, { error: 'Invalid username or password' });
      }
      const token = signSessionToken(adminUser, sessionSecret);
      return sendJson(
        res,
        200,
        { authenticated: true, username: adminUser },
        {
          'Set-Cookie': `${COOKIE_NAME}=${encodeURIComponent(token)}; ${getCookieFlags(req)}; Max-Age=43200`
        }
      );
    }

    // 4. GET /api/session
    if (route === 'session' && method === 'GET') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 200, { authenticated: false });
      return sendJson(res, 200, { authenticated: true, username: sess.username });
    }

    // 5. POST /api/logout
    if (route === 'logout' && method === 'POST') {
      return sendJson(
        res,
        200,
        { ok: true },
        {
          'Set-Cookie': `${COOKIE_NAME}=; ${getCookieFlags(req)}; Max-Age=0`
        }
      );
    }

    // 6. POST /api/upload
    if (route === 'upload' && method === 'POST') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Authentication required' });
      if (!getRedisConfig()) {
        return sendJson(res, 503, {
          error:
            'Configure KV_REST_API_URL & KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN) in Vercel Environment Variables to store uploaded images.'
        });
      }
      const bodyText = await readRequestText(req);
      let payload = {};
      try {
        payload = JSON.parse(bodyText || '{}');
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
      const m = /^data:(image\/(?:png|jpeg|jpg|webp|svg\+xml));base64,(.+)$/.exec(payload.dataUrl || '');
      if (!m) {
        return sendJson(res, 400, { error: 'Unsupported image format. Allowed: PNG, JPEG, WebP, SVG' });
      }
      const mime = m[1] === 'image/jpg' ? 'image/jpeg' : m[1];
      const buf = Buffer.from(m[2], 'base64');
      if (buf.length > MAX_UPLOAD_BYTES) {
        return sendJson(res, 413, { error: 'Image exceeds 3 MB Vercel upload limit' });
      }
      const id = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      await redisSet(`upload:${id}`, JSON.stringify({ contentType: mime, dataBase64: buf.toString('base64') }));
      return sendJson(res, 200, { ok: true, url: `/api/uploads/${id}` });
    }

    // 7. GET /api/uploads/<id>
    if (routeParts[0] === 'uploads' && routeParts[1] && method === 'GET') {
      if (!getRedisConfig()) {
        res.statusCode = 404;
        return res.end('Not Found');
      }
      const raw = await redisGet(`upload:${routeParts[1]}`);
      if (!raw) {
        res.statusCode = 404;
        return res.end('Not Found');
      }
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const buf = Buffer.from(parsed.dataBase64, 'base64');
      res.statusCode = 200;
      res.setHeader('Content-Type', parsed.contentType || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.end(buf);
    }

    // 8. POST /api/change-password
    if (route === 'change-password' && method === 'POST') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Authentication required' });
      return sendJson(res, 400, {
        error: 'On Vercel, update ADMIN_PASSWORD directly in Vercel Dashboard -> Project Settings -> Environment Variables.'
      });
    }

    return sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    console.error('Vercel API error:', err);
    if (err && err.statusCode === 413) {
      return sendJson(res, 413, { error: 'Request payload too large' });
    }
    return sendJson(res, 500, { error: 'Internal Server Error' });
  }
};

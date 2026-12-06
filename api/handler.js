/**
 * Vercel Node.js Serverless API handler for Raman Weightronics / Vanguard Catalog.
 * Persistence backends (checked in order):
 *  1. Upstash / Vercel KV Redis REST (KV_REST_API_URL + KV_REST_API_TOKEN or UPSTASH_REDIS_REST_*)
 *  2. GitHub Repository Contents API (GITHUB_TOKEN + GITHUB_REPO, optional GITHUB_BRANCH default 'main')
 *  3. Bundled static data/site-content.json fallback for read-only GET /api/content
 *
 * Auth env vars required for online admin login:
 *  - ADMIN_USERNAME, ADMIN_PASSWORD, SESSION_SECRET
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const COOKIE_NAME = 'vg_admin_session';
const KV_CONTENT_KEY = 'site:content';
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const DEFAULT_GITHUB_REPO = 'arunsaxena123295-sys/raman-electronics-website';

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

function getSessionSecret() {
  const explicit = String(process.env.SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const u = String(process.env.ADMIN_USERNAME || '').trim();
  const p = String(process.env.ADMIN_PASSWORD || '');
  if (!u || !p) return '';
  return crypto.createHash('sha256').update(`vg-admin-session-v1:${u}:${p}`).digest('hex');
}

function signSessionToken(username, secret) {
  const exp = Date.now() + 12 * 3600 * 1000;
  const payloadStr = Buffer.from(JSON.stringify({ username, exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payloadStr).digest('base64url');
  return `${payloadStr}.${sig}`;
}

function verifySessionToken(req) {
  const secret = getSessionSecret();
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

/* --------------------------------------------------------------------------
   Storage Backend 1: Upstash / Vercel KV Redis REST
   -------------------------------------------------------------------------- */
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

/* --------------------------------------------------------------------------
   Storage Backend 2: GitHub Repository Contents API
   -------------------------------------------------------------------------- */
function getGithubConfig() {
  const token = (process.env.GITHUB_TOKEN || '').trim();
  if (!token) return null;
  const repo = (process.env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');
  const branch = (process.env.GITHUB_BRANCH || 'main').trim();
  return { token, repo, branch };
}

function githubHeaders(token, accept = 'application/vnd.github+json') {
  return {
    Authorization: `Bearer ${token}`,
    Accept: accept,
    'User-Agent': 'Raman-Weightronics-Vercel-CMS',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

async function githubGetFile(filePath) {
  const cfg = getGithubConfig();
  if (!cfg) return null;
  const apiUrl = `https://api.github.com/repos/${cfg.repo}/contents/${filePath}?ref=${encodeURIComponent(cfg.branch)}`;
  const resp = await fetch(apiUrl, { headers: githubHeaders(cfg.token) });
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error(`GitHub GET failed (${resp.status})`);
  const data = await resp.json();
  if (!data || !data.content) return null;
  const buf = Buffer.from(String(data.content).replace(/\n/g, ''), 'base64');
  return { sha: data.sha, buffer: buf, text: buf.toString('utf8') };
}

async function githubPutFile(filePath, contentBuffer, commitMessage) {
  const cfg = getGithubConfig();
  if (!cfg) return false;
  const apiUrl = `https://api.github.com/repos/${cfg.repo}/contents/${filePath}`;

  let existingSha = null;
  const headResp = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.branch)}`, {
    headers: githubHeaders(cfg.token)
  });
  if (headResp.ok) {
    const existing = await headResp.json();
    existingSha = existing && existing.sha ? existing.sha : null;
  }

  const body = {
    message: commitMessage,
    content: contentBuffer.toString('base64'),
    branch: cfg.branch
  };
  if (existingSha) body.sha = existingSha;

  const putResp = await fetch(apiUrl, {
    method: 'PUT',
    headers: {
      ...githubHeaders(cfg.token),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  if (!putResp.ok) {
    const errText = await putResp.text().catch(() => '');
    throw new Error(`GitHub PUT failed (${putResp.status}): ${errText.slice(0, 180)}`);
  }
  return true;
}

/* --------------------------------------------------------------------------
   Helpers
   -------------------------------------------------------------------------- */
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

function sanitizeExt(mime) {
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/svg+xml') return 'svg';
  return 'png';
}

function mimeFromName(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.svg') return 'image/svg+xml';
  return 'application/octet-stream';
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
      if (getGithubConfig()) {
        try {
          const ghFile = await githubGetFile('data/site-content.json');
          if (ghFile && ghFile.text) {
            return sendJson(res, 200, ghFile.text);
          }
        } catch (err) {
          console.error('Failed reading content from GitHub:', err);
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

      const hasRedis = Boolean(getRedisConfig());
      const hasGithub = Boolean(getGithubConfig());
      if (!hasRedis && !hasGithub) {
        return sendJson(res, 503, {
          error:
            'Configure GITHUB_TOKEN (for GitHub database commits) or KV_REST_API_URL & KV_REST_API_TOKEN in Vercel Environment Variables to save online edits.'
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
      const serialized = JSON.stringify(parsed);

      if (hasRedis) {
        await redisSet(KV_CONTENT_KEY, serialized);
      }
      if (hasGithub) {
        await githubPutFile(
          'data/site-content.json',
          Buffer.from(serialized, 'utf8'),
          `Update site-content.json via Admin Studio (${sess.username})`
        );
      }
      return sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
    }

    // 3. POST /api/login
    if (route === 'login' && method === 'POST') {
      const adminUser = String(process.env.ADMIN_USERNAME || '').trim();
      const adminPass = String(process.env.ADMIN_PASSWORD || '');
      const missing = [];
      if (!adminUser) missing.push('ADMIN_USERNAME');
      if (!adminPass) missing.push('ADMIN_PASSWORD');
      if (missing.length > 0) {
        return sendJson(res, 503, {
          error: `Missing Vercel Environment Variable(s): ${missing.join(', ')}. Add them in Vercel Project Settings -> Environment Variables (Production), then Redeploy.`
        });
      }
      const sessionSecret = getSessionSecret();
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
      const authConfigured = Boolean(
        String(process.env.ADMIN_USERNAME || '').trim() && String(process.env.ADMIN_PASSWORD || '')
      );
      const storageConfigured = Boolean(getRedisConfig() || getGithubConfig());
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 200, { authenticated: false, authConfigured, storageConfigured });
      return sendJson(res, 200, { authenticated: true, username: sess.username, authConfigured, storageConfigured });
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

      const hasRedis = Boolean(getRedisConfig());
      const hasGithub = Boolean(getGithubConfig());
      if (!hasRedis && !hasGithub) {
        return sendJson(res, 503, {
          error:
            'Configure GITHUB_TOKEN (for GitHub uploads) or KV_REST_API_URL & KV_REST_API_TOKEN in Vercel Environment Variables to store uploaded images.'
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

      const ext = sanitizeExt(mime);
      const base = String(payload.filename || 'img')
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
        .slice(0, 32) || 'img';
      const id = `${base}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}.${ext}`;

      if (hasGithub) {
        await githubPutFile(`assets/uploads/${id}`, buf, `Upload image assets/uploads/${id} via Admin Studio`);
      }
      if (hasRedis) {
        await redisSet(`upload:${id}`, JSON.stringify({ contentType: mime, dataBase64: buf.toString('base64') }));
      }
      return sendJson(res, 200, { ok: true, url: `/api/uploads/${id}` });
    }

    // 7. GET /api/uploads/<id>
    if (routeParts[0] === 'uploads' && routeParts[1] && method === 'GET') {
      const uploadId = routeParts[1].replace(/[^a-zA-Z0-9._-]/g, '');
      if (getRedisConfig()) {
        const raw = await redisGet(`upload:${uploadId}`);
        if (raw) {
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
          const buf = Buffer.from(parsed.dataBase64, 'base64');
          res.statusCode = 200;
          res.setHeader('Content-Type', parsed.contentType || mimeFromName(uploadId));
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          return res.end(buf);
        }
      }
      if (getGithubConfig()) {
        const ghFile = await githubGetFile(`assets/uploads/${uploadId}`);
        if (ghFile && ghFile.buffer) {
          res.statusCode = 200;
          res.setHeader('Content-Type', mimeFromName(uploadId));
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          return res.end(ghFile.buffer);
        }
      }
      res.statusCode = 404;
      return res.end('Not Found');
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

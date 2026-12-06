/**
 * Vercel Node.js Serverless API handler for Raman Weightronics / Vanguard Catalog.
 * Persistence backends (checked in order):
 *  1. Upstash / Vercel KV Redis REST (KV_REST_API_URL + KV_REST_API_TOKEN or UPSTASH_REDIS_REST_*)
 *  2. GitHub Repository Contents API (GITHUB_TOKEN + GITHUB_REPO, optional GITHUB_BRANCH default 'main')
 *  3. Bundled static data/site-content.json fallback for read-only GET /api/content
 *
 * Auth env vars required for online admin login:
 *  - ADMIN_USERNAME, ADMIN_PASSWORD, optional SESSION_SECRET
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const COOKIE_NAME = 'vg_admin_session';
const KV_CONTENT_KEY = 'site:content';
const MAX_BODY_BYTES = Math.floor(4.4 * 1024 * 1024);
const MAX_UPLOAD_BYTES = Math.floor(2.5 * 1024 * 1024);
const DEFAULT_GITHUB_REPO = 'arunsaxena123295-sys/raman-electronics-website';

function cleanEnvValue(value) {
  let s = String(value || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v !== undefined && v !== null && v !== '') {
      res.setHeader(k, String(v));
    }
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
  const explicit = cleanEnvValue(process.env.SESSION_SECRET);
  if (explicit) return explicit;
  const u = cleanEnvValue(process.env.ADMIN_USERNAME);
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
  const url = cleanEnvValue(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL).replace(/\/+$/, '');
  const token = cleanEnvValue(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN);
  if (!url || !token) return null;
  return { url, token };
}

async function parseUpstreamMessage(resp) {
  const text = await resp.text().catch(() => '');
  if (!text) return '';
  try {
    const json = JSON.parse(text);
    return String(json.error || json.message || text).slice(0, 220);
  } catch {
    return text.slice(0, 220);
  }
}

async function redisFetch(url, options) {
  try {
    return await fetch(url, {
      cache: 'no-store',
      ...options,
      headers: {
        'Cache-Control': 'no-cache',
        ...(options && options.headers ? options.headers : {})
      }
    });
  } catch (err) {
    throw createHttpError(502, `Redis connection failed: ${err && err.message ? err.message : 'Network error'}`);
  }
}

async function redisPing() {
  const cfg = getRedisConfig();
  if (!cfg) return { configured: false };
  const resp = await redisFetch(`${cfg.url}/ping`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${cfg.token}` }
  });
  if (!resp.ok) {
    const msg = await parseUpstreamMessage(resp);
    return {
      configured: true,
      connected: false,
      status: resp.status,
      error: `Redis PING failed (${resp.status})${msg ? `: ${msg}` : ''}`
    };
  }
  const data = await resp.json().catch(() => ({}));
  return {
    configured: true,
    connected: true,
    result: data && data.result ? data.result : 'OK'
  };
}

async function redisGet(key) {
  const cfg = getRedisConfig();
  if (!cfg) return null;
  const resp = await redisFetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${cfg.token}` }
  });
  if (!resp.ok) {
    const msg = await parseUpstreamMessage(resp);
    const status = resp.status === 401 || resp.status === 403 ? resp.status : 502;
    throw createHttpError(status, `Redis GET failed (${resp.status})${msg ? `: ${msg}` : ''}`);
  }
  const data = await resp.json().catch(() => null);
  return data ? data.result : null;
}

async function redisSet(key, value) {
  const cfg = getRedisConfig();
  if (!cfg) return false;
  const resp = await redisFetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(['SET', key, value])
  });
  const text = await resp.text().catch(() => '');
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!resp.ok || (parsed && parsed.error)) {
    const msg = (parsed && parsed.error) || text.slice(0, 220);
    const isPerm = /NOPERM|READONLY|WRONGPASS|unauth/i.test(String(msg));
    const status = resp.status === 401 || resp.status === 403 ? resp.status : isPerm ? 403 : 502;
    throw createHttpError(
      status,
      `Redis SET failed (${resp.status || status})${msg ? `: ${msg}` : ''}. Verify KV_REST_API_TOKEN is the read/write token (not READ_ONLY_TOKEN).`
    );
  }
  return true;
}

/* --------------------------------------------------------------------------
   Storage Backend 2: GitHub Repository Contents API
   -------------------------------------------------------------------------- */
function getGithubConfig() {
  const token = cleanEnvValue(process.env.GITHUB_TOKEN);
  if (!token) return null;
  const repo = cleanEnvValue(process.env.GITHUB_REPO || DEFAULT_GITHUB_REPO)
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const branch = cleanEnvValue(process.env.GITHUB_BRANCH || 'main') || 'main';
  return { token, repo, branch };
}

function assertValidGithubRepo(cfg) {
  if (!cfg.repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cfg.repo)) {
    throw createHttpError(
      400,
      `Invalid GITHUB_REPO "${cfg.repo}". Set GITHUB_REPO to "owner/repo" (e.g. "${DEFAULT_GITHUB_REPO}").`
    );
  }
}

function githubHeaders(token, accept = 'application/vnd.github+json') {
  return {
    Authorization: `Bearer ${token}`,
    Accept: accept,
    'User-Agent': 'Raman-Weightronics-Vercel-CMS',
    'X-GitHub-Api-Version': '2022-11-28',
    'Cache-Control': 'no-cache'
  };
}

async function githubFetch(url, cfg, options = {}) {
  try {
    return await fetch(url, {
      cache: 'no-store',
      ...options,
      headers: {
        ...githubHeaders(cfg.token, options.accept || 'application/vnd.github+json'),
        ...(options.headers || {})
      }
    });
  } catch (err) {
    throw createHttpError(502, `GitHub API network error: ${err && err.message ? err.message : 'Request failed'}`);
  }
}

function formatGithubHttpError(status, message, cfg, opLabel) {
  const msg = String(message || '').trim();
  if (status === 401) {
    return createHttpError(
      401,
      `GitHub ${opLabel} failed (401 Bad credentials): Check GITHUB_TOKEN in Vercel Environment Variables.`
    );
  }
  if (status === 403) {
    if (/not accessible by personal access token/i.test(msg)) {
      return createHttpError(
        403,
        `GitHub ${opLabel} failed (403): GITHUB_TOKEN lacks "Contents: Read and write" permission for ${cfg.repo}. Update your GitHub PAT permissions and redeploy.`
      );
    }
    return createHttpError(
      403,
      `GitHub ${opLabel} failed (403)${msg ? `: ${msg}` : ''}. Verify repository write access or branch protection rules on "${cfg.branch}".`
    );
  }
  if (status === 404) {
    return createHttpError(
      404,
      `GitHub ${opLabel} failed (404): Repository "${cfg.repo}" or branch "${cfg.branch}" not found (or token does not have access to this repo).`
    );
  }
  if (status === 409) {
    return createHttpError(
      409,
      `GitHub ${opLabel} conflict (409): File was modified concurrently. Please click Save Changes again.`
    );
  }
  if (status === 422) {
    return createHttpError(
      422,
      `GitHub ${opLabel} rejected (422)${msg ? `: ${msg}` : ''}. Check branch protection or commit rules on "${cfg.branch}".`
    );
  }
  return createHttpError(status >= 400 && status < 500 ? status : 502, `GitHub ${opLabel} failed (${status})${msg ? `: ${msg}` : ''}`);
}

/**
 * Fetches live branch tip commit SHA with cache:no-store so subsequent
 * Contents API reads/SHA lookups bypass GitHub's 60s branch-ref CDN cache.
 */
async function githubGetHeadSha(cfg) {
  assertValidGithubRepo(cfg);
  const refUrl = `https://api.github.com/repos/${cfg.repo}/git/ref/heads/${encodeURIComponent(cfg.branch)}`;
  const resp = await githubFetch(refUrl, cfg);
  if (resp.status === 404 || resp.status === 409) {
    // 404 = branch missing, 409 = empty repository
    return null;
  }
  if (!resp.ok) {
    const msg = await parseUpstreamMessage(resp);
    throw formatGithubHttpError(resp.status, msg, cfg, 'branch ref check');
  }
  const data = await resp.json().catch(() => null);
  return data && data.object && data.object.sha ? data.object.sha : null;
}

async function githubGetFile(filePath, { rawBinary = false } = {}) {
  const cfg = getGithubConfig();
  if (!cfg) return null;
  assertValidGithubRepo(cfg);

  const headSha = await githubGetHeadSha(cfg).catch((err) => {
    // Propagate 401/403 directly so misconfigured tokens fail loudly
    if (err && (err.statusCode === 401 || err.statusCode === 403)) throw err;
    return null;
  });
  const ref = headSha || cfg.branch;
  const apiUrl = `https://api.github.com/repos/${cfg.repo}/contents/${filePath}?ref=${encodeURIComponent(ref)}`;

  if (rawBinary) {
    const rawResp = await githubFetch(apiUrl, cfg, { accept: 'application/vnd.github.raw+json' });
    if (rawResp.status === 404) return null;
    if (!rawResp.ok) {
      const msg = await parseUpstreamMessage(rawResp);
      throw formatGithubHttpError(rawResp.status, msg, cfg, `GET ${filePath}`);
    }
    const buf = Buffer.from(await rawResp.arrayBuffer());
    return { sha: null, buffer: buf, text: null };
  }

  const resp = await githubFetch(apiUrl, cfg);
  if (resp.status === 404) return null;
  if (!resp.ok) {
    const msg = await parseUpstreamMessage(resp);
    throw formatGithubHttpError(resp.status, msg, cfg, `GET ${filePath}`);
  }
  const data = await resp.json().catch(() => null);
  if (!data) return null;

  // GitHub omits data.content on files > 1 MB; fetch raw bytes when needed
  if (!data.content) {
    const rawResp = await githubFetch(apiUrl, cfg, { accept: 'application/vnd.github.raw+json' });
    if (!rawResp.ok) {
      const msg = await parseUpstreamMessage(rawResp);
      throw formatGithubHttpError(rawResp.status, msg, cfg, `raw GET ${filePath}`);
    }
    const buf = Buffer.from(await rawResp.arrayBuffer());
    return { sha: data.sha || null, buffer: buf, text: buf.toString('utf8') };
  }

  const buf = Buffer.from(String(data.content).replace(/\n/g, ''), 'base64');
  return { sha: data.sha, buffer: buf, text: buf.toString('utf8') };
}

async function githubGetExistingFileSha(cfg, filePath) {
  const headSha = await githubGetHeadSha(cfg).catch((err) => {
    if (err && (err.statusCode === 401 || err.statusCode === 403)) throw err;
    return null;
  });
  const ref = headSha || cfg.branch;
  const url = `https://api.github.com/repos/${cfg.repo}/contents/${filePath}?ref=${encodeURIComponent(ref)}`;
  const headResp = await githubFetch(url, cfg);
  if (headResp.status === 404) return null;
  if (!headResp.ok) {
    const msg = await parseUpstreamMessage(headResp);
    throw formatGithubHttpError(headResp.status, msg, cfg, `lookup ${filePath}`);
  }
  const existing = await headResp.json().catch(() => null);
  return existing && existing.sha ? existing.sha : null;
}

async function githubPutFile(filePath, contentBuffer, commitMessage) {
  const cfg = getGithubConfig();
  if (!cfg) return false;
  assertValidGithubRepo(cfg);
  const apiUrl = `https://api.github.com/repos/${cfg.repo}/contents/${filePath}`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existingSha = await githubGetExistingFileSha(cfg, filePath);
    const body = {
      message: commitMessage,
      content: contentBuffer.toString('base64'),
      branch: cfg.branch
    };
    if (existingSha) body.sha = existingSha;

    const putResp = await githubFetch(apiUrl, cfg, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (putResp.ok) {
      return true;
    }

    if (putResp.status === 409 && attempt === 0) {
      // Stale SHA race — re-fetch branch head ref + blob SHA and retry once
      continue;
    }

    const msg = await parseUpstreamMessage(putResp);
    throw formatGithubHttpError(putResp.status, msg, cfg, `PUT ${filePath}`);
  }
  return false;
}

async function runGithubDiagnostics() {
  const cfg = getGithubConfig();
  if (!cfg) return { configured: false };
  try {
    assertValidGithubRepo(cfg);
  } catch (err) {
    return { configured: true, ok: false, repo: cfg.repo, branch: cfg.branch, error: err.message };
  }

  const repoResp = await githubFetch(`https://api.github.com/repos/${cfg.repo}`, cfg);
  if (!repoResp.ok) {
    const msg = await parseUpstreamMessage(repoResp);
    const err = formatGithubHttpError(repoResp.status, msg, cfg, 'repo access check');
    return { configured: true, ok: false, repo: cfg.repo, branch: cfg.branch, status: repoResp.status, error: err.message };
  }

  const oauthScopes = repoResp.headers.get('x-oauth-scopes') || '';
  const repoData = await repoResp.json().catch(() => ({}));
  const canPush = Boolean(repoData && repoData.permissions && repoData.permissions.push);

  const branchResp = await githubFetch(
    `https://api.github.com/repos/${cfg.repo}/branches/${encodeURIComponent(cfg.branch)}`,
    cfg
  );
  const branchExists = branchResp.ok;
  const branchData = branchExists ? await branchResp.json().catch(() => ({})) : null;
  const branchProtected = Boolean(branchData && branchData.protected);

  let canReadContent = false;
  let contentError = '';
  try {
    const f = await githubGetFile('data/site-content.json');
    canReadContent = Boolean(f && f.text);
    if (!f) contentError = 'data/site-content.json not found on branch';
  } catch (err) {
    contentError = err && err.message ? err.message : 'Unable to read data/site-content.json';
  }

  const ok = canPush && branchExists && canReadContent;
  let hint = '';
  if (!canPush) {
    hint = `Token has read access only (permissions.push=false). Recreate GITHUB_TOKEN with Contents: Read and write (Fine-Grained PAT) or "repo" scope (Classic PAT) for ${cfg.repo}.`;
  } else if (!branchExists) {
    hint = `Branch "${cfg.branch}" does not exist in ${cfg.repo}. Check GITHUB_BRANCH env var.`;
  } else if (!canReadContent) {
    hint = contentError;
  } else if (branchProtected) {
    hint = `Warning: "${cfg.branch}" is marked protected in GitHub; branch protection rules may reject direct commits from GITHUB_TOKEN.`;
  }

  return {
    configured: true,
    ok,
    repo: cfg.repo,
    branch: cfg.branch,
    private: Boolean(repoData && repoData.private),
    canPush,
    branchExists,
    branchProtected,
    canReadContent,
    oauthScopes: oauthScopes || null,
    hint: hint || undefined
  };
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
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
      throw createHttpError(413, 'Request payload too large');
    }
    return req.body;
  }
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > maxBytes) {
      throw createHttpError(413, 'Request payload too large');
    }
    return req.body.toString('utf8');
  }
  if (req.body && typeof req.body === 'object') {
    const s = JSON.stringify(req.body);
    if (Buffer.byteLength(s, 'utf8') > maxBytes) {
      throw createHttpError(413, 'Request payload too large');
    }
    return s;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw createHttpError(413, 'Request payload too large');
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

function isValidContentSchema(parsed) {
  return Boolean(
    parsed &&
      typeof parsed === 'object' &&
      parsed.company &&
      typeof parsed.company === 'object' &&
      parsed.blocks &&
      typeof parsed.blocks === 'object' &&
      Array.isArray(parsed.categories) &&
      Array.isArray(parsed.products)
  );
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
      const warnings = [];
      if (getRedisConfig()) {
        try {
          const stored = await redisGet(KV_CONTENT_KEY);
          if (stored) {
            return sendJson(res, 200, typeof stored === 'string' ? stored : JSON.stringify(stored), {
              'X-Content-Source': 'redis'
            });
          }
        } catch (err) {
          console.error('Failed reading content from Redis:', err);
          warnings.push(err && err.message ? err.message : 'Redis read error');
        }
      }
      if (getGithubConfig()) {
        try {
          const ghFile = await githubGetFile('data/site-content.json');
          if (ghFile && ghFile.text) {
            return sendJson(res, 200, ghFile.text, {
              'X-Content-Source': 'github',
              'X-Storage-Warning': warnings.length ? warnings.join(' | ').slice(0, 300) : ''
            });
          }
        } catch (err) {
          console.error('Failed reading content from GitHub:', err);
          warnings.push(err && err.message ? err.message : 'GitHub read error');
        }
      }
      const raw = readStaticContent();
      if (!raw) return sendJson(res, 404, { error: 'Content not found' });
      return sendJson(res, 200, raw, {
        'X-Content-Source': 'static',
        'X-Storage-Warning': warnings.length ? warnings.join(' | ').slice(0, 300) : ''
      });
    }

    // 2. PUT /api/content
    if (route === 'content' && method === 'PUT') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Session expired or not logged in. Please sign in again.' });

      const hasRedis = Boolean(getRedisConfig());
      const hasGithub = Boolean(getGithubConfig());
      if (!hasRedis && !hasGithub) {
        return sendJson(res, 503, {
          error:
            'No database configured: add GITHUB_TOKEN (with Contents: Read & write) or KV_REST_API_URL & KV_REST_API_TOKEN in Vercel Environment Variables, then Redeploy.'
        });
      }

      const bodyText = await readRequestText(req);
      let parsed;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
      if (!isValidContentSchema(parsed)) {
        return sendJson(res, 400, { error: 'Invalid content schema (company, blocks, categories[], products[] required)' });
      }
      const serialized = JSON.stringify(parsed);

      const backends = [];
      if (hasRedis) {
        await redisSet(KV_CONTENT_KEY, serialized);
        backends.push('redis');
      }
      if (hasGithub) {
        await githubPutFile(
          'data/site-content.json',
          Buffer.from(serialized, 'utf8'),
          `Update site-content.json via Admin Studio (${sess.username})`
        );
        backends.push('github');
      }
      return sendJson(res, 200, { ok: true, savedAt: new Date().toISOString(), backends });
    }

    // 3. POST /api/login
    if (route === 'login' && method === 'POST') {
      const adminUser = cleanEnvValue(process.env.ADMIN_USERNAME);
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
      const authConfigured = Boolean(cleanEnvValue(process.env.ADMIN_USERNAME) && String(process.env.ADMIN_PASSWORD || ''));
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

    // 6. GET /api/diagnostics (Authenticated admin database & permission check)
    if (route === 'diagnostics' && method === 'GET') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Authentication required' });

      const [redisDiag, githubDiag] = await Promise.all([
        redisPing().catch((err) => ({ configured: true, connected: false, error: err.message })),
        runGithubDiagnostics().catch((err) => ({ configured: true, ok: false, error: err.message }))
      ]);

      const blockingIssues = [];
      const warnings = [];
      const activeBackends = [];

      if (!redisDiag.configured && !githubDiag.configured) {
        blockingIssues.push(
          'Neither GITHUB_TOKEN nor KV_REST_API_URL/KV_REST_API_TOKEN is set in Vercel Environment Variables.'
        );
      }
      if (redisDiag.configured) {
        if (redisDiag.connected) activeBackends.push('redis');
        else blockingIssues.push(redisDiag.error || 'Redis connection failed.');
      }
      if (githubDiag.configured) {
        if (githubDiag.ok) activeBackends.push('github');
        else blockingIssues.push(githubDiag.error || githubDiag.hint || 'GitHub persistence check failed.');
        if (githubDiag.ok && githubDiag.hint) warnings.push(githubDiag.hint);
      }

      return sendJson(res, 200, {
        authenticatedAs: sess.username,
        environment: 'vercel',
        summary: {
          persistenceReady: blockingIssues.length === 0 && activeBackends.length > 0,
          activeBackends,
          blockingIssues,
          warnings
        },
        redis: redisDiag,
        github: githubDiag
      });
    }

    // 7. POST /api/upload
    if (route === 'upload' && method === 'POST') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Session expired or not logged in. Please sign in again.' });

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
        return sendJson(res, 413, { error: 'Image exceeds 2.5 MB Vercel upload limit' });
      }

      const ext = sanitizeExt(mime);
      const base =
        String(payload.filename || 'img')
          .replace(/\.[^.]+$/, '')
          .replace(/[^a-zA-Z0-9_-]/g, '-')
          .replace(/^-+|-+$/g, '')
          .toLowerCase()
          .slice(0, 32) || 'img';
      const id = `${base}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}.${ext}`;

      const backends = [];
      if (hasGithub) {
        await githubPutFile(`assets/uploads/${id}`, buf, `Upload image assets/uploads/${id} via Admin Studio`);
        backends.push('github');
      }
      if (hasRedis) {
        await redisSet(`upload:${id}`, JSON.stringify({ contentType: mime, dataBase64: buf.toString('base64') }));
        backends.push('redis');
      }
      return sendJson(res, 200, { ok: true, url: `/api/uploads/${id}`, backends });
    }

    // 8. GET /api/uploads/<id>
    if (routeParts[0] === 'uploads' && routeParts[1] && method === 'GET') {
      const uploadId = routeParts[1].replace(/[^a-zA-Z0-9._-]/g, '');
      if (!uploadId) {
        res.statusCode = 400;
        return res.end('Invalid upload ID');
      }
      if (getRedisConfig()) {
        try {
          const raw = await redisGet(`upload:${uploadId}`);
          if (raw) {
            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
            const buf = Buffer.from(parsed.dataBase64, 'base64');
            res.statusCode = 200;
            res.setHeader('Content-Type', parsed.contentType || mimeFromName(uploadId));
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            return res.end(buf);
          }
        } catch (err) {
          console.error('Failed reading upload from Redis:', err);
        }
      }
      if (getGithubConfig()) {
        const ghFile = await githubGetFile(`assets/uploads/${uploadId}`, { rawBinary: true });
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

    // 9. POST /api/change-password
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
    const status = err && Number.isInteger(err.statusCode) ? err.statusCode : 500;
    const message =
      status === 413
        ? err.message || 'Request payload too large'
        : err && err.message
          ? err.message
          : 'Internal Server Error';
    return sendJson(res, status, { error: message });
  }
};

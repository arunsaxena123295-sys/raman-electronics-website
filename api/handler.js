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
const KV_INQUIRIES_KEY = 'site:inquiries';
const KV_BUYERS_KEY = 'site:buyers';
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
function readStaticFile(relPath) {
  const candidates = [
    path.join(process.cwd(), ...relPath.split('/')),
    path.resolve(__dirname, '..', ...relPath.split('/'))
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf8');
    }
  }
  return null;
}

function readStaticContent() {
  return readStaticFile('data/site-content.json');
}

function sanitizeInquiryStr(val, maxLen = 400) {
  return String(val ?? '').trim().slice(0, maxLen);
}

const ALLOWED_CUSTOMER_CATS = new Set([
  'new-customer',
  'months-with-us',
  '1-year',
  '3-years',
  '5-years-vip',
  'dealer'
]);
const ALLOWED_LEAD_STAGES = new Set(['none', 'standard', 'warm', 'hot', 'qualified', 'converted']);

function getDateOnlyString(val, fallbackIso = '') {
  const raw = String(val ?? '').trim();
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const fb = String(fallbackIso || '').trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (fb) return fb[1];
  return new Date().toISOString().slice(0, 10);
}

function calculateTenureBreakdown(connectedSinceRaw) {
  const dateOnly = getDateOnlyString(connectedSinceRaw, '');
  const parts = dateOnly.split('-').map((n) => parseInt(n, 10));
  const sy = parts[0];
  const sm = parts[1];
  const sd = parts[2];
  const now = new Date();
  const ey = now.getFullYear();
  const em = now.getMonth() + 1;
  const ed = now.getDate();

  if (Date.UTC(sy, sm - 1, sd) >= Date.UTC(ey, em - 1, ed)) {
    return {
      connectedSince: dateOnly,
      years: 0,
      months: 0,
      days: 0,
      totalDays: 0,
      formatted: '0 Yrs, 0 Mos, 0 Days'
    };
  }

  let years = ey - sy;
  let months = em - sm;
  let days = ed - sd;
  if (days < 0) {
    days += new Date(ey, em - 1, 0).getDate();
    months -= 1;
    if (days < 0) {
      days += new Date(ey, em - 2, 0).getDate();
      months -= 1;
    }
  }
  if (months < 0) {
    months += 12;
    years -= 1;
  }
  if (years < 0) {
    years = 0;
    months = 0;
    days = 0;
  }
  const totalDays = Math.max(0, Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000));
  const formatted = `${years} Yr${years === 1 ? '' : 's'}, ${months} Mo${months === 1 ? '' : 's'}, ${days} Day${days === 1 ? '' : 's'}`;
  return { connectedSince: dateOnly, years, months, days, totalDays, formatted };
}

function toPublicInquiryStatus(inq, buyersList = []) {
  const bObj = (inq && inq.buyer) || {};
  const pKey = normalizePhoneKey(bObj.phone);
  const bEmail = String(bObj.email || '').trim().toLowerCase();
  let matchedBuyer = inq && inq.customerId ? buyersList.find((c) => c && c.id === inq.customerId) : null;
  if (!matchedBuyer && (pKey || bEmail)) {
    matchedBuyer = buyersList.find((c) => {
      if (!c) return false;
      const cp = normalizePhoneKey(c.phone);
      const ce = String(c.email || '').trim().toLowerCase();
      return (pKey && cp === pKey) || (bEmail && ce === bEmail);
    });
  }
  const connSince = getDateOnlyString(
    (inq && inq.connectedSince) || (matchedBuyer && (matchedBuyer.connectedSince || matchedBuyer.firstLoginAt)),
    inq && inq.createdAt
  );
  const tenure = calculateTenureBreakdown(connSince);
  const st = (inq && inq.status) || 'new';
  const statusLabels = { new: 'Submitted', 'in-progress': 'Reviewing', quoted: 'Quoted', closed: 'Completed' };
  return {
    id: String((inq && inq.id) || ''),
    status: st,
    statusLabel: statusLabels[st] || 'Submitted',
    createdAt: String((inq && inq.createdAt) || ''),
    updatedAt: String((inq && (inq.updatedAt || inq.createdAt)) || ''),
    source: String((inq && inq.source) || 'whatsapp'),
    subject: String((inq && inq.subject) || ''),
    category: String((inq && inq.category) || ''),
    totalSkus: Number((inq && inq.totalSkus) || 0),
    totalUnits: Number((inq && inq.totalUnits) || 0),
    items: Array.isArray(inq && inq.items) ? inq.items : [],
    buyerName: String(bObj.name || ''),
    buyerCompany: String(bObj.company || ''),
    customerCategory: String((inq && inq.customerCategory) || (matchedBuyer && matchedBuyer.customerCategory) || 'new-customer'),
    connectedSince: connSince,
    tenure,
    messagesSentCount: Array.isArray(inq && inq.messageHistory) ? inq.messageHistory.length : 0,
    whatsappUrl: String((inq && inq.whatsappUrl) || '')
  };
}

function normalizePhoneKey(raw) {
  let digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

function sanitizeMessageEntry(msgObj, sentBy = 'admin') {
  const skus = Array.isArray(msgObj && msgObj.catalogSkus)
    ? msgObj.catalogSkus.slice(0, 50).map((s) => sanitizeInquiryStr(s, 60)).filter(Boolean)
    : [];
  return {
    id: `MSG-${Date.now()}-${crypto.randomUUID().slice(0, 4)}`,
    sentAt: new Date().toISOString(),
    sentBy: sanitizeInquiryStr(sentBy, 80) || 'admin',
    toPhone: sanitizeInquiryStr(msgObj && msgObj.toPhone, 60),
    text: sanitizeInquiryStr(msgObj && msgObj.text, 4000),
    catalogSkus: skus
  };
}

function normalizeInquiryPayload(payload) {
  const buyer = payload && typeof payload.buyer === 'object' && payload.buyer ? payload.buyer : {};
  const rawItems = Array.isArray(payload && payload.items) ? payload.items : [];
  const items = rawItems.slice(0, 100).map((it) => {
    const qtyNum = parseInt(String((it && it.qty) ?? '1'), 10);
    return {
      id: sanitizeInquiryStr(it && it.id, 80),
      sku: sanitizeInquiryStr(it && it.sku, 60),
      name: sanitizeInquiryStr(it && it.name, 200),
      categoryName: sanitizeInquiryStr(it && it.categoryName, 120),
      qty: Number.isFinite(qtyNum) && qtyNum >= 1 ? qtyNum : 1
    };
  });
  const totalSkus = items.length;
  const totalUnits = items.reduce((acc, it) => acc + it.qty, 0);
  const rawWaUrl = sanitizeInquiryStr(payload && payload.whatsappUrl, 4000);
  const whatsappUrl = /^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(rawWaUrl) ? rawWaUrl : '';

  const createdAt = sanitizeInquiryStr(payload && payload.createdAt, 64) || new Date().toISOString();
  const connectedSince = getDateOnlyString(payload && payload.connectedSince, createdAt);

  return {
    id: sanitizeInquiryStr(payload && payload.id, 64) || `INQ-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
    createdAt,
    updatedAt: createdAt,
    connectedSince,
    source: sanitizeInquiryStr(payload && payload.source, 40) || 'quote-drawer',
    status: 'new',
    isLead: false,
    leadStage: 'none',
    customerCategory: 'new-customer',
    yearsWithUs: '0',
    customerId: '',
    buyer: {
      name: sanitizeInquiryStr(buyer.name, 120),
      company: sanitizeInquiryStr(buyer.company, 160),
      phone: sanitizeInquiryStr(buyer.phone, 60),
      email: sanitizeInquiryStr(buyer.email, 120),
      notes: sanitizeInquiryStr(buyer.notes, 500)
    },
    items,
    totalSkus,
    totalUnits,
    category: sanitizeInquiryStr(payload && payload.category, 120),
    subject: sanitizeInquiryStr(payload && payload.subject, 200),
    messageText: sanitizeInquiryStr(payload && payload.messageText, 4000),
    whatsappUrl,
    adminNotes: '',
    messageHistory: []
  };
}

async function readJsonArrayFromBackends(kvKey, githubPath) {
  if (getRedisConfig()) {
    try {
      const stored = await redisGet(kvKey);
      if (stored) {
        const parsed = typeof stored === 'string' ? JSON.parse(stored) : stored;
        if (Array.isArray(parsed)) return { list: parsed, source: 'redis' };
      }
    } catch (err) {
      console.error(`Failed reading ${kvKey} from Redis:`, err);
    }
  }
  if (getGithubConfig()) {
    try {
      const ghFile = await githubGetFile(githubPath);
      if (ghFile && ghFile.text) {
        const parsed = JSON.parse(ghFile.text);
        if (Array.isArray(parsed)) return { list: parsed, source: 'github' };
      }
    } catch (err) {
      console.error(`Failed reading ${githubPath} from GitHub:`, err);
    }
  }
  const raw = readStaticFile(githubPath);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return { list: parsed, source: 'static' };
    } catch {
      // ignore invalid static json
    }
  }
  return { list: [], source: 'static' };
}

async function writeJsonArrayToBackends(kvKey, githubPath, list, commitLabel) {
  const hasRedis = Boolean(getRedisConfig());
  const hasGithub = Boolean(getGithubConfig());
  if (!hasRedis && !hasGithub) return [];

  const serialized = JSON.stringify(list);
  const backends = [];
  if (hasRedis) {
    await redisSet(kvKey, serialized);
    backends.push('redis');
  }
  if (hasGithub) {
    await githubPutFile(githubPath, Buffer.from(serialized, 'utf8'), commitLabel);
    backends.push('github');
  }
  return backends;
}

async function readInquiriesFromBackends() {
  const res = await readJsonArrayFromBackends(KV_INQUIRIES_KEY, 'data/inquiries.json');
  return { inquiries: res.list, source: res.source };
}

async function writeInquiriesToBackends(inquiries, commitLabel) {
  return writeJsonArrayToBackends(KV_INQUIRIES_KEY, 'data/inquiries.json', inquiries, commitLabel);
}

async function readBuyersFromBackends() {
  const res = await readJsonArrayFromBackends(KV_BUYERS_KEY, 'data/buyers.json');
  return { buyers: res.list, source: res.source };
}

async function writeBuyersToBackends(buyers, commitLabel) {
  return writeJsonArrayToBackends(KV_BUYERS_KEY, 'data/buyers.json', buyers, commitLabel);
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

    // 2a-public. GET /api/inquiry-status (Public safe inquiry status lookup by id or phone)
    if (route === 'inquiry-status' && method === 'GET') {
      const qId = sanitizeInquiryStr(urlObj.searchParams.get('id'), 64);
      const qPhone = normalizePhoneKey(urlObj.searchParams.get('phone'));
      if (!qId && !qPhone) {
        return sendJson(res, 200, { inquiries: [], message: 'Provide inquiry ID or phone number' });
      }
      const [{ inquiries }, { buyers }] = await Promise.all([readInquiriesFromBackends(), readBuyersFromBackends()]);
      const matched = inquiries
        .filter((item) => {
          if (!item) return false;
          const idHit = qId && String(item.id || '').toLowerCase() === qId.toLowerCase();
          const iPhone = normalizePhoneKey(item.buyer && item.buyer.phone);
          const phoneHit = qPhone && qPhone.length >= 7 && iPhone === qPhone;
          return Boolean(idHit || phoneHit);
        })
        .map((item) => toPublicInquiryStatus(item, buyers));
      return sendJson(res, 200, { inquiries: matched });
    }

    // 2b. GET /api/inquiries (Admin view all WhatsApp inquiries)
    if (route === 'inquiries' && method === 'GET') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Authentication required' });
      const { inquiries, source } = await readInquiriesFromBackends();
      const storageConfigured = Boolean(getRedisConfig() || getGithubConfig());
      return sendJson(res, 200, { inquiries, source, storageConfigured });
    }

    // 2c. POST /api/inquiries (Record visitor WhatsApp inquiry with customer matching)
    if (route === 'inquiries' && method === 'POST') {
      const bodyText = await readRequestText(req, 262144);
      let payload;
      try {
        payload = JSON.parse(bodyText || '{}');
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
      const entry = normalizeInquiryPayload(payload);
      const phoneKey = normalizePhoneKey(entry.buyer.phone);
      const emailKey = entry.buyer.email.toLowerCase();

      const [{ inquiries }, { buyers }] = await Promise.all([readInquiriesFromBackends(), readBuyersFromBackends()]);
      const matchedBuyer = (phoneKey || emailKey)
        ? buyers.find((b) => {
            if (!b) return false;
            const bp = normalizePhoneKey(b.phone);
            const be = String(b.email || '').trim().toLowerCase();
            return (phoneKey && bp === phoneKey) || (emailKey && be === emailKey);
          })
        : null;
      if (matchedBuyer) {
        entry.customerId = String(matchedBuyer.id || '');
        if (matchedBuyer.customerCategory && ALLOWED_CUSTOMER_CATS.has(matchedBuyer.customerCategory)) {
          entry.customerCategory = matchedBuyer.customerCategory;
        }
        if (matchedBuyer.connectedSince || matchedBuyer.firstLoginAt) {
          entry.connectedSince = getDateOnlyString(matchedBuyer.connectedSince || matchedBuyer.firstLoginAt, entry.createdAt);
        }
        if (matchedBuyer.yearsWithUs) entry.yearsWithUs = String(matchedBuyer.yearsWithUs);
        entry.isLead = Boolean(matchedBuyer.isLead);
        if (matchedBuyer.leadStage && ALLOWED_LEAD_STAGES.has(matchedBuyer.leadStage)) {
          entry.leadStage = matchedBuyer.leadStage;
        }
      } else if (phoneKey || emailKey) {
        const prevInq = inquiries.find((p) => {
          if (!p || !p.buyer) return false;
          const pp = normalizePhoneKey(p.buyer.phone);
          const pe = String(p.buyer.email || '').trim().toLowerCase();
          return (phoneKey && pp === phoneKey) || (emailKey && pe === emailKey);
        });
        if (prevInq) {
          if (prevInq.customerCategory && ALLOWED_CUSTOMER_CATS.has(prevInq.customerCategory)) {
            entry.customerCategory = prevInq.customerCategory;
          }
          if (prevInq.connectedSince || prevInq.createdAt) {
            entry.connectedSince = getDateOnlyString(prevInq.connectedSince || prevInq.createdAt, entry.createdAt);
          }
          if (prevInq.yearsWithUs) entry.yearsWithUs = String(prevInq.yearsWithUs);
          if (prevInq.isLead) entry.isLead = true;
          if (prevInq.leadStage && ALLOWED_LEAD_STAGES.has(prevInq.leadStage)) {
            entry.leadStage = prevInq.leadStage;
          }
        }
      }

      const hasRedis = Boolean(getRedisConfig());
      const hasGithub = Boolean(getGithubConfig());
      if (!hasRedis && !hasGithub) {
        return sendJson(res, 202, { ok: true, stored: false, fallback: 'local-only', inquiry: entry });
      }
      const next = [entry, ...inquiries.filter((item) => item && item.id !== entry.id)].slice(0, 500);
      const backends = await writeInquiriesToBackends(next, `Log WhatsApp inquiry ${entry.id}`);
      return sendJson(res, 201, { ok: true, stored: true, backends, inquiry: entry });
    }

    // 2d. PATCH /api/inquiries (Admin update status, lead, customer category, phone, or message log)
    if (route === 'inquiries' && method === 'PATCH') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Authentication required' });
      const bodyText = await readRequestText(req, 65536);
      let payload;
      try {
        payload = JSON.parse(bodyText || '{}');
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
      const targetId = sanitizeInquiryStr(payload.id, 64);
      if (!targetId) return sendJson(res, 400, { error: 'Inquiry id is required' });
      const allowedStatuses = new Set(['new', 'in-progress', 'quoted', 'closed']);
      const { inquiries } = await readInquiriesFromBackends();
      let updated = null;
      const next = inquiries.map((item) => {
        if (!item || item.id !== targetId) return item;
        const copy = { ...item, buyer: { ...(item.buyer || {}) } };
        if (payload.status && allowedStatuses.has(String(payload.status))) {
          copy.status = String(payload.status);
        }
        if (typeof payload.adminNotes === 'string') {
          copy.adminNotes = sanitizeInquiryStr(payload.adminNotes, 600);
        }
        if (typeof payload.isLead === 'boolean') {
          copy.isLead = payload.isLead;
        }
        if (payload.leadStage && ALLOWED_LEAD_STAGES.has(String(payload.leadStage))) {
          copy.leadStage = String(payload.leadStage);
        }
        if (payload.customerCategory && ALLOWED_CUSTOMER_CATS.has(String(payload.customerCategory))) {
          copy.customerCategory = String(payload.customerCategory);
        }
        if (typeof payload.yearsWithUs === 'string' || typeof payload.yearsWithUs === 'number') {
          copy.yearsWithUs = sanitizeInquiryStr(String(payload.yearsWithUs), 40);
        }
        if (typeof payload.connectedSince === 'string') {
          copy.connectedSince = getDateOnlyString(payload.connectedSince, copy.createdAt);
        }
        copy.updatedAt = new Date().toISOString();
        if (typeof payload.customerId === 'string') {
          copy.customerId = sanitizeInquiryStr(payload.customerId, 64);
        }
        if (typeof payload.buyerPhone === 'string') {
          copy.buyer.phone = sanitizeInquiryStr(payload.buyerPhone, 60);
        }
        if (payload.appendMessage && typeof payload.appendMessage === 'object') {
          const hist = Array.isArray(copy.messageHistory) ? copy.messageHistory.slice() : [];
          hist.unshift(sanitizeMessageEntry(payload.appendMessage, sess.username));
          copy.messageHistory = hist.slice(0, 50);
        }
        updated = copy;
        return copy;
      });
      if (!updated) return sendJson(res, 404, { error: 'Inquiry not found' });
      const backends = await writeInquiriesToBackends(next, `Update WhatsApp inquiry ${targetId} (${sess.username})`);
      return sendJson(res, 200, { ok: true, backends, inquiry: updated });
    }

    // 2e. DELETE /api/inquiries (Admin delete inquiry)
    if (route === 'inquiries' && method === 'DELETE') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Authentication required' });
      let targetId = sanitizeInquiryStr(urlObj.searchParams.get('id'), 64);
      if (!targetId) {
        const bodyText = await readRequestText(req, 32768).catch(() => '');
        if (bodyText) {
          try {
            const payload = JSON.parse(bodyText);
            targetId = sanitizeInquiryStr(payload.id, 64);
          } catch {
            // ignore
          }
        }
      }
      if (!targetId) return sendJson(res, 400, { error: 'Inquiry id is required' });
      const { inquiries } = await readInquiriesFromBackends();
      const next = inquiries.filter((item) => item && item.id !== targetId);
      const backends = await writeInquiriesToBackends(next, `Delete WhatsApp inquiry ${targetId} (${sess.username})`);
      return sendJson(res, 200, { ok: true, backends, deletedId: targetId });
    }

    // 2f. GET /api/buyers (Admin list buyer logins & customer directory)
    if (route === 'buyers' && method === 'GET') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Authentication required' });
      const { buyers, source } = await readBuyersFromBackends();
      const storageConfigured = Boolean(getRedisConfig() || getGithubConfig());
      return sendJson(res, 200, {
        buyers,
        source,
        storageConfigured,
        adminSession: { username: sess.Username || sess.username, authMode: 'HttpOnly Session' }
      });
    }

    // 2g. POST /api/buyers (Capture website buyer login or add customer from Admin)
    if (route === 'buyers' && method === 'POST') {
      const bodyText = await readRequestText(req, 65536);
      let payload;
      try {
        payload = JSON.parse(bodyText || '{}');
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
      const name = sanitizeInquiryStr(payload.name, 120);
      const company = sanitizeInquiryStr(payload.company, 160);
      const phone = sanitizeInquiryStr(payload.phone, 60);
      const email = sanitizeInquiryStr(payload.email, 120);
      const reqBuyerId = sanitizeInquiryStr(payload.id, 64);
      const prevPhoneKey = normalizePhoneKey(payload.previousPhone);
      const prevEmailKey = sanitizeInquiryStr(payload.previousEmail, 120).toLowerCase();
      const isProfileUpdate = Boolean(payload.isProfileUpdate);
      if (!name && !phone && !email) {
        return sendJson(res, 400, { error: 'Name or phone is required' });
      }
      const phoneKey = normalizePhoneKey(phone);
      const emailKey = email.toLowerCase();
      const nowIso = new Date().toISOString();
      const { buyers } = await readBuyersFromBackends();
      let matched = null;
      const rest = [];
      for (const b of buyers) {
        if (!b) continue;
        const bp = normalizePhoneKey(b.phone);
        const be = String(b.email || '').trim().toLowerCase();
        const isMatch =
          !matched &&
          ((reqBuyerId && b.id === reqBuyerId) ||
            (prevPhoneKey && bp === prevPhoneKey) ||
            (prevEmailKey && be === prevEmailKey) ||
            (phoneKey && bp === phoneKey) ||
            (emailKey && be === emailKey));
        if (isMatch) {
          matched = {
            ...b,
            name: name || b.name || '',
            company: isProfileUpdate && typeof payload.company === 'string' ? company : company || b.company || '',
            phone: phone || b.phone || '',
            email: isProfileUpdate && typeof payload.email === 'string' ? email : email || b.email || '',
            loginCount: isProfileUpdate ? parseInt(String(b.loginCount || 1), 10) || 1 : (parseInt(String(b.loginCount || 1), 10) || 1) + 1,
            lastLoginAt: isProfileUpdate ? b.lastLoginAt || nowIso : nowIso,
            updatedAt: nowIso
          };
        } else {
          rest.push(b);
        }
      }
      if (!matched) {
        matched = {
          id: sanitizeInquiryStr(payload.id, 64) || `CUST-${Date.now()}-${crypto.randomUUID().slice(0, 4)}`,
          name,
          company,
          phone,
          email,
          customerCategory:
            payload.customerCategory && ALLOWED_CUSTOMER_CATS.has(String(payload.customerCategory))
              ? String(payload.customerCategory)
              : 'new-customer',
          yearsWithUs:
            payload.yearsWithUs !== undefined && payload.yearsWithUs !== null
              ? sanitizeInquiryStr(String(payload.yearsWithUs), 40) || '0'
              : '0',
          connectedSince: getDateOnlyString(payload.connectedSince, nowIso),
          isLead: Boolean(payload.isLead),
          leadStage:
            payload.leadStage && ALLOWED_LEAD_STAGES.has(String(payload.leadStage))
              ? String(payload.leadStage)
              : 'none',
          notes: sanitizeInquiryStr(payload.notes, 600),
          source: sanitizeInquiryStr(payload.source || 'buyer-login', 40),
          loginCount: 1,
          firstLoginAt: nowIso,
          lastLoginAt: nowIso,
          updatedAt: nowIso,
          messageHistory: []
        };
      }
      const hasRedis = Boolean(getRedisConfig());
      const hasGithub = Boolean(getGithubConfig());
      if (!hasRedis && !hasGithub) {
        return sendJson(res, 202, { ok: true, stored: false, fallback: 'local-only', buyer: matched });
      }
      const next = [matched, ...rest].slice(0, 500);
      const backends = await writeBuyersToBackends(next, `Record buyer login ${matched.id}`);
      return sendJson(res, 201, { ok: true, stored: true, backends, buyer: matched });
    }

    // 2h. PATCH /api/buyers (Admin update customer profile, category, yearsWithUs, lead, or log message)
    if (route === 'buyers' && method === 'PATCH') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Authentication required' });
      const bodyText = await readRequestText(req, 65536);
      let payload;
      try {
        payload = JSON.parse(bodyText || '{}');
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }
      const targetId = sanitizeInquiryStr(payload.id, 64);
      if (!targetId) return sendJson(res, 400, { error: 'Customer id is required' });
      const { buyers } = await readBuyersFromBackends();
      let updated = null;
      const next = buyers.map((b) => {
        if (!b || b.id !== targetId) return b;
        const copy = { ...b };
        if (typeof payload.name === 'string') copy.name = sanitizeInquiryStr(payload.name, 120);
        if (typeof payload.company === 'string') copy.company = sanitizeInquiryStr(payload.company, 160);
        if (typeof payload.phone === 'string') copy.phone = sanitizeInquiryStr(payload.phone, 60);
        if (typeof payload.email === 'string') copy.email = sanitizeInquiryStr(payload.email, 120);
        if (payload.customerCategory && ALLOWED_CUSTOMER_CATS.has(String(payload.customerCategory))) {
          copy.customerCategory = String(payload.customerCategory);
        }
        if (typeof payload.yearsWithUs === 'string' || typeof payload.yearsWithUs === 'number') {
          copy.yearsWithUs = sanitizeInquiryStr(String(payload.yearsWithUs), 40);
        }
        if (typeof payload.connectedSince === 'string') {
          copy.connectedSince = getDateOnlyString(payload.connectedSince, copy.firstLoginAt);
        }
        copy.updatedAt = new Date().toISOString();
        if (typeof payload.isLead === 'boolean') copy.isLead = payload.isLead;
        if (payload.leadStage && ALLOWED_LEAD_STAGES.has(String(payload.leadStage))) {
          copy.leadStage = String(payload.leadStage);
        }
        if (typeof payload.notes === 'string') copy.notes = sanitizeInquiryStr(payload.notes, 600);
        if (payload.appendMessage && typeof payload.appendMessage === 'object') {
          const hist = Array.isArray(copy.messageHistory) ? copy.messageHistory.slice() : [];
          hist.unshift(sanitizeMessageEntry(payload.appendMessage, sess.username));
          copy.messageHistory = hist.slice(0, 50);
        }
        updated = copy;
        return copy;
      });
      if (!updated) return sendJson(res, 404, { error: 'Customer not found' });
      const backends = await writeBuyersToBackends(next, `Update customer ${targetId} (${sess.username})`);
      return sendJson(res, 200, { ok: true, backends, buyer: updated });
    }

    // 2i. DELETE /api/buyers (Admin delete customer)
    if (route === 'buyers' && method === 'DELETE') {
      const sess = verifySessionToken(req);
      if (!sess) return sendJson(res, 401, { error: 'Authentication required' });
      let targetId = sanitizeInquiryStr(urlObj.searchParams.get('id'), 64);
      if (!targetId) {
        const bodyText = await readRequestText(req, 32768).catch(() => '');
        if (bodyText) {
          try {
            const payload = JSON.parse(bodyText);
            targetId = sanitizeInquiryStr(payload.id, 64);
          } catch {
            // ignore
          }
        }
      }
      if (!targetId) return sendJson(res, 400, { error: 'Customer id is required' });
      const { buyers } = await readBuyersFromBackends();
      const next = buyers.filter((b) => b && b.id !== targetId);
      const backends = await writeBuyersToBackends(next, `Delete customer ${targetId} (${sess.username})`);
      return sendJson(res, 200, { ok: true, backends, deletedId: targetId });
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

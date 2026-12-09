/**
 * Cloudflare Pages Functions API handler for Vanguard / Raman Industrial Catalog.
 * Supports:
 *  - GET  /api/content         (reads KV override if configured, else static /data/site-content.json)
 *  - PUT  /api/content         (authenticated admin -> persists to KV VANGUARD_KV)
 *  - POST /api/login           (verifies env.ADMIN_USERNAME / env.ADMIN_PASSWORD -> signed HttpOnly cookie)
 *  - GET  /api/session         (verifies signed HttpOnly session cookie)
 *  - POST /api/logout          (clears session cookie)
 *  - POST /api/upload          (authenticated admin -> stores image in KV VANGUARD_KV, serves at /api/uploads/<id>)
 *  - GET  /api/uploads/<id>    (serves uploaded image binary from KV)
 *  - POST /api/change-password (guides admin to update secret in Cloudflare Dashboard env vars)
 */

const COOKIE_NAME = 'vg_admin_session';
const KV_CONTENT_KEY = 'site:content';
const KV_INQUIRIES_KEY = 'site:inquiries';
const KV_BUYERS_KEY = 'site:buyers';
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(typeof payload === 'string' ? payload : JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders
    }
  });
}

function getCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a || ''));
  const bb = enc.encode(String(b || ''));
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

async function getHmacKey(secret) {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

function toBase64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function signSessionToken(username, secret) {
  const exp = Date.now() + 12 * 3600 * 1000;
  const payloadStr = toBase64Url(new TextEncoder().encode(JSON.stringify({ username, exp })));
  const key = await getHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadStr));
  return `${payloadStr}.${toBase64Url(new Uint8Array(sig))}`;
}

async function verifySessionToken(request, env) {
  if (!env.SESSION_SECRET) return null;
  const token = getCookie(request, COOKIE_NAME);
  if (!token || !token.includes('.')) return null;

  const [payloadStr, sigStr] = token.split('.', 2);
  try {
    const key = await getHmacKey(env.SESSION_SECRET);
    const sigBytes = fromBase64Url(sigStr);
    const ok = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(payloadStr));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadStr)));
    if (!payload.username || !payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

async function fetchStaticContent(context) {
  const url = new URL('/data/site-content.json', context.request.url);
  return context.env.ASSETS.fetch(new Request(url.toString(), { method: 'GET' }));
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

async function kvReadArray(env, key) {
  if (!env.VANGUARD_KV) return [];
  const raw = await env.VANGUARD_KV.get(key, { type: 'text' });
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function onRequest(context) {
  try {
    const { request, env, params } = context;
    const routeParts = Array.isArray(params.route) ? params.route : [params.route].filter(Boolean);
    const route = routeParts.join('/');
    const method = request.method.toUpperCase();

    // 1. GET /api/content
    if (route === 'content' && method === 'GET') {
      let warning = '';
      if (env.VANGUARD_KV) {
        try {
          const stored = await env.VANGUARD_KV.get(KV_CONTENT_KEY, { type: 'text' });
          if (stored) return jsonResponse(stored, 200, { 'X-Content-Source': 'cloudflare-kv' });
        } catch (err) {
          warning = err && err.message ? err.message : 'KV read error';
        }
      }
      const staticResp = await fetchStaticContent(context);
      if (!staticResp.ok) return jsonResponse({ error: 'Content not found' }, 404);
      const raw = await staticResp.text();
      return jsonResponse(raw, 200, {
        'X-Content-Source': 'static',
        ...(warning ? { 'X-Storage-Warning': warning } : {})
      });
    }

    // 2. PUT /api/content
    if (route === 'content' && method === 'PUT') {
      const sess = await verifySessionToken(request, env);
      if (!sess) return jsonResponse({ error: 'Session expired or not logged in. Please sign in again.' }, 401);
      if (!env.VANGUARD_KV) {
        return jsonResponse(
          { error: 'Cloudflare KV binding (VANGUARD_KV) is required to save edits online.' },
          503
        );
      }
      const bodyText = await request.text();
      let parsed;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400);
      }
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !parsed.company ||
        !parsed.blocks ||
        !Array.isArray(parsed.categories) ||
        !Array.isArray(parsed.products)
      ) {
        return jsonResponse({ error: 'Invalid content schema' }, 400);
      }
      await env.VANGUARD_KV.put(KV_CONTENT_KEY, JSON.stringify(parsed));
      return jsonResponse({ ok: true, savedAt: new Date().toISOString(), backends: ['cloudflare-kv'] }, 200);
    }

    // 2a-public. GET /api/inquiry-status
    if (route === 'inquiry-status' && method === 'GET') {
      const urlObj = new URL(request.url);
      const qId = sanitizeInquiryStr(urlObj.searchParams.get('id'), 64);
      const qPhone = normalizePhoneKey(urlObj.searchParams.get('phone'));
      if (!qId && !qPhone) {
        return jsonResponse({ inquiries: [], message: 'Provide inquiry ID or phone number' }, 200);
      }
      const [existing, buyers] = await Promise.all([
        kvReadArray(env, KV_INQUIRIES_KEY),
        kvReadArray(env, KV_BUYERS_KEY)
      ]);
      const matched = existing
        .filter((item) => {
          if (!item) return false;
          const idHit = qId && String(item.id || '').toLowerCase() === qId.toLowerCase();
          const iPhone = normalizePhoneKey(item.buyer && item.buyer.phone);
          const phoneHit = qPhone && qPhone.length >= 7 && iPhone === qPhone;
          return Boolean(idHit || phoneHit);
        })
        .map((item) => toPublicInquiryStatus(item, buyers));
      return jsonResponse({ inquiries: matched }, 200);
    }

    // 2b. GET /api/inquiries
    if (route === 'inquiries' && method === 'GET') {
      const sess = await verifySessionToken(request, env);
      if (!sess) return jsonResponse({ error: 'Authentication required' }, 401);
      if (!env.VANGUARD_KV) {
        return jsonResponse({ inquiries: [], source: 'static', storageConfigured: false }, 200);
      }
      const raw = await env.VANGUARD_KV.get(KV_INQUIRIES_KEY, { type: 'text' });
      let inquiries = [];
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) inquiries = parsed;
        } catch {
          inquiries = [];
        }
      }
      return jsonResponse({ inquiries, source: 'cloudflare-kv', storageConfigured: true }, 200);
    }

    // 2c. POST /api/inquiries
    if (route === 'inquiries' && method === 'POST') {
      const payload = await request.json().catch(() => null);
      if (!payload || typeof payload !== 'object') {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400);
      }
      const entry = normalizeInquiryPayload(payload);
      if (!env.VANGUARD_KV) {
        return jsonResponse({ ok: true, stored: false, fallback: 'local-only', inquiry: entry }, 202);
      }
      const [existing, buyers] = await Promise.all([
        kvReadArray(env, KV_INQUIRIES_KEY),
        kvReadArray(env, KV_BUYERS_KEY)
      ]);
      const phoneKey = normalizePhoneKey(entry.buyer.phone);
      const emailKey = entry.buyer.email.toLowerCase();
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
        const prevInq = existing.find((p) => {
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
      const next = [entry, ...existing.filter((item) => item && item.id !== entry.id)].slice(0, 500);
      await env.VANGUARD_KV.put(KV_INQUIRIES_KEY, JSON.stringify(next));
      return jsonResponse({ ok: true, stored: true, backends: ['cloudflare-kv'], inquiry: entry }, 201);
    }

    // 2d. PATCH /api/inquiries
    if (route === 'inquiries' && method === 'PATCH') {
      const sess = await verifySessionToken(request, env);
      if (!sess) return jsonResponse({ error: 'Authentication required' }, 401);
      if (!env.VANGUARD_KV) return jsonResponse({ error: 'Cloudflare KV binding missing' }, 503);
      const payload = await request.json().catch(() => ({}));
      const targetId = sanitizeInquiryStr(payload.id, 64);
      if (!targetId) return jsonResponse({ error: 'Inquiry id is required' }, 400);
      const allowedStatuses = new Set(['new', 'in-progress', 'quoted', 'closed']);
      const existing = await kvReadArray(env, KV_INQUIRIES_KEY);
      let updated = null;
      const next = existing.map((item) => {
        if (!item || item.id !== targetId) return item;
        const copy = { ...item, buyer: { ...(item.buyer || {}) } };
        if (payload.status && allowedStatuses.has(String(payload.status))) {
          copy.status = String(payload.status);
        }
        if (typeof payload.adminNotes === 'string') {
          copy.adminNotes = sanitizeInquiryStr(payload.adminNotes, 600);
        }
        if (typeof payload.isLead === 'boolean') copy.isLead = payload.isLead;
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
      if (!updated) return jsonResponse({ error: 'Inquiry not found' }, 404);
      await env.VANGUARD_KV.put(KV_INQUIRIES_KEY, JSON.stringify(next));
      return jsonResponse({ ok: true, inquiry: updated }, 200);
    }

    // 2e. DELETE /api/inquiries
    if (route === 'inquiries' && method === 'DELETE') {
      const sess = await verifySessionToken(request, env);
      if (!sess) return jsonResponse({ error: 'Authentication required' }, 401);
      if (!env.VANGUARD_KV) return jsonResponse({ error: 'Cloudflare KV binding missing' }, 503);
      const urlObj = new URL(request.url);
      let targetId = sanitizeInquiryStr(urlObj.searchParams.get('id'), 64);
      if (!targetId) {
        const payload = await request.json().catch(() => ({}));
        targetId = sanitizeInquiryStr(payload.id, 64);
      }
      if (!targetId) return jsonResponse({ error: 'Inquiry id is required' }, 400);
      const existing = await kvReadArray(env, KV_INQUIRIES_KEY);
      const next = existing.filter((item) => item && item.id !== targetId);
      await env.VANGUARD_KV.put(KV_INQUIRIES_KEY, JSON.stringify(next));
      return jsonResponse({ ok: true, deletedId: targetId }, 200);
    }

    // 2f. GET /api/buyers
    if (route === 'buyers' && method === 'GET') {
      const sess = await verifySessionToken(request, env);
      if (!sess) return jsonResponse({ error: 'Authentication required' }, 401);
      if (!env.VANGUARD_KV) {
        return jsonResponse({ buyers: [], source: 'static', storageConfigured: false, adminSession: { username: sess.username, authMode: 'HttpOnly Session' } }, 200);
      }
      const buyers = await kvReadArray(env, KV_BUYERS_KEY);
      return jsonResponse({
        buyers,
        source: 'cloudflare-kv',
        storageConfigured: true,
        adminSession: { username: sess.username, authMode: 'HttpOnly Session' }
      }, 200);
    }

    // 2g. POST /api/buyers
    if (route === 'buyers' && method === 'POST') {
      const payload = await request.json().catch(() => null);
      if (!payload || typeof payload !== 'object') {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400);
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
        return jsonResponse({ error: 'Name or phone is required' }, 400);
      }
      const phoneKey = normalizePhoneKey(phone);
      const emailKey = email.toLowerCase();
      const nowIso = new Date().toISOString();
      const existing = env.VANGUARD_KV ? await kvReadArray(env, KV_BUYERS_KEY) : [];
      let matched = null;
      const rest = [];
      for (const b of existing) {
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
      if (!env.VANGUARD_KV) {
        return jsonResponse({ ok: true, stored: false, fallback: 'local-only', buyer: matched }, 202);
      }
      const next = [matched, ...rest].slice(0, 500);
      await env.VANGUARD_KV.put(KV_BUYERS_KEY, JSON.stringify(next));
      return jsonResponse({ ok: true, stored: true, backends: ['cloudflare-kv'], buyer: matched }, 201);
    }

    // 2h. PATCH /api/buyers
    if (route === 'buyers' && method === 'PATCH') {
      const sess = await verifySessionToken(request, env);
      if (!sess) return jsonResponse({ error: 'Authentication required' }, 401);
      if (!env.VANGUARD_KV) return jsonResponse({ error: 'Cloudflare KV binding missing' }, 503);
      const payload = await request.json().catch(() => ({}));
      const targetId = sanitizeInquiryStr(payload.id, 64);
      if (!targetId) return jsonResponse({ error: 'Customer id is required' }, 400);
      const existing = await kvReadArray(env, KV_BUYERS_KEY);
      let updated = null;
      const next = existing.map((b) => {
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
      if (!updated) return jsonResponse({ error: 'Customer not found' }, 404);
      await env.VANGUARD_KV.put(KV_BUYERS_KEY, JSON.stringify(next));
      return jsonResponse({ ok: true, buyer: updated }, 200);
    }

    // 2i. DELETE /api/buyers
    if (route === 'buyers' && method === 'DELETE') {
      const sess = await verifySessionToken(request, env);
      if (!sess) return jsonResponse({ error: 'Authentication required' }, 401);
      if (!env.VANGUARD_KV) return jsonResponse({ error: 'Cloudflare KV binding missing' }, 503);
      const urlObj = new URL(request.url);
      let targetId = sanitizeInquiryStr(urlObj.searchParams.get('id'), 64);
      if (!targetId) {
        const payload = await request.json().catch(() => ({}));
        targetId = sanitizeInquiryStr(payload.id, 64);
      }
      if (!targetId) return jsonResponse({ error: 'Customer id is required' }, 400);
      const existing = await kvReadArray(env, KV_BUYERS_KEY);
      const next = existing.filter((b) => b && b.id !== targetId);
      await env.VANGUARD_KV.put(KV_BUYERS_KEY, JSON.stringify(next));
      return jsonResponse({ ok: true, deletedId: targetId }, 200);
    }

  // 3. POST /api/login
  if (route === 'login' && method === 'POST') {
    if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
      return jsonResponse(
        {
          error:
            'Cloudflare admin authentication is not configured yet. Set ADMIN_USERNAME, ADMIN_PASSWORD, and SESSION_SECRET in Cloudflare Pages Environment Variables.'
        },
        503
      );
    }
    const creds = await request.json().catch(() => ({}));
    const userOk = timingSafeEqualStr((creds.username || '').trim(), env.ADMIN_USERNAME);
    const passOk = timingSafeEqualStr(creds.password || '', env.ADMIN_PASSWORD);
    if (!userOk || !passOk) {
      return jsonResponse({ error: 'Invalid username or password' }, 401);
    }
    const token = await signSessionToken(env.ADMIN_USERNAME, env.SESSION_SECRET);
    return jsonResponse(
      { authenticated: true, username: env.ADMIN_USERNAME },
      200,
      {
        'Set-Cookie': `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=43200`
      }
    );
  }

    // 4. GET /api/session
    if (route === 'session' && method === 'GET') {
      const authConfigured = Boolean(env.ADMIN_USERNAME && env.ADMIN_PASSWORD && env.SESSION_SECRET);
      const storageConfigured = Boolean(env.VANGUARD_KV);
      const sess = await verifySessionToken(request, env);
      if (!sess) return jsonResponse({ authenticated: false, authConfigured, storageConfigured }, 200);
      return jsonResponse({ authenticated: true, username: sess.username, authConfigured, storageConfigured }, 200);
    }

    // 4b. GET /api/diagnostics
    if (route === 'diagnostics' && method === 'GET') {
      const sess = await verifySessionToken(request, env);
      if (!sess) return jsonResponse({ error: 'Authentication required' }, 401);
      let kvOk = false;
      let kvErr = '';
      if (env.VANGUARD_KV) {
        try {
          await env.VANGUARD_KV.get(KV_CONTENT_KEY, { type: 'text' });
          kvOk = true;
        } catch (err) {
          kvErr = err && err.message ? err.message : 'KV check failed';
        }
      }
      const blockingIssues = [];
      if (!env.VANGUARD_KV) blockingIssues.push('Cloudflare KV binding (VANGUARD_KV) is missing.');
      else if (!kvOk) blockingIssues.push(kvErr || 'VANGUARD_KV read check failed.');
      return jsonResponse(
        {
          authenticatedAs: sess.username,
          environment: 'cloudflare-pages',
          summary: {
            persistenceReady: Boolean(env.VANGUARD_KV && kvOk),
            activeBackends: kvOk ? ['cloudflare-kv'] : [],
            blockingIssues,
            warnings: []
          },
          kv: { configured: Boolean(env.VANGUARD_KV), ok: kvOk, error: kvErr || undefined }
        },
        200
      );
    }

  // 5. POST /api/logout
  if (route === 'logout' && method === 'POST') {
    return jsonResponse(
      { ok: true },
      200,
      {
        'Set-Cookie': `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
      }
    );
  }

  // 6. POST /api/upload
  if (route === 'upload' && method === 'POST') {
    const sess = await verifySessionToken(request, env);
    if (!sess) return jsonResponse({ error: 'Authentication required' }, 401);
    if (!env.VANGUARD_KV) {
      return jsonResponse(
        { error: 'Cloudflare KV binding (VANGUARD_KV) is required to store uploaded images.' },
        503
      );
    }
    const payload = await request.json().catch(() => ({}));
    const m = /^data:(image\/(?:png|jpeg|jpg|webp|svg\+xml));base64,(.+)$/.exec(payload.dataUrl || '');
    if (!m) {
      return jsonResponse({ error: 'Unsupported image format. Allowed: PNG, JPEG, WebP, SVG' }, 400);
    }
    const mime = m[1] === 'image/jpg' ? 'image/jpeg' : m[1];
    const rawBin = atob(m[2]);
    if (rawBin.length > MAX_UPLOAD_BYTES) {
      return jsonResponse({ error: 'Image exceeds 5 MB upload limit' }, 413);
    }
    const bytes = new Uint8Array(rawBin.length);
    for (let i = 0; i < rawBin.length; i++) bytes[i] = rawBin.charCodeAt(i);
    const id = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await env.VANGUARD_KV.put(`upload:${id}`, bytes.buffer, { metadata: { contentType: mime } });
    return jsonResponse({ ok: true, url: `/api/uploads/${id}` }, 200);
  }

  // 7. GET /api/uploads/<id>
  if (routeParts[0] === 'uploads' && routeParts[1] && method === 'GET') {
    if (!env.VANGUARD_KV) return new Response('Not Found', { status: 404 });
    const { value, metadata } = await env.VANGUARD_KV.getWithMetadata(`upload:${routeParts[1]}`, {
      type: 'arrayBuffer'
    });
    if (!value) return new Response('Not Found', { status: 404 });
    return new Response(value, {
      status: 200,
      headers: {
        'Content-Type': (metadata && metadata.contentType) || 'image/jpeg',
        'Cache-Control': 'public, max-age=31536000, immutable'
      }
    });
  }

  // 8. POST /api/change-password
  if (route === 'change-password' && method === 'POST') {
    const sess = await verifySessionToken(request, env);
    if (!sess) return jsonResponse({ error: 'Authentication required' }, 401);
    return jsonResponse(
      {
        error:
          'On Cloudflare Pages, update ADMIN_PASSWORD directly in Cloudflare Dashboard -> Pages -> Settings -> Environment Variables.'
      },
      400
    );
  }

    return jsonResponse({ error: 'Not Found' }, 404);
  } catch (err) {
    return jsonResponse({ error: err && err.message ? err.message : 'Internal Server Error' }, 500);
  }
}

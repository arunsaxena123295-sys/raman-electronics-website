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

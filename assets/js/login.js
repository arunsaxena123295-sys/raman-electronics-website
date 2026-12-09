/**
 * Split-Screen B2B Buyer Login Page Logic
 * Supports B2B Buyer profile sign-in and syncs with RFQ, Contact forms & /api/buyers.
 */
(function () {
  'use strict';

  const BUYER_STORAGE_KEY = 'vanguard_b2b_buyer_v1';
  const BUYER_LOGINS_BACKUP_KEY = 'vg_buyer_logins_v1';
  const CONTENT_CACHE_KEY = 'vg_site_content_cache_v1';
  const DEFAULT_CONTENT = window.VANGUARD_DEFAULT_CONTENT || { company: {} };

  const els = {
    brandLogoImg: document.getElementById('loginBrandLogoImg'),
    brandMark: document.getElementById('loginBrandMark'),
    brandName: document.getElementById('loginBrandName'),
    brandTagline: document.getElementById('loginBrandTagline'),
    buyerFormWrap: document.getElementById('buyerFormWrap'),
    buyerActiveWrap: document.getElementById('buyerActiveWrap'),
    buyerActiveSummary: document.getElementById('buyerActiveSummary'),
    buyerActiveAlert: document.getElementById('buyerActiveAlert'),
    buyerEditInfoBtn: document.getElementById('buyerEditInfoBtn'),
    buyerEditWrap: document.getElementById('buyerEditWrap'),
    buyerEditForm: document.getElementById('buyerEditForm'),
    editBuyerPageName: document.getElementById('editBuyerPageName'),
    editBuyerPageCompany: document.getElementById('editBuyerPageCompany'),
    editBuyerPagePhone: document.getElementById('editBuyerPagePhone'),
    editBuyerPageEmail: document.getElementById('editBuyerPageEmail'),
    buyerEditAlert: document.getElementById('buyerEditAlert'),
    buyerCancelEditBtn: document.getElementById('buyerCancelEditBtn'),
    buyerSignOutBtn: document.getElementById('buyerSignOutBtn'),
    buyerLoginForm: document.getElementById('buyerLoginForm'),
    buyerName: document.getElementById('buyerName'),
    buyerCompany: document.getElementById('buyerCompany'),
    buyerPhone: document.getElementById('buyerPhone'),
    buyerEmail: document.getElementById('buyerEmail'),
    buyerAlert: document.getElementById('buyerAlert'),
    whatsappHelpLink: document.getElementById('loginWhatsappHelp')
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeWhatsappNumber(raw) {
    let digits = String(raw || '919820011220').replace(/[^\d]/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) digits = '91' + digits.slice(1);
    if (digits.length === 10 && /^[6-9]/.test(digits)) digits = '91' + digits;
    return digits || '919820011220';
  }

  function loadBuyerProfile() {
    try {
      const raw = localStorage.getItem(BUYER_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.name ? parsed : null;
    } catch {
      return null;
    }
  }

  function saveBuyerProfile(profile) {
    try {
      localStorage.setItem(BUYER_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // ignore storage errors
    }
  }

  function saveLocalBuyerBackup(profile) {
    try {
      const raw = localStorage.getItem(BUYER_LOGINS_BACKUP_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const arr = Array.isArray(list) ? list : [];
      const phoneKey = String(profile.phone || '').replace(/\D+/g, '').slice(-10);
      const emailKey = String(profile.email || '').trim().toLowerCase();
      const idx = arr.findIndex((b) => {
        if (!b) return false;
        const bp = String(b.phone || '').replace(/\D+/g, '').slice(-10);
        const be = String(b.email || '').trim().toLowerCase();
        return (phoneKey && bp === phoneKey) || (emailKey && be === emailKey);
      });
      const existing = idx >= 0 ? arr[idx] : null;
      const entry = {
        id: (existing && existing.id) || `BUY-${Date.now().toString(36).toUpperCase()}`,
        name: profile.name || (existing && existing.name) || '',
        company: profile.company || (existing && existing.company) || '',
        phone: profile.phone || (existing && existing.phone) || '',
        email: profile.email || (existing && existing.email) || '',
        source: profile.source || 'login-page',
        customerCategory: (existing && existing.customerCategory) || 'new-customer',
        yearsWithUs: (existing && existing.yearsWithUs) ?? 0,
        isLead: Boolean(existing && existing.isLead),
        leadStage: (existing && existing.leadStage) || 'none',
        loginCount: ((existing && existing.loginCount) || 0) + 1,
        firstLoginAt: (existing && existing.firstLoginAt) || profile.signedInAt,
        lastLoginAt: profile.signedInAt
      };
      const next = idx >= 0 ? arr.map((item, i) => (i === idx ? entry : item)) : [entry, ...arr].slice(0, 200);
      localStorage.setItem(BUYER_LOGINS_BACKUP_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }

  async function syncBuyerToServer(profile, extra = {}) {
    const payload = { ...profile, ...extra };
    saveLocalBuyerBackup(payload);
    if (window.location.protocol === 'file:') return null;
    try {
      const resp = await fetch('/api/buyers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      if (data && data.buyer) {
        const merged = {
          ...profile,
          customerId: data.buyer.id || profile.customerId || '',
          customerCategory: data.buyer.customerCategory || profile.customerCategory || 'new-customer',
          connectedSince: data.buyer.connectedSince || profile.connectedSince || ''
        };
        saveBuyerProfile(merged);
        return merged;
      }
      return null;
    } catch {
      return null;
    }
  }

  function clearBuyerProfile() {
    try {
      localStorage.removeItem(BUYER_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  function showAlert(el, msg, kind) {
    if (!el) return;
    el.textContent = msg;
    el.className = `auth-alert ${kind === 'success' ? 'is-success' : 'is-error'}`;
  }

  function clearAlert(el) {
    if (!el) return;
    el.textContent = '';
    el.className = 'auth-alert';
  }

  function renderBuyerState() {
    const profile = loadBuyerProfile();
    if (profile) {
      els.buyerFormWrap.style.display = 'none';
      if (els.buyerEditWrap) els.buyerEditWrap.style.display = 'none';
      els.buyerActiveWrap.style.display = 'block';
      els.buyerActiveSummary.innerHTML = `
        <div><span>Full Name</span><strong>${escapeHtml(profile.name || '-')}</strong></div>
        <div><span>Company / Plant</span><strong>${escapeHtml(profile.company || '-')}</strong></div>
        <div><span>WhatsApp / Phone</span><strong>${escapeHtml(profile.phone || '-')}</strong></div>
        <div><span>Work Email</span><strong>${escapeHtml(profile.email || 'Not added')}</strong></div>
      `;
    } else {
      els.buyerFormWrap.style.display = 'block';
      els.buyerActiveWrap.style.display = 'none';
      if (els.buyerEditWrap) els.buyerEditWrap.style.display = 'none';
    }
  }

  function finishLoginPaint() {
    if (window.__VG_HYDRATE_TIMER) {
      clearTimeout(window.__VG_HYDRATE_TIMER);
      window.__VG_HYDRATE_TIMER = null;
    }
    document.documentElement.classList.remove('vg-hydrating');
    document.documentElement.classList.add('vg-ready');
  }

  function applyLoginCompanyBranding(company) {
    if (!company || typeof company !== 'object') return;
    const fullBrand = `${company.name || ''}${company.nameAccent ? ' ' + company.nameAccent : ''}`
      .replace(/\s+/g, ' ')
      .trim() || 'Raman Weightronics';
    document.title = `Login | ${fullBrand}`;

    if (els.brandName) {
      els.brandName.innerHTML = `${escapeHtml(company.name || 'RAMAN')}<span>${escapeHtml(company.nameAccent || '')}</span>`;
    }
    if (els.brandTagline) {
      const tag = String(company.tagline || '').trim();
      els.brandTagline.textContent = tag || 'B2B Procurement Portal';
    }
    if (company.logoImage && els.brandLogoImg && els.brandMark) {
      els.brandMark.style.display = 'none';
      els.brandLogoImg.src = company.logoImage;
      els.brandLogoImg.alt = `${fullBrand} Logo`;
      els.brandLogoImg.style.display = 'block';
    }
    if (els.whatsappHelpLink) {
      const waNum = sanitizeWhatsappNumber(company.whatsappNumber);
      els.whatsappHelpLink.href = `https://wa.me/${waNum}?text=${encodeURIComponent(
        `Hello ${fullBrand} Support, I need assistance with B2B portal access.`
      )}`;
    }
  }

  async function hydrateBranding() {
    let cached = null;
    try {
      const raw = localStorage.getItem(CONTENT_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.company) cached = parsed;
      }
    } catch {
      // ignore cache read errors
    }

    let cachedSig = '';
    if (cached && cached.company) {
      applyLoginCompanyBranding(cached.company);
      cachedSig = JSON.stringify(cached.company);
      finishLoginPaint();
    } else {
      applyLoginCompanyBranding(DEFAULT_CONTENT.company || {});
    }

    let company = null;
    if (window.location.protocol !== 'file:') {
      if (window.__VG_CONTENT_PREFETCH) {
        try {
          const prefetched = await window.__VG_CONTENT_PREFETCH;
          if (prefetched && prefetched.company) {
            company = prefetched.company;
            try {
              localStorage.setItem(CONTENT_CACHE_KEY, JSON.stringify(prefetched));
            } catch {}
          }
        } catch {}
      }
      if (!company) {
        for (const url of ['/api/content', 'data/site-content.json']) {
          try {
            const resp = await fetch(url, { cache: 'no-store' });
            if (!resp.ok) continue;
            const data = await resp.json();
            if (data && data.company) {
              company = data.company;
              try {
                localStorage.setItem(CONTENT_CACHE_KEY, JSON.stringify(data));
              } catch {}
              break;
            }
          } catch {
            // try next
          }
        }
      }
    }

    if (company && JSON.stringify(company) !== cachedSig) {
      applyLoginCompanyBranding(company);
    }
    finishLoginPaint();
  }

  function initEvents() {
    if (els.buyerLoginForm) {
      els.buyerLoginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearAlert(els.buyerAlert);
        const name = els.buyerName.value.trim();
        const company = els.buyerCompany.value.trim();
        const phone = els.buyerPhone.value.trim();
        const email = els.buyerEmail.value.trim();

        if (!name || !company || !phone) {
          showAlert(els.buyerAlert, 'Please enter your name, company name, and WhatsApp/phone number.', 'error');
          return;
        }

        const profile = {
          name,
          company,
          phone,
          email,
          signedInAt: new Date().toISOString()
        };
        saveBuyerProfile(profile);
        await syncBuyerToServer(profile, { source: 'login-page' });
        showAlert(els.buyerAlert, 'Buyer profile signed in! Redirecting to catalog...', 'success');
        setTimeout(() => {
          window.location.href = 'index.html';
        }, 650);
      });
    }

    if (els.buyerEditInfoBtn) {
      els.buyerEditInfoBtn.addEventListener('click', () => {
        const cur = loadBuyerProfile();
        if (!cur || !els.buyerEditWrap) return;
        clearAlert(els.buyerActiveAlert);
        clearAlert(els.buyerEditAlert);
        if (els.editBuyerPageName) els.editBuyerPageName.value = cur.name || '';
        if (els.editBuyerPageCompany) els.editBuyerPageCompany.value = cur.company || '';
        if (els.editBuyerPagePhone) els.editBuyerPagePhone.value = cur.phone || '';
        if (els.editBuyerPageEmail) els.editBuyerPageEmail.value = cur.email || '';
        els.buyerActiveWrap.style.display = 'none';
        els.buyerEditWrap.style.display = 'block';
      });
    }

    if (els.buyerCancelEditBtn) {
      els.buyerCancelEditBtn.addEventListener('click', () => {
        if (els.buyerEditWrap) els.buyerEditWrap.style.display = 'none';
        if (els.buyerActiveWrap) els.buyerActiveWrap.style.display = 'block';
      });
    }

    if (els.buyerEditForm) {
      els.buyerEditForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearAlert(els.buyerEditAlert);
        const prev = loadBuyerProfile() || {};
        const name = els.editBuyerPageName ? els.editBuyerPageName.value.trim() : '';
        const company = els.editBuyerPageCompany ? els.editBuyerPageCompany.value.trim() : '';
        const phone = els.editBuyerPagePhone ? els.editBuyerPagePhone.value.trim() : '';
        const email = els.editBuyerPageEmail ? els.editBuyerPageEmail.value.trim() : '';

        if (!name || !company || !phone) {
          showAlert(els.buyerEditAlert, 'Name, company name, and phone number are required.', 'error');
          return;
        }

        const updated = {
          ...prev,
          name,
          company,
          phone,
          email,
          updatedAt: new Date().toISOString()
        };
        saveBuyerProfile(updated);
        await syncBuyerToServer(updated, {
          id: prev.customerId || '',
          previousPhone: prev.phone || '',
          previousEmail: prev.email || '',
          isProfileUpdate: true,
          source: 'login-page-edit'
        });
        renderBuyerState();
        showAlert(els.buyerActiveAlert, 'Login information updated & synced successfully!', 'success');
      });
    }

    if (els.buyerSignOutBtn) {
      els.buyerSignOutBtn.addEventListener('click', () => {
        clearBuyerProfile();
        renderBuyerState();
      });
    }
  }

  function bootLogin() {
    initEvents();
    renderBuyerState();
    hydrateBranding();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootLogin);
  } else {
    bootLogin();
  }
})();

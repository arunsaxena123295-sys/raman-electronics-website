/**
 * Fashionable Split-Screen Login Page Logic
 * Supports B2B Buyer profile sign-in (syncs with RFQ & Contact forms) and
 * real server-authenticated Admin Login (/api/login -> admin.html).
 */
(function () {
  'use strict';

  const BUYER_STORAGE_KEY = 'vanguard_b2b_buyer_v1';
  const ADMIN_USER_HINT_KEY = 'vanguard_admin_user_hint';
  const DEFAULT_CONTENT = window.VANGUARD_DEFAULT_CONTENT || { company: {} };

  const els = {
    brandLogoImg: document.getElementById('loginBrandLogoImg'),
    brandMark: document.getElementById('loginBrandMark'),
    brandName: document.getElementById('loginBrandName'),
    brandTagline: document.getElementById('loginBrandTagline'),
    roleTabs: document.querySelectorAll('[data-role-tab]'),
    buyerPane: document.getElementById('buyerPane'),
    adminPane: document.getElementById('adminPane'),
    buyerFormWrap: document.getElementById('buyerFormWrap'),
    buyerActiveWrap: document.getElementById('buyerActiveWrap'),
    buyerActiveSummary: document.getElementById('buyerActiveSummary'),
    buyerSignOutBtn: document.getElementById('buyerSignOutBtn'),
    buyerLoginForm: document.getElementById('buyerLoginForm'),
    buyerName: document.getElementById('buyerName'),
    buyerCompany: document.getElementById('buyerCompany'),
    buyerPhone: document.getElementById('buyerPhone'),
    buyerEmail: document.getElementById('buyerEmail'),
    buyerAlert: document.getElementById('buyerAlert'),
    adminFormWrap: document.getElementById('adminFormWrap'),
    adminActiveWrap: document.getElementById('adminActiveWrap'),
    adminActiveUser: document.getElementById('adminActiveUser'),
    adminLogoutBtn: document.getElementById('adminLogoutBtn'),
    adminLoginForm: document.getElementById('adminLoginForm'),
    adminUsername: document.getElementById('adminUsername'),
    adminPassword: document.getElementById('adminPassword'),
    rememberAdminUser: document.getElementById('rememberAdminUser'),
    adminAlert: document.getElementById('adminAlert'),
    adminSubmitBtn: document.getElementById('adminSubmitBtn'),
    pwdToggleBtn: document.getElementById('pwdToggleBtn'),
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

  function switchTab(tabName) {
    els.roleTabs.forEach((btn) => {
      const active = btn.getAttribute('data-role-tab') === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (els.buyerPane) els.buyerPane.classList.toggle('is-active', tabName === 'buyer');
    if (els.adminPane) els.adminPane.classList.toggle('is-active', tabName === 'admin');
  }

  function renderBuyerState() {
    const profile = loadBuyerProfile();
    if (profile) {
      els.buyerFormWrap.style.display = 'none';
      els.buyerActiveWrap.style.display = 'block';
      els.buyerActiveSummary.innerHTML =
        `<strong>${escapeHtml(profile.name)}</strong>` +
        (profile.company ? ` &bull; ${escapeHtml(profile.company)}` : '') +
        (profile.phone ? `<br/>${escapeHtml(profile.phone)}` : '');
    } else {
      els.buyerFormWrap.style.display = 'block';
      els.buyerActiveWrap.style.display = 'none';
    }
  }

  async function hydrateBranding() {
    let company = DEFAULT_CONTENT.company || {};
    if (window.location.protocol !== 'file:') {
      for (const url of ['/api/content', 'data/site-content.json']) {
        try {
          const resp = await fetch(url, { cache: 'no-store' });
          if (!resp.ok) continue;
          const data = await resp.json();
          if (data && data.company) {
            company = data.company;
            break;
          }
        } catch {
          // try next
        }
      }
    }

    const fullBrand = `${company.name || ''}${company.nameAccent ? ' ' + company.nameAccent : ''}`
      .replace(/\s+/g, ' ')
      .trim() || 'Vanguard Industrial';
    document.title = `Login | ${fullBrand}`;

    if (els.brandName) {
      els.brandName.innerHTML = `${escapeHtml(company.name || 'VANGUARD')}<span>${escapeHtml(company.nameAccent || '')}</span>`;
    }
    if (els.brandTagline) {
      const tag = String(company.tagline || '').trim();
      els.brandTagline.textContent = tag || 'B2B Portal & Visual Studio';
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

  async function checkAdminSession() {
    if (window.location.protocol === 'file:') return;
    try {
      const resp = await fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && data.authenticated) {
        els.adminFormWrap.style.display = 'none';
        els.adminActiveWrap.style.display = 'block';
        els.adminActiveUser.textContent = `Signed in as ${data.username || 'admin'}`;
      }
    } catch {
      // Keep login form visible
    }
  }

  function initEvents() {
    els.roleTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        switchTab(btn.getAttribute('data-role-tab'));
      });
    });

    if (els.pwdToggleBtn && els.adminPassword) {
      els.pwdToggleBtn.addEventListener('click', () => {
        const isPwd = els.adminPassword.type === 'password';
        els.adminPassword.type = isPwd ? 'text' : 'password';
        els.pwdToggleBtn.setAttribute('aria-pressed', String(isPwd));
        els.pwdToggleBtn.setAttribute('aria-label', isPwd ? 'Hide password' : 'Show password');
      });
    }

    if (els.buyerLoginForm) {
      els.buyerLoginForm.addEventListener('submit', (e) => {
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

        saveBuyerProfile({
          name,
          company,
          phone,
          email,
          signedInAt: new Date().toISOString()
        });
        showAlert(els.buyerAlert, 'Buyer profile signed in! Redirecting to catalog...', 'success');
        setTimeout(() => {
          window.location.href = 'index.html';
        }, 650);
      });
    }

    if (els.buyerSignOutBtn) {
      els.buyerSignOutBtn.addEventListener('click', () => {
        clearBuyerProfile();
        renderBuyerState();
      });
    }

    // Restore remembered admin username (never stores password)
    try {
      const remembered = localStorage.getItem(ADMIN_USER_HINT_KEY);
      if (remembered && els.adminUsername) {
        els.adminUsername.value = remembered;
        if (els.rememberAdminUser) els.rememberAdminUser.checked = true;
      }
    } catch {
      // ignore
    }

    if (els.adminLoginForm) {
      els.adminLoginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearAlert(els.adminAlert);
        const username = els.adminUsername.value.trim();
        const password = els.adminPassword.value;
        if (!username || !password) {
          showAlert(els.adminAlert, 'Please enter both admin username and password.', 'error');
          return;
        }

        els.adminSubmitBtn.disabled = true;
        els.adminSubmitBtn.textContent = 'Verifying Credentials...';

        try {
          const resp = await fetch('/api/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
          });
          const data = await resp.json().catch(() => ({}));
          if (!resp.ok) {
            throw new Error(data.error || `Sign in failed (${resp.status})`);
          }
          try {
            if (els.rememberAdminUser && els.rememberAdminUser.checked) {
              localStorage.setItem(ADMIN_USER_HINT_KEY, username);
            } else {
              localStorage.removeItem(ADMIN_USER_HINT_KEY);
            }
          } catch {
            // ignore
          }
          showAlert(els.adminAlert, 'Admin authenticated! Opening Visual Studio...', 'success');
          window.location.href = 'admin.html';
        } catch (err) {
          showAlert(
            els.adminAlert,
            err.message || 'Unable to connect to authentication API. Start local server or check environment config.',
            'error'
          );
        } finally {
          els.adminSubmitBtn.disabled = false;
          els.adminSubmitBtn.textContent = 'Sign In as Administrator';
        }
      });
    }

    if (els.adminLogoutBtn) {
      els.adminLogoutBtn.addEventListener('click', async () => {
        try {
          await fetch('/api/logout', { method: 'POST', credentials: 'same-origin', body: '{}' });
        } catch {
          // ignore
        }
        els.adminActiveWrap.style.display = 'none';
        els.adminFormWrap.style.display = 'block';
      });
    }
  }

  function applyInitialTabFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    if (tab === 'admin') {
      switchTab('admin');
    } else {
      switchTab('buyer');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    applyInitialTabFromUrl();
    initEvents();
    renderBuyerState();
    hydrateBranding();
    checkAdminSession();
  });
})();

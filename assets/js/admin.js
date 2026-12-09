/**
 * Vanguard Visual Studio — Canva-Like Admin Editor
 * Communicates with /api/login, /api/session, /api/content, /api/upload,
 * and the sandboxed live preview iframe (?editorPreview=1).
 */

(function () {
  'use strict';

  const DEFAULT_CONTENT = window.VANGUARD_DEFAULT_CONTENT;
  const ADMIN_USER_HINT_KEY = 'vanguard_admin_user_hint';
  const DRAFT_BACKUP_KEY = 'vg_admin_unsaved_backup_v1';
  const CONTENT_CACHE_KEY = 'vg_site_content_cache_v1';
  const INQUIRIES_STORAGE_KEY = 'vg_whatsapp_inquiries_v1';
  const BUYER_LOGINS_BACKUP_KEY = 'vg_buyer_logins_v1';

  const CUSTOMER_CATEGORIES = [
    { slug: 'new-customer', label: 'New Customer' },
    { slug: 'months-with-us', label: 'Months With Us (1-11m)' },
    { slug: '1-year', label: '1+ Year With Us' },
    { slug: '3-years', label: '3+ Years With Us' },
    { slug: '5-years-vip', label: '5+ Years VIP Partner' },
    { slug: 'dealer', label: 'OEM / Bulk Dealer' }
  ];

  const LEAD_STAGES = [
    { slug: 'none', label: 'Not Marked' },
    { slug: 'standard', label: 'Lead ★' },
    { slug: 'warm', label: 'Warm Lead' },
    { slug: 'hot', label: 'Hot Lead' },
    { slug: 'qualified', label: 'Qualified' },
    { slug: 'converted', label: 'Converted' }
  ];

  const state = {
    authenticated: false,
    username: '',
    adminSession: null,
    savedContent: null,
    draftContent: null,
    isDirty: false,
    activeTab: 'inspector', // 'inspector' | 'products' | 'categories' | 'company' | 'inquiries' | 'logins'
    selectedTarget: null,
    editingProductId: null,
    editingCategoryId: null,
    productFilter: '',
    iframeReady: false,
    contentSource: '',
    storageWarning: '',
    lastSaveError: '',
    diagnostics: null,
    pendingBackup: null,
    inquiries: [],
    inquiriesSource: '',
    selectedInquiryId: null,
    inquiryFilter: '',
    inquiryStatusFilter: 'all',
    inquirySourceFilter: 'all',
    inquiryLeadFilter: 'all',
    inquiryCatFilter: 'all',
    inquiryProductCatFilter: 'all',
    inquiryDateFilter: 'all',
    inquiryCustomDate: '',
    buyers: [],
    buyersSource: '',
    selectedBuyerId: null,
    buyerFilter: '',
    buyerCatFilter: 'all',
    buyerLeadFilter: 'all',
    buyerDateFilter: 'all',
    buyerCustomDate: '',
    showAddBuyerForm: false,
    catalogPickerCategory: 'all',
    selectedCatalogSkus: new Set()
  };

  const cropState = {
    img: null,
    filename: 'image.png',
    aspect: 'free',
    zoom: 1,
    panX: 0,
    panY: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
    onApply: null
  };

  const els = {
    loginGate: document.getElementById('loginGate'),
    adminLoginForm: document.getElementById('adminLoginForm'),
    loginUsername: document.getElementById('loginUsername'),
    loginPassword: document.getElementById('loginPassword'),
    loginErrorBox: document.getElementById('loginErrorBox'),
    loginSubmitBtn: document.getElementById('loginSubmitBtn'),

    editorShell: document.getElementById('editorShell'),
    dirtyBadge: document.getElementById('dirtyBadge'),
    saveChangesBtn: document.getElementById('saveChangesBtn'),
    cancelChangesBtn: document.getElementById('cancelChangesBtn'),
    logoutBtn: document.getElementById('logoutBtn'),
    iframeContainer: document.getElementById('iframeContainer'),
    canvasHintBar: document.getElementById('canvasHintBar'),
    inquiriesStage: document.getElementById('inquiriesStage'),
    loginsStage: document.getElementById('loginsStage'),
    adminInquiryBadge: document.getElementById('adminInquiryBadge'),
    adminLoginBadge: document.getElementById('adminLoginBadge'),
    previewFrame: document.getElementById('previewFrame'),
    propertiesPanel: document.getElementById('propertiesPanel'),
    studioToast: document.getElementById('studioToast'),
    studioWorkspace: document.getElementById('studioWorkspace'),
    mobilePaneBar: document.getElementById('mobilePaneBar'),
    studioTopTitle: document.getElementById('studioTopTitle'),
    storageAlertBanner: document.getElementById('storageAlertBanner'),

    // Cropper modal
    cropModalBackdrop: document.getElementById('cropModalBackdrop'),
    cropCanvas: document.getElementById('cropCanvas'),
    cropAspectRow: document.getElementById('cropAspectRow'),
    cropZoomRange: document.getElementById('cropZoomRange'),
    cropZoomLabel: document.getElementById('cropZoomLabel'),
    cropOffsetX: document.getElementById('cropOffsetX'),
    cropOffsetY: document.getElementById('cropOffsetY'),
    cropUploadStatus: document.getElementById('cropUploadStatus'),
    cropCloseBtn: document.getElementById('cropCloseBtn'),
    cropCancelBtn: document.getElementById('cropCancelBtn'),
    cropApplyBtn: document.getElementById('cropApplyBtn')
  };

  /* --------------------------------------------------------------------------
     Helpers & API Calls
     -------------------------------------------------------------------------- */
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function showToast(message) {
    els.studioToast.textContent = message;
    els.studioToast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.studioToast.classList.remove('is-visible');
    }, 2800);
  }

  async function apiJson(url, options = {}) {
    const resp = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const err = new Error(data.error || `Request failed (${resp.status})`);
      err.status = resp.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function saveDraftBackup() {
    if (!state.draftContent) return;
    try {
      localStorage.setItem(
        DRAFT_BACKUP_KEY,
        JSON.stringify({ savedAt: new Date().toISOString(), content: state.draftContent })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  function clearDraftBackup() {
    state.pendingBackup = null;
    try {
      localStorage.removeItem(DRAFT_BACKUP_KEY);
    } catch {
      // ignore
    }
  }

  function readDraftBackup() {
    try {
      const raw = localStorage.getItem(DRAFT_BACKUP_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.content && parsed.content.company && parsed.content.blocks) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  function updateStorageAlertBanner() {
    const banner = els.storageAlertBanner;
    if (!banner) return;

    if (state.lastSaveError) {
      banner.className = 'storage-alert-banner is-error';
      banner.hidden = false;
      banner.innerHTML = `
        <div>
          <strong>Save Failed (Changes backed up locally):</strong> ${escapeHtml(state.lastSaveError)}
        </div>
        <div class="storage-alert-actions">
          <button type="button" class="btn-mini btn-mini-primary" id="bannerTestConnBtn">Test DB</button>
          <button type="button" class="btn-mini" id="bannerDismissBtn">Dismiss</button>
        </div>`;
    } else if (state.pendingBackup) {
      banner.className = 'storage-alert-banner is-warn';
      banner.hidden = false;
      banner.innerHTML = `
        <div>
          <strong>Unsaved local backup found</strong> (${escapeHtml(
            new Date(state.pendingBackup.savedAt || Date.now()).toLocaleString()
          )}). Restore edits that were not published yet?
        </div>
        <div class="storage-alert-actions">
          <button type="button" class="btn-mini btn-mini-primary" id="bannerRestoreBackupBtn">Restore Draft</button>
          <button type="button" class="btn-mini" id="bannerDiscardBackupBtn">Discard</button>
        </div>`;
    } else if (state.diagnostics && state.diagnostics.summary && !state.diagnostics.summary.persistenceReady) {
      const issue =
        (state.diagnostics.summary.blockingIssues && state.diagnostics.summary.blockingIssues[0]) ||
        'Database write persistence is not configured or lacks write permissions.';
      banner.className = 'storage-alert-banner is-error';
      banner.hidden = false;
      banner.innerHTML = `
        <div>
          <strong>Database Write Warning:</strong> ${escapeHtml(issue)}
        </div>
        <div class="storage-alert-actions">
          <button type="button" class="btn-mini btn-mini-primary" id="bannerOpenDbSettingsBtn">Check DB Settings</button>
        </div>`;
    } else if (state.storageWarning) {
      banner.className = 'storage-alert-banner is-warn';
      banner.hidden = false;
      banner.innerHTML = `
        <div>
          <strong>Database Read Warning:</strong> Loaded fallback (${escapeHtml(
            state.contentSource || 'static'
          )}) because backend reported: ${escapeHtml(state.storageWarning)}
        </div>
        <div class="storage-alert-actions">
          <button type="button" class="btn-mini" id="bannerOpenDbSettingsBtn">Diagnostics</button>
        </div>`;
    } else {
      banner.hidden = true;
      banner.innerHTML = '';
      return;
    }

    const dismissBtn = document.getElementById('bannerDismissBtn');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', () => {
        state.lastSaveError = '';
        updateStorageAlertBanner();
      });
    }
    const testBtn = document.getElementById('bannerTestConnBtn');
    if (testBtn) {
      testBtn.addEventListener('click', () => {
        setActiveTab('company');
        runStorageDiagnostics(true);
      });
    }
    const openDbBtn = document.getElementById('bannerOpenDbSettingsBtn');
    if (openDbBtn) {
      openDbBtn.addEventListener('click', () => {
        setActiveTab('company');
        runStorageDiagnostics(true);
      });
    }
    const restoreBtn = document.getElementById('bannerRestoreBackupBtn');
    if (restoreBtn) {
      restoreBtn.addEventListener('click', () => {
        const backupContent = state.pendingBackup && state.pendingBackup.content;
        if (!backupContent) return;
        backupContent.blocks = { ...DEFAULT_CONTENT.blocks, ...(backupContent.blocks || {}) };
        backupContent.design = { ...(DEFAULT_CONTENT.design || {}), ...(backupContent.design || {}) };
        state.draftContent = deepClone(backupContent);
        state.pendingBackup = null;
        pushDraftToPreview();
        renderPanel();
        updateStorageAlertBanner();
        showToast('Restored unsaved local edits — click Save Changes to publish');
      });
    }
    const discardBtn = document.getElementById('bannerDiscardBackupBtn');
    if (discardBtn) {
      discardBtn.addEventListener('click', () => {
        clearDraftBackup();
        updateStorageAlertBanner();
      });
    }
  }

  async function runStorageDiagnostics(renderIntoSettings = false) {
    try {
      const diag = await apiJson('/api/diagnostics', { method: 'GET' });
      state.diagnostics = diag;
      updateStorageAlertBanner();
      if (renderIntoSettings) {
        renderDiagResultBox(diag);
      }
      return diag;
    } catch (err) {
      if (renderIntoSettings) {
        renderDiagResultBox({ error: err.message });
      }
      return null;
    }
  }

  function renderDiagResultBox(diag) {
    const box = document.getElementById('dbDiagResult');
    if (!box) return;
    box.hidden = false;
    if (!diag || diag.error) {
      box.innerHTML = `<span class="diag-badge-err">Error</span> ${escapeHtml((diag && diag.error) || 'Diagnostics failed')}`;
      return;
    }
    const ready = diag.summary && diag.summary.persistenceReady;
    const rawBackends = diag.summary && diag.summary.activeBackends;
    const backends = Array.isArray(rawBackends)
      ? rawBackends.length
        ? rawBackends.join(', ')
        : 'None'
      : rawBackends || 'None';
    const rawIssues = diag.summary && diag.summary.blockingIssues;
    const issues = Array.isArray(rawIssues) ? rawIssues : rawIssues ? [rawIssues] : [];
    const rawWarns = diag.summary && diag.summary.warnings;
    const warns = Array.isArray(rawWarns) ? rawWarns : rawWarns ? [rawWarns] : [];

    let html = `
      <div style="margin-bottom:6px;">
        <span class="${ready ? 'diag-badge-ok' : 'diag-badge-err'}">${ready ? 'Persistence Ready' : 'Write Blocked'}</span>
        <strong style="margin-left:6px;">Env:</strong> ${escapeHtml(diag.environment || 'unknown')} &bull;
        <strong>Active DB:</strong> ${escapeHtml(backends)}
      </div>`;

    if (diag.github && diag.github.configured) {
      html += `<div><strong>GitHub:</strong> ${escapeHtml(diag.github.repo || '')} (${escapeHtml(
        diag.github.branch || 'main'
      )}) &bull; Push: ${diag.github.canPush ? 'Yes' : 'No'}</div>`;
    }
    if (diag.redis && diag.redis.configured) {
      html += `<div><strong>Redis / KV:</strong> ${diag.redis.connected ? 'Connected' : 'Error'}</div>`;
    }
    if (issues.length) {
      html += `<div style="color:#fca5a5; margin-top:6px;">${issues.map((i) => escapeHtml(i)).join('<br/>')}</div>`;
    }
    if (warns.length) {
      html += `<div style="color:#fde68a; margin-top:6px;">${warns.map((w) => escapeHtml(w)).join('<br/>')}</div>`;
    }
    box.innerHTML = html;
  }

  function setDirty(dirty) {
    state.isDirty = dirty;
    els.saveChangesBtn.disabled = !dirty;
    els.cancelChangesBtn.disabled = !dirty;
    els.dirtyBadge.textContent = dirty ? 'Unsaved changes' : 'All changes saved';
    els.dirtyBadge.className = `status-pill ${dirty ? 'is-dirty' : 'is-saved'}`;
  }

  function pushDraftToPreview() {
    setDirty(true);
    saveDraftBackup();
    if (state.iframeReady && els.previewFrame.contentWindow) {
      els.previewFrame.contentWindow.postMessage(
        { type: 'VG_EDITOR_APPLY_CONTENT', content: state.draftContent },
        window.location.origin
      );
    }
  }

  function highlightInPreview(target) {
    if (state.iframeReady && els.previewFrame.contentWindow) {
      els.previewFrame.contentWindow.postMessage(
        { type: 'VG_EDITOR_HIGHLIGHT', target },
        window.location.origin
      );
    }
  }

  function scrollPreviewTo(selector) {
    if (state.iframeReady && els.previewFrame.contentWindow && selector) {
      els.previewFrame.contentWindow.postMessage(
        { type: 'VG_EDITOR_SCROLL_TO', selector },
        window.location.origin
      );
    }
  }

  /* --------------------------------------------------------------------------
     Authentication & Bootstrapping
     -------------------------------------------------------------------------- */
  async function checkSession() {
    try {
      const res = await apiJson('/api/session', { method: 'GET' });
      if (res.authenticated) {
        state.authenticated = true;
        state.username = res.username || 'admin';
        await enterEditor();
      } else {
        showLoginGate();
      }
    } catch {
      showLoginGate(
        'Backend API is unreachable. Run locally via start-server.bat / server.ps1 or configure your hosting API environment.'
      );
    }
  }

  function showLoginGate(msg = '') {
    document.body.classList.remove('is-editor-active');
    els.loginGate.style.display = 'grid';
    els.editorShell.style.display = 'none';
    if (msg) {
      els.loginErrorBox.textContent = msg;
      els.loginErrorBox.classList.add('is-visible');
    } else {
      els.loginErrorBox.classList.remove('is-visible');
    }
  }

  async function enterEditor() {
    document.body.classList.add('is-editor-active');
    els.loginGate.style.display = 'none';
    els.editorShell.style.display = 'flex';
    await Promise.all([loadContentFromServer(), loadInquiriesFromServer(), loadBuyersFromServer()]);
    renderPanel();
    runStorageDiagnostics(false);
  }

  async function loadContentFromServer() {
    let loaded = null;
    state.contentSource = '';
    state.storageWarning = '';
    for (const url of ['/api/content', 'data/site-content.json']) {
      try {
        const resp = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
        if (!resp.ok) continue;
        const srcHeader = resp.headers.get('X-Content-Source');
        const warnHeader = resp.headers.get('X-Storage-Warning');
        const data = await resp.json();
        if (data && data.company && data.blocks && data.categories && data.products) {
          loaded = data;
          state.contentSource = srcHeader || url;
          state.storageWarning = warnHeader || '';
          break;
        }
      } catch {
        // Try next source
      }
    }
    if (loaded) {
      loaded.blocks = { ...DEFAULT_CONTENT.blocks, ...(loaded.blocks || {}) };
      loaded.design = { ...(DEFAULT_CONTENT.design || {}), ...(loaded.design || {}) };
      state.savedContent = deepClone(loaded);
      state.draftContent = deepClone(loaded);
      try {
        localStorage.setItem(CONTENT_CACHE_KEY, JSON.stringify(loaded));
      } catch {
        // Ignore storage quota errors
      }
    } else {
      state.savedContent = deepClone(DEFAULT_CONTENT);
      state.draftContent = deepClone(DEFAULT_CONTENT);
    }

    const backup = readDraftBackup();
    if (backup && JSON.stringify(backup.content) !== JSON.stringify(state.savedContent)) {
      state.pendingBackup = backup;
    } else {
      state.pendingBackup = null;
    }

    if (els.studioTopTitle && state.draftContent && state.draftContent.company) {
      const brand = `${state.draftContent.company.name || ''}${
        state.draftContent.company.nameAccent ? ' ' + state.draftContent.company.nameAccent : ''
      }`
        .replace(/\s+/g, ' ')
        .trim();
      if (brand) els.studioTopTitle.textContent = `${brand} Studio`;
    }
    setDirty(false);
    updateStorageAlertBanner();
    if (state.iframeReady && els.previewFrame.contentWindow) {
      els.previewFrame.contentWindow.postMessage(
        { type: 'VG_EDITOR_APPLY_CONTENT', content: state.draftContent },
        window.location.origin
      );
    }
  }

  async function hydrateGateBranding() {
    let company = (DEFAULT_CONTENT && DEFAULT_CONTENT.company) || {};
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
    const nameEl = document.getElementById('adminGateBrandName');
    const tagEl = document.getElementById('adminGateBrandTagline');
    const logoImg = document.getElementById('adminGateLogoImg');
    const brandMark = document.getElementById('adminGateBrandMark');
    if (nameEl) {
      nameEl.innerHTML = `${escapeHtml(company.name || 'VANGUARD')}<span>${escapeHtml(company.nameAccent || '')}</span>`;
    }
    if (tagEl && company.tagline) {
      tagEl.textContent = company.tagline;
    }
    if (company.logoImage && logoImg && brandMark) {
      brandMark.style.display = 'none';
      logoImg.src = company.logoImage;
      logoImg.style.display = 'block';
    }
  }

  function initAuthEvents() {
    const pwdToggleBtn = document.getElementById('adminPwdToggleBtn');
    const rememberHintEl = document.getElementById('rememberAdminHint');

    if (pwdToggleBtn && els.loginPassword) {
      pwdToggleBtn.addEventListener('click', () => {
        const isPwd = els.loginPassword.type === 'password';
        els.loginPassword.type = isPwd ? 'text' : 'password';
        pwdToggleBtn.setAttribute('aria-pressed', String(isPwd));
        pwdToggleBtn.setAttribute('aria-label', isPwd ? 'Hide password' : 'Show password');
      });
    }

    try {
      const remembered = localStorage.getItem(ADMIN_USER_HINT_KEY);
      if (remembered && els.loginUsername) {
        els.loginUsername.value = remembered;
        if (rememberHintEl) rememberHintEl.checked = true;
      }
    } catch {
      // ignore
    }

    els.adminLoginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      els.loginErrorBox.classList.remove('is-visible');
      els.loginSubmitBtn.disabled = true;
      els.loginSubmitBtn.textContent = 'Signing in...';

      try {
        const enteredUser = els.loginUsername.value.trim();
        const res = await apiJson('/api/login', {
          method: 'POST',
          body: JSON.stringify({
            username: enteredUser,
            password: els.loginPassword.value
          })
        });
        try {
          if (rememberHintEl && rememberHintEl.checked) {
            localStorage.setItem(ADMIN_USER_HINT_KEY, enteredUser);
          } else {
            localStorage.removeItem(ADMIN_USER_HINT_KEY);
          }
        } catch {
          // ignore
        }
        state.authenticated = true;
        state.username = res.username;
        els.loginPassword.value = '';
        await enterEditor();
        showToast('Signed in to Visual Studio');
      } catch (err) {
        els.loginErrorBox.textContent = err.message;
        els.loginErrorBox.classList.add('is-visible');
      } finally {
        els.loginSubmitBtn.disabled = false;
        els.loginSubmitBtn.textContent = 'Sign In to Visual Editor';
      }
    });

    els.logoutBtn.addEventListener('click', async () => {
      try {
        await apiJson('/api/logout', { method: 'POST', body: '{}' });
      } catch {
        // ignore
      }
      state.authenticated = false;
      showLoginGate();
    });
  }

  /* --------------------------------------------------------------------------
     Topbar, Viewport Switcher & Iframe Bridge
     -------------------------------------------------------------------------- */
  function setMobilePaneMode(mode) {
    if (!els.studioWorkspace || !els.mobilePaneBar) return;
    els.studioWorkspace.classList.remove('mobile-view-split', 'mobile-view-preview', 'mobile-view-editor');
    els.studioWorkspace.classList.add(`mobile-view-${mode}`);
    els.mobilePaneBar.querySelectorAll('[data-mobile-pane]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-mobile-pane') === mode);
    });
  }

  function initWorkspaceControls() {
    if (els.mobilePaneBar) {
      els.mobilePaneBar.querySelectorAll('[data-mobile-pane]').forEach((btn) => {
        btn.addEventListener('click', () => {
          setMobilePaneMode(btn.getAttribute('data-mobile-pane'));
        });
      });
    }

    document.querySelectorAll('[data-viewport]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-viewport]').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        const vp = btn.getAttribute('data-viewport');
        els.iframeContainer.classList.remove('vp-tablet', 'vp-mobile');
        if (vp === 'tablet') els.iframeContainer.classList.add('vp-tablet');
        if (vp === 'mobile') els.iframeContainer.classList.add('vp-mobile');
      });
    });

    document.querySelectorAll('[data-scroll-sel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.iframeReady && els.previewFrame.contentWindow) {
          els.previewFrame.contentWindow.postMessage(
            { type: 'VG_EDITOR_SCROLL_TO', selector: btn.getAttribute('data-scroll-sel') },
            window.location.origin
          );
        }
      });
    });

    document.querySelectorAll('.rail-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveTab(btn.getAttribute('data-tab'));
        if (window.innerWidth <= 860) {
          if (els.studioWorkspace && els.studioWorkspace.classList.contains('mobile-view-preview')) {
            setMobilePaneMode('editor');
          }
          if (els.propertiesPanel) {
            els.propertiesPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      });
    });

    els.saveChangesBtn.addEventListener('click', async () => {
      if (!state.isDirty) return;
      els.saveChangesBtn.disabled = true;
      els.saveChangesBtn.textContent = 'Saving...';
      saveDraftBackup();
      try {
        const res = await apiJson('/api/content', {
          method: 'PUT',
          body: JSON.stringify(state.draftContent)
        });
        state.savedContent = deepClone(state.draftContent);
        state.lastSaveError = '';
        clearDraftBackup();
        try {
          localStorage.setItem(CONTENT_CACHE_KEY, JSON.stringify(state.savedContent));
        } catch {
          // Ignore storage quota errors
        }
        setDirty(false);
        updateStorageAlertBanner();
        const backendLabel =
          res && Array.isArray(res.backends) && res.backends.length ? ` (${res.backends.join(' + ')})` : '';
        showToast(`Changes saved & published${backendLabel}`);
      } catch (err) {
        state.lastSaveError = err.message || 'Save failed';
        updateStorageAlertBanner();
        showToast(`Save failed: ${state.lastSaveError}`);
        els.saveChangesBtn.disabled = false;
        if (err && err.status === 401) {
          state.authenticated = false;
          showLoginGate('Your admin session expired. Sign in again — your edits are backed up locally to restore.');
        }
      } finally {
        els.saveChangesBtn.textContent = 'Save Changes';
      }
    });

    els.cancelChangesBtn.addEventListener('click', () => {
      if (!state.isDirty) return;
      state.draftContent = deepClone(state.savedContent);
      state.lastSaveError = '';
      clearDraftBackup();
      if (state.iframeReady && els.previewFrame.contentWindow) {
        els.previewFrame.contentWindow.postMessage(
          { type: 'VG_EDITOR_APPLY_CONTENT', content: state.draftContent },
          window.location.origin
        );
      }
      setDirty(false);
      updateStorageAlertBanner();
      renderPanel();
      showToast('Unsaved changes discarded');
    });

    window.addEventListener('message', (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || !msg.type) return;

      if (msg.type === 'VG_EDITOR_READY') {
        state.iframeReady = true;
        if (state.draftContent && els.previewFrame.contentWindow) {
          els.previewFrame.contentWindow.postMessage(
            { type: 'VG_EDITOR_APPLY_CONTENT', content: state.draftContent },
            window.location.origin
          );
        }
      } else if (msg.type === 'VG_EDITOR_SELECT' && msg.payload) {
        state.selectedTarget = msg.payload;
        if (msg.payload.kind === 'company') {
          setActiveTab('company');
        } else {
          setActiveTab('inspector');
        }
        if (window.innerWidth <= 860) {
          if (els.studioWorkspace && els.studioWorkspace.classList.contains('mobile-view-preview')) {
            setMobilePaneMode('editor');
          }
          if (els.propertiesPanel) {
            els.propertiesPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      }
    });
  }

  function setActiveTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.rail-btn').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-tab') === tab);
    });
    const isInquiries = tab === 'inquiries';
    const isLogins = tab === 'logins';
    const showCrmStage = isInquiries || isLogins;
    if (els.canvasHintBar) els.canvasHintBar.hidden = showCrmStage;
    if (els.iframeContainer) els.iframeContainer.hidden = showCrmStage;
    if (els.inquiriesStage) els.inquiriesStage.hidden = !isInquiries;
    if (els.loginsStage) els.loginsStage.hidden = !isLogins;
    if (showCrmStage && window.innerWidth <= 860) {
      setMobilePaneMode('split');
    }
    if (isInquiries) {
      renderInquiriesStage();
      Promise.all([loadInquiriesFromServer(), loadBuyersFromServer()]).then(() => {
        if (state.activeTab === 'inquiries') {
          renderInquiriesStage();
          renderInquiryDetailPanel();
        }
      });
    } else if (isLogins) {
      renderLoginsStage();
      Promise.all([loadBuyersFromServer(), loadInquiriesFromServer()]).then(() => {
        if (state.activeTab === 'logins') {
          renderLoginsStage();
          renderLoginDetailPanel();
        }
      });
    }
    renderPanel();
  }

  /* --------------------------------------------------------------------------
     Right Properties Panel Router
     -------------------------------------------------------------------------- */
  function renderPanel() {
    if (!state.draftContent) return;

    if (state.activeTab === 'inspector') {
      renderInspectorPanel();
    } else if (state.activeTab === 'design') {
      renderDesignPanel();
    } else if (state.activeTab === 'products') {
      renderProductsPanel();
    } else if (state.activeTab === 'categories') {
      renderCategoriesPanel();
    } else if (state.activeTab === 'company') {
      renderCompanyPanel();
    } else if (state.activeTab === 'inquiries') {
      renderInquiryDetailPanel();
    } else if (state.activeTab === 'logins') {
      renderLoginDetailPanel();
    }
  }

  /* --------------------------------------------------------------------------
     1. Visual Inspector Panel (Click-to-Select Element Editor)
     -------------------------------------------------------------------------- */
  function renderInspectorPanel() {
    const sel = state.selectedTarget;
    if (!sel) {
      els.propertiesPanel.innerHTML = `
        <div class="panel-header">
          <div class="panel-eyebrow">Visual Inspector</div>
          <h2>Select an Element</h2>
        </div>
        <div class="panel-card">
          <p style="font-size: 0.84rem; color: var(--studio-muted); line-height: 1.55;">
            Click any heading, paragraph, button, logo, image, section background, or product card in the live website preview on the left to inspect and edit it here.
          </p>
        </div>
        <div class="panel-card">
          <div class="field-group"><label>Quick Sections</label></div>
          <div style="display: grid; gap: 8px;">
            <button type="button" class="btn-mini" data-quick-block="nav.bar">Edit Menu Bar Colour</button>
            <button type="button" class="btn-mini" data-quick-block="nav.home">Edit Menu Links</button>
            <button type="button" class="btn-mini" data-quick-block="hero.title">Edit Hero Heading</button>
            <button type="button" class="btn-mini" data-quick-block="hero.bgImage">Replace / Crop Hero Image</button>
            <button type="button" class="btn-mini" data-quick-block="about.p1">Edit About Us Content</button>
            <button type="button" class="btn-mini" data-quick-block="vision.missionText">Edit Our Mission</button>
            <button type="button" class="btn-mini" id="jumpDesignBtn">Open Design A-to-Z Studio</button>
            <button type="button" class="btn-mini btn-mini-primary" id="jumpCompanyBtn">Company Logo, Contacts &amp; WhatsApp</button>
          </div>
        </div>`;

      els.propertiesPanel.querySelectorAll('[data-quick-block]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-quick-block');
          state.selectedTarget = { kind: 'block', id, label: id };
          highlightInPreview(state.selectedTarget);
          renderInspectorPanel();
        });
      });

      const jd = document.getElementById('jumpDesignBtn');
      if (jd) jd.addEventListener('click', () => setActiveTab('design'));
      const jc = document.getElementById('jumpCompanyBtn');
      if (jc) jc.addEventListener('click', () => setActiveTab('company'));
      return;
    }

    if (sel.kind === 'product') {
      renderInlineProductInspector(sel.productId);
      return;
    }

    const block = state.draftContent.blocks[sel.id];
    if (!block) {
      state.selectedTarget = null;
      renderInspectorPanel();
      return;
    }

    if (block.type === 'text') {
      renderTextBlockInspector(sel, block);
    } else if (block.type === 'button') {
      renderButtonBlockInspector(sel, block);
    } else if (block.type === 'image') {
      renderImageBlockInspector(sel, block);
    } else if (block.type === 'section') {
      renderSectionBlockInspector(sel, block);
    }
  }

  function getDefaultDesign() {
    return deepClone(DEFAULT_CONTENT.design || {});
  }

  function ensureDesignDraft() {
    if (!state.draftContent.design) {
      state.draftContent.design = getDefaultDesign();
    } else {
      state.draftContent.design = { ...getDefaultDesign(), ...state.draftContent.design };
    }
    return state.draftContent.design;
  }

  function renderCommonPositionCard(block) {
    const ox = Number(block.offsetX) || 0;
    const oy = Number(block.offsetY) || 0;
    const op = block.opacity !== '' && block.opacity !== undefined ? Number(block.opacity) : 1;
    return `
      <div class="panel-card">
        <div class="inspector-section-head">Position, Layer &amp; Visibility</div>
        <div class="grid-2">
          <div class="field-group">
            <label>Move Left / Right</label>
            <div class="slider-row">
              <input type="range" id="commonOffsetX" min="-160" max="160" step="2" value="${ox}" />
              <span class="slider-val" id="commonOffsetXVal">${ox}px</span>
            </div>
          </div>
          <div class="field-group">
            <label>Move Up / Down</label>
            <div class="slider-row">
              <input type="range" id="commonOffsetY" min="-160" max="160" step="2" value="${oy}" />
              <span class="slider-val" id="commonOffsetYVal">${oy}px</span>
            </div>
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="commonZIndex">Layer Order (Z-Index)</label>
            <input type="number" id="commonZIndex" min="-10" max="3000" placeholder="Auto" value="${escapeHtml(block.zIndex ?? '')}" />
          </div>
          <div class="field-group">
            <label>Opacity</label>
            <div class="slider-row">
              <input type="range" id="commonOpacity" min="0.1" max="1" step="0.05" value="${op}" />
              <span class="slider-val" id="commonOpacityVal">${Math.round(op * 100)}%</span>
            </div>
          </div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:4px;">
          <button type="button" class="btn-mini ${block.hidden ? 'is-off' : ''}" id="commonToggleHiddenBtn">
            ${block.hidden ? 'Hidden (Click to Show)' : 'Visible (Click to Hide)'}
          </button>
          <button type="button" class="btn-mini" id="commonResetPosBtn">Reset Position</button>
        </div>
      </div>`;
  }

  function wireCommonPositionCard(block, rerenderFn) {
    const oxEl = document.getElementById('commonOffsetX');
    const oyEl = document.getElementById('commonOffsetY');
    const opEl = document.getElementById('commonOpacity');
    const zEl = document.getElementById('commonZIndex');
    const hidBtn = document.getElementById('commonToggleHiddenBtn');
    const resetPosBtn = document.getElementById('commonResetPosBtn');

    if (oxEl) {
      oxEl.addEventListener('input', (e) => {
        block.offsetX = Number(e.target.value);
        const v = document.getElementById('commonOffsetXVal');
        if (v) v.textContent = `${block.offsetX}px`;
        pushDraftToPreview();
      });
    }
    if (oyEl) {
      oyEl.addEventListener('input', (e) => {
        block.offsetY = Number(e.target.value);
        const v = document.getElementById('commonOffsetYVal');
        if (v) v.textContent = `${block.offsetY}px`;
        pushDraftToPreview();
      });
    }
    if (zEl) {
      zEl.addEventListener('input', (e) => {
        block.zIndex = e.target.value;
        pushDraftToPreview();
      });
    }
    if (opEl) {
      opEl.addEventListener('input', (e) => {
        block.opacity = e.target.value === '1' ? '' : e.target.value;
        const v = document.getElementById('commonOpacityVal');
        if (v) v.textContent = `${Math.round(Number(e.target.value) * 100)}%`;
        pushDraftToPreview();
      });
    }
    if (hidBtn) {
      hidBtn.addEventListener('click', () => {
        block.hidden = !block.hidden;
        pushDraftToPreview();
        rerenderFn();
      });
    }
    if (resetPosBtn) {
      resetPosBtn.addEventListener('click', () => {
        block.offsetX = 0;
        block.offsetY = 0;
        block.zIndex = '';
        block.opacity = '';
        block.hidden = false;
        pushDraftToPreview();
        rerenderFn();
      });
    }
  }

  function renderTextBlockInspector(sel, block) {
    const rerender = () => renderTextBlockInspector(sel, block);
    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Text Element</div>
        <h2>${escapeHtml(sel.label || sel.id)}</h2>
      </div>
      <div class="panel-card">
        <div class="inspector-section-head">Content &amp; Typography</div>
        <div class="field-group">
          <label for="propTextVal">Text Content</label>
          <textarea id="propTextVal">${escapeHtml(block.text || '')}</textarea>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="propFontSize">Font Size (px)</label>
            <input type="number" id="propFontSize" min="10" max="80" placeholder="Default" value="${escapeHtml(block.fontSize || '')}" />
          </div>
          <div class="field-group">
            <label for="propFontWeight">Font Weight</label>
            <select id="propFontWeight">
              <option value="" ${!block.fontWeight ? 'selected' : ''}>Default</option>
              <option value="400" ${block.fontWeight === '400' ? 'selected' : ''}>Regular (400)</option>
              <option value="500" ${block.fontWeight === '500' ? 'selected' : ''}>Medium (500)</option>
              <option value="600" ${block.fontWeight === '600' ? 'selected' : ''}>SemiBold (600)</option>
              <option value="700" ${block.fontWeight === '700' ? 'selected' : ''}>Bold (700)</option>
              <option value="800" ${block.fontWeight === '800' ? 'selected' : ''}>ExtraBold (800)</option>
            </select>
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="propTextAlign">Text Alignment</label>
            <select id="propTextAlign">
              <option value="" ${!block.textAlign ? 'selected' : ''}>Default</option>
              <option value="left" ${block.textAlign === 'left' ? 'selected' : ''}>Left</option>
              <option value="center" ${block.textAlign === 'center' ? 'selected' : ''}>Center</option>
              <option value="right" ${block.textAlign === 'right' ? 'selected' : ''}>Right</option>
            </select>
          </div>
          <div class="field-group">
            <label for="propTextTransform">Text Case</label>
            <select id="propTextTransform">
              <option value="" ${!block.textTransform ? 'selected' : ''}>Default</option>
              <option value="none" ${block.textTransform === 'none' ? 'selected' : ''}>Normal</option>
              <option value="uppercase" ${block.textTransform === 'uppercase' ? 'selected' : ''}>UPPERCASE</option>
              <option value="capitalize" ${block.textTransform === 'capitalize' ? 'selected' : ''}>Capitalize</option>
            </select>
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="propLetterSpacing">Letter Spacing (em)</label>
            <input type="number" id="propLetterSpacing" step="0.01" min="-0.05" max="0.4" placeholder="Default" value="${escapeHtml(block.letterSpacing ?? '')}" />
          </div>
          <div class="field-group">
            <label for="propTextRadius">Badge Radius (px)</label>
            <input type="number" id="propTextRadius" min="0" max="50" placeholder="Default" value="${escapeHtml(block.borderRadius ?? '')}" />
          </div>
        </div>
        <div class="field-group">
          <label for="propTextPadding">Padding (e.g. 6px 14px)</label>
          <input type="text" id="propTextPadding" placeholder="Default" value="${escapeHtml(block.padding || '')}" />
        </div>
        <div class="field-group">
          <label>Text Colour</label>
          <div class="color-row">
            <input type="color" id="propTextColor" value="${escapeHtml(block.color || '#f1f5f9')}" />
            <button type="button" class="btn-mini" id="resetTextColorBtn">Reset</button>
          </div>
        </div>
        <div class="field-group">
          <label>Background Colour</label>
          <div class="color-row">
            <input type="color" id="propBgColor" value="${escapeHtml(block.bgColor || '#0b1220')}" />
            <button type="button" class="btn-mini" id="resetBgColorBtn">Reset</button>
          </div>
        </div>
      </div>
      ${renderCommonPositionCard(block)}`;

    document.getElementById('propTextVal').addEventListener('input', (e) => {
      block.text = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('propFontSize').addEventListener('input', (e) => {
      block.fontSize = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('propFontWeight').addEventListener('change', (e) => {
      block.fontWeight = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('propTextAlign').addEventListener('change', (e) => {
      block.textAlign = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('propTextTransform').addEventListener('change', (e) => {
      block.textTransform = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('propLetterSpacing').addEventListener('input', (e) => {
      block.letterSpacing = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('propTextRadius').addEventListener('input', (e) => {
      block.borderRadius = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('propTextPadding').addEventListener('input', (e) => {
      block.padding = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('propTextColor').addEventListener('input', (e) => {
      block.color = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetTextColorBtn').addEventListener('click', () => {
      block.color = '';
      document.getElementById('propTextColor').value = '#f1f5f9';
      pushDraftToPreview();
    });
    document.getElementById('propBgColor').addEventListener('input', (e) => {
      block.bgColor = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetBgColorBtn').addEventListener('click', () => {
      block.bgColor = '';
      document.getElementById('propBgColor').value = '#0b1220';
      pushDraftToPreview();
    });
    wireCommonPositionCard(block, rerender);
  }

  function renderButtonBlockInspector(sel, block) {
    const rerender = () => renderButtonBlockInspector(sel, block);
    const curShape = block.shape || '';
    const curRadius = block.borderRadius !== '' && block.borderRadius !== undefined ? Number(block.borderRadius) : '';
    const curSize = block.sizePreset || '';
    const curPx = block.paddingX !== '' && block.paddingX !== undefined ? Number(block.paddingX) : '';
    const curPy = block.paddingY !== '' && block.paddingY !== undefined ? Number(block.paddingY) : '';
    const curWidthMode = block.widthMode || '';
    const curAlign = block.alignSelf || '';
    const curPosMode = block.positionMode || '';
    const curCorner = block.fixedCorner || 'bottom-right';
    const curShadow = block.shadow || '';
    const isWhatsappLink = block.href === 'whatsapp://general' || String(sel.id || '').toLowerCase().includes('whatsapp');

    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">A-to-Z Button Designer</div>
        <h2>${escapeHtml(sel.label || sel.id)}</h2>
        <div style="display:flex; gap:6px; margin-top:8px; flex-wrap:wrap;">
          <button type="button" class="btn-mini" id="btnGoGlobalDesign">&larr; All Global Buttons</button>
          ${isWhatsappLink ? '<button type="button" class="btn-mini btn-mini-primary" id="btnGoWaSettings">Edit WhatsApp Number</button>' : ''}
        </div>
      </div>

      <div class="panel-card">
        <div class="inspector-section-head">Label &amp; Action</div>
        <div class="field-group">
          <label for="btnTextVal">Button Label</label>
          <input type="text" id="btnTextVal" value="${escapeHtml(block.text || '')}" />
        </div>
        <div class="field-group">
          <label for="btnHrefVal">Link / Action Target</label>
          <input type="text" id="btnHrefVal" value="${escapeHtml(block.href || '')}" placeholder="#products or whatsapp://general or https://..." />
          <div style="display:flex; gap:6px; margin-top:6px; flex-wrap:wrap;">
            <button type="button" class="btn-mini" data-preset-href="whatsapp://general">WhatsApp Quote</button>
            <button type="button" class="btn-mini" data-preset-href="#products">Catalog</button>
            <button type="button" class="btn-mini" data-preset-href="#inquiry-status">Status</button>
            <button type="button" class="btn-mini" data-preset-href="#contact">Contact</button>
          </div>
        </div>
      </div>

      <div class="panel-card">
        <div class="inspector-section-head">Button Shape, Size &amp; Width</div>
        <div class="field-group">
          <label>Shape Preset</label>
          <div class="pill-toggle-row">
            ${[
              ['', 'Global'],
              ['square', 'Square'],
              ['sharp', 'Sharp'],
              ['rounded', 'Rounded'],
              ['soft', 'Soft'],
              ['pill', 'Pill'],
              ['custom', 'Custom']
            ]
              .map(
                ([val, lbl]) =>
                  `<button type="button" class="pill-toggle ${curShape === val ? 'is-active' : ''}" data-btn-shape="${val}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="field-group">
          <label>Custom Corner Radius</label>
          <div class="slider-row">
            <input type="range" id="btnRadiusSlider" min="0" max="48" value="${curRadius !== '' ? curRadius : 10}" />
            <span class="slider-val" id="btnRadiusVal">${curRadius !== '' ? curRadius + 'px' : 'Auto'}</span>
          </div>
        </div>
        <div class="field-group">
          <label>Size Preset</label>
          <div class="pill-toggle-row">
            ${[
              ['', 'Global'],
              ['xs', 'XS'],
              ['sm', 'SM'],
              ['md', 'MD'],
              ['lg', 'LG'],
              ['xl', 'XL']
            ]
              .map(
                ([val, lbl]) =>
                  `<button type="button" class="pill-toggle ${curSize === val ? 'is-active' : ''}" data-btn-size="${val}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label>Padding X (Width)</label>
            <div class="slider-row">
              <input type="range" id="btnPxSlider" min="4" max="56" value="${curPx !== '' ? curPx : 18}" />
              <span class="slider-val" id="btnPxVal">${curPx !== '' ? curPx + 'px' : 'Auto'}</span>
            </div>
          </div>
          <div class="field-group">
            <label>Padding Y (Height)</label>
            <div class="slider-row">
              <input type="range" id="btnPySlider" min="2" max="36" value="${curPy !== '' ? curPy : 11}" />
              <span class="slider-val" id="btnPyVal">${curPy !== '' ? curPy + 'px' : 'Auto'}</span>
            </div>
          </div>
        </div>
        <div class="field-group">
          <label>Width Mode</label>
          <div class="pill-toggle-row">
            ${[
              ['', 'Default'],
              ['auto', 'Fit Text'],
              ['full', 'Full 100%'],
              ['custom', 'Fixed px']
            ]
              .map(
                ([val, lbl]) =>
                  `<button type="button" class="pill-toggle ${curWidthMode === val ? 'is-active' : ''}" data-btn-width="${val}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>
        ${
          curWidthMode === 'custom'
            ? `<div class="field-group">
                 <label for="btnCustomWidthVal">Exact Width (px)</label>
                 <input type="number" id="btnCustomWidthVal" min="60" max="600" placeholder="220" value="${escapeHtml(block.customWidth || 220)}" />
               </div>`
            : ''
        }
      </div>

      <div class="panel-card">
        <div class="inspector-section-head">Colors, Gradient, Border &amp; Shadow</div>
        <div class="grid-2">
          <div class="field-group">
            <label>Fill / Start</label>
            <div class="color-row">
              <input type="color" id="btnBgColor" value="${escapeHtml(block.bgColor || '#ea580c')}" />
              <button type="button" class="btn-mini" id="resetBtnBg">Reset</button>
            </div>
          </div>
          <div class="field-group">
            <label>Gradient End</label>
            <div class="color-row">
              <input type="color" id="btnGradEndColor" value="${escapeHtml(block.bgGradientEnd || '#f97316')}" />
              <button type="button" class="btn-mini" id="resetBtnGrad">Clear</button>
            </div>
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label>Text Colour</label>
            <div class="color-row">
              <input type="color" id="btnTextColor" value="${escapeHtml(block.color || '#ffffff')}" />
              <button type="button" class="btn-mini" id="resetBtnColor">Reset</button>
            </div>
          </div>
          <div class="field-group">
            <label>Border Colour</label>
            <div class="color-row">
              <input type="color" id="btnBorderColor" value="${escapeHtml(block.borderColor || '#fb923c')}" />
              <button type="button" class="btn-mini" id="resetBtnBorder">Clear</button>
            </div>
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="btnBorderWidth">Border Thickness (px)</label>
            <input type="number" id="btnBorderWidth" min="0" max="8" placeholder="Auto" value="${escapeHtml(block.borderWidth ?? '')}" />
          </div>
          <div class="field-group">
            <label for="btnFontSize">Font Size (px)</label>
            <input type="number" id="btnFontSize" min="10" max="32" placeholder="Auto" value="${escapeHtml(block.fontSize || '')}" />
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="btnFontWeight">Font Weight</label>
            <select id="btnFontWeight">
              <option value="" ${!block.fontWeight ? 'selected' : ''}>Global</option>
              <option value="500" ${block.fontWeight === '500' ? 'selected' : ''}>Medium (500)</option>
              <option value="600" ${block.fontWeight === '600' ? 'selected' : ''}>SemiBold (600)</option>
              <option value="700" ${block.fontWeight === '700' ? 'selected' : ''}>Bold (700)</option>
              <option value="800" ${block.fontWeight === '800' ? 'selected' : ''}>ExtraBold (800)</option>
            </select>
          </div>
          <div class="field-group">
            <label for="btnTransform">Text Case</label>
            <select id="btnTransform">
              <option value="" ${!block.textTransform ? 'selected' : ''}>Global</option>
              <option value="none" ${block.textTransform === 'none' ? 'selected' : ''}>Normal</option>
              <option value="uppercase" ${block.textTransform === 'uppercase' ? 'selected' : ''}>UPPERCASE</option>
              <option value="capitalize" ${block.textTransform === 'capitalize' ? 'selected' : ''}>Capitalize</option>
            </select>
          </div>
        </div>
        <div class="field-group">
          <label>Shadow Style</label>
          <div class="pill-toggle-row">
            ${[
              ['', 'Global'],
              ['none', 'None'],
              ['subtle', 'Soft'],
              ['glow', 'Glow'],
              ['hard', 'Hard']
            ]
              .map(
                ([val, lbl]) =>
                  `<button type="button" class="pill-toggle ${curShadow === val ? 'is-active' : ''}" data-btn-shadow="${val}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>
      </div>

      <div class="panel-card">
        <div class="inspector-section-head">Alignment, Order &amp; Floating Placement</div>
        <div class="field-group">
          <label>Horizontal Alignment</label>
          <div class="pill-toggle-row">
            ${[
              ['', 'Default'],
              ['left', 'Left'],
              ['center', 'Center'],
              ['right', 'Right']
            ]
              .map(
                ([val, lbl]) =>
                  `<button type="button" class="pill-toggle ${curAlign === val ? 'is-active' : ''}" data-btn-align="${val}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="btnFlexOrder">Order Priority</label>
            <input type="number" id="btnFlexOrder" min="-20" max="50" placeholder="Auto" value="${escapeHtml(block.order ?? '')}" />
          </div>
          <div class="field-group">
            <label>Position Mode</label>
            <div class="pill-toggle-row">
              <button type="button" class="pill-toggle ${curPosMode !== 'fixed' ? 'is-active' : ''}" data-btn-pos="flow">Inline</button>
              <button type="button" class="pill-toggle ${curPosMode === 'fixed' ? 'is-active' : ''}" data-btn-pos="fixed">Floating</button>
            </div>
          </div>
        </div>
        ${
          curPosMode === 'fixed'
            ? `<div class="field-group">
                 <label>Screen Corner</label>
                 <div class="pill-toggle-row">
                   ${[
                     ['bottom-right', 'Bottom-Right'],
                     ['bottom-left', 'Bottom-Left'],
                     ['top-right', 'Top-Right'],
                     ['top-left', 'Top-Left']
                   ]
                     .map(
                       ([val, lbl]) =>
                         `<button type="button" class="pill-toggle ${curCorner === val ? 'is-active' : ''}" data-btn-corner="${val}">${lbl}</button>`
                     )
                     .join('')}
                 </div>
               </div>
               <div class="grid-2">
                 <div class="field-group">
                   <label for="btnFixedX">Corner Offset X (px)</label>
                   <input type="number" id="btnFixedX" min="0" max="300" value="${escapeHtml(block.fixedOffsetX ?? 22)}" />
                 </div>
                 <div class="field-group">
                   <label for="btnFixedY">Corner Offset Y (px)</label>
                   <input type="number" id="btnFixedY" min="0" max="300" value="${escapeHtml(block.fixedOffsetY ?? 22)}" />
                 </div>
               </div>`
            : ''
        }
      </div>

      ${renderCommonPositionCard(block)}
      <div class="panel-card">
        <button type="button" class="btn-mini" id="resetAllBtnOverrides" style="width:100%; justify-content:center;">Reset All Style Overrides on This Button</button>
      </div>`;

    document.getElementById('btnGoGlobalDesign').addEventListener('click', () => {
      state.activeDesignSubTab = 'buttons';
      setActiveTab('design');
    });
    const waSetBtn = document.getElementById('btnGoWaSettings');
    if (waSetBtn) waSetBtn.addEventListener('click', () => setActiveTab('company'));

    document.getElementById('btnTextVal').addEventListener('input', (e) => {
      block.text = e.target.value;
      pushDraftToPreview();
    });
    const hrefInput = document.getElementById('btnHrefVal');
    hrefInput.addEventListener('input', (e) => {
      block.href = e.target.value;
      pushDraftToPreview();
    });
    els.propertiesPanel.querySelectorAll('[data-preset-href]').forEach((b) => {
      b.addEventListener('click', () => {
        hrefInput.value = b.getAttribute('data-preset-href');
        block.href = hrefInput.value;
        pushDraftToPreview();
      });
    });

    els.propertiesPanel.querySelectorAll('[data-btn-shape]').forEach((b) => {
      b.addEventListener('click', () => {
        const val = b.getAttribute('data-btn-shape');
        block.shape = val;
        if (val === 'square') block.borderRadius = 0;
        else if (val === 'sharp') block.borderRadius = 4;
        else if (val === 'rounded') block.borderRadius = 10;
        else if (val === 'soft') block.borderRadius = 16;
        else if (val === 'pill') block.borderRadius = 9999;
        else if (val === '') block.borderRadius = '';
        pushDraftToPreview();
        rerender();
      });
    });

    document.getElementById('btnRadiusSlider').addEventListener('input', (e) => {
      block.shape = 'custom';
      block.borderRadius = Number(e.target.value);
      const valEl = document.getElementById('btnRadiusVal');
      if (valEl) valEl.textContent = `${block.borderRadius}px`;
      pushDraftToPreview();
    });

    els.propertiesPanel.querySelectorAll('[data-btn-size]').forEach((b) => {
      b.addEventListener('click', () => {
        block.sizePreset = b.getAttribute('data-btn-size');
        if (block.sizePreset === '') {
          block.paddingX = '';
          block.paddingY = '';
        }
        pushDraftToPreview();
        rerender();
      });
    });

    document.getElementById('btnPxSlider').addEventListener('input', (e) => {
      block.paddingX = Number(e.target.value);
      const v = document.getElementById('btnPxVal');
      if (v) v.textContent = `${block.paddingX}px`;
      pushDraftToPreview();
    });
    document.getElementById('btnPySlider').addEventListener('input', (e) => {
      block.paddingY = Number(e.target.value);
      const v = document.getElementById('btnPyVal');
      if (v) v.textContent = `${block.paddingY}px`;
      pushDraftToPreview();
    });

    els.propertiesPanel.querySelectorAll('[data-btn-width]').forEach((b) => {
      b.addEventListener('click', () => {
        block.widthMode = b.getAttribute('data-btn-width');
        pushDraftToPreview();
        rerender();
      });
    });
    const cwInput = document.getElementById('btnCustomWidthVal');
    if (cwInput) {
      cwInput.addEventListener('input', (e) => {
        block.customWidth = e.target.value;
        pushDraftToPreview();
      });
    }

    document.getElementById('btnBgColor').addEventListener('input', (e) => {
      block.bgColor = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetBtnBg').addEventListener('click', () => {
      block.bgColor = '';
      block.bgGradientEnd = '';
      document.getElementById('btnBgColor').value = '#ea580c';
      pushDraftToPreview();
    });
    document.getElementById('btnGradEndColor').addEventListener('input', (e) => {
      if (!block.bgColor) block.bgColor = '#ea580c';
      block.bgGradientEnd = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetBtnGrad').addEventListener('click', () => {
      block.bgGradientEnd = '';
      pushDraftToPreview();
    });
    document.getElementById('btnTextColor').addEventListener('input', (e) => {
      block.color = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetBtnColor').addEventListener('click', () => {
      block.color = '';
      document.getElementById('btnTextColor').value = '#ffffff';
      pushDraftToPreview();
    });
    document.getElementById('btnBorderColor').addEventListener('input', (e) => {
      block.borderColor = e.target.value;
      if (block.borderWidth === '' || block.borderWidth === undefined) block.borderWidth = 1;
      pushDraftToPreview();
    });
    document.getElementById('resetBtnBorder').addEventListener('click', () => {
      block.borderColor = '';
      block.borderWidth = '';
      document.getElementById('btnBorderWidth').value = '';
      pushDraftToPreview();
    });
    document.getElementById('btnBorderWidth').addEventListener('input', (e) => {
      block.borderWidth = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('btnFontSize').addEventListener('input', (e) => {
      block.fontSize = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('btnFontWeight').addEventListener('change', (e) => {
      block.fontWeight = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('btnTransform').addEventListener('change', (e) => {
      block.textTransform = e.target.value;
      pushDraftToPreview();
    });

    els.propertiesPanel.querySelectorAll('[data-btn-shadow]').forEach((b) => {
      b.addEventListener('click', () => {
        block.shadow = b.getAttribute('data-btn-shadow');
        pushDraftToPreview();
        rerender();
      });
    });

    els.propertiesPanel.querySelectorAll('[data-btn-align]').forEach((b) => {
      b.addEventListener('click', () => {
        block.alignSelf = b.getAttribute('data-btn-align');
        pushDraftToPreview();
        rerender();
      });
    });

    document.getElementById('btnFlexOrder').addEventListener('input', (e) => {
      block.order = e.target.value;
      pushDraftToPreview();
    });

    els.propertiesPanel.querySelectorAll('[data-btn-pos]').forEach((b) => {
      b.addEventListener('click', () => {
        block.positionMode = b.getAttribute('data-btn-pos') === 'fixed' ? 'fixed' : '';
        pushDraftToPreview();
        rerender();
      });
    });
    els.propertiesPanel.querySelectorAll('[data-btn-corner]').forEach((b) => {
      b.addEventListener('click', () => {
        block.fixedCorner = b.getAttribute('data-btn-corner');
        pushDraftToPreview();
        rerender();
      });
    });
    const fxEl = document.getElementById('btnFixedX');
    const fyEl = document.getElementById('btnFixedY');
    if (fxEl) fxEl.addEventListener('input', (e) => { block.fixedOffsetX = e.target.value; pushDraftToPreview(); });
    if (fyEl) fyEl.addEventListener('input', (e) => { block.fixedOffsetY = e.target.value; pushDraftToPreview(); });

    wireCommonPositionCard(block, rerender);

    document.getElementById('resetAllBtnOverrides').addEventListener('click', () => {
      const preservedText = block.text;
      const preservedHref = block.href;
      Object.keys(block).forEach((k) => {
        if (k !== 'type') delete block[k];
      });
      block.text = preservedText;
      if (preservedHref !== undefined) block.href = preservedHref;
      pushDraftToPreview();
      rerender();
    });
  }

  function renderImageBlockInspector(sel, block) {
    const pos = parseObjectPosition(block.objectPosition);
    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Image Element</div>
        <h2>${escapeHtml(sel.label || sel.id)}</h2>
      </div>
      <div class="panel-card">
        <div class="img-preview-box">
          <img id="inspectorImgPreview" src="${escapeHtml(block.src)}" alt="" style="object-position: ${escapeHtml(block.objectPosition || '50% 50%')};" />
        </div>
        <div style="display: grid; gap: 8px; margin-bottom: 12px;">
          <label class="btn-studio-primary" style="justify-content:center; cursor:pointer;">
            Upload &amp; Crop New Image
            <input type="file" id="inspectorImgFile" accept="image/*" style="display:none;" />
          </label>
          <button type="button" class="btn-mini" id="recropCurrentBtn">Crop / Reposition Current Image</button>
        </div>
        <div class="field-group">
          <label for="imgUrlInput">Image Path / URL</label>
          <input type="text" id="imgUrlInput" value="${escapeHtml(block.src || '')}" />
        </div>
        <div class="field-group">
          <label for="imgAltInput">Alt Description</label>
          <input type="text" id="imgAltInput" value="${escapeHtml(block.alt || '')}" />
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="imgPosX">Focal X (${pos.x}%)</label>
            <input type="range" id="imgPosX" min="0" max="100" value="${pos.x}" />
          </div>
          <div class="field-group">
            <label for="imgPosY">Focal Y (${pos.y}%)</label>
            <input type="range" id="imgPosY" min="0" max="100" value="${pos.y}" />
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label>Image Radius</label>
            <div class="slider-row">
              <input type="range" id="imgRadiusSlider" min="0" max="48" value="${escapeHtml(block.borderRadius ?? 0)}" />
              <span class="slider-val" id="imgRadiusVal">${block.borderRadius !== '' && block.borderRadius !== undefined ? block.borderRadius + 'px' : 'Auto'}</span>
            </div>
          </div>
          <div class="field-group">
            <label for="imgFitSelect">Image Fit</label>
            <select id="imgFitSelect">
              <option value="cover" ${(block.objectFit || 'cover') === 'cover' ? 'selected' : ''}>Cover (Fill)</option>
              <option value="contain" ${block.objectFit === 'contain' ? 'selected' : ''}>Contain (Full)</option>
            </select>
          </div>
        </div>
      </div>
      ${renderCommonPositionCard(block)}`;

    const fileInput = document.getElementById('inspectorImgFile');
    fileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      openCropperFromFile(file, (uploadedUrl) => {
        block.src = uploadedUrl;
        block.objectPosition = '50% 50%';
        pushDraftToPreview();
        renderImageBlockInspector(sel, block);
      });
    });

    document.getElementById('recropCurrentBtn').addEventListener('click', () => {
      openCropperFromUrl(block.src, 'cropped-image.png', (uploadedUrl) => {
        block.src = uploadedUrl;
        block.objectPosition = '50% 50%';
        pushDraftToPreview();
        renderImageBlockInspector(sel, block);
      });
    });

    document.getElementById('imgUrlInput').addEventListener('input', (e) => {
      block.src = e.target.value;
      document.getElementById('inspectorImgPreview').src = e.target.value;
      pushDraftToPreview();
    });

    document.getElementById('imgAltInput').addEventListener('input', (e) => {
      block.alt = e.target.value;
      pushDraftToPreview();
    });

    const updatePos = () => {
      const x = document.getElementById('imgPosX').value;
      const y = document.getElementById('imgPosY').value;
      block.objectPosition = `${x}% ${y}%`;
      document.getElementById('inspectorImgPreview').style.objectPosition = block.objectPosition;
      pushDraftToPreview();
    };
    document.getElementById('imgPosX').addEventListener('input', updatePos);
    document.getElementById('imgPosY').addEventListener('input', updatePos);
    document.getElementById('imgRadiusSlider').addEventListener('input', (e) => {
      block.borderRadius = Number(e.target.value);
      const v = document.getElementById('imgRadiusVal');
      if (v) v.textContent = `${block.borderRadius}px`;
      pushDraftToPreview();
    });
    document.getElementById('imgFitSelect').addEventListener('change', (e) => {
      block.objectFit = e.target.value;
      pushDraftToPreview();
    });
    wireCommonPositionCard(block, () => renderImageBlockInspector(sel, block));
  }

  function renderSectionBlockInspector(sel, block) {
    const rerender = () => renderSectionBlockInspector(sel, block);
    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Section Container</div>
        <h2>${escapeHtml(sel.label || sel.id)}</h2>
        <div style="margin-top:6px;">
          <button type="button" class="btn-mini" id="secGoOrderBtn">&larr; Manage All Sections Order</button>
        </div>
      </div>
      <div class="panel-card">
        <div class="inspector-section-head">Background, Text &amp; Spacing</div>
        <div class="field-group">
          <label>Section Background Start</label>
          <div class="color-row">
            <input type="color" id="secBgColor" value="${escapeHtml(block.bgColor || '#09101e')}" />
            <button type="button" class="btn-mini" id="resetSecBgBtn">Reset</button>
          </div>
        </div>
        <div class="field-group">
          <label>Gradient Bottom Colour (Optional)</label>
          <div class="color-row">
            <input type="color" id="secGradEndColor" value="${escapeHtml(block.bgGradientEnd || '#060b14')}" />
            <button type="button" class="btn-mini" id="resetSecGradBtn">Clear</button>
          </div>
        </div>
        <div class="field-group">
          <label>Section Default Text Colour</label>
          <div class="color-row">
            <input type="color" id="secTextColor" value="${escapeHtml(block.color || '#f1f5f9')}" />
            <button type="button" class="btn-mini" id="resetSecTextBtn">Reset</button>
          </div>
        </div>
        <div class="field-group">
          <label>Vertical Section Padding</label>
          <div class="slider-row">
            <input type="range" id="secPadYSlider" min="16" max="120" value="${escapeHtml(block.paddingY ?? 56)}" />
            <span class="slider-val" id="secPadYVal">${block.paddingY ? block.paddingY + 'px' : 'Auto'}</span>
          </div>
        </div>
      </div>
      ${renderCommonPositionCard(block)}`;

    document.getElementById('secGoOrderBtn').addEventListener('click', () => {
      state.activeDesignSubTab = 'sections';
      setActiveTab('design');
    });
    document.getElementById('secBgColor').addEventListener('input', (e) => {
      block.bgColor = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetSecBgBtn').addEventListener('click', () => {
      block.bgColor = '';
      block.bgGradientEnd = '';
      document.getElementById('secBgColor').value = '#09101e';
      pushDraftToPreview();
    });
    document.getElementById('secGradEndColor').addEventListener('input', (e) => {
      if (!block.bgColor) block.bgColor = '#09101e';
      block.bgGradientEnd = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetSecGradBtn').addEventListener('click', () => {
      block.bgGradientEnd = '';
      pushDraftToPreview();
    });
    document.getElementById('secTextColor').addEventListener('input', (e) => {
      block.color = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetSecTextBtn').addEventListener('click', () => {
      block.color = '';
      document.getElementById('secTextColor').value = '#f1f5f9';
      pushDraftToPreview();
    });
    document.getElementById('secPadYSlider').addEventListener('input', (e) => {
      block.paddingY = Number(e.target.value);
      const v = document.getElementById('secPadYVal');
      if (v) v.textContent = `${block.paddingY}px`;
      pushDraftToPreview();
    });
    wireCommonPositionCard(block, rerender);
  }

  /* --------------------------------------------------------------------------
     2B. A-to-Z Global Design Studio Panel
     -------------------------------------------------------------------------- */
  const DESIGN_PRESETS = [
    {
      id: 'industrial-dark',
      name: 'Industrial Orange',
      patch: {
        preset: 'industrial-dark',
        primaryAccent: '#ea580c',
        primaryAccentHover: '#f97316',
        whatsappColor: '#16a34a',
        pageBgColor: '#060b14',
        cardBgColor: '#10192b',
        elevatedBgColor: '#0b1220',
        textPrimaryColor: '#f1f5f9',
        textMutedColor: '#94a3b8',
        borderColor: '#243247',
        buttonShape: 'default',
        buttonRadius: '',
        buttonShadow: 'default',
        buttonHoverEffect: 'default',
        cardRadius: '',
        inputRadius: '',
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif"
      }
    },
    {
      id: 'cobalt-pill',
      name: 'Midnight Cobalt Pill',
      patch: {
        preset: 'cobalt-pill',
        primaryAccent: '#2563eb',
        primaryAccentHover: '#3b82f6',
        whatsappColor: '#10b981',
        pageBgColor: '#040916',
        cardBgColor: '#0d172e',
        elevatedBgColor: '#091224',
        textPrimaryColor: '#f8fafc',
        textMutedColor: '#94a3b8',
        borderColor: 'rgba(59, 130, 246, 0.28)',
        buttonShape: 'pill',
        buttonRadius: 9999,
        buttonShadow: 'glow',
        buttonHoverEffect: 'lift',
        cardRadius: 18,
        inputRadius: 14,
        fontFamily: "'Inter', system-ui, -apple-system, sans-serif"
      }
    },
    {
      id: 'emerald-square',
      name: 'Emerald Precision',
      patch: {
        preset: 'emerald-square',
        primaryAccent: '#059669',
        primaryAccentHover: '#10b981',
        whatsappColor: '#16a34a',
        pageBgColor: '#040c0a',
        cardBgColor: '#0b1916',
        elevatedBgColor: '#081310',
        textPrimaryColor: '#ecfdf5',
        textMutedColor: '#94a3b8',
        borderColor: 'rgba(16, 185, 129, 0.28)',
        buttonShape: 'square',
        buttonRadius: 0,
        buttonShadow: 'hard',
        buttonHoverEffect: 'press',
        cardRadius: 4,
        inputRadius: 2,
        fontFamily: "'Space Grotesk', system-ui, sans-serif"
      }
    },
    {
      id: 'light-corporate',
      name: 'Light Corporate',
      patch: {
        preset: 'light-corporate',
        primaryAccent: '#2563eb',
        primaryAccentHover: '#1d4ed8',
        whatsappColor: '#16a34a',
        pageBgColor: '#f1f5f9',
        cardBgColor: '#ffffff',
        elevatedBgColor: '#e2e8f0',
        textPrimaryColor: '#0f172a',
        textMutedColor: '#475569',
        borderColor: '#cbd5e1',
        buttonShape: 'rounded',
        buttonRadius: 10,
        buttonShadow: 'subtle',
        buttonHoverEffect: 'lift',
        cardRadius: 14,
        inputRadius: 10,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif"
      }
    },
    {
      id: 'amber-steel',
      name: 'Heavy Amber Steel',
      patch: {
        preset: 'amber-steel',
        primaryAccent: '#d97706',
        primaryAccentHover: '#f59e0b',
        whatsappColor: '#16a34a',
        pageBgColor: '#0d0f13',
        cardBgColor: '#171b22',
        elevatedBgColor: '#12161c',
        textPrimaryColor: '#fef3c7',
        textMutedColor: '#a1a1aa',
        borderColor: 'rgba(245, 158, 11, 0.28)',
        buttonShape: 'soft',
        buttonRadius: 16,
        buttonShadow: 'subtle',
        buttonHoverEffect: 'scale',
        cardRadius: 16,
        inputRadius: 12,
        fontFamily: "'Poppins', system-ui, sans-serif"
      }
    },
    {
      id: 'crimson-tactical',
      name: 'Crimson Tactical',
      patch: {
        preset: 'crimson-tactical',
        primaryAccent: '#e11d48',
        primaryAccentHover: '#f43f5e',
        whatsappColor: '#16a34a',
        pageBgColor: '#09090b',
        cardBgColor: '#18181b',
        elevatedBgColor: '#121215',
        textPrimaryColor: '#fafafa',
        textMutedColor: '#a1a1aa',
        borderColor: 'rgba(244, 63, 94, 0.28)',
        buttonShape: 'sharp',
        buttonRadius: 4,
        buttonShadow: 'glow',
        buttonHoverEffect: 'glow',
        cardRadius: 8,
        inputRadius: 6,
        fontFamily: "'Montserrat', system-ui, sans-serif"
      }
    }
  ];

  function renderDesignPanel() {
    const d = ensureDesignDraft();
    const sub = state.activeDesignSubTab || 'presets';

    const HEADER_LABELS = {
      rfq: 'Quote Bundle Button',
      whatsapp: 'Header WhatsApp CTA',
      status: 'Inquiry Status Button',
      login: 'Buyer Login Button'
    };

    const SECTION_META = {
      hero: { title: '1. Hero Banner & Sidebar', blockId: 'hero.section', sel: '#home' },
      trust: { title: '2. Trust Pillars Strip', blockId: 'trust.section', sel: '[data-section-key="trust"]' },
      categories: { title: '3. Categories Bento Grid', blockId: 'categories.section', sel: '#categories' },
      products: { title: '4. Products Catalog', blockId: 'products.section', sel: '#products' },
      about: { title: '5. About Us & Stats', blockId: 'about.section', sel: '#about' },
      vision: { title: '6. Vision & Mission', blockId: 'vision.section', sel: '#vision' },
      'inquiry-status': { title: '7. Live Inquiry Status', blockId: 'status.section', sel: '#inquiry-status' },
      contact: { title: '8. Corporate Contact Form', blockId: 'contact.section', sel: '#contact' }
    };

    const BUTTON_Friendly = {
      'header.ctaRfq': 'Header: Quote Bundle',
      'header.ctaWhatsapp': 'Header: WhatsApp CTA',
      'header.ctaStatus': 'Header: Inquiry Status',
      'header.ctaLogin': 'Header: Login Button',
      'hero.ctaPrimary': 'Hero: Explore Catalog',
      'hero.ctaWhatsapp': 'Hero: Instant WhatsApp',
      'status.ctaCheck': 'Status: Check Button',
      'contact.ctaWhatsapp': 'Contact: Direct WhatsApp',
      'contact.ctaSubmit': 'Contact: Form Submit',
      'floating.ctaWhatsapp': 'Floating: Corner WhatsApp',
      'nav.cta': 'Top Menu CTA'
    };

    let bodyHtml = '';

    if (sub === 'presets') {
      bodyHtml = `
        <div class="panel-card">
          <div class="inspector-section-head">1-Click Theme Presets</div>
          <div class="preset-grid">
            ${DESIGN_PRESETS.map(
              (p) => `
              <button type="button" class="preset-card ${d.preset === p.id ? 'is-active' : ''}" data-apply-preset="${p.id}">
                <div class="preset-swatches">
                  <span class="preset-dot" style="background:${p.patch.pageBgColor};"></span>
                  <span class="preset-dot" style="background:${p.patch.primaryAccent};"></span>
                  <span class="preset-dot" style="background:${p.patch.whatsappColor};"></span>
                  <span class="preset-pill-sample" style="background:${p.patch.primaryAccent}; border-radius:${p.patch.buttonRadius || 8}px;">Btn</span>
                </div>
                <span class="preset-name">${escapeHtml(p.name)}</span>
              </button>`
            ).join('')}
          </div>
          <button type="button" class="btn-mini" id="resetFullDesignBtn" style="width:100%; justify-content:center; margin-top:10px;">
            Reset Full Design to Original Theme
          </button>
        </div>

        <div class="panel-card">
          <div class="inspector-section-head">Global Color Palette</div>
          <div class="grid-2">
            <div class="field-group">
              <label>Primary Accent</label>
              <input type="color" id="dsPrimaryAccent" value="${escapeHtml(d.primaryAccent || '#ea580c')}" />
            </div>
            <div class="field-group">
              <label>Accent Hover</label>
              <input type="color" id="dsPrimaryHover" value="${escapeHtml(d.primaryAccentHover || '#f97316')}" />
            </div>
            <div class="field-group">
              <label>WhatsApp Action</label>
              <input type="color" id="dsWaColor" value="${escapeHtml(d.whatsappColor || '#16a34a')}" />
            </div>
            <div class="field-group">
              <label>Page Background</label>
              <input type="color" id="dsPageBg" value="${escapeHtml(d.pageBgColor || '#060b14')}" />
            </div>
            <div class="field-group">
              <label>Card Surface</label>
              <input type="color" id="dsCardBg" value="${escapeHtml(d.cardBgColor || '#10192b')}" />
            </div>
            <div class="field-group">
              <label>Alt Section Surface</label>
              <input type="color" id="dsElevBg" value="${escapeHtml(d.elevatedBgColor || '#0b1220')}" />
            </div>
            <div class="field-group">
              <label>Main Text Colour</label>
              <input type="color" id="dsTextColor" value="${escapeHtml(d.textPrimaryColor || '#f1f5f9')}" />
            </div>
            <div class="field-group">
              <label>Muted Text Colour</label>
              <input type="color" id="dsMutedColor" value="${escapeHtml(d.textMutedColor || '#94a3b8')}" />
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="inspector-section-head">Typography &amp; Global Corners</div>
          <div class="field-group">
            <label for="dsFontFamily">Website Font Family</label>
            <select id="dsFontFamily">
              <option value="'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" ${(d.fontFamily || '').includes('Plus Jakarta Sans') ? 'selected' : ''}>Plus Jakarta Sans (Default)</option>
              <option value="'Inter', system-ui, sans-serif" ${(d.fontFamily || '').includes('Inter') ? 'selected' : ''}>Inter Clean</option>
              <option value="'Poppins', system-ui, sans-serif" ${(d.fontFamily || '').includes('Poppins') ? 'selected' : ''}>Poppins Geometric</option>
              <option value="'Space Grotesk', system-ui, sans-serif" ${(d.fontFamily || '').includes('Space Grotesk') ? 'selected' : ''}>Space Grotesk Tech</option>
              <option value="'Roboto', system-ui, sans-serif" ${(d.fontFamily || '').includes('Roboto') ? 'selected' : ''}>Roboto Classic</option>
              <option value="'Montserrat', system-ui, sans-serif" ${(d.fontFamily || '').includes('Montserrat') ? 'selected' : ''}>Montserrat Bold</option>
            </select>
          </div>
          <div class="grid-2">
            <div class="field-group">
              <label>Base Font Size</label>
              <div class="slider-row">
                <input type="range" id="dsBaseFs" min="12" max="20" value="${Number(d.baseFontSize) || 15}" />
                <span class="slider-val" id="dsBaseFsVal">${Number(d.baseFontSize) || 15}px</span>
              </div>
            </div>
            <div class="field-group">
              <label for="dsHeadWeight">Heading Weight</label>
              <select id="dsHeadWeight">
                <option value="600" ${String(d.headingWeight) === '600' ? 'selected' : ''}>SemiBold (600)</option>
                <option value="700" ${String(d.headingWeight) === '700' ? 'selected' : ''}>Bold (700)</option>
                <option value="800" ${String(d.headingWeight || '800') === '800' ? 'selected' : ''}>ExtraBold (800)</option>
                <option value="900" ${String(d.headingWeight) === '900' ? 'selected' : ''}>Black (900)</option>
              </select>
            </div>
          </div>
          <div class="grid-2">
            <div class="field-group">
              <label>Card Corner Radius</label>
              <div class="slider-row">
                <input type="range" id="dsCardRadius" min="0" max="32" value="${d.cardRadius !== '' && d.cardRadius !== undefined ? Number(d.cardRadius) : 12}" />
                <span class="slider-val" id="dsCardRadiusVal">${d.cardRadius !== '' && d.cardRadius !== undefined ? d.cardRadius + 'px' : 'Auto'}</span>
              </div>
            </div>
            <div class="field-group">
              <label>Input Field Radius</label>
              <div class="slider-row">
                <input type="range" id="dsInputRadius" min="0" max="28" value="${d.inputRadius !== '' && d.inputRadius !== undefined ? Number(d.inputRadius) : 8}" />
                <span class="slider-val" id="dsInputRadiusVal">${d.inputRadius !== '' && d.inputRadius !== undefined ? d.inputRadius + 'px' : 'Auto'}</span>
              </div>
            </div>
          </div>
        </div>`;
    } else if (sub === 'buttons') {
      const btnEntries = Object.entries(state.draftContent.blocks || {}).filter(([, b]) => b && b.type === 'button');
      bodyHtml = `
        <div class="panel-card">
          <div class="inspector-section-head">All Buttons Global Shape &amp; Size</div>
          <div class="field-group">
            <label>Global Button Shape</label>
            <div class="pill-toggle-row">
              ${[
                ['default', 'Default'],
                ['square', 'Square (0px)'],
                ['sharp', 'Sharp (4px)'],
                ['rounded', 'Rounded'],
                ['soft', 'Soft (16px)'],
                ['pill', 'Pill']
              ]
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="pill-toggle ${(d.buttonShape || 'default') === val ? 'is-active' : ''}" data-ds-btn-shape="${val}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="field-group">
            <label>Custom Corner Radius Slider</label>
            <div class="slider-row">
              <input type="range" id="dsBtnRadius" min="0" max="40" value="${d.buttonRadius !== '' && d.buttonRadius !== undefined ? Number(d.buttonRadius) : 10}" />
              <span class="slider-val" id="dsBtnRadiusVal">${d.buttonRadius !== '' && d.buttonRadius !== undefined ? d.buttonRadius + 'px' : 'Auto'}</span>
            </div>
          </div>
          <div class="field-group">
            <label>Global Button Size</label>
            <div class="pill-toggle-row">
              ${[
                ['default', 'Default'],
                ['xs', 'XS'],
                ['sm', 'SM'],
                ['md', 'MD'],
                ['lg', 'LG'],
                ['xl', 'XL']
              ]
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="pill-toggle ${(d.buttonSize || 'default') === val ? 'is-active' : ''}" data-ds-btn-size="${val}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="grid-2">
            <div class="field-group">
              <label>Padding Width (X)</label>
              <div class="slider-row">
                <input type="range" id="dsBtnPx" min="6" max="44" value="${d.buttonPaddingX !== '' && d.buttonPaddingX !== undefined ? Number(d.buttonPaddingX) : 16}" />
                <span class="slider-val" id="dsBtnPxVal">${d.buttonPaddingX !== '' && d.buttonPaddingX !== undefined ? d.buttonPaddingX + 'px' : 'Auto'}</span>
              </div>
            </div>
            <div class="field-group">
              <label>Padding Height (Y)</label>
              <div class="slider-row">
                <input type="range" id="dsBtnPy" min="4" max="28" value="${d.buttonPaddingY !== '' && d.buttonPaddingY !== undefined ? Number(d.buttonPaddingY) : 10}" />
                <span class="slider-val" id="dsBtnPyVal">${d.buttonPaddingY !== '' && d.buttonPaddingY !== undefined ? d.buttonPaddingY + 'px' : 'Auto'}</span>
              </div>
            </div>
          </div>
          <div class="grid-2">
            <div class="field-group">
              <label>Button Text Size</label>
              <div class="slider-row">
                <input type="range" id="dsBtnFs" min="11" max="22" value="${d.buttonFontSize !== '' && d.buttonFontSize !== undefined ? Number(d.buttonFontSize) : 14}" />
                <span class="slider-val" id="dsBtnFsVal">${d.buttonFontSize !== '' && d.buttonFontSize !== undefined ? d.buttonFontSize + 'px' : 'Auto'}</span>
              </div>
            </div>
            <div class="field-group">
              <label>Border Width</label>
              <div class="slider-row">
                <input type="range" id="dsBtnBw" min="0" max="5" value="${d.buttonBorderWidth !== '' && d.buttonBorderWidth !== undefined ? Number(d.buttonBorderWidth) : 1}" />
                <span class="slider-val" id="dsBtnBwVal">${d.buttonBorderWidth !== '' && d.buttonBorderWidth !== undefined ? d.buttonBorderWidth + 'px' : 'Auto'}</span>
              </div>
            </div>
          </div>
          <div class="grid-2">
            <div class="field-group">
              <label for="dsBtnFw">Font Weight</label>
              <select id="dsBtnFw">
                <option value="" ${!d.buttonFontWeight ? 'selected' : ''}>Default</option>
                <option value="500" ${String(d.buttonFontWeight) === '500' ? 'selected' : ''}>Medium (500)</option>
                <option value="600" ${String(d.buttonFontWeight) === '600' ? 'selected' : ''}>SemiBold (600)</option>
                <option value="700" ${String(d.buttonFontWeight) === '700' ? 'selected' : ''}>Bold (700)</option>
                <option value="800" ${String(d.buttonFontWeight) === '800' ? 'selected' : ''}>ExtraBold (800)</option>
              </select>
            </div>
            <div class="field-group">
              <label for="dsBtnTt">Text Case</label>
              <select id="dsBtnTt">
                <option value="none" ${(d.buttonTextTransform || 'none') === 'none' ? 'selected' : ''}>Normal</option>
                <option value="uppercase" ${d.buttonTextTransform === 'uppercase' ? 'selected' : ''}>UPPERCASE</option>
                <option value="capitalize" ${d.buttonTextTransform === 'capitalize' ? 'selected' : ''}>Capitalize</option>
              </select>
            </div>
          </div>
          <div class="field-group">
            <label>Global Button Shadow</label>
            <div class="pill-toggle-row">
              ${[
                ['default', 'Default'],
                ['none', 'Flat'],
                ['subtle', 'Soft'],
                ['glow', 'Glow'],
                ['hard', 'Hard Block']
              ]
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="pill-toggle ${(d.buttonShadow || 'default') === val ? 'is-active' : ''}" data-ds-btn-shadow="${val}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="field-group">
            <label>Hover Animation Effect</label>
            <div class="pill-toggle-row">
              ${[
                ['default', 'Default'],
                ['none', 'Static'],
                ['lift', 'Lift Up'],
                ['scale', 'Zoom'],
                ['glow', 'Neon Glow'],
                ['press', 'Press Down']
              ]
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="pill-toggle ${(d.buttonHoverEffect || 'default') === val ? 'is-active' : ''}" data-ds-btn-hover="${val}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="inspector-section-head">Edit Any Individual Button (Shape / Size / Position)</div>
          <div class="btn-directory-list">
            ${btnEntries
              .map(
                ([id, blk]) => `
                <button type="button" class="btn-dir-item" data-pick-btn="${escapeHtml(id)}">
                  <span>${escapeHtml(BUTTON_Friendly[id] || blk.text || id)}</span>
                  <span class="btn-dir-tag">Edit &rarr;</span>
                </button>`
              )
              .join('')}
          </div>
        </div>`;
    } else if (sub === 'positions') {
      const hOrder = Array.isArray(d.headerActionsOrder)
        ? d.headerActionsOrder
        : ['rfq', 'whatsapp', 'status', 'login'];
      const hHidden = new Set(Array.isArray(d.headerActionsHidden) ? d.headerActionsHidden : []);
      bodyHtml = `
        <div class="panel-card">
          <div class="inspector-section-head">Header Top-Right Buttons Order &amp; Align</div>
          <div class="field-group">
            <label>Header Actions Alignment</label>
            <div class="pill-toggle-row">
              ${[
                ['left', 'Left'],
                ['center', 'Center'],
                ['right', 'Right']
              ]
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="pill-toggle ${(d.headerActionsAlign || 'right') === val ? 'is-active' : ''}" data-ds-hdr-align="${val}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="order-list">
            ${hOrder
              .map((key, idx) => {
                const isHidden = hHidden.has(key);
                return `
                  <div class="order-item ${isHidden ? 'is-hidden-item' : ''}">
                    <span class="order-item-title">${escapeHtml(HEADER_LABELS[key] || key)}</span>
                    <div class="order-item-actions">
                      <button type="button" class="btn-icon-mini" data-hdr-move="${idx}:-1" ${idx === 0 ? 'disabled' : ''}>&uarr;</button>
                      <button type="button" class="btn-icon-mini" data-hdr-move="${idx}:1" ${idx === hOrder.length - 1 ? 'disabled' : ''}>&darr;</button>
                      <button type="button" class="btn-icon-mini ${isHidden ? 'is-off' : ''}" data-hdr-vis="${escapeHtml(key)}">${isHidden ? 'Show' : 'Hide'}</button>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>
        </div>

        <div class="panel-card">
          <div class="inspector-section-head">Floating WhatsApp Corner Button</div>
          <div class="field-group">
            <label>Screen Position</label>
            <div class="pill-toggle-row">
              ${[
                ['bottom-right', 'Bottom-Right'],
                ['bottom-left', 'Bottom-Left'],
                ['top-right', 'Top-Right'],
                ['top-left', 'Top-Left'],
                ['hidden', 'Hide']
              ]
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="pill-toggle ${(d.floatingPosition || 'bottom-right') === val ? 'is-active' : ''}" data-ds-float-pos="${val}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="field-group">
            <label>Floating Button Size</label>
            <div class="pill-toggle-row">
              ${[
                ['sm', 'Small'],
                ['md', 'Medium'],
                ['lg', 'Large'],
                ['icon-only', 'Icon Only']
              ]
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="pill-toggle ${(d.floatingSize || 'md') === val ? 'is-active' : ''}" data-ds-float-size="${val}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="grid-2">
            <div class="field-group">
              <label>Edge Offset X</label>
              <div class="slider-row">
                <input type="range" id="dsFloatX" min="0" max="140" value="${Number(d.floatingOffsetX ?? 22)}" />
                <span class="slider-val" id="dsFloatXVal">${Number(d.floatingOffsetX ?? 22)}px</span>
              </div>
            </div>
            <div class="field-group">
              <label>Edge Offset Y</label>
              <div class="slider-row">
                <input type="range" id="dsFloatY" min="0" max="220" value="${Number(d.floatingOffsetY ?? 22)}" />
                <span class="slider-val" id="dsFloatYVal">${Number(d.floatingOffsetY ?? 22)}px</span>
              </div>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="inspector-section-head">Hero Layout, Grids &amp; Page Width</div>
          <div class="field-group">
            <label>Hero Text &amp; Button Alignment</label>
            <div class="pill-toggle-row">
              ${[
                ['left', 'Left'],
                ['center', 'Center'],
                ['right', 'Right']
              ]
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="pill-toggle ${(d.heroAlignment || 'left') === val ? 'is-active' : ''}" data-ds-hero-align="${val}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="field-group">
            <label>Hero Category Sidebar Position (Desktop)</label>
            <div class="pill-toggle-row">
              ${[
                ['left', 'Left Rail'],
                ['right', 'Right Rail'],
                ['hidden', 'Hide Sidebar']
              ]
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="pill-toggle ${(d.heroSidebarPosition || 'left') === val ? 'is-active' : ''}" data-ds-hero-sidebar="${val}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="grid-2">
            <div class="field-group">
              <label for="dsCatCols">Category Columns</label>
              <select id="dsCatCols">
                <option value="auto" ${(d.categoriesCols || 'auto') === 'auto' ? 'selected' : ''}>Auto Bento</option>
                <option value="2" ${String(d.categoriesCols) === '2' ? 'selected' : ''}>2 Columns</option>
                <option value="3" ${String(d.categoriesCols) === '3' ? 'selected' : ''}>3 Columns</option>
                <option value="4" ${String(d.categoriesCols) === '4' ? 'selected' : ''}>4 Columns</option>
                <option value="5" ${String(d.categoriesCols) === '5' ? 'selected' : ''}>5 Columns</option>
              </select>
            </div>
            <div class="field-group">
              <label for="dsProdCols">Product Columns</label>
              <select id="dsProdCols">
                <option value="auto" ${(d.productsCols || 'auto') === 'auto' ? 'selected' : ''}>Auto (4 Cols)</option>
                <option value="1" ${String(d.productsCols) === '1' ? 'selected' : ''}>1 Column</option>
                <option value="2" ${String(d.productsCols) === '2' ? 'selected' : ''}>2 Columns</option>
                <option value="3" ${String(d.productsCols) === '3' ? 'selected' : ''}>3 Columns</option>
                <option value="4" ${String(d.productsCols) === '4' ? 'selected' : ''}>4 Columns</option>
              </select>
            </div>
          </div>
          <div class="grid-2">
            <div class="field-group">
              <label>Container Width</label>
              <div class="slider-row">
                <input type="range" id="dsContainerW" min="960" max="1680" step="20" value="${Number(d.containerMaxWidth) || 1320}" />
                <span class="slider-val" id="dsContainerWVal">${Number(d.containerMaxWidth) || 1320}px</span>
              </div>
            </div>
            <div class="field-group">
              <label>Section Padding Y</label>
              <div class="slider-row">
                <input type="range" id="dsSecPadY" min="16" max="110" step="2" value="${d.sectionPaddingY !== '' && d.sectionPaddingY !== undefined ? Number(d.sectionPaddingY) : 56}" />
                <span class="slider-val" id="dsSecPadYVal">${d.sectionPaddingY !== '' && d.sectionPaddingY !== undefined ? d.sectionPaddingY + 'px' : 'Auto'}</span>
              </div>
            </div>
          </div>
        </div>`;
    } else if (sub === 'sections') {
      const sOrder = Array.isArray(d.sectionOrder)
        ? d.sectionOrder
        : ['hero', 'trust', 'categories', 'products', 'about', 'vision', 'inquiry-status', 'contact'];
      const sHidden = new Set(Array.isArray(d.hiddenSections) ? d.hiddenSections : []);
      bodyHtml = `
        <div class="panel-card">
          <div class="inspector-section-head">Reorder &amp; Toggle Website Sections</div>
          <p style="font-size:0.75rem; color:var(--studio-muted); margin-bottom:10px; line-height:1.45;">
            Move sections Up/Down or Show/Hide any section across your live homepage without losing data.
          </p>
          <div class="order-list">
            ${sOrder
              .map((key, idx) => {
                const meta = SECTION_META[key] || { title: key, blockId: '', sel: '' };
                const isHidden = sHidden.has(key);
                return `
                  <div class="order-item ${isHidden ? 'is-hidden-item' : ''}">
                    <span class="order-item-title">${escapeHtml(meta.title)}</span>
                    <div class="order-item-actions">
                      <button type="button" class="btn-icon-mini" data-sec-move="${idx}:-1" ${idx === 0 ? 'disabled' : ''}>&uarr;</button>
                      <button type="button" class="btn-icon-mini" data-sec-move="${idx}:1" ${idx === sOrder.length - 1 ? 'disabled' : ''}>&darr;</button>
                      <button type="button" class="btn-icon-mini ${isHidden ? 'is-off' : ''}" data-sec-vis="${escapeHtml(key)}">${isHidden ? 'Show' : 'Hide'}</button>
                      ${
                        meta.blockId
                          ? `<button type="button" class="btn-icon-mini" data-sec-edit="${escapeHtml(meta.blockId)}" data-sec-sel="${escapeHtml(meta.sel)}">Style</button>`
                          : ''
                      }
                    </div>
                  </div>`;
              })
              .join('')}
          </div>
          <button type="button" class="btn-mini" id="resetSectionOrderBtn" style="width:100%; justify-content:center; margin-top:10px;">
            Restore Default Section Order
          </button>
        </div>`;
    } else {
      bodyHtml = `
        <div class="panel-card">
          <div class="inspector-section-head">Custom CSS Override (Pro Mode)</div>
          <p style="font-size:0.75rem; color:var(--studio-muted); margin-bottom:8px; line-height:1.45;">
            Write custom CSS rules applied live across your entire storefront.
          </p>
          <div class="field-group">
            <textarea id="dsCustomCssBox" class="code-css-area" placeholder="/* Example:\n.hero-banner { min-height: 460px; }\n.btn-primary-orange { letter-spacing: 0.06em; }\n*/">${escapeHtml(d.customCss || '')}</textarea>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn-mini" id="appendGlassCssBtn">+ Glass Cards</button>
            <button type="button" class="btn-mini" id="clearCustomCssBtn">Clear CSS</button>
          </div>
        </div>`;
    }

    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Full Site Control</div>
        <h2>Design A-to-Z Studio</h2>
      </div>
      <div class="design-subtabs" role="tablist">
        ${[
          ['presets', 'Theme'],
          ['buttons', 'Buttons'],
          ['positions', 'Position'],
          ['sections', 'Sections'],
          ['css', 'CSS']
        ]
          .map(
            ([id, label]) =>
              `<button type="button" class="design-subtab-btn ${sub === id ? 'is-active' : ''}" data-design-sub="${id}">${label}</button>`
          )
          .join('')}
      </div>
      ${bodyHtml}`;

    // Wire Subtab navigation
    els.propertiesPanel.querySelectorAll('[data-design-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeDesignSubTab = btn.getAttribute('data-design-sub');
        renderDesignPanel();
      });
    });

    // Wire Presets & Theme Tab
    if (sub === 'presets') {
      els.propertiesPanel.querySelectorAll('[data-apply-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = DESIGN_PRESETS.find((x) => x.id === btn.getAttribute('data-apply-preset'));
          if (!p) return;
          Object.assign(d, deepClone(p.patch));
          pushDraftToPreview();
          renderDesignPanel();
          showToast(`Applied "${p.name}" preset — Save Changes to publish`);
        });
      });
      document.getElementById('resetFullDesignBtn').addEventListener('click', () => {
        state.draftContent.design = getDefaultDesign();
        pushDraftToPreview();
        renderDesignPanel();
        showToast('Reset design settings to original defaults');
      });

      const bindColor = (elId, key) => {
        const el = document.getElementById(elId);
        if (!el) return;
        el.addEventListener('input', (e) => {
          d.preset = 'custom';
          d[key] = e.target.value;
          pushDraftToPreview();
        });
      };
      bindColor('dsPrimaryAccent', 'primaryAccent');
      bindColor('dsPrimaryHover', 'primaryAccentHover');
      bindColor('dsWaColor', 'whatsappColor');
      bindColor('dsPageBg', 'pageBgColor');
      bindColor('dsCardBg', 'cardBgColor');
      bindColor('dsElevBg', 'elevatedBgColor');
      bindColor('dsTextColor', 'textPrimaryColor');
      bindColor('dsMutedColor', 'textMutedColor');

      document.getElementById('dsFontFamily').addEventListener('change', (e) => {
        d.fontFamily = e.target.value;
        pushDraftToPreview();
      });
      document.getElementById('dsBaseFs').addEventListener('input', (e) => {
        d.baseFontSize = Number(e.target.value);
        document.getElementById('dsBaseFsVal').textContent = `${d.baseFontSize}px`;
        pushDraftToPreview();
      });
      document.getElementById('dsHeadWeight').addEventListener('change', (e) => {
        d.headingWeight = e.target.value;
        pushDraftToPreview();
      });
      document.getElementById('dsCardRadius').addEventListener('input', (e) => {
        d.cardRadius = Number(e.target.value);
        document.getElementById('dsCardRadiusVal').textContent = `${d.cardRadius}px`;
        pushDraftToPreview();
      });
      document.getElementById('dsInputRadius').addEventListener('input', (e) => {
        d.inputRadius = Number(e.target.value);
        document.getElementById('dsInputRadiusVal').textContent = `${d.inputRadius}px`;
        pushDraftToPreview();
      });
    } else if (sub === 'buttons') {
      els.propertiesPanel.querySelectorAll('[data-ds-btn-shape]').forEach((b) => {
        b.addEventListener('click', () => {
          const val = b.getAttribute('data-ds-btn-shape');
          d.buttonShape = val;
          if (val === 'default') d.buttonRadius = '';
          else if (val === 'square') d.buttonRadius = 0;
          else if (val === 'sharp') d.buttonRadius = 4;
          else if (val === 'rounded') d.buttonRadius = 10;
          else if (val === 'soft') d.buttonRadius = 16;
          else if (val === 'pill') d.buttonRadius = 9999;
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      document.getElementById('dsBtnRadius').addEventListener('input', (e) => {
        d.buttonShape = 'custom';
        d.buttonRadius = Number(e.target.value);
        document.getElementById('dsBtnRadiusVal').textContent = `${d.buttonRadius}px`;
        pushDraftToPreview();
      });
      els.propertiesPanel.querySelectorAll('[data-ds-btn-size]').forEach((b) => {
        b.addEventListener('click', () => {
          const sz = b.getAttribute('data-ds-btn-size');
          d.buttonSize = sz;
          if (sz === 'default') {
            d.buttonPaddingX = '';
            d.buttonPaddingY = '';
            d.buttonFontSize = '';
          }
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      document.getElementById('dsBtnPx').addEventListener('input', (e) => {
        d.buttonPaddingX = Number(e.target.value);
        document.getElementById('dsBtnPxVal').textContent = `${d.buttonPaddingX}px`;
        pushDraftToPreview();
      });
      document.getElementById('dsBtnPy').addEventListener('input', (e) => {
        d.buttonPaddingY = Number(e.target.value);
        document.getElementById('dsBtnPyVal').textContent = `${d.buttonPaddingY}px`;
        pushDraftToPreview();
      });
      document.getElementById('dsBtnFs').addEventListener('input', (e) => {
        d.buttonFontSize = Number(e.target.value);
        document.getElementById('dsBtnFsVal').textContent = `${d.buttonFontSize}px`;
        pushDraftToPreview();
      });
      document.getElementById('dsBtnBw').addEventListener('input', (e) => {
        d.buttonBorderWidth = Number(e.target.value);
        document.getElementById('dsBtnBwVal').textContent = `${d.buttonBorderWidth}px`;
        pushDraftToPreview();
      });
      document.getElementById('dsBtnFw').addEventListener('change', (e) => {
        d.buttonFontWeight = e.target.value;
        pushDraftToPreview();
      });
      document.getElementById('dsBtnTt').addEventListener('change', (e) => {
        d.buttonTextTransform = e.target.value;
        pushDraftToPreview();
      });
      els.propertiesPanel.querySelectorAll('[data-ds-btn-shadow]').forEach((b) => {
        b.addEventListener('click', () => {
          d.buttonShadow = b.getAttribute('data-ds-btn-shadow');
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      els.propertiesPanel.querySelectorAll('[data-ds-btn-hover]').forEach((b) => {
        b.addEventListener('click', () => {
          d.buttonHoverEffect = b.getAttribute('data-ds-btn-hover');
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      els.propertiesPanel.querySelectorAll('[data-pick-btn]').forEach((b) => {
        b.addEventListener('click', () => {
          const id = b.getAttribute('data-pick-btn');
          state.selectedTarget = { kind: 'block', id, label: BUTTON_Friendly[id] || id };
          setActiveTab('inspector');
          highlightInPreview(state.selectedTarget);
          scrollPreviewTo(`[data-edit-id="${CSS.escape(id)}"]`);
        });
      });
    } else if (sub === 'positions') {
      els.propertiesPanel.querySelectorAll('[data-ds-hdr-align]').forEach((b) => {
        b.addEventListener('click', () => {
          d.headerActionsAlign = b.getAttribute('data-ds-hdr-align');
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      els.propertiesPanel.querySelectorAll('[data-hdr-move]').forEach((b) => {
        b.addEventListener('click', () => {
          const [idxStr, dirStr] = b.getAttribute('data-hdr-move').split(':');
          const idx = Number(idxStr);
          const dir = Number(dirStr);
          const arr = Array.isArray(d.headerActionsOrder)
            ? [...d.headerActionsOrder]
            : ['rfq', 'whatsapp', 'status', 'login'];
          const next = idx + dir;
          if (next < 0 || next >= arr.length) return;
          const tmp = arr[idx];
          arr[idx] = arr[next];
          arr[next] = tmp;
          d.headerActionsOrder = arr;
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      els.propertiesPanel.querySelectorAll('[data-hdr-vis]').forEach((b) => {
        b.addEventListener('click', () => {
          const key = b.getAttribute('data-hdr-vis');
          const set = new Set(Array.isArray(d.headerActionsHidden) ? d.headerActionsHidden : []);
          if (set.has(key)) set.delete(key);
          else set.add(key);
          d.headerActionsHidden = Array.from(set);
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      els.propertiesPanel.querySelectorAll('[data-ds-float-pos]').forEach((b) => {
        b.addEventListener('click', () => {
          d.floatingPosition = b.getAttribute('data-ds-float-pos');
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      els.propertiesPanel.querySelectorAll('[data-ds-float-size]').forEach((b) => {
        b.addEventListener('click', () => {
          d.floatingSize = b.getAttribute('data-ds-float-size');
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      document.getElementById('dsFloatX').addEventListener('input', (e) => {
        d.floatingOffsetX = Number(e.target.value);
        document.getElementById('dsFloatXVal').textContent = `${d.floatingOffsetX}px`;
        pushDraftToPreview();
      });
      document.getElementById('dsFloatY').addEventListener('input', (e) => {
        d.floatingOffsetY = Number(e.target.value);
        document.getElementById('dsFloatYVal').textContent = `${d.floatingOffsetY}px`;
        pushDraftToPreview();
      });
      els.propertiesPanel.querySelectorAll('[data-ds-hero-align]').forEach((b) => {
        b.addEventListener('click', () => {
          d.heroAlignment = b.getAttribute('data-ds-hero-align');
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      els.propertiesPanel.querySelectorAll('[data-ds-hero-sidebar]').forEach((b) => {
        b.addEventListener('click', () => {
          d.heroSidebarPosition = b.getAttribute('data-ds-hero-sidebar');
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      document.getElementById('dsCatCols').addEventListener('change', (e) => {
        d.categoriesCols = e.target.value;
        pushDraftToPreview();
      });
      document.getElementById('dsProdCols').addEventListener('change', (e) => {
        d.productsCols = e.target.value;
        pushDraftToPreview();
      });
      document.getElementById('dsContainerW').addEventListener('input', (e) => {
        d.containerMaxWidth = Number(e.target.value);
        document.getElementById('dsContainerWVal').textContent = `${d.containerMaxWidth}px`;
        pushDraftToPreview();
      });
      document.getElementById('dsSecPadY').addEventListener('input', (e) => {
        d.sectionPaddingY = Number(e.target.value);
        document.getElementById('dsSecPadYVal').textContent = `${d.sectionPaddingY}px`;
        pushDraftToPreview();
      });
    } else if (sub === 'sections') {
      els.propertiesPanel.querySelectorAll('[data-sec-move]').forEach((b) => {
        b.addEventListener('click', () => {
          const [idxStr, dirStr] = b.getAttribute('data-sec-move').split(':');
          const idx = Number(idxStr);
          const dir = Number(dirStr);
          const arr = Array.isArray(d.sectionOrder)
            ? [...d.sectionOrder]
            : ['hero', 'trust', 'categories', 'products', 'about', 'vision', 'inquiry-status', 'contact'];
          const next = idx + dir;
          if (next < 0 || next >= arr.length) return;
          const tmp = arr[idx];
          arr[idx] = arr[next];
          arr[next] = tmp;
          d.sectionOrder = arr;
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      els.propertiesPanel.querySelectorAll('[data-sec-vis]').forEach((b) => {
        b.addEventListener('click', () => {
          const key = b.getAttribute('data-sec-vis');
          const set = new Set(Array.isArray(d.hiddenSections) ? d.hiddenSections : []);
          if (set.has(key)) set.delete(key);
          else set.add(key);
          d.hiddenSections = Array.from(set);
          pushDraftToPreview();
          renderDesignPanel();
        });
      });
      els.propertiesPanel.querySelectorAll('[data-sec-edit]').forEach((b) => {
        b.addEventListener('click', () => {
          const blockId = b.getAttribute('data-sec-edit');
          const sel = b.getAttribute('data-sec-sel');
          state.selectedTarget = { kind: 'block', id: blockId, label: blockId };
          setActiveTab('inspector');
          highlightInPreview(state.selectedTarget);
          if (sel) scrollPreviewTo(sel);
        });
      });
      document.getElementById('resetSectionOrderBtn').addEventListener('click', () => {
        d.sectionOrder = ['hero', 'trust', 'categories', 'products', 'about', 'vision', 'inquiry-status', 'contact'];
        d.hiddenSections = [];
        pushDraftToPreview();
        renderDesignPanel();
      });
    } else {
      const box = document.getElementById('dsCustomCssBox');
      box.addEventListener('input', (e) => {
        d.customCss = e.target.value;
        pushDraftToPreview();
      });
      document.getElementById('appendGlassCssBtn').addEventListener('click', () => {
        const snippet = `\n/* Glassmorphic Card Accent */\n.product-card, .category-card {\n  backdrop-filter: blur(12px);\n  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);\n}\n`;
        d.customCss = `${d.customCss || ''}${snippet}`;
        box.value = d.customCss;
        pushDraftToPreview();
      });
      document.getElementById('clearCustomCssBtn').addEventListener('click', () => {
        d.customCss = '';
        box.value = '';
        pushDraftToPreview();
      });
    }
  }

  function renderInlineProductInspector(productId) {
    const product = state.draftContent.products.find((p) => p.id === productId);
    if (!product) return;

    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Selected Product</div>
        <h2>${escapeHtml(product.sku)}</h2>
      </div>
      <div class="panel-card">
        <div class="img-preview-box">
          <img id="quickProdImg" src="${escapeHtml(product.image)}" alt="" />
        </div>
        <label class="btn-studio-primary" style="width:100%; justify-content:center; cursor:pointer; margin-bottom:12px;">
          Upload &amp; Crop Product Image
          <input type="file" id="quickProdImgFile" accept="image/*" style="display:none;" />
        </label>
        <div class="field-group">
          <label for="quickProdName">Product Name</label>
          <input type="text" id="quickProdName" value="${escapeHtml(product.name)}" />
        </div>
        <div class="field-group">
          <label for="quickProdDesc">Applications / Description</label>
          <textarea id="quickProdDesc">${escapeHtml(product.applications || '')}</textarea>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="quickProdBadge">Badge</label>
            <input type="text" id="quickProdBadge" value="${escapeHtml(product.badge || '')}" />
          </div>
          <div class="field-group">
            <label for="quickProdMoq">MOQ Label</label>
            <input type="text" id="quickProdMoq" value="${escapeHtml(product.moq || '')}" />
          </div>
        </div>
        <button type="button" class="btn-mini btn-mini-primary" id="openFullProdEditorBtn" style="width:100%; padding:9px;">
          Edit Full Specs, Category &amp; SKU &rarr;
        </button>
      </div>`;

    document.getElementById('quickProdImgFile').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      openCropperFromFile(file, (url) => {
        product.image = url;
        pushDraftToPreview();
        renderInlineProductInspector(productId);
      });
    });

    document.getElementById('quickProdName').addEventListener('input', (e) => {
      product.name = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('quickProdDesc').addEventListener('input', (e) => {
      product.applications = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('quickProdBadge').addEventListener('input', (e) => {
      product.badge = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('quickProdMoq').addEventListener('input', (e) => {
      product.moq = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('openFullProdEditorBtn').addEventListener('click', () => {
      state.editingProductId = product.id;
      setActiveTab('products');
    });
  }

  function parseObjectPosition(val) {
    const parts = String(val || '50% 50%').split(/\s+/);
    const x = parseInt(parts[0], 10);
    const y = parseInt(parts[1], 10);
    return { x: Number.isFinite(x) ? x : 50, y: Number.isFinite(y) ? y : 50 };
  }

  /* --------------------------------------------------------------------------
     2. Product Management Panel (Add / Edit / Delete / Specs / Images)
     -------------------------------------------------------------------------- */
  function renderProductsPanel() {
    if (state.editingProductId) {
      renderProductForm(state.editingProductId);
      return;
    }

    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Catalog Manager</div>
        <h2>Products (${state.draftContent.products.length})</h2>
      </div>
      <div style="display:flex; gap:8px;">
        <button type="button" id="addNewProductBtn" class="btn-studio-primary" style="flex:1; justify-content:center;">
          + Add New Product
        </button>
      </div>
      <div class="field-group" style="margin-bottom:4px;">
        <input type="text" id="adminProdSearch" placeholder="Filter products by name or SKU..." value="${escapeHtml(state.productFilter)}" />
      </div>
      <div id="adminProdList"></div>`;

    const renderAdminProdList = () => {
      const listContainer = document.getElementById('adminProdList');
      if (!listContainer) return;
      const query = state.productFilter.trim().toLowerCase();
      const filtered = state.draftContent.products.filter(
        (p) => !query || `${p.name} ${p.sku} ${p.categoryName}`.toLowerCase().includes(query)
      );
      listContainer.innerHTML = filtered.length
        ? filtered
            .map(
              (p) => `
          <div class="list-item-card">
            <img src="${escapeHtml(p.image)}" alt="" />
            <div class="list-item-meta">
              <div class="list-item-title">${escapeHtml(p.name)}</div>
              <div class="list-item-sub">${escapeHtml(p.sku)} &bull; ${escapeHtml(p.categoryName)}</div>
            </div>
            <button type="button" class="btn-mini btn-mini-primary" data-edit-prod="${escapeHtml(p.id)}">Edit</button>
            <button type="button" class="btn-mini btn-mini-danger" data-del-prod="${escapeHtml(p.id)}">&times;</button>
          </div>`
            )
            .join('')
        : `<p style="font-size:0.8rem; color:var(--studio-muted); padding:10px 2px;">No matching products found.</p>`;

      listContainer.querySelectorAll('[data-edit-prod]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.editingProductId = btn.getAttribute('data-edit-prod');
          renderProductsPanel();
        });
      });

      listContainer.querySelectorAll('[data-del-prod]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-del-prod');
          state.draftContent.products = state.draftContent.products.filter((p) => p.id !== id);
          pushDraftToPreview();
          renderProductsPanel();
          showToast('Product removed from draft');
        });
      });
    };

    renderAdminProdList();

    document.getElementById('adminProdSearch').addEventListener('input', (e) => {
      state.productFilter = e.target.value;
      renderAdminProdList();
    });

    document.getElementById('addNewProductBtn').addEventListener('click', () => {
      const firstCat = state.draftContent.categories[0] || { id: 'general', name: 'General Industrial' };
      const newProd = {
        id: `vg-prod-${Date.now()}`,
        sku: `VG-NEW-${Math.floor(100 + Math.random() * 899)}`,
        name: 'New Industrial Equipment Model',
        brand: 'Vanguard Industrial',
        categoryId: firstCat.id,
        categoryName: firstCat.name,
        image: 'assets/images/prod-compressor.jpg',
        imagePosition: '50% 50%',
        badge: 'Industrial Grade',
        bulkTag: 'Bulk Tier Quote',
        moq: 'MOQ: 1 Unit',
        leadTime: 'Ready in Stock',
        shortSpecs: [
          { key: 'Power Rating', val: '10 kW / 415V' },
          { key: 'Protection', val: 'IP55 Industrial' }
        ],
        fullSpecs: {
          'Voltage / Supply': '415V / 3-Phase / 50 Hz',
          'Warranty': '12 Months OEM Warranty'
        },
        applications: 'Heavy industrial manufacturing, factory floor operations, and continuous duty cycles.'
      };
      state.draftContent.products.unshift(newProd);
      state.editingProductId = newProd.id;
      pushDraftToPreview();
      renderProductsPanel();
    });
  }

  function renderProductForm(productId) {
    const product = state.draftContent.products.find((p) => p.id === productId);
    if (!product) {
      state.editingProductId = null;
      renderProductsPanel();
      return;
    }

    const catOptions = state.draftContent.categories
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${product.categoryId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
      )
      .join('');

    const shortSpecRows = (product.shortSpecs || [])
      .map(
        (s, idx) => `
      <div class="spec-edit-row">
        <input type="text" placeholder="Label" value="${escapeHtml(s.key)}" data-ss-key="${idx}" />
        <input type="text" placeholder="Value" value="${escapeHtml(s.val)}" data-ss-val="${idx}" />
        <button type="button" class="btn-mini btn-mini-danger" data-ss-del="${idx}">&times;</button>
      </div>`
      )
      .join('');

    const fullSpecEntries = Object.entries(product.fullSpecs || {});
    const fullSpecRows = fullSpecEntries
      .map(
        ([k, v], idx) => `
      <div class="spec-edit-row">
        <input type="text" placeholder="Spec" value="${escapeHtml(k)}" data-fs-key="${idx}" />
        <input type="text" placeholder="Value" value="${escapeHtml(v)}" data-fs-val="${idx}" />
        <button type="button" class="btn-mini btn-mini-danger" data-fs-del="${idx}">&times;</button>
      </div>`
      )
      .join('');

    els.propertiesPanel.innerHTML = `
      <div class="panel-header" style="display:flex; align-items:center; justify-content:space-between;">
        <div>
          <div class="panel-eyebrow">Editing Product</div>
          <h2>${escapeHtml(product.sku)}</h2>
        </div>
        <button type="button" id="backToProdListBtn" class="btn-mini">&larr; Back</button>
      </div>

      <div class="panel-card">
        <div class="img-preview-box">
          <img src="${escapeHtml(product.image)}" alt="" />
        </div>
        <div style="display:grid; gap:6px; margin-bottom:12px;">
          <label class="btn-studio-primary" style="justify-content:center; cursor:pointer;">
            Upload &amp; Crop Product Image
            <input type="file" id="pfImgFile" accept="image/*" style="display:none;" />
          </label>
          <button type="button" class="btn-mini" id="pfRecropBtn">Crop Current Image</button>
        </div>

        <div class="field-group">
          <label>Product Name *</label>
          <input type="text" id="pfName" value="${escapeHtml(product.name)}" required />
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label>SKU Code *</label>
            <input type="text" id="pfSku" value="${escapeHtml(product.sku)}" />
          </div>
          <div class="field-group">
            <label>Brand</label>
            <input type="text" id="pfBrand" value="${escapeHtml(product.brand)}" />
          </div>
        </div>
        <div class="field-group">
          <label>Category</label>
          <select id="pfCategory">${catOptions}</select>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label>Top Badge</label>
            <input type="text" id="pfBadge" value="${escapeHtml(product.badge || '')}" />
          </div>
          <div class="field-group">
            <label>Bulk Tag</label>
            <input type="text" id="pfBulkTag" value="${escapeHtml(product.bulkTag || '')}" />
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label>MOQ</label>
            <input type="text" id="pfMoq" value="${escapeHtml(product.moq || '')}" />
          </div>
          <div class="field-group">
            <label>Stock / Lead Time</label>
            <input type="text" id="pfLeadTime" value="${escapeHtml(product.leadTime || '')}" />
          </div>
        </div>
        <div class="field-group">
          <label>Product Description &amp; Applications</label>
          <textarea id="pfApps">${escapeHtml(product.applications || '')}</textarea>
        </div>
      </div>

      <div class="panel-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <strong style="font-size:0.78rem;">Card Highlights</strong>
          <button type="button" class="btn-mini" id="addShortSpecBtn">+ Add Row</button>
        </div>
        ${shortSpecRows}
      </div>

      <div class="panel-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <strong style="font-size:0.78rem;">Full Technical Specifications</strong>
          <button type="button" class="btn-mini" id="addFullSpecBtn">+ Add Spec</button>
        </div>
        ${fullSpecRows}
      </div>`;

    document.getElementById('backToProdListBtn').addEventListener('click', () => {
      state.editingProductId = null;
      renderProductsPanel();
    });

    document.getElementById('pfImgFile').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      openCropperFromFile(file, (url) => {
        product.image = url;
        pushDraftToPreview();
        renderProductForm(productId);
      });
    });

    document.getElementById('pfRecropBtn').addEventListener('click', () => {
      openCropperFromUrl(product.image, `${product.sku}.png`, (url) => {
        product.image = url;
        pushDraftToPreview();
        renderProductForm(productId);
      });
    });

    const bind = (id, prop) => {
      document.getElementById(id).addEventListener('input', (e) => {
        product[prop] = e.target.value;
        pushDraftToPreview();
      });
    };
    bind('pfName', 'name');
    bind('pfSku', 'sku');
    bind('pfBrand', 'brand');
    bind('pfBadge', 'badge');
    bind('pfBulkTag', 'bulkTag');
    bind('pfMoq', 'moq');
    bind('pfLeadTime', 'leadTime');
    bind('pfApps', 'applications');

    document.getElementById('pfCategory').addEventListener('change', (e) => {
      const cat = state.draftContent.categories.find((c) => c.id === e.target.value);
      product.categoryId = e.target.value;
      if (cat) product.categoryName = cat.name;
      pushDraftToPreview();
    });

    // Short specs handlers
    els.propertiesPanel.querySelectorAll('[data-ss-key]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.getAttribute('data-ss-key'));
        product.shortSpecs[idx].key = inp.value;
        pushDraftToPreview();
      });
    });
    els.propertiesPanel.querySelectorAll('[data-ss-val]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.getAttribute('data-ss-val'));
        product.shortSpecs[idx].val = inp.value;
        pushDraftToPreview();
      });
    });
    els.propertiesPanel.querySelectorAll('[data-ss-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-ss-del'));
        product.shortSpecs.splice(idx, 1);
        pushDraftToPreview();
        renderProductForm(productId);
      });
    });
    document.getElementById('addShortSpecBtn').addEventListener('click', () => {
      product.shortSpecs.push({ key: 'Spec Name', val: 'Rating' });
      pushDraftToPreview();
      renderProductForm(productId);
    });

    // Full specs handlers
    const syncFullSpecsFromDom = () => {
      const next = {};
      const keys = els.propertiesPanel.querySelectorAll('[data-fs-key]');
      const vals = els.propertiesPanel.querySelectorAll('[data-fs-val]');
      keys.forEach((kEl, i) => {
        const k = kEl.value.trim();
        if (k) next[k] = vals[i].value;
      });
      product.fullSpecs = next;
      pushDraftToPreview();
    };
    els.propertiesPanel.querySelectorAll('[data-fs-key], [data-fs-val]').forEach((inp) => {
      inp.addEventListener('input', syncFullSpecsFromDom);
    });
    els.propertiesPanel.querySelectorAll('[data-fs-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-fs-del'));
        const entries = Object.entries(product.fullSpecs || {});
        entries.splice(idx, 1);
        product.fullSpecs = Object.fromEntries(entries);
        pushDraftToPreview();
        renderProductForm(productId);
      });
    });
    document.getElementById('addFullSpecBtn').addEventListener('click', () => {
      product.fullSpecs = { ...(product.fullSpecs || {}), [`Parameter ${(Object.keys(product.fullSpecs || {}).length + 1)}`]: 'Value' };
      pushDraftToPreview();
      renderProductForm(productId);
    });
  }

  /* --------------------------------------------------------------------------
     3. Categories Management Panel
     -------------------------------------------------------------------------- */
  function renderCategoriesPanel() {
    if (state.editingCategoryId) {
      const cat = state.draftContent.categories.find((c) => c.id === state.editingCategoryId);
      if (!cat) {
        state.editingCategoryId = null;
        renderCategoriesPanel();
        return;
      }

      els.propertiesPanel.innerHTML = `
        <div class="panel-header" style="display:flex; justify-content:space-between; align-items:center;">
          <div>
            <div class="panel-eyebrow">Edit Category</div>
            <h2>${escapeHtml(cat.shortName)}</h2>
          </div>
          <button type="button" id="backToCatsBtn" class="btn-mini">&larr; Back</button>
        </div>
        <div class="panel-card">
          <div class="field-group">
            <label>Category Full Name</label>
            <input type="text" id="catNameInp" value="${escapeHtml(cat.name)}" />
          </div>
          <div class="field-group">
            <label>Filter Tab Short Name</label>
            <input type="text" id="catShortInp" value="${escapeHtml(cat.shortName)}" />
          </div>
          <div class="field-group">
            <label>Model Count Badge</label>
            <input type="text" id="catCountInp" value="${escapeHtml(cat.countLabel)}" />
          </div>
          <div class="field-group">
            <label>Description</label>
            <textarea id="catDescInp">${escapeHtml(cat.description)}</textarea>
          </div>
        </div>`;

      document.getElementById('backToCatsBtn').addEventListener('click', () => {
        state.editingCategoryId = null;
        renderCategoriesPanel();
      });

      document.getElementById('catNameInp').addEventListener('input', (e) => {
        cat.name = e.target.value;
        state.draftContent.products.forEach((p) => {
          if (p.categoryId === cat.id) p.categoryName = cat.name;
        });
        pushDraftToPreview();
      });
      document.getElementById('catShortInp').addEventListener('input', (e) => {
        cat.shortName = e.target.value;
        pushDraftToPreview();
      });
      document.getElementById('catCountInp').addEventListener('input', (e) => {
        cat.countLabel = e.target.value;
        pushDraftToPreview();
      });
      document.getElementById('catDescInp').addEventListener('input', (e) => {
        cat.description = e.target.value;
        pushDraftToPreview();
      });
      return;
    }

    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Equipment Divisions</div>
        <h2>Categories (${state.draftContent.categories.length})</h2>
      </div>
      <button type="button" id="addCategoryBtn" class="btn-studio-primary" style="justify-content:center;">
        + Add New Category
      </button>
      <div>
        ${state.draftContent.categories
          .map(
            (c) => `
          <div class="list-item-card">
            <div class="list-item-meta">
              <div class="list-item-title">${escapeHtml(c.name)}</div>
              <div class="list-item-sub">${escapeHtml(c.countLabel)}</div>
            </div>
            <button type="button" class="btn-mini btn-mini-primary" data-edit-cat="${escapeHtml(c.id)}">Edit</button>
            <button type="button" class="btn-mini btn-mini-danger" data-del-cat="${escapeHtml(c.id)}">&times;</button>
          </div>`
          )
          .join('')}
      </div>`;

    document.getElementById('addCategoryBtn').addEventListener('click', () => {
      const id = `cat-${Date.now()}`;
      state.draftContent.categories.push({
        id,
        name: 'New Equipment Division',
        shortName: 'New Division',
        countLabel: '10+ Models',
        description: 'Industrial machinery and components.',
        iconSvg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>'
      });
      state.editingCategoryId = id;
      pushDraftToPreview();
      renderCategoriesPanel();
    });

    els.propertiesPanel.querySelectorAll('[data-edit-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.editingCategoryId = btn.getAttribute('data-edit-cat');
        renderCategoriesPanel();
      });
    });

    els.propertiesPanel.querySelectorAll('[data-del-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.draftContent.categories.length <= 1) {
          showToast('At least one category must remain');
          return;
        }
        const id = btn.getAttribute('data-del-cat');
        state.draftContent.categories = state.draftContent.categories.filter((c) => c.id !== id);
        pushDraftToPreview();
        renderCategoriesPanel();
      });
    });
  }

  /* --------------------------------------------------------------------------
     4. Company Settings, About, Vision, Mission, Socials & Admin Password
     -------------------------------------------------------------------------- */
  function renderCompanyPanel() {
    const c = state.draftContent.company;
    const b = state.draftContent.blocks;
    const socials = c.socials || {};

    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Global Corporate Settings</div>
        <h2>Company &amp; Brand</h2>
      </div>

      <div class="panel-card">
        <div class="grid-2">
          <div class="field-group">
            <label>Brand Name</label>
            <input type="text" id="csName" value="${escapeHtml(c.name)}" />
          </div>
          <div class="field-group">
            <label>Accent Text</label>
            <input type="text" id="csAccent" value="${escapeHtml(c.nameAccent || '')}" />
          </div>
        </div>
        <div class="field-group">
          <label>Tagline</label>
          <input type="text" id="csTagline" value="${escapeHtml(c.tagline || '')}" />
        </div>
        <div class="field-group">
          <label>Company Logo</label>
          ${c.logoImage ? `<div class="img-preview-box" style="height:90px;"><img src="${escapeHtml(c.logoImage)}" alt="Logo"/></div>` : ''}
          <div style="display:flex; gap:8px;">
            <label class="btn-studio-primary" style="flex:1; justify-content:center; cursor:pointer;">
              Upload &amp; Crop Logo
              <input type="file" id="csLogoFile" accept="image/*" style="display:none;" />
            </label>
            ${c.logoImage ? `<button type="button" class="btn-mini btn-mini-danger" id="csClearLogo">Use Default Mark</button>` : ''}
          </div>
        </div>
      </div>

      <div class="panel-card">
        <div class="field-group">
          <label>WhatsApp Number (Digits with Country Code)</label>
          <input type="text" id="csWhatsapp" value="${escapeHtml(c.whatsappNumber)}" placeholder="e.g., 919820011220" />
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label>Phone Number</label>
            <input type="text" id="csPhone" value="${escapeHtml(c.phone)}" />
          </div>
          <div class="field-group">
            <label>Email Address</label>
            <input type="email" id="csEmail" value="${escapeHtml(c.email)}" />
          </div>
        </div>
        <div class="field-group">
          <label>Business Address</label>
          <textarea id="csAddress" style="min-height:60px;">${escapeHtml(c.address)}</textarea>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label>Business Hours</label>
            <input type="text" id="csHours" value="${escapeHtml(c.hours || '')}" />
          </div>
          <div class="field-group">
            <label>GSTIN / Tax ID</label>
            <input type="text" id="csGstin" value="${escapeHtml(c.gstin || '')}" />
          </div>
        </div>
      </div>

      <div class="panel-card">
        <div class="field-group"><label>About Us, Vision &amp; Mission</label></div>
        <div class="field-group">
          <label>About Us Heading</label>
          <input type="text" id="csAboutTitle" value="${escapeHtml(b['about.title']?.text || '')}" />
        </div>
        <div class="field-group">
          <label>About Us Paragraph 1</label>
          <textarea id="csAboutP1">${escapeHtml(b['about.p1']?.text || '')}</textarea>
        </div>
        <div class="field-group">
          <label>About Us Paragraph 2</label>
          <textarea id="csAboutP2">${escapeHtml(b['about.p2']?.text || '')}</textarea>
        </div>
        <div class="field-group">
          <label>Our Vision Statement</label>
          <textarea id="csVisionSub">${escapeHtml(b['vision.subtitle']?.text || '')}</textarea>
        </div>
        <div class="field-group">
          <label>Our Mission Statement</label>
          <textarea id="csMission">${escapeHtml(b['vision.missionText']?.text || '')}</textarea>
        </div>
      </div>

      <div class="panel-card">
        <div class="field-group"><label>Social Media Links (Footer)</label></div>
        <div class="field-group">
          <label>LinkedIn URL</label>
          <input type="url" id="socLinkedin" placeholder="https://linkedin.com/company/..." value="${escapeHtml(socials.linkedin || '')}" />
        </div>
        <div class="field-group">
          <label>YouTube URL</label>
          <input type="url" id="socYoutube" placeholder="https://youtube.com/@..." value="${escapeHtml(socials.youtube || '')}" />
        </div>
        <div class="field-group">
          <label>Instagram URL</label>
          <input type="url" id="socInstagram" placeholder="https://instagram.com/..." value="${escapeHtml(socials.instagram || '')}" />
        </div>
        <div class="field-group">
          <label>Facebook URL</label>
          <input type="url" id="socFacebook" placeholder="https://facebook.com/..." value="${escapeHtml(socials.facebook || '')}" />
        </div>
      </div>

      <div class="panel-card">
        <div class="field-group"><label>Database Connection &amp; Backup (site-content.json)</label></div>
        <p style="font-size: 0.76rem; color: var(--studio-muted); margin-bottom: 10px; line-height: 1.45;">
          Test live GitHub/Redis write permissions, export the catalog database (<code style="font-family:var(--font-mono);">data/site-content.json</code>), or restore from JSON.
        </p>
        <div style="display:grid; gap:8px;">
          <button type="button" id="runDbDiagBtn" class="btn-mini" style="width:100%; padding:9px;">
            Test Database &amp; Permissions
          </button>
          <button type="button" id="exportDbJsonBtn" class="btn-mini btn-mini-primary" style="width:100%; padding:9px;">
            Download site-content.json Backup
          </button>
          <label class="btn-mini" style="width:100%; padding:9px; text-align:center; cursor:pointer;">
            Import site-content.json
            <input type="file" id="importDbJsonFile" accept="application/json,.json" style="display:none;" />
          </label>
        </div>
        <div id="dbDiagResult" class="diag-box" hidden></div>
      </div>

      <div class="panel-card">
        <div class="field-group"><label>Admin Security &mdash; Change Password</label></div>
        <form id="changePasswordForm">
          <div class="field-group">
            <input type="password" id="cpCurrent" placeholder="Current Password" required />
          </div>
          <div class="field-group">
            <input type="password" id="cpNew" placeholder="New Password (min 8 chars)" minlength="8" required />
          </div>
          <button type="submit" class="btn-mini btn-mini-primary" style="width:100%; padding:9px;">Update Admin Password</button>
        </form>
      </div>`;

    const bindCompany = (id, key) => {
      document.getElementById(id).addEventListener('input', (e) => {
        c[key] = e.target.value;
        pushDraftToPreview();
      });
    };
    bindCompany('csName', 'name');
    bindCompany('csAccent', 'nameAccent');
    bindCompany('csTagline', 'tagline');
    bindCompany('csWhatsapp', 'whatsappNumber');
    bindCompany('csPhone', 'phone');
    bindCompany('csEmail', 'email');
    bindCompany('csAddress', 'address');
    bindCompany('csHours', 'hours');
    bindCompany('csGstin', 'gstin');

    document.getElementById('csLogoFile').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      openCropperFromFile(file, (url) => {
        c.logoImage = url;
        pushDraftToPreview();
        renderCompanyPanel();
      });
    });

    const clearLogoBtn = document.getElementById('csClearLogo');
    if (clearLogoBtn) {
      clearLogoBtn.addEventListener('click', () => {
        c.logoImage = '';
        pushDraftToPreview();
        renderCompanyPanel();
      });
    }

    const bindBlockText = (id, blockKey) => {
      document.getElementById(id).addEventListener('input', (e) => {
        if (b[blockKey]) {
          b[blockKey].text = e.target.value;
          pushDraftToPreview();
        }
      });
    };
    bindBlockText('csAboutTitle', 'about.title');
    bindBlockText('csAboutP1', 'about.p1');
    bindBlockText('csAboutP2', 'about.p2');
    bindBlockText('csVisionSub', 'vision.subtitle');
    bindBlockText('csMission', 'vision.missionText');

    c.socials = c.socials || {};
    ['linkedin', 'youtube', 'instagram', 'facebook'].forEach((net) => {
      const mapId = { linkedin: 'socLinkedin', youtube: 'socYoutube', instagram: 'socInstagram', facebook: 'socFacebook' }[net];
      document.getElementById(mapId).addEventListener('input', (e) => {
        c.socials[net] = e.target.value.trim();
        pushDraftToPreview();
      });
    });

    const diagBtn = document.getElementById('runDbDiagBtn');
    if (diagBtn) {
      diagBtn.addEventListener('click', async () => {
        diagBtn.disabled = true;
        diagBtn.textContent = 'Checking connection...';
        await runStorageDiagnostics(true);
        diagBtn.disabled = false;
        diagBtn.textContent = 'Test Database & Permissions';
      });
    }
    if (state.diagnostics) {
      renderDiagResultBox(state.diagnostics);
    }

    document.getElementById('exportDbJsonBtn').addEventListener('click', () => {
      const jsonStr = JSON.stringify(state.draftContent, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'site-content.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Downloaded site-content.json database');
    });

    document.getElementById('importDbJsonFile').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ''));
          if (!parsed || !parsed.company || !parsed.blocks || !parsed.categories || !parsed.products) {
            throw new Error('Invalid site-content.json schema');
          }
          parsed.blocks = { ...DEFAULT_CONTENT.blocks, ...(parsed.blocks || {}) };
          parsed.design = { ...(DEFAULT_CONTENT.design || {}), ...(parsed.design || {}) };
          state.draftContent = parsed;
          pushDraftToPreview();
          renderCompanyPanel();
          showToast('Imported database into draft — click Save Changes to publish');
        } catch (err) {
          showToast(`Import failed: ${err.message}`);
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiJson('/api/change-password', {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: document.getElementById('cpCurrent').value,
            newPassword: document.getElementById('cpNew').value
          })
        });
        e.target.reset();
        showToast('Admin password updated securely');
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  /* --------------------------------------------------------------------------
     5. WhatsApp Inquiries, Direct Messaging, Catalog Sender & CRM Categorization
     -------------------------------------------------------------------------- */
  function readLocalInquiries() {
    try {
      const raw = localStorage.getItem(INQUIRIES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeLocalInquiries(list) {
    try {
      localStorage.setItem(INQUIRIES_STORAGE_KEY, JSON.stringify((list || []).slice(0, 200)));
    } catch {
      // Ignore quota errors
    }
  }

  function readLocalBuyers() {
    try {
      const raw = localStorage.getItem(BUYER_LOGINS_BACKUP_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeLocalBuyers(list) {
    try {
      localStorage.setItem(BUYER_LOGINS_BACKUP_KEY, JSON.stringify((list || []).slice(0, 250)));
    } catch {
      // Ignore quota errors
    }
  }

  function sanitizePhoneDigits(raw) {
    let digits = String(raw || '').replace(/[^\d]/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) digits = '91' + digits.slice(1);
    if (digits.length === 10 && /^[6-9]/.test(digits)) digits = '91' + digits;
    return digits;
  }

  function normalizePhoneMatchKey(raw) {
    const digits = String(raw || '').replace(/\D+/g, '');
    return digits.length >= 7 ? digits.slice(-10) : '';
  }

  function formatInquirySource(src) {
    const map = {
      'quote-drawer': 'Quote Bundle',
      'product-card': 'Product Card',
      'spec-modal': 'Spec Modal',
      'contact-form': 'Contact Form',
      'header-whatsapp': 'Header WhatsApp',
      'hero-whatsapp': 'Hero WhatsApp',
      'contact-direct-whatsapp': 'Contact Desk',
      'floating-whatsapp': 'Floating Button'
    };
    return map[src] || src || 'WhatsApp';
  }

  function formatBuyerSource(src) {
    const map = {
      'login-page': 'Login Portal',
      'header-drawer': 'Header Drawer',
      'admin-added': 'Added by Admin',
      inquiry: 'Auto from Inquiry'
    };
    return map[src] || src || 'Website Login';
  }

  function formatInquiryStatusLabel(st) {
    const map = {
      new: 'New',
      'in-progress': 'In Progress',
      quoted: 'Quoted',
      closed: 'Closed'
    };
    return map[st] || 'New';
  }

  function formatCustomerCategoryLabel(slug) {
    const found = CUSTOMER_CATEGORIES.find((c) => c.slug === slug);
    return found ? found.label : 'New Customer';
  }

  function formatYearsWithUsTag(years) {
    const n = Number(years);
    if (!Number.isFinite(n) || n <= 0) return 'New';
    return n === 1 ? '1 yr' : `${n} yrs`;
  }

  function formatLeadStageLabel(stage, isLead) {
    if (!isLead && (!stage || stage === 'none')) return '';
    const found = LEAD_STAGES.find((l) => l.slug === stage);
    if (found && found.slug !== 'none') return found.label;
    return isLead ? 'Lead ★' : '';
  }

  function formatInquiryDate(iso) {
    if (!iso) return 'Unknown time';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString();
  }

  function formatLocalYmd(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function toLocalDateKey(isoOrDate) {
    const raw = String(isoOrDate || '').trim();
    if (!raw) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) {
      const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
      return m ? m[1] : '';
    }
    return formatLocalYmd(dt);
  }

  function getRelativeDateCategoryLabel(isoOrDate) {
    const dateKey = toLocalDateKey(isoOrDate);
    if (!dateKey) return 'Unknown Date';
    const today = new Date();
    const todayKey = formatLocalYmd(today);
    if (dateKey === todayKey) return 'Today';
    const yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (dateKey === formatLocalYmd(yest)) return 'Yesterday';

    const parts = dateKey.split('-').map((n) => parseInt(n, 10));
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    const diffDays = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - dt) / 86400000);
    if (diffDays > 1 && diffDays <= 6) return `${diffDays} days ago`;
    return dt.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function matchesDateCategoryFilter(isoOrDate, dateFilter, customDate) {
    if (!dateFilter || dateFilter === 'all') return true;
    const dateKey = toLocalDateKey(isoOrDate);
    if (!dateKey) return false;
    if (dateFilter === 'custom') {
      return !customDate || dateKey === customDate;
    }
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayKey = formatLocalYmd(todayStart);
    const yestKey = formatLocalYmd(new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - 1));
    if (dateFilter === 'today') return dateKey === todayKey;
    if (dateFilter === 'yesterday') return dateKey === yestKey;

    const parts = dateKey.split('-').map((n) => parseInt(n, 10));
    const recDate = new Date(parts[0], parts[1] - 1, parts[2]);
    const diffDays = Math.round((todayStart - recDate) / 86400000);
    if (dateFilter === '7-days') return diffDays >= 0 && diffDays <= 6;
    if (dateFilter === 'month') return parts[0] === now.getFullYear() && parts[1] === now.getMonth() + 1;
    if (dateFilter === 'older') return diffDays >= 30;
    return true;
  }

  function getDateCategoryCounts(records, getIsoFn) {
    const list = Array.isArray(records) ? records : [];
    const counts = { all: list.length, today: 0, yesterday: 0, week: 0, month: 0, older: 0 };
    list.forEach((rec) => {
      const iso = getIsoFn(rec);
      if (matchesDateCategoryFilter(iso, 'today', '')) counts.today += 1;
      if (matchesDateCategoryFilter(iso, 'yesterday', '')) counts.yesterday += 1;
      if (matchesDateCategoryFilter(iso, '7-days', '')) counts.week += 1;
      if (matchesDateCategoryFilter(iso, 'month', '')) counts.month += 1;
      if (matchesDateCategoryFilter(iso, 'older', '')) counts.older += 1;
    });
    return counts;
  }

  function renderDateCategoryStrip(prefix, records, getIsoFn, activeFilter, customDate) {
    const c = getDateCategoryCounts(records, getIsoFn);
    const pills = [
      { key: 'all', label: `All Dates (${c.all})` },
      { key: 'today', label: `Today (${c.today})` },
      { key: 'yesterday', label: `Yesterday (${c.yesterday})` },
      { key: '7-days', label: `Last 7 Days (${c.week})` },
      { key: 'month', label: `This Month (${c.month})` },
      { key: 'older', label: `Older 30+d (${c.older})` }
    ];
    return `
      <div class="inq-date-bar" id="${prefix}DateBar">
        ${pills
          .map(
            (p) => `
          <button type="button" class="inq-date-pill ${activeFilter === p.key ? 'is-active' : ''}" data-${prefix}-date-pill="${p.key}">
            ${escapeHtml(p.label)}
          </button>`
          )
          .join('')}
        <label class="inq-date-picker-wrap">
          <span>Date:</span>
          <input type="date" id="${prefix}CustomDateInput" value="${escapeHtml(customDate || '')}" aria-label="Filter by specific date" />
          ${
            activeFilter === 'custom' && customDate
              ? `<button type="button" class="inq-date-pill is-active" id="${prefix}ClearCustomDateBtn" title="Clear custom date">&times;</button>`
              : ''
          }
        </label>
      </div>`;
  }

  function wireDateCategoryStrip(prefix, onSelectDateFilter) {
    document.querySelectorAll(`[data-${prefix}-date-pill]`).forEach((btn) => {
      btn.addEventListener('click', () => {
        onSelectDateFilter(btn.getAttribute(`data-${prefix}-date-pill`), '');
      });
    });
    const picker = document.getElementById(`${prefix}CustomDateInput`);
    if (picker) {
      picker.addEventListener('change', () => {
        const val = picker.value;
        onSelectDateFilter(val ? 'custom' : 'all', val);
      });
    }
    const clearBtn = document.getElementById(`${prefix}ClearCustomDateBtn`);
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        onSelectDateFilter('all', '');
      });
    }
  }

  function getEffectiveConnectedSince(record) {
    if (!record) return formatLocalYmd(new Date());
    const explicit = toLocalDateKey(record.connectedSince);
    if (explicit) return explicit;
    const baseKey = toLocalDateKey(record.firstLoginAt || record.createdAt);
    const yrs = Math.max(0, parseInt(String(record.yearsWithUs || '0'), 10) || 0);
    if (baseKey && yrs === 0) return baseKey;
    const anchor = baseKey ? new Date(baseKey + 'T00:00:00') : new Date();
    if (yrs > 0) {
      anchor.setFullYear(anchor.getFullYear() - yrs);
    }
    return formatLocalYmd(anchor);
  }

  function calculateTenureBreakdown(connectedSinceRaw, fallbackIso) {
    const dateOnly = toLocalDateKey(connectedSinceRaw) || toLocalDateKey(fallbackIso) || formatLocalYmd(new Date());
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
        dateOnly,
        years: 0,
        months: 0,
        days: 0,
        totalDays: 0,
        formatted: '0 Yrs, 0 Mos, 0 Days',
        compact: '0y 0m 0d'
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
    const compact = `${years}y ${months}m ${days}d`;
    return { dateOnly, years, months, days, totalDays, formatted, compact };
  }

  function suggestCategoryFromTenure(tenure, currentCategory) {
    if (currentCategory === 'dealer') return 'dealer';
    if (!tenure) return 'new-customer';
    if (tenure.years >= 5) return '5-years-vip';
    if (tenure.years >= 3) return '3-years';
    if (tenure.years >= 1) return '1-year';
    if (tenure.months >= 1) return 'months-with-us';
    return 'new-customer';
  }

  function buildConnectedDateForCategory(catSlug) {
    const dt = new Date();
    if (catSlug === '1-year') dt.setFullYear(dt.getFullYear() - 1);
    else if (catSlug === '3-years') dt.setFullYear(dt.getFullYear() - 3);
    else if (catSlug === '5-years-vip') dt.setFullYear(dt.getFullYear() - 5);
    else if (catSlug === 'months-with-us') dt.setMonth(dt.getMonth() - 3);
    return formatLocalYmd(dt);
  }

  function renderTenureCalculatorHtml(prefix, connectedSince) {
    const t = calculateTenureBreakdown(connectedSince);
    return `
      <div class="field-group">
        <label for="${prefix}ConnectedSince">Connected With Us Since (Date)</label>
        <input type="date" id="${prefix}ConnectedSince" value="${escapeHtml(t.dateOnly)}" />
      </div>
      <div class="inq-tenure-box" id="${prefix}TenureBox">
        <div class="inq-tenure-box-title">Auto-Calculated Connection Tenure</div>
        <div class="inq-tenure-units">
          <div class="inq-tenure-unit"><strong id="${prefix}TenureYears">${t.years}</strong><span>Years</span></div>
          <div class="inq-tenure-unit"><strong id="${prefix}TenureMonths">${t.months}</strong><span>Months</span></div>
          <div class="inq-tenure-unit"><strong id="${prefix}TenureDays">${t.days}</strong><span>Days</span></div>
        </div>
        <div class="inq-tenure-sub">
          <span id="${prefix}TenureSummary">${escapeHtml(t.formatted)}</span>
          <strong id="${prefix}TenureTotalDays" style="color:#fdba74;">Total: ${t.totalDays} days</strong>
        </div>
      </div>`;
  }

  function wireTenureCalculator({ prefix, catSelect, yrsInput }) {
    const dateInput = document.getElementById(`${prefix}ConnectedSince`);
    const yEl = document.getElementById(`${prefix}TenureYears`);
    const mEl = document.getElementById(`${prefix}TenureMonths`);
    const dEl = document.getElementById(`${prefix}TenureDays`);
    const sumEl = document.getElementById(`${prefix}TenureSummary`);
    const totalEl = document.getElementById(`${prefix}TenureTotalDays`);

    function updateDisplayFromDate(autoSelectCat) {
      if (!dateInput) return;
      const t = calculateTenureBreakdown(dateInput.value);
      if (yEl) yEl.textContent = String(t.years);
      if (mEl) mEl.textContent = String(t.months);
      if (dEl) dEl.textContent = String(t.days);
      if (sumEl) sumEl.textContent = t.formatted;
      if (totalEl) totalEl.textContent = `Total: ${t.totalDays} days`;
      if (yrsInput) yrsInput.value = String(t.years);
      if (autoSelectCat && catSelect) {
        catSelect.value = suggestCategoryFromTenure(t, catSelect.value);
      }
    }

    if (dateInput) {
      dateInput.addEventListener('change', () => updateDisplayFromDate(true));
      dateInput.addEventListener('input', () => updateDisplayFromDate(true));
    }

    if (catSelect) {
      catSelect.addEventListener('change', () => {
        const val = catSelect.value;
        if (!dateInput) return;
        const curTenure = calculateTenureBreakdown(dateInput.value);
        const needsShift =
          (val === 'new-customer' && (curTenure.years > 0 || curTenure.months > 0)) ||
          (val === 'months-with-us' && curTenure.years === 0 && curTenure.months === 0) ||
          (val === '1-year' && curTenure.years < 1) ||
          (val === '3-years' && curTenure.years < 3) ||
          (val === '5-years-vip' && curTenure.years < 5);
        if (needsShift) {
          dateInput.value = buildConnectedDateForCategory(val);
          updateDisplayFromDate(false);
        }
      });
    }
  }

  function getCompanyFullName() {
    if (!state.draftContent || !state.draftContent.company) return 'Raman Weightronics';
    return (
      `${state.draftContent.company.name || ''} ${state.draftContent.company.nameAccent || ''}`
        .replace(/\s+/g, ' ')
        .trim() || 'Sales Team'
    );
  }

  function getCatalogProducts() {
    return (state.draftContent && Array.isArray(state.draftContent.products) ? state.draftContent.products : []).filter(Boolean);
  }

  function getCatalogCategories() {
    return (state.draftContent && Array.isArray(state.draftContent.categories) ? state.draftContent.categories : []).filter(Boolean);
  }

  function getCategoryDisplayName(catId) {
    const found = getCatalogCategories().find((c) => c.id === catId || c.name === catId);
    return found ? found.name : catId || 'Industrial Equipment';
  }

  function normalizeCustomerFields(record) {
    if (!record) return record;
    const cat = CUSTOMER_CATEGORIES.some((c) => c.slug === record.customerCategory) ? record.customerCategory : 'new-customer';
    const rawYears = Number(record.yearsWithUs);
    const yearsWithUs = Number.isFinite(rawYears) && rawYears >= 0 ? Math.min(80, Math.floor(rawYears)) : 0;
    const leadStage = LEAD_STAGES.some((l) => l.slug === record.leadStage) ? record.leadStage : record.isLead ? 'standard' : 'none';
    const isLead = Boolean(record.isLead) || (leadStage !== 'none');
    return {
      ...record,
      customerCategory: cat,
      yearsWithUs,
      leadStage,
      isLead,
      messageHistory: Array.isArray(record.messageHistory) ? record.messageHistory : []
    };
  }

  function updateInquiryBadge() {
    if (!els.adminInquiryBadge) return;
    const newCount = state.inquiries.filter((i) => !i.status || i.status === 'new').length;
    els.adminInquiryBadge.textContent = String(newCount);
    els.adminInquiryBadge.hidden = newCount === 0;
  }

  function updateLoginBadge() {
    if (!els.adminLoginBadge) return;
    const count = state.buyers.length;
    els.adminLoginBadge.textContent = String(count);
    els.adminLoginBadge.hidden = count === 0;
  }

  async function loadInquiriesFromServer() {
    let serverList = [];
    let source = '';
    try {
      const data = await apiJson('/api/inquiries', { method: 'GET' });
      if (data && Array.isArray(data.inquiries)) {
        serverList = data.inquiries;
        source = data.source || 'server';
      }
    } catch {
      serverList = [];
    }

    const localList = readLocalInquiries();
    const byId = new Map();
    serverList.forEach((item) => {
      if (item && item.id) byId.set(item.id, normalizeCustomerFields(item));
    });
    localList.forEach((item) => {
      if (item && item.id && !byId.has(item.id)) {
        byId.set(item.id, normalizeCustomerFields(item));
      }
    });

    const merged = Array.from(byId.values()).sort((a, b) => {
      const ta = new Date(a.createdAt || 0).getTime() || 0;
      const tb = new Date(b.createdAt || 0).getTime() || 0;
      return tb - ta;
    });

    state.inquiries = merged;
    state.inquiriesSource = source || (localList.length ? 'browser-local' : 'empty');
    if (state.selectedInquiryId && !merged.some((i) => i.id === state.selectedInquiryId)) {
      state.selectedInquiryId = null;
    }
    if (!state.selectedInquiryId && merged.length > 0) {
      state.selectedInquiryId = merged[0].id;
    }
    updateInquiryBadge();
  }

  async function loadBuyersFromServer() {
    let serverList = [];
    let source = '';
    try {
      const data = await apiJson('/api/buyers', { method: 'GET' });
      if (data && Array.isArray(data.buyers)) {
        serverList = data.buyers;
        source = data.source || 'server';
      }
      if (data && data.adminSession) {
        state.adminSession = data.adminSession;
      }
    } catch {
      serverList = [];
    }

    const localList = readLocalBuyers();
    const byKey = new Map();
    const putBuyer = (raw, fromServer) => {
      if (!raw) return;
      const norm = normalizeCustomerFields(raw);
      const pKey = normalizePhoneMatchKey(norm.phone);
      const eKey = String(norm.email || '').trim().toLowerCase();
      const dedupeKey = pKey ? `p:${pKey}` : eKey ? `e:${eKey}` : `id:${norm.id || Math.random()}`;
      const existing = byKey.get(dedupeKey);
      if (!existing || fromServer) {
        byKey.set(dedupeKey, {
          ...existing,
          ...norm,
          id: (existing && existing.id && !fromServer ? existing.id : norm.id) || `BUY-${Date.now().toString(36).toUpperCase()}`
        });
      }
    };
    localList.forEach((b) => putBuyer(b, false));
    serverList.forEach((b) => putBuyer(b, true));

    const merged = Array.from(byKey.values()).sort((a, b) => {
      const ta = new Date(a.lastLoginAt || a.firstLoginAt || 0).getTime() || 0;
      const tb = new Date(b.lastLoginAt || b.firstLoginAt || 0).getTime() || 0;
      return tb - ta;
    });

    state.buyers = merged;
    state.buyersSource = source || (localList.length ? 'browser-local' : 'empty');
    if (state.selectedBuyerId && !merged.some((b) => b.id === state.selectedBuyerId)) {
      state.selectedBuyerId = null;
    }
    if (!state.selectedBuyerId && merged.length > 0) {
      state.selectedBuyerId = merged[0].id;
    }
    updateLoginBadge();
  }

  function findMatchedBuyerForInquiry(inq) {
    if (!inq) return null;
    const b = inq.buyer || {};
    if (inq.customerId) {
      const byId = state.buyers.find((c) => c.id === inq.customerId);
      if (byId) return byId;
    }
    const pKey = normalizePhoneMatchKey(b.phone);
    const eKey = String(b.email || '').trim().toLowerCase();
    return state.buyers.find((c) => {
      const cp = normalizePhoneMatchKey(c.phone);
      const ce = String(c.email || '').trim().toLowerCase();
      return (pKey && cp === pKey) || (eKey && ce === eKey);
    }) || null;
  }

  function getLinkedInquiriesForBuyer(buyer) {
    if (!buyer) return [];
    const pKey = normalizePhoneMatchKey(buyer.phone);
    const eKey = String(buyer.email || '').trim().toLowerCase();
    return state.inquiries.filter((inq) => {
      if (inq.customerId && buyer.id && inq.customerId === buyer.id) return true;
      const b = inq.buyer || {};
      const ip = normalizePhoneMatchKey(b.phone);
      const ie = String(b.email || '').trim().toLowerCase();
      return (pKey && ip === pKey) || (eKey && ie === eKey);
    });
  }

  function buildCatalogProductBlock(productIds) {
    const products = getCatalogProducts();
    const chosen = productIds.length
      ? products.filter((p) => productIds.includes(p.id) || productIds.includes(p.sku))
      : [];
    if (!chosen.length) return '';
    const storeUrl = window.location.protocol !== 'file:' ? `${window.location.origin}/index.html#products` : '';
    const lines = chosen.map((p, idx) => {
      const catName = getCategoryDisplayName(p.category);
      const parts = [
        `${idx + 1}. *${p.name}* (SKU: ${p.sku})`,
        `   Category: ${catName}${p.moq ? ` | MOQ: ${p.moq}` : ''}`
      ];
      if (p.shortDesc) parts.push(`   ${p.shortDesc}`);
      if (Array.isArray(p.highlights) && p.highlights.length) {
        parts.push(`   Specs: ${p.highlights.slice(0, 3).join(' • ')}`);
      }
      return parts.join('\n');
    });
    return (
      `\n\n--- Product Catalog (${chosen.length} Item${chosen.length === 1 ? '' : 's'}) ---\n` +
      lines.join('\n\n') +
      (storeUrl ? `\n\nBrowse full specifications online: ${storeUrl}` : '')
    );
  }

  function stripCatalogBlock(text) {
    return String(text || '').replace(/\n*--- Product Catalog \(\d+ Items?\) ---[\s\S]*$/m, '').trimEnd();
  }

  function buildDirectTemplateMessage(templateKind, opts) {
    const compName = getCompanyFullName();
    const contactName = opts.contactName || opts.company || 'Sir/Madam';
    const catSlug = opts.customerCategory || 'new-customer';
    const yrs = Number(opts.yearsWithUs) || 0;
    const itemLines = Array.isArray(opts.items)
      ? opts.items.map((it, idx) => `${idx + 1}. ${it.name} [${it.sku}] — Qty: ${it.qty}`)
      : [];

    if (templateKind === 'new-customer') {
      return [
        `Hello ${contactName},`,
        `Welcome to *${compName}*! Thank you for connecting with our B2B Engineering & Supply Desk.`,
        `As a New Customer, we would be happy to assist you with technical datasheets, GST proforma quotation, and trial/MOQ dispatch timelines.`,
        itemLines.length ? `Requested items:\n${itemLines.join('\n')}` : `Please let us know which equipment models you need pricing for.`
      ].join('\n\n');
    }

    if (templateKind === 'vip-partner') {
      const tenureNote =
        yrs >= 5
          ? `our valued *5+ Years VIP Partner* (${yrs} yrs with us)`
          : yrs >= 1
          ? `our valued *${formatCustomerCategoryLabel(catSlug)}* (${yrs} yrs with us)`
          : `our valued *${formatCustomerCategoryLabel(catSlug)}*`;
      return [
        `Hello ${contactName},`,
        `Warm greetings from *${compName}*! Thank you for your continued trust as ${tenureNote}.`,
        `We are pleased to extend priority partner pricing, expedited calibration/dispatch, and dedicated bulk credit terms on your upcoming requirements.`
      ].join('\n\n');
    }

    if (templateKind === 'catalog') {
      return [
        `Hello ${contactName},`,
        `Please find our selected *${compName}* industrial equipment catalog below with SKU references, key specifications, and MOQ details.`,
        `Reply with the SKU code(s) and required quantity for a formal GST quotation.`
      ].join('\n\n');
    }

    // Default follow-up / inquiry reply
    return [
      `Hello ${contactName},`,
      opts.inquiryId
        ? `Thank you for your inquiry (${opts.inquiryId}) with *${compName}*.`
        : `Thank you for connecting with *${compName}*.`,
      itemLines.length
        ? `Regarding your requested items:\n${itemLines.join('\n')}\nPlease find our quotation / dispatch update below:`
        : `Please let us know your required capacity, accuracy, or platform size so we can share a tailored quote.`
    ].join('\n\n');
  }

  function renderDirectMessengerCard(opts) {
    const phoneVal = opts.phone || '';
    const digits = sanitizePhoneDigits(phoneVal);
    const categories = getCatalogCategories();
    const products = getCatalogProducts();
    const filteredProducts =
      state.catalogPickerCategory === 'all'
        ? products
        : products.filter((p) => p.category === state.catalogPickerCategory);
    const baseMsg = opts.initialMessage || buildDirectTemplateMessage('followup', opts);
    const catalogSuffix = state.selectedCatalogSkus.size
      ? buildCatalogProductBlock(Array.from(state.selectedCatalogSkus))
      : '';
    const initialComposed = `${stripCatalogBlock(baseMsg)}${catalogSuffix}`;
    const history = Array.isArray(opts.messageHistory) ? opts.messageHistory : [];

    return `
      <div class="panel-card" style="display:grid; gap:10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <label style="margin:0; font-size:0.74rem; font-weight:800; text-transform:uppercase; letter-spacing:0.06em; color:#86efac;">
            Direct Phone, Message &amp; Catalogs
          </label>
          ${
            digits
              ? `<a href="tel:+${escapeHtml(digits)}" class="inq-quick-btn is-call" style="text-decoration:none;">&#128222; Call</a>`
              : ''
          }
        </div>

        <div class="field-group" style="margin:0;">
          <label for="crmPhoneInput">Connected Customer Phone / WhatsApp</label>
          <div class="inq-phone-bar">
            <input type="text" id="crmPhoneInput" value="${escapeHtml(phoneVal)}" placeholder="+91 98XXXXXXXX" />
            <button type="button" id="crmSavePhoneBtn" class="btn-mini">Save No.</button>
          </div>
        </div>

        <div class="field-group" style="margin:0;">
          <label>Quick Message Templates</label>
          <div class="inq-template-strip">
            <button type="button" class="inq-template-btn" data-crm-tpl="followup">Follow-Up</button>
            <button type="button" class="inq-template-btn" data-crm-tpl="catalog">Send Catalog</button>
            <button type="button" class="inq-template-btn" data-crm-tpl="new-customer">New Customer</button>
            <button type="button" class="inq-template-btn" data-crm-tpl="vip-partner">Multi-Year / VIP</button>
          </div>
        </div>

        <div class="inq-catalog-picker">
          <div class="inq-catalog-head">
            <select id="crmCatalogCatFilter" aria-label="Filter catalog products by category">
              <option value="all" ${state.catalogPickerCategory === 'all' ? 'selected' : ''}>All Catalogs (${products.length})</option>
              ${categories
                .map(
                  (c) =>
                    `<option value="${escapeHtml(c.id)}" ${state.catalogPickerCategory === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
                )
                .join('')}
            </select>
            <button type="button" id="crmCatalogSelectAllBtn" class="btn-mini">All</button>
            <button type="button" id="crmCatalogClearBtn" class="btn-mini">Clear</button>
          </div>
          <div class="inq-catalog-list" id="crmCatalogList">
            ${
              filteredProducts.length
                ? filteredProducts
                    .map((p) => {
                      const checked = state.selectedCatalogSkus.has(p.id) || state.selectedCatalogSkus.has(p.sku);
                      return `
                      <label class="inq-catalog-item">
                        <input type="checkbox" class="crm-catalog-check" value="${escapeHtml(p.id)}" ${checked ? 'checked' : ''} />
                        <div style="min-width:0; flex:1;">
                          <div class="inq-catalog-item-title">${escapeHtml(p.name)}</div>
                          <div class="inq-catalog-item-meta">${escapeHtml(p.sku)}${p.moq ? ` • MOQ: ${escapeHtml(p.moq)}` : ''}</div>
                        </div>
                      </label>`;
                    })
                    .join('')
                : `<div style="font-size:0.73rem; color:var(--studio-muted); padding:6px;">No products in this category.</div>`
            }
          </div>
          <div style="font-size:0.71rem; color:var(--studio-muted); display:flex; justify-content:space-between;">
            <span>Selected Catalogs: <strong id="crmSelectedCatalogCount" style="color:#fb923c;">${state.selectedCatalogSkus.size}</strong></span>
            <span>Auto-appended below</span>
          </div>
        </div>

        <div class="field-group" style="margin:0;">
          <label for="crmMessageText">Direct WhatsApp Message Preview</label>
          <textarea id="crmMessageText" rows="6" style="font-family:var(--font-mono); font-size:0.73rem; line-height:1.45;">${escapeHtml(initialComposed)}</textarea>
        </div>

        <button type="button" id="crmSendWaBtn" class="btn-wa-admin" style="width:100%; border:none; cursor:pointer;">
          Send Directly on WhatsApp &amp; Log &rarr;
        </button>

        ${
          history.length
            ? `<div style="margin-top:4px;">
                <label style="display:block; font-size:0.71rem; color:var(--studio-muted); margin-bottom:6px; font-weight:700; text-transform:uppercase;">
                  Sent Messages &amp; Catalogs (${history.length})
                </label>
                <div class="inq-msg-history">
                  ${history
                    .map(
                      (m) => `
                    <div class="inq-msg-log-item">
                      <div class="inq-msg-log-top">
                        <span>To: ${escapeHtml(m.toPhone || phoneVal || '-')}</span>
                        <span>${escapeHtml(formatInquiryDate(m.sentAt))}</span>
                      </div>
                      ${
                        Array.isArray(m.catalogSkus) && m.catalogSkus.length
                          ? `<div style="font-size:0.68rem; color:#fdba74; margin-bottom:4px;">Catalogs: ${escapeHtml(m.catalogSkus.join(', '))}</div>`
                          : ''
                      }
                      <div class="inq-msg-log-body">${escapeHtml(m.text || '')}</div>
                    </div>`
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }
      </div>`;
  }

  function wireDirectMessengerHandlers(opts) {
    const phoneInput = document.getElementById('crmPhoneInput');
    const savePhoneBtn = document.getElementById('crmSavePhoneBtn');
    const catSelect = document.getElementById('crmCatalogCatFilter');
    const catalogListEl = document.getElementById('crmCatalogList');
    const countEl = document.getElementById('crmSelectedCatalogCount');
    const msgTextarea = document.getElementById('crmMessageText');
    const selectAllBtn = document.getElementById('crmCatalogSelectAllBtn');
    const clearBtn = document.getElementById('crmCatalogClearBtn');
    const sendBtn = document.getElementById('crmSendWaBtn');

    function syncCatalogSelectionIntoTextarea() {
      if (countEl) countEl.textContent = String(state.selectedCatalogSkus.size);
      if (!msgTextarea) return;
      const base = stripCatalogBlock(msgTextarea.value);
      const block = buildCatalogProductBlock(Array.from(state.selectedCatalogSkus));
      msgTextarea.value = `${base}${block}`.trim();
    }

    function renderCatalogCheckboxesOnly() {
      if (!catalogListEl) return;
      const products = getCatalogProducts();
      const filtered =
        state.catalogPickerCategory === 'all'
          ? products
          : products.filter((p) => p.category === state.catalogPickerCategory);
      catalogListEl.innerHTML = filtered.length
        ? filtered
            .map((p) => {
              const checked = state.selectedCatalogSkus.has(p.id) || state.selectedCatalogSkus.has(p.sku);
              return `
              <label class="inq-catalog-item">
                <input type="checkbox" class="crm-catalog-check" value="${escapeHtml(p.id)}" ${checked ? 'checked' : ''} />
                <div style="min-width:0; flex:1;">
                  <div class="inq-catalog-item-title">${escapeHtml(p.name)}</div>
                  <div class="inq-catalog-item-meta">${escapeHtml(p.sku)}${p.moq ? ` • MOQ: ${escapeHtml(p.moq)}` : ''}</div>
                </div>
              </label>`;
            })
            .join('')
        : `<div style="font-size:0.73rem; color:var(--studio-muted); padding:6px;">No products in this category.</div>`;

      catalogListEl.querySelectorAll('.crm-catalog-check').forEach((chk) => {
        chk.addEventListener('change', () => {
          const val = chk.value;
          if (chk.checked) {
            state.selectedCatalogSkus.add(val);
          } else {
            state.selectedCatalogSkus.delete(val);
          }
          syncCatalogSelectionIntoTextarea();
        });
      });
    }

    if (catalogListEl) {
      catalogListEl.querySelectorAll('.crm-catalog-check').forEach((chk) => {
        chk.addEventListener('change', () => {
          const val = chk.value;
          if (chk.checked) {
            state.selectedCatalogSkus.add(val);
          } else {
            state.selectedCatalogSkus.delete(val);
          }
          syncCatalogSelectionIntoTextarea();
        });
      });
    }

    if (catSelect) {
      catSelect.addEventListener('change', () => {
        state.catalogPickerCategory = catSelect.value;
        renderCatalogCheckboxesOnly();
      });
    }

    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', () => {
        const products = getCatalogProducts();
        const visible =
          state.catalogPickerCategory === 'all'
            ? products
            : products.filter((p) => p.category === state.catalogPickerCategory);
        visible.forEach((p) => state.selectedCatalogSkus.add(p.id));
        renderCatalogCheckboxesOnly();
        syncCatalogSelectionIntoTextarea();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        state.selectedCatalogSkus.clear();
        renderCatalogCheckboxesOnly();
        syncCatalogSelectionIntoTextarea();
      });
    }

    document.querySelectorAll('[data-crm-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = btn.getAttribute('data-crm-tpl');
        if (tpl === 'catalog' && state.selectedCatalogSkus.size === 0) {
          const products = getCatalogProducts();
          const visible =
            state.catalogPickerCategory === 'all'
              ? products
              : products.filter((p) => p.category === state.catalogPickerCategory);
          visible.slice(0, 8).forEach((p) => state.selectedCatalogSkus.add(p.id));
          renderCatalogCheckboxesOnly();
        }
        const msg = buildDirectTemplateMessage(tpl, opts);
        const block = state.selectedCatalogSkus.size ? buildCatalogProductBlock(Array.from(state.selectedCatalogSkus)) : '';
        if (msgTextarea) {
          msgTextarea.value = `${msg}${block}`;
        }
        if (countEl) countEl.textContent = String(state.selectedCatalogSkus.size);
      });
    });

    if (savePhoneBtn && phoneInput) {
      savePhoneBtn.addEventListener('click', async () => {
        const nextPhone = phoneInput.value.trim();
        await opts.onSavePhone(nextPhone);
      });
    }

    if (sendBtn && phoneInput && msgTextarea) {
      sendBtn.addEventListener('click', async () => {
        const phone = phoneInput.value.trim();
        const digits = sanitizePhoneDigits(phone);
        if (!digits || digits.length < 7) {
          showToast('Enter a valid customer WhatsApp phone number first');
          phoneInput.focus();
          return;
        }
        const text = msgTextarea.value.trim();
        if (!text) {
          showToast('Enter or choose a message / catalog to send');
          msgTextarea.focus();
          return;
        }
        const url = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
        window.open(url, '_blank', 'noopener,noreferrer');

        const selectedNamesOrSkus = getCatalogProducts()
          .filter((p) => state.selectedCatalogSkus.has(p.id) || state.selectedCatalogSkus.has(p.sku))
          .map((p) => p.sku || p.name);

        await opts.onLogSentMessage({
          toPhone: phone,
          text,
          catalogSkus: selectedNamesOrSkus
        });
      });
    }
  }

  function getFilteredInquiries() {
    const q = state.inquiryFilter.trim().toLowerCase();
    return state.inquiries.filter((inq) => {
      const st = inq.status || 'new';
      if (state.inquiryStatusFilter !== 'all' && st !== state.inquiryStatusFilter) return false;
      if (state.inquirySourceFilter !== 'all' && inq.source !== state.inquirySourceFilter) return false;
      if (state.inquiryLeadFilter === 'leads' && !inq.isLead) return false;
      if (state.inquiryLeadFilter === 'non-leads' && inq.isLead) return false;
      if (
        state.inquiryLeadFilter !== 'all' &&
        state.inquiryLeadFilter !== 'leads' &&
        state.inquiryLeadFilter !== 'non-leads' &&
        inq.leadStage !== state.inquiryLeadFilter
      ) {
        return false;
      }
      if (state.inquiryCatFilter !== 'all' && (inq.customerCategory || 'new-customer') !== state.inquiryCatFilter) {
        return false;
      }
      if (!matchesDateCategoryFilter(inq.createdAt, state.inquiryDateFilter, state.inquiryCustomDate)) {
        return false;
      }
      if (state.inquiryProductCatFilter !== 'all') {
        const wanted = state.inquiryProductCatFilter.toLowerCase();
        const catObj = getCatalogCategories().find((c) => c.id === state.inquiryProductCatFilter);
        const wantedName = catObj && catObj.name ? catObj.name.toLowerCase() : wanted;
        const inqCatText = String(inq.category || '').toLowerCase();
        const itemCats = (inq.items || []).map((it) => String(it.categoryName || '').toLowerCase());
        const hit =
          inqCatText === wanted ||
          inqCatText.includes(wantedName) ||
          itemCats.some((cn) => cn === wantedName || cn.includes(wantedName));
        if (!hit) return false;
      }
      if (!q) return true;
      const b = inq.buyer || {};
      const itemText = (inq.items || []).map((it) => `${it.name} ${it.sku} ${it.categoryName}`).join(' ');
      const haystack = `${inq.id} ${inq.subject || ''} ${inq.category || ''} ${formatCustomerCategoryLabel(inq.customerCategory)} ${b.name || ''} ${b.company || ''} ${b.phone || ''} ${b.email || ''} ${b.notes || ''} ${itemText} ${inq.messageText || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }

  function buildBuyerReplyWhatsappUrl(inq) {
    const b = inq.buyer || {};
    const buyerDigits = sanitizePhoneDigits(b.phone);
    if (!buyerDigits) return '';
    const msg = buildDirectTemplateMessage('followup', {
      contactName: b.name || b.company,
      company: b.company,
      inquiryId: inq.id,
      customerCategory: inq.customerCategory,
      yearsWithUs: inq.yearsWithUs,
      items: inq.items
    });
    return `https://wa.me/${buyerDigits}?text=${encodeURIComponent(msg)}`;
  }

  function getOriginalWhatsappUrl(inq) {
    if (inq.whatsappUrl) return inq.whatsappUrl;
    const compWa = sanitizePhoneDigits(
      (state.draftContent && state.draftContent.company && state.draftContent.company.whatsappNumber) || '919820011220'
    );
    return `https://wa.me/${compWa}?text=${encodeURIComponent(inq.messageText || inq.subject || 'B2B Inquiry')}`;
  }

  function formatInquiryPlainText(inq) {
    const b = inq.buyer || {};
    const items = (inq.items || [])
      .map((it, i) => `  ${i + 1}. ${it.name} [${it.sku}] (${it.categoryName || '-'}) x ${it.qty}`)
      .join('\n');
    const leadLabel = formatLeadStageLabel(inq.leadStage, inq.isLead) || 'No';
    return [
      `Inquiry ID: ${inq.id}`,
      `Date: ${formatInquiryDate(inq.createdAt)}`,
      `Source: ${formatInquirySource(inq.source)}`,
      `Status: ${formatInquiryStatusLabel(inq.status)}`,
      `Lead: ${leadLabel}`,
      `Customer Category: ${formatCustomerCategoryLabel(inq.customerCategory)} (${formatYearsWithUsTag(inq.yearsWithUs)})`,
      `Subject: ${inq.subject || '-'}`,
      `Buyer Name: ${b.name || '-'}`,
      `Company: ${b.company || '-'}`,
      `Phone: ${b.phone || '-'}`,
      `Email: ${b.email || '-'}`,
      `Notes: ${b.notes || '-'}`,
      items ? `Bundled SKUs:\n${items}` : `Category: ${inq.category || '-'}`,
      `WhatsApp Message:\n${inq.messageText || '-'}`,
      inq.adminNotes ? `Admin Notes: ${inq.adminNotes}` : ''
    ]
      .filter(Boolean)
      .join('\n');
  }

  function exportInquiriesCsv(rows) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'Inquiry ID',
      'Date',
      'Relative Date',
      'Status',
      'Lead Status',
      'Customer Category',
      'Connected Since',
      'Connected Duration',
      'Years With Us',
      'Source',
      'Subject',
      'Buyer Name',
      'Company',
      'Phone',
      'Email',
      'Delivery / Buyer Notes',
      'Total SKUs',
      'Total Units',
      'Items Summary',
      'WhatsApp Message',
      'Admin Notes',
      'Messages Sent Count'
    ];
    const lines = [headers.map(esc).join(',')];
    rows.forEach((inq) => {
      const b = inq.buyer || {};
      const connSince = getEffectiveConnectedSince(inq);
      const tenure = calculateTenureBreakdown(connSince);
      const itemsSummary = (inq.items || []).map((it) => `${it.sku}: ${it.name} (x${it.qty})`).join(' | ');
      lines.push(
        [
          inq.id,
          formatInquiryDate(inq.createdAt),
          getRelativeDateCategoryLabel(inq.createdAt),
          formatInquiryStatusLabel(inq.status),
          formatLeadStageLabel(inq.leadStage, inq.isLead) || 'Not Lead',
          formatCustomerCategoryLabel(inq.customerCategory),
          connSince,
          tenure.formatted,
          tenure.years,
          formatInquirySource(inq.source),
          inq.subject || '',
          b.name || '',
          b.company || '',
          b.phone || '',
          b.email || '',
          b.notes || '',
          inq.totalSkus || 0,
          inq.totalUnits || 0,
          itemsSummary,
          inq.messageText || '',
          inq.adminNotes || '',
          Array.isArray(inq.messageHistory) ? inq.messageHistory.length : 0
        ]
          .map(esc)
          .join(',')
      );
    });
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `whatsapp-inquiries-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Exported WhatsApp inquiries CSV');
  }

  async function saveInquiryUpdate(inq, patchPayload, toastMsg) {
    Object.assign(inq, normalizeCustomerFields({ ...inq, ...patchPayload }));
    if (patchPayload.buyerPhone !== undefined) {
      inq.buyer = { ...(inq.buyer || {}), phone: patchPayload.buyerPhone };
    }
    writeLocalInquiries(state.inquiries);
    updateInquiryBadge();

    // Cross-sync matching buyer profile if present
    const matchedBuyer = findMatchedBuyerForInquiry(inq);
    if (matchedBuyer) {
      if (patchPayload.isLead !== undefined) matchedBuyer.isLead = Boolean(patchPayload.isLead);
      if (patchPayload.leadStage !== undefined) matchedBuyer.leadStage = patchPayload.leadStage;
      if (patchPayload.customerCategory !== undefined) matchedBuyer.customerCategory = patchPayload.customerCategory;
      if (patchPayload.yearsWithUs !== undefined) matchedBuyer.yearsWithUs = patchPayload.yearsWithUs;
      if (patchPayload.connectedSince !== undefined) matchedBuyer.connectedSince = patchPayload.connectedSince;
      if (patchPayload.buyerPhone !== undefined && patchPayload.buyerPhone) matchedBuyer.phone = patchPayload.buyerPhone;
      writeLocalBuyers(state.buyers);
    }

    try {
      const resp = await apiJson('/api/inquiries', {
        method: 'PATCH',
        body: JSON.stringify({ id: inq.id, ...patchPayload })
      });
      if (resp && resp.inquiry) {
        const idx = state.inquiries.findIndex((i) => i.id === inq.id);
        if (idx >= 0) state.inquiries[idx] = normalizeCustomerFields(resp.inquiry);
        writeLocalInquiries(state.inquiries);
      }
      if (
        matchedBuyer &&
        (patchPayload.isLead !== undefined ||
          patchPayload.customerCategory !== undefined ||
          patchPayload.yearsWithUs !== undefined ||
          patchPayload.connectedSince !== undefined ||
          patchPayload.appendMessage)
      ) {
        const buyerPatch = { id: matchedBuyer.id };
        if (patchPayload.isLead !== undefined) buyerPatch.isLead = patchPayload.isLead;
        if (patchPayload.leadStage !== undefined) buyerPatch.leadStage = patchPayload.leadStage;
        if (patchPayload.customerCategory !== undefined) buyerPatch.customerCategory = patchPayload.customerCategory;
        if (patchPayload.yearsWithUs !== undefined) buyerPatch.yearsWithUs = patchPayload.yearsWithUs;
        if (patchPayload.connectedSince !== undefined) buyerPatch.connectedSince = patchPayload.connectedSince;
        if (patchPayload.appendMessage) buyerPatch.appendMessage = patchPayload.appendMessage;
        apiJson('/api/buyers', { method: 'PATCH', body: JSON.stringify(buyerPatch) }).catch(() => {});
      }
      if (toastMsg) showToast(toastMsg);
    } catch (err) {
      showToast(`Saved locally (${err.message})`);
    }
  }

  function renderInquiriesStage() {
    if (!els.inquiriesStage) return;
    const filtered = getFilteredInquiries();
    const totalCount = state.inquiries.length;
    const todayCount = state.inquiries.filter((i) => matchesDateCategoryFilter(i.createdAt, 'today', '')).length;
    const yesterdayCount = state.inquiries.filter((i) => matchesDateCategoryFilter(i.createdAt, 'yesterday', '')).length;
    const leadCount = state.inquiries.filter((i) => i.isLead).length;
    const retainedCount = state.inquiries.filter((i) => i.customerCategory && i.customerCategory !== 'new-customer').length;
    const catalogCategories = getCatalogCategories();

    els.inquiriesStage.innerHTML = `
      <div class="inq-stage-head">
        <div>
          <h2>WhatsApp Inquiries, Categories &amp; Direct Messaging</h2>
          <div class="inq-stage-sub">
            Filter by Today, Yesterday, Date, Product Category, Customer Tenure (Years/Months/Days), and Leads — and message or send catalogs directly.
          </div>
        </div>
        <div class="inq-head-actions">
          <button type="button" id="refreshInqBtn" class="btn-mini">Refresh</button>
          <button type="button" id="exportInqCsvBtn" class="btn-mini btn-mini-primary" ${filtered.length === 0 ? 'disabled' : ''}>Export CSV</button>
        </div>
      </div>

      <div class="inq-stats-grid cols-5">
        <div class="inq-stat-card"><span>Total Inquiries</span><strong>${totalCount}</strong></div>
        <div class="inq-stat-card"><span>Today</span><strong style="color:#4ade80;">${todayCount}</strong></div>
        <div class="inq-stat-card"><span>Yesterday</span><strong style="color:#7dd3fc;">${yesterdayCount}</strong></div>
        <div class="inq-stat-card"><span>Marked Leads ★</span><strong style="color:#fcd34d;">${leadCount}</strong></div>
        <div class="inq-stat-card"><span>Months / 1+ Yr</span><strong style="color:#fb923c;">${retainedCount}</strong></div>
      </div>

      ${renderDateCategoryStrip('inq', state.inquiries, (i) => i.createdAt, state.inquiryDateFilter, state.inquiryCustomDate)}

      <div class="inq-toolbar cols-6">
        <input type="search" id="inqSearchInput" placeholder="Search ID, buyer, phone, SKU..." value="${escapeHtml(state.inquiryFilter)}" />
        <select id="inqStatusSelect" aria-label="Filter by inquiry status">
          <option value="all" ${state.inquiryStatusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
          <option value="new" ${state.inquiryStatusFilter === 'new' ? 'selected' : ''}>New</option>
          <option value="in-progress" ${state.inquiryStatusFilter === 'in-progress' ? 'selected' : ''}>In Progress</option>
          <option value="quoted" ${state.inquiryStatusFilter === 'quoted' ? 'selected' : ''}>Quoted</option>
          <option value="closed" ${state.inquiryStatusFilter === 'closed' ? 'selected' : ''}>Closed</option>
        </select>
        <select id="inqProductCatSelect" aria-label="Filter by product equipment category">
          <option value="all" ${state.inquiryProductCatFilter === 'all' ? 'selected' : ''}>All Equipment Categories</option>
          ${catalogCategories
            .map(
              (c) => `<option value="${escapeHtml(c.id)}" ${state.inquiryProductCatFilter === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
            )
            .join('')}
        </select>
        <select id="inqLeadSelect" aria-label="Filter by lead status">
          <option value="all" ${state.inquiryLeadFilter === 'all' ? 'selected' : ''}>All Leads</option>
          <option value="leads" ${state.inquiryLeadFilter === 'leads' ? 'selected' : ''}>All Leads ★</option>
          <option value="hot" ${state.inquiryLeadFilter === 'hot' ? 'selected' : ''}>Hot Lead</option>
          <option value="warm" ${state.inquiryLeadFilter === 'warm' ? 'selected' : ''}>Warm Lead</option>
          <option value="qualified" ${state.inquiryLeadFilter === 'qualified' ? 'selected' : ''}>Qualified</option>
          <option value="converted" ${state.inquiryLeadFilter === 'converted' ? 'selected' : ''}>Converted</option>
          <option value="non-leads" ${state.inquiryLeadFilter === 'non-leads' ? 'selected' : ''}>Non-Leads</option>
        </select>
        <select id="inqCatSelect" aria-label="Filter by customer tenure category">
          <option value="all" ${state.inquiryCatFilter === 'all' ? 'selected' : ''}>Customer Categories</option>
          ${CUSTOMER_CATEGORIES.map(
            (c) => `<option value="${escapeHtml(c.slug)}" ${state.inquiryCatFilter === c.slug ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
          ).join('')}
        </select>
        <select id="inqSourceSelect" aria-label="Filter by inquiry source">
          <option value="all" ${state.inquirySourceFilter === 'all' ? 'selected' : ''}>All Sources</option>
          <option value="quote-drawer" ${state.inquirySourceFilter === 'quote-drawer' ? 'selected' : ''}>Quote Bundle</option>
          <option value="product-card" ${state.inquirySourceFilter === 'product-card' ? 'selected' : ''}>Product Card</option>
          <option value="spec-modal" ${state.inquirySourceFilter === 'spec-modal' ? 'selected' : ''}>Spec Modal</option>
          <option value="contact-form" ${state.inquirySourceFilter === 'contact-form' ? 'selected' : ''}>Contact Form</option>
        </select>
      </div>

      <div class="inq-list-scroll" id="inqListScroll">
        ${
          filtered.length === 0
            ? `<div class="inq-empty-box">
                <strong style="display:block; color:var(--studio-text); margin-bottom:6px;">No matching WhatsApp inquiries</strong>
                <span style="font-size:0.82rem;">Try clearing date/category filters or submit an inquiry from the storefront.</span>
              </div>`
            : filtered
                .map((inq) => {
                  const b = inq.buyer || {};
                  const st = inq.status || 'new';
                  const cat = inq.customerCategory || 'new-customer';
                  const leadText = formatLeadStageLabel(inq.leadStage, inq.isLead);
                  const isSelected = state.selectedInquiryId === inq.id;
                  const phoneDigits = sanitizePhoneDigits(b.phone);
                  const buyerSummary = [b.name, b.company, b.phone].filter(Boolean).join(' • ') || 'Anonymous visitor';
                  const waHref = buildBuyerReplyWhatsappUrl(inq) || getOriginalWhatsappUrl(inq);
                  const sentCount = Array.isArray(inq.messageHistory) ? inq.messageHistory.length : 0;
                  const relDate = getRelativeDateCategoryLabel(inq.createdAt);
                  const tenure = calculateTenureBreakdown(getEffectiveConnectedSince(inq), inq.createdAt);
                  return `
                  <article class="inq-row-card ${isSelected ? 'is-selected' : ''}" data-select-inq="${escapeHtml(inq.id)}">
                    <div style="min-width:0; flex:1;">
                      <div class="inq-row-top">
                        <span class="inq-id-mono">${escapeHtml(inq.id)}</span>
                        <span class="inq-date-badge">${escapeHtml(relDate)}</span>
                        <span class="inq-source-chip">${escapeHtml(formatInquirySource(inq.source))}</span>
                        <span class="inq-status-pill st-${escapeHtml(st)}">${escapeHtml(formatInquiryStatusLabel(st))}</span>
                        <span class="inq-cat-badge cat-${escapeHtml(cat)}">${escapeHtml(formatCustomerCategoryLabel(cat))}</span>
                        ${
                          leadText
                            ? `<span class="inq-lead-badge stage-${escapeHtml(inq.leadStage || 'standard')}">&#9733; ${escapeHtml(leadText)}</span>`
                            : ''
                        }
                      </div>
                      <div class="inq-row-subject">${escapeHtml(inq.subject || 'WhatsApp Inquiry')}</div>
                      <div class="inq-row-meta">
                        <span>${escapeHtml(buyerSummary)}</span>
                        <span class="inq-tenure-chip">Connected: ${escapeHtml(tenure.formatted)}</span>
                        ${inq.totalSkus ? `<span>${inq.totalSkus} SKU(s) &bull; ${inq.totalUnits} Unit(s)</span>` : ''}
                        ${sentCount ? `<span style="color:#86efac;">&#10003; ${sentCount} sent</span>` : ''}
                      </div>
                    </div>
                    <div class="inq-row-right">
                      <span class="inq-row-time">${escapeHtml(formatInquiryDate(inq.createdAt))}</span>
                      <div class="inq-row-actions">
                        <button type="button" class="inq-quick-btn ${inq.isLead ? 'is-active' : ''}" data-quick-lead-inq="${escapeHtml(inq.id)}" data-inq-stop title="Toggle Lead Status">
                          ${inq.isLead ? '&#9733; Lead' : '&#9734; Lead'}
                        </button>
                        ${
                          phoneDigits
                            ? `<a href="tel:+${escapeHtml(phoneDigits)}" class="inq-quick-btn is-call" data-inq-stop>&#128222; Call</a>`
                            : ''
                        }
                        <a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer" class="inq-quick-btn is-wa" data-inq-stop>
                          WhatsApp &rarr;
                        </a>
                      </div>
                    </div>
                  </article>`;
                })
                .join('')
        }
      </div>`;

    document.getElementById('refreshInqBtn').addEventListener('click', async () => {
      await Promise.all([loadInquiriesFromServer(), loadBuyersFromServer()]);
      renderInquiriesStage();
      renderInquiryDetailPanel();
      showToast('Inquiries & customer data refreshed');
    });

    const csvBtn = document.getElementById('exportInqCsvBtn');
    if (csvBtn) {
      csvBtn.addEventListener('click', () => exportInquiriesCsv(filtered));
    }

    wireDateCategoryStrip('inq', (nextFilter, nextCustom) => {
      state.inquiryDateFilter = nextFilter;
      state.inquiryCustomDate = nextCustom;
      renderInquiriesStage();
    });

    document.getElementById('inqSearchInput').addEventListener('input', (e) => {
      state.inquiryFilter = e.target.value;
      renderInquiriesStage();
    });

    document.getElementById('inqStatusSelect').addEventListener('change', (e) => {
      state.inquiryStatusFilter = e.target.value;
      renderInquiriesStage();
    });

    document.getElementById('inqProductCatSelect').addEventListener('change', (e) => {
      state.inquiryProductCatFilter = e.target.value;
      renderInquiriesStage();
    });

    document.getElementById('inqLeadSelect').addEventListener('change', (e) => {
      state.inquiryLeadFilter = e.target.value;
      renderInquiriesStage();
    });

    document.getElementById('inqCatSelect').addEventListener('change', (e) => {
      state.inquiryCatFilter = e.target.value;
      renderInquiriesStage();
    });

    document.getElementById('inqSourceSelect').addEventListener('change', (e) => {
      state.inquirySourceFilter = e.target.value;
      renderInquiriesStage();
    });

    els.inquiriesStage.querySelectorAll('[data-inq-stop]').forEach((el) => {
      el.addEventListener('click', (e) => e.stopPropagation());
    });

    els.inquiriesStage.querySelectorAll('[data-quick-lead-inq]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-quick-lead-inq');
        const target = state.inquiries.find((item) => item.id === id);
        if (!target) return;
        const nextIsLead = !target.isLead;
        const nextStage = nextIsLead ? (target.leadStage && target.leadStage !== 'none' ? target.leadStage : 'standard') : 'none';
        await saveInquiryUpdate(
          target,
          { isLead: nextIsLead, leadStage: nextStage },
          nextIsLead ? 'Marked as Lead ★' : 'Lead mark removed'
        );
        renderInquiriesStage();
        if (state.selectedInquiryId === id) renderInquiryDetailPanel();
      });
    });

    els.inquiriesStage.querySelectorAll('[data-select-inq]').forEach((card) => {
      card.addEventListener('click', () => {
        const nextId = card.getAttribute('data-select-inq');
        if (state.selectedInquiryId !== nextId) {
          state.selectedCatalogSkus.clear();
        }
        state.selectedInquiryId = nextId;
        renderInquiriesStage();
        renderInquiryDetailPanel();
      });
    });
  }

  function renderInquiryDetailPanel() {
    const inq = state.inquiries.find((i) => i.id === state.selectedInquiryId);
    if (!inq) {
      els.propertiesPanel.innerHTML = `
        <div class="panel-header">
          <div class="panel-eyebrow">WhatsApp Inquiries</div>
          <h2>Inquiry Details</h2>
        </div>
        <div class="panel-card">
          <p style="font-size:0.84rem; color:var(--studio-muted); line-height:1.55;">
            Select any WhatsApp inquiry on the left to connect with the buyer phone number, send catalogs directly, mark as Lead, and classify customer tenure.
          </p>
        </div>`;
      return;
    }

    const b = inq.buyer || {};
    const st = inq.status || 'new';
    const cat = inq.customerCategory || 'new-customer';
    const effConnectedSince = getEffectiveConnectedSince(inq);
    const computedTenure = calculateTenureBreakdown(effConnectedSince, inq.createdAt);
    const leadStage = inq.leadStage || (inq.isLead ? 'standard' : 'none');
    const origUrl = getOriginalWhatsappUrl(inq);
    const items = inq.items || [];
    const matchedBuyer = findMatchedBuyerForInquiry(inq);

    const messengerOpts = {
      phone: b.phone || '',
      contactName: b.name || b.company || '',
      company: b.company || '',
      inquiryId: inq.id,
      customerCategory: cat,
      yearsWithUs: computedTenure.years,
      items,
      messageHistory: inq.messageHistory || [],
      onSavePhone: async (nextPhone) => {
        await saveInquiryUpdate(inq, { buyerPhone: nextPhone }, 'Connected phone updated');
        renderInquiriesStage();
        renderInquiryDetailPanel();
      },
      onLogSentMessage: async (msgEntry) => {
        await saveInquiryUpdate(inq, { appendMessage: msgEntry }, 'Message logged & WhatsApp opened');
        renderInquiriesStage();
        renderInquiryDetailPanel();
      }
    };

    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">${escapeHtml(formatInquirySource(inq.source))}</div>
        <h2>${escapeHtml(inq.id)}</h2>
      </div>

      ${renderDirectMessengerCard(messengerOpts)}

      <div class="panel-card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
          <label style="margin:0; font-size:0.74rem; font-weight:800; text-transform:uppercase; letter-spacing:0.06em; color:#fdba74;">
            Lead, Tenure &amp; Customer Category
          </label>
          <button type="button" id="toggleInqLeadBtn" class="inq-quick-btn ${inq.isLead ? 'is-active' : ''}">
            ${inq.isLead ? '&#9733; Marked Lead' : '&#9734; Mark as Lead'}
          </button>
        </div>
        ${renderTenureCalculatorHtml('inq', effConnectedSince)}
        <div class="grid-2">
          <div class="field-group">
            <label for="inqDetailCategory">Customer Category</label>
            <select id="inqDetailCategory">
              ${CUSTOMER_CATEGORIES.map(
                (c) => `<option value="${escapeHtml(c.slug)}" ${cat === c.slug ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="field-group">
            <label for="inqYearsWithUs">Years With Us</label>
            <input type="number" id="inqYearsWithUs" min="0" max="80" value="${escapeHtml(computedTenure.years)}" />
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="inqLeadStage">Lead Stage</label>
            <select id="inqLeadStage">
              ${LEAD_STAGES.map(
                (l) => `<option value="${escapeHtml(l.slug)}" ${leadStage === l.slug ? 'selected' : ''}>${escapeHtml(l.label)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="field-group">
            <label for="inqDetailStatus">Inquiry Status</label>
            <select id="inqDetailStatus">
              <option value="new" ${st === 'new' ? 'selected' : ''}>New</option>
              <option value="in-progress" ${st === 'in-progress' ? 'selected' : ''}>In Progress</option>
              <option value="quoted" ${st === 'quoted' ? 'selected' : ''}>Quoted</option>
              <option value="closed" ${st === 'closed' ? 'selected' : ''}>Closed</option>
            </select>
          </div>
        </div>
        <div class="field-group">
          <label for="inqAdminNotes">Internal Admin Notes</label>
          <textarea id="inqAdminNotes" placeholder="Quote reference, quoted price, dispatch status...">${escapeHtml(inq.adminNotes || '')}</textarea>
        </div>
        <div style="display:grid; gap:7px;">
          <button type="button" id="saveInqMetaBtn" class="btn-mini btn-mini-primary" style="width:100%; padding:9px;">
            Save CRM, Status &amp; Category
          </button>
          <button type="button" id="syncInqToBuyerBtn" class="btn-mini" style="width:100%;">
            ${matchedBuyer ? 'View / Sync Customer in Logins Tab &rarr;' : '+ Save Buyer to Customer Logins Directory'}
          </button>
        </div>
      </div>

      <div class="panel-card">
        <div class="field-group"><label>Buyer &amp; Inquiry Summary</label></div>
        <div class="inq-detail-kv">
          <div><span>Timestamp</span><strong>${escapeHtml(formatInquiryDate(inq.createdAt))}</strong></div>
          <div><span>Buyer Name</span><strong>${escapeHtml(b.name || 'Not provided')}</strong></div>
          <div><span>Company / Plant</span><strong>${escapeHtml(b.company || 'Not provided')}</strong></div>
          <div><span>Phone / WhatsApp</span><strong>${escapeHtml(b.phone || 'Not provided')}</strong></div>
          <div><span>Email</span><strong>${escapeHtml(b.email || 'Not provided')}</strong></div>
          <div><span>Category / Subject</span><strong>${escapeHtml(inq.category || inq.subject || '-')}</strong></div>
          <div><span>Notes / City</span><strong>${escapeHtml(b.notes || 'None')}</strong></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:10px;">
          <button type="button" id="copyInqDetailsBtn" class="btn-mini">Copy Full Details</button>
          <a href="${escapeHtml(origUrl)}" target="_blank" rel="noopener noreferrer" class="btn-mini" style="text-align:center; text-decoration:none;">
            Original WA Link
          </a>
        </div>
        <button type="button" id="deleteInqBtn" class="btn-mini btn-mini-danger" style="width:100%; margin-top:8px;">Delete Inquiry</button>
      </div>

      <div class="panel-card">
        <div class="field-group">
          <label>Requested SKUs (${items.length} &bull; ${inq.totalUnits || 0} Units)</label>
        </div>
        ${
          items.length
            ? `<div class="inq-sku-list">
                ${items
                  .map(
                    (it) => `
                  <div class="inq-sku-item">
                    <div class="inq-sku-item-top">
                      <span>${escapeHtml(it.name)}</span>
                      <span style="color:#4ade80; flex-shrink:0;">Qty: ${escapeHtml(it.qty)}</span>
                    </div>
                    <div class="inq-sku-item-sub">${escapeHtml(it.sku)} &bull; ${escapeHtml(it.categoryName || '')}</div>
                  </div>`
                  )
                  .join('')}
              </div>`
            : `<p style="font-size:0.78rem; color:var(--studio-muted);">No specific SKUs attached (general / contact form inquiry).</p>`
        }
      </div>

      <div class="panel-card">
        <div class="field-group"><label>Original Incoming Inquiry Message</label></div>
        <pre class="inq-message-pre">${escapeHtml(inq.messageText || '(No message text captured)')}</pre>
      </div>`;

    wireDirectMessengerHandlers(messengerOpts);

    const catSelect = document.getElementById('inqDetailCategory');
    const yrsInput = document.getElementById('inqYearsWithUs');
    const stageSelect = document.getElementById('inqLeadStage');

    wireTenureCalculator({ prefix: 'inq', catSelect, yrsInput });

    document.getElementById('toggleInqLeadBtn').addEventListener('click', async () => {
      const nextIsLead = !inq.isLead;
      const nextStage = nextIsLead ? (inq.leadStage && inq.leadStage !== 'none' ? inq.leadStage : 'standard') : 'none';
      await saveInquiryUpdate(
        inq,
        { isLead: nextIsLead, leadStage: nextStage },
        nextIsLead ? 'Marked as Lead ★' : 'Lead mark removed'
      );
      renderInquiriesStage();
      renderInquiryDetailPanel();
    });

    document.getElementById('copyInqDetailsBtn').addEventListener('click', () => {
      const txt = formatInquiryPlainText(inq);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => showToast('Copied full inquiry details')).catch(() => {});
      }
    });

    document.getElementById('saveInqMetaBtn').addEventListener('click', async () => {
      const nextStatus = document.getElementById('inqDetailStatus').value;
      const nextNotes = document.getElementById('inqAdminNotes').value.trim();
      const nextCategory = catSelect.value;
      const connSinceEl = document.getElementById('inqConnectedSince');
      const nextConnSince = connSinceEl ? connSinceEl.value : effConnectedSince;
      const recalc = calculateTenureBreakdown(nextConnSince);
      const nextYears = Math.max(0, Math.min(80, parseInt(yrsInput.value, 10) || recalc.years));
      const nextStage = stageSelect.value;
      const nextIsLead = nextStage !== 'none';

      await saveInquiryUpdate(
        inq,
        {
          status: nextStatus,
          adminNotes: nextNotes,
          customerCategory: nextCategory,
          yearsWithUs: String(nextYears),
          connectedSince: recalc.dateOnly,
          leadStage: nextStage,
          isLead: nextIsLead
        },
        'Inquiry CRM, tenure & category saved'
      );
      renderInquiriesStage();
      renderInquiryDetailPanel();
    });

    document.getElementById('syncInqToBuyerBtn').addEventListener('click', async () => {
      if (matchedBuyer) {
        state.selectedBuyerId = matchedBuyer.id;
        state.selectedCatalogSkus.clear();
        setActiveTab('logins');
        return;
      }
      const nextCategory = catSelect.value;
      const connSinceEl = document.getElementById('inqConnectedSince');
      const nextConnSince = connSinceEl ? connSinceEl.value : effConnectedSince;
      const nextYears = Math.max(0, Math.min(80, parseInt(yrsInput.value, 10) || 0));
      const nextStage = stageSelect.value;
      const payload = {
        name: b.name || b.company || 'Customer',
        company: b.company || '',
        phone: (document.getElementById('crmPhoneInput') && document.getElementById('crmPhoneInput').value.trim()) || b.phone || '',
        email: b.email || '',
        customerCategory: nextCategory,
        yearsWithUs: String(nextYears),
        connectedSince: nextConnSince,
        leadStage: nextStage,
        isLead: nextStage !== 'none',
        notes: document.getElementById('inqAdminNotes').value.trim() || b.notes || '',
        source: 'inquiry'
      };
      if (!payload.phone && !payload.email) {
        showToast('Add a phone number or email before saving to Customer Directory');
        return;
      }
      try {
        const res = await apiJson('/api/buyers', { method: 'POST', body: JSON.stringify(payload) });
        if (res && res.buyer) {
          await saveInquiryUpdate(inq, { customerId: res.buyer.id }, '');
          await loadBuyersFromServer();
          state.selectedBuyerId = res.buyer.id;
          showToast('Saved buyer to Customer Logins Directory');
          renderInquiryDetailPanel();
        }
      } catch (err) {
        showToast(`Could not save buyer: ${err.message}`);
      }
    });

    document.getElementById('deleteInqBtn').addEventListener('click', async () => {
      const deletedId = inq.id;
      state.inquiries = state.inquiries.filter((item) => item.id !== deletedId);
      state.selectedInquiryId = state.inquiries.length ? state.inquiries[0].id : null;
      writeLocalInquiries(state.inquiries);
      updateInquiryBadge();
      renderInquiriesStage();
      renderInquiryDetailPanel();
      try {
        await apiJson(`/api/inquiries?id=${encodeURIComponent(deletedId)}`, { method: 'DELETE' });
        showToast('Inquiry deleted');
      } catch (err) {
        showToast(`Removed locally (${err.message})`);
      }
    });
  }

  /* --------------------------------------------------------------------------
     5B. Login Information, Website Buyers & Customer Retention Categories
     -------------------------------------------------------------------------- */
  function getFilteredBuyers() {
    const q = state.buyerFilter.trim().toLowerCase();
    return state.buyers.filter((buyer) => {
      if (state.buyerCatFilter !== 'all' && (buyer.customerCategory || 'new-customer') !== state.buyerCatFilter) {
        return false;
      }
      if (state.buyerLeadFilter === 'leads' && !buyer.isLead) return false;
      if (state.buyerLeadFilter === 'non-leads' && buyer.isLead) return false;
      if (
        state.buyerLeadFilter !== 'all' &&
        state.buyerLeadFilter !== 'leads' &&
        state.buyerLeadFilter !== 'non-leads' &&
        buyer.leadStage !== state.buyerLeadFilter
      ) {
        return false;
      }
      if (!matchesDateCategoryFilter(buyer.lastLoginAt || buyer.firstLoginAt, state.buyerDateFilter, state.buyerCustomDate)) {
        return false;
      }
      if (!q) return true;
      const haystack = `${buyer.id} ${buyer.name || ''} ${buyer.company || ''} ${buyer.phone || ''} ${buyer.email || ''} ${formatCustomerCategoryLabel(buyer.customerCategory)} ${buyer.notes || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }

  function exportBuyersCsv(rows) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'Customer ID',
      'Name',
      'Company',
      'Phone',
      'Email',
      'Customer Category',
      'Connected Since',
      'Connected Duration',
      'Years With Us',
      'Lead Status',
      'Login Count',
      'Last Login',
      'Relative Date',
      'Source',
      'Notes'
    ];
    const lines = [headers.map(esc).join(',')];
    rows.forEach((b) => {
      const connSince = getEffectiveConnectedSince(b);
      const tenure = calculateTenureBreakdown(connSince);
      lines.push(
        [
          b.id,
          b.name || '',
          b.company || '',
          b.phone || '',
          b.email || '',
          formatCustomerCategoryLabel(b.customerCategory),
          connSince,
          tenure.formatted,
          tenure.years,
          formatLeadStageLabel(b.leadStage, b.isLead) || 'Not Lead',
          b.loginCount || 1,
          formatInquiryDate(b.lastLoginAt || b.firstLoginAt),
          getRelativeDateCategoryLabel(b.lastLoginAt || b.firstLoginAt),
          formatBuyerSource(b.source),
          b.notes || ''
        ]
          .map(esc)
          .join(',')
      );
    });
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `b2b-logins-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Exported B2B logins & customers CSV');
  }

  async function saveBuyerUpdate(buyer, patchPayload, toastMsg) {
    Object.assign(buyer, normalizeCustomerFields({ ...buyer, ...patchPayload }));
    writeLocalBuyers(state.buyers);
    updateLoginBadge();

    // Cross-sync linked inquiries
    const linkedInqs = getLinkedInquiriesForBuyer(buyer);
    linkedInqs.forEach((inq) => {
      if (patchPayload.isLead !== undefined) inq.isLead = buyer.isLead;
      if (patchPayload.leadStage !== undefined) inq.leadStage = buyer.leadStage;
      if (patchPayload.customerCategory !== undefined) inq.customerCategory = buyer.customerCategory;
      if (patchPayload.yearsWithUs !== undefined) inq.yearsWithUs = buyer.yearsWithUs;
      if (patchPayload.connectedSince !== undefined) inq.connectedSince = buyer.connectedSince;
      if (patchPayload.phone) inq.buyer = { ...(inq.buyer || {}), phone: patchPayload.phone };
    });
    if (linkedInqs.length) writeLocalInquiries(state.inquiries);

    try {
      const resp = await apiJson('/api/buyers', {
        method: 'PATCH',
        body: JSON.stringify({ id: buyer.id, ...patchPayload })
      });
      if (resp && resp.buyer) {
        const idx = state.buyers.findIndex((c) => c.id === buyer.id);
        if (idx >= 0) state.buyers[idx] = normalizeCustomerFields(resp.buyer);
        writeLocalBuyers(state.buyers);
      }
      if (
        linkedInqs.length &&
        (patchPayload.isLead !== undefined ||
          patchPayload.customerCategory !== undefined ||
          patchPayload.yearsWithUs !== undefined ||
          patchPayload.connectedSince !== undefined)
      ) {
        linkedInqs.forEach((inq) => {
          apiJson('/api/inquiries', {
            method: 'PATCH',
            body: JSON.stringify({
              id: inq.id,
              isLead: buyer.isLead,
              leadStage: buyer.leadStage,
              customerCategory: buyer.customerCategory,
              yearsWithUs: buyer.yearsWithUs,
              connectedSince: buyer.connectedSince
            })
          }).catch(() => {});
        });
      }
      if (toastMsg) showToast(toastMsg);
    } catch (err) {
      showToast(`Saved locally (${err.message})`);
    }
  }

  function renderLoginsStage() {
    if (!els.loginsStage) return;
    const filtered = getFilteredBuyers();
    const totalBuyers = state.buyers.length;
    const totalSessions = state.buyers.reduce((acc, b) => acc + (Number(b.loginCount) || 1), 0);
    const totalLeads = state.buyers.filter((b) => b.isLead).length;
    const newCustomers = state.buyers.filter((b) => (b.customerCategory || 'new-customer') === 'new-customer').length;
    const retainedPartners = state.buyers.filter((b) => b.customerCategory && b.customerCategory !== 'new-customer').length;
    const adminUser = (state.adminSession && state.adminSession.username) || state.username || 'admin';
    const authMode = (state.adminSession && state.adminSession.authMode) || 'session-cookie';

    els.loginsStage.innerHTML = `
      <div class="inq-stage-head">
        <div>
          <h2>Login Information &amp; B2B Customer Directory</h2>
          <div class="inq-stage-sub">
            Monitor active admin session security, website B2B buyer sign-ins, phone contacts, direct WhatsApp catalogs, Leads, and Years With Us.
          </div>
        </div>
        <div class="inq-head-actions">
          <button type="button" id="toggleAddBuyerBtn" class="btn-mini btn-mini-primary">${state.showAddBuyerForm ? 'Close Form' : '+ Add Customer'}</button>
          <button type="button" id="refreshBuyersBtn" class="btn-mini">Refresh</button>
          <button type="button" id="exportBuyersCsvBtn" class="btn-mini" ${filtered.length === 0 ? 'disabled' : ''}>Export CSV</button>
        </div>
      </div>

      <div class="admin-session-banner">
        <div class="admin-session-meta">
          <h3>Active Admin Session: <span style="color:#fb923c;">${escapeHtml(adminUser)}</span></h3>
          <p>Auth: ${escapeHtml(authMode)} &bull; Customer DB: ${escapeHtml(state.buyersSource || 'ready')} &bull; Inquiry DB: ${escapeHtml(state.inquiriesSource || 'ready')}</p>
        </div>
        <div class="admin-session-pills">
          <button type="button" id="openSecuritySettingsBtn" class="btn-mini">Change Admin Credentials</button>
        </div>
      </div>

      ${
        state.showAddBuyerForm
          ? `<div class="inq-inline-add-card">
              <div style="font-size:0.84rem; font-weight:800; color:var(--studio-text); margin-bottom:10px;">
                Add Existing / New Customer Login Profile
              </div>
              <div class="grid-2">
                <div class="field-group"><label for="newBuyerName">Buyer Name *</label><input type="text" id="newBuyerName" placeholder="e.g., Rajesh Sharma" /></div>
                <div class="field-group"><label for="newBuyerCompany">Company / Plant</label><input type="text" id="newBuyerCompany" placeholder="e.g., Apex Forge Pvt Ltd" /></div>
              </div>
              <div class="grid-2">
                <div class="field-group"><label for="newBuyerPhone">Phone / WhatsApp *</label><input type="text" id="newBuyerPhone" placeholder="+91 98XXXXXXXX" /></div>
                <div class="field-group"><label for="newBuyerEmail">Email</label><input type="email" id="newBuyerEmail" placeholder="buyer@company.com" /></div>
              </div>
              <div class="grid-2">
                <div class="field-group">
                  <label for="newBuyerCategory">Customer Category</label>
                  <select id="newBuyerCategory">
                    ${CUSTOMER_CATEGORIES.map((c) => `<option value="${escapeHtml(c.slug)}">${escapeHtml(c.label)}</option>`).join('')}
                  </select>
                </div>
                <div class="field-group"><label for="newBuyerYears">Years With Us</label><input type="number" id="newBuyerYears" min="0" max="80" value="0" /></div>
              </div>
              ${renderTenureCalculatorHtml('newBuyer', formatLocalYmd(new Date()))}
              <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                <label style="display:inline-flex; align-items:center; gap:6px; font-size:0.78rem; color:#fcd34d; cursor:pointer;">
                  <input type="checkbox" id="newBuyerIsLead" /> Mark Immediately as Lead ★
                </label>
                <div style="display:flex; gap:8px;">
                  <button type="button" id="cancelAddBuyerBtn" class="btn-mini">Cancel</button>
                  <button type="button" id="submitAddBuyerBtn" class="btn-mini btn-mini-primary">Save Customer Profile</button>
                </div>
              </div>
            </div>`
          : ''
      }

      <div class="inq-stats-grid cols-5">
        <div class="inq-stat-card"><span>Website Buyers</span><strong>${totalBuyers}</strong></div>
        <div class="inq-stat-card"><span>Total Sign-Ins</span><strong style="color:#93c5fd;">${totalSessions}</strong></div>
        <div class="inq-stat-card"><span>Marked Leads ★</span><strong style="color:#fcd34d;">${totalLeads}</strong></div>
        <div class="inq-stat-card"><span>New Customers</span><strong style="color:#6ee7b7;">${newCustomers}</strong></div>
        <div class="inq-stat-card"><span>1+ Yr / Dealers</span><strong style="color:#fb923c;">${retainedPartners}</strong></div>
      </div>

      ${renderDateCategoryStrip('buyer', state.buyers, (b) => b.lastLoginAt || b.firstLoginAt, state.buyerDateFilter, state.buyerCustomDate)}

      <div class="inq-toolbar" style="grid-template-columns: 1.5fr 1fr 1fr;">
        <input type="search" id="buyerSearchInput" placeholder="Search buyer name, company, phone, email, notes..." value="${escapeHtml(state.buyerFilter)}" />
        <select id="buyerCatSelect" aria-label="Filter customers by category">
          <option value="all" ${state.buyerCatFilter === 'all' ? 'selected' : ''}>All Customer Categories</option>
          ${CUSTOMER_CATEGORIES.map(
            (c) => `<option value="${escapeHtml(c.slug)}" ${state.buyerCatFilter === c.slug ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
          ).join('')}
        </select>
        <select id="buyerLeadSelect" aria-label="Filter customers by lead status">
          <option value="all" ${state.buyerLeadFilter === 'all' ? 'selected' : ''}>All Lead Filters</option>
          <option value="leads" ${state.buyerLeadFilter === 'leads' ? 'selected' : ''}>All Leads ★</option>
          <option value="hot" ${state.buyerLeadFilter === 'hot' ? 'selected' : ''}>Hot Lead</option>
          <option value="warm" ${state.buyerLeadFilter === 'warm' ? 'selected' : ''}>Warm Lead</option>
          <option value="qualified" ${state.buyerLeadFilter === 'qualified' ? 'selected' : ''}>Qualified</option>
          <option value="converted" ${state.buyerLeadFilter === 'converted' ? 'selected' : ''}>Converted</option>
          <option value="non-leads" ${state.buyerLeadFilter === 'non-leads' ? 'selected' : ''}>Non-Leads</option>
        </select>
      </div>

      <div class="inq-list-scroll" id="buyersListScroll">
        ${
          filtered.length === 0
            ? `<div class="inq-empty-box">
                <strong style="display:block; color:var(--studio-text); margin-bottom:6px;">No B2B buyer logins captured yet</strong>
                <span style="font-size:0.82rem;">Whenever visitors sign in via Login Portal on the storefront, or you add repeat clients via + Add Customer, they appear here automatically.</span>
              </div>`
            : filtered
                .map((b) => {
                  const cat = b.customerCategory || 'new-customer';
                  const leadText = formatLeadStageLabel(b.leadStage, b.isLead);
                  const isSelected = state.selectedBuyerId === b.id;
                  const digits = sanitizePhoneDigits(b.phone);
                  const linkedCount = getLinkedInquiriesForBuyer(b).length;
                  const lastActivityIso = b.lastLoginAt || b.firstLoginAt;
                  const relDate = getRelativeDateCategoryLabel(lastActivityIso);
                  const tenure = calculateTenureBreakdown(getEffectiveConnectedSince(b), lastActivityIso);
                  const waHref = digits
                    ? `https://wa.me/${digits}?text=${encodeURIComponent(
                        buildDirectTemplateMessage('followup', {
                          contactName: b.name || b.company,
                          company: b.company,
                          customerCategory: cat,
                          yearsWithUs: tenure.years
                        })
                      )}`
                    : '';
                  return `
                  <article class="inq-row-card ${isSelected ? 'is-selected' : ''}" data-select-buyer="${escapeHtml(b.id)}">
                    <div style="min-width:0; flex:1;">
                      <div class="inq-row-top">
                        <span class="inq-id-mono">${escapeHtml(b.id)}</span>
                        <span class="inq-date-badge">${escapeHtml(relDate)}</span>
                        <span class="inq-source-chip">${escapeHtml(formatBuyerSource(b.source))}</span>
                        <span class="inq-cat-badge cat-${escapeHtml(cat)}">${escapeHtml(formatCustomerCategoryLabel(cat))}</span>
                        ${
                          leadText
                            ? `<span class="inq-lead-badge stage-${escapeHtml(b.leadStage || 'standard')}">&#9733; ${escapeHtml(leadText)}</span>`
                            : ''
                        }
                      </div>
                      <div class="inq-row-subject">${escapeHtml(b.name || 'Unnamed Buyer')}${b.company ? ` — ${escapeHtml(b.company)}` : ''}</div>
                      <div class="inq-row-meta">
                        <span>${escapeHtml([b.phone, b.email].filter(Boolean).join(' • ') || 'No contact info')}</span>
                        <span class="inq-tenure-chip">Connected: ${escapeHtml(tenure.formatted)}</span>
                        <span style="color:#93c5fd;">${b.loginCount || 1} Login(s)</span>
                        <span>${linkedCount} Inquiry(ies)</span>
                      </div>
                    </div>
                    <div class="inq-row-right">
                      <span class="inq-row-time">Last: ${escapeHtml(formatInquiryDate(b.lastLoginAt || b.firstLoginAt))}</span>
                      <div class="inq-row-actions">
                        <button type="button" class="inq-quick-btn ${b.isLead ? 'is-active' : ''}" data-quick-lead-buyer="${escapeHtml(b.id)}" data-buyer-stop>
                          ${b.isLead ? '&#9733; Lead' : '&#9734; Lead'}
                        </button>
                        ${
                          digits
                            ? `<a href="tel:+${escapeHtml(digits)}" class="inq-quick-btn is-call" data-buyer-stop>&#128222; Call</a>`
                            : ''
                        }
                        ${
                          waHref
                            ? `<a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer" class="inq-quick-btn is-wa" data-buyer-stop>WhatsApp &rarr;</a>`
                            : ''
                        }
                      </div>
                    </div>
                  </article>`;
                })
                .join('')
        }
      </div>`;

    document.getElementById('openSecuritySettingsBtn').addEventListener('click', () => {
      setActiveTab('company');
    });

    document.getElementById('toggleAddBuyerBtn').addEventListener('click', () => {
      state.showAddBuyerForm = !state.showAddBuyerForm;
      renderLoginsStage();
    });

    document.getElementById('refreshBuyersBtn').addEventListener('click', async () => {
      await Promise.all([loadBuyersFromServer(), loadInquiriesFromServer()]);
      renderLoginsStage();
      renderLoginDetailPanel();
      showToast('Login & customer directory refreshed');
    });

    const expBtn = document.getElementById('exportBuyersCsvBtn');
    if (expBtn) {
      expBtn.addEventListener('click', () => exportBuyersCsv(filtered));
    }

    if (state.showAddBuyerForm) {
      const catInput = document.getElementById('newBuyerCategory');
      const yrsInput = document.getElementById('newBuyerYears');
      wireTenureCalculator({ prefix: 'newBuyer', catSelect: catInput, yrsInput });
      document.getElementById('cancelAddBuyerBtn').addEventListener('click', () => {
        state.showAddBuyerForm = false;
        renderLoginsStage();
      });
      document.getElementById('submitAddBuyerBtn').addEventListener('click', async () => {
        const name = document.getElementById('newBuyerName').value.trim();
        const company = document.getElementById('newBuyerCompany').value.trim();
        const phone = document.getElementById('newBuyerPhone').value.trim();
        const email = document.getElementById('newBuyerEmail').value.trim();
        const customerCategory = catInput.value;
        const connEl = document.getElementById('newBuyerConnectedSince');
        const connSince = connEl ? connEl.value : formatLocalYmd(new Date());
        const tenure = calculateTenureBreakdown(connSince);
        const yearsWithUs = Math.max(0, Math.min(80, parseInt(yrsInput.value, 10) || tenure.years));
        const isLead = document.getElementById('newBuyerIsLead').checked;

        if (!name || (!phone && !email)) {
          showToast('Name and phone/email are required');
          return;
        }
        try {
          const res = await apiJson('/api/buyers', {
            method: 'POST',
            body: JSON.stringify({
              name,
              company,
              phone,
              email,
              customerCategory,
              yearsWithUs: String(yearsWithUs),
              connectedSince: tenure.dateOnly,
              isLead,
              leadStage: isLead ? 'standard' : 'none',
              source: 'admin-added'
            })
          });
          state.showAddBuyerForm = false;
          await loadBuyersFromServer();
          if (res && res.buyer && res.buyer.id) state.selectedBuyerId = res.buyer.id;
          renderLoginsStage();
          renderLoginDetailPanel();
          showToast('Customer profile saved');
        } catch (err) {
          showToast(`Error saving customer: ${err.message}`);
        }
      });
    }

    wireDateCategoryStrip('buyer', (nextFilter, nextCustom) => {
      state.buyerDateFilter = nextFilter;
      state.buyerCustomDate = nextCustom;
      renderLoginsStage();
    });

    document.getElementById('buyerSearchInput').addEventListener('input', (e) => {
      state.buyerFilter = e.target.value;
      renderLoginsStage();
    });

    document.getElementById('buyerCatSelect').addEventListener('change', (e) => {
      state.buyerCatFilter = e.target.value;
      renderLoginsStage();
    });

    document.getElementById('buyerLeadSelect').addEventListener('change', (e) => {
      state.buyerLeadFilter = e.target.value;
      renderLoginsStage();
    });

    els.loginsStage.querySelectorAll('[data-buyer-stop]').forEach((el) => {
      el.addEventListener('click', (e) => e.stopPropagation());
    });

    els.loginsStage.querySelectorAll('[data-quick-lead-buyer]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-quick-lead-buyer');
        const target = state.buyers.find((c) => c.id === id);
        if (!target) return;
        const nextIsLead = !target.isLead;
        const nextStage = nextIsLead ? (target.leadStage && target.leadStage !== 'none' ? target.leadStage : 'standard') : 'none';
        await saveBuyerUpdate(
          target,
          { isLead: nextIsLead, leadStage: nextStage },
          nextIsLead ? 'Marked as Lead ★' : 'Lead mark removed'
        );
        renderLoginsStage();
        if (state.selectedBuyerId === id) renderLoginDetailPanel();
      });
    });

    els.loginsStage.querySelectorAll('[data-select-buyer]').forEach((card) => {
      card.addEventListener('click', () => {
        const nextId = card.getAttribute('data-select-buyer');
        if (state.selectedBuyerId !== nextId) {
          state.selectedCatalogSkus.clear();
        }
        state.selectedBuyerId = nextId;
        renderLoginsStage();
        renderLoginDetailPanel();
      });
    });
  }

  function renderLoginDetailPanel() {
    const buyer = state.buyers.find((c) => c.id === state.selectedBuyerId);
    if (!buyer) {
      els.propertiesPanel.innerHTML = `
        <div class="panel-header">
          <div class="panel-eyebrow">Login Information</div>
          <h2>Customer Details</h2>
        </div>
        <div class="panel-card">
          <p style="font-size:0.84rem; color:var(--studio-muted); line-height:1.55;">
            Select any website buyer login on the left to message their connected phone directly, send product catalogs, classify customer tenure, or manage linked inquiries.
          </p>
        </div>`;
      return;
    }

    const cat = buyer.customerCategory || 'new-customer';
    const effConnectedSince = getEffectiveConnectedSince(buyer);
    const computedTenure = calculateTenureBreakdown(effConnectedSince, buyer.firstLoginAt);
    const leadStage = buyer.leadStage || (buyer.isLead ? 'standard' : 'none');
    const linkedInqs = getLinkedInquiriesForBuyer(buyer);

    const messengerOpts = {
      phone: buyer.phone || '',
      contactName: buyer.name || buyer.company || '',
      company: buyer.company || '',
      customerCategory: cat,
      yearsWithUs: computedTenure.years,
      items: [],
      messageHistory: buyer.messageHistory || [],
      onSavePhone: async (nextPhone) => {
        await saveBuyerUpdate(buyer, { phone: nextPhone }, 'Customer phone updated');
        renderLoginsStage();
        renderLoginDetailPanel();
      },
      onLogSentMessage: async (msgEntry) => {
        await saveBuyerUpdate(buyer, { appendMessage: msgEntry }, 'Message logged & WhatsApp opened');
        renderLoginsStage();
        renderLoginDetailPanel();
      }
    };

    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">${escapeHtml(formatBuyerSource(buyer.source))}</div>
        <h2>${escapeHtml(buyer.name || buyer.id)}</h2>
      </div>

      ${renderDirectMessengerCard(messengerOpts)}

      <div class="panel-card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
          <label style="margin:0; font-size:0.74rem; font-weight:800; text-transform:uppercase; letter-spacing:0.06em; color:#fdba74;">
            Customer Profile, Tenure &amp; Lead
          </label>
          <button type="button" id="toggleBuyerLeadBtn" class="inq-quick-btn ${buyer.isLead ? 'is-active' : ''}">
            ${buyer.isLead ? '&#9733; Marked Lead' : '&#9734; Mark as Lead'}
          </button>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="buyerDetailName">Full Name</label>
            <input type="text" id="buyerDetailName" value="${escapeHtml(buyer.name || '')}" />
          </div>
          <div class="field-group">
            <label for="buyerDetailCompany">Company / Plant</label>
            <input type="text" id="buyerDetailCompany" value="${escapeHtml(buyer.company || '')}" />
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="buyerDetailEmail">Email</label>
            <input type="email" id="buyerDetailEmail" value="${escapeHtml(buyer.email || '')}" />
          </div>
          <div class="field-group">
            <label for="buyerDetailLeadStage">Lead Stage</label>
            <select id="buyerDetailLeadStage">
              ${LEAD_STAGES.map(
                (l) => `<option value="${escapeHtml(l.slug)}" ${leadStage === l.slug ? 'selected' : ''}>${escapeHtml(l.label)}</option>`
              ).join('')}
            </select>
          </div>
        </div>
        ${renderTenureCalculatorHtml('buyer', effConnectedSince)}
        <div class="grid-2">
          <div class="field-group">
            <label for="buyerDetailCategory">Customer Category</label>
            <select id="buyerDetailCategory">
              ${CUSTOMER_CATEGORIES.map(
                (c) => `<option value="${escapeHtml(c.slug)}" ${cat === c.slug ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="field-group">
            <label for="buyerDetailYears">Years With Us</label>
            <input type="number" id="buyerDetailYears" min="0" max="80" value="${escapeHtml(computedTenure.years)}" />
          </div>
        </div>
        <div class="field-group">
          <label for="buyerDetailNotes">Customer Relationship Notes</label>
          <textarea id="buyerDetailNotes" placeholder="AMC history, repeat SKUs, pricing tier...">${escapeHtml(buyer.notes || '')}</textarea>
        </div>
        <div class="inq-detail-kv" style="margin-bottom:10px;">
          <div><span>First Sign-In</span><strong>${escapeHtml(formatInquiryDate(buyer.firstLoginAt))}</strong></div>
          <div><span>Last Sign-In</span><strong>${escapeHtml(formatInquiryDate(buyer.lastLoginAt))}</strong></div>
          <div><span>Total Sign-Ins</span><strong>${escapeHtml(buyer.loginCount || 1)}&times;</strong></div>
        </div>
        <button type="button" id="saveBuyerProfileBtn" class="btn-mini btn-mini-primary" style="width:100%; padding:9px;">
          Save Customer Details &amp; Category
        </button>
        <button type="button" id="deleteBuyerBtn" class="btn-mini btn-mini-danger" style="width:100%; margin-top:8px;">
          Remove Customer Profile
        </button>
      </div>

      <div class="panel-card">
        <div class="field-group">
          <label>Linked Inquiries (${linkedInqs.length})</label>
        </div>
        ${
          linkedInqs.length
            ? `<div class="inq-sku-list">
                ${linkedInqs
                  .map(
                    (li) => `
                  <div class="inq-sku-item" style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    <div style="min-width:0;">
                      <div class="inq-sku-item-top" style="font-size:0.74rem;">${escapeHtml(li.id)} &bull; ${escapeHtml(formatInquiryStatusLabel(li.status))}</div>
                      <div class="inq-sku-item-sub">${escapeHtml(li.subject || 'WhatsApp Inquiry')}</div>
                    </div>
                    <button type="button" class="btn-mini" data-jump-inq="${escapeHtml(li.id)}">Open &rarr;</button>
                  </div>`
                  )
                  .join('')}
              </div>`
            : `<p style="font-size:0.78rem; color:var(--studio-muted);">No inquiries linked to this phone/email yet.</p>`
        }
      </div>`;

    wireDirectMessengerHandlers(messengerOpts);

    const catSel = document.getElementById('buyerDetailCategory');
    const yrsInput = document.getElementById('buyerDetailYears');
    wireTenureCalculator({ prefix: 'buyer', catSelect: catSel, yrsInput });

    document.getElementById('toggleBuyerLeadBtn').addEventListener('click', async () => {
      const nextIsLead = !buyer.isLead;
      const nextStage = nextIsLead ? (buyer.leadStage && buyer.leadStage !== 'none' ? buyer.leadStage : 'standard') : 'none';
      await saveBuyerUpdate(
        buyer,
        { isLead: nextIsLead, leadStage: nextStage },
        nextIsLead ? 'Marked as Lead ★' : 'Lead mark removed'
      );
      renderLoginsStage();
      renderLoginDetailPanel();
    });

    document.getElementById('saveBuyerProfileBtn').addEventListener('click', async () => {
      const nextCategory = catSel.value;
      const connEl = document.getElementById('buyerConnectedSince');
      const nextConn = connEl ? connEl.value : effConnectedSince;
      const tenure = calculateTenureBreakdown(nextConn);
      const nextYears = Math.max(0, Math.min(80, parseInt(yrsInput.value, 10) || tenure.years));
      const nextStage = document.getElementById('buyerDetailLeadStage').value;
      const crmPhone = document.getElementById('crmPhoneInput') ? document.getElementById('crmPhoneInput').value.trim() : buyer.phone;

      await saveBuyerUpdate(
        buyer,
        {
          name: document.getElementById('buyerDetailName').value.trim() || buyer.name,
          company: document.getElementById('buyerDetailCompany').value.trim(),
          phone: crmPhone,
          email: document.getElementById('buyerDetailEmail').value.trim(),
          customerCategory: nextCategory,
          yearsWithUs: String(nextYears),
          connectedSince: tenure.dateOnly,
          leadStage: nextStage,
          isLead: nextStage !== 'none',
          notes: document.getElementById('buyerDetailNotes').value.trim()
        },
        'Customer profile, tenure & category saved'
      );
      renderLoginsStage();
      renderLoginDetailPanel();
    });

    document.getElementById('deleteBuyerBtn').addEventListener('click', async () => {
      const deletedId = buyer.id;
      state.buyers = state.buyers.filter((c) => c.id !== deletedId);
      state.selectedBuyerId = state.buyers.length ? state.buyers[0].id : null;
      writeLocalBuyers(state.buyers);
      updateLoginBadge();
      renderLoginsStage();
      renderLoginDetailPanel();
      try {
        await apiJson(`/api/buyers?id=${encodeURIComponent(deletedId)}`, { method: 'DELETE' });
        showToast('Customer removed');
      } catch (err) {
        showToast(`Removed locally (${err.message})`);
      }
    });

    els.propertiesPanel.querySelectorAll('[data-jump-inq]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedInquiryId = btn.getAttribute('data-jump-inq');
        state.selectedCatalogSkus.clear();
        setActiveTab('inquiries');
      });
    });
  }

  /* --------------------------------------------------------------------------
     6. Interactive Canvas Image Cropper & Secure Upload
     -------------------------------------------------------------------------- */
  function openCropperFromFile(file, onApply) {
    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (PNG, JPG, WebP, SVG)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      loadImageIntoCropper(reader.result, file.name, onApply);
    };
    reader.readAsDataURL(file);
  }

  function openCropperFromUrl(url, filename, onApply) {
    loadImageIntoCropper(url, filename, onApply);
  }

  function loadImageIntoCropper(src, filename, onApply) {
    const img = new Image();
    if (!String(src || '').startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      cropState.img = img;
      cropState.filename = filename || 'image.png';
      cropState.aspect = 'free';
      cropState.zoom = 1;
      cropState.panX = 0;
      cropState.panY = 0;
      cropState.onApply = onApply;

      els.cropZoomRange.value = '1';
      els.cropZoomLabel.textContent = '100%';
      els.cropOffsetX.value = '0';
      els.cropOffsetY.value = '0';
      els.cropUploadStatus.textContent = '';

      els.cropAspectRow.querySelectorAll('.aspect-btn').forEach((b) => {
        b.classList.toggle('is-active', b.getAttribute('data-aspect') === 'free');
      });

      els.cropModalBackdrop.classList.add('is-open');
      drawCropCanvas();
    };
    img.onerror = () => showToast('Unable to load image for cropping');
    img.src = src;
  }

  function getCropTargetSize() {
    if (!cropState.img) return { w: 600, h: 400 };
    if (cropState.aspect === '16:9') return { w: 640, h: 360 };
    if (cropState.aspect === '4:3') return { w: 600, h: 450 };
    if (cropState.aspect === '1:1') return { w: 460, h: 460 };

    // Original aspect scaled neatly into 600x420 box
    const ratio = cropState.img.width / cropState.img.height;
    let w = 600;
    let h = Math.round(w / ratio);
    if (h > 420) {
      h = 420;
      w = Math.round(h * ratio);
    }
    return { w: Math.max(200, w), h: Math.max(200, h) };
  }

  function drawCropCanvas() {
    if (!cropState.img) return;
    const { w, h } = getCropTargetSize();
    const canvas = els.cropCanvas;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const img = cropState.img;
    const baseScale = Math.max(w / img.width, h / img.height);
    const scale = baseScale * cropState.zoom;
    const drawW = img.width * scale;
    const drawH = img.height * scale;

    const maxShiftX = Math.max(0, (drawW - w) / 2) + 80;
    const maxShiftY = Math.max(0, (drawH - h) / 2) + 80;
    const dx = (w - drawW) / 2 + (cropState.panX / 100) * maxShiftX;
    const dy = (h - drawH) / 2 + (cropState.panY / 100) * maxShiftY;

    ctx.drawImage(img, dx, dy, drawW, drawH);
  }

  function closeCropModal() {
    els.cropModalBackdrop.classList.remove('is-open');
  }

  function initCropper() {
    els.cropCloseBtn.addEventListener('click', closeCropModal);
    els.cropCancelBtn.addEventListener('click', closeCropModal);

    els.cropAspectRow.querySelectorAll('.aspect-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        els.cropAspectRow.querySelectorAll('.aspect-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        cropState.aspect = btn.getAttribute('data-aspect');
        drawCropCanvas();
      });
    });

    els.cropZoomRange.addEventListener('input', (e) => {
      cropState.zoom = parseFloat(e.target.value);
      els.cropZoomLabel.textContent = `${Math.round(cropState.zoom * 100)}%`;
      drawCropCanvas();
    });

    els.cropOffsetX.addEventListener('input', (e) => {
      cropState.panX = parseInt(e.target.value, 10);
      drawCropCanvas();
    });

    els.cropOffsetY.addEventListener('input', (e) => {
      cropState.panY = parseInt(e.target.value, 10);
      drawCropCanvas();
    });

    // Direct drag pan on canvas
    els.cropCanvas.addEventListener('mousedown', (e) => {
      cropState.dragging = true;
      cropState.lastX = e.clientX;
      cropState.lastY = e.clientY;
    });
    window.addEventListener('mousemove', (e) => {
      if (!cropState.dragging) return;
      const dx = e.clientX - cropState.lastX;
      const dy = e.clientY - cropState.lastY;
      cropState.lastX = e.clientX;
      cropState.lastY = e.clientY;
      cropState.panX = Math.max(-100, Math.min(100, cropState.panX + Math.round(dx * 0.6)));
      cropState.panY = Math.max(-100, Math.min(100, cropState.panY + Math.round(dy * 0.6)));
      els.cropOffsetX.value = String(cropState.panX);
      els.cropOffsetY.value = String(cropState.panY);
      drawCropCanvas();
    });
    window.addEventListener('mouseup', () => {
      cropState.dragging = false;
    });

    els.cropApplyBtn.addEventListener('click', async () => {
      els.cropApplyBtn.disabled = true;
      els.cropUploadStatus.textContent = 'Uploading cropped image...';
      try {
        const dataUrl = els.cropCanvas.toDataURL('image/jpeg', 0.92);
        if (dataUrl.length > 3.5 * 1024 * 1024) {
          throw new Error('Cropped image is too large (> 2.5 MB limit). Reduce zoom or image resolution.');
        }
        const res = await apiJson('/api/upload', {
          method: 'POST',
          body: JSON.stringify({
            filename: cropState.filename,
            dataUrl
          })
        });
        if (cropState.onApply) {
          cropState.onApply(res.url);
        }
        closeCropModal();
        showToast('Image uploaded & applied — click Save Changes to publish');
      } catch (err) {
        els.cropUploadStatus.textContent = `Upload error: ${err.message}`;
        if (err && err.status === 401) {
          closeCropModal();
          state.authenticated = false;
          showLoginGate('Your admin session expired. Sign in again to upload images.');
        }
      } finally {
        els.cropApplyBtn.disabled = false;
      }
    });
  }

  /* --------------------------------------------------------------------------
     Bootstrap
     -------------------------------------------------------------------------- */
  function init() {
    hydrateGateBranding();
    initAuthEvents();
    initWorkspaceControls();
    initCropper();
    checkSession();
  }

  document.addEventListener('DOMContentLoaded', init);
})();

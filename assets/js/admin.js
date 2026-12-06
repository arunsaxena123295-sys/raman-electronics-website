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

  const state = {
    authenticated: false,
    username: '',
    savedContent: null,
    draftContent: null,
    isDirty: false,
    activeTab: 'inspector', // 'inspector' | 'products' | 'categories' | 'company'
    selectedTarget: null,
    editingProductId: null,
    editingCategoryId: null,
    productFilter: '',
    iframeReady: false,
    contentSource: '',
    storageWarning: '',
    lastSaveError: '',
    diagnostics: null,
    pendingBackup: null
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
      html += `<div style="color:#991b1b; margin-top:6px;">${issues.map((i) => escapeHtml(i)).join('<br/>')}</div>`;
    }
    if (warns.length) {
      html += `<div style="color:#92400e; margin-top:6px;">${warns.map((w) => escapeHtml(w)).join('<br/>')}</div>`;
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
    await loadContentFromServer();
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
      state.savedContent = deepClone(loaded);
      state.draftContent = deepClone(loaded);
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
    renderPanel();
  }

  /* --------------------------------------------------------------------------
     Right Properties Panel Router
     -------------------------------------------------------------------------- */
  function renderPanel() {
    if (!state.draftContent) return;

    if (state.activeTab === 'inspector') {
      renderInspectorPanel();
    } else if (state.activeTab === 'products') {
      renderProductsPanel();
    } else if (state.activeTab === 'categories') {
      renderCategoriesPanel();
    } else if (state.activeTab === 'company') {
      renderCompanyPanel();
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

  function renderTextBlockInspector(sel, block) {
    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Text Element</div>
        <h2>${escapeHtml(sel.label || sel.id)}</h2>
      </div>
      <div class="panel-card">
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
          <label>Text Colour</label>
          <div class="color-row">
            <input type="color" id="propTextColor" value="${escapeHtml(block.color || '#0f172a')}" />
            <button type="button" class="btn-mini" id="resetTextColorBtn">Reset</button>
          </div>
        </div>
        <div class="field-group">
          <label>Background Colour</label>
          <div class="color-row">
            <input type="color" id="propBgColor" value="${escapeHtml(block.bgColor || '#ffffff')}" />
            <button type="button" class="btn-mini" id="resetBgColorBtn">Reset</button>
          </div>
        </div>
      </div>`;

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
    document.getElementById('propTextColor').addEventListener('input', (e) => {
      block.color = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetTextColorBtn').addEventListener('click', () => {
      block.color = '';
      document.getElementById('propTextColor').value = '#0f172a';
      pushDraftToPreview();
    });
    document.getElementById('propBgColor').addEventListener('input', (e) => {
      block.bgColor = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetBgColorBtn').addEventListener('click', () => {
      block.bgColor = '';
      document.getElementById('propBgColor').value = '#ffffff';
      pushDraftToPreview();
    });
  }

  function renderButtonBlockInspector(sel, block) {
    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Button Element</div>
        <h2>${escapeHtml(sel.label || sel.id)}</h2>
      </div>
      <div class="panel-card">
        <div class="field-group">
          <label for="btnTextVal">Button Label</label>
          <input type="text" id="btnTextVal" value="${escapeHtml(block.text || '')}" />
        </div>
        <div class="field-group">
          <label for="btnHrefVal">Link / Action Target</label>
          <input type="text" id="btnHrefVal" value="${escapeHtml(block.href || '')}" placeholder="#products or whatsapp://general or https://..." />
          <div style="display:flex; gap:6px; margin-top:6px;">
            <button type="button" class="btn-mini" data-preset-href="whatsapp://general">WhatsApp Quote</button>
            <button type="button" class="btn-mini" data-preset-href="#products">Catalog</button>
            <button type="button" class="btn-mini" data-preset-href="#contact">Contact</button>
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label>Button Background</label>
            <div class="color-row">
              <input type="color" id="btnBgColor" value="${escapeHtml(block.bgColor || '#ea580c')}" />
              <button type="button" class="btn-mini" id="resetBtnBg">Reset</button>
            </div>
          </div>
          <div class="field-group">
            <label>Text Colour</label>
            <div class="color-row">
              <input type="color" id="btnTextColor" value="${escapeHtml(block.color || '#ffffff')}" />
              <button type="button" class="btn-mini" id="resetBtnColor">Reset</button>
            </div>
          </div>
        </div>
      </div>`;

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
    document.getElementById('btnBgColor').addEventListener('input', (e) => {
      block.bgColor = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetBtnBg').addEventListener('click', () => {
      block.bgColor = '';
      document.getElementById('btnBgColor').value = '#ea580c';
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
      </div>`;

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
  }

  function renderSectionBlockInspector(sel, block) {
    els.propertiesPanel.innerHTML = `
      <div class="panel-header">
        <div class="panel-eyebrow">Section Container</div>
        <h2>${escapeHtml(sel.label || sel.id)}</h2>
      </div>
      <div class="panel-card">
        <div class="field-group">
          <label>Section Background Colour</label>
          <div class="color-row">
            <input type="color" id="secBgColor" value="${escapeHtml(block.bgColor || '#f8fafc')}" />
            <button type="button" class="btn-mini" id="resetSecBgBtn">Reset Default</button>
          </div>
        </div>
        <div class="field-group">
          <label>Section Default Text Colour</label>
          <div class="color-row">
            <input type="color" id="secTextColor" value="${escapeHtml(block.color || '#0f172a')}" />
            <button type="button" class="btn-mini" id="resetSecTextBtn">Reset Default</button>
          </div>
        </div>
      </div>`;

    document.getElementById('secBgColor').addEventListener('input', (e) => {
      block.bgColor = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetSecBgBtn').addEventListener('click', () => {
      block.bgColor = '';
      document.getElementById('secBgColor').value = '#f8fafc';
      pushDraftToPreview();
    });
    document.getElementById('secTextColor').addEventListener('input', (e) => {
      block.color = e.target.value;
      pushDraftToPreview();
    });
    document.getElementById('resetSecTextBtn').addEventListener('click', () => {
      block.color = '';
      document.getElementById('secTextColor').value = '#0f172a';
      pushDraftToPreview();
    });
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
     5. Interactive Canvas Image Cropper & Secure Upload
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

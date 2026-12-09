/**
 * Vanguard Industrial Supply Co. — Application Logic
 * Hydrates public B2B catalog from persistent storage (/api/content) with
 * offline fallback, powers search/filters/modals/WhatsApp RFQ, and exposes
 * a sandboxed iframe preview bridge exclusively for admin.html (?editorPreview=1).
 */

(function () {
  'use strict';

  const DEFAULT_CONTENT = window.VANGUARD_DEFAULT_CONTENT;
  const CONTENT_CACHE_KEY = 'vg_site_content_cache_v1';
  const RFQ_STORAGE_KEY = 'vanguard_rfq_quote_list_v1';
  const BUYER_STORAGE_KEY = 'vanguard_b2b_buyer_v1';
  const BUYER_LOGINS_BACKUP_KEY = 'vg_buyer_logins_v1';
  const INQUIRIES_STORAGE_KEY = 'vg_whatsapp_inquiries_v1';

  const isEditorPreview =
    new URLSearchParams(window.location.search).get('editorPreview') === '1' &&
    window.parent !== window;

  const state = {
    content: deepClone(DEFAULT_CONTENT),
    activeCategory: 'all',
    searchQuery: '',
    sortBy: 'featured',
    rfqList: loadRfqList(),
    expandedSpecs: new Set(),
    selectedEditorTarget: null
  };

  const els = {
    siteHeader: document.getElementById('siteHeader'),
    mobileMenuToggle: document.getElementById('mobileMenuToggle'),
    mobileNavDrawer: document.getElementById('mobileNavDrawer'),
    navCategoriesItem: document.getElementById('navCategoriesItem'),
    navCategoriesTrigger: document.getElementById('navCategoriesTrigger'),
    headerCategoryDropdown: document.getElementById('headerCategoryDropdown'),
    heroSidebarCategories: document.getElementById('heroSidebarCategories'),
    categoriesGrid: document.getElementById('categoriesGrid'),
    catalogFilterPills: document.getElementById('catalogFilterPills'),
    catalogSortSelect: document.getElementById('catalogSortSelect'),
    catalogResultCount: document.getElementById('catalogResultCount'),
    productsGrid: document.getElementById('productsGrid'),
    footerCategoryLinks: document.getElementById('footerCategoryLinks'),
    inqCategorySelect: document.getElementById('inqCategory'),

    // Branding & Company targets
    utilityPhoneLink: document.getElementById('utilityPhoneLink'),
    utilityEmailLink: document.getElementById('utilityEmailLink'),
    headerBrandMark: document.getElementById('headerBrandMark'),
    headerLogoImg: document.getElementById('headerLogoImg'),
    headerBrandName: document.getElementById('headerBrandName'),
    headerBrandTagline: document.getElementById('headerBrandTagline'),
    footerBrandMark: document.getElementById('footerBrandMark'),
    footerLogoImg: document.getElementById('footerLogoImg'),
    footerBrandName: document.getElementById('footerBrandName'),
    footerBrandTagline: document.getElementById('footerBrandTagline'),
    footerBrandDesc: document.getElementById('footerBrandDesc'),
    footerSocials: document.getElementById('footerSocials'),
    footerPhoneLink: document.getElementById('footerPhoneLink'),
    footerEmailLink: document.getElementById('footerEmailLink'),
    footerAddressText: document.getElementById('footerAddressText'),
    footerGstinText: document.getElementById('footerGstinText'),
    footerCopyright: document.getElementById('footerCopyright'),
    contactAddressText: document.getElementById('contactAddressText'),
    contactPhoneHoursText: document.getElementById('contactPhoneHoursText'),
    contactEmailText: document.getElementById('contactEmailText'),

    // Search
    headerSearchForm: document.getElementById('headerSearchForm'),
    productSearchInput: document.getElementById('productSearchInput'),
    searchClearBtn: document.getElementById('searchClearBtn'),
    searchDropdown: document.getElementById('searchDropdown'),
    searchWrap: document.getElementById('searchWrap'),

    // WhatsApp CTAs
    headerWhatsappBtn: document.getElementById('headerWhatsappBtn'),
    heroWhatsappBtn: document.getElementById('heroWhatsappBtn'),
    contactDirectWhatsappBtn: document.getElementById('contactDirectWhatsappBtn'),
    floatingWhatsappBtn: document.getElementById('floatingWhatsappBtn'),

    // Modals & Drawers
    specModalBackdrop: document.getElementById('specModalBackdrop'),
    specModalCloseBtn: document.getElementById('specModalCloseBtn'),
    specModalContent: document.getElementById('specModalContent'),
    openRfqDrawerBtn: document.getElementById('openRfqDrawerBtn'),
    rfqCountBadge: document.getElementById('rfqCountBadge'),
    rfqDrawerBackdrop: document.getElementById('rfqDrawerBackdrop'),
    rfqDrawerCloseBtn: document.getElementById('rfqDrawerCloseBtn'),
    clearRfqBtn: document.getElementById('clearRfqBtn'),
    rfqSummarySkus: document.getElementById('rfqSummarySkus'),
    rfqSummaryUnits: document.getElementById('rfqSummaryUnits'),
    rfqDrawerBody: document.getElementById('rfqDrawerBody'),
    rfqContactName: document.getElementById('rfqContactName'),
    rfqCompanyName: document.getElementById('rfqCompanyName'),
    rfqBuyerPhone: document.getElementById('rfqBuyerPhone'),
    rfqNotes: document.getElementById('rfqNotes'),
    rfqMessagePreview: document.getElementById('rfqMessagePreview'),
    copyRfqMsgBtn: document.getElementById('copyRfqMsgBtn'),
    rfqDrawerFeedback: document.getElementById('rfqDrawerFeedback'),
    sendBatchWhatsappBtn: document.getElementById('sendBatchWhatsappBtn'),
    corporateEnquiryForm: document.getElementById('corporateEnquiryForm'),
    contactFormFeedback: document.getElementById('contactFormFeedback'),

    // Top-Right Login & Profile Edit Drawer Triggers
    openLoginDrawerBtn: document.getElementById('openLoginDrawerBtn'),
    headerLoginLabel: document.getElementById('headerLoginLabel'),
    mobileLoginTriggerBtn: document.getElementById('mobileLoginTriggerBtn'),
    loginDrawerBackdrop: document.getElementById('loginDrawerBackdrop'),
    loginDrawerCloseBtn: document.getElementById('loginDrawerCloseBtn'),
    drawerBuyerForm: document.getElementById('drawerBuyerForm'),
    drawerBuyerActiveCard: document.getElementById('drawerBuyerActiveCard'),
    drawerBuyerActiveName: document.getElementById('drawerBuyerActiveName'),
    drawerBuyerInfoRows: document.getElementById('drawerBuyerInfoRows'),
    drawerBuyerFeedbackTop: document.getElementById('drawerBuyerFeedbackTop'),
    drawerEditProfileBtn: document.getElementById('drawerEditProfileBtn'),
    drawerEditProfileForm: document.getElementById('drawerEditProfileForm'),
    editBuyerName: document.getElementById('editBuyerName'),
    editBuyerCompany: document.getElementById('editBuyerCompany'),
    editBuyerPhone: document.getElementById('editBuyerPhone'),
    editBuyerEmail: document.getElementById('editBuyerEmail'),
    drawerEditFeedback: document.getElementById('drawerEditFeedback'),
    drawerCancelEditBtn: document.getElementById('drawerCancelEditBtn'),
    drawerTrackStatusBtn: document.getElementById('drawerTrackStatusBtn'),
    drawerBuyerSignOutBtn: document.getElementById('drawerBuyerSignOutBtn'),
    drawerBuyerFeedback: document.getElementById('drawerBuyerFeedback'),

    // Top-Right Inquiry Status Drawer & Triggers
    openStatusDrawerBtn: document.getElementById('openStatusDrawerBtn'),
    headerStatusCountBadge: document.getElementById('headerStatusCountBadge'),
    mobileStatusTriggerBtn: document.getElementById('mobileStatusTriggerBtn'),
    statusDrawerBackdrop: document.getElementById('statusDrawerBackdrop'),
    statusDrawerCloseBtn: document.getElementById('statusDrawerCloseBtn'),
    drawerStatusLookupForm: document.getElementById('drawerStatusLookupForm'),
    drawerStatusLookupInput: document.getElementById('drawerStatusLookupInput'),
    drawerStatusRefreshBtn: document.getElementById('drawerStatusRefreshBtn'),
    drawerStatusSummary: document.getElementById('drawerStatusSummary'),
    drawerStatusCardList: document.getElementById('drawerStatusCardList'),
    drawerJumpToStatusSection: document.getElementById('drawerJumpToStatusSection'),
    drawerFooterJumpStatus: document.getElementById('drawerFooterJumpStatus'),

    // Public Inquiry Status Tracker Section
    inquiryLookupForm: document.getElementById('inquiryLookupForm'),
    inquiryLookupInput: document.getElementById('inquiryLookupInput'),
    refreshInquiryStatusBtn: document.getElementById('refreshInquiryStatusBtn'),
    inquiryStatusSummary: document.getElementById('inquiryStatusSummary'),
    publicInquiryStatusList: document.getElementById('publicInquiryStatusList')
  };

  /* --------------------------------------------------------------------------
     Utilities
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

  function getCategories() {
    return state.content.categories || [];
  }

  function getProducts() {
    return state.content.products || [];
  }

  function getCompany() {
    return state.content.company || DEFAULT_CONTENT.company;
  }

  function getBlocks() {
    return state.content.blocks || {};
  }

  function getDesign() {
    return {
      ...(DEFAULT_CONTENT.design || {}),
      ...((state.content && state.content.design) || {})
    };
  }

  function normalizeContentData(data) {
    if (!data || !data.company || !data.blocks) return data;
    data.blocks = { ...DEFAULT_CONTENT.blocks, ...data.blocks };
    data.design = { ...(DEFAULT_CONTENT.design || {}), ...(data.design || {}) };
    return data;
  }

  const IMAGE_FALLBACK_SRC =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 300'%3E%3Crect width='400' height='300' fill='%23f1f5f9'/%3E%3Crect x='145' y='95' width='110' height='80' rx='10' fill='none' stroke='%2394a3b8' stroke-width='4'/%3E%3Ccircle cx='175' cy='125' r='8' fill='%23cbd5e1'/%3E%3Cpath d='M155 162l28-24 22 18 18-14 22 20' fill='none' stroke='%2394a3b8' stroke-width='4' stroke-linecap='round' stroke-linejoin='round'/%3E%3Ctext x='200' y='210' text-anchor='middle' font-family='sans-serif' font-size='14' font-weight='600' fill='%2364748b'%3EIndustrial Equipment%3C/text%3E%3C/svg%3E";

  function sanitizeWhatsappNumber(raw) {
    let digits = String(raw || '919820011220').replace(/[^\d]/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) digits = '91' + digits.slice(1);
    if (digits.length === 10 && /^[6-9]/.test(digits)) digits = '91' + digits;
    return digits || '919820011220';
  }

  function parsePositiveQty(val) {
    const n = parseInt(String(val ?? ''), 10);
    return Number.isFinite(n) && n >= 1 ? n : 1;
  }

  function buildWhatsAppUrl(message) {
    const num = sanitizeWhatsappNumber(getCompany().whatsappNumber);
    return `https://wa.me/${num}?text=${encodeURIComponent(message)}`;
  }

  function buildSingleProductMessage(product, qty = 1, buyer = null) {
    const compName = [getCompany().name, getCompany().nameAccent]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .join(' ');
    const lines = [
      `Hello ${compName || 'Sales'} Team,`,
      `I would like a B2B quotation for:`,
      `• Product: ${product.name}`,
      `• SKU: ${product.sku}`,
      `• Category: ${product.categoryName}`,
      `• Estimated Quantity: ${parsePositiveQty(qty)} Unit(s)`
    ];
    if (buyer && (buyer.name || buyer.company || buyer.phone)) {
      const buyerParts = [buyer.name, buyer.company, buyer.phone].filter(Boolean).join(' | ');
      lines.push(`• Buyer: ${buyerParts}`);
    }
    lines.push(`Please share pricing, GST proforma, and dispatch lead time.`);
    return lines.join('\n');
  }

  function generateInquiryId() {
    return `INQ-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }

  function saveLocalInquiryBackup(entry) {
    try {
      const raw = localStorage.getItem(INQUIRIES_STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const arr = Array.isArray(list) ? list : [];
      const next = [entry, ...arr.filter((item) => item && item.id !== entry.id)].slice(0, 200);
      localStorage.setItem(INQUIRIES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }

  function recordWhatsappInquiry(payload) {
    if (isEditorPreview) return null;
    const buyerProfile = loadBuyerProfile() || {};
    const buyer = {
      name: (payload.buyer && payload.buyer.name) || buyerProfile.name || '',
      company: (payload.buyer && payload.buyer.company) || buyerProfile.company || '',
      phone: (payload.buyer && payload.buyer.phone) || buyerProfile.phone || '',
      email: (payload.buyer && payload.buyer.email) || buyerProfile.email || '',
      notes: (payload.buyer && payload.buyer.notes) || ''
    };
    const items = Array.isArray(payload.items) ? payload.items : [];
    const totalSkus = items.length;
    const totalUnits = items.reduce((acc, it) => acc + parsePositiveQty(it.qty), 0);
    const entry = {
      id: payload.id || generateInquiryId(),
      createdAt: new Date().toISOString(),
      source: payload.source || 'whatsapp',
      status: 'new',
      buyer,
      items,
      totalSkus,
      totalUnits,
      category: payload.category || '',
      subject: payload.subject || 'WhatsApp B2B Inquiry',
      messageText: payload.messageText || '',
      whatsappUrl: payload.whatsappUrl || ''
    };

    saveLocalInquiryBackup(entry);

    if (window.location.protocol !== 'file:') {
      try {
        fetch('/api/inquiries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(entry),
          keepalive: true
        })
          .then(() => {
            refreshPublicInquiryStatuses();
          })
          .catch(() => {});
      } catch {
        // Ignore network errors so WhatsApp navigation is never blocked
      }
    }
    refreshPublicInquiryStatuses();
    return entry;
  }

  function calculateClientTenure(dateInputRaw, fallbackIso) {
    const raw = String(dateInputRaw || '').trim();
    const fb = String(fallbackIso || '').trim();
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/) || fb.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const now = new Date();
    const sy = match ? parseInt(match[1], 10) : now.getFullYear();
    const sm = match ? parseInt(match[2], 10) : now.getMonth() + 1;
    const sd = match ? parseInt(match[3], 10) : now.getDate();
    const ey = now.getFullYear();
    const em = now.getMonth() + 1;
    const ed = now.getDate();

    if (Date.UTC(sy, sm - 1, sd) >= Date.UTC(ey, em - 1, ed)) {
      return { years: 0, months: 0, days: 0, totalDays: 0, formatted: '0 Yrs, 0 Mos, 0 Days' };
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
    return { years, months, days, totalDays, formatted };
  }

  function formatPublicCustomerCategory(slug) {
    const map = {
      'new-customer': 'New Customer',
      'months-with-us': 'Months With Us',
      '1-year': '1+ Year With Us',
      '3-years': '3+ Years With Us',
      '5-years-vip': '5+ Years VIP Partner',
      dealer: 'OEM / Bulk Dealer'
    };
    return map[slug] || 'New Customer';
  }

  function formatPublicStatusLabel(st) {
    const map = { new: 'Submitted', 'in-progress': 'Reviewing', quoted: 'Quoted', closed: 'Completed' };
    return map[st] || 'Submitted';
  }

  function readLocalInquiryBackups() {
    try {
      const raw = localStorage.getItem(INQUIRIES_STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function renderStatusCardsHtml(rows) {
    const stages = [
      { key: 'new', label: 'Submitted' },
      { key: 'in-progress', label: 'Reviewing' },
      { key: 'quoted', label: 'Quoted' },
      { key: 'closed', label: 'Completed' }
    ];
    return rows
      .map((item) => {
        const st = item.status || 'new';
        const stageIdx = Math.max(0, stages.findIndex((s) => s.key === st));
        const tenure = item.tenure || calculateClientTenure(item.connectedSince || item.createdAt, item.createdAt);
        const createdText = item.createdAt ? new Date(item.createdAt).toLocaleString() : 'Recent';
        const waFollowup = buildWhatsAppUrl(
          `Hello, I am checking the status of my Inquiry (${item.id})${item.buyerCompany ? ` from ${item.buyerCompany}` : ''}.`
        );
        return `
          <article class="status-card">
            <div class="status-card-top">
              <span class="status-id-code">${escapeHtml(item.id)}</span>
              <span class="status-pill st-${escapeHtml(st)}">${escapeHtml(formatPublicStatusLabel(st))}</span>
            </div>
            <div class="status-card-subject">${escapeHtml(item.subject || 'B2B Inquiry')}</div>
            <div class="status-card-meta">
              ${item.buyerCompany ? `<span>${escapeHtml(item.buyerCompany)}</span>` : ''}
              ${item.totalSkus ? `<span>${item.totalSkus} SKU(s) &bull; ${item.totalUnits} Unit(s)</span>` : ''}
              <span>Submitted: ${escapeHtml(createdText)}</span>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
              <span class="tenure-chip">${escapeHtml(formatPublicCustomerCategory(item.customerCategory))} &bull; Connected: ${escapeHtml(tenure.formatted)}</span>
            </div>
            <div class="status-step-track" aria-label="Inquiry progress stages">
              ${stages
                .map((step, idx) => {
                  const cls = idx < stageIdx ? 'is-reached' : idx === stageIdx ? 'is-current' : '';
                  return `<div class="status-step ${cls}">${escapeHtml(step.label)}</div>`;
                })
                .join('')}
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:auto;">
              <span style="font-size:0.72rem; color:var(--text-muted);">${item.messagesSentCount ? `${item.messagesSentCount} reply(ies) sent` : 'Updated automatically'}</span>
              <a href="${escapeHtml(waFollowup)}" target="_blank" rel="noopener noreferrer" class="btn-secondary-outline" style="padding:6px 11px; font-size:0.75rem;">
                Follow Up &rarr;
              </a>
            </div>
          </article>`;
      })
      .join('');
  }

  async function refreshPublicInquiryStatuses(manualQuery = '', targetScope = 'both') {
    if (isEditorPreview) return;
    if (!els.publicInquiryStatusList && !els.drawerStatusCardList) return;
    const trimmed = String(manualQuery || '').trim();
    const localAll = readLocalInquiryBackups();
    const buyer = loadBuyerProfile();
    const serverHits = [];

    if (window.location.protocol !== 'file:') {
      const queries = [];
      if (trimmed) {
        if (/^INQ-/i.test(trimmed)) {
          queries.push(`/api/inquiry-status?id=${encodeURIComponent(trimmed)}`);
        } else {
          queries.push(`/api/inquiry-status?phone=${encodeURIComponent(trimmed)}`);
          queries.push(`/api/inquiry-status?id=${encodeURIComponent(trimmed)}`);
        }
      } else {
        if (buyer && buyer.phone) {
          queries.push(`/api/inquiry-status?phone=${encodeURIComponent(buyer.phone)}`);
        }
        localAll.slice(0, 10).forEach((loc) => {
          if (loc && loc.id) queries.push(`/api/inquiry-status?id=${encodeURIComponent(loc.id)}`);
        });
      }

      const uniqueUrls = Array.from(new Set(queries)).slice(0, 10);
      await Promise.all(
        uniqueUrls.map(async (url) => {
          try {
            const resp = await fetch(url, { cache: 'no-store' });
            if (!resp.ok) return;
            const data = await resp.json();
            if (data && Array.isArray(data.inquiries)) {
              data.inquiries.forEach((item) => {
                if (item && item.id) serverHits.push(item);
              });
            }
          } catch {
            // fallback to local backups
          }
        })
      );
    }

    const byId = new Map();
    const normalizedFilterPhone = trimmed.replace(/\D+/g, '').slice(-10);

    serverHits.forEach((s) => {
      byId.set(s.id, s);
    });

    localAll.forEach((loc) => {
      if (!loc || !loc.id || byId.has(loc.id)) return;
      const b = loc.buyer || {};
      const lPhone = String(b.phone || '').replace(/\D+/g, '').slice(-10);
      if (trimmed) {
        const idMatch = loc.id.toLowerCase() === trimmed.toLowerCase();
        const phoneMatch = normalizedFilterPhone.length >= 7 && lPhone === normalizedFilterPhone;
        if (!idMatch && !phoneMatch) return;
      }
      byId.set(loc.id, {
        id: loc.id,
        status: loc.status || 'new',
        statusLabel: formatPublicStatusLabel(loc.status),
        createdAt: loc.createdAt || '',
        updatedAt: loc.updatedAt || loc.createdAt || '',
        subject: loc.subject || 'WhatsApp B2B Inquiry',
        category: loc.category || '',
        totalSkus: loc.totalSkus || 0,
        totalUnits: loc.totalUnits || 0,
        items: loc.items || [],
        buyerName: b.name || '',
        buyerCompany: b.company || '',
        customerCategory: loc.customerCategory || 'new-customer',
        connectedSince: loc.connectedSince || '',
        tenure: calculateClientTenure(loc.connectedSince || loc.createdAt, loc.createdAt),
        whatsappUrl: loc.whatsappUrl || ''
      });
    });

    const rows = Array.from(byId.values()).sort((a, b) => {
      const ta = new Date(a.createdAt || 0).getTime() || 0;
      const tb = new Date(b.createdAt || 0).getTime() || 0;
      return tb - ta;
    });

    if (els.headerStatusCountBadge && !trimmed) {
      els.headerStatusCountBadge.textContent = String(rows.length);
      els.headerStatusCountBadge.hidden = rows.length === 0;
    }

    const summaryHtml = trimmed
      ? `Showing <strong>${rows.length}</strong> matching inquiry result(s) for "<strong>${escapeHtml(trimmed)}</strong>".`
      : rows.length
      ? `Showing <strong>${rows.length}</strong> tracked inquiry(ies) on this device.`
      : 'Enter your Inquiry Reference ID (INQ-...) or phone number above to check live status.';

    const emptyHtml = `
      <div class="status-empty-state">
        No inquiries found${trimmed ? ` for "${escapeHtml(trimmed)}"` : ' on this device yet'}. Submit a Quote Bundle or search with your Inquiry ID / phone number to view live status.
      </div>`;

    const cardsHtml = rows.length ? renderStatusCardsHtml(rows) : emptyHtml;

    if (targetScope === 'both' || targetScope === 'section') {
      if (els.inquiryStatusSummary) els.inquiryStatusSummary.innerHTML = summaryHtml;
      if (els.publicInquiryStatusList) els.publicInquiryStatusList.innerHTML = cardsHtml;
    }
    if (targetScope === 'both' || targetScope === 'drawer') {
      if (els.drawerStatusSummary) els.drawerStatusSummary.innerHTML = summaryHtml;
      if (els.drawerStatusCardList) els.drawerStatusCardList.innerHTML = cardsHtml;
    }
  }

  function initInquiryStatusTracker() {
    if (!els.publicInquiryStatusList || isEditorPreview) return;
    if (els.inquiryLookupForm) {
      els.inquiryLookupForm.addEventListener('submit', (e) => {
        e.preventDefault();
        refreshPublicInquiryStatuses(els.inquiryLookupInput ? els.inquiryLookupInput.value : '');
      });
    }
    if (els.refreshInquiryStatusBtn) {
      els.refreshInquiryStatusBtn.addEventListener('click', () => {
        if (els.inquiryLookupInput) els.inquiryLookupInput.value = '';
        refreshPublicInquiryStatuses('');
      });
    }
    refreshPublicInquiryStatuses('');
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
        source: profile.source || 'header-drawer',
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
      // Ignore storage quota errors
    }
  }

  async function syncBuyerToServer(profile, extra = {}) {
    if (isEditorPreview) return null;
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
          connectedSince: data.buyer.connectedSince || profile.connectedSince || '',
          loginCount: data.buyer.loginCount || profile.loginCount || 1
        };
        try {
          localStorage.setItem(BUYER_STORAGE_KEY, JSON.stringify(merged));
        } catch {}
        return merged;
      }
      return null;
    } catch {
      return null;
    }
  }

  function loadRfqList() {
    try {
      const raw = localStorage.getItem(RFQ_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => item && typeof item.id === 'string' && item.id.trim())
        .map((item) => ({ id: item.id, qty: parsePositiveQty(item.qty) }));
    } catch {
      return [];
    }
  }

  function syncRfqWithCatalog() {
    const validIds = new Set(getProducts().map((p) => p.id));
    const cleaned = state.rfqList.filter((item) => validIds.has(item.id));
    if (cleaned.length !== state.rfqList.length) {
      state.rfqList = cleaned;
      saveRfqList();
    } else {
      updateRfqBadge();
    }
  }

  function saveRfqList() {
    try {
      localStorage.setItem(RFQ_STORAGE_KEY, JSON.stringify(state.rfqList));
    } catch {
      // Ignore storage quota errors
    }
    updateRfqBadge();
  }

  function updateRfqBadge() {
    const total = state.rfqList.reduce((acc, item) => acc + parsePositiveQty(item.qty), 0);
    if (els.rfqCountBadge) els.rfqCountBadge.textContent = String(total);
  }

  function scrollToCatalog() {
    const target = document.getElementById('products');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function selectCategory(categoryId, shouldScroll = true) {
    state.activeCategory = categoryId;
    renderCategoryShowcase();
    renderFilterPills();
    renderProducts();
    if (shouldScroll) scrollToCatalog();
  }

  /* --------------------------------------------------------------------------
     Persistent Hydration (Cached Pre-Hydration + Speculative Prefetch)
     -------------------------------------------------------------------------- */
  function readCachedSiteContent() {
    try {
      const raw = localStorage.getItem(CONTENT_CACHE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (data && data.company && data.blocks && Array.isArray(data.categories) && Array.isArray(data.products)) {
        return normalizeContentData(data);
      }
      return null;
    } catch {
      return null;
    }
  }

  function writeCachedSiteContent(data) {
    try {
      if (data && data.company && data.blocks && Array.isArray(data.categories) && Array.isArray(data.products)) {
        localStorage.setItem(CONTENT_CACHE_KEY, JSON.stringify(data));
      }
    } catch {
      // Ignore storage quota errors
    }
  }

  function finishInitialPaint() {
    if (window.__VG_HYDRATE_TIMER) {
      clearTimeout(window.__VG_HYDRATE_TIMER);
      window.__VG_HYDRATE_TIMER = null;
    }
    document.documentElement.classList.remove('vg-hydrating');
    document.documentElement.classList.add('vg-ready');
  }

  async function loadPersistentContent() {
    if (window.location.protocol === 'file:') {
      return false;
    }
    if (!isEditorPreview && window.__VG_CONTENT_PREFETCH) {
      try {
        const prefetched = await window.__VG_CONTENT_PREFETCH;
        window.__VG_CONTENT_PREFETCH = null;
        if (prefetched && prefetched.company && prefetched.blocks && prefetched.categories && prefetched.products) {
          normalizeContentData(prefetched);
          state.content = prefetched;
          writeCachedSiteContent(prefetched);
          return true;
        }
      } catch {
        // Fall through to standard sources
      }
    }
    const sources = ['/api/content', 'data/site-content.json'];
    for (const url of sources) {
      try {
        const resp = await fetch(url, { cache: 'no-store' });
        if (!resp.ok) continue;
        const data = await resp.json();
        if (data && data.company && data.blocks && data.categories && data.products) {
          normalizeContentData(data);
          state.content = data;
          writeCachedSiteContent(data);
          return true;
        }
      } catch {
        // Try next source
      }
    }
    return false;
  }

  function applyCompanySettings() {
    const c = getCompany();
    const fullBrand =
      `${c.name || ''}${c.nameAccent ? ' ' + c.nameAccent : ''}`.replace(/\s+/g, ' ').trim() ||
      'Vanguard Industrial';
    const taglineText = String(c.tagline || '').trim();
    const addressText = String(c.address || '').trim();
    const hoursText = String(c.hours || '').trim();
    const gstinText = String(c.gstin || '').trim();

    if (!isEditorPreview) {
      document.title = taglineText ? `${fullBrand} | ${taglineText}` : `${fullBrand} | Industrial Equipment & MRO`;
    }

    // Brand Logo Image vs SVG Mark
    const logoPairs = [
      { mark: els.headerBrandMark, img: els.headerLogoImg, nameEl: els.headerBrandName, tagEl: els.headerBrandTagline },
      { mark: els.footerBrandMark, img: els.footerLogoImg, nameEl: els.footerBrandName, tagEl: els.footerBrandTagline }
    ];

    logoPairs.forEach((pair) => {
      if (c.logoImage) {
        if (pair.mark) pair.mark.style.display = 'none';
        if (pair.img) {
          pair.img.src = c.logoImage;
          pair.img.alt = `${fullBrand} Logo`;
          pair.img.style.display = 'block';
          pair.img.style.objectPosition = c.logoPosition || '50% 50%';
        }
      } else {
        if (pair.mark) pair.mark.style.display = 'grid';
        if (pair.img) pair.img.style.display = 'none';
      }
      if (pair.nameEl) {
        pair.nameEl.innerHTML = `${escapeHtml(c.name || '')}<span>${escapeHtml(c.nameAccent || '')}</span>`;
      }
      if (pair.tagEl) {
        pair.tagEl.textContent = taglineText;
        pair.tagEl.style.display = taglineText ? '' : 'none';
      }
    });

    // Phones, Emails, Address, Hours, GSTIN
    const cleanTel = String(c.phone || '').replace(/[^\d+]/g, '');
    if (els.utilityPhoneLink) {
      els.utilityPhoneLink.textContent = c.phone ? `Sales Desk: ${c.phone}` : '';
      els.utilityPhoneLink.href = cleanTel ? `tel:${cleanTel}` : '#';
      els.utilityPhoneLink.style.display = c.phone ? '' : 'none';
    }
    if (els.utilityEmailLink) {
      els.utilityEmailLink.textContent = c.email || '';
      els.utilityEmailLink.href = c.email ? `mailto:${c.email}` : '#';
      els.utilityEmailLink.style.display = c.email ? '' : 'none';
    }
    if (els.contactAddressText) {
      els.contactAddressText.textContent = addressText || (isEditorPreview ? '(Click to set address)' : '');
      const addressItem = els.contactAddressText.closest('.contact-detail-item');
      if (addressItem) addressItem.style.display = addressText || isEditorPreview ? '' : 'none';
    }
    if (els.contactPhoneHoursText) {
      const phoneStr = String(c.phone || '').trim();
      const combined = phoneStr && hoursText ? `${phoneStr} (${hoursText})` : phoneStr || hoursText;
      els.contactPhoneHoursText.textContent = combined || (isEditorPreview ? '(Click to set phone)' : '');
      const phoneItem = els.contactPhoneHoursText.closest('.contact-detail-item');
      if (phoneItem) phoneItem.style.display = combined || isEditorPreview ? '' : 'none';
    }
    if (els.contactEmailText) {
      const emailStr = String(c.email || '').trim();
      els.contactEmailText.textContent = emailStr || (isEditorPreview ? '(Click to set email)' : '');
      const emailItem = els.contactEmailText.closest('.contact-detail-item');
      if (emailItem) emailItem.style.display = emailStr || isEditorPreview ? '' : 'none';
    }

    if (els.footerBrandDesc) els.footerBrandDesc.textContent = c.footerDescription || '';
    if (els.footerPhoneLink) {
      els.footerPhoneLink.textContent = c.phone || '';
      els.footerPhoneLink.href = cleanTel ? `tel:${cleanTel}` : '#';
      const phoneLi = els.footerPhoneLink.closest('li');
      if (phoneLi) phoneLi.style.display = c.phone ? '' : 'none';
    }
    if (els.footerEmailLink) {
      els.footerEmailLink.textContent = c.email || '';
      els.footerEmailLink.href = c.email ? `mailto:${c.email}` : '#';
      const emailLi = els.footerEmailLink.closest('li');
      if (emailLi) emailLi.style.display = c.email ? '' : 'none';
    }
    if (els.footerAddressText) {
      els.footerAddressText.textContent = addressText;
      const addrLi = els.footerAddressText.closest('li');
      if (addrLi) addrLi.style.display = addressText ? '' : 'none';
    }
    if (els.footerGstinText) {
      els.footerGstinText.textContent = gstinText ? `GSTIN: ${gstinText}` : '';
      const gstLi = els.footerGstinText.closest('li');
      if (gstLi) gstLi.style.display = gstinText ? '' : 'none';
    }
    if (els.footerCopyright) {
      els.footerCopyright.innerHTML = `&copy; ${new Date().getFullYear()} ${escapeHtml(fullBrand)}. All rights reserved.`;
    }

    // Social Media Links
    if (els.footerSocials) {
      const socials = c.socials || {};
      const entries = [
        { key: 'linkedin', label: 'LinkedIn', url: socials.linkedin },
        { key: 'youtube', label: 'YouTube', url: socials.youtube },
        { key: 'instagram', label: 'Instagram', url: socials.instagram },
        { key: 'facebook', label: 'Facebook', url: socials.facebook }
      ].filter((s) => s.url && s.url.trim());

      els.footerSocials.innerHTML = entries
        .map(
          (s) =>
            `<a href="${escapeHtml(s.url)}" class="footer-social-pill" target="_blank" rel="noopener noreferrer">${escapeHtml(s.label)}</a>`
        )
        .join('');
    }

    // General WhatsApp links (set defaults on all CTAs before applyBlocks)
    const generalMsg = `Hello ${fullBrand} Sales Desk, I would like to discuss B2B industrial equipment pricing and availability.`;
    const generalUrl = buildWhatsAppUrl(generalMsg);
    [els.headerWhatsappBtn, els.heroWhatsappBtn, els.contactDirectWhatsappBtn, els.floatingWhatsappBtn].forEach((btn) => {
      if (btn) btn.href = generalUrl;
    });
  }

  function computeHexLuminance(hex) {
    const clean = String(hex || '').replace('#', '').trim();
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0.05;
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function applyDesignSettings() {
    const d = getDesign();
    const rootStyle = document.documentElement.style;
    const body = document.body;

    // 1. Colors & Light/Dark Polarity
    const setOrClearVar = (name, val) => {
      if (val !== '' && val !== null && val !== undefined) {
        rootStyle.setProperty(name, String(val));
      } else {
        rootStyle.removeProperty(name);
      }
    };

    const isDefaultPalette =
      d.primaryAccent === '#ea580c' &&
      d.pageBgColor === '#060b14' &&
      d.cardBgColor === '#10192b';

    if (!isDefaultPalette) {
      setOrClearVar('--orange-500', d.primaryAccent);
      setOrClearVar('--orange-600', d.primaryAccentHover || d.primaryAccent);
      setOrClearVar('--orange-400', d.primaryAccentHover || d.primaryAccent);
      setOrClearVar('--wa-green', d.whatsappColor);
      setOrClearVar('--bg-page', d.pageBgColor);
      setOrClearVar('--bg-card', d.cardBgColor);
      setOrClearVar('--bg-elevated', d.elevatedBgColor);
      setOrClearVar('--text-primary', d.textPrimaryColor);
      setOrClearVar('--text-muted', d.textMutedColor);
      if (d.borderColor && d.borderColor !== '#243247') {
        setOrClearVar('--border-light', d.borderColor);
        setOrClearVar('--border-mid', d.borderColor);
      } else {
        rootStyle.removeProperty('--border-light');
        rootStyle.removeProperty('--border-mid');
      }
    } else {
      [
        '--orange-500',
        '--orange-600',
        '--orange-400',
        '--wa-green',
        '--bg-page',
        '--bg-card',
        '--bg-elevated',
        '--text-primary',
        '--text-muted',
        '--border-light',
        '--border-mid'
      ].forEach((v) => rootStyle.removeProperty(v));
      if (d.whatsappColor && d.whatsappColor !== '#16a34a') {
        setOrClearVar('--wa-green', d.whatsappColor);
      }
    }

    const lum = computeHexLuminance(d.pageBgColor);
    body.classList.toggle('vg-light-theme', lum > 0.55);
    if (lum > 0.55) {
      setOrClearVar('--white', d.textPrimaryColor || '#0f172a');
      setOrClearVar('--text-secondary', d.textMutedColor || '#334155');
      setOrClearVar('--bg-subtle', d.elevatedBgColor || '#e2e8f0');
      setOrClearVar('--bg-card-hover', d.elevatedBgColor || '#f1f5f9');
    } else {
      ['--white', '--text-secondary', '--bg-subtle', '--bg-card-hover'].forEach((v) =>
        rootStyle.removeProperty(v)
      );
    }

    // 2. Typography & Container
    setOrClearVar('--font-sans', d.fontFamily);
    if (d.baseFontSize && Number(d.baseFontSize) !== 15) {
      setOrClearVar('--vg-base-fs', `${Number(d.baseFontSize)}px`);
      body.classList.add('vg-has-base-font');
    } else {
      rootStyle.removeProperty('--vg-base-fs');
      body.classList.remove('vg-has-base-font');
    }

    if (d.headingWeight && String(d.headingWeight) !== '800') {
      setOrClearVar('--vg-heading-weight', String(d.headingWeight));
      body.classList.add('vg-has-heading-weight');
    } else {
      rootStyle.removeProperty('--vg-heading-weight');
      body.classList.remove('vg-has-heading-weight');
    }

    if (d.containerMaxWidth && Number(d.containerMaxWidth) !== 1320) {
      setOrClearVar('--container-max', `${Number(d.containerMaxWidth)}px`);
    } else {
      rootStyle.removeProperty('--container-max');
    }

    // 3. Global Button Shape, Size, Padding, Border, Shadow, Hover
    const shapeRadii = {
      square: '0px',
      sharp: '4px',
      rounded: '10px',
      soft: '16px',
      pill: '9999px'
    };
    const hasCustomRadius = d.buttonRadius !== '' && d.buttonRadius !== null && d.buttonRadius !== undefined;
    if ((d.buttonShape && d.buttonShape !== 'default') || hasCustomRadius) {
      const rVal =
        d.buttonShape === 'custom' || (d.buttonShape === 'default' && hasCustomRadius)
          ? `${Number(d.buttonRadius) || 0}px`
          : shapeRadii[d.buttonShape] || `${Number(d.buttonRadius) || 10}px`;
      setOrClearVar('--vg-btn-radius', rVal);
      body.classList.add('vg-has-btn-radius');
    } else {
      rootStyle.removeProperty('--vg-btn-radius');
      body.classList.remove('vg-has-btn-radius');
    }

    const sizePresets = {
      xs: { px: 10, py: 6, fs: 12 },
      sm: { px: 14, py: 8, fs: 13 },
      md: { px: 18, py: 11, fs: 14 },
      lg: { px: 24, py: 14, fs: 15.5 },
      xl: { px: 30, py: 17, fs: 17 }
    };
    const sizeSpec = sizePresets[d.buttonSize] || null;
    const hasCustomPx = d.buttonPaddingX !== '' && d.buttonPaddingX !== null && d.buttonPaddingX !== undefined;
    const hasCustomPy = d.buttonPaddingY !== '' && d.buttonPaddingY !== null && d.buttonPaddingY !== undefined;
    if (sizeSpec || hasCustomPx || hasCustomPy) {
      const px = hasCustomPx ? Number(d.buttonPaddingX) : sizeSpec ? sizeSpec.px : 16;
      const py = hasCustomPy ? Number(d.buttonPaddingY) : sizeSpec ? sizeSpec.py : 10;
      setOrClearVar('--vg-btn-px', `${px}px`);
      setOrClearVar('--vg-btn-py', `${py}px`);
      body.classList.add('vg-has-btn-padding');
    } else {
      rootStyle.removeProperty('--vg-btn-px');
      rootStyle.removeProperty('--vg-btn-py');
      body.classList.remove('vg-has-btn-padding');
    }

    const hasCustomBtnFs = d.buttonFontSize !== '' && d.buttonFontSize !== null && d.buttonFontSize !== undefined;
    if (sizeSpec || hasCustomBtnFs) {
      const fs = hasCustomBtnFs ? Number(d.buttonFontSize) : sizeSpec.fs;
      setOrClearVar('--vg-btn-fs', `${fs}px`);
      body.classList.add('vg-has-btn-font');
    } else {
      rootStyle.removeProperty('--vg-btn-fs');
      body.classList.remove('vg-has-btn-font');
    }

    if (d.buttonFontWeight && d.buttonFontWeight !== '') {
      setOrClearVar('--vg-btn-fw', String(d.buttonFontWeight));
      body.classList.add('vg-has-btn-weight');
    } else {
      rootStyle.removeProperty('--vg-btn-fw');
      body.classList.remove('vg-has-btn-weight');
    }

    if (d.buttonTextTransform && d.buttonTextTransform !== 'none') {
      setOrClearVar('--vg-btn-tt', d.buttonTextTransform);
      body.classList.add('vg-has-btn-transform');
    } else {
      rootStyle.removeProperty('--vg-btn-tt');
      body.classList.remove('vg-has-btn-transform');
    }

    if (d.buttonLetterSpacing && Number(d.buttonLetterSpacing) !== 0) {
      setOrClearVar('--vg-btn-ls', `${Number(d.buttonLetterSpacing)}em`);
      body.classList.add('vg-has-btn-tracking');
    } else {
      rootStyle.removeProperty('--vg-btn-ls');
      body.classList.remove('vg-has-btn-tracking');
    }

    if (d.buttonBorderWidth !== '' && d.buttonBorderWidth !== null && d.buttonBorderWidth !== undefined) {
      setOrClearVar('--vg-btn-bw', `${Number(d.buttonBorderWidth)}px`);
      body.classList.add('vg-has-btn-border');
    } else {
      rootStyle.removeProperty('--vg-btn-bw');
      body.classList.remove('vg-has-btn-border');
    }

    const shadowPresets = {
      none: 'none',
      subtle: '0 4px 14px rgba(2, 6, 14, 0.42)',
      glow: '0 6px 22px rgba(249, 115, 22, 0.36)',
      hard: '4px 4px 0 rgba(249, 115, 22, 0.85)'
    };
    if (d.buttonShadow && d.buttonShadow !== 'default' && shadowPresets[d.buttonShadow]) {
      setOrClearVar('--vg-btn-shadow', shadowPresets[d.buttonShadow]);
      body.classList.add('vg-has-btn-shadow');
    } else {
      rootStyle.removeProperty('--vg-btn-shadow');
      body.classList.remove('vg-has-btn-shadow');
    }

    ['none', 'lift', 'scale', 'glow', 'press'].forEach((eff) =>
      body.classList.remove(`vg-btn-hover-${eff}`)
    );
    if (d.buttonHoverEffect && d.buttonHoverEffect !== 'default') {
      body.classList.add(`vg-btn-hover-${d.buttonHoverEffect}`);
    }

    // 4. Cards, Inputs, Section Padding
    if (d.cardRadius !== '' && d.cardRadius !== null && d.cardRadius !== undefined) {
      setOrClearVar('--vg-card-radius', `${Number(d.cardRadius)}px`);
      body.classList.add('vg-has-card-radius');
    } else {
      rootStyle.removeProperty('--vg-card-radius');
      body.classList.remove('vg-has-card-radius');
    }

    if (d.inputRadius !== '' && d.inputRadius !== null && d.inputRadius !== undefined) {
      setOrClearVar('--vg-input-radius', `${Number(d.inputRadius)}px`);
      body.classList.add('vg-has-input-radius');
    } else {
      rootStyle.removeProperty('--vg-input-radius');
      body.classList.remove('vg-has-input-radius');
    }

    if (d.sectionPaddingY !== '' && d.sectionPaddingY !== null && d.sectionPaddingY !== undefined) {
      setOrClearVar('--vg-section-py', `${Number(d.sectionPaddingY)}px`);
      body.classList.add('vg-has-section-py');
    } else {
      rootStyle.removeProperty('--vg-section-py');
      body.classList.remove('vg-has-section-py');
    }

    // 5. Hero Alignment & Sidebar Placement
    const heroBanner = document.querySelector('.hero-banner');
    if (heroBanner) {
      heroBanner.classList.remove('vg-hero-align-center', 'vg-hero-align-right');
      if (d.heroAlignment === 'center' || d.heroAlignment === 'right') {
        heroBanner.classList.add(`vg-hero-align-${d.heroAlignment}`);
      }
    }
    const heroGrid = document.querySelector('.hero-grid');
    if (heroGrid) {
      heroGrid.classList.remove('vg-hero-sidebar-right', 'vg-hero-sidebar-hidden');
      if (d.heroSidebarPosition === 'right') heroGrid.classList.add('vg-hero-sidebar-right');
      else if (d.heroSidebarPosition === 'hidden') heroGrid.classList.add('vg-hero-sidebar-hidden');
    }

    // 6. Categories & Products Grid Columns
    if (els.categoriesGrid) {
      ['vg-cols-2', 'vg-cols-3', 'vg-cols-4', 'vg-cols-5'].forEach((c) =>
        els.categoriesGrid.classList.remove(c)
      );
      if (d.categoriesCols && d.categoriesCols !== 'auto') {
        els.categoriesGrid.classList.add(`vg-cols-${d.categoriesCols}`);
      }
    }
    if (els.productsGrid) {
      ['vg-cols-1', 'vg-cols-2', 'vg-cols-3', 'vg-cols-4'].forEach((c) =>
        els.productsGrid.classList.remove(c)
      );
      if (d.productsCols && d.productsCols !== 'auto') {
        els.productsGrid.classList.add(`vg-cols-${d.productsCols}`);
      }
    }

    // 7. Header Actions Alignment, Order & Visibility
    const headerActions = document.querySelector('.header-actions');
    if (headerActions) {
      headerActions.classList.remove('vg-header-align-left', 'vg-header-align-center', 'vg-header-align-right');
      if (d.headerActionsAlign) {
        headerActions.classList.add(`vg-header-align-${d.headerActionsAlign}`);
      }
    }
    const actionOrder = Array.isArray(d.headerActionsOrder)
      ? d.headerActionsOrder
      : ['rfq', 'whatsapp', 'status', 'login'];
    const hiddenActions = new Set(Array.isArray(d.headerActionsHidden) ? d.headerActionsHidden : []);
    document.querySelectorAll('[data-header-action]').forEach((btn) => {
      const key = btn.getAttribute('data-header-action');
      const idx = actionOrder.indexOf(key);
      btn.style.order = idx !== -1 ? String(idx) : '99';
      btn.classList.toggle('vg-layout-hidden', hiddenActions.has(key));
    });

    // 8. Floating WhatsApp Button Position, Offsets & Size
    if (els.floatingWhatsappBtn) {
      const fBtn = els.floatingWhatsappBtn;
      [
        'vg-float-bottom-right',
        'vg-float-bottom-left',
        'vg-float-top-right',
        'vg-float-top-left',
        'vg-float-hidden',
        'vg-float-sm',
        'vg-float-lg',
        'vg-float-icon-only'
      ].forEach((cls) => fBtn.classList.remove(cls));

      const fPos = d.floatingPosition || 'bottom-right';
      fBtn.classList.add(`vg-float-${fPos}`);
      if (d.floatingSize && d.floatingSize !== 'md') {
        fBtn.classList.add(`vg-float-${d.floatingSize}`);
      }
      fBtn.style.setProperty('--vg-float-x', `${Number(d.floatingOffsetX ?? 22)}px`);
      fBtn.style.setProperty('--vg-float-y', `${Number(d.floatingOffsetY ?? 22)}px`);
    }

    // 9. Page Sections Reordering & Visibility
    const secOrder = Array.isArray(d.sectionOrder)
      ? d.sectionOrder
      : ['hero', 'trust', 'categories', 'products', 'about', 'vision', 'inquiry-status', 'contact'];
    const hiddenSecs = new Set(Array.isArray(d.hiddenSections) ? d.hiddenSections : []);
    document.querySelectorAll('main > section[data-section-key]').forEach((sec) => {
      const sKey = sec.getAttribute('data-section-key');
      const idx = secOrder.indexOf(sKey);
      sec.style.order = idx !== -1 ? String(idx) : '99';
      sec.classList.toggle('vg-layout-hidden', hiddenSecs.has(sKey));
    });

    // 10. Custom Raw CSS Injection
    const styleEl = document.getElementById('vgCustomUserCss');
    if (styleEl) {
      styleEl.textContent = String(d.customCss || '');
    }
  }

  function applyBlocks() {
    const blocks = getBlocks();
    const generalUrl = buildWhatsAppUrl(
      `Hello ${getCompany().name || 'Sales'} Desk, I would like to request a B2B quotation.`
    );
    const btnShapes = {
      square: '0px',
      sharp: '4px',
      rounded: '10px',
      soft: '16px',
      pill: '9999px'
    };
    const btnSizes = {
      xs: '6px 12px',
      sm: '8px 15px',
      md: '11px 20px',
      lg: '14px 26px',
      xl: '17px 32px'
    };
    const btnShadows = {
      none: 'none',
      subtle: '0 4px 14px rgba(2, 6, 14, 0.42)',
      glow: '0 0 22px rgba(249, 115, 22, 0.45)',
      hard: '4px 4px 0 rgba(249, 115, 22, 0.85)'
    };

    document.querySelectorAll('[data-edit-id]').forEach((el) => {
      const id = el.getAttribute('data-edit-id');
      const block = blocks[id];
      if (!block) return;

      // Common Per-Element Visibility & Offset Positioning
      el.classList.toggle('vg-hidden-block', Boolean(block.hidden));
      const ox = Number(block.offsetX) || 0;
      const oy = Number(block.offsetY) || 0;
      if (ox !== 0 || oy !== 0) {
        el.classList.add('vg-has-offset');
        el.style.setProperty('--vg-tx', `${ox}px`);
        el.style.setProperty('--vg-ty', `${oy}px`);
      } else {
        el.classList.remove('vg-has-offset');
        el.style.removeProperty('--vg-tx');
        el.style.removeProperty('--vg-ty');
      }

      if (block.zIndex !== '' && block.zIndex !== null && block.zIndex !== undefined) {
        el.style.zIndex = String(block.zIndex);
      } else {
        el.style.zIndex = '';
      }

      if (block.opacity !== '' && block.opacity !== null && block.opacity !== undefined) {
        el.style.opacity = String(block.opacity);
      } else {
        el.style.opacity = '';
      }

      if (block.type === 'text') {
        if (typeof block.text === 'string') el.textContent = block.text;
        el.style.color = block.color || '';
        el.style.backgroundColor = block.bgColor || '';
        el.style.fontSize = block.fontSize ? `${block.fontSize}px` : '';
        el.style.fontWeight = block.fontWeight || '';
        el.style.textAlign = block.textAlign || '';
        el.style.letterSpacing =
          block.letterSpacing !== '' && block.letterSpacing !== undefined
            ? `${block.letterSpacing}em`
            : '';
        el.style.textTransform = block.textTransform || '';
        el.style.borderRadius =
          block.borderRadius !== '' && block.borderRadius !== undefined
            ? `${block.borderRadius}px`
            : '';
        el.style.padding = block.padding ? String(block.padding) : '';
      } else if (block.type === 'button') {
        const labelSpan = el.querySelector('[data-btn-label]');
        if (typeof block.text === 'string' && block.text.length > 0) {
          if (labelSpan) {
            if (!(el.id === 'openLoginDrawerBtn' && loadBuyerProfile())) {
              labelSpan.textContent = block.text;
            }
          } else {
            el.textContent = block.text;
          }
        }
        if (el.tagName === 'A') {
          if (block.href === 'whatsapp://general') {
            el.setAttribute('href', generalUrl);
          } else if (block.href) {
            el.setAttribute('href', block.href);
          }
        }

        // Colors & Optional Linear Gradient
        el.style.color = block.color || '';
        if (block.bgColor && block.bgGradientEnd) {
          el.style.background = `linear-gradient(135deg, ${block.bgColor}, ${block.bgGradientEnd})`;
        } else if (block.bgColor) {
          el.style.background = block.bgColor;
        } else {
          el.style.background = '';
        }

        // Shape & Border Radius
        if (block.shape === 'custom' && block.borderRadius !== '' && block.borderRadius !== undefined) {
          el.style.borderRadius = `${block.borderRadius}px`;
        } else if (block.shape && btnShapes[block.shape]) {
          el.style.borderRadius = btnShapes[block.shape];
        } else if (block.borderRadius !== '' && block.borderRadius !== undefined) {
          el.style.borderRadius = `${block.borderRadius}px`;
        } else {
          el.style.borderRadius = '';
        }

        // Size & Padding
        const hasPx = block.paddingX !== '' && block.paddingX !== undefined && block.paddingX !== null;
        const hasPy = block.paddingY !== '' && block.paddingY !== undefined && block.paddingY !== null;
        if (hasPx || hasPy) {
          el.style.padding = `${hasPy ? Number(block.paddingY) : 10}px ${hasPx ? Number(block.paddingX) : 18}px`;
        } else if (block.sizePreset && btnSizes[block.sizePreset]) {
          el.style.padding = btnSizes[block.sizePreset];
        } else {
          el.style.padding = '';
        }

        // Width & Align
        if (block.widthMode === 'full') {
          el.style.width = '100%';
          el.style.justifyContent = 'center';
        } else if (block.widthMode === 'custom' && block.customWidth) {
          el.style.width = `${Number(block.customWidth)}px`;
          el.style.justifyContent = 'center';
        } else if (block.widthMode === 'auto') {
          el.style.width = 'auto';
          el.style.justifyContent = '';
        } else {
          el.style.width = '';
          el.style.justifyContent = '';
        }

        if (block.alignSelf === 'left') {
          el.style.alignSelf = 'flex-start';
          el.style.marginRight = 'auto';
          el.style.marginLeft = '0';
        } else if (block.alignSelf === 'center') {
          el.style.alignSelf = 'center';
          el.style.marginLeft = 'auto';
          el.style.marginRight = 'auto';
        } else if (block.alignSelf === 'right') {
          el.style.alignSelf = 'flex-end';
          el.style.marginLeft = 'auto';
          el.style.marginRight = '0';
        } else {
          el.style.alignSelf = '';
          el.style.marginLeft = '';
          el.style.marginRight = '';
        }

        // Order inside flex container (for non-header buttons, or when explicitly set)
        if (!el.hasAttribute('data-header-action')) {
          el.style.order =
            block.order !== '' && block.order !== null && block.order !== undefined
              ? String(block.order)
              : '';
        }

        // Typography
        el.style.fontSize = block.fontSize ? `${block.fontSize}px` : '';
        el.style.fontWeight = block.fontWeight || '';
        el.style.letterSpacing =
          block.letterSpacing !== '' && block.letterSpacing !== undefined
            ? `${block.letterSpacing}em`
            : '';
        el.style.textTransform = block.textTransform || '';

        // Border & Shadow
        if (
          (block.borderWidth !== '' && block.borderWidth !== undefined && block.borderWidth !== null) ||
          block.borderColor
        ) {
          const bw =
            block.borderWidth !== '' && block.borderWidth !== undefined && block.borderWidth !== null
              ? Number(block.borderWidth)
              : 1;
          el.style.border = `${bw}px solid ${block.borderColor || 'rgba(255,255,255,0.28)'}`;
        } else {
          el.style.border = '';
        }
        el.style.boxShadow =
          block.shadow && btnShadows[block.shadow] ? btnShadows[block.shadow] : '';

        // Per-Button Fixed Corner Floating Placement
        if (block.positionMode === 'fixed') {
          el.classList.add('vg-btn-fixed');
          const corner = block.fixedCorner || 'bottom-right';
          const fx = block.fixedOffsetX !== '' && block.fixedOffsetX !== undefined ? Number(block.fixedOffsetX) : 22;
          const fy = block.fixedOffsetY !== '' && block.fixedOffsetY !== undefined ? Number(block.fixedOffsetY) : 22;
          el.style.top = corner.startsWith('top') ? `${fy}px` : 'auto';
          el.style.bottom = corner.startsWith('bottom') ? `${fy}px` : 'auto';
          el.style.left = corner.endsWith('left') ? `${fx}px` : 'auto';
          el.style.right = corner.endsWith('right') ? `${fx}px` : 'auto';
        } else {
          el.classList.remove('vg-btn-fixed');
          el.style.top = '';
          el.style.bottom = '';
          el.style.left = '';
          el.style.right = '';
        }
      } else if (block.type === 'image') {
        if (block.src) el.setAttribute('src', block.src);
        if (typeof block.alt === 'string') el.setAttribute('alt', block.alt);
        el.style.objectPosition = block.objectPosition || '50% 50%';
        el.style.objectFit = block.objectFit || 'cover';
        el.style.borderRadius =
          block.borderRadius !== '' && block.borderRadius !== undefined
            ? `${block.borderRadius}px`
            : '';
      } else if (block.type === 'section') {
        if (block.bgColor && block.bgGradientEnd) {
          el.style.background = `linear-gradient(180deg, ${block.bgColor}, ${block.bgGradientEnd})`;
        } else if (block.bgColor) {
          el.style.background = block.bgColor;
        } else {
          el.style.background = '';
        }
        el.style.color = block.color ? block.color : '';
        el.style.paddingBlock =
          block.paddingY !== '' && block.paddingY !== undefined && block.paddingY !== null
            ? `${Number(block.paddingY)}px`
            : '';
      }
    });
  }

  function hydrateAll() {
    if (state.activeCategory !== 'all' && !getCategories().some((c) => c.id === state.activeCategory)) {
      state.activeCategory = 'all';
    }
    applyDesignSettings();
    applyCompanySettings();
    applyBlocks();
    renderCategoryMenus();
    renderCategoryShowcase();
    renderFilterPills();
    syncRfqWithCatalog();
    renderProducts();
    updateRfqSummaryAndPreview();
    if (isEditorPreview) {
      reapplyEditorSelectionHighlight();
    }
  }

  /* --------------------------------------------------------------------------
     Sticky Header & Mobile Drawer
     -------------------------------------------------------------------------- */
  function initHeaderBehaviors() {
    const onScroll = () => {
      if (window.scrollY > 18) {
        els.siteHeader.classList.add('is-scrolled');
      } else {
        els.siteHeader.classList.remove('is-scrolled');
      }
      updateActiveNavLink();
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    if (els.mobileMenuToggle && els.mobileNavDrawer) {
      els.mobileMenuToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = els.mobileNavDrawer.classList.toggle('is-open');
        els.mobileMenuToggle.setAttribute('aria-expanded', String(isOpen));
      });

      els.mobileNavDrawer.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', () => {
          els.mobileNavDrawer.classList.remove('is-open');
          els.mobileMenuToggle.setAttribute('aria-expanded', 'false');
        });
      });

      document.addEventListener('click', (e) => {
        if (
          els.mobileNavDrawer.classList.contains('is-open') &&
          !els.mobileNavDrawer.contains(e.target) &&
          !els.mobileMenuToggle.contains(e.target)
        ) {
          els.mobileNavDrawer.classList.remove('is-open');
          els.mobileMenuToggle.setAttribute('aria-expanded', 'false');
        }
      });
    }

    if (els.navCategoriesItem && els.navCategoriesTrigger) {
      els.navCategoriesTrigger.addEventListener('click', (e) => {
        if (isEditorPreview) return;
        e.preventDefault();
        els.navCategoriesItem.classList.remove('is-dismissed');
        const isOpen = els.navCategoriesItem.classList.toggle('is-open');
        els.navCategoriesTrigger.setAttribute('aria-expanded', String(isOpen));
      });

      els.navCategoriesItem.addEventListener('mouseleave', () => {
        els.navCategoriesItem.classList.remove('is-dismissed');
      });

      document.addEventListener('click', (e) => {
        if (!els.navCategoriesItem.contains(e.target)) {
          els.navCategoriesItem.classList.remove('is-open');
          els.navCategoriesTrigger.setAttribute('aria-expanded', 'false');
        }
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          els.navCategoriesItem.classList.remove('is-open');
          els.navCategoriesTrigger.setAttribute('aria-expanded', 'false');
          if (els.mobileNavDrawer && els.mobileNavDrawer.classList.contains('is-open')) {
            els.mobileNavDrawer.classList.remove('is-open');
            if (els.mobileMenuToggle) els.mobileMenuToggle.setAttribute('aria-expanded', 'false');
          }
        }
      });
    }
  }

  function updateActiveNavLink() {
    const sectionIds = ['home', 'categories', 'products', 'about', 'vision', 'contact'];
    const scrollPos = window.scrollY + 170;
    let currentId = 'home';

    for (const id of sectionIds) {
      const section = document.getElementById(id);
      if (section && section.offsetTop <= scrollPos) {
        currentId = id;
      }
    }

    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8) {
      currentId = 'contact';
    }

    document.querySelectorAll('.main-nav .nav-link').forEach((link) => {
      const href = link.getAttribute('href');
      link.classList.toggle('is-active', href === `#${currentId}`);
    });
  }

  /* --------------------------------------------------------------------------
     Category Menus & Showcase
     -------------------------------------------------------------------------- */
  function renderCategoryMenus() {
    const cats = getCategories();

    els.headerCategoryDropdown.innerHTML = cats
      .map(
        (cat) => `
      <button type="button" class="dropdown-cat-link" data-cat-id="${escapeHtml(cat.id)}">
        <span>${escapeHtml(cat.name)}</span>
        <span class="dropdown-cat-count">${escapeHtml(cat.countLabel)}</span>
      </button>`
      )
      .join('');

    els.headerCategoryDropdown.querySelectorAll('[data-cat-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (els.navCategoriesItem) {
          els.navCategoriesItem.classList.remove('is-open');
          els.navCategoriesItem.classList.add('is-dismissed');
          if (els.navCategoriesTrigger) els.navCategoriesTrigger.setAttribute('aria-expanded', 'false');
        }
        if (document.activeElement) document.activeElement.blur();
        selectCategory(btn.getAttribute('data-cat-id'), true);
      });
    });

    els.heroSidebarCategories.innerHTML = cats
      .map(
        (cat) => `
      <button type="button" class="sidebar-cat-btn" data-cat-id="${escapeHtml(cat.id)}">
        <span>${escapeHtml(cat.name)}</span>
        <span class="cat-arrow">&rsaquo;</span>
      </button>`
      )
      .join('');

    els.heroSidebarCategories.querySelectorAll('[data-cat-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectCategory(btn.getAttribute('data-cat-id'), true);
      });
    });

    els.footerCategoryLinks.innerHTML = cats
      .slice(0, 6)
      .map(
        (cat) =>
          `<li><a href="#products" data-footer-cat="${escapeHtml(cat.id)}">${escapeHtml(cat.name)}</a></li>`
      )
      .join('');

    els.footerCategoryLinks.querySelectorAll('[data-footer-cat]').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        selectCategory(link.getAttribute('data-footer-cat'), true);
      });
    });

    if (els.inqCategorySelect) {
      els.inqCategorySelect.innerHTML =
        `<option value="General / Multi-Category BOM">General / Multi-Category BOM</option>` +
        cats
          .map((cat) => `<option value="${escapeHtml(cat.name)}">${escapeHtml(cat.name)}</option>`)
          .join('');
    }
  }

  function renderCategoryShowcase() {
    const cats = getCategories();
    els.categoriesGrid.innerHTML = cats
      .map((cat, idx) => {
        const isSelected = state.activeCategory === cat.id;
        const numTag = String(idx + 1).padStart(2, '0');
        return `
        <button type="button" class="category-card bento-fade reveal ${isSelected ? 'is-selected' : ''}" style="--bento-idx: ${idx};" data-cat-card="${escapeHtml(cat.id)}">
          <div>
            <div class="cat-card-top">
              <div class="cat-icon-box">${cat.iconSvg || ''}</div>
              <div class="cat-card-meta-right">
                <span class="cat-index-tag">${numTag}</span>
                <span class="cat-sku-pill">${escapeHtml(cat.countLabel)}</span>
              </div>
            </div>
            <h3 class="cat-card-title" style="margin-top: 14px;">${escapeHtml(cat.name)}</h3>
            <p class="cat-card-desc">${escapeHtml(cat.description)}</p>
          </div>
          <span class="cat-card-cta">Explore Division &rarr;</span>
        </button>`;
      })
      .join('');

    els.categoriesGrid.querySelectorAll('[data-cat-card]').forEach((card) => {
      card.addEventListener('click', () => {
        selectCategory(card.getAttribute('data-cat-card'), true);
      });
    });

    observeDynamicReveals();
  }

  function renderFilterPills() {
    const cats = getCategories();
    const allPill = `<button type="button" class="filter-pill ${state.activeCategory === 'all' ? 'is-active' : ''}" data-filter-cat="all">All Equipment</button>`;
    const catPills = cats
      .map(
        (cat) => `
      <button type="button" class="filter-pill ${state.activeCategory === cat.id ? 'is-active' : ''}" data-filter-cat="${escapeHtml(cat.id)}">
        ${escapeHtml(cat.shortName)}
      </button>`
      )
      .join('');

    els.catalogFilterPills.innerHTML = allPill + catPills;

    els.catalogFilterPills.querySelectorAll('[data-filter-cat]').forEach((pill) => {
      pill.addEventListener('click', () => {
        selectCategory(pill.getAttribute('data-filter-cat'), false);
      });
    });
  }

  /* --------------------------------------------------------------------------
     Product Catalog Filtering, Sorting & Rendering
     -------------------------------------------------------------------------- */
  function getFilteredProducts() {
    const products = getProducts();
    const query = state.searchQuery.trim().toLowerCase();

    const filtered = products.filter((p) => {
      const matchesCat = state.activeCategory === 'all' || p.categoryId === state.activeCategory;
      if (!matchesCat) return false;
      if (!query) return true;

      const specText = (p.shortSpecs || []).map((s) => `${s.key} ${s.val}`).join(' ').toLowerCase();
      const haystack = `${p.name} ${p.sku} ${p.brand} ${p.categoryName} ${p.applications || ''} ${specText}`.toLowerCase();
      return haystack.includes(query);
    });

    if (state.sortBy === 'name-asc') {
      filtered.sort((a, b) => a.name.localeCompare(b.name));
    } else if (state.sortBy === 'sku-asc') {
      filtered.sort((a, b) => a.sku.localeCompare(b.sku));
    }

    return filtered;
  }

  function renderProducts() {
    const list = getFilteredProducts();
    els.catalogResultCount.textContent = state.searchQuery.trim()
      ? `Showing ${list.length} result(s) for "${state.searchQuery.trim()}"`
      : `Showing ${list.length} industrial product(s)`;

    if (list.length === 0) {
      const emptyWaUrl = buildWhatsAppUrl(
        state.searchQuery.trim()
          ? `Hello, I am looking for "${state.searchQuery.trim()}". Please share availability and pricing.`
          : `Hello, I would like to enquire about industrial equipment availability.`
      );
      els.productsGrid.innerHTML = `
        <div class="catalog-empty">
          <h3>No matching industrial equipment found</h3>
          <p>Try clearing your search term or selecting another category, or message our team directly on WhatsApp for custom sourcing.</p>
          <div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap;">
            <button type="button" id="resetFiltersBtn" class="btn-primary-orange">Reset Catalog Filters</button>
            <a href="${escapeHtml(emptyWaUrl)}" class="btn-whatsapp-hero" target="_blank" rel="noopener noreferrer">Enquire on WhatsApp</a>
          </div>
        </div>`;

      const resetBtn = document.getElementById('resetFiltersBtn');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          state.activeCategory = 'all';
          state.searchQuery = '';
          els.productSearchInput.value = '';
          els.searchClearBtn.classList.remove('is-visible');
          renderCategoryShowcase();
          renderFilterPills();
          renderProducts();
        });
      }
      return;
    }

    els.productsGrid.innerHTML = list
      .map((product) => {
        const isInRfq = state.rfqList.some((item) => item.id === product.id);
        const isExpanded = state.expandedSpecs.has(product.id);
        const buyerProfile = loadBuyerProfile();
        const waUrl = buildWhatsAppUrl(buildSingleProductMessage(product, 1, buyerProfile));
        const shortSpecs = product.shortSpecs || [];
        const extraSpecs = Object.entries(product.fullSpecs || {}).slice(0, 3);
        const totalSpecRows = shortSpecs.length + extraSpecs.length;
        const specsHtml = shortSpecs
          .map(
            (s) => `
          <div class="product-spec-row">
            <span class="spec-key">${escapeHtml(s.key)}</span>
            <span class="spec-val">${escapeHtml(s.val)}</span>
          </div>`
          )
          .join('');
        const extraSpecsHtml = extraSpecs
          .map(
            ([k, v]) => `
          <div class="product-spec-row">
            <span class="spec-key">${escapeHtml(k)}</span>
            <span class="spec-val">${escapeHtml(v)}</span>
          </div>`
          )
          .join('');
        const appsHtml = product.applications
          ? `<div class="product-apps-note"><strong>Applications:</strong> ${escapeHtml(product.applications)}</div>`
          : '';
        const panelId = `specs-panel-${escapeHtml(product.id)}`;

        return `
          <article class="product-card" data-product-id="${escapeHtml(product.id)}">
            <div class="product-media">
              <span class="product-badge-top">${escapeHtml(product.badge)}</span>
              <span class="product-badge-bulk">${escapeHtml(product.bulkTag)}</span>
              <img
                src="${escapeHtml(product.image)}"
                alt="${escapeHtml(product.name)}"
                style="object-position: ${escapeHtml(product.imagePosition || '50% 50%')};"
                data-product-edit="${escapeHtml(product.id)}"
                data-product-field="image"
                loading="lazy"
              />
            </div>
            <div class="product-body">
              <div class="product-meta-row">
                <span class="product-brand">${escapeHtml(product.brand)}</span>
                <span class="product-sku">${escapeHtml(product.sku)}</span>
              </div>
              <h3 class="product-title" data-product-edit="${escapeHtml(product.id)}" data-product-field="name">${escapeHtml(product.name)}</h3>

              <div class="product-availability">
                <span class="stock-indicator">${escapeHtml(product.leadTime)}</span>
                <span class="moq-tag">${escapeHtml(product.moq)}</span>
              </div>

              <div class="product-accordion">
                <button
                  type="button"
                  class="product-accordion-trigger"
                  data-toggle-accordion="${escapeHtml(product.id)}"
                  aria-expanded="${isExpanded ? 'true' : 'false'}"
                  aria-controls="${panelId}"
                >
                  <span class="accordion-trigger-left">
                    <span>Specs &amp; Applications</span>
                    <span class="accordion-count-chip">${totalSpecRows}</span>
                  </span>
                  <svg class="accordion-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" aria-hidden="true">
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </button>
                <div class="product-accordion-panel ${isExpanded ? 'is-open' : ''}" id="${panelId}">
                  <div class="product-accordion-inner">
                    <div class="product-specs-list" data-product-edit="${escapeHtml(product.id)}" data-product-field="specs">
                      ${specsHtml}
                      ${extraSpecsHtml}
                      ${appsHtml}
                    </div>
                  </div>
                </div>
              </div>

              <div class="product-actions">
                <div class="product-sub-actions">
                  <button type="button" class="btn-card-outline ${isInRfq ? 'is-added' : ''}" data-toggle-rfq="${escapeHtml(product.id)}">
                    ${isInRfq ? '&#10003; In Bundle' : '+ Bundle SKU'}
                  </button>
                  <button type="button" class="btn-card-outline" data-view-spec="${escapeHtml(product.id)}">Full Specs</button>
                </div>
                <a href="${waUrl}" class="btn-wa-card" data-single-wa="${escapeHtml(product.id)}" target="_blank" rel="noopener noreferrer">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.47 0 .11 5.36.11 11.95c0 2.11.55 4.17 1.6 5.98L0 24l6.23-1.63a11.9 11.9 0 0 0 5.83 1.49h.01c6.59 0 11.95-5.36 11.95-11.95 0-3.19-1.24-6.19-3.5-8.43Z"/>
                  </svg>
                  Enquire on WhatsApp
                </a>
              </div>
            </div>
          </article>`;
      })
      .join('');

    els.productsGrid.querySelectorAll('[data-toggle-accordion]').forEach((trigger) => {
      trigger.addEventListener('click', () => {
        const id = trigger.getAttribute('data-toggle-accordion');
        const panel = trigger.nextElementSibling;
        const nextOpen = !state.expandedSpecs.has(id);
        if (nextOpen) {
          state.expandedSpecs.add(id);
        } else {
          state.expandedSpecs.delete(id);
        }
        trigger.setAttribute('aria-expanded', String(nextOpen));
        if (panel) panel.classList.toggle('is-open', nextOpen);
      });
    });

    els.productsGrid.querySelectorAll('[data-view-spec]').forEach((btn) => {
      btn.addEventListener('click', () => openSpecModal(btn.getAttribute('data-view-spec')));
    });

    els.productsGrid.querySelectorAll('[data-toggle-rfq]').forEach((btn) => {
      btn.addEventListener('click', () => toggleRfqItem(btn.getAttribute('data-toggle-rfq')));
    });

    els.productsGrid.querySelectorAll('[data-single-wa]').forEach((link) => {
      link.addEventListener('click', () => {
        const id = link.getAttribute('data-single-wa');
        const product = getProducts().find((p) => p.id === id);
        if (!product) return;
        const msg = buildSingleProductMessage(product, 1, loadBuyerProfile());
        const url = buildWhatsAppUrl(msg);
        link.href = url;
        recordWhatsappInquiry({
          source: 'product-card',
          category: product.categoryName,
          subject: `${product.name} [${product.sku}]`,
          items: [
            {
              id: product.id,
              sku: product.sku,
              name: product.name,
              categoryName: product.categoryName,
              qty: 1
            }
          ],
          messageText: msg,
          whatsappUrl: url
        });
      });
    });
  }

  /* --------------------------------------------------------------------------
     Search, Spec Modal, RFQ Drawer & Contact Form
     -------------------------------------------------------------------------- */
  function initSearch() {
    const renderDropdown = (query) => {
      const q = query.trim().toLowerCase();
      if (!q) {
        els.searchDropdown.classList.remove('is-open');
        els.searchDropdown.innerHTML = '';
        return;
      }

      const matches = getProducts()
        .filter((p) => `${p.name} ${p.sku} ${p.brand} ${p.categoryName}`.toLowerCase().includes(q))
        .slice(0, 6);

      if (matches.length === 0) {
        const fallbackUrl = buildWhatsAppUrl(`Hello, I am looking for: ${query.trim()}. Please advise availability.`);
        els.searchDropdown.innerHTML = `
          <div class="search-dropdown-header">No direct SKU matches</div>
          <a href="${escapeHtml(fallbackUrl)}" target="_blank" rel="noopener noreferrer" class="search-result-item" id="searchWhatsappFallback">
            <div class="search-result-info">
              <div class="search-result-title">Request "${escapeHtml(query.trim())}" on WhatsApp</div>
              <div class="search-result-meta">Ask our sales engineers for custom sourcing</div>
            </div>
          </a>`;
        els.searchDropdown.classList.add('is-open');
        return;
      }

      els.searchDropdown.innerHTML =
        `<div class="search-dropdown-header">Matching Industrial Equipment (${matches.length})</div>` +
        matches
          .map(
            (p) => `
          <div class="search-result-item" data-search-pick="${escapeHtml(p.id)}">
            <img src="${escapeHtml(p.image)}" alt="" class="search-result-thumb" />
            <div class="search-result-info">
              <div class="search-result-title">${escapeHtml(p.name)}</div>
              <div class="search-result-meta">
                <span class="search-result-sku">${escapeHtml(p.sku)}</span>
                <span>${escapeHtml(p.categoryName)}</span>
              </div>
            </div>
          </div>`
          )
          .join('');

      els.searchDropdown.classList.add('is-open');
      els.searchDropdown.querySelectorAll('[data-search-pick]').forEach((item) => {
        item.addEventListener('click', () => {
          els.searchDropdown.classList.remove('is-open');
          openSpecModal(item.getAttribute('data-search-pick'));
        });
      });
    };

    els.productSearchInput.addEventListener('input', (e) => {
      const val = e.target.value;
      state.searchQuery = val;
      els.searchClearBtn.classList.toggle('is-visible', val.length > 0);
      renderDropdown(val);
      renderProducts();
    });

    els.searchClearBtn.addEventListener('click', () => {
      els.productSearchInput.value = '';
      state.searchQuery = '';
      els.searchClearBtn.classList.remove('is-visible');
      els.searchDropdown.classList.remove('is-open');
      renderProducts();
    });

    els.headerSearchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      state.searchQuery = els.productSearchInput.value;
      els.searchDropdown.classList.remove('is-open');
      renderProducts();
      scrollToCatalog();
    });

    document.addEventListener('click', (e) => {
      if (!els.searchWrap.contains(e.target)) {
        els.searchDropdown.classList.remove('is-open');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        els.searchDropdown.classList.remove('is-open');
      }
    });

    els.catalogSortSelect.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderProducts();
    });
  }

  function openSpecModal(productId) {
    const product = getProducts().find((p) => p.id === productId);
    if (!product) return;

    const specRows = Object.entries(product.fullSpecs || {})
      .map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`)
      .join('');
    const appsText = String(product.applications || '').trim();
    const existingRfq = state.rfqList.find((item) => item.id === product.id);
    const initialQty = existingRfq ? parsePositiveQty(existingRfq.qty) : 1;
    const initialWaUrl = buildWhatsAppUrl(buildSingleProductMessage(product, initialQty));

    els.specModalContent.innerHTML = `
      <div class="modal-image-box">
        <img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" />
      </div>
      <div>
        <div class="product-meta-row">
          <span class="product-brand">${escapeHtml(product.brand)}</span>
          <span class="product-sku">${escapeHtml(product.sku)}</span>
        </div>
        <h2 id="specModalTitle" style="font-size: 1.32rem; font-weight: 800; color: var(--white); margin: 4px 0 8px;">
          ${escapeHtml(product.name)}
        </h2>
        ${
          appsText
            ? `<p style="font-size: 0.84rem; color: var(--text-secondary); margin-bottom: 10px;">
                <strong>Typical Applications:</strong> ${escapeHtml(appsText)}
              </p>`
            : ''
        }

        ${specRows ? `<table class="modal-specs-table"><tbody>${specRows}</tbody></table>` : ''}

        <div class="modal-qty-row">
          <label for="modalQtyInput" style="font-size: 0.82rem; font-weight: 700; color: var(--text-primary);">
            Enquiry Quantity:
          </label>
          <input type="number" id="modalQtyInput" class="modal-qty-input" min="1" value="${initialQty}" />
          <span class="moq-tag">${escapeHtml(product.moq)}</span>
        </div>

        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
          <a href="${escapeHtml(initialWaUrl)}" id="modalWaDirectBtn" class="btn-whatsapp-hero" style="flex: 1; justify-content: center;" target="_blank" rel="noopener noreferrer">
            Send WhatsApp Enquiry
          </a>
          <button type="button" id="modalAddRfqBtn" class="btn-card-outline ${existingRfq ? 'is-added' : ''}" style="padding: 12px 16px;">
            ${existingRfq ? 'Update Bundle ✓' : '+ Add to Bundle'}
          </button>
        </div>
      </div>`;

    const qtyInput = document.getElementById('modalQtyInput');
    const waBtn = document.getElementById('modalWaDirectBtn');
    const addRfqBtn = document.getElementById('modalAddRfqBtn');

    const updateModalWaHref = () => {
      const qty = parsePositiveQty(qtyInput.value);
      waBtn.href = buildWhatsAppUrl(buildSingleProductMessage(product, qty, loadBuyerProfile()));
    };

    qtyInput.addEventListener('input', updateModalWaHref);

    qtyInput.addEventListener('change', () => {
      const qty = parsePositiveQty(qtyInput.value);
      qtyInput.value = String(qty);
      updateModalWaHref();
    });

    waBtn.addEventListener('click', () => {
      const qty = parsePositiveQty(qtyInput.value);
      const msg = buildSingleProductMessage(product, qty, loadBuyerProfile());
      const url = buildWhatsAppUrl(msg);
      waBtn.href = url;
      recordWhatsappInquiry({
        source: 'spec-modal',
        category: product.categoryName,
        subject: `${product.name} [${product.sku}] x ${qty}`,
        items: [
          {
            id: product.id,
            sku: product.sku,
            name: product.name,
            categoryName: product.categoryName,
            qty
          }
        ],
        messageText: msg,
        whatsappUrl: url
      });
    });

    addRfqBtn.addEventListener('click', () => {
      const qty = parsePositiveQty(qtyInput.value);
      qtyInput.value = String(qty);
      addOrUpdateRfqItem(product.id, qty);
      addRfqBtn.textContent = 'Added to Bundle ✓';
      addRfqBtn.classList.add('is-added');
    });

    els.specModalBackdrop.classList.add('is-open');
    document.body.style.overflow = 'hidden';
  }

  function closeSpecModal() {
    els.specModalBackdrop.classList.remove('is-open');
    document.body.style.overflow = '';
  }

  function initSpecModal() {
    els.specModalCloseBtn.addEventListener('click', closeSpecModal);
    els.specModalBackdrop.addEventListener('click', (e) => {
      if (e.target === els.specModalBackdrop) closeSpecModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSpecModal();
        closeRfqDrawer();
        closeStatusDrawer();
        closeLoginDrawer();
      }
    });
  }

  function toggleRfqItem(productId) {
    const idx = state.rfqList.findIndex((i) => i.id === productId);
    if (idx >= 0) state.rfqList.splice(idx, 1);
    else state.rfqList.push({ id: productId, qty: 1 });
    saveRfqList();
    renderProducts();
    renderRfqDrawer();
  }

  function addOrUpdateRfqItem(productId, qty) {
    const existing = state.rfqList.find((i) => i.id === productId);
    if (existing) existing.qty = qty;
    else state.rfqList.push({ id: productId, qty });
    saveRfqList();
    renderProducts();
    renderRfqDrawer();
  }

  function getBundleDraftPayload(refId = '') {
    const products = getProducts();
    const items = state.rfqList
      .map((entry) => {
        const product = products.find((p) => p.id === entry.id);
        if (!product) return null;
        return {
          id: product.id,
          sku: product.sku,
          name: product.name,
          categoryName: product.categoryName,
          qty: parsePositiveQty(entry.qty)
        };
      })
      .filter(Boolean);

    const contactName = (els.rfqContactName && els.rfqContactName.value || '').trim();
    const company = (els.rfqCompanyName && els.rfqCompanyName.value || '').trim();
    const phone = (els.rfqBuyerPhone && els.rfqBuyerPhone.value || '').trim();
    const notes = (els.rfqNotes && els.rfqNotes.value || '').trim();
    const compName = [getCompany().name, getCompany().nameAccent]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .join(' ');

    const totalSkus = items.length;
    const totalUnits = items.reduce((acc, it) => acc + it.qty, 0);

    const lines = [`Hello ${compName || 'Sales'} Team,`];
    if (refId) lines.push(`Quote Reference: ${refId}`);
    if (company) lines.push(`Company / Plant: ${company}`);
    if (contactName) lines.push(`Contact Person: ${contactName}`);
    if (phone) lines.push(`Phone / WhatsApp: ${phone}`);

    if (items.length === 0) {
      lines.push('I would like to request a B2B industrial catalog quotation.');
    } else {
      lines.push(`B2B Bundled Quote Request (${totalSkus} SKU${totalSkus === 1 ? '' : 's'}, ${totalUnits} Total Units):`);
      items.forEach((it, idx) => {
        lines.push(`${idx + 1}. ${it.name} [${it.sku}] — Qty: ${it.qty}`);
      });
    }
    if (notes) lines.push(`Delivery / Notes: ${notes}`);
    lines.push('Kindly share GST proforma invoice, bulk pricing, and dispatch timeline.');

    const messageText = lines.join('\n');
    return {
      items,
      totalSkus,
      totalUnits,
      buyer: { name: contactName, company, phone, notes },
      messageText,
      whatsappUrl: buildWhatsAppUrl(messageText)
    };
  }

  function updateRfqSummaryAndPreview() {
    const bundle = getBundleDraftPayload();
    if (els.rfqSummarySkus) {
      els.rfqSummarySkus.textContent = `${bundle.totalSkus} SKU${bundle.totalSkus === 1 ? '' : 's'} selected`;
    }
    if (els.rfqSummaryUnits) {
      els.rfqSummaryUnits.textContent = `${bundle.totalUnits} Total Unit${bundle.totalUnits === 1 ? '' : 's'}`;
    }
    if (els.clearRfqBtn) {
      els.clearRfqBtn.style.display = bundle.totalSkus > 0 ? '' : 'none';
    }
    if (els.rfqMessagePreview) {
      els.rfqMessagePreview.textContent = bundle.messageText;
    }
  }

  function renderRfqDrawer() {
    if (state.rfqList.length === 0) {
      els.rfqDrawerBody.innerHTML = `
        <div style="text-align: center; padding: 38px 16px; color: var(--text-secondary);">
          <p style="font-weight: 700; color: var(--white); margin-bottom: 6px;">Your Quote Bundle is empty</p>
          <p style="font-size: 0.85rem;">Click <strong>+ Bundle SKU</strong> on any product card to bundle multiple SKUs into one pre-populated WhatsApp inquiry.</p>
        </div>`;
      updateRfqSummaryAndPreview();
      return;
    }

    const products = getProducts();
    els.rfqDrawerBody.innerHTML = state.rfqList
      .map((entry) => {
        const product = products.find((p) => p.id === entry.id);
        if (!product) return '';
        return `
          <div class="rfq-item-row" data-rfq-row="${escapeHtml(product.id)}">
            <img src="${escapeHtml(product.image)}" alt="" />
            <div class="rfq-item-info">
              <div class="rfq-item-title">${escapeHtml(product.name)}</div>
              <div class="rfq-item-sku">${escapeHtml(product.sku)} &bull; ${escapeHtml(product.categoryName)}</div>
              <div class="rfq-qty-ctrl">
                <div class="rfq-qty-stepper">
                  <button type="button" class="rfq-step-btn" data-rfq-step="-1" data-rfq-id="${escapeHtml(product.id)}" aria-label="Decrease quantity">&minus;</button>
                  <input type="number" min="1" value="${entry.qty}" data-rfq-qty="${escapeHtml(product.id)}" aria-label="Quantity for ${escapeHtml(product.sku)}" />
                  <button type="button" class="rfq-step-btn" data-rfq-step="1" data-rfq-id="${escapeHtml(product.id)}" aria-label="Increase quantity">+</button>
                </div>
                <button type="button" data-rfq-remove="${escapeHtml(product.id)}" style="font-size: 0.74rem; color: #f87171; font-weight: 600; margin-left: auto;">Remove</button>
              </div>
            </div>
          </div>`;
      })
      .join('');

    els.rfqDrawerBody.querySelectorAll('[data-rfq-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-rfq-id');
        const delta = parseInt(btn.getAttribute('data-rfq-step'), 10) || 0;
        const item = state.rfqList.find((i) => i.id === id);
        if (!item) return;
        item.qty = Math.max(1, parsePositiveQty(item.qty) + delta);
        saveRfqList();
        const inp = els.rfqDrawerBody.querySelector(`[data-rfq-qty="${CSS.escape(id)}"]`);
        if (inp) inp.value = String(item.qty);
        updateRfqSummaryAndPreview();
      });
    });

    els.rfqDrawerBody.querySelectorAll('[data-rfq-qty]').forEach((input) => {
      input.addEventListener('input', () => {
        const id = input.getAttribute('data-rfq-qty');
        const val = parsePositiveQty(input.value);
        const item = state.rfqList.find((i) => i.id === id);
        if (item) {
          item.qty = val;
          saveRfqList();
          updateRfqSummaryAndPreview();
        }
      });
      input.addEventListener('change', () => {
        const id = input.getAttribute('data-rfq-qty');
        const val = parsePositiveQty(input.value);
        input.value = String(val);
        const item = state.rfqList.find((i) => i.id === id);
        if (item) {
          item.qty = val;
          saveRfqList();
          updateRfqSummaryAndPreview();
        }
      });
    });

    els.rfqDrawerBody.querySelectorAll('[data-rfq-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-rfq-remove');
        state.rfqList = state.rfqList.filter((i) => i.id !== id);
        saveRfqList();
        renderProducts();
        renderRfqDrawer();
      });
    });

    updateRfqSummaryAndPreview();
  }

  function openRfqDrawer() {
    if (els.rfqDrawerFeedback) {
      els.rfqDrawerFeedback.className = 'form-feedback';
      els.rfqDrawerFeedback.textContent = '';
    }
    renderRfqDrawer();
    els.rfqDrawerBackdrop.classList.add('is-open');
    document.body.style.overflow = 'hidden';
  }

  function closeRfqDrawer() {
    els.rfqDrawerBackdrop.classList.remove('is-open');
    document.body.style.overflow = '';
  }

  function initRfqDrawer() {
    updateRfqBadge();
    els.openRfqDrawerBtn.addEventListener('click', openRfqDrawer);
    els.rfqDrawerCloseBtn.addEventListener('click', closeRfqDrawer);
    els.rfqDrawerBackdrop.addEventListener('click', (e) => {
      if (e.target === els.rfqDrawerBackdrop) closeRfqDrawer();
    });

    if (els.clearRfqBtn) {
      els.clearRfqBtn.addEventListener('click', () => {
        state.rfqList = [];
        saveRfqList();
        renderProducts();
        renderRfqDrawer();
      });
    }

    [els.rfqContactName, els.rfqCompanyName, els.rfqBuyerPhone, els.rfqNotes].forEach((inp) => {
      if (inp) inp.addEventListener('input', updateRfqSummaryAndPreview);
    });

    if (els.copyRfqMsgBtn) {
      els.copyRfqMsgBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const text = getBundleDraftPayload().messageText;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => {
            els.copyRfqMsgBtn.textContent = 'Copied!';
            setTimeout(() => {
              els.copyRfqMsgBtn.textContent = 'Copy';
            }, 1500);
          }).catch(() => {});
        }
      });
    }

    els.sendBatchWhatsappBtn.addEventListener('click', () => {
      const refId = generateInquiryId();
      const bundle = getBundleDraftPayload(refId);
      const subject =
        bundle.totalSkus > 0
          ? `Bundled Quote (${bundle.totalSkus} SKU${bundle.totalSkus === 1 ? '' : 's'}, ${bundle.totalUnits} Units)`
          : 'General Quote Bundle Inquiry';

      recordWhatsappInquiry({
        id: refId,
        source: 'quote-drawer',
        category: bundle.items.map((it) => it.categoryName).filter(Boolean).slice(0, 2).join(', '),
        subject,
        buyer: bundle.buyer,
        items: bundle.items,
        messageText: bundle.messageText,
        whatsappUrl: bundle.whatsappUrl
      });

      window.open(bundle.whatsappUrl, '_blank', 'noopener,noreferrer');

      if (els.rfqDrawerFeedback) {
        els.rfqDrawerFeedback.className = 'form-feedback is-success';
        els.rfqDrawerFeedback.innerHTML =
          `Quote <strong>${escapeHtml(refId)}</strong> prepared! Status: <strong>Submitted</strong> &bull; <button type="button" id="closeRfqToTrackLink" style="text-decoration: underline; color:#86efac; font-weight:700; cursor:pointer;">Track Status &rarr;</button> &bull; <a href="${escapeHtml(bundle.whatsappUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration: underline;">Open WhatsApp &rarr;</a>`;
        const link = document.getElementById('closeRfqToTrackLink');
        if (link) {
          link.addEventListener('click', () => {
            closeRfqDrawer();
            openStatusDrawer();
          });
        }
      }
    });
  }

  function initContactForm() {
    if (!els.corporateEnquiryForm) return;

    els.corporateEnquiryForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('inqName').value.trim();
      const company = document.getElementById('inqCompany').value.trim();
      const phone = document.getElementById('inqPhone').value.trim();
      const category = document.getElementById('inqCategory').value;
      const details = document.getElementById('inqMessage').value.trim();

      if (!name || !company || !phone || !details) {
        els.contactFormFeedback.classList.remove('is-success');
        els.contactFormFeedback.classList.add('is-error');
        els.contactFormFeedback.textContent = 'Please complete all required fields before sending your enquiry.';
        return;
      }

      const refId = generateInquiryId();
      const waMessage = [
        `New Corporate B2B Enquiry (${refId})`,
        `• Contact Name: ${name}`,
        `• Company: ${company}`,
        `• Phone: ${phone}`,
        `• Division: ${category}`,
        `• Requirement: ${details}`
      ].join('\n');

      const url = buildWhatsAppUrl(waMessage);
      recordWhatsappInquiry({
        id: refId,
        source: 'contact-form',
        category,
        subject: `Corporate Enquiry: ${category}`,
        buyer: { name, company, phone, notes: details },
        items: [],
        messageText: waMessage,
        whatsappUrl: url
      });

      window.open(url, '_blank', 'noopener,noreferrer');

      els.contactFormFeedback.classList.remove('is-error');
      els.contactFormFeedback.innerHTML =
        `Your enquiry (<strong>${escapeHtml(refId)}</strong> &bull; Status: Submitted) is formatted for WhatsApp! <a href="#inquiry-status" style="text-decoration: underline;">Track Status &darr;</a> &bull; <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="text-decoration: underline;">Open WhatsApp &rarr;</a>`;
      els.contactFormFeedback.classList.add('is-success');
    });
  }

  function initGeneralWhatsappLogging() {
    const ctas = [
      { el: els.headerWhatsappBtn, source: 'header-whatsapp' },
      { el: els.heroWhatsappBtn, source: 'hero-whatsapp' },
      { el: els.contactDirectWhatsappBtn, source: 'contact-direct-whatsapp' },
      { el: els.floatingWhatsappBtn, source: 'floating-whatsapp' }
    ];
    ctas.forEach(({ el, source }) => {
      if (!el) return;
      el.addEventListener('click', () => {
        if (isEditorPreview) return;
        const fullBrand = `${getCompany().name || ''} ${getCompany().nameAccent || ''}`.replace(/\s+/g, ' ').trim();
        const msg = `Hello ${fullBrand || 'Sales'} Desk, I would like to discuss B2B industrial equipment pricing and availability.`;
        recordWhatsappInquiry({
          source,
          subject: `Direct WhatsApp (${source.replace('-whatsapp', '')})`,
          messageText: msg,
          whatsappUrl: el.href || buildWhatsAppUrl(msg)
        });
      });
    });
  }

  /* --------------------------------------------------------------------------
     Right-Side Login Drawer (B2B Buyer Profile)
     -------------------------------------------------------------------------- */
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

  function applyBuyerAutoFill(profile, forceOverwrite = false) {
    if (!profile) return;
    if (els.rfqContactName && (forceOverwrite || !els.rfqContactName.value.trim())) {
      els.rfqContactName.value = profile.name || '';
    }
    if (els.rfqCompanyName && (forceOverwrite || !els.rfqCompanyName.value.trim())) {
      els.rfqCompanyName.value = profile.company || '';
    }
    if (els.rfqBuyerPhone && (forceOverwrite || !els.rfqBuyerPhone.value.trim())) {
      els.rfqBuyerPhone.value = profile.phone || '';
    }
    const inqName = document.getElementById('inqName');
    const inqCompany = document.getElementById('inqCompany');
    const inqPhone = document.getElementById('inqPhone');
    if (inqName && (forceOverwrite || !inqName.value.trim())) inqName.value = profile.name || '';
    if (inqCompany && (forceOverwrite || !inqCompany.value.trim())) inqCompany.value = profile.company || '';
    if (inqPhone && (forceOverwrite || !inqPhone.value.trim())) inqPhone.value = profile.phone || '';
    updateRfqSummaryAndPreview();
  }

  function refreshLoginUiState(forceAutofill = false) {
    const buyer = loadBuyerProfile();
    if (buyer) applyBuyerAutoFill(buyer, forceAutofill);

    if (els.drawerBuyerActiveCard && els.drawerBuyerForm) {
      if (buyer) {
        els.drawerBuyerForm.style.display = 'none';
        if (els.drawerEditProfileForm) els.drawerEditProfileForm.style.display = 'none';
        els.drawerBuyerActiveCard.style.display = 'block';
        if (els.drawerBuyerActiveName) els.drawerBuyerActiveName.textContent = buyer.name;
        if (els.drawerBuyerInfoRows) {
          const tenure = buyer.connectedSince ? calculateClientTenure(buyer.connectedSince) : null;
          els.drawerBuyerInfoRows.innerHTML = `
            <div><span>Full Name</span><strong>${escapeHtml(buyer.name || '-')}</strong></div>
            <div><span>Company / Plant</span><strong>${escapeHtml(buyer.company || '-')}</strong></div>
            <div><span>Phone / WhatsApp</span><strong>${escapeHtml(buyer.phone || '-')}</strong></div>
            <div><span>Work Email</span><strong>${escapeHtml(buyer.email || 'Not added')}</strong></div>
            <div><span>Account Tier</span><strong>${escapeHtml(formatPublicCustomerCategory(buyer.customerCategory || 'new-customer'))}</strong></div>
            ${tenure ? `<div><span>Connected Tenure</span><strong>${escapeHtml(tenure.formatted)}</strong></div>` : ''}
          `;
        }
      } else {
        els.drawerBuyerForm.style.display = 'block';
        els.drawerBuyerActiveCard.style.display = 'none';
        if (els.drawerEditProfileForm) els.drawerEditProfileForm.style.display = 'none';
      }
    }

    if (els.openLoginDrawerBtn && els.headerLoginLabel) {
      if (buyer) {
        els.openLoginDrawerBtn.classList.add('is-signed-in');
        const firstName = buyer.name.trim().split(/\s+/)[0] || 'Account';
        els.headerLoginLabel.textContent = firstName.length > 11 ? `${firstName.slice(0, 10)}…` : firstName;
      } else {
        els.openLoginDrawerBtn.classList.remove('is-signed-in');
        els.headerLoginLabel.textContent = 'Login';
      }
    }
  }

  function openLoginDrawer() {
    if (!els.loginDrawerBackdrop) return;
    refreshLoginUiState();
    els.loginDrawerBackdrop.classList.add('is-open');
    document.body.style.overflow = 'hidden';
  }

  function closeLoginDrawer() {
    if (!els.loginDrawerBackdrop) return;
    els.loginDrawerBackdrop.classList.remove('is-open');
    document.body.style.overflow = '';
  }

  function initLoginDrawer() {
    if (!els.loginDrawerBackdrop) return;

    if (els.openLoginDrawerBtn) {
      els.openLoginDrawerBtn.addEventListener('click', openLoginDrawer);
    }
    if (els.mobileLoginTriggerBtn) {
      els.mobileLoginTriggerBtn.addEventListener('click', () => {
        if (els.mobileNavDrawer) els.mobileNavDrawer.classList.remove('is-open');
        if (els.mobileMenuToggle) els.mobileMenuToggle.setAttribute('aria-expanded', 'false');
        openLoginDrawer();
      });
    }
    if (els.loginDrawerCloseBtn) {
      els.loginDrawerCloseBtn.addEventListener('click', closeLoginDrawer);
    }
    els.loginDrawerBackdrop.addEventListener('click', (e) => {
      if (e.target === els.loginDrawerBackdrop) closeLoginDrawer();
    });

    if (els.drawerBuyerForm) {
      els.drawerBuyerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('drawerBuyerName').value.trim();
        const company = document.getElementById('drawerBuyerCompany').value.trim();
        const phone = document.getElementById('drawerBuyerPhone').value.trim();
        const email = document.getElementById('drawerBuyerEmail').value.trim();

        if (!name || !company || !phone) {
          if (els.drawerBuyerFeedback) {
            els.drawerBuyerFeedback.className = 'form-feedback is-error';
            els.drawerBuyerFeedback.textContent = 'Please complete your name, company, and phone number.';
          }
          return;
        }

        const buyerProfile = { name, company, phone, email, signedInAt: new Date().toISOString() };
        try {
          localStorage.setItem(BUYER_STORAGE_KEY, JSON.stringify(buyerProfile));
        } catch {}
        if (els.drawerBuyerFeedback) {
          els.drawerBuyerFeedback.className = 'form-feedback is-success';
          els.drawerBuyerFeedback.textContent = 'Signed in! Login information active.';
        }
        refreshLoginUiState(true);
        await syncBuyerToServer(buyerProfile, { source: 'header-drawer' });
        refreshLoginUiState(true);
        refreshPublicInquiryStatuses();
      });
    }

    if (els.drawerEditProfileBtn) {
      els.drawerEditProfileBtn.addEventListener('click', () => {
        const cur = loadBuyerProfile();
        if (!cur || !els.drawerEditProfileForm) return;
        if (els.editBuyerName) els.editBuyerName.value = cur.name || '';
        if (els.editBuyerCompany) els.editBuyerCompany.value = cur.company || '';
        if (els.editBuyerPhone) els.editBuyerPhone.value = cur.phone || '';
        if (els.editBuyerEmail) els.editBuyerEmail.value = cur.email || '';
        if (els.drawerEditFeedback) {
          els.drawerEditFeedback.className = 'form-feedback';
          els.drawerEditFeedback.textContent = '';
        }
        els.drawerBuyerActiveCard.style.display = 'none';
        els.drawerEditProfileForm.style.display = 'block';
      });
    }

    if (els.drawerCancelEditBtn) {
      els.drawerCancelEditBtn.addEventListener('click', () => {
        if (els.drawerEditProfileForm) els.drawerEditProfileForm.style.display = 'none';
        if (els.drawerBuyerActiveCard) els.drawerBuyerActiveCard.style.display = 'block';
      });
    }

    if (els.drawerEditProfileForm) {
      els.drawerEditProfileForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const prev = loadBuyerProfile() || {};
        const name = els.editBuyerName ? els.editBuyerName.value.trim() : '';
        const company = els.editBuyerCompany ? els.editBuyerCompany.value.trim() : '';
        const phone = els.editBuyerPhone ? els.editBuyerPhone.value.trim() : '';
        const email = els.editBuyerEmail ? els.editBuyerEmail.value.trim() : '';

        if (!name || !company || !phone) {
          if (els.drawerEditFeedback) {
            els.drawerEditFeedback.className = 'form-feedback is-error';
            els.drawerEditFeedback.textContent = 'Name, company, and phone are required.';
          }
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
        try {
          localStorage.setItem(BUYER_STORAGE_KEY, JSON.stringify(updated));
        } catch {}

        await syncBuyerToServer(updated, {
          id: prev.customerId || '',
          previousPhone: prev.phone || '',
          previousEmail: prev.email || '',
          isProfileUpdate: true,
          source: 'header-drawer-edit'
        });

        refreshLoginUiState(true);
        if (els.drawerBuyerFeedbackTop) {
          els.drawerBuyerFeedbackTop.className = 'form-feedback is-success';
          els.drawerBuyerFeedbackTop.textContent = 'Login information updated & synced!';
          setTimeout(() => {
            if (els.drawerBuyerFeedbackTop) {
              els.drawerBuyerFeedbackTop.className = 'form-feedback';
              els.drawerBuyerFeedbackTop.textContent = '';
            }
          }, 3500);
        }
        refreshPublicInquiryStatuses();
      });
    }

    if (els.drawerTrackStatusBtn) {
      els.drawerTrackStatusBtn.addEventListener('click', () => {
        closeLoginDrawer();
        openStatusDrawer();
      });
    }

    if (els.drawerBuyerSignOutBtn) {
      els.drawerBuyerSignOutBtn.addEventListener('click', () => {
        try {
          localStorage.removeItem(BUYER_STORAGE_KEY);
        } catch {}
        if (els.drawerBuyerFeedback) {
          els.drawerBuyerFeedback.className = 'form-feedback';
          els.drawerBuyerFeedback.textContent = '';
        }
        refreshLoginUiState();
        refreshPublicInquiryStatuses();
      });
    }

    refreshLoginUiState();
  }

  /* --------------------------------------------------------------------------
     Right-Side Slide-Out Inquiry Status Drawer
     -------------------------------------------------------------------------- */
  function openStatusDrawer() {
    if (!els.statusDrawerBackdrop) return;
    els.statusDrawerBackdrop.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    refreshPublicInquiryStatuses(els.drawerStatusLookupInput ? els.drawerStatusLookupInput.value : '', 'drawer');
  }

  function closeStatusDrawer() {
    if (!els.statusDrawerBackdrop) return;
    els.statusDrawerBackdrop.classList.remove('is-open');
    document.body.style.overflow = '';
  }

  function initStatusDrawer() {
    if (!els.statusDrawerBackdrop) return;

    if (els.openStatusDrawerBtn) {
      els.openStatusDrawerBtn.addEventListener('click', openStatusDrawer);
    }
    if (els.mobileStatusTriggerBtn) {
      els.mobileStatusTriggerBtn.addEventListener('click', () => {
        if (els.mobileNavDrawer) els.mobileNavDrawer.classList.remove('is-open');
        if (els.mobileMenuToggle) els.mobileMenuToggle.setAttribute('aria-expanded', 'false');
        openStatusDrawer();
      });
    }
    if (els.statusDrawerCloseBtn) {
      els.statusDrawerCloseBtn.addEventListener('click', closeStatusDrawer);
    }
    els.statusDrawerBackdrop.addEventListener('click', (e) => {
      if (e.target === els.statusDrawerBackdrop) closeStatusDrawer();
    });

    if (els.drawerStatusLookupForm) {
      els.drawerStatusLookupForm.addEventListener('submit', (e) => {
        e.preventDefault();
        refreshPublicInquiryStatuses(
          els.drawerStatusLookupInput ? els.drawerStatusLookupInput.value : '',
          'drawer'
        );
      });
    }

    if (els.drawerStatusRefreshBtn) {
      els.drawerStatusRefreshBtn.addEventListener('click', () => {
        if (els.drawerStatusLookupInput) els.drawerStatusLookupInput.value = '';
        refreshPublicInquiryStatuses('', 'drawer');
      });
    }

    [els.drawerJumpToStatusSection, els.drawerFooterJumpStatus].forEach((link) => {
      if (link) {
        link.addEventListener('click', closeStatusDrawer);
      }
    });
  }

  function initImageFallbacks() {
    document.addEventListener(
      'error',
      (e) => {
        const img = e.target;
        if (!(img instanceof HTMLImageElement)) return;
        if (img.dataset.fallbackApplied) return;
        if (
          img.closest('.product-media') ||
          img.closest('.modal-image-box') ||
          img.closest('.search-result-item') ||
          img.closest('.rfq-item-row')
        ) {
          img.dataset.fallbackApplied = '1';
          img.src = IMAGE_FALLBACK_SRC;
        }
      },
      true
    );
  }

  let revealObserver = null;
  const supportsViewTimeline =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('animation-timeline', 'view()');

  function revealVisibleInViewport() {
    const vh = window.innerHeight || document.documentElement.clientHeight;
    document.querySelectorAll('.reveal:not(.is-visible)').forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top <= vh + 40) {
        el.classList.add('is-visible');
      }
    });
  }

  function observeDynamicReveals() {
    const revealEls = Array.from(document.querySelectorAll('.reveal'));
    if (isEditorPreview || !('IntersectionObserver' in window)) {
      revealEls.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    revealEls.forEach((el) => {
      if (supportsViewTimeline && el.classList.contains('bento-fade')) {
        el.classList.add('is-visible');
        return;
      }
      if (!el.classList.contains('is-visible') && revealObserver) {
        revealObserver.observe(el);
      }
    });
    revealVisibleInViewport();
  }

  function initRevealAnimations() {
    if (!supportsViewTimeline) {
      document.documentElement.classList.add('no-view-timeline');
    }
    if (isEditorPreview || !('IntersectionObserver' in window)) {
      document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'));
      return;
    }

    document.documentElement.classList.add('js-reveal');

    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight) {
            entry.target.classList.add('is-visible');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.02, rootMargin: '0px 0px -10px 0px' }
    );

    observeDynamicReveals();
    window.addEventListener('scroll', revealVisibleInViewport, { passive: true });
    setTimeout(revealVisibleInViewport, 600);
  }

  /* --------------------------------------------------------------------------
     Sandboxed Iframe Visual Editor Bridge (ONLY active inside admin.html)
     -------------------------------------------------------------------------- */
  function reapplyEditorSelectionHighlight() {
    document.querySelectorAll('.vg-editor-selected').forEach((el) => el.classList.remove('vg-editor-selected'));
    if (!state.selectedEditorTarget) return;

    const sel = state.selectedEditorTarget;
    let targetEl = null;
    if (sel.kind === 'block') {
      targetEl = document.querySelector(`[data-edit-id="${CSS.escape(sel.id)}"]`);
    } else if (sel.kind === 'company') {
      targetEl = document.querySelector(`[data-edit-company="${CSS.escape(sel.field)}"]`);
    } else if (sel.kind === 'product') {
      targetEl = document.querySelector(
        `[data-product-edit="${CSS.escape(sel.productId)}"][data-product-field="${CSS.escape(sel.field)}"]`
      );
    }
    if (targetEl) targetEl.classList.add('vg-editor-selected');
  }

  function initEditorBridge() {
    if (!isEditorPreview) return;

    document.body.classList.add('is-editor-preview');

    // Intercept clicks inside preview so navigation/links don't leave the editor
    document.addEventListener(
      'click',
      (e) => {
        // Allow interactive UI controls inside preview (mobile menu toggle, dropdown categories, filter pills, accordions)
        if (
          e.target.closest('#mobileMenuToggle') ||
          e.target.closest('.dropdown-cat-link') ||
          e.target.closest('.filter-pill') ||
          e.target.closest('.sidebar-cat-btn') ||
          e.target.closest('.product-accordion-trigger')
        ) {
          return;
        }

        // Allow menu section links to jump to their section smoothly while also selecting for editing
        const navAnchor = e.target.closest('.main-nav a, .mobile-nav-links a');
        if (navAnchor) {
          const href = navAnchor.getAttribute('href');
          if (href && href.startsWith('#')) {
            const dest = document.querySelector(href);
            if (dest) dest.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }

        const productTarget = e.target.closest('[data-product-edit]');
        const companyTarget = e.target.closest('[data-edit-company]');
        const blockTarget = e.target.closest('[data-edit-id]');

        const target = productTarget || companyTarget || blockTarget;
        if (!target) {
          // Prevent external anchor navigation while editing
          if (e.target.closest('a')) e.preventDefault();
          return;
        }

        e.preventDefault();
        e.stopPropagation();

        if (productTarget) {
          state.selectedEditorTarget = {
            kind: 'product',
            productId: productTarget.getAttribute('data-product-edit'),
            field: productTarget.getAttribute('data-product-field')
          };
        } else if (companyTarget) {
          state.selectedEditorTarget = {
            kind: 'company',
            field: companyTarget.getAttribute('data-edit-company'),
            label: companyTarget.getAttribute('data-edit-label') || 'Company Settings'
          };
        } else if (blockTarget) {
          state.selectedEditorTarget = {
            kind: 'block',
            id: blockTarget.getAttribute('data-edit-id'),
            label: blockTarget.getAttribute('data-edit-label') || blockTarget.getAttribute('data-edit-id')
          };
        }

        reapplyEditorSelectionHighlight();
        window.parent.postMessage(
          { type: 'VG_EDITOR_SELECT', payload: state.selectedEditorTarget },
          window.location.origin
        );
      },
      true
    );

    window.addEventListener('message', (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || !msg.type) return;

      if (msg.type === 'VG_EDITOR_APPLY_CONTENT' && msg.content) {
        state.content = normalizeContentData(msg.content);
        hydrateAll();
      } else if (msg.type === 'VG_EDITOR_HIGHLIGHT') {
        state.selectedEditorTarget = msg.target || null;
        reapplyEditorSelectionHighlight();
      } else if (msg.type === 'VG_EDITOR_SCROLL_TO' && msg.selector) {
        const el = document.querySelector(msg.selector);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });

    window.parent.postMessage({ type: 'VG_EDITOR_READY' }, window.location.origin);
  }

  /* --------------------------------------------------------------------------
     Bootstrap
     -------------------------------------------------------------------------- */
  async function init() {
    initImageFallbacks();
    initHeaderBehaviors();
    initSearch();
    initSpecModal();
    initRfqDrawer();
    initStatusDrawer();
    initLoginDrawer();
    initContactForm();
    initGeneralWhatsappLogging();

    // 1. Instant synchronous paint from localStorage cache (eliminates flash of default data/layout)
    const cached = !isEditorPreview ? readCachedSiteContent() : null;
    let renderedSig = '';
    if (cached) {
      state.content = cached;
      renderedSig = JSON.stringify(cached);
      hydrateAll();
      initInquiryStatusTracker();
      initRevealAnimations();
      finishInitialPaint();
    }

    // 2. Background / first-visit hydration from <head> speculative prefetch or /api/content
    const fetchedFresh = await loadPersistentContent();
    if (!cached) {
      hydrateAll();
      initInquiryStatusTracker();
      initRevealAnimations();
      finishInitialPaint();
    } else if (fetchedFresh && JSON.stringify(state.content) !== renderedSig) {
      hydrateAll();
      observeDynamicReveals();
    }

    initEditorBridge();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

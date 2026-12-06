/**
 * Vanguard Industrial Supply Co. — Application Logic
 * Hydrates public B2B catalog from persistent storage (/api/content) with
 * offline fallback, powers search/filters/modals/WhatsApp RFQ, and exposes
 * a sandboxed iframe preview bridge exclusively for admin.html (?editorPreview=1).
 */

(function () {
  'use strict';

  const DEFAULT_CONTENT = window.VANGUARD_DEFAULT_CONTENT;
  const RFQ_STORAGE_KEY = 'vanguard_rfq_quote_list_v1';
  const BUYER_STORAGE_KEY = 'vanguard_b2b_buyer_v1';

  const isEditorPreview =
    new URLSearchParams(window.location.search).get('editorPreview') === '1' &&
    window.parent !== window;

  const state = {
    content: deepClone(DEFAULT_CONTENT),
    activeCategory: 'all',
    searchQuery: '',
    sortBy: 'featured',
    rfqList: loadRfqList(),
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
    rfqDrawerBody: document.getElementById('rfqDrawerBody'),
    rfqCompanyName: document.getElementById('rfqCompanyName'),
    sendBatchWhatsappBtn: document.getElementById('sendBatchWhatsappBtn'),
    corporateEnquiryForm: document.getElementById('corporateEnquiryForm'),
    contactFormFeedback: document.getElementById('contactFormFeedback'),

    // Login Drawer & Header Login Trigger
    openLoginDrawerBtn: document.getElementById('openLoginDrawerBtn'),
    headerLoginLabel: document.getElementById('headerLoginLabel'),
    mobileLoginTriggerBtn: document.getElementById('mobileLoginTriggerBtn'),
    loginDrawerBackdrop: document.getElementById('loginDrawerBackdrop'),
    loginDrawerCloseBtn: document.getElementById('loginDrawerCloseBtn'),
    drawerBuyerPane: document.getElementById('drawerBuyerPane'),
    drawerAdminPane: document.getElementById('drawerAdminPane'),
    drawerBuyerForm: document.getElementById('drawerBuyerForm'),
    drawerBuyerActiveCard: document.getElementById('drawerBuyerActiveCard'),
    drawerBuyerActiveName: document.getElementById('drawerBuyerActiveName'),
    drawerBuyerActiveMeta: document.getElementById('drawerBuyerActiveMeta'),
    drawerBuyerSignOutBtn: document.getElementById('drawerBuyerSignOutBtn'),
    drawerBuyerFeedback: document.getElementById('drawerBuyerFeedback'),
    drawerAdminForm: document.getElementById('drawerAdminForm'),
    drawerAdminActiveCard: document.getElementById('drawerAdminActiveCard'),
    drawerAdminActiveUser: document.getElementById('drawerAdminActiveUser'),
    drawerAdminLogoutBtn: document.getElementById('drawerAdminLogoutBtn'),
    drawerAdminUsername: document.getElementById('drawerAdminUsername'),
    drawerAdminPassword: document.getElementById('drawerAdminPassword'),
    drawerPwdToggleBtn: document.getElementById('drawerPwdToggleBtn'),
    drawerAdminFeedback: document.getElementById('drawerAdminFeedback'),
    drawerAdminSubmitBtn: document.getElementById('drawerAdminSubmitBtn')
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

  function buildSingleProductMessage(product, qty = 1) {
    const compName = [getCompany().name, getCompany().nameAccent]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .join(' ');
    return [
      `Hello ${compName || 'Sales'} Team,`,
      `I would like a B2B quotation for:`,
      `• Product: ${product.name}`,
      `• SKU: ${product.sku}`,
      `• Category: ${product.categoryName}`,
      `• Estimated Quantity: ${parsePositiveQty(qty)} Unit(s)`,
      `Please share pricing, GST proforma, and dispatch lead time.`
    ].join('\n');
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
     Persistent Hydration (Company + Blocks + Categories + Products)
     -------------------------------------------------------------------------- */
  async function loadPersistentContent() {
    if (window.location.protocol === 'file:') {
      return;
    }
    const sources = ['/api/content', 'data/site-content.json'];
    for (const url of sources) {
      try {
        const resp = await fetch(url, { cache: 'no-store' });
        if (!resp.ok) continue;
        const data = await resp.json();
        if (data && data.company && data.blocks && data.categories && data.products) {
          data.blocks = { ...DEFAULT_CONTENT.blocks, ...data.blocks };
          state.content = data;
          return;
        }
      } catch {
        // Try next source
      }
    }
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

  function applyBlocks() {
    const blocks = getBlocks();
    const generalUrl = buildWhatsAppUrl(
      `Hello ${getCompany().name || 'Sales'} Desk, I would like to request a B2B quotation.`
    );

    document.querySelectorAll('[data-edit-id]').forEach((el) => {
      const id = el.getAttribute('data-edit-id');
      const block = blocks[id];
      if (!block) return;

      if (block.type === 'text') {
        if (typeof block.text === 'string') el.textContent = block.text;
        el.style.color = block.color || '';
        el.style.backgroundColor = block.bgColor || '';
        el.style.fontSize = block.fontSize ? `${block.fontSize}px` : '';
        el.style.fontWeight = block.fontWeight || '';
        el.style.textAlign = block.textAlign || '';
      } else if (block.type === 'button') {
        if (typeof block.text === 'string') el.textContent = block.text;
        if (block.href === 'whatsapp://general') {
          el.setAttribute('href', generalUrl);
        } else if (block.href) {
          el.setAttribute('href', block.href);
        }
        el.style.color = block.color || '';
        el.style.backgroundColor = block.bgColor || '';
        el.style.fontSize = block.fontSize ? `${block.fontSize}px` : '';
        el.style.fontWeight = block.fontWeight || '';
      } else if (block.type === 'image') {
        if (block.src) el.setAttribute('src', block.src);
        if (typeof block.alt === 'string') el.setAttribute('alt', block.alt);
        el.style.objectPosition = block.objectPosition || '50% 50%';
        el.style.objectFit = block.objectFit || 'cover';
      } else if (block.type === 'section') {
        el.style.background = block.bgColor ? block.bgColor : '';
        el.style.color = block.color ? block.color : '';
      }
    });
  }

  function hydrateAll() {
    if (state.activeCategory !== 'all' && !getCategories().some((c) => c.id === state.activeCategory)) {
      state.activeCategory = 'all';
    }
    applyCompanySettings();
    applyBlocks();
    renderCategoryMenus();
    renderCategoryShowcase();
    renderFilterPills();
    syncRfqWithCatalog();
    renderProducts();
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
      .map((cat) => {
        const isSelected = state.activeCategory === cat.id;
        return `
        <button type="button" class="category-card ${isSelected ? 'is-selected' : ''}" data-cat-card="${escapeHtml(cat.id)}">
          <div>
            <div class="cat-card-top">
              <div class="cat-icon-box">${cat.iconSvg || ''}</div>
              <span class="cat-sku-pill">${escapeHtml(cat.countLabel)}</span>
            </div>
            <h3 class="cat-card-title" style="margin-top: 14px;">${escapeHtml(cat.name)}</h3>
            <p class="cat-card-desc">${escapeHtml(cat.description)}</p>
          </div>
          <span class="cat-card-cta">View Equipment &rarr;</span>
        </button>`;
      })
      .join('');

    els.categoriesGrid.querySelectorAll('[data-cat-card]').forEach((card) => {
      card.addEventListener('click', () => {
        selectCategory(card.getAttribute('data-cat-card'), true);
      });
    });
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
        const waUrl = buildWhatsAppUrl(buildSingleProductMessage(product, 1));
        const specsHtml = (product.shortSpecs || [])
          .map(
            (s) => `
          <div class="product-spec-row">
            <span class="spec-key">${escapeHtml(s.key)}</span>
            <span class="spec-val">${escapeHtml(s.val)}</span>
          </div>`
          )
          .join('');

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
              <div class="product-specs-list" data-product-edit="${escapeHtml(product.id)}" data-product-field="specs">${specsHtml}</div>
              <div class="product-availability">
                <span class="stock-indicator">${escapeHtml(product.leadTime)}</span>
                <span class="moq-tag">${escapeHtml(product.moq)}</span>
              </div>
              <div class="product-actions">
                <a href="${waUrl}" class="btn-wa-card" target="_blank" rel="noopener noreferrer">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.47 0 .11 5.36.11 11.95c0 2.11.55 4.17 1.6 5.98L0 24l6.23-1.63a11.9 11.9 0 0 0 5.83 1.49h.01c6.59 0 11.95-5.36 11.95-11.95 0-3.19-1.24-6.19-3.5-8.43Z"/>
                  </svg>
                  Enquire on WhatsApp
                </a>
                <div class="product-sub-actions">
                  <button type="button" class="btn-card-outline" data-view-spec="${escapeHtml(product.id)}">View Specs</button>
                  <button type="button" class="btn-card-outline ${isInRfq ? 'is-added' : ''}" data-toggle-rfq="${escapeHtml(product.id)}">
                    ${isInRfq ? '&#10003; In Quote List' : '+ Quote List'}
                  </button>
                </div>
              </div>
            </div>
          </article>`;
      })
      .join('');

    els.productsGrid.querySelectorAll('[data-view-spec]').forEach((btn) => {
      btn.addEventListener('click', () => openSpecModal(btn.getAttribute('data-view-spec')));
    });

    els.productsGrid.querySelectorAll('[data-toggle-rfq]').forEach((btn) => {
      btn.addEventListener('click', () => toggleRfqItem(btn.getAttribute('data-toggle-rfq')));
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
        <h2 id="specModalTitle" style="font-size: 1.32rem; font-weight: 800; color: var(--navy-900); margin: 4px 0 8px;">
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
          <label for="modalQtyInput" style="font-size: 0.82rem; font-weight: 700; color: var(--navy-900);">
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
            ${existingRfq ? 'Update Quote List ✓' : '+ Add to Quote List'}
          </button>
        </div>
      </div>`;

    const qtyInput = document.getElementById('modalQtyInput');
    const waBtn = document.getElementById('modalWaDirectBtn');
    const addRfqBtn = document.getElementById('modalAddRfqBtn');

    qtyInput.addEventListener('input', () => {
      const qty = parsePositiveQty(qtyInput.value);
      waBtn.href = buildWhatsAppUrl(buildSingleProductMessage(product, qty));
    });

    qtyInput.addEventListener('change', () => {
      const qty = parsePositiveQty(qtyInput.value);
      qtyInput.value = String(qty);
      waBtn.href = buildWhatsAppUrl(buildSingleProductMessage(product, qty));
    });

    addRfqBtn.addEventListener('click', () => {
      const qty = parsePositiveQty(qtyInput.value);
      qtyInput.value = String(qty);
      addOrUpdateRfqItem(product.id, qty);
      addRfqBtn.textContent = 'Added to Quote List ✓';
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

  function renderRfqDrawer() {
    if (state.rfqList.length === 0) {
      els.rfqDrawerBody.innerHTML = `
        <div style="text-align: center; padding: 40px 16px; color: var(--text-secondary);">
          <p style="font-weight: 700; color: var(--navy-900); margin-bottom: 6px;">Your Quote List is empty</p>
          <p style="font-size: 0.85rem;">Click <strong>+ Quote List</strong> on any product card to bundle multiple SKUs into one structured WhatsApp enquiry.</p>
        </div>`;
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
              <div class="rfq-item-sku">${escapeHtml(product.sku)}</div>
              <div class="rfq-qty-ctrl">
                <label style="font-size: 0.74rem; color: var(--text-muted);">Qty:</label>
                <input type="number" min="1" value="${entry.qty}" data-rfq-qty="${escapeHtml(product.id)}" />
                <button type="button" data-rfq-remove="${escapeHtml(product.id)}" style="font-size: 0.75rem; color: #dc2626; font-weight: 600; margin-left: 8px;">Remove</button>
              </div>
            </div>
          </div>`;
      })
      .join('');

    els.rfqDrawerBody.querySelectorAll('[data-rfq-qty]').forEach((input) => {
      input.addEventListener('input', () => {
        const id = input.getAttribute('data-rfq-qty');
        const val = parsePositiveQty(input.value);
        const item = state.rfqList.find((i) => i.id === id);
        if (item) {
          item.qty = val;
          saveRfqList();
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
  }

  function openRfqDrawer() {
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

    els.sendBatchWhatsappBtn.addEventListener('click', () => {
      const company = (els.rfqCompanyName.value || '').trim();
      const products = getProducts();
      if (state.rfqList.length === 0) {
        window.open(
          buildWhatsAppUrl(`Hello, ${company ? `from ${company}, ` : ''}I would like to request a B2B catalog quotation.`),
          '_blank',
          'noopener,noreferrer'
        );
        return;
      }

      const lines = [
        `Hello ${getCompany().name || 'Sales'} Team,`,
        company ? `Company / Location: ${company}` : 'B2B Multi-Item Quotation Request:',
        'Please quote for the following equipment:'
      ];

      state.rfqList.forEach((entry, idx) => {
        const product = products.find((p) => p.id === entry.id);
        if (product) {
          lines.push(`${idx + 1}. ${product.name} [${product.sku}] — Qty: ${entry.qty}`);
        }
      });

      lines.push('Kindly share GST proforma invoice, bulk pricing, and delivery timeline.');
      window.open(buildWhatsAppUrl(lines.join('\n')), '_blank', 'noopener,noreferrer');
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

      const waMessage = [
        `New Corporate B2B Enquiry`,
        `• Contact Name: ${name}`,
        `• Company: ${company}`,
        `• Phone: ${phone}`,
        `• Division: ${category}`,
        `• Requirement: ${details}`
      ].join('\n');

    const url = buildWhatsAppUrl(waMessage);
      window.open(url, '_blank', 'noopener,noreferrer');

      els.contactFormFeedback.classList.remove('is-error');
      els.contactFormFeedback.innerHTML =
        `Your enquiry is formatted for WhatsApp! If a new tab did not open automatically, <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="text-decoration: underline;">click here to send via WhatsApp</a>.`;
      els.contactFormFeedback.classList.add('is-success');
    });
  }

  /* --------------------------------------------------------------------------
     Right-Side Login Drawer (B2B Buyer Profile + Admin Portal Login)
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

  function applyBuyerAutoFill(profile) {
    if (!profile) return;
    if (els.rfqCompanyName && !els.rfqCompanyName.value.trim()) {
      els.rfqCompanyName.value = profile.company || '';
    }
    const inqName = document.getElementById('inqName');
    const inqCompany = document.getElementById('inqCompany');
    const inqPhone = document.getElementById('inqPhone');
    if (inqName && !inqName.value.trim()) inqName.value = profile.name || '';
    if (inqCompany && !inqCompany.value.trim()) inqCompany.value = profile.company || '';
    if (inqPhone && !inqPhone.value.trim()) inqPhone.value = profile.phone || '';
  }

  function refreshLoginUiState(adminInfo = null) {
    const buyer = loadBuyerProfile();
    if (buyer) applyBuyerAutoFill(buyer);

    if (els.drawerBuyerActiveCard && els.drawerBuyerForm) {
      if (buyer) {
        els.drawerBuyerForm.style.display = 'none';
        els.drawerBuyerActiveCard.style.display = 'block';
        if (els.drawerBuyerActiveName) els.drawerBuyerActiveName.textContent = buyer.name;
        if (els.drawerBuyerActiveMeta) {
          els.drawerBuyerActiveMeta.textContent = [buyer.company, buyer.phone, buyer.email]
            .filter(Boolean)
            .join(' • ');
        }
      } else {
        els.drawerBuyerForm.style.display = 'block';
        els.drawerBuyerActiveCard.style.display = 'none';
      }
    }

    if (adminInfo && adminInfo.authenticated && els.drawerAdminActiveCard && els.drawerAdminForm) {
      els.drawerAdminForm.style.display = 'none';
      els.drawerAdminActiveCard.style.display = 'block';
      if (els.drawerAdminActiveUser) {
        els.drawerAdminActiveUser.textContent = `Signed in as ${adminInfo.username || 'admin'}`;
      }
    }

    if (els.openLoginDrawerBtn && els.headerLoginLabel) {
      if (adminInfo && adminInfo.authenticated) {
        els.openLoginDrawerBtn.classList.add('is-signed-in');
        els.headerLoginLabel.textContent = 'Admin';
      } else if (buyer) {
        els.openLoginDrawerBtn.classList.add('is-signed-in');
        const firstName = buyer.name.trim().split(/\s+/)[0] || 'Account';
        els.headerLoginLabel.textContent = firstName.length > 12 ? `${firstName.slice(0, 11)}…` : firstName;
      } else {
        els.openLoginDrawerBtn.classList.remove('is-signed-in');
        els.headerLoginLabel.textContent = 'Login';
      }
    }
  }

  function openLoginDrawer(defaultTab = 'buyer') {
    if (!els.loginDrawerBackdrop) return;
    document.querySelectorAll('[data-drawer-tab]').forEach((btn) => {
      const active = btn.getAttribute('data-drawer-tab') === defaultTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (els.drawerBuyerPane) els.drawerBuyerPane.classList.toggle('is-active', defaultTab === 'buyer');
    if (els.drawerAdminPane) els.drawerAdminPane.classList.toggle('is-active', defaultTab === 'admin');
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
      els.openLoginDrawerBtn.addEventListener('click', () => openLoginDrawer('buyer'));
    }
    if (els.mobileLoginTriggerBtn) {
      els.mobileLoginTriggerBtn.addEventListener('click', () => {
        if (els.mobileNavDrawer) els.mobileNavDrawer.classList.remove('is-open');
        if (els.mobileMenuToggle) els.mobileMenuToggle.setAttribute('aria-expanded', 'false');
        openLoginDrawer('buyer');
      });
    }
    if (els.loginDrawerCloseBtn) {
      els.loginDrawerCloseBtn.addEventListener('click', closeLoginDrawer);
    }
    els.loginDrawerBackdrop.addEventListener('click', (e) => {
      if (e.target === els.loginDrawerBackdrop) closeLoginDrawer();
    });

    document.querySelectorAll('[data-drawer-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-drawer-tab');
        document.querySelectorAll('[data-drawer-tab]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        if (els.drawerBuyerPane) els.drawerBuyerPane.classList.toggle('is-active', tab === 'buyer');
        if (els.drawerAdminPane) els.drawerAdminPane.classList.toggle('is-active', tab === 'admin');
      });
    });

    if (els.drawerPwdToggleBtn && els.drawerAdminPassword) {
      els.drawerPwdToggleBtn.addEventListener('click', () => {
        const isPwd = els.drawerAdminPassword.type === 'password';
        els.drawerAdminPassword.type = isPwd ? 'text' : 'password';
        els.drawerPwdToggleBtn.setAttribute('aria-pressed', String(isPwd));
        els.drawerPwdToggleBtn.setAttribute('aria-label', isPwd ? 'Hide password' : 'Show password');
      });
    }

    if (els.drawerBuyerForm) {
      els.drawerBuyerForm.addEventListener('submit', (e) => {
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

        try {
          localStorage.setItem(
            BUYER_STORAGE_KEY,
            JSON.stringify({ name, company, phone, email, signedInAt: new Date().toISOString() })
          );
        } catch {
          // ignore
        }
        if (els.drawerBuyerFeedback) {
          els.drawerBuyerFeedback.className = 'form-feedback is-success';
          els.drawerBuyerFeedback.textContent = 'Buyer profile active! Company details synced for RFQ.';
        }
        refreshLoginUiState();
      });
    }

    if (els.drawerBuyerSignOutBtn) {
      els.drawerBuyerSignOutBtn.addEventListener('click', () => {
        try {
          localStorage.removeItem(BUYER_STORAGE_KEY);
        } catch {
          // ignore
        }
        if (els.drawerBuyerFeedback) {
          els.drawerBuyerFeedback.className = 'form-feedback';
          els.drawerBuyerFeedback.textContent = '';
        }
        refreshLoginUiState();
      });
    }

    if (els.drawerAdminForm) {
      els.drawerAdminForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (els.drawerAdminFeedback) {
          els.drawerAdminFeedback.className = 'form-feedback';
          els.drawerAdminFeedback.textContent = '';
        }
        const username = els.drawerAdminUsername.value.trim();
        const password = els.drawerAdminPassword.value;
        if (!username || !password) return;

        els.drawerAdminSubmitBtn.disabled = true;
        els.drawerAdminSubmitBtn.textContent = 'Signing in...';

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
          if (els.drawerAdminFeedback) {
            els.drawerAdminFeedback.className = 'form-feedback is-success';
            els.drawerAdminFeedback.textContent = 'Authenticated! Redirecting to Visual Studio...';
          }
          window.location.href = 'admin.html';
        } catch (err) {
          if (els.drawerAdminFeedback) {
            els.drawerAdminFeedback.className = 'form-feedback is-error';
            els.drawerAdminFeedback.textContent =
              err.message || 'Unable to reach admin authentication API.';
          }
        } finally {
          els.drawerAdminSubmitBtn.disabled = false;
          els.drawerAdminSubmitBtn.textContent = 'Sign In to Admin Studio';
        }
      });
    }

    if (els.drawerAdminLogoutBtn) {
      els.drawerAdminLogoutBtn.addEventListener('click', async () => {
        try {
          await fetch('/api/logout', { method: 'POST', credentials: 'same-origin', body: '{}' });
        } catch {
          // ignore
        }
        if (els.drawerAdminActiveCard) els.drawerAdminActiveCard.style.display = 'none';
        if (els.drawerAdminForm) els.drawerAdminForm.style.display = 'block';
        refreshLoginUiState({ authenticated: false });
      });
    }

    refreshLoginUiState();
    if (!isEditorPreview && window.location.protocol !== 'file:') {
      fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && data.authenticated) refreshLoginUiState(data);
        })
        .catch(() => {});
    }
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

  function initRevealAnimations() {
    const revealEls = Array.from(document.querySelectorAll('.reveal'));
    if (isEditorPreview || !('IntersectionObserver' in window)) {
      revealEls.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    document.documentElement.classList.add('js-reveal');

    const revealVisibleInViewport = () => {
      const vh = window.innerHeight || document.documentElement.clientHeight;
      revealEls.forEach((el) => {
        if (el.classList.contains('is-visible')) return;
        const rect = el.getBoundingClientRect();
        if (rect.top <= vh + 40) {
          el.classList.add('is-visible');
        }
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.02, rootMargin: '0px 0px -10px 0px' }
    );

    revealEls.forEach((el) => observer.observe(el));
    revealVisibleInViewport();
    window.addEventListener('scroll', revealVisibleInViewport, { passive: true });
    setTimeout(() => {
      revealVisibleInViewport();
    }, 600);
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
        // Allow interactive UI controls inside preview (mobile menu toggle, dropdown categories, filter pills)
        if (
          e.target.closest('#mobileMenuToggle') ||
          e.target.closest('.dropdown-cat-link') ||
          e.target.closest('.filter-pill') ||
          e.target.closest('.sidebar-cat-btn')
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
        state.content = msg.content;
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
    await loadPersistentContent();
    initHeaderBehaviors();
    initSearch();
    initSpecModal();
    initRfqDrawer();
    initLoginDrawer();
    initContactForm();
    initRevealAnimations();
    hydrateAll();
    initEditorBridge();
  }

  document.addEventListener('DOMContentLoaded', init);
})();

/**
 * Vanguard Industrial Supply Co. — Default B2B Content Schema
 * Serves as the initial seed and offline fallback when opened without the backend server.
 * Live edits are persisted in data/site-content.json via /api/content.
 */

window.VANGUARD_DEFAULT_CONTENT = {
  company: {
    name: 'VANGUARD',
    nameAccent: 'INDUS',
    tagline: 'Industrial Equipment & MRO',
    logoImage: '',
    logoPosition: '50% 50%',
    whatsappNumber: '919820011220',
    phone: '+91 98200 11220',
    email: 'rfq@vanguardindustrial.com',
    address: 'Plot 42, Chakan MIDC Industrial Estate, Phase II, Pune – 410501',
    hours: 'Mon–Sat, 8:30 AM – 7:30 PM IST',
    gstin: '27AAACV8821K1Z4',
    footerDescription:
      'ISO 9001:2015 certified B2B industrial equipment showcase and wholesale supply partner. Built for rapid factory procurement via verified WhatsApp engineering support.',
    socials: {
      linkedin: '',
      youtube: '',
      instagram: '',
      facebook: ''
    }
  },
  blocks: {
    'nav.bar': { type: 'section', bgColor: '', color: '' },
    'nav.home': { type: 'button', text: 'Home', href: '#home', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'nav.categories': { type: 'text', text: 'Categories', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'nav.products': { type: 'button', text: 'Products', href: '#products', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'nav.about': { type: 'button', text: 'About Us', href: '#about', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'nav.vision': { type: 'button', text: 'Our Vision', href: '#vision', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'nav.contact': { type: 'button', text: 'Contact Us', href: '#contact', color: '', bgColor: '', fontSize: '', fontWeight: '' },

    'utility.badge1': { type: 'text', text: 'ISO 9001:2015 Certified B2B Supplier', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'utility.badge2': { type: 'text', text: 'Bulk Industrial Procurement & GST Invoicing', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'utility.badge3': { type: 'text', text: 'Direct OEM Warranty Support', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },

    'hero.section': { type: 'section', bgColor: '', color: '' },
    'hero.bgImage': { type: 'image', src: 'assets/images/hero-industrial.jpg', alt: 'Modern industrial engineering and warehousing facility with CNC machinery and racking', objectPosition: '50% 50%', objectFit: 'cover' },
    'hero.kicker': { type: 'text', text: 'Enterprise MRO & Plant Machinery Partner', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'hero.title': { type: 'text', text: 'Precision Industrial Equipment, Direct B2B Quotations', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'hero.subtitle': { type: 'text', text: 'Source certified rotary compressors, material handling hoists, CNC power tools, switchgear, and safety systems directly from an established industrial distributor. Request custom volume pricing effortlessly via WhatsApp.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'hero.ctaPrimary': { type: 'button', text: 'Explore Product Catalog', href: '#products', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'hero.ctaWhatsapp': { type: 'button', text: 'Request Instant Quote on WhatsApp', href: 'whatsapp://general', color: '', bgColor: '', fontSize: '', fontWeight: '' },

    'hero.metric1Val': { type: 'text', text: '2,400+', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'hero.metric1Label': { type: 'text', text: 'Industrial SKUs Ready', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'hero.metric2Val': { type: 'text', text: '22+ Years', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'hero.metric2Label': { type: 'text', text: 'Corporate Supply Heritage', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'hero.metric3Val': { type: 'text', text: '< 30 Min', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'hero.metric3Label': { type: 'text', text: 'WhatsApp Engineer Response', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },

    'trust.card1Title': { type: 'text', text: '100% OEM Certified Machinery', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'trust.card1Desc': { type: 'text', text: 'Factory-tested equipment backed by official manufacturer test certificates.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'trust.card2Title': { type: 'text', text: 'Nationwide Freight Dispatch', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'trust.card2Desc': { type: 'text', text: 'Palletized shipping from 4 regional hubs for rapid factory floor delivery.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'trust.card3Title': { type: 'text', text: 'Direct WhatsApp Desk', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'trust.card3Desc': { type: 'text', text: 'Zero checkout friction. Chat directly with sales engineers for bulk quotes.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'trust.card4Title': { type: 'text', text: 'GST & Credit Terms Ready', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'trust.card4Desc': { type: 'text', text: 'Compliant corporate tax invoices, PO processing, and annual rate contracts.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },

    'categories.section': { type: 'section', bgColor: '', color: '' },
    'categories.eyebrow': { type: 'text', text: 'Industrial Divisions', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'categories.title': { type: 'text', text: 'Browse by Equipment Category', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'categories.subtitle': { type: 'text', text: 'Select a specialized division below to inspect technical specifications and initiate a WhatsApp enquiry.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },

    'products.section': { type: 'section', bgColor: '', color: '' },
    'products.eyebrow': { type: 'text', text: 'B2B Equipment Showcase', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'products.title': { type: 'text', text: 'Featured Industrial Machinery & Tools', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'products.subtitle': { type: 'text', text: 'Compare technical ratings, review minimum order quantities, or bundle multiple SKUs into a single WhatsApp Quote Request.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },

    'about.section': { type: 'section', bgColor: '', color: '' },
    'about.image': { type: 'image', src: 'assets/images/hero-industrial.jpg', alt: 'Vanguard Industrial logistics and CNC precision distribution warehouse', objectPosition: '50% 50%', objectFit: 'cover' },
    'about.badgeTitle': { type: 'text', text: 'Est. 2004', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'about.badgeDesc': { type: 'text', text: 'Trusted by 1,800+ Factories & EPC Contractors', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'about.eyebrow': { type: 'text', text: 'About Vanguard Industrial', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'about.title': { type: 'text', text: 'Engineering-Grade Supply Chain for Modern Manufacturing', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'about.p1': { type: 'text', text: 'Founded in 2004, Vanguard Industrial Supply Co. bridges global equipment OEMs and plant procurement teams. Unlike consumer e-commerce storefronts, we operate strictly as a technical B2B distribution partner—matching your exact load, voltage, pressure, and compliance requirements before quoting.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'about.p2': { type: 'text', text: 'Every rotary compressor, hoist, pump, and diagnostic instrument in our catalog undergoes pre-dispatch quality verification at our regional engineering hubs. Whether you need a single replacement drive or full-plant commissioning equipment, our WhatsApp sales engineers provide verified technical datasheets and volume pricing within minutes.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },

    'vision.section': { type: 'section', bgColor: '', color: '' },
    'vision.eyebrow': { type: 'text', text: 'Our Corporate Vision & Mission', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'vision.title': { type: 'text', text: 'Redefining B2B Industrial Procurement Through Speed & Technical Clarity', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'vision.subtitle': { type: 'text', text: 'We believe factory downtime should never wait on slow email threads or impersonal checkout carts. Our vision unites reliable industrial hardware with instant human engineering support.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'vision.missionTitle': { type: 'text', text: 'Our Mission', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'vision.missionText': { type: 'text', text: 'To empower manufacturing plants, EPC contractors, and maintenance engineers with certified machinery, transparent technical data, and sub-30-minute WhatsApp procurement support across every industrial corridor.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'vision.p1Title': { type: 'text', text: 'Direct Engineer-to-Buyer Conversations', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'vision.p1Desc': { type: 'text', text: 'By replacing rigid online carts with structured WhatsApp product enquiries, procurement teams verify technical compatibility, lead times, and bulk discounts in one seamless conversation.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'vision.p2Title': { type: 'text', text: 'Built for Continuous Duty Cycles', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'vision.p2Desc': { type: 'text', text: 'Every product we represent is selected for heavy industrial endurance—featuring IP-rated enclosures, forged alloys, thermal protections, and traceable OEM spare-parts availability.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'vision.p3Title': { type: 'text', text: 'Energy-Smart Plant Modernization', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'vision.p3Desc': { type: 'text', text: 'We actively guide factories toward IE4-efficiency motors, variable frequency drives, and brushless tools that cut plant kWh consumption and total cost of ownership by up to 28%.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },

    'contact.section': { type: 'section', bgColor: '', color: '' },
    'contact.eyebrow': { type: 'text', text: 'Corporate Sales & Engineering Desk', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'contact.title': { type: 'text', text: 'Contact Us for Bulk Quotes & Plant Supply', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'contact.subtitle': { type: 'text', text: 'Have a Bill of Materials (BOM), tender specification, or recurring MRO contract? Reach our corporate desk directly or send your requirement straight to WhatsApp.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'contact.cardTitle': { type: 'text', text: 'Vanguard Industrial Supply Co.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'contact.cardDesc': { type: 'text', text: 'Speak directly with our procurement engineers for formal proforma invoices, technical datasheets, and freight estimates.', color: '', bgColor: '', fontSize: '', fontWeight: '', textAlign: '' },
    'contact.ctaWhatsapp': { type: 'button', text: 'Chat with Sales Engineer on WhatsApp', href: 'whatsapp://general', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'trust.section': { type: 'section', bgColor: '', color: '' },
    'status.section': { type: 'section', bgColor: '', color: '' },
    'header.ctaRfq': { type: 'button', text: 'Quote Bundle', href: '#rfq', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'header.ctaWhatsapp': { type: 'button', text: 'WhatsApp Enquiry', href: 'whatsapp://general', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'header.ctaStatus': { type: 'button', text: 'Inquiry Status', href: '#inquiry-status', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'header.ctaLogin': { type: 'button', text: 'Login', href: '#login', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'floating.ctaWhatsapp': { type: 'button', text: 'WhatsApp Quote', href: 'whatsapp://general', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'status.ctaCheck': { type: 'button', text: 'Check Status', href: '#inquiry-status', color: '', bgColor: '', fontSize: '', fontWeight: '' },
    'contact.ctaSubmit': { type: 'button', text: 'Send Enquiry via WhatsApp', href: 'whatsapp://contact-submit', color: '', bgColor: '', fontSize: '', fontWeight: '' }
  },

  design: {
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
    fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
    baseFontSize: 15,
    headingWeight: '800',
    buttonShape: 'default',
    buttonRadius: '',
    buttonSize: 'default',
    buttonPaddingX: '',
    buttonPaddingY: '',
    buttonFontSize: '',
    buttonFontWeight: '',
    buttonTextTransform: 'none',
    buttonLetterSpacing: 0,
    buttonBorderWidth: '',
    buttonShadow: 'default',
    buttonHoverEffect: 'default',
    containerMaxWidth: 1320,
    sectionPaddingY: '',
    cardRadius: '',
    inputRadius: '',
    categoriesCols: 'auto',
    productsCols: 'auto',
    heroAlignment: 'left',
    heroSidebarPosition: 'left',
    headerActionsOrder: ['rfq', 'whatsapp', 'status', 'login'],
    headerActionsHidden: [],
    headerActionsAlign: 'right',
    floatingPosition: 'bottom-right',
    floatingOffsetX: 24,
    floatingOffsetY: 24,
    floatingSize: 'md',
    sectionOrder: ['hero', 'trust', 'categories', 'products', 'about', 'vision', 'inquiry-status', 'contact'],
    hiddenSections: [],
    customCss: ''
  },
  categories: [
    {
      id: 'compressors',
      name: 'Air Compressors & Pneumatics',
      shortName: 'Compressors',
      countLabel: '24+ Models',
      description: 'Oil-injected rotary screw compressors, air dryers, and high-CFM plant air systems.',
      iconSvg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/><path d="M5 3L3 5M19 3l2 2"/></svg>'
    },
    {
      id: 'power-tools',
      name: 'Power Tools & Machining',
      shortName: 'Power Tools',
      countLabel: '85+ Models',
      description: 'Brushless angle grinders, SDS-Max rotary hammers, magnetic core drills, and cut-off saws.',
      iconSvg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>'
    },
    {
      id: 'pumps',
      name: 'Industrial Pumps & Valves',
      shortName: 'Pumps & Valves',
      countLabel: '42+ Models',
      description: 'Multistage stainless centrifugal pumps, boiler feed units, and flanged process valves.',
      iconSvg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>'
    },
    {
      id: 'material-handling',
      name: 'Material Handling & Hoists',
      shortName: 'Material Handling',
      countLabel: '38+ Models',
      description: 'Electric chain hoists, hydraulic pallet stackers, scissor lift tables, and gantry trolleys.',
      iconSvg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12"/><path d="M8 11l4 4 4-4"/><rect x="4" y="17" width="16" height="4" rx="1"/></svg>'
    },
    {
      id: 'electrical',
      name: 'Electrical & Switchgear',
      shortName: 'Switchgear & VFD',
      countLabel: '64+ Models',
      description: '3-phase Variable Frequency Drives (VFDs), MCCBs, soft starters, and control panels.',
      iconSvg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>'
    },
    {
      id: 'welding',
      name: 'Welding & Fabrication',
      shortName: 'Welding Systems',
      countLabel: '30+ Models',
      description: 'IGBT inverter MIG/TIG welders, CNC plasma cutters, and fume extraction systems.',
      iconSvg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4"/></svg>'
    },
    {
      id: 'testing',
      name: 'Measuring & Diagnostics',
      shortName: 'Test Instruments',
      countLabel: '52+ Models',
      description: 'True-RMS CAT IV clamp meters, thermal imagers, ultrasonic thickness gauges, and tachometers.',
      iconSvg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><circle cx="12" cy="14" r="3"/></svg>'
    },
    {
      id: 'safety-ppe',
      name: 'Safety & Industrial PPE',
      shortName: 'Safety & PPE',
      countLabel: '110+ SKUs',
      description: 'ANSI hard hats, cut-resistant Kevlar gloves, chemical splash goggles, and LOTO kits.',
      iconSvg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>'
    }
  ],
  products: [
    {
      id: 'vg-cmp-30hp',
      sku: 'VG-CMP-30RS',
      name: 'AtlasPro 30 HP Rotary Screw Air Compressor (VSD)',
      brand: 'Vanguard AirTech',
      categoryId: 'compressors',
      categoryName: 'Air Compressors & Pneumatics',
      image: 'assets/images/prod-compressor.jpg',
      imagePosition: '50% 50%',
      badge: 'Flagship Plant Unit',
      bulkTag: 'Bulk Tier Quote',
      moq: 'MOQ: 1 Unit',
      leadTime: 'Ready in Stock',
      shortSpecs: [
        { key: 'Motor Power', val: '22 kW / 30 HP (IE4)' },
        { key: 'Working Pressure', val: '8 / 10 Bar (145 PSI)' },
        { key: 'Free Air Delivery', val: '124 CFM' }
      ],
      fullSpecs: {
        'Drive Type': 'Permanent Magnet Variable Speed Drive (VSD)',
        'Motor Rating': '22 kW / 30 HP, 415V, 3-Phase, 50 Hz',
        'Free Air Delivery': '124 CFM @ 8 Bar',
        'Noise Level': '66 dB(A) Acoustic Enclosure',
        'Controller': 'PLC Touch Panel with Modbus RS-485',
        'Discharge Port': '1.5 Inch BSP Flanged',
        'Warranty': '24 Months Airend & 12 Months Electricals'
      },
      applications: 'Automotive assembly lines, CNC machining centers, pharmaceutical clean air supply, and packaging plants.'
    },
    {
      id: 'vg-hoist-5t',
      sku: 'VG-MHE-5000',
      name: 'TitanLift 5-Ton Electric Chain Hoist with Motorized Trolley',
      brand: 'TitanLift Heavy',
      categoryId: 'material-handling',
      categoryName: 'Material Handling & Hoists',
      image: 'assets/images/prod-chain-hoist.jpg',
      imagePosition: '50% 50%',
      badge: 'Heavy Duty M5',
      bulkTag: 'Plant Pricing',
      moq: 'MOQ: 1 Unit',
      leadTime: 'In Stock — 48h Dispatch',
      shortSpecs: [
        { key: 'Safe Working Load', val: '5,000 kg (5 Ton)' },
        { key: 'Lift Height', val: '6 Meters Standard' },
        { key: 'Supply Voltage', val: '415V / 3-Phase' }
      ],
      fullSpecs: {
        'Rated Capacity': '5,000 kg (5 Metric Tons)',
        'Lifting Speed': '2.8 m/min (Dual Speed Optional)',
        'Load Chain': 'Grade 80 FEC Alloy Steel (2 Falls)',
        'Duty Classification': 'FEM 2m / ISO M5',
        'Braking System': 'Dual Electromagnetic Fail-Safe Brake',
        'Pendant Control': 'IP65 24V Low-Voltage with E-Stop',
        'Hook Type': '360° Forged Alloy Swivel Hook with Latch'
      },
      applications: 'Steel fabrication bays, die & mould handling, heavy machine shops, and warehouse overhead gantries.'
    },
    {
      id: 'vg-pmp-ss15',
      sku: 'VG-PMP-15MS',
      name: 'HydroFlow SS316 Multistage Centrifugal Process Pump',
      brand: 'HydroFlow Systems',
      categoryId: 'pumps',
      categoryName: 'Industrial Pumps & Valves',
      image: 'assets/images/prod-centrifugal-pump.jpg',
      imagePosition: '50% 50%',
      badge: 'SS316 Wetted',
      bulkTag: 'Project Supply',
      moq: 'MOQ: 1 Unit',
      leadTime: 'Ready in Stock',
      shortSpecs: [
        { key: 'Motor Output', val: '11 kW / 15 HP' },
        { key: 'Max Head', val: '112 Meters' },
        { key: 'Flow Rate', val: '38 m³/hr' }
      ],
      fullSpecs: {
        'Wetted Material': 'AISI 316 Stainless Steel Impellers & Shaft',
        'Motor Efficiency': 'IE3 TEFC IP55 Induction Motor (415V)',
        'Max Operating Pressure': '25 Bar',
        'Liquid Temp Range': '-15°C to +120°C',
        'Mechanical Seal': 'Silicon Carbide / Viton Cartridge Seal',
        'Flange Standard': 'DIN PN25 / ANSI Class 300',
        'Certification': 'CE & Hydro-Test Certificate Included'
      },
      applications: 'Boiler feed water, RO high-pressure desalination, HVAC chilled water circulation, and chemical dosing.'
    },
    {
      id: 'vg-swg-vfd45',
      sku: 'VG-ELC-VFD45',
      name: 'VoltCore 45 kW 3-Phase VFD & MCCB Switchgear Assembly',
      brand: 'VoltCore Automation',
      categoryId: 'electrical',
      categoryName: 'Electrical & Switchgear',
      image: 'assets/images/prod-switchgear.jpg',
      imagePosition: '50% 50%',
      badge: 'IE4 Compatible',
      bulkTag: 'OEM Discount',
      moq: 'MOQ: 2 Units',
      leadTime: 'Ready in Stock',
      shortSpecs: [
        { key: 'Rated Power', val: '45 kW / 60 HP' },
        { key: 'Input Voltage', val: '380–480V 3-Phase' },
        { key: 'Breaking Capacity', val: '50 kA MCCB Included' }
      ],
      fullSpecs: {
        'Control Mode': 'Sensorless Vector & Closed-Loop Torque',
        'Overload Capacity': '150% for 60s (Heavy Duty)',
        'Integrated Protection': '50 kA Thermal-Magnetic MCCB & Surge Guard',
        'Communication': 'Built-in RS485 Modbus & Profibus Slot',
        'Enclosure Rating': 'IP54 Powder-Coated Steel Cabinet',
        'EMC Filter': 'Integrated Class C2 Industrial Filter',
        'Compliance': 'IEC 61800-5-1 & IEC 60947-2'
      },
      applications: 'Conveyor drives, HVAC blowers, extruder motors, crane hoists, and automated pumping stations.'
    },
    {
      id: 'vg-tls-combo',
      sku: 'VG-TLS-BL18K',
      name: 'KestrelPro Brushless Angle Grinder & Rotary Hammer Kit',
      brand: 'KestrelPro Tools',
      categoryId: 'power-tools',
      categoryName: 'Power Tools & Machining',
      image: 'assets/images/prod-angle-grinder.jpg',
      imagePosition: '50% 50%',
      badge: 'Brushless Motor',
      bulkTag: 'Bulk Pack 5+',
      moq: 'MOQ: 5 Kits',
      leadTime: 'Ready in Stock',
      shortSpecs: [
        { key: 'Grinder Disc', val: '125 mm / 9,000 RPM' },
        { key: 'Hammer Energy', val: '3.2 Joules SDS-Plus' },
        { key: 'Motor Class', val: 'Industrial Brushless' }
      ],
      fullSpecs: {
        'Kit Includes': '125mm Brushless Grinder + SDS-Plus Rotary Hammer',
        'Safety Features': 'Kickback Stop, Electronic Brake, Anti-Vibration',
        'Grinder Spindle': 'M14 Industrial Thread',
        'Drilling Capacity': '28 mm Concrete / 13 mm Steel',
        'Housing': 'Glass-Fiber Reinforced Nylon with Elastomer Grip',
        'Duty Rating': 'Continuous Workshop & Site Fabrication'
      },
      applications: 'Structural steel erection, plant maintenance crews, MEP contractors, and metal fabrication shops.'
    },
    {
      id: 'vg-wld-400mig',
      sku: 'VG-WLD-400IG',
      name: 'ArcMaster 400A Industrial IGBT MIG/MMA Inverter Welder',
      brand: 'ArcMaster Welding',
      categoryId: 'welding',
      categoryName: 'Welding & Fabrication',
      image: 'assets/images/prod-welder.svg',
      imagePosition: '50% 50%',
      badge: '60% Duty Cycle',
      bulkTag: 'Bulk Tier Quote',
      moq: 'MOQ: 1 Unit',
      leadTime: 'In Stock — 24h Dispatch',
      shortSpecs: [
        { key: 'Output Current', val: '40 – 400 Amps' },
        { key: 'Duty Cycle', val: '60% @ 400A (40°C)' },
        { key: 'Input Power', val: '415V 3-Phase' }
      ],
      fullSpecs: {
        'Welding Process': 'Synergic MIG/MAG, Flux-Cored, and Stick MMA',
        'Wire Diameter': '0.8 / 1.0 / 1.2 / 1.6 mm Solid & Flux Core',
        'Wire Feeder': 'External 4-Roll Geared Heavy Duty Feeder',
        'Open Circuit Voltage': '68V DC with VRD Protection',
        'Efficiency': '89% IGBT Inverter Topology',
        'Accessories': '3m Water/Air Cooled Torch, Earth Clamp & Regulator'
      },
      applications: 'Heavy earthmoving fabrication, shipbuilding yards, pressure vessel welding, and structural trusses.'
    },
    {
      id: 'vg-mhe-stacker',
      sku: 'VG-MHE-15EST',
      name: 'TitanLift 1.5-Ton Semi-Electric Hydraulic Pallet Stacker',
      brand: 'TitanLift Heavy',
      categoryId: 'material-handling',
      categoryName: 'Material Handling & Hoists',
      image: 'assets/images/prod-pallet-jack.svg',
      imagePosition: '50% 50%',
      badge: '3.0m Mast Lift',
      bulkTag: 'Fleet Pricing',
      moq: 'MOQ: 1 Unit',
      leadTime: 'Ready in Stock',
      shortSpecs: [
        { key: 'Load Capacity', val: '1,500 kg @ 500mm LC' },
        { key: 'Max Fork Height', val: '3,000 mm Duplex Mast' },
        { key: 'Battery System', val: '12V / 150Ah Traction' }
      ],
      fullSpecs: {
        'Rated Load': '1,500 kg',
        'Fork Dimensions': '1150 mm (L) x 550 mm (Overall Width)',
        'Lift Motor': '1.6 kW DC Hydraulic Power Pack',
        'Wheel Material': 'Heavy-Duty Polyurethane (PU) Tandem Rollers',
        'Turning Radius': '1,420 mm for Narrow Aisle Racking',
        'Charger': 'Integrated Smart 230V AC Automatic Charger'
      },
      applications: 'Warehouse pallet racking, loading docks, cold storage depots, and CNC raw material staging.'
    },
    {
      id: 'vg-ppe-kit50',
      sku: 'VG-PPE-ANSI4',
      name: 'SafeGuard Pro Plant PPE Compliance Kit (Pack of 25 Sets)',
      brand: 'SafeGuard Industrial',
      categoryId: 'safety-ppe',
      categoryName: 'Safety & Industrial PPE',
      image: 'assets/images/prod-safety-ppe.svg',
      imagePosition: '50% 50%',
      badge: 'ANSI / EN388',
      bulkTag: 'Contract Supply',
      moq: 'MOQ: 25 Kits',
      leadTime: 'Ready in Stock',
      shortSpecs: [
        { key: 'Helmet Standard', val: 'ANSI Z89.1 Class E' },
        { key: 'Glove Rating', val: 'EN388 Cut Level 5' },
        { key: 'Eye Protection', val: 'EN166 Anti-Fog Poly' }
      ],
      fullSpecs: {
        'Kit Contents': 'Ratchet Hard Hat, Cut-5 Kevlar Gloves, Anti-Fog Goggles',
        'Helmet Shell': 'High-Density UV-Stabilized HDPE with 6-Pt Suspension',
        'Glove Coating': 'Nitrile Micro-Foam Palm for Oily Grip',
        'Lens Rating': 'Optical Class 1 Impact & Splash Resistant',
        'Customization': 'Corporate Logo Pad Printing Available (100+ Kits)'
      },
      applications: 'Turnkey EPC construction sites, plant shutdown turnarounds, refineries, and warehousing teams.'
    },
    {
      id: 'vg-tst-clmp1000',
      sku: 'VG-TST-CAT4',
      name: 'FlukeGrade True-RMS 1000A Industrial Clamp Multimeter',
      brand: 'MetriCore Diagnostics',
      categoryId: 'testing',
      categoryName: 'Measuring & Diagnostics',
      image: 'assets/images/prod-multimeter.svg',
      imagePosition: '50% 50%',
      badge: 'CAT IV 600V',
      bulkTag: 'Lab Calibrated',
      moq: 'MOQ: 2 Units',
      leadTime: 'Ready in Stock',
      shortSpecs: [
        { key: 'AC/DC Current', val: 'Up to 1,000 Amps' },
        { key: 'Safety Rating', val: 'CAT IV 600V / CAT III 1000V' },
        { key: 'VFD Filter', val: 'Low-Pass VFD Mode' }
      ],
      fullSpecs: {
        'Measurement': 'True-RMS AC/DC Voltage, Current, Resistance, Freq',
        'Inrush Current': '100 ms Motor Startup Capture',
        'Display': '6000-Count Dual Backlit LCD',
        'Ingress Protection': 'IP54 Dust & Splash Sealed Holster',
        'Calibration': 'ISO 17025 Traceable Calibration Certificate Included'
      },
      applications: 'Plant electrical maintenance, VFD commissioning, switchgear troubleshooting, and HVAC diagnostics.'
    },
    {
      id: 'vg-cmp-15hp',
      sku: 'VG-CMP-15TN',
      name: 'AtlasPro 15 HP Tank-Mounted Screw Air Compressor + Dryer',
      brand: 'Vanguard AirTech',
      categoryId: 'compressors',
      categoryName: 'Air Compressors & Pneumatics',
      image: 'assets/images/prod-compressor.jpg',
      imagePosition: '50% 50%',
      badge: 'All-In-One Skid',
      bulkTag: 'Bulk Tier Quote',
      moq: 'MOQ: 1 Unit',
      leadTime: 'In Stock — 72h Dispatch',
      shortSpecs: [
        { key: 'Motor Power', val: '11 kW / 15 HP' },
        { key: 'Receiver Tank', val: '500L ASME Certified' },
        { key: 'Air Delivery', val: '58 CFM @ 8 Bar' }
      ],
      fullSpecs: {
        'Package Configuration': 'Compressor + 500L Receiver + Refrigerated Dryer',
        'Dew Point': '+3°C Pressure Dew Point (ISO 8573-1 Class 4)',
        'Pre-Filtration': 'Dual 1-Micron & 0.01-Micron Coalescing Filters',
        'Footprint': '1850 x 750 x 1520 mm Compact Skid',
        'Supply': '415V / 3-Phase / 50 Hz Star-Delta Starter'
      },
      applications: 'Laser cutting machines, powder coating booths, CNC tool changers, and textile looms.'
    },
    {
      id: 'vg-pmp-chem',
      sku: 'VG-PMP-20HD',
      name: 'HydroFlow High-Head Inline Booster Pump (20 HP)',
      brand: 'HydroFlow Systems',
      categoryId: 'pumps',
      categoryName: 'Industrial Pumps & Valves',
      image: 'assets/images/prod-centrifugal-pump.jpg',
      imagePosition: '50% 50%',
      badge: 'High Head 160m',
      bulkTag: 'OEM Pricing',
      moq: 'MOQ: 1 Unit',
      leadTime: 'Ready in Stock',
      shortSpecs: [
        { key: 'Motor Output', val: '15 kW / 20 HP' },
        { key: 'Max Head', val: '160 Meters' },
        { key: 'Flow Rate', val: '45 m³/hr' }
      ],
      fullSpecs: {
        'Casing Material': 'Ductile Cast Iron & SS304/316 Internals',
        'Motor': '2-Pole 2900 RPM IE3 High-Efficiency Motor',
        'Suction / Discharge': 'DN80 / DN65 Flanged',
        'VFD Ready': 'Yes — PTC Thermistor Embedded in Winding'
      },
      applications: 'High-rise fire fighting boosters, industrial washdown bays, and municipal water transfer.'
    },
    {
      id: 'vg-swg-mcc630',
      sku: 'VG-ELC-630MC',
      name: 'VoltCore 630A Motorized MCCB & Distribution Feeder Panel',
      brand: 'VoltCore Automation',
      categoryId: 'electrical',
      categoryName: 'Electrical & Switchgear',
      image: 'assets/images/prod-switchgear.jpg',
      imagePosition: '50% 50%',
      badge: '65 kA Breaking',
      bulkTag: 'Panel Builder Rate',
      moq: 'MOQ: 1 Unit',
      leadTime: 'Ready in Stock',
      shortSpecs: [
        { key: 'Frame Rating', val: '630 Amps 4-Pole' },
        { key: 'Icu Capacity', val: '65 kA @ 415V AC' },
        { key: 'Trip Unit', val: 'Microprocessor LSIG' }
      ],
      fullSpecs: {
        'Poles': '4-Pole (100% Neutral Protection)',
        'Trip Logic': 'Electronic LSIG with Earth Fault Display',
        'Motor Operator': '230V AC Spring-Charged Remote Close/Open',
        'Auxiliary Contacts': '2NO + 2NC + Trip Alarm Switch'
      },
      applications: 'Main LT PCC panels, DG synchronization boards, and heavy factory feeder distribution.'
    }
  ]
};

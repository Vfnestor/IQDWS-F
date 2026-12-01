/**
 * assets/js/shell.js
 * Renders the application shell (top header with hamburger + right-side
 * sidebar) into `#app-shell`. Works from any page depth — base path is
 * resolved from the script's own `src` (which the browser resolves to an
 * absolute URL), so `modules/ncr/*.html` and `pages/*.html` both work.
 *
 * Contract:
 *   <div id="app-shell" data-page="ncr-list"></div>
 *
 * Supported data-page values:
 *   dashboard | qc-inspection | ncr-list | ncr-detail
 *   supplier  | admin         | (any — falls back to no active item)
 */
(function () {
  'use strict';

  // Capture currentScript SYNCHRONOUSLY — it's only valid during execution.
  const _self = document.currentScript;
  const SCRIPT_SRC = _self ? _self.src : '';

  // Base = script URL with `/assets/js/shell.js` stripped → `.../IQDWS-F/`
  // Falls back to `/` if currentScript is unavailable (very rare).
  const BASE = SCRIPT_SRC
    ? SCRIPT_SRC.replace(/\/assets\/js\/shell\.js(\?.*)?$/, '/')
    : '/';

  const root = document.getElementById('app-shell');
  if (!root) {
    console.warn('[shell] #app-shell container missing — shell not rendered');
    return;
  }

  const currentPage = root.dataset.page || '';

  // Map page key → nav item key (for active state)
  const NAV_KEY = {
    'dashboard':     'dashboard',
    'qc-inspection': 'qc',
    'ncr-list':      'ncr',
    'ncr-detail':    'ncr',
    'supplier':      'supplier',
    'admin':         'admin'
  };

  const NAV_ITEMS = [
    { key: 'dashboard', label: 'داشبورد',        href: 'main.html',                  icon: '📊' },
    { key: 'qc',        label: 'بازرسی QC',      href: 'modules/qc/inspection.html', icon: '✓'  },
    { key: 'ncr',       label: 'مدیریت NCR',     href: 'modules/ncr/list.html',      icon: '⚠'  },
    { key: 'supplier',  label: 'تامین‌کنندگان',  href: 'pages/supplier.html',        icon: '🚚' },
    { key: 'admin',     label: 'مدیریت سیستم',   href: 'pages/admin.html',           icon: '⚙'  }
  ];

  const activeNav = NAV_KEY[currentPage] || '';

  // ----------------------------------------------------------------
  // Build shell markup
  // ----------------------------------------------------------------

  const navHTML = NAV_ITEMS.map((item) => {
    const isActive = item.key === activeNav;
    return `
      <a class="shell-nav__link${isActive ? ' is-active' : ''}"
         href="${BASE}${item.href}"
         data-nav="${item.key}"
         ${isActive ? 'aria-current="page"' : ''}>
        <span class="shell-nav__icon" aria-hidden="true">${item.icon}</span>
        <span class="shell-nav__label">${item.label}</span>
      </a>
    `;
  }).join('');

  root.innerHTML = `
    <header class="shell-header" role="banner">
      <button type="button" class="shell-hamburger"
              aria-label="باز و بسته کردن منو"
              aria-expanded="false"
              aria-controls="shell-sidebar">
        <span class="shell-hamburger__bar"></span>
        <span class="shell-hamburger__bar"></span>
        <span class="shell-hamburger__bar"></span>
      </button>
      <a class="shell-brand" href="${BASE}main.html">
        <span class="shell-brand__mark">IQ</span>
        <span class="shell-brand__text">IQDWS</span>
      </a>
      <div class="shell-header__spacer"></div>
      <div class="shell-user">
        <span class="shell-user__name">مدیر سیستم</span>
        <span class="shell-user__avatar" aria-hidden="true">م</span>
      </div>
    </header>

    <aside class="shell-sidebar" id="shell-sidebar"
           role="navigation" aria-label="منوی اصلی" aria-hidden="true">
      <nav class="shell-nav">${navHTML}</nav>
    </aside>

    <div class="shell-overlay" id="shell-overlay" hidden></div>
  `;

  // Flag on <html> so page CSS can offset content for header/sidebar.
  document.documentElement.setAttribute('data-has-shell', 'true');

  // ----------------------------------------------------------------
  // Behavior
  // ----------------------------------------------------------------

  const sidebar = root.querySelector('#shell-sidebar');
  const overlay = root.querySelector('#shell-overlay');
  const burger  = root.querySelector('.shell-hamburger');

  const isDesktop = () => window.matchMedia('(min-width: 1024px)').matches;

  function openSidebar() {
    root.classList.add('is-sidebar-open');
    sidebar.setAttribute('aria-hidden', 'false');
    burger.setAttribute('aria-expanded', 'true');
    if (!isDesktop()) overlay.hidden = false;
  }

  function closeSidebar() {
    root.classList.remove('is-sidebar-open');
    sidebar.setAttribute('aria-hidden', 'true');
    burger.setAttribute('aria-expanded', 'false');
    overlay.hidden = true;
  }

  burger.addEventListener('click', () => {
    if (root.classList.contains('is-sidebar-open')) closeSidebar();
    else openSidebar();
  });

  overlay.addEventListener('click', closeSidebar);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && root.classList.contains('is-sidebar-open')) {
      closeSidebar();
    }
  });

  // On resize to desktop, force-close mobile-only overlay.
  window.addEventListener('resize', () => {
    if (isDesktop()) {
      overlay.hidden = true;
      root.classList.remove('is-sidebar-open');
      sidebar.setAttribute('aria-hidden', 'false');
    }
  });

  // Close sidebar after navigation on mobile
  root.querySelectorAll('.shell-nav__link').forEach((a) => {
    a.addEventListener('click', () => { if (!isDesktop()) closeSidebar(); });
  });
})();
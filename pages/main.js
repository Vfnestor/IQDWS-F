/**
 * pages/main.js — Main Dashboard controller (Phase 2)
 *
 * Responsibilities:
 *   - Fetch dashboard data (KPIs, 7-day trend, QAN alerts, recent NCRs)
 *   - Render KPI cards, an SVG trend chart, QAN alerts, and NCR table
 *   - Offline-first: cache last successful snapshot in IndexedDB via Store
 *   - Graceful degradation: API → MockData → Store cache → empty snapshot
 *
 * Data source priority:
 *   1. window.API.getDashboard()  — preferred (api.js)
 *   2. window.MockData / window.MOCK  — dev fallback (mock-data.js)
 *   3. window.Store cache             — offline last-good snapshot
 *   4. EmptySnapshot                  — safe fallback
 *
 * Note: SVG is generated inline; no external chart library to keep the PWA light.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants & DOM references
  // ---------------------------------------------------------------------------

  const REFRESH_INTERVAL_MS = 5 * 60 * 1000;   // 5 min auto-refresh
  const SNAPSHOT_CACHE_KEY = 'dashboard_snapshot_v1';
  const CACHE_STORE_NAME   = 'cache';          // IndexedDB object store

  const el = {
    root:          document.getElementById('dashboard-root'),
    refreshBtn:    document.getElementById('btn-refresh'),
    lastUpdated:   document.getElementById('last-updated'),
    ftqValue:      document.getElementById('kpi-ftq-value'),
    ftqDelta:      document.getElementById('kpi-ftq-delta'),
    dppmValue:     document.getElementById('kpi-dppm-value'),
    dppmDelta:     document.getElementById('kpi-dppm-delta'),
    ncrValue:      document.getElementById('kpi-ncr-value'),
    ncrDelta:      document.getElementById('kpi-ncr-delta'),
    qanValue:      document.getElementById('kpi-qan-value'),
    qanDelta:      document.getElementById('kpi-qan-delta'),
    trendChart:    document.getElementById('trend-chart'),
    qanList:       document.getElementById('qan-list'),
    ncrTableBody:  document.querySelector('#ncr-table tbody')
  };

  let refreshTimer = null;

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  const faNumber = (n) => {
    if (n === null || n === undefined || Number.isNaN(n)) return '—';
    try { return Number(n).toLocaleString('fa-IR'); }
    catch { return String(n); }
  };

  const faDate = (iso) => {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric', month: 'short', day: 'numeric'
      }).format(new Date(iso));
    } catch { return String(iso); }
  };

  /** Run a function, log errors, return fallback value. */
  const safe = (fn, fallback) => {
    try { return fn(); }
    catch (err) { console.warn('[dashboard]', err); return fallback; }
  };

  /** Escape HTML to prevent injection from mock/backend data. */
  const escapeHtml = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const setText = (node, text) => { if (node) node.textContent = text; };

  // ---------------------------------------------------------------------------
  // Snapshot shape & normalization
  // ---------------------------------------------------------------------------

  const EmptySnapshot = () => ({
    generatedAt: new Date().toISOString(),
    kpis: {
      ftq: null, dppm: null, openNcr: null, activeQan: null,
      ftqDelta: 0, dppmDelta: 0, ncrDelta: 0, qanDelta: 0
    },
    trend: [],       // [{ date: 'YYYY-MM-DD', ftq, dppm }, ...]
    qanAlerts: [],   // [{ id, title, severity, line, createdAt }, ...]
    recentNcrs: []   // [{ id, part, status, createdAt }, ...]
  });

  const normalizeSnapshot = (raw) => {
    const base = EmptySnapshot();
    if (!raw || typeof raw !== 'object') return base;
    return {
      generatedAt: raw.generatedAt || base.generatedAt,
      kpis: { ...base.kpis, ...(raw.kpis || {}) },
      trend:      Array.isArray(raw.trend)      ? raw.trend      : base.trend,
      qanAlerts:  Array.isArray(raw.qanAlerts)  ? raw.qanAlerts  : base.qanAlerts,
      recentNcrs: Array.isArray(raw.recentNcrs) ? raw.recentNcrs : base.recentNcrs
    };
  };

  // ---------------------------------------------------------------------------
  // Snapshot builders (Mock fallback)
  // ---------------------------------------------------------------------------

  /** Derive a 7-day trend array from NCR records (used only if metrics absent). */
  const buildTrendFromNcrs = (ncrs) => {
    const DAYS = 7;
    const now = new Date();
    const buckets = [];
    for (let i = DAYS - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      buckets.push({ date: d.toISOString().slice(0, 10), count: 0 });
    }
    const byDate = new Map(buckets.map(b => [b.date, b]));
    (ncrs || []).forEach(n => {
      const iso = n?.createdAt || n?.date;
      if (!iso) return;
      const k = String(iso).slice(0, 10);
      if (byDate.has(k)) byDate.get(k).count += 1;
    });
    // Illustrative derived values; real values come from metrics.trend when available.
    return buckets.map(b => ({
      date: b.date,
      ftq:  100 - (b.count * 0.5),
      dppm: b.count * 120
    }));
  };

  /** Build a snapshot from raw MockData collections. */
  const buildSnapshotFromMock = () => {
    const mock = window.MockData || window.MOCK || {};
    const base = EmptySnapshot();

    const ncrs = safe(
      () => Array.isArray(mock.ncr) ? mock.ncr : (mock.getNCRs?.() || []),
      []
    );
    const qans = safe(
      () => Array.isArray(mock.qan) ? mock.qan : (mock.getQANs?.() || []),
      []
    );
    const metrics = safe(
      () => mock.metrics || mock.getMetrics?.() || {},
      {}
    );

    const openNcr   = ncrs.filter(n => n && n.status !== 'closed').length;
    const activeQan = qans.filter(q => q && q.status !== 'resolved' && q.status !== 'closed').length;

    const trend = Array.isArray(metrics.trend) ? metrics.trend : buildTrendFromNcrs(ncrs);

    return normalizeSnapshot({
      generatedAt: new Date().toISOString(),
      kpis: {
        ftq:       metrics.ftq ?? null,
        dppm:      metrics.dppm ?? null,
        openNcr,
        activeQan,
        ftqDelta:  metrics.ftqDelta  ?? 0,
        dppmDelta: metrics.dppmDelta ?? 0,
        ncrDelta:  metrics.ncrDelta  ?? 0,
        qanDelta:  metrics.qanDelta  ?? 0
      },
      trend,
      qanAlerts: qans
        .filter(q => q && q.status !== 'resolved' && q.status !== 'closed')
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
        .slice(0, 8)
        .map(q => ({
          id:        q.id || q.code || '',
          title:     q.title || q.description || 'هشدار QAN',
          severity:  q.severity || 'medium',
          line:      q.line || q.productionLine || '—',
          createdAt: q.createdAt || q.date || null
        })),
      recentNcrs: ncrs
        .slice()
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
        .slice(0, 8)
        .map(n => ({
          id:        n.id || n.code || '',
          part:      n.part || n.partName || n.partId || '—',
          status:    n.status || 'open',
          createdAt: n.createdAt || n.date || null
        }))
    });
  };

  // ---------------------------------------------------------------------------
  // Cache helpers (IndexedDB via Store)
  // ---------------------------------------------------------------------------

  const readCache = async () => {
    try {
      if (!window.Store || typeof window.Store.get !== 'function') return null;
      const rec = await window.Store.get(CACHE_STORE_NAME, SNAPSHOT_CACHE_KEY);
      if (rec && rec.value) return normalizeSnapshot(rec.value);
    } catch (err) { console.warn('[dashboard] cache read failed', err); }
    return null;
  };

  const writeCache = async (snapshot) => {
    try {
      if (window.Store && typeof window.Store.put === 'function') {
        await window.Store.put(CACHE_STORE_NAME, {
          key: SNAPSHOT_CACHE_KEY,
          value: snapshot
        });
      }
    } catch (err) { console.warn('[dashboard] cache write failed', err); }
  };

  // ---------------------------------------------------------------------------
  // Fetch orchestration
  // ---------------------------------------------------------------------------

  /** Try API → Mock → Cache → Empty. Never throws. */
  const fetchSnapshot = async () => {
    // 1) API
    if (window.API && typeof window.API.getDashboard === 'function') {
      try {
        const res = await window.API.getDashboard();
        const data = res?.data ?? res;
        if (data) return normalizeSnapshot(data);
      } catch (err) {
        console.warn('[dashboard] API.getDashboard failed, falling back', err);
      }
    }
    // 2) Mock
    try {
      const fromMock = buildSnapshotFromMock();
      if (fromMock.trend.length || fromMock.recentNcrs.length || fromMock.qanAlerts.length) {
        return fromMock;
      }
    } catch (err) { console.warn('[dashboard] Mock build failed', err); }

    // 3) Cache
    const cached = await readCache();
    if (cached) return cached;

    // 4) Empty
    return EmptySnapshot();
  };

  // ---------------------------------------------------------------------------
  // Renderers
  // ---------------------------------------------------------------------------

  const renderDelta = (node, delta, { positiveIsGood = true, suffix = '' } = {}) => {
    if (!node) return;
    const n = Number(delta);
    if (!n || Number.isNaN(n)) {
      node.textContent = 'بدون تغییر';
      node.className = 'kpi-card__delta kpi-card__delta--neutral';
      return;
    }
    const isUp = n > 0;
    const isGood = positiveIsGood ? isUp : !isUp;
    node.textContent = `${isUp ? '▲' : '▼'} ${faNumber(Math.abs(n))}${suffix} نسبت به دوره قبل`;
    node.className = `kpi-card__delta ${isGood ? 'kpi-card__delta--up' : 'kpi-card__delta--down'}`;
  };

  const renderKpis = (kpis = {}) => {
    setText(el.ftqValue,  kpis.ftq     != null ? `${faNumber(kpis.ftq)}٪` : '—');
    setText(el.dppmValue, kpis.dppm    != null ? faNumber(kpis.dppm)        : '—');
    setText(el.ncrValue,  kpis.openNcr != null ? faNumber(kpis.openNcr)     : '—');
    setText(el.qanValue,  kpis.activeQan != null ? faNumber(kpis.activeQan) : '—');

    renderDelta(el.ftqDelta,  kpis.ftqDelta,  { positiveIsGood: true,  suffix: '٪' });
    renderDelta(el.dppmDelta, kpis.dppmDelta, { positiveIsGood: false, suffix: '' });
    renderDelta(el.ncrDelta,  kpis.ncrDelta,  { positiveIsGood: false, suffix: '' });
    renderDelta(el.qanDelta,  kpis.qanDelta,  { positiveIsGood: false, suffix: '' });
  };

  /**
   * Render a dual-series SVG line chart (FTQ green + DPPM amber).
   * NOTE: SVG coordinates are LTR even inside an RTL document — this is
   * intentional and handled via CSS `direction: ltr` on the svg element.
   */
  const renderTrendChart = (trend) => {
    if (!el.trendChart) return;
    if (!Array.isArray(trend) || trend.length === 0) {
      el.trendChart.innerHTML =
        '<div class="chart-loading">داده‌ای برای نمایش وجود ندارد</div>';
      return;
    }

    const W = 720, H = 260;
    const P = { top: 20, right: 40, bottom: 36, left: 48 };
    const innerW = W - P.left - P.right;
    const innerH = H - P.top  - P.bottom;

    const ftqValues  = trend.map(t => Number(t.ftq)).filter(n => !Number.isNaN(n));
    const dppmValues = trend.map(t => Number(t.dppm)).filter(n => !Number.isNaN(n));

    const pad = (values) => {
      if (!values.length) return { min: 0, max: 1 };
      const min = Math.min(...values);
      const max = Math.max(...values);
      const p = (max - min) * 0.15 || 1;
      return { min: min - p, max: max + p };
    };
    const sF = pad(ftqValues);
    const sD = pad(dppmValues);
    const n  = trend.length;

    const xAt = (i) => P.left + (innerW * i) / Math.max(n - 1, 1);
    const yF  = (v) => P.top + innerH - ((v - sF.min) / (sF.max - sF.min || 1)) * innerH;
    const yD  = (v) => P.top + innerH - ((v - sD.min) / (sD.max - sD.min || 1)) * innerH;

    const lineF = trend.map((t, i) => `${xAt(i)},${yF(Number(t.ftq)  || 0)}`).join(' ');
    const lineD = trend.map((t, i) => `${xAt(i)},${yD(Number(t.dppm) || 0)}`).join(' ');

    const gridLines = Array.from({ length: 5 }, (_, i) => {
      const y = P.top + (innerH * i) / 4;
      return `<line x1="${P.left}" y1="${y}" x2="${W - P.right}" y2="${y}"
                    stroke="#eef0f2" stroke-width="1"/>`;
    }).join('');

    const xLabels = trend.map((t, i) => {
      const label = safe(
        () => new Intl.DateTimeFormat('fa-IR', { month: '2-digit', day: '2-digit' })
          .format(new Date(t.date)),
        t.date
      );
      return `<text x="${xAt(i)}" y="${H - 12}" text-anchor="middle"
                    font-size="10" fill="#888">${escapeHtml(label)}</text>`;
    }).join('');

    const dotsF = trend.map((t, i) =>
      `<circle cx="${xAt(i)}" cy="${yF(Number(t.ftq)  || 0)}" r="3" fill="#16a34a"/>`
    ).join('');
    const dotsD = trend.map((t, i) =>
      `<circle cx="${xAt(i)}" cy="${yD(Number(t.dppm) || 0)}" r="3" fill="#f59e0b"/>`
    ).join('');

    el.trendChart.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet"
           role="img" aria-label="نمودار روند ۷ روز اخیر FTQ و DPPM">
        ${gridLines}
        <polyline fill="none" stroke="#16a34a" stroke-width="2.5"
                  stroke-linejoin="round" stroke-linecap="round" points="${lineF}"/>
        <polyline fill="none" stroke="#f59e0b" stroke-width="2.5"
                  stroke-linejoin="round" stroke-linecap="round" points="${lineD}"/>
        ${dotsF}
        ${dotsD}
        ${xLabels}
      </svg>
    `;
  };

  const renderQanAlerts = (alerts) => {
    if (!el.qanList) return;
    if (!Array.isArray(alerts) || alerts.length === 0) {
      el.qanList.innerHTML =
        '<li class="alert-list__empty">هیچ هشدار فعالی وجود ندارد</li>';
      return;
    }
    el.qanList.innerHTML = alerts.map(a => {
      const sev = (a.severity || 'medium').toLowerCase();
      const sevClass = (sev === 'critical' || sev === 'high') ? `alert-item--${sev}` : '';
      const sevLabel = sev === 'critical' ? 'بحرانی'
                     : sev === 'high'     ? 'بالا'
                     : sev === 'low'      ? 'پایین'
                     : 'متوسط';
      return `
        <li class="alert-item ${sevClass}">
          <div class="alert-item__content">
            <p class="alert-item__title">${escapeHtml(a.title)}</p>
            <div class="alert-item__meta">
              <span class="alert-item__badge">${escapeHtml(sevLabel)}</span>
              <span>خط: ${escapeHtml(a.line)}</span>
              <span>${faDate(a.createdAt)}</span>
            </div>
          </div>
        </li>
      `;
    }).join('');
  };

  const statusLabel = (s) => ({
    open: 'باز', in_review: 'در حال بررسی',
    assigned: 'ارجاع شده', closed: 'بسته'
  }[s] || s || '—');

  const statusClass = (s) => ({
    open: 'open', in_review: 'in-review',
    assigned: 'assigned', closed: 'closed'
  }[s] || 'open');

  const renderRecentNcrs = (ncrs) => {
    if (!el.ncrTableBody) return;
    if (!Array.isArray(ncrs) || ncrs.length === 0) {
      el.ncrTableBody.innerHTML =
        '<tr><td colspan="4" class="data-table__empty">NCRی برای نمایش وجود ندارد</td></tr>';
      return;
    }
    el.ncrTableBody.innerHTML = ncrs.map(n => `
      <tr>
        <td><code>${escapeHtml(n.id)}</code></td>
        <td>${escapeHtml(n.part)}</td>
        <td>
          <span class="status-badge status-badge--${statusClass(n.status)}">
            ${escapeHtml(statusLabel(n.status))}
          </span>
        </td>
        <td>${faDate(n.createdAt)}</td>
      </tr>
    `).join('');
  };

  const renderLastUpdated = (iso) => {
    if (!el.lastUpdated) return;
    const txt = safe(
      () => new Intl.DateTimeFormat('fa-IR', {
        hour: '2-digit', minute: '2-digit',
        day: '2-digit', month: '2-digit'
      }).format(new Date(iso || Date.now())),
      '—'
    );
    el.lastUpdated.textContent = `آخرین به‌روزرسانی: ${txt}`;
  };

  // ---------------------------------------------------------------------------
  // Orchestration
  // ---------------------------------------------------------------------------

  const render = (snapshot) => {
    renderKpis(snapshot.kpis);
    renderTrendChart(snapshot.trend);
    renderQanAlerts(snapshot.qanAlerts);
    renderRecentNcrs(snapshot.recentNcrs);
    renderLastUpdated(snapshot.generatedAt);
    el.root?.setAttribute('aria-busy', 'false');
  };

  const load = async ({ silent = false } = {}) => {
    if (!silent) {
      el.root?.setAttribute('aria-busy', 'true');
      el.refreshBtn?.setAttribute('disabled', 'true');
    }
    try {
      const snapshot = await fetchSnapshot();
      render(snapshot);
      writeCache(snapshot); // fire-and-forget
    } catch (err) {
      console.error('[dashboard] load failed', err);
      render(EmptySnapshot());
    } finally {
      el.refreshBtn?.removeAttribute('disabled');
    }
  };

  // ---------------------------------------------------------------------------
  // Bootstrap
  // ---------------------------------------------------------------------------

  const init = () => {
    if (!el.root) {
      console.warn('[dashboard] root element missing; aborting init');
      return;
    }

    el.refreshBtn?.addEventListener('click', () => load({ silent: false }));

    // Auto-refresh only when tab is visible
    refreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible') load({ silent: true });
    }, REFRESH_INTERVAL_MS);

    window.addEventListener('online',  () => load({ silent: true }));
    window.addEventListener('beforeunload', () => clearInterval(refreshTimer));

    load({ silent: false });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
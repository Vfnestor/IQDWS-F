/**
 * modules/ncr/list.js — NCR list controller (Phase 4)
 * Renders a filterable table of NCRs from the local store.
 */
(function () {
  'use strict';

  const N = window.NCR;

  const el = {
    tbody:        document.getElementById('ncr-tbody'),
    search:       document.getElementById('filter-search'),
    filterStatus: document.getElementById('filter-status'),
    filterSev:    document.getElementById('filter-severity'),
    refreshBtn:   document.getElementById('btn-refresh'),
    emptyState:   document.getElementById('empty-state'),
    loadingState: document.getElementById('loading-state'),
    resultCount:  document.getElementById('result-count')
  };

  const state = {
    all: [],
    filtered: [],
    query: '',
    status: '',
    severity: ''
  };

  function applyFilters() {
    const q = state.query.toLowerCase();
    state.filtered = state.all.filter((n) => {
      if (state.status && n.status !== state.status) return false;
      if (state.severity && n.severity !== state.severity) return false;
      if (q) {
        const hay = `${n.ncrNumber || ''} ${n.partName || ''} ${n.defectDesc || ''} ${n.assignedTo || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    renderRows();
  }

  function renderRows() {
    if (!state.filtered.length) {
      el.tbody.innerHTML = '';
      el.emptyState.hidden = false;
      el.resultCount.textContent = '۰ نتیجه';
      return;
    }
    el.emptyState.hidden = true;

    const sorted = state.filtered.slice()
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    el.tbody.innerHTML = sorted.map((n) => {
      const statusLabel = N.STATUS_LABELS[n.status] || n.status;
      const statusClass = N.STATUS_CLASSES[n.status] || 'open';
      const sevLabel    = N.SEVERITY_LABELS[n.severity] || n.severity;
      const sevClass    = N.SEVERITY_CLASSES[n.severity] || 'major';
      return `
        <tr>
          <td><code>${N.escapeHtml(n.ncrNumber)}</code></td>
          <td>${N.escapeHtml(n.partName || '—')}</td>
          <td class="cell-truncate" title="${N.escapeHtml(n.defectDesc || '')}">
            ${N.escapeHtml(n.defectDesc || '—')}
          </td>
          <td>
            <span class="severity-badge severity-badge--${sevClass}">
              ${N.escapeHtml(sevLabel)}
            </span>
          </td>
          <td>${N.escapeHtml(n.assignedTo || '—')}</td>
          <td>
            <span class="status-badge status-badge--${statusClass}">
              ${N.escapeHtml(statusLabel)}
            </span>
          </td>
          <td class="cell-date">${N.faDateTime(n.createdAt)}</td>
          <td>
            <a href="detail.html?id=${encodeURIComponent(n.id)}"
               class="btn btn--ghost btn--sm">مشاهده</a>
          </td>
        </tr>
      `;
    }).join('');

    el.resultCount.textContent = `${N.faNumber(state.filtered.length)} نتیجه`;
  }

  async function load() {
    el.loadingState.hidden = false;
    el.emptyState.hidden = true;
    el.tbody.innerHTML = '';
    try {
      await N.ensureSeeded();
      state.all = await N.getAllNcrs();
      applyFilters();
    } catch (err) {
      console.error('[ncr-list] load failed', err);
      el.loadingState.innerHTML = '<p class="form-error">خطا در بارگذاری داده‌ها</p>';
      return;
    } finally {
      el.loadingState.hidden = true;
    }
  }

  function init() {
    if (!el.tbody) return;

    el.search.addEventListener('input', () => {
      state.query = el.search.value.trim();
      applyFilters();
    });
    el.filterStatus.addEventListener('change', () => {
      state.status = el.filterStatus.value;
      applyFilters();
    });
    el.filterSev.addEventListener('change', () => {
      state.severity = el.filterSev.value;
      applyFilters();
    });
    el.refreshBtn.addEventListener('click', load);

    load();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
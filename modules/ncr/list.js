/**
 * modules/ncr/list.js — NCR list controller (Phase 4)
 * Filters by status and A/B/C/S/P severity class.
 */
(function () {
  'use strict';

  const N = window.NCR;

  const el = {
    tbody:         document.getElementById('ncr-tbody'),
    search:        document.getElementById('filter-search'),
    filterStatus:  document.getElementById('filter-status'),
    filterClass:   document.getElementById('filter-severityClass'),
    refreshBtn:    document.getElementById('btn-refresh'),
    emptyState:    document.getElementById('empty-state'),
    loadingState:  document.getElementById('loading-state'),
    resultCount:   document.getElementById('result-count')
  };

  const state = {
    all: [],
    filtered: [],
    query: '',
    status: '',
    severityClass: ''
  };

  function applyFilters() {
    const q = state.query.toLowerCase();
    state.filtered = state.all.filter((n) => {
      if (state.status && n.status !== state.status) return false;
      if (state.severityClass && n.severityClass !== state.severityClass) return false;
      if (q) {
        const hay = [
          n.ncrNumber, n.partName, n.defectTitleLabel, n.defectDesc, n.assignedTo
        ].join(' ').toLowerCase();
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
      const cls         = n.severityClass || 'C';
      const clsLabel    = n.severityClassLabel || cls;
      const titleLabel  = n.defectTitleLabel || n.defectDesc || '—';

      return `
        <tr>
          <td><code>${N.escapeHtml(n.ncrNumber)}</code></td>
          <td>${N.escapeHtml(n.partName || '—')}</td>
          <td class="cell-truncate" title="${N.escapeHtml(titleLabel)}">
            ${N.escapeHtml(titleLabel)}
          </td>
          <td>
            <span class="severity-badge severity-badge--${N.escapeHtml(cls)}">
              ${N.escapeHtml(clsLabel)}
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
    el.filterClass.addEventListener('change', () => {
      state.severityClass = el.filterClass.value;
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
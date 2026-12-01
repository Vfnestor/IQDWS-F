/**
 * modules/ncr/ncr-shared.js
 * Shared NCR utilities used by list.js and detail.js.
 * Exposes `window.NCR` with helpers, status machine, and persistence.
 */
(function () {
  'use strict';

  const STORE_NAME = 'ncrs';

  const STATUS_LABELS = {
    open: 'باز',
    assigned: 'ارجاع شده',
    in_review: 'در حال بررسی',
    closed: 'بسته'
  };
  const STATUS_CLASSES = {
    open: 'open',
    assigned: 'assigned',
    in_review: 'in-review',
    closed: 'closed'
  };
  const SEVERITY_LABELS  = { minor: 'جزئی', major: 'عمده', critical: 'بحرانی' };
  const SEVERITY_CLASSES = { minor: 'minor', major: 'major', critical: 'critical' };
  const CAPA_STATUS_LABELS = {
    pending: 'در انتظار',
    in_progress: 'در حال اجرا',
    completed: 'تکمیل شده'
  };

  /** Allowed state transitions per role-agnostic defaults (RBAC comes in phase 10). */
  const STATUS_TRANSITIONS = {
    open:      ['assigned', 'in_review', 'closed'],
    assigned:  ['in_review', 'closed'],
    in_review: ['closed'],
    closed:    []
  };

  // ----------------------------------------------------------------
  // Utilities
  // ----------------------------------------------------------------

  const escapeHtml = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[m]));

  const uuid = () =>
    (window.crypto?.randomUUID?.() ??
      `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

  const safe = (fn, fallback) => {
    try { return fn(); } catch (err) { console.warn('[ncr]', err); return fallback; }
  };

  const faNumber = (n) => {
    if (n == null || Number.isNaN(n)) return '—';
    try { return Number(n).toLocaleString('fa-IR'); } catch { return String(n); }
  };

  const faDateTime = (iso) => {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit'
      }).format(new Date(iso));
    } catch { return String(iso); }
  };

  // ----------------------------------------------------------------
  // Mock data access
  // ----------------------------------------------------------------

  function readMockCollection(key, fallback) {
    const mock = window.MockData || window.MOCK || {};
    if (Array.isArray(mock[key])) return mock[key];
    const getter = `get${key.charAt(0).toUpperCase()}${key.slice(1)}`;
    if (typeof mock[getter] === 'function') {
      const out = safe(() => mock[getter](), null);
      if (Array.isArray(out)) return out;
    }
    return fallback;
  }

  const readMockNcrs = () => readMockCollection('ncr', []);

  // ----------------------------------------------------------------
  // Persistence (Store-compatible across possible signatures)
  // ----------------------------------------------------------------

  async function persistNcr(record) {
    if (!window.Store) throw new Error('Store unavailable');
    if (typeof window.Store.add === 'function') {
      try { return await window.Store.add(STORE_NAME, record); } catch (_) { /* fallthrough */ }
    }
    if (typeof window.Store.put === 'function') {
      try { return await window.Store.put(STORE_NAME, { key: record.id, value: record }); }
      catch (_) { return await window.Store.put(STORE_NAME, record); }
    }
    throw new Error('No compatible Store write method');
  }

  async function getAllNcrs() {
    if (!window.Store || typeof window.Store.getAll !== 'function') return [];
    const out = await safe(() => window.Store.getAll(STORE_NAME), null);
    if (!Array.isArray(out)) return [];
    return out
      .map((entry) => (entry && entry.value && entry.value.id ? entry.value : entry))
      .filter(Boolean);
  }

  async function getNcr(id) {
    if (!id) return null;
    if (window.Store && typeof window.Store.get === 'function') {
      const rec = await safe(() => window.Store.get(STORE_NAME, id), null);
      if (rec) {
        if (rec.value && rec.value.id) return rec.value;
        if (rec.id) return rec;
      }
    }
    const all = await getAllNcrs();
    return all.find((n) => n.id === id) || null;
  }

  const getCount = async () => (await getAllNcrs()).length;

  // ----------------------------------------------------------------
  // NCR number generator (per-year sequential)
  // ----------------------------------------------------------------

  async function nextNcrNumber() {
    const year = new Date().getFullYear();
    const prefix = `NCR-${year}-`;
    const all = await getAllNcrs();
    const nums = all
      .map((n) => n.ncrNumber || '')
      .filter((s) => s.startsWith(prefix))
      .map((s) => parseInt(s.slice(prefix.length), 10))
      .filter(Number.isFinite);
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    return `${prefix}${String(next).padStart(4, '0')}`;
  }

  // ----------------------------------------------------------------
  // Normalization / seeding
  // ----------------------------------------------------------------

  function normalizeMockNcr(m) {
    const now = new Date().toISOString();
    const validStatus = ['open', 'assigned', 'in_review', 'closed'].includes(m.status)
      ? m.status : 'open';
    return {
      id: m.id || `ncr_seed_${uuid()}`,
      ncrNumber: m.ncrNumber || m.number || `NCR-LEGACY-${(m.id || uuid()).slice(0, 6)}`,
      type: 'ncr',
      version: 1,
      partId: m.partId || '',
      partName: m.partName || m.part || '—',
      lineId: m.lineId || '',
      lineName: m.lineName || m.line || '',
      defectCode: m.defectCode || '',
      defectDesc: m.defectDesc || m.description || m.title || '',
      severity: ['minor', 'major', 'critical'].includes(m.severity) ? m.severity : 'major',
      quantity: m.quantity || 1,
      description: m.description || '',
      detectedAt: m.detectedAt || m.createdAt || now,
      createdBy: m.createdBy || 'system',
      assignedTo: m.assignedTo || '',
      status: validStatus,
      capa: {
        rootCause: m.capa?.rootCause || '',
        correctiveAction: m.capa?.correctiveAction || '',
        preventiveAction: m.capa?.preventiveAction || '',
        capaOwner: m.capa?.capaOwner || '',
        capaDueDate: m.capa?.capaDueDate || '',
        capaStatus: m.capa?.capaStatus || 'pending'
      },
      history: Array.isArray(m.history) && m.history.length
        ? m.history
        : [{
            at: m.createdAt || now,
            by: m.createdBy || 'system',
            action: 'created',
            from: null,
            to: 'open',
            note: 'NCR نمونه'
          }],
      createdAt: m.createdAt || now,
      updatedAt: m.updatedAt || m.createdAt || now,
      syncStatus: 'synced'
    };
  }

  /** Seed store once from mock data so the UI is never empty on first run. */
  async function ensureSeeded() {
    if (!window.Store) return;
    const seeded = await safe(async () => {
      const rec = await window.Store.get?.('cache', 'ncr_seeded_v1');
      if (!rec) return false;
      return rec.value === true || rec.value?.value === true;
    }, false);
    if (seeded) return;

    const existing = await getAllNcrs();
    if (existing.length > 0) {
      await safe(() => window.Store.put?.('cache', { key: 'ncr_seeded_v1', value: true }), null);
      return;
    }

    for (const m of readMockNcrs()) {
      try { await persistNcr(normalizeMockNcr(m)); }
      catch (err) { console.warn('[ncr] seed failed', m?.id, err); }
    }
    await safe(() => window.Store.put?.('cache', { key: 'ncr_seeded_v1', value: true }), null);
  }

  // ----------------------------------------------------------------
  // History & status machine
  // ----------------------------------------------------------------

  const historyEntry = (action, { from = null, to = null, by = 'system', note = '' } = {}) => ({
    at: new Date().toISOString(),
    by,
    action,
    from,
    to,
    note
  });

  const canTransition = (from, to) =>
    (STATUS_TRANSITIONS[from] || []).includes(to);

  /** Business rules that must pass before closing an NCR. */
  function validateClose(ncr) {
    const errors = [];
    if (!ncr?.capa?.rootCause?.trim())        errors.push('علت ریشه‌ای (Root Cause) الزامی است');
    if (!ncr?.capa?.correctiveAction?.trim()) errors.push('اقدام اصلاحی الزامی است');
    return errors;
  }

  // ----------------------------------------------------------------
  // Public API
  // ----------------------------------------------------------------

  window.NCR = {
    STORE_NAME,
    STATUS_LABELS, STATUS_CLASSES, STATUS_TRANSITIONS,
    SEVERITY_LABELS, SEVERITY_CLASSES, CAPA_STATUS_LABELS,
    escapeHtml, uuid, safe, faNumber, faDateTime,
    readMockCollection, readMockNcrs,
    persistNcr, getNcr, getAllNcrs, getCount, nextNcrNumber,
    normalizeMockNcr, ensureSeeded,
    historyEntry, canTransition, validateClose
  };
})();
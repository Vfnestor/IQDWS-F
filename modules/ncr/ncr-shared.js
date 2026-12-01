/**
 * modules/ncr/ncr-shared.js
 * Shared NCR utilities. Now includes A/B/C/S/P severity classes and
 * defect-title options shared with the QC inspection module (Phase 3).
 *
 * Backward compatibility:
 *   Legacy records with `severity: 'minor' | 'major' | 'critical'` are
 *   normalized on read via `resolveSeverityClass()` (minor→S, major→C,
 *   critical→B). The new field `severityClass` takes precedence.
 */
(function () {
  'use strict';

  const STORE_NAME = 'ncrs';

  // ----------------------------------------------------------------
  // Severity classes & defect titles (shared with QC inspection)
  // ----------------------------------------------------------------

  const SEVERITY_CLASSES = [
    { value: 'A', label: 'A — ایمنی (Safety)' },
    { value: 'B', label: 'B — بحرانی (Critical)' },
    { value: 'C', label: 'C — عمده (Major)' },
    { value: 'S', label: 'S — ظاهری (Surface)' },
    { value: 'P', label: 'P — عملکردی (Performance)' }
  ];
  const SEVERITY_MAP = Object.fromEntries(SEVERITY_CLASSES.map((c) => [c.value, c]));

  const DEFECT_TITLES = [
    { value: 'no_function',      label: 'عدم عملکرد' },
    { value: 'partial_function', label: 'عملکرد ناقص' },
    { value: 'extra_noise',      label: 'صدای اضافی' },
    { value: 'damage_impact',    label: 'آسیب‌دیدگی / ضربه‌خوردگی' },
    { value: 'wrong_shipment',   label: 'محموله اشتباه' },
    { value: 'leakage',          label: 'نشتی / چکه' },
    { value: 'cracking',         label: 'ترک‌خوردگی' },
    { value: 'rust_corrosion',   label: 'زنگ‌زدگی / خوردگی' },
    { value: 'scratch',          label: 'خط و خش / خراشیدگی' },
    { value: 'color_mismatch',   label: 'رنگ ناهمگون' },
    { value: 'misalignment',     label: 'ناهمراستایی / لقی' },
    { value: 'incomplete_weld',  label: 'جوش ناقص' }
  ];
  const DEFECT_TITLE_MAP = Object.fromEntries(DEFECT_TITLES.map((d) => [d.value, d]));

  /** Legacy severity → new class (kept for old records). */
  const LEGACY_SEVERITY_MAP = { critical: 'B', major: 'C', minor: 'S' };

  // ----------------------------------------------------------------
  // Status machine
  // ----------------------------------------------------------------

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
  const STATUS_TRANSITIONS = {
    open:      ['assigned', 'in_review', 'closed'],
    assigned:  ['in_review', 'closed'],
    in_review: ['closed'],
    closed:    []
  };

  const CAPA_STATUS_LABELS = {
    pending: 'در انتظار',
    in_progress: 'در حال اجرا',
    completed: 'تکمیل شده'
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
  // Severity / title resolution (with legacy fallback)
  // ----------------------------------------------------------------

  function resolveSeverityClass(record) {
    if (!record) return SEVERITY_MAP['C'];
    if (record.severityClass && SEVERITY_MAP[record.severityClass]) {
      return SEVERITY_MAP[record.severityClass];
    }
    if (record.severity && LEGACY_SEVERITY_MAP[record.severity]) {
      return SEVERITY_MAP[LEGACY_SEVERITY_MAP[record.severity]];
    }
    return SEVERITY_MAP['C'];
  }

  function resolveDefectTitle(record) {
    if (!record) return null;
    if (record.defectTitle && DEFECT_TITLE_MAP[record.defectTitle]) {
      return DEFECT_TITLE_MAP[record.defectTitle];
    }
    return null;
  }

  /** Ensures a record has normalized `severityClass` / `defectTitle` fields. */
  function normalizeForDisplay(ncr) {
    if (!ncr || typeof ncr !== 'object') return ncr;
    const cls = resolveSeverityClass(ncr);
    const title = resolveDefectTitle(ncr);
    return {
      ...ncr,
      severityClass: cls.value,
      severityClassLabel: cls.label,
      defectTitle: ncr.defectTitle || (title ? title.value : ''),
      defectTitleLabel:
        (title && title.label) || ncr.defectDesc || ncr.description || '—'
    };
  }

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
  // Persistence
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
      .filter(Boolean)
      .map(normalizeForDisplay);
  }

  async function getNcr(id) {
    if (!id) return null;
    if (window.Store && typeof window.Store.get === 'function') {
      const rec = await safe(() => window.Store.get(STORE_NAME, id), null);
      if (rec) {
        const raw = rec.value && rec.value.id ? rec.value : rec;
        if (raw && raw.id) return normalizeForDisplay(raw);
      }
    }
    const all = await getAllNcrs();
    return all.find((n) => n.id === id) || null;
  }

  const getCount = async () => (await getAllNcrs()).length;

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
  // Seed normalization (mock → new schema)
  // ----------------------------------------------------------------

  function normalizeMockNcr(m) {
    const now = new Date().toISOString();
    const validStatus = ['open', 'assigned', 'in_review', 'closed'].includes(m.status)
      ? m.status : 'open';

    const cls = resolveSeverityClass(m);
    const title = resolveDefectTitle(m);

    return {
      id: m.id || `ncr_seed_${uuid()}`,
      ncrNumber: m.ncrNumber || m.number || `NCR-LEGACY-${(m.id || uuid()).slice(0, 6)}`,
      type: 'ncr',
      version: 2,
      partId: m.partId || '',
      partName: m.partName || m.part || '—',
      lineId: m.lineId || '',
      lineName: m.lineName || m.line || '',
      defectCode: m.defectCode || '',
      defectDesc: m.defectDesc || m.description || m.title || '',
      severityClass: cls.value,
      severityClassLabel: cls.label,
      defectTitle: title ? title.value : '',
      defectTitleLabel: title ? title.label : (m.defectDesc || ''),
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

  async function ensureSeeded() {
    if (!window.Store) return;
    const seeded = await safe(async () => {
      const rec = await window.Store.get?.('cache', 'ncr_seeded_v2');
      if (!rec) return false;
      return rec.value === true || rec.value?.value === true;
    }, false);
    if (seeded) return;

    const existing = await getAllNcrs();
    if (existing.length > 0) {
      await safe(() => window.Store.put?.('cache', { key: 'ncr_seeded_v2', value: true }), null);
      return;
    }

    for (const m of readMockNcrs()) {
      try { await persistNcr(normalizeMockNcr(m)); }
      catch (err) { console.warn('[ncr] seed failed', m?.id, err); }
    }
    await safe(() => window.Store.put?.('cache', { key: 'ncr_seeded_v2', value: true }), null);
  }

  // ----------------------------------------------------------------
  // History & status machine
  // ----------------------------------------------------------------

  const historyEntry = (action, { from = null, to = null, by = 'system', note = '' } = {}) => ({
    at: new Date().toISOString(),
    by, action, from, to, note
  });

  const canTransition = (from, to) =>
    (STATUS_TRANSITIONS[from] || []).includes(to);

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
    SEVERITY_CLASSES, SEVERITY_MAP, DEFECT_TITLES, DEFECT_TITLE_MAP,
    CAPA_STATUS_LABELS,
    escapeHtml, uuid, safe, faNumber, faDateTime,
    readMockCollection, readMockNcrs,
    persistNcr, getNcr, getAllNcrs, getCount, nextNcrNumber,
    normalizeMockNcr, normalizeForDisplay, resolveSeverityClass, resolveDefectTitle,
    ensureSeeded, historyEntry, canTransition, validateClose
  };
})();
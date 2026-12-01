/**
 * modules/supplier/supplier-shared.js — Supplier data layer (Phase 5)
 *
 * Responsibilities:
 *   - Suppliers collection (read + seed from mock)
 *   - Incoming inspections (persist via window.Storage)
 *   - Scorecard computation (grade A/B/C, rejection rate, defect rate)
 *   - Shared constants: severity classes A/B/C/S/P, defect titles
 *
 * Requires: assets/js/storage.js must be loaded before this file.
 */
(function () {
  'use strict';

  const SUPPLIERS_STORE     = 'suppliers';
  const INSPECTIONS_STORE   = 'incoming_inspections';
  const SUPPLIERS_SEED_KEY  = 'suppliers_seeded_v1';
  const INSPECTIONS_SEED_KEY = 'incoming_inspections_seeded_v1';

  // ----------------------------------------------------------------
  // Shared constants (same as QC/NCR for consistency)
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
    try { return fn(); } catch (err) { console.warn('[supplier]', err); return fallback; }
  };

  const faNumber = (n) => {
    if (n == null || Number.isNaN(n)) return '—';
    try { return Number(n).toLocaleString('fa-IR'); } catch { return String(n); }
  };

  const faDate = (iso) => {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(new Date(iso));
    } catch { return String(iso); }
  };

  function requireStorage() {
    if (!window.Storage) {
      throw new Error(
        'Storage module missing — ensure assets/js/storage.js is loaded'
      );
    }
  }

  // ----------------------------------------------------------------
  // Mock data / fallbacks
  // ----------------------------------------------------------------

  const FALLBACK_SUPPLIERS = [
    { id: 'S001', code: 'SUP-001', name: 'فولاد پارس', category: 'مواد اولیه', status: 'active' },
    { id: 'S002', code: 'SUP-002', name: 'پلیمر نوین', category: 'قطعات پلاستیکی', status: 'active' },
    { id: 'S003', code: 'SUP-003', name: 'الکترو صنعت', category: 'قطعات الکترونیکی', status: 'active' },
    { id: 'S004', code: 'SUP-004', name: 'فلزکاران ایرانیان', category: 'قطعات فلزی', status: 'active' },
    { id: 'S005', code: 'SUP-005', name: 'لاستیک گستر', category: 'قطعات لاستیکی', status: 'active' }
  ];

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

  // ----------------------------------------------------------------
  // Suppliers
  // ----------------------------------------------------------------

  async function getAllSuppliers() {
    if (!window.Storage) return [];
    const out = await safe(() => window.Storage.getAll(SUPPLIERS_STORE), null);
    return Array.isArray(out) ? out.filter(Boolean) : [];
  }

  async function getSupplier(id) {
    if (!id || !window.Storage) return null;
    return await safe(() => window.Storage.get(SUPPLIERS_STORE, id), null);
  }

  async function persistSupplier(record) {
    requireStorage();
    const result = await window.Storage.persist(SUPPLIERS_STORE, record);
    if (!result.ok) throw new Error(`ذخیره تامین‌کننده ناموفق (${result.reason || 'unknown'})`);
    return result;
  }

  // ----------------------------------------------------------------
  // Incoming Inspections
  // ----------------------------------------------------------------

  async function getAllInspections() {
    if (!window.Storage) return [];
    const out = await safe(() => window.Storage.getAll(INSPECTIONS_STORE), null);
    return Array.isArray(out) ? out.filter(Boolean) : [];
  }

  async function getInspectionsFor(supplierId) {
    const all = await getAllInspections();
    return all
      .filter((i) => i.supplierId === supplierId)
      .sort((a, b) => new Date(b.receivedAt || 0) - new Date(a.receivedAt || 0));
  }

  async function persistInspection(record) {
    requireStorage();
    if (!record || !record.id) throw new Error('Invalid record: missing id');
    const result = await window.Storage.persist(INSPECTIONS_STORE, record);
    if (!result.ok) throw new Error(`ذخیره بازرسی ناموفق (${result.reason || 'unknown'})`);
    return result;
  }

  // ----------------------------------------------------------------
  // Scorecard computation
  // ----------------------------------------------------------------

  /**
   * Compute supplier scorecard metrics.
   *
   * Grade rule:
   *   qualityScore = (accepted*100 + conditional*50) / total
   *   A >= 90, B >= 75, C < 75, N/A if total === 0
   */
  function computeScorecard(supplier, inspections) {
    const mine = (inspections || []).filter((i) => i.supplierId === supplier.id);
    const total = mine.length;
    const accepted = mine.filter((i) => i.result === 'accepted').length;
    const rejected = mine.filter((i) => i.result === 'rejected').length;
    const conditional = mine.filter((i) => i.result === 'conditional').length;

    const totalSample = mine.reduce((s, i) => s + (i.sampleSize || 0), 0);
    const totalDefects = mine.reduce((s, i) => s + (i.totalDefectQuantity || 0), 0);

    const rejectionRate = total > 0 ? (rejected / total) * 100 : null;
    const defectRate = totalSample > 0 ? (totalDefects / totalSample) * 100 : null;

    let qualityScore = null;
    let grade = null;
    if (total > 0) {
      qualityScore = ((accepted * 100) + (conditional * 50)) / total;
      grade = qualityScore >= 90 ? 'A' : qualityScore >= 75 ? 'B' : 'C';
    }

    const lastInspectionAt = mine
      .map((i) => i.receivedAt)
      .filter(Boolean)
      .sort()
      .pop() || null;

    return {
      supplier,
      total,
      accepted,
      rejected,
      conditional,
      totalSample,
      totalDefects,
      rejectionRate,
      defectRate,
      qualityScore,
      grade,
      lastInspectionAt,
      inspections: mine
    };
  }

  // ----------------------------------------------------------------
  // Seeding
  // ----------------------------------------------------------------

  function buildSeedInspection({ supplierId, supplierName, partId, partName, daysAgo, result, defects }) {
    const receivedAt = new Date();
    receivedAt.setDate(receivedAt.getDate() - (daysAgo || 0));
    const totalDefectQuantity = (defects || []).reduce((s, d) => s + (d.quantity || 0), 0);
    return {
      id: `inc_seed_${uuid()}`,
      type: 'incoming_inspection',
      version: 1,
      supplierId,
      supplierName,
      partId,
      partName,
      poNumber: `PO-2026-${String(Math.floor(Math.random() * 900) + 100)}`,
      lotNumber: `LOT-${String(Math.floor(Math.random() * 900) + 100)}`,
      receivedAt: receivedAt.toISOString(),
      shipmentQuantity: 1000,
      sampleSize: 50,
      inspectedQuantity: 50,
      result,
      defects: defects || [],
      totalDefectQuantity,
      inspectorId: 'sys',
      notes: '',
      createdAt: receivedAt.toISOString(),
      syncStatus: 'synced'
    };
  }

  async function ensureSeeded() {
    if (!window.Storage) {
      console.warn('[supplier] Storage unavailable — skipping seed');
      return;
    }

    // Seed suppliers once
    const suppliersFlag = await safe(() => window.Storage.get('cache', SUPPLIERS_SEED_KEY), null);
    const suppliersSeeded = !!(suppliersFlag && (suppliersFlag.value === true || suppliersFlag.seeded === true));
    if (!suppliersSeeded) {
      const existing = await getAllSuppliers();
      if (existing.length === 0) {
        const source = readMockCollection('suppliers', FALLBACK_SUPPLIERS);
        for (const s of source) {
          await safe(() => persistSupplier({
            id: s.id || `sup_${uuid()}`,
            code: s.code || `SUP-${(s.id || uuid()).slice(-3)}`,
            name: s.name || 'بدون نام',
            category: s.category || '—',
            status: s.status || 'active',
            contact: s.contact || '',
            createdAt: s.createdAt || new Date().toISOString()
          }), null);
        }
      }
      await safe(() => window.Storage.persist('cache', {
        id: SUPPLIERS_SEED_KEY, value: true, seeded: true
      }), null);
    }

    // Seed a few demo inspections once
    const incFlag = await safe(() => window.Storage.get('cache', INSPECTIONS_SEED_KEY), null);
    const incSeeded = !!(incFlag && (incFlag.value === true || incFlag.seeded === true));
    if (!incSeeded) {
      const existing = await getAllInspections();
      if (existing.length === 0) {
        const suppliers = await getAllSuppliers();
        if (suppliers.length > 0) {
          const s1 = suppliers[0];
          const s2 = suppliers[1] || suppliers[0];
          const s3 = suppliers[2] || suppliers[0];

          const seed = [
            buildSeedInspection({
              supplierId: s1.id, supplierName: s1.name,
              partId: 'P001', partName: 'دریچه سوپاپ',
              daysAgo: 2, result: 'accepted', defects: []
            }),
            buildSeedInspection({
              supplierId: s1.id, supplierName: s1.name,
              partId: 'P002', partName: 'پوسته پمپ',
              daysAgo: 12, result: 'rejected',
              defects: [{
                defectCode: 'D004', severityClass: 'B', severityClassLabel: 'B — بحرانی (Critical)',
                defectTitle: 'leakage', defectTitleLabel: 'نشتی / چکه',
                quantity: 3, description: 'نشتی در محل اتصال'
              }]
            }),
            buildSeedInspection({
              supplierId: s2.id, supplierName: s2.name,
              partId: 'P003', partName: 'دسته فرمان',
              daysAgo: 5, result: 'conditional',
              defects: [{
                defectCode: 'D001', severityClass: 'S', severityClassLabel: 'S — ظاهری (Surface)',
                defectTitle: 'scratch', defectTitleLabel: 'خط و خش / خراشیدگی',
                quantity: 2, description: 'خراش سطحی'
              }]
            }),
            buildSeedInspection({
              supplierId: s3.id, supplierName: s3.name,
              partId: 'P001', partName: 'دریچه سوپاپ',
              daysAgo: 20, result: 'accepted', defects: []
            })
          ];
          for (const r of seed) {
            await safe(() => persistInspection(r), null);
          }
        }
      }
      await safe(() => window.Storage.persist('cache', {
        id: INSPECTIONS_SEED_KEY, value: true, seeded: true
      }), null);
    }
  }

  // ----------------------------------------------------------------
  // Public API
  // ----------------------------------------------------------------

  window.Supplier = {
    SEVERITY_CLASSES, SEVERITY_MAP, DEFECT_TITLES, DEFECT_TITLE_MAP,

    escapeHtml, uuid, safe, faNumber, faDate,

    getAllSuppliers, getSupplier, persistSupplier,
    getAllInspections, getInspectionsFor, persistInspection,

    computeScorecard, ensureSeeded
  };
})();
/**
 * modules/qc/inspection.js — QC Inspection controller (Phase 3)
 *
 * Updated in this revision:
 *   - Defect severity replaced with A/B/C/S/P classification
 *   - New "defect title" (عنوان ایراد) single-select with 12 Persian options
 *   - Description upgraded to mandatory textarea ("شرح کامل ایراد")
 *   - Location is now mandatory
 *   - All defect-row fields validated; empty fields get `has-error`
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------

  const STORE_NAME = 'inspections';

  /** A/B/C/S/P classification — labels are configurable, edit as needed. */
  const SEVERITY_CLASSES = [
    { value: 'A', label: 'A — ایمنی (Safety)' },
    { value: 'B', label: 'B — بحرانی (Critical)' },
    { value: 'C', label: 'C — عمده (Major)' },
    { value: 'S', label: 'S — ظاهری (Surface)' },
    { value: 'P', label: 'P — عملکردی (Performance)' }
  ];

  /** Defect title options (single-select per row). */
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

  const FALLBACK = {
    parts: [
      { id: 'P001', name: 'دریچه سوپاپ' },
      { id: 'P002', name: 'پوسته پمپ' },
      { id: 'P003', name: 'دسته فرمان' }
    ],
    lines: [
      { id: 'L1', name: 'خط مونتاژ ۱' },
      { id: 'L2', name: 'خط مونتاژ ۲' },
      { id: 'L3', name: 'خط رنگ' }
    ],
    defectCodes: [
      { id: 'D001', name: 'خراش سطحی' },
      { id: 'D002', name: 'تغییر رنگ' },
      { id: 'D003', name: 'تلورانس ابعادی' },
      { id: 'D004', name: 'نشتی' },
      { id: 'D005', name: 'جوش ناقص' }
    ]
  };

  // ---------------------------------------------------------------------------
  // DOM
  // ---------------------------------------------------------------------------

  const el = {
    form:             document.getElementById('inspection-form'),
    partSelect:       document.getElementById('inp-part'),
    lineSelect:       document.getElementById('inp-line'),
    shiftSelect:      document.getElementById('inp-shift'),
    inspectorInput:   document.getElementById('inp-inspector'),
    totalInput:       document.getElementById('inp-total'),
    dateInput:        document.getElementById('inp-date'),
    defectsContainer: document.getElementById('defects-container'),
    defectsEmpty:     document.getElementById('defects-empty'),
    btnAddDefect:     document.getElementById('btn-add-defect'),
    btnSaveDraft:     document.getElementById('btn-save-draft'),
    btnReset:         document.getElementById('btn-reset'),
    savedCounter:     document.getElementById('saved-counter'),
    toast:            document.getElementById('toast')
  };

  const optionLists = { defectCodes: [] };
  let rowCounter = 0;

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  const escapeHtml = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[m]));

  const uuid = () => {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  };

  const safe = (fn, fallback) => {
    try { return fn(); } catch (err) { console.warn('[inspection]', err); return fallback; }
  };

  // ---------------------------------------------------------------------------
  // Select population
  // ---------------------------------------------------------------------------

  function getCollection(key, fallback) {
    const mock = window.MockData || window.MOCK || {};
    const direct = mock[key];
    if (Array.isArray(direct)) return direct;
    const getter = `get${key.charAt(0).toUpperCase()}${key.slice(1)}`;
    if (typeof mock[getter] === 'function') {
      const out = safe(() => mock[getter](), null);
      if (Array.isArray(out)) return out;
    }
    return fallback;
  }

  function fillSelect(select, items, valueKey = 'id', labelKey = 'name', placeholder) {
    if (!select) return;
    select.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = placeholder || '— انتخاب کنید —';
    select.appendChild(ph);
    (items || []).forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item[valueKey] ?? '';
      opt.textContent = item[labelKey] || item.name || item[valueKey] || '';
      select.appendChild(opt);
    });
  }

  function populateSelects() {
    const parts = getCollection('parts', FALLBACK.parts);
    const lines = getCollection('lines', FALLBACK.lines);
    const codes = getCollection('defectCodes', FALLBACK.defectCodes);

    optionLists.defectCodes = codes;

    fillSelect(el.partSelect, parts, 'id', 'name', '— انتخاب قطعه —');
    fillSelect(el.lineSelect, lines, 'id', 'name', '— انتخاب خط —');
  }

  // ---------------------------------------------------------------------------
  // Defect rows
  // ---------------------------------------------------------------------------

  const optionsHTML = (items) => items
    .map((it) => `<option value="${escapeHtml(it.value ?? it.id)}">${escapeHtml(it.label ?? it.name)}</option>`)
    .join('');

  function buildDefectRow() {
    rowCounter += 1;

    const codesHtml = optionLists.defectCodes
      .map((c) => {
        const val = escapeHtml(c.id || c.code || '');
        const label = escapeHtml(`${c.id || c.code || ''} — ${c.name || c.description || ''}`);
        return `<option value="${val}">${label}</option>`;
      })
      .join('');

    const wrapper = document.createElement('div');
    wrapper.className = 'defect-row';
    wrapper.dataset.rowId = `d-${rowCounter}`;
    wrapper.innerHTML = `
      <div class="defect-row__grid">
        <div class="form-field">
          <label>کد عیب <span class="req">*</span></label>
          <select data-field="defectCode" required aria-required="true">
            <option value="">— انتخاب —</option>
            ${codesHtml}
          </select>
        </div>
        <div class="form-field">
          <label>کلاس شدت <span class="req">*</span></label>
          <select data-field="severityClass" required aria-required="true">
            <option value="">— انتخاب —</option>
            ${optionsHTML(SEVERITY_CLASSES)}
          </select>
        </div>
        <div class="form-field">
          <label>عنوان ایراد <span class="req">*</span></label>
          <select data-field="defectTitle" required aria-required="true">
            <option value="">— انتخاب —</option>
            ${optionsHTML(DEFECT_TITLES)}
          </select>
        </div>
        <div class="form-field">
          <label>تعداد <span class="req">*</span></label>
          <input type="number" data-field="quantity" min="1" step="1"
                 value="1" required inputmode="numeric">
        </div>
        <div class="form-field">
          <label>محل <span class="req">*</span></label>
          <input type="text" data-field="location" maxlength="64"
                 placeholder="مثلاً درزِ درب" required>
        </div>
        <button type="button" class="btn btn--danger defect-row__remove"
                aria-label="حذف این عیب" title="حذف">×</button>
      </div>
      <div class="defect-row__description">
        <div class="form-field form-field--wide">
          <label>شرح کامل ایراد <span class="req">*</span></label>
          <textarea data-field="description" rows="2" maxlength="500"
                    placeholder="شرح کامل ایراد را بنویسید…" required></textarea>
        </div>
      </div>
    `;

    wrapper.querySelector('.defect-row__remove').addEventListener('click', () => {
      wrapper.remove();
      updateDefectsEmpty();
    });

    return wrapper;
  }

  function addDefectRow() {
    el.defectsContainer.appendChild(buildDefectRow());
    updateDefectsEmpty();
  }

  function updateDefectsEmpty() {
    const count = el.defectsContainer.querySelectorAll('.defect-row').length;
    el.defectsEmpty.hidden = count > 0;
    if (count === 0) {
      el.defectsEmpty.textContent = 'حداقل یک عیب باید ثبت شود.';
      el.defectsEmpty.classList.remove('form-error--block');
    }
  }

  function readDefectRows() {
    const rows = Array.from(el.defectsContainer.querySelectorAll('.defect-row'));
    return rows.map((row) => {
      const titleSel = row.querySelector('[data-field="defectTitle"]');
      const classSel = row.querySelector('[data-field="severityClass"]');
      return {
        defectCode:       (row.querySelector('[data-field="defectCode"]')?.value || '').trim(),
        severityClass:    (classSel?.value || '').trim(),
        severityClassLabel: (classSel?.selectedOptions?.[0]?.textContent || '').trim(),
        defectTitle:      (titleSel?.value || '').trim(),
        defectTitleLabel: (titleSel?.selectedOptions?.[0]?.textContent || '').trim(),
        quantity:         parseInt(row.querySelector('[data-field="quantity"]')?.value, 10) || 0,
        location:         (row.querySelector('[data-field="location"]')?.value || '').trim(),
        description:      (row.querySelector('[data-field="description"]')?.value || '').trim()
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Validation
  // ---------------------------------------------------------------------------

  /** Mark empty/invalid fields inside each defect row with `has-error`. */
  function validateDefectRows() {
    const rows = Array.from(el.defectsContainer.querySelectorAll('.defect-row'));
    let invalid = false;

    rows.forEach((row) => {
      row.querySelectorAll('[data-field]').forEach((field) => {
        field.classList.remove('has-error');
        field.removeAttribute('aria-invalid');

        const raw = field.value ?? '';
        const isEmpty = !String(raw).trim();
        const isBadQty = field.dataset.field === 'quantity' &&
          (!Number.isFinite(parseInt(raw, 10)) || parseInt(raw, 10) < 1);

        if ((field.required && isEmpty) || isBadQty) {
          field.classList.add('has-error');
          field.setAttribute('aria-invalid', 'true');
          invalid = true;
        }
      });
    });

    return invalid;
  }

  function validate() {
    const errors = {};

    if (!el.partSelect.value)   errors['inp-part']      = 'انتخاب قطعه الزامی است';
    if (!el.lineSelect.value)   errors['inp-line']      = 'انتخاب خط تولید الزامی است';
    if (!el.shiftSelect.value)  errors['inp-shift']     = 'انتخاب شیفت الزامی است';
    if (!el.inspectorInput.value.trim())
                                errors['inp-inspector'] = 'نام یا کد بازرس الزامی است';

    const total = parseInt(el.totalInput.value, 10);
    if (!Number.isFinite(total) || total < 1) {
      errors['inp-total'] = 'تعداد بازرسی‌شده باید عددی مثبت باشد';
    }

    const defects = readDefectRows();
    if (defects.length === 0) {
      errors['__defects__'] = 'حداقل یک عیب باید ثبت شود';
    }

    const hasRowErrors = validateDefectRows();
    if (hasRowErrors) {
      errors['__defects__'] = 'همه فیلدهای هر ردیف عیب الزامی هستند (کد، کلاس، عنوان، محل، شرح)';
    }

    let totalDefectQty = 0;
    defects.forEach((d) => { totalDefectQty += d.quantity || 0; });

    if (Number.isFinite(total) && total > 0 && totalDefectQty > total) {
      errors['__defects__'] =
        'مجموع تعداد عیوب نمی‌تواند از تعداد بازرسی‌شده بیشتر باشد';
    }

    return { valid: Object.keys(errors).length === 0, errors };
  }

  function clearErrors() {
    el.form.querySelectorAll('.form-error').forEach((n) => { n.textContent = ''; });
    el.form.querySelectorAll('.has-error').forEach((n) => {
      n.classList.remove('has-error');
      n.removeAttribute('aria-invalid');
    });
    el.defectsEmpty.classList.remove('form-error--block');
  }

  function showErrors(errors) {
    clearErrors();

    Object.entries(errors).forEach(([key, msg]) => {
      if (key === '__defects__') return;
      const field = el.form.querySelector(`#${key}`);
      const errEl = el.form.querySelector(`.form-error[data-for="${key}"]`);
      if (field) {
        field.classList.add('has-error');
        field.setAttribute('aria-invalid', 'true');
      }
      if (errEl) errEl.textContent = msg;
    });

    if (errors['__defects__']) {
      el.defectsEmpty.hidden = false;
      el.defectsEmpty.textContent = errors['__defects__'];
      el.defectsEmpty.classList.add('form-error--block');
    }
  }

  // ---------------------------------------------------------------------------
  // Record building & persistence
  // ---------------------------------------------------------------------------

  function buildRecord(status /* 'draft' | 'pending_sync' */) {
    const defects = readDefectRows();
    const totalInspected = parseInt(el.totalInput.value, 10) || 0;

    return {
      id: `insp_${uuid()}`,
      type: 'qc_inspection',
      version: 1,
      createdAt: new Date().toISOString(),
      inspectedAt: el.dateInput.value || new Date().toISOString(),

      partId:      el.partSelect.value,
      partName:    el.partSelect.options[el.partSelect.selectedIndex]?.textContent || '',
      lineId:      el.lineSelect.value,
      lineName:    el.lineSelect.options[el.lineSelect.selectedIndex]?.textContent || '',
      shift:       el.shiftSelect.value,
      inspectorId: el.inspectorInput.value.trim(),

      totalInspected,
      totalDefects: defects.reduce((s, d) => s + (d.quantity || 0), 0),
      defects,

      status,
      syncStatus: status === 'draft' ? 'not_synced' : 'pending'
    };
  }

  async function persistRecord(record) {
    if (!window.Store) throw new Error('Store module unavailable');

    if (typeof window.Store.add === 'function') {
      try { return await window.Store.add(STORE_NAME, record); }
      catch (_) { /* fall through */ }
    }
    if (typeof window.Store.put === 'function') {
      try {
        return await window.Store.put(STORE_NAME, { key: record.id, value: record });
      } catch (_) {
        return await window.Store.put(STORE_NAME, record);
      }
    }
    throw new Error('No compatible write method on Store');
  }

  async function refreshSavedCounter() {
    if (!el.savedCounter) return;
    let count = null;
    if (typeof window.Store?.count === 'function') {
      count = await safe(() => window.Store.count(STORE_NAME), null);
    }
    if (count == null && typeof window.Store?.getAll === 'function') {
      const all = await safe(() => window.Store.getAll(STORE_NAME), null);
      if (Array.isArray(all)) count = all.length;
    }
    el.savedCounter.textContent =
      count == null ? '—' : `بازرسی‌های ذخیره‌شده: ${count.toLocaleString('fa-IR')}`;
  }

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

  async function handleSubmit(e) {
    e.preventDefault();
    const { valid, errors } = validate();
    if (!valid) {
      showErrors(errors);
      showToast('لطفاً خطاهای فرم را برطرف کنید', 'error');
      return;
    }
    clearErrors();

    const record = buildRecord('pending_sync');
    try {
      await persistRecord(record);
      showToast('بازرسی ثبت شد و برای همگام‌سازی در صف قرار گرفت', 'success');
      resetForm({ keepMeta: true });
      refreshSavedCounter();
    } catch (err) {
      console.error('[inspection] persist failed', err);
      showToast('خطا در ذخیره‌سازی — داده ذخیره نشد', 'error');
    }
  }

  async function handleSaveDraft() {
    const hasAny =
      el.partSelect.value ||
      el.lineSelect.value ||
      el.inspectorInput.value.trim() ||
      el.defectsContainer.querySelectorAll('.defect-row').length > 0;

    if (!hasAny) {
      showToast('فرم خالی است — چیزی برای ذخیره وجود ندارد', 'error');
      return;
    }

    const record = buildRecord('draft');
    try {
      await persistRecord(record);
      showToast('پیش‌نویس ذخیره شد', 'success');
      refreshSavedCounter();
    } catch (err) {
      console.error('[inspection] draft persist failed', err);
      showToast('خطا در ذخیره پیش‌نویس', 'error');
    }
  }

  function resetForm({ keepMeta = false } = {}) {
    const kept = keepMeta ? {
      part: el.partSelect.value,
      line: el.lineSelect.value,
      shift: el.shiftSelect.value,
      inspector: el.inspectorInput.value
    } : null;

    el.form.reset();
    el.defectsContainer.innerHTML = '';
    clearErrors();
    updateDefectsEmpty();
    addDefectRow();

    if (kept) {
      el.partSelect.value = kept.part;
      el.lineSelect.value = kept.line;
      el.shiftSelect.value = kept.shift;
      el.inspectorInput.value = kept.inspector;
    }
    setDefaultDate();
  }

  // ---------------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------------

  function showToast(message, type = 'info') {
    if (!el.toast) return;
    el.toast.textContent = message;
    el.toast.className = `toast toast--${type} toast--visible`;
    clearTimeout(el.toast._timer);
    el.toast._timer = setTimeout(() => {
      el.toast.classList.remove('toast--visible');
    }, 3500);
  }

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------

  function setDefaultDate() {
    if (!el.dateInput) return;
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    el.dateInput.value = now.toISOString().slice(0, 16);
  }

  function init() {
    if (!el.form) {
      console.warn('[inspection] form element missing');
      return;
    }

    populateSelects();
    setDefaultDate();
    addDefectRow();

    el.btnAddDefect.addEventListener('click', addDefectRow);
    el.form.addEventListener('submit', handleSubmit);
    el.btnSaveDraft.addEventListener('click', handleSaveDraft);
    el.btnReset.addEventListener('click', () => {
      if (confirm('فرم پاک شود؟ داده‌های ذخیره‌نشده از دست خواهند رفت.')) {
        resetForm();
      }
    });

    // Live-clear field-level errors on edit (form-level + defect rows).
    el.form.addEventListener('input', (e) => {
      const t = e.target;
      if (!t.classList?.contains('has-error')) return;
      t.classList.remove('has-error');
      t.removeAttribute('aria-invalid');
      const errEl = el.form.querySelector(`.form-error[data-for="${t.id}"]`);
      if (errEl) errEl.textContent = '';
    });

    refreshSavedCounter();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
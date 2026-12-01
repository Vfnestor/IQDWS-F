/**
 * pages/supplier.js — Supplier Portal controller (Phase 5)
 *
 * Responsibilities:
 *   - Render master list of suppliers with grade badge & quality bar
 *   - Master-detail: click supplier → render scorecard + inspections
 *   - Modal form to record incoming inspection
 *   - Live scorecard recomputation after new inspection
 *
 * State is in-memory (single-page); no URL routing for now.
 */
(function () {
  'use strict';

  const S = window.Supplier;

  // ----------------------------------------------------------------
  // DOM
  // ----------------------------------------------------------------

  const el = {
    // Master
    search:               document.getElementById('supplier-search'),
    supplierList:         document.getElementById('supplier-list'),
    supplierListEmpty:    document.getElementById('supplier-list-empty'),

    // Detail
    detailEmpty:          document.getElementById('supplier-detail-empty'),
    detailContent:        document.getElementById('supplier-detail-content'),

    // Top actions
    btnNewInspection:     document.getElementById('btn-new-inspection'),

    // Modal
    modal:                document.getElementById('inspection-modal'),
    modalClose:           document.getElementById('modal-close'),
    modalCancel:          document.getElementById('modal-cancel'),
    modalSubmit:          document.getElementById('modal-submit'),
    form:                 document.getElementById('inspection-form'),

    inspSupplier:         document.getElementById('insp-supplier'),
    inspPart:             document.getElementById('insp-part'),
    inspPO:               document.getElementById('insp-po'),
    inspLot:              document.getElementById('insp-lot'),
    inspReceivedAt:       document.getElementById('insp-receivedAt'),
    inspShipmentQty:      document.getElementById('insp-shipmentQty'),
    inspSampleSize:       document.getElementById('insp-sampleSize'),
    inspResult:           document.getElementById('insp-result'),
    inspInspectorId:      document.getElementById('insp-inspectorId'),
    inspNotes:            document.getElementById('insp-notes'),
    defectsContainer:     document.getElementById('defects-container'),
    defectsError:         document.getElementById('defects-error'),
    btnAddDefect:         document.getElementById('btn-add-defect'),

    toast:                document.getElementById('toast')
  };

  // ----------------------------------------------------------------
  // State
  // ----------------------------------------------------------------

  const state = {
    suppliers: [],
    inspections: [],
    scorecards: [],
    searchQuery: '',
    selectedSupplierId: null,
    defectRowCount: 0
  };

  // ----------------------------------------------------------------
  // Helpers
  // ----------------------------------------------------------------

  const faNumber = S.faNumber;
  const escapeHtml = S.escapeHtml;

  function showToast(message, type = 'info') {
    if (!el.toast) return;
    el.toast.textContent = message;
    el.toast.className = `toast toast--${type} toast--visible`;
    clearTimeout(el.toast._timer);
    el.toast._timer = setTimeout(
      () => el.toast.classList.remove('toast--visible'), 4000
    );
  }

  // ----------------------------------------------------------------
  // Data loading
  // ----------------------------------------------------------------

  async function loadData() {
    await S.ensureSeeded();
    state.suppliers = await S.getAllSuppliers();
    state.inspections = await S.getAllInspections();
    state.scorecards = state.suppliers.map((sup) =>
      S.computeScorecard(sup, state.inspections)
    );
  }

  // ----------------------------------------------------------------
  // Master: supplier cards
  // ----------------------------------------------------------------

  function gradeClass(grade) {
    if (grade === 'A' || grade === 'B' || grade === 'C') return grade;
    return 'N';
  }

  function renderSupplierList() {
    const q = state.searchQuery.toLowerCase();
    const filtered = state.scorecards.filter((sc) => {
      if (!q) return true;
      const hay = `${sc.supplier.name || ''} ${sc.supplier.code || ''} ${sc.supplier.category || ''}`.toLowerCase();
      return hay.includes(q);
    });

    if (!filtered.length) {
      el.supplierList.innerHTML = '';
      el.supplierListEmpty.hidden = false;
      return;
    }
    el.supplierListEmpty.hidden = true;

    el.supplierList.innerHTML = filtered.map((sc) => {
      const sup = sc.supplier;
      const grade = sc.grade;
      const gradeCls = gradeClass(grade);
      const isSelected = state.selectedSupplierId === sup.id;
      const scoreText = sc.qualityScore != null
        ? `${faNumber(Math.round(sc.qualityScore))}٪`
        : '—';
      const barWidth = sc.qualityScore != null ? Math.max(2, Math.min(100, sc.qualityScore)) : 2;
      const meta = `${faNumber(sc.total)} بازرسی`;

      return `
        <li>
          <button type="button"
                  class="supplier-card ${isSelected ? 'is-selected' : ''}"
                  data-supplier-id="${escapeHtml(sup.id)}"
                  aria-pressed="${isSelected}">
            <div class="supplier-card__header">
              <span class="supplier-card__name">${escapeHtml(sup.name)}</span>
              <span class="grade-badge grade-badge--${gradeCls}" title="نمره کیفیت">
                ${grade || '—'}
              </span>
            </div>
            <span class="supplier-card__code">${escapeHtml(sup.code)}</span>
            <div class="supplier-card__meta">
              <span>${escapeHtml(sup.category || '—')}</span>
              <span>·</span>
              <span>${meta}</span>
            </div>
            <div class="supplier-card__bar" title="نمره کیفیت: ${scoreText}">
              <div class="supplier-card__bar-fill supplier-card__bar-fill--${gradeCls}"
                   style="width: ${barWidth}%"></div>
            </div>
          </button>
        </li>
      `;
    }).join('');

    el.supplierList.querySelectorAll('[data-supplier-id]').forEach((btn) => {
      btn.addEventListener('click', () => selectSupplier(btn.dataset.supplierId));
    });
  }

  // ----------------------------------------------------------------
  // Detail: scorecard
  // ----------------------------------------------------------------

  function selectSupplier(id) {
    state.selectedSupplierId = id;
    renderSupplierList();
    renderDetail();
    // On mobile, scroll detail into view.
    if (window.matchMedia('(max-width: 900px)').matches) {
      el.detailContent.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function renderDetail() {
    const id = state.selectedSupplierId;
    if (!id) {
      el.detailEmpty.hidden = false;
      el.detailContent.hidden = true;
      return;
    }
    const sc = state.scorecards.find((s) => s.supplier.id === id);
    if (!sc) {
      el.detailEmpty.hidden = false;
      el.detailContent.hidden = true;
      return;
    }

    el.detailEmpty.hidden = true;
    el.detailContent.hidden = false;

    const sup = sc.supplier;
    const gradeCls = gradeClass(sc.grade);
    const statusLabel = sup.status === 'active' ? 'فعال' : 'غیرفعال';
    const statusCls = sup.status === 'active' ? 'active' : 'inactive';

    const scoreText = sc.qualityScore != null
      ? `${faNumber(Math.round(sc.qualityScore))}٪`
      : '—';
    const scoreCls = sc.qualityScore == null ? ''
      : sc.qualityScore >= 90 ? 'scorecard-card__value--good'
      : sc.qualityScore >= 75 ? 'scorecard-card__value--warn'
      : 'scorecard-card__value--danger';

    const rejText = sc.rejectionRate != null
      ? `${faNumber(Math.round(sc.rejectionRate * 10) / 10)}٪`
      : '—';
    const rejCls = sc.rejectionRate == null ? ''
      : sc.rejectionRate <= 5 ? 'scorecard-card__value--good'
      : sc.rejectionRate <= 15 ? 'scorecard-card__value--warn'
      : 'scorecard-card__value--danger';

    el.detailContent.innerHTML = `
      <div class="supplier-detail__header">
        <div>
          <h2 class="supplier-detail__title">${escapeHtml(sup.name)}</h2>
          <p class="supplier-detail__subtitle">
            ${escapeHtml(sup.code)} · ${escapeHtml(sup.category || '—')}
          </p>
        </div>
        <div class="supplier-detail__badges">
          <span class="status-pill status-pill--${statusCls}">${statusLabel}</span>
          <span class="grade-badge grade-badge--${gradeCls}" title="نمره کیفیت">
            ${sc.grade || '—'}
          </span>
          <button type="button" class="btn btn--primary btn--sm"
                  data-action="new-inspection" data-supplier-id="${escapeHtml(sup.id)}">
            + بازرسی برای این تامین‌کننده
          </button>
        </div>
      </div>

      <div class="scorecard-grid">
        <div class="scorecard-card">
          <span class="scorecard-card__label">تعداد بازرسی</span>
          <span class="scorecard-card__value">${faNumber(sc.total)}</span>
          <span class="scorecard-card__meta">
            ${faNumber(sc.accepted)} پذیرش · ${faNumber(sc.rejected)} رد · ${faNumber(sc.conditional)} مشروط
          </span>
        </div>
        <div class="scorecard-card">
          <span class="scorecard-card__label">نرخ رد (Rejection Rate)</span>
          <span class="scorecard-card__value ${rejCls}">${rejText}</span>
          <span class="scorecard-card__meta">از ${faNumber(sc.total)} بازرسی</span>
        </div>
        <div class="scorecard-card">
          <span class="scorecard-card__label">نمره کیفیت</span>
          <span class="scorecard-card__value ${scoreCls}">${scoreText}</span>
          <span class="scorecard-card__meta">
            ${sc.grade ? `رتبه ${sc.grade}` : 'بدون داده کافی'}
          </span>
        </div>
        <div class="scorecard-card">
          <span class="scorecard-card__label">عیوب یافت‌شده</span>
          <span class="scorecard-card__value">${faNumber(sc.totalDefects)}</span>
          <span class="scorecard-card__meta">
            از ${faNumber(sc.totalSample)} نمونه
          </span>
        </div>
      </div>

      <h3 class="section-title">آخرین بازرسی‌های ورودی</h3>
      <div class="inspection-table-wrap">
        ${renderInspectionsTable(sc.inspections)}
      </div>
    `;

    const newBtn = el.detailContent.querySelector('[data-action="new-inspection"]');
    if (newBtn) {
      newBtn.addEventListener('click', () => openModal({ supplierId: sup.id }));
    }
  }

  function renderInspectionsTable(inspections) {
    if (!inspections || !inspections.length) {
      return `<div class="empty-state"><p>بازرسی‌ای برای این تامین‌کننده ثبت نشده است.</p></div>`;
    }
    const sorted = inspections.slice().sort(
      (a, b) => new Date(b.receivedAt || 0) - new Date(a.receivedAt || 0)
    );
    const rows = sorted.slice(0, 10).map((i) => `
      <tr>
        <td><code>${escapeHtml(i.poNumber || '—')}</code></td>
        <td>${escapeHtml(i.partName || '—')}</td>
        <td>${faNumber(i.sampleSize)}</td>
        <td>${faNumber(i.totalDefectQuantity)}</td>
        <td>
          <span class="result-badge result-badge--${escapeHtml(i.result)}">
            ${resultLabel(i.result)}
          </span>
        </td>
        <td>${S.faDate(i.receivedAt)}</td>
      </tr>
    `).join('');

    return `
      <table class="inspection-table">
        <thead>
          <tr>
            <th>PO</th>
            <th>قطعه</th>
            <th>نمونه</th>
            <th>عیوب</th>
            <th>نتیجه</th>
            <th>تاریخ</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  const resultLabel = (r) => ({
    accepted: 'پذیرفته', rejected: 'رد', conditional: 'مشروط'
  }[r] || r);

  // ----------------------------------------------------------------
  // Modal
  // ----------------------------------------------------------------

  function openModal({ supplierId = null } = {}) {
    if (!state.suppliers.length) {
      showToast('هنوز تامین‌کننده‌ای ثبت نشده است', 'error');
      return;
    }

    // Populate supplier select
    el.inspSupplier.innerHTML = '<option value="">— انتخاب —</option>' +
      state.suppliers.map((s) =>
        `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.code)})</option>`
      ).join('');
    if (supplierId) el.inspSupplier.value = supplierId;

    // Populate parts select (from mock or fallback)
    const parts = S.safe(
      () => (window.MockData?.parts || null),
      null
    ) || [
      { id: 'P001', name: 'دریچه سوپاپ' },
      { id: 'P002', name: 'پوسته پمپ' },
      { id: 'P003', name: 'دسته فرمان' }
    ];
    el.inspPart.innerHTML = '<option value="">— انتخاب —</option>' +
      parts.map((p) =>
        `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`
      ).join('');

    // Reset form
    el.form.reset();
    if (supplierId) el.inspSupplier.value = supplierId;
    el.defectsContainer.innerHTML = '';
    state.defectRowCount = 0;
    el.defectsError.textContent = '';
    clearFormErrors();

    // Default date = now
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    el.inspReceivedAt.value = now.toISOString().slice(0, 16);

    el.modal.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    el.modal.hidden = true;
    document.body.style.overflow = '';
  }

  // ----------------------------------------------------------------
  // Defect rows
  // ----------------------------------------------------------------

  function buildDefectRow() {
    state.defectRowCount += 1;

    const sevOpts = S.SEVERITY_CLASSES
      .map((c) => `<option value="${escapeHtml(c.value)}">${escapeHtml(c.label)}</option>`)
      .join('');
    const titleOpts = S.DEFECT_TITLES
      .map((d) => `<option value="${escapeHtml(d.value)}">${escapeHtml(d.label)}</option>`)
      .join('');

    const wrapper = document.createElement('div');
    wrapper.className = 'defect-row';
    wrapper.dataset.rowId = `d-${state.defectRowCount}`;
    wrapper.innerHTML = `
      <div class="defect-row__grid">
        <div class="form-field">
          <label>کلاس شدت <span class="req">*</span></label>
          <select data-field="severityClass" required>
            <option value="">— انتخاب —</option>
            ${sevOpts}
          </select>
        </div>
        <div class="form-field">
          <label>تعداد <span class="req">*</span></label>
          <input type="number" data-field="quantity" min="1" step="1"
                 value="1" required inputmode="numeric">
        </div>
        <div class="form-field">
          <label>عنوان ایراد <span class="req">*</span></label>
          <select data-field="defectTitle" required>
            <option value="">— انتخاب —</option>
            ${titleOpts}
          </select>
        </div>
        <div class="form-field">
          <label>محل</label>
          <input type="text" data-field="location" maxlength="64" placeholder="اختیاری">
        </div>
        <button type="button" class="btn btn--danger defect-row__remove"
                aria-label="حذف">×</button>
      </div>
      <div class="defect-row__description">
        <div class="form-field form-field--wide">
          <label>شرح ایراد <span class="req">*</span></label>
          <textarea data-field="description" rows="2" maxlength="500"
                    placeholder="شرح کامل ایراد…" required></textarea>
        </div>
      </div>
    `;

    wrapper.querySelector('.defect-row__remove').addEventListener('click', () => {
      wrapper.remove();
    });

    return wrapper;
  }

  function readDefectRows() {
    return Array.from(el.defectsContainer.querySelectorAll('.defect-row')).map((row) => {
      const sevSel = row.querySelector('[data-field="severityClass"]');
      const titleSel = row.querySelector('[data-field="defectTitle"]');
      return {
        severityClass: sevSel?.value || '',
        severityClassLabel: sevSel?.selectedOptions?.[0]?.textContent || '',
        defectTitle: titleSel?.value || '',
        defectTitleLabel: titleSel?.selectedOptions?.[0]?.textContent || '',
        quantity: parseInt(row.querySelector('[data-field="quantity"]')?.value, 10) || 0,
        location: (row.querySelector('[data-field="location"]')?.value || '').trim(),
        description: (row.querySelector('[data-field="description"]')?.value || '').trim()
      };
    });
  }

  // ----------------------------------------------------------------
  // Form validation
  // ----------------------------------------------------------------

  function clearFormErrors() {
    el.form.querySelectorAll('.form-error').forEach((n) => { n.textContent = ''; });
    el.form.querySelectorAll('.has-error').forEach((n) => {
      n.classList.remove('has-error');
      n.removeAttribute('aria-invalid');
    });
  }

  function showFieldError(fieldId, message) {
    const field = document.getElementById(fieldId);
    const errEl = el.form.querySelector(`.form-error[data-for="${fieldId}"]`);
    if (field) {
      field.classList.add('has-error');
      field.setAttribute('aria-invalid', 'true');
    }
    if (errEl) errEl.textContent = message;
  }

  function validateForm() {
    clearFormErrors();
    el.defectsError.textContent = '';
    let valid = true;

    const supplierId = el.inspSupplier.value;
    const partId = el.inspPart.value;
    const po = el.inspPO.value.trim();
    const receivedAt = el.inspReceivedAt.value;
    const shipmentQty = parseInt(el.inspShipmentQty.value, 10);
    const sampleSize = parseInt(el.inspSampleSize.value, 10);
    const result = el.inspResult.value;

    if (!supplierId) { showFieldError('insp-supplier', 'انتخاب تامین‌کننده الزامی است'); valid = false; }
    if (!partId)     { showFieldError('insp-part', 'انتخاب قطعه الزامی است'); valid = false; }
    if (!po)         { showFieldError('insp-po', 'شماره سفارش الزامی است'); valid = false; }
    if (!receivedAt) { showFieldError('insp-receivedAt', 'تاریخ دریافت الزامی است'); valid = false; }

    if (!Number.isFinite(shipmentQty) || shipmentQty < 1) {
      showFieldError('insp-shipmentQty', 'تعداد محموله باید عددی مثبت باشد');
      valid = false;
    }
    if (!Number.isFinite(sampleSize) || sampleSize < 1) {
      showFieldError('insp-sampleSize', 'اندازه نمونه باید عددی مثبت باشد');
      valid = false;
    } else if (Number.isFinite(shipmentQty) && sampleSize > shipmentQty) {
      showFieldError('insp-sampleSize', 'اندازه نمونه نمی‌تواند از تعداد محموله بیشتر باشد');
      valid = false;
    }
    if (!result) { showFieldError('insp-result', 'انتخاب نتیجه بازرسی الزامی است'); valid = false; }

    // Defects consistency
    const defects = readDefectRows();
    if (result === 'accepted' && defects.length > 0) {
      el.defectsError.textContent = 'برای محموله پذیرفته‌شده نباید عیبی ثبت شود';
      valid = false;
    }
    if ((result === 'rejected' || result === 'conditional') && defects.length === 0) {
      el.defectsError.textContent = 'برای محموله رد/مشروط باید حداقل یک عیب ثبت شود';
      valid = false;
    }

    // Validate defect fields
    defects.forEach((d) => {
      if (!d.severityClass || !d.defectTitle || d.quantity < 1 || !d.description) {
        el.defectsError.textContent =
          'همه فیلدهای اجباری هر ردیف عیب باید پر شوند (کلاس، تعداد، عنوان، شرح)';
        valid = false;
      }
    });

    const totalDefectQty = defects.reduce((s, d) => s + d.quantity, 0);
    if (Number.isFinite(sampleSize) && totalDefectQty > sampleSize) {
      el.defectsError.textContent =
        'مجموع تعداد عیوب نمی‌تواند از اندازه نمونه بیشتر باشد';
      valid = false;
    }

    return valid;
  }

  // ----------------------------------------------------------------
  // Submit
  // ----------------------------------------------------------------

  async function handleSubmit(e) {
    e.preventDefault();
    if (!validateForm()) {
      showToast('لطفاً خطاهای فرم را برطرف کنید', 'error');
      return;
    }

    const supplierId = el.inspSupplier.value;
    const sup = state.suppliers.find((s) => s.id === supplierId);
    if (!sup) {
      showToast('تامین‌کننده یافت نشد', 'error');
      return;
    }
    const partId = el.inspPart.value;
    const partName = el.inspPart.options[el.inspPart.selectedIndex]?.textContent || '';

    const defects = readDefectRows();
    const totalDefectQty = defects.reduce((s, d) => s + d.quantity, 0);

    const record = {
      id: `inc_${S.uuid()}`,
      type: 'incoming_inspection',
      version: 1,
      supplierId: sup.id,
      supplierName: sup.name,
      partId,
      partName,
      poNumber: el.inspPO.value.trim(),
      lotNumber: el.inspLot.value.trim(),
      receivedAt: new Date(el.inspReceivedAt.value).toISOString(),
      shipmentQuantity: parseInt(el.inspShipmentQty.value, 10),
      sampleSize: parseInt(el.inspSampleSize.value, 10),
      inspectedQuantity: parseInt(el.inspSampleSize.value, 10),
      result: el.inspResult.value,
      defects,
      totalDefectQuantity: totalDefectQty,
      inspectorId: el.inspInspectorId.value.trim(),
      notes: el.inspNotes.value.trim(),
      createdAt: new Date().toISOString(),
      syncStatus: 'pending'
    };

    el.modalSubmit.disabled = true;
    el.modalSubmit.textContent = 'در حال ذخیره…';
    try {
      await S.persistInspection(record);
      showToast('بازرسی ورودی ثبت شد', 'success');
      closeModal();
      await loadData();
      renderSupplierList();
      if (state.selectedSupplierId === sup.id) renderDetail();
      else selectSupplier(sup.id);
    } catch (err) {
      console.error('[supplier] persist failed', err);
      showToast(`خطا در ذخیره: ${err?.message || 'نامشخص'}`, 'error');
    } finally {
      el.modalSubmit.disabled = false;
      el.modalSubmit.textContent = 'ثبت بازرسی';
    }
  }

  // ----------------------------------------------------------------
  // Init
  // ----------------------------------------------------------------

  async function init() {
    if (!el.supplierList) return;

    // Filters
    el.search.addEventListener('input', () => {
      state.searchQuery = el.search.value.trim();
      renderSupplierList();
    });

    // Modal triggers
    el.btnNewInspection.addEventListener('click', () => openModal());
    el.modalClose.addEventListener('click', closeModal);
    el.modalCancel.addEventListener('click', closeModal);
    el.modal.addEventListener('click', (e) => {
      if (e.target === el.modal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el.modal.hidden) closeModal();
    });

    // Defects
    el.btnAddDefect.addEventListener('click', () => {
      el.defectsContainer.appendChild(buildDefectRow());
    });

    // Submit
    el.form.addEventListener('submit', handleSubmit);

    // Live-clear field errors
    el.form.addEventListener('input', (e) => {
      const t = e.target;
      if (!t.classList?.contains('has-error')) return;
      t.classList.remove('has-error');
      t.removeAttribute('aria-invalid');
      const errEl = el.form.querySelector(`.form-error[data-for="${t.id}"]`);
      if (errEl) errEl.textContent = '';
    });

    // Load
    try {
      await loadData();
      renderSupplierList();
    } catch (err) {
      console.error('[supplier] init failed', err);
      el.supplierList.innerHTML =
        `<li class="empty-state"><p>خطا در بارگذاری: ${escapeHtml(err?.message || '')}</p></li>`;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
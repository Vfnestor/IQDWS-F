/**
 * modules/ncr/detail.js — NCR create / edit / detail controller (Phase 4)
 *
 * Updated in this revision:
 *   - Replaced legacy severity (minor/major/critical) with A/B/C/S/P classes
 *   - Added defect title (عنوان ایراد) with 12 Persian options
 *   - Description, line, detectedAt, createdBy, assignedTo now mandatory
 *   - Record stores both slug + label for severity class & defect title
 */
(function () {
  'use strict';

  const N = window.NCR;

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

  const el = {
    form:           document.getElementById('ncr-form'),
    pageTitle:      document.getElementById('page-title'),
    pageSubtitle:   document.getElementById('page-subtitle'),

    statusBar:      document.getElementById('status-bar'),
    currentStatus:  document.getElementById('current-status'),
    transitions:    document.getElementById('transitions'),

    historySection: document.getElementById('history-section'),
    historyList:    document.getElementById('history-timeline'),

    part:           document.getElementById('inp-part'),
    line:           document.getElementById('inp-line'),
    defect:         document.getElementById('inp-defect'),
    severityClass:  document.getElementById('inp-severityClass'),
    defectTitle:    document.getElementById('inp-defectTitle'),
    quantity:       document.getElementById('inp-quantity'),
    detectedAt:     document.getElementById('inp-detectedAt'),
    description:    document.getElementById('inp-description'),
    createdBy:      document.getElementById('inp-createdBy'),
    assignedTo:     document.getElementById('inp-assignedTo'),
    assigneeList:   document.getElementById('assignee-list'),
    rootCause:      document.getElementById('inp-rootCause'),
    corrective:     document.getElementById('inp-corrective'),
    preventive:     document.getElementById('inp-preventive'),
    capaOwner:      document.getElementById('inp-capaOwner'),
    capaDueDate:    document.getElementById('inp-capaDueDate'),
    capaStatus:     document.getElementById('inp-capaStatus'),

    btnSave:        document.getElementById('btn-save'),
    toast:          document.getElementById('toast'),
    modalOverlay:   document.getElementById('modal-overlay'),
    modalTitle:     document.getElementById('modal-title'),
    modalMessage:   document.getElementById('modal-message'),
    modalConfirm:   document.getElementById('modal-confirm'),
    modalCancel:    document.getElementById('modal-cancel')
  };

  const state = { ncr: null, mode: 'create' };

  // ----------------------------------------------------------------
  // Select population
  // ----------------------------------------------------------------

  function fillSelect(select, items, valueKey = 'id', labelKey = 'name', placeholder) {
    if (!select) return;
    select.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = placeholder;
    select.appendChild(ph);
    (items || []).forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item[valueKey] ?? '';
      opt.textContent = item[labelKey] || item.name || item[valueKey] || '';
      select.appendChild(opt);
    });
  }

  function populateSelects() {
    const parts = N.readMockCollection('parts', FALLBACK.parts);
    const lines = N.readMockCollection('lines', FALLBACK.lines);
    const codes = N.readMockCollection('defectCodes', FALLBACK.defectCodes);

    fillSelect(el.part,   parts, 'id', 'name', '— انتخاب قطعه —');
    fillSelect(el.line,   lines, 'id', 'name', '— انتخاب خط —');
    fillSelect(el.defect, codes, 'id', 'name', '— انتخاب کد عیب —');

    // Defect titles come from shared constants
    fillSelect(el.defectTitle, N.DEFECT_TITLES, 'value', 'label', '— انتخاب عنوان —');

    const users = N.readMockCollection('users', []);
    el.assigneeList.innerHTML = users.map((u) => {
      const val = u.id || u.name || '';
      const lbl = u.name || u.id || '';
      return `<option value="${N.escapeHtml(val)}">${N.escapeHtml(lbl)}</option>`;
    }).join('');
  }

  // ----------------------------------------------------------------
  // Load / populate
  // ----------------------------------------------------------------

  async function loadFromUrl() {
    const params = new URLSearchParams(location.search);
    const id = params.get('id');
    if (!id) { state.mode = 'create'; return null; }

    state.mode = 'edit';
    const ncr = await N.getNcr(id);
    if (!ncr) {
      showToast('NCR مورد نظر یافت نشد', 'error');
      setTimeout(() => (location.href = 'list.html'), 1500);
      return null;
    }
    return ncr;
  }

  const toLocalInput = (iso) => {
    try {
      const d = new Date(iso);
      d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
      return d.toISOString().slice(0, 16);
    } catch { return ''; }
  };

  const setDefaultDateTime = () => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    el.detectedAt.value = now.toISOString().slice(0, 16);
  };

  function populateForm(ncr) {
    el.part.value          = ncr.partId || '';
    el.line.value          = ncr.lineId || '';
    el.defect.value        = ncr.defectCode || '';
    el.severityClass.value = ncr.severityClass || 'C';
    el.defectTitle.value   = ncr.defectTitle || '';
    el.quantity.value      = ncr.quantity || 1;
    el.detectedAt.value    = ncr.detectedAt ? toLocalInput(ncr.detectedAt) : '';
    el.description.value   = ncr.description || '';
    el.createdBy.value     = ncr.createdBy || '';
    el.assignedTo.value    = ncr.assignedTo || '';
    el.rootCause.value     = ncr.capa?.rootCause || '';
    el.corrective.value    = ncr.capa?.correctiveAction || '';
    el.preventive.value    = ncr.capa?.preventiveAction || '';
    el.capaOwner.value     = ncr.capa?.capaOwner || '';
    el.capaDueDate.value   = ncr.capa?.capaDueDate || '';
    el.capaStatus.value    = ncr.capa?.capaStatus || 'pending';
  }

  function readForm() {
    const classOpt = el.severityClass.selectedOptions?.[0];
    const titleOpt = el.defectTitle.selectedOptions?.[0];
    return {
      partId:     el.part.value,
      partName:   el.part.options[el.part.selectedIndex]?.textContent || '',
      lineId:     el.line.value,
      lineName:   el.line.options[el.line.selectedIndex]?.textContent || '',
      defectCode: el.defect.value,
      defectDesc: el.defect.options[el.defect.selectedIndex]?.textContent || '',
      severityClass:      el.severityClass.value,
      severityClassLabel: classOpt?.textContent || '',
      defectTitle:        el.defectTitle.value,
      defectTitleLabel:   titleOpt?.textContent || '',
      quantity:   parseInt(el.quantity.value, 10) || 0,
      detectedAt: el.detectedAt.value
        ? new Date(el.detectedAt.value).toISOString()
        : new Date().toISOString(),
      description: el.description.value.trim(),
      createdBy:   el.createdBy.value.trim(),
      assignedTo:  el.assignedTo.value.trim(),
      capa: {
        rootCause:        el.rootCause.value.trim(),
        correctiveAction: el.corrective.value.trim(),
        preventiveAction: el.preventive.value.trim(),
        capaOwner:        el.capaOwner.value.trim(),
        capaDueDate:      el.capaDueDate.value || '',
        capaStatus:       el.capaStatus.value
      }
    };
  }

  // ----------------------------------------------------------------
  // Validation
  // ----------------------------------------------------------------

  function validate() {
    const errors = {};

    if (!el.part.value)          errors['inp-part']          = 'انتخاب قطعه الزامی است';
    if (!el.line.value)          errors['inp-line']          = 'انتخاب خط تولید الزامی است';
    if (!el.defect.value)        errors['inp-defect']        = 'انتخاب کد عیب الزامی است';
    if (!el.severityClass.value) errors['inp-severityClass'] = 'انتخاب کلاس شدت الزامی است';
    if (!el.defectTitle.value)   errors['inp-defectTitle']   = 'انتخاب عنوان ایراد الزامی است';

    const q = parseInt(el.quantity.value, 10);
    if (!Number.isFinite(q) || q < 1) {
      errors['inp-quantity'] = 'تعداد باید عددی مثبت باشد';
    }
    if (!el.detectedAt.value) {
      errors['inp-detectedAt'] = 'زمان تشخیص الزامی است';
    }
    if (!el.description.value.trim()) {
      errors['inp-description'] = 'شرح کامل ایراد الزامی است';
    }
    if (!el.createdBy.value.trim()) {
      errors['inp-createdBy'] = 'نام یا کد ثبت‌کننده الزامی است';
    }
    if (!el.assignedTo.value.trim()) {
      errors['inp-assignedTo'] = 'مسئول پیگیری الزامی است';
    }

    return { valid: Object.keys(errors).length === 0, errors };
  }

  function clearErrors() {
    el.form.querySelectorAll('.form-error').forEach((n) => (n.textContent = ''));
    el.form.querySelectorAll('.has-error').forEach((n) => {
      n.classList.remove('has-error');
      n.removeAttribute('aria-invalid');
    });
  }

  function showErrors(errors) {
    clearErrors();
    Object.entries(errors).forEach(([key, msg]) => {
      const field = document.getElementById(key);
      const errEl = el.form.querySelector(`.form-error[data-for="${key}"]`);
      if (field) {
        field.classList.add('has-error');
        field.setAttribute('aria-invalid', 'true');
      }
      if (errEl) errEl.textContent = msg;
    });
  }

  // ----------------------------------------------------------------
  // Save
  // ----------------------------------------------------------------

  async function save({ silent = false } = {}) {
    const { valid, errors } = validate();
    if (!valid) {
      showErrors(errors);
      if (!silent) showToast('لطفاً خطاهای فرم را برطرف کنید', 'error');
      return null;
    }
    clearErrors();

    const data = readForm();
    const now  = new Date().toISOString();
    const actor = data.createdBy || state.ncr?.createdBy || 'system';

    if (state.mode === 'create') {
      const ncrNumber = await N.nextNcrNumber();
      const record = {
        id: `ncr_${N.uuid()}`,
        ncrNumber,
        type: 'ncr',
        version: 2,
        ...data,
        status: 'open',
        history: [N.historyEntry('created', {
          to: 'open', by: actor, note: `NCR ${ncrNumber} ایجاد شد`
        })],
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending'
      };
      await N.persistNcr(record);
      state.ncr  = record;
      state.mode = 'edit';
      history.replaceState(null, '', `detail.html?id=${encodeURIComponent(record.id)}`);
      if (!silent) showToast('NCR با موفقیت ایجاد شد', 'success');
      return record;
    }

    // Update mode
    const prev = state.ncr;
    const updated = {
      ...prev,
      ...data,
      updatedAt: now,
      syncStatus: 'pending'
    };

    const extras = [];
    if (prev.assignedTo !== data.assignedTo) {
      extras.push(N.historyEntry('assignee_changed', {
        from: prev.assignedTo || '—',
        to:   data.assignedTo || '—',
        by:   actor,
        note: `مسئول پیگیری: «${prev.assignedTo || '—'}» → «${data.assignedTo || '—'}»`
      }));
    }
    if (prev.severityClass !== data.severityClass) {
      extras.push(N.historyEntry('severity_changed', {
        from: prev.severityClass, to: data.severityClass, by: actor,
        note: `کلاس شدت از «${prev.severityClassLabel || prev.severityClass}» به «${data.severityClassLabel}» تغییر کرد`
      }));
    }
    if (JSON.stringify(prev.capa) !== JSON.stringify(data.capa)) {
      extras.push(N.historyEntry('capa_updated', {
        by: actor, note: 'اقدامات CAPA به‌روزرسانی شد'
      }));
    }
    if (extras.length) {
      updated.history = [...(prev.history || []), ...extras];
    }

    await N.persistNcr(updated);
    state.ncr = updated;
    if (!silent) showToast('NCR به‌روزرسانی شد', 'success');
    return updated;
  }

  // ----------------------------------------------------------------
  // Status transitions
  // ----------------------------------------------------------------

  async function applyTransition(to) {
    if (!state.ncr) {
      showToast('ابتدا NCR را ذخیره کنید', 'error');
      return;
    }
    if (!N.canTransition(state.ncr.status, to)) {
      showToast('این تغییر وضعیت مجاز نیست', 'error');
      return;
    }
    if (to === 'closed') {
      const errs = N.validateClose(state.ncr);
      if (errs.length) {
        showToast(`امکان بستن وجود ندارد: ${errs[0]}`, 'error');
        return;
      }
      const ok = await confirmDialog(
        'بستن NCR',
        'آیا از بستن این NCR مطمئن هستید؟ پس از بستن، تغییر وضعیت دیگر امکان‌پذیر نیست.'
      );
      if (!ok) return;
    }

    const from  = state.ncr.status;
    const now   = new Date().toISOString();
    const actor = el.createdBy.value.trim() || state.ncr.createdBy || 'system';
    const entry = N.historyEntry('status_changed', {
      from, to, by: actor,
      note: `وضعیت از «${N.STATUS_LABELS[from]}» به «${N.STATUS_LABELS[to]}» تغییر کرد`
    });

    state.ncr = {
      ...state.ncr,
      status: to,
      updatedAt: now,
      syncStatus: 'pending',
      history: [...(state.ncr.history || []), entry]
    };

    try {
      await N.persistNcr(state.ncr);
      showToast(`وضعیت به «${N.STATUS_LABELS[to]}» تغییر کرد`, 'success');
      renderStatusBar();
      renderHistory();
    } catch (err) {
      console.error('[ncr-detail] transition failed', err);
      showToast('خطا در ذخیره تغییر وضعیت', 'error');
    }
  }

  // ----------------------------------------------------------------
  // Renderers
  // ----------------------------------------------------------------

  function renderPageHeader() {
    if (state.mode === 'create') {
      el.pageTitle.textContent    = 'NCR جدید';
      el.pageSubtitle.textContent = 'ثبت عدم انطباق جدید';
    } else {
      el.pageTitle.textContent    = state.ncr?.ncrNumber || 'NCR';
      el.pageSubtitle.textContent = `ثبت‌شده در ${N.faDateTime(state.ncr?.createdAt)}`;
    }
  }

  function renderStatusBar() {
    if (!state.ncr) { el.statusBar.hidden = true; return; }
    el.statusBar.hidden = false;

    const label = N.STATUS_LABELS[state.ncr.status] || state.ncr.status;
    const cls   = N.STATUS_CLASSES[state.ncr.status] || 'open';
    el.currentStatus.className = `status-badge status-badge--${cls}`;
    el.currentStatus.textContent = label;

    const allowed = N.STATUS_TRANSITIONS[state.ncr.status] || [];
    if (!allowed.length) {
      el.transitions.innerHTML = '<span class="status-bar__terminal">این NCR بسته شده است</span>';
      return;
    }
    el.transitions.innerHTML = allowed.map((s) => {
      const l = N.STATUS_LABELS[s];
      return `<button type="button" class="btn btn--ghost btn--sm"
                data-target="${s}">${l}</button>`;
    }).join('');
    el.transitions.querySelectorAll('button[data-target]').forEach((btn) => {
      btn.addEventListener('click', () => applyTransition(btn.dataset.target));
    });
  }

  function renderHistory() {
    if (!state.ncr) { el.historySection.hidden = true; return; }
    el.historySection.hidden = false;

    const hist = (state.ncr.history || []).slice().reverse();
    if (!hist.length) {
      el.historyList.innerHTML = '<li class="history-empty">تاریخچه‌ای ثبت نشده است</li>';
      return;
    }
    el.historyList.innerHTML = hist.map((h) => `
      <li class="history-item">
        <div class="history-item__dot"></div>
        <div class="history-item__content">
          <p class="history-item__note">${N.escapeHtml(h.note || h.action)}</p>
          <div class="history-item__meta">
            <span>${N.faDateTime(h.at)}</span>
            <span>توسط ${N.escapeHtml(h.by || '—')}</span>
          </div>
        </div>
      </li>
    `).join('');
  }

  // ----------------------------------------------------------------
  // Modal & toast
  // ----------------------------------------------------------------

  function confirmDialog(title, message) {
    return new Promise((resolve) => {
      el.modalTitle.textContent   = title;
      el.modalMessage.textContent = message;
      el.modalOverlay.hidden = false;

      const cleanup = () => {
        el.modalOverlay.hidden = true;
        el.modalConfirm.removeEventListener('click', onConfirm);
        el.modalCancel.removeEventListener('click', onCancel);
      };
      const onConfirm = () => { cleanup(); resolve(true); };
      const onCancel  = () => { cleanup(); resolve(false); };
      el.modalConfirm.addEventListener('click', onConfirm);
      el.modalCancel.addEventListener('click', onCancel);
    });
  }

  function showToast(message, type = 'info') {
    if (!el.toast) return;
    el.toast.textContent = message;
    el.toast.className = `toast toast--${type} toast--visible`;
    clearTimeout(el.toast._timer);
    el.toast._timer = setTimeout(
      () => el.toast.classList.remove('toast--visible'), 3500
    );
  }

  // ----------------------------------------------------------------
  // Init
  // ----------------------------------------------------------------

  async function init() {
    if (!el.form) return;

    populateSelects();

    const existing = await loadFromUrl();
    if (existing) {
      state.ncr = existing;
      populateForm(existing);
    } else {
      setDefaultDateTime();
    }
    renderPageHeader();
    renderStatusBar();
    renderHistory();

    el.form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saved = await save();
      if (saved) {
        renderStatusBar();
        renderHistory();
        renderPageHeader();
      }
    });

    el.form.addEventListener('input', (e) => {
      const t = e.target;
      if (!t.classList?.contains('has-error')) return;
      t.classList.remove('has-error');
      t.removeAttribute('aria-invalid');
      const errEl = el.form.querySelector(`.form-error[data-for="${t.id}"]`);
      if (errEl) errEl.textContent = '';
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
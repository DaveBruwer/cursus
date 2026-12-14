import { formatMediumDate, parseDuration, parseHumanDate } from './date-utils.js';
import { buildTaskIndexMaps, wouldCreateCycle } from './scheduler.js';

export function showToast(message, variant = 'info', durationMs = 3200) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast toast-${variant}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, durationMs);
}

export function bindDialogCloseButtons() {
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close-dialog');
      document.getElementById(id)?.close();
    });
  });

  // Light dismiss on backdrop click
  document.querySelectorAll('dialog.cursus-dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
  });
}

/**
 * Open Searchable Predecessor Modal for `taskId`.
 */
export function openPredecessorModal(store, taskId) {
  const dlg = document.getElementById('modal-predecessors');
  const subtitle = document.getElementById('pred-modal-subtitle');
  const searchInput = document.getElementById('pred-search-input');
  const selectedWrap = document.getElementById('pred-selected-list');
  const candidatesWrap = document.getElementById('pred-candidates-list');
  const saveBtn = document.getElementById('btn-save-preds');

  const tasks = store.state.tasks;
  const { idToNum, idToTask } = buildTaskIndexMaps(tasks);
  const targetTask = idToTask.get(taskId);
  if (!targetTask) return;

  subtitle.textContent = `Task #${idToNum.get(taskId)} — ${targetTask.name}`;
  searchInput.value = '';

  let draftPreds = (targetTask.predecessors || []).map((p) => ({
    taskId: p.taskId,
    type: p.type === 'FF' ? 'FF' : 'FS',
    lagValue: Number(p.lagValue || 0),
    lagUnit: ['d', 'w', 'm'].includes(p.lagUnit) ? p.lagUnit : 'd',
  }));

  function renderSelected() {
    selectedWrap.innerHTML = '';
    if (draftPreds.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'muted-hint';
      empty.textContent = 'No predecessors selected. Choose tasks below to add dependencies.';
      selectedWrap.appendChild(empty);
      return;
    }

    draftPreds.forEach((p, idx) => {
      const predTask = idToTask.get(p.taskId);
      const row = document.createElement('div');
      row.className = 'pred-selected-row';

      const nameEl = document.createElement('span');
      nameEl.textContent = `#${idToNum.get(p.taskId) || '?'} ${predTask?.name || 'Unknown'}`;
      nameEl.title = nameEl.textContent;
      nameEl.style.overflow = 'hidden';
      nameEl.style.textOverflow = 'ellipsis';
      nameEl.style.whiteSpace = 'nowrap';

      const typeSel = document.createElement('select');
      typeSel.innerHTML = '<option value="FS">FS</option><option value="FF">FF</option>';
      typeSel.value = p.type;
      typeSel.onchange = () => {
        draftPreds[idx].type = typeSel.value;
      };

      const lagInput = document.createElement('input');
      lagInput.type = 'number';
      lagInput.step = '1';
      lagInput.value = String(p.lagValue);
      lagInput.title = 'Lead (-) or Lag (+)';
      lagInput.oninput = () => {
        draftPreds[idx].lagValue = parseInt(lagInput.value || '0', 10) || 0;
      };

      const unitSel = document.createElement('select');
      unitSel.innerHTML = '<option value="d">d</option><option value="w">w</option><option value="m">m</option>';
      unitSel.value = p.lagUnit;
      unitSel.onchange = () => {
        draftPreds[idx].lagUnit = unitSel.value;
      };

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn btn-tool btn-sm';
      rmBtn.textContent = '×';
      rmBtn.onclick = () => {
        draftPreds.splice(idx, 1);
        renderSelected();
        renderCandidates();
      };

      row.append(nameEl, typeSel, lagInput, unitSel, rmBtn);
      selectedWrap.appendChild(row);
    });
  }

  function renderCandidates() {
    const q = searchInput.value.trim().toLowerCase();
    candidatesWrap.innerHTML = '';

    tasks.forEach((cand, idx) => {
      if (cand.id === taskId) return;
      const num = idx + 1;
      const label = `#${num} ${cand.name}`;
      if (q && !label.toLowerCase().includes(q) && !String(num).includes(q)) return;

      const isAlreadyAdded = draftPreds.some((p) => p.taskId === cand.id);
      const createsCycle = wouldCreateCycle(tasks, cand.id, taskId);

      const item = document.createElement('div');
      item.className = `pred-candidate-item${createsCycle ? ' disabled' : ''}`;

      const left = document.createElement('span');
      left.textContent = `${'  '.repeat(cand.level)}#${num} — ${cand.name}`;

      const right = document.createElement('span');
      right.className = 'muted-hint';
      if (createsCycle) {
        right.textContent = 'Circular';
      } else if (isAlreadyAdded) {
        right.textContent = 'Added ✓';
      } else {
        right.textContent = '+ Add';
      }

      item.append(left, right);
      if (!createsCycle) {
        item.onclick = () => {
          if (!isAlreadyAdded) {
            draftPreds.push({ taskId: cand.id, type: 'FS', lagValue: 0, lagUnit: 'd' });
          } else {
            draftPreds = draftPreds.filter((p) => p.taskId !== cand.id);
          }
          renderSelected();
          renderCandidates();
        };
      }
      candidatesWrap.appendChild(item);
    });
  }

  searchInput.oninput = renderCandidates;
  saveBtn.onclick = () => {
    const res = store.commitMutation((draft) => {
      const target = draft.tasks.find((t) => t.id === taskId);
      if (!target) return false;
      target.predecessors = draftPreds;
    });
    if (res.cycles?.length) {
      showToast('Cannot apply: circular dependency detected.', 'error');
      return;
    }
    dlg.close();
  };

  renderSelected();
  renderCandidates();
  dlg.showModal();
  searchInput.focus();
}

/**
 * Open Add Multiple Tasks Modal.
 */
export function openAddMultipleModal(store) {
  const dlg = document.getElementById('modal-add-multiple');
  const typeSel = document.getElementById('multi-task-type');
  const durInput = document.getElementById('multi-task-dur');
  const countInput = document.getElementById('multi-task-count');
  const namesArea = document.getElementById('multi-task-names');
  const confirmBtn = document.getElementById('btn-confirm-add-multiple');

  namesArea.value = '';
  countInput.value = '';
  typeSel.value = 'task';
  durInput.value = '5';

  confirmBtn.onclick = () => {
    const type = typeSel.value;
    const duration = parseDuration(durInput.value, { value: 5, unit: 'd' }) || { value: 5, unit: 'd' };
    const lines = namesArea.value
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    let items = lines.map((name) => ({ name, type, duration }));
    if (items.length === 0) {
      const cnt = Math.min(50, Math.max(0, parseInt(countInput.value || '0', 10)));
      for (let i = 1; i <= cnt; i++) {
        items.push({ name: `New ${type === 'task' ? 'Task' : type} ${i}`, type, duration });
      }
    }
    if (items.length === 0) {
      showToast('Enter at least one task name or a count.', 'warn');
      return;
    }
    store.addMultipleTasks(items);
    dlg.close();
    showToast(`Added ${items.length} task(s).`);
  };

  dlg.showModal();
  namesArea.focus();
}

/**
 * Parse pasted Excel lines for Holidays (`date [tab/comma] name` or date only).
 */
export function parseExcelHolidays(rawText, existingDatesSet = new Set()) {
  const lines = String(rawText ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const valid = [];
  const skipped = [];
  const seen = new Set(existingDatesSet);

  for (const line of lines) {
    const cols = line.includes('\t') ? line.split('\t') : line.split(',');
    const rawDate = (cols[0] || '').trim();
    const rawName = cols.slice(1).join(' ').trim() || 'Public Holiday';
    const iso = parseHumanDate(rawDate);
    if (!iso) {
      skipped.push({ line, reason: 'Unrecognized date' });
      continue;
    }
    if (seen.has(iso)) {
      skipped.push({ line, reason: `Duplicate (${iso})` });
      continue;
    }
    seen.add(iso);
    valid.push({ date: iso, name: rawName });
  }
  return { valid, skipped };
}

export function openPasteHolidaysModal(store) {
  const dlg = document.getElementById('modal-paste-holidays');
  const textarea = document.getElementById('paste-holidays-textarea');
  const preview = document.getElementById('paste-holidays-preview');
  const applyBtn = document.getElementById('btn-apply-pasted-holidays');

  textarea.value = '';
  const updatePreview = () => {
    const existing = store.getHolidaySet();
    const { valid, skipped } = parseExcelHolidays(textarea.value, existing);
    if (!textarea.value.trim()) {
      preview.textContent = 'Paste rows above to preview parsed holidays.';
      return;
    }
    const parts = [`Ready to import: ${valid.length} holiday(s).`];
    if (valid.length > 0) {
      parts.push(valid.slice(0, 6).map((h) => `• ${formatMediumDate(h.date)} — ${h.name}`).join('\n'));
      if (valid.length > 6) parts.push(`…and ${valid.length - 6} more`);
    }
    if (skipped.length > 0) {
      parts.push(`Skipped (${skipped.length}): ${skipped.slice(0, 3).map((s) => `${s.line} (${s.reason})`).join('; ')}`);
    }
    preview.textContent = parts.join('\n');
    preview.style.whiteSpace = 'pre-line';
  };

  textarea.oninput = updatePreview;
  applyBtn.onclick = () => {
    const existing = store.getHolidaySet();
    const { valid } = parseExcelHolidays(textarea.value, existing);
    if (valid.length === 0) {
      showToast('No valid new holidays found to import.', 'warn');
      return;
    }
    store.commitMutation((draft) => {
      for (const h of valid) {
        draft.holidays.push({ id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, date: h.date, name: h.name });
      }
      draft.holidays.sort((a, b) => a.date.localeCompare(b.date));
    });
    dlg.close();
    showToast(`Imported ${valid.length} holiday(s) and updated schedule.`);
  };

  updatePreview();
  dlg.showModal();
  textarea.focus();
}

export function openAuditModal(auditResult) {
  const dlg = document.getElementById('modal-audit');
  const body = document.getElementById('audit-modal-body');
  body.innerHTML = '';

  const summary = document.createElement('p');
  summary.style.margin = '0';
  const count = auditResult.adjustments?.length || 0;
  summary.textContent =
    count === 0
      ? 'All task dates, durations, working days, and dependency links are consistent. No adjustments were required.'
      : `Recalculated schedule across working days and dependencies. ${count} task(s) updated:`;
  body.appendChild(summary);

  if (count > 0) {
    const list = document.createElement('div');
    list.className = 'paste-preview';
    list.style.whiteSpace = 'pre-line';
    list.textContent = auditResult.adjustments
      .map((a) => `• ${a.name}: ${formatMediumDate(a.fromStart)}..${formatMediumDate(a.fromEnd)} → ${formatMediumDate(a.toStart)}..${formatMediumDate(a.toEnd)}`)
      .join('\n');
    body.appendChild(list);
  }

  dlg.showModal();
}

import {
  computeEndDateFromDuration,
  countWorkingDays,
  formatDuration,
  formatShortDate,
  parseDuration,
  parseHumanDate,
  snapToWorkingDay,
} from './date-utils.js';
import { openPredecessorModal, showToast } from './modals.js';
import { STANDARD_COLORS, THEME_COLOR_ROWS } from './palette.js';
import {
  DISCIPLINES,
  buildTaskIndexMaps,
  computeCriticalDrivingPath,
  formatPredecessors,
  getVisibleTaskIndices,
  isParentTask,
  parsePredecessorsInput,
  wouldCreateCycle,
} from './scheduler.js';
import { DEFAULT_COLUMNS } from './store.js';

const COL_META = Object.fromEntries(DEFAULT_COLUMNS.map((c) => [c.id, c]));

export class TaskTableView {
  constructor(store) {
    this.store = store;
    this.thead = document.getElementById('task-table-head');
    this.tbody = document.getElementById('task-table-body');
    this.palettePopover = document.getElementById('color-palette-popover');
    this.contextMenu = document.getElementById('task-context-menu');
    this.editingCell = null; // { taskId, colId }
    this.copiedCellValue = null;
    this.dragColId = null;

    this.bindGlobalEvents();
  }

  bindGlobalEvents() {
    document.addEventListener('click', (e) => {
      if (!this.palettePopover.classList.contains('hidden') && !this.palettePopover.contains(e.target) && !e.target.closest('.color-swatch-btn,.color-symbol')) {
        this.palettePopover.classList.add('hidden');
      }
      if (!this.contextMenu.classList.contains('hidden') && !this.contextMenu.contains(e.target)) {
        this.contextMenu.classList.add('hidden');
      }
    });

    document.addEventListener('keydown', (e) => this.handleKeyDown(e));
  }

  getOrderedColumns() {
    const order = this.store.state.settings.columnOrder || DEFAULT_COLUMNS.map((c) => c.id);
    const widths = this.store.state.settings.columnWidths || {};
    return order
      .map((id) => {
        const meta = COL_META[id];
        if (!meta) return null;
        return { ...meta, width: widths[id] || meta.width };
      })
      .filter(Boolean);
  }

  render() {
    this.renderHeader();
    this.renderBody();
  }

  renderHeader() {
    const cols = this.getOrderedColumns();
    this.thead.innerHTML = '';
    const tr = document.createElement('tr');

    cols.forEach((col) => {
      const th = document.createElement('th');
      th.style.width = `${col.width}px`;
      th.style.minWidth = `${col.width}px`;
      th.style.maxWidth = `${col.width}px`;
      th.dataset.colId = col.id;
      if (col.align === 'center') th.classList.add('col-center');
      th.textContent = col.label;

      if (!col.pinned) {
        th.draggable = true;
        th.addEventListener('dragstart', (e) => {
          this.dragColId = col.id;
          th.classList.add('col-dragging');
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', col.id);
        });
        th.addEventListener('dragend', () => {
          this.dragColId = null;
          th.classList.remove('col-dragging');
          this.thead.querySelectorAll('th').forEach((el) => el.classList.remove('col-drop-target'));
        });
        th.addEventListener('dragover', (e) => {
          if (!this.dragColId || this.dragColId === col.id) return;
          e.preventDefault();
          th.classList.add('col-drop-target');
        });
        th.addEventListener('dragleave', () => {
          th.classList.remove('col-drop-target');
        });
        th.addEventListener('drop', (e) => {
          e.preventDefault();
          th.classList.remove('col-drop-target');
          if (!this.dragColId || this.dragColId === col.id) return;
          this.reorderColumn(this.dragColId, col.id);
        });
      }

      // Resize handle
      const handle = document.createElement('div');
      handle.className = 'col-resize-handle';
      handle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.startColumnResize(col.id, col.width, e.clientX, th);
      });
      th.appendChild(handle);
      tr.appendChild(th);
    });

    this.thead.appendChild(tr);
  }

  startColumnResize(colId, initialWidth, startX, th) {
    const onMove = (e) => {
      const nextWidth = Math.max(38, Math.min(520, initialWidth + (e.clientX - startX)));
      th.style.width = `${nextWidth}px`;
      th.style.minWidth = `${nextWidth}px`;
      th.style.maxWidth = `${nextWidth}px`;
      this.store.state.settings.columnWidths[colId] = nextWidth;
      // Update matching body cells live
      const colIdx = this.getOrderedColumns().findIndex((c) => c.id === colId);
      if (colIdx >= 0) {
        this.tbody.querySelectorAll(`tr > td:nth-child(${colIdx + 1})`).forEach((td) => {
          td.style.width = `${nextWidth}px`;
          td.style.minWidth = `${nextWidth}px`;
          td.style.maxWidth = `${nextWidth}px`;
        });
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      this.store.commitMutation(
        (draft) => {
          draft.settings.columnWidths[colId] = this.store.state.settings.columnWidths[colId];
        },
        { recordHistory: false, recalculate: false }
      );
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  reorderColumn(sourceId, targetId) {
    this.store.commitMutation(
      (draft) => {
        const order = [...draft.settings.columnOrder];
        const from = order.indexOf(sourceId);
        const to = order.indexOf(targetId);
        if (from === -1 || to === -1) return false;
        order.splice(from, 1);
        order.splice(to, 0, sourceId);
        draft.settings.columnOrder = order;
      },
      { recordHistory: true, recalculate: false }
    );
  }

  renderBody() {
    const tasks = this.store.state.tasks;
    const cols = this.getOrderedColumns();
    const visibleIndices = getVisibleTaskIndices(tasks);
    const { idToNum } = buildTaskIndexMaps(tasks);
    const criticalInfo = this.store.getCriticalPathInfo();

    this.tbody.innerHTML = '';

    for (const idx of visibleIndices) {
      const task = tasks[idx];
      const rowNum = idx + 1;
      const isParent = isParentTask(tasks, idx);
      const isSelected = this.store.selectedIds.has(task.id);
      const isCrit = criticalInfo.taskIds.has(task.id);

      const tr = document.createElement('tr');
      tr.dataset.taskId = task.id;
      if (isParent) tr.classList.add('row-parent');
      if (isSelected) tr.classList.add('row-selected');
      if (isCrit) tr.classList.add('row-critical-path');

      tr.addEventListener('mouseenter', () => this.store.setHoveredTask(task.id));
      tr.addEventListener('mouseleave', () => this.store.setHoveredTask(null));
      tr.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!this.store.selectedIds.has(task.id)) {
          this.store.setSelection([task.id], task.id);
        }
        this.openContextMenu(e.clientX, e.clientY, task.id);
      });

      for (const col of cols) {
        const td = document.createElement('td');
        td.style.width = `${col.width}px`;
        td.style.minWidth = `${col.width}px`;
        td.style.maxWidth = `${col.width}px`;
        td.dataset.taskId = task.id;
        td.dataset.colId = col.id;
        if (col.align === 'center') td.classList.add('cell-center');
        if (this.store.activeCell.taskId === task.id && this.store.activeCell.colId === col.id) {
          td.classList.add('cell-active');
        }

        const isEditingThis =
          this.editingCell && this.editingCell.taskId === task.id && this.editingCell.colId === col.id;

        if (isEditingThis) {
          this.renderInlineEditor(td, task, col, isParent);
        } else {
          this.renderDisplayCell(td, task, rowNum, col, isParent, idToNum);
        }

        td.addEventListener('click', (e) => this.handleCellClick(e, task, col, isParent));
        td.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          this.beginEditCell(task.id, col.id);
        });

        tr.appendChild(td);
      }

      this.tbody.appendChild(tr);
    }

    // Datalist for Assignee autocomplete
    this.ensureAssigneeDatalist();
  }

  updateSelectionAndHoverStyles() {
    const criticalInfo = this.store.getCriticalPathInfo();
    this.tbody.querySelectorAll('tr').forEach((tr) => {
      const id = tr.dataset.taskId;
      tr.classList.toggle('row-selected', this.store.selectedIds.has(id));
      tr.classList.toggle('row-critical-path', criticalInfo.taskIds.has(id));
      tr.querySelectorAll('td').forEach((td) => {
        const isActive = this.store.activeCell.taskId === id && this.store.activeCell.colId === td.dataset.colId;
        td.classList.toggle('cell-active', isActive);
      });
    });
  }

  renderDisplayCell(td, task, rowNum, col, isParent, idToNum) {
    if (col.id === 'no') {
      td.classList.add('cell-num', 'cell-row-drag');
      td.title = 'Drag up or down to reorder task';
      const wrap = document.createElement('div');
      wrap.className = 'no-cell-inner';

      const grip = document.createElement('span');
      grip.className = 'row-drag-grip';
      grip.textContent = '⋮⋮';
      grip.setAttribute('aria-hidden', 'true');
      wrap.appendChild(grip);

      if (isParent) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'collapse-btn';
        btn.textContent = task.collapsed ? '▸' : '▾';
        btn.title = task.collapsed ? 'Expand phase' : 'Collapse phase';
        btn.addEventListener('mousedown', (e) => e.stopPropagation());
        btn.onclick = (e) => {
          e.stopPropagation();
          this.store.toggleCollapse(task.id);
        };
        wrap.appendChild(btn);
      }
      const numSpan = document.createElement('span');
      numSpan.textContent = String(rowNum);
      wrap.appendChild(numSpan);
      td.appendChild(wrap);

      td.addEventListener('mousedown', (e) => this.startRowDrag(e, task));
      return;
    }

    if (col.id === 'name') {
      const inner = document.createElement('div');
      inner.className = 'task-name-inner';
      inner.style.paddingLeft = `${task.level * 15}px`;
      const txt = document.createElement('span');
      txt.className = 'task-name-text';
      txt.textContent = task.name;
      txt.title = task.name;
      inner.appendChild(txt);
      td.appendChild(inner);
      return;
    }

    if (col.id === 'assigned') {
      if (task.assigned) {
        const pill = document.createElement('span');
        pill.className = 'assigned-pill';
        pill.textContent = task.assigned;
        pill.title = task.assigned;
        td.appendChild(pill);
      }
      return;
    }

    if (col.id === 'color') {
      if (task.type === 'milestone') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'color-symbol';
        btn.style.color = task.color || '#23262b';
        btn.textContent = '◆';
        btn.title = 'Choose colour';
        btn.onclick = (e) => {
          e.stopPropagation();
          this.openColorPopover(btn, task.id);
        };
        td.appendChild(btn);
      } else if (task.type === 'goal') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'color-symbol';
        btn.style.color = task.color || '#16181b';
        btn.textContent = '⚑';
        btn.title = 'Choose colour';
        btn.onclick = (e) => {
          e.stopPropagation();
          this.openColorPopover(btn, task.id);
        };
        td.appendChild(btn);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'color-swatch-btn';
        btn.style.backgroundColor = task.color || '#3b4a5a';
        btn.title = 'Choose task colour';
        btn.onclick = (e) => {
          e.stopPropagation();
          this.openColorPopover(btn, task.id);
        };
        td.appendChild(btn);
      }
      return;
    }

    if (col.id === 'type') {
      if (isParent) {
        td.classList.add('cell-readonly');
        td.textContent = 'Task';
        return;
      }
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = `type-badge type-${task.type || 'task'}`;
      const label = task.type === 'milestone' ? 'Milestone' : task.type === 'goal' ? 'Goal' : 'Task ▾';
      badge.textContent = label;
      badge.onclick = (e) => {
        e.stopPropagation();
        this.beginEditCell(task.id, 'type');
      };
      td.appendChild(badge);
      return;
    }

    if (col.id === 'pred') {
      if (isParent) {
        td.classList.add('cell-readonly');
        return;
      }
      const wrap = document.createElement('div');
      wrap.className = 'pred-cell-inner';
      const txt = document.createElement('span');
      txt.className = 'pred-text';
      const formatted = formatPredecessors(task.predecessors, idToNum);
      txt.textContent = formatted;
      txt.title = formatted || 'Double-click to type or click … to search';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pred-modal-trigger';
      btn.textContent = '…';
      btn.title = 'Search & configure predecessors';
      btn.onclick = (e) => {
        e.stopPropagation();
        openPredecessorModal(this.store, task.id);
      };
      wrap.append(txt, btn);
      td.appendChild(wrap);
      return;
    }

    if (col.id === 'start') {
      if (isParent) td.classList.add('cell-readonly');
      td.textContent = formatShortDate(task.start);
      td.title = task.start;
      return;
    }

    if (col.id === 'dur') {
      if (isParent) td.classList.add('cell-readonly');
      td.textContent = formatDuration(task.duration);
      return;
    }

    if (col.id === 'end') {
      if (isParent) td.classList.add('cell-readonly');
      td.textContent = formatShortDate(task.end);
      td.title = task.end;
      return;
    }

    if (col.id === 'prog') {
      if (isParent) td.classList.add('cell-readonly');
      td.textContent = `${Math.round(task.progress || 0)}%`;
      return;
    }

    if (DISCIPLINES.includes(col.id)) {
      if (isParent) td.classList.add('cell-res-parent');
      const val = Number(task.resources?.[col.id] || 0);
      td.textContent = Number.isInteger(val) ? String(val) : String(Math.round(val * 100) / 100);
    }
  }

  handleCellClick(e, task, col, isParent) {
    const tasks = this.store.state.tasks;
    if (e.shiftKey && this.store.primarySelectedId) {
      const a = tasks.findIndex((t) => t.id === this.store.primarySelectedId);
      const b = tasks.findIndex((t) => t.id === task.id);
      if (a !== -1 && b !== -1) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        const ids = tasks.slice(lo, hi + 1).map((t) => t.id);
        this.store.setSelection(ids, this.store.primarySelectedId);
      }
    } else if (e.ctrlKey || e.metaKey) {
      const next = new Set(this.store.selectedIds);
      if (next.has(task.id) && next.size > 1) next.delete(task.id);
      else next.add(task.id);
      this.store.setSelection([...next], task.id);
    } else {
      this.store.setSelection([task.id], task.id);
    }

    this.store.setActiveCell(task.id, col.id);

    // Single click on already-active editable cell can remain select; double-click edits
    if (col.id === 'color' && !isParent) {
      // handled by swatch button
    }
  }

  isCellEditable(taskId, colId) {
    const tasks = this.store.state.tasks;
    const idx = tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return false;
    const isParent = isParentTask(tasks, idx);
    if (colId === 'no' || colId === 'color') return false;
    if (isParent && !['name', 'assigned'].includes(colId)) return false;
    if (tasks[idx].type !== 'task' && colId === 'dur') return false;
    return true;
  }

  beginEditCell(taskId, colId, initialTypedChar = null) {
    if (!this.isCellEditable(taskId, colId)) return;
    this.store.activeCell = { taskId, colId };
    if (!this.store.selectedIds.has(taskId)) {
      this.store.selectedIds = new Set([taskId]);
      this.store.primarySelectedId = taskId;
    }
    this.editingCell = { taskId, colId, initialTypedChar };
    this.renderBody();
  }

  renderInlineEditor(td, task, col, isParent) {
    if (col.id === 'type') {
      const sel = document.createElement('select');
      sel.className = 'cell-inline-select';
      sel.innerHTML = '<option value="task">Task</option><option value="milestone">Milestone</option><option value="goal">Goal</option>';
      sel.value = task.type || 'task';
      let committed = false;
      const commit = (afterAction = null) => {
        if (committed) return;
        committed = true;
        const nextType = sel.value;
        this.editingCell = null;
        const res = this.store.commitMutation((draft) => {
          const t = draft.tasks.find((item) => item.id === task.id);
          if (!t || t.type === nextType) return false;
          t.type = nextType;
          if (nextType !== 'task') {
            t.duration = { value: 0, unit: 'd' };
          } else if ((t.duration?.value ?? 0) === 0) {
            t.duration = { value: 5, unit: 'd' };
          }
        });
        if (!res.changed) this.renderBody();
        if (afterAction) afterAction();
      };
      sel.addEventListener('change', () => commit());
      sel.addEventListener('blur', () => commit());
      sel.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          commit(() => this.moveActiveCell(0, e.shiftKey ? -1 : 1));
        } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commit(() => this.addTaskAndFocus(true));
        } else if (e.shiftKey && e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commit(() => this.addTaskAndFocus(false));
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commit(() => this.moveToNextRowName());
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          committed = true;
          this.editingCell = null;
          this.renderBody();
        }
      });
      td.appendChild(sel);
      requestAnimationFrame(() => sel.focus());
      return;
    }

    if (col.id === 'start' || col.id === 'end') {
      const wrap = document.createElement('div');
      wrap.style.display = 'flex';
      wrap.style.alignItems = 'center';
      wrap.style.gap = '2px';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'cell-inline-input';
      input.style.flex = '1';
      input.value = this.editingCell?.initialTypedChar ?? task[col.id];

      const picker = document.createElement('input');
      picker.type = 'date';
      picker.value = task[col.id];
      picker.style.width = '20px';
      picker.style.border = 'none';
      picker.style.padding = '0';
      picker.style.background = 'transparent';
      picker.title = 'Pick date';

      let committed = false;
      const commit = (rawVal, afterAction = null) => {
        if (committed) return;
        committed = true;
        this.editingCell = null;
        const parsed = parseHumanDate(rawVal, Number(task[col.id].slice(0, 4)));
        if (!parsed) {
          showToast(`Invalid date "${rawVal}". Try YYYY-MM-DD or DD-MMM.`, 'warn');
          this.renderBody();
          return;
        }
        const changed = this.applyCellValue(task.id, col.id, parsed);
        if (!changed) this.renderBody();
        if (afterAction) afterAction();
      };

      picker.addEventListener('change', () => commit(picker.value));
      input.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commit(input.value, () => this.addTaskAndFocus(true));
        } else if (e.shiftKey && e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commit(input.value, () => this.addTaskAndFocus(false));
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commit(input.value, () => this.moveToNextRowName());
        } else if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          commit(input.value, () => this.moveActiveCell(0, e.shiftKey ? -1 : 1));
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          committed = true;
          this.editingCell = null;
          this.renderBody();
        }
      });
      input.addEventListener('blur', () => {
        setTimeout(() => {
          if (!committed && document.activeElement !== picker) {
            commit(input.value);
          }
        }, 120);
      });

      wrap.append(input, picker);
      td.appendChild(wrap);
      requestAnimationFrame(() => {
        input.focus();
        if (!this.editingCell?.initialTypedChar) input.select();
      });
      return;
    }

    const input = document.createElement('input');
    input.className = 'cell-inline-input';
    input.type = 'text';
    if (col.id === 'assigned') input.setAttribute('list', 'cursus-assignee-list');

    const { idToNum } = buildTaskIndexMaps(this.store.state.tasks);
    let initialVal = '';
    if (col.id === 'name') initialVal = task.name;
    else if (col.id === 'assigned') initialVal = task.assigned || '';
    else if (col.id === 'pred') initialVal = formatPredecessors(task.predecessors, idToNum);
    else if (col.id === 'dur') initialVal = formatDuration(task.duration);
    else if (col.id === 'prog') initialVal = String(Math.round(task.progress || 0));
    else if (DISCIPLINES.includes(col.id)) initialVal = String(task.resources?.[col.id] ?? 0);

    input.value = this.editingCell?.initialTypedChar ?? initialVal;

    let committed = false;
    const commit = (afterAction = null) => {
      if (committed) return;
      committed = true;
      const val = input.value;
      this.editingCell = null;
      const changed = this.applyCellValue(task.id, col.id, val);
      if (!changed) this.renderBody();
      if (afterAction) afterAction();
    };

    input.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        commit(() => this.addTaskAndFocus(true));
      } else if (e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        commit(() => this.addTaskAndFocus(false));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        commit(() => this.moveToNextRowName());
      } else if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        commit(() => this.moveActiveCell(0, e.shiftKey ? -1 : 1));
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        committed = true;
        this.editingCell = null;
        this.renderBody();
      }
    });
    input.addEventListener('blur', () => commit());

    td.appendChild(input);
    requestAnimationFrame(() => {
      input.focus();
      if (!this.editingCell?.initialTypedChar) input.select();
    });
  }

  applyCellValue(taskId, colId, rawValue) {
    const holidaySet = this.store.getHolidaySet();
    const res = this.store.commitMutation((draft) => {
      const t = draft.tasks.find((item) => item.id === taskId);
      if (!t) return false;

      if (colId === 'name') {
        const clean = String(rawValue).trim();
        if (!clean) return false;
        t.name = clean;
        return;
      }
      if (colId === 'assigned') {
        t.assigned = String(rawValue).trim();
        return;
      }
      if (colId === 'prog') {
        const num = Math.max(0, Math.min(100, parseFloat(String(rawValue).replace('%', '')) || 0));
        t.progress = Math.round(num);
        return;
      }
      if (DISCIPLINES.includes(colId)) {
        const num = Math.max(0, parseFloat(rawValue) || 0);
        t.resources[colId] = Math.round(num * 100) / 100;
        return;
      }
      if (colId === 'dur') {
        const parsed = parseDuration(rawValue, null);
        if (!parsed) {
          showToast(`Invalid duration "${rawValue}". Use e.g. 5, 10d, 2w, or 1m.`, 'warn');
          return false;
        }
        t.duration = parsed;
        return;
      }
      if (colId === 'start') {
        const iso = parseHumanDate(rawValue) || rawValue;
        const cleanStart = snapToWorkingDay(iso, holidaySet, 1);
        t.start = cleanStart;
        t.end = computeEndDateFromDuration(cleanStart, t.duration, holidaySet);
        return;
      }
      if (colId === 'end') {
        const iso = parseHumanDate(rawValue) || rawValue;
        const cleanEnd = snapToWorkingDay(iso, holidaySet, -1);
        if (t.type !== 'task') {
          t.start = cleanEnd;
          t.end = cleanEnd;
          return;
        }
        if (cleanEnd < t.start) {
          showToast('End date cannot be earlier than Start date.', 'warn');
          return false;
        }
        const wd = Math.max(1, countWorkingDays(t.start, cleanEnd, holidaySet));
        t.duration = { value: wd, unit: 'd' };
        t.end = cleanEnd;
        return;
      }
      if (colId === 'pred') {
        const { predecessors, errors } = parsePredecessorsInput(rawValue, draft.tasks, t.id);
        if (errors.length > 0) {
          showToast(errors[0], 'warn');
          return false;
        }
        for (const p of predecessors) {
          if (wouldCreateCycle(draft.tasks, p.taskId, t.id)) {
            showToast('Circular dependency detected.', 'error');
            return false;
          }
        }
        t.predecessors = predecessors;
      }
    });

    if (res.cycles?.length) {
      showToast('Circular dependency prevented.', 'error');
    }
    return Boolean(res.changed);
  }

  handleKeyDown(e) {
    if (document.querySelector('dialog[open]')) return;
    if (document.getElementById('view-plan')?.classList.contains('hidden')) return;
    if (e.target instanceof HTMLElement && e.target.closest('.cell-inline-input, .cell-inline-select')) return;
    const activeEl = document.activeElement;
    const tag = activeEl?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (activeEl instanceof HTMLElement && tag !== 'BODY' && !activeEl.closest('#task-table')) return;
    if (this.editingCell) return;

    const { taskId, colId } = this.store.activeCell;
    if (!taskId || !colId) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.moveActiveCell(1, 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.moveActiveCell(-1, 0);
    } else if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault();
      this.moveActiveCell(0, 1);
    } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault();
      this.moveActiveCell(0, -1);
    } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'Enter') {
      e.preventDefault();
      this.addTaskAndFocus(true);
    } else if (e.shiftKey && e.key === 'Enter') {
      e.preventDefault();
      this.addTaskAndFocus(false);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.moveToNextRowName();
    } else if (e.key === 'F2') {
      e.preventDefault();
      this.beginEditCell(taskId, colId);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      const task = this.store.state.tasks.find((t) => t.id === taskId);
      if (task) {
        this.copiedCellValue = { colId, value: this.getRawCellValue(task, colId) };
      }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      if (this.copiedCellValue && this.isCellEditable(taskId, colId)) {
        e.preventDefault();
        this.applyCellValue(taskId, colId, this.copiedCellValue.value);
      }
    } else if (e.altKey && e.shiftKey && e.key === 'ArrowRight') {
      e.preventDefault();
      this.store.indentSelected();
    } else if (e.altKey && e.shiftKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      this.store.outdentSelected();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.beginEditCell(taskId, colId, e.key);
    }
  }

  moveToNextRowName() {
    const tasks = this.store.state.tasks;
    const visibleIds = getVisibleTaskIndices(tasks).map((i) => tasks[i].id);
    const curR = visibleIds.indexOf(this.store.activeCell.taskId);
    if (curR === -1) return;
    const nextR = Math.min(visibleIds.length - 1, curR + 1);
    const nextTaskId = visibleIds[nextR];
    this.store.setActiveCell(nextTaskId, 'name');
    const targetCell = this.tbody.querySelector(`td[data-task-id="${nextTaskId}"][data-col-id="name"]`);
    targetCell?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  addTaskAndFocus(asSubtask = false) {
    const newId = this.store.addTask({ asSubtask });
    if (!newId) return;
    this.store.setActiveCell(newId, 'name');
    this.beginEditCell(newId, 'name');
    const targetCell = this.tbody.querySelector(`td[data-task-id="${newId}"][data-col-id="name"]`);
    targetCell?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  getRawCellValue(task, colId) {
    if (colId === 'name') return task.name;
    if (colId === 'assigned') return task.assigned || '';
    if (colId === 'start') return task.start;
    if (colId === 'end') return task.end;
    if (colId === 'dur') return formatDuration(task.duration);
    if (colId === 'prog') return String(task.progress || 0);
    if (DISCIPLINES.includes(colId)) return String(task.resources?.[colId] || 0);
    return '';
  }

  moveActiveCell(deltaRow, deltaCol) {
    const tasks = this.store.state.tasks;
    const visibleIds = getVisibleTaskIndices(tasks).map((i) => tasks[i].id);
    const cols = this.getOrderedColumns().map((c) => c.id);
    const curR = visibleIds.indexOf(this.store.activeCell.taskId);
    const curC = cols.indexOf(this.store.activeCell.colId);
    if (curR === -1 || curC === -1) return;

    const nextR = Math.max(0, Math.min(visibleIds.length - 1, curR + deltaRow));
    const nextC = Math.max(0, Math.min(cols.length - 1, curC + deltaCol));
    const nextTaskId = visibleIds[nextR];
    const nextColId = cols[nextC];
    this.store.setActiveCell(nextTaskId, nextColId);

    const targetCell = this.tbody.querySelector(`td[data-task-id="${nextTaskId}"][data-col-id="${nextColId}"]`);
    targetCell?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  openColorPopover(anchorEl, taskId) {
    const rect = anchorEl.getBoundingClientRect();
    this.palettePopover.innerHTML = '';

    const themeTitle = document.createElement('div');
    themeTitle.className = 'palette-section-title';
    themeTitle.textContent = 'Theme Colours';
    this.palettePopover.appendChild(themeTitle);

    const themeGrid = document.createElement('div');
    themeGrid.className = 'palette-grid';
    THEME_COLOR_ROWS.flat().forEach((hex) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-swatch';
      btn.style.backgroundColor = hex;
      btn.title = hex;
      btn.onclick = () => {
        this.palettePopover.classList.add('hidden');
        this.store.commitMutation((draft) => {
          const t = draft.tasks.find((item) => item.id === taskId);
          if (t) t.color = hex;
        }, { recalculate: false });
      };
      themeGrid.appendChild(btn);
    });
    this.palettePopover.appendChild(themeGrid);

    const stdTitle = document.createElement('div');
    stdTitle.className = 'palette-section-title';
    stdTitle.textContent = 'Standard Colours';
    this.palettePopover.appendChild(stdTitle);

    const stdGrid = document.createElement('div');
    stdGrid.className = 'palette-grid';
    stdGrid.style.marginBottom = '0';
    STANDARD_COLORS.forEach((hex) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-swatch';
      btn.style.backgroundColor = hex;
      btn.title = hex;
      btn.onclick = () => {
        this.palettePopover.classList.add('hidden');
        this.store.commitMutation((draft) => {
          const t = draft.tasks.find((item) => item.id === taskId);
          if (t) t.color = hex;
        }, { recalculate: false });
      };
      stdGrid.appendChild(btn);
    });
    this.palettePopover.appendChild(stdGrid);

    this.palettePopover.classList.remove('hidden');
    const left = Math.min(window.innerWidth - 260, rect.left);
    const top = Math.min(window.innerHeight - 250, rect.bottom + 4);
    this.palettePopover.style.left = `${left}px`;
    this.palettePopover.style.top = `${top}px`;
  }

  openContextMenu(x, y, taskId) {
    const tasks = this.store.state.tasks;
    const idx = tasks.findIndex((t) => t.id === taskId);
    const isParent = isParentTask(tasks, idx);

    const items = [
      { label: 'Add Task Below', action: () => this.store.addTask({ asSubtask: false }) },
      { label: 'Add Sub-Task', action: () => this.store.addTask({ asSubtask: true }) },
      { sep: true },
      { label: 'Edit Predecessors…', disabled: isParent, action: () => openPredecessorModal(this.store, taskId) },
      {
        label: 'Set Type: Task',
        disabled: isParent,
        action: () => this.setType(taskId, 'task'),
      },
      {
        label: 'Set Type: Milestone',
        disabled: isParent,
        action: () => this.setType(taskId, 'milestone'),
      },
      {
        label: 'Set Type: Goal',
        disabled: isParent,
        action: () => this.setType(taskId, 'goal'),
      },
      { sep: true },
      { label: 'Move Up', action: () => this.store.moveSelected(-1) },
      { label: 'Move Down', action: () => this.store.moveSelected(1) },
      { label: 'Indent', action: () => this.store.indentSelected() },
      { label: 'Outdent', action: () => this.store.outdentSelected() },
      { sep: true },
      { label: 'Delete Selected', danger: true, action: () => this.store.deleteSelectedTasks() },
    ];

    this.contextMenu.innerHTML = '';
    for (const item of items) {
      if (item.sep) {
        const sep = document.createElement('div');
        sep.className = 'context-sep';
        this.contextMenu.appendChild(sep);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `context-item${item.danger ? ' danger' : ''}`;
      btn.textContent = item.label;
      btn.disabled = Boolean(item.disabled);
      btn.onclick = () => {
        this.contextMenu.classList.add('hidden');
        item.action();
      };
      this.contextMenu.appendChild(btn);
    }

    this.contextMenu.classList.remove('hidden');
    const left = Math.min(window.innerWidth - 210, x);
    const top = Math.min(window.innerHeight - 330, y);
    this.contextMenu.style.left = `${left}px`;
    this.contextMenu.style.top = `${top}px`;
  }

  setType(taskId, type) {
    this.store.commitMutation((draft) => {
      const t = draft.tasks.find((item) => item.id === taskId);
      if (!t) return false;
      t.type = type;
      if (type !== 'task') t.duration = { value: 0, unit: 'd' };
      else if ((t.duration?.value ?? 0) === 0) t.duration = { value: 5, unit: 'd' };
    });
  }

  ensureAssigneeDatalist() {
    let dl = document.getElementById('cursus-assignee-list');
    if (!dl) {
      dl = document.createElement('datalist');
      dl.id = 'cursus-assignee-list';
      document.body.appendChild(dl);
    }
    const names = [...new Set(this.store.state.tasks.map((t) => t.assigned).filter(Boolean))].sort();
    dl.innerHTML = names.map((n) => `<option value="${n.replace(/"/g, '&quot;')}"></option>`).join('');
  }

  startRowDrag(e, sourceTask) {
    if (e.button !== 0) return;
    if (e.target instanceof HTMLElement && e.target.closest('.collapse-btn')) return;

    const startY = e.clientY;
    const scrollContainer = this.tbody.closest('.table-scroll');
    const tooltipEl = document.getElementById('gantt-drag-tooltip');
    let dragging = false;
    let dropTargetId = null;
    let dropPosition = 'before';

    const clearDropIndicators = () => {
      this.tbody.querySelectorAll('tr').forEach((tr) => {
        tr.classList.remove('row-dragging', 'row-drop-before', 'row-drop-after');
      });
    };

    const onMove = (ev) => {
      if (!dragging && Math.abs(ev.clientY - startY) < 5) return;
      if (!dragging) {
        dragging = true;
        document.body.classList.add('is-reordering-rows');
        const srcRow = this.tbody.querySelector(`tr[data-task-id="${sourceTask.id}"]`);
        srcRow?.classList.add('row-dragging');
      }

      // Auto-scroll near top/bottom of table viewport
      if (scrollContainer) {
        const rect = scrollContainer.getBoundingClientRect();
        if (ev.clientY < rect.top + 60) scrollContainer.scrollTop -= 8;
        else if (ev.clientY > rect.bottom - 28) scrollContainer.scrollTop += 8;
      }

      clearDropIndicators();
      const srcRow = this.tbody.querySelector(`tr[data-task-id="${sourceTask.id}"]`);
      srcRow?.classList.add('row-dragging');

      const rows = [...this.tbody.querySelectorAll('tr')];
      let matched = null;
      for (const tr of rows) {
        const r = tr.getBoundingClientRect();
        if (ev.clientY >= r.top && ev.clientY <= r.bottom) {
          matched = { tr, rect: r };
          break;
        }
      }
      if (!matched && rows.length > 0) {
        const firstRect = rows[0].getBoundingClientRect();
        const lastRect = rows[rows.length - 1].getBoundingClientRect();
        if (ev.clientY < firstRect.top) matched = { tr: rows[0], rect: firstRect };
        else if (ev.clientY > lastRect.bottom) matched = { tr: rows[rows.length - 1], rect: lastRect };
      }

      if (matched) {
        dropTargetId = matched.tr.dataset.taskId;
        dropPosition = ev.clientY < matched.rect.top + matched.rect.height / 2 ? 'before' : 'after';
        if (dropTargetId !== sourceTask.id) {
          matched.tr.classList.add(dropPosition === 'before' ? 'row-drop-before' : 'row-drop-after');
        }
      }

      if (tooltipEl) {
        tooltipEl.textContent = `Move "${sourceTask.name}"`;
        tooltipEl.classList.remove('hidden');
        tooltipEl.style.left = `${ev.clientX + 14}px`;
        tooltipEl.style.top = `${ev.clientY - 12}px`;
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.classList.remove('is-reordering-rows');
      clearDropIndicators();
      tooltipEl?.classList.add('hidden');

      if (!dragging || !dropTargetId || dropTargetId === sourceTask.id) return;
      this.store.reorderTask(sourceTask.id, dropTargetId, dropPosition);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }
}

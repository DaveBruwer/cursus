import {
  addCalendarDays,
  addWorkingDaysOffset,
  countWorkingDays,
  epochDaysToIso,
  formatMonthShortYear,
  formatQuarterLabel,
  formatShortDate,
  getTodayIso,
  getWeekMonday,
  isWeekend,
  isoToEpochDays,
  parseIsoParts,
  snapToWorkingDay,
} from './date-utils.js';
import { showToast } from './modals.js';
import { getContrastTextColor } from './palette.js';
import { getVisibleTaskIndices, isParentTask } from './scheduler.js';

const ZOOM_SCALES = [3, 6, 11, 18, 28]; // px per day
const ROW_H = 32;

export class GanttTimelineView {
  constructor(store, { onContextMenu = null } = {}) {
    this.store = store;
    this.onContextMenu = onContextMenu;
    this.scrollEl = document.getElementById('gantt-scroll');
    this.canvasEl = document.getElementById('gantt-canvas');
    this.headerEl = document.getElementById('gantt-header');
    this.bodyEl = document.getElementById('gantt-body');
    this.gridBgEl = document.getElementById('gantt-grid-bg');
    this.goalLinesEl = document.getElementById('gantt-goal-lines');
    this.todayLineEl = document.getElementById('gantt-today-line');
    this.depsSvgEl = document.getElementById('gantt-deps-svg');
    this.rowsEl = document.getElementById('gantt-rows');
    this.tooltipEl = document.getElementById('gantt-drag-tooltip');

    this.customPxPerDay = null;
    this.rangeStartIso = getTodayIso();
    this.rangeEndIso = getTodayIso();
    this.totalWidth = 1200;
  }

  getPxPerDay() {
    if (this.customPxPerDay) return this.customPxPerDay;
    const idx = Math.max(0, Math.min(ZOOM_SCALES.length - 1, this.store.state.settings.zoomIndex ?? 2));
    return ZOOM_SCALES[idx];
  }

  zoomIn() {
    this.customPxPerDay = null;
    const centerIso = this.getCenterViewportIso();
    this.store.commitMutation(
      (draft) => {
        const cur = draft.settings.zoomIndex ?? 2;
        if (cur >= ZOOM_SCALES.length - 1) return false;
        draft.settings.zoomIndex = cur + 1;
      },
      { recordHistory: false, recalculate: false }
    );
    this.scrollToIso(centerIso, 0.5);
  }

  zoomOut() {
    this.customPxPerDay = null;
    const centerIso = this.getCenterViewportIso();
    this.store.commitMutation(
      (draft) => {
        const cur = draft.settings.zoomIndex ?? 2;
        if (cur <= 0) return false;
        draft.settings.zoomIndex = cur - 1;
      },
      { recordHistory: false, recalculate: false }
    );
    this.scrollToIso(centerIso, 0.5);
  }

  fitProject() {
    const tasks = this.store.state.tasks;
    if (tasks.length === 0) return;
    let minS = tasks[0].start;
    let maxE = tasks[0].end;
    for (const t of tasks) {
      if (t.start < minS) minS = t.start;
      if (t.end > maxE) maxE = t.end;
    }
    const spanDays = Math.max(14, isoToEpochDays(maxE) - isoToEpochDays(minS) + 14);
    const viewW = Math.max(400, this.scrollEl.clientWidth - 40);
    this.customPxPerDay = Math.max(2, Math.min(36, viewW / spanDays));
    this.render();
    this.scrollToIso(addCalendarDays(minS, -4), 0.04);
  }

  jumpToToday() {
    this.scrollToIso(getTodayIso(), 0.45);
  }

  getCenterViewportIso() {
    const pxPerDay = this.getPxPerDay();
    const centerPx = this.scrollEl.scrollLeft + this.scrollEl.clientWidth / 2;
    const daysOffset = Math.round(centerPx / pxPerDay);
    return addCalendarDays(this.rangeStartIso, daysOffset);
  }

  scrollToIso(iso, viewportFraction = 0.3) {
    const x = this.isoToX(iso);
    const targetLeft = Math.max(0, x - this.scrollEl.clientWidth * viewportFraction);
    this.scrollEl.scrollTo({ left: targetLeft, behavior: 'smooth' });
  }

  isoToX(iso) {
    const days = isoToEpochDays(iso) - isoToEpochDays(this.rangeStartIso);
    return days * this.getPxPerDay();
  }

  computeTimelineBounds() {
    const tasks = this.store.state.tasks;
    const today = getTodayIso();
    let minIso = today;
    let maxIso = today;
    for (const t of tasks) {
      if (t.start && t.start < minIso) minIso = t.start;
      if (t.end && t.end > maxIso) maxIso = t.end;
    }
    // Generous padding before and after for comfortable horizontal scrolling
    this.rangeStartIso = getWeekMonday(addCalendarDays(minIso, -21));
    this.rangeEndIso = addCalendarDays(maxIso, 42);
    const totalDays = Math.max(60, isoToEpochDays(this.rangeEndIso) - isoToEpochDays(this.rangeStartIso) + 1);
    this.totalWidth = Math.max(this.scrollEl.clientWidth || 900, Math.ceil(totalDays * this.getPxPerDay()));
  }

  render() {
    this.computeTimelineBounds();
    const tasks = this.store.state.tasks;
    const visibleIndices = getVisibleTaskIndices(tasks);
    const bodyHeight = Math.max(visibleIndices.length * ROW_H, 320);

    this.canvasEl.style.width = `${this.totalWidth}px`;
    this.bodyEl.style.height = `${bodyHeight}px`;

    this.renderHeader();
    this.renderGridAndToday();
    this.renderRowsAndBars(visibleIndices);
    this.renderDependencies(visibleIndices);
    this.updateSelectionAndHoverStyles();
  }

  renderHeader() {
    const pxPerDay = this.getPxPerDay();
    const startEpoch = isoToEpochDays(this.rangeStartIso);
    const endEpoch = isoToEpochDays(this.rangeEndIso);
    const today = getTodayIso();
    const todayParts = parseIsoParts(today);
    const todayQuarter = Math.floor((todayParts.m - 1) / 3) + 1;
    const todayWeekMon = getWeekMonday(today);

    this.headerEl.innerHTML = '';
    const qTier = document.createElement('div');
    qTier.className = 'gantt-tier';
    const mTier = document.createElement('div');
    mTier.className = 'gantt-tier';
    const wTier = document.createElement('div');
    wTier.className = 'gantt-tier gantt-tier-weeks';

    // Build Quarters & Months by iterating days cleanly
    let curQ = null;
    let qStartDay = startEpoch;
    let curM = null;
    let mStartDay = startEpoch;

    const flushQuarter = (endDayExclusive, qKey, qLabel, isCur) => {
      const cell = document.createElement('div');
      cell.className = `gantt-tier-cell${isCur ? ' current-period' : ''}`;
      cell.style.left = `${(qStartDay - startEpoch) * pxPerDay}px`;
      cell.style.width = `${(endDayExclusive - qStartDay) * pxPerDay}px`;
      cell.textContent = qLabel;
      qTier.appendChild(cell);
    };

    const flushMonth = (endDayExclusive, mLabel, isCur) => {
      const cell = document.createElement('div');
      cell.className = `gantt-tier-cell${isCur ? ' current-period' : ''}`;
      cell.style.left = `${(mStartDay - startEpoch) * pxPerDay}px`;
      cell.style.width = `${(endDayExclusive - mStartDay) * pxPerDay}px`;
      cell.textContent = mLabel;
      mTier.appendChild(cell);
    };

    for (let d = startEpoch; d <= endEpoch + 1; d++) {
      const iso = epochDaysToIso(d);
      const p = parseIsoParts(iso);
      const q = Math.floor((p.m - 1) / 3) + 1;
      const qKey = `${p.y}-Q${q}`;
      const mKey = `${p.y}-${p.m}`;

      if (d > endEpoch || (curQ && curQ.key !== qKey)) {
        flushQuarter(d, curQ.key, curQ.label, curQ.isCur);
        qStartDay = d;
      }
      if (d <= endEpoch && (!curQ || curQ.key !== qKey)) {
        curQ = {
          key: qKey,
          label: formatQuarterLabel(p.y, p.m),
          isCur: p.y === todayParts.y && q === todayQuarter,
        };
      }

      if (d > endEpoch || (curM && curM.key !== mKey)) {
        flushMonth(d, curM.label, curM.isCur);
        mStartDay = d;
      }
      if (d <= endEpoch && (!curM || curM.key !== mKey)) {
        curM = {
          key: mKey,
          label: formatMonthShortYear(p.y, p.m),
          isCur: p.y === todayParts.y && p.m === todayParts.m,
        };
      }
    }

    // Bottom tier: Weeks (or Days at highest zoom)
    if (pxPerDay >= 24) {
      for (let d = startEpoch; d <= endEpoch; d++) {
        const iso = epochDaysToIso(d);
        const p = parseIsoParts(iso);
        const cell = document.createElement('div');
        cell.className = `gantt-tier-cell${iso === today ? ' current-period' : ''}`;
        cell.style.left = `${(d - startEpoch) * pxPerDay}px`;
        cell.style.width = `${pxPerDay}px`;
        cell.textContent = String(p.d);
        wTier.appendChild(cell);
      }
    } else {
      for (let d = startEpoch; d <= endEpoch; d += 7) {
        const iso = epochDaysToIso(d);
        const p = parseIsoParts(iso);
        const cell = document.createElement('div');
        cell.className = `gantt-tier-cell${iso === todayWeekMon ? ' current-period' : ''}`;
        cell.style.left = `${(d - startEpoch) * pxPerDay}px`;
        cell.style.width = `${7 * pxPerDay}px`;
        cell.textContent = String(p.d);
        wTier.appendChild(cell);
      }
    }

    this.headerEl.append(qTier, mTier, wTier);
  }

  renderGridAndToday() {
    const pxPerDay = this.getPxPerDay();
    const startEpoch = isoToEpochDays(this.rangeStartIso);
    const endEpoch = isoToEpochDays(this.rangeEndIso);
    const holidaySet = this.store.getHolidaySet();

    this.gridBgEl.innerHTML = '';

    // Week grid lines
    for (let d = startEpoch; d <= endEpoch; d += 7) {
      const line = document.createElement('div');
      line.className = 'gantt-grid-line';
      line.style.left = `${(d - startEpoch) * pxPerDay}px`;
      this.gridBgEl.appendChild(line);
    }

    // Weekend & holiday shading
    for (let d = startEpoch; d <= endEpoch; d++) {
      const iso = epochDaysToIso(d);
      if (holidaySet.has(iso)) {
        const band = document.createElement('div');
        band.className = 'gantt-holiday-band';
        band.style.left = `${(d - startEpoch) * pxPerDay}px`;
        band.style.width = `${Math.max(2, pxPerDay)}px`;
        this.gridBgEl.appendChild(band);
      } else if (isWeekend(iso) && pxPerDay >= 5) {
        const band = document.createElement('div');
        band.className = 'gantt-nonworking-band';
        band.style.left = `${(d - startEpoch) * pxPerDay}px`;
        band.style.width = `${pxPerDay}px`;
        this.gridBgEl.appendChild(band);
      }
    }

    // Orange Today indicator (+0.5 day centers within today's column)
    const todayX = this.isoToX(getTodayIso()) + pxPerDay * 0.5;
    this.todayLineEl.style.left = `${todayX}px`;
  }

  renderRowsAndBars(visibleIndices) {
    const tasks = this.store.state.tasks;
    const pxPerDay = this.getPxPerDay();
    this.rowsEl.innerHTML = '';
    if (this.goalLinesEl) this.goalLinesEl.innerHTML = '';

    visibleIndices.forEach((taskIdx) => {
      const task = tasks[taskIdx];
      const isParent = isParentTask(tasks, taskIdx);

      const rowEl = document.createElement('div');
      rowEl.className = 'gantt-row';
      rowEl.dataset.taskId = task.id;
      rowEl.addEventListener('mouseenter', () => this.store.setHoveredTask(task.id));
      rowEl.addEventListener('mouseleave', () => this.store.setHoveredTask(null));
      rowEl.addEventListener('click', () => this.store.setSelection([task.id], task.id));
      rowEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!this.store.selectedIds.has(task.id)) {
          this.store.setSelection([task.id], task.id);
        }
        this.onContextMenu?.(e.clientX, e.clientY, task.id);
      });

      if (isParent) {
        const left = this.isoToX(task.start);
        const right = this.isoToX(task.end) + pxPerDay;
        const width = Math.max(10, right - left);
        const bracket = document.createElement('div');
        bracket.className = `gantt-summary${task.level === 0 ? ' summary-root' : ''}`;
        bracket.style.left = `${left}px`;
        bracket.style.width = `${width}px`;
        bracket.title = `${task.name}: ${formatShortDate(task.start)} → ${formatShortDate(task.end)} (${task.progress}%)`;
        rowEl.appendChild(bracket);
      } else if (task.type === 'milestone') {
        const centerX = this.isoToX(task.start) + pxPerDay * 0.5;
        const wrap = document.createElement('div');
        wrap.className = 'gantt-milestone-wrap';
        wrap.dataset.taskId = task.id;
        wrap.style.left = `${centerX}px`;

        const diamond = document.createElement('div');
        diamond.className = 'gantt-milestone-diamond';
        diamond.style.backgroundColor = task.color || '#23262b';
        diamond.addEventListener('mousedown', (e) => this.startBarDrag(e, task, 'move', wrap));

        const label = document.createElement('span');
        label.className = 'gantt-milestone-label';
        label.textContent = task.name;

        wrap.append(diamond, label, this.createPort(task, 'left'), this.createPort(task, 'right'));
        rowEl.appendChild(wrap);
      } else if (task.type === 'goal') {
        const centerX = this.isoToX(task.start) + pxPerDay * 0.5;
        const goalColor = task.color || '#16181b';
        // Vertical deadline marker across the timeline with floating goal name pill at top
        const deadlineLine = document.createElement('div');
        deadlineLine.className = 'gantt-goal-deadline-line';
        deadlineLine.style.left = `${centerX}px`;
        deadlineLine.style.borderLeftColor = goalColor;

        const topPill = document.createElement('span');
        topPill.className = 'goal-top-pill';
        topPill.style.backgroundColor = goalColor;
        topPill.style.color = getContrastTextColor(goalColor);
        topPill.textContent = `⚑ ${task.name}`;
        topPill.title = `${task.name} (${formatShortDate(task.end)})`;
        deadlineLine.appendChild(topPill);
        (this.goalLinesEl || this.gridBgEl).appendChild(deadlineLine);

        const wrap = document.createElement('div');
        wrap.className = 'gantt-goal-wrap';
        wrap.dataset.taskId = task.id;
        wrap.style.left = `${centerX}px`;

        const marker = document.createElement('div');
        marker.className = 'gantt-goal-marker';
        marker.style.backgroundColor = goalColor;
        marker.textContent = '⚑';
        marker.title = `${task.name} (${formatShortDate(task.end)})`;
        marker.addEventListener('mousedown', (e) => this.startBarDrag(e, task, 'move', wrap));

        const label = document.createElement('span');
        label.className = 'gantt-goal-label';
        label.textContent = formatShortDate(task.end);

        wrap.append(marker, label, this.createPort(task, 'left'), this.createPort(task, 'right'));
        rowEl.appendChild(wrap);
      } else {
        const left = this.isoToX(task.start);
        const spanDays = Math.max(1, isoToEpochDays(task.end) - isoToEpochDays(task.start) + 1);
        const width = Math.max(14, spanDays * pxPerDay);
        const bg = task.color || '#3b4a5a';
        const fg = getContrastTextColor(bg);

        const wrap = document.createElement('div');
        wrap.className = 'gantt-bar-wrap';
        wrap.dataset.taskId = task.id;
        wrap.style.left = `${left}px`;
        wrap.style.width = `${width}px`;

        const bar = document.createElement('div');
        bar.className = 'gantt-bar';
        bar.style.backgroundColor = bg;
        bar.style.color = fg;
        bar.title = `${task.name} (${task.progress || 0}%)`;

        const prog = document.createElement('div');
        prog.className = 'gantt-bar-progress';
        prog.style.width = `${Math.max(0, Math.min(100, task.progress || 0))}%`;

        const lbl = document.createElement('span');
        lbl.className = 'gantt-bar-label';
        lbl.textContent = task.name;

        const leftResize = document.createElement('div');
        leftResize.className = 'bar-resize-handle left';
        leftResize.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.startBarDrag(e, task, 'resize-left', wrap);
        });

        const rightResize = document.createElement('div');
        rightResize.className = 'bar-resize-handle right';
        rightResize.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.startBarDrag(e, task, 'resize-right', wrap);
        });

        bar.addEventListener('mousedown', (e) => this.startBarDrag(e, task, 'move', wrap));
        bar.append(prog, lbl, leftResize, rightResize);
        wrap.append(bar, this.createPort(task, 'left'), this.createPort(task, 'right'));
        rowEl.appendChild(wrap);
      }

      this.rowsEl.appendChild(rowEl);
    });
  }

  createPort(task, side) {
    const port = document.createElement('div');
    port.className = `dep-port port-${side}`;
    port.title = side === 'right' ? 'Drag to link dependency' : 'Drop dependency here';
    port.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      this.startDependencyDrag(e, task, side);
    });
    return port;
  }

  getTaskGeometry(task, rowIndex) {
    const pxPerDay = this.getPxPerDay();
    const y = rowIndex * ROW_H + ROW_H / 2;
    if (task.type === 'milestone' || task.type === 'goal') {
      const cx = this.isoToX(task.start) + pxPerDay * 0.5;
      return { leftX: cx - 7, rightX: cx + 7, y };
    }
    const leftX = this.isoToX(task.start);
    const spanDays = Math.max(1, isoToEpochDays(task.end) - isoToEpochDays(task.start) + 1);
    const width = Math.max(14, spanDays * pxPerDay);
    return { leftX, rightX: leftX + width, y };
  }

  renderDependencies(visibleIndices) {
    const show = this.store.state.settings.showDependencyLines !== false;
    this.depsSvgEl.innerHTML = '';
    this.depsSvgEl.setAttribute('width', String(this.totalWidth));
    this.depsSvgEl.setAttribute('height', String(Math.max(visibleIndices.length * ROW_H, 320)));

    if (!show) return;

    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    const markers = [
      { id: 'arrow-default', color: '#464b55' },
      { id: 'arrow-in', color: '#2563eb' },
      { id: 'arrow-out', color: '#d97706' },
      { id: 'arrow-critical', color: '#dc2626' },
    ];
    for (const m of markers) {
      const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
      marker.setAttribute('id', m.id);
      marker.setAttribute('viewBox', '0 0 10 10');
      marker.setAttribute('refX', '8');
      marker.setAttribute('refY', '5');
      marker.setAttribute('markerWidth', '6.5');
      marker.setAttribute('markerHeight', '6.5');
      marker.setAttribute('orient', 'auto-start-reverse');
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      poly.setAttribute('d', 'M 0 1.5 L 8.5 5 L 0 8.5 z');
      poly.setAttribute('fill', m.color);
      marker.appendChild(poly);
      defs.appendChild(marker);
    }
    this.depsSvgEl.appendChild(defs);

    const tasks = this.store.state.tasks;
    const rowByTaskId = new Map();
    visibleIndices.forEach((tIdx, visRow) => {
      rowByTaskId.set(tasks[tIdx].id, visRow);
    });

    for (const tIdx of visibleIndices) {
      const succ = tasks[tIdx];
      const succRow = rowByTaskId.get(succ.id);
      const succGeom = this.getTaskGeometry(succ, succRow);

      for (const link of succ.predecessors || []) {
        const predRow = rowByTaskId.get(link.taskId);
        if (predRow === undefined) continue;
        const pred = tasks.find((t) => t.id === link.taskId);
        if (!pred) continue;
        const predGeom = this.getTaskGeometry(pred, predRow);

        const isFF = link.type === 'FF';
        const sx = predGeom.rightX;
        const sy = predGeom.y;
        const tx = isFF ? succGeom.rightX : succGeom.leftX;
        const ty = succGeom.y;

        const pathStr = this.buildOrthogonalPath(sx, sy, tx, ty, isFF);
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', pathStr);
        path.setAttribute('class', 'dep-path');
        path.setAttribute('marker-end', 'url(#arrow-default)');
        path.dataset.predId = pred.id;
        path.dataset.succId = succ.id;
        path.dataset.edgeKey = `${pred.id}->${succ.id}:${link.type || 'FS'}`;
        this.depsSvgEl.appendChild(path);
      }
    }
  }

  buildOrthogonalPath(sx, sy, tx, ty, isFF) {
    const gap = 10;
    const dir = ty >= sy ? 1 : -1;
    if (isFF) {
      const outerX = Math.max(sx, tx) + 16;
      return `M ${sx} ${sy} L ${outerX} ${sy} L ${outerX} ${ty} L ${tx + 2} ${ty}`;
    }
    if (tx >= sx + gap) {
      const midX = sx + Math.min(14, (tx - sx) / 2);
      return `M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ty} L ${tx - 2} ${ty}`;
    }
    // Wrap back around cleanly when successor starts before/at predecessor end
    const turnY = sy + dir * (ROW_H * 0.5);
    const outX = sx + 10;
    const inX = tx - 10;
    return `M ${sx} ${sy} L ${outX} ${sy} L ${outX} ${turnY} L ${inX} ${turnY} L ${inX} ${ty} L ${tx - 2} ${ty}`;
  }

  updateSelectionAndHoverStyles() {
    const focusId = this.store.hoveredTaskId || this.store.primarySelectedId;
    const criticalInfo = this.store.getCriticalPathInfo();
    const critActive = this.store.state.settings.showCriticalPath;

    this.rowsEl.querySelectorAll('.gantt-row').forEach((row) => {
      row.classList.toggle('row-selected', this.store.selectedIds.has(row.dataset.taskId));
    });

    this.rowsEl.querySelectorAll('.gantt-bar-wrap, .gantt-milestone-wrap, .gantt-goal-wrap').forEach((el) => {
      const id = el.dataset.taskId;
      const inCrit = criticalInfo.taskIds.has(id);
      el.classList.toggle('is-critical', critActive && inCrit);
      el.classList.toggle('is-dimmed', critActive && criticalInfo.taskIds.size > 0 && !inCrit);
    });

    this.depsSvgEl.querySelectorAll('.dep-path:not(.dep-preview)').forEach((path) => {
      const predId = path.dataset.predId;
      const succId = path.dataset.succId;
      const edgeKey = path.dataset.edgeKey;
      path.classList.remove('dep-in', 'dep-out', 'dep-dim', 'dep-critical');

      if (critActive && criticalInfo.edgeKeys.has(edgeKey)) {
        path.classList.add('dep-critical');
        path.setAttribute('marker-end', 'url(#arrow-critical)');
      } else if (focusId && succId === focusId) {
        path.classList.add('dep-in');
        path.setAttribute('marker-end', 'url(#arrow-in)');
      } else if (focusId && predId === focusId) {
        path.classList.add('dep-out');
        path.setAttribute('marker-end', 'url(#arrow-out)');
      } else if (focusId || (critActive && criticalInfo.taskIds.size > 0)) {
        path.classList.add('dep-dim');
        path.setAttribute('marker-end', 'url(#arrow-default)');
      } else {
        path.setAttribute('marker-end', 'url(#arrow-default)');
      }
    });
  }

  startBarDrag(e, task, mode, wrapEl) {
    if (e.button !== 0) return;
    e.preventDefault();
    const pxPerDay = this.getPxPerDay();
    const startX = e.clientX;
    const origLeft = parseFloat(wrapEl.style.left);
    const origWidth = parseFloat(wrapEl.style.width || '0');
    const origStartEpoch = isoToEpochDays(task.start);
    const origEndEpoch = isoToEpochDays(task.end);
    const holidaySet = this.store.getHolidaySet();
    let moved = false;

    const showTip = (clientX, clientY, text) => {
      this.tooltipEl.textContent = text;
      this.tooltipEl.classList.remove('hidden');
      this.tooltipEl.style.left = `${clientX + 12}px`;
      this.tooltipEl.style.top = `${clientY - 28}px`;
    };

    const computePreview = (deltaDays) => {
      if (mode === 'move') {
        const nextStart = snapToWorkingDay(epochDaysToIso(origStartEpoch + deltaDays), holidaySet, deltaDays >= 0 ? 1 : -1);
        if (task.type !== 'task') {
          return { start: nextStart, end: nextStart, durDays: 0 };
        }
        const workingSpan = Math.max(1, countWorkingDays(task.start, task.end, holidaySet));
        const nextEnd = addWorkingDaysOffset(nextStart, workingSpan - 1, holidaySet);
        return { start: nextStart, end: nextEnd, durDays: workingSpan };
      }
      if (mode === 'resize-right') {
        const rawEnd = epochDaysToIso(Math.max(origStartEpoch, origEndEpoch + deltaDays));
        const nextEnd = snapToWorkingDay(rawEnd, holidaySet, -1);
        const finalEnd = nextEnd < task.start ? task.start : nextEnd;
        const durDays = Math.max(1, countWorkingDays(task.start, finalEnd, holidaySet));
        return { start: task.start, end: finalEnd, durDays };
      }
      // resize-left
      const rawStart = epochDaysToIso(Math.min(origEndEpoch, origStartEpoch + deltaDays));
      const nextStart = snapToWorkingDay(rawStart, holidaySet, 1);
      const finalStart = nextStart > task.end ? task.end : nextStart;
      const durDays = Math.max(1, countWorkingDays(finalStart, task.end, holidaySet));
      return { start: finalStart, end: task.end, durDays };
    };

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      if (Math.abs(dx) > 3) moved = true;
      if (!moved) return;

      const deltaDays = Math.round(dx / pxPerDay);
      const prev = computePreview(deltaDays);

      if (mode === 'move') {
        wrapEl.style.left = `${origLeft + deltaDays * pxPerDay}px`;
      } else if (mode === 'resize-right') {
        wrapEl.style.width = `${Math.max(14, origWidth + deltaDays * pxPerDay)}px`;
      } else {
        const shiftPx = Math.min(origWidth - 14, deltaDays * pxPerDay);
        wrapEl.style.left = `${origLeft + shiftPx}px`;
        wrapEl.style.width = `${Math.max(14, origWidth - shiftPx)}px`;
      }

      const tip =
        prev.durDays === 0
          ? `${formatShortDate(prev.start)}`
          : `${formatShortDate(prev.start)} → ${formatShortDate(prev.end)} (${prev.durDays}d)`;
      showTip(ev.clientX, ev.clientY, tip);
    };

    const onUp = (ev) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      this.tooltipEl.classList.add('hidden');
      if (!moved) return;

      const deltaDays = Math.round((ev.clientX - startX) / pxPerDay);
      if (deltaDays === 0) {
        this.render();
        return;
      }
      const next = computePreview(deltaDays);
      this.store.commitMutation((draft) => {
        const t = draft.tasks.find((item) => item.id === task.id);
        if (!t) return false;
        t.start = next.start;
        t.end = next.end;
        if (t.type === 'task') {
          t.duration = { value: next.durDays, unit: 'd' };
        }
      });
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  startDependencyDrag(e, sourceTask, sourceSide) {
    const svgRect = this.depsSvgEl.getBoundingClientRect();
    const startX = e.clientX - svgRect.left;
    const startY = e.clientY - svgRect.top;

    const previewPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    previewPath.setAttribute('class', 'dep-path dep-preview');
    this.depsSvgEl.appendChild(previewPath);

    let targetTaskId = null;
    let targetType = 'FS';

    const onMove = (ev) => {
      const curX = ev.clientX - svgRect.left;
      const curY = ev.clientY - svgRect.top;
      previewPath.setAttribute('d', `M ${startX} ${startY} L ${curX} ${curY}`);

      const elem = document.elementFromPoint(ev.clientX, ev.clientY);
      const targetWrap = elem?.closest('[data-task-id]');
      targetTaskId = targetWrap?.dataset.taskId || null;
      const portEl = elem?.closest('.dep-port');
      targetType = portEl?.classList.contains('port-right') ? 'FF' : 'FS';

      if (targetTaskId && targetTaskId !== sourceTask.id) {
        this.tooltipEl.textContent = `Link #${this.getTaskNum(sourceTask.id)} → #${this.getTaskNum(targetTaskId)} (${targetType})`;
        this.tooltipEl.classList.remove('hidden');
        this.tooltipEl.style.left = `${ev.clientX + 12}px`;
        this.tooltipEl.style.top = `${ev.clientY - 26}px`;
      } else {
        this.tooltipEl.classList.add('hidden');
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      previewPath.remove();
      this.tooltipEl.classList.add('hidden');

      if (!targetTaskId || targetTaskId === sourceTask.id) return;
      const predId = sourceSide === 'left' ? targetTaskId : sourceTask.id;
      const succId = sourceSide === 'left' ? sourceTask.id : targetTaskId;
      const result = this.store.addPredecessorLink(predId, succId, targetType, 0, 'd');
      if (!result.ok) {
        showToast(result.error, 'error');
      } else {
        showToast(`Created ${targetType} dependency.`);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  getTaskNum(taskId) {
    const idx = this.store.state.tasks.findIndex((t) => t.id === taskId);
    return idx >= 0 ? idx + 1 : '?';
  }
}

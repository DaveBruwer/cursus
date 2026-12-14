import { addWorkingDaysOffset, getTodayIso, snapToWorkingDay } from './date-utils.js';
import {
  DISCIPLINES,
  computeCriticalDrivingPath,
  indentSelectedTasks,
  isParentTask,
  moveTaskBlock,
  outdentSelectedTasks,
  recalculateSchedule,
  reorderTaskBlock,
  wouldCreateCycle,
} from './scheduler.js';
import { DEFAULT_BAR_COLOR } from './palette.js';

export const DEFAULT_COLUMNS = [
  { id: 'no', label: 'No.', width: 52, pinned: true, align: 'center' },
  { id: 'name', label: 'Task', width: 220, align: 'left' },
  { id: 'assigned', label: 'Assigned', width: 88, align: 'center' },
  { id: 'color', label: 'Clr', width: 42, align: 'center' },
  { id: 'type', label: 'Type', width: 88, align: 'center' },
  { id: 'pred', label: 'Pred', width: 88, align: 'left' },
  { id: 'start', label: 'Start', width: 74, align: 'center' },
  { id: 'dur', label: 'Dur', width: 52, align: 'center' },
  { id: 'end', label: 'End', width: 74, align: 'center' },
  { id: 'prog', label: 'Prog', width: 54, align: 'center' },
  { id: 'Prod', label: 'Prod', width: 48, align: 'center' },
  { id: 'Proc', label: 'Proc', width: 48, align: 'center' },
  { id: 'Ops', label: 'Ops', width: 48, align: 'center' },
  { id: 'Cln', label: 'Cln', width: 48, align: 'center' },
  { id: 'Mrk', label: 'Mrk', width: 48, align: 'center' },
];

export function uid(prefix = 't') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createSampleProject() {
  // Anchored around current date so Today indicator & Resource Plan "Current Required FTE" are meaningful right away
  const today = snapToWorkingDay(getTodayIso(), new Set(), 1);
  const w0 = addWorkingDaysOffset(today, -10);
  const w1 = addWorkingDaysOffset(today, -8);
  const w2 = addWorkingDaysOffset(today, -1);
  const w3 = addWorkingDaysOffset(today, 2);

  const rawTasks = [
    { id: 't1', name: 'Core Architecture', level: 0, collapsed: false, assigned: '', color: '#3b4a5a', type: 'task', predecessors: [], start: w0, duration: { value: 10, unit: 'd' }, end: w0, progress: 0, resources: {} },
    { id: 't2', name: 'Local Storage Engine', level: 1, collapsed: false, assigned: '', color: '#3b4a5a', type: 'task', predecessors: [], start: w0, duration: { value: 10, unit: 'd' }, end: w0, progress: 0, resources: {} },
    { id: 't3', name: 'tasks.json schema', level: 2, collapsed: false, assigned: 'Elena', color: '#3b4a5a', type: 'task', predecessors: [], start: w0, duration: { value: 8, unit: 'd' }, end: w0, progress: 100, resources: { Prod: 1, Proc: 0.5, Ops: 0, Cln: 0, Mrk: 0 } },
    { id: 't4', name: 'File watcher daemon', level: 2, collapsed: false, assigned: 'Marcus', color: '#3b4a5a', type: 'task', predecessors: [], start: w1, duration: { value: 10, unit: 'd' }, end: w1, progress: 85, resources: { Prod: 1.5, Proc: 0.5, Ops: 0.5, Cln: 0, Mrk: 0 } },
    { id: 't5', name: 'Atomic write queue', level: 2, collapsed: false, assigned: 'Sora', color: '#5f497a', type: 'task', predecessors: [{ taskId: 't3', type: 'FS', lagValue: 0, lagUnit: 'd' }], start: w2, duration: { value: 7, unit: 'd' }, end: w2, progress: 75, resources: { Prod: 1.5, Proc: 0, Ops: 1, Cln: 0, Mrk: 0 } },
    { id: 't6', name: 'Gantt Canvas & SVG', level: 1, collapsed: false, assigned: '', color: '#3d5021', type: 'task', predecessors: [], start: w2, duration: { value: 10, unit: 'd' }, end: w2, progress: 0, resources: {} },
    { id: 't7', name: 'Virtual row scroller', level: 2, collapsed: false, assigned: 'Devon', color: '#3d5021', type: 'task', predecessors: [{ taskId: 't3', type: 'FS', lagValue: 0, lagUnit: 'd' }, { taskId: 't4', type: 'FS', lagValue: 0, lagUnit: 'd' }], start: w3, duration: { value: 2, unit: 'w' }, end: w3, progress: 60, resources: { Prod: 1, Proc: 0.5, Ops: 0, Cln: 0, Mrk: 0 } },
    { id: 't8', name: 'Orthogonal SVG links', level: 2, collapsed: false, assigned: 'Sora', color: '#3d5021', type: 'task', predecessors: [{ taskId: 't4', type: 'FS', lagValue: 2, lagUnit: 'd' }], start: w3, duration: { value: 10, unit: 'd' }, end: w3, progress: 40, resources: { Prod: 2, Proc: 1, Ops: 0.5, Cln: 0.5, Mrk: 0 } },
    { id: 't9', name: 'Drag-resize handles', level: 2, collapsed: false, assigned: 'Devon', color: '#7f6000', type: 'task', predecessors: [{ taskId: 't8', type: 'FS', lagValue: 0, lagUnit: 'd' }], start: w3, duration: { value: 8, unit: 'd' }, end: w3, progress: 20, resources: { Prod: 2, Proc: 0, Ops: 0.5, Cln: 0, Mrk: 0.5 } },
    { id: 't10', name: 'v0.1 Local MVP', level: 1, collapsed: false, assigned: 'Elena', color: '#23262b', type: 'milestone', predecessors: [{ taskId: 't9', type: 'FS', lagValue: 0, lagUnit: 'd' }], start: w3, duration: { value: 0, unit: 'd' }, end: w3, progress: 0, resources: { Prod: 1, Proc: 0.5, Ops: 0.5, Cln: 0.5, Mrk: 1 } },
    { id: 't11', name: 'MVP Launch Readiness Goal', level: 0, collapsed: false, assigned: 'Elena', color: '#16181b', type: 'goal', predecessors: [{ taskId: 't10', type: 'FS', lagValue: 3, lagUnit: 'd' }], start: w3, duration: { value: 0, unit: 'd' }, end: w3, progress: 0, resources: { Prod: 0, Proc: 0, Ops: 0, Cln: 1, Mrk: 1.5 } },
  ];

  const holidaySet = new Set();
  const { tasks } = recalculateSchedule(rawTasks, holidaySet);

  return {
    schemaVersion: 1,
    projectTitle: 'Cursus MVP Launch',
    updatedAt: new Date().toISOString(),
    settings: {
      zoomIndex: 2,
      splitWidthPx: 770,
      showDependencyLines: true,
      showCriticalPath: false,
      columnOrder: DEFAULT_COLUMNS.map((c) => c.id),
      columnWidths: Object.fromEntries(DEFAULT_COLUMNS.map((c) => [c.id, c.width])),
    },
    holidays: [],
    tasks,
  };
}

export function createEmptyProject() {
  const today = snapToWorkingDay(getTodayIso(), new Set(), 1);
  const { tasks } = recalculateSchedule([
    {
      id: uid('t'),
      name: 'Phase 1',
      level: 0,
      collapsed: false,
      assigned: '',
      color: DEFAULT_BAR_COLOR,
      type: 'task',
      predecessors: [],
      start: today,
      duration: { value: 5, unit: 'd' },
      end: today,
      progress: 0,
      resources: { Prod: 0, Proc: 0, Ops: 0, Cln: 0, Mrk: 0 },
    },
    {
      id: uid('t'),
      name: 'Initial Kickoff',
      level: 1,
      collapsed: false,
      assigned: '',
      color: DEFAULT_BAR_COLOR,
      type: 'task',
      predecessors: [],
      start: today,
      duration: { value: 5, unit: 'd' },
      end: today,
      progress: 0,
      resources: { Prod: 1, Proc: 0, Ops: 0, Cln: 0, Mrk: 0 },
    },
  ]);

  return {
    schemaVersion: 1,
    projectTitle: 'New Cursus Project',
    updatedAt: new Date().toISOString(),
    settings: {
      zoomIndex: 2,
      splitWidthPx: 770,
      showDependencyLines: true,
      showCriticalPath: false,
      columnOrder: DEFAULT_COLUMNS.map((c) => c.id),
      columnWidths: Object.fromEntries(DEFAULT_COLUMNS.map((c) => [c.id, c.width])),
    },
    holidays: [],
    tasks,
  };
}

export class ProjectStore {
  constructor(storageManager) {
    this.storage = storageManager;
    this.state = createSampleProject();
    this.undoStack = [];
    this.redoStack = [];
    this.selectedIds = new Set();
    this.primarySelectedId = null;
    this.hoveredTaskId = null;
    this.activeCell = { taskId: null, colId: null };
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(reason = 'update') {
    for (const fn of this.listeners) {
      fn(this.state, reason);
    }
  }

  getHolidaySet() {
    return new Set((this.state.holidays || []).map((h) => h.date));
  }

  getCriticalPathInfo() {
    if (!this.state.settings.showCriticalPath) {
      return { targetId: null, taskIds: new Set(), edgeKeys: new Set() };
    }
    return computeCriticalDrivingPath(this.state.tasks, this.primarySelectedId, this.getHolidaySet());
  }

  normalizeProjectData(raw) {
    const base = createEmptyProject();
    const merged = {
      schemaVersion: 1,
      projectTitle: String(raw?.projectTitle || 'Untitled Project'),
      updatedAt: raw?.updatedAt || new Date().toISOString(),
      settings: {
        ...base.settings,
        ...(raw?.settings || {}),
        columnOrder: Array.isArray(raw?.settings?.columnOrder) && raw.settings.columnOrder.length > 0
          ? raw.settings.columnOrder
          : base.settings.columnOrder,
        columnWidths: { ...base.settings.columnWidths, ...(raw?.settings?.columnWidths || {}) },
      },
      holidays: Array.isArray(raw?.holidays) ? raw.holidays : [],
      tasks: Array.isArray(raw?.tasks) && raw.tasks.length > 0 ? raw.tasks : base.tasks,
    };
    // Ensure any newly introduced default columns are present
    for (const col of DEFAULT_COLUMNS) {
      if (!merged.settings.columnOrder.includes(col.id)) {
        merged.settings.columnOrder.push(col.id);
      }
      if (!merged.settings.columnWidths[col.id]) {
        merged.settings.columnWidths[col.id] = col.width;
      }
    }
    const holidaySet = new Set(merged.holidays.map((h) => h.date));
    const { tasks } = recalculateSchedule(merged.tasks, holidaySet);
    merged.tasks = tasks;
    return merged;
  }

  loadProject(rawData, resetHistory = true) {
    this.state = this.normalizeProjectData(rawData);
    if (resetHistory) {
      this.undoStack = [];
      this.redoStack = [];
    }
    this.selectedIds.clear();
    this.primarySelectedId = this.state.tasks[0]?.id || null;
    if (this.primarySelectedId) this.selectedIds.add(this.primarySelectedId);
    this.activeCell = { taskId: this.primarySelectedId, colId: this.primarySelectedId ? 'name' : null };
    this.notify('project-loaded');
  }

  commitMutation(mutatorFn, { recordHistory = true, recalculate = true, save = true, reason = 'mutation' } = {}) {
    const prevSnapshot = structuredClone(this.state);
    const nextState = structuredClone(this.state);
    const result = mutatorFn(nextState);
    if (result === false) return { changed: false };

    if (recalculate) {
      const holidaySet = new Set((nextState.holidays || []).map((h) => h.date));
      const { tasks, cycles, adjustments } = recalculateSchedule(nextState.tasks, holidaySet);
      nextState.tasks = tasks;
      if (cycles.length > 0) {
        return { changed: false, cycles };
      }
      nextState._lastAdjustments = adjustments;
    }

    const adjustments = nextState._lastAdjustments || [];
    delete nextState._lastAdjustments;
    nextState.updatedAt = new Date().toISOString();

    if (recordHistory) {
      this.undoStack.push(prevSnapshot);
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack = [];
    }

    this.state = nextState;
    if (save) {
      this.storage.scheduleAutoSave(this.exportCleanJson());
    }
    this.notify(reason);
    return { changed: true, adjustments };
  }

  exportCleanJson() {
    return {
      schemaVersion: 1,
      projectTitle: this.state.projectTitle,
      updatedAt: this.state.updatedAt,
      settings: this.state.settings,
      holidays: this.state.holidays,
      tasks: this.state.tasks.map((t) => ({
        id: t.id,
        name: t.name,
        level: t.level,
        collapsed: Boolean(t.collapsed),
        assigned: t.assigned || '',
        color: t.color || DEFAULT_BAR_COLOR,
        type: t.type || 'task',
        predecessors: t.predecessors || [],
        start: t.start,
        duration: t.duration,
        end: t.end,
        progress: Number(t.progress || 0),
        resources: Object.fromEntries(DISCIPLINES.map((d) => [d, Number(t.resources?.[d] || 0)])),
      })),
    };
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    if (!this.canUndo()) return false;
    this.redoStack.push(structuredClone(this.state));
    this.state = this.undoStack.pop();
    this.storage.scheduleAutoSave(this.exportCleanJson());
    this.notify('undo');
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    this.undoStack.push(structuredClone(this.state));
    this.state = this.redoStack.pop();
    this.storage.scheduleAutoSave(this.exportCleanJson());
    this.notify('redo');
    return true;
  }

  setSelection(ids, primaryId = null) {
    this.selectedIds = new Set(ids);
    this.primarySelectedId = primaryId || (ids.length > 0 ? ids[0] : null);
    this.notify('selection');
  }

  setActiveCell(taskId, colId) {
    this.activeCell = { taskId, colId };
    if (taskId && !this.selectedIds.has(taskId)) {
      this.selectedIds = new Set([taskId]);
      this.primarySelectedId = taskId;
    }
    this.notify('active-cell');
  }

  setHoveredTask(taskId) {
    if (this.hoveredTaskId === taskId) return;
    this.hoveredTaskId = taskId;
    this.notify('hover');
  }

  addTask({ name = 'New Task', type = 'task', duration = { value: 5, unit: 'd' }, asSubtask = false } = {}) {
    const newId = uid('t');
    const holidaySet = this.getHolidaySet();
    const fallbackStart = snapToWorkingDay(getTodayIso(), holidaySet, 1);

    this.commitMutation((draft) => {
      const anchorIdx = this.primarySelectedId
        ? draft.tasks.findIndex((t) => t.id === this.primarySelectedId)
        : draft.tasks.length - 1;
      const insertAt = anchorIdx >= 0 ? anchorIdx + 1 : draft.tasks.length;
      const anchorTask = anchorIdx >= 0 ? draft.tasks[anchorIdx] : null;
      const level = anchorTask ? (asSubtask ? anchorTask.level + 1 : anchorTask.level) : 0;
      const start = anchorTask ? anchorTask.start : fallbackStart;

      if (asSubtask && anchorTask) {
        anchorTask.collapsed = false;
      }

      draft.tasks.splice(insertAt, 0, {
        id: newId,
        name,
        level,
        collapsed: false,
        assigned: '',
        color: anchorTask?.color || DEFAULT_BAR_COLOR,
        type,
        predecessors: [],
        start,
        duration: type === 'task' ? duration : { value: 0, unit: 'd' },
        end: start,
        progress: 0,
        resources: { Prod: 0, Proc: 0, Ops: 0, Cln: 0, Mrk: 0 },
      });
    });

    this.setSelection([newId], newId);
    this.activeCell = { taskId: newId, colId: 'name' };
    this.notify('active-cell');
    return newId;
  }

  addMultipleTasks(items) {
    if (!items || items.length === 0) return;
    const holidaySet = this.getHolidaySet();
    const fallbackStart = snapToWorkingDay(getTodayIso(), holidaySet, 1);
    const createdIds = [];

    this.commitMutation((draft) => {
      const anchorIdx = this.primarySelectedId
        ? draft.tasks.findIndex((t) => t.id === this.primarySelectedId)
        : draft.tasks.length - 1;
      let insertAt = anchorIdx >= 0 ? anchorIdx + 1 : draft.tasks.length;
      const anchorTask = anchorIdx >= 0 ? draft.tasks[anchorIdx] : null;
      const level = anchorTask ? anchorTask.level : 0;
      const start = anchorTask ? anchorTask.start : fallbackStart;

      for (const item of items) {
        const newId = uid('t');
        createdIds.push(newId);
        draft.tasks.splice(insertAt, 0, {
          id: newId,
          name: item.name,
          level,
          collapsed: false,
          assigned: '',
          color: anchorTask?.color || DEFAULT_BAR_COLOR,
          type: item.type || 'task',
          predecessors: [],
          start,
          duration: (item.type || 'task') === 'task' ? item.duration : { value: 0, unit: 'd' },
          end: start,
          progress: 0,
          resources: { Prod: 0, Proc: 0, Ops: 0, Cln: 0, Mrk: 0 },
        });
        insertAt++;
      }
    });

    if (createdIds.length > 0) {
      this.setSelection(createdIds, createdIds[0]);
    }
  }

  deleteSelectedTasks() {
    if (this.selectedIds.size === 0) return;
    this.commitMutation((draft) => {
      const removed = new Set(this.selectedIds);
      draft.tasks = draft.tasks.filter((t) => !removed.has(t.id));
      for (const t of draft.tasks) {
        t.predecessors = (t.predecessors || []).filter((p) => !removed.has(p.taskId));
      }
      if (draft.tasks.length === 0) {
        const fallback = createEmptyProject();
        draft.tasks = fallback.tasks;
      }
    });
    const first = this.state.tasks[0]?.id || null;
    this.setSelection(first ? [first] : [], first);
    this.activeCell = { taskId: first, colId: first ? 'name' : null };
    this.notify('active-cell');
  }

  indentSelected() {
    if (this.selectedIds.size === 0) return;
    this.commitMutation((draft) => {
      draft.tasks = indentSelectedTasks(draft.tasks, this.selectedIds);
    });
  }

  outdentSelected() {
    if (this.selectedIds.size === 0) return;
    this.commitMutation((draft) => {
      draft.tasks = outdentSelectedTasks(draft.tasks, this.selectedIds);
    });
  }

  moveSelected(direction) {
    const id = this.primarySelectedId;
    if (!id) return;
    this.commitMutation((draft) => {
      draft.tasks = moveTaskBlock(draft.tasks, id, direction);
    });
  }

  reorderTask(sourceTaskId, targetTaskId, position = 'before') {
    if (!sourceTaskId || !targetTaskId || sourceTaskId === targetTaskId) return false;
    const res = this.commitMutation((draft) => {
      const reordered = reorderTaskBlock(draft.tasks, sourceTaskId, targetTaskId, position);
      const unchanged =
        reordered.length === draft.tasks.length &&
        reordered.every((t, i) => t.id === draft.tasks[i].id && t.level === draft.tasks[i].level);
      if (unchanged) return false;
      draft.tasks = reordered;
    });
    if (res.changed) {
      this.setSelection([sourceTaskId], sourceTaskId);
      this.activeCell = { taskId: sourceTaskId, colId: this.activeCell.colId || 'name' };
      this.notify('active-cell');
    }
    return res.changed;
  }

  toggleCollapse(taskId) {
    this.commitMutation(
      (draft) => {
        const t = draft.tasks.find((item) => item.id === taskId);
        if (t) t.collapsed = !t.collapsed;
      },
      { recordHistory: false, recalculate: false }
    );
  }

  setAllCollapsed(collapsed) {
    this.commitMutation(
      (draft) => {
        draft.tasks.forEach((t, idx) => {
          if (isParentTask(draft.tasks, idx)) {
            t.collapsed = collapsed;
          }
        });
      },
      { recordHistory: false, recalculate: false }
    );
  }

  addPredecessorLink(predecessorId, successorId, type = 'FS', lagValue = 0, lagUnit = 'd') {
    if (wouldCreateCycle(this.state.tasks, predecessorId, successorId)) {
      return { ok: false, error: 'Cannot add dependency: circular dependency detected.' };
    }
    this.commitMutation((draft) => {
      const succ = draft.tasks.find((t) => t.id === successorId);
      if (!succ) return false;
      const existing = succ.predecessors.find((p) => p.taskId === predecessorId && p.type === type);
      if (existing) {
        existing.lagValue = lagValue;
        existing.lagUnit = lagUnit;
      } else {
        succ.predecessors.push({ taskId: predecessorId, type, lagValue, lagUnit });
      }
    });
    return { ok: true };
  }

  auditDates() {
    const holidaySet = this.getHolidaySet();
    const preview = recalculateSchedule(this.state.tasks, holidaySet);
    if (preview.cycles.length > 0) {
      return { changed: false, cycles: preview.cycles, adjustments: [] };
    }
    if (preview.adjustments.length === 0) {
      return { changed: false, cycles: [], adjustments: [] };
    }
    return this.commitMutation(
      () => true,
      { recordHistory: true, recalculate: true, save: true, reason: 'audit' }
    );
  }
}

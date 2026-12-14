import {
  addWorkingDaysOffset,
  applyLag,
  computeEndDateFromDuration,
  computeStartDateFromEnd,
  countWorkingDays,
  maxIso,
  minIso,
  parseDuration,
  snapToWorkingDay,
} from './date-utils.js';

export const DISCIPLINES = ['Prod', 'Proc', 'Ops', 'Cln', 'Mrk'];

/**
 * Determine whether task at `index` is a parent summary task.
 */
export function isParentTask(tasks, index) {
  if (index < 0 || index >= tasks.length - 1) return false;
  return tasks[index + 1].level > tasks[index].level;
}

/**
 * Return indices of all descendant rows of `parentIndex`.
 */
export function getDescendantIndices(tasks, parentIndex) {
  const result = [];
  const baseLevel = tasks[parentIndex]?.level ?? 0;
  for (let i = parentIndex + 1; i < tasks.length; i++) {
    if (tasks[i].level <= baseLevel) break;
    result.push(i);
  }
  return result;
}

/**
 * Return indices of visible tasks taking `collapsed` parent rows into account.
 */
export function getVisibleTaskIndices(tasks) {
  const visible = [];
  let hiddenUntilLevel = null;
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    if (hiddenUntilLevel !== null) {
      if (task.level > hiddenUntilLevel) {
        continue;
      }
      hiddenUntilLevel = null;
    }
    visible.push(i);
    if (task.collapsed && isParentTask(tasks, i)) {
      hiddenUntilLevel = task.level;
    }
  }
  return visible;
}

/**
 * Build a Map of taskId -> 1-based row number and Map of rowNumber -> task.
 */
export function buildTaskIndexMaps(tasks) {
  const idToNum = new Map();
  const numToTask = new Map();
  const idToTask = new Map();
  tasks.forEach((t, idx) => {
    const num = idx + 1;
    idToNum.set(t.id, num);
    numToTask.set(num, t);
    idToTask.set(t.id, t);
  });
  return { idToNum, numToTask, idToTask };
}

/**
 * Format predecessors array into compact display string: e.g. "3, 4FF+2d".
 */
export function formatPredecessors(predecessors, idToNum) {
  if (!Array.isArray(predecessors) || predecessors.length === 0) return '';
  return predecessors
    .map((p) => {
      const num = idToNum.get(p.taskId);
      if (!num) return null;
      const type = p.type === 'FF' ? 'FF' : 'FS';
      const lagVal = Math.trunc(p.lagValue || 0);
      const lagUnit = ['d', 'w', 'm'].includes(p.lagUnit) ? p.lagUnit : 'd';
      if (lagVal === 0) {
        return type === 'FS' ? String(num) : `${num}FF`;
      }
      const sign = lagVal > 0 ? `+${lagVal}` : String(lagVal);
      return `${num}${type}${sign}${lagUnit}`;
    })
    .filter(Boolean)
    .join(', ');
}

/**
 * Parse predecessor cell input like "3, 4FF+2d, 5-1w" into predecessor objects.
 */
export function parsePredecessorsInput(raw, tasks, selfId) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { predecessors: [], errors: [] };

  const { numToTask } = buildTaskIndexMaps(tasks);
  const tokens = trimmed.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  const parsed = [];
  const errors = [];
  const seen = new Set();

  for (const token of tokens) {
    const match = /^(\d+)\s*(FS|FF)?\s*([+-]\s*\d+\s*[dwm]?)?$/i.exec(token);
    if (!match) {
      errors.push(`Invalid predecessor token "${token}"`);
      continue;
    }
    const rowNum = parseInt(match[1], 10);
    const target = numToTask.get(rowNum);
    if (!target) {
      errors.push(`Task #${rowNum} not found`);
      continue;
    }
    if (target.id === selfId) {
      errors.push(`Task cannot depend on itself (#${rowNum})`);
      continue;
    }
    const type = (match[2] || 'FS').toUpperCase();
    let lagValue = 0;
    let lagUnit = 'd';
    if (match[3]) {
      const lagClean = match[3].replace(/\s+/g, '').toLowerCase();
      const lagMatch = /^([+-]?\d+)([dwm])?$/.exec(lagClean);
      if (!lagMatch) {
        errors.push(`Invalid lag in "${token}"`);
        continue;
      }
      lagValue = parseInt(lagMatch[1], 10);
      lagUnit = lagMatch[2] || 'd';
    }
    const dedupeKey = `${target.id}:${type}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      parsed.push({ taskId: target.id, type, lagValue, lagUnit });
    }
  }
  return { predecessors: parsed, errors };
}

/**
 * Detect whether adding link `predecessorId -> successorId` would create a cycle.
 */
export function wouldCreateCycle(tasks, predecessorId, successorId) {
  if (predecessorId === successorId) return true;
  const predMap = new Map();
  for (const t of tasks) {
    predMap.set(t.id, (t.predecessors || []).map((p) => p.taskId));
  }
  // Check if `successorId` can already reach `predecessorId` upstream,
  // i.e. walking backwards from `predecessorId` reaches `successorId`.
  const visited = new Set();
  const stack = [predecessorId];
  while (stack.length > 0) {
    const curr = stack.pop();
    if (curr === successorId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    const preds = predMap.get(curr) || [];
    for (const pId of preds) {
      stack.push(pId);
    }
  }
  return false;
}

/**
 * Compute the earliest start date imposed on `succTask` by a single predecessor constraint.
 */
export function computePredecessorConstraintStart(predTask, link, succDuration, holidaySet) {
  const lagVal = Math.trunc(link.lagValue || 0);
  const lagUnit = ['d', 'w', 'm'].includes(link.lagUnit) ? link.lagUnit : 'd';

  if (link.type === 'FF') {
    const constrainedEnd = applyLag(predTask.end, lagVal, lagUnit, holidaySet);
    return computeStartDateFromEnd(constrainedEnd, succDuration, holidaySet);
  }

  // FS (Finish-to-Start)
  // If predecessor is a 0-duration milestone/goal, base next start on pred.end (same day) or next working day?
  // Using next working day after task finish, and same working day for 0-day milestones/goals if lag===0,
  // or next working day consistently. Standard MS Project: FS after task = next working day; after 0d milestone = pred.end.
  const predIsZero = predTask.type === 'milestone' || predTask.type === 'goal' || (predTask.duration?.value ?? 0) === 0;
  const baseStart = predIsZero
    ? snapToWorkingDay(predTask.end, holidaySet, 1)
    : addWorkingDaysOffset(predTask.end, 1, holidaySet);

  return applyLag(baseStart, lagVal, lagUnit, holidaySet);
}

/**
 * Recalculate all leaf dates from dependencies & working calendar, plus bottom-up parent rollups.
 * Mutates a cloned copy of `tasks` and returns `{ tasks, cycles, adjustments }`.
 */
export function recalculateSchedule(rawTasks, holidaySet = new Set()) {
  const tasks = rawTasks.map((t) => ({
    ...t,
    predecessors: Array.isArray(t.predecessors) ? t.predecessors.map((p) => ({ ...p })) : [],
    duration: parseDuration(t.duration, { value: 1, unit: 'd' }),
    resources: {
      Prod: Number(t.resources?.Prod || 0),
      Proc: Number(t.resources?.Proc || 0),
      Ops: Number(t.resources?.Ops || 0),
      Cln: Number(t.resources?.Cln || 0),
      Mrk: Number(t.resources?.Mrk || 0),
    },
  }));

  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const parentFlags = tasks.map((_, idx) => isParentTask(tasks, idx));
  const adjustments = [];

  // Normalize leaf tasks' initial working dates & durations
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    if (parentFlags[i]) continue;

    // Strip dangling predecessors or links targeting parent rows? Keep valid task IDs.
    t.predecessors = t.predecessors.filter((p) => p.taskId && p.taskId !== t.id && taskById.has(p.taskId));

    if (t.type === 'milestone' || t.type === 'goal') {
      t.duration = { value: 0, unit: 'd' };
    } else if (!t.duration || t.duration.value < 1) {
      t.duration = { value: 1, unit: 'd' };
    }

    const oldStart = t.start;
    const oldEnd = t.end;
    t.start = snapToWorkingDay(t.start, holidaySet, 1);
    t.end = computeEndDateFromDuration(t.start, t.duration, holidaySet);
    t.workingDays = t.duration.value === 0 ? 0 : countWorkingDays(t.start, t.end, holidaySet);
    if (t.start !== oldStart || t.end !== oldEnd) {
      adjustments.push({ id: t.id, name: t.name, fromStart: oldStart, toStart: t.start, fromEnd: oldEnd, toEnd: t.end });
    }
  }

  // Build topological order over all tasks (parents act as pass-through nodes if referenced)
  const inDegree = new Map();
  const adj = new Map();
  for (const t of tasks) {
    inDegree.set(t.id, 0);
    adj.set(t.id, []);
  }
  for (const t of tasks) {
    for (const p of t.predecessors) {
      if (adj.has(p.taskId)) {
        adj.get(p.taskId).push(t.id);
        inDegree.set(t.id, (inDegree.get(t.id) || 0) + 1);
      }
    }
  }

  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const topoOrder = [];
  while (queue.length > 0) {
    const id = queue.shift();
    topoOrder.push(id);
    for (const nextId of adj.get(id) || []) {
      const nextDeg = inDegree.get(nextId) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg === 0) queue.push(nextId);
    }
  }

  const cycles = [];
  if (topoOrder.length < tasks.length) {
    for (const [id, deg] of inDegree.entries()) {
      if (deg > 0) cycles.push(id);
    }
  }

  // Forward pass on leaf tasks in topological order
  const indexById = new Map(tasks.map((t, idx) => [t.id, idx]));
  for (const id of topoOrder) {
    const idx = indexById.get(id);
    if (parentFlags[idx]) continue;
    const t = tasks[idx];
    if (t.predecessors.length === 0) continue;

    let maxStart = null;
    for (const link of t.predecessors) {
      const predTask = taskById.get(link.taskId);
      if (!predTask) continue;
      const candidateStart = computePredecessorConstraintStart(predTask, link, t.duration, holidaySet);
      maxStart = maxIso(maxStart, candidateStart);
    }

    if (maxStart && maxStart !== t.start) {
      const prevStart = t.start;
      const prevEnd = t.end;
      t.start = maxStart;
      t.end = computeEndDateFromDuration(t.start, t.duration, holidaySet);
      t.workingDays = t.duration.value === 0 ? 0 : countWorkingDays(t.start, t.end, holidaySet);
      adjustments.push({ id: t.id, name: t.name, fromStart: prevStart, toStart: t.start, fromEnd: prevEnd, toEnd: t.end });
    }
  }

  // Bottom-up parent rollups (reverse index order guarantees deep children resolve before ancestors)
  for (let i = tasks.length - 1; i >= 0; i--) {
    if (!parentFlags[i]) continue;
    const parent = tasks[i];
    const descIndices = getDescendantIndices(tasks, i);
    const leafDescendants = descIndices.filter((dIdx) => !parentFlags[dIdx]).map((dIdx) => tasks[dIdx]);
    const sourceTasks = leafDescendants.length > 0 ? leafDescendants : descIndices.map((dIdx) => tasks[dIdx]);

    let minStart = null;
    let maxEnd = null;
    let weightedProgSum = 0;
    let totalWeight = 0;
    const resTotals = { Prod: 0, Proc: 0, Ops: 0, Cln: 0, Mrk: 0 };

    for (const child of sourceTasks) {
      minStart = minIso(minStart, child.start);
      maxEnd = maxIso(maxEnd, child.end);
      const weight = Math.max(1, child.workingDays || 0);
      weightedProgSum += (Number(child.progress) || 0) * weight;
      totalWeight += weight;
      for (const disc of DISCIPLINES) {
        resTotals[disc] += Number(child.resources?.[disc] || 0);
      }
    }

    if (minStart && maxEnd) {
      parent.start = minStart;
      parent.end = maxEnd;
      const wd = countWorkingDays(minStart, maxEnd, holidaySet);
      parent.workingDays = wd;
      parent.duration = { value: wd, unit: 'd' };
      parent.progress = totalWeight > 0 ? Math.round(weightedProgSum / totalWeight) : 0;
    }
    for (const disc of DISCIPLINES) {
      parent.resources[disc] = Math.round(resTotals[disc] * 100) / 100;
    }
  }

  return { tasks, cycles, adjustments };
}

/**
 * Trace the critical driving path backward to `targetTaskId` (or latest-finishing task).
 * Returns { targetId, taskIds: Set<string>, edgeKeys: Set<string> }.
 */
export function computeCriticalDrivingPath(tasks, targetTaskId, holidaySet = new Set()) {
  const parentFlags = tasks.map((_, idx) => isParentTask(tasks, idx));
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  let target = targetTaskId ? taskById.get(targetTaskId) : null;
  // If user selected a parent task, pick its latest-ending leaf descendant
  if (target) {
    const idx = tasks.findIndex((t) => t.id === target.id);
    if (idx !== -1 && parentFlags[idx]) {
      const leaves = getDescendantIndices(tasks, idx)
        .filter((dIdx) => !parentFlags[dIdx])
        .map((dIdx) => tasks[dIdx]);
      target = leaves.reduce((best, cur) => (!best || cur.end > best.end ? cur : best), null);
    }
  }
  if (!target) {
    const leaves = tasks.filter((_, idx) => !parentFlags[idx]);
    target = leaves.reduce((best, cur) => (!best || cur.end > best.end ? cur : best), null);
  }
  if (!target) {
    return { targetId: null, taskIds: new Set(), edgeKeys: new Set() };
  }

  const taskIds = new Set([target.id]);
  const edgeKeys = new Set();
  const queue = [target];
  const visited = new Set();

  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current.id)) continue;
    visited.add(current.id);

    const preds = current.predecessors || [];
    if (preds.length === 0) continue;

    // Find the maximum constraint start imposed by predecessors; driving predecessors match it (and current.start)
    let latestConstraint = null;
    const candidates = [];
    for (const link of preds) {
      const predTask = taskById.get(link.taskId);
      if (!predTask) continue;
      const cStart = computePredecessorConstraintStart(predTask, link, current.duration, holidaySet);
      candidates.push({ predTask, link, cStart });
      latestConstraint = maxIso(latestConstraint, cStart);
    }

    for (const item of candidates) {
      // A predecessor drives `current` if its constraint equals the tightest constraint and matches current.start
      if (item.cStart === latestConstraint && item.cStart >= current.start) {
        taskIds.add(item.predTask.id);
        edgeKeys.add(`${item.predTask.id}->${current.id}:${item.link.type || 'FS'}`);
        queue.push(item.predTask);
      }
    }
  }

  return { targetId: target.id, taskIds, edgeKeys };
}

/**
 * Indent selected tasks (+1 level if valid relative to preceding task).
 */
export function indentSelectedTasks(tasks, selectedIds) {
  const next = tasks.map((t) => ({ ...t }));
  for (let i = 1; i < next.length; i++) {
    if (selectedIds.has(next[i].id)) {
      const maxAllowed = next[i - 1].level + 1;
      if (next[i].level < maxAllowed) {
        next[i].level += 1;
      }
    }
  }
  return next;
}

/**
 * Outdent selected tasks (-1 level down to 0).
 */
export function outdentSelectedTasks(tasks, selectedIds) {
  const next = tasks.map((t) => ({ ...t }));
  for (let i = 0; i < next.length; i++) {
    if (selectedIds.has(next[i].id) && next[i].level > 0) {
      next[i].level -= 1;
    }
  }
  return next;
}

/**
 * Move a single selected task (and its entire subtree if parent) up or down by one sibling block.
 */
export function moveTaskBlock(tasks, taskId, direction) {
  const idx = tasks.findIndex((t) => t.id === taskId);
  if (idx === -1) return tasks;

  const blockEnd = idx + getDescendantIndices(tasks, idx).length;
  const blockLen = blockEnd - idx + 1;
  const block = tasks.slice(idx, blockEnd + 1);
  const rest = [...tasks.slice(0, idx), ...tasks.slice(blockEnd + 1)];

  if (direction < 0) {
    if (idx === 0) return tasks;
    // Find start of previous item/sibling at same or lower level, or simply move above idx - 1
    let targetIdx = idx - 1;
    // If previous row is inside a sibling subtree at deeper level than `block[0].level`, jump to that sibling's root
    while (targetIdx > 0 && tasks[targetIdx].level > block[0].level) {
      targetIdx--;
    }
    const next = [...tasks.slice(0, targetIdx), ...block, ...tasks.slice(targetIdx, idx), ...tasks.slice(blockEnd + 1)];
    return next;
  } else {
    if (blockEnd >= tasks.length - 1) return tasks;
    // Find end of the next sibling block
    const nextStart = blockEnd + 1;
    const nextDesc = getDescendantIndices(tasks, nextStart);
    const nextBlockLen = 1 + nextDesc.length;
    const insertPos = idx + nextBlockLen;
    return [...rest.slice(0, insertPos), ...block, ...rest.slice(insertPos)];
  }
}

/**
 * Reorder a task (and its subtree if parent) before or after `targetTaskId`,
 * adjusting indentation levels safely to keep a valid WBS hierarchy.
 */
export function reorderTaskBlock(tasks, sourceTaskId, targetTaskId, position = 'before') {
  if (!sourceTaskId || !targetTaskId || sourceTaskId === targetTaskId) return tasks;
  const srcIdx = tasks.findIndex((t) => t.id === sourceTaskId);
  const tgtIdx = tasks.findIndex((t) => t.id === targetTaskId);
  if (srcIdx === -1 || tgtIdx === -1) return tasks;

  const srcEnd = srcIdx + getDescendantIndices(tasks, srcIdx).length;
  if (tgtIdx >= srcIdx && tgtIdx <= srcEnd) {
    return tasks; // Cannot drop a parent into its own subtree
  }

  const block = tasks.slice(srcIdx, srcEnd + 1).map((t) => ({ ...t }));
  const remaining = [...tasks.slice(0, srcIdx), ...tasks.slice(srcEnd + 1)];
  const remTgtIdx = remaining.findIndex((t) => t.id === targetTaskId);
  if (remTgtIdx === -1) return tasks;

  const tgtTask = remaining[remTgtIdx];
  const tgtIsParent = isParentTask(remaining, remTgtIdx);

  let insertIdx;
  let newRootLevel;

  if (position === 'before') {
    insertIdx = remTgtIdx;
    if (insertIdx === 0) {
      newRootLevel = 0;
    } else {
      const prev = remaining[insertIdx - 1];
      const maxValid = prev.type === 'task' ? prev.level + 1 : prev.level;
      if (block[0].level < tgtTask.level) {
        newRootLevel = Math.min(tgtTask.level, maxValid);
      } else {
        newRootLevel = Math.min(block[0].level, maxValid);
      }
    }
  } else if (tgtIsParent && !tgtTask.collapsed) {
    insertIdx = remTgtIdx + 1;
    newRootLevel = tgtTask.level + 1;
  } else {
    const tgtDesc = tgtIsParent ? getDescendantIndices(remaining, remTgtIdx) : [];
    insertIdx = remTgtIdx + 1 + tgtDesc.length;
    const prev = remaining[insertIdx - 1];
    const next = remaining[insertIdx];
    const maxValid = prev.type === 'task' ? prev.level + 1 : prev.level;
    const minValid = next ? Math.min(prev.level, next.level) : 0;
    const desired = tgtIsParent ? Math.min(block[0].level, tgtTask.level) : block[0].level;
    newRootLevel = Math.max(minValid, Math.min(desired, maxValid));
  }

  const levelDelta = newRootLevel - block[0].level;
  for (const t of block) {
    t.level = Math.max(0, t.level + levelDelta);
  }

  return [...remaining.slice(0, insertIdx), ...block, ...remaining.slice(insertIdx)];
}

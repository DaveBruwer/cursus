import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCriticalDrivingPath,
  moveTaskBlock,
  parsePredecessorsInput,
  recalculateSchedule,
  wouldCreateCycle,
} from '../js/scheduler.js';

test('FS and FF dependencies with lag reschedule successors and roll up parents', () => {
  const tasks = [
    { id: 'p', name: 'Phase', level: 0, type: 'task', predecessors: [], start: '2026-03-02', duration: { value: 1, unit: 'd' }, progress: 0, resources: {} },
    { id: 'a', name: 'Task A', level: 1, type: 'task', predecessors: [], start: '2026-03-02', duration: { value: 5, unit: 'd' }, progress: 100, resources: { Prod: 1, Proc: 0, Ops: 0, Cln: 0, Mrk: 0 } },
    { id: 'b', name: 'Task B', level: 1, type: 'task', predecessors: [{ taskId: 'a', type: 'FS', lagValue: 2, lagUnit: 'd' }], start: '2026-03-02', duration: { value: 5, unit: 'd' }, progress: 0, resources: { Prod: 2, Proc: 1, Ops: 0, Cln: 0, Mrk: 0 } },
    { id: 'c', name: 'Task C', level: 1, type: 'task', predecessors: [{ taskId: 'b', type: 'FF', lagValue: 0, lagUnit: 'd' }], start: '2026-03-02', duration: { value: 3, unit: 'd' }, progress: 50, resources: { Prod: 0, Proc: 0, Ops: 1, Cln: 0, Mrk: 0 } },
  ];

  const { tasks: out, cycles } = recalculateSchedule(tasks, new Set());
  assert.equal(cycles.length, 0);

  // Task A: Mon Mar 2 .. Fri Mar 6
  assert.equal(out[1].start, '2026-03-02');
  assert.equal(out[1].end, '2026-03-06');

  // Task B: FS+2d after Mar 6 -> Mon Mar 9 + 2wd = Wed Mar 11 .. Tue Mar 17
  assert.equal(out[2].start, '2026-03-11');
  assert.equal(out[2].end, '2026-03-17');

  // Task C: FF+0d with B (ends Mar 17), 3d -> Fri Mar 13 .. Tue Mar 17
  assert.equal(out[3].end, '2026-03-17');
  assert.equal(out[3].start, '2026-03-13');

  // Parent Phase rolls up start, end, resources, weighted progress
  assert.equal(out[0].start, '2026-03-02');
  assert.equal(out[0].end, '2026-03-17');
  assert.equal(out[0].resources.Prod, 3);
  assert.equal(out[0].resources.Proc, 1);
  assert.equal(out[0].resources.Ops, 1);
  // Weighted progress: (100*5 + 0*5 + 50*3) / 13 = 650/13 = 50%
  assert.equal(out[0].progress, 50);
});

test('cycle detection prevents circular dependencies', () => {
  const tasks = [
    { id: 'a', name: 'A', level: 0, predecessors: [] },
    { id: 'b', name: 'B', level: 0, predecessors: [{ taskId: 'a', type: 'FS', lagValue: 0, lagUnit: 'd' }] },
    { id: 'c', name: 'C', level: 0, predecessors: [{ taskId: 'b', type: 'FS', lagValue: 0, lagUnit: 'd' }] },
  ];
  assert.equal(wouldCreateCycle(tasks, 'c', 'a'), true);
  assert.equal(wouldCreateCycle(tasks, 'a', 'c'), false);
});

test('critical driving path traces only driving predecessors to selected task', () => {
  const raw = [
    { id: 'a', name: 'Short early', level: 0, type: 'task', predecessors: [], start: '2026-03-02', duration: { value: 2, unit: 'd' }, progress: 0, resources: {} },
    { id: 'b', name: 'Long driver', level: 0, type: 'task', predecessors: [], start: '2026-03-02', duration: { value: 5, unit: 'd' }, progress: 0, resources: {} },
    {
      id: 'c',
      name: 'Target',
      level: 0,
      type: 'task',
      predecessors: [
        { taskId: 'a', type: 'FS', lagValue: 0, lagUnit: 'd' },
        { taskId: 'b', type: 'FS', lagValue: 0, lagUnit: 'd' },
      ],
      start: '2026-03-02',
      duration: { value: 3, unit: 'd' },
      progress: 0,
      resources: {},
    },
  ];
  const { tasks } = recalculateSchedule(raw, new Set());
  const crit = computeCriticalDrivingPath(tasks, 'c', new Set());
  assert.equal(crit.taskIds.has('c'), true);
  assert.equal(crit.taskIds.has('b'), true);
  assert.equal(crit.taskIds.has('a'), false);
});

test('parsePredecessorsInput and moveTaskBlock work cleanly', () => {
  const tasks = [
    { id: 't1', name: 'P1', level: 0 },
    { id: 't2', name: 'C1', level: 1 },
    { id: 't3', name: 'P2', level: 0 },
  ];
  const parsed = parsePredecessorsInput('1, 2FF-1w', tasks, 't3');
  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.predecessors, [
    { taskId: 't1', type: 'FS', lagValue: 0, lagUnit: 'd' },
    { taskId: 't2', type: 'FF', lagValue: -1, lagUnit: 'w' },
  ]);

  const moved = moveTaskBlock(tasks, 't1', 1);
  assert.deepEqual(
    moved.map((t) => t.id),
    ['t3', 't1', 't2']
  );
});

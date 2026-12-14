import assert from 'node:assert/strict';
import test from 'node:test';

// Minimal DOM harness so we can exercise real TaskTableView + ProjectStore in Node without dependencies
function createDomHarness() {
  class MockElement {
    constructor(tagName) {
      this.tagName = tagName.toUpperCase();
      this.children = [];
      this.parentElement = null;
      this.dataset = {};
      this.style = {};
      this.attributes = {};
      this.listeners = new Map();
      this.value = '';
      this.id = '';
      this._classList = new Set();
      this.classList = {
        add: (...cls) => cls.forEach((c) => this._classList.add(c)),
        remove: (...cls) => cls.forEach((c) => this._classList.delete(c)),
        toggle: (c, force) => {
          if (force === undefined) {
            if (this._classList.has(c)) this._classList.delete(c);
            else this._classList.add(c);
          } else if (force) this._classList.add(c);
          else this._classList.delete(c);
        },
        contains: (c) => this._classList.has(c),
      };
      this.innerHTML = '';
      this.textContent = '';
    }
    set className(val) {
      this._classList = new Set(String(val).split(/\s+/).filter(Boolean));
    }
    get className() {
      return [...this._classList].join(' ');
    }
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }
    set innerHTML(val) {
      this._innerHTML = val;
      if (val === '') this.children = [];
    }
    get innerHTML() {
      return this._innerHTML || '';
    }
    setAttribute(k, v) {
      this.attributes[k] = String(v);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatchEvent(ev) {
      ev.target = ev.target || this;
      ev.currentTarget = this;
      for (const fn of this.listeners.get(ev.type) || []) {
        fn(ev);
      }
      if (!ev._stopped && this.parentElement) {
        this.parentElement.dispatchEvent(ev);
      } else if (!ev._stopped && this.tagName !== 'DOCUMENT') {
        doc.dispatchEvent(ev);
      }
    }
    focus() {
      doc.activeElement = this;
    }
    select() {}
    scrollIntoView() {}
    closest(selector) {
      const classes = selector.split(',').map((s) => s.trim().replace(/^\./, '').replace(/^#/, ''));
      let cur = this;
      while (cur) {
        for (const token of classes) {
          if (cur._classList?.has(token) || cur.id === token) return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const visit = (node) => {
        for (const ch of node.children || []) {
          if (matchesSimple(ch, sel)) out.push(ch);
          visit(ch);
        }
      };
      visit(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  function matchesSimple(el, sel) {
    if (sel === 'tr') return el.tagName === 'TR';
    if (sel === 'td') return el.tagName === 'TD';
    if (sel === 'th') return el.tagName === 'TH';
    if (sel.startsWith('.')) return el._classList.has(sel.slice(1));
    const tdMatch = /^td\[data-task-id="([^"]+)"\]\[data-col-id="([^"]+)"\]$/.exec(sel);
    if (tdMatch) {
      return el.tagName === 'TD' && el.dataset.taskId === tdMatch[1] && el.dataset.colId === tdMatch[2];
    }
    return false;
  }

  const byId = new Map([
    ['task-table-head', new MockElement('thead')],
    ['task-table-body', new MockElement('tbody')],
    ['color-palette-popover', new MockElement('div')],
    ['task-context-menu', new MockElement('div')],
    ['view-plan', new MockElement('section')],
  ]);
  byId.get('color-palette-popover').classList.add('hidden');
  byId.get('task-context-menu').classList.add('hidden');

  const bodyEl = new MockElement('body');
  const docListeners = new Map();
  const doc = {
    activeElement: bodyEl,
    body: bodyEl,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new MockElement(tag),
    querySelector: () => null,
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchEvent: (ev) => {
      for (const fn of docListeners.get(ev.type) || []) {
        fn(ev);
      }
    },
  };

  globalThis.HTMLElement = MockElement;
  globalThis.document = doc;
  globalThis.window = { addEventListener: () => {}, removeEventListener: () => {} };
  globalThis.requestAnimationFrame = (cb) => cb();

  return { doc, byId, bodyEl };
}

function makeKeyEvent(key, { shiftKey = false, ctrlKey = false, metaKey = false, altKey = false, target = null } = {}) {
  const ev = {
    type: 'keydown',
    key,
    shiftKey,
    ctrlKey,
    metaKey,
    altKey,
    target,
    defaultPrevented: false,
    _stopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this._stopped = true;
    },
  };
  return ev;
}

test('Excel-style Tab, Enter, Shift+Enter, and Ctrl+Shift+Enter navigation in TaskTableView', async () => {
  const { doc, byId, bodyEl } = createDomHarness();
  const { ProjectStore } = await import('../js/store.js');
  const { TaskTableView } = await import('../js/table-view.js');

  const stubStorage = { scheduleAutoSave: () => {} };
  const store = new ProjectStore(stubStorage);
  const tableView = new TaskTableView(store);
  store.subscribe(() => tableView.renderBody());

  // Initialize selection & render
  store.setActiveCell(store.state.tasks[0].id, 'name');
  tableView.render();

  const firstId = store.state.tasks[0].id;
  const secondId = store.state.tasks[1].id;

  // 1. Editing 'name' and pressing Tab moves exactly ONE cell right to 'assigned' (not 2)
  tableView.beginEditCell(firstId, 'name');
  const nameInput = byId.get('task-table-body').querySelector('.cell-inline-input');
  assert.ok(nameInput, 'Inline input should be rendered');
  nameInput.value = 'Core Architecture Updated';
  nameInput.dispatchEvent(makeKeyEvent('Tab'));
  assert.equal(store.activeCell.taskId, firstId);
  assert.equal(store.activeCell.colId, 'assigned');

  // 2. Pressing Tab repeatedly in navigation mode moves 1 column at a time
  doc.activeElement = bodyEl;
  doc.dispatchEvent(makeKeyEvent('Tab', { target: bodyEl }));
  assert.equal(store.activeCell.colId, 'color');
  doc.dispatchEvent(makeKeyEvent('Tab', { target: bodyEl }));
  assert.equal(store.activeCell.colId, 'type');

  // 3. Pressing Enter moves to next row and resets column back to 'name'
  doc.dispatchEvent(makeKeyEvent('Enter', { target: bodyEl }));
  assert.equal(store.activeCell.taskId, secondId);
  assert.equal(store.activeCell.colId, 'name');

  // 4. Editing a cell far right ('dur') on row 3 and pressing Enter moves to row 4 'name'
  const thirdId = store.state.tasks[2].id;
  const fourthId = store.state.tasks[3].id;
  tableView.beginEditCell(thirdId, 'dur');
  const durInput = byId.get('task-table-body').querySelector('.cell-inline-input');
  durInput.value = '9';
  durInput.dispatchEvent(makeKeyEvent('Enter'));
  assert.equal(store.activeCell.taskId, fourthId);
  assert.equal(store.activeCell.colId, 'name');

  // 5. Shift+Enter adds a new sibling task below and focuses its 'name' editor
  const countBeforeShiftEnter = store.state.tasks.length;
  doc.activeElement = bodyEl;
  doc.dispatchEvent(makeKeyEvent('Enter', { shiftKey: true, target: bodyEl }));
  assert.equal(store.state.tasks.length, countBeforeShiftEnter + 1);
  const newTaskIdx = store.state.tasks.findIndex((t) => t.id === fourthId) + 1;
  const createdTask = store.state.tasks[newTaskIdx];
  assert.equal(createdTask.level, store.state.tasks[newTaskIdx - 1].level);
  assert.equal(store.activeCell.taskId, createdTask.id);
  assert.equal(store.activeCell.colId, 'name');
  assert.equal(tableView.editingCell?.taskId, createdTask.id);

  // 6. Ctrl+Shift+Enter while editing commits and adds a sub-task below at level + 1
  const subEditInput = byId.get('task-table-body').querySelector('.cell-inline-input');
  subEditInput.value = 'Parent Sibling';
  subEditInput.dispatchEvent(makeKeyEvent('Enter', { ctrlKey: true, shiftKey: true }));
  assert.equal(store.state.tasks.length, countBeforeShiftEnter + 2);
  const subTask = store.state.tasks[newTaskIdx + 1];
  assert.equal(subTask.level, createdTask.level + 1);
  assert.equal(store.activeCell.taskId, subTask.id);
  assert.equal(store.activeCell.colId, 'name');
});

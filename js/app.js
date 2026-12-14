import { FileStorageManager } from './file-storage.js';
import { GanttTimelineView } from './gantt-view.js';
import { HolidaysView } from './holidays-view.js';
import { bindDialogCloseButtons, openAddMultipleModal, openAuditModal, showToast } from './modals.js';
import { ResourcePlanView } from './resource-view.js';
import { ProjectStore, createEmptyProject, createSampleProject } from './store.js';
import { TaskTableView } from './table-view.js';

class CursusApp {
  constructor() {
    this.storage = new FileStorageManager((status) => this.updateSaveIndicator(status));
    this.store = new ProjectStore(this.storage);
    this.tableView = new TaskTableView(this.store);
    this.ganttView = new GanttTimelineView(this.store, {
      onContextMenu: (x, y, taskId) => this.tableView.openContextMenu(x, y, taskId),
    });
    this.resourceView = new ResourcePlanView(this.store);
    this.holidaysView = new HolidaysView(this.store);
    this.activeView = 'plan';

    this.titleInput = document.getElementById('project-title-input');
    this.saveDot = document.getElementById('save-status-dot');
    this.activeFileEl = document.getElementById('active-file-name');
    this.saveTextEl = document.getElementById('save-status-text');
    this.tablePane = document.getElementById('table-pane');
    this.tableScroll = document.getElementById('table-scroll');
    this.ganttScroll = document.getElementById('gantt-scroll');
    this.planToolbarWrap = document.getElementById('plan-toolbar-wrap');
  }

  async init() {
    bindDialogCloseButtons();
    this.bindHeaderAndTabs();
    this.bindToolbar();
    this.bindSplitter();
    this.bindScrollSync();
    this.bindGlobalShortcuts();

    const { draft, fileName, hasHandle } = await this.storage.loadInitialDraft();
    if (draft && Array.isArray(draft.tasks) && draft.tasks.length > 0) {
      this.store.loadProject(draft, true);
      this.updateSaveIndicator({
        state: hasHandle ? 'unsaved' : 'saved',
        message: hasHandle ? 'Restored draft (click file badge to reconnect)' : 'Restored local draft',
        fileName,
      });
    } else {
      this.store.loadProject(createSampleProject(), true);
      this.updateSaveIndicator({ state: 'unsaved', message: 'Sample project (Save As to bind JSON file)', fileName: 'tasks.json' });
    }

    this.store.subscribe((_, reason) => this.onStoreChange(reason));
    this.applySplitWidth();
    this.renderAll();

    // Center timeline gently around project start/today on initial boot
    requestAnimationFrame(() => this.ganttView.jumpToToday());
    this.registerServiceWorker();
  }

  registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              showToast('Cursus updated — refresh to use the latest version.');
            }
          });
        });
      })
      .catch(() => {
        // Ignore service worker registration errors in unsupported/restricted contexts
      });
  }

  onStoreChange(reason) {
    if (reason === 'hover' || reason === 'selection' || reason === 'active-cell') {
      this.tableView.updateSelectionAndHoverStyles();
      this.ganttView.updateSelectionAndHoverStyles();
      return;
    }
    this.renderAll();
  }

  renderAll() {
    this.titleInput.value = this.store.state.projectTitle || 'Untitled Project';
    this.updateToolbarStates();

    if (this.activeView === 'plan') {
      this.tableView.render();
      this.ganttView.render();
    } else if (this.activeView === 'resources') {
      this.resourceView.render();
    } else if (this.activeView === 'holidays') {
      this.holidaysView.render();
    }
  }

  updateSaveIndicator({ state, message, fileName }) {
    this.saveDot.className = `status-dot status-${state}`;
    this.activeFileEl.textContent = fileName || 'tasks.json';
    this.saveTextEl.textContent = message || '';
  }

  bindHeaderAndTabs() {
    this.titleInput.addEventListener('change', () => {
      const next = this.titleInput.value.trim() || 'Untitled Project';
      this.store.commitMutation(
        (draft) => {
          draft.projectTitle = next;
        },
        { recalculate: false }
      );
    });

    document.getElementById('file-status-pill').addEventListener('click', async () => {
      if (this.storage.fileHandle) {
        const ok = await this.storage.reconnectFileHandle(this.store.exportCleanJson());
        if (ok) showToast(`Saved to ${this.storage.fileName}`);
      } else {
        await this.handleSaveAs();
      }
    });

    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const target = tab.dataset.view;
        this.switchView(target);
      });
    });
  }

  switchView(viewName) {
    this.activeView = viewName;
    document.querySelectorAll('.nav-tab').forEach((t) => {
      const active = t.dataset.view === viewName;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    document.getElementById('view-plan').classList.toggle('hidden', viewName !== 'plan');
    document.getElementById('view-resources').classList.toggle('hidden', viewName !== 'resources');
    document.getElementById('view-holidays').classList.toggle('hidden', viewName !== 'holidays');
    this.planToolbarWrap.classList.toggle('hidden', viewName !== 'plan');
    this.renderAll();
  }

  bindToolbar() {
    const fileBtn = document.getElementById('btn-file-menu');
    const fileMenu = document.getElementById('file-dropdown');

    fileBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = fileMenu.classList.toggle('hidden');
      fileBtn.setAttribute('aria-expanded', String(!open));
    });

    document.addEventListener('click', (e) => {
      if (!fileMenu.contains(e.target) && e.target !== fileBtn) {
        fileMenu.classList.add('hidden');
        fileBtn.setAttribute('aria-expanded', 'false');
      }
    });

    fileMenu.querySelectorAll('[data-action]').forEach((item) => {
      item.addEventListener('click', async () => {
        fileMenu.classList.add('hidden');
        const action = item.dataset.action;
        if (action === 'new-project') {
          this.storage.clearFileHandle('new-project.json');
          this.store.loadProject(createEmptyProject(), true);
          this.storage.scheduleAutoSave(this.store.exportCleanJson());
          showToast('Created new project.');
        } else if (action === 'open-project') {
          try {
            const data = await this.storage.openProjectFile();
            if (data) {
              this.store.loadProject(data, true);
              showToast(`Opened ${this.storage.fileName}`);
            }
          } catch (err) {
            if (err?.name !== 'AbortError') showToast(`Open failed: ${err.message}`, 'error');
          }
        } else if (action === 'save-as') {
          await this.handleSaveAs();
        } else if (action === 'export-json') {
          this.storage.downloadJsonCopy(this.store.exportCleanJson(), this.storage.fileName);
          showToast('Downloaded JSON copy.');
        } else if (action === 'load-sample') {
          this.storage.clearFileHandle('sample-project.json');
          this.store.loadProject(createSampleProject(), true);
          showToast('Loaded sample project.');
        }
      });
    });

    document.getElementById('btn-add-task').onclick = () => this.store.addTask();
    document.getElementById('btn-add-multiple').onclick = () => openAddMultipleModal(this.store);
    document.getElementById('btn-delete-tasks').onclick = () => this.store.deleteSelectedTasks();
    document.getElementById('btn-move-up').onclick = () => this.store.moveSelected(-1);
    document.getElementById('btn-move-down').onclick = () => this.store.moveSelected(1);
    document.getElementById('btn-indent').onclick = () => this.store.indentSelected();
    document.getElementById('btn-outdent').onclick = () => this.store.outdentSelected();
    document.getElementById('btn-expand-all').onclick = () => this.store.setAllCollapsed(false);
    document.getElementById('btn-collapse-all').onclick = () => this.store.setAllCollapsed(true);

    document.getElementById('btn-toggle-deps').onclick = () => {
      this.store.commitMutation(
        (draft) => {
          draft.settings.showDependencyLines = !draft.settings.showDependencyLines;
        },
        { recordHistory: false, recalculate: false }
      );
    };

    document.getElementById('btn-toggle-critical').onclick = () => {
      this.store.commitMutation(
        (draft) => {
          draft.settings.showCriticalPath = !draft.settings.showCriticalPath;
        },
        { recordHistory: false, recalculate: false }
      );
    };

    document.getElementById('btn-audit-dates').onclick = () => {
      const res = this.store.auditDates();
      if (res.cycles?.length) {
        showToast('Circular dependency detected during Audit Dates.', 'error');
        return;
      }
      openAuditModal(res);
    };

    document.getElementById('btn-undo').onclick = () => this.store.undo();
    document.getElementById('btn-redo').onclick = () => this.store.redo();

    document.getElementById('btn-jump-today').onclick = () => this.ganttView.jumpToToday();
    document.getElementById('btn-fit-project').onclick = () => this.ganttView.fitProject();
    document.getElementById('btn-zoom-out').onclick = () => this.ganttView.zoomOut();
    document.getElementById('btn-zoom-in').onclick = () => this.ganttView.zoomIn();
  }

  async handleSaveAs() {
    try {
      await this.storage.saveProjectAs(this.store.exportCleanJson());
      showToast(`Saved to ${this.storage.fileName}`);
    } catch (err) {
      if (err?.name !== 'AbortError') showToast(`Save failed: ${err.message}`, 'error');
    }
  }

  updateToolbarStates() {
    document.getElementById('btn-undo').disabled = !this.store.canUndo();
    document.getElementById('btn-redo').disabled = !this.store.canRedo();

    const depsBtn = document.getElementById('btn-toggle-deps');
    const showDeps = this.store.state.settings.showDependencyLines !== false;
    depsBtn.classList.toggle('active', showDeps);
    depsBtn.setAttribute('aria-pressed', String(showDeps));

    const critBtn = document.getElementById('btn-toggle-critical');
    const showCrit = Boolean(this.store.state.settings.showCriticalPath);
    critBtn.classList.toggle('active', showCrit);
    critBtn.setAttribute('aria-pressed', String(showCrit));
  }

  applySplitWidth() {
    const w = this.store.state.settings.splitWidthPx || 770;
    this.tablePane.style.width = `${w}px`;
  }

  bindSplitter() {
    const resizer = document.getElementById('split-resizer');
    resizer.addEventListener('mousedown', (e) => {
      e.preventDefault();
      resizer.classList.add('dragging');
      const startX = e.clientX;
      const startW = this.tablePane.getBoundingClientRect().width;

      const onMove = (ev) => {
        const nextW = Math.max(280, Math.min(window.innerWidth - 260, startW + (ev.clientX - startX)));
        this.tablePane.style.width = `${nextW}px`;
      };

      const onUp = () => {
        resizer.classList.remove('dragging');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        const finalW = Math.round(this.tablePane.getBoundingClientRect().width);
        this.store.commitMutation(
          (draft) => {
            draft.settings.splitWidthPx = finalW;
          },
          { recordHistory: false, recalculate: false }
        );
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  bindScrollSync() {
    let syncingFrom = null;
    this.tableScroll.addEventListener('scroll', () => {
      if (syncingFrom === 'gantt') return;
      syncingFrom = 'table';
      this.ganttScroll.scrollTop = this.tableScroll.scrollTop;
      requestAnimationFrame(() => {
        syncingFrom = null;
      });
    });

    this.ganttScroll.addEventListener('scroll', () => {
      if (syncingFrom === 'table') return;
      syncingFrom = 'gantt';
      this.tableScroll.scrollTop = this.ganttScroll.scrollTop;
      requestAnimationFrame(() => {
        syncingFrom = null;
      });
    });
  }

  bindGlobalShortcuts() {
    document.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (this.storage.fileHandle) {
          this.storage.writeNow(this.store.exportCleanJson());
        } else {
          this.handleSaveAs();
        }
        return;
      }

      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.store.undo();
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        this.store.redo();
      }
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new CursusApp();
  app.init();
});

const DB_NAME = 'cursus-local-db';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const DRAFT_KEY = 'active-project-draft';
const HANDLE_KEY = 'active-file-handle';

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_KV, 'readonly');
    const req = tx.objectStore(STORE_KV).get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => resolve(null);
  });
}

async function idbSet(key, value) {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    tx.objectStore(STORE_KV).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export class FileStorageManager {
  constructor(onStatusChange) {
    this.onStatusChange = onStatusChange;
    this.fileHandle = null;
    this.fileName = 'tasks.json';
    this.autoSaveTimer = null;
    this.hasFileSystemApi = typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
  }

  emitStatus(state, message, fileName = this.fileName) {
    this.onStatusChange?.({ state, message, fileName });
  }

  async loadInitialDraft() {
    try {
      const savedHandle = await idbGet(HANDLE_KEY);
      if (savedHandle) {
        this.fileHandle = savedHandle;
        this.fileName = savedHandle.name || 'tasks.json';
      }
      const draft = await idbGet(DRAFT_KEY);
      return { draft, fileName: this.fileName, hasHandle: Boolean(this.fileHandle) };
    } catch {
      return { draft: null, fileName: 'tasks.json', hasHandle: false };
    }
  }

  async openProjectFile() {
    if (this.hasFileSystemApi) {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: 'Cursus Project JSON',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      if (!handle) return null;
      const file = await handle.getFile();
      const text = await file.text();
      const data = JSON.parse(text);
      this.fileHandle = handle;
      this.fileName = handle.name || file.name;
      await idbSet(HANDLE_KEY, handle);
      await idbSet(DRAFT_KEY, data);
      this.emitStatus('saved', `Opened ${this.fileName}`, this.fileName);
      return data;
    }

    // Fallback: <input type="file">
    return new Promise((resolve, reject) => {
      const input = document.getElementById('fallback-file-input');
      input.value = '';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        try {
          const text = await file.text();
          const data = JSON.parse(text);
          this.fileHandle = null;
          this.fileName = file.name;
          await idbSet(DRAFT_KEY, data);
          this.emitStatus('saved', `Loaded ${this.fileName} (browser draft)`, this.fileName);
          resolve(data);
        } catch (err) {
          reject(err);
        }
      };
      input.click();
    });
  }

  async saveProjectAs(projectData) {
    const suggestedName = this.sanitizeFileName(projectData.projectTitle || 'tasks') + '.json';
    if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
      const handle = await window.showSaveFilePicker({
        suggestedName,
        types: [
          {
            description: 'Cursus Project JSON',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      this.fileHandle = handle;
      this.fileName = handle.name || suggestedName;
      await idbSet(HANDLE_KEY, handle);
      await this.writeNow(projectData);
      return true;
    }

    this.downloadJsonCopy(projectData, suggestedName);
    this.fileName = suggestedName;
    this.emitStatus('saved', `Downloaded ${suggestedName}`, this.fileName);
    return true;
  }

  downloadJsonCopy(projectData, filename = this.fileName) {
    const blob = new Blob([JSON.stringify(projectData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.json') ? filename : `${filename}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  clearFileHandle(newName = 'untitled-project.json') {
    this.fileHandle = null;
    this.fileName = newName;
    idbSet(HANDLE_KEY, null);
    this.emitStatus('unsaved', 'Draft saved locally (use Save As to bind file)', this.fileName);
  }

  scheduleAutoSave(projectData) {
    idbSet(DRAFT_KEY, projectData);
    if (this.autoSaveTimer) clearTimeout(this.autoSaveTimer);

    if (!this.fileHandle) {
      const timeStr = this.formatTimeNow();
      this.emitStatus('unsaved', `Draft saved locally (${timeStr})`, this.fileName);
      return;
    }

    this.emitStatus('saving', 'Saving…', this.fileName);
    this.autoSaveTimer = setTimeout(() => {
      this.writeNow(projectData, { allowPrompt: false });
    }, 320);
  }

  async reconnectFileHandle(projectData) {
    if (!this.fileHandle) return false;
    return this.writeNow(projectData, { allowPrompt: true });
  }

  async writeNow(projectData, { allowPrompt = false } = {}) {
    await idbSet(DRAFT_KEY, projectData);
    if (!this.fileHandle) {
      return false;
    }
    try {
      const perm = await this.fileHandle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        if (!allowPrompt) {
          this.emitStatus('unsaved', 'Draft saved — click file badge to resume file auto-save', this.fileName);
          return false;
        }
        const req = await this.fileHandle.requestPermission({ mode: 'readwrite' });
        if (req !== 'granted') {
          this.emitStatus('unsaved', 'Click file badge to grant write access', this.fileName);
          return false;
        }
      }
      const writable = await this.fileHandle.createWritable();
      await writable.write(JSON.stringify(projectData, null, 2));
      await writable.close();
      this.emitStatus('saved', `All changes saved (${this.formatTimeNow()})`, this.fileName);
      return true;
    } catch (err) {
      console.error('Auto-save failed:', err);
      this.emitStatus('error', 'Auto-save failed (click to Save As)', this.fileName);
      return false;
    }
  }

  formatTimeNow() {
    return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }).toLowerCase();
  }

  sanitizeFileName(name) {
    return String(name).trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
  }
}

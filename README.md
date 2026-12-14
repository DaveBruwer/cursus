# Cursus — Offline Gantt & Resource Planner

Cursus is a zero-dependency, client-side project planning and Gantt application built with vanilla HTML, CSS, and JavaScript. **No project data ever leaves your computer**—all schedules live in local `.json` files on your disk.

---

## Recommended Work Setup (GitHub Pages + Local JSON File)

Host **only the static application code** on GitHub Pages so you can open Cursus in Chrome at work with **zero installs** and pick up updates the next day simply by refreshing, while keeping all work `.json` files 100% local on your work PC.

### One-Time Setup (From Home)

1. Initialize Git in this folder and push to a GitHub repository (`.gitignore` already blocks `*.json` files so work data can never be committed by mistake):
   ```bash
   git init
   git add .
   git commit -m "Initial Cursus app"
   git branch -M main
   git remote add origin https://github.com/<your-username>/cursus.git
   git push -u origin main
   ```
2. On GitHub: open **Settings → Pages**, and under **Build and deployment → Source**, select **GitHub Actions**.
3. Wait ~30 seconds for the `Deploy Cursus to GitHub Pages` workflow to finish. Your app URL will be:
   `https://<your-username>.github.io/cursus/`

### Using at Work (Windows 10/11 Chrome)

1. Open `https://<your-username>.github.io/cursus/` in Chrome (optional: click Chrome's **Install Cursus** icon in the address bar to use it as a standalone desktop window that also works offline).
2. Click **File → Open Project (.json)…** or **File → Save As (.json)…** to pick a `.json` file on your local Windows drive (e.g. `Documents\MyProject.json`).
3. Cursus auto-saves every edit directly to that local `.json` file.
4. **Daily update workflow:** Make improvements at home and run `git push`. The next day at work, open/refresh Chrome—the Network-First Service Worker loads your latest app version automatically. Click the header file badge (`tasks.json`) once after a browser restart to resume silent file auto-save.

---

## Local Server Alternatives (Zero Cloud)

- **Windows (no Python/Node required):** Double-click `Start-Cursus.bat` (uses Windows' built-in PowerShell `.NET HttpListener` to serve `http://127.0.0.1:8080/`).
- **Linux / macOS (Python 3):** Run `./start.sh` and open `http://127.0.0.1:8080/`.

---

## Keyboard Shortcuts

- **Navigate grid**: Arrow keys (`↑`, `↓`, `←`, `→`), `Tab` / `Shift+Tab` (moves one cell right/left)
- **Next row at Task name**: `Enter` (commits edit and moves to the next row's `Task` column)
- **Add Task / Sub-Task**: `Shift+Enter` (add task below), `Ctrl+Shift+Enter` (add sub-task below)
- **Edit cell**: `F2`, double-click, or start typing; `Esc` cancels
- **Copy / Paste cell**: `Ctrl+C` / `Ctrl+V` (or `Cmd` on macOS)
- **Undo / Redo**: `Ctrl+Z` / `Ctrl+Y` (or `Ctrl+Shift+Z`)
- **Indent / Outdent**: `Alt+Shift+→` / `Alt+Shift+←`
- **Save / Save As**: `Ctrl+S`

## Running Unit Tests

```bash
node --test tests/*.test.mjs
```

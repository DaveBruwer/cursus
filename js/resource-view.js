import {
  addCalendarDays,
  countWorkingDays,
  formatShortDate,
  getProjectWeeks,
  getTodayIso,
  getWeekMonday,
  maxIso,
  minIso,
} from './date-utils.js';
import { DISCIPLINES, isParentTask } from './scheduler.js';

const SERIES_COLORS = {
  Prod: '#23262b',
  Proc: '#2563eb',
  Ops: '#0f766e',
  Cln: '#d97706',
  Mrk: '#7c3aed',
  Total: '#dc2626',
};

function roundFte(n) {
  return Math.round(n * 100) / 100;
}

export class ResourcePlanView {
  constructor(store) {
    this.store = store;
    this.kpisEl = document.getElementById('resource-kpis');
    this.legendEl = document.getElementById('discipline-legend');
    this.chartSvg = document.getElementById('resource-chart-svg');
    this.chartTooltip = document.getElementById('resource-chart-tooltip');
    this.tableWrap = document.getElementById('resource-table-wrap');
    this.contributorsHeading = document.getElementById('contributors-heading');
    this.contributorsList = document.getElementById('contributors-list');
    this.modeSelect = document.getElementById('resource-calc-mode');
    this.peakJumpBtn = document.getElementById('btn-jump-peak-week');

    this.visibleSeries = new Set([...DISCIPLINES, 'Total']);
    this.selectedWeekMon = null;
    this.calcMode = 'prorated'; // 'prorated' | 'concurrent'

    this.modeSelect?.addEventListener('change', () => {
      this.calcMode = this.modeSelect.value;
      this.render();
    });
    this.peakJumpBtn?.addEventListener('click', () => {
      this.selectedWeekMon = null;
      this.render();
    });
  }

  computeWeeklyDemand() {
    const tasks = this.store.state.tasks;
    const holidaySet = this.store.getHolidaySet();
    const leafTasks = tasks.filter((_, idx) => !isParentTask(tasks, idx));

    let minStart = null;
    let maxEnd = null;
    for (const t of leafTasks) {
      minStart = minIso(minStart, t.start);
      maxEnd = maxIso(maxEnd, t.end);
    }

    const weeks = minStart && maxEnd ? getProjectWeeks(minStart, maxEnd) : [getWeekMonday(getTodayIso())];
    const weekData = weeks.map((weekMon) => {
      const weekFri = addCalendarDays(weekMon, 4);
      const weekSun = addCalendarDays(weekMon, 6);
      const workingDaysInWeek = Math.max(1, countWorkingDays(weekMon, weekFri, holidaySet));
      const totals = { Prod: 0, Proc: 0, Ops: 0, Cln: 0, Mrk: 0, Total: 0 };
      const contributors = [];

      for (const t of leafTasks) {
        if (!t.start || !t.end) continue;
        if (t.end < weekMon || t.start > weekSun) continue;

        const overlapStart = maxIso(t.start, weekMon);
        const overlapEnd = minIso(t.end, weekSun);
        let factor = 1;
        if (this.calcMode === 'prorated') {
          if (t.type === 'milestone' || t.type === 'goal') {
            factor = 1 / workingDaysInWeek;
          } else {
            const overlapWd = countWorkingDays(overlapStart, overlapEnd, holidaySet);
            if (overlapWd <= 0) continue;
            factor = overlapWd / workingDaysInWeek;
          }
        }

        let taskSum = 0;
        const perDisc = {};
        for (const d of DISCIPLINES) {
          const val = roundFte((Number(t.resources?.[d] || 0)) * factor);
          perDisc[d] = val;
          totals[d] = roundFte(totals[d] + val);
          taskSum += val;
        }
        if (taskSum > 0) {
          contributors.push({
            task: t,
            totalFte: roundFte(taskSum),
            perDisc,
          });
        }
      }

      totals.Total = roundFte(DISCIPLINES.reduce((acc, d) => acc + totals[d], 0));
      contributors.sort((a, b) => b.totalFte - a.totalFte);

      return {
        weekMon,
        label: formatShortDate(weekMon),
        totals,
        contributors,
      };
    });

    const todayWeek = getWeekMonday(getTodayIso());
    const currentWeekRow = weekData.find((w) => w.weekMon === todayWeek);
    const currentFte = currentWeekRow ? currentWeekRow.totals.Total : 0;

    let peakRow = weekData[0] || null;
    for (const w of weekData) {
      if (!peakRow || w.totals.Total > peakRow.totals.Total) {
        peakRow = w;
      }
    }

    return {
      weekData,
      currentFte,
      currentWeekLabel: formatShortDate(todayWeek),
      peakFte: peakRow ? peakRow.totals.Total : 0,
      firstPeakWeek: peakRow ? peakRow.weekMon : null,
      firstPeakLabel: peakRow ? peakRow.label : '—',
    };
  }

  render() {
    const model = this.computeWeeklyDemand();
    if (!this.selectedWeekMon || !model.weekData.some((w) => w.weekMon === this.selectedWeekMon)) {
      this.selectedWeekMon = model.firstPeakWeek || model.weekData[0]?.weekMon || null;
    }

    this.renderKpis(model);
    this.renderLegend();
    this.renderChart(model);
    this.renderMatrix(model);
    this.renderContributors(model);
  }

  renderKpis(model) {
    this.kpisEl.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Current Required FTE</div>
        <div class="kpi-value">${model.currentFte.toFixed(2)}</div>
        <div class="kpi-sub">Week of ${model.currentWeekLabel}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Peak Required FTE</div>
        <div class="kpi-value">${model.peakFte.toFixed(2)}</div>
        <div class="kpi-sub">Combined across 5 disciplines</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">First Peak Week</div>
        <div class="kpi-value">${model.firstPeakLabel}</div>
        <div class="kpi-sub">${model.firstPeakWeek || ''}</div>
      </div>
    `;
  }

  renderLegend() {
    this.legendEl.innerHTML = '';
    for (const key of [...DISCIPLINES, 'Total']) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `legend-chip${this.visibleSeries.has(key) ? '' : ' inactive'}`;
      btn.innerHTML = `<span class="legend-swatch" style="background:${SERIES_COLORS[key]}"></span>${key}`;
      btn.onclick = () => {
        if (this.visibleSeries.has(key) && this.visibleSeries.size > 1) {
          this.visibleSeries.delete(key);
        } else {
          this.visibleSeries.add(key);
        }
        this.render();
      };
      this.legendEl.appendChild(btn);
    }
  }

  renderChart(model) {
    const weeks = model.weekData;
    const svg = this.chartSvg;
    svg.innerHTML = '';

    const width = Math.max(680, weeks.length * 52 + 80);
    const height = 270;
    const pad = { top: 20, right: 24, bottom: 38, left: 46 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.style.minWidth = `${width}px`;

    let maxVal = 1;
    for (const w of weeks) {
      for (const s of this.visibleSeries) {
        if (w.totals[s] > maxVal) maxVal = w.totals[s];
      }
    }
    const yMax = Math.ceil(maxVal * 1.15 * 2) / 2 || 2;

    const xFor = (i) => (weeks.length <= 1 ? pad.left + plotW / 2 : pad.left + (i / (weeks.length - 1)) * plotW);
    const yFor = (val) => pad.top + plotH - (val / yMax) * plotH;

    // Y gridlines & labels
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const val = (yMax / steps) * i;
      const y = yFor(val);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', pad.left);
      line.setAttribute('x2', width - pad.right);
      line.setAttribute('y1', y);
      line.setAttribute('y2', y);
      line.setAttribute('stroke', i === 0 ? '#9aa1ad' : '#eceef1');
      svg.appendChild(line);

      const lbl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      lbl.setAttribute('x', pad.left - 8);
      lbl.setAttribute('y', y + 4);
      lbl.setAttribute('text-anchor', 'end');
      lbl.setAttribute('font-size', '10.5');
      lbl.setAttribute('fill', '#5c626e');
      lbl.textContent = val.toFixed(1);
      svg.appendChild(lbl);
    }

    // Highlight selected & peak week vertical guide
    weeks.forEach((w, idx) => {
      const x = xFor(idx);
      if (w.weekMon === model.firstPeakWeek || w.weekMon === this.selectedWeekMon) {
        const mark = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        mark.setAttribute('x1', x);
        mark.setAttribute('x2', x);
        mark.setAttribute('y1', pad.top);
        mark.setAttribute('y2', height - pad.bottom);
        mark.setAttribute('stroke', w.weekMon === model.firstPeakWeek ? '#f59e0b' : '#23262b');
        mark.setAttribute('stroke-dasharray', '4 3');
        svg.appendChild(mark);
      }

      const xLbl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      xLbl.setAttribute('x', x);
      xLbl.setAttribute('y', height - 14);
      xLbl.setAttribute('text-anchor', 'middle');
      xLbl.setAttribute('font-size', '10.5');
      xLbl.setAttribute('fill', w.weekMon === this.selectedWeekMon ? '#16181b' : '#5c626e');
      xLbl.setAttribute('font-weight', w.weekMon === this.selectedWeekMon ? '700' : '400');
      xLbl.textContent = w.label;
      svg.appendChild(xLbl);
    });

    // Series polylines & dots
    for (const s of [...DISCIPLINES, 'Total']) {
      if (!this.visibleSeries.has(s)) continue;
      const pts = weeks.map((w, idx) => `${xFor(idx)},${yFor(w.totals[s])}`).join(' ');
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      poly.setAttribute('fill', 'none');
      poly.setAttribute('stroke', SERIES_COLORS[s]);
      poly.setAttribute('stroke-width', s === 'Total' ? '2.4' : '1.9');
      if (s === 'Total') poly.setAttribute('stroke-dasharray', '6 3');
      poly.setAttribute('points', pts);
      svg.appendChild(poly);

      weeks.forEach((w, idx) => {
        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('cx', xFor(idx));
        dot.setAttribute('cy', yFor(w.totals[s]));
        dot.setAttribute('r', w.weekMon === this.selectedWeekMon ? '4.2' : '2.8');
        dot.setAttribute('fill', SERIES_COLORS[s]);
        svg.appendChild(dot);
      });
    }

    // Hover & click hit columns
    const colW = weeks.length <= 1 ? plotW : plotW / (weeks.length - 1);
    weeks.forEach((w, idx) => {
      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      const cx = xFor(idx);
      hit.setAttribute('x', Math.max(pad.left, cx - colW / 2));
      hit.setAttribute('y', pad.top);
      hit.setAttribute('width', colW);
      hit.setAttribute('height', plotH);
      hit.setAttribute('fill', 'transparent');
      hit.style.cursor = 'pointer';

      hit.addEventListener('mousemove', (ev) => {
        const lines = [...this.visibleSeries].map(
          (s) => `<div><span style="color:${SERIES_COLORS[s]}">●</span> ${s}: <strong>${w.totals[s].toFixed(2)}</strong></div>`
        );
        this.chartTooltip.innerHTML = `<div style="font-weight:700;margin-bottom:4px;">Week of ${w.label}</div>${lines.join('')}`;
        this.chartTooltip.classList.remove('hidden');
        const wrapRect = svg.parentElement.getBoundingClientRect();
        this.chartTooltip.style.left = `${Math.min(wrapRect.width - 165, ev.clientX - wrapRect.left + 12)}px`;
        this.chartTooltip.style.top = `${Math.max(8, ev.clientY - wrapRect.top - 30)}px`;
      });

      hit.addEventListener('mouseleave', () => {
        this.chartTooltip.classList.add('hidden');
      });

      hit.addEventListener('click', () => {
        this.selectedWeekMon = w.weekMon;
        this.render();
      });

      svg.appendChild(hit);
    });
  }

  renderMatrix(model) {
    const weeks = model.weekData;
    const rows = [...DISCIPLINES, 'Total'];

    let html = '<table class="data-matrix"><thead><tr><th>Discipline</th>';
    for (const w of weeks) {
      const cls = [
        w.weekMon === model.firstPeakWeek ? 'week-peak' : '',
        w.weekMon === this.selectedWeekMon ? 'week-selected' : '',
      ]
        .filter(Boolean)
        .join(' ');
      html += `<th class="${cls}" data-week="${w.weekMon}" title="Click to inspect tasks for week of ${w.label}">${w.label}</th>`;
    }
    html += '</tr></thead><tbody>';

    for (const r of rows) {
      html += `<tr class="${r === 'Total' ? 'row-total' : ''}"><td>${r}</td>`;
      for (const w of weeks) {
        const cls = [
          w.weekMon === model.firstPeakWeek ? 'week-peak' : '',
          w.weekMon === this.selectedWeekMon ? 'week-selected' : '',
        ]
          .filter(Boolean)
          .join(' ');
        html += `<td class="${cls}" data-week="${w.weekMon}">${w.totals[r].toFixed(2)}</td>`;
      }
      html += '</tr>';
    }
    html += '</tbody></table>';
    this.tableWrap.innerHTML = html;

    this.tableWrap.querySelectorAll('[data-week]').forEach((el) => {
      el.addEventListener('click', () => {
        this.selectedWeekMon = el.getAttribute('data-week');
        this.render();
      });
    });
  }

  renderContributors(model) {
    const week = model.weekData.find((w) => w.weekMon === this.selectedWeekMon) || model.weekData[0];
    this.contributorsList.innerHTML = '';

    if (!week) {
      this.contributorsHeading.textContent = 'Contributing Tasks';
      return;
    }

    const isPeak = week.weekMon === model.firstPeakWeek;
    this.contributorsHeading.textContent = `Contributing Tasks — Week of ${week.label}${isPeak ? ' (Peak)' : ''}`;

    if (week.contributors.length === 0) {
      this.contributorsList.innerHTML = '<div class="muted-hint">No tasks require resources in this week.</div>';
      return;
    }

    for (const item of week.contributors) {
      const breakdown = DISCIPLINES.filter((d) => item.perDisc[d] > 0)
        .map((d) => `${d}: ${item.perDisc[d].toFixed(2)}`)
        .join(' · ');

      const row = document.createElement('div');
      row.className = 'contributor-item';
      row.innerHTML = `
        <div>
          <div class="contributor-title">${this.escapeHtml(item.task.name)}</div>
          <div class="contributor-meta">${formatShortDate(item.task.start)} → ${formatShortDate(item.task.end)} · ${breakdown}</div>
        </div>
        <div class="contributor-fte">${item.totalFte.toFixed(2)} FTE</div>
      `;
      this.contributorsList.appendChild(row);
    }
  }

  escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
}

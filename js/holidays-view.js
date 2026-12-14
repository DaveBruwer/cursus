import { formatMediumDate, getWeekdayShort, parseHumanDate } from './date-utils.js';
import { openPasteHolidaysModal, showToast } from './modals.js';

export class HolidaysView {
  constructor(store) {
    this.store = store;
    this.addForm = document.getElementById('holiday-add-form');
    this.pickerInput = document.getElementById('holiday-date-picker');
    this.textInput = document.getElementById('holiday-date-text');
    this.nameInput = document.getElementById('holiday-name-input');
    this.countEl = document.getElementById('holiday-count');
    this.tableWrap = document.getElementById('holiday-table-wrap');
    this.pasteBtn = document.getElementById('btn-open-paste-holidays');
    this.clearBtn = document.getElementById('btn-clear-past-holidays');

    this.bindEvents();
  }

  bindEvents() {
    this.pickerInput?.addEventListener('change', () => {
      if (this.pickerInput.value) {
        this.textInput.value = this.pickerInput.value;
      }
    });

    this.addForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const rawDate = this.textInput.value.trim() || this.pickerInput.value;
      const iso = parseHumanDate(rawDate);
      if (!iso) {
        showToast('Please select or enter a valid holiday date.', 'warn');
        return;
      }
      const name = this.nameInput.value.trim() || 'Public Holiday';
      if (this.store.getHolidaySet().has(iso)) {
        showToast(`Holiday already exists on ${formatMediumDate(iso)}.`, 'warn');
        return;
      }
      this.store.commitMutation((draft) => {
        draft.holidays.push({ id: `h_${Date.now()}`, date: iso, name });
        draft.holidays.sort((a, b) => a.date.localeCompare(b.date));
      });
      this.pickerInput.value = '';
      this.textInput.value = '';
      this.nameInput.value = '';
      showToast(`Added holiday on ${formatMediumDate(iso)} and recalculated schedule.`);
    });

    this.pasteBtn?.addEventListener('click', () => openPasteHolidaysModal(this.store));
    this.clearBtn?.addEventListener('click', () => {
      if (this.store.state.holidays.length === 0) return;
      this.store.commitMutation((draft) => {
        draft.holidays = [];
      });
      showToast('Cleared all holidays and recalculated schedule.');
    });
  }

  render() {
    const holidays = [...(this.store.state.holidays || [])].sort((a, b) => a.date.localeCompare(b.date));
    this.countEl.textContent = String(holidays.length);

    if (holidays.length === 0) {
      this.tableWrap.innerHTML =
        '<div class="muted-hint" style="padding:12px 0;">No public holidays configured. Add one above or paste from Excel.</div>';
      return;
    }

    const table = document.createElement('table');
    table.className = 'holiday-table';
    table.innerHTML = `
      <thead>
        <tr>
          <th style="width:160px;">Date</th>
          <th style="width:90px;">Day</th>
          <th>Holiday Name</th>
          <th style="width:120px;">Actions</th>
        </tr>
      </thead>
      <tbody></tbody>
    `;
    const tbody = table.querySelector('tbody');

    for (const h of holidays) {
      const tr = document.createElement('tr');

      const dateTd = document.createElement('td');
      const dateInput = document.createElement('input');
      dateInput.type = 'date';
      dateInput.value = h.date;
      dateInput.className = 'select-compact';
      dateInput.onchange = () => {
        const nextIso = dateInput.value;
        if (!nextIso) return;
        this.store.commitMutation((draft) => {
          const target = draft.holidays.find((item) => item.id === h.id);
          if (target) target.date = nextIso;
          draft.holidays.sort((a, b) => a.date.localeCompare(b.date));
        });
      };
      dateTd.appendChild(dateInput);

      const dayTd = document.createElement('td');
      dayTd.textContent = getWeekdayShort(h.date);

      const nameTd = document.createElement('td');
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.value = h.name;
      nameInput.className = 'select-compact';
      nameInput.style.width = '100%';
      nameInput.onchange = () => {
        this.store.commitMutation((draft) => {
          const target = draft.holidays.find((item) => item.id === h.id);
          if (target) target.name = nameInput.value.trim() || 'Public Holiday';
        }, { recalculate: false });
      };
      nameTd.appendChild(nameInput);

      const actTd = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-outline btn-sm';
      delBtn.textContent = 'Delete';
      delBtn.onclick = () => {
        this.store.commitMutation((draft) => {
          draft.holidays = draft.holidays.filter((item) => item.id !== h.id);
        });
      };
      actTd.appendChild(delBtn);

      tr.append(dateTd, dayTd, nameTd, actTd);
      tbody.appendChild(tr);
    }

    this.tableWrap.innerHTML = '';
    this.tableWrap.appendChild(table);
  }
}

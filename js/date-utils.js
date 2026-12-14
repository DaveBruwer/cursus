const MS_PER_DAY = 86400000;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LOOKUP = Object.fromEntries(MONTH_NAMES.map((m, i) => [m.toLowerCase(), i + 1]));
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Return today's local date as YYYY-MM-DD.
 */
export function getTodayIso() {
  const now = new Date();
  return formatYMD(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function formatYMD(year, month, day) {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoParts(iso) {
  if (typeof iso !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return { y, m, d };
}

export function isValidIso(iso) {
  return parseIsoParts(iso) !== null;
}

export function isoToEpochDays(iso) {
  const p = parseIsoParts(iso);
  if (!p) throw new Error(`Invalid ISO date: ${iso}`);
  return Math.floor(Date.UTC(p.y, p.m - 1, p.d) / MS_PER_DAY);
}

export function epochDaysToIso(days) {
  const dt = new Date(days * MS_PER_DAY);
  return formatYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addCalendarDays(iso, deltaDays) {
  return epochDaysToIso(isoToEpochDays(iso) + deltaDays);
}

export function compareIso(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function minIso(a, b) {
  if (!a) return b;
  if (!b) return a;
  return a <= b ? a : b;
}

export function maxIso(a, b) {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

export function dayOfWeek(iso) {
  return new Date(isoToEpochDays(iso) * MS_PER_DAY).getUTCDay();
}

export function getWeekdayShort(iso) {
  return WEEKDAY_NAMES[dayOfWeek(iso)];
}

export function isWeekend(iso) {
  const dow = dayOfWeek(iso);
  return dow === 0 || dow === 6;
}

export function isWorkingDay(iso, holidaySet = new Set()) {
  if (isWeekend(iso)) return false;
  return !holidaySet.has(iso);
}

/**
 * Snap a date to the nearest working day in `direction` (+1 forward, -1 backward).
 */
export function snapToWorkingDay(iso, holidaySet = new Set(), direction = 1) {
  const step = direction < 0 ? -1 : 1;
  let cursor = iso;
  for (let i = 0; i < 366; i++) {
    if (isWorkingDay(cursor, holidaySet)) return cursor;
    cursor = addCalendarDays(cursor, step);
  }
  return cursor;
}

/**
 * Move `offset` working days from `iso` (+ forward, - backward).
 */
export function addWorkingDaysOffset(iso, offset, holidaySet = new Set()) {
  let cursor = iso;
  if (offset === 0) {
    return snapToWorkingDay(cursor, holidaySet, 1);
  }
  const step = offset > 0 ? 1 : -1;
  let remaining = Math.abs(offset);
  while (remaining > 0) {
    cursor = addCalendarDays(cursor, step);
    if (isWorkingDay(cursor, holidaySet)) {
      remaining--;
    }
  }
  return cursor;
}

/**
 * Shift a date by `months` calendar months (preserving day of month where possible,
 * clamping to month end), then snap to the next working day if non-working.
 */
export function addCalendarMonthsToWorkingDay(iso, months, holidaySet = new Set(), snapDirection = 1) {
  const p = parseIsoParts(iso);
  if (!p) throw new Error(`Invalid ISO date: ${iso}`);
  const totalMonths = p.y * 12 + (p.m - 1) + Math.trunc(months);
  const targetY = Math.floor(totalMonths / 12);
  const targetM = ((totalMonths % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetY, targetM + 1, 0)).getUTCDate();
  const targetD = Math.min(p.d, maxDay);
  const candidate = formatYMD(targetY, targetM + 1, targetD);
  return snapToWorkingDay(candidate, holidaySet, snapDirection);
}

/**
 * Count inclusive working days between startIso and endIso.
 */
export function countWorkingDays(startIso, endIso, holidaySet = new Set()) {
  if (!startIso || !endIso) return 0;
  if (endIso < startIso) return 0;
  const startDays = isoToEpochDays(startIso);
  const endDays = isoToEpochDays(endIso);
  let count = 0;
  for (let d = startDays; d <= endDays; d++) {
    const iso = epochDaysToIso(d);
    if (isWorkingDay(iso, holidaySet)) count++;
  }
  return count;
}

/**
 * Parse duration string/number like "10", "10d", "2w", "1m", "12m".
 */
export function parseDuration(raw, fallback = { value: 1, unit: 'd' }) {
  if (raw && typeof raw === 'object' && typeof raw.value === 'number') {
    const unit = ['d', 'w', 'm'].includes(raw.unit) ? raw.unit : 'd';
    return { value: Math.max(0, Math.round(raw.value)), unit };
  }
  const str = String(raw ?? '').trim().toLowerCase();
  if (!str) return fallback;
  const match = /^(\d+)\s*([dwm])?$/.exec(str);
  if (!match) return null;
  const value = Math.max(0, parseInt(match[1], 10));
  const unit = match[2] || 'd';
  return { value, unit };
}

export function formatDuration(dur) {
  if (!dur) return '0';
  const val = Math.max(0, Math.round(dur.value ?? 0));
  if (val === 0) return '0';
  const unit = dur.unit || 'd';
  return unit === 'd' ? String(val) : `${val}${unit}`;
}

/**
 * Compute End date from Start date and Duration object (`d`, `w`, `m`).
 */
export function computeEndDateFromDuration(startIso, duration, holidaySet = new Set()) {
  const cleanStart = snapToWorkingDay(startIso, holidaySet, 1);
  if (!duration || duration.value === 0) {
    return cleanStart;
  }
  if (duration.unit === 'm') {
    return addCalendarMonthsToWorkingDay(cleanStart, duration.value, holidaySet, 1);
  }
  const workingDays = duration.unit === 'w' ? duration.value * 5 : duration.value;
  return addWorkingDaysOffset(cleanStart, Math.max(0, workingDays - 1), holidaySet);
}

/**
 * Compute Start date from End date and Duration object (used for FF constraints).
 */
export function computeStartDateFromEnd(endIso, duration, holidaySet = new Set()) {
  const cleanEnd = snapToWorkingDay(endIso, holidaySet, -1);
  if (!duration || duration.value === 0) {
    return cleanEnd;
  }
  if (duration.unit === 'm') {
    return addCalendarMonthsToWorkingDay(cleanEnd, -duration.value, holidaySet, 1);
  }
  const workingDays = duration.unit === 'w' ? duration.value * 5 : duration.value;
  return addWorkingDaysOffset(cleanEnd, -Math.max(0, workingDays - 1), holidaySet);
}

/**
 * Shift a date by a lead/lag value in `d`, `w`, or `m`.
 */
export function applyLag(baseIso, lagValue = 0, lagUnit = 'd', holidaySet = new Set()) {
  const val = Math.trunc(lagValue || 0);
  if (val === 0) {
    return snapToWorkingDay(baseIso, holidaySet, 1);
  }
  if (lagUnit === 'm') {
    return addCalendarMonthsToWorkingDay(baseIso, val, holidaySet, 1);
  }
  const workingOffset = lagUnit === 'w' ? val * 5 : val;
  return addWorkingDaysOffset(baseIso, workingOffset, holidaySet);
}

/**
 * Format ISO date for compact table display: e.g. "02-Mar".
 */
export function formatShortDate(iso) {
  const p = parseIsoParts(iso);
  if (!p) return '';
  return `${String(p.d).padStart(2, '0')}-${MONTH_NAMES[p.m - 1]}`;
}

export function formatMediumDate(iso) {
  const p = parseIsoParts(iso);
  if (!p) return '';
  return `${String(p.d).padStart(2, '0')}-${MONTH_NAMES[p.m - 1]}-${p.y}`;
}

export function formatMonthShortYear(year, month1Based) {
  return `${MONTH_NAMES[month1Based - 1]} '${String(year).slice(-2)}`;
}

/**
 * Format calendar quarter + New Zealand financial year quarter (Apr 1 - Mar 31):
 * e.g. Jan-Mar 2027 -> "Q1 '27 / Q4 FY27".
 */
export function formatQuarterLabel(year, month1Based) {
  const calQ = Math.floor((month1Based - 1) / 3) + 1;
  const calYY = String(year).slice(-2);
  const fyQ = calQ === 1 ? 4 : calQ - 1;
  const fyYear = calQ === 1 ? year : year + 1;
  const fyYY = String(fyYear).slice(-2);
  return `Q${calQ} '${calYY} / Q${fyQ} FY${fyYY}`;
}

/**
 * Parse flexible human/Excel date strings into YYYY-MM-DD.
 * Supports: YYYY-MM-DD, DD-MMM, DD-MMM-YYYY, DD-MMM-YY, DD/MM/YYYY, YYYY/MM/DD.
 */
export function parseHumanDate(input, defaultYear = new Date().getFullYear()) {
  const s = String(input ?? '').trim();
  if (!s) return null;

  if (isValidIso(s)) return s;

  // YYYY/MM/DD
  let m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(s);
  if (m) {
    const iso = formatYMD(Number(m[1]), Number(m[2]), Number(m[3]));
    return isValidIso(iso) ? iso : null;
  }

  // DD-MMM-YYYY or DD-MMM-YY or DD-MMM (e.g. 02-Mar, 25-Dec-2026)
  m = /^(\d{1,2})[\s/-]([A-Za-z]{3,9})(?:[\s/-](\d{2,4}))?$/.exec(s);
  if (m) {
    const day = Number(m[1]);
    const monthName = m[2].slice(0, 3).toLowerCase();
    const month = MONTH_LOOKUP[monthName];
    if (!month) return null;
    let year = defaultYear;
    if (m[3]) {
      const yNum = Number(m[3]);
      year = m[3].length === 2 ? 2000 + yNum : yNum;
    }
    const iso = formatYMD(year, month, day);
    return isValidIso(iso) ? iso : null;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = Number(m[3]);
    if (m[3].length === 2) year += 2000;
    const iso = formatYMD(year, month, day);
    return isValidIso(iso) ? iso : null;
  }

  return null;
}

/**
 * Get the Monday ISO date for the week containing `iso`.
 */
export function getWeekMonday(iso) {
  const dow = dayOfWeek(iso);
  const delta = dow === 0 ? -6 : 1 - dow;
  return addCalendarDays(iso, delta);
}

/**
 * Generate Monday ISO dates spanning from minStart to maxEnd.
 */
export function getProjectWeeks(minStartIso, maxEndIso) {
  if (!minStartIso || !maxEndIso) return [];
  const startMon = getWeekMonday(minStartIso);
  const endMon = getWeekMonday(maxEndIso);
  const weeks = [];
  let cursor = startMon;
  while (cursor <= endMon) {
    weeks.push(cursor);
    cursor = addCalendarDays(cursor, 7);
  }
  return weeks;
}

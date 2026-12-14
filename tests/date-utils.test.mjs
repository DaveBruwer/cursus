import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addCalendarMonthsToWorkingDay,
  applyLag,
  computeEndDateFromDuration,
  countWorkingDays,
  formatQuarterLabel,
  parseDuration,
  parseHumanDate,
} from '../js/date-utils.js';

test('working-day durations skip weekends and holidays', () => {
  const holidays = new Set(['2026-03-04']); // Wednesday holiday
  // Starting Monday 2026-03-02, 5 working days with Wed holiday -> Mon 2026-03-09
  const end = computeEndDateFromDuration('2026-03-02', { value: 5, unit: 'd' }, holidays);
  assert.equal(end, '2026-03-09');
  assert.equal(countWorkingDays('2026-03-02', end, holidays), 5);
});

test('month durations land on same date next month or next working day', () => {
  // 2026-03-02 + 12m -> 2027-03-02 (Tuesday) -> exact full year!
  const end12m = computeEndDateFromDuration('2026-03-02', { value: 12, unit: 'm' }, new Set());
  assert.equal(end12m, '2027-03-02');

  // 2026-03-06 + 2m -> 2026-05-06 (Wednesday)
  const end2m = computeEndDateFromDuration('2026-03-06', { value: 2, unit: 'm' }, new Set());
  assert.equal(end2m, '2026-05-06');

  // 2026-04-02 + 1m -> 2026-05-02 is Saturday -> snaps forward to Monday 2026-05-04
  const endWeekend = computeEndDateFromDuration('2026-04-02', { value: 1, unit: 'm' }, new Set());
  assert.equal(endWeekend, '2026-05-04');

  // Month-end clamping: 2026-01-30 + 1m -> 2026-02-28 (Saturday) -> Monday 2026-03-02
  const endClamp = addCalendarMonthsToWorkingDay('2026-01-30', 1, new Set(), 1);
  assert.equal(endClamp, '2026-03-02');
});

test('parseDuration and lag units work for d, w, m', () => {
  assert.deepEqual(parseDuration('2w'), { value: 2, unit: 'w' });
  assert.deepEqual(parseDuration('12m'), { value: 12, unit: 'm' });
  assert.deepEqual(parseDuration('10'), { value: 10, unit: 'd' });

  // Positive and negative lag
  assert.equal(applyLag('2026-03-06', 1, 'd', new Set()), '2026-03-09'); // Fri + 1wd = Mon
  assert.equal(applyLag('2026-03-09', -1, 'd', new Set()), '2026-03-06'); // Mon - 1wd = Fri
  assert.equal(applyLag('2026-03-02', 1, 'w', new Set()), '2026-03-09'); // +5wd
});

test('parseHumanDate supports ISO, DD-MMM, and DD/MM/YYYY', () => {
  assert.equal(parseHumanDate('2026-12-25'), '2026-12-25');
  assert.equal(parseHumanDate('25-Dec-2026'), '2026-12-25');
  assert.equal(parseHumanDate('02-Mar', 2026), '2026-03-02');
  assert.equal(parseHumanDate('25/12/2026'), '2026-12-25');
});

test('formatQuarterLabel formats calendar and NZ financial quarters', () => {
  assert.equal(formatQuarterLabel(2026, 4), "Q2 '26 / Q1 FY27");
  assert.equal(formatQuarterLabel(2026, 7), "Q3 '26 / Q2 FY27");
  assert.equal(formatQuarterLabel(2026, 12), "Q4 '26 / Q3 FY27");
  assert.equal(formatQuarterLabel(2027, 1), "Q1 '27 / Q4 FY27");
});

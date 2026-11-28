import test from 'node:test';
import assert from 'node:assert/strict';
import { jalaliParts, monthRange, parseJalaliInput, addDays, isValidDate, formatJalali } from '../src/dates.js';

test('jalali conversion', () => {
  assert.deepEqual(jalaliParts('2026-03-21'), { y: 1405, m: 1, d: 1 });
  assert.deepEqual(jalaliParts('2026-11-27'), { y: 1405, m: 9, d: 6 });
});
test('month range', () => {
  const r = monthRange('2026-11-27');
  assert.equal(r.start, '2026-11-22');
  assert.equal(r.end, '2026-12-21');
  assert.equal(r.days, 30);
  assert.equal(monthRange('2026-03-25').days, 31);
});
test('parse jalali input', () => {
  assert.equal(parseJalaliInput('1405/09/06'), '2026-11-27');
  assert.equal(parseJalaliInput('۱۴۰۵/۱/۱'), '2026-03-21');
  assert.equal(parseJalaliInput('1405/12/30'), null); // 1405 is not a leap year
  assert.equal(parseJalaliInput('hello'), null);
});
test('helpers', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(isValidDate('2026-02-30'), false);
  assert.ok(formatJalali('2026-11-27').includes('آذر'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, parseQuick } from '../src/amount.js';
import { formatToman } from '../src/format.js';

const v = (s, o) => { const r = parseAmount(s, o); return r.ok ? r.value : r.reason; };

test('plain numbers', () => {
  assert.equal(v('2000000'), 2000000);
  assert.equal(v('۲۰۰۰۰۰۰'), 2000000);
  assert.equal(v('2,000,000'), 2000000);
  assert.equal(v('۲٬۰۰۰٬۰۰۰'), 2000000);
});
test('units', () => {
  assert.equal(v('250 هزار'), 250000);
  assert.equal(v('۲۵۰ هزار تومان'), 250000);
  assert.equal(v('2 میلیون'), 2000000);
  assert.equal(v('۲ میلیون تومان'), 2000000);
  assert.equal(v('2.5 میلیون'), 2500000);
  assert.equal(v('۲٫۵ میلیون'), 2500000);
  assert.equal(v('دو میلیون'), 2000000);
  assert.equal(v('دو و نیم میلیون تومن'), 2500000);
  assert.equal(v('1 میلیارد'), 1000000000);
});
test('invalid / edge cases', () => {
  assert.equal(v(''), 'empty');
  assert.equal(v('abc'), 'invalid');
  assert.equal(v('-500'), 'negative');
  assert.equal(v('0'), 'zero');
  assert.equal(v('0', { allowZero: true }), 0);
  assert.equal(v('2.5'), 'fraction');
  assert.equal(v('2000 میلیارد'), 'too_big');
  assert.equal(v('9'.repeat(30)), 'too_big');
});
test('ambiguity flag', () => {
  assert.equal(parseAmount('100').ambiguous, true);
  assert.equal(parseAmount('100 هزار').ambiguous, false);
  assert.equal(parseAmount('1500').ambiguous, false);
});
test('quick entry', () => {
  assert.deepEqual(parseQuick('250 هزار ناهار'), { type: 'expense', value: 250000, ambiguous: false, description: 'ناهار' });
  assert.deepEqual(parseQuick('ناهار ۲۵۰ هزار تومان'), { type: 'expense', value: 250000, ambiguous: false, description: 'ناهار' });
  assert.deepEqual(parseQuick('+2 میلیون حقوق'), { type: 'income', value: 2000000, ambiguous: false, description: 'حقوق' });
  assert.equal(parseQuick('250 تاکسی').description, 'تاکسی');
  assert.equal(parseQuick('250 تاکسی').value, 250);
  assert.equal(parseQuick('سلام'), null);
  assert.equal(parseQuick('250 هزار').description, '');
});
test('formatToman', () => {
  assert.equal(formatToman(1900000), '۱,۹۰۰,۰۰۰ تومان');
  assert.equal(formatToman(250000), '۲۵۰,۰۰۰ تومان');
  assert.equal(formatToman(-5000), 'منفی ۵,۰۰۰ تومان');
});

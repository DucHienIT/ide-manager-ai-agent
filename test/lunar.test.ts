import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error plain JavaScript, shared with the browser
import { lunarDate, yearName } from '../public/decor/lunar.js';

const text = (y: number, m: number, d: number): string => {
  const { day, month, year, leap } = lunarDate(y, m, d);
  return `${day}/${month}${leap ? '+' : ''}/${year}`;
};

test('Tết falls on the days it did, also where China celebrated on another', () => {
  // 1985 and 2007: the new moon came before midnight in Hanoi but after midnight in Beijing.
  const newYears = [[1985, 1, 21], [2007, 2, 17], [2020, 1, 25], [2023, 1, 22], [2024, 2, 10], [2025, 1, 29], [2026, 2, 17], [2027, 2, 6]] as const;
  for (const [y, m, d] of newYears) assert.equal(text(y, m, d), `1/1/${y}`);
  assert.match(text(2026, 2, 16), /^(29|30)\/12\/2025$/);
});

test('a leap month repeats the number before it', () => {
  assert.equal(text(2020, 5, 23), '1/4+/2020');
  assert.equal(text(2023, 3, 22), '1/2+/2023');
  assert.equal(text(2025, 7, 25), '1/6+/2025');
});

test('it agrees with the Chinese calendar on nearly every day, and every month begins with day 1', () => {
  const chinese = new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: 'UTC', day: 'numeric', month: 'numeric' });
  let same = 0;
  let days = 0;
  let before = lunarDate(2014, 12, 31).day;
  for (let at = Date.UTC(2015, 0, 1); at < Date.UTC(2035, 0, 1); at += 86_400_000) {
    const date = new Date(at);
    const { day, month, leap } = lunarDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    assert.ok(day === before + 1 || (day === 1 && before >= 29), date.toISOString());
    before = day;
    days++;
    if (chinese.format(date) === `${month}${leap ? 'bis' : ''}/${day}`) same++;
  }
  assert.ok(same / days > 0.94, `${same} of ${days}`);
});

test('the name of the year', () => {
  assert.deepEqual(yearName(2026), { vi: 'Bính Ngọ', en: 'Horse' });
  assert.deepEqual(yearName(2024), { vi: 'Giáp Thìn', en: 'Dragon' });
});

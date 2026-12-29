import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
// @ts-expect-error the page's scripts have no type declarations
import { settle as settleDesign } from '../public/decor/layout.js';
// @ts-expect-error the page's scripts have no type declarations
import { hasClock, LOOKS, ownStyle, settle } from '../public/widget-look.js';

const read = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url), 'utf8');
const choices = (page: string, name: string) =>
  Object.fromEntries([...read(page).matchAll(new RegExp(`name="${name}" value="(\\w+)".*?</span><span(?: data-en="([^"]+)")?>([^<]+)<`, 'g'))].map(match => [match[1]!, `${match[3]} / ${match[2] ?? match[3]}`]));

test('the widget offers its own look and every theme of the decor screen, under the same names', () => {
  const { plain, ...themes } = choices('widget.html', 'look');
  assert.equal(plain, 'Mặc định / Default');
  assert.deepEqual(themes, choices('decor.html', 'decor'));
  assert.deepEqual([...LOOKS].sort(), ['plain', ...Object.keys(themes)].sort());
});

test('a look of the widget has the font of its theme', () => {
  const styles = read('widget-themes.css');
  for (const look of LOOKS.filter((name: string) => !['plain', 'photo'].includes(name))) {
    const font = /font-family: ('[^']+')/.exec(read(`decor/${look}.css`))![1]!;
    const rule = new RegExp(`\\n\\[data-look='${look}'\\] \\{[^}]*`).exec(styles)?.[0] ?? '';
    assert.ok(rule.includes(`font-family: ${font}`), `${look} should be in ${font}`);
  }
});

test('a widget that nobody has customized has the plain look, with the limits and the figures of the PC', () => {
  const fresh = settle(null);
  assert.deepEqual([fresh.look, fresh.size, fresh.width, fresh.rows, fresh.limits, fresh.pc], ['plain', 100, 340, 5, true, true]);
  assert.equal(hasClock(fresh), false);
  assert.equal(hasClock(settle({ look: 'neon' })), true);
  assert.equal(hasClock(settle({ look: 'neon', clock: false })), false);
});

test('whatever was saved, only sensible choices come out of it', () => {
  for (const saved of ['x', 7, [], { look: 'none', size: 'big', color: 'red', font: 'Comic Sans', rows: Number.NaN }]) assert.deepEqual(settle(saved), settle(null));
  const { size, width, rows, veil, color } = settle({ size: 1000, width: 1, rows: 3.6, veil: 100, color: '#12abEF' });
  assert.deepEqual([size, width, rows, veil, color], [160, 280, 4, 95, '#12abEF']);
  const chosen = settle({ look: 'photo', x: 10, accent: '#ff0000' });
  assert.deepEqual(settle(JSON.parse(JSON.stringify(chosen))), chosen);
});

test('font and colors are those of the decor screen until others are picked', () => {
  const design = settleDesign({ font: 'Bitter', color: '#ffffff', accent: '#00ff00' });
  const followed = ownStyle(settle({ look: 'photo' }), design);
  assert.deepEqual([followed.family, followed.text, followed.accent], ['Bitter', '#ffffff', '#00ff00']);
  const picked = ownStyle(settle({ look: 'photo', font: 'own', color: '#101010', accent: '#112233' }), design);
  assert.deepEqual([picked.family, picked.text, picked.accent], [null, '#101010', '#112233']);
  // Dark text gets a light shade behind it.
  assert.notEqual(picked.shade, followed.shade);
  assert.deepEqual([picked.scheme, followed.scheme], ['light', 'dark']);
});

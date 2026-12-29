import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
// @ts-expect-error the page's scripts have no type declarations
import { FONTS } from '../public/decor/layout.js';

const read = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url), 'utf8');

const themes = readdirSync(new URL('../public/decor/', import.meta.url))
  .filter(name => name.endsWith('.css'))
  .map(name => name.replace('.css', ''));
const bundled = new Set([...`${read('styles.css')}${read('decor.css')}`.matchAll(/@font-face \{ font-family: '([^']+)'/g)].map(match => match[1]!));

test('every decor theme is on the page and in the list of choices', () => {
  const page = read('decor.html');
  assert.equal(themes.length, 11);
  for (const theme of themes) {
    assert.ok(page.includes(`href="/decor/${theme}.css"`), `${theme}.css is not linked`);
    assert.ok(page.includes(`value="${theme}"`), `${theme} cannot be chosen`);
  }
});

test('a decor theme uses one font, and one that comes with the app', () => {
  for (const theme of themes) {
    const source = `${read(`decor/${theme}.css`)}\n${read(`decor/${theme}.js`)}`;
    const used = [...bundled].filter(family => source.includes(`'${family}'`));
    assert.equal(used.length, 1, `${theme} names ${used.join(' and ') || 'no bundled font'}`);
  }
});

test('the fonts offered for your own theme come with the app', () => {
  assert.deepEqual(Object.keys(FONTS).sort(), [...bundled].sort());
});

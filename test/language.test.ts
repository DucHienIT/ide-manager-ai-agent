import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const publicDir = path.resolve(import.meta.dirname, '..', 'public');
const VIETNAMESE = /[\u00C0-\u1EF9]/;

test('every Vietnamese text in the HTML has its English beside it', () => {
  for (const name of ['index.html', 'login.html', 'decor.html']) {
    const html = fs.readFileSync(path.join(publicDir, name), 'utf8');
    assert.match(html, /<html lang="vi">/, 'the server puts the saved language in this place');
    for (const [tag, text] of [...html.matchAll(/<[^<>]*>([^<>]*)/g)].map(m => [m[0], m[1] ?? ''] as const)) {
      if (VIETNAMESE.test(text)) assert.match(tag, /\sdata-en="[^"]+"/, `${name}: ${tag}`);
      if (/\saria-label="/.test(tag)) assert.match(tag, /\sdata-en-label="[^"]+"/, `${name}: ${tag}`);
    }
  }
});

/** Loads the page's own module with just enough of a browser around it. */
async function load(saved: string | null, htmlLang: string) {
  Object.assign(globalThis, { localStorage: { getItem: () => saved }, document: { documentElement: { lang: htmlLang } } });
  return (await import(`${pathToFileURL(path.join(publicDir, 'i18n.js')).href}?${saved}-${htmlLang}`)) as { language: string; localize: (data: unknown) => unknown };
}

test('the page: a language picked in this browser wins over that of the machine being watched', async () => {
  assert.equal((await load(null, 'vi')).language, 'vi');
  assert.equal((await load(null, 'en')).language, 'en');
  assert.equal((await load('vi', 'en')).language, 'vi');
  assert.equal((await load('xx', 'en')).language, 'en');
});

test('the page: the server’s own words are picked by language, at any depth, and the rest is left alone', async () => {
  const { localize } = await load('en', 'vi');
  const data = { sessions: [{ note: { vi: 'chờ', en: 'waiting' }, name: 'Kế hoạch', pid: 1, model: null }] };
  assert.deepEqual(localize(data), { sessions: [{ note: 'waiting', name: 'Kế hoạch', pid: 1, model: null }] });
});

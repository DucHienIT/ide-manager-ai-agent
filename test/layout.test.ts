import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error the page's scripts have no type declarations
import { BLOCKS, contrast, heldAt, onScreen, placesOf, settle, shapeOf, snapped, standing, tones } from '../public/decor/layout.js';

const FULL = { pc: 2, limits: 3, sessions: 5 };
const plain = settle(null);

test('a design that is damaged or from another version still gives a whole one', () => {
  for (const saved of [undefined, 7, 'x', [], {}, { blocks: 3, places: { wide: null } }]) assert.deepEqual(settle(saved), plain);
  const design = settle({
    font: 'Comic Sans',
    color: 'red; background: url(//x)',
    accent: '#12AB34',
    blocks: { clock: { size: 5, seconds: 'yes', shade: 900 }, unknown: {} },
    places: { wide: { clock: { size: 9999, x: Number.NaN, align: 'middle', rows: 2.6 } }, round: {} },
  });
  assert.equal(design.font, plain.font);
  assert.equal(design.color, plain.color);
  assert.equal(design.accent, '#12AB34');
  assert.deepEqual(design.blocks.clock, { ...plain.blocks.clock, shade: 100 });
  assert.deepEqual(design.places.wide.clock, { size: 400, rows: 3 });
  assert.deepEqual(settle(JSON.parse(JSON.stringify(design))), design, 'saving and loading changes nothing');
});

test('blocks stay on the screen and clear of each other by default, on every screen', () => {
  for (const aspect of [0.45, 0.6, 0.9, 1, 4 / 3, 16 / 10, 16 / 9, 21 / 9, 32 / 9]) {
    const places = placesOf(shapeOf(aspect), aspect, plain.places[shapeOf(aspect)], FULL);
    for (const name of BLOCKS) {
      const { x, y, font } = places[name];
      assert.ok(x >= 0 && x < 100 && y >= 0 && y < 100 && font > 0.5, `${name} at ${aspect}: ${JSON.stringify(places[name])}`);
    }
    assert.ok(places.date.y >= places.clock.y + places.clock.font * 0.9, `date under the clock at ${aspect}`);
    assert.ok(places.headline.y >= places.date.y + places.date.font, `headline under the date at ${aspect}`);
    assert.notEqual(places.pc.y, places.limits.y);
  }
});

test('a larger clock pushes the date down, unless one of them was moved', () => {
  const at = (own: object) => placesOf('wide', 16 / 9, { ...plain.places.wide, ...own }, FULL).date.y as number;
  assert.ok(at({ clock: { size: 200 } }) > at({}) + 15);
  assert.equal(at({ clock: { size: 200, x: 50, y: 60, edge: 'bottom' } }), at({}));
  assert.equal(at({ clock: { size: 200 }, date: { x: 3, y: 70, edge: 'top' } }), 70);
});

test('the limits move up when the PC figures are off', () => {
  const limits = (own: object, counts: object) => placesOf('wide', 16 / 9, { ...plain.places.wide, ...own }, counts).limits.y as number;
  assert.equal(limits({}, { ...FULL, pc: 0 }), 5);
  assert.equal(limits({ pc: { shown: false } }, FULL), 5);
  assert.ok(limits({}, FULL) > 5);
});

test('a moved box is held by the nearer edge and stays on the screen', () => {
  const box = { left: 20, top: 70, width: 30, height: 20 };
  assert.deepEqual(standing(box), { edge: 'bottom', y: 10 });
  assert.deepEqual(standing({ ...box, top: 10 }), { edge: 'top', y: 10 });
  assert.deepEqual(['left', 'center', 'right'].map(align => heldAt(box, align)), [20, 35, 50]);
  assert.deepEqual(onScreen({ ...box, left: 90, top: -5 }), { ...box, left: 70, top: 0 });
  assert.equal(onScreen({ ...box, left: 5, width: 120 }).left, 0);
});

test('a box is pulled to the nearest line only when it is near', () => {
  const box = { left: 34.6, top: 20, width: 30, height: 10 };
  const reach = { x: 0.6, y: 0.6 };
  const centered = snapped(box, [], reach);
  assert.equal(centered.left, 35);
  assert.deepEqual(centered.lines, { x: 50, y: null });
  assert.equal(snapped({ ...box, left: 33 }, [], reach).left, 33);
  assert.equal(snapped({ ...box, left: 10.3 }, [{ left: 10, top: 60, width: 5, height: 5 }], reach).left, 10);
});

test('text can be read on its shade and on a filled line, whatever its color', () => {
  const levels = ['00', '33', '66', '99', 'cc', 'ff'];
  for (const r of levels) {
    for (const g of levels) {
      for (const b of levels) {
        const text = `#${r}${g}${b}`;
        const { shade, ink, inkAlert } = tones(text, null);
        const behind = shade === '255, 255, 255' ? '#ffffff' : '#070c1c';
        for (const [what, ratio] of [['shade', contrast(text, behind)], ['ink', contrast(text, ink)], ['alert', contrast(text, inkAlert)]] as const) {
          assert.ok(ratio >= 3.9, `${text} ${what}: ${ratio.toFixed(2)}`);
        }
      }
    }
  }
});

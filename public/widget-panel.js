// Customizing the widget: a panel that unfolds below it, so that every change shows right away.
// It only ever hands widget.js new choices, which draws them.

import { $, setAttr } from './common.js';
import { makeControls } from './decor/controls.js';
import { OWN_FONT } from './decor/layout.js';
import { widgetFont, widgetPicture } from './decor/own.js';
import { t } from './i18n.js';
import { hasClock, LIMITS, settle } from './widget-look.js';

/**
 * `chosen` gives the present choices, `change` takes new ones. `files` has the opened picture and
 * font, { picture, font }, and `style` is what one's own look comes out as; see `ownStyle`.
 * `onShow` is called when the panel has been opened or closed.
 */
export function makePanel({ chosen, change, files, style, onShow }) {
  const root = $('look');
  const controls = makeControls(() => root);
  const { slider, toggle, colorOf } = controls;
  const set = values => change(settle({ ...chosen(), ...values }));

  function own() {
    const { picture, font } = files();
    const asOnDecor = t('Theo màn hình trang trí', 'As on the decor screen');
    const note = file => (file?.borrowed ? t('Đang dùng của màn hình trang trí', 'Now the one of the decor screen') : null);
    return [
      controls.pictureRow(widgetPicture, picture, note(picture)),
      picture && slider(t('Phóng to', 'Zoom'), LIMITS.zoom, () => chosen().zoom, zoom => set({ zoom })),
      picture && slider(t('Dịch ngang', 'Left to right'), [0, 100], () => chosen().x, x => set({ x })),
      picture && slider(t('Dịch dọc', 'Top to bottom'), [0, 100], () => chosen().y, y => set({ y })),
      picture && slider(t('Làm mờ', 'Blur'), LIMITS.blur, () => chosen().blur, blur => set({ blur })),
      slider(t('Nền sau chữ', 'Shade behind'), LIMITS.veil, () => chosen().veil, veil => set({ veil })),
      controls.fontOf(font, () => chosen().font, value => set({ font: value }), asOnDecor),
      controls.fontRow(widgetFont, font, file => set({ font: file && OWN_FONT }), note(font)),
      colorOf(t('Màu chữ', 'Text color'), () => chosen().color, () => style().text, color => set({ color }), asOnDecor),
      colorOf(t('Màu nhấn', 'Accent color'), () => chosen().accent, () => style().accent, accent => set({ accent }), asOnDecor),
    ];
  }
  const all = () => [
    // These two move the slider under the pointer, so they wait for it to be let go.
    slider(t('Cỡ', 'Size'), LIMITS.size, () => chosen().size, size => set({ size }), { step: 5, onRelease: true }),
    slider(t('Bề ngang', 'Width'), LIMITS.width, () => chosen().width, width => set({ width }), { unit: ' px', step: 10, onRelease: true }),
    slider(t('Số session', 'Sessions'), LIMITS.rows, () => chosen().rows, rows => set({ rows }), { unit: '' }),
    toggle(t('Đồng hồ', 'Clock'), () => hasClock(chosen()), clock => set({ clock })),
    toggle('CPU, RAM', () => chosen().pc, pc => set({ pc })),
    toggle(t('Hạn mức', 'Usage limits'), () => chosen().limits, limits => set({ limits })),
  ];

  /** Makes the controls anew: another look or another file can have others. */
  function fill() {
    if (root.hidden) return;
    controls.clear();
    $('look-own').replaceChildren(...(chosen().look === 'photo' ? own().filter(Boolean) : []));
    $('look-own').hidden = chosen().look !== 'photo';
    $('look-all').replaceChildren(...all());
    refresh();
  }
  function refresh() {
    if (root.hidden) return;
    controls.refresh();
    for (const input of $('looks').querySelectorAll('input')) input.checked = input.value === chosen().look;
  }
  function show(open) {
    root.hidden = !open;
    setAttr($('customize'), 'aria-expanded', String(open));
    fill();
    onShow();
  }

  $('customize').addEventListener('click', () => show(root.hidden));
  $('looks').addEventListener('change', event => {
    set({ look: event.target.value });
    fill();
  });
  $('look-reset').addEventListener('click', () => {
    change(settle({ look: chosen().look }));
    fill();
  });
  const done = () => {
    show(false);
    $('customize').focus();
  };
  $('look-done').addEventListener('click', done);
  addEventListener('keydown', event => {
    if (event.key === 'Escape' && !root.hidden) done();
  });

  return { fill, refresh, isOpen: () => !root.hidden };
}

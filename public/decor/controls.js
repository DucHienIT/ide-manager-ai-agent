// The controls of the panels where someone changes a look: their own decor theme (editor.js) and the
// widget (../widget-panel.js). Each of them reads its value anew when `refresh` is called.

import { h, setAttr, setText } from '../common.js';
import { t } from '../i18n.js';
import { FONTS, OWN_FONT } from './layout.js';

const FONT_FILES = '.ttf,.otf,.woff,.woff2';

const row = (label, ...children) => h('div', { class: 'design-row' }, h('span', null, label), ...children);

/** `panel` is where the controls will be, to find a line of text there later. */
export function makeControls(panel) {
  let readers = [];

  /** With `onRelease`, `write` waits until the slider is let go: for what moves the slider itself. */
  function slider(label, limits, read, write, { unit = '%', step = 1, onRelease = false } = {}) {
    const input = h('input', { type: 'range', min: limits[0], max: limits[1], step, 'aria-label': label });
    const output = h('output');
    const say = value => {
      setText(output, `${value}${unit}`);
      setAttr(input, 'aria-valuetext', `${value}${unit}`);
    };
    input.addEventListener('input', () => (onRelease ? say(input.value) : write(Number(input.value))));
    if (onRelease) input.addEventListener('change', () => write(Number(input.value)));
    readers.push(() => {
      const value = Math.round(read());
      if (Number(input.value) !== value) input.value = String(value);
      say(value);
    });
    return row(label, input, output);
  }

  function toggle(label, read, write, isPossible = () => true) {
    const input = h('input', { type: 'checkbox', role: 'switch' });
    input.addEventListener('change', () => write(input.checked));
    readers.push(() => {
      input.checked = read();
      input.disabled = !isPossible();
    });
    return h('label', { class: 'switch-row' }, h('span', null, label), input);
  }

  function choices(label, options, read, write) {
    const buttons = options.map(([value, name]) => {
      const button = h('button', { type: 'button', class: 'btn' }, name);
      button.addEventListener('click', () => write(value));
      readers.push(() => setAttr(button, 'aria-pressed', String(read() === value)));
      return button;
    });
    return h('div', { class: 'design-row' }, h('span', null, label), h('div', { class: 'design-choices', role: 'group', 'aria-label': label }, buttons));
  }

  /** `read` gives null when nothing was picked; `fallback` is what then shows. */
  function colorOf(label, read, fallback, write, resetName) {
    const input = h('input', { type: 'color', 'aria-label': label });
    const reset = h('button', { type: 'button', class: 'link-btn' }, resetName);
    input.addEventListener('input', () => write(input.value));
    reset.addEventListener('click', () => {
      input.focus();
      write(null);
    });
    readers.push(() => {
      const value = (read() ?? fallback()).toLowerCase();
      if (input.value !== value) input.value = value;
      reset.hidden = !resetName || read() === null;
    });
    return row(label, reset, input);
  }

  /** The app's fonts and the person's own, `own`, each written in itself. `inherited` names the choice to follow the rest. */
  function fontOf(own, read, write, inherited) {
    const label = t('Font chữ', 'Font');
    const option = (value, name, family) => {
      const node = h('option', { value }, name);
      if (family) node.style.fontFamily = `'${family}'`;
      return node;
    };
    const select = h(
      'select',
      { 'aria-label': label },
      inherited && option('', inherited),
      own && option(OWN_FONT, t(`${own.name} (của bạn)`, `${own.name} (yours)`)),
      Object.keys(FONTS).map(name => option(name, name, name)),
    );
    select.addEventListener('change', () => write(select.value || null));
    readers.push(() => {
      const value = read() ?? '';
      // A font that was removed: what shows instead is the app's.
      select.value = value === OWN_FONT && !own ? 'Philosopher' : value;
    });
    return row(label, select);
  }

  /** A button that takes a file, one that takes it away again, and a line that says how it went. */
  function fileRow(label, accept, file, opened, names, onSaved) {
    const note = h('small', { role: 'status' }, names.note ?? t('Chỉ lưu trong trình duyệt này, không gửi đi đâu', 'Stays in this browser and is not sent anywhere'));
    const input = h('input', { type: 'file', accept, hidden: true });
    const pick = h('button', { type: 'button', class: 'btn' }, names.pick);
    const remove = h('button', { type: 'button', class: 'btn' }, names.remove);
    const take = async picked => {
      const outcome = await file.set(picked);
      if (outcome !== 'unreadable') onSaved?.(picked);
      // The panel may have been drawn anew by now.
      const line = panel().querySelector(`[data-file="${accept}"] small`);
      if (line && outcome === 'unreadable') line.textContent = names.unreadable;
      if (line && outcome === 'unsaved') line.textContent = t('Trình duyệt không lưu được, tải lại trang sẽ mất', 'The browser could not save this; it is gone after a reload');
    };
    pick.addEventListener('click', () => input.click());
    remove.addEventListener('click', () => void take(null));
    input.addEventListener('change', () => {
      const [picked] = input.files;
      // Emptied, so that picking the same file again counts as a change.
      input.value = '';
      if (picked) void take(picked);
    });
    return h('div', { class: 'design-file', 'data-file': accept }, h('p', null, label, note), opened && !opened.borrowed && remove, pick, input);
  }

  /** For a file of own.js, and what it is now. `note` replaces the line about where the file goes. */
  const pictureRow = (file, opened, note) =>
    fileRow(t('Ảnh nền', 'Background picture'), 'image/*', file, opened, {
      note,
      pick: t('Chọn ảnh…', 'Choose a picture…'),
      remove: t('Bỏ ảnh', 'Remove'),
      unreadable: t('Không mở được ảnh này, hãy thử JPG, PNG hoặc WebP', 'Cannot open this picture; try a JPG, PNG or WebP'),
    });
  const fontRow = (file, opened, onSaved, note) =>
    fileRow(t('Font của bạn', 'Your own font'), FONT_FILES, file, opened, {
      note,
      pick: t('Thêm font…', 'Add a font…'),
      remove: t('Bỏ', 'Remove'),
      unreadable: t('Không mở được font này, hãy thử TTF, OTF hoặc WOFF2', 'Cannot open this font; try a TTF, OTF or WOFF2'),
    }, onSaved);

  return {
    slider, toggle, choices, colorOf, fontOf, pictureRow, fontRow,
    /** Brings every control up to date. */
    refresh() {
      for (const read of readers) read();
    },
    /** Forgets the controls made so far, before new ones take their place. */
    clear() {
      readers = [];
    },
  };
}

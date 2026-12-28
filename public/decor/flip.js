// Flip clock: two large flaps for the time, and below them a small departure board, on which each
// session is a flight and its state is what the last flaps say.

import { h, rebuild, setAttr, setText } from '../common.js';
import { t } from '../i18n.js';
import { resetMark, watchSize } from './kit.js';

const FOLD_MS = 260;

/** One large flap: the upper half falls over and shows the new text on its back. */
class Flap {
  constructor() {
    const half = name => h('div', { class: `flap-half ${name}` }, h('span'));
    this.top = half('flap-top');
    this.bottom = half('flap-bottom');
    this.falling = half('flap-top flap-leaf');
    this.landing = half('flap-bottom flap-leaf');
    this.falling.hidden = this.landing.hidden = true;
    this.node = h('div', { class: 'flap', 'aria-hidden': 'true' }, this.top, this.bottom, this.falling, this.landing);
    this.text = null;
  }

  async set(text, motion) {
    if (text === this.text) return;
    const before = this.text;
    this.text = text;
    if (before === null || !motion) {
      setText(this.top.firstChild, text);
      setText(this.bottom.firstChild, text);
      return;
    }
    setText(this.falling.firstChild, before);
    setText(this.top.firstChild, text);
    setText(this.landing.firstChild, text);
    this.falling.hidden = false;
    await this.falling.animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-90deg)', filter: 'brightness(0.5)' }], { duration: FOLD_MS, easing: 'ease-in' }).finished;
    this.falling.hidden = true;
    this.landing.hidden = false;
    await this.landing.animate([{ transform: 'rotateX(90deg)', filter: 'brightness(0.5)' }, { transform: 'rotateX(0deg)' }], { duration: FOLD_MS, easing: 'ease-out' }).finished;
    this.landing.hidden = true;
    setText(this.bottom.firstChild, text);
  }
}

const LETTERS = 'ABCDEGHIKLMNOPRSTUVXY0123456789';

/** A row of small flaps, one letter each. A changed one leafs through a few letters first. */
class Flaps {
  constructor(length, className) {
    this.cells = Array.from({ length }, () => h('span', { class: 'cell' }));
    this.node = h('span', { class: `cells ${className}` }, this.cells);
    this.text = '';
    this.timer = null;
  }

  set(text, motion) {
    // Without the normalization a Vietnamese letter could be split from its accents.
    const all = [...text.normalize('NFC').toLocaleUpperCase('vi')];
    const letters = all.length > this.cells.length ? [...all.slice(0, this.cells.length - 1), '…'] : all;
    const wanted = letters.join('');
    if (wanted === this.text) return;
    this.text = wanted;
    clearInterval(this.timer);
    const show = (cell, letter) => setText(cell, letter === ' ' ? '' : letter);
    const changed = this.cells.map((cell, i) => ({ cell, letter: letters[i] ?? '', stop: 3 + (i % 4) + Math.floor(i / 3) })).filter(({ cell, letter }) => cell.textContent !== letter.trim());
    if (!motion) {
      for (const { cell, letter } of changed) show(cell, letter);
      return;
    }
    let step = 0;
    this.timer = setInterval(() => {
      step++;
      for (const { cell, letter, stop } of changed) if (step <= stop) show(cell, step === stop ? letter : LETTERS[(step * 7 + stop * 5) % LETTERS.length]);
      if (changed.every(({ stop }) => step >= stop)) clearInterval(this.timer);
    }, 55);
  }
}

/** "100%", and the state in at most this many flaps. */
const CONTEXT_LENGTH = 4;
const STATE_LENGTH = 9;
const stateWord = tone => ({ waiting: t('Chờ bạn', 'Your turn'), busy: t('Đang chạy', 'Running'), idle: t('Đã xong', 'Done'), ended: t('Chưa việc', 'No task') })[tone] ?? t('Không rõ', 'Unknown');

class BoardRow {
  constructor(nameLength) {
    this.name = new Flaps(nameLength, 'cells-name');
    this.context = new Flaps(CONTEXT_LENGTH, 'cells-context');
    this.state = new Flaps(STATE_LENGTH, 'cells-state');
    this.node = h('li', { class: 'board-row' }, h('span', { class: 'lamp' }), this.name.node, this.context.node, this.state.node);
  }

  set({ tone = null, name = '', word = '', context = null }, motion) {
    const full = context ? `${context.percent}%` : '';
    setAttr(this.node, 'data-tone', tone);
    setAttr(this.node, 'data-context', context?.level);
    setAttr(this.node, 'aria-label', word ? `${name}: ${[word, full && `context ${full}`].filter(Boolean).join(', ')}` : name);
    setAttr(this.node, 'aria-hidden', name ? null : 'true');
    this.name.set(name, motion);
    this.context.set(full.padStart(CONTEXT_LENGTH), motion);
    this.state.set(word, motion);
  }
}

const figure = g => h('div', { 'data-level': g.level }, h('dt', null, g.label), h('dd', null, g.percent === null ? '–' : `${g.percent}%`, resetMark(g)));

export function mountFlip(stage) {
  const hours = new Flap();
  const minutes = new Flap();
  const time = h('time', { class: 'flip-clock' }, hours.node, minutes.node);
  const date = h('p', { class: 'flip-date' });
  const pc = h('dl', { class: 'plate from-server' });
  const limits = h('div', { class: 'plate plate-limits from-server' });
  const head = h('p', { class: 'board-head', 'aria-hidden': 'true' });
  const board = h('ul', { class: 'board' });
  const root = h('div', { class: 'flip' }, time, h('div', { class: 'flip-side' }, h('div', { class: 'flip-line' }, date, pc), limits, h('div', { class: 'board-frame from-server' }, head, board)));
  stage.append(root);

  let rows = [];
  let latest = null;

  function fillBoard({ sessions, headline, motion }) {
    // With every session hidden, the clock stands alone.
    board.parentNode.hidden = sessions.length === 0 && !headline;
    head.hidden = sessions.length === 0;
    rebuild(head, null, () => [h('span', null, 'Context')]);
    const shown = sessions.length > rows.length ? rows.length - 1 : sessions.length;
    rows.forEach((row, i) => {
      const s = sessions[i];
      if (i < shown) row.set({ tone: s.tone, name: s.name, word: stateWord(s.tone), context: s.context }, motion);
      else if (i === shown && sessions.length > shown) row.set({ name: t(`+${sessions.length - shown} khác`, `+${sessions.length - shown} more`) }, motion);
      else row.set({ name: i === 0 ? headline : '' }, motion);
    });
  }

  function update(view) {
    latest = view;
    setAttr(time, 'aria-label', `${view.hours}:${view.minutes}`);
    void hours.set(view.hours, view.motion);
    void minutes.set(view.minutes, view.motion);
    setText(date, view.date);
    pc.hidden = view.pc.length === 0;
    rebuild(pc, view.pc, () => view.pc.map(figure));
    limits.hidden = !view.limits;
    rebuild(limits, view.limits, () => (view.limits ? [h('b', null, view.limits.title), h('dl', null, view.limits.gauges.map(figure))] : []));
    fillBoard(view);
  }

  const stopWatching = watchSize(root, (width, height) => {
    const ratio = width / height;
    const [count, nameLength] = ratio < 0.9 ? [5, 14] : ratio > 2.2 ? [4, 22] : [4, 24];
    if (rows.length === count && rows[0].name.cells.length === nameLength) return;
    rows = Array.from({ length: count }, () => new BoardRow(nameLength));
    board.replaceChildren(...rows.map(row => row.node));
    if (latest) fillBoard({ ...latest, motion: false });
  });

  return { update, destroy: stopWatching };
}

// Terminal CRT: a phosphor tube with one colour of light. It is green while nothing needs the
// person, and the whole tube turns amber when a session is waiting for them.

import { h, rebuild, setAttr, setText } from '../common.js';
import { t } from '../i18n.js';
import { watchSize } from './kit.js';

const SPINNER = '|/-\\';
const BLOCKS = 20;

function meter(g) {
  const lit = Math.ceil(((g.percent ?? 0) / 100) * BLOCKS);
  const bar = h('span', { class: 'crt-bar' }, Array.from({ length: BLOCKS }, (_, i) => h('i', { class: i < lit ? 'on' : null })));
  return h('div', { 'data-level': g.level }, h('dt', null, g.label), h('dd', null, bar, h('span', { class: 'crt-percent' }, g.percent === null ? '--' : `${g.percent}%`), g.reset && h('span', { class: 'crt-reset' }, h('span', null, t('đặt lại ', 'resets ')), g.reset)));
}

/** Figures that belong together, in a frame with their name on its edge. */
const framed = (title, gauges) => h('section', { class: 'crt-frame' }, h('h2', null, title), h('dl', null, gauges.map(meter)));

export function mountTerminal(stage) {
  const machine = h('span');
  const date = h('span');
  const clock = h('time', { class: 'crt-clock' });
  const gauges = h('div', { class: 'crt-gauges from-server' });
  const list = h('ul', { class: 'crt-list from-server' });
  const prompt = h('span');
  const text = h(
    'div',
    { class: 'crt-text' },
    h('p', { class: 'crt-top' }, machine, date),
    clock,
    gauges,
    list,
    h('p', { class: 'crt-prompt from-server' }, '> ', prompt, h('span', { class: 'crt-cursor', 'aria-hidden': 'true' })),
  );
  const root = h('div', { class: 'crt' }, text, h('div', { class: 'crt-sweep', 'aria-hidden': 'true' }), h('div', { class: 'crt-glass', 'aria-hidden': 'true' }));
  stage.append(root);

  let room = 4;
  let spinners = [];

  function update(view) {
    setAttr(root, 'data-state', view.state);
    setAttr(root, 'data-motion', String(view.motion));
    setText(machine, view.machine);
    setText(date, view.date);
    setText(clock, `${view.hours}:${view.minutes}:${view.seconds}`);
    rebuild(gauges, [view.pc, view.limits], () => [view.pc.length > 0 && framed('PC', view.pc), view.limits && framed(view.limits.title, view.limits.gauges)]);
    const shown = view.sessions.length > room ? view.sessions.slice(0, room - 1) : view.sessions;
    const more = view.sessions.length - shown.length;
    rebuild(list, [shown, more], () => [
      ...shown.map(s =>
        h(
          'li',
          { 'data-tone': s.tone },
          h('span', { class: 'crt-mark', 'aria-hidden': 'true' }, { waiting: '!', idle: '*', busy: SPINNER[0] }[s.tone] ?? '-'),
          h('span', { class: 'crt-ai' }, s.agentName),
          h('span', { class: 'crt-name' }, s.name),
          h('span', { class: 'crt-model' }, s.model),
          h('span', { class: 'crt-context', 'data-level': s.context?.level }, s.context && `ctx ${s.context.percent}%`),
          h('span', { class: 'crt-state' }, s.label),
          h('span', { class: 'crt-since' }, s.since),
        ),
      ),
      more > 0 && h('li', { class: 'crt-more' }, t(`+ ${more} session khác`, `+ ${more} more sessions`)),
    ]);
    spinners = [...list.querySelectorAll('[data-tone="busy"] .crt-mark')];
    if (view.motion) for (const node of spinners) setText(node, SPINNER[Number(view.seconds) % SPINNER.length]);
    setText(prompt, view.headline);
  }

  const stopWatching = watchSize(root, (width, height) => {
    const ratio = width / height;
    room = ratio < 0.65 ? 5 : 4;
  });

  return { update, destroy: stopWatching };
}

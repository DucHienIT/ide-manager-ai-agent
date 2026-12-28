// What the themes share: a frame loop that can be slow or stopped, randomness that comes out the
// same every time, and the plain lists of sessions and figures that most of them only style.

import { h, rebuild } from '../common.js';
import { t } from '../i18n.js';

/**
 * Calls `draw` with the time in seconds, at most `fps` times a second while `run(true)`. The page
 * stays on all day beside other work, perhaps a game, so a theme asks for as few as it can.
 */
export function animator(fps, draw) {
  let frame = 0;
  let last = 0;
  const step = now => {
    frame = requestAnimationFrame(step);
    // A little early is fine; waiting for the next refresh would halve the rate.
    if (now - last < 1000 / fps - 4) return;
    last = now;
    draw(now / 1000);
  };
  return {
    run(on) {
      if (on === Boolean(frame)) return;
      if (on) {
        frame = requestAnimationFrame(step);
      } else {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    },
    /** One picture now, whether running or not. */
    once: () => draw(performance.now() / 1000),
  };
}

/** Numbers from 0 to 1, always the same ones for the same seed: a skyline must survive a resize. */
export function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** Calls `onSize(width, height)` now and whenever the element's size changes. Returns how to stop. */
export function watchSize(element, onSize) {
  const observer = new ResizeObserver(() => onSize(element.clientWidth, element.clientHeight));
  observer.observe(element);
  onSize(element.clientWidth, element.clientHeight);
  return () => observer.disconnect();
}

const SVG_NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attributes, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.append(...children);
  return node;
}

/** When a usage limit starts over: a round arrow and the time. Null when that is not known. */
export function resetMark({ reset }) {
  if (!reset) return null;
  return h('span', { class: 'reset-at' }, svg('svg', { 'aria-hidden': 'true' }, svg('use', { href: '#i-reset' })), h('span', { class: 'sr-only' }, t('đặt lại lúc ', 'resets at ')), reset);
}

/** A session's model and how full its context is, on one line. A narrow screen leaves out the model. */
export const aboutModel = ({ model, context }) =>
  (model || context) &&
  h('small', { class: 'about-model', 'data-level': context?.level }, model && h('i', null, model), context && h('b', null, `ctx ${context.percent}%`));

export const percentText = ({ percent }) => (percent === null ? '–' : `${percent}%`);

/** As many sessions as there is room for. When some are left over, the last place says how many. */
export function fit(sessions, room) {
  const shown = sessions.length > room ? sessions.slice(0, Math.max(1, room - 1)) : sessions;
  return { shown, more: sessions.length - shown.length };
}
export const moreSessions = n => t(`+${n} session khác`, `+${n} more sessions`);

/** Fills a `ul.s-list`: a line per session (two with the class `s-two`), or the headline when there is none. `mark` draws what stands in front. */
export function sessionList(list, { sessions, headline }, room, mark) {
  const { shown, more } = fit(sessions, room);
  rebuild(list, [shown, more, headline], () => [
    ...shown.map((s, i) =>
      h(
        'li',
        { 'data-tone': s.tone },
        h('span', { class: 's-mark', 'aria-hidden': 'true' }, mark(s, i)),
        h('div', { class: 's-row' }, h('span', { class: 's-name' }, s.name), h('span', { class: 's-since' }, s.since)),
        h('div', { class: 's-row' }, h('span', { class: 's-state' }, s.label), h('span', { class: 's-about' }, aboutModel(s))),
      ),
    ),
    more > 0 && h('li', { class: 's-line s-more' }, moreSessions(more)),
    shown.length === 0 && headline && h('li', { class: 's-line' }, headline),
  ]);
}

/** Figures that belong together: their name, then a bar, a percentage and perhaps a reset time for each. */
export function gaugeGroup(title, gauges) {
  const line = g => {
    const fill = h('i');
    fill.style.width = `${g.percent ?? 0}%`;
    return h('div', { 'data-level': g.level }, h('dt', null, g.label), h('dd', null, h('span', { class: 'g-bar' }, fill), h('b', null, percentText(g)), resetMark(g)));
  };
  return h('section', { class: 'g-group' }, h('h2', null, title), h('dl', { class: 'g-list' }, gauges.map(line)));
}

/** CPU and RAM in one group, the usage limits in another. */
export function gaugeGroups(node, { pc, limits }) {
  rebuild(node, [pc, limits], () => [pc.length > 0 && gaugeGroup('PC', pc), limits && gaugeGroup(limits.title, limits.gauges)]);
}

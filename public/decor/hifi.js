// Hi-fi: the front of a stereo. CPU and RAM are its two needle meters, and in the black glass above
// them the sessions are the tracks: playing, paused until the person comes, or stopped.

import { h, rebuild, setAttr, setText } from '../common.js';
import { gaugeGroup, percentText, sessionList, svg } from './kit.js';

const SHAPES = { busy: 'M3 1.5l11 6.5-11 6.5z', waiting: 'M2.5 2h4v12h-4zM9.5 2h4v12h-4z', idle: 'M2.5 2.5h11v11h-11z' };
const shape = tone => svg('svg', { viewBox: '0 0 16 16' }, svg('path', { d: SHAPES[tone] ?? 'M2 7h12v2H2z', fill: 'currentColor' }));

/** The needle swings this far to each side, in degrees. */
const SWING = 47;
const CENTRE = [100, 118];
const point = (percent, radius) => {
  const angle = ((percent / 50 - 1) * SWING * Math.PI) / 180;
  return [CENTRE[0] + radius * Math.sin(angle), CENTRE[1] - radius * Math.cos(angle)].map(n => n.toFixed(1));
};

class Meter {
  constructor(name) {
    const arc = (from, to, radius) => `M${point(from, radius)}A${radius} ${radius} 0 0 1 ${point(to, radius)}`;
    const ticks = Array.from({ length: 21 }, (_, i) => `M${point(i * 5, 84)}L${point(i * 5, i % 4 ? 89 : 94)}`).join('');
    const numbers = [0, 20, 40, 60, 80, 100].map(n => {
      const [x, y] = point(n, 100);
      const text = svg('text', { x, y });
      text.append(String(n));
      return text;
    });
    this.needle = svg('path', { class: 'vu-needle', d: `M100 118V${118 - 92}` });
    const face = svg('svg', { viewBox: '0 0 200 100', 'aria-hidden': 'true' }, svg('path', { class: 'vu-scale', d: arc(0, 90, 84) + ticks }), svg('path', { class: 'vu-red', d: arc(90, 100, 84) }), ...numbers, this.needle);
    this.value = h('dd');
    this.node = h('div', { class: 'vu' }, face, h('dt', null, name), this.value);
  }

  set(gauge) {
    setText(this.value, percentText(gauge));
    setAttr(this.node, 'data-level', gauge.level);
    this.needle.style.transform = `rotate(${((gauge.percent ?? 0) / 50 - 1) * SWING}deg)`;
  }
}

export function mountHifi(stage) {
  const clock = h('time', { class: 'hifi-clock' });
  const date = h('p', { class: 'hifi-date' });
  const list = h('ul', { class: 's-list s-two from-server' });
  const limits = h('div', { class: 'hifi-limits from-server' });
  const meters = { cpu: new Meter('CPU'), ram: new Meter('RAM') };
  const pair = h('dl', { class: 'vu-pair from-server' }, meters.cpu.node, meters.ram.node);
  const root = h('div', { class: 'hifi' }, h('div', { class: 'hifi-glass' }, h('div', { class: 'hifi-time' }, clock, date), list), h('div', { class: 'hifi-deck' }, pair, limits));
  stage.append(root);

  const ROOM = 4;

  function update(view) {
    setAttr(root, 'data-motion', String(view.motion));
    setText(clock, `${view.hours}:${view.minutes}`);
    setText(date, view.date);
    pair.hidden = view.pc.length === 0;
    for (const gauge of view.pc) meters[gauge.id].set(gauge);
    limits.hidden = !view.limits;
    rebuild(limits, view.limits, () => [view.limits && gaugeGroup(view.limits.title, view.limits.gauges)]);
    sessionList(list, view, ROOM, s => shape(s.tone));
  }

  return { update, destroy() {} };
}

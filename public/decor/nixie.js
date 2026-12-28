// Nixie tubes: every digit is a glowing wire in a glass tube, in front of the nine that are off.
// The figures are bar tubes, and each session has a small neon lamp.

import { h, setAttr, setText } from '../common.js';
import { gaugeGroups, sessionList } from './kit.js';

class Tube {
  constructor() {
    this.lit = h('span', { class: 'tube-digit' });
    // Of the wires behind, a few are enough to look like all of them.
    const dark = [...'3068'].map(digit => h('span', { class: 'tube-digit tube-dark' }, digit));
    this.node = h('span', { class: 'tube', 'aria-hidden': 'true' }, dark, this.lit);
  }

  set(digit, motion) {
    if (this.lit.textContent === digit) return;
    setText(this.lit, digit);
    if (motion) this.lit.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
  }
}

export function mountNixie(stage) {
  const tubes = Array.from({ length: 6 }, () => new Tube());
  const pair = (i, name) => h('span', { class: `tube-pair ${name}` }, tubes[i].node, tubes[i + 1].node);
  const colon = name => h('span', { class: `tube-colon ${name}`, 'aria-hidden': 'true' });
  const clock = h('time', { class: 'nixie-clock' }, pair(0, ''), colon(''), pair(2, ''), colon('tube-seconds'), pair(4, 'tube-seconds'));
  const date = h('p', { class: 'nixie-date' });
  const gauges = h('div', { class: 'nixie-gauges from-server' });
  const list = h('ul', { class: 's-list s-two from-server' });
  const root = h('div', { class: 'nixie' }, h('div', { class: 'nixie-shelf' }, clock, date), h('div', { class: 'nixie-low' }, gauges, list));
  stage.append(root);

  const ROOM = 4;

  function update(view) {
    setAttr(root, 'data-motion', String(view.motion));
    setAttr(clock, 'aria-label', `${view.hours}:${view.minutes}`);
    [...`${view.hours}${view.minutes}${view.seconds}`].forEach((digit, i) => tubes[i].set(digit, view.motion));
    setText(date, view.date);
    gaugeGroups(gauges, view);
    sessionList(list, view, ROOM, () => h('i', { class: 'neon-lamp' }));
  }

  return { update, destroy() {} };
}

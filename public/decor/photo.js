// Your picture: one from this device fills the screen, or a plain night sky until one is picked. The
// text keeps to the upper corners and the bottom, away from the middle. White petals drift across.

import { h, setAttr, setText } from '../common.js';
import { animator, gaugeGroups, random, sessionList, watchSize } from './kit.js';
import { watchPicture } from './picture.js';

const PETALS = 16;
const TURN = Math.PI * 2;

export function mountPhoto(stage) {
  const clock = h('time', { class: 'photo-clock' });
  const date = h('p', { class: 'photo-date' });
  const headline = h('p', { class: 'photo-headline from-server' });
  const gauges = h('div', { class: 'photo-gauges from-server' });
  const list = h('ul', { class: 's-list s-two photo-sessions from-server' });
  const canvas = h('canvas', { class: 'photo-petals', 'aria-hidden': 'true' });
  const art = h('div', { class: 'photo-art', 'aria-hidden': 'true' });
  const root = h('div', { class: 'photo' }, art, canvas, h('div', { class: 'photo-time' }, clock, date, headline), gauges, list);
  stage.append(root);

  const ROOM = 4;
  const next = random(7);
  const petals = Array.from({ length: PETALS }, () => ({ x: next(), y: next(), depth: 0.4 + next() * 0.6, phase: next() * TURN }));
  let motion = false;
  let width = 0;
  let height = 0;

  const frames = animator(20, now => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#e4eef4';
    for (const { x, y, depth, phase } of petals) {
      const size = height * 0.012 * depth;
      // Slowly to the left and down; out at one side, in again at the other.
      const across = (((x - now * 0.012 * depth) % 1) + 1) % 1;
      const down = (y + now * 0.009 * depth) % 1;
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.45 * depth;
      ctx.translate(across * (width + size * 4) - size * 2, down * (height + size * 4) - size * 2 + Math.sin(now * 0.5 + phase) * size * 2);
      ctx.rotate(phase + now * 0.35 * depth);
      // Seen from the side as it turns over.
      ctx.scale(1, 0.25 + 0.3 * Math.abs(Math.sin(now * 0.6 + phase)));
      ctx.beginPath();
      ctx.moveTo(-size, 0);
      ctx.quadraticCurveTo(0, -size * 1.3, size, 0);
      ctx.quadraticCurveTo(0, size * 0.9, -size, 0);
      ctx.fill();
      ctx.restore();
    }
  });

  const stopWatching = watchSize(root, (w, h) => {
    [width, height] = [w, h];
    canvas.width = w;
    canvas.height = h;
    if (!motion) frames.once();
  });

  const stopPicture = watchPicture(url => {
    art.style.backgroundImage = url ? `url("${url}")` : '';
  });

  return {
    update(view) {
      motion = view.motion;
      setAttr(root, 'data-state', view.state);
      setText(clock, `${view.hours}:${view.minutes}`);
      setText(date, view.date);
      setText(headline, view.headline);
      gaugeGroups(gauges, view);
      gauges.hidden = view.pc.length === 0 && !view.limits;
      sessionList(list, view, ROOM, () => '');
      // The headline already says that there is none.
      list.hidden = view.sessions.length === 0;
      frames.run(motion);
    },
    destroy() {
      frames.run(false);
      stopWatching();
      stopPicture();
    },
  };
}

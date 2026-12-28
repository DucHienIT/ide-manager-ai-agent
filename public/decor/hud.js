// Cyberpunk HUD: the time on a slab of signal yellow, CPU and RAM as curves over the last minutes,
// and a radar on which each session is a target. The nearer it is to the centre, the fuller its context.

import { h, rebuild, setAttr, setText } from '../common.js';
import { t } from '../i18n.js';
import { animator, fit, gaugeGroup, percentText, sessionList, svg, watchSize } from './kit.js';

const TONES = { waiting: '#ff4155', busy: '#38e1ff', idle: '#7dffb0', ended: '#7d8394', unknown: '#7d8394' };
const TURN = Math.PI * 2;
/** Seconds for one sweep of the radar. */
const SWEEP = 6;
const TREND_POINTS = 90;

/** A figure with its curve; new values come in from the right. */
class Trend {
  constructor(name) {
    this.area = svg('path', { class: 'hud-area' });
    this.line = svg('path', { class: 'hud-line' });
    this.value = h('dd');
    this.node = h('div', { class: 'hud-trend' }, svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, this.area, this.line), h('dt', null, name), this.value);
  }

  set(gauge, values) {
    setText(this.value, percentText(gauge));
    setAttr(this.node, 'data-level', gauge.level);
    const start = TREND_POINTS - values.length;
    const points = values.map((v, i) => `${(((start + i) / (TREND_POINTS - 1)) * 100).toFixed(2)} ${(97 - v * 0.94).toFixed(1)}`);
    const line = points.length > 1 ? `M${points.join('L')}` : '';
    setAttr(this.line, 'd', line);
    setAttr(this.area, 'd', line && `${line}V100H${points[0].split(' ')[0]}Z`);
  }
}

export function mountHud(stage) {
  const clock = h('time', { class: 'hud-clock' });
  const seconds = h('span', { class: 'hud-seconds', 'aria-hidden': 'true' });
  const date = h('p', { class: 'hud-date' });
  const headline = h('p', { class: 'hud-headline from-server' });
  const trends = { cpu: new Trend('CPU'), ram: new Trend('RAM') };
  const pc = h('section', { class: 'hud-panel hud-pc from-server' }, h('h2', null, 'PC'), h('dl', null, trends.cpu.node, trends.ram.node));
  const limits = h('div', { class: 'hud-panel hud-limits from-server' });
  const list = h('ul', { class: 's-list s-two' });
  const radar = h('canvas', { 'aria-hidden': 'true' });
  const targets = h('section', { class: 'hud-panel hud-targets from-server' }, h('h2', null, t('Session', 'Sessions')), list, h('div', { class: 'hud-scope' }, radar));
  const root = h('div', { class: 'hud' }, h('div', { class: 'hud-top' }, h('div', { class: 'hud-slab' }, clock, seconds), h('div', { class: 'hud-side' }, date, headline)), pc, limits, targets);
  stage.append(root);

  const ROOM = 4;
  let view = null;
  let size = 0;

  const frames = animator(20, now => {
    if (!view || !size) return;
    const ctx = radar.getContext('2d');
    const c = size / 2;
    const r = c * 0.96;
    ctx.clearRect(0, 0, size, size);
    ctx.lineWidth = Math.max(1, size * 0.004);
    ctx.strokeStyle = 'rgba(243, 230, 0, 0.4)';
    for (const part of [1, 0.66, 0.33]) {
      ctx.beginPath();
      ctx.arc(c, c, r * part, 0, TURN);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(c - r, c);
    ctx.lineTo(c + r, c);
    ctx.moveTo(c, c - r);
    ctx.lineTo(c, c + r);
    ctx.stroke();
    const sweep = view.motion ? ((now % SWEEP) / SWEEP) * TURN : null;
    if (sweep !== null) {
      const beam = ctx.createConicGradient(sweep, c, c);
      beam.addColorStop(0, 'rgba(243, 230, 0, 0)');
      beam.addColorStop(0.8, 'rgba(243, 230, 0, 0)');
      beam.addColorStop(1, 'rgba(243, 230, 0, 0.42)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.arc(c, c, r, 0, TURN);
      ctx.fill();
    }
    fit(view.sessions, ROOM).shown.forEach((s, i) => {
      const angle = i * 1.75 + 0.6;
      const away = r * (0.86 - 0.62 * ((s.context?.percent ?? 0) / 100));
      const [x, y] = [c + Math.cos(angle) * away, c + Math.sin(angle) * away];
      // Brightest right after the beam went over it.
      const since = sweep === null ? 0 : (((sweep - angle) % TURN) + TURN) % TURN / TURN;
      ctx.globalAlpha = 1 - since * 0.45;
      ctx.fillStyle = ctx.strokeStyle = TONES[s.tone];
      const half = size * 0.026;
      if (s.tone === 'waiting') {
        ctx.beginPath();
        ctx.moveTo(x, y - half * 1.4);
        ctx.lineTo(x + half * 1.3, y + half);
        ctx.lineTo(x - half * 1.3, y + half);
        ctx.fill();
        ctx.lineWidth = size * 0.007;
        ctx.strokeRect(x - half * 2.2, y - half * 2.3, half * 4.4, half * 4.4);
      } else if (s.tone === 'busy') {
        ctx.fillRect(x - half, y - half, half * 2, half * 2);
      } else {
        ctx.lineWidth = size * 0.009;
        ctx.strokeRect(x - half, y - half, half * 2, half * 2);
      }
      ctx.globalAlpha = 1;
      ctx.font = `600 ${size * 0.066}px 'Chakra Petch', sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = x > size * 0.8 ? 'right' : 'left';
      ctx.fillText(String(i + 1), x + half * (x > size * 0.8 ? -2.8 : 2.8), y);
    });
  });

  function update(next) {
    view = next;
    setAttr(root, 'data-motion', String(view.motion));
    setAttr(root, 'data-state', view.state);
    setText(clock, `${view.hours}:${view.minutes}`);
    setText(seconds, view.seconds);
    setText(date, view.date);
    setText(headline, view.headline);
    pc.hidden = view.pc.length === 0;
    for (const gauge of view.pc) trends[gauge.id].set(gauge, view.trend[gauge.id]);
    limits.hidden = !view.limits;
    rebuild(limits, view.limits, () => [view.limits && gaugeGroup(view.limits.title, view.limits.gauges)]);
    sessionList(list, view, ROOM, (_, i) => String(i + 1));
    targets.hidden = view.sessions.length === 0;
    if (view.motion) frames.run(true);
    else {
      frames.run(false);
      frames.once();
    }
  }

  const stopWatching = watchSize(radar.parentNode, (width, height) => {
    size = Math.round(Math.min(width, height));
    const sharpness = Math.min(devicePixelRatio, 2);
    radar.width = radar.height = Math.round(size * sharpness);
    radar.style.width = radar.style.height = `${size}px`;
    radar.getContext('2d').setTransform(sharpness, 0, 0, sharpness, 0, 0);
    if (view && !view.motion) frames.once();
  });
  return {
    update,
    destroy() {
      frames.run(false);
      stopWatching();
    },
  };
}

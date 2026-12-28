// Lantern street: an old riverside town at night. Each session is a silk lantern on the line across
// the street: lit and swaying while it runs, swinging hard when it waits, and burnt low when it is
// done. The river below carries the figures, and mirrors the lights.

import { h, rebuild, setText } from '../common.js';
import { aboutModel, animator, fit, gaugeGroups, moreSessions, random, watchSize } from './kit.js';

/** Silk in the colours of the lantern shops: the lit middle, the body, the shade at the rim. */
const SILKS = [
  ['#ffd9a0', '#e8402c', '#8c1713'],
  ['#fff2b8', '#eda420', '#96560a'],
  ['#d5fbe6', '#2ea57d', '#0f5142'],
  ['#fbd7ff', '#b04cc0', '#571b66'],
  ['#d3ecff', '#3d86d8', '#173f7c'],
];
/** How brightly a lantern burns, and how far it swings, in radians. */
const LIGHT = { waiting: 1, busy: 0.85, idle: 0.3, ended: 0.18, unknown: 0.18 };
const SWING = { waiting: 0.2, busy: 0.045 };
const TURN = Math.PI * 2;

/** Everything but the lanterns: sky, moon, the houses with their lights, and the river. */
function drawTown(ctx, { width, height, river, unit, moon }) {
  const next = random(5);
  const sky = ctx.createLinearGradient(0, 0, 0, river);
  for (const [at, colour] of [[0, '#0d1030'], [0.55, '#2a1c4e'], [1, '#6a3150']]) sky.addColorStop(at, colour);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, river);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(255, 240, 215, ${0.15 + next() * 0.5})`;
    ctx.fillRect(next() * width, next() * river * 0.6, unit * 0.22, unit * 0.22);
  }
  const halo = ctx.createRadialGradient(moon.x, moon.y, 0, moon.x, moon.y, unit * 22);
  halo.addColorStop(0, 'rgba(255, 236, 190, 0.38)');
  halo.addColorStop(1, 'rgba(255, 236, 190, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, river);
  ctx.fillStyle = '#fdeec8';
  ctx.beginPath();
  ctx.arc(moon.x, moon.y, unit * 4.6, 0, TURN);
  ctx.fill();

  // Low houses with tiled roofs, a darker row in front.
  for (const [wall, roof, base, light] of [['#33204a', '#1d1534', 23, 0.35], ['#4a2738', '#1a1026', 15, 0.75]]) {
    let x = -next() * unit * 10;
    while (x < width) {
      const wide = unit * (15 + next() * 11);
      const top = river - unit * (base + next() * 5);
      ctx.fillStyle = wall;
      ctx.fillRect(x, top, wide, river - top);
      ctx.fillStyle = roof;
      ctx.beginPath();
      ctx.moveTo(x - unit * 1.8, top + unit * 0.8);
      ctx.quadraticCurveTo(x + unit * 2.4, top - unit, x + unit * 4, top - unit * 4.6);
      ctx.lineTo(x + wide - unit * 4, top - unit * 4.6);
      ctx.quadraticCurveTo(x + wide - unit * 2.4, top - unit, x + wide + unit * 1.8, top + unit * 0.8);
      ctx.fill();
      const doors = Math.max(2, Math.floor(wide / (unit * 5)));
      for (let i = 0; i < doors; i++) {
        const lit = next() < light;
        ctx.fillStyle = lit ? `rgba(255, ${176 + Math.floor(next() * 40)}, 96, ${0.55 + next() * 0.4})` : 'rgba(10, 6, 20, 0.5)';
        const dw = (wide / doors) * 0.52;
        const dx = x + (wide / doors) * (i + 0.24);
        const dy = top + unit * 3.4;
        ctx.fillRect(dx, dy, dw, unit * 6);
        ctx.fillStyle = wall;
        ctx.fillRect(dx + dw * 0.46, dy, dw * 0.08, unit * 6);
        ctx.fillRect(dx, dy + unit * 2, dw, unit * 0.3);
      }
      x += wide + unit * 0.6;
    }
  }

  const water = ctx.createLinearGradient(0, river, 0, height);
  for (const [at, colour] of [[0, '#4d2846'], [0.25, '#251a40'], [1, '#0a0b20']]) water.addColorStop(at, colour);
  ctx.fillStyle = water;
  ctx.fillRect(0, river, width, height - river);
  ctx.fillStyle = '#120b1c';
  ctx.fillRect(0, river - unit * 0.7, width, unit * 1.2);
  // Light from the windows, broken by small waves.
  for (let i = 0; i < width / (unit * 0.9); i++) {
    const depth = next() ** 1.8;
    ctx.fillStyle = `rgba(255, ${170 + Math.floor(next() * 50)}, 110, ${0.3 * (1 - depth)})`;
    ctx.fillRect(next() * width, river + unit + depth * (height - river), unit * (1 + next() * 4), unit * 0.28);
  }
}

function drawLantern(ctx, { x, y, line, size, silk: [middle, body, rim], tone }, angle, flicker) {
  const light = LIGHT[tone] * flicker;
  ctx.save();
  ctx.translate(x, line);
  ctx.rotate(angle);
  ctx.translate(0, y - line);
  if (light > 0.25) {
    const glow = ctx.createRadialGradient(0, 0, size * 0.4, 0, 0, size * 2.5);
    glow.addColorStop(0, body);
    glow.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.42 * light;
    ctx.fillStyle = glow;
    ctx.fillRect(-size * 2.5, -size * 2.5, size * 5, size * 5);
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = '#1a0f14';
  ctx.lineWidth = size * 0.045;
  ctx.beginPath();
  ctx.moveTo(0, line - y);
  ctx.lineTo(0, -size * 0.8);
  ctx.stroke();
  const wide = size * 1.12;
  const high = size * 0.86;
  const shade = ctx.createRadialGradient(0, size * 0.1, 0, 0, 0, wide);
  for (const [at, colour] of [[0, middle], [0.5, body], [1, rim]]) shade.addColorStop(at, colour);
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.ellipse(0, 0, wide, high, 0, 0, TURN);
  ctx.fill();
  // What does not burn is only its silk in the dark.
  ctx.fillStyle = `rgba(16, 9, 26, ${0.78 * (1 - light)})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(40, 12, 10, 0.4)';
  ctx.lineWidth = size * 0.028;
  for (const part of [0.3, 0.64, 0.9]) {
    ctx.beginPath();
    ctx.ellipse(0, 0, wide * part, high, 0, 0, TURN);
    ctx.stroke();
  }
  ctx.fillStyle = '#2a1517';
  for (const side of [-1, 1]) ctx.fillRect(-size * 0.4, side * high - size * 0.09, size * 0.8, size * 0.18);
  ctx.strokeStyle = body;
  ctx.globalAlpha = 0.35 + 0.65 * light;
  ctx.lineWidth = size * 0.05;
  for (const dx of [-0.14, 0, 0.14]) {
    ctx.beginPath();
    ctx.moveTo(dx * size, high + size * 0.09);
    ctx.lineTo(dx * size * 1.5, high + size * (0.62 - Math.abs(dx)));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (tone === 'waiting') {
    ctx.fillStyle = '#3a0d05';
    ctx.font = `700 ${size * 1.25}px 'Philosopher', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 0, size * 0.04);
  }
  ctx.restore();
}

export function mountLantern(stage) {
  const canvas = h('canvas', { class: 'lantern-canvas', 'aria-hidden': 'true' });
  const clock = h('time', { class: 'lantern-clock' });
  const date = h('p', { class: 'lantern-date' });
  const gauges = h('div', { class: 'lantern-gauges from-server' });
  const names = h('ul', { class: 'lantern-names from-server' });
  const root = h('div', { class: 'lantern' }, canvas, h('div', { class: 'lantern-time' }, clock, date), names, gauges);
  stage.append(root);

  let scene = null;
  let view = null;
  let town = null;
  let lanterns = [];

  /** The rope hangs a little between its two ends. */
  const ropeAt = x => {
    const part = (x - scene.from) / (scene.to - scene.from);
    return scene.rope + scene.sag * 4 * part * (1 - part);
  };

  const frames = animator(24, now => {
    if (!scene || !town) return;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(town, 0, 0, scene.width, scene.height);
    ctx.strokeStyle = '#120a18';
    ctx.lineWidth = scene.unit * 0.35;
    ctx.beginPath();
    ctx.moveTo(scene.from, scene.rope);
    ctx.quadraticCurveTo((scene.from + scene.to) / 2, scene.rope + scene.sag * 2, scene.to, scene.rope);
    ctx.stroke();
    lanterns.forEach((lantern, i) => {
      const { tone, x, size, silk } = lantern;
      const motion = view.motion;
      const pace = tone === 'waiting' ? 3.4 : 1.1;
      const angle = motion ? (SWING[tone] ?? 0.012) * Math.sin(now * pace + i * 1.9) : tone === 'waiting' ? 0.12 : 0;
      const flicker = motion && LIGHT[tone] > 0.5 ? 0.95 + 0.05 * Math.sin(now * 5.3 + i * 2) * Math.sin(now * 3.1 + i) : 1;
      // Its light on the water, in strokes that wander.
      for (let k = 0; k < 9; k++) {
        const y = scene.river + scene.unit * (2 + k * 2.4);
        const wide = size * (1.5 - k * 0.1) * (0.8 + 0.2 * Math.sin(now * (motion ? 1.3 : 0) + k * 1.7 + i));
        ctx.globalAlpha = 0.34 * LIGHT[tone] * flicker * (1 - k / 9);
        ctx.fillStyle = silk[1];
        ctx.fillRect(x - wide / 2 + size * 0.22 * Math.sin(now * (motion ? 0.9 : 0) + k * 2.3), y, wide, scene.unit * 0.55);
      }
      ctx.globalAlpha = 1;
      drawLantern(ctx, lantern, angle, flicker);
    });
  });

  function update(next) {
    view = next;
    setText(clock, `${view.hours}:${view.minutes}`);
    setText(date, view.date);
    gaugeGroups(gauges, view);
    if (!scene) return;
    const { shown, more } = fit(view.sessions, scene.room);
    const columns = shown.length + (more > 0 ? 1 : 0);
    // The lanterns keep away from the edges of the screen, the rope does not.
    const step = (scene.to - scene.from - scene.pad * 2) / Math.max(1, columns);
    lanterns = shown.map((s, i) => {
      const x = scene.from + scene.pad + (i + 0.5) * step;
      const line = ropeAt(x);
      return { x, line, y: line + scene.size * 1.35, size: scene.size, silk: SILKS[i % SILKS.length], tone: s.tone };
    });
    names.style.setProperty('--lanterns', String(Math.max(1, columns)));
    rebuild(names, [shown, more, view.headline], () => [
      ...shown.map(s => h('li', { 'data-tone': s.tone }, h('strong', null, s.name), h('span', null, s.label, s.since && h('i', { class: 'since' }, ` · ${s.since}`)), aboutModel(s))),
      more > 0 && h('li', null, h('strong', null, moreSessions(more))),
      shown.length === 0 && view.headline && h('li', null, h('strong', null, view.headline)),
    ]);
    if (view.motion) frames.run(true);
    else {
      frames.run(false);
      frames.once();
    }
  }

  const stopWatching = watchSize(root, (width, height) => {
    if (!width || !height) return;
    const ratio = width / height;
    const unit = (ratio < 0.9 ? Math.min(height, width * 1.5) : height) / 100;
    const sharpness = Math.min(devicePixelRatio, Math.max(1, 1920 / width));
    scene =
      ratio < 0.9
        ? { room: 3, from: 0, to: width, rope: height * 0.27, sag: height * 0.02, size: Math.min(width * 0.095, height * 0.06), river: height * 0.68, moon: { x: width * 0.92, y: height * 0.05 } }
        : ratio > 2.2
          ? { room: 5, from: width * 0.37, to: width, rope: height * 0.05, sag: height * 0.07, size: height * 0.105, river: height * 0.72, moon: { x: width * 0.33, y: height * 0.15 } }
          : { room: 5, from: 0, to: width, rope: height * 0.31, sag: height * 0.05, size: height * 0.068, river: height * 0.74, moon: { x: width * 0.86, y: height * 0.15 } };
    Object.assign(scene, { width, height, unit, pad: width * 0.018 });
    canvas.width = Math.round(width * sharpness);
    canvas.height = Math.round(height * sharpness);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.getContext('2d').setTransform(sharpness, 0, 0, sharpness, 0, 0);
    town = new OffscreenCanvas(canvas.width, canvas.height);
    const ctx = town.getContext('2d');
    ctx.setTransform(sharpness, 0, 0, sharpness, 0, 0);
    drawTown(ctx, scene);
    names.style.left = `${scene.from + scene.pad}px`;
    names.style.right = `${width - scene.to + scene.pad}px`;
    names.style.top = `${scene.rope + scene.sag + scene.size * 3}px`;
    if (view) update(view);
  });
  return {
    update,
    destroy() {
      frames.run(false);
      stopWatching();
    },
  };
}

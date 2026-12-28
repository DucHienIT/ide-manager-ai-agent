// Synthwave: the sun over a neon grid. The scenery is the data too. Each session is a lane on
// the road to the horizon, with traffic on it while the session runs, and the sun goes down as the
// tightest usage limit fills up.

import { h, rebuild, setAttr, setText } from '../common.js';
import { t } from '../i18n.js';
import { aboutModel, animator, random, resetMark, svg, watchSize } from './kit.js';

const TONES = { waiting: '#ffb84d', busy: '#4fe3ff', idle: '#5affb4', ended: '#a596d6', unknown: '#a596d6' };
const GRID = '#d44cff';
/** Grid cells that pass by in a second. */
const SPEED = 0.6;
/** From here on, rows of the grid are too close together to tell apart. */
const FAR = 26;

// Three quarters of a circle, open at the bottom like the dial of a car.
const arc = (className, percent) => svg('path', { class: className, d: 'M 21.7 78.3 A 40 40 0 1 1 78.3 78.3', pathLength: 100, 'stroke-dasharray': `${percent} 200` });

function dial(gauge) {
  const picture = svg('svg', { viewBox: '0 0 100 92', 'aria-hidden': 'true' }, arc('dial-track', 100));
  if (gauge.percent) picture.append(arc('dial-fill', gauge.percent));
  return h('div', { class: 'dial', 'data-level': gauge.level }, picture, h('dt', null, gauge.label, resetMark(gauge)), h('dd', null, gauge.percent === null ? '–' : String(gauge.percent), h('small', null, '%')));
}

/** Figures that belong together, in a frame with their name on its edge. */
const framed = (title, gauges) => h('section', { class: 'neon-frame' }, h('h2', null, title), h('dl', null, gauges.map(dial)));

function drawSky(ctx, { width, height, horizon, sunX, sunRadius }, sunk) {
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  for (const [at, colour] of [[0, '#06030f'], [0.45, '#170a36'], [0.8, '#4a1161'], [1, '#a81f78']]) sky.addColorStop(at, colour);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, horizon);
  const ground = ctx.createLinearGradient(0, horizon, 0, horizon + (height - horizon) * 0.35);
  for (const [at, colour] of [[0, '#c93fd0'], [0.12, '#6b1f86'], [0.45, '#22093f'], [1, '#0a0418']]) ground.addColorStop(at, colour);
  ctx.fillStyle = ground;
  ctx.fillRect(0, horizon, width, height - horizon);

  const next = random(7);
  for (let i = 0; i < 130; i++) {
    const y = next() ** 1.6 * horizon * 0.85;
    ctx.fillStyle = `rgba(255, 235, 255, ${(0.25 + next() * 0.6) * (1 - y / horizon)})`;
    const size = next() > 0.85 ? 2 : 1;
    ctx.fillRect(Math.round(next() * width), Math.round(y), size, size);
  }

  // The sun is cut into slats on a canvas of its own, so that the sky shows between them.
  const sunY = horizon - sunRadius * (0.8 - 1.45 * sunk);
  const size = Math.ceil(sunRadius * 2);
  const sun = new OffscreenCanvas(size, size);
  const sctx = sun.getContext('2d');
  const glow = sctx.createLinearGradient(0, 0, 0, size);
  for (const [at, colour] of [[0, '#ffe45c'], [0.45, '#ff9a4d'], [0.75, '#ff4f8b'], [1, '#e0309a']]) glow.addColorStop(at, colour);
  sctx.fillStyle = glow;
  sctx.beginPath();
  sctx.arc(sunRadius, sunRadius, sunRadius, 0, Math.PI * 2);
  sctx.fill();
  sctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 8; i++) sctx.fillRect(0, size * (0.42 + i * 0.075), size, size * (0.006 + i * 0.0052));

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, horizon);
  ctx.clip();
  const halo = ctx.createRadialGradient(sunX, sunY, sunRadius * 0.7, sunX, sunY, sunRadius * 2.3);
  halo.addColorStop(0, 'rgba(255, 79, 139, 0.5)');
  halo.addColorStop(1, 'rgba(255, 79, 139, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, horizon);
  ctx.drawImage(sun, sunX - sunRadius, sunY - sunRadius);

  // Ridges on both sides, lower towards the sun, so that it always sets in a gap.
  const step = height * 0.06;
  const points = [];
  for (let x = -step; x < width + step * 2; x += step) {
    const away = Math.min(1, Math.max(0, (Math.abs(x - sunX) - sunRadius * 0.9) / (height * 0.55)));
    points.push([x + (next() - 0.5) * step * 0.7, horizon - away * height * (0.025 + next() * 0.055)]);
  }
  ctx.beginPath();
  ctx.moveTo(points[0][0], horizon);
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.lineTo(points.at(-1)[0], horizon);
  ctx.fillStyle = '#0d0522';
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(79, 227, 255, 0.75)';
  ctx.lineWidth = Math.max(1, height / 700);
  ctx.beginPath();
  points.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y));
  ctx.stroke();
  ctx.strokeStyle = 'rgba(79, 227, 255, 0.2)';
  ctx.beginPath();
  points.forEach(([x, y], i) => {
    for (const lean of [-0.5, 0.45]) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + lean * step, Math.min(horizon, ((points[i + (lean < 0 ? -1 : 1)] ?? [0, horizon])[1] + horizon) / 2 + step * 0.2));
      ctx.lineTo(x + lean * step * 0.6, horizon);
    }
  });
  ctx.stroke();
  ctx.restore();
}

/** Draws the ground at a moment. `lanes` have the x of their near end and the tone of their session. */
function drawFloor(ctx, { width, height, horizon, sunX, laneEnd }, lanes, time) {
  const depth = height - horizon;
  const unit = height / 1080;
  ctx.clearRect(0, 0, width, depth);
  // A point `d` cells away appears at 1 / (1 + d) of the way from the horizon to the near edge.
  const nearness = d => 1 / (1 + d);

  ctx.strokeStyle = GRID;
  ctx.lineWidth = 1.6 * unit;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  const cell = height * 0.24;
  const reach = Math.ceil((Math.max(sunX, width - sunX) / cell) * 9);
  for (let i = -reach; i <= reach; i++) {
    ctx.moveTo(sunX + i * cell * nearness(FAR), depth * nearness(FAR));
    ctx.lineTo(sunX + i * cell, depth);
  }
  for (let i = 0; i < FAR * 3; i++) {
    const y = depth * nearness((i + 1 - ((time * SPEED * 3) % 1)) / 3);
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  const at = (lane, d) => {
    const n = nearness(d);
    return [sunX + (lane.x - sunX) * n, (laneEnd - horizon) * n];
  };
  ctx.lineCap = 'round';
  for (const lane of lanes) {
    const line = (from, to, alpha, size) => {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = size * unit;
      ctx.beginPath();
      ctx.moveTo(...at(lane, from));
      ctx.lineTo(...at(lane, to));
      ctx.stroke();
    };
    ctx.strokeStyle = TONES[lane.tone];
    if (lane.tone === 'waiting') {
      line(0, FAR, 0.28, 16);
      line(0, FAR, 1, 5);
    } else {
      line(0, FAR, lane.tone === 'busy' ? 0.35 : 0.8, 3);
    }
    if (lane.tone !== 'busy') continue;
    for (let i = 0; i < 4; i++) {
      const d = ((time * 1.9 + i * 2.6 + lane.x) % 10.4) ** 1.25;
      const size = 13 * nearness(d);
      line(d, d + 0.35 + d * 0.22, 0.3, size * 2.6 + 3);
      line(d, d + 0.35 + d * 0.22, 1, size + 1.5);
    }
  }

  // The far end fades into the glow of the horizon.
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createLinearGradient(0, 0, 0, depth * 0.3);
  fade.addColorStop(0, 'rgba(0, 0, 0, 0.15)');
  fade.addColorStop(1, '#000');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, width, depth);
  ctx.globalCompositeOperation = 'source-over';
}

export function mountNeon(stage) {
  const sky = h('canvas', { class: 'neon-canvas', 'aria-hidden': 'true' });
  const floor = h('canvas', { class: 'neon-canvas', 'aria-hidden': 'true' });
  const clock = h('time', { class: 'neon-clock' });
  const date = h('p', { class: 'neon-date' });
  const dials = h('div', { class: 'neon-dials from-server' });
  const headline = h('p', { class: 'neon-headline' });
  const labels = h('ul', { class: 'neon-lanes from-server' });
  const root = h('div', { class: 'neon' }, sky, floor, h('div', { class: 'neon-top' }, clock, date, dials), headline, labels);
  stage.append(root);

  let scene = null;
  let view = null;
  let lanes = [];
  let sunk = null;

  const frames = animator(30, time => {
    if (scene) drawFloor(floor.getContext('2d'), scene, lanes, time);
  });

  function placeLanes() {
    const room = Math.max(1, Math.min(5, Math.floor(scene.width / scene.laneWidth)));
    const shown = view.sessions.slice(0, view.sessions.length > room ? room - 1 || 1 : room);
    const more = view.sessions.length - shown.length;
    const columns = shown.length + (more > 0 && room > 1 ? 1 : 0);
    rebuild(labels, [shown, more, columns], () => [
      ...shown.map(s => h('li', { 'data-tone': s.tone }, h('strong', null, s.name), h('span', null, s.label, s.since && h('i', { class: 'since' }, ` · ${s.since}`)), aboutModel(s))),
      columns > shown.length && h('li', { 'data-tone': 'ended' }, h('strong', null, `+${more}`), h('span', null, t('session khác', 'more sessions'))),
    ]);
    labels.style.setProperty('--lanes', String(Math.max(1, columns)));
    // Only a session has a lane; "+3" is just a sign.
    lanes = shown.map((s, i) => ({ x: scene.margin + ((i + 0.5) / columns) * (scene.width - scene.margin * 2), tone: s.tone }));
  }

  function update(next) {
    view = next;
    setAttr(root, 'data-state', view.state);
    setText(clock, `${view.hours}:${view.minutes}`);
    setText(date, view.date);
    rebuild(dials, [view.pc, view.limits], () => [view.pc.length > 0 && framed('PC', view.pc), view.limits && framed(view.limits.title, view.limits.gauges)]);
    // The lanes say the rest; words are only needed when there are none.
    setText(headline, view.sessions.length ? '' : view.headline);
    if (!scene) return;
    const limit = Math.max(...(view.limits?.gauges.map(g => g.percent) ?? [25])) / 100;
    if (limit !== sunk) {
      sunk = limit;
      drawSky(sky.getContext('2d'), scene, sunk);
    }
    placeLanes();
    frames.run(view.motion);
    if (!view.motion) frames.once();
  }

  const stopWatching = watchSize(root, (width, height) => {
    if (!width || !height) return;
    const tall = width / height < 0.9;
    // Beyond this many pixels nobody sees a difference, but the graphics card does.
    const sharpness = Math.min(devicePixelRatio, Math.max(1, 1920 / width));
    const horizon = Math.round(height * 0.62);
    scene = { width, height, horizon, sunX: width * (tall ? 0.5 : 0.74), sunRadius: tall ? width * 0.27 : height * 0.23, laneEnd: height * (tall ? 0.88 : width / height > 2.2 ? 0.82 : 0.855), laneWidth: tall ? width / 3 : Math.max(130, height * 0.32), margin: tall ? 16 : 8 };
    // The labels hide the near ends of their lanes.
    labels.style.top = `${scene.laneEnd - height * 0.012}px`;
    labels.style.left = labels.style.right = `${scene.margin}px`;
    for (const [canvas, top, tallness] of [[sky, 0, height], [floor, horizon, height - horizon]]) {
      canvas.width = Math.round(width * sharpness);
      canvas.height = Math.round(tallness * sharpness);
      canvas.style.top = `${top}px`;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${tallness}px`;
      canvas.getContext('2d').setTransform(sharpness, 0, 0, sharpness, 0, 0);
    }
    sunk = null;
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

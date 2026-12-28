// Orbit: a chart from an old star atlas. Each session is a planet: it travels while the session
// runs, stands still when it is done, and is ringed when it waits. The larger it is, the fuller its
// context. The outer ring is a clock face: a sun for the hour hand, a diamond for the minutes.

import { h, setText } from '../common.js';
import { animator, fit, gaugeGroups, random, sessionList, watchSize } from './kit.js';

const TONES = { waiting: '#ffc060', busy: '#9fd6ff', idle: '#a5d8b0', ended: '#8d93ad', unknown: '#8d93ad' };
const GOLD = '#d8b878';
const ROMAN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
/** The largest number of planets, and the letters they are listed under. */
const MAX_PLANETS = 5;
const LETTERS = ['α', 'β', 'γ', 'δ', 'ε'];
/** The innermost planet takes this many seconds for a round. */
const ROUND = 50;
const TURN = Math.PI * 2;

function drawChart(ctx, { width, height, x, y, radius }) {
  const sky = ctx.createRadialGradient(x, y, 0, x, y, Math.max(width, height) * 0.75);
  sky.addColorStop(0, '#16204a');
  sky.addColorStop(1, '#070b1d');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  const next = random(23);
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = `rgba(233, 226, 205, ${0.12 + next() * 0.5})`;
    const size = next() > 0.9 ? radius * 0.008 : radius * 0.004;
    ctx.beginPath();
    ctx.arc(next() * width, next() * height, Math.max(0.6, size), 0, TURN);
    ctx.fill();
  }
  ctx.strokeStyle = GOLD;
  ctx.fillStyle = GOLD;
  const ring = (r, alpha, line) => {
    ctx.globalAlpha = alpha;
    ctx.lineWidth = Math.max(0.8, radius * line);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TURN);
    ctx.stroke();
  };
  ring(radius, 0.9, 0.005);
  ring(radius * 0.965, 0.5, 0.0025);
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  for (let i = 0; i < 60; i++) {
    const angle = (i / 60) * TURN;
    const from = radius * (i % 5 ? 0.965 : 0.94);
    ctx.moveTo(x + Math.sin(angle) * from, y - Math.cos(angle) * from);
    ctx.lineTo(x + Math.sin(angle) * radius, y - Math.cos(angle) * radius);
  }
  ctx.stroke();
  ctx.font = `500 ${radius * 0.075}px 'EB Garamond', serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ROMAN.forEach((text, i) => {
    const angle = (i / 12) * TURN;
    ctx.fillText(text, x + Math.sin(angle) * radius * 0.885, y - Math.cos(angle) * radius * 0.885);
  });
  // The sun in the middle, with straight and shorter rays by turns.
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = Math.max(0.8, radius * 0.004);
  ctx.beginPath();
  for (let i = 0; i < 32; i++) {
    const angle = (i / 32) * TURN;
    const to = radius * (i % 2 ? 0.085 : 0.115);
    ctx.moveTo(x + Math.sin(angle) * radius * 0.062, y - Math.cos(angle) * radius * 0.062);
    ctx.lineTo(x + Math.sin(angle) * to, y - Math.cos(angle) * to);
  }
  ctx.stroke();
  const glow = ctx.createRadialGradient(x, y, 0, x, y, radius * 0.22);
  glow.addColorStop(0, 'rgba(255, 224, 150, 0.6)');
  glow.addColorStop(1, 'rgba(255, 224, 150, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - radius * 0.22, y - radius * 0.22, radius * 0.44, radius * 0.44);
  ctx.fillStyle = '#ffe2a0';
  ctx.beginPath();
  ctx.arc(x, y, radius * 0.05, 0, TURN);
  ctx.fill();
  ctx.globalAlpha = 1;
}

export function mountOrbit(stage) {
  const chart = h('canvas', { class: 'orbit-canvas', 'aria-hidden': 'true' });
  const moving = h('canvas', { class: 'orbit-canvas', 'aria-hidden': 'true' });
  const clock = h('time', { class: 'orbit-clock' });
  const date = h('p', { class: 'orbit-date' });
  const gauges = h('div', { class: 'orbit-gauges from-server' });
  const list = h('ul', { class: 's-list s-two from-server' });
  const root = h('div', { class: 'orbit' }, chart, moving, h('div', { class: 'orbit-time' }, clock, date), gauges, list);
  stage.append(root);

  let scene = null;
  let view = null;
  let planets = [];
  /** How far each session's planet has come, kept while it rests. */
  const angles = new Map();
  let before = null;

  const frames = animator(20, now => {
    if (!scene || !view) return;
    const passed = before === null ? 0 : Math.min(0.5, now - before);
    before = now;
    const ctx = moving.getContext('2d');
    const { x, y, radius } = scene;
    ctx.clearRect(0, 0, scene.width, scene.height);
    const at = (angle, r) => [x + Math.sin(angle) * r, y - Math.cos(angle) * r];

    planets.forEach((s, i) => {
      const orbit = radius * (0.24 + (0.54 * (i + 1)) / Math.max(3, planets.length));
      // As in the sky, the outer ones are slower.
      const angle = (angles.get(s.key) ?? i * 2.4 + 0.9) + (s.tone === 'busy' && view.motion ? (passed * TURN * (0.42 * radius) ** 1.5) / (ROUND * orbit ** 1.5) : 0);
      angles.set(s.key, angle);
      const colour = TONES[s.tone];
      ctx.lineWidth = Math.max(0.8, radius * 0.003);
      ctx.strokeStyle = s.tone === 'waiting' ? colour : GOLD;
      ctx.globalAlpha = s.tone === 'waiting' ? 0.9 : 0.4;
      ctx.setLineDash(s.tone === 'busy' || s.tone === 'waiting' ? [] : [radius * 0.012, radius * 0.016]);
      ctx.beginPath();
      ctx.arc(x, y, orbit, 0, TURN);
      ctx.stroke();
      ctx.setLineDash([]);
      if (s.tone === 'busy') {
        ctx.strokeStyle = colour;
        ctx.lineWidth = Math.max(1.5, radius * 0.009);
        for (let step = 0; step < 12; step++) {
          ctx.globalAlpha = 0.7 * (1 - step / 12);
          ctx.beginPath();
          ctx.arc(x, y, orbit, angle - TURN / 4 - (step + 1.15) * 0.045, angle - TURN / 4 - step * 0.045);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      const [px, py] = at(angle, orbit);
      const size = radius * (0.022 + 0.034 * ((s.context?.percent ?? 20) / 100));
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(px, py, size, 0, TURN);
      ctx.fill();
      // The night side, away from the sun.
      ctx.fillStyle = 'rgba(8, 12, 32, 0.45)';
      ctx.beginPath();
      ctx.arc(px, py, size, angle - TURN / 2, angle);
      ctx.fill();
      if (s.tone === 'waiting') {
        const beat = view.motion ? (now % 1.8) / 1.8 : 0.5;
        ctx.strokeStyle = colour;
        ctx.lineWidth = Math.max(1.5, radius * 0.008);
        ctx.globalAlpha = 1 - beat;
        ctx.beginPath();
        ctx.arc(px, py, size * (1.4 + beat * 2), 0, TURN);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = '#f3e9d2';
      ctx.font = `500 ${radius * 0.09}px 'EB Garamond', serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(LETTERS[i], px + size + radius * 0.045, py - size - radius * 0.01);
    });

    const minutes = view.dayTime * 60 + Number(view.seconds) / 60;
    const [hx, hy] = at((minutes / 720) * TURN, radius * 0.985);
    ctx.fillStyle = '#ffe2a0';
    ctx.strokeStyle = '#0b1130';
    ctx.lineWidth = radius * 0.012;
    ctx.beginPath();
    ctx.arc(hx, hy, radius * 0.034, 0, TURN);
    ctx.stroke();
    ctx.fill();
    const minute = (minutes / 60) * TURN;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (const [turn, r] of [[0, 1.035], [0.021, 0.985], [0, 0.935], [-0.021, 0.985]]) ctx.lineTo(...at(minute + turn, radius * r));
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  });

  function update(next) {
    view = next;
    setText(clock, `${view.hours}:${view.minutes}`);
    setText(date, view.date);
    gaugeGroups(gauges, view);
    sessionList(list, view, scene?.room ?? 4, (_, i) => LETTERS[i]);
    planets = fit(view.sessions, scene?.room ?? 4).shown;
    for (const key of angles.keys()) if (!view.sessions.some(s => s.key === key)) angles.delete(key);
    if (view.motion) frames.run(true);
    else {
      frames.run(false);
      frames.once();
    }
  }

  function draw(width, height) {
    if (!width || !height) return;
    const ratio = width / height;
    const sharpness = Math.min(devicePixelRatio, Math.max(1, 1920 / width));
    scene =
      ratio < 0.9
        ? { width, height, x: width / 2, y: height * 0.385, radius: Math.min(width * 0.4, height * 0.2), room: 3 }
        : ratio > 2.2
          ? { width, height, x: width * 0.5, y: height / 2, radius: height * 0.44, room: MAX_PLANETS }
          : { width, height, x: width - height * 0.5, y: height / 2, radius: Math.min(height * 0.43, width * 0.25), room: 4 };
    for (const canvas of [chart, moving]) {
      canvas.width = Math.round(width * sharpness);
      canvas.height = Math.round(height * sharpness);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      canvas.getContext('2d').setTransform(sharpness, 0, 0, sharpness, 0, 0);
    }
    drawChart(chart.getContext('2d'), scene);
    if (view) update(view);
  }

  const stopWatching = watchSize(root, draw);
  // The numerals are drawn, not set, so they have to be drawn again once their font is there.
  document.fonts.load("500 20px 'EB Garamond'").then(() => draw(root.clientWidth, root.clientHeight), () => {});
  return {
    update,
    destroy() {
      frames.run(false);
      stopWatching();
    },
  };
}

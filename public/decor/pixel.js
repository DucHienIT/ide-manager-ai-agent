// Pixel corner: a desk by the window at the edge of a city. Each session is a small robot at
// that desk: it types while the session runs, raises a hand when it needs the person, and dozes off
// once it is done. The city keeps the hours of the day, and its billboards show the figures.

import { h, rebuild, setAttr, setText } from '../common.js';
import { t } from '../i18n.js';
import { aboutModel, animator, percentText, random, watchSize } from './kit.js';

/** Paints rows of letters, each a colour of the palette; a dot is nothing. */
function paint(ctx, rows, palette, x, y) {
  rows.forEach((row, dy) => {
    [...row].forEach((key, dx) => {
      if (key === '.') return;
      ctx.fillStyle = palette[key];
      ctx.fillRect(x + dx, y + dy, 1, 1);
    });
  });
}

const ROBOT = [
  '.......aa........',
  '.......kk........',
  '..kkkkkkkkkkkk...',
  '.kllbbbbbbbbbbk..',
  '.klffffffffffbk..',
  'kkbffffffffffbkk.',
  'kdbffffffffffbdk.',
  'kdbffffffffffbdk.',
  'kkbffffffffffbkk.',
  '.kbffffffffffbk..',
  '.kbbbbbbbbbbddk..',
  '..kkkkkkkkkkkk...',
  '.....kbbbbk......',
  '..kkkkbbbbkkkk...',
  '.klbbbbbbbbbbdk..',
  '.kbbbbbbbbbbbdk..',
  '.kbbbbbbbbbbbdk..',
  '.kbbbbbbbbbbbdk..',
  '.kbbbbbbbbbbbdk..',
  '.kbbbbbbbbbbbdk..',
];
const CAT = [
  '.k.....k..........',
  'kok...kok.........',
  'kookkkook.kkkkk...',
  'koooooookooooookk.',
  'kokkokkokooooooook',
  'koookoookooookoook',
  '.koooookkoooookook',
  '..kkkkkkkkkkkkkkk.',
];
const MUG = ['wwwww.', 'wwwwww', 'wwwww.w', 'wwwwww', 'sssss.'];
const ARROW = ['..w..', '...w.', 'wwwww', '...w.', '..w..'];
/** What a robot shows above its head. */
const SIGNS = { waiting: ['.k.', '.k.', '.k.', '...', '.k.'], unknown: ['kk.', '..k', '.k.', '...', '.k.'] };
const SNORE = ['www', '..w', '.w.', 'w..', 'www'];
const BODIES = {
  claude: { b: '#e08560', l: '#f4ae8c', d: '#b85f3f' },
  codex: { b: '#4fb8a4', l: '#8adfcd', d: '#33867a' },
  gemini: { b: '#6f8ff0', l: '#a5baff', d: '#4a63bd' },
};
const TONES = { waiting: '#ffb84d', busy: '#6cc7ff', idle: '#7be0a4', ended: '#a9a7bd', unknown: '#a9a7bd' };
const INK = '#1b1730';

/** The colours of the city by the hour they begin at. */
const SKIES = [
  { from: 0, bands: ['#0c0d26', '#12143a', '#1b1c4e', '#292762', '#3b3274'], far: '#17163a', near: '#0f0e29', lit: 0.45, stars: 1, clouds: null },
  { from: 5, bands: ['#2b2a63', '#574184', '#a35a8e', '#e88b83', '#ffc28e'], far: '#4a3a70', near: '#2c2550', lit: 0.25, stars: 0.35, clouds: '#ffb3a0' },
  { from: 7, bands: ['#3b7fc4', '#4f95d4', '#69abe0', '#8bc3ea', '#b5dbf1'], far: '#7499c0', near: '#46658f', lit: 0.06, stars: 0, clouds: '#e8f4fb' },
  { from: 17, bands: ['#2a2459', '#5a3278', '#a8447a', '#e9696b', '#ffa963'], far: '#4d2f66', near: '#2b1d47', lit: 0.4, stars: 0.3, clouds: '#ff9a86' },
  { from: 19, bands: ['#0c0d26', '#12143a', '#1b1c4e', '#292762', '#3b3274'], far: '#17163a', near: '#0f0e29', lit: 0.55, stars: 1, clouds: null },
];
const skyAt = dayTime => SKIES.findLast(sky => dayTime >= sky.from);

/** Everything that stays still until the hour, the size or the billboards change. */
function drawCity(ctx, { width, height, desk }, sky) {
  const next = random(11);
  const horizon = desk - 8;
  const bandHeight = horizon / sky.bands.length;
  sky.bands.forEach((colour, i) => {
    ctx.fillStyle = colour;
    ctx.fillRect(0, Math.round(i * bandHeight), width, height);
    // A checkered row or two softens the step between two colours.
    if (i === 0) return;
    for (let row = 1; row <= 3; row++) for (let x = (row % 2) * row; x < width; x += row + 1) ctx.fillRect(x, Math.round(i * bandHeight) - row, 1, 1);
  });
  for (let i = 0; i < (width * sky.stars) / 5; i++) {
    ctx.fillStyle = next() > 0.8 ? '#ffffff' : '#8f8fc4';
    ctx.fillRect(Math.floor(next() * width), Math.floor(next() * horizon * 0.7), 1, 1);
  }

  for (const [colour, low, high, narrow, wide] of [[sky.far, 34, 62, 12, 26], [sky.near, 18, 42, 16, 34]]) {
    let x = -Math.floor(next() * 10);
    while (x < width) {
      const w = Math.floor(narrow + next() * (wide - narrow));
      const tall = Math.floor(low + next() * (high - low));
      ctx.fillStyle = colour;
      ctx.fillRect(x, desk - tall, w, tall);
      if (next() > 0.6) ctx.fillRect(x + Math.floor(w / 2), desk - tall - 5, 1, 5);
      for (let wy = desk - tall + 3; wy < desk - 3; wy += 4) {
        for (let wx = x + 2; wx < x + w - 2; wx += 4) {
          if (next() > sky.lit) continue;
          ctx.fillStyle = next() > 0.25 ? '#ffd787' : '#9fd8ff';
          ctx.fillRect(wx, wy, 2, 2);
        }
      }
      x += w + (next() > 0.7 ? 3 : 0);
    }
  }
}

/** The part of a billboard that one figure takes, and how many lamps its bar has. */
const FIGURE_WIDTH = 48;
const LAMPS = 15;
/** How wide a sign is with this on it. The letters are 9 high and, in Handjet, a little over a third of that wide. */
const signWidth = title => Math.ceil(title.length * 3.4) + 6;

/** Where the billboards stand: side by side, or one above the other where that is too wide. */
function placeBillboards({ width, desk }, groups) {
  const boards = groups.map(group => ({ ...group, sign: signWidth(group.title), wide: group.gauges.length * FIGURE_WIDTH + 3, high: group.gauges.some(g => g.reset) ? 24 : 17 }));
  const space = 28;
  const total = boards.reduce((sum, board) => sum + board.wide + space, -space);
  const stacked = total > width - 20;
  // One alone on a wide screen stands to the side: in the middle its sign would reach the date.
  let x = Math.round(boards.length === 1 && width > 250 ? width * 0.72 - total / 2 : (width - total) / 2);
  let foot = desk - 49;
  return boards.map((board, i) => {
    const placed = { ...board, x: stacked ? Math.round((width - board.wide) / 2) : x, y: foot - board.high, onLegs: !stacked || i === 0 };
    x += board.wide + space;
    // Room for the sign with the name of the board below.
    if (stacked) foot = placed.y - 11;
    return placed;
  });
}

const colourOf = g => (g.level ? '#ff7a6b' : { cpu: '#6cc7ff', ram: '#c79bff' }[g.id] ?? '#ffb84d');

/** The writing on the billboards. It is text on the page, in the same letters as everything else. */
function billboardText({ title, sign, gauges, wide, x, y }) {
  const at = (node, left, top, width) => {
    for (const [name, units] of Object.entries({ left, top, width })) node.style.setProperty(name, `calc(var(--px) * ${units})`);
    return node;
  };
  return h(
    'section',
    null,
    at(h('h2', null, title), x + wide - sign - 3, y - 8, sign),
    h(
      'dl',
      null,
      gauges.map((g, n) => {
        const value = h('b', null, percentText(g));
        value.style.color = colourOf(g);
        return at(h('div', null, h('dt', null, g.short), h('dd', null, value, g.reset && h('span', null, h('span', { class: 'sr-only' }, t('đặt lại lúc ', 'resets at ')), g.reset))), x + 4 + n * FIGURE_WIDTH, y + 2, LAMPS * 3 - 1);
      }),
    ),
  );
}

function drawBillboards(ctx, boards) {
  const panel = (x, y, wide, high) => {
    for (const [inset, colour] of [[0, INK], [1, '#4a4570'], [2, '#15122b']]) {
      ctx.fillStyle = colour;
      ctx.fillRect(x + inset, y + inset, wide - inset * 2, high - inset * 2);
    }
  };
  for (const { sign, gauges, wide, high, x, y, onLegs } of boards) {
    ctx.fillStyle = INK;
    if (onLegs) for (const leg of [8, wide - 10]) ctx.fillRect(x + leg, y + high, 2, 14);
    panel(x + wide - sign - 3, y - 9, sign, 11);
    panel(x, y, wide, high);
    gauges.forEach((g, n) => {
      const left = x + 4 + n * FIGURE_WIDTH;
      for (let i = 0; i < LAMPS; i++) {
        ctx.fillStyle = (g.percent ?? 0) > (i * 100) / LAMPS ? colourOf(g) : '#2e294c';
        ctx.fillRect(left + i * 3, y + 11, 2, 2);
      }
      // Until then: the round arrow of the other themes cannot be told from an @ in five pixels.
      if (g.reset) paint(ctx, ARROW, { w: '#7f7a9e' }, left, y + 15);
    });
  }
}

function drawDesk(ctx, { width, height, desk }) {
  // The window's frame, then the desk that everybody sits at.
  ctx.fillStyle = '#2a2140';
  ctx.fillRect(0, 0, width, 4);
  ctx.fillRect(0, 0, 4, desk);
  ctx.fillRect(width - 4, 0, 4, desk);
  ctx.fillStyle = '#e0a56b';
  ctx.fillRect(0, desk, width, 1);
  ctx.fillStyle = '#b87a4b';
  ctx.fillRect(0, desk + 1, width, 3);
  ctx.fillStyle = '#5a3a35';
  ctx.fillRect(0, desk + 4, width, 1);
  ctx.fillStyle = '#33233a';
  ctx.fillRect(0, desk + 5, width, height);
}

function drawRobot(ctx, s, x, desk, time, index) {
  const beat = Math.floor(time * 8 + index * 3);
  const typing = s.tone === 'busy';
  const asleep = s.tone === 'idle';
  const bob = typing ? (beat >> 1) % 2 : asleep ? (beat >> 3) % 2 : 0;
  const y = desk - ROBOT.length + bob;
  const body = BODIES[s.agent] ?? BODIES.claude;
  const light = TONES[s.tone] ?? TONES.unknown;
  // Whatever dips below the desk is hidden by it.
  paint(ctx, ROBOT.slice(0, desk - y), { ...body, k: INK, f: '#221d3d', a: asleep ? body.d : light }, x, y);

  const eye = (dx, dy, w, h) => {
    ctx.fillStyle = asleep ? '#8f8ab5' : light;
    ctx.fillRect(x + dx, y + dy, w, h);
  };
  const blink = beat % 40 === 0;
  if (asleep || blink) for (const dx of [4, 9]) eye(dx, 7, 3, 1);
  else if (typing) for (const dx of [3, 9]) eye(dx + ((beat >> 4) % 2), 6, 2, 3);
  else for (const dx of [4, 10]) eye(dx, 5, 2, 4);

  // The laptop, from behind; closed when the work is done.
  const metal = '#8b8fb0';
  if (asleep || s.tone === 'ended') {
    ctx.fillStyle = metal;
    ctx.fillRect(x, desk - 2, 15, 2);
    if (asleep) {
      paint(ctx, MUG, { w: '#f4efe2', s: '#cfc6b4' }, x + 18, desk - 5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      for (let i = 0; i < 3; i++) ctx.fillRect(x + 20 + (((beat >> 2) + i) % 2), desk - 7 - i * 2, 1, 1);
      const rise = (beat >> 1) % 12;
      paint(ctx, SNORE, { w: '#f4efe2' }, x + 14 + (rise >> 2), y - 1 - rise);
      if (rise > 5) paint(ctx, SNORE, { w: '#a9a7bd' }, x + 12 + (rise >> 2), y + 6 - rise);
    }
  } else {
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, desk - 8, 17, 8);
    ctx.fillStyle = metal;
    ctx.fillRect(x, desk - 7, 15, 6);
    ctx.fillStyle = light;
    ctx.fillRect(x + 6, desk - 5, 3, 2);
    ctx.fillStyle = '#c9cce2';
    ctx.fillRect(x - 1, desk - 1, 17, 1);
  }
  if (typing) {
    ctx.fillStyle = body.b;
    ctx.fillRect(x - 3, desk - 3 - (beat % 2) * 2, 3, 3);
    ctx.fillRect(x + 15, desk - 3 - ((beat + 1) % 2) * 2, 3, 3);
    // Bits of work fly off the screen.
    for (let i = 0; i < 3; i++) {
      const rise = (beat + i * 6) % 18;
      ctx.fillStyle = light;
      ctx.globalAlpha = 1 - rise / 18;
      ctx.fillRect(x + 19 + ((i * 5 + (rise >> 2)) % 7), desk - 10 - rise, i === 1 ? 3 : 2, 1);
      ctx.globalAlpha = 1;
    }
  }
  if (s.tone === 'waiting') {
    const wave = (beat >> 2) % 2;
    ctx.fillStyle = INK;
    ctx.fillRect(x + 15, y + 3, 4, 13);
    ctx.fillStyle = body.b;
    ctx.fillRect(x + 16, y + 4, 2, 11);
    ctx.fillStyle = body.l;
    ctx.fillRect(x + 15 + wave, y + 1, 4, 4);
  }
  if (SIGNS[s.tone]) {
    ctx.fillStyle = INK;
    ctx.fillRect(x + 1, y - 15, 13, 13);
    ctx.fillStyle = light;
    ctx.fillRect(x + 2, y - 14, 11, 11);
    ctx.fillRect(x + 6, y - 3, 3, 2);
    paint(ctx, SIGNS[s.tone], { k: INK }, x + 6, y - 11);
  }
}

export function mountPixel(stage) {
  const canvas = h('canvas', { class: 'pixel-canvas', 'aria-hidden': 'true' });
  const clock = h('time', { class: 'pixel-clock' });
  const date = h('p', { class: 'pixel-date' });
  const boardText = h('div', { class: 'pixel-boards from-server' });
  const names = h('ul', { class: 'pixel-names from-server' });
  const root = h('div', { class: 'pixel' }, canvas, clock, date, boardText, names);
  stage.append(root);

  const ctx = canvas.getContext('2d');
  /** The parts of the picture that do not move, kept between frames. */
  let backdrop = null;
  let backdropOf = '';
  let scene = null;
  let view = null;
  let seats = [];

  const frames = animator(8, now => {
    if (!scene || !view) return;
    const { width, desk } = scene;
    ctx.drawImage(backdrop, 0, 0);
    const sky = skyAt(view.dayTime);
    if (sky.clouds) {
      ctx.fillStyle = sky.clouds;
      for (let i = 0; i < 4; i++) {
        const x = Math.floor(((now * (1 + i * 0.35) + i * 97) % (width + 60)) - 50);
        const y = 10 + ((i * 29) % Math.max(20, desk - 100));
        ctx.globalAlpha = 0.55;
        ctx.fillRect(x + 6, y, 18, 3);
        ctx.fillRect(x, y + 3, 40, 4);
        ctx.globalAlpha = 1;
      }
    }
    // Frame and desk again, over whatever drifted past the window.
    ctx.drawImage(backdrop, 0, 0, width, 4, 0, 0, width, 4);
    ctx.drawImage(backdrop, 0, 0, 4, desk, 0, 0, 4, desk);
    ctx.drawImage(backdrop, width - 4, 0, 4, desk, width - 4, 0, 4, desk);
    // String lights along the frame, a few of them twinkling.
    const sagAt = x => Math.round(4 * Math.sin(((x % 78) / 78) * Math.PI));
    ctx.fillStyle = '#1b1530';
    for (let x = 4; x < width - 4; x++) ctx.fillRect(x, 4 + sagAt(x), 1, 1);
    for (let i = 0, x = 12; x < width - 6; i++, x += 13) {
      ctx.fillStyle = view.motion && (Math.floor(now * 2) + i * 7) % 11 === 0 ? '#a8743c' : ['#ffd787', '#ff9f7a', '#ffe9b8'][i % 3];
      ctx.fillRect(x, 5 + sagAt(x), 2, 3);
    }
    // The cat sleeps on the highest place there is. Its tail moves now and then.
    paint(ctx, CAT, { k: INK, o: '#f0a35c' }, scene.cat.x, scene.cat.y);
    if (view.motion && Math.floor(now) % 7 === 0) {
      ctx.fillStyle = '#f0a35c';
      ctx.fillRect(scene.cat.x + 18, scene.cat.y + 4, 2, 2);
    }
    seats.forEach((seat, i) => drawRobot(ctx, seat.session, seat.x, desk, view.motion ? now : 0.4, i));
  });

  function drawBackdrop() {
    const sky = skyAt(view.dayTime);
    const drawnOf = JSON.stringify([sky.from, view.pc, view.limits]);
    if (drawnOf === backdropOf) return;
    backdropOf = drawnOf;
    backdrop = new OffscreenCanvas(scene.width, scene.height);
    const back = backdrop.getContext('2d');
    drawCity(back, scene, sky);
    const boards = placeBillboards(scene, [{ title: 'PC', gauges: view.pc }, view.limits].filter(group => group?.gauges.length));
    drawBillboards(back, boards);
    rebuild(boardText, boards, () => boards.map(billboardText));
    const last = boards.at(-1);
    scene.cat = last ? { x: last.x + last.wide - last.sign - CAT[0].length - 3, y: last.y - CAT.length } : { x: 8, y: scene.desk - CAT.length };
    drawDesk(back, scene);
  }

  function update(next) {
    view = next;
    setText(clock, `${view.hours}:${view.minutes}`);
    setText(date, view.date);
    if (!scene) return;
    const shown = view.sessions.slice(0, view.sessions.length > scene.seats ? scene.seats - 1 || 1 : scene.seats);
    const more = view.sessions.length - shown.length;
    const columns = Math.max(1, shown.length + (more > 0 && scene.seats > 1 ? 1 : 0));
    // Few robots sit together rather than at the ends of a long desk.
    const spacing = Math.min(96, (scene.width - 8) / columns);
    const start = (scene.width - spacing * columns) / 2;
    seats = shown.map((session, i) => ({ session, x: Math.round(start + (i + 0.5) * spacing) - 8 }));
    names.style.setProperty('--seats', String(columns));
    setAttr(names, 'data-tight', String(spacing < 70));
    names.style.width = `${spacing * columns * scene.pixel}px`;
    rebuild(names, [shown, more, columns, view.headline], () =>
      shown.length === 0
        ? [h('li', null, h('strong', null, view.headline))]
        : [
            ...shown.map(s => h('li', { 'data-tone': s.tone }, h('strong', null, s.name), h('span', null, s.label, s.since && h('i', { class: 'since' }, ` · ${s.since}`)), aboutModel(s))),
            columns > shown.length && h('li', null, h('strong', null, `+${more}`), h('span', null, t('session khác', 'more sessions'))),
          ],
    );
    drawBackdrop();
    frames.run(view.motion);
    if (!view.motion) frames.once();
  }

  const stopWatching = watchSize(root, (cssWidth, cssHeight) => {
    if (!cssWidth || !cssHeight) return;
    // Every pixel of the picture is a whole number of the screen's own pixels, or edges would blur.
    const real = devicePixelRatio;
    const wide = cssWidth > cssHeight;
    const scale = Math.max(1, Math.floor(Math.min((cssWidth * real) / (wide ? 300 : 150), (cssHeight * real) / 176)));
    const width = Math.ceil((cssWidth * real) / scale);
    const height = Math.ceil((cssHeight * real) / scale);
    const pixel = scale / real;
    // Below the desk's edge is room for the names, which need more lines on a narrow screen.
    const desk = height - (wide ? 35 : 45);
    // The clock and the date share the sky above the billboards.
    const sky = desk - 77 - (wide ? 0 : 35);
    const digits = Math.max(20, Math.min(Math.floor((width - 24) / 2.8), sky - 26));
    scene = { width, height, pixel, desk, seats: Math.max(1, Math.min(6, Math.floor((width - 8) / (wide ? 62 : 48)))) };
    const clockY = Math.max(13, Math.round((sky - digits - 14) / 2) + 4);
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width * pixel}px`;
    canvas.style.height = `${height * pixel}px`;
    root.style.setProperty('--px', `${pixel}px`);
    // The digits of Handjet are 0.67 of its size, and 0.15 of it is empty above them.
    const type = digits / 0.67;
    clock.style.fontSize = `${type * pixel}px`;
    clock.style.top = `${(clockY - type * 0.15) * pixel}px`;
    date.style.top = `${(clockY + digits + 5) * pixel}px`;
    names.style.top = `${(desk + 7) * pixel}px`;
    backdropOf = '';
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

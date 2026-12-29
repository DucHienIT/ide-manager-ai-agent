// Your own theme: a picture from this device, or a night sky until there is one, and over it blocks
// that can be moved, resized and restyled. layout.js knows where they stand, editor.js changes that,
// and own.js keeps the picture and the font.

import { h, rebuild, setAttr, setText } from '../common.js';
import { t } from '../i18n.js';
import { openEditor } from './editor.js';
import { animator, gaugeGroup, random, sessionList, watchSize } from './kit.js';
import { BLOCKS, OWN_FONT, placesOf, settle, shapeOf, tones, WITH_WIDTH } from './layout.js';
import { OWN_FAMILY, ownFont, ownPicture } from './own.js';

const STORAGE_KEY = 'idem-decor-design';
const PARTICLES = 16;
const TURN = Math.PI * 2;

function loadDesign() {
  try {
    return settle(JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch {
    return settle(null);
  }
}

/** While arranging, everything that can appear does, so that nothing is a surprise later. */
function withSamples(view, rows) {
  const names = [t('Tên một session khá dài để xem thử', 'The name of a session, on the long side'), t('Session mẫu', 'Sample session')];
  const samples = Array.from({ length: Math.max(0, rows - view.sessions.length) }, (_, i) => ({
    key: `sample-${i}`,
    name: names[i % 2],
    ...(i === 0 && view.sessions.length === 0 ? { tone: 'waiting', label: t('Chờ bạn', 'Waiting for you') } : { tone: 'busy', label: t('Đang chạy', 'Running') }),
    model: 'Opus 5.6',
    context: { percent: 45, level: null },
    since: t('12 phút', '12 min'),
  }));
  const gauge = (label, percent) => ({ label, percent, level: null, reset: '12:55' });
  return {
    ...view,
    headline: view.headline || t('1 session đang chờ bạn', '1 session waiting for you'),
    limits: view.limits ?? { title: 'Claude', gauges: [gauge(t('5 giờ', '5 hours'), 62), gauge(t('Tuần', 'Week'), 30)] },
    sessions: [...view.sessions, ...samples],
  };
}

export function mountPhoto(stage) {
  const time = h('span');
  const seconds = h('span', { class: 'photo-seconds' });
  const nodes = {
    clock: h('time', { class: 'photo-clock' }, time, seconds),
    date: h('p'),
    headline: h('p', { class: 'photo-headline from-server' }),
    pc: h('div', { class: 'from-server' }),
    limits: h('div', { class: 'from-server' }),
    sessions: h('ul', { class: 's-list s-two from-server' }),
  };
  for (const name of BLOCKS) nodes[name].dataset.block = name;
  const canvas = h('canvas', { class: 'photo-effect', 'aria-hidden': 'true' });
  const picture = h('div', { class: 'photo-picture' });
  const art = h('div', { class: 'photo-art', 'aria-hidden': 'true' }, picture);
  const root = h('div', { class: 'photo' }, art, canvas, ...BLOCKS.map(name => nodes[name]));
  stage.append(root);

  const next = random(7);
  const particles = Array.from({ length: PARTICLES }, () => ({ x: next(), y: next(), depth: 0.4 + next() * 0.6, phase: next() * TURN }));
  let design = loadDesign();
  let places = null;
  let shape = 'wide';
  /** What the server last sent, and that with samples where the editor needs them. */
  let received = null;
  let view = null;
  let editor = null;
  let width = 0;
  let height = 0;

  const frames = animator(20, now => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    if (design.effect === 'none') return;
    const snow = design.effect === 'snow';
    ctx.fillStyle = snow ? '#ffffff' : '#e4eef4';
    for (const { x, y, depth, phase } of particles) {
      const size = height * (snow ? 0.005 : 0.012) * depth;
      // Slowly to the left and down; out at one side, in again at the other.
      const across = (((x - now * (snow ? 0.004 : 0.012) * depth) % 1) + 1) % 1;
      const down = (y + now * (snow ? 0.03 : 0.009) * depth) % 1;
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.45 * depth;
      ctx.translate(across * (width + size * 4) - size * 2, down * (height + size * 4) - size * 2 + (snow ? 0 : Math.sin(now * 0.5 + phase) * size * 2));
      ctx.beginPath();
      if (snow) {
        ctx.arc(0, 0, size, 0, TURN);
      } else {
        ctx.rotate(phase + now * 0.35 * depth);
        // Seen from the side as it turns over.
        ctx.scale(1, 0.25 + 0.3 * Math.abs(Math.sin(now * 0.6 + phase)));
        ctx.moveTo(-size, 0);
        ctx.quadraticCurveTo(0, -size * 1.3, size, 0);
        ctx.quadraticCurveTo(0, size * 0.9, -size, 0);
      }
      ctx.fill();
      ctx.restore();
    }
  });

  /** Puts every block in its place and gives it its look. */
  function arrange() {
    if (!view || !width || !height) return;
    places = placesOf(shape, width / height, design.places[shape], { pc: view.pc.length, limits: view.limits?.gauges.length ?? 0, sessions: view.sessions.length });
    setAttr(root, 'data-shape', shape);

    for (const name of BLOCKS) {
      const { style } = nodes[name];
      const { x, y, edge, align, font } = places[name];
      const own = design.blocks[name];
      style.fontSize = `${font}cqh`;
      style.top = edge === 'top' ? `${y}%` : 'auto';
      style.bottom = edge === 'bottom' ? `${y}%` : 'auto';
      // Centered between two ends equally far from `x`. A transform would do too, but it would put
      // the shade of this block over the text of the one before; see photo.css.
      style.left = { left: `${x}%`, center: `${x - 100}%`, right: 'auto' }[align];
      style.right = { left: 'auto', center: `${-x}%`, right: `${100 - x}%` }[align];
      if (WITH_WIDTH.has(name)) style.setProperty('--width', `${places[name].width}cqw`);

      const color = own.color ?? design.color;
      const { shade, accent, alert, bar, ink, inkAlert } = tones(color, design.accent);
      const values = { text: color, accent, alert, bar, ink, 'ink-alert': inkAlert, night: shade, shade: own.shade / 100 };
      for (const [variable, value] of Object.entries(values)) style.setProperty(`--${variable}`, String(value));
      const family = own.font ?? design.font;
      style.fontFamily = `'${family === OWN_FONT ? OWN_FAMILY : family}', 'Philosopher', serif`;
      style.fontWeight = own.bold ? '700' : '400';
    }
    nodes.sessions.style.setProperty('--columns', String(places.sessions.columns));

    const { x, y, zoom, full } = places.picture;
    setAttr(art, 'data-full', String(full));
    picture.style.backgroundPosition = `${x}% ${y}%`;
    picture.style.transformOrigin = `${x}% ${y}%`;
    // A blurred picture fades at its edges, so it is made a little larger than the screen.
    picture.style.transform = `scale(${zoom / 100 + design.blur * 0.0012})`;
    picture.style.filter = design.blur ? `blur(${design.blur * 0.04}cqh)` : '';
    art.style.setProperty('--dim', String(design.dim / 100));
  }

  function draw() {
    if (!received) return;
    // Before the list is written: another shape can have another number of lines.
    if (width && height) shape = shapeOf(width / height);
    const rows = design.places[shape].sessions.rows ?? 4;
    view = editor ? withSamples(received, rows) : received;
    setAttr(root, 'data-state', view.state);
    setText(time, `${view.hours}:${view.minutes}`);
    setText(seconds, view.seconds);
    seconds.hidden = !design.blocks.clock.seconds;
    setText(nodes.date, view.date);
    setText(nodes.headline, view.headline);
    rebuild(nodes.pc, view.pc, () => [gaugeGroup('PC', view.pc)]);
    rebuild(nodes.limits, view.limits, () => [view.limits && gaugeGroup(view.limits.title, view.limits.gauges)]);
    sessionList(nodes.sessions, view, rows, () => '');
    arrange();

    // The headline already says when there is no session.
    const empty = { headline: !view.headline, pc: view.pc.length === 0, limits: !view.limits, sessions: view.sessions.length === 0 };
    for (const name of BLOCKS) nodes[name].hidden = Boolean(empty[name]) || places?.[name].shown === false;
    const moving = view.motion && design.effect !== 'none';
    frames.run(moving);
    if (!moving) frames.once();
    editor?.refresh();
  }

  const stopWatching = watchSize(root, (w, h) => {
    [width, height] = [w, h];
    canvas.width = w;
    canvas.height = h;
    draw();
  });
  const stopPicture = ownPicture.watch(found => {
    picture.style.backgroundImage = found ? `url("${found.url}")` : '';
  });

  // The browser swaps the font in by itself; it only has to be read.
  const stopFont = ownFont.watch(() => {});

  return {
    update(incoming) {
      received = incoming;
      draw();
    },
    /** Lets someone arrange the blocks; `onClose` is called when they are done. */
    edit(onClose) {
      editor ??= openEditor({
        root,
        nodes,
        design: () => design,
        shape: () => shape,
        places: () => places,
        change(changed) {
          design = settle(changed);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(design));
          draw();
        },
        onClose() {
          editor = null;
          draw();
          onClose();
        },
      });
      draw();
    },
    destroy() {
      editor?.close();
      frames.run(false);
      stopWatching();
      stopPicture();
      stopFont();
    },
  };
}

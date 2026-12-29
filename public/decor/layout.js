// Where everything of someone's own theme stands and how it looks: the defaults, what may be
// changed, and the sums behind moving things about. No DOM in here, so that it can be tested.
//
// A design has one look, and a set of places for each shape of screen, since what fits a monitor
// does not fit a phone. Only what was changed is in it; the rest comes from `placesOf`.

export const BLOCKS = ['clock', 'date', 'headline', 'pc', 'limits', 'sessions'];
/** These have a width of their own. The others are as wide as their text. */
export const WITH_WIDTH = new Set(['pc', 'limits', 'sessions']);
export const SHAPES = ['wide', 'strip', 'tall'];
export const EFFECTS = ['petals', 'snow', 'none'];

/** The fonts that come with the app; all of them have the Vietnamese letters. `bold`: there is a heavier one too. */
export const FONTS = {
  Philosopher: { bold: true },
  'Be Vietnam Pro': { bold: true },
  'Barlow Condensed': { bold: true },
  'Chakra Petch': { bold: true },
  Bitter: { bold: true },
  'EB Garamond': { bold: false },
  Handjet: { bold: true },
  VT323: { bold: false },
  'Tilt Neon': { bold: false },
};
export const OWN_FONT = 'own';

/** The least and the most of every number that can be set. */
export const LIMITS = {
  size: [30, 400],
  width: [10, 100],
  rows: [1, 8],
  columns: [1, 3],
  zoom: [100, 300],
  dim: [0, 90],
  blur: [0, 100],
  shade: [0, 100],
};

// What a saved value has to be; anything else comes out as undefined. See `valid`.
export const number = (min, max) => value => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : undefined);
export const whole = (min, max) => value => number(min, max)(typeof value === 'number' ? Math.round(value) : value);
export const flag = value => (typeof value === 'boolean' ? value : undefined);
export const oneOf = values => value => (values.includes(value) ? value : undefined);
export const color = value => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined);
export const font = oneOf([...Object.keys(FONTS), OWN_FONT]);
const percent = number(0, 100);

const LOOK = { font, color, accent: color, effect: oneOf(EFFECTS), dim: number(...LIMITS.dim), blur: number(...LIMITS.blur) };
const STYLE = { font, color, bold: flag, shade: number(...LIMITS.shade), seconds: flag };
const PLACE = {
  shown: flag,
  x: percent,
  y: percent,
  edge: oneOf(['top', 'bottom']),
  align: oneOf(['left', 'center', 'right']),
  size: number(...LIMITS.size),
  width: number(...LIMITS.width),
  rows: whole(...LIMITS.rows),
  columns: whole(...LIMITS.columns),
};
const PICTURE = { x: percent, y: percent, zoom: number(...LIMITS.zoom), full: flag };

/** `null` in `accent`, or in a block's `font` and `color`: nothing was picked, so it follows the rest. */
const DEFAULT_LOOK = { font: 'Philosopher', color: '#e6e2d0', accent: null, effect: 'petals', dim: 0, blur: 0 };
const DEFAULT_STYLE = { font: null, color: null, bold: false, shade: 70, seconds: false };

/** What is right among saved values, whatever these are. */
export function valid(checks, saved) {
  const result = {};
  for (const [name, check] of Object.entries(checks)) {
    const value = check(saved?.[name]);
    if (value !== undefined) result[name] = value;
  }
  return result;
}

/** A whole design out of what was saved, whatever that is: another version may have written it. */
export function settle(saved) {
  return {
    ...DEFAULT_LOOK,
    ...valid(LOOK, saved),
    blocks: Object.fromEntries(BLOCKS.map(name => [name, { ...DEFAULT_STYLE, ...valid(STYLE, saved?.blocks?.[name]) }])),
    places: Object.fromEntries(
      SHAPES.map(shape => {
        const own = saved?.places?.[shape];
        return [shape, { picture: valid(PICTURE, own?.picture), ...Object.fromEntries(BLOCKS.map(name => [name, valid(PLACE, own?.[name])])) }];
      }),
    ),
  };
}

export const shapeOf = aspect => (aspect >= 2.2 ? 'strip' : aspect <= 0.9 ? 'tall' : 'wide');

// ---------- where things stand ----------

/** Heights of text in shares of its own size. */
const LINE = 1.3;
const gaugesHeight = lines => (lines ? LINE + 0.35 + lines * LINE + (lines - 1) * 0.25 : 0);
const sessionHeight = 0.7 + LINE * 1.12 + LINE;

/**
 * The place of every block on a screen that is `aspect` times as wide as it is high. `own` is what was
 * changed for this shape, `counts` how many lines there are to show: { pc, limits, sessions }.
 *
 * `x`, `y` and `width` are in percent of the screen. `x` is the edge that `align` names, or the middle;
 * `y` counts from `edge`, so that a list at the bottom grows upwards. `font` is the size of the text
 * in percent of the screen's height, with the block's own `size` in it.
 *
 * Until it is moved, a block keeps clear of the one before it, also when that one is made larger.
 */
export function placesOf(shape, aspect, own, counts) {
  const [tall, strip] = [shape === 'tall', shape === 'strip'];
  const unit = tall ? Math.min(2.1, 3.9 * aspect) : strip ? Math.min(5.4, 1.4 * aspect) : Math.min(3, 1.75 * aspect);
  const small = unit * (tall ? 1 : strip ? 0.76 : 0.88);
  const base = {
    clock: tall ? Math.min(13, 25 * aspect) : strip ? Math.min(27, 10 * aspect) : Math.min(22, 12.4 * aspect),
    date: unit * 1.15,
    headline: unit,
    pc: small,
    limits: small,
    sessions: unit,
  };
  // One that was moved away no longer pushes the next.
  const sizeOf = name => (own[name]?.y === undefined ? (own[name]?.size ?? 100) : 100) / 100;
  const isShown = name => own[name]?.shown !== false;

  const [left, top] = tall ? [5, 3.4] : strip ? [2.4, 6] : [3.4, 5];
  const column = tall ? 90 : 27;
  const gap = tall ? 1.2 : 1.35;
  const dateTop = top + base.clock * sizeOf('clock') * 0.9 + base.date * (strip ? 0.3 : 0.5);
  const text = { edge: 'top', align: 'left', x: left };
  const box = { align: 'left', width: column };
  const pcHeight = isShown('pc') && counts.pc ? gaugesHeight(counts.pc) * small * sizeOf('pc') + gap : 0;
  const limitsHeight = isShown('limits') && counts.limits ? gaugesHeight(counts.limits) * small * sizeOf('limits') + gap : 0;

  const rows = own.sessions?.rows ?? 4;
  const defaults = {
    clock: { ...text, y: top },
    date: { ...text, y: dateTop },
    headline: { ...text, y: dateTop + base.date * sizeOf('date') * LINE },
  };
  if (strip) {
    defaults.limits = { ...box, x: left, y: top, edge: 'bottom' };
    defaults.pc = { ...box, x: left, y: top + limitsHeight, edge: 'bottom' };
    defaults.sessions = { ...box, x: 100 - left - column, y: 14, edge: 'top', columns: 1 };
  } else if (tall) {
    const lines = isShown('sessions') ? Math.min(counts.sessions, rows) : 0;
    const listHeight = lines && lines * (sessionHeight * unit * sizeOf('sessions') + 0.4) + 1.4;
    defaults.sessions = { ...box, x: left, y: top, edge: 'bottom', columns: 1 };
    defaults.limits = { ...box, x: left, y: top + listHeight, edge: 'bottom' };
    defaults.pc = { ...box, x: left, y: top + listHeight + limitsHeight, edge: 'bottom' };
  } else {
    defaults.pc = { ...box, x: 100 - left - column, y: top, edge: 'top' };
    defaults.limits = { ...box, x: 100 - left - column, y: top + pcHeight, edge: 'top' };
    defaults.sessions = { x: left, y: 4.6, edge: 'bottom', align: 'left', width: 100 - 2 * left, columns: 2 };
  }

  const places = {};
  for (const name of BLOCKS) {
    const place = { shown: true, size: 100, ...defaults[name], ...own[name] };
    if (name === 'sessions') place.rows = rows;
    places[name] = { ...place, font: (base[name] * place.size) / 100 };
  }
  places.picture = { x: 50, y: strip ? 24 : tall ? 0 : 40, zoom: 100, full: false, ...own.picture };
  return places;
}

/** The `x` that keeps a box where it is when it is held by another side. Boxes are { left, top, width, height } in percent. */
export const heldAt = (box, align) => box.left + box.width * { left: 0, center: 0.5, right: 1 }[align];

/** `y` and `edge` of a box: from the bottom once its middle is in the lower half. */
export function standing({ top, height }) {
  return top + height / 2 > 50 ? { edge: 'bottom', y: 100 - top - height } : { edge: 'top', y: top };
}

/** Moves a box back onto the screen. One that is too large for it stays at the left or the top. */
export function onScreen(box) {
  const fit = (start, length) => Math.max(0, Math.min(start, 100 - length));
  return { ...box, left: fit(box.left, box.width), top: fit(box.top, box.height) };
}

const MARGIN = 3.4;

/**
 * Pulls a box to the lines it nearly touches: the margins and the middle of the screen, and the edges
 * and middles of the other boxes. `reach` is how near that is, { x, y }. Gives the box and the lines met.
 */
export function snapped(box, others, reach) {
  const result = { ...box, lines: { x: null, y: null } };
  for (const [axis, start, length] of [['x', 'left', 'width'], ['y', 'top', 'height']]) {
    const lines = [MARGIN, 50, 100 - MARGIN, ...others.flatMap(other => [0, 0.5, 1].map(part => other[start] + other[length] * part))];
    let nearest = reach[axis];
    for (const line of lines) {
      for (const part of [0, 0.5, 1]) {
        const away = line - (box[start] + box[length] * part);
        if (Math.abs(away) < nearest) {
          nearest = Math.abs(away);
          result[start] = box[start] + away;
          result.lines[axis] = line;
        }
      }
    }
  }
  return result;
}

// ---------- colors that can be read ----------

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(at => {
    const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * What goes with a color of text: the shade behind it (dark behind light text, light behind dark text),
 * the colors of states, and the text on a line filled with that color, which marks a waiting session.
 */
export function tones(text, accent) {
  const isLight = contrast(text, '#000000') > contrast(text, '#ffffff');
  const ink = isLight ? '#14182a' : '#ffffff';
  return {
    shade: isLight ? '7, 12, 28' : '255, 255, 255',
    accent: accent ?? (isLight ? '#9fd0f5' : '#1c4f86'),
    alert: isLight ? '#ff9aa4' : '#a3142a',
    bar: isLight ? '#f0485c' : '#a3142a',
    ink,
    inkAlert: ['#b3182f', '#ff9aa4'].find(red => contrast(red, text) >= 4.5) ?? ink,
  };
}

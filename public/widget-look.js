// How the widget looks: what can be set, and what a design of one's own comes out as. No DOM in
// here, so that it can be tested. widget-themes.css draws the looks, widget-panel.js changes them.

import { color, flag, font, LIMITS as DECOR, number, OWN_FONT, oneOf, tones, valid, whole } from './decor/layout.js';

/** `plain` is the dashboard's; the others are named after the theme of the decor screen they take after. */
export const LOOKS = ['plain', 'flip', 'neon', 'terminal', 'pixel', 'nixie', 'hifi', 'calendar', 'orbit', 'hud', 'lantern', 'photo'];

/** The least and the most of every number that can be set. */
export const LIMITS = {
  size: [80, 160],
  width: [280, 560],
  rows: [1, 12],
  zoom: DECOR.zoom,
  veil: [0, 95],
  blur: [0, 100],
};

const percent = number(0, 100);
const CHECKS = {
  look: oneOf(LOOKS),
  size: whole(...LIMITS.size),
  width: whole(...LIMITS.width),
  rows: whole(...LIMITS.rows),
  clock: flag,
  limits: flag,
  pc: flag,
  font,
  color,
  accent: color,
  x: percent,
  y: percent,
  zoom: number(...LIMITS.zoom),
  veil: number(...LIMITS.veil),
  blur: number(...LIMITS.blur),
};
/**
 * `width` is in pixels at 100 % of `size`. From `font` on, everything is for one's own look alone.
 * `null` means that nothing was picked: the clock then comes with every look but the plain one, and
 * font and colors are those of the decor screen.
 */
const DEFAULTS = {
  look: 'plain', size: 100, width: 340, rows: 5, clock: null, limits: true, pc: true,
  font: null, color: null, accent: null, x: 50, y: 50, zoom: 100, veil: 70, blur: 0,
};

/** A whole set of choices out of what was saved, whatever that is. */
export const settle = saved => ({ ...DEFAULTS, ...valid(CHECKS, saved) });

export const hasClock = ({ look, clock }) => clock ?? look !== 'plain';

/** The font and colors of one's own look. `design` is that of the decor screen, for what was not picked here. */
export function ownStyle(chosen, design) {
  const text = chosen.color ?? design.color;
  const family = chosen.font ?? design.font;
  const around = tones(text, chosen.accent ?? design.accent);
  return {
    // In case someone's own font has been removed since.
    family: family === OWN_FONT ? null : family,
    text,
    ...around,
    // White is the ink on dark text, which stands on a light ground.
    scheme: around.ink === '#ffffff' ? 'light' : 'dark',
  };
}

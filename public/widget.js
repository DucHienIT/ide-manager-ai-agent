// The widget: the state of every session in a window small enough to stay on top of the others.
// The desktop app (desktop/) shows this page and lends it a few commands. In a browser it works
// too, as a page that only looks.

import {
  $, agentOf, byUrgency, contextOf, follow, h, icon, limitGauges, meter, overview, pad, pcGauges, rebuild, roughly, setAttr, setFavicon, setText, stateOf,
} from './common.js';
import { percentText, resetMark } from './decor/kit.js';
import { settle as settleDesign } from './decor/layout.js';
import { OWN_FAMILY, widgetFont, widgetPicture } from './decor/own.js';
import { language, localize, t, translateHtml } from './i18n.js';
import { hasClock, ownStyle, settle } from './widget-look.js';
import { makePanel } from './widget-panel.js';

const invoke = window.__TAURI__?.core.invoke;
/**
 * Asks the app for something. There is nothing to do about a refusal but leave a trace of it. The
 * first call also logs that Tauri switches to its second way of passing messages: the page's
 * Content-Security-Policy rules out the first, and stays that strict on purpose.
 */
const ask = (command, args) => void invoke?.(command, args).catch(console.error);

function openDashboard(session = null) {
  if (invoke) ask('open_dashboard', { session });
  else window.open(session ? `/#s=${encodeURIComponent(session)}` : '/', 'idem-dashboard');
}

/** Goes to where the session is open. If the app cannot tell where that is, the dashboard shows its details. */
function openSession({ key, source }) {
  if (!invoke) {
    openDashboard(key);
    return;
  }
  invoke('open_session', { session: source }).catch(reason => {
    console.warn(reason);
    openDashboard(key);
  });
}

// ---------- how it looks ----------

const LOOK_KEY = 'idem-widget-look';
/** What was designed for the decor screen: see decor/photo.js. */
const DESIGN_KEY = 'idem-decor-design';

function saved(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
let look = settle(saved(LOOK_KEY));
let design = settleDesign(saved(DESIGN_KEY));
/** The picture and the font of one's own look, opened. They are only read once that look is picked. */
const files = { picture: null, font: null };
let stopFiles = null;

function watchFiles(wanted) {
  if (wanted === Boolean(stopFiles)) return;
  if (!wanted) {
    stopFiles();
    stopFiles = null;
    return;
  }
  const stops = Object.entries({ picture: widgetPicture, font: widgetFont }).map(([name, file]) =>
    file.watch(found => {
      files[name] = found;
      paintOwn();
      panel.fill();
    }),
  );
  stopFiles = () => stops.forEach(stop => stop());
}

/** The look someone designs: its values go to widget-themes.css, the picture behind everything else. */
function paintOwn() {
  if (look.look !== 'photo') return;
  const { family, text, scheme, shade, accent, alert, ink, inkAlert } = ownStyle(look, design);
  const values = { text, scheme, shade, accent, alert, ink, 'ink-alert': inkAlert, veil: look.veil / 100, font: `'${family ?? OWN_FAMILY}'` };
  for (const [name, value] of Object.entries(values)) document.body.style.setProperty(`--own-${name}`, String(value));
  const { style } = $('art').firstElementChild;
  style.backgroundImage = files.picture ? `url("${files.picture.url}")` : '';
  style.backgroundPosition = style.transformOrigin = `${look.x}% ${look.y}%`;
  // A blurred picture fades at its edges, so it is made a little larger than the widget.
  style.transform = `scale(${look.zoom / 100 + look.blur * 0.002})`;
  style.filter = look.blur ? `blur(${look.blur * 0.2}px)` : '';
}

/** The height of the page is not that of the body, which is scaled. */
const measure = () =>
  ask('fit', { height: Math.ceil(document.documentElement.getBoundingClientRect().height), width: Math.round((look.width * look.size) / 100) });

/** The app makes the window no higher than this. */
const MAX_HEIGHT = 1000;

function paint() {
  const { body } = document;
  setAttr(body, 'data-look', look.look);
  const scale = look.size / 100;
  body.style.zoom = String(scale);
  // The app's window is as high as the page asks for, so the page has to know where the screen ends.
  body.style.setProperty('--room', invoke ? `${Math.min(screen.availHeight - 16, MAX_HEIGHT) / scale}px` : `calc(100dvh / ${scale})`);
  $('art').hidden = look.look !== 'photo';
  watchFiles(look.look === 'photo');
  paintOwn();
  // While its look is being changed, a folded widget shows all of it.
  $('body').hidden = folded && !panel.isOpen();
  connect();
  draw();
  measure();
}

const panel = makePanel({
  chosen: () => look,
  change(changed) {
    look = changed;
    localStorage.setItem(LOOK_KEY, JSON.stringify(look));
    paint();
    panel.refresh();
  },
  files: () => files,
  style: () => ownStyle(look, design),
  onShow: paint,
});

// ---------- drawing ----------

let snapshot = null;
/** The machine's figures; null until they are known. */
let pc = null;
let live = true;

function row(s) {
  const button = h(
    'button',
    { type: 'button', class: 'w-row', 'data-tone': s.tone },
    h('span', { class: 'w-mark' }, icon(s.tone)),
    h('strong', null, s.name),
    h('span', { class: 'w-since' }, s.since),
    h('span', { class: 'w-state' }, s.about),
    s.context && h('span', { class: 'w-context', 'data-level': s.context.level }, `ctx ${s.context.percent}%`),
  );
  button.addEventListener('click', () => openSession(s));
  return h('li', { 'data-key': s.key }, button);
}

/** The list is as high as the sessions that were asked for; the others are a scroll away. */
function limitRows() {
  const list = $('rows');
  const [first, below] = [list.firstElementChild, list.children[look.rows]];
  setAttr(list, 'data-scrolls', below ? 'true' : null);
  // Measured, since every look has a font of its own. A folded widget has no heights.
  if (first?.offsetHeight !== 0) list.style.maxHeight = below ? `${below.offsetTop - list.offsetTop}px` : '';
}

function limit(gauge) {
  const bar = meter();
  bar.set(gauge.label, gauge.percent, gauge.level);
  return h('div', { class: 'w-limit' }, h('span', null, gauge.label), bar.node, h('strong', null, `${gauge.percent}%`), resetMark(gauge));
}

function drawPc() {
  $('pc').hidden = !look.pc;
  const gauges = pcGauges(pc);
  rebuild($('pc'), gauges, () =>
    gauges.map(gauge => {
      const bar = meter();
      bar.set(gauge.label, gauge.percent ?? 0, gauge.level);
      return h('div', null, h('span', null, gauge.label), bar.node, h('strong', null, percentText(gauge)));
    }),
  );
}

/** Each digit by itself, for the looks where it has a card or a tube of its own. */
function drawClock(now) {
  $('clock').hidden = !hasClock(look);
  if ($('clock').hidden) return;
  const date = new Date(now);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const locale = language === 'vi' ? 'vi-VN' : 'en-GB';
  const [weekday, day] = [{ weekday: 'long' }, { day: 'numeric', month: 'long' }].map(part => date.toLocaleDateString(locale, part));
  rebuild($('clock'), [time, day], () => [
    h('time', null, h('span', { class: 'sr-only' }, time), h('span', { class: 'w-digits', 'aria-hidden': 'true' }, [...time].map(sign => h(sign === ':' ? 'i' : 'b', null, sign)))),
    h('p', null, h('strong', null, weekday), h('span', null, day)),
  ]);
}

/** The session on top of the list and its state, as last drawn. */
let topmost = '';

let reported = '';
/** The tray icon and its menu follow the page. */
function report(state, headline) {
  const now = JSON.stringify([state, headline, language]);
  if (now === reported) return;
  reported = now;
  ask('report', { state, headline, language });
}

/** As `Session` in desktop/src/session.rs has it. */
const sourceOf = s => ({ id: s.sessionId, pid: s.pid, folder: s.cwd, from: s.entrypoint });

let known = '';
/** The app goes to a session by itself when a notification is clicked, which only names its key. */
function tellSessions(sessions) {
  const now = JSON.stringify(sessions.map(s => [s.key, sourceOf(s)]).sort(([a], [b]) => (a < b ? -1 : 1)));
  if (now === known) return;
  known = now;
  ask('know_sessions', { sessions: Object.fromEntries(JSON.parse(now)) });
}

function draw() {
  const now = Date.now();
  drawClock(now);
  drawPc();
  if (!snapshot && live) return;
  const sessions = byUrgency(snapshot?.sessions ?? []);
  const { state, headline } = live ? overview(sessions) : { state: 'none', headline: t('Mất kết nối, đang thử lại…', 'Connection lost, retrying…') };
  setAttr($('signal'), 'data-state', state);
  // Some looks change as a whole.
  setAttr(document.body, 'data-state', state);
  setText($('headline'), headline);
  setAttr($('headline'), 'title', headline);
  setAttr($('body'), 'data-stale', live ? null : 'true');
  setFavicon(state);
  report(state, headline);
  if (snapshot) tellSessions(snapshot.sessions);

  const severalAgents = new Set(sessions.map(s => s.agent)).size > 1;
  const rows = sessions.map(s => {
    const { tone, label } = stateOf(s);
    return {
      key: s.key,
      source: sourceOf(s),
      name: s.name,
      tone,
      about: [severalAgents && agentOf(s.agent).name, (s.status === 'waiting' && s.waitingLabel) || label].filter(Boolean).join(' · '),
      since: s.statusSince && s.status !== 'unknown' ? roughly(now - s.statusSince) : '',
      context: contextOf(s),
    };
  });
  const list = $('rows');
  const focused = document.activeElement?.closest('#rows li')?.dataset.key;
  const { scrollTop } = list;
  rebuild(list, rows, () => rows.map(row));
  list.hidden = rows.length === 0;
  limitRows();
  if (focused && !list.contains(document.activeElement)) {
    [...list.children].find(li => li.dataset.key === focused)?.querySelector('button').focus({ preventScroll: true });
  }
  // A list that was left scrolled down must not hide the next session that needs someone. It waits
  // for the pointer to leave, though.
  const top = JSON.stringify([rows[0]?.key, rows[0]?.tone]);
  const goesUp = top !== topmost && !list.matches(':hover');
  if (goesUp) topmost = top;
  const wanted = goesUp ? 0 : scrollTop;
  if (list.scrollTop !== wanted) list.scrollTop = wanted;

  const limits = look.limits ? limitGauges(snapshot?.quotas ?? [], now) : null;
  $('limits').hidden = !limits;
  rebuild($('limits'), limits, () => (limits ? [h('h2', null, t(`Hạn mức ${limits.title}`, `${limits.title} usage limits`)), ...limits.gauges.map(limit)] : []));
}

setInterval(draw, 1000);

// ---------- the connection ----------

let connection = null;
/** Has the machine measured only while its figures are in sight, which takes a connection of its own kind. */
function connect() {
  const withPc = look.pc && !$('body').hidden;
  if (connection?.withPc === withPc) return;
  connection?.stop();
  pc = null;
  const stop = follow({
    onState: incoming => {
      snapshot = localize(incoming);
      draw();
    },
    onConnection: state => {
      live = state === 'live';
      draw();
    },
    onPc: withPc
      ? stats => {
          pc = stats;
          drawPc();
        }
      : null,
  });
  connection = { withPc, stop };
}

// ---------- the window ----------

const FOLDED_KEY = 'idem-widget-folded';
let folded = localStorage.getItem(FOLDED_KEY) === 'true';
setAttr($('fold'), 'aria-expanded', String(!folded));
$('fold').addEventListener('click', () => {
  folded = !folded;
  localStorage.setItem(FOLDED_KEY, String(folded));
  setAttr($('fold'), 'aria-expanded', String(!folded));
  paint();
});

$('open').addEventListener('click', () => openDashboard());

if (invoke) {
  $('hide').hidden = false;
  $('hide').addEventListener('click', () => ask('hide'));
  addEventListener('contextmenu', event => {
    event.preventDefault();
    ask('menu');
  });
  // The window is as tall as what is in it.
  new ResizeObserver(measure).observe(document.documentElement);
}

// ---------- start ----------

const theme = localStorage.getItem('idem-theme');
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
translateHtml();
// These are changed in another window: the first two on the dashboard, the last on the decor screen.
addEventListener('storage', event => {
  if (event.key === 'idem-lang' || event.key === 'idem-theme') location.reload();
  if (event.key !== DESIGN_KEY) return;
  design = settleDesign(saved(DESIGN_KEY));
  paintOwn();
  panel.refresh();
});
paint();

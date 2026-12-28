// The widget: the state of every session in a window small enough to stay on top of the others.
// The desktop app (desktop/) shows this page and lends it a few commands. In a browser it works
// too, as a page that only looks.

import {
  $, agentOf, byUrgency, contextOf, follow, h, icon, limitGauges, meter, overview, rebuild, roughly, setAttr, setFavicon, setText, stateOf,
} from './common.js';
import { fit, moreSessions, resetMark } from './decor/kit.js';
import { language, localize, t, translateHtml } from './i18n.js';

/** With more sessions than this, the last line says how many are left out. */
const ROOM = 5;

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

// ---------- drawing ----------

let snapshot = null;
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
  button.addEventListener('click', () => openDashboard(s.key));
  return h('li', null, button);
}

function limit(gauge) {
  const bar = meter();
  bar.set(gauge.label, gauge.percent, gauge.level);
  return h('div', { class: 'w-limit' }, h('span', null, gauge.label), bar.node, h('strong', null, `${gauge.percent}%`), resetMark(gauge));
}

let reported = '';
/** The tray icon and its menu follow the page. */
function report(state, headline) {
  const now = JSON.stringify([state, headline, language]);
  if (now === reported) return;
  reported = now;
  ask('report', { state, headline, language });
}

function draw() {
  if (!snapshot && live) return;
  const now = Date.now();
  const sessions = byUrgency(snapshot?.sessions ?? []);
  const { state, headline } = live ? overview(sessions) : { state: 'none', headline: t('Mất kết nối, đang thử lại…', 'Connection lost, retrying…') };
  setAttr($('signal'), 'data-state', state);
  setText($('headline'), headline);
  setAttr($('headline'), 'title', headline);
  setAttr($('body'), 'data-stale', live ? null : 'true');
  setFavicon(state);
  report(state, headline);

  const severalAgents = new Set(sessions.map(s => s.agent)).size > 1;
  const { shown, more } = fit(sessions, ROOM);
  const rows = shown.map(s => {
    const { tone, label } = stateOf(s);
    return {
      key: s.key,
      name: s.name,
      tone,
      about: [severalAgents && agentOf(s.agent).name, (s.status === 'waiting' && s.waitingLabel) || label].filter(Boolean).join(' · '),
      since: s.statusSince && s.status !== 'unknown' ? roughly(now - s.statusSince) : '',
      context: contextOf(s),
    };
  });
  const focused = [...$('rows').children].findIndex(li => li.contains(document.activeElement));
  rebuild($('rows'), [rows, more], () => [...rows.map(row), more > 0 && h('li', { class: 'w-more' }, moreSessions(more))]);
  if (focused >= 0 && !$('rows').contains(document.activeElement)) $('rows').children[focused]?.querySelector('button')?.focus();
  $('rows').hidden = rows.length === 0;

  const limits = limitGauges(snapshot?.quotas ?? [], now);
  $('limits').hidden = !limits;
  rebuild($('limits'), limits, () => (limits ? [h('h2', null, t(`Hạn mức ${limits.title}`, `${limits.title} usage limits`)), ...limits.gauges.map(limit)] : []));
}

setInterval(draw, 1000);

// ---------- the window ----------

const FOLDED_KEY = 'idem-widget-folded';
function fold(folded) {
  $('body').hidden = folded;
  setAttr($('fold'), 'aria-expanded', String(!folded));
}
fold(localStorage.getItem(FOLDED_KEY) === 'true');
$('fold').addEventListener('click', () => {
  const folded = !$('body').hidden;
  localStorage.setItem(FOLDED_KEY, String(folded));
  fold(folded);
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
  new ResizeObserver(() => ask('fit', { height: Math.ceil(document.body.getBoundingClientRect().height) })).observe(document.body);
}

// ---------- start ----------

const theme = localStorage.getItem('idem-theme');
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
translateHtml();
// Both are picked on the dashboard, in another window.
addEventListener('storage', event => {
  if (event.key === 'idem-lang' || event.key === 'idem-theme') location.reload();
});

follow({
  onState: incoming => {
    snapshot = localize(incoming);
    draw();
  },
  onConnection: state => {
    live = state === 'live';
    draw();
  },
});

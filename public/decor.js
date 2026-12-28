// The decor screen: a clock with a little of everything else, for a second monitor on the desk.
// This file turns what the server sends into a small `view` once a second; the themes in decor/
// draw it, each in its own way.

import { $, agentOf, byUrgency, clock, contextOf, duration, follow, h, overview, pad, quotaLevel, rebuild, setAttr, setFavicon, setText, stateOf } from './common.js';
import { mountCalendar } from './decor/calendar.js';
import { mountFlip } from './decor/flip.js';
import { mountHifi } from './decor/hifi.js';
import { mountHud } from './decor/hud.js';
import { mountLantern } from './decor/lantern.js';
import { mountNeon } from './decor/neon.js';
import { mountNixie } from './decor/nixie.js';
import { mountOrbit } from './decor/orbit.js';
import { mountPixel } from './decor/pixel.js';
import { mountTerminal } from './decor/terminal.js';
import { language, localize, t, translateHtml } from './i18n.js';

/** Each mounts itself into the stage and returns { update(view), destroy() }. In the order of the panel. */
const THEMES = {
  flip: mountFlip, neon: mountNeon, terminal: mountTerminal, pixel: mountPixel, nixie: mountNixie,
  hifi: mountHifi, calendar: mountCalendar, orbit: mountOrbit, hud: mountHud, lantern: mountLantern,
};

// ---------- options, remembered by this browser ----------

const STORAGE_KEY = 'idem-decor';
const options = { theme: null, brightness: 100, pc: true, names: true, motion: !matchMedia('(prefers-reduced-motion: reduce)').matches, awake: false, hidden: [] };

function loadOptions() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    // Not ours, or damaged: start over.
  }
  for (const [name, value] of Object.entries(saved ?? {})) if (typeof value === typeof options[name] || name === 'theme') options[name] = value;
  if (!Array.isArray(options.hidden)) options.hidden = [];
  // The address wins, so that a tablet can have a bookmark for each theme.
  const linked = new URLSearchParams(location.search).get('theme');
  if (Object.hasOwn(THEMES, linked ?? '')) options.theme = linked;
  if (!Object.hasOwn(THEMES, options.theme ?? '')) options.theme = null;
}

function setOption(name, value) {
  options[name] = value;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
}

// ---------- what a theme gets to draw ----------

let snapshot = null;
let pc = null;
/** The machine's figures of the last three minutes, the oldest first. */
const trend = { cpu: [], ram: [] };
const TREND_LENGTH = 90;
let live = true;

/** The largest unit alone: "12 phút", "3 giờ". A moment counts as a minute, so nothing ticks by the second. */
const roughly = ms => duration(Math.max(60_000, ms)).split(' ').slice(0, 2).join(' ');

const memoryPercent = ({ memory }) => Math.round((memory.used / memory.total) * 100);

/** The machine's own figures. `percent` is null until it is known. A busy processor is no cause for alarm; a full memory is. */
function pcGauges() {
  if (!options.pc) return [];
  const memory = pc && memoryPercent(pc);
  return [
    { id: 'cpu', label: 'CPU', short: 'CPU', percent: pc?.cpuPercent ?? null, level: null },
    { id: 'ram', label: 'RAM', short: 'RAM', percent: memory, level: memory >= 90 ? 'critical' : null },
  ];
}

/** What the server calls a limit's period, and how it is written here. */
const PERIODS = [
  { names: ['Phiên 5 giờ', '5-hour session'], label: () => t('5 giờ', '5 hours') },
  { names: ['Tuần này', 'This week'], label: () => t('Tuần', 'Week') },
];

/** "12:55", or with its day "T5 09:00" when that is not today. */
function resetTime(iso, now) {
  const at = Date.parse(iso ?? '');
  if (!(at > now)) return '';
  const date = new Date(at);
  if (date.toDateString() === new Date(now).toDateString()) return clock(at);
  const day = language === 'vi' ? ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][date.getDay()] : date.toLocaleDateString('en-GB', { weekday: 'short' });
  return `${day} ${clock(at)}`;
}

const MAX_LIMITS = 3;

/** Claude's usage limits; those of another agent only where Claude reports none. */
function limitGauges(now) {
  const quotas = (snapshot?.quotas ?? []).filter(quota => quota.limits.length > 0);
  const quota = quotas.find(({ agent }) => agent === 'claude') ?? quotas[0];
  if (!quota) return null;
  const gauges = quota.limits.map(limit => {
    // "This week · Opus": the period, then what it is for. For everything together it needs no words.
    const [name, scope] = limit.label.split(' · ');
    const rank = PERIODS.findIndex(period => period.names.includes(name));
    const period = PERIODS[rank]?.label() ?? name;
    const only = scope && !['mọi model', 'all models'].includes(scope) ? scope : '';
    return {
      rank: (rank < 0 ? PERIODS.length : rank) + (only ? 0.5 : 0),
      label: [period, only].filter(Boolean).join(' '),
      // For a theme with little room.
      short: only || period,
      percent: limit.percent,
      level: quotaLevel(limit),
      reset: resetTime(limit.resetsAt, now),
    };
  });
  // Where there is no room for all of them, the fullest ones matter.
  const fullest = [...gauges].sort((a, b) => b.percent - a.percent).slice(0, MAX_LIMITS);
  return { title: agentOf(quota.agent).name, gauges: fullest.sort((a, b) => a.rank - b.rank) };
}

/** "claude-opus-5-6" as people say it: "Opus 5.6". Other names stay as they are. */
function modelName(model) {
  const [, family, major, minor] = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2})(?!\d))?/.exec(model ?? '') ?? [];
  if (!family) return model ?? '';
  return `${family[0].toUpperCase()}${family.slice(1)} ${[major, minor].filter(Boolean).join('.')}`;
}

const isHidden = s => options.hidden.includes(s.key);

function viewOf(now) {
  const date = new Date(now);
  const all = snapshot?.sessions ?? [];
  const shown = all.filter(s => !isHidden(s));
  const { state, headline } = snapshot ? overview(shown) : { state: 'none', headline: t('Đang đọc session…', 'Reading sessions…') };
  const locale = language === 'vi' ? 'vi-VN' : 'en-GB';
  return {
    motion: options.motion,
    live,
    now: date,
    hours: pad(date.getHours()),
    minutes: pad(date.getMinutes()),
    seconds: pad(date.getSeconds()),
    /** Hours since midnight, with fraction. */
    dayTime: date.getHours() + date.getMinutes() / 60,
    date: date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    machine: snapshot?.host.name ?? '',
    state,
    /** Empty when there are sessions but all of them are hidden: "no sessions" would be wrong. */
    headline: all.length > 0 && shown.length === 0 ? '' : headline,
    sessions: byUrgency(shown).map(s => ({
      key: s.key,
      agent: s.agent,
      agentName: agentOf(s.agent).name,
      name: options.names ? s.name : agentOf(s.agent).product,
      ...stateOf(s),
      model: modelName(s.model),
      /** { percent, level }, or null when unknown. */
      context: contextOf(s),
      since: s.statusSince && s.status !== 'unknown' ? roughly(now - s.statusSince) : '',
    })),
    /** CPU and RAM, which a theme draws as one thing; empty when switched off. */
    pc: pcGauges(),
    trend,
    /** The usage limits, { title, gauges }; null when no agent reports one. */
    limits: limitGauges(now),
  };
}

// ---------- drawing ----------

const stage = $('stage');
let theme = null;

function draw() {
  const now = Date.now();
  const view = viewOf(now);
  theme?.update(view);
  setFavicon(view.state);
  listSessions();
  setAttr(stage, 'data-live', String(view.live));
  // A picture that never moves can burn into an OLED panel, so all of it wanders a few pixels.
  // The stage is that much larger than the window; see `.stage` in decor.css.
  const minute = Math.floor(now / 60_000);
  stage.style.transform = `translate(${Math.round(8 * Math.cos(minute / 6))}px, ${Math.round(8 * Math.sin(minute / 4))}px)`;
}

function tick() {
  draw();
  setTimeout(tick, 1000 - (Date.now() % 1000));
}

function applyTheme() {
  theme?.destroy();
  stage.replaceChildren();
  // Before anything is picked, the panel is open over the first one.
  const name = options.theme ?? 'flip';
  setAttr(stage, 'data-theme', name);
  theme = THEMES[name](stage);
  for (const input of document.querySelectorAll('input[name="decor"]')) input.checked = input.value === name;
  draw();
}

function pickTheme(name) {
  setOption('theme', name);
  history.replaceState(null, '', `?theme=${name}`);
  applyTheme();
}

// ---------- hiding a session ----------

/** Of sessions long gone, only this many are remembered. */
const MAX_HIDDEN = 200;

function hide(keys) {
  setOption('hidden', [...new Set([...options.hidden, ...keys])].slice(-MAX_HIDDEN));
  draw();
}
function unhide(keys) {
  setOption('hidden', options.hidden.filter(key => !keys.includes(key)));
  draw();
}

function listSessions() {
  const list = $('session-list');
  const rows = byUrgency(snapshot?.sessions ?? []).map(s => ({
    key: s.key,
    name: options.names ? s.name : agentOf(s.agent).product,
    about: `${agentOf(s.agent).name} · ${stateOf(s).label}`,
    hidden: isHidden(s),
  }));
  $('hide-all').hidden = rows.length === 0;
  setText($('hide-all'), rows.every(row => row.hidden) ? t('Hiện tất cả', 'Unhide all') : t('Ẩn tất cả', 'Hide all'));
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  rebuild(list, rows, () =>
    rows.length === 0
      ? [h('li', { class: 'muted' }, t('Chưa có session nào đang mở', 'No sessions open'))]
      : rows.map(row => {
          const action = row.hidden ? t('Hiện', 'Unhide') : t('Ẩn', 'Hide');
          return h(
            'li',
            { 'data-hidden': String(row.hidden) },
            h('span', null, h('strong', null, row.name), h('small', null, row.about, row.hidden && t(' · đang ẩn', ' · hidden'))),
            h('button', { type: 'button', class: 'btn', 'data-key': row.key, 'aria-label': `${action}: ${row.name}` }, action),
          );
        }),
  );
  if (focused && document.activeElement?.dataset.key !== focused) list.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}

$('session-list').addEventListener('click', event => {
  const key = event.target.closest('button')?.dataset.key;
  if (key) (options.hidden.includes(key) ? unhide : hide)([key]);
});
$('hide-all').addEventListener('click', () => {
  const all = snapshot.sessions;
  (all.every(isHidden) ? unhide : hide)(all.map(s => s.key));
});

// ---------- the panel ----------

$('themes').addEventListener('change', event => pickTheme(event.target.value));
// Closing the panel without picking is a choice too: the theme behind it.
$('panel').addEventListener('toggle', event => {
  if (event.newState === 'closed' && !options.theme) pickTheme(stage.dataset.theme);
});

const applyBrightness = () => {
  $('dim').style.opacity = String(1 - options.brightness / 100);
};
$('brightness').addEventListener('input', event => {
  setOption('brightness', Number(event.target.value));
  applyBrightness();
});

for (const name of ['pc', 'names', 'motion', 'awake']) {
  $(`opt-${name}`).addEventListener('change', event => {
    setOption(name, event.target.checked);
    if (name === 'awake') void applyAwake();
    draw();
  });
}

// Browsers offer the lock only on https and on the machine itself, and drop it while the page is hidden.
let awakeLock = null;
$('awake-row').hidden = !navigator.wakeLock;
async function applyAwake() {
  if (!navigator.wakeLock) return;
  if (options.awake && document.visibilityState === 'visible' && (!awakeLock || awakeLock.released)) {
    awakeLock = await navigator.wakeLock.request('screen').catch(() => null);
  } else if (!options.awake && awakeLock) {
    await awakeLock.release();
    awakeLock = null;
  }
}
document.addEventListener('visibilitychange', () => void applyAwake());

const toggleFullscreen = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
$('full').hidden = !document.fullscreenEnabled;
$('full').addEventListener('click', toggleFullscreen);
function nameFullscreen() {
  const name = document.fullscreenElement ? t('Thoát toàn màn hình', 'Exit full screen') : t('Toàn màn hình', 'Full screen');
  setText($('full').querySelector('span'), name);
  // A phone shows the icon alone.
  setAttr($('full'), 'aria-label', name);
}
document.addEventListener('fullscreenchange', nameFullscreen);

// A window without tabs can be dragged to another monitor while the dashboard stays on this one.
const WINDOW_NAME = 'idem-decor';
$('detach').hidden = window.name === WINDOW_NAME || !matchMedia('(pointer: fine)').matches;
$('detach').addEventListener('click', () => {
  const opened = window.open(location.href, WINDOW_NAME, 'popup,width=1280,height=720');
  if (opened) location.href = '/';
});

// ---------- the controls keep out of the picture until someone is there ----------

const HIDE_AFTER_MS = 3000;
let hideTimer;
function showControls() {
  document.body.dataset.controls = 'on';
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (document.querySelector(':popover-open') || $('bar').matches(':hover, :focus-within')) showControls();
    else delete document.body.dataset.controls;
  }, HIDE_AFTER_MS);
}
for (const type of ['pointermove', 'pointerdown', 'focusin']) addEventListener(type, showControls);

addEventListener('keydown', event => {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const names = Object.keys(THEMES);
  // 1 to 9, then 0. The arrows go through them all, except where they already have a job.
  const picked = /^\d$/.test(event.key) ? names[(Number(event.key) + 9) % 10] : null;
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (picked) pickTheme(picked);
  else if (step && !document.querySelector(':popover-open')) pickTheme(names[(names.indexOf(stage.dataset.theme) + step + names.length) % names.length]);
  else if (event.key.toLowerCase() === 'f' && document.fullscreenEnabled) toggleFullscreen();
});

// ---------- start ----------

// The controls are dark over every theme, whatever the dashboard uses.
document.documentElement.dataset.theme = 'dark';
loadOptions();
translateHtml();
$('brightness').value = String(options.brightness);
for (const name of ['pc', 'names', 'motion', 'awake']) $(`opt-${name}`).checked = options[name];
applyBrightness();
nameFullscreen();
applyTheme();
tick();
showControls();
void applyAwake();
if (!options.theme) $('panel').showPopover();

follow({
  onState: incoming => {
    snapshot = localize(incoming);
    draw();
  },
  onConnection: state => {
    live = state === 'live';
    $('lost').hidden = live;
    draw();
  },
  onPc: stats => {
    pc = stats;
    for (const [name, percent] of [['cpu', stats.cpuPercent ?? 0], ['ram', memoryPercent(stats)]]) {
      trend[name].push(percent);
      if (trend[name].length > TREND_LENGTH) trend[name].shift();
    }
    draw();
  },
});

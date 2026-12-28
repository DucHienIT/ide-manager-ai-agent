// What the pages have in common: small DOM helpers, words for times and states, and the live
// connection to the server.
// Session names, prompts and replies are untrusted text: they only ever reach a page through
// textContent, never through innerHTML.

import { language, t } from './i18n.js';

// ---------- small DOM helpers ----------

export const $ = id => document.getElementById(id);

export function h(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name === 'class') node.className = value;
    else node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) node.append(child);
  return node;
}

/** Only touch the DOM when something changed, so selections and hover states survive updates. */
export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

export function setAttr(node, name, value) {
  if (value === null || value === undefined || value === false) {
    if (node.hasAttribute(name)) node.removeAttribute(name);
  } else if (node.getAttribute(name) !== String(value)) {
    node.setAttribute(name, String(value));
  }
}

/** Replaces a node's children, but only when the data they were built from, or the language, has changed. */
const signatures = new WeakMap();
export function rebuild(node, data, build) {
  const signature = JSON.stringify([language, data]);
  if (signatures.get(node) === signature) return;
  signatures.set(node, signature);
  node.replaceChildren(...build().filter(Boolean));
}

// ---------- formatting ----------

export function duration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const [second, hour, day] = [t('giây', 'sec'), t('giờ', 'h'), t('ngày', 'd')];
  const minute = t('phút', 'min');
  if (seconds < 60) return `${seconds} ${second}`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} ${minute}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} ${hour} ${minutes % 60} ${minute}` : `${hours} ${hour}`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} ${day} ${hours % 24} ${hour}` : `${days} ${day}`;
}

/** English only; Vietnamese nouns have no plural. */
export const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export const pad = n => String(n).padStart(2, '0');
export const clock = ts => {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// ---------- reading a session ----------

export const AGENTS = {
  claude: { name: 'Claude', product: 'Claude Code', compact: '/compact' },
  codex: { name: 'Codex', product: 'Codex', compact: '/compact' },
  gemini: { name: 'Gemini', product: 'Gemini CLI', compact: '/compress' },
};
export const agentOf = id => AGENTS[id] ?? { name: id, product: id, compact: '/compact' };

export const runningSubagents = s => s.subagents.filter(a => a.state === 'running').length;
export const hasWorked = s => Boolean(s.lastPrompt) || s.prompts > 0;

/** `tone` is the state as the page draws it: its icon, its colour and its word. */
export function stateOf(s) {
  switch (s.status) {
    case 'busy':
      return { tone: 'busy', label: t('Đang chạy', 'Running') };
    case 'waiting':
      return { tone: 'waiting', label: t('Chờ bạn', 'Waiting for you') };
    case 'idle':
      return hasWorked(s) ? { tone: 'idle', label: t('Xong lượt', 'Done') } : { tone: 'ended', label: t('Chưa có việc', 'No task yet') };
    default:
      return { tone: 'unknown', label: t('Không rõ', 'Unknown') };
  }
}

/** Sessions that need the user, then those at work, then the rest; each group in the order it was opened. */
const RANK = { waiting: 0, busy: 1 };
const rankOf = s => RANK[s.status] ?? 2;
export const byUrgency = sessions => [...sessions].sort((a, b) => rankOf(a) - rankOf(b));

/** How full the model's window is, or null when either number is unknown. */
export function contextOf(s) {
  if (!s.contextTokens || !s.contextWindow) return null;
  const ratio = s.contextTokens / s.contextWindow;
  const level = ratio >= 0.9 ? 'critical' : ratio >= 0.7 ? 'warning' : null;
  return { percent: Math.round(ratio * 100), level };
}

export function quotaLevel(limit) {
  const severity = (limit.severity ?? '').toLowerCase();
  if (/crit|exceed|block|reach/.test(severity) || limit.percent >= 90) return 'critical';
  if (/warn/.test(severity) || limit.percent >= 75) return 'warning';
  return null;
}

// ---------- the overall state ----------

const FAVICON = {
  waiting: ['#ffb41f', '<path d="M16 7v10" stroke="#1f1500" stroke-width="4" stroke-linecap="round"/><circle cx="16" cy="24" r="2.4" fill="#1f1500"/>'],
  busy: ['#1550cc', '<path d="M16 8a8 8 0 1 0 8 8" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>'],
  idle: ['#0a6a45', '<path d="M9 16.6l5 5L23.4 11" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>'],
  none: ['#5e6268', '<path d="M10 16h12" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>'],
};

/** How things stand with all sessions together: the state that matters most, in one word and in a sentence. */
export function overview(sessions) {
  const waiting = sessions.filter(s => s.status === 'waiting').length;
  const busy = sessions.filter(s => s.status === 'busy').length;
  const resting = sessions.filter(s => s.status === 'idle');
  const idle = resting.length;
  const state = waiting ? 'waiting' : busy ? 'busy' : idle ? 'idle' : 'none';
  const allDone = idle === 1 ? t('Session đã xong lượt', 'The session is done') : t(`Cả ${idle} session đã xong lượt`, `All ${idle} sessions are done`);
  const headline = {
    waiting: t(`${waiting} session đang chờ bạn`, `${plural(waiting, 'session')} waiting for you`),
    busy: t(`${busy} session đang chạy`, `${plural(busy, 'session')} running`),
    idle: resting.every(hasWorked) ? allDone : t(`${idle} session đang rảnh`, `${plural(idle, 'session')} idle`),
    none: t('Chưa có session nào đang mở', 'No sessions open'),
  }[state];
  return { state, headline, busy, idle };
}

export function setFavicon(state) {
  const [fill, mark] = FAVICON[state];
  setAttr($('favicon'), 'href', `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${fill}"/>${mark}</svg>`)}`);
}

// ---------- connection ----------

/**
 * Follows the server: `onState` gets every snapshot, `onConnection` 'live' or 'lost', and `onPc`,
 * if given, how busy the machine is.
 */
export function follow({ onState, onConnection, onPc }) {
  let started = false;
  // First paint from a plain request, so the page fills in even before the event stream is up.
  fetch('/api/state')
    .then(response => (response.ok ? response.json() : null))
    .then(snap => {
      if (snap && !started) onState(snap);
    })
    .catch(() => {});

  const events = new EventSource(onPc ? '/api/events?pc=1' : '/api/events');
  events.addEventListener('state', event => {
    started = true;
    onConnection('live');
    onState(JSON.parse(event.data));
  });
  if (onPc) events.addEventListener('pc', event => onPc(JSON.parse(event.data)));
  events.onerror = async () => {
    onConnection('lost');
    // The browser gives up for good when the server refuses. If that is because the code was
    // changed, loading the page again brings up the form for the new one.
    if (events.readyState !== EventSource.CLOSED) return;
    const response = await fetch('/api/state').catch(() => null);
    if (response?.status === 401) location.reload();
  };
}

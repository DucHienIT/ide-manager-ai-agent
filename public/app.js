// IDE Manager dashboard. Plain DOM, no framework.
// Session names, prompts and replies are untrusted text: they only ever reach the page through
// textContent, never through innerHTML.

const $ = id => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';

// ---------- small DOM helpers ----------

function h(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name === 'class') node.className = value;
    else node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) node.append(child);
  return node;
}

function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

/** Only touch the DOM when something changed, so selections and hover states survive updates. */
function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function setAttr(node, name, value) {
  if (value === null || value === undefined || value === false) {
    if (node.hasAttribute(name)) node.removeAttribute(name);
  } else if (node.getAttribute(name) !== String(value)) {
    node.setAttribute(name, String(value));
  }
}

/** Replaces a node's children, but only when the data they were built from has changed. */
const signatures = new WeakMap();
function rebuild(node, data, build) {
  const signature = JSON.stringify(data);
  if (signatures.get(node) === signature) return;
  signatures.set(node, signature);
  node.replaceChildren(...build().filter(Boolean));
}

// ---------- formatting ----------

function compact(n) {
  if (!Number.isFinite(n)) return '—';
  let value = n;
  let unit = -1;
  const units = ['k', 'M', 'B'];
  while (Math.abs(value) >= 999.5 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  if (unit === -1) return String(Math.round(value));
  const text = Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, '');
  return text + units[unit];
}

const exact = n => Math.round(n).toLocaleString('en-US');

function duration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} giây`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} giờ ${minutes % 60} phút` : `${hours} giờ`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} ngày ${hours % 24} giờ` : `${days} ngày`;
}

const pad = n => String(n).padStart(2, '0');
const clock = ts => {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function dayAndClock(ts) {
  const d = new Date(ts);
  const startOfDay = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(d) - startOfDay(new Date())) / 86_400_000);
  const day = days === 0 ? 'hôm nay' : days === 1 ? 'ngày mai' : days === -1 ? 'hôm qua' : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  return `${day} lúc ${clock(ts)}`;
}

const AGENTS = {
  claude: { name: 'Claude', product: 'Claude Code', compact: '/compact' },
  codex: { name: 'Codex', product: 'Codex', compact: '/compact' },
  gemini: { name: 'Gemini', product: 'Gemini CLI', compact: '/compress' },
};
const agentOf = id => AGENTS[id] ?? { name: id, product: id, compact: '/compact' };

const ENTRY_LABELS = {
  cli: 'Terminal', 'claude-vscode': 'VS Code', 'sdk-cli': 'Headless', 'claude-desktop': 'Desktop',
  codex_vscode: 'VS Code', codex_cli_rs: 'Terminal', 'codex-tui': 'Terminal', codex_exec: 'Headless', 'Codex Desktop': 'Desktop',
  'gemini-vscode': 'VS Code',
};
const entryLabel = entry => (entry ? (ENTRY_LABELS[entry] ?? entry) : null);
const modelLabel = model => (model ? model.replace(/^claude-/, '') : null);

/** The first line that says something: a Markdown heading only counts when there is nothing else. */
function firstLine(text, max) {
  const lines = (text ?? '').split(/\r?\n/).filter(l => /[\p{L}\p{N}]/u.test(l));
  const line = (lines.find(l => !/^\s*#/.test(l)) ?? lines[0])?.replace(/^[#>*\-\s]+/, '').replaceAll('**', '').trim();
  if (!line) return '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

// ---------- reading a session ----------

const promptSide = t => t.input + t.cacheRead + t.cacheWrite5m + t.cacheWrite1h;
const outputOf = s => s.usage.tokens.output + s.subagentUsage.tokens.output;
const inputOf = s => promptSide(s.usage.tokens) + promptSide(s.subagentUsage.tokens);
const runningSubagents = s => s.subagents.filter(a => a.state === 'running').length;
const hasWorked = s => Boolean(s.lastPrompt) || s.prompts > 0;

/** `tone` is the state as the page draws it: its icon, its colour and its word. */
function stateOf(s) {
  switch (s.status) {
    case 'busy':
      return { tone: 'busy', label: 'Đang chạy' };
    case 'waiting':
      return { tone: 'waiting', label: 'Chờ bạn' };
    case 'idle':
      return hasWorked(s) ? { tone: 'idle', label: 'Xong lượt' } : { tone: 'ended', label: 'Chưa có việc' };
    default:
      return { tone: 'unknown', label: 'Không rõ' };
  }
}

function sinceText(s, now) {
  const elapsed = s.statusSince ? duration(now - s.statusSince) : null;
  if (!elapsed) return '';
  if (s.status === 'busy' || s.status === 'waiting') return elapsed;
  if (s.status === 'idle' && hasWorked(s)) return `${elapsed} trước`;
  return '';
}

function activity(s) {
  if (s.status === 'busy') {
    const running = runningSubagents(s);
    const tool = s.activeTools[0];
    let text = tool ? tool.name + (tool.hint ? `: ${tool.hint}` : '') : (s.note ?? 'Đang suy nghĩ hoặc viết trả lời');
    if (s.activeTools.length > 1) text += ` (+${s.activeTools.length - 1} tool khác)`;
    if (running > 0) text += ` · ${running} subagent đang chạy`;
    if (tool && s.note) text += ` · ${s.note}`;
    return { text, tool: Boolean(tool) };
  }
  if (s.status === 'waiting') return { text: [s.waitingLabel, s.note].filter(Boolean).join(': '), tool: false };
  if (s.status === 'unknown') return { text: s.note ?? '', tool: false };
  if (s.status === 'idle') return { text: firstLine(s.lastReply, 170), tool: false };
  return { text: '', tool: false };
}

/** How full the model's window is, or null when either number is unknown. */
function contextOf(s) {
  if (!s.contextTokens || !s.contextWindow) return null;
  const ratio = s.contextTokens / s.contextWindow;
  const level = ratio >= 0.9 ? 'critical' : ratio >= 0.7 ? 'warning' : null;
  return { percent: Math.round(ratio * 100), level };
}

function badge(tone) {
  return h('span', { class: 'badge', 'data-tone': tone }, icon(tone));
}

function meter(label) {
  const fill = h('span');
  const node = h('div', { class: 'meter', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label }, fill);
  const set = (percent, level) => {
    setAttr(node, 'aria-valuenow', percent);
    setAttr(node, 'data-level', level);
    fill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
  };
  return { node, set };
}

// ---------- one session in the list ----------

class Row {
  constructor(key) {
    this.badge = h('div');
    this.name = h('button', { type: 'button' });
    this.name.addEventListener('click', () => select(key, { byUser: true }));
    this.agent = h('span', { class: 'agent' });
    this.label = h('b');
    this.since = h('span');
    this.prompt = h('p', { class: 'prompt clamp' });
    this.activityIcon = icon('tool');
    this.activityText = h('span', { class: 'clamp' });
    this.activity = h('div', { class: 'activity' }, this.activityIcon, this.activityText);
    this.where = h('span');
    this.output = h('span');
    this.ctxMeter = meter('Mức đầy của context');
    this.ctxText = h('span');
    this.ctx = h('span', { class: 'ctx' }, this.ctxText, this.ctxMeter.node);
    this.li = h(
      'li',
      { class: 'row' },
      this.badge,
      h(
        'div',
        null,
        h('div', { class: 'row-top' }, this.agent, h('h3', null, this.name), h('p', { class: 'state' }, this.label, this.since)),
        this.prompt,
        this.activity,
        h('div', { class: 'row-foot' }, this.where, this.output, this.ctx),
      ),
    );
  }

  update(s, now) {
    const { tone, label } = stateOf(s);
    setAttr(this.li, 'data-status', s.status);
    rebuild(this.badge, tone, () => [badge(tone)]);
    setText(this.name, s.name);
    setAttr(this.name, 'title', s.name);
    setText(this.agent, agentOf(s.agent).name);
    setText(this.label, label);
    this.tick(s, now);

    setText(this.prompt, s.lastPrompt ?? 'Chưa có yêu cầu nào.');
    const doing = activity(s);
    this.activity.hidden = !doing.text;
    setAttr(this.activityIcon, 'hidden', !doing.tool);
    setText(this.activityText, doing.text);

    setText(this.where, [s.project, modelLabel(s.model), entryLabel(s.entrypoint)].filter(Boolean).join(' · '));
    setAttr(this.where, 'title', s.cwd || null);
    const output = outputOf(s);
    setText(this.output, output ? `${compact(output)} token ra` : '');
    this.output.hidden = !output;
    const context = contextOf(s);
    this.ctx.hidden = !context;
    if (context) {
      setText(this.ctxText, `Context ${context.percent}%`);
      this.ctxMeter.set(context.percent, context.level);
    }
  }

  /** The part that changes with the clock alone. */
  tick(s, now) {
    const since = sinceText(s, now);
    setText(this.since, since ? ` · ${since}` : '');
  }

  mark(selected) {
    setAttr(this.li, 'data-selected', selected ? 'true' : null);
    setAttr(this.name, 'aria-current', selected ? 'true' : null);
  }
}

// ---------- the selected session ----------

const detail = {
  key: null,
  back: h('button', { type: 'button', class: 'back' }, icon('back'), 'Danh sách'),
  state: h('div', { class: 'detail-state' }),
  badge: h('div'),
  label: h('b'),
  since: h('span'),
  agent: h('span', { class: 'agent' }),
  name: h('h2'),
  body: h('div', { class: 'detail-body' }),
  blocks: {},
};
detail.state.append(detail.badge, h('p', { class: 'state' }, detail.label, detail.since), detail.agent);
for (const name of ['context', 'figures', 'prompt', 'reply', 'subagents', 'tokens', 'facts']) {
  detail.blocks[name] = h('section', { class: 'block' });
  detail.body.append(detail.blocks[name]);
}
$('detail').append(h('div', { class: 'detail-head' }, detail.back, detail.state, detail.name), detail.body);

function tickDetail(s, now) {
  const since = sinceText(s, now);
  setText(detail.since, [since && ` · ${since}`, s.status === 'waiting' && s.waitingLabel && ` · ${s.waitingLabel}`].filter(Boolean).join(''));
}

function renderDetail(s, now) {
  $('detail').hidden = !s;
  if (!s) return;
  if (detail.key !== s.key) {
    detail.key = s.key;
    $('detail').scrollTop = 0;
  }
  const { tone, label } = stateOf(s);
  rebuild(detail.badge, tone, () => [badge(tone)]);
  setText(detail.label, label);
  tickDetail(s, now);
  setText(detail.name, s.name);
  setText(detail.agent, agentOf(s.agent).name);

  const { context, figures, prompt, reply, subagents, tokens, facts } = detail.blocks;

  rebuild(context, [s.agent, s.contextTokens, s.contextWindow], () => {
    if (!s.contextTokens) return [];
    const c = contextOf(s);
    if (!c) return [h('h3', null, 'Context'), h('p', { class: 'muted' }, `${exact(s.contextTokens)} token. Chưa biết kích thước cửa sổ của model này.`)];
    const bar = meter('Mức đầy của context');
    bar.set(c.percent, c.level);
    const note = c.level === 'critical' ? `Gần đầy. Nên ${agentOf(s.agent).compact} hoặc mở session mới.` : c.level === 'warning' ? `Đã lớn. Cân nhắc ${agentOf(s.agent).compact} trước việc tiếp theo.` : null;
    return [
      h('h3', null, 'Context'),
      h('p', { class: 'ctx-big' }, h('strong', null, `${c.percent}%`), h('span', null, `${compact(s.contextTokens)} trên ${compact(s.contextWindow)} token`)),
      bar.node,
      note && h('p', { class: 'ctx-note' }, note),
    ];
  });

  rebuild(figures, [outputOf(s), inputOf(s), s.prompts, s.toolCalls], () => {
    const figure = (term, value, title) => h('div', { title }, h('dt', null, term), h('dd', null, value));
    return [
      h(
        'dl',
        { class: 'figures' },
        figure('Token ra', compact(outputOf(s)), 'Token model sinh ra, gồm cả phần suy nghĩ và subagent'),
        figure('Token vào', compact(inputOf(s)), 'Cộng dồn qua mọi lượt gọi. Mỗi lượt đọc lại toàn bộ context, phần lớn từ cache'),
        figure('Yêu cầu', exact(s.prompts)),
        figure('Tool call', exact(s.toolCalls)),
      ),
    ];
  });

  rebuild(prompt, s.lastPrompt, () => [h('h3', null, 'Yêu cầu gần nhất'), h('pre', { class: 'quote' }, s.lastPrompt ?? 'Chưa có yêu cầu nào.')]);

  rebuild(reply, [s.lastReply, s.lastReplyAt], () => {
    if (!s.lastReply) return [];
    return [h('h3', null, 'Trả lời gần nhất', s.lastReplyAt ? h('span', null, ` · ${dayAndClock(s.lastReplyAt)}`) : null), h('pre', { class: 'quote' }, s.lastReply)];
  });

  rebuild(subagents, s.subagents, () => {
    if (s.subagents.length === 0) return [];
    const running = runningSubagents(s);
    return [
      h('h3', null, 'Subagent', h('span', null, ` · ${s.subagents.length}${running ? ` (${running} đang chạy)` : ''}`)),
      h(
        'ul',
        { class: 'subs' },
        s.subagents.map(a =>
          h(
            'li',
            { 'data-state': a.state, title: a.state === 'running' ? 'Đang chạy' : 'Đã xong' },
            icon(a.state === 'running' ? 'busy' : 'idle'),
            h('span', null, a.description ?? a.type ?? a.id),
            h('span', { class: 'muted' }, `${compact(a.usage.tokens.output)} ra`),
          ),
        ),
      ),
    ];
  });

  rebuild(tokens, [s.usage, s.subagentUsage], () => {
    const main = s.usage;
    const sub = s.subagentUsage;
    if (main.apiCalls + sub.apiCalls === 0) return [];
    const withSub = sub.apiCalls > 0;
    const line = (label, a, b) => h('tr', null, h('th', { scope: 'row' }, label), h('td', null, exact(a)), withSub && h('td', null, exact(b)));
    const cacheWrite = t => t.cacheWrite5m + t.cacheWrite1h;
    return [
      h('h3', null, 'Token theo loại'),
      h(
        'table',
        { class: 'tokens' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Loại'), h('th', { scope: 'col' }, 'Phiên chính'), withSub && h('th', { scope: 'col' }, 'Subagent'))),
        h(
          'tbody',
          null,
          line('Đầu ra', main.tokens.output, sub.tokens.output),
          line('Đầu vào mới', main.tokens.input, sub.tokens.input),
          line('Đọc từ cache', main.tokens.cacheRead, sub.tokens.cacheRead),
          line('Ghi vào cache', cacheWrite(main.tokens), cacheWrite(sub.tokens)),
          line('Số lượt gọi', main.apiCalls, sub.apiCalls),
        ),
      ),
    ];
  });

  rebuild(facts, [s.agent, s.pid, s.sessionId, s.cwd, s.entrypoint, s.kind, s.model, s.version, s.startedAt, s.transcriptPath], () => {
    const item = (label, value, code) => (value === null || value === undefined || value === '' ? [] : [h('dt', null, label), h('dd', { class: code ? 'code' : null }, String(value))]);
    return [
      h('h3', null, 'Thông tin session'),
      h(
        'dl',
        { class: 'facts' },
        item('Thư mục', s.cwd, true),
        item('Model', s.model),
        item('Mở từ', entryLabel(s.entrypoint) ?? s.kind),
        item('Bắt đầu', s.startedAt ? dayAndClock(s.startedAt) : null),
        item('PID', s.pid),
        item('Session ID', s.sessionId, true),
        item(agentOf(s.agent).product, s.version),
        item('Transcript', s.transcriptPath, true),
      ),
    ];
  });
}

// ---------- selection: beside the list on a wide screen, a screen of its own on a narrow one ----------

const wide = matchMedia('(min-width: 1061px)');
const rows = new Map();
let snapshot = null;
let selected = null;
/** The open detail screen added a history entry, so that the phone's back button closes it. */
let pushed = false;

const keyFromHash = () => new URLSearchParams(location.hash.slice(1)).get('s');
const sessionOf = key => snapshot?.sessions.find(s => s.key === key) ?? null;
const detailOpen = () => document.body.dataset.detail === 'open';

function select(key, { byUser = false } = {}) {
  selected = key;
  for (const [rowKey, row] of rows) row.mark(rowKey === key);
  renderDetail(sessionOf(key), Date.now());
  if (!byUser) return;
  const hash = `#s=${encodeURIComponent(key)}`;
  if (wide.matches) {
    history.replaceState(null, '', hash);
  } else if (!detailOpen()) {
    history.pushState(null, '', hash);
    pushed = true;
    openDetail();
  }
}

function openDetail() {
  document.body.dataset.detail = 'open';
  if (!wide.matches) detail.back.focus();
}

function closeDetail() {
  if (!detailOpen()) return;
  pushed = false;
  delete document.body.dataset.detail;
  rows.get(selected)?.name.focus({ preventScroll: true });
}

function leaveDetail() {
  if (pushed) {
    history.back();
  } else {
    history.replaceState(null, '', location.pathname + location.search);
    closeDetail();
  }
}

detail.back.addEventListener('click', leaveDetail);
addEventListener('popstate', () => {
  const key = keyFromHash();
  if (key && sessionOf(key)) {
    select(key);
    openDetail();
  } else {
    closeDetail();
  }
});
addEventListener('keydown', event => {
  if (event.key === 'Escape' && !wide.matches && detailOpen()) leaveDetail();
});

/** Something is always selected; without a choice from the user, whatever needs them most. */
function keepSelection(snap) {
  if (selected && sessionOf(selected)) {
    renderDetail(sessionOf(selected), Date.now());
    return;
  }
  // The session on screen is gone: go back to the list rather than show a different one.
  if (selected && detailOpen()) leaveDetail();
  const linked = keyFromHash();
  if (!selected && linked && sessionOf(linked)) {
    select(linked);
    openDetail();
    rows.get(linked)?.li.scrollIntoView({ block: 'center' });
    return;
  }
  const pick = ['waiting', 'busy', 'idle'].map(status => snap.sessions.find(s => s.status === status)).find(Boolean) ?? snap.sessions[0];
  select(pick?.key ?? null);
}

// ---------- the signal ----------

const FAVICON = {
  waiting: ['#ffb41f', '<path d="M16 7v10" stroke="#1f1500" stroke-width="4" stroke-linecap="round"/><circle cx="16" cy="24" r="2.4" fill="#1f1500"/>'],
  busy: ['#1550cc', '<path d="M16 8a8 8 0 1 0 8 8" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>'],
  idle: ['#0a6a45', '<path d="M9 16.6l5 5L23.4 11" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>'],
  none: ['#5e6268', '<path d="M10 16h12" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>'],
};

/** The tools being watched, as a phrase. With none found, all that could be. */
function agentList(snap) {
  const names = (snap.agents.length ? snap.agents : Object.keys(AGENTS)).map(id => agentOf(id).product);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} hoặc ${names.at(-1)}` : names[0];
}

function renderSignal(snap) {
  const { sessions } = snap;
  const waiting = sessions.filter(s => s.status === 'waiting');
  const busy = sessions.filter(s => s.status === 'busy').length;
  const resting = sessions.filter(s => s.status === 'idle');
  const idle = resting.length;
  const subagents = sessions.reduce((n, s) => n + runningSubagents(s), 0);
  const state = waiting.length ? 'waiting' : busy ? 'busy' : idle ? 'idle' : 'none';

  const busyText = busy ? `${busy} đang chạy` : '';
  const idleText = idle ? `${idle} đang rảnh` : '';
  const subagentText = subagents ? `${subagents} subagent đang chạy` : '';
  const sentence = parts => {
    const text = parts.filter(Boolean).join(' · ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const [headline, subline] = {
    waiting: [`${waiting.length} session đang chờ bạn`, sentence([busyText, idleText])],
    busy: [`${busy} session đang chạy`, sentence([subagentText, idleText])],
    idle: [!resting.every(hasWorked) ? `${idle} session đang rảnh` : idle === 1 ? 'Session đã xong lượt' : `Cả ${idle} session đã xong lượt`, 'Sẵn sàng nhận việc tiếp theo'],
    none: ['Chưa có session nào đang mở', `Mở ${agentList(snap)} ở bất kỳ thư mục nào, session sẽ tự hiện ở đây`],
  }[state];

  setAttr($('signal'), 'data-state', state);
  setText($('headline'), headline);
  setText($('subline'), subline);
  rebuild($('waiting-list'), [severalAgents(snap), waiting.map(s => [s.key, s.name, s.waitingLabel])], () =>
    waiting.map(s => {
      const button = h('button', { type: 'button' }, severalAgents(snap) ? `${agentOf(s.agent).name} · ` : null, h('strong', null, s.name), s.waitingLabel ? ` · ${s.waitingLabel}` : null);
      button.addEventListener('click', () => {
        select(s.key, { byUser: true });
        if (wide.matches) rows.get(s.key)?.li.scrollIntoView({ block: 'nearest' });
      });
      return button;
    }),
  );

  document.title = waiting.length ? `(${waiting.length} chờ bạn) IDE Manager` : busy ? `IDE Manager · ${busy} đang chạy` : 'IDE Manager';
  const [fill, mark] = FAVICON[state];
  setAttr($('favicon'), 'href', `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${fill}"/>${mark}</svg>`)}`);
}

// ---------- quota ----------

function quotaLevel(limit) {
  const severity = (limit.severity ?? '').toLowerCase();
  if (/crit|exceed|block|reach/.test(severity) || limit.percent >= 90) return 'critical';
  if (/warn/.test(severity) || limit.percent >= 75) return 'warning';
  return null;
}

function resetText(iso, now) {
  const at = Date.parse(iso);
  const left = at - now;
  if (left <= 0) return 'đang đặt lại';
  return left < 86_400_000 ? `đặt lại sau ${duration(Math.max(60_000, left))}` : `đặt lại ${dayAndClock(at)}`;
}

function quotaRow(limit, now) {
  const level = quotaLevel(limit);
  const bar = meter(limit.label);
  bar.set(limit.percent, level);
  const flag = level === 'critical' ? ', sắp hết' : level === 'warning' ? ', đã dùng nhiều' : '';
  return h(
    'div',
    { class: 'quota-row' },
    h('span', null, limit.label, ' ', h('strong', null, `${limit.percent}%${flag}`)),
    h('span', { class: 'reset', title: limit.resetsAt ? dayAndClock(Date.parse(limit.resetsAt)) : null }, limit.resetsAt ? resetText(limit.resetsAt, now) : ''),
    bar.node,
  );
}

function renderQuota(snap, now) {
  const { quotas, quotaRefreshing } = snap;
  $('quota-refresh').disabled = quotaRefreshing;
  const grouped = quotas.length > 1 || quotas.some(quota => quota.agent !== 'claude');
  setText($('quota-meta'), quotaRefreshing ? 'đang cập nhật…' : !grouped && quotas[0] ? `lúc ${clock(quotas[0].fetchedAt)}` : '');
  // The minute is part of the data: the time left until a reset is shown.
  rebuild($('quota-body'), [quotas, quotas.length ? null : quotaRefreshing, Math.floor(now / 60_000)], () => {
    if (quotas.length === 0) return [h('p', { class: 'muted' }, quotaRefreshing ? 'Đang lấy hạn mức…' : 'Chưa có hạn mức nào. Bấm “Làm mới” để kiểm tra.')];
    return quotas.map(quota =>
      h(
        'div',
        { class: 'quota-group' },
        // Codex only reports its limits along with a reply, so its figures can be hours old.
        grouped && h('h3', null, agentOf(quota.agent).name, h('span', null, ` ${dayAndClock(quota.fetchedAt)}`)),
        quota.limits.map(limit => quotaRow(limit, now)),
        quota.rawLines.map(line => h('p', null, line)),
        quota.error && h('p', { class: 'muted' }, `Lần kiểm tra gần nhất không thành công: ${quota.error}`),
      ),
    );
  });
}

// ---------- list ----------

const FILTERS = [
  { id: 'all', label: 'Tất cả', empty: 'Chưa có session nào đang mở.' },
  { id: 'waiting', label: 'Chờ bạn', empty: 'Không có session nào đang chờ bạn.' },
  { id: 'busy', label: 'Đang chạy', empty: 'Không có session nào đang chạy.' },
  { id: 'idle', label: 'Đang rảnh', empty: 'Không có session nào đang rảnh.' },
];
let filter = 'all';
for (const f of FILTERS) {
  f.count = h('b');
  f.button = h('button', { type: 'button', 'aria-pressed': String(f.id === filter) }, f.label, f.count);
  f.button.addEventListener('click', () => {
    filter = f.id;
    for (const other of FILTERS) setAttr(other.button, 'aria-pressed', String(other === f));
    if (snapshot) renderRows(snapshot, Date.now());
  });
  $('filters').append(f.button);
}
const matches = (s, id) => (id === 'all' || s.status === id) && (agentFilter === 'all' || s.agent === agentFilter);

// ---------- which AI ----------

/** Which tool a session belongs to only needs saying when there is more than one on the board. */
const severalAgents = snap => new Set(snap.sessions.map(s => s.agent)).size > 1;
let agentFilter = 'all';

function renderAgentFilter(snap) {
  const present = Object.keys(AGENTS).filter(id => snap.sessions.some(s => s.agent === id));
  // The chosen tool's last session is gone: show the rest rather than an empty list with no way back.
  if (!present.includes(agentFilter)) agentFilter = 'all';
  const group = $('agents');
  group.hidden = present.length < 2;
  rebuild(group, [present, agentFilter], () =>
    ['all', ...present].map(id => {
      const button = h('button', { type: 'button', 'aria-pressed': String(id === agentFilter) }, id === 'all' ? 'Mọi AI' : agentOf(id).name);
      button.addEventListener('click', () => {
        agentFilter = id;
        if (snapshot) renderRows(snapshot, Date.now());
        [...group.children].find(b => b.getAttribute('aria-pressed') === 'true')?.focus();
      });
      return button;
    }),
  );
}

/** Sessions that need the user, then those at work, then the rest; each group in the order it was opened. */
const RANK = { waiting: 0, busy: 1 };
const rankOf = s => RANK[s.status] ?? 2;

function renderRows(snap, now) {
  const list = $('rows');
  const focused = list.contains(document.activeElement) ? document.activeElement : null;
  renderAgentFilter(snap);
  setAttr($('main'), 'data-agents', severalAgents(snap) ? 'several' : null);
  const ordered = [...snap.sessions].sort((a, b) => rankOf(a) - rankOf(b));
  let previous = null;
  for (const s of ordered) {
    let row = rows.get(s.key);
    if (!row) {
      row = new Row(s.key);
      rows.set(s.key, row);
    }
    row.update(s, now);
    row.li.hidden = !matches(s, filter);
    // Move a row only when it is out of place, so an unchanged list never touches the DOM.
    const anchor = previous ? previous.nextSibling : list.firstChild;
    if (anchor !== row.li) list.insertBefore(row.li, anchor);
    previous = row.li;
  }
  for (const [key, row] of rows) {
    if (ordered.some(s => s.key === key)) continue;
    row.li.remove();
    rows.delete(key);
  }
  // Moving a row takes the keyboard focus away from it.
  if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });

  for (const f of FILTERS) setText(f.count, String(ordered.filter(s => matches(s, f.id)).length));
  const shown = ordered.filter(s => matches(s, filter)).length;
  list.hidden = shown === 0;
  $('empty').hidden = shown > 0;
  setText($('empty'), FILTERS.find(f => f.id === filter).empty);

  const open = ordered.filter(s => matches(s, 'all'));
  const projects = new Set(open.map(s => s.cwd.toLowerCase())).size;
  const output = open.reduce((n, s) => n + outputOf(s), 0);
  setText($('sessions-meta'), open.length ? `${projects} thư mục · ${compact(output)} token ra` : '');
}

// ---------- page ----------

const lastStatus = new Map();

/** Tells screen-reader users about the two changes that matter, without them polling the list. */
function announce(snap) {
  const messages = [];
  for (const s of snap.sessions) {
    const before = lastStatus.get(s.key);
    if (before && before !== s.status && (s.status === 'idle' || s.status === 'waiting')) messages.push(`${s.name}: ${stateOf(s).label}`);
    lastStatus.set(s.key, s.status);
  }
  for (const key of lastStatus.keys()) if (!snap.sessions.some(s => s.key === key)) lastStatus.delete(key);
  if (messages.length) $('live').textContent = messages.join('. ');
}

function renderChrome(snap) {
  const warnings = snap.sources.map(source => source.warning).filter(Boolean);
  $('source-warning').hidden = warnings.length === 0;
  rebuild($('source-warning'), warnings, () => warnings.map(text => h('p', null, text)));

  // The page may be open on another device, so name the machine it is about.
  setText($('machine'), snap.host.name);
  $('share-btn').hidden = snap.host.lanUrls.length === 0;
  rebuild($('share-urls'), snap.host.lanUrls, () => snap.host.lanUrls.map(shareRow));
  // Only the machine itself is told the code.
  const { code } = snap.host;
  $('share-code').hidden = !code;
  $('share-elsewhere').hidden = Boolean(code);
  setText($('share-digits'), code ? `${code.slice(0, 3)} ${code.slice(3)}` : '');

  const { notify, notifySupported } = snap.settings;
  $('notify-toggle').disabled = !notifySupported;
  $('notify-toggle').checked = notify && notifySupported;
  $('notify-test').disabled = !notifySupported;
  if (!notifySupported) setText($('notify-note'), 'Chỉ có trên Windows');
}

function shareRow(url) {
  const row = h('div', null, h('a', { href: url }, url.replace('http://', '')));
  // Browsers offer the clipboard only on https and on the machine itself.
  if (navigator.clipboard) {
    const copy = h('button', { type: 'button', class: 'btn' }, 'Chép');
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(url);
      setText(copy, 'Đã chép');
      setTimeout(() => setText(copy, 'Chép'), 2000);
    });
    row.append(copy);
  }
  return row;
}

function render(snap) {
  snapshot = snap;
  const now = Date.now();
  renderChrome(snap);
  renderSignal(snap);
  renderQuota(snap, now);
  renderRows(snap, now);
  keepSelection(snap);
  announce(snap);
}

setInterval(() => {
  if (!snapshot) return;
  const now = Date.now();
  for (const s of snapshot.sessions) rows.get(s.key)?.tick(s, now);
  const current = sessionOf(selected);
  if (current) tickDetail(current, now);
  renderQuota(snapshot, now);
}, 1000);

// ---------- connection ----------

function setConnection(state) {
  const conn = $('conn');
  setAttr(conn, 'data-state', state);
  setText(conn, state === 'live' ? 'Trực tiếp' : state === 'lost' ? 'Mất kết nối, đang thử lại…' : 'Đang kết nối…');
  setAttr($('main'), 'data-stale', state === 'lost' ? 'true' : null);
}

// First paint from a plain request, so the page fills in even before the event stream is up.
fetch('/api/state')
  .then(response => (response.ok ? response.json() : null))
  .then(snap => {
    if (snap && !snapshot) render(snap);
  })
  .catch(() => {});

const events = new EventSource('/api/events');
events.addEventListener('state', event => {
  setConnection('live');
  render(JSON.parse(event.data));
});
events.onerror = async () => {
  setConnection('lost');
  // The browser gives up for good when the server refuses. If that is because the code was
  // changed, loading the page again brings up the form for the new one.
  if (events.readyState !== EventSource.CLOSED) return;
  const response = await fetch('/api/state').catch(() => null);
  if (response?.status === 401) location.reload();
};

async function post(path, body) {
  try {
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await response.json();
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

// ---------- controls ----------

$('notify-toggle').addEventListener('change', event => void post('/api/settings', { notify: event.currentTarget.checked }));

$('notify-test').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  const result = await post('/api/notify/test', {});
  setText(button, result.ok ? 'Đã gửi' : 'Không gửi được');
  setAttr(button, 'title', result.error ?? null);
  setTimeout(() => {
    setText(button, 'Gửi thông báo thử');
    button.disabled = false;
  }, 2500);
});

$('code-change').addEventListener('click', async event => {
  const button = event.currentTarget;
  const label = button.textContent;
  button.disabled = true;
  const result = await post('/api/code/change', {});
  setText(button, result.ok ? 'Đã đổi mã' : 'Không đổi được mã');
  setTimeout(() => {
    setText(button, label);
    button.disabled = false;
  }, 2500);
});

$('quota-refresh').addEventListener('click', () => void post('/api/quota/refresh', {}));

const themeInputs = [...document.querySelectorAll('input[name="theme"]')];
let theme = new URLSearchParams(location.search).get('theme') ?? localStorage.getItem('idem-theme');
if (!themeInputs.some(input => input.value === theme)) theme = 'auto';

function applyTheme() {
  setAttr(document.documentElement, 'data-theme', theme === 'auto' ? null : theme);
  for (const input of themeInputs) input.checked = input.value === theme;
}
applyTheme();

$('theme').addEventListener('change', event => {
  theme = event.target.value;
  localStorage.setItem('idem-theme', theme);
  applyTheme();
});

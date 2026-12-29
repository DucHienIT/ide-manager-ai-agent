// Arranging your own theme: the blocks are dragged on the screen itself, and a panel beside them has
// the rest. It only ever hands photo.js a new design, which draws it and calls refresh().

import { h, setAttr, setText } from '../common.js';
import { t } from '../i18n.js';
import { BLOCKS, EFFECTS, FONTS, heldAt, LIMITS, onScreen, OWN_FONT, settle, snapped, standing, WITH_WIDTH } from './layout.js';
import { ownFont, ownPicture } from './own.js';

const FONT_FILES = '.ttf,.otf,.woff,.woff2';
/** How near in pixels a block has to come to a line to be pulled to it. */
const REACH = 7;
/** Changes of one thing this close together are undone together. */
const SAME_CHANGE_MS = 800;
const MAX_UNDO = 100;

const clamp = (value, [min, max]) => Math.min(max, Math.max(min, value));

/** Follows a pointer from where it went down until it is let go. */
function follow(event, onMove, onEnd) {
  const { pointerId, clientX, clientY, currentTarget } = event;
  event.preventDefault();
  currentTarget.setPointerCapture(pointerId);
  const move = moved => moved.pointerId === pointerId && onMove(moved.clientX - clientX, moved.clientY - clientY, moved);
  const end = ended => {
    if (ended.pointerId !== pointerId) return;
    currentTarget.removeEventListener('pointermove', move);
    for (const type of ['pointerup', 'pointercancel']) currentTarget.removeEventListener(type, end);
    onEnd?.();
  };
  currentTarget.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel']) currentTarget.addEventListener(type, end);
}

export function openEditor({ root, nodes, design, shape, places, change, onClose }) {
  const NAMES = {
    all: t('Chung', 'General'),
    picture: t('Nền', 'Background'),
    clock: t('Giờ', 'Clock'),
    date: t('Ngày', 'Date'),
    headline: t('Tình trạng', 'Status'),
    pc: 'PC',
    limits: t('Hạn mức', 'Limits'),
    sessions: 'Session',
  };
  const undone = [];
  let last = { what: '', at: 0 };
  let selected = 'picture';
  let font = null;
  let picture = null;
  /** Bring the controls in the panel up to date. */
  let readers = [];

  // ---------- changing the design ----------

  /** `what` names the thing that changes, so that one pull of a slider is one step to undo. */
  function edit(what, act) {
    const before = JSON.stringify(design());
    const next = structuredClone(design());
    act(next);
    if (JSON.stringify(settle(next)) === before) return;
    const now = Date.now();
    if (last.what !== what || now - last.at > SAME_CHANGE_MS) {
      undone.push(before);
      if (undone.length > MAX_UNDO) undone.shift();
    }
    last = { what, at: now };
    change(next);
  }
  const look = (name, value) => edit(name, next => void (next[name] = value));
  const style = (name, value) => edit(`${selected} ${name}`, next => void (next.blocks[selected][name] = value));
  const place = (values, block = selected) => edit(`${block} ${Object.keys(values)}`, next => void Object.assign(next.places[shape()][block], values));

  function undo() {
    const before = undone.pop();
    last = { what: '', at: 0 };
    if (before) change(JSON.parse(before));
  }

  /** In percent of the stage. `whole` counts what stands out of a list on both sides too. */
  function boxOf(name, whole = false) {
    const [outer, inner] = [root.getBoundingClientRect(), nodes[name].getBoundingClientRect()];
    const out = name === 'sessions' && !whole ? Number.parseFloat(getComputedStyle(nodes[name]).fontSize) * 0.8 : 0;
    return {
      left: ((inner.left + out - outer.left) / outer.width) * 100,
      top: ((inner.top - outer.top) / outer.height) * 100,
      width: ((inner.width - out * 2) / outer.width) * 100,
      height: (inner.height / outer.height) * 100,
    };
  }
  const isVisible = name => !nodes[name].hidden;
  const isBlock = () => BLOCKS.includes(selected);
  const moveTo = (name, box) => place({ x: heldAt(box, places()[name].align), align: places()[name].align, ...standing(box) }, name);

  // ---------- on the screen ----------

  const corner = h('span', { class: 'arrange-size' });
  const side = h('span', { class: 'arrange-width' });
  const frame = h('div', { class: 'arrange-frame', 'aria-hidden': 'true' }, corner, side);
  const guides = { x: h('div', { class: 'arrange-guide' }), y: h('div', { class: 'arrange-guide' }) };
  root.append(guides.x, guides.y, frame);

  function showGuides({ x, y }) {
    guides.x.hidden = x === null;
    guides.y.hidden = y === null;
    guides.x.style.cssText = `left:${x}%;top:0;bottom:0;width:1px`;
    guides.y.style.cssText = `top:${y}%;left:0;right:0;height:1px`;
  }
  showGuides({ x: null, y: null });

  /** Keeps the panel out of the way meanwhile. */
  function drag(event, onMove) {
    const { width, height } = root.getBoundingClientRect();
    document.body.dataset.editing = 'drag';
    follow(event, (dx, dy, moved) => onMove((dx / width) * 100, (dy / height) * 100, moved), () => {
      if (document.body.dataset.editing) document.body.dataset.editing = 'on';
      showGuides({ x: null, y: null });
      last.at = 0;
    });
  }

  function startMove(event) {
    const name = event.target.closest('[data-block]')?.dataset.block ?? (frame.contains(event.target) ? selected : null);
    if (!name || event.button !== 0) return;
    if (selected !== name) select(name);
    const box = boxOf(name);
    const others = BLOCKS.filter(other => other !== name && isVisible(other)).map(boxOf);
    const { width, height } = root.getBoundingClientRect();
    const reach = { x: (REACH / width) * 100, y: (REACH / height) * 100 };
    drag(event, (dx, dy, moved) => {
      const wanted = onScreen({ ...box, left: box.left + dx, top: box.top + dy });
      const met = moved.altKey ? { ...wanted, lines: { x: null, y: null } } : snapped(wanted, others, reach);
      showGuides(met.lines);
      moveTo(name, onScreen(met));
    });
  }
  root.addEventListener('pointerdown', startMove);

  corner.addEventListener('pointerdown', event => {
    event.stopPropagation();
    const start = places()[selected];
    const { height } = boxOf(selected);
    // The corner is on the side that `edge` does not hold.
    const way = start.edge === 'bottom' ? -1 : 1;
    drag(event, (_, dy) => place({ size: Math.round(clamp((start.size * Math.max(0, height + dy * way)) / height, LIMITS.size)) }));
  });
  side.addEventListener('pointerdown', event => {
    event.stopPropagation();
    const start = places()[selected];
    drag(event, dx => place({ width: Math.round(clamp(Math.min(start.width + dx, 100 - start.x), LIMITS.width)) }));
  });

  function refreshFrame() {
    const visible = isBlock() && isVisible(selected);
    frame.hidden = !visible;
    if (!visible) return;
    const { left, top, width, height } = boxOf(selected, true);
    frame.style.cssText = `left:${left}%;top:${top}%;width:${width}%;height:${height}%`;
    const { edge, align } = places()[selected];
    setAttr(frame, 'data-edge', edge);
    setAttr(frame, 'data-align', align);
    side.hidden = !WITH_WIDTH.has(selected);
  }

  // ---------- the panel ----------

  const row = (label, ...children) => h('div', { class: 'design-row' }, h('span', null, label), ...children);

  function slider(label, limits, read, write, unit = '%', step = 1) {
    const input = h('input', { type: 'range', min: limits[0], max: limits[1], step, 'aria-label': label });
    const output = h('output');
    input.addEventListener('input', () => write(Number(input.value)));
    readers.push(() => {
      const value = Math.round(read());
      if (Number(input.value) !== value) input.value = String(value);
      setText(output, `${value}${unit}`);
      setAttr(input, 'aria-valuetext', `${value}${unit}`);
    });
    return row(label, input, output);
  }

  function toggle(label, read, write, isPossible = () => true) {
    const input = h('input', { type: 'checkbox', role: 'switch' });
    input.addEventListener('change', () => write(input.checked));
    readers.push(() => {
      input.checked = read();
      input.disabled = !isPossible();
    });
    return h('label', { class: 'switch-row' }, h('span', null, label), input);
  }

  function choices(label, options, read, write) {
    const buttons = options.map(([value, name]) => {
      const button = h('button', { type: 'button', class: 'btn' }, name);
      button.addEventListener('click', () => write(value));
      readers.push(() => setAttr(button, 'aria-pressed', String(read() === value)));
      return button;
    });
    return h('div', { class: 'design-row' }, h('span', null, label), h('div', { class: 'design-choices', role: 'group', 'aria-label': label }, buttons));
  }

  /** `read` gives null when nothing was picked; `fallback` is what then shows. */
  function colorOf(label, read, fallback, write, resetName) {
    const input = h('input', { type: 'color', 'aria-label': label });
    const reset = h('button', { type: 'button', class: 'link-btn' }, resetName);
    input.addEventListener('input', () => write(input.value));
    reset.addEventListener('click', () => {
      input.focus();
      write(null);
    });
    readers.push(() => {
      const value = (read() ?? fallback()).toLowerCase();
      if (input.value !== value) input.value = value;
      reset.hidden = !resetName || read() === null;
    });
    return row(label, reset, input);
  }

  /** The app's fonts and the person's own, each written in itself. `inherited` offers to follow the rest. */
  function fontOf(read, write, inherited) {
    const label = t('Font chữ', 'Font');
    const option = (value, name, family) => {
      const node = h('option', { value }, name);
      if (family) node.style.fontFamily = `'${family}'`;
      return node;
    };
    const select = h(
      'select',
      { 'aria-label': label },
      inherited && option('', t('Theo mục Chung', 'As in General')),
      font && option(OWN_FONT, t(`${font.name} (của bạn)`, `${font.name} (yours)`)),
      Object.keys(FONTS).map(name => option(name, name, name)),
    );
    select.addEventListener('change', () => write(select.value || null));
    readers.push(() => {
      const value = read() ?? '';
      // A font that was removed: what shows instead is the app's.
      select.value = value === OWN_FONT && !font ? 'Philosopher' : value;
    });
    return row(label, select);
  }

  /** A button that takes a file, one that takes it away again, and a line that says how it went. */
  function fileRow(label, accept, own, has, names, onSaved) {
    const note = h('small', { role: 'status' }, t('Chỉ lưu trong trình duyệt này, không gửi đi đâu', 'Stays in this browser and is not sent anywhere'));
    const input = h('input', { type: 'file', accept, hidden: true });
    const pick = h('button', { type: 'button', class: 'btn' }, names.pick);
    const remove = h('button', { type: 'button', class: 'btn' }, names.remove);
    const take = async file => {
      const outcome = await own.set(file);
      if (outcome !== 'unreadable') onSaved?.(file);
      // The panel may have been drawn anew by now.
      const line = panel.querySelector(`[data-file="${accept}"] small`);
      if (line && outcome === 'unreadable') line.textContent = names.unreadable;
      if (line && outcome === 'unsaved') line.textContent = t('Trình duyệt không lưu được, tải lại trang sẽ mất', 'The browser could not save this; it is gone after a reload');
    };
    pick.addEventListener('click', () => input.click());
    remove.addEventListener('click', () => void take(null));
    input.addEventListener('change', () => {
      const [file] = input.files;
      // Emptied, so that picking the same file again counts as a change.
      input.value = '';
      if (file) void take(file);
    });
    return h('div', { class: 'design-file', 'data-file': accept }, h('p', null, label, note), has && remove, pick, input);
  }

  const contents = {
    all: () => [
      fontOf(() => design().font, value => look('font', value)),
      fileRow(t('Font của bạn', 'Your own font'), FONT_FILES, ownFont, font, {
        pick: t('Thêm font…', 'Add a font…'),
        remove: t('Bỏ', 'Remove'),
        unreadable: t('Không mở được font này, hãy thử TTF, OTF hoặc WOFF2', 'Cannot open this font; try a TTF, OTF or WOFF2'),
      }, file => file && look('font', OWN_FONT)),
      colorOf(t('Màu chữ', 'Text color'), () => design().color, () => design().color, value => look('color', value)),
      colorOf(t('Màu nhấn', 'Accent color'), () => design().accent, () => getComputedStyle(nodes.clock).getPropertyValue('--accent').trim(), value => look('accent', value), t('Tự động', 'Automatic')),
      choices(t('Hiệu ứng', 'Effect'), EFFECTS.map(name => [name, { petals: t('Cánh hoa', 'Petals'), snow: t('Tuyết', 'Snow'), none: t('Không', 'None') }[name]]), () => design().effect, value => look('effect', value)),
    ],
    picture: () => [
      fileRow(t('Ảnh nền', 'Background picture'), 'image/*', ownPicture, picture, {
        pick: t('Chọn ảnh…', 'Choose a picture…'),
        remove: t('Bỏ ảnh', 'Remove'),
        unreadable: t('Không mở được ảnh này, hãy thử JPG, PNG hoặc WebP', 'Cannot open this picture; try a JPG, PNG or WebP'),
      }),
      slider(t('Phóng to', 'Zoom'), LIMITS.zoom, () => places().picture.zoom, zoom => place({ zoom })),
      slider(t('Dịch ngang', 'Left to right'), [0, 100], () => places().picture.x, x => place({ x })),
      slider(t('Dịch dọc', 'Top to bottom'), [0, 100], () => places().picture.y, y => place({ y })),
      slider(t('Làm tối', 'Darken'), LIMITS.dim, () => design().dim, value => look('dim', value)),
      slider(t('Làm mờ', 'Blur'), LIMITS.blur, () => design().blur, value => look('blur', value)),
      shape() === 'strip' && toggle(t('Phủ kín cả dải màn hình', 'Fill the whole strip'), () => places().picture.full, full => place({ full })),
    ],
    block: () => [
      toggle(t('Hiện khối này', 'Show this block'), () => places()[selected].shown, shown => place({ shown })),
      selected === 'pc' && h('p', { class: 'muted design-pc' }, t('Đang tắt ở Tuỳ chỉnh ▸ Thông số máy.', 'Switched off under Customize ▸ PC stats.')),
      slider(t('Cỡ', 'Size'), LIMITS.size, () => places()[selected].size, size => place({ size })),
      WITH_WIDTH.has(selected) && slider(t('Bề ngang', 'Width'), LIMITS.width, () => places()[selected].width, width => place({ width })),
      !WITH_WIDTH.has(selected) &&
        choices(
          t('Canh lề', 'Align'),
          [['left', t('Trái', 'Left')], ['center', t('Giữa', 'Center')], ['right', t('Phải', 'Right')]],
          () => places()[selected].align,
          align => place({ align, x: heldAt(boxOf(selected), align) }),
        ),
      selected === 'sessions' && slider(t('Số dòng', 'Lines'), LIMITS.rows, () => places().sessions.rows, rows => place({ rows }), ''),
      selected === 'sessions' && slider(t('Số cột', 'Columns'), LIMITS.columns, () => places().sessions.columns, columns => place({ columns }), ''),
      selected === 'clock' && toggle(t('Hiện giây', 'Show seconds'), () => design().blocks.clock.seconds, value => style('seconds', value)),
      fontOf(() => design().blocks[selected].font, value => style('font', value), true),
      toggle(t('Chữ đậm', 'Bold'), () => design().blocks[selected].bold, value => style('bold', value), () => FONTS[design().blocks[selected].font ?? design().font]?.bold ?? false),
      colorOf(t('Màu chữ', 'Text color'), () => design().blocks[selected].color, () => design().color, value => style('color', value), t('Theo mục Chung', 'As in General')),
      slider(t('Nền sau chữ', 'Shade behind'), LIMITS.shade, () => design().blocks[selected].shade, value => style('shade', value)),
    ],
  };

  const tabs = Object.entries(NAMES).map(([name, label]) => {
    const button = h('button', { type: 'button', class: 'btn', 'data-item': name }, label);
    button.addEventListener('click', () => select(name));
    return button;
  });
  const body = h('div', { class: 'design-body' });
  const undoButton = h('button', { type: 'button', class: 'btn' }, t('Hoàn tác', 'Undo'));
  const resetButton = h('button', { type: 'button', class: 'btn' });
  const doneButton = h('button', { type: 'button', class: 'btn design-done' }, t('Xong', 'Done'));
  const foldButton = h('button', { type: 'button', class: 'link-btn' });
  const head = h('div', { class: 'design-head' }, h('h2', null, t('Thiết kế giao diện', 'Design your theme')), foldButton);
  const panel = h(
    'section',
    { class: 'design', 'aria-label': t('Thiết kế giao diện', 'Design your theme') },
    head,
    h(
      'div',
      { class: 'design-fold' },
      h('p', { class: 'muted' }, t('Kéo từng khối trên màn hình, hoặc chọn khối rồi bấm phím mũi tên. Giữ Alt để không bắt dính.', 'Drag the blocks on the screen, or pick one and press the arrow keys. Hold Alt to move freely.')),
      h('div', { class: 'design-tabs', role: 'group', 'aria-label': t('Phần cần chỉnh', 'What to change') }, tabs),
      body,
    ),
    h('div', { class: 'design-foot' }, undoButton, resetButton, doneButton),
  );

  function fill() {
    readers = [];
    body.replaceChildren(...(isBlock() ? contents.block : contents[selected])().filter(Boolean));
    for (const tab of tabs) setAttr(tab, 'aria-pressed', String(tab.dataset.item === selected));
    setText(resetButton, isBlock() ? t('Đặt lại khối', 'Reset block') : selected === 'picture' ? t('Đặt lại nền', 'Reset background') : t('Đặt lại tất cả', 'Reset everything'));
    refresh();
  }
  function select(name) {
    selected = name;
    fill();
    stepAside();
  }
  /** Puts the panel where it covers less of the picked block: right or left, on a phone at the bottom or the top. */
  function stepAside() {
    if (!isBlock() || !isVisible(selected)) return;
    const block = nodes[selected].getBoundingClientRect();
    const covered = () => {
      const { left, right, top, bottom } = panel.getBoundingClientRect();
      return Math.max(0, Math.min(right, block.right) - Math.max(left, block.left)) * Math.max(0, Math.min(bottom, block.bottom) - Math.max(top, block.top));
    };
    const before = covered();
    if (before === 0) return;
    const was = panel.style.cssText;
    let best = { css: was, area: before };
    for (const css of innerWidth <= 480 ? ['top:auto;bottom:8px', 'top:8px;bottom:auto'] : ['left:auto;right:16px', 'left:16px;right:auto']) {
      panel.style.cssText = css;
      const area = covered();
      // A little less is not worth the jump.
      if (area < best.area * 0.8) best = { css, area };
    }
    panel.style.cssText = best.css;
  }
  function refresh() {
    if (!places()) return;
    for (const read of readers) read();
    undoButton.disabled = undone.length === 0;
    const pcNote = body.querySelector('.design-pc');
    if (pcNote) pcNote.hidden = !places().pc.shown || isVisible('pc');
    refreshFrame();
  }

  undoButton.addEventListener('click', undo);
  resetButton.addEventListener('click', () => {
    last.at = 0;
    const fresh = settle(null);
    edit(`reset ${selected}`, next => {
      if (selected === 'all') {
        Object.assign(next, fresh);
      } else if (selected === 'picture') {
        next.places[shape()].picture = {};
        Object.assign(next, { dim: fresh.dim, blur: fresh.blur });
      } else {
        next.places[shape()][selected] = {};
        next.blocks[selected] = fresh.blocks[selected];
      }
    });
    last.at = 0;
  });
  doneButton.addEventListener('click', close);

  function fold(on) {
    setAttr(panel, 'data-folded', String(on));
    setAttr(foldButton, 'aria-expanded', String(!on));
    setText(foldButton, on ? t('Mở ra', 'Unfold') : t('Thu gọn', 'Fold'));
  }
  foldButton.addEventListener('click', () => fold(panel.dataset.folded !== 'true'));
  fold(false);

  // The panel itself can be moved off the block it covers.
  head.addEventListener('pointerdown', event => {
    if (event.target.closest('button')) return;
    const { left, top, width } = panel.getBoundingClientRect();
    follow(event, (dx, dy) => {
      panel.style.left = `${clamp(left + dx, [0, Math.max(0, innerWidth - width)])}px`;
      panel.style.top = `${clamp(top + dy, [0, innerHeight - head.offsetHeight])}px`;
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    });
  });

  function onKey(event) {
    if (event.key === 'Escape') {
      close();
    } else if (event.key.toLowerCase() === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey) {
      event.preventDefault();
      undo();
    } else if (isBlock() && isVisible(selected) && !event.target.closest('input, select')) {
      const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? [0, 0];
      if (!dx && !dy) return;
      event.preventDefault();
      const step = event.shiftKey ? 2 : 0.25;
      const box = boxOf(selected);
      moveTo(selected, onScreen({ ...box, left: box.left + dx * step, top: box.top + dy * step }));
    }
  }
  addEventListener('keydown', onKey);

  let open = true;
  function close() {
    if (!open) return;
    open = false;
    removeEventListener('keydown', onKey);
    root.removeEventListener('pointerdown', startMove);
    for (const stop of stops) stop();
    for (const node of [frame, guides.x, guides.y, panel]) node.remove();
    delete document.body.dataset.editing;
    onClose();
  }

  document.body.dataset.editing = 'on';
  document.body.append(panel);
  const stops = [
    ownFont.watch(found => {
      font = found;
      fill();
    }),
    ownPicture.watch(found => {
      picture = found;
      fill();
    }),
  ];
  tabs.find(tab => tab.dataset.item === selected).focus({ focusVisible: false });
  return { refresh, close };
}

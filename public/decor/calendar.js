// Tear-off calendar, the kind that hangs in many Vietnamese homes: a page a day with the date in
// large type, red on Sundays, and the lunar date below. At midnight the page is torn off. The
// sessions are the list of things to do next to it. The only bright theme, and one that hardly
// ever moves.

import { h, rebuild, setAttr, setText } from '../common.js';
import { language, t } from '../i18n.js';
import { gaugeGroups, sessionList, svg, watchSize } from './kit.js';
import { lunarDate, yearName } from './lunar.js';

const LUNAR_MONTHS = ['Giêng', 'Hai', 'Ba', 'Tư', 'Năm', 'Sáu', 'Bảy', 'Tám', 'Chín', 'Mười', 'Mười Một', 'Chạp'];

function page(now) {
  const locale = language === 'vi' ? 'vi-VN' : 'en-GB';
  const { day, month, year, leap } = lunarDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const name = yearName(year);
  return h(
    'div',
    { class: 'cal-page', 'data-sunday': String(now.getDay() === 0) },
    h('p', { class: 'cal-month' }, h('span', null, t(`Tháng ${now.getMonth() + 1}`, now.toLocaleDateString(locale, { month: 'long' }))), h('span', null, String(now.getFullYear()))),
    h('p', { class: 'cal-day' }, String(now.getDate())),
    h('p', { class: 'cal-weekday' }, now.toLocaleDateString(locale, { weekday: 'long' })),
    h(
      'p',
      { class: 'cal-lunar' },
      h('strong', null, `${day}/${month}`),
      h(
        'span',
        null,
        t(`${day === 1 ? 'Mùng 1' : `Ngày ${day}`} tháng ${LUNAR_MONTHS[month - 1]}${leap ? ' nhuận' : ''}`, `Lunar date, ${leap ? 'leap ' : ''}month ${month}`),
        h('br'),
        t(`Năm ${name.vi}`, `Year of the ${name.en}`),
      ),
    ),
  );
}

/** A box to tick: empty and marked while someone has to come, half done, or ticked. */
const TICKS = { waiting: 'M8 3.6v5.6M8 11.6v.4', busy: 'M4.5 8h7', idle: 'M4 8.4l2.7 2.8L12.2 4.8' };
const box = tone =>
  svg('svg', { viewBox: '0 0 16 16' }, svg('rect', { x: 1, y: 1, width: 14, height: 14, rx: 2 }), ...(TICKS[tone] ? [svg('path', { d: TICKS[tone] })] : []));

export function mountCalendar(stage) {
  const pages = h('div', { class: 'cal-pages' });
  const [hours, minutes] = [h('span'), h('span')];
  const clock = h('time', { class: 'cal-clock' }, hours, h('span', { class: 'cal-colon' }, ':'), minutes);
  const gauges = h('div', { class: 'cal-gauges from-server' });
  const list = h('ul', { class: 's-list from-server' });
  const root = h('div', { class: 'cal' }, h('div', { class: 'cal-block' }, pages), h('div', { class: 'cal-side' }, clock, gauges, list));
  stage.append(root);

  let room = 5;
  let latest = null;
  let shownDay = null;

  function turnPage({ now, motion }) {
    const day = now.toDateString();
    const old = pages.firstElementChild;
    rebuild(pages, day, () => [page(now)]);
    if (old && old !== pages.firstElementChild && shownDay !== day && motion) {
      old.classList.add('cal-torn');
      pages.append(old);
      old.animate([{ transform: 'none' }, { transform: 'translate(12%, 115%) rotate(14deg)', opacity: 0 }], { duration: 1100, easing: 'ease-in' }).finished.then(() => old.remove(), () => {});
    }
    shownDay = day;
  }

  function update(view) {
    latest = view;
    setText(hours, view.hours);
    setText(minutes, view.minutes);
    setAttr(pages, 'aria-label', view.date);
    turnPage(view);
    gaugeGroups(gauges, view);
    sessionList(list, view, room, s => box(s.tone));
  }

  const stopWatching = watchSize(root, (width, height) => {
    const ratio = width / height;
    room = ratio > 2.2 ? 5 : 4;
    list.classList.toggle('s-two', ratio <= 2.2);
    if (latest) update(latest);
  });
  return { update, destroy: stopWatching };
}

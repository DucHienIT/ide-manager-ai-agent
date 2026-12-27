// The page another device gets until it has entered the code shown on the machine being watched.

import { setUpLanguage, t } from './i18n.js';

const $ = id => document.getElementById(id);
const input = $('code');
const button = $('submit');
const message = $('message');

const theme = localStorage.getItem('idem-theme');
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;

input.addEventListener('input', () => {
  const digits = input.value.replace(/\D/g, '').slice(0, 6);
  if (input.value !== digits) input.value = digits;
});

function waitText(ms) {
  const seconds = Math.ceil(ms / 1000);
  return seconds <= 90 ? `${seconds} ${t('giây', 'sec')}` : `${Math.ceil(seconds / 60)} ${t('phút', 'min')}`;
}

/** What the message under the code says now, so that it can be said again in the other language. */
let messageText = () => '';
function say(text) {
  messageText = text;
  message.textContent = text();
}
setUpLanguage($('lang-btn'), () => say(messageText));

/** Counts a lock down; the server refuses every code until it is over. */
function lock(until) {
  const left = until - Date.now();
  button.disabled = left > 0;
  say(() => (left > 0 ? t(`Nhập sai nhiều lần. Thử lại sau ${waitText(left)}.`, `Too many wrong codes. Try again in ${waitText(left)}.`) : ''));
  if (left > 0) setTimeout(lock, Math.min(1000, left), until);
}

$('form').addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  if (input.value.length < 6) {
    say(() => t('Mã gồm đủ 6 số.', 'The code has 6 digits.'));
    return;
  }
  button.disabled = true;
  say(() => '');
  try {
    const response = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: input.value }) });
    const result = await response.json();
    if (result.ok) {
      // The same address now answers with the board; a link to one session keeps its hash.
      location.reload();
      return;
    }
    button.disabled = false;
    if (result.retryAfterMs > 0) lock(Date.now() + result.retryAfterMs);
    else say(() => t('Mã không đúng. Mã đổi mỗi lần IDE Manager khởi động lại.', 'Wrong code. It changes every time IDE Manager restarts.'));
    input.select();
  } catch {
    button.disabled = false;
    say(() => t('Không kết nối được tới máy chạy IDE Manager.', 'Could not reach the machine running IDE Manager.'));
  }
});

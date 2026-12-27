// The page another device gets until it has entered the code shown on the machine being watched.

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
  return seconds <= 90 ? `${seconds} giây` : `${Math.ceil(seconds / 60)} phút`;
}

/** Counts a lock down; the server refuses every code until it is over. */
function lock(until) {
  const left = until - Date.now();
  button.disabled = left > 0;
  message.textContent = left > 0 ? `Nhập sai nhiều lần. Thử lại sau ${waitText(left)}.` : '';
  if (left > 0) setTimeout(lock, Math.min(1000, left), until);
}

$('form').addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  if (input.value.length < 6) {
    message.textContent = 'Mã gồm đủ 6 số.';
    return;
  }
  button.disabled = true;
  message.textContent = '';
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
    else message.textContent = 'Mã không đúng. Mã đổi mỗi lần IDE Manager khởi động lại.';
    input.select();
  } catch {
    button.disabled = false;
    message.textContent = 'Không kết nối được tới máy chạy IDE Manager.';
  }
});

// The language of this page. Every text is written with its translation beside it, Vietnamese first:
// t('Cài đặt', 'Settings') in the scripts, data-en="Settings" on an element whose text is
// Vietnamese, and { vi, en } objects in what the server sends.

const STORAGE_KEY = 'idem-lang';
const NAMES = { vi: 'Tiếng Việt', en: 'English' };

const saved = localStorage.getItem(STORAGE_KEY);
// With nothing picked in this browser, <html lang> has the language of the machine being watched.
export let language = Object.hasOwn(NAMES, saved ?? '') ? saved : document.documentElement.lang === 'en' ? 'en' : 'vi';

export const t = (vi, en) => (language === 'en' ? en : vi);

/** Data from the server, with every { vi, en } object in it replaced by the text to show. */
export function localize(data) {
  if (Array.isArray(data)) return data.map(localize);
  if (typeof data !== 'object' || data === null) return data;
  if ('vi' in data && 'en' in data) return data[language];
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, localize(value)]));
}

/** Translates the texts that are in the page's HTML. */
export function translateHtml() {
  document.documentElement.lang = language;
  for (const node of document.querySelectorAll('[data-en]')) {
    node.dataset.vi ??= node.textContent;
    node.textContent = node.dataset[language];
  }
  for (const node of document.querySelectorAll('[data-en-label]')) {
    node.dataset.viLabel ??= node.getAttribute('aria-label');
    node.setAttribute('aria-label', node.dataset[`${language}Label`]);
  }
}

/**
 * Shows the page in its language and lets the button switch it. The button names the other
 * language, in that language, so that whoever needs it can read it.
 */
export function setUpLanguage(button, onSwitch) {
  const other = () => (language === 'vi' ? 'en' : 'vi');
  const show = () => {
    translateHtml();
    button.lang = other();
    button.querySelector('span').textContent = NAMES[other()];
    button.setAttribute('aria-label', t('Switch to English', 'Chuyển sang tiếng Việt'));
  };
  button.addEventListener('click', () => {
    language = other();
    localStorage.setItem(STORAGE_KEY, language);
    show();
    onSwitch();
  });
  show();
}

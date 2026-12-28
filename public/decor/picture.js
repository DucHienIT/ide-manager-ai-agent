// The picture someone picked for the photo theme. It is kept in this browser alone (IndexedDB) and
// never sent to the server; localStorage would be too small for it.

const NAME = 'idem-decor';
const STORE = 'files';
const KEY = 'picture';

const done = request =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function inStore(mode, act) {
  const opening = indexedDB.open(NAME, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const db = await done(opening);
  try {
    const transaction = db.transaction(STORE, mode);
    const finished = new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
    });
    const result = await done(act(transaction.objectStore(STORE)));
    await finished;
    return result;
  } finally {
    db.close();
  }
}

/** Address of the picture, or null when there is none. */
let url = null;
let loading = null;
const watchers = new Set();

function show(blob) {
  if (url) URL.revokeObjectURL(url);
  url = blob ? URL.createObjectURL(blob) : null;
  for (const watcher of watchers) watcher(url);
}

/** Calls `onPicture(url)` now and whenever another picture is picked. Returns how to stop. */
export function watchPicture(onPicture) {
  watchers.add(onPicture);
  onPicture(url);
  loading ??= inStore('readonly', store => store.get(KEY)).then(
    // Unless one was picked in the meantime.
    blob => blob && !url && show(blob),
    () => {},
  );
  return () => watchers.delete(onPicture);
}

/** Shows a file, or none with null. Says how it went: 'saved', 'unsaved' (lost on reload) or 'unreadable'. */
export async function setPicture(file) {
  if (file) {
    try {
      (await createImageBitmap(file)).close();
    } catch {
      return 'unreadable';
    }
  }
  await loading;
  show(file);
  try {
    await inStore('readwrite', store => (file ? store.put(file, KEY) : store.delete(KEY)));
    return 'saved';
  } catch {
    return 'unsaved';
  }
}

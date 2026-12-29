// The files someone brings for their own theme: a picture and a font. They are kept in this browser
// alone (IndexedDB) and never sent to the server; localStorage would be too small for them.

const NAME = 'idem-decor';
const STORE = 'files';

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

/** One kept file. `open` makes of it what a page can use, and throws when it cannot; `close` gives that back. */
function ownFile(key, open, close) {
  let opened = null;
  let loading = null;
  const watchers = new Set();

  function show(next) {
    if (opened) close(opened);
    opened = next;
    for (const watcher of watchers) watcher(opened);
  }
  const load = () =>
    (loading ??= inStore('readonly', store => store.get(key))
      .then(file => file && open(file))
      // Unless one was picked in the meantime.
      .then(found => found && !opened && show(found))
      .catch(() => {}));

  return {
    /** Calls `onChange` with the opened file, or null, now and whenever it changes. Returns how to stop. */
    watch(onChange) {
      watchers.add(onChange);
      onChange(opened);
      void load();
      return () => watchers.delete(onChange);
    },
    /** Takes a file, or none with null. Says how it went: 'saved', 'unsaved' (lost on reload) or 'unreadable'. */
    async set(file) {
      let next = null;
      try {
        next = file && (await open(file));
      } catch {
        return 'unreadable';
      }
      await load();
      show(next);
      try {
        await inStore('readwrite', store => (file ? store.put(file, key) : store.delete(key)));
        return 'saved';
      } catch {
        return 'unsaved';
      }
    },
  };
}

/** Opened: { url }. */
export const ownPicture = ownFile(
  'picture',
  async file => {
    (await createImageBitmap(file)).close();
    return { url: URL.createObjectURL(file) };
  },
  ({ url }) => URL.revokeObjectURL(url),
);

/** The name the font goes by in styles, whatever it is really called. */
export const OWN_FAMILY = 'idem-own';

/** Opened: { name, face }. */
export const ownFont = ownFile(
  'font',
  async file => {
    const face = await new FontFace(OWN_FAMILY, await file.arrayBuffer(), { weight: '100 900' }).load();
    document.fonts.add(face);
    return { name: file.name.replace(/\.\w+$/, ''), face };
  },
  ({ face }) => document.fonts.delete(face),
);

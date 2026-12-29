// The files someone brings for their own theme: a picture and a font. The widget can have others than
// the decor screen. They are kept in this browser alone (IndexedDB) and never sent to the server;
// localStorage would be too small for them.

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

/** Tells the app's other windows which file has changed. */
const channel = new BroadcastChannel(NAME);

/**
 * One kept file. `open` makes of it what a page can use, and throws when it cannot; `close` gives
 * that back. While there is none, the file under `standIn` takes its place, marked as `borrowed`.
 */
function ownFile(key, open, close, standIn = null) {
  let opened = null;
  let loading = null;
  /** How often something else was shown, so that a slow start does not undo a quick choice. */
  let changes = 0;
  const watchers = new Set();

  function show(next) {
    if (opened) close(opened);
    opened = next;
    changes += 1;
    for (const watcher of watchers) watcher(opened);
  }
  async function read() {
    const before = changes;
    const own = await inStore('readonly', store => store.get(key));
    const file = own ?? (standIn && (await inStore('readonly', store => store.get(standIn))));
    const found = file ? { ...(await open(file)), borrowed: !own } : null;
    if (changes === before) {
      if (found || opened) show(found);
    } else if (found) {
      close(found);
    }
  }
  const load = () => (loading ??= read().catch(() => {}));
  channel.addEventListener('message', ({ data }) => {
    if (data !== key && data !== standIn) return;
    loading = null;
    if (watchers.size > 0) void load();
  });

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
        next = file && { ...(await open(file)), borrowed: false };
      } catch {
        return 'unreadable';
      }
      await load();
      show(next);
      try {
        await inStore('readwrite', store => (file ? store.put(file, key) : store.delete(key)));
        channel.postMessage(key);
        if (!file && standIn) {
          loading = null;
          await load();
        }
        return 'saved';
      } catch {
        return 'unsaved';
      }
    },
  };
}

/** Opened: { url }. */
const picture = (key, standIn) =>
  ownFile(
    key,
    async file => {
      (await createImageBitmap(file)).close();
      return { url: URL.createObjectURL(file) };
    },
    ({ url }) => URL.revokeObjectURL(url),
    standIn,
  );

/** The name the font goes by in styles, whatever it is really called. */
export const OWN_FAMILY = 'idem-own';

/** Opened: { name, face }. */
const font = (key, standIn) =>
  ownFile(
    key,
    async file => {
      const face = await new FontFace(OWN_FAMILY, await file.arrayBuffer(), { weight: '100 900' }).load();
      document.fonts.add(face);
      return { name: file.name.replace(/\.\w+$/, ''), face };
    },
    ({ face }) => document.fonts.delete(face),
    standIn,
  );

export const ownPicture = picture('picture');
export const ownFont = font('font');
/** The widget's; until it has its own, those of the decor screen. */
export const widgetPicture = picture('widget-picture', 'picture');
export const widgetFont = font('widget-font', 'font');

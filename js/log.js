// Detailed practice log in IndexedDB (much larger quota than localStorage):
//   attempts      – one row per input or timeout in sight / ear / review / Hidden Melody
//   rhythmRounds  – one record per scored rhythm round, taps included
// Also: a data version counter (bumped on every recorded change, used to know when a prepared
// export is stale), storage-error reporting, and the persistent-storage request.

const DB_NAME = 'note-trainer-log';
const DB_VERSION = 2; // v2 adds the songs store
let dbPromise = null;
let errorHandler = (msg) => console.warn(msg);
const changeListeners = new Set();
let dataVersion = 0;

export const getDataVersion = () => dataVersion;
export function onDataChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); }
export function bumpDataVersion() {
  dataVersion++;
  for (const fn of changeListeners) { try { fn(dataVersion); } catch { /* listener error */ } }
}

/** Called with a human-readable message whenever something could not be saved. */
export function setStorageErrorHandler(fn) { errorHandler = fn; }
export function reportStorageError(what, err) {
  const quota = err && (err.name === 'QuotaExceededError' || /quota/i.test(String(err.message || err)));
  errorHandler(`${what} could not be saved${quota ? ': storage is full' : ''}. Export a backup and free some space.`, err);
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in self)) return reject(new Error('IndexedDB is not available'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('attempts')) {
        const s = db.createObjectStore('attempts', { keyPath: 'attemptId', autoIncrement: true });
        s.createIndex('t', 't');
        s.createIndex('runId', 'runId');
      }
      if (!db.objectStoreNames.contains('rhythmRounds')) {
        const s = db.createObjectStore('rhythmRounds', { keyPath: 'roundId', autoIncrement: true });
        s.createIndex('t', 't');
        s.createIndex('runId', 'runId');
      }
      if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbPromise.catch((e) => reportStorageError('The practice log', e));
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    try { result = fn(s); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('transaction aborted'));
  }));
}

/** Append rows; resolves when stored. Errors are reported, never silent. */
export function addRows(store, rows) {
  if (!rows.length) return Promise.resolve();
  return tx(store, 'readwrite', (s) => { for (const r of rows) s.add(r); })
    .then(() => bumpDataVersion())
    .catch((e) => reportStorageError(store === 'attempts' ? 'Your answers' : 'Your rhythm rounds', e));
}

export const logAttempts = (rows) => addRows('attempts', rows);
export const logRhythmRound = (round) => addRows('rhythmRounds', [round]);

/** All rows with t >= since (ms epoch). */
export function readRows(store, since = 0) {
  return tx(store, 'readonly', (s) => s.index('t').getAll(IDBKeyRange.lowerBound(since)))
    .catch((e) => { reportStorageError('Reading the practice log', e); return []; });
}

export function countRows(store) {
  return tx(store, 'readonly', (s) => s.count()).catch(() => null);
}

export async function clearLog() {
  await tx('attempts', 'readwrite', (s) => s.clear());
  await tx('rhythmRounds', 'readwrite', (s) => s.clear());
  bumpDataVersion();
}

/** Replace the whole log (restore from backup). */
export async function replaceLog({ attempts = [], rhythmRounds = [] }) {
  await clearLog();
  await tx('attempts', 'readwrite', (s) => { for (const r of attempts) s.put(r); });
  await tx('rhythmRounds', 'readwrite', (s) => { for (const r of rhythmRounds) s.put(r); });
  bumpDataVersion();
}

export async function dumpLog() {
  return { attempts: await readRows('attempts'), rhythmRounds: await readRows('rhythmRounds') };
}

/** Ask the browser to keep this site's data; returns { persisted, usage, quota } (null where unknown). */
export async function storageStatus(request = false) {
  const out = { persisted: null, usage: null, quota: null, supported: !!navigator.storage };
  try {
    if (navigator.storage?.persisted) out.persisted = await navigator.storage.persisted();
    if (request && !out.persisted && navigator.storage?.persist) out.persisted = await navigator.storage.persist();
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      out.usage = e.usage ?? null;
      out.quota = e.quota ?? null;
    }
  } catch { /* unsupported */ }
  return out;
}

// ---------- songs (learning tab): full song files, kept in backups, not cleared by Reset history ----------
export const putSong = (song) => tx('songs', 'readwrite', (s) => s.put(song)).then(() => bumpDataVersion())
  .catch((e) => { reportStorageError('The song', e); throw e; });
export const getSong = (id) => tx('songs', 'readonly', (s) => s.get(id));
export const listSongs = () => tx('songs', 'readonly', (s) => s.getAll()).catch(() => []);
export const deleteSong = (id) => tx('songs', 'readwrite', (s) => s.delete(id)).then(() => bumpDataVersion());
export async function replaceSongs(songs) {
  await tx('songs', 'readwrite', (s) => { s.clear(); for (const x of songs) s.put(x); });
  bumpDataVersion();
}

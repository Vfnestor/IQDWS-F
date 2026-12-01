/**
 * assets/js/storage.js
 * Resilient persistence layer used by both QC inspection and NCR modules.
 *
 * Strategy:
 *   1) Try IndexedDB via `window.Store` (tries multiple API shapes)
 *   2) If IndexedDB fails for ANY reason, transparently fall back to
 *      localStorage (namespaced, JSON-encoded).
 *   3) `getAll` / `get` / `count` merge both backends so nothing is lost
 *      during the transition when Store is fixed.
 *
 * Public API (window.Storage):
 *   persist(storeName, record) -> { ok, backend: 'indexeddb'|'localstorage'|'none' }
 *   getAll(storeName)          -> Array<record>
 *   get(storeName, id)         -> record | null
 *   count(storeName)           -> number
 *   readLocal(storeName)       -> Array<record>  (raw localStorage view)
 */
(function () {
  'use strict';

  const PREFIX = 'iqdws:store:';
  const lsKey = (storeName) => `${PREFIX}${storeName}`;

  // -----------------------------------------------------------------
  // localStorage helpers (always safe — never throws to caller)
  // -----------------------------------------------------------------

  function readLocal(storeName) {
    try {
      const raw = localStorage.getItem(lsKey(storeName));
      return raw ? JSON.parse(raw) : [];
    } catch (err) {
      console.warn('[storage] localStorage read failed', storeName, err);
      return [];
    }
  }

  function writeLocal(storeName, records) {
    try {
      localStorage.setItem(lsKey(storeName), JSON.stringify(records));
      return true;
    } catch (err) {
      console.error('[storage] localStorage write failed (quota?)', storeName, err);
      return false;
    }
  }

  // -----------------------------------------------------------------
  // IndexedDB (via Store) — best effort, never throws to caller
  // -----------------------------------------------------------------

  /** Try all common Store API shapes to write a record. Returns true on success. */
  async function persistViaStore(storeName, record) {
    const S = window.Store;
    if (!S) return false;

    // Shape 1: add(storeName, record) — assumes autoIncrement or inline key
    if (typeof S.add === 'function') {
      try { await S.add(storeName, record); return true; }
      catch (e) { /* try next */ }
    }

    // Shape 2: put(storeName, record) — assumes record has the keyPath
    if (typeof S.put === 'function') {
      try { await S.put(storeName, record); return true; }
      catch (e) { /* try next */ }
    }

    // Shape 3: put(storeName, { key, value }) — explicit key wrapper
    if (typeof S.put === 'function') {
      try { await S.put(storeName, { key: record.id, value: record }); return true; }
      catch (e) { /* try next */ }
    }

    // Shape 4: set(storeName, key, record) — some wrappers use this
    if (typeof S.set === 'function') {
      try { await S.set(storeName, record.id, record); return true; }
      catch (e) { /* try next */ }
    }

    return false;
  }

  async function getAllViaStore(storeName) {
    const S = window.Store;
    if (!S || typeof S.getAll !== 'function') return null;
    try {
      const out = await S.getAll(storeName);
      if (!Array.isArray(out)) return null;
      return out
        .map((entry) => (entry && entry.value && entry.value.id ? entry.value : entry))
        .filter(Boolean);
    } catch (err) {
      console.warn('[storage] Store.getAll failed', storeName, err);
      return null;
    }
  }

  async function getViaStore(storeName, id) {
    const S = window.Store;
    if (!S || typeof S.get !== 'function' || !id) return null;
    try {
      const rec = await S.get(storeName, id);
      if (!rec) return null;
      const raw = rec.value && rec.value.id ? rec.value : rec;
      if (raw && raw.id === id) return raw;
      return null;
    } catch (err) {
      console.warn('[storage] Store.get failed', storeName, id, err);
      return null;
    }
  }

  // -----------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------

  /**
   * Persist a record. Tries IndexedDB first, then localStorage.
   * Returns { ok, backend }. If `ok: false`, BOTH backends failed and the
   * caller should surface an error to the user (very rare).
   */
  async function persist(storeName, record) {
    if (!record || !record.id) {
      return { ok: false, backend: 'none', reason: 'invalid_record' };
    }

    // 1) Try IndexedDB
    const okStore = await persistViaStore(storeName, record);
    if (okStore) {
      // Mirror to localStorage as a safety net for offline-first resilience
      // (optional but avoids data loss if store is later wiped).
      const local = readLocal(storeName);
      const idx = local.findIndex((r) => r.id === record.id);
      if (idx >= 0) local[idx] = record;
      else local.push(record);
      writeLocal(storeName, local);
      return { ok: true, backend: 'indexeddb' };
    }

    // 2) Fallback to localStorage
    const local = readLocal(storeName);
    const idx = local.findIndex((r) => r.id === record.id);
    if (idx >= 0) local[idx] = record;
    else local.push(record);

    const written = writeLocal(storeName, local);
    if (written) {
      console.warn(
        `[storage] IndexedDB unavailable for "${storeName}" — saved to localStorage instead.`,
        'Check store.js or object-store definition if this persists.'
      );
      return { ok: true, backend: 'localstorage' };
    }

    return { ok: false, backend: 'none', reason: 'both_failed' };
  }

  /**
   * Get all records. Merges IndexedDB + localStorage so nothing is lost
   * across the transition when Store starts working.
   */
  async function getAll(storeName) {
    const fromStore = await getAllViaStore(storeName);
    const fromLocal = readLocal(storeName);

    if (!fromStore || fromStore.length === 0) return fromLocal;
    if (fromLocal.length === 0) return fromStore;

    // Merge by id — prefer IndexedDB version (newer)
    const map = new Map();
    fromLocal.forEach((r) => map.set(r.id, r));
    fromStore.forEach((r) => map.set(r.id, r));
    return Array.from(map.values());
  }

  async function get(storeName, id) {
    const fromStore = await getViaStore(storeName, id);
    if (fromStore) return fromStore;
    const fromLocal = readLocal(storeName);
    return fromLocal.find((r) => r.id === id) || null;
  }

  async function count(storeName) {
    const all = await getAll(storeName);
    return all.length;
  }

  // -----------------------------------------------------------------
  // Expose
  // -----------------------------------------------------------------

  window.Storage = {
    persist,
    getAll,
    get,
    count,
    readLocal
  };
})();
// Songbook — Offline-First IndexedDB Store & Bidirectional Delta Sync
(function (global) {
  'use strict';

  const BRAND = global.SONGBOOK_BRAND || {
    storagePrefix: 'songbook_',
    idbName: 'OpenSongbookDB'
  };
  const DB_NAME = BRAND.idbName || 'OpenSongbookDB';
  const LEGACY_AUTH_TOKEN_KEY = `${BRAND.storagePrefix || 'songbook_'}auth_token`;
  const DB_VERSION = 1;
  const TITLE_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

  let dbPromise = null;
  let inFlightSyncPromise = null;

  // Scrub any legacy plaintext bearer token from localStorage; same-origin HttpOnly cookie handles browser auth
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LEGACY_AUTH_TOKEN_KEY);
  } catch {}

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('members')) {
          db.createObjectStore('members', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('songs')) {
          db.createObjectStore('songs', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('memberSongs')) {
          db.createObjectStore('memberSongs', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('setlists')) {
          db.createObjectStore('setlists', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('outbox')) {
          db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAll(storeName) {
    const db = await openDb();
    const tx = db.transaction(storeName, 'readonly');
    return reqToPromise(tx.objectStore(storeName).getAll());
  }

  async function getMeta(key, fallback = null) {
    const db = await openDb();
    const tx = db.transaction('meta', 'readonly');
    const row = await reqToPromise(tx.objectStore('meta').get(key));
    return row ? row.value : fallback;
  }

  async function setMeta(key, value) {
    const db = await openDb();
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key, value });
    await txDone(tx);
  }

  async function loadLocalState() {
    const [members, songs, memberSongs, setlists, outbox] = await Promise.all([
      getAll('members'),
      getAll('songs'),
      getAll('memberSongs'),
      getAll('setlists'),
      getAll('outbox')
    ]);
    return {
      members: members.sort((a, b) => (a.created_at || 0) - (b.created_at || 0)),
      songs: songs.filter(s => !s.deleted).sort((a, b) => TITLE_COLLATOR.compare(a.title || '', b.title || '')),
      memberSongs,
      setlists: setlists.filter(s => !s.deleted).sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0)),
      pendingCount: outbox.length
    };
  }

  async function applyServerSnapshot(snapshot, isFullReplace = false) {
    const db = await openDb();
    const tx = db.transaction(['members', 'songs', 'memberSongs', 'setlists', 'meta'], 'readwrite');

    if (Array.isArray(snapshot.members)) {
      const mStore = tx.objectStore('members');
      if (isFullReplace) mStore.clear();
      for (const m of snapshot.members) mStore.put(m);
    }

    if (Array.isArray(snapshot.songs)) {
      const sStore = tx.objectStore('songs');
      if (isFullReplace) sStore.clear();
      for (const s of snapshot.songs) {
        if (s.deleted) sStore.delete(s.id);
        else sStore.put(s);
      }
    }

    if (Array.isArray(snapshot.memberSongs)) {
      const msStore = tx.objectStore('memberSongs');
      if (isFullReplace) msStore.clear();
      for (const ms of snapshot.memberSongs) {
        msStore.put({ ...ms, key: `${ms.member_id}::${ms.song_id}` });
      }
    }

    if (Array.isArray(snapshot.setlists)) {
      const slStore = tx.objectStore('setlists');
      if (isFullReplace) slStore.clear();
      for (const sl of snapshot.setlists) {
        if (sl.deleted) slStore.delete(sl.id);
        else slStore.put(sl);
      }
    }

    if (snapshot.serverTime) {
      tx.objectStore('meta').put({ key: 'lastSyncTime', value: snapshot.serverTime });
    }

    await txDone(tx);
  }

  async function putLocalSong(song) {
    const db = await openDb();
    const tx = db.transaction('songs', 'readwrite');
    if (song.deleted) tx.objectStore('songs').delete(song.id);
    else tx.objectStore('songs').put(song);
    await txDone(tx);
  }

  async function putLocalMemberSong(ms) {
    const db = await openDb();
    const tx = db.transaction('memberSongs', 'readwrite');
    tx.objectStore('memberSongs').put({ ...ms, key: `${ms.member_id}::${ms.song_id}` });
    await txDone(tx);
  }

  async function putLocalSetlist(sl) {
    const db = await openDb();
    const tx = db.transaction('setlists', 'readwrite');
    if (sl.deleted) tx.objectStore('setlists').delete(sl.id);
    else tx.objectStore('setlists').put(sl);
    await txDone(tx);
  }

  async function putLocalMember(member) {
    const db = await openDb();
    const tx = db.transaction('members', 'readwrite');
    tx.objectStore('members').put(member);
    await txDone(tx);
  }

  async function queueOutbox(operation) {
    const db = await openDb();
    const tx = db.transaction('outbox', 'readwrite');
    tx.objectStore('outbox').add({ ...operation, queuedAt: Date.now() });
    await txDone(tx);
  }

  async function clearOutboxSeqs(seqs) {
    if (!seqs.length) return;
    const db = await openDb();
    const tx = db.transaction('outbox', 'readwrite');
    const store = tx.objectStore('outbox');
    for (const seq of seqs) store.delete(seq);
    await txDone(tx);
  }

  async function clearAllLocalData() {
    const db = await openDb();
    const tx = db.transaction(['members', 'songs', 'memberSongs', 'setlists', 'outbox', 'meta'], 'readwrite');
    tx.objectStore('members').clear();
    tx.objectStore('songs').clear();
    tx.objectStore('memberSongs').clear();
    tx.objectStore('setlists').clear();
    tx.objectStore('outbox').clear();
    tx.objectStore('meta').clear();
    await txDone(tx);
  }

  async function runSyncWithServer(activeMemberId = '', forceFull = false) {
    const outbox = await getAll('outbox');
    const lastSyncTime = forceFull ? 0 : (await getMeta('lastSyncTime', 0));

    if (outbox.length > 0) {
      const deltaSince = lastSyncTime > 0 ? Math.max(0, lastSyncTime - 2000) : 0;
      const res = await fetch('/api/sync', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: activeMemberId,
          since: deltaSince,
          operations: outbox
        })
      });
      if (!res.ok) {
        const err = new Error(`Sync failed (${res.status})`);
        err.status = res.status;
        throw err;
      }
      const snapshot = await res.json();
      // Clear both applied seqs and permanently rejected seqs so one bad item never jams the offline outbox forever
      const clearSeqs = outbox.map(o => o.seq);
      await clearOutboxSeqs(clearSeqs);
      await applyServerSnapshot(snapshot, !snapshot.isDelta);
      const local = await loadLocalState();
      return {
        ...local,
        serverAppVersion: snapshot.appVersion || '',
        authMember: snapshot.authMember || null,
        rejectedOps: snapshot.rejectedOps || [],
        deltaChangedCount: outbox.length + (snapshot.songs?.length || 0) + (snapshot.setlists?.length || 0) + (snapshot.memberSongs?.length || 0)
      };
    }

    const url = lastSyncTime > 0 && !forceFull
      ? `/api/bootstrap?since=${encodeURIComponent(lastSyncTime - 2000)}`
      : '/api/bootstrap';
    const res = await fetch(url, { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) {
      const err = new Error(`Bootstrap failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    const snapshot = await res.json();
    const deltaChangedCount =
      (snapshot.songs?.length || 0) +
      (snapshot.setlists?.length || 0) +
      (snapshot.memberSongs?.length || 0);

    // Fast path: 0 changes on delta poll -> skip reading/deserializing 295+ full songs from IndexedDB!
    if (snapshot.isDelta && deltaChangedCount === 0) {
      if (snapshot.serverTime) {
        await setMeta('lastSyncTime', snapshot.serverTime);
      }
      return {
        isDelta: true,
        deltaChangedCount: 0,
        pendingCount: 0,
        serverAppVersion: snapshot.appVersion || '',
        authMember: snapshot.authMember || null,
        members: snapshot.members || null
      };
    }

    await applyServerSnapshot(snapshot, !snapshot.isDelta);
    const local = await loadLocalState();
    return {
      ...local,
      serverAppVersion: snapshot.appVersion || '',
      authMember: snapshot.authMember || null,
      isDelta: Boolean(snapshot.isDelta),
      deltaChangedCount
    };
  }

  // Serialize concurrent online + visibilitychange sync calls behind a single in-flight mutex
  function syncWithServer(activeMemberId = '', forceFull = false) {
    if (inFlightSyncPromise && !forceFull) return inFlightSyncPromise;
    const run = (inFlightSyncPromise || Promise.resolve())
      .catch(() => {})
      .then(() => runSyncWithServer(activeMemberId, forceFull));
    inFlightSyncPromise = run;
    run.finally(() => {
      if (inFlightSyncPromise === run) inFlightSyncPromise = null;
    }).catch(() => {});
    return run;
  }

  global.OfflineDB = {
    openDb,
    getMeta,
    setMeta,
    loadLocalState,
    applyServerSnapshot,
    putLocalSong,
    putLocalMemberSong,
    putLocalSetlist,
    putLocalMember,
    queueOutbox,
    clearAllLocalData,
    syncWithServer
  };
})(typeof window !== 'undefined' ? window : globalThis);

// Songbook — Main Application Controller
(function () {
  'use strict';

  const CLIENT_APP_VERSION = '1.25.0';
  const REHEARSAL_POLL_MS = 60000;
  const DEFAULT_SCROLL_SPEED = 1.0;
  const MIN_SCROLL_SPEED = 0.2;
  const MAX_SCROLL_SPEED = 4.0;
  const BASE_SCROLL_PX_PER_SEC = 16; // 1.0x = 16 px/s (relaxed stage pace, ~47% slower than legacy 30 px/s)
  const TITLE_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const compareText = (a, b) => TITLE_COLLATOR.compare(a || '', b || '');
  const BRAND = window.SONGBOOK_BRAND || {
    appSlug: 'open-songbook',
    defaultBandName: 'Open Songbook',
    storagePrefix: 'songbook_',
    idbName: 'OpenSongbookDB'
  };
  const sKey = (suffix) => `${BRAND.storagePrefix || 'songbook_'}${suffix}`;

  function formatSongbookTitle(bandName) {
    const clean = String(bandName || BRAND.defaultBandName || 'Open Songbook').trim();
    if (/songbook$/i.test(clean)) return clean;
    return `${clean} Songbook`;
  }

  function loadCachedEmergencyVerifier() {
    try {
      const parsed = JSON.parse(localStorage.getItem(sKey('emergency_verifier')) || 'null');
      if (parsed && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
        return {
          salt: parsed.salt,
          hash: parsed.hash,
          rounds: Math.max(1, Math.min(250000, Number(parsed.rounds) || 1))
        };
      }
    } catch {}
    return null;
  }

  function safeHexColor(val, fallback = '#f59e0b') {
    const s = String(val || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
  }

  // Pure-JS FIPS 180-4 SHA-256 (works offline in every browser/WebView without storing any plaintext secret)
  function sha256Hex(str) {
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    const utf8 = unescape(encodeURIComponent(String(str)));
    const bytes = [];
    for (let i = 0; i < utf8.length; i++) bytes.push(utf8.charCodeAt(i));
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    for (let i = 3; i >= 0; i--) bytes.push((hi >>> (i * 8)) & 0xff);
    for (let i = 3; i >= 0; i--) bytes.push((lo >>> (i * 8)) & 0xff);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Int32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));

    for (let off = 0; off < bytes.length; off += 64) {
      for (let i = 0; i < 16; i++) {
        const j = off + i * 4;
        w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
      }
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7]
      .map(v => (v >>> 0).toString(16).padStart(8, '0'))
      .join('');
  }

  const state = {
    members: [],
    songs: [],
    memberSongsMap: new Map(), // `${memberId}::${songId}` -> memberSong
    setlists: [],
    pendingCount: 0,
    needsSetup: false,
    bandName: localStorage.getItem(sKey('band_name')) || BRAND.defaultBandName || 'Open Songbook',
    hasEmergencyPassword: Boolean(loadCachedEmergencyVerifier()),
    emergencyVerifier: loadCachedEmergencyVerifier(),
    authToken: '',
    authMember: (() => {
      try { localStorage.removeItem(sKey('auth_token')); } catch {}
      try { return JSON.parse(localStorage.getItem(sKey('auth_member')) || 'null'); } catch { return null; }
    })(),
    activeMemberId: localStorage.getItem(sKey('active_member')) || '',
    loginSelectedMemberId: null,
    theme: localStorage.getItem(sKey('theme')) || 'dark',
    filterMode: 'mine', // 'mine' | 'all' | 'member:<id>' | 'setlist:<id>'
    letterFilter: '', // '' | '#' | 'A'..'Z'
    searchQuery: '',
    searchIncludeLyrics: false,
    sortBy: 'title',
    currentSongId: null,
    activeSetlistContext: null, // { setlistId, index }
    libraryScrollTop: 0,
    stageToolbarExpanded: false,
    showDiagrams: false,
    twoColumns: false,
    pcSidebarCollapsed: localStorage.getItem(sKey('pc_sidebar_collapsed')) === '1',
    setlistBuilderScope: 'all', // 'mine' | 'all'
    ownersBySongId: new Map(),
    collectionCountByMemberId: new Map(),
    songsByMemberId: new Map(),
    songById: new Map(),
    memberById: new Map(),
    libraryDirty: true,
    libraryRenderRaf: null,
    libraryRenderToken: 0,
    libraryPagedSongs: [],
    libraryRenderedCount: 0,
    listSwitchTimer: null,
    sidebarJustClosedUntil: 0,
    gigMode: false,
    gigDimTimer: null,
    diagramVoicings: {}, // chordName -> index
    popoverChord: null,
    popoverVoicingIdx: 0,
    autoScrollActive: false,
    autoScrollTapPaused: false,
    autoScrollRaf: null,
    autoScrollAccum: 0,
    autoScrollLastTs: 0,
    speedPopoverOpen: false,
    speedPopoverAnchorId: '',
    stageRecorder: null,
    stageRecStream: null,
    stageRecChunks: [],
    stageRecTimer: null,
    stageRecStartedAt: 0,
    stageRecSongTitle: '',
    stageRecMime: '',
    stageRecStarting: false,
    stageRecDiscard: false,
    wakeLockSentinel: null,
    deferredInstallPrompt: null,
    editingSetlistSongIds: [],
    ugRawResults: [],
    ugMatchedArtist: null,
    ugSearchSource: 'both', // 'both' | 'ug' | 'chordie'
    ugLoadedSource: 'both',
    ugGroupBestPerSong: true,
    ugSortAlpha: false,
    ugSubFilter: '',
    ugPeekOpen: false,
    ugPeekUrl: '',
    ugPeekTranspose: 0,
    ugPeekVersions: [],
    ugPeekData: null,
    ugPeekScrollSaved: 0,
    ugPeekReqSeq: 0
  };

  // Bounded client-side preview cache (cleared automatically whenever Import modal closes -> 0 long-term RAM)
  const peekClientCache = new Map();

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const escapeHtml = window.ChordEngine.escapeHtml;

  function initials(name) {
    const parts = String(name || '?').replace(/[“”"']/g, '').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function firstName(name) {
    return String(name || 'Member').split(/\s+/)[0];
  }

  let toastTimer = null;
  function showToast(msg, actionOpts = null) {
    const el = $('toast');
    if (actionOpts && actionOpts.label && typeof actionOpts.onClick === 'function') {
      el.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="toast-action-btn">${escapeHtml(actionOpts.label)}</button>`;
      el.querySelector('.toast-action-btn')?.addEventListener('click', () => {
        clearTimeout(toastTimer);
        el.classList.add('hidden');
        actionOpts.onClick();
      }, { once: true });
    } else {
      el.textContent = msg;
    }
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    const duration = (actionOpts && actionOpts.duration) || 2800;
    toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
  }

  function isAdmin() {
    return Boolean(state.authMember && state.authMember.is_admin);
  }

  function verifyEmergencyPassword(plainPassword, verifier) {
    if (!verifier || !verifier.salt || !verifier.hash) return false;
    const rounds = Math.max(1, Math.min(250000, Number(verifier.rounds) || 1));
    let h = sha256Hex(`${verifier.salt}:${String(plainPassword)}`);
    for (let i = 1; i < rounds; i++) {
      h = sha256Hex(h);
    }
    return h === verifier.hash;
  }

  async function authFetch(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    const res = await fetch(url, {
      ...opts,
      credentials: 'same-origin',
      headers
    });
    if (res.status === 401 && !url.startsWith('/api/auth/') && !state.authMember?.is_offline_emergency) {
      clearLocalAuth();
      openLoginModal();
    }
    return res;
  }

  function setLocalAuth(_token, member) {
    state.authToken = '';
    try { localStorage.removeItem(sKey('auth_token')); } catch {}
    state.authMember = member;
    state.activeMemberId = member.id;
    localStorage.setItem(sKey('auth_member'), JSON.stringify(member));
    localStorage.setItem(sKey('active_member'), member.id);
    syncStageRecorderButtons();
  }

  function clearLocalAuth() {
    if (state.stageRecorder && state.stageRecorder.state !== 'inactive') {
      stopStageRecording(false);
    }
    state.authToken = '';
    state.authMember = null;
    localStorage.removeItem(sKey('auth_token'));
    localStorage.removeItem(sKey('auth_member'));
    syncStageRecorderButtons();
  }

  function applyBandBranding(bandName) {
    const clean = String(bandName || BRAND.defaultBandName || 'Open Songbook').trim() || 'Open Songbook';
    state.bandName = clean;
    localStorage.setItem(sKey('band_name'), clean);
    const fullTitle = formatSongbookTitle(clean);
    document.title = fullTitle;

    const shortBrand = clean
      .replace(/^the\s+/i, '')
      .replace(/\s+songbook$/i, '')
      .trim()
      .toUpperCase() || 'OPEN';
    if ($('brand-title-text')) $('brand-title-text').textContent = shortBrand;
    if ($('brand-sub-text')) $('brand-sub-text').textContent = 'SONGBOOK';
    if ($('login-modal-heading')) $('login-modal-heading').textContent = `Sign In to ${fullTitle}`;
    if ($('help-modal-heading')) $('help-modal-heading').textContent = `${fullTitle} — Band Quick Guide`;
  }

  function syncEmergencyVerifier(verifier, hasEmergencyPassword) {
    if (verifier && verifier.salt && verifier.hash) {
      state.emergencyVerifier = verifier;
      state.hasEmergencyPassword = true;
      localStorage.setItem(sKey('emergency_verifier'), JSON.stringify(verifier));
    } else if (hasEmergencyPassword === false) {
      state.emergencyVerifier = null;
      state.hasEmergencyPassword = false;
      localStorage.removeItem(sKey('emergency_verifier'));
    } else if (typeof hasEmergencyPassword === 'boolean') {
      state.hasEmergencyPassword = hasEmergencyPassword;
    }
  }

  // Single-sentinel Android / Browser Back button handler (closes open modal -> Full Screen -> Song View before leaving PWA!)
  let backSentinelArmed = false;

  function hasActiveDismissibleOverlay() {
    return Boolean(
      state.currentSongId ||
      state.gigMode ||
      document.querySelector('.modal-overlay:not(.hidden):not(#modal-login):not(#modal-setup)')
    );
  }

  function ensureBackSentinel() {
    if (!backSentinelArmed && hasActiveDismissibleOverlay()) {
      try {
        history.pushState({ songbookGuard: 1 }, '');
        backSentinelArmed = true;
      } catch {}
    }
  }

  // Theme management
  function applyTheme(theme) {
    state.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem(sKey('theme'), state.theme);
    $('theme-icon').textContent = state.theme === 'dark' ? '☀' : '☾';
    const sbTheme = $('btn-sidebar-theme');
    if (sbTheme) sbTheme.textContent = state.theme === 'dark' ? '☀ Light Mode' : '☾ Dark Mode';
    const metaTheme = $('meta-theme-color');
    if (metaTheme) metaTheme.setAttribute('content', state.theme === 'dark' ? '#080d1a' : '#ffffff');
  }

  // Pre-compute O(1) lookup maps & normalized search indexes whenever state changes
  function ensureSongIndex(s) {
    if (s._idxVer === s.updated_at && s._titleLower !== undefined) return;
    const title = (s.title || '').toLowerCase();
    const artist = (s.artist || '').toLowerCase();
    const tagsStr = [...(s.tags || []), s.genre || ''].join(' ').toLowerCase();
    const firstChar = String(s.title || '').replace(/^[^a-zA-Z0-9]+/, '').charAt(0).toUpperCase();
    s._titleLower = title;
    s._artistLower = artist;
    s._metaHaystack = `${title} ${artist} ${tagsStr}`;
    s._titleWords = title.split(/[^a-z0-9']+/).filter(Boolean);
    s._artistWords = artist.split(/[^a-z0-9']+/).filter(Boolean);
    s._firstLetter = /[A-Z]/.test(firstChar) ? firstChar : (/[0-9]/.test(firstChar) ? '#' : '');
    s._idxVer = s.updated_at;
  }

  function rebuildIndexes(opts = null) {
    const skipSort = Boolean(opts && opts.skipSort);
    state.libraryDirty = true;
    state.memberById.clear();
    state.collectionCountByMemberId.clear();
    state.songsByMemberId.clear();
    state.songById.clear();
    state.ownersBySongId.clear();

    // Keep master catalog sorted once by Title using fast Intl.Collator so Title lists need 0 sorting on switch
    if (!skipSort) {
      state.songs.sort((a, b) => compareText(a.title, b.title));
    }

    for (const m of state.members) {
      state.memberById.set(m.id, m);
      state.collectionCountByMemberId.set(m.id, 0);
    }

    const holdersMap = new Map();
    for (const s of state.songs) {
      ensureSongIndex(s);
      state.songById.set(s.id, s);
      holdersMap.set(s.id, []);
    }

    // Single pass across visible members x memberSongsMap for exact O(1) collection lists, counts & owner badges
    for (const m of state.members) {
      const mSongs = [];
      for (const s of state.songs) {
        const ms = state.memberSongsMap.get(`${m.id}::${s.id}`);
        if (ms && ms.in_collection) {
          mSongs.push(s);
          holdersMap.get(s.id).push(m);
        }
      }
      state.collectionCountByMemberId.set(m.id, mSongs.length);
      state.songsByMemberId.set(m.id, mSongs);
    }

    for (const s of state.songs) {
      const holders = holdersMap.get(s.id) || [];
      let ownersEntry;
      let ownerSig;
      if (holders.length > 0) {
        ownersEntry = { owners: holders, fallbackCreator: false };
        ownerSig = '0:' + holders.map(m => `${m.id}:${m.name}:${m.avatar_color || ''}`).join('|');
      } else {
        const creator = s.created_by ? state.memberById.get(s.created_by) : null;
        ownersEntry = creator
          ? { owners: [creator], fallbackCreator: true }
          : { owners: [], fallbackCreator: false };
        ownerSig = creator ? `1:${creator.id}:${creator.name}:${creator.avatar_color || ''}` : '';
      }
      state.ownersBySongId.set(s.id, ownersEntry);
      if (s._ownerSig !== ownerSig) {
        s._ownerSig = ownerSig;
        s._ownerPillsHtml = undefined;
      }
    }
  }

  // Hydrate in-memory state from IndexedDB snapshot
  function hydrateState(data) {
    state.members = data.members || [];
    state.songs = data.songs || [];
    state.setlists = data.setlists || [];
    state.pendingCount = data.pendingCount || 0;

    state.memberSongsMap.clear();
    for (const ms of data.memberSongs || []) {
      state.memberSongsMap.set(`${ms.member_id}::${ms.song_id}`, ms);
    }

    rebuildIndexes();

    if (state.authMember) {
      const wasEmergency = Boolean(state.authMember.is_offline_emergency);
      const refreshedMe = state.members.find(m => m.id === state.authMember.id);
      if (refreshedMe) {
        state.authMember = wasEmergency ? { ...refreshedMe, is_offline_emergency: true } : refreshedMe;
        state.activeMemberId = refreshedMe.id;
        localStorage.setItem(sKey('auth_member'), JSON.stringify(state.authMember));
        localStorage.setItem(sKey('active_member'), refreshedMe.id);
      }
    } else if (state.members.length > 0 && !state.members.some(m => m.id === state.activeMemberId)) {
      state.activeMemberId = state.members[0].id;
    }

    renderActiveMemberChip();
    syncStageRecorderButtons();
    renderSidebar();
    if (state.currentSongId) {
      const stillExists = state.songById.has(state.currentSongId);
      if (stillExists) renderStageSong();
      else closeSongView();
    } else {
      renderLibrary({ preserveScroll: true });
    }
    updateSyncBadge();
  }

  function getActiveMember() {
    if (state.authMember) return state.authMember;
    return state.members.find(m => m.id === state.activeMemberId) || state.members[0] || {
      id: 'guest',
      name: 'Sign In',
      role: 'Band Member',
      avatar_color: '#f59e0b',
      is_admin: false
    };
  }

  function getMemberSong(memberId, songId) {
    return state.memberSongsMap.get(`${memberId}::${songId}`) || {
      member_id: memberId,
      song_id: songId,
      in_collection: false,
      transpose: 0,
      capo_override: null,
      prefer_flats: false,
      scroll_speed: DEFAULT_SCROLL_SPEED,
      font_size: 17,
      two_columns: false,
      personal_notes: ''
    };
  }

  function getMembersWithSong(songId) {
    const cached = state.ownersBySongId.get(songId);
    if (cached) return cached.fallbackCreator ? [] : cached.owners;
    return state.members.filter(m => {
      const ms = state.memberSongsMap.get(`${m.id}::${songId}`);
      return ms && ms.in_collection;
    });
  }

  function getSongCollectionOwners(song) {
    const cached = state.ownersBySongId.get(song.id);
    if (cached) return cached;
    const holders = getMembersWithSong(song.id);
    if (holders.length > 0) {
      return { owners: holders, fallbackCreator: false };
    }
    const creator = song.created_by ? state.members.find(m => m.id === song.created_by) : null;
    return creator ? { owners: [creator], fallbackCreator: true } : { owners: [], fallbackCreator: false };
  }

  // Sync status badge
  function updateSyncBadge(syncing = false) {
    const badge = $('sync-badge');
    const label = $('sync-label');
    badge.classList.remove('offline', 'syncing');

    if (syncing) {
      badge.classList.add('syncing');
      label.textContent = 'Syncing...';
      return;
    }

    if (!navigator.onLine) {
      badge.classList.add('offline');
      label.textContent = state.pendingCount > 0
        ? `Offline (${state.pendingCount})`
        : 'Offline';
    } else if (state.pendingCount > 0) {
      badge.classList.add('offline');
      label.textContent = `Sync (${state.pendingCount})`;
    } else {
      label.textContent = 'Sync';
    }
  }

  function updateVersionBadge(serverVer = '') {
    const el = $('app-version-badge');
    const bannerEl = $('update-ready-banner');
    const hasUpdate = Boolean(serverVer && serverVer !== CLIENT_APP_VERSION);
    if (bannerEl) {
      bannerEl.classList.toggle('hidden', !hasUpdate);
      if (hasUpdate) {
        bannerEl.textContent = `✦ Songbook Update v${serverVer} is Ready — Tap Here to Refresh Now`;
      }
    }
    if (!el) return;
    if (hasUpdate) {
      el.textContent = `v${CLIENT_APP_VERSION} → v${serverVer}`;
      el.classList.add('update-ready');
      el.title = `Update v${serverVer} is available! Tap to update now.`;
    } else {
      el.textContent = `v${CLIENT_APP_VERSION}`;
      el.classList.remove('update-ready');
      el.title = `Running ${formatSongbookTitle(state.bandName)} v${CLIENT_APP_VERSION} (up to date)`;
    }
  }

  async function triggerSync(forceFull = false, skipUnchangedRender = false) {
    updateSyncBadge(true);
    try {
      const fresh = await window.OfflineDB.syncWithServer(state.activeMemberId, forceFull);
      if (fresh && fresh.serverAppVersion) {
        updateVersionBadge(fresh.serverAppVersion);
      }
      if (fresh && fresh.isDelta && fresh.deltaChangedCount === 0) {
        if (state.songs.length > 0) {
          // Zero changes on server -> 0 IndexedDB catalog reads & 0 DOM rebuilds!
          state.pendingCount = fresh.pendingCount || 0;
        } else {
          const local = await window.OfflineDB.loadLocalState();
          hydrateState(local);
        }
      } else {
        hydrateState(fresh);
      }
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      $('sync-badge').title = `Offline Ready • v${CLIENT_APP_VERSION} • ${state.songs.length} songs cached • Last synced ${timeStr}`;
      return fresh;
    } catch (err) {
      if (err && err.status === 401 && navigator.onLine) {
        if (!state.authMember?.is_offline_emergency) {
          clearLocalAuth();
        }
        openLoginModal();
      }
      if (!skipUnchangedRender) {
        const local = await window.OfflineDB.loadLocalState();
        hydrateState(local);
        return { ...local, syncFailed: true, status: err?.status || 0 };
      }
      return null;
    } finally {
      updateSyncBadge(false);
    }
  }

  async function manualFullSync() {
    if (!navigator.onLine) {
      showToast(`Offline Mode — ${state.songs.length} songs ready locally on this device`);
      return;
    }
    const fresh = await triggerSync(true);
    // Also check Service Worker for any newly deployed app shell update (critical for standalone Android PWAs!)
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) await reg.update();
      } catch {}
    }
    if (fresh && fresh.syncFailed) {
      if (fresh.status === 401) {
        showToast('Sign in to sync your offline changes with the band server');
      } else {
        showToast(`Server unreachable — working offline (${state.songs.length} songs cached)`);
      }
      return;
    }
    if (fresh && fresh.serverAppVersion && fresh.serverAppVersion !== CLIENT_APP_VERSION) {
      showToast('New Songbook update downloaded — reloading...');
      setTimeout(() => window.location.reload(), 650);
      return;
    }
    showToast(`✓ Up to date — ${state.songs.length} songs cached offline`);
  }

  function startRehearsalAutoPoll() {
    setInterval(async () => {
      if (!navigator.onLine || document.visibilityState !== 'visible' || !state.authMember) return;
      // Never disturb active stage auto-scrolling, open modals/editors, or typing personal notes
      if (state.autoScrollActive) return;
      if (document.querySelector('.modal-overlay:not(.hidden)')) return;
      if (document.activeElement?.id === 'personal-notes-input') return;

      try {
        await window.OfflineDB.syncWithServer(state.activeMemberId, false).then((fresh) => {
          if (fresh && fresh.serverAppVersion) {
            updateVersionBadge(fresh.serverAppVersion);
          }
          if (fresh && fresh.deltaChangedCount > 0) {
            hydrateState(fresh);
          }
        });
      } catch {}
    }, REHEARSAL_POLL_MS);
  }

  // Render active member pill in header
  function renderActiveMemberChip() {
    if (!state.authMember) {
      $('active-member-avatar').textContent = '?';
      $('active-member-avatar').style.background = '#64748b';
      $('active-member-name').textContent = 'Sign In';
      return;
    }
    const m = getActiveMember();
    const av = $('active-member-avatar');
    av.textContent = initials(m.name);
    av.style.background = safeHexColor(m.avatar_color);
    $('active-member-name').textContent = firstName(m.name) + (m.is_admin ? ' ★' : '');
    $('import-target-member').textContent = `${firstName(m.name)}'s`;
    $('notes-member-name').textContent = firstName(m.name);
  }

  // Render Sidebar navigation counts, band member collections, and setlists (O(1) pre-indexed counts)
  function renderSidebar() {
    const myCount = state.collectionCountByMemberId.get(state.activeMemberId) || 0;
    $('count-mine').textContent = myCount;
    $('count-all').textContent = state.songs.length;

    $('nav-mine').classList.toggle('active', state.filterMode === 'mine');
    $('nav-all').classList.toggle('active', state.filterMode === 'all');

    // Member filters
    const memberListEl = $('member-filter-list');
    memberListEl.innerHTML = state.members.map(m => {
      const count = state.collectionCountByMemberId.get(m.id) || 0;
      const mode = `member:${m.id}`;
      const isActive = state.filterMode === mode;
      const youTag = m.id === state.activeMemberId ? ' (You)' : '';
      const ghostBadge = (isAdmin() && m.is_ghost)
        ? ' <span class="ghost-pill" style="padding:1px 5px;font-size:8.5px;margin-left:3px">GHOST</span>'
        : '';
      return `
        <button class="nav-item ${isActive ? 'active' : ''}" data-filter="${escapeHtml(mode)}">
          <span class="nav-label">
            <span class="avatar-sm" style="width:20px;height:20px;font-size:9.5px;background:${safeHexColor(m.avatar_color)}">${escapeHtml(initials(m.name))}</span>
            <span>${escapeHtml(firstName(m.name))}${youTag}${ghostBadge}</span>
          </span>
          <span class="nav-count">${count}</span>
        </button>
      `;
    }).join('');

    // Setlists (show shared setlists + active member's personal setlists)
    const visibleSetlists = state.setlists.filter(sl => sl.is_shared || sl.owner_id === state.activeMemberId);
    const setlistNavEl = $('setlist-nav-list');
    if (visibleSetlists.length === 0) {
      setlistNavEl.innerHTML = `<div style="padding:4px 10px;font-size:12px;color:var(--text-dim)">No setlists yet</div>`;
    } else {
      setlistNavEl.innerHTML = visibleSetlists.map(sl => {
        const mode = `setlist:${sl.id}`;
        const isActive = state.filterMode === mode;
        const validCount = (sl.song_ids || []).filter(id => state.songById.has(id)).length;
        const icon = sl.is_shared ? '☷' : '🔒';
        return `
          <button class="nav-item ${isActive ? 'active' : ''}" data-filter="${escapeHtml(mode)}">
            <span class="nav-label">${icon} ${escapeHtml(sl.name)}</span>
            <span class="nav-count">${validCount}</span>
          </button>
        `;
      }).join('');
    }

    // Sidebar Manage button label & Admin-only Clear Samples button
    $('btn-manage-members').textContent = isAdmin() ? '⚙ Manage' : 'Account';
    const hasSamples = state.songs.some(s => s.is_sample);
    $('btn-clear-samples').classList.toggle('hidden', !(hasSamples && isAdmin()));
  }

  // O(1) active highlight toggle when switching lists (avoids rebuilding sidebar DOM & unblocking drawer animation)
  function syncSidebarActiveFilter() {
    const active = state.filterMode;
    document.querySelectorAll('#sidebar [data-filter]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-filter') === active);
    });
  }

  const AZ_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  let azButtonsMap = null;

  function ensureAzBarDom(bar) {
    if (azButtonsMap && bar.childElementCount > 0) return azButtonsMap;
    azButtonsMap = new Map();
    const frag = document.createDocumentFragment();
    for (const ch of ['', '#', ...AZ_LETTERS]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'az-pill';
      btn.setAttribute('data-az-letter', ch);
      btn.textContent = ch === '' ? 'All' : ch;
      frag.appendChild(btn);
      azButtonsMap.set(ch, btn);
    }
    bar.replaceChildren(frag);
    return azButtonsMap;
  }

  function renderAzJumpBar(candidateSongs, isSetlist) {
    const bar = $('az-jump-bar');
    if (!bar) return;
    if (isSetlist && candidateSongs.length <= 18 && !state.letterFilter) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');

    const present = new Set();
    for (const s of candidateSongs) {
      ensureSongIndex(s);
      if (s._firstLetter) present.add(s._firstLetter);
    }

    // If active letterFilter has 0 songs after switching views, auto-clear it
    if (state.letterFilter && !present.has(state.letterFilter) && candidateSongs.length > 0) {
      state.letterFilter = '';
    }

    const btns = ensureAzBarDom(bar);
    const allBtn = btns.get('');
    if (allBtn) allBtn.classList.toggle('active', state.letterFilter === '');

    const hashBtn = btns.get('#');
    if (hashBtn) {
      const hasHash = present.has('#');
      const activeHash = state.letterFilter === '#';
      hashBtn.classList.toggle('hidden', !hasHash && !activeHash);
      hashBtn.classList.toggle('active', activeHash);
      hashBtn.disabled = !hasHash && !activeHash;
    }

    for (let i = 0; i < AZ_LETTERS.length; i++) {
      const ch = AZ_LETTERS[i];
      const btn = btns.get(ch);
      if (!btn) continue;
      const has = present.has(ch);
      const active = state.letterFilter === ch;
      btn.classList.toggle('active', active);
      btn.disabled = !has && !active;
    }
  }

  function getEffectivePlayedKey(song) {
    if (!song || !song.original_key) return '';
    const myMs = state.memberSongsMap.get(`${state.activeMemberId}::${song.id}`);
    const tr = myMs ? Number(myMs.transpose || 0) : 0;
    const pf = Boolean(myMs && myMs.prefer_flats);
    const stamp = `${song.original_key}|${tr}|${pf ? 1 : 0}`;
    if (song._effKeyStamp === stamp) return song._effKeyVal;
    const prefFlats = window.ChordEngine.shouldPreferFlats(song.original_key, tr, pf);
    const val = window.ChordEngine.transposeChord(song.original_key, tr, prefFlats) || '';
    song._effKeyStamp = stamp;
    song._effKeyVal = val;
    return val;
  }

  // Update library title, subtitle & setlist bar immediately (<0.1ms) for instant visual confirmation on tap
  function applyLibraryFilterHeader() {
    const activeMember = getActiveMember();
    const setlistBar = $('setlist-actions-bar');
    setlistBar.classList.add('hidden');

    if (state.filterMode === 'mine') {
      $('library-heading').textContent = `${firstName(activeMember.name)}’s Collection`;
      $('library-subtitle').textContent = 'Your personal stage songbook — tap ☆ on any band song to add it here';
    } else if (state.filterMode === 'all') {
      const bandMemberCount = state.members.filter(m => !m.is_ghost).length;
      $('library-heading').textContent = 'Full Band Catalog';
      $('library-subtitle').textContent = `Every song shared across all ${bandMemberCount} band members`;
    } else if (state.filterMode.startsWith('member:')) {
      const memberId = state.filterMode.slice(7);
      const target = state.memberById.get(memberId) || state.members.find(m => m.id === memberId);
      $('library-heading').textContent = target ? `${target.name}’s Collection` : 'Member Collection';
      $('library-subtitle').textContent = target ? (target.is_ghost && isAdmin() ? `${target.role} • Ghost User (Hidden from Band)` : target.role) : '';
    } else if (state.filterMode.startsWith('setlist:')) {
      const setlistId = state.filterMode.slice(8);
      const sl = state.setlists.find(x => x.id === setlistId);
      if (sl) {
        $('library-heading').textContent = sl.name;
        const badge = sl.is_shared ? 'Shared Band Setlist' : 'Personal Setlist';
        $('library-subtitle').textContent = [badge, sl.gig_date, sl.notes].filter(Boolean).join(' • ');
        setlistBar.classList.remove('hidden');
        const ghostReadOnly = Boolean(state.authMember?.is_ghost && sl.owner_id !== state.activeMemberId);
        $('btn-edit-setlist').classList.toggle('hidden', ghostReadOnly);
      }
    }
  }

  // Filter & Sort songs for Library View
  function getFilteredSongs() {
    let list = [];
    let isPreSortedByTitle = false;
    applyLibraryFilterHeader();

    if (state.filterMode === 'mine') {
      const mySongs = state.songsByMemberId.get(state.activeMemberId) || [];
      list = state.sortBy === 'title' ? mySongs : [...mySongs];
      isPreSortedByTitle = true;
    } else if (state.filterMode === 'all') {
      list = state.sortBy === 'title' ? state.songs : [...state.songs];
      isPreSortedByTitle = true;
    } else if (state.filterMode.startsWith('member:')) {
      const memberId = state.filterMode.slice(7);
      const memberSongs = state.songsByMemberId.get(memberId) || [];
      list = state.sortBy === 'title' ? memberSongs : [...memberSongs];
      isPreSortedByTitle = true;
    } else if (state.filterMode.startsWith('setlist:')) {
      const setlistId = state.filterMode.slice(8);
      const sl = state.setlists.find(x => x.id === setlistId);
      if (sl) {
        list = (sl.song_ids || [])
          .map(id => state.songById.get(id))
          .filter(Boolean);
      }
    }

    // Search query filter (crisp Title & Artist search by default; never matches guitar fret diagrams like x0545x or [ch] tags!)
    const rawQ = state.searchQuery.trim().toLowerCase();
    if (rawQ) {
      // Explicit "key g" / "key bb" / "capo 3" syntax support
      const keyQueryMatch = rawQ.match(/^key(?:\s+of)?\s*[:=]?\s*([a-g](?:#|b)?m?)$/i);
      const capoQueryMatch = rawQ.match(/^capo\s*[:=]?\s*(\d{1,2})$/i);
      const qWords = rawQ.split(/\s+/).filter(Boolean);

      const getCleanLyrics = (song) => {
        if (song._cleanLyricsCache !== undefined && song._cleanLyricsVer === song.updated_at) {
          return song._cleanLyricsCache;
        }
        const stripped = String(song.content || '')
          .replace(/\[tab\][\s\S]*?\[\/tab\]/gi, ' ')
          .replace(/\[ch\].*?\[\/ch\]/gi, ' ')
          .replace(/\[[^[\]\n]{1,40}\]/g, ' ')
          // Strip 6-string guitar chord fingering grids like x0545x, x46454, 320003, 022100
          .replace(/\b[x0-9]{5,7}\b/gi, ' ')
          .split(/\r?\n/)
          .filter(line => {
            const t = line.trim();
            if (!t) return false;
            if (/^[eBGDAE]\|[-0-9h/\\p~x|]+/.test(t)) return false;
            // Skip plain chord-only lines
            const toks = t.split(/\s+/).filter(Boolean);
            const allChords = toks.length > 0 && toks.every(tok =>
              /^(\||\/|-|x\d+|\d+x)$/i.test(tok) || window.ChordEngine.isChordToken(tok.replace(/^[([{]+|[)\]}.,;]+$/g, ''))
            );
            return !allChords;
          })
          .join(' ')
          .toLowerCase();
        song._cleanLyricsCache = stripped;
        song._cleanLyricsVer = song.updated_at;
        return stripped;
      };

      const scoreSong = (s) => {
        if (keyQueryMatch || capoQueryMatch) {
          const myMs = getMemberSong(state.activeMemberId, s.id);
          if (capoQueryMatch) {
            const effCapo = myMs.capo_override !== null && myMs.capo_override !== undefined
              ? Number(myMs.capo_override)
              : Number(s.capo || 0);
            return effCapo === Number(capoQueryMatch[1]) ? 100 : 0;
          }
          const effKey = (getEffectivePlayedKey(s) || '').toLowerCase();
          return effKey === keyQueryMatch[1].toLowerCase() ? 100 : 0;
        }

        ensureSongIndex(s);
        const title = s._titleLower;
        const artist = s._artistLower;
        const metaHaystack = s._metaHaystack;

        const allWordsInMeta = qWords.every(w => metaHaystack.includes(w));
        if (allWordsInMeta) {
          if (title === rawQ) return 100;
          if (title.startsWith(rawQ)) return 90;
          const titleWords = s._titleWords;
          if (titleWords.some(tw => tw === rawQ)) return 84;
          if (titleWords.some(tw => tw.startsWith(rawQ))) return 78;
          if (title.includes(rawQ)) return 68;
          if (artist.startsWith(rawQ) || s._artistWords.some(aw => aw.startsWith(rawQ))) return 55;
          if (artist.includes(rawQ)) return 45;
          return 35;
        }

        if (state.searchIncludeLyrics) {
          const lyrics = getCleanLyrics(s);
          if (qWords.every(w => lyrics.includes(w))) {
            return 15;
          }
        }

        return 0;
      };

      const scored = [];
      for (const s of list) {
        const sc = scoreSong(s);
        if (sc > 0) scored.push({ song: s, score: sc });
      }

      if (!state.filterMode.startsWith('setlist:')) {
        scored.sort((a, b) => {
          if (state.sortBy === 'title' && b.score !== a.score) {
            return b.score - a.score;
          }
          if (state.sortBy === 'artist') {
            return compareText(a.song.artist || 'zzz', b.song.artist || 'zzz') || compareText(a.song.title, b.song.title);
          }
          if (state.sortBy === 'recent') {
            return (b.song.updated_at || 0) - (a.song.updated_at || 0);
          }
          if (state.sortBy === 'key') {
            return compareText(getEffectivePlayedKey(a.song) || 'ZZZ', getEffectivePlayedKey(b.song) || 'ZZZ') ||
              compareText(a.song.title, b.song.title);
          }
          return compareText(a.song.title, b.song.title);
        });
      }
      const matchedList = scored.map(x => x.song);
      renderAzJumpBar(matchedList, state.filterMode.startsWith('setlist:'));
      return state.letterFilter
        ? matchedList.filter(s => s._firstLetter === state.letterFilter)
        : matchedList;
    }

    // Sort (preserve setlist order when viewing a setlist; skip sort altogether when already pre-sorted by Title)
    const isSetlist = state.filterMode.startsWith('setlist:');
    if (!isSetlist && !(isPreSortedByTitle && state.sortBy === 'title')) {
      list.sort((a, b) => {
        if (state.sortBy === 'artist') {
          return compareText(a.artist || 'zzz', b.artist || 'zzz') || compareText(a.title, b.title);
        }
        if (state.sortBy === 'recent') {
          return (b.updated_at || 0) - (a.updated_at || 0);
        }
        if (state.sortBy === 'key') {
          return compareText(getEffectivePlayedKey(a) || 'ZZZ', getEffectivePlayedKey(b) || 'ZZZ') ||
            compareText(a.title, b.title);
        }
        return compareText(a.title, b.title);
      });
    }

    renderAzJumpBar(list, isSetlist);
    return state.letterFilter
      ? list.filter(s => s._firstLetter === state.letterFilter)
      : list;
  }

  const cardScratchEl = document.createElement('div');

  function getCachedOwnerPillsHtml(song) {
    if (song._ownerPillsHtml !== undefined) return song._ownerPillsHtml;
    const { owners, fallbackCreator } = getSongCollectionOwners(song);
    if (!owners.length) {
      song._ownerPillsHtml = '';
      return '';
    }
    const maxShown = 3;
    const shownOwners = owners.slice(0, maxShown);
    const extraCount = Math.max(0, owners.length - maxShown);
    const escapedTooltip = escapeHtml(
      fallbackCreator
        ? `Added by ${owners[0].name}`
        : `In collection: ${owners.map(m => m.name).join(', ')}`
    );
    song._ownerPillsHtml = shownOwners.map(m =>
      `<span class="owner-name-pill" title="${escapedTooltip}"><span class="owner-dot" style="background:${safeHexColor(m.avatar_color)}"></span>${escapeHtml(firstName(m.name))}</span>`
    ).join('') + (extraCount > 0 ? `<span class="owner-name-pill" title="${escapedTooltip}">+${extraCount}</span>` : '');
    return song._ownerPillsHtml;
  }

  function buildSongCardHtml(song, opts = null) {
    const isSetlist = Boolean(opts && opts.isSetlist);
    const idx = opts ? opts.idx : 0;
    const setlistId = (opts && opts.setlistId) || '';
    const canReorderSetlist = Boolean(opts && opts.canReorderSetlist);
    const canEditSetlist = Boolean(opts && opts.canEditSetlist);

    const myMs = state.memberSongsMap.get(`${state.activeMemberId}::${song.id}`);
    const inMine = Boolean(myMs && myMs.in_collection);
    const effectiveCapo = (myMs && myMs.capo_override !== null && myMs.capo_override !== undefined)
      ? myMs.capo_override
      : (song.capo || 0);
    const playedKey = getEffectivePlayedKey(song);
    const ownerPillsHtml = getCachedOwnerPillsHtml(song);

    const starLabel = inMine ? 'In your personal collection (tap to remove from My Collection)' : 'Add to your personal collection';
    const starBtnHtml = `<button type="button" class="card-star-btn ${inMine ? 'starred' : ''}" data-star-song="${escapeHtml(song.id)}" aria-pressed="${inMine}" aria-label="${starLabel}" title="${starLabel}">${inMine ? '★' : '☆'}</button>`;
    const badgesHtml =
      (playedKey ? `<span class="mini-badge key">Key ${escapeHtml(playedKey)}</span>` : '') +
      (effectiveCapo > 0 ? `<span class="mini-badge">Capo ${effectiveCapo}</span>` : '') +
      (song.tags || []).slice(0, 2).map(t => `<span class="mini-badge">${escapeHtml(t)}</span>`).join('') +
      (song.is_sample ? `<span class="mini-badge">Sample</span>` : '');

    if (!isSetlist) {
      // Lean 2-row card DOM (no extra setlist-card-body / card-top-actions flex wrappers -> 35% fewer layout boxes)
      return `
        <div class="song-card" data-open-song="${escapeHtml(song.id)}">
          <div class="song-card-top">
            <div>
              <h3 class="song-card-title">${escapeHtml(song.title)}</h3>
              <div class="song-card-artist">${escapeHtml(song.artist || 'Traditional / Band Arrangement')}</div>
            </div>
            ${starBtnHtml}
          </div>
          <div class="song-card-bottom">
            <div class="card-badges">${badgesHtml}</div>
            <div class="owner-pills-wrap">${ownerPillsHtml}</div>
          </div>
        </div>
      `;
    }

    const orderPrefix = `<span style="color:var(--accent-bright);margin-right:6px">${idx + 1}.</span>`;
    const dragHandleHtml = canReorderSetlist
      ? `<span class="drag-handle" title="Drag up or down to reorder setlist" aria-label="Drag to reorder">⠿</span>`
      : '';
    const removeSetBtnHtml = canEditSetlist
      ? `<button type="button" class="card-remove-set-btn" data-remove-from-setlist="${escapeHtml(song.id)}" aria-label="Remove from this setlist" title="Remove from this setlist">✕</button>`
      : '';

    return `
      <div class="song-card" data-open-song="${escapeHtml(song.id)}" data-setlist-idx="${idx}" data-setlist-id="${escapeHtml(setlistId)}">
        ${dragHandleHtml}
        <div class="setlist-card-body">
          <div class="song-card-top">
            <div>
              <h3 class="song-card-title">${orderPrefix}${escapeHtml(song.title)}</h3>
              <div class="song-card-artist">${escapeHtml(song.artist || 'Traditional / Band Arrangement')}</div>
            </div>
            <div class="card-top-actions">
              ${starBtnHtml}
              ${removeSetBtnHtml}
            </div>
          </div>
          <div class="song-card-bottom">
            <div class="card-badges">${badgesHtml}</div>
            <div class="owner-pills-wrap">${ownerPillsHtml}</div>
          </div>
        </div>
      </div>
    `;
  }

  function getOrCreateLibraryCardEl(song) {
    const myMs = state.memberSongsMap.get(`${state.activeMemberId}::${song.id}`);
    const inMine = Boolean(myMs && myMs.in_collection);
    const effectiveCapo = (myMs && myMs.capo_override !== null && myMs.capo_override !== undefined)
      ? myMs.capo_override
      : (song.capo || 0);
    const tr = myMs ? (myMs.transpose || 0) : 0;
    const pf = Boolean(myMs && myMs.prefer_flats);
    const stamp = `${state.activeMemberId}|${song.updated_at}|${inMine ? 1 : 0}|${effectiveCapo}|${tr}|${pf ? 1 : 0}|${song._ownerSig || ''}`;

    if (song._libCardEl && song._libCardStamp === stamp) {
      return song._libCardEl;
    }
    cardScratchEl.innerHTML = buildSongCardHtml(song, null);
    const el = cardScratchEl.firstElementChild;
    song._libCardEl = el;
    song._libCardStamp = stamp;
    return el;
  }

  const LIBRARY_INITIAL_CARDS = 36;
  const LIBRARY_SCROLL_BATCH = 48;

  function cancelPendingLibraryChunks() {
    if (state.libraryRenderRaf) {
      cancelAnimationFrame(state.libraryRenderRaf);
      state.libraryRenderRaf = null;
    }
    if (state.listSwitchTimer) {
      clearTimeout(state.listSwitchTimer);
      state.listSwitchTimer = null;
    }
    state.libraryRenderToken++;
  }

  function appendNextLibraryPage(batchSize = LIBRARY_SCROLL_BATCH) {
    const songs = state.libraryPagedSongs;
    const start = state.libraryRenderedCount;
    if (!songs || start >= songs.length) return false;
    const end = Math.min(songs.length, start + batchSize);
    const frag = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
      frag.appendChild(getOrCreateLibraryCardEl(songs[i]));
    }
    $('song-grid').appendChild(frag);
    state.libraryRenderedCount = end;
    return end < songs.length;
  }

  // Demand-Paged Cached-DOM Library Renderer:
  // Keeps only ~36 lightweight cards in #song-grid until the user scrolls down (cutting DOM size by >90%
  // so leaving a 300-song list is instantaneous instead of tearing down 10,000 DOM nodes!).
  function renderLibrary(opts = null) {
    cancelPendingLibraryChunks();
    const renderToken = state.libraryRenderToken;
    const preserveScroll = Boolean(opts && opts.preserveScroll);

    const songs = getFilteredSongs();
    const grid = $('song-grid');
    grid.classList.remove('switching');
    const isSetlist = state.filterMode.startsWith('setlist:');
    const setlistId = isSetlist ? state.filterMode.slice(8) : null;
    const activeSl = setlistId ? state.setlists.find(x => x.id === setlistId) : null;
    const canEditSetlist = Boolean(
      isSetlist &&
      activeSl &&
      !(state.authMember?.is_ghost && activeSl.owner_id !== state.activeMemberId)
    );
    const canReorderSetlist = Boolean(canEditSetlist && !state.searchQuery.trim() && !state.letterFilter);
    grid.classList.toggle('setlist-stack', isSetlist);

    if (songs.length === 0) {
      state.libraryPagedSongs = [];
      state.libraryRenderedCount = 0;
      grid.innerHTML = `
        <div class="empty-state">
          <h3>No songs match this view yet</h3>
          <p>Browse the <strong>Full Band Catalog</strong> to star bandmates' songs, add a new song, or import your Ultimate Guitar tabs.</p>
        </div>
      `;
      state.libraryDirty = false;
      return;
    }

    if (isSetlist) {
      state.libraryPagedSongs = [];
      state.libraryRenderedCount = songs.length;
      grid.innerHTML = songs.map((song, idx) => buildSongCardHtml(song, {
        isSetlist: true,
        idx,
        setlistId,
        canReorderSetlist,
        canEditSetlist
      })).join('');
      state.libraryDirty = false;
      return;
    }

    state.libraryPagedSongs = songs;
    const targetCount = preserveScroll
      ? Math.min(songs.length, Math.max(LIBRARY_INITIAL_CARDS, state.libraryRenderedCount || LIBRARY_INITIAL_CARDS))
      : Math.min(songs.length, LIBRARY_INITIAL_CARDS);

    const frag = document.createDocumentFragment();
    for (let i = 0; i < targetCount; i++) {
      frag.appendChild(getOrCreateLibraryCardEl(songs[i]));
    }
    grid.replaceChildren(frag);
    state.libraryRenderedCount = targetCount;
    state.libraryDirty = false;

    // On ultra-tall/wide desktop monitors where 36 cards don't overflow the viewport yet, top up one page smoothly
    if (targetCount < songs.length) {
      state.libraryRenderRaf = requestAnimationFrame(() => {
        state.libraryRenderRaf = null;
        if (renderToken !== state.libraryRenderToken || state.currentSongId) return;
        const viewEl = $('view-library');
        if (viewEl && viewEl.clientHeight > 0 && viewEl.scrollHeight <= viewEl.clientHeight + 220) {
          appendNextLibraryPage(LIBRARY_SCROLL_BATCH);
        }
      });
    }
  }

  // ============================================================================
  // STAGE VIEWER & ANDROID SCREEN WAKE LOCK + 60FPS AUTO-SCROLL
  // ============================================================================

  let acquiringWakeLock = false;
  async function acquireWakeLock() {
    if (!('wakeLock' in navigator) || acquiringWakeLock) return;
    acquiringWakeLock = true;
    try {
      if (state.wakeLockSentinel) return;
      state.wakeLockSentinel = await navigator.wakeLock.request('screen');
      $('badge-wakelock').classList.remove('hidden');
      state.wakeLockSentinel.addEventListener('release', () => {
        state.wakeLockSentinel = null;
        $('badge-wakelock').classList.add('hidden');
      });
    } catch {
      // Browser denied or battery saver active
    } finally {
      acquiringWakeLock = false;
    }
  }

  async function releaseWakeLock() {
    if (state.wakeLockSentinel) {
      try {
        await state.wakeLockSentinel.release();
      } catch {}
      state.wakeLockSentinel = null;
    }
    $('badge-wakelock').classList.add('hidden');
  }

  let pendingNotesFlushFn = null;
  function flushPendingStageNotes() {
    if (typeof pendingNotesFlushFn === 'function') {
      const fn = pendingNotesFlushFn;
      pendingNotesFlushFn = null;
      fn();
    }
  }

  function openSongView(songId, setlistCtx = null) {
    const song = state.songById.get(songId) || state.songs.find(s => s.id === songId);
    if (!song) return;

    flushPendingStageNotes();
    flushPendingSpeedSave();
    hideSpeedPopover();
    if (!state.currentSongId) {
      state.libraryScrollTop = $('view-library').scrollTop || 0;
      // Release cached detached card DOM nodes when entering stage view on large libraries
      if (state.songs.length > 500) {
        for (const s of state.songs) s._libCardEl = undefined;
      }
    } else if (state.currentSongId !== songId && state.stageRecorder && state.stageRecorder.state !== 'inactive') {
      stopStageRecording(true);
    }

    state.notesPanelPinnedOpen = false;
    stopAutoScroll();
    state.currentSongId = songId;
    state.activeSetlistContext = setlistCtx;
    state.showDiagrams = false;
    state.diagramVoicings = {};
    hideChordPopover();

    const backLabel = setlistCtx ? '← Back to Setlist' : '← Back to Songs';
    $('btn-back-library').textContent = backLabel;
    $('btn-end-back-library').textContent = backLabel;
    document.body.classList.add('song-open');
    $('view-library').classList.add('hidden');
    $('view-song').classList.remove('hidden');
    $('song-scroll-container').scrollTop = 0;

    renderStageSong();
    acquireWakeLock();
    closeMobileSidebar();
    ensureBackSentinel();
  }

  function closeSongView(opts = null) {
    const skipLibraryRender = Boolean(opts && opts.skipLibraryRender);
    flushPendingStageNotes();
    flushPendingSpeedSave();
    hideSpeedPopover();
    state.notesPanelPinnedOpen = false;
    if (state.stageRecorder && state.stageRecorder.state !== 'inactive') {
      stopStageRecording(true);
    }
    exitGigMode();
    stopAutoScroll();
    releaseWakeLock();
    hideChordPopover();
    state.currentSongId = null;
    state.activeSetlistContext = null;

    document.body.classList.remove('song-open');
    closeMobileSidebar();
    $('view-song').classList.add('hidden');
    $('view-library').classList.remove('hidden');
    if (!skipLibraryRender) {
      if (state.libraryDirty) {
        renderLibrary({ preserveScroll: true });
      }
      $('view-library').scrollTop = state.libraryScrollTop || 0;
    }
  }

  function getParsedStageSong(song, transpose, preferFlats) {
    const cacheKey = `${song.updated_at}|${transpose}|${Boolean(preferFlats)}`;
    if (song._parsedStageKey === cacheKey && song._parsedStageData) {
      return song._parsedStageData;
    }
    const parsed = window.ChordEngine.parseSongContent(song.content, {
      transpose,
      originalKey: song.original_key,
      preferFlats
    });
    song._parsedStageKey = cacheKey;
    song._parsedStageData = parsed;
    return parsed;
  }

  function renderStageOwnerPills(song) {
    const { owners } = getSongCollectionOwners(song);
    $('stage-member-pills').innerHTML = owners.slice(0, 4).map(m =>
      `<span class="owner-name-pill"><span class="owner-dot" style="background:${safeHexColor(m.avatar_color)}"></span>${escapeHtml(firstName(m.name))}</span>`
    ).join('') + (owners.length > 4 ? `<span class="owner-name-pill">+${owners.length - 4}</span>` : '');
  }

  function renderStageDiagramsStrip(parsed) {
    $('diagram-count').textContent = String(parsed.uniqueChords.length);
    $('btn-toggle-diagrams').classList.toggle('active', state.showDiagrams);
    const strip = $('chord-diagrams-strip');
    if (!state.showDiagrams || parsed.uniqueChords.length === 0) {
      strip.classList.add('hidden');
    } else {
      strip.classList.remove('hidden');
      strip.innerHTML = parsed.uniqueChords.map(ch => {
        const vIdx = state.diagramVoicings[ch] || 0;
        return `
          <div class="chord-diagram-card" data-cycle-chord="${escapeHtml(ch)}" title="Tap to cycle ${escapeHtml(ch)} voicings">
            ${window.ChordEngine.renderChordSvg(ch, vIdx, { width: 108, height: 136 })}
          </div>
        `;
      }).join('');
    }
  }

  function renderStageSong() {
    const song = state.songById.get(state.currentSongId) || state.songs.find(s => s.id === state.currentSongId);
    if (!song) return;

    const ms = getMemberSong(state.activeMemberId, song.id);
    const transpose = Number(ms.transpose || 0);
    const effectiveCapo = ms.capo_override !== null && ms.capo_override !== undefined
      ? Number(ms.capo_override)
      : Number(song.capo || 0);
    const fontSize = Number(ms.font_size || 17);
    const scrollSpeed = clampScrollSpeed(ms.scroll_speed);
    const twoCols = Boolean(ms.two_columns);
    $('song-scroll-container')?.classList.toggle('two-col-stage', twoCols);

    // Compact 1-line Header & toolbar controls
    $('stage-song-title').textContent = song.title;
    const subMeta = [song.artist, song.genre, song.time_sig && song.time_sig !== '4/4' ? song.time_sig : '']
      .filter(Boolean).join(' • ');
    $('stage-song-artist').textContent = subMeta ? `— ${subMeta}` : '';

    const colBtn = $('btn-toggle-collection');
    colBtn.classList.toggle('in-collection', Boolean(ms.in_collection));
    colBtn.textContent = ms.in_collection ? '★ In My Songs' : '☆ Add to Mine';

    $('label-transpose').textContent = transpose > 0 ? `+${transpose}` : String(transpose);
    $('label-capo').textContent = String(effectiveCapo);
    syncScrollSpeedUi(scrollSpeed);
    $('btn-toggle-flats').classList.toggle('active', Boolean(ms.prefer_flats));
    $('btn-toggle-cols').classList.toggle('active', twoCols);

    // Key & Concert pitch badge (memoized parseSongContent)
    const parsed = getParsedStageSong(song, transpose, ms.prefer_flats);

    const baseKey = song.original_key || parsed.uniqueChords[0] || '';
    const playedKey = baseKey
      ? window.ChordEngine.transposeChord(baseKey, transpose, parsed.preferFlats)
      : '';
    const concertKey = baseKey
      ? window.ChordEngine.computeConcertKey(baseKey, transpose, effectiveCapo, parsed.preferFlats)
      : '';

    const keyBadge = $('badge-concert-key');
    if (playedKey && effectiveCapo > 0) {
      keyBadge.textContent = `Key: ${playedKey} • Capo ${effectiveCapo} (Concert ${concertKey})`;
      keyBadge.classList.remove('hidden');
    } else if (playedKey) {
      keyBadge.textContent = `Key: ${playedKey}`;
      keyBadge.classList.remove('hidden');
    } else {
      keyBadge.classList.add('hidden');
    }

    const tempoBadge = $('badge-tempo');
    if (song.tempo > 0) {
      tempoBadge.textContent = `${song.tempo} BPM`;
      tempoBadge.classList.remove('hidden');
    } else {
      tempoBadge.classList.add('hidden');
    }

    // Regular bandmates & Admins can edit shared band songs (or fork a personal copy); Ghost users viewing a band song can save their own editable copy
    const ghostViewingBandSong = Boolean(state.authMember?.is_ghost && !isAdmin() && song.created_by !== state.activeMemberId);
    $('btn-edit-current-song').classList.remove('hidden');
    $('btn-edit-current-song').textContent = ghostViewingBandSong ? '⧉ Save Copy' : '✎ Edit';
    $('btn-share-song').classList.toggle('hidden', !isAdmin());
    syncStageRecorderButtons();

    renderStageOwnerPills(song);

    // Personal notes
    if (document.activeElement !== $('personal-notes-input')) {
      $('personal-notes-input').value = ms.personal_notes || '';
    }
    const hasNotes = Boolean(ms.personal_notes && ms.personal_notes.trim());
    const notesBtn = $('btn-toggle-notes');
    if (notesBtn) {
      notesBtn.textContent = hasNotes ? '✎ Notes ★' : '✎ Notes';
      notesBtn.classList.toggle('active', hasNotes);
    }
    if (hasNotes) {
      $('personal-notes-panel').classList.remove('hidden');
    } else if (!state.notesPanelPinnedOpen && document.activeElement !== $('personal-notes-input')) {
      $('personal-notes-panel').classList.add('hidden');
    }

    renderStageDiagramsStrip(parsed);

    // Render Song Sheet Blocks grouped by Stanza so 2-Column Stage View keeps verses & choruses together!
    const sheet = $('song-sheet');
    sheet.style.setProperty('--song-font-size', `${fontSize}px`);
    $('stage-char-ruler')?.style.setProperty('--song-font-size', `${fontSize}px`);
    sheet.classList.toggle('two-columns', twoCols);
    const maxCols = measureStageMaxCols(twoCols);

    const renderBlockHtml = (block) => {
      if (block.type === 'section') {
        return `<div class="sheet-section">${escapeHtml(block.label)}</div>`;
      }
      if (block.type === 'tab') {
        return `<pre class="sheet-tab-block">${escapeHtml(block.lines.join('\n'))}</pre>`;
      }
      if (block.type === 'pair') {
        const subPairs = wrapChordLyricPair(block.chordSegments, block.lyric, maxCols);
        if (subPairs.length === 1) {
          return `
            <div class="sheet-pair">
              <div class="sheet-chords">${renderChordSegmentsHtml(subPairs[0].chordSegments)}</div>
              <div class="sheet-lyric">${escapeHtml(subPairs[0].lyric)}</div>
            </div>
          `;
        }
        return `
          <div class="sheet-pair">
            ${subPairs.map(sp => `
              <div class="sheet-subpair">
                ${sp.chordSegments.length ? `<div class="sheet-chords">${renderChordSegmentsHtml(sp.chordSegments)}</div>` : ''}
                <div class="sheet-lyric">${escapeHtml(sp.lyric)}</div>
              </div>
            `).join('')}
          </div>
        `;
      }
      if (block.type === 'chords') {
        const subRows = wrapChordLyricPair(block.chordSegments, '', maxCols);
        return `<div class="sheet-pair">${subRows.map(sr => `<div class="sheet-chords">${renderChordSegmentsHtml(sr.chordSegments)}</div>`).join('')}</div>`;
      }
      return `<div class="sheet-lyric">${escapeHtml(block.text)}</div>`;
    };

    const stanzaOut = [];
    let curStanza = [];
    const flushStanza = () => {
      if (curStanza.length > 0) {
        stanzaOut.push(`<div class="sheet-stanza">${curStanza.join('')}</div>`);
        curStanza = [];
      }
    };
    for (const block of parsed.blocks) {
      if (block.type === 'spacer') {
        flushStanza();
        stanzaOut.push(`<div class="sheet-spacer"></div>`);
      } else if (block.type === 'section') {
        flushStanza();
        curStanza.push(renderBlockHtml(block));
      } else {
        curStanza.push(renderBlockHtml(block));
      }
    }
    flushStanza();
    sheet.innerHTML = stanzaOut.join('');

    // Setlist Gig Runner Bottom Bar
    renderSetlistRunnerBar();
  }

  function measureStageMaxCols(twoCols) {
    const sheet = $('song-sheet');
    const ruler = $('stage-char-ruler');
    if (!sheet || !ruler) return 88;
    const sheetW = sheet.clientWidth;
    const rulerW = ruler.getBoundingClientRect().width;
    if (sheetW <= 0 || rulerW <= 0) return 88;
    const charPx = rulerW / 20;
    const useTwo = Boolean(twoCols && window.innerWidth >= 640);
    const gapPx = window.innerWidth <= 960 ? 22 : 36;
    const colPx = useTwo ? ((sheetW - gapPx) / 2) : sheetW;
    return Math.max(20, Math.floor((colPx - 4) / charPx));
  }

  function extractPlacedChordTokens(chordSegments) {
    const items = [];
    let cursor = 0;
    for (const seg of chordSegments || []) {
      const val = String(seg.value || '');
      if (seg.type === 'chord') {
        items.push({ col: cursor, type: 'chord', value: val });
      } else {
        const re = /\S+/g;
        let m;
        while ((m = re.exec(val)) !== null) {
          items.push({ col: cursor + m.index, type: 'text', value: m[0] });
        }
      }
      cursor += val.length;
    }
    return items;
  }

  function buildChordSegmentsFromPlaced(items) {
    if (!items || !items.length) return [];
    const sorted = [...items].sort((a, b) => a.col - b.col);
    const out = [];
    let cursor = 0;
    for (const it of sorted) {
      const targetCol = Math.max(0, it.col);
      if (cursor > 0 && cursor >= targetCol) {
        out.push({ type: 'text', value: ' ' });
        cursor += 1;
      } else if (targetCol > cursor) {
        out.push({ type: 'text', value: ' '.repeat(targetCol - cursor) });
        cursor = targetCol;
      }
      out.push({ type: it.type, value: it.value });
      cursor += it.value.length;
    }
    return out;
  }

  function wrapChordLyricPair(chordSegments, lyric, maxCols) {
    const rawLyric = String(lyric ?? '');
    const items = extractPlacedChordTokens(chordSegments);
    const maxChordEnd = items.length ? Math.max(...items.map(it => it.col + it.value.length)) : 0;

    if (rawLyric.length <= maxCols && maxChordEnd <= maxCols) {
      return [{ chordSegments, lyric: rawLyric }];
    }

    if (!rawLyric.trim()) {
      if (!items.length) return [{ chordSegments: [], lyric: '' }];
      const rows = [];
      let curBatch = [];
      let batchOrigin = 0;
      let lastEnd = 0;
      for (const it of items) {
        const relCol = curBatch.length === 0 ? 0 : Math.max(lastEnd + 1, it.col - batchOrigin);
        if (curBatch.length > 0 && relCol + it.value.length > maxCols) {
          rows.push({ chordSegments: buildChordSegmentsFromPlaced(curBatch), lyric: '' });
          batchOrigin = it.col;
          curBatch = [{ col: 0, type: it.type, value: it.value }];
          lastEnd = it.value.length;
        } else {
          if (curBatch.length === 0) batchOrigin = it.col;
          const placedCol = curBatch.length === 0 ? 0 : relCol;
          curBatch.push({ col: placedCol, type: it.type, value: it.value });
          lastEnd = placedCol + it.value.length;
        }
      }
      if (curBatch.length) rows.push({ chordSegments: buildChordSegmentsFromPlaced(curBatch), lyric: '' });
      return rows;
    }

    const slices = [];
    let pos = 0;
    while (pos < rawLyric.length) {
      if (rawLyric.length - pos <= maxCols) {
        slices.push({ start: pos, end: rawLyric.length, text: rawLyric.slice(pos) });
        break;
      }
      let breakAt = rawLyric.lastIndexOf(' ', pos + maxCols);
      if (breakAt <= pos) {
        breakAt = pos + maxCols;
        slices.push({ start: pos, end: breakAt, text: rawLyric.slice(pos, breakAt) });
        pos = breakAt;
      } else {
        slices.push({ start: pos, end: breakAt, text: rawLyric.slice(pos, breakAt) });
        pos = breakAt + 1;
      }
    }

    return slices.map((sl, sIdx) => {
      const isLast = sIdx === slices.length - 1;
      const nextStart = isLast ? Infinity : slices[sIdx + 1].start;
      const subItems = items
        .filter(it => it.col >= sl.start && (isLast ? true : it.col < nextStart))
        .map(it => ({
          col: Math.min(Math.max(0, maxCols - it.value.length), Math.max(0, it.col - sl.start)),
          type: it.type,
          value: it.value
        }));
      return {
        chordSegments: buildChordSegmentsFromPlaced(subItems),
        lyric: sl.text
      };
    });
  }

  function renderChordSegmentsHtml(segments) {
    return (segments || []).map(seg => {
      if (seg.type === 'chord') {
        const cleanChord = seg.value.replace(/^\(|\)$/g, '');
        return `<span class="inline-chord" data-popup-chord="${escapeHtml(cleanChord)}">${escapeHtml(seg.value)}</span>`;
      }
      return escapeHtml(seg.value);
    }).join('');
  }

  function renderSetlistRunnerBar() {
    const bar = $('setlist-runner-bar');
    const ctx = state.activeSetlistContext;
    if (!ctx) {
      bar.classList.add('hidden');
      return;
    }
    const sl = state.setlists.find(x => x.id === ctx.setlistId);
    if (!sl) {
      bar.classList.add('hidden');
      return;
    }
    const validIds = (sl.song_ids || []).filter(id => state.songById.has(id));
    const idx = validIds.indexOf(state.currentSongId);
    if (idx === -1) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    $('setlist-runner-status').textContent = `${sl.name} • ${idx + 1} / ${validIds.length}`;
    $('btn-prev-set-song').disabled = idx <= 0;
    $('btn-next-set-song').disabled = idx >= validIds.length - 1;
  }

  let pendingSpeedFlushFn = null;
  let speedSaveDebounce = null;

  function clampScrollSpeed(raw) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return DEFAULT_SCROLL_SPEED;
    return Math.max(MIN_SCROLL_SPEED, Math.min(MAX_SCROLL_SPEED, Math.round(num * 100) / 100));
  }

  function formatScrollSpeed(raw) {
    const spd = clampScrollSpeed(raw);
    const text = Math.round(spd * 100) % 10 === 0 ? spd.toFixed(1) : spd.toFixed(2);
    return `${text}x`;
  }

  function syncScrollSpeedUi(rawSpeed) {
    const spd = clampScrollSpeed(rawSpeed);
    const label = formatScrollSpeed(spd);
    if ($('label-speed')) $('label-speed').textContent = label;
    if ($('btn-gig-speed')) $('btn-gig-speed').textContent = label;
    if ($('popover-speed-value')) $('popover-speed-value').textContent = label;
    const slider = $('scroll-speed-slider');
    if (slider && Number(slider.value) !== spd) {
      slider.value = String(spd);
    }
    for (const chip of document.querySelectorAll('[data-speed-preset]')) {
      const presetVal = Number(chip.getAttribute('data-speed-preset'));
      chip.classList.toggle('active', Math.abs(presetVal - spd) < 0.03);
    }
    syncPopoverScrollToggleBtn();
  }

  function syncPopoverScrollToggleBtn() {
    const popBtn = $('btn-popover-scroll-toggle');
    if (!popBtn) return;
    popBtn.classList.toggle('playing', state.autoScrollActive);
    if (state.autoScrollActive) {
      popBtn.textContent = '⏸ Pause';
    } else if (state.autoScrollTapPaused) {
      popBtn.textContent = '▶ Resume';
    } else {
      popBtn.textContent = '▶ Scroll';
    }
  }

  function flushPendingSpeedSave() {
    if (pendingSpeedFlushFn) {
      const fn = pendingSpeedFlushFn;
      pendingSpeedFlushFn = null;
      fn();
    }
  }

  function setSongScrollSpeed(nextRaw, { immediate = false } = {}) {
    if (!state.currentSongId) return;
    const sid = state.currentSongId;
    const mid = state.activeMemberId;
    const next = clampScrollSpeed(nextRaw);

    // Update in-memory map immediately so active 60fps requestAnimationFrame scroll responds on the very next frame
    const cur = getMemberSong(mid, sid);
    state.memberSongsMap.set(`${mid}::${sid}`, {
      ...cur,
      member_id: mid,
      song_id: sid,
      scroll_speed: next
    });
    syncScrollSpeedUi(next);
    if (state.gigMode) scheduleGigBarDim();

    clearTimeout(speedSaveDebounce);
    if (immediate) {
      pendingSpeedFlushFn = null;
      saveMemberSongPatch(sid, { scroll_speed: next });
      return;
    }
    pendingSpeedFlushFn = () => {
      clearTimeout(speedSaveDebounce);
      saveMemberSongPatch(sid, { scroll_speed: next });
    };
    speedSaveDebounce = setTimeout(() => {
      pendingSpeedFlushFn = null;
      saveMemberSongPatch(sid, { scroll_speed: next });
    }, 160);
  }

  function stepSongScrollSpeed(deltaSteps) {
    if (!state.currentSongId) return;
    const cur = getMemberSong(state.activeMemberId, state.currentSongId);
    const curSpd = clampScrollSpeed(cur.scroll_speed);
    const next = clampScrollSpeed(Math.round((curSpd + deltaSteps * 0.1) * 10) / 10);
    setSongScrollSpeed(next);
  }

  function positionSpeedPopover(anchorEl) {
    const pop = $('scroll-speed-popover');
    if (!pop || !anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const popWidth = Math.min(312, window.innerWidth - 20);
    let left = Math.round(rect.left + rect.width / 2 - popWidth / 2);
    left = Math.max(10, Math.min(window.innerWidth - popWidth - 10, left));
    const top = Math.max(10, Math.round(rect.bottom + 8));
    pop.style.left = `${left}px`;
    pop.style.right = 'auto';
    pop.style.top = `${top}px`;
  }

  function toggleSpeedPopover(anchorEl) {
    const pop = $('scroll-speed-popover');
    if (!pop || !anchorEl) return;
    if (state.speedPopoverOpen && state.speedPopoverAnchorId === anchorEl.id) {
      hideSpeedPopover();
      return;
    }
    hideChordPopover();
    state.speedPopoverOpen = true;
    state.speedPopoverAnchorId = anchorEl.id;
    if (state.currentSongId) {
      const ms = getMemberSong(state.activeMemberId, state.currentSongId);
      syncScrollSpeedUi(ms.scroll_speed);
    }
    pop.classList.remove('hidden');
    positionSpeedPopover(anchorEl);
    for (const id of ['btn-speed-picker', 'btn-gig-speed']) {
      const el = $(id);
      if (el) {
        const isTrigger = id === anchorEl.id;
        el.classList.toggle('active', isTrigger);
        el.setAttribute('aria-expanded', String(isTrigger));
      }
    }
    if (state.gigMode) scheduleGigBarDim();
  }

  function hideSpeedPopover() {
    if (!state.speedPopoverOpen && $('scroll-speed-popover')?.classList.contains('hidden')) return;
    state.speedPopoverOpen = false;
    state.speedPopoverAnchorId = '';
    $('scroll-speed-popover')?.classList.add('hidden');
    for (const id of ['btn-speed-picker', 'btn-gig-speed']) {
      const el = $(id);
      if (el) {
        el.classList.remove('active');
        el.setAttribute('aria-expanded', 'false');
      }
    }
    if (state.gigMode) scheduleGigBarDim();
  }

  // Smooth 60fps Sub-Pixel Auto-Scroll (with stage Tap-to-Pause / Tap-to-Resume brake)
  function startAutoScroll(viaSheetTap = false) {
    if (state.autoScrollActive) return;
    const scroller = $('song-scroll-container');
    if (scroller && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 3) {
      stopAutoScroll(false);
      showToast('Already at bottom of song');
      return;
    }
    state.autoScrollActive = true;
    state.autoScrollTapPaused = false;
    state.autoScrollAccum = 0;
    state.autoScrollLastTs = 0;
    hideChordPopover();
    const btn = $('btn-autoscroll');
    if (btn) {
      btn.classList.add('playing');
      btn.classList.remove('tap-paused');
      btn.textContent = '⏸ Pause';
      btn.closest('.scroll-cluster')?.classList.add('active-scroll');
    }
    const gigScrollBtn = $('btn-gig-scroll');
    if (gigScrollBtn) {
      gigScrollBtn.classList.add('playing');
      gigScrollBtn.classList.remove('tap-paused');
      gigScrollBtn.textContent = '⏸ Pause';
    }
    syncPopoverScrollToggleBtn();
    if (viaSheetTap) {
      if (state.gigMode) scheduleGigBarDim();
      showToast('▶ Auto-scroll resumed');
    }

    const step = (ts) => {
      if (!state.autoScrollActive) return;
      if (!state.autoScrollLastTs) state.autoScrollLastTs = ts;
      const dt = Math.min(100, ts - state.autoScrollLastTs) / 1000;
      state.autoScrollLastTs = ts;

      const ms = getMemberSong(state.activeMemberId, state.currentSongId);
      const speed = clampScrollSpeed(ms.scroll_speed);
      // 1.0x = 16 px/sec (default), 0.5x = 8 px/sec, 2.0x = 32 px/sec
      state.autoScrollAccum += speed * BASE_SCROLL_PX_PER_SEC * dt;
      if (state.autoScrollAccum >= 1) {
        const px = Math.floor(state.autoScrollAccum);
        state.autoScrollAccum -= px;
        const container = $('song-scroll-container');
        container.scrollTop += px;
        if (container.scrollTop + container.clientHeight >= container.scrollHeight - 2) {
          stopAutoScroll(false);
          return;
        }
      }
      state.autoScrollRaf = requestAnimationFrame(step);
    };
    state.autoScrollRaf = requestAnimationFrame(step);
  }

  function stopAutoScroll(keepTapArmed = false) {
    state.autoScrollActive = false;
    state.autoScrollTapPaused = Boolean(keepTapArmed);
    if (state.autoScrollRaf) cancelAnimationFrame(state.autoScrollRaf);
    state.autoScrollRaf = null;
    const label = state.autoScrollTapPaused ? '▶ Resume' : '▶ Scroll';
    const btn = $('btn-autoscroll');
    if (btn) {
      btn.classList.remove('playing');
      btn.classList.toggle('tap-paused', state.autoScrollTapPaused);
      btn.textContent = label;
      btn.closest('.scroll-cluster')?.classList.toggle('active-scroll', state.autoScrollTapPaused);
    }
    const gigScrollBtn = $('btn-gig-scroll');
    if (gigScrollBtn) {
      gigScrollBtn.classList.remove('playing');
      gigScrollBtn.classList.toggle('tap-paused', state.autoScrollTapPaused);
      gigScrollBtn.textContent = label;
    }
    syncPopoverScrollToggleBtn();
  }

  function pauseAutoScrollByTap() {
    stopAutoScroll(true);
    if (state.gigMode) scheduleGigBarDim();
    showToast('⏸ Scroll paused — tap lyrics to resume', {
      label: '⏹ Stop',
      duration: 4200,
      onClick: () => {
        stopAutoScroll(false);
        showToast('Auto-scroll stopped');
      }
    });
  }

  // ==========================================================================
  // ADMIN-ONLY 1-TAP MONO STAGE RECORDER (All Devices • 0 DB / 0 Server Footprint)
  // ==========================================================================
  function canUseStageRecorder() {
    return Boolean(
      isAdmin() &&
      typeof window.MediaRecorder !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
    );
  }

  function formatRecElapsed(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const ss = String(totalSec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function syncStageRecorderButtons() {
    const allowed = canUseStageRecorder();
    const isRec = Boolean(state.stageRecorder && state.stageRecorder.state !== 'inactive');
    const label = isRec ? `■ ${formatRecElapsed(Date.now() - state.stageRecStartedAt)}` : '● Rec';
    for (const id of ['btn-stage-rec', 'btn-gig-rec']) {
      const btn = $(id);
      if (!btn) continue;
      btn.classList.toggle('hidden', !allowed && !isRec);
      btn.classList.toggle('recording', isRec);
      btn.textContent = label;
    }
  }

  function releaseStageRecorderStream() {
    clearInterval(state.stageRecTimer);
    state.stageRecTimer = null;
    if (state.stageRecStream) {
      for (const tr of state.stageRecStream.getTracks()) {
        try { tr.stop(); } catch {}
      }
      state.stageRecStream = null;
    }
  }

  function saveStageRecordingBlob(blob, songTitle, mimeType) {
    if (!blob || blob.size === 0) return;
    const ext = /ogg/i.test(mimeType) ? 'ogg' : (/mp4|aac/i.test(mimeType) ? 'm4a' : 'webm');
    const cleanTitle = String(songTitle || 'Stage-Song')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'Stage-Song';
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    const filename = `${cleanTitle}_${stamp}.${ext}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    const kb = Math.max(1, Math.round(blob.size / 1024));
    showToast(`Saved ${filename} (${kb} KB)`);
  }

  function stopStageRecording(saveFile = true) {
    state.stageRecDiscard = !saveFile;
    const rec = state.stageRecorder;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        state.stageRecorder = null;
        state.stageRecChunks.length = 0;
        releaseStageRecorderStream();
        syncStageRecorderButtons();
      }
    } else {
      state.stageRecorder = null;
      state.stageRecChunks.length = 0;
      releaseStageRecorderStream();
      syncStageRecorderButtons();
    }
  }

  async function startStageRecording() {
    if (state.stageRecStarting || !canUseStageRecorder()) return;
    state.stageRecStarting = true;
    try {
      const rawMusicAudio = {
        channelCount: 1,
        sampleRate: 16000,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      };

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: rawMusicAudio });
      } catch (constraintErr) {
        if (constraintErr && (constraintErr.name === 'OverconstrainedError' || constraintErr.name === 'TypeError')) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }

      // Prefer an external USB or Wired TRRS/Aux input if connected; otherwise stay on Built-in Mic
      if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const extInput = devices.find(d =>
            d.kind === 'audioinput' &&
            d.deviceId &&
            /\b(usb|wired|headset|external|line|aux|interface)\b/i.test(d.label || '') &&
            !/\bbluetooth\b/i.test(d.label || '')
          );
          const curTrack = stream.getAudioTracks()[0];
          const curDevId = curTrack && curTrack.getSettings ? curTrack.getSettings().deviceId : '';
          if (extInput && extInput.deviceId !== curDevId && !/\b(usb|wired|headset|external|line|aux|interface)\b/i.test(curTrack?.label || '')) {
            try {
              const extStream = await navigator.mediaDevices.getUserMedia({
                audio: { ...rawMusicAudio, deviceId: { exact: extInput.deviceId } }
              });
              for (const t of stream.getTracks()) { try { t.stop(); } catch {} }
              stream = extStream;
            } catch {
              // Keep active built-in mic stream on any constraint error
            }
          }
        } catch {}
      }

      const activeTrack = stream.getAudioTracks()[0];
      const trackLabel = String(activeTrack?.label || '');
      const sourceName = /\b(usb|interface)\b/i.test(trackLabel)
        ? 'USB Audio'
        : (/\b(wired|headset|external|line|aux)\b/i.test(trackLabel) ? 'Wired Aux / Headset' : 'Built-in Mic');

      const candidates = [
        'audio/webm;codecs=opus',
        'audio/ogg;codecs=opus',
        'audio/webm',
        'audio/mp4;codecs=mp4a.40.2',
        'audio/mp4'
      ];
      const mimeType = (typeof MediaRecorder.isTypeSupported === 'function'
        ? candidates.find(t => MediaRecorder.isTypeSupported(t))
        : '') || '';

      const recOpts = { audioBitsPerSecond: 16000 };
      if (mimeType) recOpts.mimeType = mimeType;

      const song = state.songById.get(state.currentSongId) || state.songs.find(s => s.id === state.currentSongId);
      state.stageRecSongTitle = song?.title || 'Stage-Song';
      state.stageRecMime = mimeType || '';
      state.stageRecChunks = [];
      state.stageRecDiscard = false;
      state.stageRecStream = stream;

      const recorder = new MediaRecorder(stream, recOpts);
      state.stageRecorder = recorder;
      state.stageRecStartedAt = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0 && !state.stageRecDiscard) {
          state.stageRecChunks.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const shouldSave = !state.stageRecDiscard && state.stageRecChunks.length > 0;
        const finalMime = recorder.mimeType || state.stageRecMime || 'audio/webm';
        const titleSnap = state.stageRecSongTitle;
        const blob = shouldSave ? new Blob(state.stageRecChunks, { type: finalMime }) : null;
        state.stageRecChunks.length = 0;
        state.stageRecorder = null;
        releaseStageRecorderStream();
        syncStageRecorderButtons();
        if (blob) saveStageRecordingBlob(blob, titleSnap, finalMime);
      };

      if (activeTrack) {
        activeTrack.addEventListener('ended', () => {
          if (state.stageRecorder === recorder && recorder.state !== 'inactive') {
            stopStageRecording(true);
          }
        }, { once: true });
      }

      recorder.start(1000);
      syncStageRecorderButtons();
      state.stageRecTimer = setInterval(() => {
        if (!state.stageRecorder || state.stageRecorder.state === 'inactive') {
          clearInterval(state.stageRecTimer);
          state.stageRecTimer = null;
          return;
        }
        syncStageRecorderButtons();
      }, 1000);

      if (state.gigMode) scheduleGigBarDim();
      showToast(`● Recording (${sourceName})`);
    } catch (err) {
      releaseStageRecorderStream();
      state.stageRecorder = null;
      state.stageRecChunks.length = 0;
      syncStageRecorderButtons();
      showToast(`Recorder unavailable: ${err && err.name === 'NotAllowedError' ? 'Microphone permission denied' : 'No audio input found'}`);
    } finally {
      state.stageRecStarting = false;
    }
  }

  function toggleStageRecording() {
    if (state.stageRecorder && state.stageRecorder.state !== 'inactive') {
      stopStageRecording(true);
    } else {
      startStageRecording();
    }
  }

  // Fullscreen Gig / Zen Mode (Phone & Tablet 95% screen real estate)
  function scheduleGigBarDim() {
    clearTimeout(state.gigDimTimer);
    const bar = $('gig-floating-bar');
    if (!bar) return;
    bar.classList.remove('dimmed');
    if (state.gigMode && !state.speedPopoverOpen) {
      state.gigDimTimer = setTimeout(() => {
        if (state.gigMode && !state.speedPopoverOpen) bar.classList.add('dimmed');
      }, 3500);
    }
  }

  async function enterGigMode() {
    hideSpeedPopover();
    state.gigMode = true;
    document.body.classList.add('gig-mode');
    $('gig-floating-bar').classList.remove('hidden');
    scheduleGigBarDim();
    ensureBackSentinel();
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        // CSS Zen Mode still works 100% even if browser blocks Fullscreen API
      }
    }
    showToast('Full Screen active — tap screen for controls or Esc to exit');
  }

  async function exitGigMode() {
    hideSpeedPopover();
    if (!state.gigMode && !document.body.classList.contains('gig-mode')) return;
    state.gigMode = false;
    clearTimeout(state.gigDimTimer);
    document.body.classList.remove('gig-mode');
    $('gig-floating-bar').classList.add('hidden');
    $('gig-floating-bar').classList.remove('dimmed');
    if (document.fullscreenElement && document.exitFullscreen) {
      try {
        await document.exitFullscreen();
      } catch {}
    }
  }

  // Inline Chord Floating Popover
  function showChordPopover(chordName) {
    state.popoverChord = chordName;
    state.popoverVoicingIdx = state.diagramVoicings[chordName] || 0;
    updateChordPopover();
    $('chord-popover').classList.remove('hidden');
  }

  function updateChordPopover() {
    if (!state.popoverChord) return;
    const voicings = window.ChordEngine.getChordVoicings(state.popoverChord);
    const total = Math.max(1, voicings.length);
    const idx = ((state.popoverVoicingIdx % total) + total) % total;
    state.popoverVoicingIdx = idx;
    state.diagramVoicings[state.popoverChord] = idx;

    $('popover-chord-name').textContent = state.popoverChord;
    $('popover-svg-wrap').innerHTML = window.ChordEngine.renderChordSvg(state.popoverChord, idx, { width: 140, height: 172 });
    $('popover-voicing-label').textContent = `${idx + 1} / ${total}`;
  }

  function hideChordPopover() {
    state.popoverChord = null;
    $('chord-popover').classList.add('hidden');
  }

  // ============================================================================
  // MUTATIONS (Offline-First: instant IndexedDB write + immediate API or Outbox)
  // ============================================================================

  async function saveMemberSongPatch(songId, patch) {
    const memberId = state.activeMemberId;
    const current = getMemberSong(memberId, songId);
    const updated = {
      ...current,
      ...patch,
      member_id: memberId,
      song_id: songId,
      updated_at: Date.now()
    };

    state.memberSongsMap.set(`${memberId}::${songId}`, updated);
    if (('in_collection' in patch) || ('transpose' in patch) || ('capo_override' in patch) || ('prefer_flats' in patch)) {
      state.libraryDirty = true;
    }
    if ('in_collection' in patch) {
      rebuildIndexes({ skipSort: true });
      renderSidebar();
    }

    if (state.currentSongId === songId) {
      const needsSheetRerender = ('transpose' in patch) || ('capo_override' in patch) || ('prefer_flats' in patch) || ('font_size' in patch) || ('two_columns' in patch);
      if (needsSheetRerender) {
        renderStageSong();
      } else {
        // <0.2ms DOM fast-path: update toolbar badges directly without touching #song-sheet!
        if ('font_size' in patch) {
          $('song-sheet').style.setProperty('--song-font-size', `${Number(updated.font_size || 17)}px`);
        }
        if ('two_columns' in patch) {
          const tc = Boolean(updated.two_columns);
          $('btn-toggle-cols').classList.toggle('active', tc);
          $('song-sheet').classList.toggle('two-columns', tc);
        }
        if ('scroll_speed' in patch) {
          syncScrollSpeedUi(updated.scroll_speed);
        }
        if ('personal_notes' in patch) {
          const hasNotes = Boolean(updated.personal_notes && updated.personal_notes.trim());
          const notesBtn = $('btn-toggle-notes');
          if (notesBtn) {
            notesBtn.textContent = hasNotes ? '✎ Notes ★' : '✎ Notes';
            notesBtn.classList.toggle('active', hasNotes);
          }
        }
        if ('in_collection' in patch) {
          const colBtn = $('btn-toggle-collection');
          colBtn.classList.toggle('in-collection', Boolean(updated.in_collection));
          colBtn.textContent = updated.in_collection ? '★ In My Songs' : '☆ Add to Mine';
          const song = state.songById.get(songId);
          if (song) renderStageOwnerPills(song);
        }
      }
    } else if (
      'in_collection' in patch &&
      !state.filterMode.startsWith('setlist:') &&
      state.filterMode !== 'mine' &&
      state.filterMode !== `member:${memberId}`
    ) {
      // <0.1ms single-card in-place swap when starring/unstarring in Full Band Catalog or another member's list
      const song = state.songById.get(songId);
      const existingCard = song
        ? Array.from($('song-grid').children).find(el => el.getAttribute('data-open-song') === songId)
        : null;
      if (song && existingCard) {
        existingCard.replaceWith(getOrCreateLibraryCardEl(song));
        state.libraryDirty = false;
      } else {
        renderLibrary({ preserveScroll: true });
      }
    } else {
      renderLibrary({ preserveScroll: true });
    }

    await window.OfflineDB.putLocalMemberSong(updated);

    if (navigator.onLine) {
      try {
        const res = await authFetch(`/api/member-songs/${encodeURIComponent(memberId)}/${encodeURIComponent(songId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updated)
        });
        if (!res.ok) throw new Error('API write failed');
        return;
      } catch {
        // Fallback to offline outbox below
      }
    }

    await window.OfflineDB.queueOutbox({
      type: 'upsert_member_song',
      memberId,
      songId,
      payload: updated
    });
    state.pendingCount++;
    updateSyncBadge();
  }

  async function saveSong(payload) {
    const now = Date.now();
    const isEdit = Boolean(payload.id);
    const id = payload.id || `song_${Math.random().toString(36).slice(2, 10)}${now.toString(36).slice(-4)}`;
    const existing = state.songs.find(s => s.id === id);

    const localSong = {
      id,
      title: payload.title.trim(),
      artist: (payload.artist || '').trim(),
      original_key: (payload.original_key || '').trim(),
      capo: Number(payload.capo || 0),
      tempo: Number(payload.tempo || 0),
      time_sig: existing?.time_sig || '4/4',
      genre: existing?.genre || '',
      tags: payload.tags || [],
      content: payload.content,
      source_url: existing?.source_url || '',
      created_by: existing?.created_by || state.activeMemberId,
      updated_by: state.activeMemberId,
      is_sample: false,
      deleted: false,
      created_at: existing?.created_at || now,
      updated_at: now
    };

    await window.OfflineDB.putLocalSong(localSong);
    if (!isEdit) {
      await window.OfflineDB.putLocalMemberSong({
        ...getMemberSong(state.activeMemberId, id),
        in_collection: true,
        updated_at: now
      });
    }

    if (navigator.onLine) {
      try {
        const url = isEdit ? `/api/songs/${encodeURIComponent(id)}` : '/api/songs';
        const method = isEdit ? 'PUT' : 'POST';
        const res = await authFetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...localSong, member_id: state.activeMemberId })
        });
        if (!res.ok) throw new Error('Save failed');
        const data = await res.json();
        const savedSong = data.song || localSong;
        await window.OfflineDB.putLocalSong(savedSong);
        if (data.memberSong) {
          await window.OfflineDB.putLocalMemberSong(data.memberSong);
          state.memberSongsMap.set(`${data.memberSong.member_id}::${data.memberSong.song_id}`, data.memberSong);
        }
        const existingIdx = state.songs.findIndex(s => s.id === savedSong.id);
        if (existingIdx >= 0) state.songs[existingIdx] = savedSong;
        else {
          state.songs.push(savedSong);
        }
        rebuildIndexes();
        renderSidebar();
        showToast(isEdit ? 'Song updated' : 'Song added to your collection & band catalog');
        return savedSong.id;
      } catch {}
    }

    await window.OfflineDB.queueOutbox({
      type: 'upsert_song',
      actorId: state.activeMemberId,
      payload: { ...localSong, add_to_collection: !isEdit }
    });
    const local = await window.OfflineDB.loadLocalState();
    hydrateState(local);
    showToast('Saved offline — will sync automatically when online');
    return id;
  }

  async function deleteSong(songId) {
    await window.OfflineDB.putLocalSong({ id: songId, deleted: true });

    if (navigator.onLine) {
      try {
        const res = await authFetch(`/api/songs/${encodeURIComponent(songId)}`, { method: 'DELETE' });
        if (res.ok) {
          if (state.currentSongId === songId) closeSongView();
          await triggerSync();
          showToast('Song deleted');
          return;
        }
      } catch {}
    }

    await window.OfflineDB.queueOutbox({ type: 'delete_song', id: songId });
    if (state.currentSongId === songId) closeSongView();
    const local = await window.OfflineDB.loadLocalState();
    hydrateState(local);
    showToast('Deleted offline — queued for sync');
  }

  // ============================================================================
  // MODALS & EVENT BINDINGS
  // ============================================================================

  let lastModalTriggerEl = null;
  let songEditorInitialSig = '';
  let setlistEditorInitialSig = '';

  function computeSongEditorSig() {
    if (window.SongwriterStudio) window.SongwriterStudio.syncToRawTextarea();
    return JSON.stringify([
      $('edit-song-title')?.value || '',
      $('edit-song-artist')?.value || '',
      $('edit-song-key')?.value || '',
      $('edit-song-capo')?.value || '',
      $('edit-song-tempo')?.value || '',
      $('edit-song-tags')?.value || '',
      $('edit-song-content')?.value || ''
    ]);
  }

  function computeSetlistEditorSig() {
    return JSON.stringify([
      $('edit-setlist-name')?.value || '',
      $('edit-setlist-shared')?.value || '',
      $('edit-setlist-date')?.value || '',
      state.editingSetlistSongIds || []
    ]);
  }

  function confirmModalCloseIfDirty(id) {
    if (id === 'modal-song-editor' && !$('modal-song-editor')?.classList.contains('hidden')) {
      if (songEditorInitialSig && computeSongEditorSig() !== songEditorInitialSig) {
        return confirm('Discard unsaved song changes?');
      }
    } else if (id === 'modal-setlist' && !$('modal-setlist')?.classList.contains('hidden')) {
      if (setlistEditorInitialSig && computeSetlistEditorSig() !== setlistEditorInitialSig) {
        return confirm('Discard unsaved setlist changes?');
      }
    }
    return true;
  }

  function openModal(id) {
    const el = $(id);
    if (!el) return;
    lastModalTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    el.classList.remove('hidden');
    if (id !== 'modal-login' && id !== 'modal-setup') {
      ensureBackSentinel();
    }
    setTimeout(() => {
      if (el.classList.contains('hidden')) return;
      const focusTarget = el.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), button:not([disabled])');
      if (focusTarget && !el.contains(document.activeElement)) {
        try { focusTarget.focus(); } catch {}
      }
    }, 30);
  }

  function closeModal(id, opts = null) {
    const force = Boolean(opts && opts.force);
    if (!force && !confirmModalCloseIfDirty(id)) {
      return false;
    }
    const el = $(id);
    if (!el) return true;
    el.classList.add('hidden');
    if (id === 'modal-song-editor') songEditorInitialSig = '';
    if (id === 'modal-setlist') setlistEditorInitialSig = '';
    if (id === 'modal-ug-import') {
      peekClientCache.clear();
      hideChordPopover();
      if (state.ugPeekOpen) {
        state.ugPeekOpen = false;
        state.ugPeekData = null;
        $('ug-peek-view')?.classList.add('hidden');
        $('ug-search-list-wrap')?.classList.remove('hidden');
      }
    }
    if (lastModalTriggerEl && document.contains(lastModalTriggerEl)) {
      try { lastModalTriggerEl.focus(); } catch {}
      lastModalTriggerEl = null;
    }
    return true;
  }

  function openSongEditor(songId = null) {
    const song = songId ? state.songs.find(s => s.id === songId) : null;
    const ghostForkOnly = Boolean(song && state.authMember?.is_ghost && !isAdmin() && song.created_by !== state.activeMemberId);
    const memberTag = firstName(getActiveMember().name);

    $('editor-modal-title').textContent = !song
      ? 'Original Song Studio'
      : (ghostForkOnly ? 'Save Personal Editable Copy' : 'Edit Song');
    $('edit-song-id').value = (song && !ghostForkOnly) ? song.id : '';
    $('edit-song-title').value = song
      ? (ghostForkOnly ? `${song.title} (${memberTag})` : song.title)
      : '';
    $('edit-song-artist').value = song ? song.artist : '';
    $('edit-song-key').value = song ? (song.original_key || 'G') : 'G';
    $('edit-song-capo').value = song ? song.capo : 0;
    $('edit-song-tempo').value = song && song.tempo ? song.tempo : '';
    $('edit-song-tags').value = song ? (song.tags || []).join(', ') : '';
    $('edit-song-content').value = song ? song.content : '';
    const canDeleteSong = Boolean(song && !ghostForkOnly && (isAdmin() || song.created_by === state.activeMemberId));
    $('btn-delete-song').classList.toggle('hidden', !canDeleteSong);
    $('btn-save-song-copy')?.classList.toggle('hidden', !(song && !ghostForkOnly));

    if (window.SongwriterStudio) {
      window.SongwriterStudio.setEditorTab('visual');
      window.SongwriterStudio.loadIntoStudio(song ? song.content : '', song ? (song.original_key || 'G') : 'G');
    }
    songEditorInitialSig = computeSongEditorSig();
    openModal('modal-song-editor');
  }

  function ensureLoggedIn() {
    if (state.needsSetup) {
      openSetupModal();
      return false;
    }
    if (state.authMember) return true;
    openLoginModal();
    return false;
  }

  function openSetupModal() {
    closeModal('modal-login');
    const bandInput = $('setup-band-name');
    if (bandInput && !bandInput.value) {
      bandInput.value = state.bandName && state.bandName !== 'Open Songbook' ? state.bandName : '';
    }
    $('setup-error-msg')?.classList.add('hidden');
    openModal('modal-setup');
  }

  function openLoginModal() {
    if (state.needsSetup) {
      openSetupModal();
      return;
    }
    const publicMembers = state.members.filter(m => !m.is_ghost);
    if (!publicMembers.some(m => m.id === state.loginSelectedMemberId)) {
      state.loginSelectedMemberId = (publicMembers.find(m => m.is_admin)?.id || publicMembers[0]?.id || null);
    }
    renderLoginModal();
    openModal('modal-login');
  }

  function renderLoginModal() {
    const grid = $('login-member-grid');
    // Never render Ghost user cards on the public Sign-In picker grid
    const publicMembers = state.members.filter(m => !m.is_ghost);
    grid.innerHTML = publicMembers.map(m => {
      const selected = m.id === state.loginSelectedMemberId;
      const uname = m.username || firstName(m.name).toLowerCase();
      return `
        <button type="button" class="member-pick-card ${selected ? 'selected' : ''}" data-login-pick="${escapeHtml(m.id)}">
          <span class="avatar-sm" style="width:34px;height:34px;font-size:13px;background:${safeHexColor(m.avatar_color)}">${escapeHtml(initials(m.name))}</span>
          <div class="member-pick-info">
            <div class="member-pick-name">
              ${escapeHtml(m.name)}
              ${m.is_admin ? '<span class="admin-pill" style="margin-left:4px">ADMIN</span>' : ''}
            </div>
            <div class="member-pick-role">Login: <strong>${escapeHtml(uname)}</strong></div>
          </div>
        </button>
      `;
    }).join('');

    const target = publicMembers.find(m => m.id === state.loginSelectedMemberId);
    $('login-error-msg').classList.add('hidden');
    if (target) {
      $('login-username-input').value = target.username || firstName(target.name).toLowerCase();
      $('login-password-prompt').textContent = target.has_password
        ? 'Password'
        : `First Sign-In — Choose a Password for ${target.name} (3+ chars)`;
      if ($('btn-login-submit')) {
        $('btn-login-submit').textContent = `Sign In as ${firstName(target.name)}`;
      }
    } else if ($('btn-login-submit')) {
      $('btn-login-submit').textContent = 'Sign In & Remember Me';
    }
  }

  function openMembersModal() {
    if (!ensureLoggedIn()) return;
    $('form-user-crud').classList.add('hidden');
    renderAccountAndAdminModal();
    openModal('modal-members');
  }

  function renderAccountAndAdminModal() {
    const me = getActiveMember();
    const av = $('account-banner-avatar');
    av.textContent = initials(me.name);
    av.style.background = safeHexColor(me.avatar_color);
    $('account-banner-title').textContent = me.name;
    $('account-admin-badge').classList.toggle('hidden', !me.is_admin);
    $('account-banner-role').textContent = `${me.role || 'Band Member'} • Remembered on this device`;
    $('members-modal-heading').textContent = me.is_admin ? 'My Account & Band User Management (Admin)' : 'My Account';

    const adminSection = $('admin-users-section');
    if (!me.is_admin) {
      adminSection.classList.add('hidden');
      return;
    }
    adminSection.classList.remove('hidden');

    if ($('settings-band-name')) {
      $('settings-band-name').value = state.bandName || BRAND.defaultBandName || 'Open Songbook';
    }
    if ($('settings-emergency-pwd')) {
      $('settings-emergency-pwd').value = '';
      $('settings-emergency-pwd').placeholder = state.hasEmergencyPassword
        ? 'Configured (enter new password to rotate)'
        : 'Not set (optional offline stage unlock)';
    }
    if ($('settings-clear-emergency')) {
      $('settings-clear-emergency').checked = false;
    }
    $('settings-clear-emergency-wrap')?.classList.toggle('hidden', !state.hasEmergencyPassword);

    const listEl = $('admin-users-list');
    listEl.innerHTML = state.members.map(m => {
      const count = state.collectionCountByMemberId.get(m.id) || 0;
      const isSelf = m.id === me.id;
      const uname = m.username || firstName(m.name).toLowerCase();
      return `
        <div class="user-crud-row">
          <div class="user-crud-row-left">
            <span class="avatar-sm" style="width:34px;height:34px;font-size:13px;background:${safeHexColor(m.avatar_color)}">${escapeHtml(initials(m.name))}</span>
            <div>
              <div class="member-pick-name">
                ${escapeHtml(m.name)}
                ${m.is_admin ? '<span class="admin-pill" style="margin-left:5px">ADMIN</span>' : ''}
                ${m.is_ghost ? '<span class="ghost-pill" style="margin-left:5px" title="Hidden from regular band members">GHOST</span>' : ''}
                ${isSelf ? '<span style="font-size:11.5px;color:var(--accent-bright);margin-left:5px">(You)</span>' : ''}
              </div>
              <div class="member-pick-role">login: <strong>${escapeHtml(uname)}</strong> • ${count} songs • ${escapeHtml(m.role)}</div>
            </div>
          </div>
          <div class="user-crud-row-actions">
            <button type="button" class="pill-btn" style="height:30px;font-size:12px" data-edit-user="${escapeHtml(m.id)}">✎ Edit</button>
            ${!isSelf ? `<button type="button" class="pill-btn danger" style="height:30px;font-size:12px" data-delete-user="${escapeHtml(m.id)}">Remove</button>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function openUserCrudEditor(memberId = null) {
    const isCreate = !memberId;
    const target = memberId ? state.members.find(m => m.id === memberId) : null;
    const adminMode = isAdmin();

    $('user-crud-title').textContent = isCreate
      ? 'Add New Band User'
      : (target?.id === state.activeMemberId ? 'Edit My Profile & Password' : `Edit ${target?.name || 'User'}`);
    $('crud-user-id').value = target ? target.id : '';
    $('crud-user-name').value = target ? target.name : '';
    $('crud-user-username').value = target ? (target.username || firstName(target.name).toLowerCase()) : '';
    $('crud-user-role').value = target ? target.role : '';
    $('crud-user-color').value = target?.avatar_color || '#3b82f6';
    $('crud-user-password').value = '';
    $('crud-clear-password').checked = false;

    $('crud-pwd-label').textContent = isCreate
      ? 'Initial Password / PIN (or leave blank for user to set on first sign-in)'
      : 'New Password / PIN (leave blank to keep current)';

    $('crud-admin-field').classList.toggle('hidden', !adminMode);
    $('crud-user-admin').value = target?.is_admin ? '1' : (target?.is_ghost ? 'ghost' : '0');
    $('crud-reset-pwd-wrap').classList.toggle('hidden', !(adminMode && !isCreate && target?.has_password));

    $('form-user-crud').classList.remove('hidden');
  }

  function openShareSongModal(songId) {
    if (!ensureLoggedIn()) return;
    const song = state.songs.find(s => s.id === songId);
    if (!song) return;
    $('share-song-title').textContent = song.title;
    const admin = isAdmin();

    $('share-member-checkboxes').innerHTML = state.members.map(m => {
      const hasIt = Boolean(getMemberSong(m.id, song.id).in_collection);
      const isSelf = m.id === state.activeMemberId;
      // Standard members can ADD songs to other bandmates' lists, or toggle their own; only Admins can remove from others' lists
      const locked = hasIt && !isSelf && !admin;
      return `
        <label class="user-crud-row" style="cursor:${locked ? 'default' : 'pointer'}">
          <div class="user-crud-row-left">
            <input type="checkbox" name="share_member" value="${escapeHtml(m.id)}" ${hasIt ? 'checked' : ''} ${m.is_ghost ? 'data-is-ghost="1"' : ''} ${locked ? 'disabled data-locked="1"' : ''} />
            <span class="avatar-sm" style="width:28px;height:28px;font-size:11px;background:${safeHexColor(m.avatar_color)}">${escapeHtml(initials(m.name))}</span>
            <div>
              <div class="member-pick-name">${escapeHtml(m.name)} ${isSelf ? '(You)' : ''} ${m.is_ghost ? '<span class="ghost-pill" style="margin-left:4px">GHOST</span>' : ''}</div>
              <div class="member-pick-role">${locked ? 'Already in list' : escapeHtml(m.role)}</div>
            </div>
          </div>
        </label>
      `;
    }).join('');

    openModal('modal-share-song');
  }

  // Print Stage Floor Setlist (big stage-monitor font) OR Full Transposed Chord Packet
  function printActiveSetlist() {
    if (!state.filterMode.startsWith('setlist:')) return;
    const setlistId = state.filterMode.slice(8);
    const sl = state.setlists.find(x => x.id === setlistId);
    if (!sl) return;
    const songs = (sl.song_ids || []).map(id => state.songs.find(s => s.id === id)).filter(Boolean);
    if (!songs.length) {
      showToast('Add at least one song to this setlist before printing');
      return;
    }

    const otherBandmates = state.members.filter(m => m.id !== state.activeMemberId && !m.is_ghost);
    const rowsData = songs.map((song, idx) => {
      const ms = getMemberSong(state.activeMemberId, song.id);
      const transpose = Number(ms.transpose || 0);
      const hasMyExplicitCapo = ms.capo_override !== null && ms.capo_override !== undefined;
      const capo = hasMyExplicitCapo
        ? Number(ms.capo_override)
        : Number(song.capo || 0);
      const preferFlats = window.ChordEngine.shouldPreferFlats(song.original_key, transpose, ms.prefer_flats);
      const parsed = window.ChordEngine.parseSongContent(song.content, {
        transpose,
        preferFlats,
        originalKey: song.original_key
      });

      const baseKey = song.original_key || parsed.uniqueChords[0] || '';
      const meCustomizedOrHolds = Boolean(ms.in_collection || transpose !== 0 || hasMyExplicitCapo);
      let concertKey = baseKey
        ? window.ChordEngine.computeConcertKey(baseKey, transpose, capo, ms.prefer_flats)
        : '';

      // If printing user doesn't hold or customize this song, check if the bandmate(s) who hold it play it in a shared transposed/capo concert key
      if (!meCustomizedOrHolds && baseKey) {
        const holders = getMembersWithSong(song.id).filter(m => !m.is_ghost);
        if (holders.length > 0) {
          const holderConcertKeys = new Set(holders.map(h => {
            const hMs = getMemberSong(h.id, song.id);
            const hTr = Number(hMs.transpose || 0);
            const hCapo = (hMs.capo_override !== null && hMs.capo_override !== undefined)
              ? Number(hMs.capo_override)
              : Number(song.capo || 0);
            return window.ChordEngine.computeConcertKey(baseKey, hTr, hCapo, hMs.prefer_flats);
          }).filter(Boolean));
          if (holderConcertKeys.size === 1) {
            concertKey = [...holderConcertKeys][0];
          }
        }
      }

      // Note any other non-ghost bandmates who use a capo (or explicit No Capo override) on this song
      const otherCapoEntries = [];
      for (const m of otherBandmates) {
        const bMs = state.memberSongsMap.get(`${m.id}::${song.id}`);
        if (!bMs) continue;
        const bHasExplicitCapo = bMs.capo_override !== null && bMs.capo_override !== undefined;
        const bCapo = bHasExplicitCapo ? Number(bMs.capo_override) : Number(song.capo || 0);
        const bTr = Number(bMs.transpose || 0);
        const bShapesKey = baseKey
          ? window.ChordEngine.transposeChord(baseKey, bTr, window.ChordEngine.shouldPreferFlats(baseKey, bTr, bMs.prefer_flats))
          : '';
        if (bCapo > 0 && (bMs.in_collection || bHasExplicitCapo)) {
          otherCapoEntries.push(`${firstName(m.name)}: Capo ${bCapo}${bShapesKey ? ` (${bShapesKey} shapes)` : ''}`);
        } else if (bHasExplicitCapo && bCapo === 0 && Number(song.capo || 0) > 0 && bMs.in_collection) {
          otherCapoEntries.push(`${firstName(m.name)}: No Capo${bShapesKey ? ` (${bShapesKey})` : ''}`);
        }
      }

      const fingerings = window.ChordEngine.extractStoredFingerings
        ? window.ChordEngine.extractStoredFingerings(song.content)
        : [];

      const sheetHtml = parsed.blocks.map(b => {
        if (b.type === 'spacer') return '<div class="p-spacer"></div>';
        if (b.type === 'section') return `<div class="p-sec">${escapeHtml(b.label)}</div>`;
        if (b.type === 'tab') return `<pre class="p-tab">${b.lines.map(l => escapeHtml(typeof l === 'string' ? l : (l?.clean ?? ''))).join('\n')}</pre>`;
        if (b.type === 'chords') {
          return `<div class="p-chords">${b.chordSegments.map(s => escapeHtml(s.value)).join('')}</div>`;
        }
        if (b.type === 'pair') {
          return `<div class="p-pair"><div class="p-chords">${b.chordSegments.map(s => escapeHtml(s.value)).join('')}</div><div class="p-lyric">${escapeHtml(b.lyric)}</div></div>`;
        }
        return `<div class="p-lyric">${escapeHtml(b.text)}</div>`;
      }).join('');

      return {
        num: idx + 1,
        title: song.title,
        artist: song.artist || '',
        concertKey,
        fingerings,
        otherCaposText: otherCapoEntries.join(' • '),
        tempo: song.tempo || 0,
        notes: ms.personal_notes || '',
        sheetHtml
      };
    });

    const floorRowsHtml = rowsData.map(r => {
      const fingHtml = r.fingerings.length > 0
        ? `<div class="t-fing"><span class="t-fing-label">Fingerings:</span> ${r.fingerings.map(f => `<span class="f-chip">${escapeHtml(f.text)}</span>`).join(' ')}</div>`
        : '';
      const otherCapoHtml = r.otherCaposText
        ? `<div class="t-capo">${escapeHtml(r.otherCaposText)}</div>`
        : '';
      return `
        <tr>
          <td class="c-num">${r.num}.</td>
          <td class="c-title">
            <div class="t-main">${escapeHtml(r.title)}</div>
            ${r.artist ? `<div class="t-sub">${escapeHtml(r.artist)}</div>` : ''}
            ${fingHtml}
            ${otherCapoHtml}
            ${r.notes ? `<div class="t-note">★ ${escapeHtml(r.notes)}</div>` : ''}
          </td>
          <td class="c-key">${r.concertKey ? `Key: ${escapeHtml(r.concertKey)}` : '—'}</td>
        </tr>
      `;
    }).join('');

    const packetPagesHtml = rowsData.map((r, i) => `
      <section class="packet-song ${i > 0 ? 'page-break' : ''}">
        <div class="packet-head">
          <div>
            <h2>${r.num}. ${escapeHtml(r.title)}</h2>
            ${r.artist ? `<div class="packet-artist">${escapeHtml(r.artist)}</div>` : ''}
          </div>
          <div class="packet-badges">
            ${r.concertKey ? `<span class="p-badge">Key: ${escapeHtml(r.concertKey)}</span>` : ''}
            ${r.tempo > 0 ? `<span class="p-badge">${r.tempo} BPM</span>` : ''}
          </div>
        </div>
        ${r.fingerings.length > 0 ? `<div class="packet-notes">Fingerings: ${escapeHtml(r.fingerings.map(f => f.text).join(' • '))}</div>` : ''}
        ${r.otherCaposText ? `<div class="packet-notes">${escapeHtml(r.otherCaposText)}</div>` : ''}
        ${r.notes ? `<div class="packet-notes">Notes: ${escapeHtml(r.notes)}</div>` : ''}
        <div class="packet-sheet">${r.sheetHtml}</div>
      </section>
    `).join('');

    const dateLabel = sl.gig_date ? ` • ${escapeHtml(sl.gig_date)}` : '';
    const htmlDoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(sl.name)} — ${escapeHtml(state.bandName)} Setlist</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; background: #f1f5f9; }
    .toolbar { position: sticky; top: 0; z-index: 10; background: #0b1120; color: #f8fafc; padding: 12px 20px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; border-bottom: 2px solid #f59e0b; }
    .t-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .btn { height: 36px; padding: 0 15px; border-radius: 999px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; font-weight: 700; font-size: 13.5px; cursor: pointer; }
    .btn.active { border-color: #f59e0b; color: #fbbf24; background: rgba(245,158,11,0.16); }
    .btn.primary { background: #f59e0b; border-color: #f59e0b; color: #0b1120; }
    .sheet-wrap { max-width: 860px; margin: 22px auto; background: #fff; padding: 32px 36px; border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.08); }
    .hidden { display: none !important; }
    .floor-header { border-bottom: 3px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
    .floor-band { font-size: 13px; font-weight: 900; letter-spacing: 0.12em; text-transform: uppercase; color: #475569; }
    .floor-title { margin: 2px 0 0; font-size: 30px; font-weight: 900; letter-spacing: -0.02em; }
    .floor-meta { font-size: 13.5px; font-weight: 700; color: #475569; text-align: right; }
    table.floor-table { width: 100%; border-collapse: collapse; }
    .floor-table td { padding: 10px 6px; border-bottom: 1.5px solid #cbd5e1; vertical-align: top; }
    .c-num { width: 46px; font-size: 22px; font-weight: 900; color: #334155; }
    .t-main { font-size: 23px; font-weight: 800; line-height: 1.2; }
    .t-sub { font-size: 13.5px; color: #475569; font-weight: 600; margin-top: 2px; }
    .t-fing { font-size: 12.5px; color: #0f172a; font-weight: 700; margin-top: 5px; display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
    .t-fing-label { color: #475569; font-weight: 800; text-transform: uppercase; font-size: 11px; letter-spacing: 0.04em; }
    .f-chip { font-family: "JetBrains Mono", Consolas, Menlo, monospace; font-size: 12.5px; font-weight: 700; padding: 1px 6px; border: 1px solid #94a3b8; border-radius: 4px; background: #f8fafc; color: #0f172a; }
    .t-capo { font-size: 13px; color: #1e3a8a; font-weight: 700; margin-top: 4px; }
    .t-note { font-size: 13px; color: #b45309; font-weight: 700; margin-top: 3px; }
    .c-key { text-align: right; white-space: nowrap; font-size: 19px; font-weight: 900; color: #0f172a; padding-left: 14px; }
    .packet-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
    .packet-head h2 { margin: 0; font-size: 22px; }
    .packet-artist { font-size: 14px; color: #475569; font-weight: 600; }
    .packet-badges { display: flex; gap: 6px; flex-wrap: wrap; }
    .p-badge { padding: 3px 9px; border-radius: 6px; border: 1.5px solid #0f172a; font-size: 13px; font-weight: 800; }
    .packet-notes { margin-bottom: 10px; padding: 6px 10px; border-left: 3px solid #d97706; background: #fef3c7; font-size: 13px; font-weight: 600; }
    .packet-sheet { font-family: "JetBrains Mono", Consolas, Menlo, monospace; font-size: 13.5px; line-height: 1.38; }
    .p-sec { margin: 12px 0 4px; font-family: sans-serif; font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: #334155; }
    .p-pair { margin-bottom: 4px; break-inside: avoid; }
    .p-chords { white-space: pre; font-weight: 800; color: #b45309; }
    .p-lyric { white-space: pre-wrap; color: #0f172a; }
    .p-spacer { height: 10px; }
    .p-tab { margin: 8px 0; padding: 8px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 12px; overflow-x: auto; }
    .packet-song + .packet-song { margin-top: 36px; padding-top: 24px; border-top: 2px dashed #cbd5e1; }
    @media print {
      body { background: #fff; }
      .no-print { display: none !important; }
      .sheet-wrap { margin: 0; padding: 6px 10px; box-shadow: none; max-width: 100%; }
      .packet-song.page-break { page-break-before: always; border-top: none; padding-top: 0; margin-top: 0; }
      .p-chords { color: #000 !important; }
    }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <div class="t-group">
      <button type="button" id="btn-close-print" class="btn">← Close</button>
      <strong style="margin-left:4px;margin-right:6px">Print Format:</strong>
      <button type="button" id="btn-mode-floor" class="btn active">📋 1-Page Stage Floor Sheet</button>
      <button type="button" id="btn-mode-packet" class="btn">📖 Full Chords &amp; Lyrics Packet (${songs.length} songs)</button>
    </div>
    <div class="t-group">
      <button type="button" id="btn-print-now" class="btn primary">🖨 Print / Save as PDF</button>
    </div>
  </div>

  <div class="sheet-wrap">
    <div id="view-floor">
      <div class="floor-header">
        <div>
          <div class="floor-band">${escapeHtml(state.bandName)} • Stage Setlist</div>
          <h1 class="floor-title">${escapeHtml(sl.name)}</h1>
        </div>
        <div class="floor-meta">
          ${songs.length} Songs${dateLabel}<br />
          Actual Keys Played
        </div>
      </div>
      <table class="floor-table">${floorRowsHtml}</table>
    </div>

    <div id="view-packet" class="hidden">
      ${packetPagesHtml}
    </div>
  </div>
</body>
</html>`;

    const win = window.open('', '_blank');
    if (!win) {
      showToast('Allow pop-ups for this site to open the Print Setlist preview');
      return;
    }
    win.document.open();
    win.document.write(htmlDoc);
    win.document.close();

    const setPrintMode = (m) => {
      win.document.getElementById('view-floor')?.classList.toggle('hidden', m !== 'floor');
      win.document.getElementById('view-packet')?.classList.toggle('hidden', m !== 'packet');
      win.document.getElementById('btn-mode-floor')?.classList.toggle('active', m === 'floor');
      win.document.getElementById('btn-mode-packet')?.classList.toggle('active', m === 'packet');
    };
    win.document.getElementById('btn-mode-floor')?.addEventListener('click', () => setPrintMode('floor'));
    win.document.getElementById('btn-mode-packet')?.addEventListener('click', () => setPrintMode('packet'));
    win.document.getElementById('btn-print-now')?.addEventListener('click', () => win.print());
    win.document.getElementById('btn-close-print')?.addEventListener('click', () => win.close());
  }

  // Reusable Touch + Mouse Pointer Drag-and-Drop Vertical Sorter
  // Shows a floating lifted card following finger/mouse + a live physical glowing Drop Zone slot!
  function attachVerticalDragReorder(containerEl, handleSelector, rowSelector, onReorder) {
    if (!containerEl) return;
    let dragState = null;

    const cleanupDrag = () => {
      if (!dragState) return;
      if (dragState.autoScrollRaf) cancelAnimationFrame(dragState.autoScrollRaf);
      if (dragState.floatingEl) dragState.floatingEl.remove();
      if (dragState.placeholderEl) dragState.placeholderEl.remove();
      if (dragState.sourceRow) dragState.sourceRow.classList.remove('drag-source-hidden');
      containerEl.classList.remove('drag-active-list');
      dragState = null;
    };

    const updateDropSlot = (clientY) => {
      if (!dragState) return;
      const { otherRows, placeholderEl, posBadgeEl, slotLabelEl, fromIdx, titleText } = dragState;
      let insertIdx = otherRows.length;
      for (let i = 0; i < otherRows.length; i++) {
        const rect = otherRows[i].getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
          insertIdx = i;
          break;
        }
      }

      if (insertIdx !== dragState.insertIdx) {
        dragState.insertIdx = insertIdx;
        const refNode = insertIdx < otherRows.length ? otherRows[insertIdx] : null;
        containerEl.insertBefore(placeholderEl, refNode);
      }

      const posLabel = insertIdx === fromIdx
        ? `Keep at #${insertIdx + 1}`
        : `Move #${fromIdx + 1} → #${insertIdx + 1}`;
      if (posBadgeEl) posBadgeEl.textContent = posLabel;
      if (slotLabelEl) {
        slotLabelEl.textContent = insertIdx === fromIdx
          ? `● Current spot (#${insertIdx + 1}) — drag up or down`
          : `▼ Drop “${titleText}” here at #${insertIdx + 1}`;
      }
    };

    containerEl.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const handle = e.target.closest(handleSelector);
      if (!handle || !containerEl.contains(handle)) return;
      const row = handle.closest(rowSelector);
      if (!row) return;
      const rows = Array.from(containerEl.querySelectorAll(rowSelector));
      const fromIdx = rows.indexOf(row);
      if (fromIdx < 0 || rows.length < 2) return;

      e.preventDefault();
      e.stopPropagation();
      cleanupDrag();
      try { containerEl.setPointerCapture(e.pointerId); } catch {}

      const rowRect = row.getBoundingClientRect();
      const rawTitle = (
        row.querySelector('.song-card-title')?.textContent ||
        row.querySelector('strong')?.textContent ||
        'Song'
      ).replace(/^\s*\d+\.\s*/, '').trim();
      const titleText = rawTitle.length > 34 ? `${rawTitle.slice(0, 32)}…` : rawTitle;

      // 1. Create physical glowing Drop Zone slot in the list where the song will land
      const placeholderEl = document.createElement('div');
      placeholderEl.className = 'drag-drop-slot';
      placeholderEl.style.height = `${Math.max(38, Math.round(rowRect.height))}px`;
      const slotLabelEl = document.createElement('span');
      slotLabelEl.className = 'drag-slot-pill';
      slotLabelEl.textContent = `● Current spot (#${fromIdx + 1}) — drag up or down`;
      placeholderEl.appendChild(slotLabelEl);

      // 2. Create lifted floating card that tracks finger / mouse
      const floatingEl = document.createElement('div');
      floatingEl.className = 'drag-floating-clone';
      floatingEl.style.left = `${Math.round(rowRect.left)}px`;
      floatingEl.style.top = `${Math.round(rowRect.top)}px`;
      floatingEl.style.width = `${Math.round(rowRect.width)}px`;
      floatingEl.innerHTML = `
        <div class="drag-clone-title">
          <span class="drag-clone-grip">⠿</span>
          <span>${escapeHtml(rawTitle)}</span>
        </div>
        <span class="drag-pos-badge">Keep at #${fromIdx + 1}</span>
      `;
      const posBadgeEl = floatingEl.querySelector('.drag-pos-badge');
      document.body.appendChild(floatingEl);

      // Insert placeholder right before hiding original row so surrounding items don't jump
      containerEl.insertBefore(placeholderEl, row);
      row.classList.add('drag-source-hidden');
      containerEl.classList.add('drag-active-list');

      const scrollParent = containerEl.scrollHeight > containerEl.clientHeight + 8
        ? containerEl
        : containerEl.closest('.library-view, .modal-body');

      dragState = {
        pointerId: e.pointerId,
        sourceRow: row,
        otherRows: rows.filter(r => r !== row),
        fromIdx,
        insertIdx: fromIdx,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
        titleText,
        floatingEl,
        posBadgeEl,
        placeholderEl,
        slotLabelEl,
        scrollParent,
        autoScrollRaf: null
      };

      // Continuous edge auto-scroll loop when holding near top/bottom of long setlists
      const edgeScrollTick = () => {
        if (!dragState) return;
        const sp = dragState.scrollParent;
        if (sp && dragState.moved) {
          const pr = sp.getBoundingClientRect();
          const edgeZone = 58;
          let delta = 0;
          if (dragState.lastY < pr.top + edgeZone) {
            delta = -Math.ceil(((pr.top + edgeZone - dragState.lastY) / edgeZone) * 11);
          } else if (dragState.lastY > pr.bottom - edgeZone) {
            delta = Math.ceil(((dragState.lastY - (pr.bottom - edgeZone)) / edgeZone) * 11);
          }
          if (delta !== 0) {
            const prevTop = sp.scrollTop;
            sp.scrollTop += delta;
            if (sp.scrollTop !== prevTop) {
              updateDropSlot(dragState.lastY);
            }
          }
        }
        dragState.autoScrollRaf = requestAnimationFrame(edgeScrollTick);
      };
      dragState.autoScrollRaf = requestAnimationFrame(edgeScrollTick);
    });

    containerEl.addEventListener('pointermove', (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      e.preventDefault();
      const dx = (e.clientX - dragState.startX) * 0.12;
      const dy = e.clientY - dragState.startY;
      if (Math.abs(dy) > 2 || Math.abs(e.clientX - dragState.startX) > 2) {
        dragState.moved = true;
      }
      dragState.lastX = e.clientX;
      dragState.lastY = e.clientY;
      dragState.floatingEl.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(1.015)`;
      updateDropSlot(e.clientY);
    });

    const finishDrag = async (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      try { containerEl.releasePointerCapture(e.pointerId); } catch {}
      const { fromIdx, insertIdx, moved } = dragState;
      cleanupDrag();
      containerEl._justDraggedUntil = Date.now() + 280;
      if (!moved || insertIdx === fromIdx) return;

      const flashLanded = () => {
        const landedRow = containerEl.querySelectorAll(rowSelector)[insertIdx];
        if (landedRow) {
          landedRow.classList.remove('just-dropped-flash');
          void landedRow.offsetWidth;
          landedRow.classList.add('just-dropped-flash');
        }
      };

      const reorderPromise = onReorder(fromIdx, insertIdx);
      flashLanded();
      await reorderPromise;
      flashLanded();
    };

    containerEl.addEventListener('pointerup', finishDrag);
    containerEl.addEventListener('pointercancel', cleanupDrag);
  }

  async function persistSetlist(payload) {
    const isExisting = state.setlists.some(x => x.id === payload.id);
    await window.OfflineDB.putLocalSetlist(payload);
    const applyInMemorySetlist = (sl) => {
      const idx = state.setlists.findIndex(x => x.id === sl.id);
      if (idx >= 0) state.setlists[idx] = sl;
      else state.setlists.unshift(sl);
      state.setlists.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
    };
    applyInMemorySetlist(payload);

    if (navigator.onLine) {
      try {
        const res = await authFetch(isExisting ? `/api/setlists/${encodeURIComponent(payload.id)}` : '/api/setlists', {
          method: isExisting ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data && data.setlist) {
          await window.OfflineDB.putLocalSetlist(data.setlist);
          applyInMemorySetlist(data.setlist);
        }
        renderSidebar();
        return;
      } catch {
        // Queue for offline sync below
      }
    }
    await window.OfflineDB.queueOutbox({ type: 'upsert_setlist', payload });
    state.pendingCount++;
    updateSyncBadge();
    renderSidebar();
  }

  async function duplicateSetlist(sourceSetlistId, songIdsOverride = null) {
    if (!ensureLoggedIn()) return;
    const sl = state.setlists.find(x => x.id === sourceSetlistId);
    if (!sl) return;
    const ghostMode = Boolean(state.authMember?.is_ghost);
    const is_shared = ghostMode ? false : Boolean(sl.is_shared);
    const newId = `set_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const copy = {
      id: newId,
      name: `${sl.name} (Copy)`,
      is_shared,
      owner_id: is_shared ? 'band' : state.activeMemberId,
      gig_date: sl.gig_date || '',
      notes: sl.notes || '',
      song_ids: [...(songIdsOverride || sl.song_ids || [])],
      deleted: false,
      updated_at: Date.now()
    };
    await persistSetlist(copy);
    state.filterMode = `setlist:${newId}`;
    renderSidebar();
    renderLibrary();
    openSetlistModal(newId);
    showToast(`Duplicated setlist as "${copy.name}"`);
  }

  // Setlist Editor Modal
  function openSetlistModal(setlistId = null) {
    const sl = setlistId ? state.setlists.find(x => x.id === setlistId) : null;
    const ghostMode = Boolean(state.authMember?.is_ghost);
    if (ghostMode && sl && sl.owner_id !== state.activeMemberId) {
      showToast('Shared band setlists are read-only — tap ⧉ Duplicate to rework your own personal copy!');
      return;
    }
    $('setlist-modal-title').textContent = sl ? 'Edit Setlist' : (ghostMode ? 'Create Personal Setlist' : 'Create Setlist');
    $('edit-setlist-id').value = sl ? sl.id : '';
    $('edit-setlist-name').value = sl ? sl.name : '';
    $('edit-setlist-shared').value = ghostMode ? '0' : (sl ? (sl.is_shared ? '1' : '0') : '1');
    $('edit-setlist-shared').disabled = ghostMode;
    $('edit-setlist-date').value = sl ? (sl.gig_date || '') : '';
    $('setlist-song-filter').value = '';
    $('btn-delete-setlist').classList.toggle('hidden', !sl);
    $('btn-modal-dup-setlist')?.classList.toggle('hidden', !sl);

    state.editingSetlistSongIds = sl ? [...(sl.song_ids || [])] : [];
    state.setlistAvailLimit = 80;
    renderSetlistBuilder();
    setlistEditorInitialSig = computeSetlistEditorSig();
    openModal('modal-setlist');
  }

  // Quick 1-Tap Add Song to Setlist Modal
  function openQuickSetlistModal(songId) {
    if (!ensureLoggedIn()) return;
    const song = state.songById.get(songId);
    if (!song) return;
    $('quick-setlist-song-title').textContent = song.title;
    renderQuickSetlistList(songId);
    openModal('modal-quick-setlist');
  }

  function renderQuickSetlistList(songId) {
    const ghostMode = Boolean(state.authMember?.is_ghost);
    const editable = state.setlists.filter(sl =>
      ghostMode ? sl.owner_id === state.activeMemberId : (sl.is_shared || sl.owner_id === state.activeMemberId)
    );
    const listEl = $('quick-setlist-list');
    if (!editable.length) {
      listEl.innerHTML = `<div class="ug-search-placeholder" style="padding:18px">No editable setlists yet — tap <strong>+ Create New Setlist</strong> below!</div>`;
      return;
    }
    listEl.innerHTML = editable.map(sl => {
      const ids = sl.song_ids || [];
      const inSet = ids.includes(songId);
      const validCount = ids.filter(id => state.songById.has(id)).length;
      const icon = sl.is_shared ? '☷' : '🔒';
      return `
        <div class="user-crud-row">
          <div class="user-crud-row-left">
            <div>
              <div class="member-pick-name">${icon} ${escapeHtml(sl.name)}</div>
              <div class="member-pick-role">${validCount} song${validCount === 1 ? '' : 's'}${sl.gig_date ? ` • ${escapeHtml(sl.gig_date)}` : ''}</div>
            </div>
          </div>
          <button type="button" class="pill-btn ${inSet ? 'accent-outline' : 'primary'}" style="height:32px;font-size:12.5px" data-quick-toggle-setlist="${escapeHtml(sl.id)}">
            ${inSet ? '✓ In Setlist' : '+ Add'}
          </button>
        </div>
      `;
    }).join('');
  }

  function renderSetlistBuilder() {
    const q = ($('setlist-song-filter').value || '').trim().toLowerCase();
    const myCount = state.collectionCountByMemberId.get(state.activeMemberId) || 0;
    document.querySelectorAll('#setlist-avail-scope [data-setlist-scope]').forEach(btn => {
      const sc = btn.getAttribute('data-setlist-scope');
      btn.classList.toggle('active', sc === state.setlistBuilderScope);
      btn.textContent = sc === 'mine' ? `My Songs (${myCount})` : `All Band (${state.songs.length})`;
    });

    const chosenSet = new Set(state.editingSetlistSongIds);
    const avail = state.songs.filter(s => {
      if (state.setlistBuilderScope === 'mine' && !getMemberSong(state.activeMemberId, s.id).in_collection) {
        return false;
      }
      if (!q) return true;
      ensureSongIndex(s);
      return s._titleLower.includes(q) || s._artistLower.includes(q);
    });

    const ownerSummary = (s) => {
      const { owners } = getSongCollectionOwners(s);
      if (!owners.length) return '';
      const names = owners.slice(0, 2).map(m => firstName(m.name)).join(', ');
      return owners.length > 2 ? `${names} +${owners.length - 2}` : names;
    };

    const limit = state.setlistAvailLimit || 80;
    const visibleAvail = avail.slice(0, limit);
    const hasMoreAvail = avail.length > limit;

    $('setlist-available-songs').innerHTML = avail.length === 0
      ? `<div style="padding:16px;text-align:center;color:var(--text-dim);font-size:12.5px">No matching songs in ${state.setlistBuilderScope === 'mine' ? 'My Songs — switch to All Band' : 'catalog'}</div>`
      : visibleAvail.map(s => {
          const own = ownerSummary(s);
          const alreadyIn = chosenSet.has(s.id);
          return `
            <div class="builder-row">
              <span class="builder-row-text">
                <strong>${escapeHtml(s.title)}</strong>
                <small style="color:var(--text-muted)">${escapeHtml(s.artist)}</small>
                ${own ? `<span class="builder-owner-tag">• ${escapeHtml(own)}</span>` : ''}
              </span>
              ${alreadyIn
                ? `<span class="cluster-btn added-pill">✓ In Set</span>`
                : `<button type="button" class="cluster-btn" data-add-to-setlist="${escapeHtml(s.id)}">+ Add</button>`}
            </div>
          `;
        }).join('') + (hasMoreAvail
          ? `<div style="padding:10px;text-align:center"><button type="button" class="pill-btn" data-more-avail="1">Show More (${avail.length - limit} remaining)</button></div>`
          : '');

    const chosenSongs = state.editingSetlistSongIds
      .map(id => state.songById.get(id))
      .filter(Boolean);
    $('setlist-selected-count').textContent = String(chosenSongs.length);

    $('setlist-chosen-songs').innerHTML = chosenSongs.map((s, idx) => {
      const own = ownerSummary(s);
      return `
        <div class="builder-row" data-chosen-idx="${idx}">
          <div class="builder-row-left">
            <span class="drag-handle" title="Drag to reorder" aria-label="Drag to reorder">⠿</span>
            <span class="builder-row-text">
              ${idx + 1}. <strong>${escapeHtml(s.title)}</strong>
              ${own ? `<span class="builder-owner-tag">• ${escapeHtml(own)}</span>` : ''}
            </span>
          </div>
          <div class="builder-row-btns">
            <button type="button" class="cluster-btn" data-move-set-up="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
            <button type="button" class="cluster-btn" data-move-set-down="${idx}" ${idx === chosenSongs.length - 1 ? 'disabled' : ''}>↓</button>
            <button type="button" class="cluster-btn" data-remove-set-idx="${idx}">×</button>
          </div>
        </div>
      `;
    }).join('');
  }

  // Handle Ultimate Guitar / PDF / JSON / Text files dropped or picked (zero PDF files stored!)
  async function handleImportedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const statusEl = $('import-preview-status');
    statusEl.classList.remove('hidden');
    statusEl.textContent = `Parsing ${files.length} file(s)...`;

    const extracted = [];
    const errors = [];
    let pdfCount = 0;
    let serverImportedPdfs = 0;

    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      const lower = file.name.toLowerCase();
      try {
        if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
          pdfCount++;
          statusEl.textContent = `Extracting chords & lyrics from PDF ${idx + 1} / ${files.length}: “${file.name}” (PDF auto-discarded after parse)...`;
          if (window.PdfSongParser) {
            try {
              const pdfSong = await window.PdfSongParser.parsePdfFileInBrowser(file);
              extracted.push(pdfSong);
              continue;
            } catch (browserPdfErr) {
              // Fallback to stateless server PDF/OCR parser (handles outlined UG "Download PDF" files, scanned sheets & restricted mobile WebViews)
              if (!navigator.onLine) throw browserPdfErr;
              if (/No selectable text/i.test(String(browserPdfErr?.message || ''))) {
                statusEl.textContent = `Running optical chord & lyric scan on PDF ${idx + 1} / ${files.length}: “${file.name}” (outlined UG / scanned PDF)...`;
              }
            }
          }
          const dupMode = $('import-dup-mode')?.value || 'collection';
          const rawBytes = await file.arrayBuffer();
          const res = await authFetch(
            `/api/songs/import-pdf?filename=${encodeURIComponent(file.name)}&duplicate_mode=${encodeURIComponent(dupMode)}&member_id=${encodeURIComponent(state.activeMemberId)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/pdf' },
              body: rawBytes
            }
          );
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
          serverImportedPdfs++;
          if (idx === files.length - 1) {
            await window.OfflineDB.applyServerSnapshot(data, true);
            const local = await window.OfflineDB.loadLocalState();
            hydrateState(local);
          }
          continue;
        }

        const text = await file.text();
        if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          extracted.push(...window.ChordEngine.parseUGHtml(text));
        } else if (lower.endsWith('.json')) {
          let parsedBackup = null;
          try { parsedBackup = JSON.parse(text); } catch {}
          if (
            parsedBackup &&
            typeof parsedBackup === 'object' &&
            !Array.isArray(parsedBackup) &&
            Array.isArray(parsedBackup.songs) &&
            (typeof parsedBackup.app === 'string' || Array.isArray(parsedBackup.setlists) || Array.isArray(parsedBackup.memberSongs))
          ) {
            statusEl.textContent = `Restoring full Songbook backup “${file.name}” (songs, riff tabs, setlists & personal keys/notes)...`;
            const dupMode = $('import-dup-mode')?.value || 'collection';
            const res = await authFetch('/api/backup/restore', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...parsedBackup, duplicate_mode: dupMode })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || `Restore failed (HTTP ${res.status})`);
            await window.OfflineDB.applyServerSnapshot(data, true);
            const local = await window.OfflineDB.loadLocalState();
            hydrateState(local);
            const songTotal = (data.created || 0) + (data.updated || 0) + (data.linked || 0);
            statusEl.textContent = `Restored Songbook backup: ${songTotal} song(s) (${data.created || 0} new, ${data.updated || 0} updated, ${data.linked || 0} linked), ${data.setlistsRestored || 0} setlist(s), and ${data.memberPrefsRestored || 0} personal key/note record(s)!`;
            showToast(`Restored backup (${songTotal} songs, ${data.setlistsRestored || 0} setlists)`);
            continue;
          }
          extracted.push(...window.ChordEngine.parseImportedJson(text));
        } else {
          // Plain text / ChordPro .txt / .cho / .pro file
          const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
          extracted.push({
            title: baseTitle || 'Imported Song',
            artist: '',
            original_key: window.ChordEngine.detectPlayedKey(text, '', 0),
            content: text
          });
        }
      } catch (err) {
        errors.push(`${file.name}: ${err.message}`);
      }
    }

    if (extracted.length === 0 && serverImportedPdfs > 0) {
      await triggerSync(true);
      const errNote = errors.length ? ` (${errors.length} skipped: ${errors.slice(0, 3).join(' | ')})` : '';
      statusEl.textContent = `Done! Extracted & imported ${serverImportedPdfs} PDF song(s) — raw PDF files automatically discarded.${errNote}`;
      showToast(`Imported ${serverImportedPdfs} PDF song(s)!`);
      return;
    }

    if (extracted.length === 0) {
      if (!statusEl.textContent.startsWith('Restored Songbook backup:')) {
        statusEl.textContent = errors.join(' | ') || 'No valid songs found in selected file(s).';
      }
      return;
    }

    await runChunkedBulkImport(extracted);
    if (pdfCount > 0) {
      const cleanupNote = document.createElement('div');
      cleanupNote.style.cssText = 'margin-top:6px;font-size:12px;color:var(--success)';
      cleanupNote.textContent = `✓ Extracted ${pdfCount - errors.length} PDF song sheet(s) & discarded raw PDF file(s) — 0 bytes of PDF bloat kept.`;
      statusEl.appendChild(cleanupNote);
    }
    if (errors.length > 0) {
      const errDiv = document.createElement('div');
      errDiv.style.cssText = 'margin-top:6px;font-size:12px;color:var(--text-muted)';
      errDiv.textContent = `Skipped (${errors.length}): ${errors.slice(0, 4).join(' | ')}`;
      statusEl.appendChild(errDiv);
    }
  }

  async function runChunkedBulkImport(itemsToImport) {
    const statusEl = $('import-preview-status');
    statusEl.classList.remove('hidden');
    const duplicate_mode = $('import-dup-mode').value;
    const memberName = firstName(getActiveMember().name);

    // Split into already-cached URLs in band DB (instant 0ms link!) vs new remote UG fetches (gentle 4-song batches)
    const knownUrls = new Set(state.songs.map(s => s.source_url).filter(Boolean));
    const fastItems = [];
    const remoteItems = [];
    for (const it of itemsToImport) {
      const hasBody = Boolean(it.content && String(it.content).trim());
      if (hasBody || (duplicate_mode === 'collection' && it.source_url && knownUrls.has(it.source_url))) {
        fastItems.push(it);
      } else {
        remoteItems.push(it);
      }
    }

    const totalGoal = itemsToImport.length;
    let processed = 0;
    let totalImported = 0;
    let totalCreated = 0;
    let totalLinked = 0;
    let totalUpdated = 0;
    let totalTransposed = 0;
    const failedItems = [];

    const renderProgress = (headline) => {
      const pct = Math.min(100, Math.round((processed / Math.max(1, totalGoal)) * 100));
      statusEl.innerHTML = `
        <div>${escapeHtml(headline)}</div>
        <div class="import-progress-track"><div class="import-progress-fill" style="width:${pct}%"></div></div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:4px">${processed} / ${totalGoal} processed (${pct}%) • ${totalCreated} new • ${totalLinked} linked</div>
      `;
    };

    try {
      // Phase 1: Instant batches of 50 for local / already-known songs
      for (let i = 0; i < fastItems.length; i += 50) {
        const batch = fastItems.slice(i, i + 50);
        renderProgress(`Linking existing / local songs into ${memberName}'s collection...`);
        const res = await authFetch('/api/songs/bulk-import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ member_id: state.activeMemberId, duplicate_mode, songs: batch })
        });
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const data = await res.json();
        processed += batch.length;
        totalImported += data.total || 0;
        totalCreated += data.created || 0;
        totalLinked += data.linked || 0;
        totalUpdated += data.updated || 0;
        totalTransposed += data.transposedCount || 0;
        if (Array.isArray(data.failedItems)) failedItems.push(...data.failedItems);
      }

      // Phase 2: Gentle batches of 4 for remote Ultimate Guitar fetches (prevents Cloudflare burst blocks!)
      const REMOTE_BATCH = 4;
      for (let i = 0; i < remoteItems.length; i += REMOTE_BATCH) {
        const batch = remoteItems.slice(i, i + REMOTE_BATCH);
        const sampleTitle = batch[0]?.title || 'songs';
        renderProgress(`Fetching from Ultimate Guitar into ${memberName}'s collection: "${sampleTitle}"...`);
        const res = await authFetch('/api/songs/bulk-import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ member_id: state.activeMemberId, duplicate_mode, songs: batch })
        });
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const data = await res.json();
        processed += batch.length;
        totalImported += data.total || 0;
        totalCreated += data.created || 0;
        totalLinked += data.linked || 0;
        totalUpdated += data.updated || 0;
        totalTransposed += data.transposedCount || 0;
        if (Array.isArray(data.failedItems)) failedItems.push(...data.failedItems);

        if (i + REMOTE_BATCH >= remoteItems.length || ((i / REMOTE_BATCH) % 5 === 4)) {
          await window.OfflineDB.applyServerSnapshot(data, true);
          const local = await window.OfflineDB.loadLocalState();
          hydrateState(local);
        }
      }

      await triggerSync(true);

      let failHtml = '';
      if (failedItems.length > 0) {
        const retryable = failedItems.filter(f => /Rate-limited|Timeout|Network|HTTP 5/i.test(f.reason || ''));
        const summary = failedItems.slice(0, 8).map(f => `${escapeHtml(f.title)} (${escapeHtml(f.reason)})`).join(', ');
        failHtml = `
          <div style="margin-top:8px;font-size:12px;color:var(--text-muted)">
            <strong>${failedItems.length} skipped:</strong> ${summary}${failedItems.length > 8 ? '...' : ''}
          </div>
          ${retryable.length > 0 ? `<button type="button" id="btn-retry-failed-ug" class="pill-btn primary" style="margin-top:8px">↻ Retry ${retryable.length} Rate-Limited Song(s)</button>` : ''}
        `;
      }

      const trNote = totalTransposed > 0 ? `, ${totalTransposed} personal key transposition${totalTransposed > 1 ? 's' : ''} applied` : '';
      statusEl.innerHTML = `
        <div>Done! Imported <strong>${totalImported}</strong> song(s) into <strong>${escapeHtml(memberName)}’s</strong> collection (${totalCreated} newly downloaded, ${totalLinked} already in catalog${totalUpdated ? `, ${totalUpdated} updated` : ''}${trNote}).</div>
        <div class="import-progress-track"><div class="import-progress-fill" style="width:100%"></div></div>
        ${failHtml}
      `;

      const retryBtn = $('btn-retry-failed-ug');
      if (retryBtn) {
        const retryQueue = failedItems.filter(f => /Rate-limited|Timeout|Network|HTTP 5/i.test(f.reason || ''));
        retryBtn.addEventListener('click', () => runChunkedBulkImport(retryQueue));
      }

      showToast(`Imported ${totalImported} song(s) into ${memberName}'s collection!`);
    } catch {
      // Offline fallback: save directly into IndexedDB + Outbox!
      for (const item of itemsToImport) {
        if (item.content) await saveSong(item);
      }
      statusEl.textContent = `Saved local song(s) offline — connect online to fetch remote Ultimate Guitar URLs.`;
    }
  }

  function isOverlaySidebarMode() {
    return (window.innerWidth || 0) <= 860 || document.body.classList.contains('song-open');
  }

  function syncSidebarUiState() {
    document.body.classList.toggle('pc-sidebar-collapsed', Boolean(state.pcSidebarCollapsed));
    const btn = $('btn-mobile-menu');
    const sb = $('sidebar');
    if (!btn || !sb) return;
    const expanded = isOverlaySidebarMode()
      ? sb.classList.contains('open')
      : !state.pcSidebarCollapsed;
    btn.setAttribute('aria-expanded', String(expanded));
  }

  function closeMobileSidebar() {
    const sb = $('sidebar');
    if (sb.classList.contains('open')) {
      state.sidebarJustClosedUntil = Date.now() + 340;
    }
    sb.classList.remove('open');
    $('sidebar-backdrop').classList.add('hidden');
    syncSidebarUiState();
  }

  // Tablet-style mouse click-and-drag scrolling with smooth momentum for scrollbar-free PC views
  function attachMouseDragScroll() {
    const DRAG_THRESHOLD_PX = 6;
    let activeDrag = null;
    let momentumRaf = null;
    let suppressClickUntil = 0;

    const stopMomentum = () => {
      if (momentumRaf) {
        cancelAnimationFrame(momentumRaf);
        momentumRaf = null;
      }
    };

    const findDragScrollers = (startNode) => {
      let el = startNode instanceof Element ? startNode : startNode?.parentElement;
      let elY = null;
      let elX = null;
      while (el && el !== document.body && el !== document.documentElement && (!elY || !elX)) {
        const st = window.getComputedStyle(el);
        if (!elY && (st.overflowY === 'auto' || st.overflowY === 'scroll') && (el.scrollHeight > el.clientHeight + 2)) {
          elY = el;
        }
        if (!elX && (st.overflowX === 'auto' || st.overflowX === 'scroll') && (el.scrollWidth > el.clientWidth + 2)) {
          elX = el;
        }
        el = el.parentElement;
      }
      return (elY || elX) ? { elY, elX } : null;
    };

    window.addEventListener('click', (e) => {
      if (performance.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    window.addEventListener('wheel', stopMomentum, { passive: true });

    document.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || e.shiftKey || e.altKey) return;
      stopMomentum();
      if (e.target.closest('input, textarea, select, option, [contenteditable="true"], .drag-handle, .sw-chord-lane, .sw-chord-pill, .sw-spot-cursor, a[href], button:not(.nav-item):not(.ug-ver-pill):not(.source-filter-pill)')) {
        return;
      }
      const targets = findDragScrollers(e.target);
      if (!targets) return;
      const now = performance.now();
      activeDrag = {
        elY: targets.elY,
        elX: targets.elX,
        startX: e.clientX,
        startY: e.clientY,
        startLeft: targets.elX ? targets.elX.scrollLeft : 0,
        startTop: targets.elY ? targets.elY.scrollTop : 0,
        lastX: e.clientX,
        lastY: e.clientY,
        lastTs: now,
        vx: 0,
        vy: 0,
        dragging: false
      };
    }, { passive: true });

    window.addEventListener('pointermove', (e) => {
      if (!activeDrag || e.pointerType !== 'mouse') return;
      const dx = e.clientX - activeDrag.startX;
      const dy = e.clientY - activeDrag.startY;
      if (!activeDrag.dragging) {
        const relevantDist = Math.hypot(activeDrag.elX ? dx : 0, activeDrag.elY ? dy : 0);
        if (relevantDist < DRAG_THRESHOLD_PX) return;
        activeDrag.dragging = true;
        document.body.classList.add('drag-scrolling');
        try { window.getSelection()?.removeAllRanges(); } catch {}
      }
      const now = performance.now();
      const dt = Math.max(1, now - activeDrag.lastTs);
      const instVx = (e.clientX - activeDrag.lastX) / dt;
      const instVy = (e.clientY - activeDrag.lastY) / dt;
      activeDrag.vx = activeDrag.vx * 0.45 + instVx * 0.55;
      activeDrag.vy = activeDrag.vy * 0.45 + instVy * 0.55;
      activeDrag.lastX = e.clientX;
      activeDrag.lastY = e.clientY;
      activeDrag.lastTs = now;

      if (activeDrag.elY) activeDrag.elY.scrollTop = activeDrag.startTop - dy;
      if (activeDrag.elX) activeDrag.elX.scrollLeft = activeDrag.startLeft - dx;
    }, { passive: true });

    const finishMouseDrag = () => {
      if (!activeDrag) return;
      const finished = activeDrag;
      activeDrag = null;
      document.body.classList.remove('drag-scrolling');
      if (!finished.dragging) return;
      suppressClickUntil = performance.now() + 140;

      const staleMs = performance.now() - finished.lastTs;
      if (staleMs > 90) return;
      let vx = finished.elX ? finished.vx : 0;
      let vy = finished.elY ? finished.vy : 0;
      if (Math.hypot(vx, vy) < 0.18) return;

      let prevTs = performance.now();
      const coast = (ts) => {
        const dt = Math.min(40, Math.max(1, ts - prevTs));
        prevTs = ts;
        const decay = Math.pow(0.92, dt / 16);
        vx *= decay;
        vy *= decay;
        if (Math.hypot(vx, vy) < 0.04) {
          momentumRaf = null;
          return;
        }
        let moved = false;
        if (finished.elY) {
          const bTop = finished.elY.scrollTop;
          finished.elY.scrollTop -= vy * dt;
          if (Math.abs(finished.elY.scrollTop - bTop) > 0.2) moved = true;
        }
        if (finished.elX) {
          const bLeft = finished.elX.scrollLeft;
          finished.elX.scrollLeft -= vx * dt;
          if (Math.abs(finished.elX.scrollLeft - bLeft) > 0.2) moved = true;
        }
        if (!moved) {
          momentumRaf = null;
          return;
        }
        momentumRaf = requestAnimationFrame(coast);
      };
      momentumRaf = requestAnimationFrame(coast);
    };

    window.addEventListener('pointerup', finishMouseDrag, { passive: true });
    window.addEventListener('pointercancel', finishMouseDrag, { passive: true });
    window.addEventListener('blur', finishMouseDrag);
  }

  // Wire up all DOM events
  function bindEvents() {
    syncSidebarUiState();
    attachMouseDragScroll();

    // Sidebar toggle: slide-out drawer in Song View & on <=860px screens; collapsible docked sidebar in PC Library View
    $('btn-mobile-menu').addEventListener('click', () => {
      if (isOverlaySidebarMode()) {
        const open = $('sidebar').classList.toggle('open');
        $('sidebar-backdrop').classList.toggle('hidden', !open);
        syncSidebarUiState();
      } else {
        closeMobileSidebar();
        state.pcSidebarCollapsed = !state.pcSidebarCollapsed;
        try {
          localStorage.setItem(sKey('pc_sidebar_collapsed'), state.pcSidebarCollapsed ? '1' : '0');
        } catch {}
        syncSidebarUiState();
      }
    });
    $('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

    // Brand -> return to library (or if tapping update-ready version pill, sync & update immediately!)
    const handleBrandHomeActivate = (e) => {
      if (e.target.id === 'app-version-badge' && e.target.classList.contains('update-ready')) {
        e.stopPropagation();
        manualFullSync();
        return;
      }
      if (state.currentSongId) closeSongView();
    };
    $('brand-home').addEventListener('click', handleBrandHomeActivate);
    $('brand-home').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        handleBrandHomeActivate(e);
      }
    });

    // Manual sync tap (topbar, update banner & sidebar drawer)
    $('sync-badge').addEventListener('click', () => manualFullSync());
    $('update-ready-banner')?.addEventListener('click', () => manualFullSync());
    $('btn-sidebar-sync')?.addEventListener('click', () => {
      closeMobileSidebar();
      manualFullSync();
    });

    // Theme toggle (topbar & mobile sidebar)
    $('btn-theme').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    });
    $('btn-sidebar-theme')?.addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    });
    $('btn-sidebar-help')?.addEventListener('click', () => {
      closeMobileSidebar();
      openModal('modal-help');
    });

    // PWA Install Prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      $('btn-install-pwa').classList.remove('hidden');
    });
    $('btn-install-pwa').addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      $('btn-install-pwa').classList.add('hidden');
    });

    // Topbar buttons
    $('btn-new-song').addEventListener('click', () => {
      if (!ensureLoggedIn()) return;
      openSongEditor(null);
    });
    $('btn-import-ug').addEventListener('click', () => {
      if (!ensureLoggedIn()) return;
      $('import-preview-status').classList.add('hidden');
      $('ug-script-preview').textContent = window.ChordEngine.UG_CONSOLE_EXPORTER_SCRIPT;
      const memberName = firstName(getActiveMember().name);
      if ($('import-target-member')) $('import-target-member').textContent = `${memberName}’s`;
      if ($('import-pdf-target-member')) $('import-pdf-target-member').textContent = `${memberName}’s`;
      // Default to Tab 1 (Search by Song Name — easiest for everyone!)
      document.querySelector('[data-import-tab="search"]')?.click();
      openModal('modal-ug-import');
      setTimeout(() => $('ug-search-input')?.focus(), 60);
    });
    $('btn-help-guide')?.addEventListener('click', () => {
      openModal('modal-help');
    });
    $('btn-active-member').addEventListener('click', () => {
      if (!state.authMember) openLoginModal();
      else openMembersModal();
    });
    $('btn-manage-members').addEventListener('click', () => {
      if (!state.authMember) openLoginModal();
      else openMembersModal();
    });

    // Sidebar navigation clicks (paint-first active highlight & drawer close + demand-paged list swap)
    $('sidebar').addEventListener('click', (e) => {
      const navBtn = e.target.closest('[data-filter]');
      if (!navBtn) return;
      const nextMode = navBtn.getAttribute('data-filter');
      const drawerWasOpen = $('sidebar').classList.contains('open');
      if (nextMode === state.filterMode && !state.currentSongId && !state.letterFilter) {
        closeMobileSidebar();
        $('view-library').scrollTop = 0;
        return;
      }
      cancelPendingLibraryChunks();
      state.filterMode = nextMode;
      state.letterFilter = '';
      syncSidebarActiveFilter();
      closeMobileSidebar();
      if (state.currentSongId) {
        closeSongView({ skipLibraryRender: true });
      }
      applyLibraryFilterHeader();

      const grid = $('song-grid');
      const needsPaintFirstYield = drawerWasOpen || grid.childElementCount > 60;
      if (needsPaintFirstYield) {
        // Commit the gold active button, new heading, and GPU drawer slide to the screen FIRST (<8ms)
        // so the tap visibly responds immediately, then swap #song-grid 1ms after paint commit!
        grid.classList.add('switching');
        const switchToken = state.libraryRenderToken;
        state.libraryRenderRaf = requestAnimationFrame(() => {
          state.libraryRenderRaf = null;
          state.listSwitchTimer = setTimeout(() => {
            state.listSwitchTimer = null;
            if (switchToken !== state.libraryRenderToken) return;
            renderLibrary();
            $('view-library').scrollTop = 0;
          }, 0);
        });
      } else {
        renderLibrary();
        $('view-library').scrollTop = 0;
      }
    });

    // Demand-paged infinite scroll on #view-library (appends cached cards smoothly as you scroll large lists)
    $('view-library').addEventListener('scroll', () => {
      if (state.libraryRenderedCount >= state.libraryPagedSongs.length) return;
      const viewEl = $('view-library');
      if (viewEl.scrollTop + viewEl.clientHeight >= viewEl.scrollHeight - 720) {
        appendNextLibraryPage(LIBRARY_SCROLL_BATCH);
      }
    }, { passive: true });

    // Export Complete Lossless JSON Backup (songs, setlists, members & per-member keys/capos/notes)
    $('btn-export-backup').addEventListener('click', () => {
      const slug = (BRAND.appSlug || 'open-songbook').replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
      const payload = {
        app: slug,
        version: CLIENT_APP_VERSION,
        bandName: state.bandName,
        exportedAt: new Date().toISOString(),
        exportedBy: state.activeMemberId,
        members: state.members,
        songs: state.songs,
        setlists: state.setlists,
        memberSongs: Array.from(state.memberSongsMap.values())
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), {
        style: 'display:none',
        href: url,
        download: `${slug}-backup-${new Date().toISOString().slice(0, 10)}.json`
      });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      showToast('Downloaded full offline JSON backup');
    });

    // Clear starter samples (Admin only)
    $('btn-clear-samples').addEventListener('click', async () => {
      if (!ensureLoggedIn()) return;
      if (!confirm('Remove the 4 starter sample songs from the band catalog?')) return;
      try {
        await authFetch('/api/songs/samples', { method: 'DELETE' });
        await triggerSync(true);
        showToast('Removed starter sample songs');
      } catch {
        showToast('Connect online to clear shared sample songs');
      }
    });

    // Search, Sort & A–Z Quick-Jump Strip (instant rAF for Title/Artist; 120ms debounce when full-lyric search is active)
    let searchRaf = null;
    let searchDebounceTimer = null;
    $('search-input').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      if (state.searchQuery.trim() && state.letterFilter) {
        state.letterFilter = '';
      }
      $('btn-clear-search').classList.toggle('hidden', !state.searchQuery);
      if (searchRaf) cancelAnimationFrame(searchRaf);
      clearTimeout(searchDebounceTimer);
      if (state.searchIncludeLyrics && state.searchQuery.trim().length > 0) {
        searchDebounceTimer = setTimeout(() => renderLibrary(), 120);
      } else {
        searchRaf = requestAnimationFrame(() => {
          searchRaf = null;
          renderLibrary();
        });
      }
    });
    $('btn-clear-search').addEventListener('click', () => {
      state.searchQuery = '';
      $('search-input').value = '';
      $('btn-clear-search').classList.add('hidden');
      renderLibrary();
    });
    $('az-jump-bar')?.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-az-letter]');
      if (!pill || pill.disabled) return;
      const picked = pill.getAttribute('data-az-letter') || '';
      state.letterFilter = (state.letterFilter === picked) ? '' : picked;
      renderLibrary();
      $('view-library').scrollTop = 0;
    });
    $('btn-search-lyrics')?.addEventListener('click', () => {
      state.searchIncludeLyrics = !state.searchIncludeLyrics;
      const btn = $('btn-search-lyrics');
      btn.classList.toggle('active', state.searchIncludeLyrics);
      btn.textContent = state.searchIncludeLyrics ? '✓ Lyrics On' : '+ Lyrics';
      $('search-input').placeholder = state.searchIncludeLyrics
        ? 'Searching titles, artists & sung lyrics...'
        : 'Search song title or artist (or "key G", "capo 3")...';
      renderLibrary();
    });
    $('sort-select').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderLibrary();
    });

    // Song Card Grid delegation (open song, toggle star, direct remove from setlist with Undo, or ignore drag handle)
    $('song-grid').addEventListener('click', async (e) => {
      // Absorb accidental double-tap punch-through right after selecting a list from the slide-out drawer
      if (Date.now() < state.sidebarJustClosedUntil) return;
      if (($('song-grid')._justDraggedUntil || 0) > Date.now()) return;
      if (e.target.closest('.drag-handle')) return;

      const rmSetBtn = e.target.closest('[data-remove-from-setlist]');
      if (rmSetBtn) {
        e.stopPropagation();
        if (!ensureLoggedIn() || !state.filterMode.startsWith('setlist:')) return;
        const setlistId = state.filterMode.slice(8);
        const sl = state.setlists.find(x => x.id === setlistId);
        if (!sl || (state.authMember?.is_ghost && sl.owner_id !== state.activeMemberId)) return;

        const targetSongId = rmSetBtn.getAttribute('data-remove-from-setlist');
        const prevIds = [...(sl.song_ids || [])];
        const removeAt = prevIds.indexOf(targetSongId);
        if (removeAt < 0) return;
        const nextIds = prevIds.filter((_, i) => i !== removeAt);
        const removedSong = state.songById.get(targetSongId);
        sl.song_ids = nextIds;
        renderLibrary({ preserveScroll: true });
        await persistSetlist({ ...sl, song_ids: nextIds, updated_at: Date.now() });

        showToast(`Removed “${removedSong?.title || 'song'}” from ${sl.name}`, {
          label: '↶ Undo',
          duration: 6000,
          onClick: async () => {
            const curSl = state.setlists.find(x => x.id === setlistId);
            if (!curSl) return;
            const restored = [...(curSl.song_ids || [])];
            if (!restored.includes(targetSongId)) {
              restored.splice(Math.min(removeAt, restored.length), 0, targetSongId);
              curSl.song_ids = restored;
              renderLibrary({ preserveScroll: true });
              await persistSetlist({ ...curSl, song_ids: restored, updated_at: Date.now() });
              showToast(`Restored “${removedSong?.title || 'song'}”`);
            }
          }
        });
        return;
      }

      const starBtn = e.target.closest('[data-star-song]');
      if (starBtn) {
        e.stopPropagation();
        if (!ensureLoggedIn()) return;
        const songId = starBtn.getAttribute('data-star-song');
        const cur = getMemberSong(state.activeMemberId, songId);
        saveMemberSongPatch(songId, { in_collection: !cur.in_collection });
        showToast(!cur.in_collection ? 'Added to your collection' : 'Removed from your collection');
        return;
      }

      const card = e.target.closest('[data-open-song]');
      if (card) {
        const songId = card.getAttribute('data-open-song');
        const setlistId = card.getAttribute('data-setlist-id');
        openSongView(songId, setlistId ? { setlistId } : null);
      }
    });

    // Direct Drag-and-Drop reordering on Setlist Library View
    attachVerticalDragReorder($('song-grid'), '.drag-handle', '.song-card', async (fromIdx, toIdx) => {
      if (!state.filterMode.startsWith('setlist:') || state.searchQuery.trim()) return;
      if (!ensureLoggedIn()) return;
      const setlistId = state.filterMode.slice(8);
      const sl = state.setlists.find(x => x.id === setlistId);
      if (!sl) return;
      if (state.authMember?.is_ghost && sl.owner_id !== state.activeMemberId) return;

      const validIds = (sl.song_ids || []).filter(id => state.songById.has(id));
      if (fromIdx < 0 || fromIdx >= validIds.length || toIdx < 0 || toIdx >= validIds.length) return;
      const [moved] = validIds.splice(fromIdx, 1);
      validIds.splice(toIdx, 0, moved);
      sl.song_ids = validIds;
      renderLibrary({ preserveScroll: true });
      await persistSetlist({ ...sl, song_ids: validIds, updated_at: Date.now() });
      showToast('Setlist order saved');
    });

    // Setlist header actions (Any logged-in member can create, duplicate & manage setlists)
    $('btn-new-setlist').addEventListener('click', () => {
      if (!ensureLoggedIn()) return;
      openSetlistModal(null);
    });
    $('btn-duplicate-setlist')?.addEventListener('click', () => {
      if (state.filterMode.startsWith('setlist:')) {
        duplicateSetlist(state.filterMode.slice(8));
      }
    });
    $('btn-modal-dup-setlist')?.addEventListener('click', () => {
      const id = $('edit-setlist-id').value;
      if (id) {
        duplicateSetlist(id, state.editingSetlistSongIds);
      }
    });
    $('btn-print-setlist')?.addEventListener('click', () => {
      printActiveSetlist();
    });
    $('btn-edit-setlist').addEventListener('click', () => {
      if (!ensureLoggedIn()) return;
      if (state.filterMode.startsWith('setlist:')) {
        openSetlistModal(state.filterMode.slice(8));
      }
    });
    $('btn-play-setlist').addEventListener('click', () => {
      if (!state.filterMode.startsWith('setlist:')) return;
      const setlistId = state.filterMode.slice(8);
      const sl = state.setlists.find(x => x.id === setlistId);
      const firstId = (sl?.song_ids || []).find(id => state.songById.has(id));
      if (firstId) openSongView(firstId, { setlistId });
    });

    // Stage Viewer Toolbar & Back controls
    $('btn-back-library').addEventListener('click', () => closeSongView());
    $('btn-end-back-library')?.addEventListener('click', () => closeSongView());
    $('btn-gig-back-library')?.addEventListener('click', () => closeSongView());
    $('btn-toggle-collection').addEventListener('click', () => {
      if (!state.currentSongId || !ensureLoggedIn()) return;
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      saveMemberSongPatch(state.currentSongId, { in_collection: !cur.in_collection });
    });
    $('btn-share-song').addEventListener('click', () => {
      if (state.currentSongId) openShareSongModal(state.currentSongId);
    });
    $('btn-add-to-setlist')?.addEventListener('click', () => {
      if (state.currentSongId) openQuickSetlistModal(state.currentSongId);
    });
    $('quick-setlist-list')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-quick-toggle-setlist]');
      if (!btn || !state.currentSongId) return;
      const slId = btn.getAttribute('data-quick-toggle-setlist');
      const sl = state.setlists.find(x => x.id === slId);
      if (!sl) return;
      const curIds = [...(sl.song_ids || [])];
      const existsIdx = curIds.indexOf(state.currentSongId);
      if (existsIdx >= 0) {
        curIds.splice(existsIdx, 1);
      } else {
        curIds.push(state.currentSongId);
      }
      sl.song_ids = curIds;
      renderQuickSetlistList(state.currentSongId);
      await persistSetlist({ ...sl, song_ids: curIds, updated_at: Date.now() });
      showToast(existsIdx >= 0 ? `Removed from "${sl.name}"` : `Added to "${sl.name}"`);
    });
    $('btn-quick-new-setlist')?.addEventListener('click', () => {
      const sid = state.currentSongId;
      closeModal('modal-quick-setlist');
      openSetlistModal(null);
      if (sid && !state.editingSetlistSongIds.includes(sid)) {
        state.editingSetlistSongIds = [sid];
        renderSetlistBuilder();
      }
    });

    $('btn-trans-down').addEventListener('click', () => {
      if (!state.currentSongId) return;
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      let next = (cur.transpose || 0) - 1;
      if (next < -11) next = 0;
      saveMemberSongPatch(state.currentSongId, { transpose: next });
    });
    $('btn-trans-up').addEventListener('click', () => {
      if (!state.currentSongId) return;
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      let next = (cur.transpose || 0) + 1;
      if (next > 11) next = 0;
      saveMemberSongPatch(state.currentSongId, { transpose: next });
    });
    $('btn-toggle-flats').addEventListener('click', () => {
      if (!state.currentSongId) return;
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      saveMemberSongPatch(state.currentSongId, { prefer_flats: !cur.prefer_flats });
    });

    $('btn-capo-down').addEventListener('click', () => {
      if (!state.currentSongId) return;
      const song = state.songs.find(s => s.id === state.currentSongId);
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      const base = cur.capo_override !== null && cur.capo_override !== undefined ? cur.capo_override : (song?.capo || 0);
      saveMemberSongPatch(state.currentSongId, { capo_override: Math.max(0, base - 1) });
    });
    $('btn-capo-up').addEventListener('click', () => {
      if (!state.currentSongId) return;
      const song = state.songs.find(s => s.id === state.currentSongId);
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      const base = cur.capo_override !== null && cur.capo_override !== undefined ? cur.capo_override : (song?.capo || 0);
      saveMemberSongPatch(state.currentSongId, { capo_override: Math.min(14, base + 1) });
    });

    $('btn-toggle-diagrams').addEventListener('click', () => {
      state.showDiagrams = !state.showDiagrams;
      const song = state.songById.get(state.currentSongId);
      if (!song) return;
      const ms = getMemberSong(state.activeMemberId, song.id);
      renderStageDiagramsStrip(getParsedStageSong(song, Number(ms.transpose || 0), ms.prefer_flats));
    });

    $('btn-autoscroll').addEventListener('click', () => {
      if (state.autoScrollActive) stopAutoScroll(false);
      else startAutoScroll(false);
    });
    $('btn-stage-rec')?.addEventListener('click', () => toggleStageRecording());
    $('btn-gig-rec')?.addEventListener('click', () => toggleStageRecording());
    // Release focus from stage toolbar buttons after touch/mouse clicks so Bluetooth foot pedals (Space/Enter) never re-click the last tapped button!
    for (const barId of ['stage-toolbar', 'gig-floating-bar', 'setlist-runner-bar']) {
      $(barId)?.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (btn && e.detail > 0) {
          try { btn.blur(); } catch {}
        }
      });
    }

    $('btn-speed-down').addEventListener('click', () => stepSongScrollSpeed(-1));
    $('btn-speed-up').addEventListener('click', () => stepSongScrollSpeed(1));
    $('btn-speed-picker')?.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleSpeedPopover(e.currentTarget);
    });
    $('btn-gig-speed-down')?.addEventListener('click', () => stepSongScrollSpeed(-1));
    $('btn-gig-speed-up')?.addEventListener('click', () => stepSongScrollSpeed(1));
    $('btn-gig-speed')?.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleSpeedPopover(e.currentTarget);
    });
    $('btn-popover-speed-down')?.addEventListener('click', () => stepSongScrollSpeed(-1));
    $('btn-popover-speed-up')?.addEventListener('click', () => stepSongScrollSpeed(1));
    $('btn-close-speed-popover')?.addEventListener('click', () => hideSpeedPopover());
    $('btn-popover-scroll-toggle')?.addEventListener('click', (e) => {
      if (state.autoScrollActive) stopAutoScroll(false);
      else startAutoScroll(false);
      if (e.detail > 0) {
        try { e.currentTarget.blur(); } catch {}
      }
    });
    const speedSlider = $('scroll-speed-slider');
    if (speedSlider) {
      speedSlider.addEventListener('input', (e) => {
        setSongScrollSpeed(Number(e.target.value), { immediate: false });
      });
      speedSlider.addEventListener('change', (e) => {
        setSongScrollSpeed(Number(e.target.value), { immediate: true });
        try { e.target.blur(); } catch {}
      });
    }
    $('scroll-speed-popover')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-speed-preset]');
      if (!chip) return;
      setSongScrollSpeed(Number(chip.getAttribute('data-speed-preset')), { immediate: true });
      if (e.detail > 0) {
        try { chip.blur(); } catch {}
      }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!state.speedPopoverOpen) return;
      if (e.target.closest('#scroll-speed-popover, #btn-speed-picker, #btn-gig-speed, #btn-speed-down, #btn-speed-up, #btn-gig-speed-down, #btn-gig-speed-up')) {
        return;
      }
      hideSpeedPopover();
    });
    window.addEventListener('resize', () => {
      if (state.speedPopoverOpen && state.speedPopoverAnchorId) {
        const anchor = $(state.speedPopoverAnchorId);
        if (anchor) positionSpeedPopover(anchor);
      }
    });

    $('btn-font-down').addEventListener('click', () => {
      if (!state.currentSongId) return;
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      saveMemberSongPatch(state.currentSongId, { font_size: Math.max(12, (cur.font_size || 17) - 1) });
    });
    $('btn-font-up').addEventListener('click', () => {
      if (!state.currentSongId) return;
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      saveMemberSongPatch(state.currentSongId, { font_size: Math.min(30, (cur.font_size || 17) + 1) });
    });
    $('btn-toggle-cols').addEventListener('click', () => {
      if (!state.currentSongId) return;
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      const nextCols = !cur.two_columns;
      saveMemberSongPatch(state.currentSongId, { two_columns: nextCols });
      if (nextCols && window.innerWidth < 640) {
        showToast('Rotate phone sideways (or use a tablet) for 2-Column view');
      }
    });

    // Phone Stage Toolbar "⚙ More" secondary controls toggle
    $('btn-stage-more')?.addEventListener('click', () => {
      state.stageToolbarExpanded = !state.stageToolbarExpanded;
      const tb = $('stage-toolbar');
      const btn = $('btn-stage-more');
      tb?.classList.toggle('expanded', state.stageToolbarExpanded);
      btn?.classList.toggle('active', state.stageToolbarExpanded);
      btn?.setAttribute('aria-expanded', String(state.stageToolbarExpanded));
      if (btn) btn.textContent = state.stageToolbarExpanded ? '▴ Less' : '⚙ More';
    });

    // Gig / Zen Mode controls (including quick A- / A+ font size adjustment without leaving Full Screen!)
    $('btn-gig-mode').addEventListener('click', () => enterGigMode());
    $('btn-exit-gig').addEventListener('click', () => exitGigMode());
    $('btn-gig-font-down')?.addEventListener('click', () => {
      scheduleGigBarDim();
      if (!state.currentSongId) return;
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      saveMemberSongPatch(state.currentSongId, { font_size: Math.max(12, (cur.font_size || 17) - 1) });
    });
    $('btn-gig-font-up')?.addEventListener('click', () => {
      scheduleGigBarDim();
      if (!state.currentSongId) return;
      const cur = getMemberSong(state.activeMemberId, state.currentSongId);
      saveMemberSongPatch(state.currentSongId, { font_size: Math.min(30, (cur.font_size || 17) + 1) });
    });
    $('btn-gig-scroll').addEventListener('click', () => {
      scheduleGigBarDim();
      if (state.autoScrollActive) stopAutoScroll(false);
      else startAutoScroll(false);
    });
    document.addEventListener('fullscreenchange', () => {
      // If user exited hardware fullscreen via Android Back gesture while in Gig Mode, keep UI synced
      if (!document.fullscreenElement && state.gigMode) {
        // Leave CSS Zen Mode active only if fullscreen wasn't supported; if fullscreen exited, exit Gig Mode cleanly
        exitGigMode();
      }
    });

    $('btn-edit-current-song').addEventListener('click', () => {
      if (state.currentSongId) openSongEditor(state.currentSongId);
    });

    // Personal Stage Notes (with immediate flush on blur / song close so quick navigation never drops notes)
    $('btn-toggle-notes').addEventListener('click', () => {
      const hidden = $('personal-notes-panel').classList.toggle('hidden');
      state.notesPanelPinnedOpen = !hidden;
      if (!hidden) $('personal-notes-input')?.focus();
    });
    let notesDebounce = null;
    $('personal-notes-input').addEventListener('input', (e) => {
      const val = e.target.value;
      const sid = state.currentSongId;
      clearTimeout(notesDebounce);
      pendingNotesFlushFn = () => {
        clearTimeout(notesDebounce);
        if (sid) saveMemberSongPatch(sid, { personal_notes: val });
      };
      notesDebounce = setTimeout(() => {
        pendingNotesFlushFn = null;
        if (sid) saveMemberSongPatch(sid, { personal_notes: val });
      }, 450);
    });
    $('personal-notes-input').addEventListener('blur', () => flushPendingStageNotes());
    window.addEventListener('pagehide', () => {
      flushPendingStageNotes();
      flushPendingSpeedSave();
    });

    // Cycle chord diagram voicing in strip
    $('chord-diagrams-strip').addEventListener('click', (e) => {
      const card = e.target.closest('[data-cycle-chord]');
      if (!card) return;
      const ch = card.getAttribute('data-cycle-chord');
      state.diagramVoicings[ch] = (state.diagramVoicings[ch] || 0) + 1;
      card.innerHTML = window.ChordEngine.renderChordSvg(ch, state.diagramVoicings[ch], { width: 108, height: 136 });
    });

    // Stage Tap-to-Pause / Tap-to-Resume while Auto-Scroll is armed, inline Chord Popover when idle, & Gig bar wake
    let sheetPointerStart = null;
    $('song-scroll-container').addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      sheetPointerStart = {
        x: e.clientX,
        y: e.clientY,
        ts: Date.now(),
        scrollTop: $('song-scroll-container').scrollTop,
        wasScrolling: state.autoScrollActive,
        wasSpeedPopoverOpen: state.speedPopoverOpen
      };
    }, { passive: true });

    $('song-scroll-container').addEventListener('click', (e) => {
      if (e.target.closest('button, a, textarea, input, select, label, .chord-diagrams-strip')) {
        return;
      }
      if (window.getSelection && String(window.getSelection()).trim().length > 0) {
        return;
      }

      const ptr = sheetPointerStart;
      if (ptr && ptr.wasSpeedPopoverOpen) {
        hideSpeedPopover();
        return;
      }
      const dist = ptr ? Math.hypot(e.clientX - ptr.x, e.clientY - ptr.y) : 0;
      const elapsed = ptr ? (Date.now() - ptr.ts) : 0;

      // 1. Actively auto-scrolling: single tap anywhere on lyrics/chords/margins acts as an instant emergency brake!
      if (state.autoScrollActive) {
        if (!ptr || (dist <= 28 && elapsed <= 650)) {
          pauseAutoScrollByTap();
        }
        return;
      }

      // 2. Tap inline chord (works both while idle AND while tap-paused so you can inspect a chord mid-song!)
      const chordEl = e.target.closest('[data-popup-chord]');
      if (chordEl) {
        showChordPopover(chordEl.getAttribute('data-popup-chord'));
        return;
      }

      // Dismiss open chord popover if tapping blank sheet background
      if (state.popoverChord) {
        hideChordPopover();
        return;
      }

      // 3. Armed from a previous sheet tap-pause: clean tap on lyrics/blank space resumes auto-scroll!
      if (state.autoScrollTapPaused) {
        const scrollDelta = ptr ? Math.abs($('song-scroll-container').scrollTop - ptr.scrollTop) : 0;
        if (!ptr || (dist <= 16 && elapsed <= 550 && scrollDelta <= 6)) {
          startAutoScroll(true);
        }
        return;
      }

      // 4. Normal idle Full Screen mode -> wake/dim floating bar
      if (state.gigMode) {
        const bar = $('gig-floating-bar');
        if (bar.classList.contains('dimmed')) scheduleGigBarDim();
        else bar.classList.add('dimmed');
      }
    });
    $('btn-close-popover').addEventListener('click', hideChordPopover);
    $('btn-prev-voicing').addEventListener('click', () => {
      state.popoverVoicingIdx--;
      updateChordPopover();
    });
    $('btn-next-voicing').addEventListener('click', () => {
      state.popoverVoicingIdx++;
      updateChordPopover();
    });

    // Setlist Prev / Next buttons + Touch Swipe Left/Right gestures
    const stepSetlistSong = (delta, viaSwipe = false) => {
      const ctx = state.activeSetlistContext;
      if (!ctx) return false;
      const sl = state.setlists.find(x => x.id === ctx.setlistId);
      if (!sl) return false;
      const validIds = (sl.song_ids || []).filter(id => state.songById.has(id));
      const idx = validIds.indexOf(state.currentSongId);
      const nextIdx = idx + delta;
      const nextId = validIds[nextIdx];
      if (!nextId) {
        if (viaSwipe) showToast(delta > 0 ? 'End of setlist' : 'Start of setlist');
        return false;
      }
      const keepGig = state.gigMode;
      openSongView(nextId, ctx);
      if (keepGig) {
        state.gigMode = true;
        document.body.classList.add('gig-mode');
        $('gig-floating-bar').classList.remove('hidden');
        scheduleGigBarDim();
      }
      const scroller = $('song-scroll-container');
      scroller.classList.remove('anim-next', 'anim-prev');
      void scroller.offsetWidth;
      scroller.classList.add(delta > 0 ? 'anim-next' : 'anim-prev');
      const nextSong = state.songById.get(nextId);
      if (nextSong) {
        showToast(`${nextIdx + 1}/${validIds.length}: ${nextSong.title}`);
      }
      return true;
    };
    $('btn-prev-set-song').addEventListener('click', () => stepSetlistSong(-1));
    $('btn-next-set-song').addEventListener('click', () => stepSetlistSong(1));

    // Touch Swipe Left / Right across song sheet for Setlist navigation
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let touchBlockedByHorizScroll = false;

    $('song-scroll-container').addEventListener('touchstart', (e) => {
      if (!state.activeSetlistContext || e.touches.length !== 1) return;
      const horizEl = e.target.closest('.chord-diagrams-strip, .sheet-tab-block, .sheet-chords');
      touchBlockedByHorizScroll = Boolean(horizEl && horizEl.scrollWidth > horizEl.clientWidth + 4);
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchStartTime = Date.now();
    }, { passive: true });

    $('song-scroll-container').addEventListener('touchend', (e) => {
      if (!state.activeSetlistContext || touchBlockedByHorizScroll || e.changedTouches.length !== 1) return;
      const elapsed = Date.now() - touchStartTime;
      if (elapsed > 650) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) >= 65 && Math.abs(dx) > Math.abs(dy) * 1.75) {
        if (dx < 0) stepSetlistSong(1, true);  // Swipe Left -> Next Song
        else stepSetlistSong(-1, true);        // Swipe Right -> Prev Song
      }
    }, { passive: true });

    // Close modals
    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) closeModal(closeBtn.getAttribute('data-close-modal'));
    });

    // Save Song Editor form
    $('form-song-editor').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (window.SongwriterStudio) {
        window.SongwriterStudio.syncToRawTextarea();
      }
      const contentVal = $('edit-song-content').value;
      if (!contentVal.trim()) {
        showToast('Add at least one lyric or chord line before saving');
        return;
      }
      const id = $('edit-song-id').value || undefined;
      const tags = $('edit-song-tags').value.split(',').map(t => t.trim()).filter(Boolean);
      const savedId = await saveSong({
        id,
        title: $('edit-song-title').value,
        artist: $('edit-song-artist').value,
        original_key: $('edit-song-key').value,
        capo: Number($('edit-song-capo').value || 0),
        tempo: Number($('edit-song-tempo').value || 0),
        tags,
        content: contentVal
      });
      closeModal('modal-song-editor', { force: true });
      openSongView(savedId);
    });

    // Save as Separate Personal Copy button inside Song Editor
    $('btn-save-song-copy')?.addEventListener('click', async () => {
      if (window.SongwriterStudio) {
        window.SongwriterStudio.syncToRawTextarea();
      }
      const contentVal = $('edit-song-content').value;
      if (!contentVal.trim()) {
        showToast('Add at least one lyric or chord line before saving');
        return;
      }
      const origId = $('edit-song-id').value;
      const origSong = origId ? state.songs.find(s => s.id === origId) : null;
      let copyTitle = $('edit-song-title').value.trim() || 'Untitled Song';
      if (origSong && copyTitle.toLowerCase() === origSong.title.trim().toLowerCase()) {
        const suffixBase = firstName(getActiveMember().name) || 'Copy';
        let candidate = `${copyTitle} (${suffixBase})`;
        let n = 2;
        while (state.songs.some(s => s.title.toLowerCase() === candidate.toLowerCase() && (s.artist || '').toLowerCase() === ($('edit-song-artist').value || '').trim().toLowerCase())) {
          candidate = `${copyTitle} (${suffixBase} ${n++})`;
        }
        copyTitle = candidate;
      }
      const tags = $('edit-song-tags').value.split(',').map(t => t.trim()).filter(Boolean);
      const savedId = await saveSong({
        id: undefined,
        title: copyTitle,
        artist: $('edit-song-artist').value,
        original_key: $('edit-song-key').value,
        capo: Number($('edit-song-capo').value || 0),
        tempo: Number($('edit-song-tempo').value || 0),
        tags,
        content: contentVal
      });
      closeModal('modal-song-editor', { force: true });
      openSongView(savedId);
    });

    $('btn-delete-song').addEventListener('click', async () => {
      const id = $('edit-song-id').value;
      if (!id) return;
      if (!confirm('Delete this song from the band catalog?')) return;
      closeModal('modal-song-editor', { force: true });
      await deleteSong(id);
    });

    // Import Modal tabs, 1-Tap UG Search, Chart Peek & Multi-Version Switcher, Clipboard Paste & Dropzone
    function closeCatalogPeek() {
      if (!state.ugPeekOpen) return;
      state.ugPeekOpen = false;
      state.ugPeekReqSeq++;
      hideChordPopover();
      $('ug-peek-view')?.classList.add('hidden');
      $('ug-search-list-wrap')?.classList.remove('hidden');
      const resEl = $('ug-search-results');
      if (resEl) resEl.scrollTop = state.ugPeekScrollSaved || 0;
    }

    document.querySelectorAll('[data-import-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-import-tab');
        if (tab !== 'search' && state.ugPeekOpen) {
          closeCatalogPeek();
        }
        document.querySelectorAll('[data-import-tab]').forEach(b => b.classList.toggle('active', b === btn));
        $('import-pane-search')?.classList.toggle('hidden', tab !== 'search');
        $('import-pane-pdfs')?.classList.toggle('hidden', tab !== 'pdfs');
        $('import-pane-urls')?.classList.toggle('hidden', tab !== 'urls');
        $('import-pane-files')?.classList.toggle('hidden', tab !== 'files');
        $('import-shared-dup-row')?.classList.toggle('hidden', tab === 'search');
      });
    });

    const normUgKey = (str) => String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

    function updateSourceFilterPills() {
      const all = state.ugRawResults || [];
      const ugCount = all.filter(r => (r.source || 'ug') === 'ug').length;
      const chCount = all.filter(r => r.source === 'chordie').length;
      const hasResults = all.length > 0 && state.ugLoadedSource === 'both';

      document.querySelectorAll('#catalog-source-pills [data-search-source]').forEach(btn => {
        const src = btn.getAttribute('data-search-source');
        btn.classList.toggle('active', src === state.ugSearchSource);
        if (src === 'both') btn.textContent = hasResults ? `All (${all.length})` : 'All (UG + Chordie)';
        else if (src === 'ug') btn.textContent = hasResults ? `Ultimate Guitar (${ugCount})` : 'Ultimate Guitar';
        else if (src === 'chordie') btn.textContent = hasResults ? `Chordie.com (${chCount})` : 'Chordie.com';
      });
    }

    function renderUgSearchResults() {
      const resultsEl = $('ug-search-results');
      const toolbarEl = $('ug-results-toolbar');
      const rawAll = state.ugRawResults || [];
      updateSourceFilterPills();

      if (!rawAll.length) {
        toolbarEl?.classList.add('hidden');
        return;
      }
      toolbarEl?.classList.remove('hidden');

      const all = state.ugSearchSource === 'both'
        ? rawAll
        : rawAll.filter(r => (r.source || 'ug') === state.ugSearchSource);

      // Group counts by unique (artist + song)
      const groupedMap = new Map();
      for (const item of all) {
        const key = `${normUgKey(item.artist)}::${normUgKey(item.title)}`;
        if (!groupedMap.has(key)) {
          groupedMap.set(key, { best: item, count: 1 });
        } else {
          groupedMap.get(key).count++;
        }
      }

      let displayList = state.ugGroupBestPerSong
        ? Array.from(groupedMap.values()).map(g => ({ ...g.best, _altCount: g.count - 1 }))
        : all.map(r => ({ ...r, _altCount: 0 }));

      const sub = (state.ugSubFilter || '').trim().toLowerCase();
      if (sub) {
        displayList = displayList.filter(r =>
          r.title.toLowerCase().includes(sub) ||
          r.artist.toLowerCase().includes(sub) ||
          r.type.toLowerCase().includes(sub) ||
          (r.source || '').toLowerCase().includes(sub)
        );
      }

      if (state.ugSortAlpha) {
        displayList = [...displayList].sort((a, b) =>
          a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) ||
          a.artist.localeCompare(b.artist, undefined, { sensitivity: 'base' })
        );
      }

      const uniqueSongsTotal = groupedMap.size;
      const artistPrefix = state.ugMatchedArtist ? `${state.ugMatchedArtist}: ` : '';
      $('ug-results-summary').textContent = `${artistPrefix}${uniqueSongsTotal} songs (${all.length} charts)`;
      $('btn-ug-sort').textContent = state.ugSortAlpha ? 'Sort: A–Z' : 'Sort: Popular';
      $('btn-ug-group').textContent = state.ugGroupBestPerSong ? `1 Best / Song (${uniqueSongsTotal})` : `All Versions (${all.length})`;
      $('btn-ug-group').classList.toggle('accent-outline', state.ugGroupBestPerSong);

      if (!displayList.length) {
        const emptyMsg = state.ugSubFilter
          ? `No results match filter “${escapeHtml(state.ugSubFilter)}”.`
          : `No ${state.ugSearchSource === 'chordie' ? 'Chordie.com' : 'Ultimate Guitar'} charts in this result set — switch to All (UG + Chordie).`;
        resultsEl.innerHTML = `<div class="ug-search-placeholder">${emptyMsg}</div>`;
        return;
      }

      const ugLimit = state.ugResultsRenderLimit || 100;
      const visibleResults = displayList.slice(0, ugLimit);
      const hasMoreUg = displayList.length > ugLimit;

      resultsEl.innerHTML = visibleResults.map(r => {
        const isChordie = r.source === 'chordie';
        const srcBadge = isChordie
          ? `<span class="source-badge chordie" title="Chordie.com${r.host_label && r.host_label !== 'Chordie.com' ? ' • ' + escapeHtml(r.host_label) : ''}">CHORDIE</span>`
          : `<span class="source-badge ug" title="Ultimate Guitar">UG</span>`;
        const stars = r.rating ? `★ ${r.rating.toFixed(1)}` : '';
        const votes = r.votes ? `(${r.votes.toLocaleString()} votes)` : '';
        const hostNote = (isChordie && r.host_label && r.host_label !== 'Chordie.com')
          ? `<span style="color:var(--text-dim)">${escapeHtml(r.host_label)}</span>`
          : '';
        const ver = r.version > 1 ? `ver ${r.version}` : '';
        const keyPill = r.tonality ? `<span class="ug-key-pill">Key ${escapeHtml(r.tonality)}</span>` : '';
        const diffNote = r.difficulty ? `<span style="color:var(--text-dim);text-transform:capitalize">${escapeHtml(r.difficulty)}</span>` : '';
        const alreadyMine = Boolean(r.in_my_collection && r.existing_song_id);
        const inBandCatalog = Boolean(!alreadyMine && r.existing_song_id);
        const haveDiffVersion = Boolean(!alreadyMine && !inBandCatalog && r.same_title_in_mine);
        const peekLabel = r._altCount > 0 ? `👁 Peek (${r._altCount + 1})` : '👁 Peek';
        const peekBtn = `<button type="button" class="pill-btn ug-peek-btn" data-peek-ug="${escapeHtml(r.tab_url)}" title="Preview chords &amp; compare versions before importing">${peekLabel}</button>`;
        const actionBtn = alreadyMine
          ? `<button type="button" class="pill-btn accent-outline" data-open-imported="${escapeHtml(r.existing_song_id)}">✓ Open</button>`
          : `<button type="button" class="pill-btn primary" data-import-ug-one="${escapeHtml(r.tab_url)}">${inBandCatalog ? '+ Add (Band)' : '+ Add'}</button>`;
        const altBadge = r._altCount > 0
          ? `<button type="button" class="ug-alt-btn" data-show-song-versions="${escapeHtml(r.title)}" title="Expand all ${r._altCount + 1} UG &amp; Chordie versions in results list">+${r._altCount} more ver</button>`
          : '';
        const chordsStrip = (Array.isArray(r.chords_preview) && r.chords_preview.length > 0)
          ? `<div class="chord-preview-strip"><span>Chords:</span>${r.chords_preview.map(ch => `<span class="chord-preview-chip">${escapeHtml(ch)}</span>`).join('')}</div>`
          : '';
        return `
          <div class="ug-result-card">
            <div class="ug-result-info">
              <div class="ug-result-title">
                ${escapeHtml(r.title)}
                ${ver ? `<span style="font-weight:500;font-size:12px;color:var(--text-muted)">(${escapeHtml(ver)})</span>` : ''}
                ${haveDiffVersion ? `<span style="font-size:11px;color:var(--success);margin-left:6px">★ Other ver in My Songs</span>` : ''}
              </div>
              <div class="ug-result-sub">
                ${srcBadge}
                <span><strong>${escapeHtml(r.artist || 'Unknown Artist')}</strong></span>
                <span class="ug-type-pill">${escapeHtml(r.type)}</span>
                ${keyPill}
                ${stars ? `<span class="ug-rating-pill">${escapeHtml(stars)}</span>` : ''}
                ${votes ? `<span>${escapeHtml(votes)}</span>` : ''}
                ${diffNote}
                ${hostNote}
                ${altBadge}
              </div>
              ${chordsStrip}
            </div>
            <div class="ug-result-actions">${peekBtn}${actionBtn}</div>
          </div>
        `;
      }).join('') + (hasMoreUg
        ? `<div style="padding:10px;text-align:center"><button type="button" class="pill-btn" id="btn-ug-show-more">Show More Results (${displayList.length - ugLimit} remaining)</button></div>`
        : '');
      $('btn-ug-show-more')?.addEventListener('click', () => {
        state.ugResultsRenderLimit = ugLimit + 100;
        renderUgSearchResults();
      });
    }

    $('catalog-source-pills')?.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-search-source]');
      if (!pill) return;
      const nextSrc = pill.getAttribute('data-search-source') || 'both';
      state.ugSearchSource = nextSrc;
      updateSourceFilterPills();

      // If we already fetched 'both', switching source pills filters instantaneously (0ms)!
      if (state.ugRawResults.length > 0 && state.ugLoadedSource === 'both') {
        renderUgSearchResults();
        return;
      }
      // If user typed a query and hadn't fetched that source yet, trigger search
      if (($('ug-search-input')?.value || '').trim()) {
        $('form-ug-search')?.requestSubmit();
      }
    });

    let ugFilterRaf = null;
    $('ug-results-filter')?.addEventListener('input', (e) => {
      state.ugSubFilter = e.target.value;
      state.ugResultsRenderLimit = 100;
      if (ugFilterRaf) cancelAnimationFrame(ugFilterRaf);
      ugFilterRaf = requestAnimationFrame(() => {
        ugFilterRaf = null;
        renderUgSearchResults();
      });
    });

    $('btn-ug-sort')?.addEventListener('click', () => {
      state.ugSortAlpha = !state.ugSortAlpha;
      renderUgSearchResults();
    });

    $('btn-ug-group')?.addEventListener('click', () => {
      state.ugGroupBestPerSong = !state.ugGroupBestPerSong;
      renderUgSearchResults();
    });

    // Gather all sibling UG + Chordie versions of the target song for 1-tap switching inside Peek
    function collectSiblingVersionsForUrl(tabUrl, fallbackMeta = null) {
      const all = state.ugRawResults || [];
      const clicked = all.find(r => r.tab_url === tabUrl) || fallbackMeta;
      if (!clicked || !clicked.title) {
        return clicked ? [clicked] : [{ tab_url: tabUrl, title: 'Preview', artist: '', source: tabUrl.includes('chordie.com') ? 'chordie' : 'ug', type: 'Chords', version: 1 }];
      }
      const targetTitle = normUgKey(clicked.title);
      const targetArtist = normUgKey(clicked.artist);
      const siblings = all.filter(r => {
        if (normUgKey(r.title) !== targetTitle) return false;
        if (!targetArtist || !normUgKey(r.artist)) return true;
        return normUgKey(r.artist) === targetArtist;
      });
      if (!siblings.some(r => r.tab_url === tabUrl)) {
        siblings.unshift(clicked);
      }
      return siblings.slice(0, 14);
    }

    function renderPeekVersionPills() {
      const wrap = $('ug-peek-versions');
      if (!wrap) return;
      const versions = state.ugPeekVersions || [];
      if (versions.length <= 1) {
        wrap.classList.add('hidden');
        wrap.innerHTML = '';
        return;
      }
      wrap.classList.remove('hidden');

      let chordieCounter = 0;
      const pillsHtml = versions.map((v, idx) => {
        const isActive = v.tab_url === state.ugPeekUrl;
        const isCh = v.source === 'chordie';
        let label;
        if (isCh) {
          chordieCounter++;
          label = `Chordie${versions.filter(x => x.source === 'chordie').length > 1 ? ' v' + chordieCounter : ''}`;
        } else {
          const shortType = /^chords$/i.test(v.type || '') ? 'Chords' : (v.type || 'Tab');
          label = `UG ${shortType} v${v.version || (idx + 1)}`;
        }
        const ratingTxt = v.rating ? ` ★${Number(v.rating).toFixed(1)}` : '';
        const ownedMark = (v.in_my_collection && v.existing_song_id) ? ' ✓' : '';
        return `<button type="button" class="ug-ver-pill ${isActive ? 'active' : ''}" data-peek-switch-ver="${escapeHtml(v.tab_url)}">${escapeHtml(label + ratingTxt + ownedMark)}</button>`;
      }).join('');

      wrap.innerHTML = `<span class="ug-peek-ver-label">Versions (${versions.length}):</span>${pillsHtml}`;
    }

    function renderPeekLoadedChart() {
      const data = state.ugPeekData;
      const metaEl = $('ug-peek-meta');
      const sheetEl = $('ug-peek-sheet');
      const importBtn = $('btn-peek-import');
      if (!data || !data.song || !metaEl || !sheetEl) return;

      const song = data.song;
      const tr = Number(state.ugPeekTranspose || 0);
      $('label-peek-transpose').textContent = tr > 0 ? `+${tr}` : String(tr);

      // Update action button (either Open existing song in My Songs, or + Add This Version)
      const matchedRow = (state.ugRawResults || []).find(r => r.tab_url === state.ugPeekUrl);
      const existingId = matchedRow?.existing_song_id || data.existing_song_id || null;
      const alreadyMine = Boolean((matchedRow?.in_my_collection || data.in_my_collection) && existingId);

      importBtn.disabled = false;
      if (alreadyMine) {
        importBtn.className = 'pill-btn accent-outline';
        importBtn.textContent = '✓ In My Songs (Open)';
      } else {
        importBtn.className = 'pill-btn primary';
        importBtn.textContent = existingId
          ? '+ Add (In Band)'
          : (tr !== 0 ? `+ Add (Key ${tr > 0 ? '+' + tr : tr})` : '+ Add This Version');
      }

      const parsed = window.ChordEngine.parseSongContent(song.content || '', {
        transpose: tr,
        originalKey: song.original_key || ''
      });
      const baseKey = song.original_key || parsed.uniqueChords[0] || '';
      const playedKey = baseKey
        ? window.ChordEngine.transposeChord(baseKey, tr, parsed.preferFlats)
        : '';
      const capo = Number(song.capo || 0);
      const concertKey = (baseKey && capo > 0)
        ? window.ChordEngine.computeConcertKey(baseKey, tr, capo, parsed.preferFlats)
        : '';

      const isChordie = song.source === 'chordie' || String(song.source_url || '').includes('chordie.com');
      const srcBadge = isChordie
        ? `<span class="source-badge chordie">CHORDIE</span>`
        : `<span class="source-badge ug">UG</span>`;
      const ratingBadge = matchedRow?.rating
        ? `<span class="ug-rating-pill" style="font-size:12px">★ ${Number(matchedRow.rating).toFixed(1)}${matchedRow.votes ? ` (${Number(matchedRow.votes).toLocaleString()} votes)` : ''}</span>`
        : '';
      const keyBadge = playedKey
        ? `<span class="meta-badge key-badge" style="padding:2px 8px;font-size:11.5px">Key: ${escapeHtml(playedKey)}${capo > 0 ? ` • Capo ${capo} (Concert ${escapeHtml(concertKey)})` : ''}</span>`
        : (capo > 0 ? `<span class="meta-badge" style="padding:2px 8px;font-size:11.5px">Capo ${capo}</span>` : '');

      const chordsHtml = parsed.uniqueChords.length > 0
        ? `<div class="chord-preview-strip" style="margin-top:2px"><span>Chords (${parsed.uniqueChords.length}):</span>${parsed.uniqueChords.map(ch => `<button type="button" class="chord-preview-chip" style="border:none;cursor:pointer" data-popup-chord="${escapeHtml(ch)}" title="Tap to view ${escapeHtml(ch)} guitar chord diagram">${escapeHtml(ch)}</button>`).join('')}</div>`
        : '';

      metaEl.innerHTML = `
        <div class="ug-peek-title-row">
          <div>
            <span class="ug-peek-title">${escapeHtml(song.title || 'Untitled')}</span>
            ${song.artist ? `<span class="ug-peek-artist">— ${escapeHtml(song.artist)}</span>` : ''}
          </div>
          <div class="ug-peek-badges">
            ${srcBadge}
            ${keyBadge}
            ${ratingBadge}
          </div>
        </div>
        ${chordsHtml}
      `;

      sheetEl.innerHTML = parsed.blocks.map(block => {
        if (block.type === 'spacer') return `<div class="sheet-spacer"></div>`;
        if (block.type === 'section') return `<div class="sheet-section">${escapeHtml(block.label)}</div>`;
        if (block.type === 'tab') return `<pre class="sheet-tab-block">${escapeHtml(block.lines.join('\n'))}</pre>`;
        if (block.type === 'pair') {
          return `
            <div class="sheet-pair">
              <div class="sheet-chords">${renderChordSegmentsHtml(block.chordSegments)}</div>
              <div class="sheet-lyric">${escapeHtml(block.lyric)}</div>
            </div>
          `;
        }
        if (block.type === 'chords') {
          return `<div class="sheet-pair"><div class="sheet-chords">${renderChordSegmentsHtml(block.chordSegments)}</div></div>`;
        }
        return `<div class="sheet-lyric">${escapeHtml(block.text)}</div>`;
      }).join('');
    }

    async function openCatalogPeek(rawTabUrl, keepVersionsList = false) {
      if (!ensureLoggedIn() || !rawTabUrl) return;
      const cleanUrl = window.ChordEngine.stripTransientTransposeFromUrl(rawTabUrl);
      const urlTr = window.ChordEngine.extractTransposeFromUrl(rawTabUrl);

      // Ensure Search tab is visible inside Import modal (even if triggered from Tab 3 Paste Link!)
      const searchTabBtn = document.querySelector('[data-import-tab="search"]');
      if (searchTabBtn && !searchTabBtn.classList.contains('active')) {
        searchTabBtn.click();
      }

      if (!state.ugPeekOpen) {
        state.ugPeekScrollSaved = $('ug-search-results')?.scrollTop || 0;
      }
      state.ugPeekOpen = true;
      state.ugPeekUrl = cleanUrl;
      state.ugPeekTranspose = urlTr || 0;
      if (!keepVersionsList || !state.ugPeekVersions.some(v => v.tab_url === cleanUrl)) {
        state.ugPeekVersions = collectSiblingVersionsForUrl(cleanUrl);
      }

      $('ug-search-list-wrap')?.classList.add('hidden');
      $('ug-peek-view')?.classList.remove('hidden');
      renderPeekVersionPills();

      const cached = peekClientCache.get(cleanUrl);
      if (cached) {
        state.ugPeekData = cached;
        if (!urlTr && cached.suggested_transpose) {
          state.ugPeekTranspose = cached.suggested_transpose;
        }
        renderPeekLoadedChart();
        $('ug-peek-sheet').scrollTop = 0;
        return;
      }

      const reqId = ++state.ugPeekReqSeq;
      state.ugPeekData = null;
      $('label-peek-transpose').textContent = '0';
      $('btn-peek-import').disabled = true;
      $('btn-peek-import').textContent = 'Loading...';
      const clickedMeta = (state.ugRawResults || []).find(r => r.tab_url === cleanUrl);
      $('ug-peek-meta').innerHTML = `<div style="font-size:13.5px;color:var(--text-muted)">Loading preview for <strong>${escapeHtml(clickedMeta?.title || 'song')}</strong>...</div>`;
      $('ug-peek-sheet').innerHTML = `<div class="ug-search-placeholder" style="margin:8px 0">Fetching clean chord &amp; lyric sheet...</div>`;

      try {
        const res = await authFetch(`/api/catalog/preview?url=${encodeURIComponent(rawTabUrl)}`);
        const data = await res.json();
        if (reqId !== state.ugPeekReqSeq) return;
        if (!res.ok || !data.ok || !data.song) {
          throw new Error(data?.error || `Preview returned HTTP ${res.status}`);
        }
        while (peekClientCache.size >= 20) {
          const oldest = peekClientCache.keys().next().value;
          if (!oldest) break;
          peekClientCache.delete(oldest);
        }
        peekClientCache.set(cleanUrl, data);
        state.ugPeekData = data;
        if (!urlTr && data.suggested_transpose) {
          state.ugPeekTranspose = data.suggested_transpose;
        }
        // If preview came from Tab 3 pasted link and wasn't in search list, enrich pill title
        if (state.ugPeekVersions.length === 1 && state.ugPeekVersions[0].title === 'Preview') {
          state.ugPeekVersions[0].title = data.song.title;
          state.ugPeekVersions[0].artist = data.song.artist;
        }
        renderPeekVersionPills();
        renderPeekLoadedChart();
        $('ug-peek-sheet').scrollTop = 0;
      } catch (err) {
        if (reqId !== state.ugPeekReqSeq) return;
        $('ug-peek-meta').innerHTML = `<div style="font-size:13.5px;color:var(--danger)">Could not load preview</div>`;
        $('ug-peek-sheet').innerHTML = `<div class="ug-search-placeholder">${escapeHtml(err.message || 'Could not preview this version — try another version pill above!')}</div>`;
      }
    }

    async function importSingleCatalogUrl(tabUrl, transposeOffset = 0) {
      const lastSync = await window.OfflineDB.getMeta('lastSyncTime', 0);
      const deltaSince = lastSync > 0 ? Math.max(0, lastSync - 2000) : 0;
      const bodyPayload = transposeOffset
        ? {
            member_id: state.activeMemberId,
            duplicate_mode: 'collection',
            since: deltaSince,
            songs: [{ source_url: tabUrl, transpose: transposeOffset, needs_fetch: true }]
          }
        : {
            member_id: state.activeMemberId,
            duplicate_mode: 'collection',
            since: deltaSince,
            urls: [tabUrl]
          };
      const res = await authFetch('/api/songs/bulk-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      await window.OfflineDB.applyServerSnapshot(data, !data.isDelta);
      const local = await window.OfflineDB.loadLocalState();
      hydrateState(local);
      const matched = state.songs.find(s => s.source_url === tabUrl)
        || (Array.isArray(data.importedSongs) && data.importedSongs[0]);
      if (!matched || !matched.id) {
        const failReason = data.failedItems?.[0]?.reason;
        throw new Error(failReason || 'Could not read chord chart from that version');
      }
      for (const item of state.ugRawResults) {
        if (item.tab_url === tabUrl) {
          item.existing_song_id = matched.id;
          item.in_my_collection = true;
        }
      }
      const cached = peekClientCache.get(tabUrl);
      if (cached) {
        cached.existing_song_id = matched.id;
        cached.in_my_collection = true;
      }
      return matched;
    }

    $('btn-peek-back')?.addEventListener('click', () => {
      renderUgSearchResults();
      closeCatalogPeek();
    });

    $('ug-peek-versions')?.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-peek-switch-ver]');
      if (!pill) return;
      const nextUrl = pill.getAttribute('data-peek-switch-ver');
      if (nextUrl && nextUrl !== state.ugPeekUrl) {
        openCatalogPeek(nextUrl, true);
      }
    });

    $('btn-peek-trans-down')?.addEventListener('click', () => {
      if (!state.ugPeekData) return;
      let next = (state.ugPeekTranspose || 0) - 1;
      if (next < -11) next = 0;
      state.ugPeekTranspose = next;
      renderPeekLoadedChart();
    });

    $('btn-peek-trans-up')?.addEventListener('click', () => {
      if (!state.ugPeekData) return;
      let next = (state.ugPeekTranspose || 0) + 1;
      if (next > 11) next = 0;
      state.ugPeekTranspose = next;
      renderPeekLoadedChart();
    });

    $('ug-peek-view')?.addEventListener('click', (e) => {
      const chordEl = e.target.closest('[data-popup-chord]');
      if (chordEl) {
        showChordPopover(chordEl.getAttribute('data-popup-chord'));
      }
    });

    $('btn-peek-import')?.addEventListener('click', async () => {
      if (!state.ugPeekUrl || !state.ugPeekData) return;
      const matchedRow = (state.ugRawResults || []).find(r => r.tab_url === state.ugPeekUrl);
      const existingId = matchedRow?.existing_song_id || state.ugPeekData.existing_song_id || null;
      const alreadyMine = Boolean((matchedRow?.in_my_collection || state.ugPeekData.in_my_collection) && existingId);
      if (alreadyMine && existingId) {
        closeModal('modal-ug-import');
        openSongView(existingId);
        return;
      }
      const btn = $('btn-peek-import');
      btn.disabled = true;
      const origTxt = btn.textContent;
      btn.textContent = 'Adding...';
      try {
        const imported = await importSingleCatalogUrl(state.ugPeekUrl, state.ugPeekTranspose || 0);
        renderPeekVersionPills();
        renderPeekLoadedChart();
        showToast(`Added "${imported.title}" to your songs!`, {
          label: 'Open Song →',
          duration: 5500,
          onClick: () => {
            closeModal('modal-ug-import');
            openSongView(imported.id);
          }
        });
      } catch (err) {
        btn.disabled = false;
        btn.textContent = origTxt;
        showToast(err.message || 'Failed to import song');
      }
    });

    $('btn-peek-ug-url')?.addEventListener('click', () => {
      const firstUrl = (($('ug-urls-input')?.value || '')
        .split(/\r?\n|\s+/)
        .map(u => u.trim())
        .find(u => /^https?:\/\/[^/]*(?:ultimate-guitar|chordie)\.com\//i.test(u))) || '';
      if (!firstUrl) {
        showToast('Paste an Ultimate Guitar or Chordie.com song link first');
        return;
      }
      openCatalogPeek(firstUrl, false);
    });

    $('form-ug-search')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!ensureLoggedIn()) return;
      if (state.ugPeekOpen) closeCatalogPeek();
      const q = ($('ug-search-input').value || '').trim();
      if (!q) {
        showToast('Type a song title or artist name first');
        return;
      }
      const resultsEl = $('ug-search-results');
      const btnGo = $('btn-ug-search-go');
      btnGo.disabled = true;
      btnGo.textContent = 'Searching...';
      $('ug-results-toolbar')?.classList.add('hidden');
      // Always query 'both' so switching All / UG / Chordie pills afterward is 0ms instant!
      const fetchSource = 'both';
      const labelSource = state.ugSearchSource === 'chordie'
        ? 'Chordie.com'
        : (state.ugSearchSource === 'ug' ? 'Ultimate Guitar' : 'Ultimate Guitar & Chordie.com');
      resultsEl.innerHTML = `<div class="ug-search-placeholder">Searching ${labelSource} for “${escapeHtml(q)}”...</div>`;
      try {
        const res = await authFetch(`/api/catalog/search?q=${encodeURIComponent(q)}&source=${fetchSource}`);
        if (!res.ok) throw new Error(`Search returned ${res.status}`);
        const data = await res.json();
        const items = Array.isArray(data.results) ? data.results : [];
        state.ugRawResults = items;
        state.ugLoadedSource = fetchSource;
        state.ugMatchedArtist = data.matchedArtist || null;
        state.ugGroupBestPerSong = true;
        state.ugSortAlpha = false;
        state.ugSubFilter = '';
        updateSourceFilterPills();
        if ($('ug-results-filter')) {
          $('ug-results-filter').value = '';
          $('ug-results-filter').placeholder = data.matchedArtist
            ? `Filter ${data.matchedArtist} songs (e.g. type a title)...`
            : 'Filter within results...';
        }
        if (!items.length) {
          resultsEl.innerHTML = `<div class="ug-search-placeholder">No text Chords/Tabs found for “${escapeHtml(q)}”. Try a simpler song title or artist spelling!</div>`;
          return;
        }
        renderUgSearchResults();
      } catch (err) {
        resultsEl.innerHTML = `<div class="ug-search-placeholder">Connect to Wi-Fi / data to search online catalogs (${escapeHtml(err.message)}).</div>`;
      } finally {
        btnGo.disabled = false;
        btnGo.textContent = 'Search';
      }
    });

    $('ug-search-results')?.addEventListener('click', async (e) => {
      const peekBtn = e.target.closest('[data-peek-ug]');
      if (peekBtn) {
        const tabUrl = peekBtn.getAttribute('data-peek-ug');
        if (tabUrl) openCatalogPeek(tabUrl, false);
        return;
      }
      const altBtn = e.target.closest('[data-show-song-versions]');
      if (altBtn) {
        const title = altBtn.getAttribute('data-show-song-versions') || '';
        state.ugGroupBestPerSong = false;
        state.ugSubFilter = title;
        if ($('ug-results-filter')) $('ug-results-filter').value = title;
        renderUgSearchResults();
        return;
      }
      const openBtn = e.target.closest('[data-open-imported]');
      if (openBtn) {
        const sid = openBtn.getAttribute('data-open-imported');
        closeModal('modal-ug-import');
        openSongView(sid);
        return;
      }
      const addBtn = e.target.closest('[data-import-ug-one]');
      if (!addBtn) return;
      const tabUrl = addBtn.getAttribute('data-import-ug-one');
      if (!tabUrl) return;
      addBtn.disabled = true;
      const origLabel = addBtn.textContent;
      addBtn.textContent = 'Adding...';
      try {
        const matched = await importSingleCatalogUrl(tabUrl, 0);
        addBtn.outerHTML = `<button type="button" class="pill-btn accent-outline" data-open-imported="${escapeHtml(matched.id)}">✓ Open</button>`;
        showToast(`Added "${matched.title}" to your songs!`);
      } catch (err) {
        addBtn.disabled = false;
        addBtn.textContent = origLabel;
        showToast(err.message || 'Failed to import song');
      }
    });

    $('btn-paste-ug-clipboard')?.addEventListener('click', async () => {
      try {
        const clip = (await navigator.clipboard.readText() || '').trim();
        if (!clip) {
          showToast('Clipboard is empty — copy a link from Ultimate Guitar first');
          return;
        }
        const cur = ($('ug-urls-input').value || '').trim();
        $('ug-urls-input').value = cur ? `${cur}\n${clip}` : clip;
        showToast('Pasted link from clipboard!');
      } catch {
        $('ug-urls-input').focus();
        showToast('Long-press inside the box and tap Paste');
      }
    });

    $('btn-import-ug-urls').addEventListener('click', async () => {
      const urls = ($('ug-urls-input').value || '')
        .split(/\r?\n|\s+/)
        .map(u => u.trim())
        .filter(u => /^https?:\/\/[^/]*(?:ultimate-guitar|chordie)\.com\//i.test(u));
      if (!urls.length) {
        showToast('Paste an Ultimate Guitar or Chordie.com song link first');
        return;
      }
      const statusEl = $('import-preview-status');
      statusEl.classList.remove('hidden');
      statusEl.textContent = `Fetching song sheet (${urls.length} link${urls.length > 1 ? 's' : ''})...`;
      try {
        const lastSync = await window.OfflineDB.getMeta('lastSyncTime', 0);
        const deltaSince = lastSync > 0 ? Math.max(0, lastSync - 2000) : 0;
        const res = await authFetch('/api/songs/bulk-import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            member_id: state.activeMemberId,
            duplicate_mode: $('import-dup-mode').value,
            since: deltaSince,
            urls
          })
        });
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const data = await res.json();
        await window.OfflineDB.applyServerSnapshot(data, !data.isDelta);
        const local = await window.OfflineDB.loadLocalState();
        hydrateState(local);

        const fails = Array.isArray(data.failedItems) ? data.failedItems : [];
        if (data.total > 0) {
          $('ug-urls-input').value = fails.map(f => f.source_url).filter(Boolean).join('\n');
          const trNote = data.transposedCount ? `, ${data.transposedCount} personal key offset(s) applied` : '';
          const failNote = fails.length ? ` • ${fails.length} skipped: ${fails.map(f => f.reason).join(' | ')}` : '';
          statusEl.textContent = `Done! Imported ${data.total} song(s) into your collection (${data.created} newly added, ${data.linked} already in band catalog${trNote})${failNote}.`;
          showToast(`Imported ${data.total} song(s)!`);
        } else {
          const reasonMsg = fails.length
            ? fails.map(f => `${f.title}: ${f.reason}`).join(' | ')
            : 'Unsupported link — use an Ultimate Guitar song/Personal/Playlist Share link or Chordie.com song link.';
          statusEl.textContent = `Could not import link: ${reasonMsg}`;
          showToast('Could not import link — see details below');
        }
      } catch (err) {
        statusEl.textContent = `Failed to fetch UG link(s): ${err.message}`;
      }
    });

    $('pdf-file-input')?.addEventListener('change', (e) => {
      handleImportedFiles(e.target.files);
      e.target.value = '';
    });
    const pdfDz = $('pdf-dropzone');
    if (pdfDz) {
      pdfDz.addEventListener('dragover', (e) => { e.preventDefault(); pdfDz.classList.add('dragover'); });
      pdfDz.addEventListener('dragleave', () => pdfDz.classList.remove('dragover'));
      pdfDz.addEventListener('drop', (e) => {
        e.preventDefault();
        pdfDz.classList.remove('dragover');
        handleImportedFiles(e.dataTransfer.files);
      });
    }

    $('ug-file-input').addEventListener('change', (e) => {
      handleImportedFiles(e.target.files);
      e.target.value = '';
    });
    const dz = $('ug-dropzone');
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      handleImportedFiles(e.dataTransfer.files);
    });

    $('btn-copy-ug-script').addEventListener('click', async () => {
      await navigator.clipboard.writeText(window.ChordEngine.UG_CONSOLE_EXPORTER_SCRIPT);
      showToast('Copied UG Exporter Script to clipboard!');
    });

    // First-Run Setup Wizard Events
    let setupUsernameTouched = false;
    $('setup-admin-username')?.addEventListener('input', () => {
      setupUsernameTouched = Boolean($('setup-admin-username').value.trim());
    });
    $('setup-admin-name')?.addEventListener('input', (e) => {
      if (!setupUsernameTouched && $('setup-admin-username')) {
        const first = e.target.value.replace(/[“”"']/g, '').trim().split(/\s+/)[0] || '';
        $('setup-admin-username').value = first.toLowerCase().replace(/[^a-z0-9._-]/g, '');
      }
    });
    $('form-setup')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('setup-error-msg');
      errEl.classList.add('hidden');
      const payload = {
        band_name: $('setup-band-name').value.trim(),
        admin_name: $('setup-admin-name').value.trim(),
        admin_username: $('setup-admin-username').value.trim().toLowerCase(),
        admin_role: $('setup-admin-role').value.trim(),
        admin_password: $('setup-admin-password').value,
        emergency_password: $('setup-emergency-password').value,
        include_samples: $('setup-include-samples').checked
      };
      try {
        const res = await fetch('/api/setup', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) {
          errEl.textContent = data.error || 'Setup failed';
          errEl.classList.remove('hidden');
          return;
        }
        state.needsSetup = false;
        if (data.bandName) applyBandBranding(data.bandName);
        syncEmergencyVerifier(data.emergencyVerifier, data.hasEmergencyPassword);
        setLocalAuth(data.token, data.member);
        $('setup-admin-password').value = '';
        $('setup-emergency-password').value = '';
        closeModal('modal-setup');
        await triggerSync(true);
        showToast(`Welcome, ${data.member.name}! ${formatSongbookTitle(state.bandName)} is ready.`);
      } catch {
        errEl.textContent = 'Cannot reach server to complete setup.';
        errEl.classList.remove('hidden');
      }
    });

    // Admin Songbook Branding & Emergency Stage Password Form
    $('form-songbook-settings')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        band_name: $('settings-band-name').value.trim(),
        emergency_password: $('settings-emergency-pwd').value,
        clear_emergency_password: $('settings-clear-emergency')?.checked || false
      };
      try {
        const res = await authFetch('/api/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save settings');
        if (data.bandName) applyBandBranding(data.bandName);
        syncEmergencyVerifier(data.emergencyVerifier, data.hasEmergencyPassword);
        renderAccountAndAdminModal();
        showToast('Saved Songbook settings');
      } catch (err) {
        showToast(err.message || 'Failed to save settings');
      }
    });

    // Login Modal Events
    $('login-member-grid').addEventListener('click', (e) => {
      const card = e.target.closest('[data-login-pick]');
      if (!card) return;
      state.loginSelectedMemberId = card.getAttribute('data-login-pick');
      renderLoginModal();
      $('login-password-input').value = '';
      $('login-password-input').focus();
    });

    $('login-username-input').addEventListener('input', (e) => {
      const val = e.target.value.trim().toLowerCase();
      const matched = state.members.filter(m => !m.is_ghost).find(m =>
        (m.username || '').toLowerCase() === val || m.id.toLowerCase() === val || firstName(m.name).toLowerCase() === val
      );
      state.loginSelectedMemberId = matched ? matched.id : null;
      document.querySelectorAll('#login-member-grid [data-login-pick]').forEach(btn => {
        btn.classList.toggle('selected', Boolean(matched && btn.getAttribute('data-login-pick') === matched.id));
      });
      if (!matched) {
        $('login-password-prompt').textContent = 'Password';
      }
    });

    $('form-login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = $('login-username-input').value.trim();
      const password = $('login-password-input').value;
      const errEl = $('login-error-msg');
      errEl.classList.add('hidden');
      if (!username) return;

      const tryEmergencyOfflineUnlock = async () => {
        const verifier = state.emergencyVerifier || loadCachedEmergencyVerifier();
        if (!verifyEmergencyPassword(password, verifier)) return false;
        const lower = username.toLowerCase();
        const matched = state.members.find(m =>
          (m.username || '').toLowerCase() === lower ||
          m.id.toLowerCase() === lower ||
          firstName(m.name).toLowerCase() === lower
        );
        const cleanId = lower.replace(/[^a-z0-9._-]/g, '') || 'stage';
        const stageMember = matched
          ? { ...matched, is_offline_emergency: true }
          : {
              id: cleanId,
              username: cleanId,
              name: username,
              role: 'Offline Stage Unlock',
              avatar_color: '#f59e0b',
              is_admin: false,
              is_offline_emergency: true
            };
        setLocalAuth('', stageMember);
        $('login-password-input').value = '';
        closeModal('modal-login');
        try {
          const local = await window.OfflineDB.loadLocalState();
          hydrateState(local);
        } catch {}
        renderActiveMemberChip();
        showToast(`Emergency Offline Stage Mode unlocked for ${stageMember.name}`);
        return true;
      };

      if (!navigator.onLine) {
        if (await tryEmergencyOfflineUnlock()) return;
        errEl.textContent = 'Device is offline — connect to Wi-Fi to sign in (or enter the Admin Emergency Stage Password).';
        errEl.classList.remove('hidden');
        return;
      }

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (!res.ok) {
          if ((res.status === 503 || data?.offline) && await tryEmergencyOfflineUnlock()) {
            return;
          }
          errEl.textContent = data.error || 'Sign-in failed';
          errEl.classList.remove('hidden');
          return;
        }
        setLocalAuth(data.token, data.member);
        $('login-password-input').value = '';
        closeModal('modal-login');
        await triggerSync(true);
        showToast(`Signed in as ${data.member.name}`);
      } catch {
        if (await tryEmergencyOfflineUnlock()) return;
        errEl.textContent = 'Cannot reach server — connect online to sign in (or enter the Admin Emergency Stage Password).';
        errEl.classList.remove('hidden');
      }
    });

    // Account & Admin Full User CRUD Events
    $('btn-logout').addEventListener('click', async () => {
      if (!navigator.onLine) {
        const proceed = confirm(
          'You are currently OFFLINE.\n\nIf you sign out now, you will need Wi-Fi (or the Admin Emergency Password) to get back into your songbook. Sign out anyway?'
        );
        if (!proceed) return;
      }
      if (navigator.onLine) {
        try { await authFetch('/api/auth/logout', { method: 'POST' }); } catch {}
      }
      clearLocalAuth();
      try { await window.OfflineDB.clearAllLocalData(); } catch {}
      state.songs = [];
      state.setlists = [];
      state.memberSongsMap.clear();
      state.filterMode = 'mine';
      closeModal('modal-members', { force: true });
      await checkAuthSession();
      renderActiveMemberChip();
      openLoginModal();
      showToast('Signed out');
    });

    $('btn-edit-my-profile').addEventListener('click', () => {
      openUserCrudEditor(state.activeMemberId);
    });

    $('btn-admin-add-user').addEventListener('click', () => {
      openUserCrudEditor(null);
    });

    $('btn-cancel-user-crud').addEventListener('click', () => {
      $('form-user-crud').classList.add('hidden');
    });

    $('admin-users-list').addEventListener('click', async (e) => {
      const editBtn = e.target.closest('[data-edit-user]');
      if (editBtn) {
        openUserCrudEditor(editBtn.getAttribute('data-edit-user'));
        return;
      }
      const delBtn = e.target.closest('[data-delete-user]');
      if (delBtn) {
        const uid = delBtn.getAttribute('data-delete-user');
        const target = state.members.find(m => m.id === uid);
        if (!target) return;
        if (!confirm(`Remove ${target.name} from ${formatSongbookTitle(state.bandName)}? (Any songs they uploaded stay safely in the Full Band Catalog.)`)) {
          return;
        }
        try {
          const res = await authFetch(`/api/members/${encodeURIComponent(uid)}`, { method: 'DELETE' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Delete failed');
          if (state.filterMode === `member:${uid}`) state.filterMode = 'mine';
          await triggerSync(true);
          renderAccountAndAdminModal();
          showToast(`Removed ${target.name}`);
        } catch (err) {
          showToast(err.message || 'Failed to remove user');
        }
      }
    });

    $('crud-user-name').addEventListener('input', (e) => {
      if (!$('crud-user-id').value) {
        const first = e.target.value.replace(/[“”"']/g, '').trim().split(/\s+/)[0] || '';
        $('crud-user-username').value = first.toLowerCase().replace(/[^a-z0-9._-]/g, '');
      }
    });

    $('form-user-crud').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('crud-user-id').value;
      const accessLevel = $('crud-user-admin').value;
      const payload = {
        name: $('crud-user-name').value.trim(),
        username: $('crud-user-username').value.trim().toLowerCase(),
        role: $('crud-user-role').value.trim(),
        avatar_color: $('crud-user-color').value,
        is_admin: accessLevel === '1',
        is_ghost: accessLevel === 'ghost',
        password: $('crud-user-password').value,
        clear_password: $('crud-clear-password').checked
      };
      try {
        const res = await authFetch(id ? `/api/members/${encodeURIComponent(id)}` : '/api/members', {
          method: id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Save failed');
        if (data.member && state.authMember && data.member.id === state.authMember.id) {
          setLocalAuth(state.authToken, data.member);
        }
        $('form-user-crud').classList.add('hidden');
        await triggerSync(true);
        renderAccountAndAdminModal();
        showToast(id ? `Updated ${data.member.name}` : `Added ${data.member.name}`);
      } catch (err) {
        showToast(err.message || 'Failed to save user');
      }
    });

    // Share / Add Song to Bandmates' Lists Events (excludes Ghost users from Select All so only real bandmates are bulk-checked)
    $('btn-share-select-all').addEventListener('click', () => {
      document.querySelectorAll('#share-member-checkboxes input[name="share_member"]:not([data-is-ghost="1"])').forEach(cb => {
        cb.checked = true;
      });
    });

    $('form-share-song').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.currentSongId) return;
      const add_member_ids = [];
      const remove_member_ids = [];
      document.querySelectorAll('#share-member-checkboxes input[name="share_member"]').forEach(cb => {
        const mid = cb.value;
        const hadIt = Boolean(getMemberSong(mid, state.currentSongId).in_collection);
        if (cb.checked && !hadIt) add_member_ids.push(mid);
        else if (!cb.checked && hadIt && !cb.disabled) remove_member_ids.push(mid);
      });
      try {
        const lastSync = await window.OfflineDB.getMeta('lastSyncTime', 0);
        const deltaSince = lastSync > 0 ? Math.max(0, lastSync - 2000) : 0;
        const res = await authFetch(`/api/songs/${encodeURIComponent(state.currentSongId)}/share`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ add_member_ids, remove_member_ids, since: deltaSince })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Share failed');
        await window.OfflineDB.applyServerSnapshot(data, !data.isDelta);
        const local = await window.OfflineDB.loadLocalState();
        hydrateState(local);
        closeModal('modal-share-song');
        showToast(`Updated band lists (${data.added} added${data.removed ? `, ${data.removed} removed` : ''})`);
      } catch (err) {
        showToast(err.message || 'Connect online to update bandmates’ lists');
      }
    });

    // Setlist Builder interactions (coalesced rAF filter + My Songs / All Band scope toggle)
    let builderFilterRaf = null;
    $('setlist-song-filter').addEventListener('input', () => {
      if (builderFilterRaf) cancelAnimationFrame(builderFilterRaf);
      builderFilterRaf = requestAnimationFrame(() => {
        builderFilterRaf = null;
        renderSetlistBuilder();
      });
    });
    $('setlist-avail-scope')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-setlist-scope]');
      if (!btn) return;
      state.setlistBuilderScope = btn.getAttribute('data-setlist-scope') || 'all';
      renderSetlistBuilder();
    });
    $('setlist-available-songs').addEventListener('click', (e) => {
      const moreBtn = e.target.closest('[data-more-avail]');
      if (moreBtn) {
        state.setlistAvailLimit = (state.setlistAvailLimit || 80) + 80;
        renderSetlistBuilder();
        return;
      }
      const btn = e.target.closest('[data-add-to-setlist]');
      if (!btn) return;
      const sid = btn.getAttribute('data-add-to-setlist');
      if (!state.editingSetlistSongIds.includes(sid)) {
        state.editingSetlistSongIds.push(sid);
        renderSetlistBuilder();
      }
    });
    $('setlist-chosen-songs').addEventListener('click', (e) => {
      if (($('setlist-chosen-songs')._justDraggedUntil || 0) > Date.now()) return;
      const up = e.target.closest('[data-move-set-up]');
      if (up) {
        const i = Number(up.getAttribute('data-move-set-up'));
        if (i > 0) {
          [state.editingSetlistSongIds[i - 1], state.editingSetlistSongIds[i]] =
            [state.editingSetlistSongIds[i], state.editingSetlistSongIds[i - 1]];
          renderSetlistBuilder();
        }
        return;
      }
      const down = e.target.closest('[data-move-set-down]');
      if (down) {
        const i = Number(down.getAttribute('data-move-set-down'));
        if (i < state.editingSetlistSongIds.length - 1) {
          [state.editingSetlistSongIds[i + 1], state.editingSetlistSongIds[i]] =
            [state.editingSetlistSongIds[i], state.editingSetlistSongIds[i + 1]];
          renderSetlistBuilder();
        }
        return;
      }
      const rm = e.target.closest('[data-remove-set-idx]');
      if (rm) {
        state.editingSetlistSongIds.splice(Number(rm.getAttribute('data-remove-set-idx')), 1);
        renderSetlistBuilder();
      }
    });

    // Drag-and-Drop reordering inside Setlist Builder modal
    attachVerticalDragReorder($('setlist-chosen-songs'), '.drag-handle', '.builder-row', (fromIdx, toIdx) => {
      const validIds = state.editingSetlistSongIds.filter(id => state.songs.some(s => s.id === id));
      if (fromIdx < 0 || fromIdx >= validIds.length || toIdx < 0 || toIdx >= validIds.length) return;
      const [moved] = validIds.splice(fromIdx, 1);
      validIds.splice(toIdx, 0, moved);
      state.editingSetlistSongIds = validIds;
      renderSetlistBuilder();
    });

    $('form-setlist').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('edit-setlist-id').value || `set_${Date.now().toString(36)}`;
      const is_shared = state.authMember?.is_ghost ? false : ($('edit-setlist-shared').value === '1');
      const payload = {
        id,
        name: $('edit-setlist-name').value.trim(),
        is_shared,
        owner_id: is_shared ? 'band' : state.activeMemberId,
        gig_date: $('edit-setlist-date').value,
        song_ids: state.editingSetlistSongIds,
        deleted: false,
        updated_at: Date.now()
      };

      await persistSetlist(payload);
      state.filterMode = `setlist:${id}`;
      renderSidebar();
      renderLibrary();
      closeModal('modal-setlist', { force: true });
      showToast('Setlist saved');
    });

    $('btn-delete-setlist').addEventListener('click', async () => {
      if (!ensureLoggedIn()) return;
      const id = $('edit-setlist-id').value;
      if (!id || !confirm('Delete this setlist?')) return;
      await window.OfflineDB.putLocalSetlist({ id, deleted: true });
      let deletedOnServer = false;
      if (navigator.onLine) {
        try {
          const res = await authFetch(`/api/setlists/${encodeURIComponent(id)}`, { method: 'DELETE' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          deletedOnServer = true;
        } catch {}
      }
      if (!deletedOnServer) {
        await window.OfflineDB.queueOutbox({ type: 'delete_setlist', id });
      }
      state.filterMode = 'mine';
      closeModal('modal-setlist', { force: true });
      if (deletedOnServer) {
        await triggerSync();
        showToast('Setlist deleted');
      } else {
        const local = await window.OfflineDB.loadLocalState();
        hydrateState(local);
        showToast('Setlist deleted offline — queued for sync');
      }
    });

    // Universal Keyboard & Bluetooth Foot-Pedal Support (AirTurn, PageFlip, Donner, Lekato, iRig BlueTurn)
    // Works out-of-the-box in ALL standard pedal modes: PageUp/PageDown, Up/Down Arrows, Left/Right Arrows, and Space/Enter!
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.popoverChord) {
          hideChordPopover();
          return;
        }
        if ($('sidebar')?.classList.contains('open')) {
          closeMobileSidebar();
          return;
        }
        if (state.ugPeekOpen && !$('modal-ug-import')?.classList.contains('hidden')) {
          renderUgSearchResults();
          closeCatalogPeek();
          return;
        }
        if (state.speedPopoverOpen) {
          hideSpeedPopover();
          return;
        }
        const openModals = Array.from(document.querySelectorAll('.modal-overlay:not(.hidden)'))
          .filter(m => (m.id !== 'modal-login' && m.id !== 'modal-setup') || state.authMember);
        if (openModals.length > 0) {
          openModals.forEach(m => closeModal(m.id));
        } else if (state.gigMode) {
          exitGigMode();
        }
        return;
      }
      const activeEl = document.activeElement;
      const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl?.tagName);
      const anyModalOpen = document.querySelector('.modal-overlay:not(.hidden)');
      if (inField || anyModalOpen || !state.currentSongId) return;

      // Mode 4 (Space / Enter): Toggle hands-free Auto-Scroll unless keyboard user Tab-focused a control (:focus-visible)
      if (e.code === 'Space' || e.key === 'Enter') {
        if (activeEl && activeEl !== document.body && typeof activeEl.matches === 'function') {
          try {
            if (activeEl.matches('button:focus-visible, a:focus-visible, summary:focus-visible, [role="button"]:focus-visible')) {
              return;
            }
          } catch {}
        }
        e.preventDefault();
        if (state.autoScrollActive) stopAutoScroll(false);
        else startAutoScroll(false);
        return;
      }

      const scroller = $('song-scroll-container');
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const pageStep = Math.max(140, Math.round(scroller.clientHeight * 0.78));

      // Shift + Left/Right forces direct Prev/Next Song jump from a keyboard anytime
      if (e.shiftKey && state.activeSetlistContext && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        stepSetlistSong(e.key === 'ArrowRight' ? 1 : -1);
        return;
      }

      // Forward / Right Foot Pedal (PageDown, ArrowDown, ArrowRight):
      // Smoothly turns down 78% of screen; once at bottom of chart (or on 1-page songs), advances to Next Song in Setlist!
      if (e.key === 'PageDown' || e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (maxScroll > 24 && scroller.scrollTop < maxScroll - 22) {
          const nextTop = Math.min(maxScroll, scroller.scrollTop + pageStep);
          scroller.scrollTo({ top: nextTop, behavior: 'smooth' });
          if (nextTop >= maxScroll - 18 && state.activeSetlistContext) {
            showToast('Bottom of chart — tap pedal again for Next Song ▶');
          }
        } else if (state.activeSetlistContext) {
          stepSetlistSong(1);
        } else if (maxScroll > 24) {
          showToast('End of song');
        }
        return;
      }

      // Back / Left Foot Pedal (PageUp, ArrowUp, ArrowLeft):
      // Smoothly turns up 78% of screen; when at very top of chart in a Setlist, steps back to Previous Song!
      if (e.key === 'PageUp' || e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        if (scroller.scrollTop > 22) {
          const prevTop = Math.max(0, scroller.scrollTop - pageStep);
          scroller.scrollTo({ top: prevTop, behavior: 'smooth' });
        } else if (state.activeSetlistContext) {
          stepSetlistSong(-1);
        }
      }
    });

    // Android / Browser Hardware Back Button + Window Resize / Orientation Re-Wrap
    window.addEventListener('popstate', () => {
      backSentinelArmed = false;
      if (state.ugPeekOpen && !$('modal-ug-import')?.classList.contains('hidden')) {
        renderUgSearchResults();
        closeCatalogPeek();
        ensureBackSentinel();
        return;
      }
      const openModals = Array.from(document.querySelectorAll('.modal-overlay:not(.hidden)'))
        .filter(m => m.id !== 'modal-login' && m.id !== 'modal-setup');
      if (openModals.length > 0) {
        hideChordPopover();
        const topId = openModals[openModals.length - 1].id;
        closeModal(topId);
      } else if (state.gigMode) {
        exitGigMode();
      } else if (state.currentSongId) {
        closeSongView();
      }
      if (hasActiveDismissibleOverlay()) {
        ensureBackSentinel();
      }
    });

    let resizeWrapRaf = null;
    let lastStageWrapWidth = window.innerWidth || 0;
    window.addEventListener('resize', () => {
      const curW = window.innerWidth || 0;
      if (Math.abs(curW - lastStageWrapWidth) < 2) return;
      lastStageWrapWidth = curW;
      if (!isOverlaySidebarMode() && $('sidebar')?.classList.contains('open')) {
        closeMobileSidebar();
      } else {
        syncSidebarUiState();
      }
      if (!state.currentSongId) return;
      if (resizeWrapRaf) cancelAnimationFrame(resizeWrapRaf);
      resizeWrapRaf = requestAnimationFrame(() => {
        resizeWrapRaf = null;
        if (state.currentSongId) renderStageSong();
      });
    });

    // Network & Visibility listeners
    window.addEventListener('online', () => {
      updateSyncBadge();
      triggerSync();
      showToast('Back online — synced with band songbook');
    });
    window.addEventListener('offline', () => {
      updateSyncBadge();
      showToast('Offline mode active — full songbook available locally');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (state.currentSongId) acquireWakeLock();
        if (navigator.onLine) triggerSync(false, true);
      }
    });
  }

  // Register Service Worker for 100% Offline PWA startup
  async function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      try {
        await navigator.serviceWorker.register('/sw.js');
      } catch (err) {
        console.warn('SW registration skipped:', err);
      }
    }
  }

  // Verify persistent 365-day auth session with server (keeps offline auth intact when offline or behind captive venue Wi-Fi!)
  async function checkAuthSession() {
    if (!navigator.onLine) {
      if (!state.authMember) openLoginModal();
      return;
    }
    try {
      const res = await authFetch('/api/auth/me');
      if (!res.ok) {
        if (!state.authMember) openLoginModal();
        return;
      }
      const data = await res.json();
      // Guard against hotel/venue captive-portal HTML/JSON responses that aren't from Songbook
      if (!data || !Array.isArray(data.members) || typeof data.authenticated !== 'boolean') {
        return;
      }
      if (data.bandName) {
        applyBandBranding(data.bandName);
      }
      if (data.authenticated) {
        syncEmergencyVerifier(data.emergencyVerifier, data.hasEmergencyPassword);
      } else if (typeof data.hasEmergencyPassword === 'boolean') {
        state.hasEmergencyPassword = data.hasEmergencyPassword;
      }
      state.needsSetup = Boolean(data.needsSetup);
      if (state.needsSetup) {
        clearLocalAuth();
        openSetupModal();
        return;
      }
      if (data.members.length > 0) {
        state.members = data.members;
      }
      if (data.authenticated && data.member) {
        setLocalAuth(state.authToken, data.member);
      } else if (state.authMember?.is_offline_emergency) {
        // Keep stage unlock active so mid-gig Wi-Fi never interrupts a live set
        return;
      } else {
        clearLocalAuth();
        openLoginModal();
      }
    } catch {
      if (!state.authMember) openLoginModal();
    }
  }

  // Boot sequence: instant <15ms local IndexedDB render -> parallel non-flickering auth + delta sync
  async function boot() {
    applyTheme(state.theme);
    applyBandBranding(state.bandName);
    updateVersionBadge();
    bindEvents();
    if (window.SongwriterStudio) window.SongwriterStudio.initEvents();
    registerServiceWorker();

    let hadCachedData = false;
    try {
      const cached = await window.OfflineDB.loadLocalState();
      if (cached.songs.length > 0 || cached.members.length > 0) {
        hadCachedData = true;
        hydrateState(cached);
      }
    } catch (err) {
      console.warn('IndexedDB cold start:', err);
    }

    if (navigator.onLine) {
      if (state.authToken || state.authMember) {
        await Promise.allSettled([
          checkAuthSession(),
          triggerSync(false, hadCachedData)
        ]);
      } else {
        await checkAuthSession();
        if (state.authMember) {
          await triggerSync(false, hadCachedData);
        }
      }
    } else {
      await checkAuthSession();
      updateSyncBadge(false);
    }
    startRehearsalAutoPoll();
  }

  boot();
})();

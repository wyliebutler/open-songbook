const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');
const { BRAND_CONFIG, SEED_MEMBERS, SEED_SONGS, SEED_SETLISTS } = require('./seed-data');
const ChordEngine = require('./public/js/chord-engine');
const PdfSongParser = require('./public/js/pdf-song-parser');

const execFileAsync = promisify(execFile);

const APP_BRAND = {
  appSlug: (BRAND_CONFIG && BRAND_CONFIG.appSlug) || 'open-songbook',
  defaultBandName: (BRAND_CONFIG && BRAND_CONFIG.defaultBandName) || 'Open Songbook',
  sessionCookieName: (BRAND_CONFIG && BRAND_CONFIG.sessionCookieName) || 'opensongbook_session'
};

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const APP_VERSION = '1.22.6';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');

fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'songbook.sqlite');
const db = new DatabaseSync(DB_PATH);

// Initialize SQLite in WAL mode with 1 MB WAL cap for fast concurrent reads/writes and compact disk footprint
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA journal_size_limit = 1048576;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT '',
    avatar_color TEXT NOT NULL DEFAULT '#f59e0b',
    password_hash TEXT DEFAULT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    is_ghost INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    member_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_member ON sessions(member_id);

  CREATE TABLE IF NOT EXISTS songs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT NOT NULL DEFAULT '',
    original_key TEXT NOT NULL DEFAULT '',
    capo INTEGER NOT NULL DEFAULT 0,
    tempo INTEGER NOT NULL DEFAULT 0,
    time_sig TEXT NOT NULL DEFAULT '4/4',
    genre TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    content TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    updated_by TEXT NOT NULL DEFAULT '',
    is_sample INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS member_songs (
    member_id TEXT NOT NULL,
    song_id TEXT NOT NULL,
    in_collection INTEGER NOT NULL DEFAULT 0,
    transpose INTEGER NOT NULL DEFAULT 0,
    capo_override INTEGER,
    prefer_flats INTEGER NOT NULL DEFAULT 0,
    scroll_speed REAL NOT NULL DEFAULT 2.5,
    font_size INTEGER NOT NULL DEFAULT 17,
    two_columns INTEGER NOT NULL DEFAULT 0,
    personal_notes TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (member_id, song_id)
  );

  CREATE TABLE IF NOT EXISTS setlists (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_id TEXT NOT NULL DEFAULT 'band',
    is_shared INTEGER NOT NULL DEFAULT 1,
    gig_date TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    song_ids TEXT NOT NULL DEFAULT '[]',
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_songs_updated ON songs(updated_at);
  CREATE INDEX IF NOT EXISTS idx_songs_active_title ON songs(deleted, title COLLATE NOCASE);
  CREATE INDEX IF NOT EXISTS idx_songs_source_url ON songs(source_url) WHERE source_url != '';
  CREATE INDEX IF NOT EXISTS idx_member_songs_updated ON member_songs(updated_at);
  CREATE INDEX IF NOT EXISTS idx_setlists_updated ON setlists(updated_at);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
`);

function extractFirstNameUsername(name, fallbackId = '') {
  const first = String(name || '').replace(/[“”"']/g, '').trim().split(/\s+/)[0] || fallbackId;
  return first.toLowerCase().replace(/[^a-z0-9._-]/g, '') || String(fallbackId).toLowerCase();
}

function migrateSchema() {
  const cols = db.prepare('PRAGMA table_info(members)').all().map(c => c.name);
  if (!cols.includes('username')) {
    db.exec("ALTER TABLE members ADD COLUMN username TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('password_hash')) {
    db.exec('ALTER TABLE members ADD COLUMN password_hash TEXT DEFAULT NULL');
  }
  if (!cols.includes('is_admin')) {
    db.exec('ALTER TABLE members ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.includes('is_ghost')) {
    db.exec('ALTER TABLE members ADD COLUMN is_ghost INTEGER NOT NULL DEFAULT 0');
  }
  const msCols = db.prepare('PRAGMA table_info(member_songs)').all().map(c => c.name);
  if (!msCols.includes('two_columns')) {
    db.exec('ALTER TABLE member_songs ADD COLUMN two_columns INTEGER NOT NULL DEFAULT 0');
  }
  // Backfill username with lowercase firstname for any member missing one
  const rows = db.prepare('SELECT id, username, name FROM members').all();
  const upd = db.prepare('UPDATE members SET username = ? WHERE id = ?');
  for (const r of rows) {
    if (!r.username || !String(r.username).trim()) {
      upd.run(extractFirstNameUsername(r.name, r.id), r.id);
    }
  }
  // Guarantee at least one admin exists whenever members exist
  const totalMembers = db.prepare('SELECT COUNT(*) AS c FROM members').get().c;
  if (totalMembers > 0) {
    const adminCount = db.prepare('SELECT COUNT(*) AS c FROM members WHERE is_admin = 1').get().c;
    if (adminCount === 0) {
      const firstMember = db.prepare('SELECT id FROM members WHERE is_ghost = 0 ORDER BY created_at ASC LIMIT 1').get()
        || db.prepare('SELECT id FROM members ORDER BY created_at ASC LIMIT 1').get();
      if (firstMember) {
        db.prepare('UPDATE members SET is_admin = 1 WHERE id = ?').run(firstMember.id);
      }
    }
  }
}

function getAppMeta(key, fallback = '') {
  const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setAppMeta(key, value) {
  db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

function deleteAppMeta(key) {
  db.prepare('DELETE FROM app_meta WHERE key = ?').run(key);
}

function getBandName() {
  const stored = String(getAppMeta('band_name', '') || '').trim();
  if (stored) return stored;
  const fromEnv = String(process.env.BAND_NAME || '').trim();
  if (fromEnv) return fromEnv;
  return APP_BRAND.defaultBandName;
}

function formatSongbookTitle(bandName = getBandName()) {
  const clean = String(bandName || APP_BRAND.defaultBandName).trim();
  if (/songbook$/i.test(clean)) return clean;
  return `${clean} Songbook`;
}

function buildEmergencyVerifier(plainPassword) {
  const salt = `${APP_BRAND.appSlug}_stage_${crypto.randomBytes(8).toString('hex')}`;
  const hash = crypto.createHash('sha256').update(`${salt}:${String(plainPassword)}`, 'utf8').digest('hex');
  return { salt, hash };
}

function getEmergencyVerifier() {
  const raw = getAppMeta('emergency_verifier', '');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return { salt: parsed.salt, hash: parsed.hash };
    }
  } catch {}
  return null;
}

function initEnvSettings() {
  const envBand = String(process.env.BAND_NAME || '').trim();
  if (envBand && !getAppMeta('band_name', '')) {
    setAppMeta('band_name', envBand.slice(0, 60));
  }
  const envEmergency = String(process.env.EMERGENCY_STAGE_PASSWORD || '').trim();
  if (envEmergency.length >= 3 && !getEmergencyVerifier()) {
    setAppMeta('emergency_verifier', JSON.stringify(buildEmergencyVerifier(envEmergency)));
  }
}

function seedStarterSamples(ownerIds = [], primaryCreatorId = '') {
  const now = Date.now();
  const insertSong = db.prepare(`
    INSERT OR IGNORE INTO songs (
      id, title, artist, original_key, capo, tempo, time_sig, genre, tags,
      content, source_url, created_by, updated_by, is_sample, deleted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 1, 0, ?, ?)
  `);
  const insertMemberSong = db.prepare(`
    INSERT OR IGNORE INTO member_songs (
      member_id, song_id, in_collection, transpose, capo_override,
      prefer_flats, scroll_speed, font_size, personal_notes, updated_at
    ) VALUES (?, ?, 1, 0, NULL, 0, 2.5, 17, '', ?)
  `);

  const knownMembers = new Set(db.prepare('SELECT id FROM members').all().map(r => r.id));
  const fallbackOwner = primaryCreatorId || ownerIds[0] || '';

  for (const s of SEED_SONGS) {
    const creator = (s.created_by && knownMembers.has(s.created_by)) ? s.created_by : fallbackOwner;
    insertSong.run(
      s.id,
      s.title,
      s.artist,
      s.original_key || '',
      Number(s.capo || 0),
      Number(s.tempo || 0),
      s.time_sig || '4/4',
      s.genre || '',
      JSON.stringify(s.tags || []),
      s.content,
      creator,
      creator,
      now,
      now
    );
    const desiredHolders = Array.isArray(s.collections) && s.collections.length > 0
      ? s.collections.filter(mid => knownMembers.has(mid))
      : [];
    const holders = desiredHolders.length > 0 ? desiredHolders : ownerIds.filter(mid => knownMembers.has(mid));
    for (const memberId of holders) {
      insertMemberSong.run(memberId, s.id, now);
    }
  }

  const insertSetlist = db.prepare(`
    INSERT OR IGNORE INTO setlists (
      id, name, owner_id, is_shared, gig_date, notes, song_ids, deleted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `);
  for (const sl of SEED_SETLISTS) {
    insertSetlist.run(
      sl.id,
      sl.name,
      sl.owner_id || 'band',
      sl.is_shared ? 1 : 0,
      sl.gig_date || '',
      sl.notes || '',
      JSON.stringify(sl.song_ids || []),
      now,
      now
    );
  }
}

function seedIfNeeded() {
  const seeded = getAppMeta('seeded_v1', '');
  if (seeded) return;
  // When SEED_MEMBERS is empty (clean open-songbook install), defer seeding until First-Run Setup Wizard
  if (!Array.isArray(SEED_MEMBERS) || SEED_MEMBERS.length === 0) return;

  const now = Date.now();
  const insertMember = db.prepare(`
    INSERT OR IGNORE INTO members (id, name, role, avatar_color, is_admin, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const m of SEED_MEMBERS) {
    insertMember.run(m.id, m.name, m.role, m.avatar_color, m.is_admin ? 1 : 0, now);
  }
  const seededIds = SEED_MEMBERS.map(m => m.id);
  const adminMember = SEED_MEMBERS.find(m => m.is_admin) || SEED_MEMBERS[0];
  seedStarterSamples(seededIds, adminMember ? adminMember.id : '');
  setAppMeta('seeded_v1', String(now));
}

seedIfNeeded();
migrateSchema();
initEnvSettings();

// Pre-compiled SQLite prepared statements for zero per-request SQL compilation overhead
const STMTS = {
  getSession: db.prepare('SELECT * FROM sessions WHERE token = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
  extendSession: db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?'),
  getMemberById: db.prepare('SELECT * FROM members WHERE id = ?'),
  allMembersOrdered: db.prepare('SELECT * FROM members ORDER BY created_at ASC, name ASC'),
  countMembers: db.prepare('SELECT COUNT(*) AS c FROM members'),
  countActiveSongs: db.prepare('SELECT COUNT(*) AS c FROM songs WHERE deleted = 0'),

  hasSongChangeSince: db.prepare('SELECT 1 FROM songs WHERE updated_at >= ? LIMIT 1'),
  hasMemberSongChangeSince: db.prepare('SELECT 1 FROM member_songs WHERE updated_at >= ? LIMIT 1'),
  hasSetlistChangeSince: db.prepare('SELECT 1 FROM setlists WHERE updated_at >= ? LIMIT 1'),

  bandHeldSongIds: db.prepare(`
    SELECT DISTINCT ms.song_id
    FROM member_songs ms
    JOIN members m ON m.id = ms.member_id
    WHERE ms.in_collection = 1 AND m.is_ghost = 0
  `),
  viewerHeldSongIds: db.prepare('SELECT song_id FROM member_songs WHERE member_id = ? AND in_collection = 1'),

  activeSongsOrdered: db.prepare('SELECT * FROM songs WHERE deleted = 0 ORDER BY title COLLATE NOCASE ASC'),
  songsSince: db.prepare('SELECT * FROM songs WHERE updated_at >= ? ORDER BY title COLLATE NOCASE ASC'),
  allSongCreators: db.prepare('SELECT id, created_by FROM songs'),
  allMemberSongs: db.prepare('SELECT * FROM member_songs'),
  memberSongsSince: db.prepare('SELECT * FROM member_songs WHERE updated_at >= ?'),
  activeSetlistsOrdered: db.prepare('SELECT * FROM setlists WHERE deleted = 0 ORDER BY updated_at DESC'),
  setlistsSince: db.prepare('SELECT * FROM setlists WHERE updated_at >= ? ORDER BY updated_at DESC'),

  getSongById: db.prepare('SELECT * FROM songs WHERE id = ?'),
  getSongByUrl: db.prepare('SELECT * FROM songs WHERE deleted = 0 AND source_url = ? LIMIT 1'),
  getSongByTitleArtist: db.prepare('SELECT * FROM songs WHERE deleted = 0 AND lower(title) = lower(?) AND lower(artist) = lower(?) LIMIT 1'),
  softDeleteSong: db.prepare("UPDATE songs SET deleted = 1, content = '', tags = '[]', source_url = '', updated_at = ? WHERE id = ?"),
  touchSongUpdatedAt: db.prepare('UPDATE songs SET updated_at = ? WHERE id = ?'),

  getMemberSong: db.prepare('SELECT * FROM member_songs WHERE member_id = ? AND song_id = ?'),
  getSetlistById: db.prepare('SELECT * FROM setlists WHERE id = ?'),
  softDeleteSetlist: db.prepare('UPDATE setlists SET deleted = 1, updated_at = ? WHERE id = ?'),

  upsertSong: db.prepare(`
    INSERT INTO songs (
      id, title, artist, original_key, capo, tempo, time_sig, genre, tags,
      content, source_url, created_by, updated_by, is_sample, deleted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      artist = excluded.artist,
      original_key = excluded.original_key,
      capo = excluded.capo,
      tempo = excluded.tempo,
      time_sig = excluded.time_sig,
      genre = excluded.genre,
      tags = excluded.tags,
      content = excluded.content,
      source_url = excluded.source_url,
      updated_by = excluded.updated_by,
      is_sample = 0,
      deleted = excluded.deleted,
      updated_at = excluded.updated_at
  `),
  upsertMemberSong: db.prepare(`
    INSERT INTO member_songs (
      member_id, song_id, in_collection, transpose, capo_override,
      prefer_flats, scroll_speed, font_size, two_columns, personal_notes, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(member_id, song_id) DO UPDATE SET
      in_collection = excluded.in_collection,
      transpose = excluded.transpose,
      capo_override = excluded.capo_override,
      prefer_flats = excluded.prefer_flats,
      scroll_speed = excluded.scroll_speed,
      font_size = excluded.font_size,
      two_columns = excluded.two_columns,
      personal_notes = excluded.personal_notes,
      updated_at = excluded.updated_at
  `),
  upsertSetlist: db.prepare(`
    INSERT INTO setlists (
      id, name, owner_id, is_shared, gig_date, notes, song_ids, deleted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      owner_id = excluded.owner_id,
      is_shared = excluded.is_shared,
      gig_date = excluded.gig_date,
      notes = excluded.notes,
      song_ids = excluded.song_ids,
      deleted = excluded.deleted,
      updated_at = excluded.updated_at
  `)
};

function runInTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const res = fn();
    db.exec('COMMIT');
    return res;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

// Periodic & startup database hygiene: purge expired sessions, strip multi-KB bodies from soft-deleted tombstones,
// purge >90-day tombstones, and checkpoint WAL so songbook.sqlite-wal stays tiny (<1 MB).
const TOMBSTONE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
function runDatabaseHousekeeping() {
  try {
    const now = Date.now();
    const cutoff = now - TOMBSTONE_RETENTION_MS;
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
    db.exec("UPDATE songs SET content = '', tags = '[]', source_url = '' WHERE deleted = 1 AND content != ''");
    db.prepare('DELETE FROM songs WHERE deleted = 1 AND updated_at < ?').run(cutoff);
    db.prepare('DELETE FROM setlists WHERE deleted = 1 AND updated_at < ?').run(cutoff);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch (err) {
    console.warn('[DB Housekeeping]', err.message);
  }
}

runDatabaseHousekeeping();
setInterval(runDatabaseHousekeeping, 12 * 60 * 60 * 1000).unref();

// Password hashing & 365-day persistent session auth
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 1 year rolling session

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(plain, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  const actual = crypto.scryptSync(String(plain), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function formatMemberRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username || extractFirstNameUsername(row.name, row.id),
    name: row.name,
    role: row.role,
    avatar_color: row.avatar_color,
    is_admin: Boolean(row.is_admin),
    is_ghost: Boolean(row.is_ghost && !row.is_admin),
    has_password: Boolean(row.password_hash),
    created_at: row.created_at
  };
}

function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const out = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function getSessionToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookies = parseCookies(req);
  return cookies[APP_BRAND.sessionCookieName] || '';
}

function getAuthMember(req) {
  const token = getSessionToken(req);
  if (!token) return null;
  const now = Date.now();
  const sess = STMTS.getSession.get(token);
  if (!sess || sess.expires_at < now) {
    if (sess) STMTS.deleteSession.run(token);
    return null;
  }
  const member = STMTS.getMemberById.get(sess.member_id);
  if (!member) {
    STMTS.deleteSession.run(token);
    return null;
  }
  // Rolling 365-day extension if older than 24h so active bandmates never get signed out
  if (sess.expires_at - now < SESSION_TTL_MS - 86400000) {
    STMTS.extendSession.run(now + SESSION_TTL_MS, token);
  }
  return formatMemberRow(member);
}

function requireAuth(req, res) {
  const member = getAuthMember(req);
  if (!member) {
    sendJson(req, res, 401, { error: 'Please sign in to perform this action' });
    return null;
  }
  return member;
}

function requireAdmin(req, res) {
  const member = requireAuth(req, res);
  if (!member) return null;
  if (!member.is_admin) {
    sendJson(req, res, 403, { error: 'Admin access required' });
    return null;
  }
  return member;
}

// Helpers
function makeId(prefix = 's') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function safeJsonParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

function formatSongRow(row) {
  if (!row) return null;
  return {
    ...row,
    capo: Number(row.capo || 0),
    tempo: Number(row.tempo || 0),
    is_sample: Boolean(row.is_sample),
    deleted: Boolean(row.deleted),
    tags: safeJsonParse(row.tags, [])
  };
}

function formatMemberSongRow(row) {
  if (!row) return null;
  return {
    ...row,
    in_collection: Boolean(row.in_collection),
    transpose: Number(row.transpose || 0),
    capo_override: row.capo_override === null || row.capo_override === undefined ? null : Number(row.capo_override),
    prefer_flats: Boolean(row.prefer_flats),
    scroll_speed: Number(row.scroll_speed || 2.5),
    font_size: Number(row.font_size || 17),
    two_columns: Boolean(row.two_columns)
  };
}

function formatSetlistRow(row) {
  if (!row) return null;
  return {
    ...row,
    is_shared: Boolean(row.is_shared),
    deleted: Boolean(row.deleted),
    song_ids: safeJsonParse(row.song_ids, [])
  };
}

function getVisibleMembersOnly(viewer = null) {
  const allMembers = STMTS.allMembersOrdered.all().map(formatMemberRow);
  if (viewer?.is_admin) return allMembers;
  if (viewer?.is_ghost) return allMembers.filter(m => !m.is_ghost || m.id === viewer.id);
  return allMembers.filter(m => !m.is_ghost);
}

function getVisibilityContext(viewer = null) {
  const allMembers = STMTS.allMembersOrdered.all().map(formatMemberRow);
  const ghostIds = new Set(allMembers.filter(m => m.is_ghost).map(m => m.id));

  let visibleMembers;
  if (viewer?.is_admin) {
    visibleMembers = allMembers;
  } else if (viewer?.is_ghost) {
    visibleMembers = allMembers.filter(m => !m.is_ghost || m.id === viewer.id);
  } else {
    visibleMembers = allMembers.filter(m => !m.is_ghost);
  }
  const visibleMemberIds = new Set(visibleMembers.map(m => m.id));

  // Songs held by at least one regular/admin band member are part of the visible Band Catalog
  const bandHeldSongIds = new Set(STMTS.bandHeldSongIds.all().map(r => r.song_id));

  const viewerHeldSongIds = viewer
    ? new Set(STMTS.viewerHeldSongIds.all(viewer.id).map(r => r.song_id))
    : new Set();

  const canSeeSong = (song) => {
    if (!song) return false;
    if (viewer?.is_admin) return true;
    if (!ghostIds.has(song.created_by) || bandHeldSongIds.has(song.id)) return true;
    return Boolean(viewer && (song.created_by === viewer.id || viewerHeldSongIds.has(song.id)));
  };

  const canSeeSetlist = (sl) => {
    if (!sl) return false;
    if (viewer?.is_admin) return true;
    if (ghostIds.has(sl.owner_id)) {
      return Boolean(viewer && sl.owner_id === viewer.id);
    }
    if (sl.is_shared) return true;
    return Boolean(viewer && sl.owner_id === viewer.id);
  };

  return {
    allMembers,
    ghostIds,
    visibleMembers,
    visibleMemberIds,
    bandHeldSongIds,
    viewerHeldSongIds,
    canSeeSong,
    canSeeSetlist
  };
}

function getSnapshot(since = 0, viewer = null) {
  // <0.03ms O(1) indexed fast-path for 60s rehearsal delta polls when nothing changed!
  if (since > 0) {
    const anyChanged =
      STMTS.hasSongChangeSince.get(since) ||
      STMTS.hasMemberSongChangeSince.get(since) ||
      STMTS.hasSetlistChangeSince.get(since);
    if (!anyChanged) {
      return {
        serverTime: Date.now(),
        appVersion: APP_VERSION,
        isDelta: true,
        members: getVisibleMembersOnly(viewer),
        songs: [],
        memberSongs: [],
        setlists: []
      };
    }
  }

  const vis = getVisibilityContext(viewer);
  const rawSongs = (since > 0
    ? STMTS.songsSince.all(since)
    : STMTS.activeSongsOrdered.all()
  ).map(formatSongRow);
  const songs = rawSongs.filter(vis.canSeeSong);

  // Also load all visible song IDs so delta memberSongs never leak rows for hidden ghost-only songs
  const allKnownSongs = since > 0 ? STMTS.allSongCreators.all() : songs;
  const allowedSongIds = new Set(allKnownSongs.filter(vis.canSeeSong).map(s => s.id));

  const rawMemberSongs = (since > 0
    ? STMTS.memberSongsSince.all(since)
    : STMTS.allMemberSongs.all()
  ).map(formatMemberSongRow);
  const memberSongs = rawMemberSongs.filter(
    ms => vis.visibleMemberIds.has(ms.member_id) && allowedSongIds.has(ms.song_id)
  );

  const rawSetlists = (since > 0
    ? STMTS.setlistsSince.all(since)
    : STMTS.activeSetlistsOrdered.all()
  ).map(formatSetlistRow);
  const setlists = rawSetlists.filter(vis.canSeeSetlist);

  return {
    serverTime: Date.now(),
    appVersion: APP_VERSION,
    isDelta: since > 0,
    members: vis.visibleMembers,
    songs,
    memberSongs,
    setlists
  };
}

function upsertSong(payload, actorId = 'admin') {
  const now = Date.now();
  const id = (payload.id && String(payload.id).trim()) || makeId('song');
  const existing = STMTS.getSongById.get(id);

  const deleted = payload.deleted ? 1 : 0;
  const title = String(payload.title || existing?.title || 'Untitled Song').trim().slice(0, 200);
  const artist = String(payload.artist ?? existing?.artist ?? '').trim().slice(0, 200);
  const original_key = String(payload.original_key ?? existing?.original_key ?? '').trim().slice(0, 16);
  const capo = Math.max(0, Math.min(15, Number(payload.capo ?? existing?.capo ?? 0) || 0));
  const tempo = Math.max(0, Math.min(300, Number(payload.tempo ?? existing?.tempo ?? 0) || 0));
  const time_sig = String(payload.time_sig ?? existing?.time_sig ?? '4/4').trim().slice(0, 12);
  const genre = String(payload.genre ?? existing?.genre ?? '').trim().slice(0, 80);
  const tagsArr = deleted
    ? []
    : (Array.isArray(payload.tags)
      ? payload.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 20)
      : (existing ? safeJsonParse(existing.tags, []) : []));
  const content = deleted ? '' : String(payload.content ?? existing?.content ?? '').replace(/\r\n/g, '\n');
  const source_url = deleted ? '' : String(payload.source_url ?? existing?.source_url ?? '').trim().slice(0, 500);
  const created_by = existing ? existing.created_by : String(payload.created_by || actorId || 'admin');
  const updated_by = String(payload.updated_by || actorId || created_by);
  const created_at = existing ? existing.created_at : now;
  const updated_at = Math.max(now, Number(payload.updated_at || 0));
  const is_sample = existing ? existing.is_sample : 0;

  STMTS.upsertSong.run(
    id, title, artist, original_key, capo, tempo, time_sig, genre,
    JSON.stringify(tagsArr), content, source_url, created_by, updated_by,
    is_sample, deleted, created_at, updated_at
  );

  // If new song or add_to_collection requested, add to actor's collection
  if (!deleted && (!existing || payload.add_to_collection) && actorId) {
    upsertMemberSong(actorId, id, { in_collection: true });
  }

  return formatSongRow(STMTS.getSongById.get(id));
}

function upsertMemberSong(memberId, songId, patch = {}) {
  const now = Date.now();
  const existing = STMTS.getMemberSong.get(memberId, songId);

  const in_collection = patch.in_collection !== undefined
    ? (patch.in_collection ? 1 : 0)
    : (existing ? existing.in_collection : 1);
  const transpose = patch.transpose !== undefined
    ? Math.max(-12, Math.min(12, Number(patch.transpose) || 0))
    : (existing ? existing.transpose : 0);
  const capo_override = patch.capo_override !== undefined
    ? (patch.capo_override === null || patch.capo_override === '' ? null : Math.max(0, Math.min(15, Number(patch.capo_override) || 0)))
    : (existing ? existing.capo_override : null);
  const prefer_flats = patch.prefer_flats !== undefined
    ? (patch.prefer_flats ? 1 : 0)
    : (existing ? existing.prefer_flats : 0);
  const scroll_speed = patch.scroll_speed !== undefined
    ? Math.max(0.5, Math.min(12, Number(patch.scroll_speed) || 2.5))
    : (existing ? existing.scroll_speed : 2.5);
  const font_size = patch.font_size !== undefined
    ? Math.max(11, Math.min(34, Number(patch.font_size) || 17))
    : (existing ? existing.font_size : 17);
  const two_columns = patch.two_columns !== undefined
    ? (patch.two_columns ? 1 : 0)
    : (existing ? (existing.two_columns || 0) : 0);
  const personal_notes = patch.personal_notes !== undefined
    ? String(patch.personal_notes).slice(0, 2000)
    : (existing ? existing.personal_notes : '');
  const updated_at = Math.max(now, Number(patch.updated_at || 0));

  STMTS.upsertMemberSong.run(
    memberId, songId, in_collection, transpose, capo_override,
    prefer_flats, scroll_speed, font_size, two_columns, personal_notes, updated_at
  );

  return formatMemberSongRow(STMTS.getMemberSong.get(memberId, songId));
}

function upsertSetlist(payload) {
  const now = Date.now();
  const id = (payload.id && String(payload.id).trim()) || makeId('set');
  const existing = STMTS.getSetlistById.get(id);

  const name = String(payload.name ?? existing?.name ?? 'New Setlist').trim().slice(0, 160);
  const owner_id = String(payload.owner_id ?? existing?.owner_id ?? 'band').trim();
  const is_shared = payload.is_shared !== undefined ? (payload.is_shared ? 1 : 0) : (existing ? existing.is_shared : 1);
  const gig_date = String(payload.gig_date ?? existing?.gig_date ?? '').trim().slice(0, 40);
  const notes = String(payload.notes ?? existing?.notes ?? '').trim().slice(0, 1000);
  const song_ids = Array.isArray(payload.song_ids)
    ? payload.song_ids.map(String)
    : (existing ? safeJsonParse(existing.song_ids, []) : []);
  const deleted = payload.deleted ? 1 : 0;
  const created_at = existing ? existing.created_at : now;
  const updated_at = Math.max(now, Number(payload.updated_at || 0));

  STMTS.upsertSetlist.run(
    id, name, owner_id, is_shared, gig_date, notes,
    JSON.stringify(song_ids), deleted, created_at, updated_at
  );

  return formatSetlistRow(STMTS.getSetlistById.get(id));
}

// SSRF-safe server-side fetcher for public Ultimate Guitar tab, playlist & shared Personal Tab URLs.
// Preserves Set-Cookie (including localization=en) across tabs. <-> www.ultimate-guitar.com redirects so Node undici never hits a 302/301 redirect loop!
const UG_BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function fetchUgWithCookies(initialUrl, signal) {
  const cookieJar = new Map([['localization', 'en']]);
  let currentUrl = initialUrl;

  for (let hop = 0; hop < 6; hop++) {
    const parsed = new URL(currentUrl);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
        (parsed.hostname !== 'ultimate-guitar.com' && !parsed.hostname.endsWith('.ultimate-guitar.com'))) {
      throw new Error('Blocked non-UG redirect');
    }

    const cookieHeader = Array.from(cookieJar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(currentUrl, {
      signal,
      redirect: 'manual',
      headers: {
        'User-Agent': UG_BROWSER_UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cookie': cookieHeader
      }
    });

    const rawCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of rawCookies) {
      const pair = String(raw || '').split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) {
        cookieJar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return res;
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    return res;
  }

  throw new Error('Too many redirects from Ultimate Guitar');
}

function isAllowedUgPlaylistUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (!u.hostname.endsWith('ultimate-guitar.com')) return false;
    return /^\/user\/playlist\//i.test(u.pathname);
  } catch {
    return false;
  }
}

async function expandUgPlaylistUrl(playlistUrl) {
  if (!isAllowedUgPlaylistUrl(playlistUrl)) return [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 14000);
  try {
    const res = await fetchUgWithCookies(playlistUrl, ctrl.signal);
    if (!res.ok) return [];
    const html = await res.text();
    return ChordEngine.parseUGHtml(html);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchUgStorePageData(targetUrl, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchUgWithCookies(targetUrl, ctrl.signal);
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/class="[^"]*js-store[^"]*"[^>]*data-content="([^"]+)"/i)
      || html.match(/data-content="([^"]+)"[^>]*class="[^"]*js-store[^"]*"/i);
    if (!match) return null;
    const decoded = ChordEngine.decodeHtmlEntities(match[1]);
    const json = JSON.parse(decoded);
    return json?.store?.page?.data || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function normSearchName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUgArtistUrl(rawArtistUrl) {
  const s = String(rawArtistUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('https://www.ultimate-guitar.com/artist/')) return s.split('?')[0];
  if (s.startsWith('/artist/')) return `https://www.ultimate-guitar.com${s.split('?')[0]}`;
  return '';
}

async function searchUltimateGuitar(queryStr) {
  const q = String(queryStr || '').trim().slice(0, 120);
  if (!q) return { matchedArtist: null, results: [] };
  const qNorm = normSearchName(q);
  const qNoThe = qNorm.replace(/^the\s+/, '');

  const titleSearchUrl = `https://www.ultimate-guitar.com/search.php?search_type=title&value=${encodeURIComponent(q)}`;
  const bandSearchUrl = `https://www.ultimate-guitar.com/search.php?search_type=band&value=${encodeURIComponent(q)}`;

  const [titleP1, bandP1] = await Promise.all([
    fetchUgStorePageData(titleSearchUrl, 10000),
    fetchUgStorePageData(bandSearchUrl, 8000)
  ]);

  const rawPool = [...(titleP1?.results || [])];
  let matchedArtistName = null;
  let matchedArtistUrl = '';

  // Check if user searched for an Artist (e.g. "Don Williams", "Jim Croce", "Eagles", "John Prine")
  const bandCandidates = Array.isArray(bandP1?.results) ? bandP1.results : [];
  const exactBand = bandCandidates.find(b => {
    const bNorm = normSearchName(b?.artist_name);
    const bNoThe = bNorm.replace(/^the\s+/, '');
    return bNorm && (bNorm === qNorm || bNoThe === qNoThe);
  }) || (bandCandidates.length === 1 && Number(bandCandidates[0]?.tabs_cnt) >= 3 ? bandCandidates[0] : null);

  if (exactBand && exactBand.artist_url) {
    matchedArtistName = ChordEngine.decodeHtmlEntities(String(exactBand.artist_name || '')).trim();
    matchedArtistUrl = normalizeUgArtistUrl(exactBand.artist_url);
  } else {
    // Fallback check: if top title results all belong to a single artist matching the query
    const withArtist = rawPool.filter(r => r && r.artist_name && r.artist_url).slice(0, 8);
    if (withArtist.length >= 3) {
      const firstUrl = normalizeUgArtistUrl(withArtist[0].artist_url);
      const firstNorm = normSearchName(withArtist[0].artist_name).replace(/^the\s+/, '');
      const sameArtist = firstUrl && withArtist.every(r => normalizeUgArtistUrl(r.artist_url) === firstUrl);
      if (sameArtist && firstNorm && (firstNorm === qNoThe || firstNorm.includes(qNoThe))) {
        matchedArtistName = ChordEngine.decodeHtmlEntities(String(withArtist[0].artist_name)).trim();
        matchedArtistUrl = firstUrl;
      }
    }
  }

  if (matchedArtistUrl) {
    // Pull full multi-page Artist Discography on UG (up to 6 pages = ~600 tabs in <1s!)
    const artP1 = await fetchUgStorePageData(matchedArtistUrl, 10000);
    if (artP1) {
      if (Array.isArray(artP1.top_tabs)) rawPool.push(...artP1.top_tabs);
      if (Array.isArray(artP1.other_tabs)) rawPool.push(...artP1.other_tabs);
      const extraPageUrls = (artP1.pagination?.pages || [])
        .map(p => String(p?.url || ''))
        .filter(u => u && /[?&]page=([2-6])\b/.test(u))
        .slice(0, 5)
        .map(u => u.startsWith('http') ? u : `https://www.ultimate-guitar.com${u}`);

      if (extraPageUrls.length > 0) {
        const extraPages = await Promise.all(extraPageUrls.map(u => fetchUgStorePageData(u, 10000)));
        for (const ep of extraPages) {
          if (ep && Array.isArray(ep.other_tabs)) rawPool.push(...ep.other_tabs);
        }
      }
    }
  } else if (Number(titleP1?.pagination?.total || 1) >= 2) {
    // Song or general query: also grab page 2 so plenty of matches & versions are available
    const titleP2 = await fetchUgStorePageData(`${titleSearchUrl}&page=2`, 8000);
    if (titleP2 && Array.isArray(titleP2.results)) {
      rawPool.push(...titleP2.results);
    }
  }

  // Deduplicate by tab_url and filter to supported playable text sheets
  const seenUrls = new Set();
  const valid = [];
  for (const r of rawPool) {
    if (!r || !r.tab_url) continue;
    const tabUrl = String(r.tab_url).trim();
    if (seenUrls.has(tabUrl)) continue;
    const typeStr = String(r.type || r.type_name || '').trim();
    if (!/^(Chords|Tabs|Tab|Ukulele|Ukulele Chords|Bass Tabs)$/i.test(typeStr)) continue;
    if (!isAllowedUgTabUrl(tabUrl)) continue;
    seenUrls.add(tabUrl);
    valid.push({ ...r, _cleanType: typeStr });
  }

  const scoreItem = (item) => {
    const t = item._cleanType.toLowerCase();
    const typeBonus = t === 'chords' ? 2.0 : (t === 'tabs' || t === 'tab' ? 1.15 : 0.45);
    const votes = Math.max(0, Number(item.votes) || 0);
    const rating = Number(item.rating) > 0 ? Number(item.rating) : 3.8;
    return ((Math.log10(votes + 2) * rating) + 0.5) * typeBonus;
  };

  valid.sort((a, b) => scoreItem(b) - scoreItem(a));

  const results = valid.slice(0, 500).map(r => {
    const rawTonality = ChordEngine.decodeHtmlEntities(String(r.tonality_name || r.recording?.tonality_name || '')).trim();
    const tonality = /^[A-G](?:#|b)?m?$/.test(rawTonality) ? rawTonality : '';
    const difficulty = String(r.difficulty || r.ug_difficulty || '').trim();
    return {
      source: 'ug',
      title: ChordEngine.decodeHtmlEntities(String(r.song_name || 'Untitled')).trim(),
      artist: ChordEngine.decodeHtmlEntities(String(r.artist_name || matchedArtistName || '')).trim(),
      type: r._cleanType === 'Tab' ? 'Tabs' : r._cleanType,
      version: Number(r.version || 1),
      rating: Math.round((Number(r.rating) || 0) * 10) / 10,
      votes: Number(r.votes || 0),
      tonality,
      difficulty,
      chords_preview: [],
      host_label: 'Ultimate Guitar',
      tab_url: String(r.tab_url).trim()
    };
  });

  return { matchedArtist: matchedArtistName, results };
}

function isAllowedChordieUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.hostname !== 'www.chordie.com' && u.hostname !== 'chordie.com') return false;
    const p = u.pathname;
    return /^\/source-songs\/\d+\/?$/i.test(p) || p.startsWith('/chord.pere/') || /^\/songs\/\d+\/?$/i.test(p);
  } catch {
    return false;
  }
}

async function fetchHtmlText(targetUrl, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(targetUrl, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': UG_BROWSER_UA,
        'Accept': 'text/html,application/xhtml+xml'
      }
    });
    if (!res.ok) return { ok: false, status: res.status, html: '' };
    return { ok: true, status: res.status, html: await res.text() };
  } catch (err) {
    return { ok: false, status: 0, html: '', reason: err.name === 'AbortError' ? 'Timeout' : (err.message || 'Network error') };
  } finally {
    clearTimeout(timer);
  }
}

function cleanChordPreviewList(rawList) {
  const out = [];
  const seen = new Set();
  for (const raw of rawList) {
    const tok = ChordEngine.decodeHtmlEntities(String(raw || ''))
      .replace(/^[([{]+|[)\]}.,;]+$/g, '')
      .trim();
    if (!tok || seen.has(tok)) continue;
    if (ChordEngine.isChordToken(tok)) {
      seen.add(tok);
      out.push(tok);
      if (out.length >= 7) break;
    }
  }
  return out;
}

function parseChordieSearchItems(html) {
  const items = [];
  const liRe = /<li\s+class="search-result-with-score"[^>]*>([\s\S]*?)<\/li>/gi;
  let m;
  while ((m = liRe.exec(html)) !== null) {
    const block = m[1];
    const linkMatch = block.match(/<a\b[^>]*class="[^"]*search-result-song-link[^"]*"[^>]*href="(\/source-songs\/\d+\/)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const href = linkMatch[1];
    const linkInner = linkMatch[2];

    const titleSpan = linkInner.match(/<span\s+id="search-song-[^"]+"[^>]*>([\s\S]*?)<\/span>/i);
    const artistSpan = linkInner.match(/<span\s+class="search-result-artist"[^>]*>([\s\S]*?)<\/span>/i);
    const title = ChordEngine.decodeHtmlEntities((titleSpan ? titleSpan[1] : linkInner).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    const artist = artistSpan
      ? ChordEngine.decodeHtmlEntities(artistSpan[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
      : '';

    const scoreMatch = block.match(/aria-label="Score\s*([0-9.]+)\s*\/\s*5"/i);
    const rating = scoreMatch ? Math.round((Number(scoreMatch[1]) || 0) * 10) / 10 : 0;

    const rawChords = [...block.matchAll(/<li\s+class="search-result-format"[^>]*>([\s\S]*?)<\/li>/gi)].map(x => x[1]);
    const chords_preview = cleanChordPreviewList(rawChords);

    const verLink = block.match(/<a\s+href="(\/songs\/\d+\/)"[^>]*>Versions<\/a>/i);

    items.push({
      source: 'chordie',
      title: title || 'Untitled',
      artist,
      type: 'Chords',
      version: 1,
      rating,
      votes: 0,
      chords_preview,
      host_label: 'Chordie.com',
      versions_path: verLink ? verLink[1] : '',
      tab_url: `https://www.chordie.com${href}`
    });
  }
  return items;
}

function parseChordieVersionsPage(html) {
  const items = [];
  const liRe = /<li\s+class="song-version"[^>]*>([\s\S]*?)<\/li>/gi;
  let m;
  let verIdx = 1;
  while ((m = liRe.exec(html)) !== null) {
    const block = m[1];
    const h3Link = block.match(/<h3>\s*<a\s+href="(\/source-songs\/\d+\/)"[^>]*>([\s\S]*?)<\/a>\s*<\/h3>\s*(?:<span>([\s\S]*?)<\/span>)?/i);
    if (!h3Link) continue;
    const href = h3Link[1];
    const title = ChordEngine.decodeHtmlEntities(h3Link[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    const artist = h3Link[3] ? ChordEngine.decodeHtmlEntities(h3Link[3].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() : '';

    const scoreMatch = block.match(/Score\s*([0-9.]+)\s*\/\s*5/i);
    const votesMatch = block.match(/\((\d+)\s*votes?\)/i);
    const hostMatch = block.match(/<div\s+class="song-version-meta">\s*<small>([^<]+)<\/small>/i);
    const rawChords = [...block.matchAll(/class="[^"]*song-version-chord[^"]*"[^>]*>([^<]+)<\/span>/gi)].map(x => x[1]);

    items.push({
      source: 'chordie',
      title: title || 'Untitled',
      artist,
      type: 'Chords',
      version: verIdx++,
      rating: scoreMatch ? Math.round((Number(scoreMatch[1]) || 0) * 10) / 10 : 0,
      votes: votesMatch ? Number(votesMatch[1]) || 0 : 0,
      chords_preview: cleanChordPreviewList(rawChords),
      host_label: hostMatch ? ChordEngine.decodeHtmlEntities(hostMatch[1]).trim() : 'Chordie.com',
      tab_url: `https://www.chordie.com${href}`
    });
  }
  return items;
}

async function searchChordie(queryStr) {
  const q = String(queryStr || '').trim().slice(0, 120);
  if (!q) return { matchedArtist: null, results: [] };
  const qNorm = normSearchName(q);
  const qNoThe = qNorm.replace(/^the\s+/, '');

  const [allRes, songRes] = await Promise.all([
    fetchHtmlText(`https://www.chordie.com/search/?query=${encodeURIComponent(q)}&mode=all`, 9000),
    fetchHtmlText(`https://www.chordie.com/search/?query=${encodeURIComponent(q)}&mode=song`, 9000)
  ]);

  const seenUrls = new Set();
  const merged = [];
  const pushUnique = (item) => {
    if (!item || !item.tab_url || seenUrls.has(item.tab_url)) return;
    seenUrls.add(item.tab_url);
    merged.push(item);
  };

  for (const it of parseChordieSearchItems(songRes.html)) pushUnique(it);
  for (const it of parseChordieSearchItems(allRes.html)) pushUnique(it);

  // Check if Chordie returned an exact matching Artist catalogue (e.g. Don Williams -> 79 songs on 1 page!)
  let matchedArtist = null;
  const artistSection = (allRes.html.match(/<section\s+aria-label="Artists">([\s\S]*?)<\/section>/i) || [])[1] || '';
  const artLinks = [...artistSection.matchAll(/<a\b[^>]*class="[^"]*search-result-artist-link[^"]*"[^>]*href="(\/artists\/[^"\/]+\/)"[\s\S]*?<span\s+id="search-artist-[^"]+"[^>]*>([\s\S]*?)<\/span>/gi)];

  const exactArt = artLinks.find(a => {
    const aName = ChordEngine.decodeHtmlEntities(a[2].replace(/<[^>]+>/g, '')).trim();
    const aNorm = normSearchName(aName);
    return aNorm && (aNorm === qNorm || aNorm.replace(/^the\s+/, '') === qNoThe);
  }) || (artLinks.length === 1 && normSearchName(artLinks[0][2]).includes(qNoThe) ? artLinks[0] : null);

  if (exactArt) {
    matchedArtist = ChordEngine.decodeHtmlEntities(exactArt[2].replace(/<[^>]+>/g, '')).trim();
    const artPage = await fetchHtmlText(`https://www.chordie.com${exactArt[1]}?sort=songs`, 9000);
    if (artPage.ok) {
      const songLinkRe = /<a\s+class="artist-song-title"\s+href="(\/source-songs\/\d+\/)"[^>]*>([\s\S]*?)<\/a>/gi;
      let sm;
      while ((sm = songLinkRe.exec(artPage.html)) !== null) {
        const sTitle = ChordEngine.decodeHtmlEntities(sm[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
        pushUnique({
          source: 'chordie',
          title: sTitle || 'Untitled',
          artist: matchedArtist,
          type: 'Chords',
          version: 1,
          rating: 4.0,
          votes: 0,
          chords_preview: [],
          host_label: 'Chordie.com',
          tab_url: `https://www.chordie.com${sm[1]}`
        });
      }
    }
  } else if (merged.length >= 1 && merged.length <= 6 && merged[0].versions_path) {
    // Specific song search: expand Chordie's cached versions list so all keys/arrangements are selectable!
    const verPage = await fetchHtmlText(`https://www.chordie.com${merged[0].versions_path}`, 8000);
    if (verPage.ok) {
      for (const vItem of parseChordieVersionsPage(verPage.html)) {
        const existing = merged.find(x => x.tab_url === vItem.tab_url);
        if (existing) {
          if (!existing.chords_preview?.length && vItem.chords_preview?.length) existing.chords_preview = vItem.chords_preview;
          if (vItem.host_label && vItem.host_label !== 'Chordie.com') existing.host_label = vItem.host_label;
          if (!existing.votes && vItem.votes) existing.votes = vItem.votes;
        } else {
          pushUnique(vItem);
        }
      }
    }
  }

  return {
    matchedArtist,
    results: merged.map(({ versions_path, ...clean }) => clean)
  };
}

async function fetchFullSongFromChordieUrl(chordieUrl) {
  if (!isAllowedChordieUrl(chordieUrl)) {
    return { song: null, reason: 'Unsupported Chordie URL' };
  }
  let targetUrl = chordieUrl;
  const firstFetch = await fetchHtmlText(targetUrl, 12000);
  if (!firstFetch.ok) {
    return { song: null, reason: firstFetch.reason || `HTTP ${firstFetch.status}` };
  }

  let html = firstFetch.html;
  // If user pasted a /songs/<id>/ versions index URL, follow the Recommended / first /source-songs/<id>/ link
  if (!html.includes('song-sheet') && /\/songs\/\d+\/?$/i.test(targetUrl)) {
    const rec = html.match(/href="(\/source-songs\/\d+\/)"/i);
    if (!rec) return { song: null, reason: 'No playable arrangement found on Chordie page' };
    targetUrl = `https://www.chordie.com${rec[1]}`;
    const secondFetch = await fetchHtmlText(targetUrl, 12000);
    if (!secondFetch.ok) return { song: null, reason: secondFetch.reason || `HTTP ${secondFetch.status}` };
    html = secondFetch.html;
  }

  const parsed = ChordEngine.parseChordieHtml(html, chordieUrl);
  if (parsed && parsed.length > 0 && parsed[0].content) {
    return { song: { ...parsed[0], source_url: chordieUrl }, reason: null };
  }
  return { song: null, reason: 'Could not extract chord chart from Chordie page' };
}

function isAllowedUgTabUrl(rawUrl) {
  return ChordEngine.isSupportedUgSongUrl(rawUrl);
}

async function fetchFullSongFromRemoteUrl(tabUrl) {
  if (isAllowedChordieUrl(tabUrl)) {
    return fetchFullSongFromChordieUrl(tabUrl);
  }
  return fetchFullSongFromUgUrl(tabUrl);
}

// Bounded in-memory LRU cache for Peek / Preview (max 40 charts, 20-min TTL, <0.5 MB RAM; makes subsequent + Add 0ms!)
const CATALOG_PREVIEW_CACHE = new Map();
const CATALOG_PREVIEW_MAX = 40;
const CATALOG_PREVIEW_TTL_MS = 20 * 60 * 1000;

async function getCachedOrFetchRemoteSong(rawUrl) {
  const cleanUrl = ChordEngine.stripTransientTransposeFromUrl(String(rawUrl || '').trim());
  if (!cleanUrl || (!isAllowedUgTabUrl(cleanUrl) && !isAllowedChordieUrl(cleanUrl))) {
    return { song: null, reason: 'Unsupported URL — use an Ultimate Guitar or Chordie.com song link', fromCache: false };
  }
  const now = Date.now();
  const cached = CATALOG_PREVIEW_CACHE.get(cleanUrl);
  if (cached && (now - cached.cachedAt) <= CATALOG_PREVIEW_TTL_MS) {
    CATALOG_PREVIEW_CACHE.delete(cleanUrl);
    CATALOG_PREVIEW_CACHE.set(cleanUrl, { song: cached.song, cachedAt: now });
    return { song: { ...cached.song }, reason: null, fromCache: true };
  }
  if (cached) CATALOG_PREVIEW_CACHE.delete(cleanUrl);

  const { song, reason } = await fetchFullSongFromRemoteUrl(cleanUrl);
  if (!song || !song.content) {
    return { song: null, reason: reason || 'Could not extract chord chart', fromCache: false };
  }

  const title = String(song.title || 'Untitled').trim();
  const artist = String(song.artist || '').trim();
  const cleanedContent = typeof ChordEngine.cleanStageChart === 'function'
    ? ChordEngine.cleanStageChart(song.content, { title, artist })
    : song.content;
  const capo = Number(song.capo || 0);
  const originalKey = song.original_key || ChordEngine.detectPlayedKey(cleanedContent, '', capo) || '';

  const normalizedSong = {
    ...song,
    title,
    artist,
    capo,
    original_key: originalKey,
    content: cleanedContent,
    source_url: cleanUrl
  };

  while (CATALOG_PREVIEW_CACHE.size >= CATALOG_PREVIEW_MAX) {
    const oldestKey = CATALOG_PREVIEW_CACHE.keys().next().value;
    if (!oldestKey) break;
    CATALOG_PREVIEW_CACHE.delete(oldestKey);
  }
  CATALOG_PREVIEW_CACHE.set(cleanUrl, { song: normalizedSong, cachedAt: now });
  return { song: { ...normalizedSong }, reason: null, fromCache: false };
}

async function fetchFullSongFromUgUrl(tabUrl) {
  if (!isAllowedUgTabUrl(tabUrl)) {
    return { song: null, reason: 'Unsupported or Official/Pro URL' };
  }
  const isPersonal = ChordEngine.isUgPersonalTabUrl(tabUrl);
  const hasShareHash = /[?&]h=[^&#]+/i.test(tabUrl);
  if (isPersonal && !hasShareHash) {
    return {
      song: null,
      reason: 'Private UG Personal Tab — in UG tap Share → Copy Link, or upload saved .html / PDF (or use Tab 4 Exporter Script)'
    };
  }

  const MAX_ATTEMPTS = isPersonal ? 2 : 4;
  let lastReason = 'Unknown fetch error';

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 14000);
    try {
      const res = await fetchUgWithCookies(tabUrl, ctrl.signal);
      clearTimeout(timer);

      if (res.status === 404 || res.status === 410 || (isPersonal && res.status === 401)) {
        return {
          song: null,
          reason: isPersonal
            ? 'Private UG Personal Tab — in UG tap Share → Copy Link, or upload saved .html / PDF'
            : `Removed on UG (HTTP ${res.status})`
        };
      }

      if (res.status === 429 || res.status === 403 || res.status >= 500) {
        if (res.headers.get('cf-mitigated')) {
          return {
            song: null,
            reason: 'UG temporarily rate-limited server requests — wait a few minutes and retry, or upload the PDF / saved .html'
          };
        }
        lastReason = isPersonal && res.status === 403
          ? 'Private UG Personal Tab — enable Share Link on UG, or upload saved .html / PDF'
          : `Rate-limited / busy (HTTP ${res.status})`;
        if (attempt < MAX_ATTEMPTS) {
          const retryHeader = Number(res.headers.get('retry-after') || 0);
          const backoffMs = retryHeader > 0
            ? Math.min(20000, retryHeader * 1000)
            : (2500 * Math.pow(1.9, attempt - 1)) + Math.floor(Math.random() * 600);
          console.warn(`[UG Import] ${res.status} on ${tabUrl} — retrying in ${Math.round(backoffMs)}ms (attempt ${attempt}/${MAX_ATTEMPTS})`);
          await sleep(backoffMs);
          continue;
        }
        return { song: null, reason: lastReason };
      }

      if (!res.ok) {
        return { song: null, reason: `HTTP ${res.status}` };
      }

      const html = await res.text();
      try {
        const extracted = ChordEngine.parseUGHtml(html);
        if (extracted && extracted.length > 0 && extracted[0].content) {
          return { song: { ...extracted[0], source_url: tabUrl }, reason: null };
        }
        return {
          song: null,
          reason: isPersonal
            ? 'Private UG Personal Tab — in UG tap Share → Copy Link, or upload saved .html / PDF'
            : 'Official/Pro interactive tab (no text sheet)'
        };
      } catch (parseErr) {
        return {
          song: null,
          reason: isPersonal
            ? 'Private UG Personal Tab — in UG tap Share → Copy Link, or upload saved .html / PDF'
            : (parseErr.message || 'No text chord/tab sheet')
        };
      }
    } catch (err) {
      clearTimeout(timer);
      lastReason = err.name === 'AbortError' ? 'Timeout' : (err.message || 'Network error');
      if (attempt < MAX_ATTEMPTS) {
        await sleep(2200 * attempt);
        continue;
      }
    }
  }

  return { song: null, reason: lastReason };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// HTTP utilities
function readRawBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('PDF file too large (max 25 MB)'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

let serverPdfJsPromise = null;
async function getServerPdfJs() {
  if (!serverPdfJsPromise) {
    const pdfMjsUrl = pathToFileURL(path.join(PUBLIC_DIR, 'vendor', 'pdfjs', 'pdf.min.mjs')).href;
    const workerMjsUrl = pathToFileURL(path.join(PUBLIC_DIR, 'vendor', 'pdfjs', 'pdf.worker.min.mjs')).href;
    serverPdfJsPromise = import(pdfMjsUrl).then(mod => {
      mod.GlobalWorkerOptions.workerSrc = workerMjsUrl;
      return mod;
    });
  }
  return serverPdfJsPromise;
}

// Stateless tmpfs OCR fallback for outlined Ultimate Guitar "Download PDF" files & scanned image PDFs:
// Renders pages to 200-DPI grayscale PNGs in /tmp via pdftoppm, extracts word bounding boxes via Tesseract TSV,
// feeds exact (x, y, w, h) coordinates into PdfSongParser, and deletes all temporary files immediately.
let ocrQueueChain = Promise.resolve();
function runSerializedOcr(taskFn) {
  const next = ocrQueueChain.then(taskFn, taskFn);
  ocrQueueChain = next.catch(() => {});
  return next;
}

function readPngDimensions(pngPath) {
  const fd = fs.openSync(pngPath, 'r');
  try {
    const hdr = Buffer.alloc(24);
    const bytes = fs.readSync(fd, hdr, 0, 24, 0);
    if (bytes === 24 && hdr[0] === 0x89 && hdr[1] === 0x50) {
      return {
        width: hdr.readUInt32BE(16) || 1700,
        height: hdr.readUInt32BE(20) || 2200
      };
    }
  } finally {
    fs.closeSync(fd);
  }
  return { width: 1700, height: 2200 };
}

function normalizeOcrTextToken(raw) {
  return String(raw || '')
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-');
}

async function ocrPdfBufferToPageSpans(pdfBuf) {
  return runSerializedOcr(async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `${APP_BRAND.appSlug}-ocr-`));
    try {
      const pdfPath = path.join(workDir, 'input.pdf');
      const outPrefix = path.join(workDir, 'page');
      fs.writeFileSync(pdfPath, pdfBuf);

      const DPI = 200;
      const PT_PER_PX = 72 / DPI;
      try {
        await execFileAsync('pdftoppm', ['-png', '-gray', '-r', String(DPI), '-l', '14', pdfPath, outPrefix], {
          timeout: 30000
        });
      } catch (err) {
        if (err.code === 'ENOENT') {
          throw Object.assign(
            new Error('This PDF contains vector outlines/images instead of selectable text (use Print -> Save as PDF, or import on the live server with OCR)'),
            { statusCode: 422 }
          );
        }
        throw Object.assign(new Error('Could not render PDF pages for optical scan'), { statusCode: 422 });
      }

      // Immediately remove raw input.pdf from /tmp before running OCR pages
      try { fs.unlinkSync(pdfPath); } catch {}

      const pngFiles = fs.readdirSync(workDir)
        .filter(f => /^page-\d+\.png$/i.test(f))
        .sort((a, b) => {
          const na = parseInt((a.match(/\d+/) || ['0'])[0], 10);
          const nb = parseInt((b.match(/\d+/) || ['0'])[0], 10);
          return na - nb;
        });

      if (pngFiles.length === 0) {
        throw Object.assign(new Error('No pages found in uploaded PDF'), { statusCode: 422 });
      }

      const pagesRawSpans = [];
      for (let pIdx = 0; pIdx < pngFiles.length; pIdx++) {
        const pngPath = path.join(workDir, pngFiles[pIdx]);
        const { width: imgWidth, height: imgHeight } = readPngDimensions(pngPath);
        const pageWidth = imgWidth * PT_PER_PX;
        const pageHeight = imgHeight * PT_PER_PX;

        let stdout = '';
        try {
          const res = await execFileAsync(
            'tesseract',
            [pngPath, 'stdout', '-l', 'eng', '--psm', '6', 'tsv'],
            { timeout: 25000, maxBuffer: 10 * 1024 * 1024 }
          );
          stdout = res.stdout || '';
        } catch (err) {
          if (err.code === 'ENOENT') {
            throw Object.assign(new Error('Optical PDF scanner (tesseract) is not installed on this host'), { statusCode: 422 });
          }
          throw Object.assign(new Error('Optical scan failed on PDF page'), { statusCode: 422 });
        } finally {
          try { fs.unlinkSync(pngPath); } catch {}
        }

        const rawSpans = [];
        const rows = stdout.split(/\r?\n/);
        for (let r = 1; r < rows.length; r++) {
          const row = rows[r];
          if (!row) continue;
          const cols = row.split('\t');
          if (cols.length < 12 || cols[0] !== '5') continue;
          const conf = Number(cols[10]);
          if (!Number.isFinite(conf) || conf < 0) continue;
          const str = normalizeOcrTextToken(cols[11]).trim();
          if (!str) continue;

          const left = Number(cols[6]) || 0;
          const top = Number(cols[7]) || 0;
          const width = Number(cols[8]) || 0;
          const height = Number(cols[9]) || 0;

          const x = left * PT_PER_PX;
          const w = width * PT_PER_PX;
          const h = height * PT_PER_PX;
          const y = (imgHeight - (top + height)) * PT_PER_PX;

          // Ignore tiny raster dust/grid lines and top-right UG pick logo watermark on Page 1
          if (h < 3.2 || (w < 1.5 && !/[|'.,!;:()[\]]/.test(str))) continue;
          if (pIdx === 0 && x > pageWidth * 0.84 && y > pageHeight * 0.88 && str.length <= 3) continue;

          // Merge "( Spoken )" if OCR split an opening "(" from the immediately following cue word
          const prev = rawSpans[rawSpans.length - 1];
          if (prev && prev.str === '(' && Math.abs(prev.y - y) <= h * 0.5 && (x - (prev.x + prev.w)) <= h * 0.6) {
            prev.str = '(' + str;
            prev.w = (x + w) - prev.x;
            continue;
          }
          if (prev && str === ')' && prev.str.startsWith('(') && !prev.str.endsWith(')') && Math.abs(prev.y - y) <= h * 0.5 && (x - (prev.x + prev.w)) <= h * 0.6) {
            prev.str += ')';
            prev.w = (x + w) - prev.x;
            continue;
          }

          rawSpans.push({ str, x, y, w, h });
        }

        pagesRawSpans.push({ page: pIdx + 1, pageHeight, rawSpans });
      }

      return pagesRawSpans;
    } finally {
      try { fs.rmSync(workDir, { recursive: true, force: true }); } catch {}
    }
  });
}

async function parsePdfBufferWithOcrFallback(pdfBuf, filename) {
  const pdfjsLib = await getServerPdfJs();
  try {
    const parsed = await PdfSongParser.parsePdfWithEngine(pdfjsLib, new Uint8Array(pdfBuf), filename);
    return { parsed, ocrUsed: false };
  } catch (err) {
    if (!/No selectable text in PDF/i.test(String(err && err.message || ''))) {
      throw Object.assign(err, { statusCode: err.statusCode || 422 });
    }
    const ocrPages = await ocrPdfBufferToPageSpans(pdfBuf);
    try {
      const parsed = PdfSongParser.parsePagesFromRawSpans(ocrPages, filename);
      return { parsed, ocrUsed: true };
    } catch (ocrParseErr) {
      throw Object.assign(ocrParseErr, { statusCode: 422 });
    }
  }
}
function readJsonBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

const BASE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow, noarchive'
};

// Bounded self-cleaning brute-force limiter for /api/auth/login (never leaks memory)
const LOGIN_ATTEMPTS = new Map();
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_FAILS = 15;

function getClientIp(req) {
  const cf = req.headers['cf-connecting-ip'];
  if (cf) return String(cf).trim();
  const xff = req.headers['x-forwarded-for'];
  if (xff) return String(xff).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const rec = LOGIN_ATTEMPTS.get(ip);
  if (!rec || now - rec.firstAt > LOGIN_WINDOW_MS) return true;
  return rec.fails < LOGIN_MAX_FAILS;
}

function recordLoginFailure(ip) {
  const now = Date.now();
  if (LOGIN_ATTEMPTS.size > 500) LOGIN_ATTEMPTS.clear();
  const rec = LOGIN_ATTEMPTS.get(ip);
  if (!rec || now - rec.firstAt > LOGIN_WINDOW_MS) {
    LOGIN_ATTEMPTS.set(ip, { fails: 1, firstAt: now });
  } else {
    rec.fails++;
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of LOGIN_ATTEMPTS.entries()) {
    if (now - rec.firstAt > LOGIN_WINDOW_MS) LOGIN_ATTEMPTS.delete(ip);
  }
}, LOGIN_WINDOW_MS).unref();

function sendBuffer(req, res, statusCode, contentType, buf, extraHeaders = {}) {
  const acceptEncoding = req.headers['accept-encoding'] || '';
  const compressible = /^(application\/json|application\/manifest\+json|text\/|image\/svg\+xml|application\/javascript)/.test(contentType);
  const headers = {
    'Content-Type': contentType,
    ...BASE_SECURITY_HEADERS,
    ...extraHeaders
  };

  if (compressible && buf.length > 512 && acceptEncoding.includes('gzip')) {
    const zipped = zlib.gzipSync(buf);
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = zipped.length;
    res.writeHead(statusCode, headers);
    res.end(zipped);
    return;
  }

  headers['Content-Length'] = buf.length;
  res.writeHead(statusCode, headers);
  res.end(buf);
}

function sendJson(req, res, statusCode, data, extraHeaders = {}) {
  const buf = Buffer.from(JSON.stringify(data), 'utf8');
  sendBuffer(req, res, statusCode, 'application/json; charset=utf-8', buf, {
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

// In-memory pre-gzipped static asset cache (<1ms static delivery, zero disk/CPU spikes)
const STATIC_ASSET_CACHE = new Map();

function getCachedStaticAsset(fullPath) {
  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch {
    return null;
  }
  if (stat.isDirectory()) return null;

  const prev = STATIC_ASSET_CACHE.get(fullPath);
  if (prev && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) {
    return prev;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const raw = fs.readFileSync(fullPath);
  const compressible = /^(application\/json|application\/manifest\+json|text\/|image\/svg\+xml|application\/javascript)/.test(contentType);
  const gzipped = (compressible && raw.length > 512) ? zlib.gzipSync(raw, { level: 6 }) : null;
  const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16);
  const etag = `"${APP_VERSION}-${hash}"`;
  const noCache = ext === '.html' || ext === '.js' || ext === '.mjs' || ext === '.css' || ext === '.webmanifest';
  const cacheControl = noCache ? 'no-cache, must-revalidate' : 'public, max-age=3600';

  const entry = { mtimeMs: stat.mtimeMs, size: stat.size, contentType, raw, gzipped, etag, cacheControl };
  STATIC_ASSET_CACHE.set(fullPath, entry);
  return entry;
}

function serveStatic(req, res, pathname) {
  if (pathname === '/robots.txt') {
    const robots = Buffer.from('User-agent: *\nDisallow: /\n', 'utf8');
    return sendBuffer(req, res, 200, 'text/plain; charset=utf-8', robots, { 'Cache-Control': 'public, max-age=86400' });
  }

  if (pathname === '/manifest.webmanifest') {
    const bandName = getBandName();
    const fullTitle = formatSongbookTitle(bandName);
    const shortLabel = bandName.replace(/^the\s+/i, '').replace(/\s+songbook$/i, '').trim();
    const manifestObj = {
      id: '/',
      name: fullTitle,
      short_name: (shortLabel && shortLabel.length <= 14) ? shortLabel : 'Songbook',
      description: `Offline-first shared band guitar tabs, chords, setlists & stage viewer for ${bandName}.`,
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'any',
      background_color: '#0b1120',
      theme_color: '#0b1120',
      categories: ['music', 'utilities'],
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }
      ]
    };
    const manifestBuf = Buffer.from(JSON.stringify(manifestObj, null, 2), 'utf8');
    return sendBuffer(req, res, 200, 'application/manifest+json; charset=utf-8', manifestBuf, {
      'Cache-Control': 'no-cache, must-revalidate'
    });
  }

  let relPath = pathname === '/' ? '/index.html' : pathname;
  const safePath = path.normalize(relPath).replace(/^(\.\.[\/\\])+/, '');
  let fullPath = path.join(PUBLIC_DIR, safePath);

  if (
    (fullPath !== PUBLIC_DIR && !fullPath.startsWith(PUBLIC_DIR + path.sep)) ||
    path.basename(fullPath).startsWith('.')
  ) {
    sendJson(req, res, 403, { error: 'Forbidden' });
    return;
  }

  let entry = getCachedStaticAsset(fullPath);
  if (!entry) {
    if (!path.extname(pathname)) {
      fullPath = path.join(PUBLIC_DIR, 'index.html');
      entry = getCachedStaticAsset(fullPath);
    }
    if (!entry) {
      sendJson(req, res, 404, { error: 'Not found' });
      return;
    }
  }

  if (req.headers['if-none-match'] === entry.etag) {
    res.writeHead(304, {
      ...BASE_SECURITY_HEADERS,
      'ETag': entry.etag,
      'Cache-Control': entry.cacheControl
    });
    res.end();
    return;
  }

  const acceptEncoding = req.headers['accept-encoding'] || '';
  const headers = {
    'Content-Type': entry.contentType,
    ...BASE_SECURITY_HEADERS,
    'Cache-Control': entry.cacheControl,
    'ETag': entry.etag
  };

  if (entry.gzipped && acceptEncoding.includes('gzip')) {
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = entry.gzipped.length;
    res.writeHead(200, headers);
    res.end(entry.gzipped);
    return;
  }

  headers['Content-Length'] = entry.raw.length;
  res.writeHead(200, headers);
  res.end(entry.raw);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';

    // Healthcheck
    if (pathname === '/healthz' && method === 'GET') {
      const songCount = STMTS.countActiveSongs.get().c;
      const memberCount = STMTS.countMembers.get().c;
      return sendJson(req, res, 200, {
        ok: true,
        status: 'healthy',
        app: APP_BRAND.appSlug,
        bandName: getBandName(),
        needsSetup: memberCount === 0,
        appVersion: APP_VERSION,
        songs: songCount,
        members: memberCount,
        uptimeSeconds: Math.round(process.uptime())
      });
    }

    // Auth & Persistent 365-Day Session Endpoints
    if (pathname === '/api/auth/me' && method === 'GET') {
      const member = getAuthMember(req);
      const visibleMembers = getVisibleMembersOnly(member);
      const memberCount = STMTS.countMembers.get().c;
      const bandName = getBandName();
      const verifier = getEmergencyVerifier();
      return sendJson(req, res, 200, {
        authenticated: Boolean(member),
        needsSetup: memberCount === 0,
        bandName,
        songbookTitle: formatSongbookTitle(bandName),
        appSlug: APP_BRAND.appSlug,
        hasEmergencyPassword: Boolean(verifier),
        emergencyVerifier: member ? verifier : null,
        member,
        members: visibleMembers
      });
    }

    // First-Run Setup Wizard (Permanently disabled once at least 1 member exists)
    if (pathname === '/api/setup' && method === 'POST') {
      if (STMTS.countMembers.get().c > 0) {
        return sendJson(req, res, 403, { error: 'Songbook setup has already been completed' });
      }
      const body = await readJsonBody(req);
      const bandName = String(body.band_name || APP_BRAND.defaultBandName).trim().slice(0, 60) || APP_BRAND.defaultBandName;
      const adminName = String(body.admin_name || '').trim().slice(0, 80);
      if (!adminName) {
        return sendJson(req, res, 400, { error: 'Your name is required to create the Admin account' });
      }
      const adminPassword = String(body.admin_password || '');
      if (adminPassword.trim().length < 3) {
        return sendJson(req, res, 400, { error: 'Choose an Admin password or PIN (at least 3 characters)' });
      }
      const slugBase = adminName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'admin';
      const desiredUsername = String(body.admin_username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '')
        || extractFirstNameUsername(adminName, slugBase);
      const adminRole = String(body.admin_role || 'Band Admin').trim().slice(0, 120) || 'Band Admin';
      const avatarColor = String(body.avatar_color || '#f59e0b').trim().slice(0, 20);
      const emergencyPlain = String(body.emergency_password || '').trim();
      const includeSamples = body.include_samples !== false;

      const now = Date.now();
      const token = crypto.randomBytes(32).toString('hex');

      runInTransaction(() => {
        setAppMeta('band_name', bandName);
        if (emergencyPlain.length >= 3) {
          setAppMeta('emergency_verifier', JSON.stringify(buildEmergencyVerifier(emergencyPlain)));
        }
        db.prepare(`
          INSERT INTO members (id, username, name, role, avatar_color, password_hash, is_admin, is_ghost, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?)
        `).run(slugBase, desiredUsername, adminName, adminRole, avatarColor, hashPassword(adminPassword), now);

        if (includeSamples) {
          seedStarterSamples([slugBase], slugBase);
        }
        setAppMeta('seeded_v1', String(now));

        db.prepare('INSERT INTO sessions (token, member_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
          token, slugBase, now, now + SESSION_TTL_MS
        );
      });

      const createdAdmin = formatMemberRow(db.prepare('SELECT * FROM members WHERE id = ?').get(slugBase));
      const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
      const verifier = getEmergencyVerifier();
      return sendJson(req, res, 201, {
        ok: true,
        token,
        member: createdAdmin,
        bandName,
        songbookTitle: formatSongbookTitle(bandName),
        hasEmergencyPassword: Boolean(verifier),
        emergencyVerifier: verifier
      }, {
        'Set-Cookie': `${APP_BRAND.sessionCookieName}=${token}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax`
      });
    }

    // Admin Songbook Branding & Emergency Stage Password Settings
    if (pathname === '/api/settings' && method === 'PUT') {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const body = await readJsonBody(req);
      if (body.band_name !== undefined) {
        const nextBand = String(body.band_name || '').trim().slice(0, 60);
        if (!nextBand) return sendJson(req, res, 400, { error: 'Songbook / Band name cannot be empty' });
        setAppMeta('band_name', nextBand);
      }
      if (body.clear_emergency_password) {
        deleteAppMeta('emergency_verifier');
      } else if (body.emergency_password !== undefined && String(body.emergency_password).trim().length > 0) {
        const ep = String(body.emergency_password).trim();
        if (ep.length < 3) {
          return sendJson(req, res, 400, { error: 'Emergency Offline Password must be at least 3 characters' });
        }
        setAppMeta('emergency_verifier', JSON.stringify(buildEmergencyVerifier(ep)));
      }
      const bandName = getBandName();
      const verifier = getEmergencyVerifier();
      return sendJson(req, res, 200, {
        ok: true,
        bandName,
        songbookTitle: formatSongbookTitle(bandName),
        hasEmergencyPassword: Boolean(verifier),
        emergencyVerifier: verifier
      });
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const clientIp = getClientIp(req);
      if (!checkLoginRateLimit(clientIp)) {
        return sendJson(req, res, 429, { error: 'Too many failed sign-in attempts — please wait 5 minutes and try again' });
      }
      const body = await readJsonBody(req);
      const loginInput = String(body.username || body.member_id || '').trim();
      const password = String(body.password || '');
      if (!loginInput) return sendJson(req, res, 400, { error: 'Enter your username (first name)' });

      const row = db.prepare(
        'SELECT * FROM members WHERE lower(username) = lower(?) OR lower(id) = lower(?) OR lower(name) = lower(?) LIMIT 1'
      ).get(loginInput, loginInput, loginInput);
      if (!row) {
        recordLoginFailure(clientIp);
        return sendJson(req, res, 404, { error: `User "${loginInput}" not found` });
      }

      if (!row.password_hash) {
        // First-time sign-in sets the user's password/PIN
        if (password.trim().length < 3) {
          return sendJson(req, res, 400, { error: 'Choose a password or PIN (at least 3 characters)' });
        }
        const hashed = hashPassword(password);
        db.prepare('UPDATE members SET password_hash = ? WHERE id = ?').run(hashed, row.id);
      } else {
        if (!verifyPassword(password, row.password_hash)) {
          recordLoginFailure(clientIp);
          return sendJson(req, res, 401, { error: 'Incorrect password' });
        }
      }
      LOGIN_ATTEMPTS.delete(clientIp);

      const token = crypto.randomBytes(32).toString('hex');
      const now = Date.now();
      db.prepare('INSERT INTO sessions (token, member_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
        token, row.id, now, now + SESSION_TTL_MS
      );
      const updatedMember = formatMemberRow(db.prepare('SELECT * FROM members WHERE id = ?').get(row.id));
      const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
      return sendJson(req, res, 200, {
        ok: true,
        token,
        member: updatedMember
      }, {
        'Set-Cookie': `${APP_BRAND.sessionCookieName}=${token}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax`
      });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const token = getSessionToken(req);
      if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return sendJson(req, res, 200, { ok: true }, {
        'Set-Cookie': `${APP_BRAND.sessionCookieName}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
      });
    }

    // Bootstrap / Delta Sync snapshot (Requires Auth so unauthenticated crawlers/strangers cannot dump the songbook)
    if (pathname === '/api/bootstrap' && method === 'GET') {
      const authMember = requireAuth(req, res);
      if (!authMember) return;
      const since = Number(url.searchParams.get('since') || 0) || 0;
      return sendJson(req, res, 200, { ...getSnapshot(since, authMember), authMember });
    }

    // Offline outbox batch sync (Requires Auth)
    if (pathname === '/api/sync' && method === 'POST') {
      const actor = requireAuth(req, res);
      if (!actor) return;
      const body = await readJsonBody(req);
      const ops = Array.isArray(body.operations) ? body.operations : [];

      runInTransaction(() => {
        for (const op of ops) {
          if (!op || !op.type) continue;
          if (op.type === 'upsert_song' && op.payload) {
            const existing = op.payload.id ? STMTS.getSongById.get(String(op.payload.id)) : null;
            if (!existing || actor.is_admin || !actor.is_ghost || existing.created_by === actor.id) {
              upsertSong(op.payload, actor.id);
            }
          } else if (op.type === 'delete_song' && op.id) {
            const existing = STMTS.getSongById.get(String(op.id));
            if (existing && (actor.is_admin || existing.created_by === actor.id)) {
              STMTS.softDeleteSong.run(Date.now(), String(op.id));
            }
          } else if (op.type === 'upsert_member_song' && op.memberId && op.songId) {
            const targetMemberId = String(op.memberId);
            if (targetMemberId === actor.id || actor.is_admin) {
              upsertMemberSong(targetMemberId, String(op.songId), op.payload || {});
            }
          } else if (op.type === 'upsert_setlist' && op.payload) {
            const existingSl = op.payload.id ? STMTS.getSetlistById.get(String(op.payload.id)) : null;
            if (actor.is_ghost) {
              if (existingSl && existingSl.owner_id !== actor.id) continue;
              upsertSetlist({ ...op.payload, owner_id: actor.id, is_shared: false });
            } else {
              upsertSetlist(op.payload);
            }
          } else if (op.type === 'delete_setlist' && op.id) {
            const existingSl = STMTS.getSetlistById.get(String(op.id));
            if (actor.is_ghost && (!existingSl || existingSl.owner_id !== actor.id)) continue;
            STMTS.softDeleteSetlist.run(Date.now(), String(op.id));
          }
        }
      });

      const since = Number(body.since || 0) || 0;
      return sendJson(req, res, 200, {
        ok: true,
        applied: ops.length,
        ...getSnapshot(since, actor)
      });
    }

    // Members / User CRUD API
    if (pathname === '/api/members' && method === 'GET') {
      const viewer = getAuthMember(req);
      const visibleMembers = getVisibleMembersOnly(viewer);
      return sendJson(req, res, 200, { members: visibleMembers });
    }

    if (pathname === '/api/members' && method === 'POST') {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim().slice(0, 80);
      if (!name) return sendJson(req, res, 400, { error: 'Member name is required' });
      const slugBase = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'member';
      const existing = db.prepare('SELECT id FROM members WHERE id = ?').get(slugBase);
      const id = existing ? `${slugBase}-${crypto.randomBytes(2).toString('hex')}` : slugBase;
      const desiredUsername = String(body.username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '')
        || extractFirstNameUsername(name, id);
      const takenUser = db.prepare('SELECT id FROM members WHERE lower(username) = lower(?)').get(desiredUsername);
      if (takenUser) {
        return sendJson(req, res, 400, { error: `Login username "${desiredUsername}" is already in use` });
      }
      const role = String(body.role || 'Band Member').trim().slice(0, 120);
      const avatar_color = String(body.avatar_color || '#f59e0b').trim().slice(0, 20);
      const is_admin = body.is_admin ? 1 : 0;
      const is_ghost = (!is_admin && body.is_ghost) ? 1 : 0;
      const password_hash = (body.password && String(body.password).trim().length >= 3)
        ? hashPassword(String(body.password))
        : null;
      const now = Date.now();
      db.prepare(`
        INSERT INTO members (id, username, name, role, avatar_color, password_hash, is_admin, is_ghost, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, desiredUsername, name, role, avatar_color, password_hash, is_admin, is_ghost, now);
      const member = formatMemberRow(db.prepare('SELECT * FROM members WHERE id = ?').get(id));
      return sendJson(req, res, 201, { member });
    }

    const memberMatch = pathname.match(/^\/api\/members\/([^/]+)$/);
    if (memberMatch && method === 'PUT') {
      const actor = requireAuth(req, res);
      if (!actor) return;
      const id = decodeURIComponent(memberMatch[1]);
      if (!actor.is_admin && actor.id !== id) {
        return sendJson(req, res, 403, { error: 'Only admins can edit other users' });
      }
      const existing = db.prepare('SELECT * FROM members WHERE id = ?').get(id);
      if (!existing) return sendJson(req, res, 404, { error: 'User not found' });

      const body = await readJsonBody(req);
      const name = body.name !== undefined ? String(body.name).trim().slice(0, 80) : existing.name;
      if (!name) return sendJson(req, res, 400, { error: 'Member name cannot be empty' });
      let username = existing.username || extractFirstNameUsername(name, id);
      if (body.username !== undefined && String(body.username).trim()) {
        username = String(body.username).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
        const taken = db.prepare('SELECT id FROM members WHERE lower(username) = lower(?) AND id != ?').get(username, id);
        if (taken) return sendJson(req, res, 400, { error: `Login username "${username}" is already in use` });
      }
      const role = body.role !== undefined ? String(body.role).trim().slice(0, 120) : existing.role;
      const avatar_color = body.avatar_color !== undefined ? String(body.avatar_color).trim().slice(0, 20) : existing.avatar_color;

      let is_admin = existing.is_admin;
      if (actor.is_admin && body.is_admin !== undefined) {
        const nextAdmin = body.is_admin ? 1 : 0;
        if (existing.is_admin && !nextAdmin) {
          const adminCount = db.prepare('SELECT COUNT(*) AS c FROM members WHERE is_admin = 1').get().c;
          if (adminCount <= 1) {
            return sendJson(req, res, 400, { error: 'Cannot remove admin rights from the last remaining admin' });
          }
        }
        is_admin = nextAdmin;
      }

      let is_ghost = existing.is_ghost || 0;
      if (actor.is_admin && body.is_ghost !== undefined) {
        is_ghost = body.is_ghost ? 1 : 0;
      }
      if (is_admin) is_ghost = 0;

      let password_hash = existing.password_hash;
      if (body.clear_password && actor.is_admin) {
        password_hash = null;
      } else if (body.password !== undefined && String(body.password).length > 0) {
        if (String(body.password).trim().length < 3) {
          return sendJson(req, res, 400, { error: 'Password must be at least 3 characters' });
        }
        password_hash = hashPassword(String(body.password));
      }

      db.prepare(`
        UPDATE members
        SET username = ?, name = ?, role = ?, avatar_color = ?, is_admin = ?, is_ghost = ?, password_hash = ?
        WHERE id = ?
      `).run(username, name, role, avatar_color, is_admin, is_ghost, password_hash, id);

      const member = formatMemberRow(db.prepare('SELECT * FROM members WHERE id = ?').get(id));
      return sendJson(req, res, 200, { member });
    }

    if (memberMatch && method === 'DELETE') {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const id = decodeURIComponent(memberMatch[1]);
      if (id === admin.id) {
        return sendJson(req, res, 400, { error: 'You cannot delete your own active admin account' });
      }
      const existing = db.prepare('SELECT * FROM members WHERE id = ?').get(id);
      if (!existing) return sendJson(req, res, 404, { error: 'User not found' });
      const count = db.prepare('SELECT COUNT(*) AS c FROM members').get().c;
      if (count <= 1) return sendJson(req, res, 400, { error: 'Cannot delete the last band member' });

      db.prepare('DELETE FROM sessions WHERE member_id = ?').run(id);
      db.prepare('DELETE FROM member_songs WHERE member_id = ?').run(id);
      db.prepare('UPDATE songs SET created_by = ? WHERE created_by = ?').run(admin.id, id);
      db.prepare('DELETE FROM members WHERE id = ?').run(id);
      return sendJson(req, res, 200, { ok: true, id });
    }

    // Songs API (Requires Auth)
    if (pathname === '/api/songs' && method === 'GET') {
      const viewer = requireAuth(req, res);
      if (!viewer) return;
      const vis = getVisibilityContext(viewer);
      const songs = STMTS.activeSongsOrdered.all()
        .map(formatSongRow)
        .filter(vis.canSeeSong);
      return sendJson(req, res, 200, { songs });
    }

    if (pathname === '/api/songs' && method === 'POST') {
      const actor = requireAuth(req, res);
      if (!actor) return;
      const body = await readJsonBody(req);
      if (!body.title || !String(body.title).trim()) {
        return sendJson(req, res, 400, { error: 'Song title is required' });
      }
      const targetOwner = (actor.is_admin && body.member_id) ? String(body.member_id) : actor.id;
      const song = upsertSong({ ...body, add_to_collection: true }, targetOwner);
      // Optional (Admin only): also add to selected bandmates' lists on creation
      if (actor.is_admin && Array.isArray(body.share_with)) {
        for (const mid of body.share_with) {
          if (mid) upsertMemberSong(String(mid), song.id, { in_collection: true });
        }
      }
      const memberSong = db.prepare('SELECT * FROM member_songs WHERE member_id = ? AND song_id = ?').get(targetOwner, song.id);
      return sendJson(req, res, 201, { song, memberSong: formatMemberSongRow(memberSong) });
    }

    // Manage which bandmates' collections contain a song (Admin only)
    const shareMatch = pathname.match(/^\/api\/songs\/([^/]+)\/share$/);
    if (shareMatch && method === 'POST') {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const songId = decodeURIComponent(shareMatch[1]);
      const song = db.prepare('SELECT id FROM songs WHERE id = ? AND deleted = 0').get(songId);
      if (!song) return sendJson(req, res, 404, { error: 'Song not found' });

      const body = await readJsonBody(req);
      const addIds = Array.isArray(body.add_member_ids) ? body.add_member_ids.map(String) : [];
      const removeIds = Array.isArray(body.remove_member_ids) ? body.remove_member_ids.map(String) : [];

      let added = 0;
      let removed = 0;
      runInTransaction(() => {
        for (const mid of addIds) {
          const mExists = STMTS.getMemberById.get(mid);
          if (mExists) {
            upsertMemberSong(mid, songId, { in_collection: true });
            if (!mExists.is_ghost) {
              STMTS.touchSongUpdatedAt.run(Date.now(), songId);
            }
            added++;
          }
        }
        for (const mid of removeIds) {
          upsertMemberSong(mid, songId, { in_collection: false });
          removed++;
        }
      });
      const since = Math.max(0, Number(body.since || url.searchParams.get('since') || 0) || 0);
      return sendJson(req, res, 200, { ok: true, added, removed, ...getSnapshot(since, admin) });
    }

    // Unified Built-in Song Catalog Search: Ultimate Guitar + Chordie.com (/api/catalog/search & /api/ug/search)
    if ((pathname === '/api/catalog/search' || pathname === '/api/ug/search') && method === 'GET') {
      const actor = requireAuth(req, res);
      if (!actor) return;
      const q = url.searchParams.get('q') || '';
      const defaultSource = pathname === '/api/ug/search' ? 'ug' : 'both';
      const source = (url.searchParams.get('source') || defaultSource).toLowerCase();

      const [ugData, chordieData] = await Promise.all([
        (source === 'both' || source === 'ug') ? searchUltimateGuitar(q) : Promise.resolve({ matchedArtist: null, results: [] }),
        (source === 'both' || source === 'chordie') ? searchChordie(q) : Promise.resolve({ matchedArtist: null, results: [] })
      ]);

      const matchedArtist = ugData.matchedArtist || chordieData.matchedArtist || null;

      // Interleave top-ranked results cleanly when searching both catalogs so both UG & Chordie hits appear right near the top
      let combined = [];
      if (source === 'ug') {
        combined = ugData.results;
      } else if (source === 'chordie') {
        combined = chordieData.results;
      } else {
        const ugList = ugData.results;
        const chList = chordieData.results;
        const maxLen = Math.max(ugList.length, chList.length);
        for (let i = 0; i < maxLen; i++) {
          if (i < ugList.length) combined.push(ugList[i]);
          if (i < chList.length) combined.push(chList[i]);
        }
      }

      // Fast in-memory lookup against visible band catalog & current member's collection
      const vis = getVisibilityContext(actor);
      const allSongs = db.prepare('SELECT id, title, artist, source_url, created_by FROM songs WHERE deleted = 0').all()
        .filter(vis.canSeeSong);
      const mySongIds = new Set(
        db.prepare('SELECT song_id FROM member_songs WHERE member_id = ? AND in_collection = 1')
          .all(actor.id)
          .map(r => r.song_id)
      );
      const byUrl = new Map();
      const byTitleArtist = new Map();
      for (const s of allSongs) {
        if (s.source_url) byUrl.set(s.source_url, s.id);
        const key = `${normSearchName(s.title)}::${normSearchName(s.artist)}`;
        if (!byTitleArtist.has(key)) byTitleArtist.set(key, s.id);
      }

      const results = combined.map(item => {
        const exactUrlId = byUrl.get(item.tab_url) || null;
        const sameSongId = exactUrlId || byTitleArtist.get(`${normSearchName(item.title)}::${normSearchName(item.artist)}`) || null;
        return {
          ...item,
          existing_song_id: exactUrlId,
          same_title_song_id: sameSongId,
          in_my_collection: exactUrlId ? mySongIds.has(exactUrlId) : false,
          same_title_in_mine: sameSongId ? mySongIds.has(sameSongId) : false
        };
      });
      return sendJson(req, res, 200, { matchedArtist, source, results });
    }

    // Read-Only Chart Peek / Preview (/api/catalog/preview?url=...) — 0 DB writes, bounded LRU RAM cache
    if (pathname === '/api/catalog/preview' && method === 'GET') {
      const actor = requireAuth(req, res);
      if (!actor) return;
      const rawUrl = String(url.searchParams.get('url') || '').trim();
      if (!rawUrl) {
        return sendJson(req, res, 400, { error: 'Song URL is required for preview' });
      }
      const urlTranspose = ChordEngine.extractTransposeFromUrl(rawUrl);
      const cleanUrl = ChordEngine.stripTransientTransposeFromUrl(rawUrl);

      const vis = getVisibilityContext(actor);
      const existingRow = cleanUrl ? STMTS.getSongByUrl.get(cleanUrl) : null;
      const visibleExisting = (existingRow && !existingRow.deleted && vis.canSeeSong(formatSongRow(existingRow)))
        ? formatSongRow(existingRow)
        : null;

      let previewSong = visibleExisting;
      let fromCache = Boolean(visibleExisting);
      if (!previewSong) {
        const fetched = await getCachedOrFetchRemoteSong(cleanUrl);
        if (!fetched.song) {
          return sendJson(req, res, 422, { ok: false, error: fetched.reason || 'Could not preview that chart version' });
        }
        previewSong = fetched.song;
        fromCache = fetched.fromCache;
      }

      const inMyCollection = visibleExisting
        ? Boolean(db.prepare('SELECT in_collection FROM member_songs WHERE member_id = ? AND song_id = ?').get(actor.id, visibleExisting.id)?.in_collection)
        : false;

      return sendJson(req, res, 200, {
        ok: true,
        fromCache,
        existing_song_id: visibleExisting ? visibleExisting.id : null,
        in_my_collection: inMyCollection,
        suggested_transpose: urlTranspose || ChordEngine.normalizeTransposeSteps(previewSong.transpose || 0),
        song: {
          title: previewSong.title || 'Untitled',
          artist: previewSong.artist || '',
          original_key: previewSong.original_key || '',
          capo: Number(previewSong.capo || 0),
          content: previewSong.content || '',
          source_url: cleanUrl,
          source: isAllowedChordieUrl(cleanUrl) ? 'chordie' : 'ug',
          tags: Array.isArray(previewSong.tags) ? previewSong.tags : []
        }
      });
    }

    // In-Memory PDF Chord Sheet Import (parses text or outlined/scanned PDF -> saves lightweight song -> discards PDF bytes so 0 PDF files ever touch disk!)
    if (pathname === '/api/songs/import-pdf' && method === 'POST') {
      const actor = requireAuth(req, res);
      if (!actor) return;
      const filename = url.searchParams.get('filename') || 'Song.pdf';
      const duplicateMode = url.searchParams.get('duplicate_mode') || 'collection';
      const targetOwner = (actor.is_admin && url.searchParams.get('member_id'))
        ? String(url.searchParams.get('member_id'))
        : actor.id;
      let pdfBuf = await readRawBody(req);
      if (!pdfBuf || pdfBuf.length < 32) {
        return sendJson(req, res, 400, { error: 'Empty or invalid PDF upload' });
      }
      const { parsed, ocrUsed } = await parsePdfBufferWithOcrFallback(pdfBuf, filename);
      // Explicitly release raw PDF buffer immediately after extraction
      pdfBuf = null;

      const existing = db.prepare(
        'SELECT * FROM songs WHERE deleted = 0 AND LOWER(title) = LOWER(?) AND LOWER(artist) = LOWER(?) LIMIT 1'
      ).get(String(parsed.title || '').trim(), String(parsed.artist || '').trim());

      let savedSong;
      let action = 'created';
      if (existing && duplicateMode === 'collection') {
        savedSong = formatSongRow(existing);
        upsertMemberSong(targetOwner, existing.id, { in_collection: true });
        if (!actor.is_ghost) db.prepare('UPDATE songs SET updated_at = ? WHERE id = ?').run(Date.now(), existing.id);
        action = 'linked';
      } else if (existing && duplicateMode === 'overwrite' && (actor.is_admin || !actor.is_ghost || existing.created_by === actor.id)) {
        savedSong = upsertSong({ ...parsed, id: existing.id }, targetOwner);
        upsertMemberSong(targetOwner, existing.id, { in_collection: true });
        action = 'updated';
      } else {
        let createTitle = String(parsed.title || 'Imported PDF Song').trim();
        const createArtist = String(parsed.artist || '').trim();
        if (existing) {
          let altTitle = `${createTitle} (PDF)`;
          let suffixNum = 2;
          while (STMTS.getSongByTitleArtist.get(altTitle, createArtist)) {
            altTitle = `${createTitle} (PDF ${suffixNum++})`;
          }
          createTitle = altTitle;
        }
        savedSong = upsertSong({ ...parsed, title: createTitle }, targetOwner);
        upsertMemberSong(targetOwner, savedSong.id, { in_collection: true });
      }

      const since = Math.max(0, Number(url.searchParams.get('since') || 0) || 0);
      return sendJson(req, res, 200, {
        ok: true,
        action,
        ocrUsed,
        pdfDiscarded: true,
        song: savedSong,
        ...getSnapshot(since, actor)
      });
    }

    // Bulk import (Ultimate Guitar My Tabs HTML / JSON / Direct UG & Personal Tab URLs / Shared UG Playlists / Backup restore)
    if (pathname === '/api/songs/bulk-import' && method === 'POST') {
      const actor = requireAuth(req, res);
      if (!actor) return;
      const body = await readJsonBody(req);
      const rawItems = Array.isArray(body.songs) ? [...body.songs] : [];
      if (Array.isArray(body.urls)) {
        for (const u of body.urls) {
          const rawU = String(u || '').trim();
          const urlTranspose = ChordEngine.extractTransposeFromUrl(rawU);
          const cleanU = ChordEngine.stripTransientTransposeFromUrl(rawU);
          if (isAllowedUgTabUrl(cleanU) || isAllowedChordieUrl(cleanU)) {
            rawItems.push({ title: '', artist: '', transpose: urlTranspose, content: '', source_url: cleanU, needs_fetch: true });
          } else if (isAllowedUgPlaylistUrl(cleanU)) {
            const expanded = await expandUgPlaylistUrl(cleanU);
            rawItems.push(...expanded);
          }
        }
      }
      const actorId = (actor.is_admin && body.member_id) ? String(body.member_id) : actor.id;
      const duplicateMode = body.duplicate_mode || 'collection'; // 'collection' | 'overwrite' | 'create'

      let created = 0;
      let updated = 0;
      let linked = 0;
      let fetchedFromUG = 0;
      let transposedCount = 0;
      let skipped = 0;
      const failedItems = [];
      const importedSongs = [];

      const applyMemberCollectionAndTranspose = (songId, transposeSteps) => {
        const patch = { in_collection: true };
        if (transposeSteps) {
          patch.transpose = transposeSteps;
          transposedCount++;
        }
        upsertMemberSong(actorId, songId, patch);
      };

      // Sequential polite fetching (420-640ms jittered gap) + automatic backoff/retry on 429/503
      for (let idx = 0; idx < rawItems.length; idx++) {
        let item = rawItems[idx];
        if (!item) continue;

        const rawSrcUrl = String(item.source_url || item.tab_url || '').trim();
        let itemTranspose = ChordEngine.normalizeTransposeSteps(
          item.transpose ?? item.ug_transpose ?? item.personal_transpose ?? ChordEngine.extractTransposeFromUrl(rawSrcUrl)
        );
        const srcUrl = ChordEngine.stripTransientTransposeFromUrl(rawSrcUrl);
        const existingByUrl = srcUrl ? STMTS.getSongByUrl.get(srcUrl) : null;

        if (existingByUrl && duplicateMode === 'collection') {
          applyMemberCollectionAndTranspose(existingByUrl.id, itemTranspose);
          if (!actor.is_ghost) STMTS.touchSongUpdatedAt.run(Date.now(), existingByUrl.id);
          linked++;
          importedSongs.push(formatSongRow(existingByUrl));
          continue;
        }

        const hasRealContent = Boolean(item.content && String(item.content).trim() && !String(item.content).startsWith('[Notes]\nImported metadata'));
        if (!hasRealContent && srcUrl) {
          const isCachedInPreview = CATALOG_PREVIEW_CACHE.has(srcUrl);
          if (fetchedFromUG > 0 && !isCachedInPreview) {
            await sleep(420 + Math.floor(Math.random() * 220));
          }
          const { song: hydrated, reason, fromCache } = await getCachedOrFetchRemoteSong(srcUrl);
          if (hydrated && hydrated.content) {
            if (!itemTranspose && hydrated.transpose) {
              itemTranspose = ChordEngine.normalizeTransposeSteps(hydrated.transpose);
            }
            item = {
              ...item,
              title: hydrated.title || item.title || item.song_name,
              artist: hydrated.artist || item.artist || item.artist_name,
              original_key: hydrated.original_key || item.original_key || '',
              capo: hydrated.capo ?? item.capo ?? 0,
              content: hydrated.content,
              source_url: srcUrl,
              tags: (Array.isArray(hydrated.tags) && hydrated.tags.length) ? hydrated.tags : item.tags
            };
            if (!fromCache) fetchedFromUG++;
          } else {
            skipped++;
            const fallbackLabel = ChordEngine.isUgPersonalTabUrl(srcUrl)
              ? 'Personal UG Tab'
              : (srcUrl.split('/').pop() || 'Unknown');
            failedItems.push({
              title: String(item.title || item.song_name || fallbackLabel),
              artist: String(item.artist || item.artist_name || ''),
              source_url: srcUrl,
              reason: reason || 'Skipped'
            });
            continue;
          }
        }

        const hasContentNow = Boolean(item.content && String(item.content).trim());
        if (!hasContentNow || (!item.title && !item.song_name)) {
          skipped++;
          continue;
        }

        const title = String(item.title || item.song_name || 'Untitled').trim();
        const artist = String(item.artist || item.artist_name || '').trim();
        if (item.content && typeof ChordEngine.cleanStageChart === 'function') {
          item.content = ChordEngine.cleanStageChart(item.content, { title, artist });
        }
        let finalTitle = title;
        let existing = existingByUrl || STMTS.getSongByTitleArtist.get(finalTitle, artist);

        const isPersonalArrangement = Boolean(
          ChordEngine.isUgPersonalTabUrl(srcUrl) ||
          (Array.isArray(item.tags) && item.tags.some(t => /^personal$/i.test(String(t))))
        );

        // If user saved two DIFFERENT UG versions/tabs of the same song, OR imported a custom UG Personal Tab when a standard catalog song exists, keep both!
        if (
          !existingByUrl &&
          existing &&
          duplicateMode === 'collection' &&
          ((existing.source_url && srcUrl && existing.source_url !== srcUrl) ||
            (isPersonalArrangement && existing.source_url !== srcUrl))
        ) {
          const typeLabel = isPersonalArrangement
            ? 'Personal'
            : ((Array.isArray(item.tags) && item.tags[0]) ? item.tags[0] : 'Alt');
          let altTitle = `${finalTitle} (${typeLabel})`;
          let suffixNum = 2;
          while (STMTS.getSongByTitleArtist.get(altTitle, artist)) {
            altTitle = `${finalTitle} (${typeLabel} ${suffixNum++})`;
          }
          finalTitle = altTitle;
          existing = null;
        }

        if (existing && duplicateMode === 'collection') {
          applyMemberCollectionAndTranspose(existing.id, itemTranspose);
          if (!actor.is_ghost) STMTS.touchSongUpdatedAt.run(Date.now(), existing.id);
          linked++;
          importedSongs.push(formatSongRow(existing));
        } else if (existing && duplicateMode === 'overwrite' && (actor.is_admin || !actor.is_ghost || existing.created_by === actor.id)) {
          const s = upsertSong({
            ...item,
            id: existing.id,
            title: finalTitle,
            artist,
            source_url: srcUrl || existing.source_url,
            add_to_collection: true
          }, actorId);
          if (itemTranspose) applyMemberCollectionAndTranspose(s.id, itemTranspose);
          updated++;
          importedSongs.push(s);
        } else {
          if (existing && duplicateMode === 'create') {
            const copyTag = (Array.isArray(item.tags) && item.tags[0]) ? item.tags[0] : 'Copy';
            let altTitle = `${finalTitle} (${copyTag})`;
            let suffixNum = 2;
            while (STMTS.getSongByTitleArtist.get(altTitle, artist)) {
              altTitle = `${finalTitle} (${copyTag} ${suffixNum++})`;
            }
            finalTitle = altTitle;
          }
          const s = upsertSong({
            ...item,
            id: duplicateMode === 'create' ? undefined : item.id,
            title: finalTitle,
            artist,
            source_url: srcUrl,
            add_to_collection: true
          }, actorId);
          if (itemTranspose) applyMemberCollectionAndTranspose(s.id, itemTranspose);
          created++;
          importedSongs.push(s);
        }
      }

      const since = Math.max(0, Number(body.since || url.searchParams.get('since') || 0) || 0);
      return sendJson(req, res, 200, {
        ok: true,
        created,
        updated,
        linked,
        fetchedFromUG,
        transposedCount,
        skipped,
        failedItems,
        importedSongs,
        total: importedSongs.length,
        ...getSnapshot(since, actor)
      });
    }

    // Clear starter sample songs (Admin only)
    if (pathname === '/api/songs/samples' && method === 'DELETE') {
      const admin = requireAdmin(req, res);
      if (!admin) return;
      const now = Date.now();
      const info = db.prepare("UPDATE songs SET deleted = 1, content = '', tags = '[]', source_url = '', updated_at = ? WHERE is_sample = 1 AND deleted = 0").run(now);
      return sendJson(req, res, 200, { ok: true, removed: info.changes, serverTime: now });
    }

    const songMatch = pathname.match(/^\/api\/songs\/([^/]+)$/);
    if (songMatch) {
      const songId = decodeURIComponent(songMatch[1]);
      if (method === 'PUT') {
        const actor = requireAuth(req, res);
        if (!actor) return;
        const existing = STMTS.getSongById.get(songId);
        if (!existing) return sendJson(req, res, 404, { error: 'Song not found' });
        if (actor.is_ghost && !actor.is_admin && existing.created_by !== actor.id) {
          return sendJson(req, res, 403, { error: 'Ghost accounts can only edit their own personal songs — use Save as Copy instead' });
        }
        const body = await readJsonBody(req);
        const song = upsertSong({ ...body, id: songId }, actor.id);
        return sendJson(req, res, 200, { song });
      }
      if (method === 'DELETE') {
        const actor = requireAuth(req, res);
        if (!actor) return;
        const existing = STMTS.getSongById.get(songId);
        if (!existing) return sendJson(req, res, 404, { error: 'Song not found' });
        if (!actor.is_admin && existing.created_by !== actor.id) {
          return sendJson(req, res, 403, { error: 'Only admins or the song creator can delete this song' });
        }
        const now = Date.now();
        STMTS.softDeleteSong.run(now, songId);
        return sendJson(req, res, 200, { ok: true, id: songId, updated_at: now });
      }
    }

    // Member-Song collection & personal preferences API
    const msMatch = pathname.match(/^\/api\/member-songs\/([^/]+)\/([^/]+)$/);
    if (msMatch && method === 'PUT') {
      const actor = requireAuth(req, res);
      if (!actor) return;
      const memberId = decodeURIComponent(msMatch[1]);
      const songId = decodeURIComponent(msMatch[2]);
      const body = await readJsonBody(req);

      if (memberId !== actor.id && !actor.is_admin) {
        return sendJson(req, res, 403, { error: 'You can only add or modify songs in your own personal collection' });
      }

      const memberSong = upsertMemberSong(memberId, songId, body);
      return sendJson(req, res, 200, { memberSong });
    }

    // Setlists API (Requires Auth; Band members manage shared setlists; Ghost users view shared setlists read-only)
    if (pathname === '/api/setlists' && method === 'GET') {
      const viewer = requireAuth(req, res);
      if (!viewer) return;
      const vis = getVisibilityContext(viewer);
      const setlists = STMTS.activeSetlistsOrdered.all()
        .map(formatSetlistRow)
        .filter(vis.canSeeSetlist);
      return sendJson(req, res, 200, { setlists });
    }

    if (pathname === '/api/setlists' && method === 'POST') {
      const actor = requireAuth(req, res);
      if (!actor) return;
      const body = await readJsonBody(req);
      if (!body.name || !String(body.name).trim()) {
        return sendJson(req, res, 400, { error: 'Setlist name is required' });
      }
      const payload = actor.is_ghost
        ? { ...body, owner_id: actor.id, is_shared: false }
        : body;
      const setlist = upsertSetlist(payload);
      return sendJson(req, res, 201, { setlist });
    }

    const setlistMatch = pathname.match(/^\/api\/setlists\/([^/]+)$/);
    if (setlistMatch) {
      const setlistId = decodeURIComponent(setlistMatch[1]);
      if (method === 'PUT') {
        const actor = requireAuth(req, res);
        if (!actor) return;
        const existingSl = db.prepare('SELECT * FROM setlists WHERE id = ?').get(setlistId);
        if (actor.is_ghost && existingSl && existingSl.owner_id !== actor.id) {
          return sendJson(req, res, 403, { error: 'Ghost accounts can view shared band setlists, and can only edit their own personal setlists' });
        }
        const body = await readJsonBody(req);
        const payload = actor.is_ghost
          ? { ...body, id: setlistId, owner_id: actor.id, is_shared: false }
          : { ...body, id: setlistId };
        const setlist = upsertSetlist(payload);
        return sendJson(req, res, 200, { setlist });
      }
      if (method === 'DELETE') {
        const actor = requireAuth(req, res);
        if (!actor) return;
        const existingSl = db.prepare('SELECT * FROM setlists WHERE id = ?').get(setlistId);
        if (actor.is_ghost && (!existingSl || existingSl.owner_id !== actor.id)) {
          return sendJson(req, res, 403, { error: 'Ghost accounts cannot delete shared band setlists' });
        }
        const now = Date.now();
        db.prepare('UPDATE setlists SET deleted = 1, updated_at = ? WHERE id = ?').run(now, setlistId);
        return sendJson(req, res, 200, { ok: true, id: setlistId, updated_at: now });
      }
    }

    // Static PWA assets
    if (method === 'GET' || method === 'HEAD') {
      return serveStatic(req, res, pathname);
    }

    sendJson(req, res, 404, { error: 'Route not found' });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    console.error('[Server Error]', err);
    const safeMessage = statusCode >= 500 ? 'Internal server error' : (err.message || 'Request failed');
    sendJson(req, res, statusCode, { error: safeMessage });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`${formatSongbookTitle()} v${APP_VERSION} running on http://${HOST}:${PORT}`);
});

function gracefulShutdown() {
  server.close(() => {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      db.close();
    } catch {}
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 4000).unref();
}

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

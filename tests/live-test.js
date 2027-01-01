// Comprehensive Unit + Live Server E2E Test Suite for Songbook
// Usage:
//   npm test                                  (spawns isolated ephemeral server & runs full unit + E2E suite)
//   node tests/live-test.js <BASE_URL> [TOKEN] (runs against an existing running server)

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const zlib = require('node:zlib');
const ChordEngine = require('../public/js/chord-engine');
const PdfSongParser = require('../public/js/pdf-song-parser');

// Minimal valid PDF 1.4 generator for automated E2E chord-over-lyric PDF import testing
function buildTestChordPdfBuffer() {
  const stream = [
    'BT',
    '/F1 16 Tf',
    '1 0 0 1 72 700 Tm (River Morning by Raffi - Capo 2) Tj',
    '/F1 12 Tf',
    '1 0 0 1 72 660 Tm (D) Tj',
    '1 0 0 1 155 660 Tm (G) Tj',
    '1 0 0 1 218 660 Tm (D) Tj',
    '1 0 0 1 72 642 Tm (Waiting throughout the year) Tj',
    '1 0 0 1 95 620 Tm (Em) Tj',
    '1 0 0 1 150 620 Tm (A7) Tj',
    '1 0 0 1 205 620 Tm (D) Tj',
    '1 0 0 1 72 602 Tm (For Christmas morning here) Tj',
    'ET'
  ].join('\n');

  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream\nendobj\n`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += o;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

let BASE_URL = (process.argv[2] || process.env.BASE_URL || '').replace(/\/$/, '');
let ADMIN_TOKEN = process.argv[3] || process.env.TEST_ADMIN_TOKEN || '';
let activeAdminId = '';
let spawnedChild = null;
let tempDataDir = '';

async function ensureTestServer() {
  if (BASE_URL) return;
  const port = 34000 + Math.floor(Math.random() * 4000);
  tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'songbook-e2e-'));
  BASE_URL = `http://127.0.0.1:${port}`;
  spawnedChild = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: tempDataDir
    },
    stdio: 'ignore'
  });

  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE_URL}/healthz`);
      if (r.ok) return;
    } catch {}
    await new Promise(res => setTimeout(res, 100));
  }
  throw new Error('Timed out waiting for ephemeral E2E server to start');
}

function cleanupTestServer() {
  if (spawnedChild) {
    try { spawnedChild.kill('SIGTERM'); } catch {}
    spawnedChild = null;
  }
  if (tempDataDir) {
    setTimeout(() => {
      try { fs.rmSync(tempDataDir, { recursive: true, force: true }); } catch {}
    }, 250);
  }
}

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}\n        ${err.stack || err.message}`);
    process.exitCode = 1;
  }
}

async function api(path, opts = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(opts.headers || {})
  };
  if (opts.token) {
    headers['Authorization'] = `Bearer ${opts.token}`;
  }
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, headers: res.headers, text, json };
}

async function run() {
  await ensureTestServer();
  console.log(`\n=== 1. ChordEngine & Ultimate Guitar Parser Unit Tests ===`);

  await test('Transposes standard, minor, 7th, and slash chords accurately with # and b spellings', () => {
    assert.equal(ChordEngine.transposeChord('G', 2, false), 'A');
    assert.equal(ChordEngine.transposeChord('D/F#', 1, true), 'Eb/G');
    assert.equal(ChordEngine.transposeChord('Am7', -2, false), 'Gm7');
    assert.equal(ChordEngine.transposeChord('Cadd9', 5, true), 'Fadd9');
    assert.equal(ChordEngine.computeConcertKey('G', 0, 2, false), 'A');
    assert.equal(ChordEngine.computeConcertKey('G', 0, 3, false), 'Bb');
    assert.equal(ChordEngine.computeConcertKey('G', 0, 1, false), 'Ab');
    assert.equal(ChordEngine.computeConcertKey('Am', -2, 3, true), 'Bbm');

    const fings = ChordEngine.extractStoredFingerings([
      'F#m  xx42xx (last time xx420x)',
      '[ch]C[/ch]*     x32013',
      'C6: x322x0 (I use the finger on the G string',
      'Bb = x13331 (bar chord) or xx3331',
      '[Intro:] G G(add A Bflat like 320013) G(add A C like 320033)'
    ].join('\n'));
    assert.deepEqual(fings.map(f => f.text), [
      'F#m: xx42xx / xx420x',
      'C*: x32013',
      'C6: x322x0',
      'Bb: x13331 / xx3331',
      'G: 320013 / 320033'
    ]);
  });

  await test('Parses Ultimate Guitar [ch] and [tab] markup plus plain chords-over-lyrics', () => {
    const raw = `[Intro]\n[tab]\ne|---3---0---|\nB|---0---1---|\n[/tab]\n[Verse 1]\n[ch]G[/ch]            [ch]C[/ch]\nDown by the valley\nD7           G\nRolling home today`;
    const parsed = ChordEngine.parseSongContent(raw, { transpose: 2, originalKey: 'G' });
    assert.deepEqual(parsed.uniqueChords, ['A', 'D', 'E7']);
    assert.equal(parsed.blocks.filter(b => b.type === 'tab').length, 1);
    assert.equal(parsed.blocks.filter(b => b.type === 'pair').length, 2);
    assert.equal(parsed.blocks.filter(b => b.type === 'section').length, 2);
  });

  await test('Parses ChordPro inline format and aligns chords cleanly', () => {
    const parsed = ChordEngine.parseSongContent(`[G]Carry me [C]back to the [D7]shore`, { transpose: 0 });
    assert.deepEqual(parsed.uniqueChords, ['G', 'C', 'D7']);
    assert.equal(parsed.blocks[0].type, 'pair');
    assert.match(parsed.blocks[0].lyric, /Carry me/);
  });

  await test('Generates SVG fretboard diagrams for open, barre, transposed, and slash chords', () => {
    for (const ch of ['G', 'Cadd9', 'F#m7', 'Bb', 'D/F#', 'Ebsus4']) {
      const voicings = ChordEngine.getChordVoicings(ch);
      assert.ok(voicings.length >= 1, `Expected >=1 voicing for ${ch}`);
      const svg = ChordEngine.renderChordSvg(ch, 0);
      assert.match(svg, /^<svg[\s\S]+<\/svg>$/);
      assert.ok(svg.includes(ch));
    }
  });

  await test('Extracts song content & metadata from Ultimate Guitar .js-store HTML', () => {
    const mockStore = {
      store: {
        page: {
          data: {
            tab: { song_name: 'Midnight Highway', artist_name: 'Acoustic Trio', tonality_name: 'D', type: 'Chords' },
            tab_view: {
              meta: { capo: 2, tonality: 'D' },
              wiki_tab: { content: '[Verse]\r\n[ch]D[/ch]   [ch]G[/ch]   [ch]A7[/ch]\r\nSing along boys' }
            }
          }
        }
      }
    };
    const encoded = JSON.stringify(mockStore).replace(/"/g, '&quot;');
    const html = `<html><body><div class="js-store" data-content="${encoded}"></div></body></html>`;
    const songs = ChordEngine.parseUGHtml(html);
    assert.equal(songs.length, 1);
    assert.equal(songs[0].title, 'Midnight Highway');
    assert.equal(songs[0].artist, 'Acoustic Trio');
    assert.equal(songs[0].capo, 2);
    assert.equal(songs[0].original_key, 'D');
    assert.match(songs[0].content, /\[ch\]A7\[\/ch\]/);
  });

  await test('Extracts exact syllable-aligned chords, [Chorus], Capo & raw chord intros (while stripping ASCII tab bloat) from Chordie.com HTML', () => {
    const mockChordie = `
      <html><body>
        <h1 class="song-reader-label">Peaceful Easy Feeling</h1>
        <a class="source-reader-artist-link" href="/song.php?artist=Eagles">Eagles</a>
        <div id="song-chart">
          <section class="song-sheet">
            <div class="sheet-line section-verse kind-comment song-note"><span class="lyric">Capo 2</span></div>
            <div class="sheet-line section-verse kind-text has-chords chord-only-line"><span class="lyric-piece"><span class="chord">E</span><span class="lyric"> </span></span><span class="lyric-piece"><span class="chord">Esus4</span><span class="lyric"></span></span></div>
            <div class="sheet-line section-verse kind-text has-chords"><span class="lyric"> </span><span class="lyric-piece"><span class="chord">E</span><span class="lyric">I</span></span><span class="lyric"> like the </span><span class="lyric-word"><span class="lyric">wa</span><span class="lyric-piece"><span class="chord">A</span><span class="lyric">y</span></span></span></div>
            <div class="sheet-line section-chorus kind-text has-chords"><span class="lyric"> &#x27;Cause I got a </span><span class="lyric-piece"><span class="chord">A</span><span class="lyric">peaceful</span></span><span class="lyric"> </span><span class="lyric-piece"><span class="chord">E</span><span class="lyric">feeling</span></span></div>
            <div class="sheet-line section-tab kind-tab"><pre>e|---0---2---|</pre></div>
          </section>
        </div>
      </body></html>
    `;
    const songs = ChordEngine.parseChordieHtml(mockChordie, 'https://www.chordie.com/source-songs/2034091/');
    assert.equal(songs.length, 1);
    assert.equal(songs[0].title, 'Peaceful Easy Feeling');
    assert.equal(songs[0].artist, 'Eagles');
    assert.equal(songs[0].capo, 2);
    assert.equal(songs[0].original_key, 'E');
    assert.match(songs[0].content, /E\s+Esus4/);
    assert.match(songs[0].content, /E\s+A\nI like the way/);
    assert.match(songs[0].content, /\[Chorus\]/);
    assert.doesNotMatch(songs[0].content, /e\|---0---2---\|/);
  });

  await test('cleanStageChart strips ASCII tab blocks, UG chatter, URLs & fret legends while preserving raw chord intros and lyrics', () => {
    const bloated = [
      'Peaceful Easy Feeling - Eagles',
      'Tabbed by: GuitarHero99 (email me for corrections!)',
      'https://www.youtube.com/watch?v=abcd1234',
      'Capo 2nd fret',
      'Esus4 = 022200   Aadd9 = x02420',
      '',
      '[Intro]',
      'e|---0---0---2---0---|',
      'B|---0---0---0---0---|',
      'G|---1---2---1---1---|',
      'D|---2---2---2---2---|',
      'A|---2---2---2---2---|',
      'E|---0---0---0---0---|',
      '',
      '[Intro]',
      '[ch]E[/ch]   [ch]Esus4[/ch]   [ch]E[/ch]   [ch]Esus4[/ch]',
      '',
      '[Verse 1]',
      '[tab][ch]E[/ch]                  [ch]A[/ch]',
      'I like the way your sparkling earrings lay[/tab]',
      '',
      '[Solo]',
      'e|---4/7---5---4---|',
      'B|-----------------|'
    ].join('\n');

    const cleaned = ChordEngine.cleanStageChart(bloated, { title: 'Peaceful Easy Feeling', artist: 'Eagles' });
    assert.doesNotMatch(cleaned, /Tabbed by/i);
    assert.doesNotMatch(cleaned, /youtube\.com/i);
    assert.doesNotMatch(cleaned, /022200|x02420/);
    assert.doesNotMatch(cleaned, /e\|---/);
    assert.doesNotMatch(cleaned, /\[Solo\]/);
    assert.doesNotMatch(cleaned, /\[tab\]/i);
    assert.match(cleaned, /\[Intro\]\n\[ch\]E\[\/ch\]\s+\[ch\]Esus4\[\/ch\]/);
    assert.match(cleaned, /I like the way your sparkling earrings lay/);
  });

  await test('cleanStageChart strips chord-line pipes (|Em) preserving column lock, unwraps [ch]E[/ch]VERYTIME, and normalizes Unicode/entities', () => {
    const anomalous = [
      'Turn The Page (Live) - Bob Seger',
      'e-mail: player at gmail dot com',
      '            GUITAR            KEYBOARD',
      '       [ch]E[/ch]  [ch]A[/ch]  [ch]D[/ch]  [ch]G[/ch]  [ch]B[/ch]  e     Bass| Chord',
      'Em  -  0  2  2  0  0  0      E    G-B-E',
      '',
      'VERSE #1: [16 M]',
      '',
      '|[ch]Em[/ch]                 |[ch]D[/ch]        |',
      ' long\u2005and lonesome   highway &amp; road            *********************',
      '    [ch]C[/ch]                                         *     Tabbed by     *',
      '    [ch]E[/ch]VERYTIME w\u0435 roll                         *********************'
    ].join('\n');

    const cleaned = ChordEngine.cleanStageChart(anomalous, { title: 'Turn The Page', artist: 'Bob Seger' });
    assert.doesNotMatch(cleaned, /\|/);
    assert.doesNotMatch(cleaned, /GUITAR|gmail|Tabbed by|\*{5,}/i);
    assert.doesNotMatch(cleaned, /\[ch\]E\[\/ch\]VERYTIME/);
    assert.doesNotMatch(cleaned, /[\u2005\u0435]|&amp;/);
    assert.match(cleaned, /\[Verse 1\]/);
    assert.match(cleaned, /EVERYTIME we roll/);
    const lines = cleaned.split('\n');
    const chLine = lines.find(l => l.includes('[ch]Em[/ch]'));
    const lyLine = lines[lines.indexOf(chLine) + 1];
    assert.equal(chLine.replace(/\[\/?ch\]/g, '').indexOf('D'), lyLine.indexOf('highway'));
  });

  console.log(`\n=== 2. Live Server, PWA Offline Assets & Multi-Member Band Sync Tests (${BASE_URL}) ===`);

  await test('GET /healthz, First-Run Setup (when empty), and /api/auth/me confirm Admin & zero password_hash leaks', async () => {
    let r = await api('/healthz');
    assert.equal(r.status, 200);
    assert.equal(r.json.appVersion, '1.25.0', 'Expected appVersion 1.25.0 handshake in /healthz');

    if (r.json.needsSetup) {
      const setupRes = await api('/api/setup', {
        method: 'POST',
        body: JSON.stringify({
          band_name: 'Midnight Ramblers',
          admin_name: 'Alex Rivera',
          admin_username: 'alex',
          admin_role: 'Vocals & Acoustic Guitar',
          admin_password: 'admin_test_pw_123',
          emergency_password: 'stage_unlock_test_123',
          include_samples: true
        })
      });
      assert.equal(setupRes.status, 201, `Expected 201 from /api/setup, got ${setupRes.status}: ${setupRes.text}`);
      assert.equal(setupRes.json.member.is_admin, true);
      assert.equal(setupRes.json.bandName, 'Midnight Ramblers');
      assert.equal(setupRes.json.hasEmergencyPassword, true);
      assert.ok(setupRes.json.emergencyVerifier?.salt && setupRes.json.emergencyVerifier?.hash);
      if (!ADMIN_TOKEN) ADMIN_TOKEN = setupRes.json.token;

      // Second call to /api/setup MUST be permanently blocked with 403
      const secondSetup = await api('/api/setup', {
        method: 'POST',
        body: JSON.stringify({
          band_name: 'Attacker',
          admin_name: 'Attacker',
          admin_password: 'pw123'
        })
      });
      assert.equal(secondSetup.status, 403, 'Expected /api/setup to lock permanently once initialized');
      r = await api('/healthz');
    }

    assert.equal(r.json.needsSetup, false);
    assert.ok(r.json.members >= 1, 'Expected at least 1 active member');

    const authMe = await api('/api/auth/me');
    assert.equal(authMe.status, 200);
    assert.equal(authMe.json.emergencyVerifier, null, 'Unauthenticated /api/auth/me must NEVER expose emergencyVerifier');
    const adminMember = authMe.json.members.find(m => m.is_admin === true);
    assert.ok(adminMember, 'Expected at least one Admin user');
    activeAdminId = adminMember.id;
    assert.ok(!authMe.json.members.some(m => 'password_hash' in m), 'Never leak password_hash');

    // If running against ephemeral pre-seeded server without ADMIN_TOKEN, initialize admin password via first login
    if (!ADMIN_TOKEN && tempDataDir && !adminMember.has_password) {
      const initLogin = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ member_id: adminMember.id, password: 'admin_test_pw_123' })
      });
      assert.equal(initLogin.status, 200);
      ADMIN_TOKEN = initLogin.json.token;
    }
  });

  await test('Offline PWA shell assets (HTML, CSS, JS, Manifest, Service Worker, PNG/SVG Icons) serve cleanly', async () => {
    const assets = [
      ['/', 'text/html'],
      ['/guide.html', 'text/html'],
      ['/manifest.webmanifest', 'application/manifest+json'],
      ['/sw.js', 'application/javascript'],
      ['/css/styles.css', 'text/css'],
      ['/js/brand-config.js', 'application/javascript'],
      ['/js/guide.js', 'application/javascript'],
      ['/js/chord-engine.js', 'application/javascript'],
      ['/js/pdf-song-parser.js', 'application/javascript'],
      ['/vendor/pdfjs/pdf.min.mjs', 'application/javascript'],
      ['/js/offline-db.js', 'application/javascript'],
      ['/js/songwriter-editor.js', 'application/javascript'],
      ['/js/app.js', 'application/javascript'],
      ['/icons/icon.svg', 'image/svg+xml'],
      ['/icons/icon-192.png', 'image/png'],
      ['/icons/icon-512.png', 'image/png']
    ];
    for (const [p, expectedMime] of assets) {
      const res = await fetch(`${BASE_URL}${p}`);
      assert.equal(res.status, 200, `Asset ${p} returned ${res.status}`);
      const ct = res.headers.get('content-type') || '';
      assert.ok(ct.includes(expectedMime), `Asset ${p} content-type ${ct} did not match ${expectedMime}`);
      const buf = await res.arrayBuffer();
      assert.ok(buf.byteLength > 100, `Asset ${p} too small (${buf.byteLength} bytes)`);
    }
  });

  await test('Tablet & Phone Stage Features (Gig/Zen Mode, 640px Portrait Tablet 2-Col, Setlist Swipes) are live', async () => {
    const html = (await api('/')).text;
    const css = (await api('/css/styles.css')).text;
    const js = (await api('/js/app.js')).text;
    const sw = (await api('/sw.js')).text;

    assert.ok(html.includes('id="btn-gig-mode"'), 'Missing Gig Mode button in HTML');
    assert.ok(html.includes('id="gig-floating-bar"'), 'Missing floating Gig bar in HTML');
    assert.ok(css.includes('body.gig-mode'), 'Missing Gig Mode stylesheet rules');
    assert.ok(css.includes('@media (min-width: 640px)'), 'Missing 640px portrait tablet 2-Col media query');
    assert.ok(js.includes('enterGigMode') && js.includes('touchstart') && js.includes('touchend'), 'Missing Gig Mode or touch swipe handlers in app.js');
    assert.ok(sw.includes('songbook-shell-v46'), 'Service worker cache version not bumped to v46');
    assert.ok(
      html.includes('id="scroll-speed-popover"') &&
      html.includes('id="scroll-speed-slider"') &&
      html.includes('id="btn-speed-picker"') &&
      html.includes('id="btn-gig-speed"') &&
      js.includes('BASE_SCROLL_PX_PER_SEC = 16') &&
      js.includes('DEFAULT_SCROLL_SPEED = 1.0') &&
      js.includes('toggleSpeedPopover') &&
      css.includes('.scroll-speed-popover') &&
      css.includes('.gig-scroll-group'),
      'Missing v1.25.0 calibrated 1.0x (16 px/s) auto-scroll speed or tactile speed slider/presets popover'
    );
    assert.ok(css.includes('scrollbar-width: none') && css.includes('body.song-open .sidebar') && css.includes('body.pc-sidebar-collapsed:not(.song-open) .sidebar') && css.includes('.stage-more-ctrl') && js.includes('attachMouseDragScroll') && !js.includes('WIDE_STAGE_BREAKPOINT'), 'Missing v1.24.5 tablet-on-PC zero-scrollbar, auto-drawer sidebar, compact 1-row toolbar, mouse drag-scroll, or 1-column default');
    assert.ok(html.includes('id="btn-stage-rec"') && html.includes('id="btn-gig-rec"') && js.includes('canUseStageRecorder') && !js.includes('isAndroidStageDevice') && js.includes('audio/mp4') && js.includes('toggleStageRecording') && js.includes('audioBitsPerSecond: 16000') && js.includes('echoCancellation: false') && css.includes('.stage-rec-btn.recording'), 'Missing Admin-only cross-device 1-tap mono stage recorder');
    assert.ok(js.includes('safeHexColor') && js.includes('data-setlist-id="${escapeHtml(setlistId)}"') && js.includes('confirmModalCloseIfDirty') && css.includes('.sheet-stanza'), 'Missing v1.24.0 XSS escaping, hex color sanitizer, dirty-modal guard, or 2-column stanza grouping');
    assert.ok(html.includes('id="btn-end-back-library"') && html.includes('id="btn-gig-back-library"') && html.includes('mobile-menu-btn') && css.includes('nav-back-btn') && css.includes('body.song-open') && css.includes('.icon-btn.mobile-menu-btn') && css.includes('width: 48px'), 'Missing sky-blue back buttons or enlarged gold mobile lists menu button');
    assert.ok(html.includes('id="ug-peek-view"') && html.includes('id="ug-peek-versions"') && js.includes('openCatalogPeek') && css.includes('.ug-ver-pill'), 'Missing Peek chart preview overlay or 1-tap version switcher UI');
    assert.ok(js.includes('pauseAutoScrollByTap') && js.includes('autoScrollTapPaused') && css.includes('.scroll-play.tap-paused'), 'Missing armed stage tap-to-pause / tap-to-resume auto-scroll brake');
    assert.ok(js.includes('getOrCreateLibraryCardEl') && js.includes('syncSidebarActiveFilter') && js.includes('songsByMemberId') && js.includes('appendNextLibraryPage') && js.includes('sidebarJustClosedUntil'), 'Missing demand-paged list windowing, cached DOM card reuse, fast sidebar highlight, or post-drawer double-tap shield');
    assert.ok(html.includes('id="btn-stage-more"') && html.includes('id="stage-char-ruler"') && html.includes('id="btn-save-song-copy"') && html.includes('id="import-shared-dup-row"'), 'Missing collapsible phone stage toolbar, word-wrap ruler, Save as Copy button, or shared duplicate selector');
    assert.ok(js.includes('wrapChordLyricPair') && js.includes('ensureBackSentinel') && js.includes('getEffectivePlayedKey'), 'Missing word-locked chord wrapping, Android Back popstate guard, or transposed musical key sort');
    assert.ok(css.includes('drag-drop-slot') && css.includes('drag-floating-clone'), 'Missing visual drop-slot & floating clone drag styles');
    assert.ok(html.includes('id="az-jump-bar"') && html.includes('id="btn-add-to-setlist"') && html.includes('id="update-ready-banner"'), 'Missing A-Z jump bar, + Setlist button, or Update banner in HTML');
    assert.ok(js.includes('rebuildIndexes') && js.includes('openQuickSetlistModal') && js.includes('two_columns'), 'Missing O(1) index builder, quick setlist picker, or per-song two_columns persistence');
    assert.ok(html.includes('id="btn-duplicate-setlist"') && html.includes('id="btn-modal-dup-setlist"'), 'Missing Duplicate Setlist buttons in HTML');
    assert.ok(js.includes('attachVerticalDragReorder') && js.includes('duplicateSetlist') && js.includes('getSongCollectionOwners'), 'Missing drag-and-drop, duplicateSetlist, or owner badge logic in app.js');
    assert.ok(js.includes('syncEmergencyVerifier') && !js.includes('EMERGENCY_HASH'), 'Hardcoded emergency hash must be replaced by per-instance verifier');
    assert.ok(html.includes('id="modal-setup"') && html.includes('id="form-songbook-settings"'), 'Missing First-Run Setup Wizard modal or Admin Songbook Settings form');
    assert.ok(html.includes('id="btn-search-lyrics"'), 'Missing + Lyrics search toggle button in HTML');
    assert.ok(html.includes('id="btn-print-setlist"'), 'Missing Print Setlist button in HTML');
    assert.ok(js.includes('printActiveSetlist') && js.includes('PageDown') && js.includes('PageUp'), 'Missing Print Setlist or universal Bluetooth pedal handlers in app.js');
    assert.ok(html.includes('id="app-version-badge"'), 'Missing running version badge in top bar');
    assert.ok(html.includes('id="songwriter-visual-pane"'), 'Missing Visual Songwriter Studio pane in HTML');
    assert.ok(html.includes('id="btn-sidebar-sync"'), 'Missing sidebar Sync Latest button');
    assert.ok(html.includes('id="form-ug-search"') && html.includes('id="modal-help"'), 'Missing 1-tap UG Search or Band Help Guide modal in HTML');
    assert.ok(js.includes('manualFullSync') && js.includes('startRehearsalAutoPoll'), 'Missing manualFullSync or 60s rehearsal auto-poll');
  });

  await test('Songwriter Key Palette & Visual Chord Placement/Moving round-trip cleanly', () => {
    const palG = ChordEngine.getKeyChordPalette('G');
    assert.deepEqual(palG.groups[0].chords, ['G', 'C', 'D', 'D7']);
    assert.ok(palG.groups[1].chords.includes('Em'));
    assert.ok(palG.groups[3].chords.includes('G/B') && palG.groups[3].chords.includes('D/F#'));

    const palAm = ChordEngine.getKeyChordPalette('Am');
    assert.deepEqual(palAm.groups[0].chords.slice(0, 4), ['Am', 'Dm', 'Em', 'E7']);

    // Visual round-trip: paste raw lyrics, stamp chords at exact columns, slide/move chord column, serialize back
    const lines = ChordEngine.contentToVisualLines('[Verse 1]\nWalking down the valley on a clear sunny day');
    assert.equal(lines.length, 2);
    assert.equal(lines[0].kind, 'section');
    assert.equal(lines[1].kind, 'lyric');
    lines[1].chords = [{ col: 0, chord: 'G' }, { col: 12, chord: 'C' }, { col: 36, chord: 'G' }];
    // Move 'C' from col 12 -> col 25 ('grey')
    lines[1].chords[1].col = 25;
    const compiled = ChordEngine.visualLinesToContent(lines);
    const reParsed = ChordEngine.contentToVisualLines(compiled);
    assert.deepEqual(reParsed[1].chords, [
      { col: 0, chord: 'G' },
      { col: 25, chord: 'C' },
      { col: 36, chord: 'G' }
    ]);
    assert.equal(reParsed[1].text, 'Walking down the valley on a clear sunny day');
  });

  await test('Resolves Ultimate Guitar concert tonality + capo into actual Played Chords Key (e.g. Lodi: Bb + Capo 3 -> G)', () => {
    const lodiChords = '[ch]G[/ch] [ch]D[/ch] [ch]C[/ch] [ch]G[/ch]\n[ch]G[/ch] [ch]C[/ch] [ch]G[/ch]\n[ch]Em[/ch] [ch]C[/ch] [ch]D[/ch]\n[ch]G[/ch] [ch]D[/ch] [ch]G[/ch]';
    assert.equal(ChordEngine.detectPlayedKey(lodiChords, 'Bb', 3), 'G');
    assert.equal(ChordEngine.detectPlayedKey(lodiChords, '', 0), 'G');

    const letHerGo = '[ch]Am[/ch] [ch]F[/ch] [ch]G[/ch] [ch]Em[/ch]\n[ch]Am[/ch] [ch]F[/ch] [ch]G[/ch] [ch]Am[/ch]';
    assert.equal(ChordEngine.detectPlayedKey(letHerGo, 'Em', 7), 'Am');

    const pdfMeta = PdfSongParser.parseHeaderMetadata('On Christmas Morning by Raffi – Capo 2', '');
    assert.equal(pdfMeta.title, 'On Christmas Morning');
    assert.equal(pdfMeta.artist, 'Raffi');
    assert.equal(pdfMeta.capo, 2);

    const modMeta = PdfSongParser.parseHeaderMetadata('Good King Wencelas (F -> G)', '');
    assert.equal(modMeta.keyHint, 'F');
  });

  await test('Decodes named and numeric HTML entities cleanly (e.g. Michael Bubl&eacute;)', () => {
    const store = {
      store: {
        page: {
          data: {
            tab: { song_name: 'Don&#039;t Think Twice', artist_name: 'Michael Bubl&eacute;', type: 'Chords' },
            tab_view: { wiki_tab: { content: '[ch]G[/ch] Test' } }
          }
        }
      }
    };
    const html = `<div class="js-store" data-content="${JSON.stringify(store).replace(/"/g, '&quot;')}"></div>`;
    const songs = ChordEngine.parseUGHtml(html);
    assert.equal(songs[0].title, "Don't Think Twice");
    assert.equal(songs[0].artist, 'Michael Bublé');
  });

  await test('Parses classic server-rendered /user/mytabs DOM HTML (no .js-store, both /tab/ and legacy .htm links)', () => {
    const legacyHtml = `
      <html><body><table>
        <tr><td>Jim Croce</td><td><a href="https://tabs.ultimate-guitar.com/j/jim_croce/time_in_a_bottle_crd.htm">Time In A Bottle</a></td><td>Chords</td></tr>
        <tr><td></td><td><a href="https://tabs.ultimate-guitar.com/tab/jim-croce/operator-official-12345">Operator</a></td><td>Official</td></tr>
        <tr><td>Eagles</td><td><a href="https://tabs.ultimate-guitar.com/tab/eagles/peaceful-easy-feeling-chords-4321">Peaceful Easy Feeling</a></td><td>Chords</td></tr>
      </table></body></html>`;
    const parsed = ChordEngine.parseUGHtml(legacyHtml);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].title, 'Time In A Bottle');
    assert.equal(parsed[1].title, 'Peaceful Easy Feeling');
    assert.equal(parsed[0].needs_fetch, true);
  });

  await test('Parses nested Ultimate Guitar /user/mytabs (pageData.list.list) HTML cleanly for mass import', () => {
    const myTabsStore = {
      store: {
        page: {
          data: {
            list: {
              type: 'my_tabs',
              list: [
                { song_name: 'Country Roads', artist_name: 'John Denver', type: 'Chords', tonality: 'A', tab_url: 'https://tabs.ultimate-guitar.com/tab/john-denver/country-roads-chords-1' },
                { song_name: 'Pro Interactive Track', artist_name: 'Artist', type: 'Official', tab_url: 'https://tabs.ultimate-guitar.com/tab/pro-2' }
              ],
              pagination: { total: 2, current_page: 1, per_page: 50 }
            }
          }
        }
      }
    };
    const encoded = JSON.stringify(myTabsStore).replace(/"/g, '&quot;');
    const html = `<html><body><div class="js-store" data-content="${encoded}"></div></body></html>`;
    const parsed = ChordEngine.parseUGHtml(html);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].title, 'Country Roads');
    assert.equal(parsed[0].needs_fetch, true);
    assert.equal(parsed[0].original_key, 'A');
  });

  await test('Supports UG Personal Tab URLs (/user/tab/view?h=...), saved UG transpositions & live DOM transpose detection', () => {
    assert.equal(ChordEngine.isSupportedUgSongUrl('https://tabs.ultimate-guitar.com/user/tab/view?h=AbCdEf12345'), true);
    assert.equal(ChordEngine.isSupportedUgSongUrl('https://www.ultimate-guitar.com/user/tab/view?&h=XyZ987'), true);
    assert.equal(ChordEngine.isUgPersonalTabUrl('https://tabs.ultimate-guitar.com/user/tab/view?h=AbCdEf12345'), true);
    assert.equal(ChordEngine.extractTransposeFromUrl('https://tabs.ultimate-guitar.com/tab/kenny-rogers/coward-of-the-county-chords-123?transpose=-2'), -2);
    assert.equal(
      ChordEngine.stripTransientTransposeFromUrl('https://tabs.ultimate-guitar.com/user/tab/view?h=AbCdEf12345&transpose=+3#top'),
      'https://tabs.ultimate-guitar.com/user/tab/view?h=AbCdEf12345'
    );

    // 1. Saved single-tab HTML where user transposed +2 in UG browser (wiki_tab has G C D, rendered <pre> DOM has A D E)
    const singlePersonalStore = {
      store: {
        page: {
          data: {
            personal_tab: {
              song_name: 'Coward Of The County',
              artist_name: 'Kenny Rogers',
              type: 'Personal',
              tab_url: 'https://tabs.ultimate-guitar.com/user/tab/view?h=SampleShareHash99'
            },
            tab_view: {
              meta: { capo: 3, tonality: 'C' },
              wiki_tab: {
                content: '[Verse]\n[ch]G[/ch]               [ch]C[/ch]        [ch]D[/ch]\nEveryone considered him the coward of the county.'
              }
            }
          }
        }
      }
    };
    const encSingle = JSON.stringify(singlePersonalStore).replace(/"/g, '&quot;');
    const savedDomHtml = `<html><body>
      <div class="js-store" data-content="${encSingle}"></div>
      <pre><span data-name="A">A</span>   <span data-name="D">D</span>   <span data-name="E">E</span>\nEveryone considered him</pre>
    </body></html>`;
    const parsedSingle = ChordEngine.parseUGHtml(savedDomHtml);
    assert.equal(parsedSingle.length, 1);
    assert.equal(parsedSingle[0].title, 'Coward Of The County');
    assert.equal(parsedSingle[0].capo, 3);
    assert.equal(parsedSingle[0].transpose, 2, 'Expected +2 live DOM transpose shift to be captured');
    assert.deepEqual(parsedSingle[0].tags, ['Personal']);

    // 2. My Tabs list containing a Personal Tab + saved per-song transpose (-3)
    const myTabsWithPersonal = {
      store: {
        page: {
          data: {
            list: {
              list: [
                {
                  song_name: 'Lucille',
                  artist_name: 'Kenny Rogers',
                  type: 'Chords',
                  transpose: -3,
                  tab_url: 'https://tabs.ultimate-guitar.com/tab/kenny-rogers/lucille-chords-999'
                },
                {
                  song_name: 'Custom Personal Arrangement',
                  artist_name: 'Misc Unsigned Bands',
                  type: 'Personal',
                  h: 'MyPersonalShareToken123'
                }
              ]
            }
          }
        }
      }
    };
    const encList = JSON.stringify(myTabsWithPersonal).replace(/"/g, '&quot;');
    const parsedList = ChordEngine.parseUGHtml(`<html><body><div class="js-store" data-content="${encList}"></div></body></html>`);
    assert.equal(parsedList.length, 2);
    assert.equal(parsedList[0].transpose, -3);
    assert.equal(parsedList[1].artist, '', 'Misc Unsigned Bands placeholder should clean to empty artist');
    assert.equal(parsedList[1].source_url, 'https://tabs.ultimate-guitar.com/user/tab/view?h=MyPersonalShareToken123');
    assert.deepEqual(parsedList[1].tags, ['Personal']);
  });

  await test('PdfSongParser handles UG Download-PDF headers ("... chords by ..."), "Capo: 3rd fret", CHORDS diagrams, "(Spoken)" & "N.C." cues', () => {
    const simulatedUgPdfPages = [
      {
        page: 1,
        pageHeight: 792,
        rawSpans: [
          { str: 'Coward Of The County chords by Kenny Rogers', x: 58, y: 740, w: 340, h: 18 },
          { str: 'Tuning: E A D G B E', x: 58, y: 718, w: 110, h: 10 },
          { str: 'Capo: 3rd fret', x: 58, y: 704, w: 80, h: 10 },
          { str: 'CHORDS', x: 58, y: 678, w: 55, h: 12 },
          { str: 'A', x: 68, y: 656, w: 8, h: 10 },
          { str: 'D', x: 118, y: 656, w: 8, h: 10 },
          { str: 'E', x: 168, y: 656, w: 8, h: 10 },
          { str: 'E7', x: 218, y: 656, w: 14, h: 10 },
          { str: '321   231   132   1 2', x: 64, y: 604, w: 170, h: 9 },
          { str: 'A      D      E      E7', x: 82, y: 580, w: 150, h: 10 },
          { str: 'e|---0------2------0------0-----|', x: 58, y: 566, w: 205, h: 10 },
          { str: 'B|---2------3------0------3-----|', x: 58, y: 554, w: 205, h: 10 },
          { str: 'Capo 3rd Fret', x: 58, y: 526, w: 84, h: 10 },
          { str: '[Verse]', x: 58, y: 496, w: 46, h: 11 },
          { str: 'A', x: 58, y: 480, w: 7, h: 11 },
          { str: 'D', x: 226, y: 480, w: 7, h: 11 },
          { str: 'A', x: 310, y: 480, w: 7, h: 11 },
          { str: "Ev'ryone considered him the coward of the county.", x: 58, y: 465, w: 330, h: 11 },
          { str: 'Page 1/3', x: 540, y: 28, w: 42, h: 9 }
        ]
      },
      {
        page: 2,
        pageHeight: 792,
        rawSpans: [
          { str: '(Slide capo to 4th fret)', x: 58, y: 740, w: 155, h: 11 },
          { str: 'E', x: 215, y: 710, w: 7, h: 11 },
          { str: '(Spoken)', x: 229, y: 710, w: 52, h: 11 },
          { str: 'A', x: 288, y: 710, w: 7, h: 11 },
          { str: 'They took turns at Becky.... There was three of them!', x: 58, y: 695, w: 356, h: 11 },
          { str: 'A', x: 58, y: 660, w: 7, h: 11 },
          { str: 'D', x: 226, y: 660, w: 7, h: 11 },
          { str: 'N.C.', x: 310, y: 660, w: 26, h: 11 },
          { str: 'A', x: 368, y: 660, w: 7, h: 11 },
          { str: "Ev'ryone considered him the coward of the county.", x: 58, y: 645, w: 330, h: 11 }
        ]
      }
    ];

    const parsed = PdfSongParser.parsePagesFromRawSpans(simulatedUgPdfPages, 'Coward.pdf');
    assert.equal(parsed.title, 'Coward Of The County');
    assert.equal(parsed.artist, 'Kenny Rogers');
    assert.equal(parsed.capo, 3);
    assert.equal(parsed.original_key, 'A');
    assert.doesNotMatch(parsed.content, /CHORDS|321|e\|---0/);
    assert.match(parsed.content, /E\s+\(Spoken\)\s+A\nThey took turns at Becky/);
    assert.match(parsed.content, /A\s+D\s+N\.C\.\s+A\nEv'ryone considered him/);

    // Verify transposing +2 transposes E and A around (Spoken) and N.C. while preserving inline cues!
    const transposedBlocks = ChordEngine.parseSongContent(parsed.content, { transpose: 2, originalKey: 'A' });
    const pairWithSpoken = transposedBlocks.blocks.find(b => b.type === 'pair' && /Becky/.test(b.lyric));
    assert.ok(pairWithSpoken, 'Expected E (Spoken) A to pair cleanly with its lyric line');
    const renderedChordText = pairWithSpoken.chordSegments.map(s => s.value).join('');
    assert.match(renderedChordText, /F#\s+\(Spoken\)\s+B/);
  });

  let createdSongId = null;
  let createdSetlistId = null;
  let testUserA = null;
  let testUserB = null;
  let userAToken = '';
  let userBToken = '';

  await test('Blocks unauthenticated reads & writes (401) across songs, setlists, bootstrap, and catalog search + serves Disallow robots.txt', async () => {
    const r1 = await api('/api/songs', { method: 'POST', body: JSON.stringify({ title: 'Unauth' }) });
    const r2 = await api('/api/members', { method: 'POST', body: JSON.stringify({ name: 'Unauth' }) });
    const r3 = await api('/api/setlists', { method: 'POST', body: JSON.stringify({ name: 'Unauth' }) });
    const r4 = await api('/api/ug/search?q=lodi');
    const r5 = await api('/api/catalog/search?q=lodi&source=both');
    const r6 = await api('/api/bootstrap');
    const r7 = await api('/api/songs');
    const r8 = await api('/api/setlists');
    const r9 = await api('/api/catalog/preview?url=https%3A%2F%2Fwww.chordie.com%2Fsource-songs%2F2034091%2F');
    const rob = await api('/robots.txt');
    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
    assert.equal(r3.status, 401);
    assert.equal(r4.status, 401);
    assert.equal(r5.status, 401);
    assert.equal(r6.status, 401);
    assert.equal(r7.status, 401);
    assert.equal(r8.status, 401);
    assert.equal(r9.status, 401);
    assert.equal(rob.status, 200);
    assert.match(rob.text, /Disallow:\s*\/(?:\r?\n|$)/);
    assert.match(rob.headers.get('x-robots-tag') || '', /noindex/);
  });

  if (ADMIN_TOKEN) {
    await test('Built-in 1-Tap Ultimate Guitar Search (/api/ug/search) returns ranked Chords/Tabs + full Artist catalogs (e.g. Don Williams)', async () => {
      const sRes = await api('/api/ug/search?q=lodi+creedence', { token: ADMIN_TOKEN });
      assert.equal(sRes.status, 200);
      assert.ok(Array.isArray(sRes.json.results) && sRes.json.results.length >= 1, 'Expected >=1 UG search result for Lodi');
      assert.ok(sRes.json.results[0].tab_url.includes('ultimate-guitar.com'), 'Expected valid UG tab_url');
      assert.equal(typeof sRes.json.results[0].in_my_collection, 'boolean');

      const artRes = await api('/api/ug/search?q=Don+Williams', { token: ADMIN_TOKEN });
      assert.equal(artRes.status, 200);
      assert.equal(artRes.json.matchedArtist, 'Don Williams');
      assert.ok(artRes.json.results.length >= 150, `Expected full Don Williams catalog (>=150 charts), got ${artRes.json.results.length}`);
    });

    await test('Unified Catalog Search (/api/catalog/search) returns both Ultimate Guitar & Chordie.com results + imports Chordie charts cleanly', async () => {
      const uRes = await api('/api/catalog/search?q=peaceful+easy+feeling&source=both', { token: ADMIN_TOKEN });
      assert.equal(uRes.status, 200);
      const hasUg = uRes.json.results.some(r => r.source === 'ug');
      const chordieHit = uRes.json.results.find(r => r.source === 'chordie');
      assert.ok(hasUg, 'Expected Ultimate Guitar results in unified search');
      assert.ok(chordieHit, 'Expected Chordie.com results in unified search');

      // Read-only Peek (/api/catalog/preview) returns clean chart with 0 DB writes, and caches for 0ms subsequent import!
      const countBeforePeek = (await api('/healthz')).json.songs;
      const peek1 = await api(`/api/catalog/preview?url=${encodeURIComponent(chordieHit.tab_url)}`, { token: ADMIN_TOKEN });
      assert.equal(peek1.status, 200);
      assert.equal(peek1.json.ok, true);
      assert.ok(peek1.json.song && peek1.json.song.content.length > 50, 'Expected full cleaned preview chart');
      const countAfterPeek = (await api('/healthz')).json.songs;
      assert.equal(countAfterPeek, countBeforePeek, 'Read-only preview must not insert anything into SQLite');

      const peek2 = await api(`/api/catalog/preview?url=${encodeURIComponent(chordieHit.tab_url)}`, { token: ADMIN_TOKEN });
      assert.equal(peek2.status, 200);
      assert.equal(peek2.json.fromCache, true, 'Expected second preview of same URL to hit bounded in-memory cache');

      // Import a real Chordie chart end-to-end via /api/songs/bulk-import (served instantly from preview cache!) and clean it up
      const impRes = await api('/api/songs/bulk-import', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: JSON.stringify({
          duplicate_mode: 'create',
          urls: [chordieHit.tab_url]
        })
      });
      assert.equal(impRes.status, 200);
      assert.equal(impRes.json.created, 1);
      assert.equal(impRes.json.fetchedFromUG, 0, 'Expected import after Peek to reuse preview cache with 0 extra network hits');
      const importedChordie = impRes.json.importedSongs[0];
      assert.ok(importedChordie && importedChordie.content.length > 50, 'Expected full Chordie song content');

      const delChordie = await api(`/api/songs/${encodeURIComponent(importedChordie.id)}`, {
        method: 'DELETE',
        token: ADMIN_TOKEN
      });
      assert.equal(delChordie.status, 200);
    });

    await test('In-Memory PDF Chord Importer (/api/songs/import-pdf) extracts Title, Artist, Capo, Key & aligned Chords and discards PDF', async () => {
      const pdfBuf = buildTestChordPdfBuffer();
      const res = await fetch(`${BASE_URL}/api/songs/import-pdf?filename=${encodeURIComponent('__E2E_PDF_TEST__.pdf')}&duplicate_mode=create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/pdf',
          'Authorization': `Bearer ${ADMIN_TOKEN}`
        },
        body: pdfBuf
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.equal(data.pdfDiscarded, true);
      assert.equal(data.song.title, 'River Morning');
      assert.equal(data.song.artist, 'Raffi');
      assert.equal(data.song.capo, 2);
      assert.equal(data.song.original_key, 'D');
      assert.match(data.song.content, /D\s+G\s+D\nWaiting throughout the year/);

      // Immediately clean up temporary PDF-imported test song
      const delPdfSong = await api(`/api/songs/${encodeURIComponent(data.song.id)}`, {
        method: 'DELETE',
        token: ADMIN_TOKEN
      });
      assert.equal(delPdfSong.status, 200);
    });

    await test('Bulk Import applies saved UG Personal Transpose to member collection & gives clear guidance on unshared private Personal Tab URLs', async () => {
      // 1. Unshared private UG Personal Tab URL (no ?h= share hash) fails gracefully with actionable message
      const privRes = await api('/api/songs/bulk-import', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: JSON.stringify({
          urls: ['https://tabs.ultimate-guitar.com/user/tab/view?id=999999']
        })
      });
      assert.equal(privRes.status, 200);
      assert.equal(privRes.json.skipped, 1);
      assert.equal(privRes.json.failedItems.length, 1);
      assert.match(privRes.json.failedItems[0].reason, /Private UG Personal Tab/i);

      // 2. Importing a song with saved UG transpose (-2) stores base chart & sets member's personal transpose = -2
      const trRes = await api('/api/songs/bulk-import', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: JSON.stringify({
          duplicate_mode: 'create',
          songs: [
            {
              title: '__E2E_TRANSPOSED_PERSONAL_IMPORT__',
              artist: 'Kenny Rogers Test',
              original_key: 'A',
              capo: 3,
              transpose: -2,
              source_url: 'https://tabs.ultimate-guitar.com/user/tab/view?h=__e2e_test_hash_tr__',
              tags: ['Personal'],
              content: '[Verse]\n[ch]A[/ch]   [ch]D[/ch]   [ch]E[/ch]\nTesting saved UG transpose import'
            }
          ]
        })
      });
      assert.equal(trRes.status, 200);
      assert.equal(trRes.json.created, 1);
      assert.equal(trRes.json.transposedCount, 1);
      const trSong = trRes.json.importedSongs[0];
      const adminMs = trRes.json.memberSongs.find(ms => ms.song_id === trSong.id && ms.member_id === activeAdminId);
      assert.ok(adminMs, 'Expected member_songs entry for imported song');
      assert.equal(adminMs.transpose, -2, 'Expected personal transpose=-2 to be applied automatically');

      const delTr = await api(`/api/songs/${encodeURIComponent(trSong.id)}`, {
        method: 'DELETE',
        token: ADMIN_TOKEN
      });
      assert.equal(delTr.status, 200);

      // 3. Real shared UG Personal Tab URL (/user/tab/view?h=...&tab_id=...) imports cleanly without 302/301 cookie redirect loops
      const realPersonalRes = await api('/api/songs/bulk-import', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: JSON.stringify({
          duplicate_mode: 'create',
          urls: ['https://tabs.ultimate-guitar.com/user/tab/view?h=pD0PrqWIL7jTMz3QO4F38wkh&tab_id=26889516']
        })
      });
      assert.equal(realPersonalRes.status, 200);
      assert.equal(realPersonalRes.json.created, 1, `Expected live UG Personal Tab URL to import cleanly: ${JSON.stringify(realPersonalRes.json.failedItems)}`);
      const realPersonalSong = realPersonalRes.json.importedSongs[0];
      assert.equal(realPersonalSong.title, 'Coward Of The County');
      assert.equal(realPersonalSong.artist, 'Kenny Rogers');
      assert.equal(realPersonalSong.capo, 3);
      assert.equal(realPersonalSong.original_key, 'A');
      assert.match(realPersonalSong.content, /Slide capo to 4th fret/);

      const delRealPersonal = await api(`/api/songs/${encodeURIComponent(realPersonalSong.id)}`, {
        method: 'DELETE',
        token: ADMIN_TOKEN
      });
      assert.equal(delRealPersonal.status, 200);
    });

    await test('Admin Full User CRUD + 365-day Persistent Login + Non-Admin Restrictions work end-to-end', async () => {
      // 1. Admin creates two temporary test members
      const cA = await api('/api/members', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: JSON.stringify({ name: '__E2E_User_A__', role: 'Rhythm Guitar', password: 'pin1234', is_admin: false })
      });
      assert.equal(cA.status, 201);
      testUserA = cA.json.member;
      assert.equal(testUserA.is_admin, false);
      assert.equal(testUserA.has_password, true);

      const cB = await api('/api/members', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: JSON.stringify({ name: '__E2E_User_B__', role: 'Fiddle', is_admin: false })
      });
      assert.equal(cB.status, 201);
      testUserB = cB.json.member;
      assert.equal(testUserB.has_password, false);

      // 2. Wrong password fails with 401; correct password logs in with 365-day session cookie
      const badLogin = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ member_id: testUserA.id, password: 'wrong' })
      });
      assert.equal(badLogin.status, 401);

      const goodLoginA = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ member_id: testUserA.id, password: 'pin1234' })
      });
      assert.equal(goodLoginA.status, 200);
      userAToken = goodLoginA.json.token;
      const setCookie = goodLoginA.headers.get('set-cookie') || '';
      assert.ok(setCookie.includes('Max-Age=31536000'), 'Expected 365-day persistent cookie');

      // 3. First-time login for User B sets password automatically
      const firstLoginB = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ member_id: testUserB.id, password: 'first999' })
      });
      assert.equal(firstLoginB.status, 200);
      userBToken = firstLoginB.json.token;
      assert.equal(firstLoginB.json.member.has_password, true);

      // 4. Non-admin User A cannot create, edit other users, or delete users (403)
      const nonAdminCreate = await api('/api/members', {
        method: 'POST',
        token: userAToken,
        body: JSON.stringify({ name: 'ShouldFail' })
      });
      assert.equal(nonAdminCreate.status, 403);

      const nonAdminEditOther = await api(`/api/members/${encodeURIComponent(testUserB.id)}`, {
        method: 'PUT',
        token: userAToken,
        body: JSON.stringify({ name: 'Hack' })
      });
      assert.equal(nonAdminEditOther.status, 403);

      const nonAdminDelete = await api(`/api/members/${encodeURIComponent(testUserB.id)}`, {
        method: 'DELETE',
        token: userAToken
      });
      assert.equal(nonAdminDelete.status, 403);

      // 5. Admin CAN edit any user (full UPDATE CRUD)
      const adminEdit = await api(`/api/members/${encodeURIComponent(testUserB.id)}`, {
        method: 'PUT',
        token: ADMIN_TOKEN,
        body: JSON.stringify({ name: '__E2E_User_B_Edited__', role: 'Mandolin & Vocals', avatar_color: '#10b981' })
      });
      assert.equal(adminEdit.status, 200);
      assert.equal(adminEdit.json.member.name, '__E2E_User_B_Edited__');

      // 6. Admin can update Songbook Branding & Emergency Offline Stage Password via PUT /api/settings
      const prevMe = await api('/api/auth/me', { token: ADMIN_TOKEN });
      const origBandName = prevMe.json.bandName;
      const nonAdminSettings = await api('/api/settings', {
        method: 'PUT',
        token: userAToken,
        body: JSON.stringify({ band_name: 'Hacked Name' })
      });
      assert.equal(nonAdminSettings.status, 403);

      const updateSettings = await api('/api/settings', {
        method: 'PUT',
        token: ADMIN_TOKEN,
        body: JSON.stringify({ band_name: origBandName, emergency_password: 'rotated_stage_pw_456' })
      });
      assert.equal(updateSettings.status, 200);
      assert.equal(updateSettings.json.hasEmergencyPassword, true);
      assert.ok(updateSettings.json.emergencyVerifier?.hash);
      const manifestCheck = await api('/manifest.webmanifest');
      assert.equal(manifestCheck.status, 200);
      assert.ok(manifestCheck.json.name.includes(origBandName.replace(/\s+Songbook$/i, '')));
    });

    await test('Logged-in Member Song Sharing & Open Setlist Management work per exact band rules', async () => {
      // 1. User A creates a song -> lands in User A's collection
      const createRes = await api('/api/songs', {
        method: 'POST',
        token: userAToken,
        body: JSON.stringify({
          title: '__E2E_TEST_SONG_MIDNIGHT_HIGHWAY__',
          artist: 'Songbook E2E Test',
          original_key: 'G',
          capo: 0,
          content: '[Verse]\n[ch]G[/ch]   [ch]C[/ch]   [ch]D[/ch]\nTesting authenticated band sync'
        })
      });
      assert.equal(createRes.status, 201);
      createdSongId = createRes.json.song.id;
      assert.equal(createRes.json.song.created_by, testUserA.id);

      // 2. Non-admin User A can ONLY modify their own collection — cannot add or remove on User B's list (403);
      //    Admin CAN assign songs to User B's list!
      const nonAdminShare = await api(`/api/songs/${encodeURIComponent(createdSongId)}/share`, {
        method: 'POST',
        token: userAToken,
        body: JSON.stringify({ add_member_ids: [testUserB.id] })
      });
      assert.equal(nonAdminShare.status, 403);

      const nonAdminPutOther = await api(`/api/member-songs/${encodeURIComponent(testUserB.id)}/${encodeURIComponent(createdSongId)}`, {
        method: 'PUT',
        token: userAToken,
        body: JSON.stringify({ in_collection: true })
      });
      assert.equal(nonAdminPutOther.status, 403);

      const adminShareRes = await api(`/api/songs/${encodeURIComponent(createdSongId)}/share`, {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: JSON.stringify({ add_member_ids: [testUserB.id] })
      });
      assert.equal(adminShareRes.status, 200);
      assert.equal(adminShareRes.json.added, 1);

      // 3. Independent stage settings: User A sets transpose=-2/capo=2/two_columns=true; User B sets transpose=+3/two_columns=false
      const msARes = await api(`/api/member-songs/${encodeURIComponent(testUserA.id)}/${encodeURIComponent(createdSongId)}`, {
        method: 'PUT',
        token: userAToken,
        body: JSON.stringify({ in_collection: true, transpose: -2, capo_override: 2, two_columns: true })
      });
      assert.equal(msARes.status, 200);
      assert.equal(msARes.json.memberSong.two_columns, true);
      await api(`/api/member-songs/${encodeURIComponent(testUserB.id)}/${encodeURIComponent(createdSongId)}`, {
        method: 'PUT',
        token: userBToken,
        body: JSON.stringify({ in_collection: true, transpose: 3 })
      });

      // 3b. Collaborative band editing: Regular Band Member B CAN fix a chord/typo in User A's shared song, but CANNOT delete User A's song (403)
      const bandCollabEdit = await api(`/api/songs/${encodeURIComponent(createdSongId)}`, {
        method: 'PUT',
        token: userBToken,
        body: JSON.stringify({
          title: '__E2E_TEST_SONG_MIDNIGHT_HIGHWAY__',
          artist: 'Songbook E2E Test',
          original_key: 'G',
          capo: 0,
          content: '[Verse]\n[ch]G[/ch]   [ch]C[/ch]   [ch]D7[/ch]\nTesting collaborative band chord edit'
        })
      });
      assert.equal(bandCollabEdit.status, 200);
      assert.equal(bandCollabEdit.json.song.updated_by, testUserB.id);

      const nonCreatorDelete = await api(`/api/songs/${encodeURIComponent(createdSongId)}`, {
        method: 'DELETE',
        token: userBToken
      });
      assert.equal(nonCreatorDelete.status, 403, 'Non-creator non-admin must not delete another bandmate’s song');

      // 3c. Importing a custom UG Personal Tab when a song with the same Title+Artist already exists keeps the Personal Tab as "<Title> (Personal)"
      const personalDupRes = await api('/api/songs/bulk-import', {
        method: 'POST',
        token: userBToken,
        body: JSON.stringify({
          duplicate_mode: 'collection',
          songs: [
            {
              title: '__E2E_TEST_SONG_MIDNIGHT_HIGHWAY__',
              artist: 'Songbook E2E Test',
              original_key: 'A',
              capo: 2,
              source_url: 'https://tabs.ultimate-guitar.com/user/tab/view?h=__e2e_personal_variant__',
              tags: ['Personal'],
              content: '[Verse]\n[ch]A[/ch]   [ch]D[/ch]   [ch]E[/ch]\nCustom personal capo arrangement'
            }
          ]
        })
      });
      assert.equal(personalDupRes.status, 200);
      assert.equal(personalDupRes.json.created, 1, 'Expected custom UG Personal Tab to save as separate "(Personal)" copy rather than swallowing edits');
      const personalCopySong = personalDupRes.json.importedSongs[0];
      assert.match(personalCopySong.title, /\(Personal\)$/);
      await api(`/api/songs/${encodeURIComponent(personalCopySong.id)}`, { method: 'DELETE', token: ADMIN_TOKEN });

      // 4. Setlists: Any logged-in member (User A created, User B edits & manages!) can manage setlists
      const slCreate = await api('/api/setlists', {
        method: 'POST',
        token: userAToken,
        body: JSON.stringify({ name: '__E2E_SHARED_GIG_SET__', is_shared: true, song_ids: [createdSongId] })
      });
      assert.equal(slCreate.status, 201);
      createdSetlistId = slCreate.json.setlist.id;

      const slEditByB = await api(`/api/setlists/${encodeURIComponent(createdSetlistId)}`, {
        method: 'PUT',
        token: userBToken,
        body: JSON.stringify({ name: '__E2E_SHARED_GIG_SET_EDITED_BY_B__', song_ids: [createdSongId] })
      });
      assert.equal(slEditByB.status, 200);
      assert.equal(slEditByB.json.setlist.name, '__E2E_SHARED_GIG_SET_EDITED_BY_B__');
    });

    await test('Ghost User Isolation: sees Band songs & shared setlists read-only while staying 100% invisible to regular bandmates', async () => {
      // 1. Admin creates temporary Ghost User
      const cG = await api('/api/members', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: JSON.stringify({
          name: '__E2E_Ghost_Brother__',
          username: '__e2e_ghost__',
          role: 'Acoustic Guitar',
          password: 'ghost_pw_123',
          is_admin: false,
          is_ghost: true
        })
      });
      assert.equal(cG.status, 201);
      const ghostUser = cG.json.member;
      assert.equal(ghostUser.is_ghost, true);

      let ghostSongId = null;
      let ghostSetlistId = null;
      try {
        // 2. Unauthenticated Sign-In screen & Regular Band Member NEVER see Ghost User; Admin DOES see Ghost User
        const unauthMe = await api('/api/auth/me');
        assert.ok(!unauthMe.json.members.some(m => m.id === ghostUser.id), 'Unauthenticated login grid must NOT expose Ghost User');

        const bandSnapBefore = await api('/api/bootstrap', { token: userAToken });
        assert.ok(!bandSnapBefore.json.members.some(m => m.id === ghostUser.id), 'Regular bandmate must NOT see Ghost User');

        const adminSnap = await api('/api/bootstrap', { token: ADMIN_TOKEN });
        assert.ok(adminSnap.json.members.some(m => m.id === ghostUser.id && m.is_ghost === true), 'Admin MUST see Ghost User');

        // 3. Ghost User signs in via username + password and sees Band songs + Band Shared Setlists
        const gLogin = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username: '__e2e_ghost__', password: 'ghost_pw_123' })
        });
        assert.equal(gLogin.status, 200);
        const ghostToken = gLogin.json.token;

        const ghostSnap = await api('/api/bootstrap', { token: ghostToken });
        assert.ok(ghostSnap.json.songs.some(s => s.id === createdSongId), 'Ghost user must see Band songs');
        assert.ok(ghostSnap.json.setlists.some(sl => sl.id === createdSetlistId), 'Ghost user must see Band shared setlists');
        // Ghost user should see himself + non-ghost bandmates (not any other ghost users)
        assert.ok(ghostSnap.json.members.some(m => m.id === ghostUser.id), 'Ghost user must see himself');

        // 4. Ghost user stars a Band song + creates his own Song + creates a Setlist
        const starBandSong = await api(`/api/member-songs/${encodeURIComponent(ghostUser.id)}/${encodeURIComponent(createdSongId)}`, {
          method: 'PUT',
          token: ghostToken,
          body: JSON.stringify({ in_collection: true, transpose: 2 })
        });
        assert.equal(starBandSong.status, 200);

        const gSongRes = await api('/api/songs', {
          method: 'POST',
          token: ghostToken,
          body: JSON.stringify({
            title: '__E2E_GHOST_PRIVATE_SONG__',
            artist: 'Ghost Only',
            original_key: 'D',
            content: '[ch]D[/ch] [ch]G[/ch] [ch]A[/ch]\nPrivate ghost song'
          })
        });
        assert.equal(gSongRes.status, 201);
        ghostSongId = gSongRes.json.song.id;

        const gSetRes = await api('/api/setlists', {
          method: 'POST',
          token: ghostToken,
          body: JSON.stringify({ name: '__E2E_GHOST_SETLIST__', is_shared: true, song_ids: [ghostSongId] })
        });
        assert.equal(gSetRes.status, 201);
        ghostSetlistId = gSetRes.json.setlist.id;
        assert.equal(gSetRes.json.setlist.is_shared, false, 'Server must force Ghost setlists to Personal (is_shared=false)');

        // 5. Ghost user CANNOT edit Band songs or edit/delete Band's Shared Setlists (403)
        const gEditBandSong = await api(`/api/songs/${encodeURIComponent(createdSongId)}`, {
          method: 'PUT',
          token: ghostToken,
          body: JSON.stringify({ title: 'Hacked Song', content: 'Hacked' })
        });
        assert.equal(gEditBandSong.status, 403);

        const gEditBandSet = await api(`/api/setlists/${encodeURIComponent(createdSetlistId)}`, {
          method: 'PUT',
          token: ghostToken,
          body: JSON.stringify({ name: 'Hacked Setlist' })
        });
        assert.equal(gEditBandSet.status, 403);

        const gDelBandSet = await api(`/api/setlists/${encodeURIComponent(createdSetlistId)}`, {
          method: 'DELETE',
          token: ghostToken
        });
        assert.equal(gDelBandSet.status, 403);

        // 6. Regular Band Member (User A) STILL never sees Ghost's song, Ghost's setlist, or Ghost's avatar/memberSong on Band songs!
        const bandSnapAfter = await api('/api/bootstrap', { token: userAToken });
        assert.ok(!bandSnapAfter.json.songs.some(s => s.id === ghostSongId), 'Regular bandmate must NOT see Ghost user songs');
        assert.ok(!bandSnapAfter.json.setlists.some(sl => sl.id === ghostSetlistId), 'Regular bandmate must NOT see Ghost user setlists');
        assert.ok(!bandSnapAfter.json.memberSongs.some(ms => ms.member_id === ghostUser.id), 'Regular bandmate must NOT see Ghost avatar/memberSongs');

        // 7. Ghost user /api/auth/me NEVER receives emergencyVerifier, and Ghost cannot overwrite Band song via POST /api/songs with existing id
        const ghostMe = await api('/api/auth/me', { token: ghostToken });
        assert.equal(ghostMe.json.emergencyVerifier, null, 'Ghost users must never receive emergencyVerifier');
        const ghostOverwriteAttempt = await api('/api/songs', {
          method: 'POST',
          token: ghostToken,
          body: JSON.stringify({ id: createdSongId, title: 'Ghost Overwrite', content: 'Hacked' })
        });
        assert.equal(ghostOverwriteAttempt.status, 403, 'Ghost user must be blocked from overwriting band song via POST /api/songs');
      } finally {
        if (ghostSetlistId) await api(`/api/setlists/${encodeURIComponent(ghostSetlistId)}`, { method: 'DELETE', token: ADMIN_TOKEN });
        if (ghostSongId) {
          await api(`/api/songs/${encodeURIComponent(ghostSongId)}`, { method: 'DELETE', token: ADMIN_TOKEN });
        }
        await api(`/api/members/${encodeURIComponent(ghostUser.id)}`, { method: 'DELETE', token: ADMIN_TOKEN });
      }
    });

    await test('Security Hardening: CSP, CSRF, ID/Color Sanitization, Private Setlists & Sync Authz Parity', async () => {
      // 1. Strict Content-Security-Policy on HTML documents & zero inline scripts in guide.html
      const rootRes = await fetch(`${BASE_URL}/`);
      const csp = rootRes.headers.get('content-security-policy') || '';
      assert.ok(csp.includes("script-src 'self'"), 'Missing strict script-src self CSP header');
      const guideTxt = await (await fetch(`${BASE_URL}/guide.html`)).text();
      assert.ok(!guideTxt.includes('onclick='), 'guide.html must not contain inline onclick handlers under strict CSP');

      // 2. Cross-origin CSRF & non-JSON Content-Type guards
      const csrfRes = await fetch(`${BASE_URL}/api/auth/logout`, {
        method: 'POST',
        headers: { 'Origin': 'https://evil.example.com' }
      });
      assert.equal(csrfRes.status, 403, 'Cross-origin POST without Bearer token must be rejected with 403');

      const badCtRes = await fetch(`${BASE_URL}/api/sync`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${userAToken}`, 'Content-Type': 'text/plain' },
        body: '{"operations":[]}'
      });
      assert.equal(badCtRes.status, 415, 'Non-JSON Content-Type POST must be rejected with 415');

      // 3. CSS style injection in avatar_color sanitized to #f59e0b & key-stretched emergencyVerifier >= 25000 rounds
      const cssInj = await api(`/api/members/${encodeURIComponent(testUserA.id)}`, {
        method: 'PUT',
        token: userAToken,
        body: JSON.stringify({ avatar_color: '#000;background:url(//evil.co)' })
      });
      assert.equal(cssInj.status, 200);
      assert.equal(cssInj.json.member.avatar_color, '#f59e0b');

      const adminMe = await api('/api/auth/me', { token: ADMIN_TOKEN });
      if (adminMe.json.emergencyVerifier) {
        assert.ok((adminMe.json.emergencyVerifier.rounds || 1) >= 25000, 'Expected >=25000 iterated SHA-256 rounds on emergencyVerifier');
      }

      // 4. Non-creator Bandmate (User B) cannot delete User A's song via deleted:true in PUT /api/songs or POST /api/sync, nor poison updated_at
      const sneakyWipe = await api('/api/sync', {
        method: 'POST',
        token: userBToken,
        body: JSON.stringify({
          operations: [
            { seq: 1, type: 'upsert_song', payload: { id: createdSongId, title: '__E2E_TEST_SONG_MIDNIGHT_HIGHWAY__', content: '[Verse]\n[ch]G[/ch] Safe lyrics', deleted: true, updated_at: 9007199254740991 } }
          ]
        })
      });
      assert.equal(sneakyWipe.status, 200);
      const afterCheck = (await api('/api/songs', { token: userAToken })).json.songs.find(s => s.id === createdSongId);
      assert.ok(afterCheck && !afterCheck.deleted && afterCheck.content.includes('Safe lyrics'), 'upsert_song must never soft-delete songs via deleted:true');
      assert.ok(afterCheck.updated_at < Date.now() + 10000, 'Server must ignore far-future client updated_at');

      // 5. Malicious setlist ID is sanitized & User A's private personal setlist cannot be edited or deleted by User B
      const privSlRes = await api('/api/setlists', {
        method: 'POST',
        token: userAToken,
        body: JSON.stringify({ id: 'set"><img src=x onerror=1>', name: '__E2E_Private_UserA_Set__', is_shared: false, song_ids: [createdSongId] })
      });
      assert.equal(privSlRes.status, 201);
      const privSl = privSlRes.json.setlist;
      assert.match(privSl.id, /^[a-zA-Z0-9_-]+$/, 'Setlist ID must be strictly alphanumeric/safe');
      try {
        const bEditPriv = await api(`/api/setlists/${encodeURIComponent(privSl.id)}`, {
          method: 'PUT',
          token: userBToken,
          body: JSON.stringify({ is_shared: true, name: 'Stolen Private Setlist' })
        });
        assert.equal(bEditPriv.status, 403, 'Bandmate B must not edit Bandmate A private personal setlist');

        const bDelPriv = await api(`/api/setlists/${encodeURIComponent(privSl.id)}`, {
          method: 'DELETE',
          token: userBToken
        });
        assert.equal(bDelPriv.status, 403, 'Bandmate B must not delete Bandmate A private personal setlist');
      } finally {
        await api(`/api/setlists/${encodeURIComponent(privSl.id)}`, { method: 'DELETE', token: userAToken });
      }
    });

    await test('Lossless Full JSON Backup & Restore preserves 6-string riff [tab] blocks, setlists & per-member keys/notes', async () => {
      const riffContent = [
        '[Intro]',
        '[tab]',
        'e|-------3-------0---|',
        'B|-----0---0---1---1-|',
        'G|---0-------0-------|',
        'D|-------------------|',
        'A|-----------3-------|',
        'E|-3-----------------|',
        '[/tab]',
        '',
        '[Verse 1]',
        '[ch]G[/ch]                 [ch]C[/ch]        [ch]G[/ch]',
        'Original studio riff stays intact on restore'
      ].join('\n');

      const backupPayload = {
        app: 'open-songbook',
        version: '1.25.0',
        duplicate_mode: 'create',
        members: [{ id: testUserA.id, username: testUserA.username, name: testUserA.name }],
        songs: [{
          id: 'song_e2e_backup_riff',
          title: '__E2E_Backup_Riff_Original__',
          artist: 'Studio Original',
          original_key: 'G',
          capo: 0,
          tempo: 112,
          tags: ['Original', 'Fingerstyle'],
          content: riffContent,
          created_by: testUserA.id
        }],
        memberSongs: [{
          member_id: testUserA.id,
          song_id: 'song_e2e_backup_riff',
          in_collection: true,
          transpose: -2,
          capo_override: 4,
          prefer_flats: true,
          scroll_speed: 1.75,
          font_size: 21,
          two_columns: true,
          personal_notes: 'Capo 4 fingerpick intro; harmony on verse 2'
        }],
        setlists: [{
          id: 'set_e2e_backup_gig',
          name: '__E2E_Restored_Setlist__',
          owner_id: 'band',
          is_shared: true,
          gig_date: '2027-08-01',
          notes: 'Acoustic tent',
          song_ids: ['song_e2e_backup_riff']
        }]
      };

      let restoredSongId = '';
      let restoredSetId = '';
      try {
        const res = await api('/api/backup/restore', {
          method: 'POST',
          token: ADMIN_TOKEN,
          body: JSON.stringify(backupPayload)
        });
        assert.equal(res.status, 200, `Expected 200 from /api/backup/restore, got ${res.status}: ${res.text}`);
        assert.equal(res.json.created, 1);
        assert.equal(res.json.setlistsRestored, 1);
        assert.equal(res.json.memberPrefsRestored, 1);

        const rSong = res.json.songs.find(s => s.title === '__E2E_Backup_Riff_Original__');
        assert.ok(rSong, 'Expected restored song in snapshot');
        restoredSongId = rSong.id;
        assert.ok(rSong.content.includes('[tab]') && rSong.content.includes('e|-------3-------0---|'), '6-string [tab] riff block must be preserved losslessly on backup restore!');

        const rSet = res.json.setlists.find(sl => sl.name === '__E2E_Restored_Setlist__');
        assert.ok(rSet && rSet.song_ids.includes(restoredSongId), 'Expected restored setlist with mapped song_id');
        restoredSetId = rSet.id;

        const rPref = res.json.memberSongs.find(ms => ms.member_id === testUserA.id && ms.song_id === restoredSongId);
        assert.ok(rPref, 'Expected restored per-member song settings');
        assert.equal(rPref.transpose, -2);
        assert.equal(rPref.capo_override, 4);
        assert.equal(rPref.two_columns, true);
        assert.equal(rPref.personal_notes, 'Capo 4 fingerpick intro; harmony on verse 2');
        assert.equal(rPref.scroll_speed, 1.75);
      } finally {
        if (restoredSetId) await api(`/api/setlists/${encodeURIComponent(restoredSetId)}`, { method: 'DELETE', token: ADMIN_TOKEN });
        if (restoredSongId) await api(`/api/songs/${encodeURIComponent(restoredSongId)}`, { method: 'DELETE', token: ADMIN_TOKEN });
      }
    });

    await test('Calibrated Auto-Scroll Speed defaults to 1.0x and supports fine 0.2x–5.0x per-song speed control', async () => {
      assert.ok(createdSongId && testUserA, 'Expected createdSongId and testUserA for scroll_speed E2E check');
      // Default memberSong created without explicit scroll_speed defaults to 1.0
      const defRes = await api(`/api/member-songs/${encodeURIComponent(testUserA.id)}/${encodeURIComponent(createdSongId)}`, {
        method: 'PUT',
        token: userAToken,
        body: JSON.stringify({ in_collection: true })
      });
      assert.equal(defRes.status, 200);
      assert.equal(defRes.json.memberSong.scroll_speed, 1.0, 'Expected new member_song scroll_speed default to be 1.0');

      // Supports slow 0.3x ballad speed (below legacy 0.5x floor)
      const slowRes = await api(`/api/member-songs/${encodeURIComponent(testUserA.id)}/${encodeURIComponent(createdSongId)}`, {
        method: 'PUT',
        token: userAToken,
        body: JSON.stringify({ scroll_speed: 0.3 })
      });
      assert.equal(slowRes.status, 200);
      assert.equal(slowRes.json.memberSong.scroll_speed, 0.3, 'Expected 0.3x slow scroll_speed to save cleanly');

      // Clamps below 0.2x floor to 0.2
      const clampRes = await api(`/api/member-songs/${encodeURIComponent(testUserA.id)}/${encodeURIComponent(createdSongId)}`, {
        method: 'PUT',
        token: userAToken,
        body: JSON.stringify({ scroll_speed: 0.05 })
      });
      assert.equal(clampRes.status, 200);
      assert.equal(clampRes.json.memberSong.scroll_speed, 0.2, 'Expected scroll_speed floor clamp at 0.2x');
    });

    await test('Admin DELETE User CRUD + Cleanup of temporary E2E records', async () => {
      const t0 = Date.now() - 500;
      if (createdSetlistId) {
        const delSet = await api(`/api/setlists/${encodeURIComponent(createdSetlistId)}`, {
          method: 'DELETE',
          token: userBToken // Any logged-in member can manage/delete setlists
        });
        assert.equal(delSet.status, 200);
      }
      if (createdSongId) {
        const delSong = await api(`/api/songs/${encodeURIComponent(createdSongId)}`, {
          method: 'DELETE',
          token: ADMIN_TOKEN
        });
        assert.equal(delSong.status, 200);
      }
      // Admin deletes temporary users A & B
      if (testUserA) {
        const dA = await api(`/api/members/${encodeURIComponent(testUserA.id)}`, { method: 'DELETE', token: ADMIN_TOKEN });
        assert.equal(dA.status, 200);
      }
      if (testUserB) {
        const dB = await api(`/api/members/${encodeURIComponent(testUserB.id)}`, { method: 'DELETE', token: ADMIN_TOKEN });
        assert.equal(dB.status, 200);
      }
      const delta = await api(`/api/bootstrap?since=${t0}`, { token: ADMIN_TOKEN });
      const tomb = delta.json.songs.find(s => s.id === createdSongId);
      assert.ok(tomb && tomb.deleted === true, 'Expected deleted tombstone in delta sync');
    });
  }

      cleanupTestServer();
  if (process.exitCode) {
    console.error(`\nTest suite failed.`);
    process.exit(1);
  } else {
    console.log(`\nALL ${passed} TESTS PASSED SUCCESSFULLY!\n`);
  }
}

run().catch((err) => {
  cleanupTestServer();
  console.error(err);
  process.exit(1);
});

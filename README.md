<div align="center">
  <img src="./public/icons/icon.svg" alt="Open Songbook Logo" width="88" height="88" />

  <h1>Open Songbook</h1>

  <p>
    <strong>Self-hosted, 100% offline-first band guitar chord, tab, songwriting &amp; stage setlist PWA</strong><br />
    <em>Built on pure Node.js + built-in SQLite with <strong>zero <code>npm</code> dependencies</strong>.</em>
  </p>

  <p>
    <a href="https://github.com/wyliebutler/open-songbook/actions/workflows/ci.yml"><img src="https://github.com/wyliebutler/open-songbook/actions/workflows/ci.yml/badge.svg" alt="CI &amp; Multi-Arch Docker" /></a>
    <a href="https://github.com/wyliebutler/open-songbook/releases"><img src="https://img.shields.io/github/v/release/wyliebutler/open-songbook?color=fbbf24&amp;label=release" alt="Latest Release" /></a>
    <a href="https://github.com/wyliebutler/open-songbook/pkgs/container/open-songbook"><img src="https://img.shields.io/badge/ghcr.io-amd64%20%7C%20arm64-2496ed?logo=docker&amp;logoColor=white" alt="GHCR Multi-Arch Docker" /></a>
    <img src="https://img.shields.io/badge/node-%3E%3D22.5.0%20%7C%2024%20LTS-339933?logo=nodedotjs&amp;logoColor=white" alt="Node >= 22.5" />
    <img src="https://img.shields.io/badge/npm%20dependencies-0-f59e0b" alt="Zero npm dependencies" />
    <img src="https://img.shields.io/badge/database-SQLite%20WAL%20%2B%20IndexedDB-0284c7?logo=sqlite&amp;logoColor=white" alt="SQLite WAL + IndexedDB" />
    <img src="https://img.shields.io/badge/PWA-100%25%20Offline%20Stage%20Ready-10b981" alt="Offline-First PWA" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-94a3b8" alt="MIT License" /></a>
  </p>
</div>

---

<div align="center">
  <img src="./docs/screenshots/00-live-stage-demo.gif" alt="Open Songbook — 20-Second Live Tour: Band Catalog, Per-Member Key/Capo &amp; Fretboards, Voicings, 2-Column Paper Light Mode, Visual Songwriter Studio &amp; 4-Way Song Importer" width="100%" />
</div>

## Why Open Songbook?

Gigging bands, acoustic jam circles, worship teams, and solo performers usually end up stuck between three frustrating options:
1. **Public tab websites** that clutter small screens with pop-ups and fail the moment basement or festival venue Wi-Fi drops.
2. **Binders or shared folders of static PDFs** where one guitarist plays open chords with Capo 2, another plays bare chords, the bassist needs Concert Key, and nobody can transpose or fix a wrong chord without re-exporting files.
3. **Per-seat cloud subscription apps** that lock every bandmate into an account fee and platform ecosystem.

**Open Songbook** is a fast, lightweight web application you deploy once on any home server, NAS, Raspberry Pi, or \$4 VPS:
- **60-Second Browser Setup:** Launch the container, name your band/songbook, and create your Admin account right in the browser — your band's name automatically brands the app header, home-screen PWA icon, printable Stage Floor Setlists, and `/guide.html` member onboarding page.
- **True Airplane-Mode Stage Reliability:** Every song, SVG fretboard diagram, personal key/capo setting, and setlist syncs into local `IndexedDB` + a `Service Worker` app shell so tablets and phones run **100% offline** with 365-day persistent sessions.
- **Same Song, Everyone's Own Key & Capo:** If one guitarist sets **Capo 2**, the lead singer transposes **Key −2**, and the tablet player turns on **2-Column Stage View** with private cue notes, every setting saves **per bandmate** without altering anyone else's chart — while automatically displaying the true **Concert Key** for bass, piano, and horns.

---

## Table of Contents

- [Visual Tour & Feature Deep Dive](#visual-tour--feature-deep-dive)
  - [1. 60-Second First-Run Setup & Custom Band Branding](#1-60-second-first-run-setup--custom-band-branding)
  - [2. Shared Band Catalog & Personal Collections](#2-shared-band-catalog--personal-collections)
  - [3. Stage Song Viewer, Fretboard Diagrams & Concert Key Math](#3-stage-song-viewer-fretboard-diagrams--concert-key-math)
  - [4. OLED Stage Dark Mode, Paper Light Mode & 2-Column Tablet Fit](#4-oled-stage-dark-mode-paper-light-mode--2-column-tablet-fit)
  - [5. Four Ways to Import Songs (UG, Chordie, Zero-Bloat PDF/OCR & Bulk Migration)](#5-four-ways-to-import-songs-ug-chordie-zero-bloat-pdfocr--bulk-migration)
  - [6. Interactive Visual Songwriter Studio](#6-interactive-visual-songwriter-studio)
  - [7. Setlists, 1-Page Stage Floor Printing & Bluetooth Foot Pedals](#7-setlists-1-page-stage-floor-printing--bluetooth-foot-pedals)
- [System Architecture](#system-architecture)
- [Quick Start (Docker Compose — Recommended)](#quick-start-docker-compose--recommended)
- [Running Bare-Metal (Node.js 22.5+ / 24+ — Zero `npm install`)](#running-bare-metal-nodejs-225--24--zero-npm-install)
- [HTTPS & Installing as an Offline Tablet/Phone PWA](#https--installing-as-an-offline-tabletphone-pwa)
- [Configuration & Environment Variables](#configuration--environment-variables)
- [User Roles & Permissions Matrix (Including Ghost Accounts)](#user-roles--permissions-matrix-including-ghost-accounts)
- [Bluetooth Foot-Pedal & Keyboard Controls](#bluetooth-foot-pedal--keyboard-controls)
- [Supported Song Markup Formats](#supported-song-markup-formats)
- [Backups, Restore & Upgrades](#backups-restore--upgrades)
- [Testing & Development](#testing--development)
- [License & Third-Party Notices](#license--third-party-notices)

---

## Visual Tour & Feature Deep Dive

### 1. 60-Second First-Run Setup & Custom Band Branding

On a fresh database (`0` users), Open Songbook automatically presents a guided setup screen. The setup endpoint (`POST /api/setup`) permanently locks itself (`403`) the moment your first Admin user is created.

![First-Run Songbook Setup Wizard](./docs/screenshots/01-first-run-setup.png)

- **Custom Band / Songbook Name:** Automatically brands the top bar, `<title>`, dynamic `/manifest.webmanifest` (so iPads and Android tablets show *your* band's name on the home screen), printed Stage Floor Setlists, and `/guide.html`. Admins can rename the songbook anytime under **Account → Songbook Branding & Stage Unlock**.
- **Starter Sample Songs Toggle:** Optionally pre-loads 4 playable acoustic/folk charts and a sample setlist so you can test transposition, diagrams, and setlists immediately — then remove all samples in 1 click via **`Clear Samples`**.
- **Optional Emergency Offline Stage Password:** Stored only as a salted SHA-256 verifier (never plaintext) so an unauthenticated backup tablet can still unlock cached local charts offline at a gig with zero Wi-Fi.
- **Built-In Printable Bandmate Onboarding Sheet (`/guide.html`):** Tap **`?`** in the top bar (or share `https://your-domain/guide.html` directly in your band group chat) to give bandmates a 1-page visual quick-start guide pre-filled with your live URL and band name.

---

### 2. Shared Band Catalog & Personal Collections

Every bandmate gets their own uncluttered **`★ My Collection`** alongside the shared **`♫ Full Band Catalog`** and one-click filters for each bandmate's repertoire.

![Open Songbook — Shared Band Catalog & Personal Collections](./docs/screenshots/02-library-catalog.png)

- **Instant O(1) Search & A–Z Jump Bar:** Filter hundreds of songs at 60 fps by title, artist, tag, musical key (`"key G"`), or capo (`"capo 2"`), plus an optional **`+ Lyrics`** toggle when you only remember a line from a chorus.
- **Ownership & Repertoire Pills:** Colored member badges on every song card show at a glance who in the band plays that tune. Admins can bulk-assign a new song across multiple bandmates' lists in one tap via **`+ Band Lists`**.

---

### 3. Stage Song Viewer, Fretboard Diagrams & Concert Key Math

Built specifically for live music stands in dark clubs and bright outdoor tents:

![Stage Song Viewer with SVG Fretboard Diagrams, ASCII Tab & Personal Notes](./docs/screenshots/03-stage-song-viewer.png)

- **Per-Member Stage Controls:** Adjust **Key (`− / +`)**, **Enharmonic Spelling (`♯/♭`)**, **Capo (`− / +`)**, **Hands-Free Auto-Scroll (`0.5x – 10x`)**, **Font Size (`A− / A+`)**, and **2-Column Layout (`2-Col`)** — remembered automatically per song for your account only.
- **Automatic Concert Key Badge:** When playing `Key: G` shapes with `Capo 2`, the header badge displays **`Key: G • Capo 2 (Concert A)`** so non-capo instruments (bass, piano, fiddle, harmonica, horns) immediately know the sounding key.
- **Interactive SVG Guitar Fretboard Diagrams:** Toggle the collapsible chord-diagram strip at the top of any chart, or tap any inline chord symbol inside the lyrics to open a floating **Alternate Voicing Popover (`◀ 1 / 3 ▶`)** showing open and barre positions up the neck.
- **Private Per-Member Stage Notes:** Jot down personal pickup cues, vocal harmony intervals, or patch numbers without cluttering anyone else's screen.
- **Word-Locked Mobile Chord Wrapping:** On narrow portrait phones, long lines wrap cleanly at word boundaries while keeping every chord locked directly above its exact syllable.
- **Full-Screen Gig Mode (`⛶ Full Screen`) & Screen Wake Lock (`☀ Awake`):** Hides browser chrome and toolbars so chords and lyrics fill 95%+ of the display while preventing tablet screens from dimming mid-song.

---

### 4. OLED Stage Dark Mode, Paper Light Mode & 2-Column Tablet Fit

Switch instantly between **OLED Stage Dark** (low glare under stage lights) and high-contrast **Paper Light** (sunlight-readable for outdoor daytime sets), and toggle **`2-Col`** per song on landscape or portrait tablets (`≥ 640px`) to fit an entire song on screen with zero scrolling:

![Paper Light Theme & 2-Column Tablet Stage View](./docs/screenshots/04-paper-light-2col-tablet.png)

---

### 5. Four Ways to Import Songs (UG, Chordie, Zero-Bloat PDF/OCR & Bulk Migration)

Click **`Import Songs`** in the top bar to bring in individual songs or an entire existing repertoire in minutes:

![Unified Song Importer — Ultimate Guitar, Chordie.com & PDFs](./docs/screenshots/06-unified-song-importer.png)

1. **Unified 1-Tap Catalog Search (`Tab 1`):**
   - Searches **Ultimate Guitar** and **Chordie.com** simultaneously by song title or artist name (including full artist catalog expansion), groups multiple versions cleanly (`1 Best / Song` toggle), strips tab chatter and ASCII filler automatically, and shows which songs are already in your collection.
2. **In-Memory Batch PDF Chord Sheet Converter (`Tab 2` — Zero PDF Bloat Stored!):**
   - Drag and drop `1` or `100+` PDF song sheets from Word, Google Docs, Pages, Ultimate Guitar *"Download PDF"*, or scanned paper binders.
   - Extracts **Title, Artist, Played Key, Capo**, inline cues (`(Spoken)`, `N.C.`), and exact syllable-aligned chords directly in RAM using bundled `pdf.js` (with automatic **Poppler + Tesseract OCR fallback** for scanned image PDFs), converts them into live transposable charts, and **immediately discards the binary PDFs** so your SQLite database stays tiny and fast.
3. **Paste Song or Playlist Links (`Tab 3`):**
   - Paste one or more URLs from Ultimate Guitar (including shared **UG Personal Tabs** `/user/tab/view?h=...` and playlists) or Chordie.com.
4. **Move Entire Saved *"My Tabs"* Libraries (`Tab 4`):**
   - Upload a saved Ultimate Guitar *"My Tabs"* `.html` page, `.cho`/`.pro` ChordPro files, `.txt` charts, or `.json` backups (includes an optional browser-console exporter snippet for multi-page libraries and private UG Personal Tabs, preserving your saved per-song UG key transpositions!).

---

### 6. Interactive Visual Songwriter Studio

Writing band originals or arranging custom charts doesn't require hand-spacing chords with the spacebar:

![Interactive Visual Songwriter Studio](./docs/screenshots/05-songwriter-studio.png)

- **Diatonic Key Chord Palette:** Select any major or minor key (e.g. `Key of G` or `Key of Am`) to get instant one-tap chips grouped into **Core (`I–IV–V`)**, **Minors**, **Color & Sus (`add9`, `sus4`, `maj7`)**, and **Slash Walkdowns (`G/B`, `D/F#`)** with a live fretboard preview.
- **Paste Lyrics → Auto-Build Chord Lanes:** Paste raw lyrics from Notes, Word, or email and click **`Build Chord Lanes from Lyrics`**.
- **Stamp, Click-Spot & Drag-to-Slide:** Tap above any syllable in **`🖌 Stamp`** mode to drop chords, drag any placed chord pill left or right with your finger or mouse, or fine-nudge by `±1` / `±4` characters.
- **Lossless Dual-Mode Sync:** Switch freely between **`✦ Visual Songwriter`** and **`{ } Raw Text / UG`** at any time — both views stay 100% in sync.

---

### 7. Setlists, 1-Page Stage Floor Printing & Bluetooth Foot Pedals

- **Collaborative Setlist Builder:** Build shared band setlists or personal practice lists with smooth touch/mouse drag-and-drop reordering, gig dates, and 1-click **`⧉ Duplicate`** to rework a previous gig's setlist.
- **Dual-Format Stage Printer (`🖨 Print Setlist`):** Generates either:
  1. A bold, stage-floor-readable **1-Page Stage Floor Sheet** personalized with *your* Keys, Capos, and cue notes, or
  2. A **Full Chords & Lyrics Packet** (for sub musicians, acoustic jams, or binder backup).

![Printable 1-Page Stage Floor Setlist & Packet Generator](./docs/screenshots/07-print-floor-setlist.png)

---

## System Architecture

Open Songbook intentionally avoids heavy frontend frameworks, bundlers, and third-party Node packages so it remains fast, auditable, and maintenance-free for years.

```mermaid
flowchart LR
  subgraph Client["Tablet / Phone / Laptop Browser (PWA)"]
    UI["Vanilla ES App + SVG Chord Engine"]
    SW["Service Worker (Cache-First Versioned Shell)"]
    IDB["IndexedDB Catalog + Offline Outbox Queue"]
    PDFC["Bundled PDF.js Text Span Extractor"]
    UI <--> IDB
    UI <--> SW
    UI --> PDFC
  end

  subgraph Server["Node.js 22.5+ / 24 Server (0 npm packages)"]
    API["Native node:http REST + Gzip Static Server"]
    SQL["Built-in node:sqlite (WAL Mode, <1 MB Journal Cap)"]
    OCR["Scanned PDF OCR Fallback (pdftoppm + tesseract)"]
    CAT["Unified UG + Chordie Parser"]
    API <--> SQL
    API --> OCR
    API --> CAT
  end

  IDB <-->|"Bidirectional Delta Sync (?since=ts)"| API
```

- **Sub-Millisecond Rehearsal Sync (`< 0.05 ms`):** Active devices poll `/api/bootstrap?since=<timestamp>` every 60 seconds when idle (never while auto-scrolling or editing). An indexed SQLite timestamp check short-circuits unchanged polls in `< 0.05 ms` with zero catalog serialization.
- **Offline Outbox Queue:** Edits to songs, setlists, transpositions, or stage notes made while offline apply immediately to `IndexedDB` and flush atomically in a single `POST /api/sync` transaction once Wi-Fi returns.
- **Automatic Database Hygiene:** Startup and 12-hour housekeeping tasks prune expired sessions, strip body text from soft-deleted tombstones, purge `> 90`-day tombstones, and run `PRAGMA wal_checkpoint(TRUNCATE)`.

---

## Quick Start (Docker Compose — Recommended)

### Option A: Instant Deploy via Pre-Built Multi-Arch Image (`amd64` & `arm64`)

Paste this standalone `docker-compose.yml` into **Portainer, Dockge, a Raspberry Pi, NAS, or any Linux host** (no `git clone` required) and run `docker compose up -d`:

```yaml
services:
  open-songbook:
    image: ghcr.io/wyliebutler/open-songbook:latest
    container_name: open-songbook
    restart: unless-stopped
    ports:
      - "3000:3000"
    read_only: true
    tmpfs:
      - /tmp:size=96m,mode=1777
    mem_limit: 384m
    memswap_limit: 384m
    pids_limit: 64
    security_opt:
      - no-new-privileges:true
    environment:
      - NODE_ENV=production
      - HOST=0.0.0.0
      - PORT=3000
      - DATA_DIR=/app/data
    volumes:
      - songbook-data:/app/data

volumes:
  songbook-data:
```

> **Prefer a host folder bind mount (`./data:/app/data`) instead of a Docker named volume?** The container entrypoint automatically fixes `/app/data` ownership for `PUID` / `PGID` (defaults to `1000:1000`) and drops privileges before launching Node.js.

### Option B: Clone & Build Locally from Source

```bash
git clone https://github.com/wyliebutler/open-songbook.git
cd open-songbook
docker compose up -d --build
```

### Complete 60-Second First-Run Setup

1. Open **`http://localhost:3000`** in your browser.
2. Fill in **Welcome — Set Up Your Songbook** (Band/Songbook Name, Admin Name, Username, and Password) and click **`Launch My Songbook →`**.
3. Open **`Account & Band Users`** (top-right button) to add your bandmates — you can either set an initial password for them or leave their password blank so they choose their own password/PIN on first sign-in.

> **Security Hardening Built In:** The [docker-compose.yml](./docker-compose.yml) stack runs as non-root `node` on `node:24-alpine` with a read-only root filesystem, `no-new-privileges`, `tmpfs` `/tmp` for ephemeral OCR jobs, bounded memory/PIDs, and an automatic `/healthz` check.

---

## Running Bare-Metal (Node.js 22.5+ / 24+ — Zero `npm install`)

Because Open Songbook uses only native Node.js built-in modules (`node:http`, `node:sqlite`, `node:crypto`, `node:zlib`), **there is no `node_modules` folder and no `npm install` step**:

```bash
git clone https://github.com/wyliebutler/open-songbook.git
cd open-songbook
node server.js
```

> **Optional Scanned-PDF OCR Packages (Bare-Metal):** Digital text PDFs work out-of-the-box everywhere via bundled `public/vendor/pdfjs/`. If you also want server-side OCR fallback for scanned image-only PDFs outside Docker, install `poppler-utils` and `tesseract-ocr` (`sudo apt install poppler-utils tesseract-ocr` on Ubuntu/Debian or `brew install poppler tesseract` on macOS).

---

## HTTPS & Installing as an Offline Tablet/Phone PWA

Modern mobile browsers (iPadOS Safari and Android Chrome) require **HTTPS** (or `localhost`) to enable:
- **Service Worker offline app-shell caching**
- **Add to Home Screen / Standalone Fullscreen PWA install**
- **Screen Wake Lock API (`☀ Awake`)**

To expose your songbook securely to bandmates' tablets over Wi-Fi or the internet, place it behind any TLS reverse proxy or mesh tunnel:

<details>
<summary><strong>Caddy (Automatic Let's Encrypt HTTPS in 3 lines)</strong></summary>

```caddyfile
songbook.yourdomain.com {
    reverse_proxy 127.0.0.1:3000
}
```
</details>

<details>
<summary><strong>Nginx</strong></summary>

```nginx
server {
    listen 443 ssl http2;
    server_name songbook.yourdomain.com;

    client_max_body_size 32M; # Allows multi-PDF batch imports

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
</details>

<details>
<summary><strong>Cloudflare Tunnel / Tailscale Serve (No Port Forwarding Required)</strong></summary>

- **Tailscale (Private Band Mesh):** `tailscale serve --bg 3000` gives every bandmate magic `https://<machine>.<tailnet>.ts.net` access with valid TLS certificates.
- **Cloudflare Tunnel:** Point a `cloudflared` public hostname to `http://localhost:3000`. (Note: Open Songbook automatically serves `robots.txt` `Disallow: /`, `X-Robots-Tag: noindex, nofollow`, and requires authentication on all catalog/song/setlist APIs so crawlers and strangers cannot read your songbook.)
</details>

---

## Configuration & Environment Variables

Copy [`.env.example`](./.env.example) if desired, or pass environment variables via Docker Compose. Branding and emergency offline unlock can also be updated live inside the UI under **Account → Songbook Branding & Stage Unlock**.

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Network interface to bind |
| `PORT` | `3000` | HTTP listen port |
| `DATA_DIR` | `./data` (`/app/data` in Docker) | Directory containing `songbook.sqlite` |
| `PUID` / `PGID` | `1000` / `1000` | User/group ID the container drops privileges to after initializing `/app/data` ownership (e.g. `99` / `100` on NAS hosts) |
| `BAND_NAME` | `Open Songbook` | Initial songbook/band name (overridden once changed in Setup Wizard or Admin Settings) |
| `EMERGENCY_STAGE_PASSWORD` | *(unset)* | Optional backup offline unlock password; converted on startup into a salted SHA-256 verifier in `app_meta` |

---

## User Roles & Permissions Matrix (Including Ghost Accounts)

Open Songbook includes three access tiers controllable per user in **Account & Band Users**:

| Capability | **Admin** | **Band Member** | **Ghost User** *(Hidden)* |
| --- | :---: | :---: | :---: |
| Personal collection, keys, capos, 2-col & private stage notes | ✅ | ✅ | ✅ |
| Add/import songs & edit shared band chord charts | ✅ | ✅ | Own songs only *(forks Band songs via **Save as Copy**)* |
| Delete a song from the catalog | Any song | Songs they created | Own private songs only |
| Create, reorder & edit Shared Band Setlists | ✅ | ✅ | Read-only on Shared Setlists *(can create Personal Setlists)* |
| Assign/remove songs across other bandmates' collections | ✅ | Own collection | Own collection |
| Create, edit, reset passwords, or remove users | ✅ | Own profile/password | Own profile/password |
| Rename Songbook & rotate Emergency Offline Password | ✅ | — | — |
| Visible in Band Members sidebar & public Sign-In card picker | ✅ | ✅ | **Hidden from Band** *(signs in by typing username; visible only to self & Admins)* |

> **What are Ghost Users for?** Ideal for a friend, family member, student, or occasional sub/jam guest whom you want to let browse your band's song catalog and maintain their own personal songs/transpositions without cluttering the active band roster or modifying shared gig setlists.

---

## Bluetooth Foot-Pedal & Keyboard Controls

Open Songbook works out-of-the-box with **AirTurn, PageFlip, Donner, Lekato, iRig BlueTurn**, and standard USB/Bluetooth keyboards — **no pedal mode switching required**:

| Pedal / Key Input | Action Inside Stage Song Viewer |
| --- | --- |
| **`PageDown`**, **`↓`**, or **`→`** *(Right Pedal)* | Smooth-scrolls down `78%` of the viewport; once at the bottom of a chart (or on a 1-page chart), advances to **Next Song** in the active setlist |
| **`PageUp`**, **`↑`**, or **`←`** *(Left Pedal)* | Smooth-scrolls up `78%` of the viewport; when at the top of a chart, steps back to **Previous Song** in the active setlist |
| **`Space`** or **`Enter`** | Starts / pauses hands-free continuous **Auto-Scroll** |
| **`Shift + →`** / **`Shift + ←`** | Jumps directly to **Next / Previous Song** in the active setlist from anywhere in the chart |
| **Touch Swipe Left / Right** | Steps to **Next / Previous Song** when running a setlist on a tablet or phone |
| **`Escape`** *(or Android Hardware Back)* | Closes open popover/modal → exits Full-Screen Gig Mode → returns to Song Library |

---

## Supported Song Markup Formats

The chord parser & transposer automatically recognizes and normalizes all major guitar chart formats:

1. **Plain Chords-Over-Lyrics** *(standard monospace alignment)*:
   ```text
   [Verse 1]
   G                         C          G
   Down by the water at break of the day
   ```
2. **Inline ChordPro** *(brackets inline with syllables)*:
   ```text
   {title: Wayfaring Stranger}
   I am a [Am]poor wayfaring [Dm]stranger [Am]
   ```
3. **Ultimate Guitar Markup** (`[ch]...[/ch]` and `[tab]...[/tab]`):
   ```text
   [Intro]
   [ch]G[/ch]   [ch]Cadd9[/ch]   [ch]D/F#[/ch]   [ch]G[/ch]
   [tab]
   e|-------3-------0---|
   B|-----0---0---1---1-|
   [/tab]
   ```
4. **Inline Performance Cues:** Preserves `(Spoken)`, `(Tacit)`, and `N.C.` (No Chord) inline on chord lines while cleanly transposing surrounding chords around them.

---

## Backups, Restore & Upgrades

- **1-Click In-App JSON Backup & Restore:**
  - Click **`↓ Backup`** at the bottom of the left sidebar anytime to download a complete portable `.json` archive of songs, members, and setlists.
  - Drop any backup `.json` file into **`Import Songs → 4. Move All "My Tabs"`** to restore or migrate songs to another instance.
- **Hot Atomic SQLite Backup (Zero Downtime):**
  ```bash
  docker exec open-songbook node -e "
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync('/app/data/songbook.sqlite');
    db.exec(\"VACUUM INTO '/app/data/backup.sqlite'\");
    db.close();
  "
  ```
- **Upgrading:**
  ```bash
  git pull
  docker compose up -d --build
  ```
  Connected tablets and phones automatically detect the new server version on their next sync and display a 1-tap **`✦ A new Songbook update is ready — Tap here to refresh now`** banner.

---

## Testing & Development

Run the complete 28-test unit + live E2E verification suite in one command (requires Node.js `>= 22.5.0`):

```bash
npm test
```

`npm test` (`node tests/live-test.js`) automatically:
1. Verifies chord transposition (`♯` / `♭` spellings, slash bass notes, Concert Key math), SVG fretboard generation, ChordPro/UG/Chordie HTML parsers, Songwriter Studio visual-to-raw round-trips, and multi-page PDF span extraction.
2. Spawns an isolated ephemeral server against a temporary `os.tmpdir()` SQLite database.
3. Exercises the First-Run Setup Wizard (`POST /api/setup`) and verifies permanent lock-out (`403`) on subsequent setup calls.
4. Verifies static PWA asset MIME types, auth rate-limiting & `401` guards, `robots.txt` `noindex` headers, in-memory PDF import, user CRUD, collaborative song/setlist permissions, **Ghost User** isolation, and delta sync tombstones, then cleans up all temporary files.

### Project Structure

```text
open-songbook/
├── server.js                     # Zero-dependency Node HTTP + node:sqlite API, sync, OCR & static server
├── seed-data.js                  # Brand config & optional starter sample songs/setlist
├── Dockerfile                    # Hardened node:24-alpine image with Poppler & Tesseract OCR
├── docker-compose.yml            # Standalone self-hosting Compose stack
├── public/
│   ├── index.html                # Single-page PWA shell & modals
│   ├── guide.html                # Dynamic printable 1-page Band Member Quick Guide
│   ├── sw.js                     # Cache-First versioned assets + Network-First HTML/API Service Worker
│   ├── css/styles.css            # Stage OLED Dark & Paper Light responsive stylesheet (zero external fonts)
│   ├── icons/                    # Vector SVG + 192/512 maskable PWA icons
│   ├── js/
│   │   ├── brand-config.js       # Instance namespace defaults
│   │   ├── chord-engine.js       # Parser, transposer, Concert Key solver, SVG fretboard & UG/Chordie importer
│   │   ├── pdf-song-parser.js    # In-memory proportional & monospace PDF chord-over-lyric aligner
│   │   ├── songwriter-editor.js  # Visual Songwriter Studio (key palette, stamp & drag-to-slide chord pills)
│   │   ├── offline-db.js         # IndexedDB catalog, outbox queue & bidirectional delta sync
│   │   └── app.js                # UI controller, stage mode, print setlist generator & pedal handler
│   └── vendor/pdfjs/             # Bundled Mozilla PDF.js (Apache-2.0) for 100% offline/local PDF parsing
└── tests/
    └── live-test.js              # Self-bootstrapping unit + live E2E test suite
```

---

## License & Third-Party Notices

- **Open Songbook** is open-source software licensed under the [MIT License](./LICENSE).
- Bundles [Mozilla PDF.js](https://mozilla.github.io/pdf.js/) (`public/vendor/pdfjs/`) under the **Apache License 2.0** for local in-memory PDF text extraction.
- Built-in web catalog search and import features are provided for musicians managing personal rehearsal and performance charts in accordance with applicable copyright laws and third-party terms of service.

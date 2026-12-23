# Open Songbook

**Open Songbook** is a lightweight, self-hosted, offline-first band guitar chord, tab, and stage setlist Progressive Web App (PWA) built with **zero `npm` runtime dependencies** on Node.js (`node:sqlite`).

Install it on any home server, VPS, NAS, or Raspberry Pi, walk through the **60-second First-Run Setup Wizard** in your browser, and share the link with your bandmates. Once synced on Wi-Fi, every song, fretboard diagram, personal key/capo setting, and setlist works **100% offline in Airplane Mode** on iPads, Android tablets, phones, and laptops.

---

## Key Features

- **60-Second First-Run Setup & Custom Band Branding:** Name your band or songbook and create your Admin account right in the browser on first launch. Your band's name automatically brands the app header, home-screen PWA icon label, printable Stage Floor Setlists, and `/guide.html` member onboarding page.
- **True Offline-First Stage PWA:** IndexedDB catalog + bidirectional delta sync + Service Worker shell caching. Keeps devices signed in for 365 days (plus an optional Admin Emergency Offline Stage Password for unauthenticated devices at venues without Wi-Fi).
- **Per-Member Keys, Capos, Notes & Layouts:** Every bandmate can adjust **Key (`− / +`)**, **Capo (`− / +`)**, **♯/♭ spelling**, **font size**, **2-Column Stage View**, **auto-scroll speed**, and **private stage notes** per song without altering anyone else's chart.
- **Inline SVG Guitar Chord Diagrams:** Tap any chord in a chart to inspect multiple fretboard voicings, or toggle the collapsible chord-diagram strip at the top of any song.
- **4 Ways to Import Songs:**
  1. **Unified 1-Tap Search:** Search **Ultimate Guitar** and **Chordie.com** simultaneously from inside the app.
  2. **Batch PDF Chord Sheet Importer:** Drag and drop digital or scanned PDF chord sheets — extracts Title, Artist, Played Key, Capo, and word-aligned chords into live transposable charts in RAM (with Poppler + Tesseract OCR fallback in Docker) and immediately discards the PDFs so the database stays tiny.
  3. **Paste URL:** Import individual song links, shared Ultimate Guitar Personal Tabs (`/user/tab/view?h=...`), or playlists.
  4. **Bulk Library Import:** Import saved Ultimate Guitar *"My Tabs"* HTML exports, ChordPro (`.cho`/`.pro`), plain-text charts, or JSON backups (carrying over saved per-song transpositions automatically).
- **Interactive Visual Songwriter Studio:** Paste raw lyrics to auto-build spacious chord lanes, pick a musical key for a diatonic chord palette, stamp chords above syllables, and drag chord pills left or right while keeping raw text/ChordPro in sync.
- **Setlists, Stage Printing & Bluetooth Foot Pedals:**
  - Drag-and-drop setlist builder with 1-tap **Full Screen Gig Mode** and Screen Wake Lock.
  - Built-in **Print Setlist** preview generates either a big-font **1-Page Stage Floor Sheet** (with your personal keys & capos) or a **Full Chords & Lyrics Packet**.
  - Out-of-the-box support for Bluetooth page-turner pedals (AirTurn, PageFlip, Donner, Lekato, iRig BlueTurn) across `PageUp/PageDown`, arrow keys, and `Space/Enter` auto-scroll toggle.
- **Role-Based Access & Optional "Ghost" Accounts:** Admins manage users and band collections; regular bandmates collaborate on songs and shared setlists; optional Ghost accounts can view the band catalog and keep private personal songs/setlists while remaining invisible to regular bandmates.

---

## Quick Start (Docker Compose — Recommended)

```bash
git clone https://github.com/wyliebutler/open-songbook.git
cd open-songbook
docker compose up -d --build
```

1. Open **`http://localhost:3000`** in your browser.
2. Complete the **Welcome — Set Up Your Songbook** screen (set your Band/Songbook Name and Admin credentials).
3. Share **`/guide.html`** with your bandmates for a printable 1-page sign-in & tablet installation guide.

All data is stored in `./data/songbook.sqlite` (SQLite WAL mode).

---

## Running Without Docker (Node.js 22.5+ / 24+)

Open Songbook uses **zero `npm` packages** — only built-in Node.js modules (`node:http`, `node:sqlite`, `node:crypto`, `node:zlib`).

```bash
node server.js
```

> **Optional OCR for Scanned Image PDFs:** Digital text PDFs parse natively in memory via bundled `pdf.js`. If you also want OCR fallback for scanned image-only PDFs on bare metal, install `poppler-utils` (`pdftoppm`) and `tesseract-ocr` via your OS package manager (both are pre-installed in the Docker image).

---

## Environment Variables

All settings are optional (branding and offline emergency unlock can also be configured inside the app under **Account → Songbook Branding & Stage Unlock**):

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Bind address |
| `PORT` | `3000` | HTTP listen port |
| `DATA_DIR` | `./data` (`/app/data` in Docker) | Directory storing `songbook.sqlite` |
| `BAND_NAME` | `Open Songbook` | Initial band/songbook name before Admin customization |
| `EMERGENCY_STAGE_PASSWORD` | *(unset)* | Optional backup password hashed into a SHA-256 verifier for offline stage unlock |

---

## HTTPS & Installing as an Offline Tablet/Phone PWA

Browsers require **HTTPS** (or `localhost`) to enable Service Worker offline caching, home-screen PWA installation, and the Screen Wake Lock API on iPads and Android tablets. For remote or rehearsal-room access across devices, put Open Songbook behind any TLS reverse proxy such as **Caddy**, **Nginx**, **Traefik**, **Cloudflare Tunnel**, or **Tailscale Serve**:

```caddyfile
songbook.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

---

## Backups & Restore

- **In-App JSON Backup:** Click **`↓ Backup`** in the left sidebar anytime to download a complete offline `.json` export of songs, members, and setlists (re-importable via **Import Songs → Tab 4**).
- **SQLite File Backup:** Back up `./data/songbook.sqlite` (for example with `sqlite3 data/songbook.sqlite ".backup backup.sqlite"` or while the container is stopped).

---

## Running the Test Suite

```bash
npm test
```

`npm test` automatically boots an isolated ephemeral server against a temporary SQLite directory, verifies the First-Run Setup Wizard, chord transposition/voicing engine, PDF & HTML parsers, user roles, ghost-user isolation, and delta sync, and cleans up after itself.

---

## License & Third-Party Notices

- **Open Songbook** is released under the [MIT License](./LICENSE).
- Bundles [Mozilla PDF.js](https://mozilla.github.io/pdf.js/) (`public/vendor/pdfjs/`) under the **Apache License 2.0** for client/server in-memory PDF text extraction.
- Built-in web catalog search & import tools are intended for musicians managing their own personal rehearsal and performance charts in compliance with applicable copyright laws and third-party terms of service.

// Songbook — Interactive Visual Songwriter Studio
// Supports:
//  - Smart Key-of-Song Chord Palette + Mini SVG Fretboard Preview + Custom Chords
//  - Stamp Mode (pick chord -> tap anywhere above lyrics to stamp chords rapidly)
//  - Click-Spot Mode (tap spot above word -> pick from palette or type chord name)
//  - Effortless Chord Moving: 60fps Touch/Mouse Horizontal Drag with vertical letter-guide,
//    plus ◀ / ▶ fine nudging, keyboard arrows, 1-tap palette swap, and bulk lyric paste!

(function (global) {
  'use strict';

  const CE = global.ChordEngine;
  const escapeHtml = CE.escapeHtml;

  const st = {
    mode: 'visual', // 'visual' | 'raw'
    key: 'G',
    lines: [],
    placeMode: 'stamp', // 'stamp' | 'spot'
    armedChord: 'G',
    customChords: [],
    selectedChord: null, // { lineId, index }
    spotCursor: null,    // { lineId, col }
    focusedLineId: null,
    showPasteBox: false,
    charWidthPx: 9.6
  };

  const $ = (id) => document.getElementById(id);

  function newId() {
    return 'vl_' + Math.random().toString(36).slice(2, 10);
  }

  function measureCharWidth() {
    const ruler = $('sw-char-ruler');
    if (ruler) {
      const w = ruler.getBoundingClientRect().width;
      if (w > 10) st.charWidthPx = w / 20;
    }
    return st.charWidthPx;
  }

  function loadIntoStudio(rawContent, songKey) {
    st.key = (songKey && String(songKey).trim()) || 'G';
    st.lines = CE.contentToVisualLines(rawContent || '');
    st.selectedChord = null;
    st.spotCursor = null;
    st.focusedLineId = null;

    // Collect any non-palette chords already in the song into customChords
    const paletteSet = getFlatPaletteSet(st.key);
    const extras = new Set();
    for (const ln of st.lines) {
      for (const c of (ln.chords || [])) {
        if (c.chord && !paletteSet.has(c.chord)) extras.add(c.chord);
      }
    }
    st.customChords = Array.from(extras);

    const pal = CE.getKeyChordPalette(st.key);
    const defaultRoot = pal.groups[0]?.chords[0] || 'G';
    st.armedChord = defaultRoot;
    st.placeMode = 'stamp';
    st.showPasteBox = !String(rawContent || '').trim();

    syncKeyDropdown();
    renderAll();
  }

  function getFlatPaletteSet(key) {
    const pal = CE.getKeyChordPalette(key);
    const s = new Set();
    for (const g of pal.groups) {
      for (const c of g.chords) s.add(c);
    }
    return s;
  }

  function syncToRawTextarea() {
    const textarea = $('edit-song-content');
    if (textarea && st.mode === 'visual') {
      textarea.value = CE.visualLinesToContent(st.lines);
    }
  }

  function setEditorTab(tab) {
    if (tab === st.mode) return;
    const textarea = $('edit-song-content');
    if (tab === 'raw') {
      // Compile visual -> raw
      textarea.value = CE.visualLinesToContent(st.lines);
      st.mode = 'raw';
    } else {
      // Parse raw -> visual
      const keyVal = ($('edit-song-key')?.value || st.key || 'G').trim();
      st.key = keyVal || 'G';
      st.lines = CE.contentToVisualLines(textarea.value);
      st.selectedChord = null;
      st.spotCursor = null;
      st.mode = 'visual';
      syncKeyDropdown();
      renderAll();
    }
    updateTabVisibility();
  }

  function updateTabVisibility() {
    const isVis = st.mode === 'visual';
    $('tab-btn-visual')?.classList.toggle('active', isVis);
    $('tab-btn-raw')?.classList.toggle('active', !isVis);
    $('songwriter-visual-pane')?.classList.toggle('hidden', !isVis);
    $('songwriter-raw-pane')?.classList.toggle('hidden', isVis);
  }

  function syncKeyDropdown() {
    const sel = $('sw-key-select');
    if (!sel) return;
    const keys = [...CE.COMMON_SONG_KEYS];
    if (st.key && !keys.includes(st.key)) keys.unshift(st.key);
    sel.innerHTML = keys.map(k => `<option value="${escapeHtml(k)}" ${k === st.key ? 'selected' : ''}>Key of ${escapeHtml(k)}</option>`).join('');
  }

  function renderAll() {
    renderPalette();
    renderSelectedChordToolbar();
    renderPasteDrawer();
    renderCanvas();
    syncToRawTextarea();
  }

  function getPreviewChordName() {
    if (st.selectedChord) {
      const ln = st.lines.find(l => l.id === st.selectedChord.lineId);
      const c = ln?.chords?.[st.selectedChord.index];
      if (c?.chord) return c.chord;
    }
    return st.armedChord || CE.getKeyChordPalette(st.key).groups[0]?.chords[0] || 'G';
  }

  function renderPalette() {
    const pal = CE.getKeyChordPalette(st.key);
    const groupsEl = $('sw-palette-groups');
    if (!groupsEl) return;

    // Mode toggle buttons
    $('sw-mode-stamp')?.classList.toggle('active', st.placeMode === 'stamp');
    $('sw-mode-spot')?.classList.toggle('active', st.placeMode === 'spot');

    const statusBadge = $('sw-mode-hint');
    if (statusBadge) {
      if (st.selectedChord) {
        const ln = st.lines.find(l => l.id === st.selectedChord.lineId);
        const ch = ln?.chords?.[st.selectedChord.index]?.chord || '';
        statusBadge.innerHTML = `Selected <strong>${escapeHtml(ch)}</strong> — drag to slide, use ◀/▶, or tap any palette chord to swap`;
      } else if (st.placeMode === 'stamp' && st.armedChord) {
        statusBadge.innerHTML = `🖌 <strong>Stamp: ${escapeHtml(st.armedChord)}</strong> — tap above any word/syllable to drop <strong>${escapeHtml(st.armedChord)}</strong> (drag any placed chord to move)`;
      } else {
        statusBadge.innerHTML = `▼ <strong>Click-Spot Mode</strong> — tap above any word first, then pick a chord or type it`;
      }
    }

    const allGroups = [...pal.groups];
    if (st.customChords.length > 0) {
      allGroups.push({ label: 'Song / Custom', chords: st.customChords });
    }

    groupsEl.innerHTML = allGroups.map((g, gi) => `
      <div class="sw-pal-group">
        <span class="sw-pal-label">${escapeHtml(g.label)}</span>
        <div class="sw-pal-chips">
          ${g.chords.map(ch => {
            const isArmed = st.placeMode === 'stamp' && st.armedChord === ch && !st.selectedChord;
            const isPrimary = gi === 0;
            return `<button type="button" class="sw-chord-chip ${isPrimary ? 'primary-degree' : ''} ${isArmed ? 'armed' : ''}" data-pal-chord="${escapeHtml(ch)}">${escapeHtml(ch)}</button>`;
          }).join('')}
        </div>
      </div>
    `).join('');

    // Mini SVG diagram preview
    const prevEl = $('sw-mini-diagram');
    if (prevEl) {
      const ch = getPreviewChordName();
      prevEl.innerHTML = CE.renderChordSvg(ch, 0, { width: 84, height: 106 });
    }
  }

  function renderSelectedChordToolbar() {
    const bar = $('sw-selected-bar');
    if (!bar) return;
    if (!st.selectedChord) {
      bar.classList.add('hidden');
      return;
    }
    const ln = st.lines.find(l => l.id === st.selectedChord.lineId);
    const item = ln?.chords?.[st.selectedChord.index];
    if (!item) {
      st.selectedChord = null;
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    const inp = $('sw-selected-chord-input');
    if (inp && document.activeElement !== inp) {
      inp.value = item.chord;
    }
    $('sw-selected-col-label').textContent = `Col ${item.col + 1}`;
  }

  function renderPasteDrawer() {
    const drawer = $('sw-paste-drawer');
    if (!drawer) return;
    drawer.classList.toggle('hidden', !st.showPasteBox);
    $('btn-sw-toggle-paste')?.classList.toggle('active', st.showPasteBox);
  }

  function renderCanvas() {
    const canvas = $('sw-canvas');
    if (!canvas) return;

    canvas.innerHTML = st.lines.map((ln, idx) => {
      const toolsHtml = `
        <div class="sw-row-tools">
          <button type="button" class="sw-tool-btn" data-line-up="${escapeHtml(ln.id)}" title="Move line up" ${idx === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="sw-tool-btn" data-line-down="${escapeHtml(ln.id)}" title="Move line down" ${idx === st.lines.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" class="sw-tool-btn" data-line-add-below="${escapeHtml(ln.id)}" title="Add lyric line below">+</button>
          <button type="button" class="sw-tool-btn danger" data-line-del="${escapeHtml(ln.id)}" title="Delete line">×</button>
        </div>
      `;

      if (ln.kind === 'section') {
        return `
          <div class="sw-line-card sw-section-card" data-line-id="${escapeHtml(ln.id)}">
            <div class="sw-section-inner">
              <span class="sw-section-tag">SECTION</span>
              <input type="text" class="sw-section-input" data-section-input="${escapeHtml(ln.id)}" value="${escapeHtml(ln.label)}" placeholder="Verse 1, Chorus, Bridge..." />
            </div>
            ${toolsHtml}
          </div>
        `;
      }

      if (ln.kind === 'spacer') {
        return `
          <div class="sw-line-card sw-spacer-card" data-line-id="${escapeHtml(ln.id)}">
            <span class="sw-spacer-label">— Stanza Break —</span>
            ${toolsHtml}
          </div>
        `;
      }

      if (ln.kind === 'tab') {
        return `
          <div class="sw-line-card sw-tab-card" data-line-id="${escapeHtml(ln.id)}">
            <div class="sw-tab-wrap">
              <div class="sw-tab-header">
                <span>6-STRING GUITAR RIFF / TAB</span>
                <button type="button" class="text-link" data-extend-tab="${escapeHtml(ln.id)}">+ Extend Measure</button>
              </div>
              <textarea rows="6" class="sw-tab-textarea" data-tab-input="${escapeHtml(ln.id)}">${escapeHtml(ln.text)}</textarea>
            </div>
            ${toolsHtml}
          </div>
        `;
      }

      // 'lyric' or 'chords' (chord-only instrumental bar row)
      const isChordOnly = ln.kind === 'chords';
      const lyricText = isChordOnly
        ? '|   1   .   .   .   |   2   .   .   .   |   3   .   .   .   |   4   .   .   .   |'
        : (ln.text || '');
      const maxChordCol = (ln.chords || []).reduce((mx, c) => Math.max(mx, (c.col || 0) + String(c.chord || '').length), 0);
      const trackCols = Math.max(56, lyricText.length + 18, maxChordCol + 12);

      const pillsHtml = (ln.chords || []).map((c, ci) => {
        const isSel = st.selectedChord && st.selectedChord.lineId === ln.id && st.selectedChord.index === ci;
        return `
          <div class="sw-chord-pill ${isSel ? 'selected' : ''}"
               style="left:${c.col}ch"
               data-pill-line="${escapeHtml(ln.id)}"
               data-pill-idx="${ci}"
               title="Drag left/right to move, or tap to nudge/swap/delete">
            <span class="sw-pill-text">${escapeHtml(c.chord)}</span>
          </div>
        `;
      }).join('');

      let spotHtml = '';
      if (st.spotCursor && st.spotCursor.lineId === ln.id) {
        spotHtml = `
          <div class="sw-spot-cursor" style="left:${st.spotCursor.col}ch">
            <span class="sw-spot-arrow">▼</span>
            <input type="text" id="sw-spot-inline-input" class="sw-spot-input" placeholder="Chord..." autocomplete="off" />
          </div>
        `;
      }

      return `
        <div class="sw-line-card ${isChordOnly ? 'sw-bar-card' : 'sw-lyric-card'}" data-line-id="${escapeHtml(ln.id)}">
          <div class="sw-track-scroll">
            <div class="sw-track-inner" style="min-width:${trackCols}ch">
              <div class="sw-chord-lane" data-lane-id="${escapeHtml(ln.id)}" title="Tap to place chord, or drag any chord left/right">
                ${pillsHtml}
                ${spotHtml}
              </div>
              ${isChordOnly
                ? `<div class="sw-beat-guide">${escapeHtml(lyricText)} <span class="sw-bar-tag">(Instrumental / Intro Bar)</span></div>`
                : `<input type="text" class="sw-lyric-input" data-lyric-input="${escapeHtml(ln.id)}" value="${escapeHtml(ln.text)}" placeholder="Type lyrics here (press Enter for next line)..." />`
              }
            </div>
          </div>
          ${toolsHtml}
        </div>
      `;
    }).join('');

    const spotInp = $('sw-spot-inline-input');
    if (spotInp) {
      spotInp.focus();
    }
  }

  // ============================================================================
  // CHORD PLACEMENT, MOVING, NUDGING & DRAGGING
  // ============================================================================

  function placeChordOnLine(lineId, col, chordStr) {
    const clean = String(chordStr || '').trim();
    if (!clean) return;
    const ln = st.lines.find(l => l.id === lineId);
    if (!ln) return;
    if (!Array.isArray(ln.chords)) ln.chords = [];

    const safeCol = Math.max(0, Math.round(col));
    // If a chord already sits at the exact same column, replace it
    const existingIdx = ln.chords.findIndex(c => c.col === safeCol);
    let selIndex;
    if (existingIdx >= 0) {
      ln.chords[existingIdx].chord = clean;
      selIndex = existingIdx;
    } else {
      ln.chords.push({ col: safeCol, chord: clean });
      ln.chords.sort((a, b) => a.col - b.col);
      selIndex = ln.chords.findIndex(c => c.col === safeCol && c.chord === clean);
    }

    // Remember custom chords in palette automatically
    const palSet = getFlatPaletteSet(st.key);
    if (!palSet.has(clean) && !st.customChords.includes(clean)) {
      st.customChords.push(clean);
    }

    st.spotCursor = null;
    st.selectedChord = { lineId, index: selIndex };
    renderAll();
  }

  function nudgeSelectedChord(deltaCols) {
    if (!st.selectedChord) return;
    const ln = st.lines.find(l => l.id === st.selectedChord.lineId);
    const item = ln?.chords?.[st.selectedChord.index];
    if (!item) return;

    item.col = Math.max(0, item.col + deltaCols);
    const ref = item;
    ln.chords.sort((a, b) => a.col - b.col);
    st.selectedChord.index = ln.chords.indexOf(ref);
    renderAll();
  }

  function updateSelectedChordText(newChord) {
    if (!st.selectedChord) return;
    const clean = String(newChord || '').trim();
    if (!clean) return;
    const ln = st.lines.find(l => l.id === st.selectedChord.lineId);
    const item = ln?.chords?.[st.selectedChord.index];
    if (!item) return;
    item.chord = clean;
    const palSet = getFlatPaletteSet(st.key);
    if (!palSet.has(clean) && !st.customChords.includes(clean)) {
      st.customChords.push(clean);
    }
    renderPalette();
    renderCanvas();
    syncToRawTextarea();
  }

  function deleteSelectedChord() {
    if (!st.selectedChord) return;
    const ln = st.lines.find(l => l.id === st.selectedChord.lineId);
    if (!ln || !ln.chords) return;
    ln.chords.splice(st.selectedChord.index, 1);
    st.selectedChord = null;
    renderAll();
  }

  function insertLineAfter(afterLineId, newLineObj) {
    const idx = afterLineId ? st.lines.findIndex(l => l.id === afterLineId) : -1;
    if (idx >= 0) {
      st.lines.splice(idx + 1, 0, newLineObj);
    } else {
      st.lines.push(newLineObj);
    }
    st.focusedLineId = newLineObj.id;
    renderAll();
    // Focus newly inserted input
    const el = document.querySelector(`[data-lyric-input="${newLineObj.id}"], [data-section-input="${newLineObj.id}"], [data-tab-input="${newLineObj.id}"]`);
    if (el) el.focus();
  }

  function importBulkPastedLyrics(rawLyrics, replaceEmpty = true) {
    const text = String(rawLyrics || '').replace(/\r\n/g, '\n');
    if (!text.trim()) return;

    const newLines = CE.contentToVisualLines(text);
    const isCurrentlyBlank = st.lines.every(l =>
      (l.kind === 'lyric' && !l.text.trim() && (!l.chords || l.chords.length === 0)) ||
      (l.kind === 'section' && st.lines.length <= 2)
    );

    if (replaceEmpty && isCurrentlyBlank) {
      st.lines = newLines;
    } else {
      st.lines.push({ id: newId(), kind: 'spacer' }, ...newLines);
    }
    st.showPasteBox = false;
    st.selectedChord = null;
    st.spotCursor = null;
    renderAll();
  }

  // ============================================================================
  // POINTER DRAG-TO-SLIDE + EVENT BINDINGS
  // ============================================================================

  function initEvents() {
    const modal = $('modal-song-editor');
    if (!modal) return;

    // Visual vs Raw Tab toggle
    $('tab-btn-visual')?.addEventListener('click', () => setEditorTab('visual'));
    $('tab-btn-raw')?.addEventListener('click', () => setEditorTab('raw'));

    // Keep Song Key synced between top metadata input and Songwriter Studio dropdown
    $('sw-key-select')?.addEventListener('change', (e) => {
      st.key = e.target.value;
      if ($('edit-song-key')) $('edit-song-key').value = st.key;
      const pal = CE.getKeyChordPalette(st.key);
      if (!st.selectedChord) st.armedChord = pal.groups[0]?.chords[0] || 'G';
      renderPalette();
    });

    $('edit-song-key')?.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      if (val) {
        st.key = val;
        syncKeyDropdown();
        renderPalette();
      }
    });

    // Stamp Mode vs Click-Spot Mode buttons
    $('sw-mode-stamp')?.addEventListener('click', () => {
      st.placeMode = 'stamp';
      st.selectedChord = null;
      st.spotCursor = null;
      if (!st.armedChord) {
        st.armedChord = CE.getKeyChordPalette(st.key).groups[0]?.chords[0] || 'G';
      }
      renderAll();
    });

    $('sw-mode-spot')?.addEventListener('click', () => {
      st.placeMode = 'spot';
      st.selectedChord = null;
      renderAll();
    });

    // Palette chord click: Swap selected chord OR fill Click-Spot cursor OR arm Stamp!
    $('sw-palette-groups')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pal-chord]');
      if (!btn) return;
      const ch = btn.getAttribute('data-pal-chord');

      if (st.selectedChord) {
        // Swap selected chord in place!
        updateSelectedChordText(ch);
        st.armedChord = ch;
        renderSelectedChordToolbar();
        return;
      }

      if (st.spotCursor) {
        placeChordOnLine(st.spotCursor.lineId, st.spotCursor.col, ch);
        // After filling spot, stay in spot mode ready for next spot
        st.selectedChord = null;
        renderAll();
        return;
      }

      // Stamp mode: arm this chord!
      st.placeMode = 'stamp';
      st.armedChord = ch;
      renderPalette();
    });

    // Custom chord quick-add
    const addCustom = () => {
      const inp = $('sw-custom-chord-input');
      const val = (inp?.value || '').trim();
      if (!val) return;
      if (!st.customChords.includes(val) && !getFlatPaletteSet(st.key).has(val)) {
        st.customChords.push(val);
      }
      inp.value = '';
      if (st.selectedChord) {
        updateSelectedChordText(val);
      } else if (st.spotCursor) {
        placeChordOnLine(st.spotCursor.lineId, st.spotCursor.col, val);
      } else {
        st.placeMode = 'stamp';
        st.armedChord = val;
      }
      renderAll();
    };
    $('btn-sw-add-custom')?.addEventListener('click', addCustom);
    $('sw-custom-chord-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCustom();
      }
    });

    // Selected Chord Nudge / Rename / Delete Toolbar
    $('btn-sw-nudge-left4')?.addEventListener('click', () => nudgeSelectedChord(-4));
    $('btn-sw-nudge-left1')?.addEventListener('click', () => nudgeSelectedChord(-1));
    $('btn-sw-nudge-right1')?.addEventListener('click', () => nudgeSelectedChord(1));
    $('btn-sw-nudge-right4')?.addEventListener('click', () => nudgeSelectedChord(4));
    $('btn-sw-del-chord')?.addEventListener('click', () => deleteSelectedChord());
    $('btn-sw-done-chord')?.addEventListener('click', () => {
      st.selectedChord = null;
      renderAll();
    });
    $('sw-selected-chord-input')?.addEventListener('input', (e) => {
      updateSelectedChordText(e.target.value);
    });

    // Bulk Paste Lyrics Drawer
    $('btn-sw-toggle-paste')?.addEventListener('click', () => {
      st.showPasteBox = !st.showPasteBox;
      renderPasteDrawer();
      if (st.showPasteBox) $('sw-paste-textarea')?.focus();
    });
    $('btn-sw-apply-paste')?.addEventListener('click', () => {
      const val = $('sw-paste-textarea')?.value || '';
      if (!val.trim()) return;
      importBulkPastedLyrics(val, true);
      $('sw-paste-textarea').value = '';
    });

    // Quick Structure Insert Buttons
    document.querySelectorAll('[data-sw-add-section]').forEach(btn => {
      btn.addEventListener('click', () => {
        const label = btn.getAttribute('data-sw-add-section');
        const secId = newId();
        const lyrId = newId();
        const idx = st.focusedLineId ? st.lines.findIndex(l => l.id === st.focusedLineId) : -1;
        const items = label === 'Intro' || label === 'Instrumental'
          ? [
              { id: secId, kind: 'section', label },
              { id: lyrId, kind: 'chords', chords: [{ col: 1, chord: st.armedChord || 'G' }] }
            ]
          : [
              { id: secId, kind: 'section', label },
              { id: lyrId, kind: 'lyric', text: '', chords: [] }
            ];
        if (idx >= 0) st.lines.splice(idx + 1, 0, ...items);
        else st.lines.push(...items);
        st.focusedLineId = lyrId;
        renderAll();
        document.querySelector(`[data-lyric-input="${lyrId}"]`)?.focus();
      });
    });

    $('btn-sw-add-lyric')?.addEventListener('click', () => {
      insertLineAfter(st.focusedLineId, { id: newId(), kind: 'lyric', text: '', chords: [] });
    });

    $('btn-sw-add-bar')?.addEventListener('click', () => {
      insertLineAfter(st.focusedLineId, {
        id: newId(),
        kind: 'chords',
        chords: [{ col: 1, chord: st.armedChord || 'G' }]
      });
    });

    $('btn-sw-add-tab')?.addEventListener('click', () => {
      const blankTab = [
        'e|-----------------|-----------------|',
        'B|-----------------|-----------------|',
        'G|-----------------|-----------------|',
        'D|-----------------|-----------------|',
        'A|-----------------|-----------------|',
        'E|-----------------|-----------------|'
      ].join('\n');
      insertLineAfter(st.focusedLineId, { id: newId(), kind: 'tab', text: blankTab });
    });

    // Canvas Delegated Events: Drag-to-Slide Chord Pills, Tap-to-Stamp / Click-Spot, Lyric typing, Row tools
    const canvas = $('sw-canvas');
    if (!canvas) return;

    // 1. 60fps Pointer Drag-to-Slide on Placed Chord Pills (works on Mouse, Android Touch, and iPad Touch!)
    let dragCtx = null;

    canvas.addEventListener('pointerdown', (e) => {
      const pill = e.target.closest('[data-pill-line]');
      if (!pill) return;
      e.preventDefault();
      e.stopPropagation();

      const lineId = pill.getAttribute('data-pill-line');
      const pillIdx = Number(pill.getAttribute('data-pill-idx'));
      const ln = st.lines.find(l => l.id === lineId);
      const chordObj = ln?.chords?.[pillIdx];
      if (!chordObj) return;

      const cw = measureCharWidth();
      pill.setPointerCapture(e.pointerId);
      pill.classList.add('dragging');

      // Show vertical letter-alignment hairline inside the track
      const trackInner = pill.closest('.sw-track-inner');
      let guide = trackInner?.querySelector('.sw-drag-guide');
      if (trackInner && !guide) {
        guide = document.createElement('div');
        guide.className = 'sw-drag-guide';
        trackInner.appendChild(guide);
      }
      if (guide) guide.style.left = `${chordObj.col}ch`;

      dragCtx = {
        pointerId: e.pointerId,
        pill,
        guide,
        lineId,
        pillIdx,
        chordObj,
        startX: e.clientX,
        startCol: chordObj.col,
        currentCol: chordObj.col,
        charWidth: cw,
        moved: false
      };
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!dragCtx || e.pointerId !== dragCtx.pointerId) return;
      const dx = e.clientX - dragCtx.startX;
      if (Math.abs(dx) >= 4) dragCtx.moved = true;
      if (!dragCtx.moved) return;

      const deltaCols = Math.round(dx / dragCtx.charWidth);
      const nextCol = Math.max(0, dragCtx.startCol + deltaCols);
      if (nextCol !== dragCtx.currentCol) {
        dragCtx.currentCol = nextCol;
        dragCtx.pill.style.left = `${nextCol}ch`;
        if (dragCtx.guide) dragCtx.guide.style.left = `${nextCol}ch`;
      }
    });

    const finishDrag = (e) => {
      if (!dragCtx || e.pointerId !== dragCtx.pointerId) return;
      const ctx = dragCtx;
      dragCtx = null;
      ctx.pill.classList.remove('dragging');
      if (ctx.guide) ctx.guide.remove();

      const ln = st.lines.find(l => l.id === ctx.lineId);
      if (!ln || !ln.chords) return;

      if (ctx.moved) {
        ctx.chordObj.col = ctx.currentCol;
        ln.chords.sort((a, b) => a.col - b.col);
        const newIdx = ln.chords.indexOf(ctx.chordObj);
        st.selectedChord = { lineId: ctx.lineId, index: newIdx };
      } else {
        // Simple tap on pill -> toggle selection of this chord pill
        const alreadySel = st.selectedChord && st.selectedChord.lineId === ctx.lineId && st.selectedChord.index === ctx.pillIdx;
        st.selectedChord = alreadySel ? null : { lineId: ctx.lineId, index: ctx.pillIdx };
      }
      st.spotCursor = null;
      renderAll();
    };

    canvas.addEventListener('pointerup', finishDrag);
    canvas.addEventListener('pointercancel', finishDrag);

    // 2. Click on empty Chord Lane -> Stamp armed chord OR drop Click-Spot cursor
    canvas.addEventListener('click', (e) => {
      if (e.target.closest('[data-pill-line]') || e.target.closest('.sw-spot-cursor')) return;

      const lane = e.target.closest('[data-lane-id]');
      if (lane) {
        const lineId = lane.getAttribute('data-lane-id');
        st.focusedLineId = lineId;
        const rect = lane.getBoundingClientRect();
        const cw = measureCharWidth();
        const col = Math.max(0, Math.floor((e.clientX - rect.left) / cw));

        if (st.placeMode === 'stamp' && st.armedChord) {
          placeChordOnLine(lineId, col, st.armedChord);
          // Keep armedChord ready for continuous stamping; don't lock palette into swap unless user taps the pill directly!
          st.selectedChord = null;
          renderPalette();
          renderSelectedChordToolbar();
          renderCanvas();
        } else {
          st.selectedChord = null;
          st.spotCursor = { lineId, col };
          renderAll();
        }
        return;
      }

      // Row tools buttons
      const upBtn = e.target.closest('[data-line-up]');
      if (upBtn) {
        const id = upBtn.getAttribute('data-line-up');
        const i = st.lines.findIndex(l => l.id === id);
        if (i > 0) {
          [st.lines[i - 1], st.lines[i]] = [st.lines[i], st.lines[i - 1]];
          st.selectedChord = null;
          renderAll();
        }
        return;
      }
      const downBtn = e.target.closest('[data-line-down]');
      if (downBtn) {
        const id = downBtn.getAttribute('data-line-down');
        const i = st.lines.findIndex(l => l.id === id);
        if (i >= 0 && i < st.lines.length - 1) {
          [st.lines[i + 1], st.lines[i]] = [st.lines[i], st.lines[i + 1]];
          st.selectedChord = null;
          renderAll();
        }
        return;
      }
      const addBelow = e.target.closest('[data-line-add-below]');
      if (addBelow) {
        insertLineAfter(addBelow.getAttribute('data-line-add-below'), { id: newId(), kind: 'lyric', text: '', chords: [] });
        return;
      }
      const delBtn = e.target.closest('[data-line-del]');
      if (delBtn) {
        const id = delBtn.getAttribute('data-line-del');
        st.lines = st.lines.filter(l => l.id !== id);
        if (st.lines.length === 0) st.lines.push({ id: newId(), kind: 'lyric', text: '', chords: [] });
        st.selectedChord = null;
        renderAll();
        return;
      }
      const extTab = e.target.closest('[data-extend-tab]');
      if (extTab) {
        const id = extTab.getAttribute('data-extend-tab');
        const ln = st.lines.find(l => l.id === id);
        if (ln) {
          ln.text = ln.text.split('\n').map(r => r + '-----------------|').join('\n');
          renderAll();
        }
      }
    });

    // 3. Inline typing inside Lyric inputs, Section inputs, Tab textareas, and Click-Spot chord input
    canvas.addEventListener('focusin', (e) => {
      const card = e.target.closest('[data-line-id]');
      if (card) st.focusedLineId = card.getAttribute('data-line-id');
    });

    canvas.addEventListener('input', (e) => {
      const lyrId = e.target.getAttribute('data-lyric-input');
      if (lyrId) {
        const ln = st.lines.find(l => l.id === lyrId);
        if (ln) ln.text = e.target.value;
        return;
      }
      const secId = e.target.getAttribute('data-section-input');
      if (secId) {
        const ln = st.lines.find(l => l.id === secId);
        if (ln) ln.label = e.target.value;
        return;
      }
      const tabId = e.target.getAttribute('data-tab-input');
      if (tabId) {
        const ln = st.lines.find(l => l.id === tabId);
        if (ln) ln.text = e.target.value;
      }
    });

    canvas.addEventListener('keydown', (e) => {
      // Inline Click-Spot chord input
      if (e.target.id === 'sw-spot-inline-input') {
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = e.target.value.trim();
          if (val && st.spotCursor) {
            placeChordOnLine(st.spotCursor.lineId, st.spotCursor.col, val);
            st.selectedChord = null;
            renderAll();
          }
        } else if (e.key === 'Escape') {
          e.stopPropagation();
          st.spotCursor = null;
          renderAll();
        }
        return;
      }

      // Pressing Enter inside a Lyric input creates a new Lyric line right below!
      const lyrId = e.target.getAttribute('data-lyric-input');
      if (lyrId && e.key === 'Enter') {
        e.preventDefault();
        insertLineAfter(lyrId, { id: newId(), kind: 'lyric', text: '', chords: [] });
      }
    });

    // Keyboard Escape (deselect chord / close paste drawer without killing modal!) + Arrow nudging & Delete
    document.addEventListener('keydown', (e) => {
      if (modal.classList.contains('hidden') || st.mode !== 'visual') return;
      if (e.key === 'Escape') {
        if (st.spotCursor) {
          e.stopImmediatePropagation();
          e.preventDefault();
          st.spotCursor = null;
          renderAll();
          return;
        }
        if (st.selectedChord) {
          e.stopImmediatePropagation();
          e.preventDefault();
          st.selectedChord = null;
          renderAll();
          return;
        }
        if (st.showPasteBox) {
          e.stopImmediatePropagation();
          e.preventDefault();
          st.showPasteBox = false;
          renderPasteDrawer();
          return;
        }
      }
      if (!st.selectedChord) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        nudgeSelectedChord(e.shiftKey ? -4 : -1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        nudgeSelectedChord(e.shiftKey ? 4 : 1);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelectedChord();
      }
    }, true);
  }

  global.SongwriterStudio = {
    initEvents,
    loadIntoStudio,
    setEditorTab,
    syncToRawTextarea,
    getState: () => st
  };
})(typeof window !== 'undefined' ? window : globalThis);

// Songbook — Offline Chord/Tab Parser, Transposer, SVG Fretboard Engine & UG Importer
// Zero external dependencies; 100% offline-ready.

(function (global) {
  'use strict';

  const NOTES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const NOTES_FLAT  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const NOTE_TO_SEMITONE = {
    'C': 0, 'B#': 0,
    'C#': 1, 'Db': 1,
    'D': 2,
    'D#': 3, 'Eb': 3,
    'E': 4, 'Fb': 4,
    'F': 5, 'E#': 5,
    'F#': 6, 'Gb': 6,
    'G': 7,
    'G#': 8, 'Ab': 8,
    'A': 9,
    'A#': 10, 'Bb': 10,
    'B': 11, 'Cb': 11
  };

  const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);

  const SECTION_NAMES = /^(intro|outro|verse|chorus|pre-?chorus|bridge|solo|instrumental|interlude|hook|refrain|tag|coda|ending|turnaround|lead|break|riff|notes|capo)\b/i;

  // Regex matching a valid musical chord token: Root + optional quality/extensions + optional /Bass
  const CHORD_TOKEN_RE = /^([A-G](?:#|b)?)(m|min|maj|dim|aug|sus|add)?(2|4|5|6|7|9|11|13|6\/9|maj7|maj9|m7|m9|m11|m6|m7b5|dim7|sus2|sus4|7sus4|add9|add11)?((?:(?:#|b)(?:5|9|11|13)|sus2|sus4|add9)*)(?:\/([A-G](?:#|b)?))?$/;

  function isChordToken(token) {
    if (!token || token.length > 14) return false;
    const cleaned = token.replace(/^\(|\)$/g, '');
    if (!cleaned) return false;
    // Avoid matching plain single uppercase English words like "A" or "Am" inside normal sentences separately;
    // line-level classifier checks chord density.
    return CHORD_TOKEN_RE.test(cleaned);
  }

  function parseNoteSemitone(note) {
    if (!note) return -1;
    const norm = note[0].toUpperCase() + (note[1] === '#' || note[1] === 'b' ? note[1] : '');
    return NOTE_TO_SEMITONE[norm] ?? -1;
  }

  function formatSemitone(semi, preferFlats = false) {
    const idx = ((semi % 12) + 12) % 12;
    return preferFlats ? NOTES_FLAT[idx] : NOTES_SHARP[idx];
  }

  function transposeNote(note, semitones, preferFlats = false) {
    const s = parseNoteSemitone(note);
    if (s < 0) return note;
    return formatSemitone(s + semitones, preferFlats);
  }

  function transposeChord(chordStr, semitones = 0, preferFlats = false) {
    if (!chordStr) return chordStr;
    const trimmed = chordStr.trim();
    const m = trimmed.match(/^(\(?)([A-G](?:#|b)?)([^/\s)]*)(?:\/([A-G](?:#|b)?))?(\)?)$/);
    if (!m) return chordStr;
    const [, openParen, root, quality, bass, closeParen] = m;
    if (!semitones && !preferFlats) return chordStr;
    const useFlats = preferFlats || (semitones === 0 && (root.includes('b') || (bass && bass.includes('b'))));
    const newRoot = transposeNote(root, semitones, useFlats);
    const newBass = bass ? '/' + transposeNote(bass, semitones, useFlats) : '';
    return `${openParen}${newRoot}${quality || ''}${newBass}${closeParen}`;
  }

  function shouldPreferFlats(originalKey, transposeSteps, manualPreferFlats) {
    if (manualPreferFlats) return true;
    if (!originalKey) return false;
    const m = originalKey.trim().match(/^([A-G](?:#|b)?)(m)?/i);
    if (!m) return false;
    const isMinor = Boolean(m[2]);
    const semi = parseNoteSemitone(m[1]);
    if (semi < 0) return false;
    const targetSemi = ((semi + transposeSteps) % 12 + 12) % 12;
    const sharpKey = NOTES_SHARP[targetSemi] + (isMinor ? 'm' : '');
    const flatKey = NOTES_FLAT[targetSemi] + (isMinor ? 'm' : '');
    if (FLAT_KEYS.has(flatKey) && !['F#', 'C#', 'F#m', 'C#m', 'G#m'].includes(sharpKey)) {
      return true;
    }
    return FLAT_KEYS.has(sharpKey);
  }

  function computeConcertKey(originalKey, transposeSteps = 0, capo = 0, preferFlats = false) {
    if (!originalKey) return '';
    const m = originalKey.trim().match(/^([A-G](?:#|b)?)(m)?/i);
    if (!m) return originalKey;
    const isMinor = Boolean(m[2]);
    const useFlats = shouldPreferFlats(originalKey, transposeSteps + capo, preferFlats);
    const root = transposeNote(m[1], transposeSteps + capo, useFlats);
    return root + (isMinor ? 'm' : '');
  }

  function normalizeFretGridToken(rawTok) {
    if (!rawTok) return '';
    const tok = String(rawTok).replace(/^[,.;:!?()[\]{}'"]+|[,.;:!?()[\]{}'"]+$/g, '');
    if (!tok) return '';
    if (/^(?:[xX]|\d{1,2})(?:-(?:[xX]|\d{1,2})){5}$/.test(tok)) {
      const parts = tok.split('-');
      for (const p of parts) {
        if (!/^[xX]$/.test(p)) {
          const n = Number(p);
          if (n < 0 || n > 24) return '';
        }
      }
      return parts.map(p => (p === 'X' ? 'x' : p)).join('-');
    }
    if (/^[xX0-9]{6,7}$/.test(tok)) {
      if (!/[xX]/.test(tok) && !/^[0-7]{6,7}$/.test(tok)) return '';
      return tok.replace(/X/g, 'x');
    }
    return '';
  }

  // Extract custom 6-string guitar chord fingering definitions stored in a song's text
  // (e.g. "C* x32013", "F#m xx42xx (last time xx420x)", "Bb = x13331 or xx3331", "[Chords used] C .... 332010")
  function extractStoredFingerings(content) {
    if (!content) return [];
    const lines = String(content).replace(/\r\n/g, '\n').split('\n');
    const byChord = new Map();
    const order = [];
    let inTab = false;

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (/^\[tab\]$/i.test(trimmed)) { inTab = true; continue; }
      if (/^\[\/tab\]$/i.test(trimmed)) { inTab = false; continue; }
      if (inTab || !trimmed || isAsciiTabLine(rawLine)) continue;

      const noCh = trimmed.replace(/\[\/?ch\]/gi, '');
      if (!/[xX0-9]{6}|\b(?:[xX]|\d{1,2})(?:-(?:[xX]|\d{1,2})){5}\b/.test(noCh)) continue;

      // Strip prose inside parentheses while preserving any fret grids mentioned inside parens (handles unclosed multiline parens too)
      const unwrapped = noCh.replace(/\(([^)]*)(?:\)|$)/g, (_, inner) => {
        const innerGrids = String(inner)
          .split(/[\s,;|=/]+/)
          .map(normalizeFretGridToken)
          .filter(Boolean);
        return innerGrids.length ? ` ${innerGrids.join(' ')} ` : ' ';
      });

      const tokens = unwrapped
        .replace(/->|→/g, ' ')
        .split(/[\s,;|=]+/)
        .filter(Boolean);

      let currentChord = '';
      for (const tok of tokens) {
        const grid = normalizeFretGridToken(tok);
        if (grid) {
          if (!byChord.has(currentChord)) {
            byChord.set(currentChord, []);
            order.push(currentChord);
          }
          const arr = byChord.get(currentChord);
          if (!arr.includes(grid)) arr.push(grid);
          continue;
        }
        const cleaned = tok.replace(/^[.:;,'"]+|[.:;,'"]+$/g, '');
        if (!cleaned) continue;
        const hasLeadStar = cleaned.startsWith('*');
        const hasTrailStar = cleaned.endsWith('*');
        const core = cleaned.replace(/^\*+|\*+$/g, '');
        if (core && isChordToken(core)) {
          currentChord = (hasLeadStar || hasTrailStar) ? `${core}*` : core;
        }
      }
    }

    return order.map(chord => {
      const grids = byChord.get(chord) || [];
      return {
        chord,
        grids,
        text: chord ? `${chord}: ${grids.join(' / ')}` : grids.join(' / ')
      };
    });
  }

  // Detect if a plain-text line is an ASCII guitar/bass/uke tablature line (e.g., e|---0---3---| or e+--3--5\3--| or e------0----|)
  function isAsciiTabLine(line) {
    const t = line.trim();
    if (!t) return false;
    if (/^(?:[eEbBgGdDaA][#b]?|[1-6])\s*[|+][-0-9hHpPbBrRsS/\\~xX()*^|.\s]{4,}/.test(t)) return true;
    if (/^(?:[eEbBgGdDaA][#b]?|[1-6])\s*:?\s*-[-0-9hHpPbBrRsS/\\~xX()*^|.\s]{5,}/.test(t) && (t.match(/-/g) || []).length >= 4) return true;
    if (/^\|[-0-9hHpPbBrRsS/\\~xX|.\s]{6,}\|?$/.test(t) && (t.match(/-/g) || []).length >= 4) return true;
    return false;
  }

  const INLINE_CHORD_CUE_RE = /\(\s*(?:spoken|hold|stop|break|mute|once|nc|n\.c\.|tacit|tacet|ring|let\s+ring|optional|riff|fill|strum|pause)\s*\)/gi;

  // Detect if a line without [ch] markers is a pure chord line (e.g. "  G       C      D7   G" or "E (Spoken) A" or "A  D  N.C.  A")
  function isPlainChordLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return false;
    if (/^\[.*\]$/.test(trimmed) || /^\{.*\}$/.test(trimmed)) return false;

    // Strip barlines, repeat markers (x2), inline performance cues like (Spoken), and N.C.
    const cleaned = trimmed
      .replace(INLINE_CHORD_CUE_RE, ' ')
      .replace(/(?:^|\s)N\.?C\.?(?=\s|$)/gi, ' ')
      .replace(/\|/g, ' ')
      .replace(/\b[xX]\d+\b/g, ' ')
      .replace(/%/g, ' ')
      .trim();
    if (!cleaned) return false;

    const tokens = cleaned.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return false;

    let chordCount = 0;
    for (const tok of tokens) {
      if (isChordToken(tok)) chordCount++;
    }

    // Single token line: must be a chord; avoid English pronoun "I" (not A-G anyway) or "A" followed by punctuation
    if (tokens.length === 1) {
      return chordCount === 1 && !/[.,!?;:]$/.test(trimmed);
    }

    // If >= 75% of tokens are valid chords and non-chord tokens aren't long prose words
    if (chordCount / tokens.length >= 0.75) {
      const hasProse = tokens.some(tok => !isChordToken(tok) && /^[a-z]{3,}$/i.test(tok) && !/^(nc|n\.c\.|rit|hold|stop)$/i.test(tok));
      if (!hasProse) return true;
    }
    return false;
  }

  // Transpose tokens on a chord-over-lyrics line while preserving column alignment above lyrics
  function transposeChordLinePreservingColumns(rawLine, semitones, preferFlats) {
    return buildPositionedChordSegments(rawLine, rawLine.includes('[ch]'), semitones, preferFlats);
  }

  function buildPositionedChordSegments(rawLine, hasChTags, semitones, preferFlats) {
    // Convert line into an array of segments: { type: 'text' | 'chord', value }
    // preserving spacing so chords stay aligned over lyrics even if chord length changes (e.g. F# -> G)
    const segments = [];
    const chordsFound = [];

    if (hasChTags) {
      let plainCursor = 0;
      let outputCursor = 0;
      let lastIndex = 0;
      const re = /\[ch\](.*?)\[\/ch\]/gi;
      let m;
      while ((m = re.exec(rawLine)) !== null) {
        const between = rawLine.slice(lastIndex, m.index);
        if (between) {
          // Adjust whitespace if previous chord grew/shrank
          let adjusted = between;
          const drift = outputCursor - plainCursor;
          if (drift > 0 && /^\s+/.test(adjusted)) {
            const spaces = adjusted.match(/^\s+/)[0].length;
            const trimBy = Math.min(drift, Math.max(0, spaces - 1));
            adjusted = adjusted.slice(trimBy);
          } else if (drift < 0 && /^\s/.test(adjusted)) {
            adjusted = ' '.repeat(-drift) + adjusted;
          }
          segments.push({ type: 'text', value: adjusted });
          plainCursor += between.length;
          outputCursor += adjusted.length;
        }
        const origChord = m[1].trim();
        const transposed = transposeChord(origChord, semitones, preferFlats);
        segments.push({ type: 'chord', value: transposed });
        chordsFound.push(transposed.replace(/^\(|\)$/g, ''));
        plainCursor += m[1].length;
        outputCursor += transposed.length;
        lastIndex = m.index + m[0].length;
      }
      const rest = rawLine.slice(lastIndex);
      if (rest) segments.push({ type: 'text', value: rest });
      return { segments, chordsFound };
    }

    // Plain chord line without [ch] tags
    let plainCursor = 0;
    let outputCursor = 0;
    let lastIndex = 0;
    const tokenRe = /\S+/g;
    let m;
    while ((m = tokenRe.exec(rawLine)) !== null) {
      const between = rawLine.slice(lastIndex, m.index);
      if (between) {
        let adjusted = between;
        const drift = outputCursor - plainCursor;
        if (drift > 0 && /^\s+/.test(adjusted)) {
          const spaces = adjusted.match(/^\s+/)[0].length;
          const trimBy = Math.min(drift, Math.max(0, spaces - 1));
          adjusted = adjusted.slice(trimBy);
        } else if (drift < 0 && /^\s/.test(adjusted)) {
          adjusted = ' '.repeat(-drift) + adjusted;
        }
        segments.push({ type: 'text', value: adjusted });
        plainCursor += between.length;
        outputCursor += adjusted.length;
      }

      const tok = m[0];
      if (isChordToken(tok)) {
        const transposed = transposeChord(tok, semitones, preferFlats);
        segments.push({ type: 'chord', value: transposed });
        chordsFound.push(transposed.replace(/^\(|\)$/g, ''));
        plainCursor += tok.length;
        outputCursor += transposed.length;
      } else {
        segments.push({ type: 'text', value: tok });
        plainCursor += tok.length;
        outputCursor += tok.length;
      }
      lastIndex = m.index + tok.length;
    }
    const rest = rawLine.slice(lastIndex);
    if (rest) segments.push({ type: 'text', value: rest });
    return { segments, chordsFound };
  }

  // Parse inline ChordPro line like "[G]Walking down the [C]valley on a [D7]clear sunny [G]day"
  function isChordProLine(line) {
    if (line.includes('[ch]') || line.includes('[tab]')) return false;
    const matches = [...line.matchAll(/\[([^\]]+)\]/g)];
    if (matches.length === 0) return false;
    // If whole line is just a single [Verse 1] header, it's a section header, not ChordPro
    if (matches.length === 1 && /^\s*\[[^\]]+\]\s*$/.test(line)) {
      const inner = matches[0][1].trim();
      if (SECTION_NAMES.test(inner) || !isChordToken(inner)) return false;
    }
    return matches.every(m => isChordToken(m[1].trim()));
  }

  function parseChordProLine(line, semitones, preferFlats) {
    const chordsFound = [];
    const segments = [];
    const re = /\[([^\]]+)\]/g;
    let visualChordCol = 0;
    let lyricCol = 0;
    let lastIdx = 0;
    let cleanLyric = '';
    let m;

    while ((m = re.exec(line)) !== null) {
      const textBefore = line.slice(lastIdx, m.index);
      cleanLyric += textBefore;
      lyricCol = cleanLyric.length;
      const transposed = transposeChord(m[1].trim(), semitones, preferFlats);
      chordsFound.push(transposed.replace(/^\(|\)$/g, ''));
      if (visualChordCol > lyricCol) {
        const pad = visualChordCol - lyricCol;
        cleanLyric += ' '.repeat(pad);
        lyricCol += pad;
      }
      const spacesNeeded = Math.max(0, lyricCol - visualChordCol);
      if (spacesNeeded > 0) {
        segments.push({ type: 'text', value: ' '.repeat(spacesNeeded) });
        visualChordCol += spacesNeeded;
      }
      segments.push({ type: 'chord', value: transposed });
      visualChordCol += transposed.length + 1;
      segments.push({ type: 'text', value: ' ' });
      lastIdx = m.index + m[0].length;
    }
    cleanLyric += line.slice(lastIdx);

    return {
      chordSegments: segments,
      lyric: cleanLyric,
      chordsFound
    };
  }

  /**
   * Main Song Content Parser:
   * Returns { blocks: [...], uniqueChords: [...] }
   * Block types:
   *   - { type: 'section', label }
   *   - { type: 'tab', lines: [...] }
   *   - { type: 'pair', chordSegments, lyric }
   *   - { type: 'chords', chordSegments }
   *   - { type: 'lyric', text }
   *   - { type: 'spacer' }
   */
  function parseSongContent(rawContent, options = {}) {
    const semitones = Number(options.transpose || 0);
    const preferFlats = shouldPreferFlats(options.originalKey || '', semitones, Boolean(options.preferFlats));

    const text = String(rawContent || '').replace(/\r\n/g, '\n');
    const rawLines = text.split('\n');
    const blocks = [];
    const uniqueChordsSet = new Set();

    const recordChords = (arr) => {
      for (const c of arr) {
        if (c && isChordToken(c)) uniqueChordsSet.add(c);
      }
    };

    let i = 0;
    while (i < rawLines.length) {
      const line = rawLines[i];
      const trimmed = line.trim();

      // Blank line
      if (!trimmed) {
        if (blocks.length > 0 && blocks[blocks.length - 1].type !== 'spacer') {
          blocks.push({ type: 'spacer' });
        }
        i++;
        continue;
      }

      // [tab] ... [/tab] block (UG format)
      if (/^\[tab\]/i.test(trimmed)) {
        const tabLines = [];
        let first = line.replace(/^\s*\[tab\]/i, '');
        if (/\[\/tab\]/i.test(first)) {
          first = first.replace(/\[\/tab\]\s*$/i, '');
          if (first.trim()) tabLines.push(stripUgChTagsInTab(first, semitones, preferFlats, recordChords));
          i++;
        } else {
          if (first.trim()) tabLines.push(stripUgChTagsInTab(first, semitones, preferFlats, recordChords));
          i++;
          while (i < rawLines.length && !/\[\/tab\]/i.test(rawLines[i])) {
            tabLines.push(stripUgChTagsInTab(rawLines[i], semitones, preferFlats, recordChords));
            i++;
          }
          if (i < rawLines.length && /\[\/tab\]/i.test(rawLines[i])) {
            const last = rawLines[i].replace(/\[\/tab\]\s*$/i, '');
            if (last.trim()) tabLines.push(stripUgChTagsInTab(last, semitones, preferFlats, recordChords));
            i++;
          }
        }
        // Check if [tab] block is actually a chord+lyric pair wrapped by UG in [tab]...[/tab]
        const nonEmpty = tabLines.filter(l => l.raw.trim());
        const looksLikeAsciiTab = nonEmpty.some(l => isAsciiTabLine(l.raw));
        if (looksLikeAsciiTab) {
          blocks.push({ type: 'tab', lines: tabLines.map(l => l.clean) });
        } else {
          // UG often wraps normal chord-over-lyric pairs inside [tab]...[/tab]! Parse inner lines cleanly:
          const innerParsed = parseSongContent(tabLines.map(l => l.rawWithCh).join('\n'), options);
          for (const b of innerParsed.blocks) blocks.push(b);
          recordChords(innerParsed.uniqueChords);
        }
        continue;
      }

      // Auto-detected plain ASCII guitar tab block (without [tab] tags)
      if (isAsciiTabLine(line)) {
        const tabLines = [];
        while (i < rawLines.length && (isAsciiTabLine(rawLines[i]) || (!rawLines[i].trim() && i + 1 < rawLines.length && isAsciiTabLine(rawLines[i + 1])))) {
          tabLines.push(rawLines[i]);
          i++;
        }
        blocks.push({ type: 'tab', lines: tabLines });
        continue;
      }

      // ChordPro directives {title:...}, {c: Chorus}, {soc}, {eoc}
      const directiveMatch = trimmed.match(/^\{([a-z_]+)(?::\s*(.*))?\}$/i);
      if (directiveMatch) {
        const key = directiveMatch[1].toLowerCase();
        const val = (directiveMatch[2] || '').trim();
        if (key === 'c' || key === 'comment' || key === 'section') {
          blocks.push({ type: 'section', label: val || 'Section' });
        } else if (key === 'soc' || key === 'start_of_chorus') {
          blocks.push({ type: 'section', label: val || 'Chorus' });
        }
        i++;
        continue;
      }

      // Section header like [Verse 1], [Chorus], Chorus:
      const bracketHeader = trimmed.match(/^\[([^[\]]+)\]$/);
      if (bracketHeader && !trimmed.includes('[ch]') && !isChordToken(bracketHeader[1].trim())) {
        blocks.push({ type: 'section', label: bracketHeader[1].trim() });
        i++;
        continue;
      }
      const colonHeader = trimmed.match(/^([A-Za-z][A-Za-z0-9\s\-]{1,28}):$/);
      if (colonHeader && SECTION_NAMES.test(colonHeader[1])) {
        blocks.push({ type: 'section', label: colonHeader[1].trim() });
        i++;
        continue;
      }

      // Inline ChordPro line: [G]Walking down the [C]valley
      if (isChordProLine(line)) {
        const cp = parseChordProLine(line, semitones, preferFlats);
        recordChords(cp.chordsFound);
        if (cp.lyric.trim()) {
          blocks.push({ type: 'pair', chordSegments: cp.chordSegments, lyric: cp.lyric });
        } else {
          blocks.push({ type: 'chords', chordSegments: cp.chordSegments });
        }
        i++;
        continue;
      }

      // UG [ch]...[/ch] chord line OR plain chord line
      const hasChTags = /\[ch\].*?\[\/ch\]/i.test(line);
      if (hasChTags || isPlainChordLine(line)) {
        const parsedChordLine = transposeChordLinePreservingColumns(line, semitones, preferFlats);
        recordChords(parsedChordLine.chordsFound);

        // Peek next line: if it's a pure lyric line (not empty, not section, not chord line, not tab), pair them together so they never split across columns/pages!
        const nextLine = i + 1 < rawLines.length ? rawLines[i + 1] : null;
        const nextTrim = nextLine ? nextLine.trim() : '';
        const nextIsPairableLyric = nextLine !== null &&
          nextTrim.length > 0 &&
          !/^\[tab\]/i.test(nextTrim) &&
          !isAsciiTabLine(nextLine) &&
          !/\[ch\].*?\[\/ch\]/i.test(nextLine) &&
          !isPlainChordLine(nextLine) &&
          !isChordProLine(nextLine) &&
          !(/^\[([^[\]]+)\]$/.test(nextTrim) && !isChordToken(nextTrim.slice(1, -1)));

        if (nextIsPairableLyric) {
          blocks.push({
            type: 'pair',
            chordSegments: parsedChordLine.segments,
            lyric: nextLine
          });
          i += 2;
        } else {
          blocks.push({
            type: 'chords',
            chordSegments: parsedChordLine.segments
          });
          i++;
        }
        continue;
      }

      // Plain lyric / note line
      blocks.push({ type: 'lyric', text: line });
      i++;
    }

    return {
      blocks,
      uniqueChords: Array.from(uniqueChordsSet),
      preferFlats
    };
  }

  function stripUgChTagsInTab(line, semitones, preferFlats, recordChords) {
    const chords = [];
    const clean = line.replace(/\[ch\](.*?)\[\/ch\]/gi, (_, ch) => {
      const t = transposeChord(ch.trim(), semitones, preferFlats);
      chords.push(t.replace(/^\(|\)$/g, ''));
      return t;
    });
    recordChords(chords);
    return { raw: clean, clean, rawWithCh: line };
  }

  // ============================================================================
  // GUITAR CHORD VOICING DICTIONARY & MOVABLE BARRE GENERATOR + SVG RENDERER
  // ============================================================================
  // Frets array is 6 strings from Low E (6th) to High e (1st):
  //   -1 = muted (X), 0 = open (O), >=1 = absolute fret number on guitar neck.
  // Fingers array: 0 = open/muted, 1 = index, 2 = middle, 3 = ring, 4 = pinky.

  const OPEN_VOICINGS = {
    'C': [
      { frets: [-1, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0], label: 'Open' },
      { frets: [3, 3, 2, 0, 1, 0], fingers: [3, 4, 2, 0, 1, 0], label: 'C/G Full' }
    ],
    'Cmaj7': [{ frets: [-1, 3, 2, 0, 0, 0], fingers: [0, 3, 2, 0, 0, 0], label: 'Open' }],
    'C7': [{ frets: [-1, 3, 2, 3, 1, 0], fingers: [0, 3, 2, 4, 1, 0], label: 'Open' }],
    'Cadd9': [{ frets: [-1, 3, 2, 0, 3, 0], fingers: [0, 2, 1, 0, 3, 0], label: 'Open' }, { frets: [-1, 3, 2, 0, 3, 3], fingers: [0, 2, 1, 0, 3, 4], label: 'Bright' }],
    'Csus4': [{ frets: [-1, 3, 3, 0, 1, 1], fingers: [0, 3, 4, 0, 1, 1], label: 'Open' }],
    'Csus2': [{ frets: [-1, 3, 0, 0, 1, 3], fingers: [0, 3, 0, 0, 1, 4], label: 'Open' }],
    'C/G': [{ frets: [3, 3, 2, 0, 1, 0], fingers: [3, 4, 2, 0, 1, 0], label: 'Bass G' }],
    'C/E': [{ frets: [0, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0], label: 'Bass E' }],
    'C/B': [{ frets: [-1, 2, 2, 0, 1, 0], fingers: [0, 2, 3, 0, 1, 0], label: 'Walkdown' }],

    'D': [{ frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2], label: 'Open' }],
    'Dm': [{ frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1], label: 'Open' }],
    'D7': [{ frets: [-1, -1, 0, 2, 1, 2], fingers: [0, 0, 0, 2, 1, 3], label: 'Open' }],
    'Dmaj7': [{ frets: [-1, -1, 0, 2, 2, 2], fingers: [0, 0, 0, 1, 1, 1], barres: [{ fret: 2, from: 3, to: 5 }], label: 'Open' }],
    'Dm7': [{ frets: [-1, -1, 0, 2, 1, 1], fingers: [0, 0, 0, 2, 1, 1], barres: [{ fret: 1, from: 4, to: 5 }], label: 'Open' }],
    'Dsus4': [{ frets: [-1, -1, 0, 2, 3, 3], fingers: [0, 0, 0, 1, 2, 3], label: 'Open' }],
    'Dsus2': [{ frets: [-1, -1, 0, 2, 3, 0], fingers: [0, 0, 0, 1, 3, 0], label: 'Open' }],
    'D/F#': [{ frets: [2, 0, 0, 2, 3, 2], fingers: [1, 0, 0, 2, 4, 3], label: 'Thumb/1st' }],

    'E': [{ frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0], label: 'Open' }],
    'Em': [{ frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0], label: 'Open' }],
    'E7': [
      { frets: [0, 2, 0, 1, 0, 0], fingers: [0, 2, 0, 1, 0, 0], label: 'Open' },
      { frets: [0, 2, 2, 1, 3, 0], fingers: [0, 2, 3, 1, 4, 0], label: 'Full' }
    ],
    'Em7': [
      { frets: [0, 2, 0, 0, 0, 0], fingers: [0, 2, 0, 0, 0, 0], label: 'Open' },
      { frets: [0, 2, 2, 0, 3, 3], fingers: [0, 1, 2, 0, 3, 4], label: 'Acoustic' }
    ],
    'Emaj7': [{ frets: [0, 2, 1, 1, 0, 0], fingers: [0, 3, 1, 2, 0, 0], label: 'Open' }],
    'Esus4': [{ frets: [0, 2, 2, 2, 0, 0], fingers: [0, 2, 3, 4, 0, 0], label: 'Open' }],

    'F': [
      { frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], barres: [{ fret: 1, from: 0, to: 5 }], label: 'Barre' },
      { frets: [-1, -1, 3, 2, 1, 1], fingers: [0, 0, 3, 2, 1, 1], barres: [{ fret: 1, from: 4, to: 5 }], label: 'Easy Mini' }
    ],
    'Fmaj7': [{ frets: [-1, -1, 3, 2, 1, 0], fingers: [0, 0, 3, 2, 1, 0], label: 'Open e' }],
    'F/C': [{ frets: [-1, 3, 3, 2, 1, 1], fingers: [0, 3, 4, 2, 1, 1], barres: [{ fret: 1, from: 4, to: 5 }], label: 'Bass C' }],

    'G': [
      { frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3], label: 'Open' },
      { frets: [3, 2, 0, 0, 3, 3], fingers: [2, 1, 0, 0, 3, 4], label: '4-Finger' }
    ],
    'G7': [{ frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, 0, 0, 0, 1], label: 'Open' }],
    'Gmaj7': [{ frets: [3, 2, 0, 0, 0, 2], fingers: [3, 2, 0, 0, 0, 1], label: 'Open' }],
    'Gsus4': [{ frets: [3, 3, 0, 0, 1, 3], fingers: [3, 4, 0, 0, 1, 4], label: 'Open' }],
    'G/B': [{ frets: [-1, 2, 0, 0, 3, 3], fingers: [0, 1, 0, 0, 3, 4], label: 'Bass B' }],

    'A': [{ frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0], label: 'Open' }],
    'Am': [{ frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0], label: 'Open' }],
    'A7': [{ frets: [-1, 0, 2, 0, 2, 0], fingers: [0, 0, 1, 0, 2, 0], label: 'Open' }],
    'Am7': [{ frets: [-1, 0, 2, 0, 1, 0], fingers: [0, 0, 2, 0, 1, 0], label: 'Open' }],
    'Amaj7': [{ frets: [-1, 0, 2, 1, 2, 0], fingers: [0, 0, 2, 1, 3, 0], label: 'Open' }],
    'Asus2': [{ frets: [-1, 0, 2, 2, 0, 0], fingers: [0, 0, 1, 2, 0, 0], label: 'Open' }],
    'Asus4': [{ frets: [-1, 0, 2, 2, 3, 0], fingers: [0, 0, 1, 2, 3, 0], label: 'Open' }],
    'Aadd9': [{ frets: [-1, 0, 2, 4, 2, 0], fingers: [0, 0, 1, 3, 1, 0], label: 'Open' }],
    'Am/G': [{ frets: [3, 0, 2, 2, 1, 0], fingers: [4, 0, 2, 3, 1, 0], label: 'Bass G' }],

    'B7': [{ frets: [-1, 2, 1, 2, 0, 2], fingers: [0, 2, 1, 3, 0, 4], label: 'Open' }]
  };

  // Movable E-string (6th string root, E = semi 4) & A-string (5th string root, A = semi 9) templates
  function generateMovableVoicings(rootSemi, quality) {
    const voicings = [];
    // Fret on 6th string (E = 4)
    let fretE = (rootSemi - 4 + 12) % 12;
    if (fretE === 0) fretE = 12;
    // Fret on 5th string (A = 9)
    let fretA = (rootSemi - 9 + 12) % 12;
    if (fretA === 0) fretA = 12;

    const q = normalizeQuality(quality);

    // E-shape family (root on 6th string)
    if (fretE <= 10) {
      if (q === '') {
        voicings.push({
          frets: [fretE, fretE + 2, fretE + 2, fretE + 1, fretE, fretE],
          fingers: [1, 3, 4, 2, 1, 1],
          barres: [{ fret: fretE, from: 0, to: 5 }],
          label: `E-Shape (${fretE}fr)`
        });
      } else if (q === 'm') {
        voicings.push({
          frets: [fretE, fretE + 2, fretE + 2, fretE, fretE, fretE],
          fingers: [1, 3, 4, 1, 1, 1],
          barres: [{ fret: fretE, from: 0, to: 5 }],
          label: `Em-Shape (${fretE}fr)`
        });
      } else if (q === '7') {
        voicings.push({
          frets: [fretE, fretE + 2, fretE, fretE + 1, fretE, fretE],
          fingers: [1, 3, 1, 2, 1, 1],
          barres: [{ fret: fretE, from: 0, to: 5 }],
          label: `E7-Shape (${fretE}fr)`
        });
      } else if (q === 'm7') {
        voicings.push({
          frets: [fretE, fretE + 2, fretE, fretE, fretE, fretE],
          fingers: [1, 3, 1, 1, 1, 1],
          barres: [{ fret: fretE, from: 0, to: 5 }],
          label: `Em7-Shape (${fretE}fr)`
        });
      } else if (q === 'maj7') {
        voicings.push({
          frets: [fretE, -1, fretE + 1, fretE + 1, fretE, -1],
          fingers: [1, 0, 3, 4, 2, 0],
          label: `Jazz (${fretE}fr)`
        });
      } else if (q === 'sus4') {
        voicings.push({
          frets: [fretE, fretE + 2, fretE + 2, fretE + 2, fretE, fretE],
          fingers: [1, 2, 3, 4, 1, 1],
          barres: [{ fret: fretE, from: 0, to: 5 }],
          label: `Barre (${fretE}fr)`
        });
      } else if (q === '5') {
        voicings.push({
          frets: [fretE, fretE + 2, fretE + 2, -1, -1, -1],
          fingers: [1, 3, 4, 0, 0, 0],
          label: `Power (${fretE}fr)`
        });
      }
    }

    // A-shape family (root on 5th string)
    if (fretA <= 10) {
      if (q === '') {
        voicings.push({
          frets: [-1, fretA, fretA + 2, fretA + 2, fretA + 2, fretA],
          fingers: [0, 1, 3, 3, 3, 1],
          barres: [{ fret: fretA + 2, from: 2, to: 4 }],
          label: `A-Shape (${fretA}fr)`
        });
      } else if (q === 'm') {
        voicings.push({
          frets: [-1, fretA, fretA + 2, fretA + 2, fretA + 1, fretA],
          fingers: [0, 1, 3, 4, 2, 1],
          barres: [{ fret: fretA, from: 1, to: 5 }],
          label: `Am-Shape (${fretA}fr)`
        });
      } else if (q === '7') {
        voicings.push({
          frets: [-1, fretA, fretA + 2, fretA, fretA + 2, fretA],
          fingers: [0, 1, 3, 1, 4, 1],
          barres: [{ fret: fretA, from: 1, to: 5 }],
          label: `A7-Shape (${fretA}fr)`
        });
      } else if (q === 'm7') {
        voicings.push({
          frets: [-1, fretA, fretA + 2, fretA, fretA + 1, fretA],
          fingers: [0, 1, 3, 1, 2, 1],
          barres: [{ fret: fretA, from: 1, to: 5 }],
          label: `Am7-Shape (${fretA}fr)`
        });
      } else if (q === 'maj7') {
        voicings.push({
          frets: [-1, fretA, fretA + 2, fretA + 1, fretA + 2, fretA],
          fingers: [0, 1, 3, 2, 4, 1],
          barres: [{ fret: fretA, from: 1, to: 5 }],
          label: `Amaj7 (${fretA}fr)`
        });
      } else if (q === 'sus2' || q === 'add9') {
        voicings.push({
          frets: [-1, fretA, fretA + 2, fretA + 2, fretA, fretA],
          fingers: [0, 1, 3, 4, 1, 1],
          barres: [{ fret: fretA, from: 1, to: 5 }],
          label: `Asus2 (${fretA}fr)`
        });
      } else if (q === 'sus4') {
        voicings.push({
          frets: [-1, fretA, fretA + 2, fretA + 2, fretA + 3, fretA],
          fingers: [0, 1, 2, 3, 4, 1],
          barres: [{ fret: fretA, from: 1, to: 5 }],
          label: `Asus4 (${fretA}fr)`
        });
      } else if (q === 'dim' || q === 'dim7') {
        voicings.push({
          frets: [-1, fretA, fretA + 1, fretA + 2, fretA + 1, -1],
          fingers: [0, 1, 2, 4, 3, 0],
          label: `Dim (${fretA}fr)`
        });
      } else if (q === 'm7b5') {
        voicings.push({
          frets: [-1, fretA, fretA + 1, fretA, fretA + 1, -1],
          fingers: [0, 1, 3, 2, 4, 0],
          label: `m7b5 (${fretA}fr)`
        });
      } else if (q === 'aug') {
        voicings.push({
          frets: [-1, fretA, fretA + 3, fretA + 2, fretA + 1, -1],
          fingers: [0, 1, 4, 3, 2, 0],
          label: `Aug (${fretA}fr)`
        });
      } else if (q === '6') {
        voicings.push({
          frets: [-1, fretA, fretA + 2, fretA + 2, fretA + 2, fretA + 2],
          fingers: [0, 1, 3, 3, 3, 3],
          barres: [{ fret: fretA + 2, from: 2, to: 5 }],
          label: `6th (${fretA}fr)`
        });
      } else if (q === '9') {
        const f = fretA >= 2 ? fretA : fretA + 12;
        if (f <= 11) {
          voicings.push({
            frets: [-1, f, f - 1, f, f, f],
            fingers: [0, 2, 1, 3, 3, 3],
            barres: [{ fret: f, from: 3, to: 5 }],
            label: `9th (${f - 1}fr)`
          });
        }
      }
    }

    // Sort lower-neck voicings first
    voicings.sort((a, b) => {
      const minA = Math.min(...a.frets.filter(f => f > 0));
      const minB = Math.min(...b.frets.filter(f => f > 0));
      return minA - minB;
    });

    return voicings;
  }

  function normalizeQuality(qRaw) {
    const q = (qRaw || '').trim();
    if (!q || q === 'M' || q === 'maj') return '';
    if (q === 'min' || q === '-') return 'm';
    if (q === 'min7' || q === '-7') return 'm7';
    if (q === '7sus4' || q === 'sus') return 'sus4';
    if (q === 'add2') return 'add9';
    if (['m', '7', 'm7', 'maj7', 'sus2', 'sus4', 'add9', 'dim', 'dim7', 'm7b5', 'aug', '5', '6', '9'].includes(q)) {
      return q;
    }
    if (q.startsWith('m7')) return 'm7';
    if (q.startsWith('maj')) return 'maj7';
    if (q.startsWith('m')) return 'm';
    if (q.startsWith('7')) return '7';
    return '';
  }

  const VOICING_MEMO = new Map();
  const SVG_MEMO = new Map();

  function getChordVoicings(chordName) {
    if (!chordName) return [];
    const clean = chordName.trim().replace(/^\(|\)$/g, '');
    const cached = VOICING_MEMO.get(clean);
    if (cached) return cached;

    // Direct open match first (canonicalize enharmonic root if needed)
    const results = [];
    const seen = new Set();
    const pushUnique = (v) => {
      const key = v.frets.join(',');
      if (!seen.has(key)) {
        seen.add(key);
        results.push(v);
      }
    };

    if (OPEN_VOICINGS[clean]) {
      OPEN_VOICINGS[clean].forEach(pushUnique);
    }

    const m = clean.match(/^([A-G](?:#|b)?)([^/]*)(?:\/([A-G](?:#|b)?))?$/);
    if (!m) return results;
    const [, root, quality, bass] = m;
    const rootSemi = parseNoteSemitone(root);
    if (rootSemi < 0) return results;

    // Also check sharp/flat alias in OPEN_VOICINGS (if no slash or matching slash)
    const sharpCanonical = NOTES_SHARP[rootSemi] + (quality || '') + (bass ? '/' + NOTES_SHARP[parseNoteSemitone(bass)] : '');
    if (OPEN_VOICINGS[sharpCanonical]) {
      OPEN_VOICINGS[sharpCanonical].forEach(pushUnique);
    }
    // Check base chord without slash bass too
    const baseChord = NOTES_SHARP[rootSemi] + (quality || '');
    if (bass && OPEN_VOICINGS[baseChord]) {
      OPEN_VOICINGS[baseChord].forEach(v => pushUnique({ ...v, label: `${baseChord} (${v.label})` }));
    }

    const movable = generateMovableVoicings(rootSemi, quality);
    movable.forEach(pushUnique);

    if (VOICING_MEMO.size >= 350) {
      const oldest = VOICING_MEMO.keys().next().value;
      if (oldest !== undefined) VOICING_MEMO.delete(oldest);
    }
    VOICING_MEMO.set(clean, results);
    return results;
  }

  // Render crisp SVG Fretboard Diagram (memoized for 0ms repeat diagram/popover rendering)
  function renderChordSvg(chordName, voicingIndex = 0, opts = {}) {
    const width = opts.width || 118;
    const height = opts.height || 148;
    const cacheKey = `${chordName}|${voicingIndex}|${width}|${height}`;
    const cachedSvg = SVG_MEMO.get(cacheKey);
    if (cachedSvg) return cachedSvg;

    const voicings = getChordVoicings(chordName);

    if (voicings.length === 0) {
      return `<svg viewBox="0 0 120 150" width="${width}" height="${height}" class="chord-svg" aria-label="${escapeHtml(chordName)}">
        <text x="60" y="20" text-anchor="middle" class="chord-svg-title">${escapeHtml(chordName)}</text>
        <text x="60" y="85" text-anchor="middle" class="chord-svg-sub">Custom chord</text>
      </svg>`;
    }

    const v = voicings[((voicingIndex % voicings.length) + voicings.length) % voicings.length];
    const positiveFrets = v.frets.filter(f => f > 0);
    const maxFret = positiveFrets.length ? Math.max(...positiveFrets) : 1;
    const minFret = positiveFrets.length ? Math.min(...positiveFrets) : 1;
    const baseFret = maxFret <= 5 ? 1 : minFret;

    const padLeft = baseFret > 1 ? 24 : 18;
    const padRight = 14;
    const padTop = 36;
    const numFrets = 5;
    const gridW = 120 - padLeft - padRight;
    const gridH = 92;
    const strGap = gridW / 5;
    const fretGap = gridH / numFrets;

    let svg = `<svg viewBox="0 0 120 150" width="${width}" height="${height}" class="chord-svg" role="img" aria-label="${escapeHtml(chordName)} chord diagram">`;

    // Title
    svg += `<text x="60" y="16" text-anchor="middle" class="chord-svg-title">${escapeHtml(chordName)}</text>`;

    // Base fret label
    if (baseFret > 1) {
      svg += `<text x="${padLeft - 6}" y="${padTop + fretGap * 0.68}" text-anchor="end" class="chord-svg-fretnum">${baseFret}fr</text>`;
    }

    // Nut or top fret line
    if (baseFret === 1) {
      svg += `<line x1="${padLeft - 1}" y1="${padTop}" x2="${padLeft + gridW + 1}" y2="${padTop}" class="chord-svg-nut" stroke-width="4" />`;
    } else {
      svg += `<line x1="${padLeft}" y1="${padTop}" x2="${padLeft + gridW}" y2="${padTop}" class="chord-svg-grid" stroke-width="1.2" />`;
    }

    // Fret lines
    for (let f = 1; f <= numFrets; f++) {
      const y = padTop + f * fretGap;
      svg += `<line x1="${padLeft}" y1="${y}" x2="${padLeft + gridW}" y2="${y}" class="chord-svg-grid" stroke-width="1" />`;
    }

    // String lines
    for (let s = 0; s < 6; s++) {
      const x = padLeft + s * strGap;
      const sw = 1.45 - s * 0.12;
      svg += `<line x1="${x}" y1="${padTop}" x2="${x}" y2="${padTop + gridH}" class="chord-svg-string" stroke-width="${sw.toFixed(2)}" />`;
    }

    // Barres
    if (Array.isArray(v.barres)) {
      for (const b of v.barres) {
        const relFret = b.fret - baseFret + 1;
        if (relFret >= 1 && relFret <= numFrets) {
          const x1 = padLeft + b.from * strGap;
          const x2 = padLeft + b.to * strGap;
          const cy = padTop + (relFret - 0.5) * fretGap;
          svg += `<line x1="${x1}" y1="${cy}" x2="${x2}" y2="${cy}" class="chord-svg-barre" stroke-width="10.5" stroke-linecap="round" />`;
        }
      }
    }

    // Open / Muted markers & Finger dots
    for (let s = 0; s < 6; s++) {
      const x = padLeft + s * strGap;
      const fret = v.frets[s];
      const finger = v.fingers ? v.fingers[s] : 0;

      if (fret === -1) {
        const y = padTop - 9;
        svg += `<text x="${x}" y="${y}" text-anchor="middle" class="chord-svg-mute">×</text>`;
      } else if (fret === 0) {
        const cy = padTop - 10;
        svg += `<circle cx="${x}" cy="${cy}" r="3.4" class="chord-svg-open" fill="none" stroke-width="1.4" />`;
      } else {
        const relFret = fret - baseFret + 1;
        if (relFret >= 1 && relFret <= numFrets) {
          const cy = padTop + (relFret - 0.5) * fretGap;
          svg += `<circle cx="${x}" cy="${cy}" r="5.8" class="chord-svg-dot" />`;
          if (finger > 0) {
            svg += `<text x="${x}" y="${cy + 3.1}" text-anchor="middle" class="chord-svg-finger">${finger}</text>`;
          }
        }
      }
    }

    // Voicing subtitle
    if (v.label) {
      svg += `<text x="60" y="143" text-anchor="middle" class="chord-svg-sub">${escapeHtml(v.label)}</text>`;
    }

    svg += `</svg>`;
    if (SVG_MEMO.size >= 450) {
      const oldest = SVG_MEMO.keys().next().value;
      if (oldest !== undefined) SVG_MEMO.delete(oldest);
    }
    SVG_MEMO.set(cacheKey, svg);
    return svg;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ============================================================================
  // ULTIMATE GUITAR HTML & JSON IMPORTERS + 1-CLICK CONSOLE EXPORTER SCRIPT
  // ============================================================================

  const NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    acute: "'", lrm: '', rlm: '',
    ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
    hellip: '…', copy: '©', reg: '®',
    eacute: 'é', Eacute: 'É', egrave: 'è', ecir: 'ê', ecirc: 'ê', euml: 'ë',
    aacute: 'á', agrave: 'à', acirc: 'â', auml: 'ä', atilde: 'ã', aring: 'å',
    iacute: 'í', igrave: 'ì', icirc: 'î', iuml: 'ï',
    oacute: 'ó', ograve: 'ò', ocirc: 'ô', ouml: 'ö', otilde: 'õ',
    uacute: 'ú', ugrave: 'ù', ucirc: 'û', uuml: 'ü',
    ntilde: 'ñ', Ntilde: 'Ñ', ccedil: 'ç', Ccedil: 'Ç'
  };

  function decodeHtmlEntities(str) {
    return String(str || '')
      .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&([a-zA-Z]+);/g, (full, name) => (name in NAMED_ENTITIES ? NAMED_ENTITIES[name] : full));
  }

  function parseCapoNumber(capoVal) {
    if (!capoVal) return 0;
    if (typeof capoVal === 'number') return capoVal;
    const m = String(capoVal).match(/(\d+)/);
    return m ? Number(m[1]) : 0;
  }

  function normalizeTransposeSteps(val) {
    if (val === null || val === undefined || val === '') return 0;
    const n = Number(String(val).trim().replace(/^\+/, ''));
    if (!Number.isFinite(n) || n === 0) return 0;
    let steps = Math.round(n);
    if (steps > 11 || steps < -11) {
      steps = ((steps % 12) + 12) % 12;
      if (steps > 6) steps -= 12;
    }
    return steps;
  }

  function extractTransposeFromUrl(rawUrl) {
    try {
      const u = new URL(String(rawUrl || '').trim(), 'https://www.ultimate-guitar.com');
      const qp = u.searchParams.get('transpose') ?? u.searchParams.get('tr');
      if (qp !== null && qp !== '') return normalizeTransposeSteps(qp);
      const hm = String(u.hash || '').match(/(?:^|[#?&])transpose=([+-]?\d+)/i);
      if (hm) return normalizeTransposeSteps(hm[1]);
      return 0;
    } catch {
      return 0;
    }
  }

  function stripTransientTransposeFromUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s) return '';
    try {
      const u = new URL(s, 'https://www.ultimate-guitar.com');
      if (!u.hostname.endsWith('ultimate-guitar.com')) return s;
      u.searchParams.delete('transpose');
      u.searchParams.delete('tr');
      u.hash = '';
      if (/^\/user\/tab\/edit\/?$/i.test(u.pathname)) {
        u.pathname = '/user/tab/view';
      }
      return u.toString();
    } catch {
      return s;
    }
  }

  function extractListArrayFromUgPageData(pageData) {
    if (!pageData) return [];
    const pools = [];
    for (const candidate of [
      pageData.list,
      pageData.list?.list,
      pageData.tabs,
      pageData.playlist?.tabs,
      pageData.saved_tabs,
      pageData.personal_tabs,
      pageData.personal_tabs?.list
    ]) {
      if (Array.isArray(candidate) && candidate.length) {
        pools.push(...candidate);
      }
    }
    return pools;
  }

  function isUnsupportedUgType(typeStr) {
    return /^(official|pro|guitar pro|power|video|drum|bass pro)$/i.test(String(typeStr || '').trim());
  }

  function isUgPersonalTabUrl(rawUrl) {
    try {
      const u = new URL(String(rawUrl || '').trim(), 'https://www.ultimate-guitar.com');
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
      if (u.hostname !== 'ultimate-guitar.com' && !u.hostname.endsWith('.ultimate-guitar.com')) return false;
      const p = u.pathname.toLowerCase();
      return /^\/user\/tab\/(?:view|edit)\/?$/.test(p) || /^\/tab\/personal[-/]/.test(p);
    } catch {
      return false;
    }
  }

  function isSupportedUgSongUrl(rawUrl) {
    try {
      const u = new URL(String(rawUrl || '').trim(), 'https://www.ultimate-guitar.com');
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
      if (u.hostname !== 'ultimate-guitar.com' && !u.hostname.endsWith('.ultimate-guitar.com')) return false;
      if (isUgPersonalTabUrl(u.toString())) return true;
      const p = u.pathname.toLowerCase();
      // Exclude non-tab sections and binary/interactive Official/Pro URLs
      if (/^\/(user\/mytabs|user\/playlist|explore|forum|courses|articles|news|pro|shot|search|contribution)/.test(p)) {
        return false;
      }
      if (/-(official|guitar-pro|power|video|drum)-\d+\b/.test(p)) return false;
      if (/_(guitar_pro|power_tab|video|drum)\.htm$/.test(p)) return false;
      // Modern /tab/... URLs
      if ((u.hostname === 'tabs.ultimate-guitar.com' || u.hostname === 'www.ultimate-guitar.com' || u.hostname === 'ultimate-guitar.com') && p.startsWith('/tab/')) return true;
      // Classic /<letter>/<artist>/<song>_crd.htm or _tab.htm URLs (from older UG libraries!)
      if (u.hostname === 'tabs.ultimate-guitar.com' && /^\/[a-z0-9]\/[^/]+\/[^/]+\.htm$/.test(p)) return true;
      return false;
    } catch {
      return false;
    }
  }

  const MAJOR_KEY_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const MINOR_KEY_NAMES = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

  function parseChordTriadForKey(chordStr) {
    const clean = String(chordStr || '').trim().replace(/^\(|\)$/g, '');
    const m = clean.match(/^([A-G](?:#|b)?)(.*?)(?:\/[A-G](?:#|b)?)?$/);
    if (!m) return null;
    const semi = parseNoteSemitone(m[1]);
    if (semi < 0) return null;
    const q = m[2] || '';
    if (/^(dim|aug)/i.test(q)) return null;
    const isMin = /^(m|min)(?!aj)/i.test(q);
    return { semi, isMin };
  }

  function scoreCandidateKey(triads, rootSemi, isMinorKey) {
    if (!triads.length) return 0;
    let score = 0;
    for (const t of triads) {
      const rel = (t.semi - rootSemi + 12) % 12;
      if (!isMinorKey) {
        if (rel === 0 && !t.isMin) score += 4;
        else if ((rel === 5 || rel === 7) && !t.isMin) score += 3;
        else if ((rel === 9 || rel === 2 || rel === 4) && t.isMin) score += 2.2;
        else if ((rel === 10 || rel === 2) && !t.isMin) score += 1;
        else score -= 1.2;
      } else {
        if (rel === 0 && t.isMin) score += 4.2;
        else if (rel === 5 && t.isMin) score += 3;
        else if (rel === 7) score += 3;
        else if ((rel === 3 || rel === 8 || rel === 10) && !t.isMin) score += 2.2;
        else score -= 1.2;
      }
    }
    const first = triads[0];
    const last = triads[triads.length - 1];
    if (first.semi === rootSemi && first.isMin === isMinorKey) score += Math.max(6, triads.length * 0.25);
    if (last.semi === rootSemi && last.isMin === isMinorKey) score += Math.max(9, triads.length * 0.35);
    return score;
  }

  // Ultimate Guitar stores meta.tonality as the CONCERT recording key (Written Shapes + Capo).
  // detectPlayedKey resolves the actual PLAYED chord shapes key (e.g. Lodi: UG tonality Bb + Capo 3 -> Played Key G!).
  function detectPlayedKey(content, ugTonality = '', capo = 0) {
    const cleanText = String(content || '');
    const rawTokens = [];
    const chRe = /\[ch\](.*?)\[\/ch\]/gi;
    let m;
    while ((m = chRe.exec(cleanText)) !== null) {
      rawTokens.push(m[1].trim());
    }
    if (!rawTokens.length && cleanText.trim()) {
      const parsed = parseSongContent(cleanText, { transpose: 0 });
      for (const blk of parsed.blocks) {
        if ((blk.type === 'pair' || blk.type === 'chords') && Array.isArray(blk.chordSegments)) {
          for (const seg of blk.chordSegments) {
            if (seg.type === 'chord' && seg.value) rawTokens.push(seg.value);
          }
        }
      }
      if (!rawTokens.length) rawTokens.push(...parsed.uniqueChords);
    }

    const triads = rawTokens.map(parseChordTriadForKey).filter(Boolean);
    if (!triads.length) return String(ugTonality || '').trim();

    let bestKey = 'G';
    let bestScore = -Infinity;
    for (let s = 0; s < 12; s++) {
      const majSc = scoreCandidateKey(triads, s, false);
      if (majSc > bestScore) {
        bestScore = majSc;
        bestKey = MAJOR_KEY_NAMES[s];
      }
      const minSc = scoreCandidateKey(triads, s, true);
      if (minSc > bestScore) {
        bestScore = minSc;
        bestKey = MINOR_KEY_NAMES[s];
      }
    }

    const cleanTon = String(ugTonality || '').trim();
    if (cleanTon) {
      const tm = cleanTon.match(/^([A-G](?:#|b)?)(m)?$/i);
      if (tm && parseNoteSemitone(tm[1]) >= 0) {
        const ugIsMin = Boolean(tm[2]);
        const ugSemi = parseNoteSemitone(tm[1]);
        const capoNum = Number(capo || 0);
        // Check UG concert tonality minus capo first (e.g. Bb - 3 = G)
        const minusSemi = (ugSemi - capoNum + 120) % 12;
        const minusSc = scoreCandidateKey(triads, minusSemi, ugIsMin);
        if (minusSc >= bestScore * 0.82 && minusSc > 0) {
          return ugIsMin ? MINOR_KEY_NAMES[minusSemi] : MAJOR_KEY_NAMES[minusSemi];
        }
        // Check if author already entered played shapes directly in tonality
        const directSc = scoreCandidateKey(triads, ugSemi, ugIsMin);
        if (directSc >= bestScore * 0.88 && directSc > 0) {
          return ugIsMin ? MINOR_KEY_NAMES[ugSemi] : MAJOR_KEY_NAMES[ugSemi];
        }
      }
    }

    return bestKey;
  }

  // If a user transposed a song live on UG before hitting Ctrl+S (Save Webpage), .js-store still holds the
  // base chords while the saved <pre> DOM spans reflect the user's chosen transposed key!
  function detectDomTransposeShift(htmlString, wikiContent) {
    if (!htmlString || !wikiContent) return 0;
    const wikiChords = [];
    const chRe = /\[ch\](.*?)\[\/ch\]/gi;
    let cm;
    while ((cm = chRe.exec(wikiContent)) !== null && wikiChords.length < 8) {
      const triad = parseChordTriadForKey(cm[1].trim());
      if (triad) wikiChords.push(triad);
    }
    if (wikiChords.length < 2) return 0;

    // Extract rendered chord spans inside <pre> (the song chart body, avoiding top glossary diagrams)
    const preBlocks = [...String(htmlString).matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi)].map(m => m[1]);
    const bodyHtml = preBlocks.length ? preBlocks.join('\n') : '';
    if (!bodyHtml) return 0;

    const domChords = [];
    const spanRe = /<span\b[^>]*?(?:\bdata-name=["']([^"']+)["'][^>]*>[\s\S]*?<\/span>|class=["'][^"']*\bjs-chord\b[^"']*["'][^>]*>([^<]+)<\/span>)/gi;
    let sm;
    while ((sm = spanRe.exec(bodyHtml)) !== null && domChords.length < wikiChords.length) {
      const rawTok = decodeHtmlEntities((sm[1] || sm[2] || '').trim());
      const triad = parseChordTriadForKey(rawTok);
      if (triad) domChords.push(triad);
    }
    if (domChords.length < 2) return 0;

    const count = Math.min(wikiChords.length, domChords.length);
    let expectedShift = null;
    for (let i = 0; i < count; i++) {
      if (wikiChords[i].isMin !== domChords[i].isMin) return 0;
      const diff = (domChords[i].semi - wikiChords[i].semi + 12) % 12;
      if (expectedShift === null) expectedShift = diff;
      else if (diff !== expectedShift) return 0;
    }
    if (!expectedShift) return 0;
    return expectedShift > 6 ? expectedShift - 12 : expectedShift;
  }

  function extractSongsFromUgStore(storeData, htmlContext = '') {
    const pageData = storeData?.store?.page?.data || storeData?.page?.data || storeData;
    if (!pageData) return [];

    // Case 1: Single UG tab or UG Personal tab page
    const tabMeta = pageData.tab || pageData.personal_tab || pageData.tab_view?.tab;
    const wikiTab = pageData.tab_view?.wiki_tab || pageData.wiki_tab;
    const rawTabContent = wikiTab?.content || tabMeta?.content || pageData.tab_view?.content || '';
    if (tabMeta && rawTabContent) {
      const meta = pageData.tab_view?.meta || wikiTab?.meta || {};
      const capo = parseCapoNumber(meta.capo ?? tabMeta.capo);
      const parsedTitle = decodeHtmlEntities(tabMeta.song_name || tabMeta.title || 'Untitled').trim();
      const rawArtist = decodeHtmlEntities(tabMeta.artist_name || tabMeta.artist || '').trim();
      const parsedArtist = /^misc\s+unsigned\s+bands$/i.test(rawArtist) ? '' : rawArtist;
      const cleanContent = cleanStageChart(String(rawTabContent).replace(/\r\n/g, '\n'), {
        title: parsedTitle,
        artist: parsedArtist
      });
      const rawUgTonality = meta.tonality || tabMeta.tonality_name || '';
      const rawTabUrl = tabMeta.tab_url || tabMeta.url || '';
      const isPersonal = Boolean(
        pageData.personal_tab ||
        /^personal$/i.test(String(tabMeta.type || '')) ||
        isUgPersonalTabUrl(rawTabUrl)
      );
      let transpose = normalizeTransposeSteps(
        pageData.tab_view?.ug_transpose ??
        pageData.tab_view?.transpose ??
        pageData.tab_view?.personal_transpose ??
        meta.transpose ??
        tabMeta.transpose ??
        extractTransposeFromUrl(rawTabUrl)
      );
      if (!transpose && htmlContext) {
        transpose = detectDomTransposeShift(htmlContext, String(rawTabContent));
      }
      const tagLabel = isPersonal ? 'Personal' : (tabMeta.type || 'Chords');
      return [{
        title: parsedTitle,
        artist: parsedArtist,
        original_key: detectPlayedKey(cleanContent, rawUgTonality, capo),
        capo,
        transpose,
        content: cleanContent,
        source_url: stripTransientTransposeFromUrl(rawTabUrl),
        tags: [tagLabel].filter(Boolean)
      }];
    }

    // Case 2: Saved Tabs ("My Tabs" -> pageData.list.list) / Favorites / Playlist / Personal Tabs list
    const list = extractListArrayFromUgPageData(pageData);
    if (list.length > 0) {
      return list
        .filter(item => item && (item.song_name || item.title || item.tab_url || item.url) && !isUnsupportedUgType(item.type))
        .map(item => {
          const rawContent = item.content || item.wiki_tab?.content || '';
          const rawUrl = item.tab_url || item.url || item.source_url
            || (item.h ? `https://tabs.ultimate-guitar.com/user/tab/view?h=${encodeURIComponent(item.h)}` : '')
            || (item.personal_tab_id || (String(item.type || '').toLowerCase() === 'personal' && item.id)
              ? `https://tabs.ultimate-guitar.com/user/tab/view?id=${encodeURIComponent(item.personal_tab_id || item.id)}`
              : '');
          const transpose = normalizeTransposeSteps(
            item.transpose ??
            item.ug_transpose ??
            item.personal_transpose ??
            item.tonality_transpose ??
            extractTransposeFromUrl(rawUrl)
          );
          const cleanUrl = stripTransientTransposeFromUrl(rawUrl);
          const rawArtist = decodeHtmlEntities(item.artist_name || item.artist || '').trim();
          const isPersonal = /^personal$/i.test(String(item.type || '')) || isUgPersonalTabUrl(cleanUrl);
          return {
            title: decodeHtmlEntities(item.song_name || item.title || 'Untitled').trim(),
            artist: /^misc\s+unsigned\s+bands$/i.test(rawArtist) ? '' : rawArtist,
            original_key: item.tonality || item.tonality_name || item.original_key || '',
            capo: parseCapoNumber(item.capo),
            transpose,
            content: rawContent ? String(rawContent).replace(/\r\n/g, '\n') : '',
            source_url: cleanUrl,
            needs_fetch: !rawContent && Boolean(cleanUrl),
            tags: [isPersonal ? 'Personal' : item.type].filter(Boolean)
          };
        });
    }

    return [];
  }

  function parseChordieHtml(htmlString, sourceUrl = '') {
    const html = String(htmlString || '');
    const chartStart = html.indexOf('id="song-chart"');
    const sheetMatch = (chartStart >= 0 ? html.slice(chartStart) : html)
      .match(/<section\b[^>]*class="[^"]*song-sheet[^"]*"[^>]*>([\s\S]*?)<\/section>/i);
    if (!sheetMatch) return [];

    let title = '';
    let artist = '';

    const h1Match = html.match(/<h1\b[^>]*class="[^"]*song-reader-label[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1Match) {
      title = decodeHtmlEntities(h1Match[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    }
    const artMatch = html.match(/<a\b[^>]*class="[^"]*source-reader-artist-link[^"]*"[^>]*>([\s\S]*?)<\/a>/i)
      || html.match(/<span\b[^>]*class="[^"]*source-reader-artist-print[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    if (artMatch) {
      artist = decodeHtmlEntities(artMatch[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    }

    if (!title) {
      const ogMatch = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i);
      if (ogMatch) {
        const og = decodeHtmlEntities(ogMatch[1]).replace(/\s*[–—-]\s*Guitar Chords.*$/i, '').trim();
        const byParts = og.match(/^(.+?)\s+by\s+(.+)$/i);
        if (byParts) {
          title = byParts[1].trim();
          if (!artist) artist = byParts[2].trim();
        } else {
          title = og;
        }
      }
    }

    let finalUrl = sourceUrl;
    if (!finalUrl) {
      const canon = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i);
      if (canon) finalUrl = decodeHtmlEntities(canon[1]).trim();
    }

    let capo = 0;
    const outLines = [];
    let wasChorus = false;
    let emittedRealBody = false;

    const lineRe = /<div\s+class="sheet-line([^"]*)"[^>]*>([\s\S]*?)<\/div>/gi;
    let lm;
    while ((lm = lineRe.exec(sheetMatch[1])) !== null) {
      const cls = lm[1] || '';
      const inner = lm[2] || '';

      if (/\bblank-song-line\b/.test(cls)) {
        outLines.push('');
        continue;
      }

      const isChorus = /\bsection-chorus\b/.test(cls);
      if (isChorus && !wasChorus) {
        let prevNonEmpty = '';
        for (let k = outLines.length - 1; k >= 0; k--) {
          if (outLines[k].trim()) { prevNonEmpty = outLines[k].trim(); break; }
        }
        if (!/^\[?chorus/i.test(prevNonEmpty)) {
          if (outLines.length > 0 && outLines[outLines.length - 1] !== '') outLines.push('');
          outLines.push('[Chorus]');
        }
      }
      wasChorus = isChorus;

      if (/\bkind-tab\b/.test(cls)) {
        const preMatch = inner.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/i);
        const tabRaw = decodeHtmlEntities((preMatch ? preMatch[1] : inner).replace(/<[^>]+>/g, ''))
          .replace(/^\r?\n+/, '')
          .replace(/\s+$/, '');
        if (tabRaw) {
          outLines.push(`[tab]\n${tabRaw}\n[/tab]`);
          emittedRealBody = true;
        }
        continue;
      }

      if (/<span\s+class="chord"/i.test(inner)) {
        let lyric = '';
        const chords = [];
        const spanRe = /<span\s+class="(chord|lyric)"[^>]*>([\s\S]*?)<\/span>/gi;
        let sm;
        while ((sm = spanRe.exec(inner)) !== null) {
          const kind = sm[1].toLowerCase();
          const txt = decodeHtmlEntities(sm[2].replace(/<[^>]+>/g, ''));
          if (kind === 'chord') {
            const cleanChord = txt.trim();
            if (cleanChord) chords.push({ col: lyric.length, text: cleanChord });
          } else {
            lyric += txt;
          }
        }

        const isChordOnly = /\bchord-only-line\b/.test(cls) || !lyric.trim();
        if (isChordOnly) {
          // Space standalone chord bars cleanly (3 spaces between chords unless larger lyric spacing exists)
          let chordRow = '';
          if (lyric.trim().length === 0 && lyric.length <= chords.length * 2) {
            chordRow = chords.map(c => c.text).join('   ');
          } else {
            for (const c of chords) {
              if (chordRow.length > 0 && chordRow.length >= c.col) chordRow += '  ';
              else if (chordRow.length < c.col) chordRow += ' '.repeat(c.col - chordRow.length);
              chordRow += c.text;
            }
          }
          if (chordRow.trim()) {
            outLines.push(chordRow.trim());
            emittedRealBody = true;
          }
          continue;
        }

        // Remove Chordie's single leading 1-space indent while keeping chord columns locked to syllables
        if (lyric.startsWith(' ') && (!chords.length || chords[0].col >= 1)) {
          lyric = lyric.slice(1);
          for (const c of chords) c.col = Math.max(0, c.col - 1);
        }

        let chordRow = '';
        for (const c of chords) {
          if (chordRow.length > 0 && chordRow.length >= c.col) chordRow += ' ';
          else if (chordRow.length < c.col) chordRow += ' '.repeat(c.col - chordRow.length);
          chordRow += c.text;
        }
        if (chordRow.trim()) outLines.push(chordRow.trimEnd());
        outLines.push(lyric.replace(/\s+$/, ''));
        emittedRealBody = true;
        continue;
      }

      // Plain comment or lyric line
      const plain = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+$/, '');
      const trimmed = plain.trim();
      if (!trimmed) {
        outLines.push('');
        continue;
      }

      const capoMatch = trimmed.match(/\bcapo\s*(?:on\s*)?(?:fret\s*)?(\d{1,2})(?:st|nd|rd|th)?\b/i);
      if (capoMatch && !capo) {
        capo = parseInt(capoMatch[1], 10) || 0;
      }

      // Skip redundant "Song Title by Artist" echo line at the very top of the chart
      if (!emittedRealBody && title) {
        const normLine = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '');
        const normTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, '');
        const normBoth = (title + artist).toLowerCase().replace(/[^a-z0-9]+/g, '');
        if (normLine === normTitle || normLine === normBoth) {
          continue;
        }
      }

      if (/^(?:intro(?:,\s*repeat)?|verses?|chorus|bridge|solo|guitar\s+solo|instrumental|interlude|outro|refrain|pre-?chorus|coda|ending)(?:\s+\d+)?\s*:?$/i.test(trimmed)) {
        outLines.push(`[${trimmed.replace(/:$/, '').trim()}]`);
        continue;
      }

      outLines.push(plain.startsWith(' ') ? plain.slice(1) : plain);
      emittedRealBody = true;
    }

    const cleanContent = cleanStageChart(outLines.join('\n'), { title, artist });
    if (!cleanContent) return [];

    return [{
      title: title || 'Untitled',
      artist,
      original_key: detectPlayedKey(cleanContent, '', capo),
      capo,
      content: cleanContent,
      source_url: finalUrl,
      tags: ['Chordie']
    }];
  }

  function parseUGHtml(htmlString) {
    const html = String(htmlString || '');

    // 0. Auto-detect saved Chordie.com HTML page if dropped into File Importer!
    if (html.includes('song-sheet') && (html.includes('chordie.com') || html.includes('song-reader-label'))) {
      const chordieSongs = parseChordieHtml(html);
      if (chordieSongs.length > 0) return chordieSongs;
    }

    // 1. Modern .js-store data-content attribute (match double-quoted and single-quoted attributes separately so inner apostrophes never truncate JSON)
    const match = html.match(/class="[^"]*js-store[^"]*"[^>]*data-content="([^"]+)"/i)
      || html.match(/data-content="([^"]+)"[^>]*class="[^"]*js-store[^"]*"/i)
      || html.match(/class='[^']*js-store[^']*'[^>]*data-content='([^']+)'/i)
      || html.match(/data-content='([^']+)'[^>]*class='[^']*js-store[^']*'/i);
    if (match) {
      const decoded = decodeHtmlEntities(match[1]);
      const json = JSON.parse(decoded);
      const songs = extractSongsFromUgStore(json, html);
      if (songs.length > 0) return songs;
    }

    // 2. Classic window.UGAPP.store.page = {...}; inline script
    const ugAppMatch = html.match(/window\.UGAPP\.store\.page\s*=\s*(\{[\s\S]*?\});\s*(?:window\.|<\/script>)/i);
    if (ugAppMatch) {
      try {
        const json = JSON.parse(ugAppMatch[1]);
        const songs = extractSongsFromUgStore({ page: json }, html);
        if (songs.length > 0) return songs;
      } catch {}
    }

    // 3. Classic server-rendered /user/mytabs HTML DOM links (<a href="https://tabs.ultimate-guitar.com/...">Title</a>)
    const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const seenUrls = new Set();
    const domSongs = [];
    let am;
    while ((am = anchorRe.exec(html)) !== null) {
      const fullHref = decodeHtmlEntities(am[1]).trim();
      const urlTranspose = extractTransposeFromUrl(fullHref);
      const rawHref = stripTransientTransposeFromUrl(fullHref.split('#')[0].trim());
      if (!isSupportedUgSongUrl(rawHref)) continue;

      // Check surrounding ~240 chars after link in same row for "Official" / "Guitar Pro" / "Power" type badge or saved transpose badge
      const afterSnippet = html.slice(am.index + am[0].length, am.index + am[0].length + 240)
        .replace(/<[^>]+>/g, ' ');
      if (/^\s*(official|guitar\s*pro|pro|power|video|drum)\b/i.test(afterSnippet.trim())) {
        continue;
      }
      const trBadgeMatch = afterSnippet.match(/\btranspose\s*[:=]?\s*([+-]\d{1,2})\b/i);
      const rowTranspose = urlTranspose || (trBadgeMatch ? normalizeTransposeSteps(trBadgeMatch[1]) : 0);

      if (seenUrls.has(rawHref)) continue;
      seenUrls.add(rawHref);

      const cleanTitle = decodeHtmlEntities(am[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      const fallbackTitle = isUgPersonalTabUrl(rawHref)
        ? 'Personal UG Song'
        : rawHref.split('/').pop().replace(/\.(htm|html)$/i, '').replace(/-\d+$/, '').replace(/[_-]+/g, ' ');
      domSongs.push({
        title: cleanTitle || fallbackTitle || 'Imported Song',
        artist: '',
        transpose: rowTranspose,
        content: '',
        source_url: rawHref,
        tags: isUgPersonalTabUrl(rawHref) ? ['Personal'] : [],
        needs_fetch: true
      });
    }

    if (domSongs.length > 0) return domSongs;

    throw new Error('Could not find Ultimate Guitar chord/tab songs in this HTML file (Official/Pro interactive tabs do not contain text sheets).');
  }

  function parseImportedJson(jsonString) {
    const parsed = typeof jsonString === 'string' ? JSON.parse(jsonString) : jsonString;
    const isSongbookBackup = Boolean(parsed && typeof parsed.app === 'string' && parsed.app.endsWith('-songbook'));
    const arr = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed.songs) ? parsed.songs : extractSongsFromUgStore(parsed));

    return arr
      .filter(s => s && (s.title || s.song_name || s.tab_url || s.source_url) && !isUnsupportedUgType(s.type))
      .map(s => {
        const rawContent = String(s.content || s.wiki_tab?.content || '').replace(/\r\n/g, '\n');
        const rawUrl = String(s.source_url || s.tab_url || '');
        const transpose = normalizeTransposeSteps(s.transpose ?? s.ug_transpose ?? s.personal_transpose ?? extractTransposeFromUrl(rawUrl));
        const srcUrl = stripTransientTransposeFromUrl(rawUrl);
        const capo = parseCapoNumber(s.capo);
        const rawKey = String(s.original_key || s.tonality || s.tonality_name || s.key || '').trim();
        const resolvedKey = (!isSongbookBackup && rawContent)
          ? detectPlayedKey(rawContent, rawKey, capo)
          : rawKey;
        return {
          id: s.id || undefined,
          title: decodeHtmlEntities(s.title || s.song_name || 'Untitled').trim(),
          artist: decodeHtmlEntities(s.artist || s.artist_name || '').trim(),
          original_key: resolvedKey,
          capo,
          transpose,
          tempo: Number(s.tempo || 0) || 0,
          time_sig: String(s.time_sig || '4/4'),
          genre: String(s.genre || ''),
          tags: Array.isArray(s.tags) ? s.tags : (s.type ? [String(s.type)] : []),
          content: rawContent,
          source_url: srcUrl,
          needs_fetch: !rawContent && Boolean(srcUrl)
        };
      });
  }

  // Universal Browser Console Exporter for Ultimate Guitar:
  // Works on classic /user/mytabs (DOM table / window.UGAPP — 300+ tabs on 1 page!), modern .js-store pages, Playlists, Personal Tabs, and single tab pages!
  const UG_CONSOLE_EXPORTER_SCRIPT = `(async () => {
  const BAD_TYPE = /^(official|pro|guitar pro|power|video|drum|bass pro)$/i;
  const isPersonalUrl = (raw) => {
    try {
      const u = new URL(raw, location.origin);
      return u.hostname.endsWith('ultimate-guitar.com') && (/^\\/user\\/tab\\/(?:view|edit)\\/?$/i.test(u.pathname) || /^\\/tab\\/personal[-/]/i.test(u.pathname));
    } catch { return false; }
  };
  const isSongUrl = (raw) => {
    try {
      const u = new URL(raw, location.origin);
      if (!u.hostname.endsWith('ultimate-guitar.com')) return false;
      if (isPersonalUrl(u.toString())) return true;
      const p = u.pathname.toLowerCase();
      if (/^\\/(user\\/mytabs|user\\/playlist|explore|forum|courses|articles|news|pro|shot|search|contribution)/.test(p)) return false;
      if (/-(official|guitar-pro|power|video|drum)-\\d+\\b/.test(p)) return false;
      if (/_(guitar_pro|power_tab|video|drum)\\.htm$/.test(p)) return false;
      return (u.hostname === 'tabs.ultimate-guitar.com' || u.hostname === 'www.ultimate-guitar.com') && (p.startsWith('/tab/') || /^\\/[a-z0-9]\\/[^/]+\\/[^/]+\\.htm$/.test(p));
    } catch { return false; }
  };
  const decode = (s) => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
  const getStoreData = (doc, win) => {
    const el = doc.querySelector('.js-store');
    if (el) {
      try { return JSON.parse(decode(el.getAttribute('data-content') || '{}'))?.store?.page?.data; } catch {}
    }
    if (win && win.UGAPP?.store?.page?.data) return win.UGAPP.store.page.data;
    return null;
  };
  const extractFromDoc = (doc, win, fallbackUrl) => {
    const pd = getStoreData(doc, win);
    const tabObj = pd?.tab || pd?.personal_tab || pd?.tab_view?.tab;
    const rawBody = pd?.tab_view?.wiki_tab?.content || pd?.wiki_tab?.content || tabObj?.content || pd?.tab_view?.content;
    if (tabObj && rawBody) {
      const meta = pd.tab_view?.meta || {};
      return [{
        title: tabObj.song_name || tabObj.title || 'Untitled',
        artist: tabObj.artist_name || tabObj.artist || '',
        original_key: meta.tonality || tabObj.tonality_name || '',
        capo: parseInt(meta.capo || tabObj.capo || 0, 10) || 0,
        transpose: parseInt(pd.tab_view?.ug_transpose ?? pd.tab_view?.transpose ?? meta.transpose ?? tabObj.transpose ?? 0, 10) || 0,
        content: rawBody,
        source_url: tabObj.tab_url || fallbackUrl || location.href,
        tags: [tabObj.type || (isPersonalUrl(fallbackUrl || location.href) ? 'Personal' : 'Chords')]
      }];
    }
    const pools = [pd?.list, pd?.list?.list, pd?.tabs, pd?.playlist?.tabs, pd?.saved_tabs, pd?.personal_tabs, pd?.personal_tabs?.list].filter(Array.isArray);
    const list = pools.flat();
    if (list.length) {
      return list
        .filter(t => t && (t.tab_url || t.url || t.h) && !BAD_TYPE.test(String(t.type || '').trim()))
        .map(t => {
          const url = t.tab_url || t.url || (t.h ? 'https://tabs.ultimate-guitar.com/user/tab/view?h=' + t.h : '');
          return {
            title: t.song_name || t.title || 'Untitled',
            artist: t.artist_name || t.artist || '',
            original_key: t.tonality || t.tonality_name || '',
            capo: parseInt(t.capo || 0, 10) || 0,
            transpose: parseInt(t.transpose ?? t.ug_transpose ?? t.personal_transpose ?? 0, 10) || 0,
            content: t.content || t.wiki_tab?.content || '',
            source_url: url,
            tags: [isPersonalUrl(url) ? 'Personal' : (t.type || 'Chords')]
          };
        });
    }
    // Classic /user/mytabs DOM table scraper (handles all 300+ rows directly from the rendered page, including Personal tabs!)
    const out = [];
    let lastArtist = '';
    for (const a of doc.querySelectorAll('a[href]')) {
      const fullHref = a.href;
      const href = fullHref.split('#')[0].trim();
      if (!isSongUrl(href)) continue;
      const row = a.closest('tr, [class*="row"], li, div') || a.parentElement;
      const rowText = (row ? row.innerText : '').trim();
      const lastToken = rowText.split(/\\s{2,}|\\t|\\n/).map(s => s.trim()).filter(Boolean).pop() || '';
      if (BAD_TYPE.test(lastToken)) continue;
      if (row && row.tagName === 'TR' && row.cells?.length >= 2) {
        const c0 = row.cells[0].innerText.trim();
        if (c0) lastArtist = c0;
      }
      let tr = 0;
      try { tr = parseInt(new URL(fullHref).searchParams.get('transpose') || '0', 10) || 0; } catch {}
      const title = (a.innerText || '').replace(/\\s+/g, ' ').trim();
      out.push({
        title: title || 'Imported Song',
        artist: lastArtist,
        original_key: '',
        capo: 0,
        transpose: tr,
        content: '',
        source_url: href,
        tags: isPersonalUrl(href) ? ['Personal'] : [lastToken.match(/^(Chords|Tab|Ukulele|Bass|Personal)$/i)?.[0] || 'Chords']
      });
    }
    return out;
  };

  let allSongs = extractFromDoc(document, window, location.href);

  // Check if multi-page pagination exists
  const pd = getStoreData(document, window);
  const pag = pd?.list?.pagination || pd?.pagination;
  const totalPages = pag && pag.total && pag.per_page ? Math.ceil(pag.total / pag.per_page) : 1;
  for (let p = 2; p <= totalPages; p++) {
    const u = new URL(location.href);
    u.searchParams.set('page', String(p));
    try {
      const html = await (await fetch(u.toString(), { credentials: 'include' })).text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      allSongs.push(...extractFromDoc(doc, null, u.toString()));
    } catch {}
  }

  const seen = new Set();
  const unique = allSongs.filter(s => {
    const k = s.source_url || (s.title + '::' + s.artist);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // Hydrate private/personal UG tabs right inside your logged-in browser session so private tabs import cleanly too!
  for (const s of unique) {
    if (!s.content && s.source_url && (isPersonalUrl(s.source_url) || (s.tags && /^personal$/i.test(s.tags[0])))) {
      try {
        const html = await (await fetch(s.source_url, { credentials: 'include' })).text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const hydrated = extractFromDoc(doc, null, s.source_url)[0];
        if (hydrated && hydrated.content) {
          s.content = hydrated.content;
          s.title = hydrated.title || s.title;
          s.artist = hydrated.artist || s.artist;
          s.original_key = hydrated.original_key || s.original_key;
          s.capo = hydrated.capo || s.capo;
          s.transpose = s.transpose || hydrated.transpose || 0;
        }
      } catch {}
    }
  }

  if (!unique.length) {
    alert('No Chords/Text/Personal tabs found on this page (make sure "All", "Chords", "Tab", or "Personal" is selected on My Tabs).');
    return;
  }

  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), count: unique.length, songs: unique }, null, 2)], { type: 'application/json' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'ug-songbook-export.json' });
  document.body.appendChild(link);
  link.click();
  link.remove();
  alert('Exported ' + unique.length + ' Chords/Tab/Personal songs to ug-songbook-export.json!\\n\\nNow drop ug-songbook-export.json into Import Songs -> 4. Move All "My Tabs" in your Songbook.');
})();`;

  // ============================================================================
  // SONGWRITER STUDIO: KEY CHORD PALETTE & LOSSLESS VISUAL LINE SERIALIZER
  // ============================================================================

  const COMMON_SONG_KEYS = ['G', 'C', 'D', 'A', 'E', 'F', 'Bb', 'Eb', 'Am', 'Em', 'Dm', 'Bm', 'F#m'];

  function getKeyChordPalette(keyStr = 'G') {
    const clean = String(keyStr || 'G').trim() || 'G';
    const m = clean.match(/^([A-G](?:#|b)?)(m|min)?/i);
    const rootNote = m ? m[1] : 'G';
    const isMinor = Boolean(m && m[2]);
    const rootSemi = parseNoteSemitone(rootNote) >= 0 ? parseNoteSemitone(rootNote) : 7;
    const canonicalKey = (rootNote[0].toUpperCase() + (rootNote[1] || '')) + (isMinor ? 'm' : '');
    const useFlats = FLAT_KEYS.has(canonicalKey) || rootNote.includes('b');
    const noteAt = (offset) => formatSemitone(rootSemi + offset, useFlats);

    if (!isMinor) {
      const I = noteAt(0);
      const ii = noteAt(2);
      const iii = noteAt(4);
      const IV = noteAt(5);
      const V = noteAt(7);
      const vi = noteAt(9);
      const bVII = formatSemitone(rootSemi + 10, true);
      const vii = noteAt(11);

      return {
        key: canonicalKey,
        groups: [
          { label: 'Core (I–IV–V)', chords: [I, IV, V, `${V}7`] },
          { label: 'Minors', chords: [`${vi}m`, `${ii}m`, `${iii}m`, `${vi}m7`, `${ii}m7`] },
          { label: 'Color & Sus', chords: [`${IV}add9`, `${V}sus4`, `${I}sus4`, `${I}maj7`, `${IV}maj7`] },
          { label: 'Walkdowns & Turns', chords: [`${I}/${iii}`, `${V}/${vii}`, `${IV}/${V}`, `${ii}7`, `${I}7`, `${iii}7`, bVII, `${IV}m`] }
        ]
      };
    } else {
      const i = noteAt(0);
      const ii = noteAt(2);
      const bIII = noteAt(3);
      const iv = noteAt(5);
      const v = noteAt(7);
      const bVI = noteAt(8);
      const bVII = noteAt(10);
      const viiLead = noteAt(11);

      return {
        key: canonicalKey,
        groups: [
          { label: 'Core (i–iv–V)', chords: [`${i}m`, `${iv}m`, `${v}m`, `${v}7`, v] },
          { label: 'Majors (III–VI–VII)', chords: [bIII, bVI, bVII, `${bVII}7`] },
          { label: 'Color & Sus', chords: [`${i}m7`, `${iv}m7`, `${i}sus2`, `${i}sus4`, `${bVI}maj7`] },
          { label: 'Walkdowns & Turns', chords: [`${i}m/${bVII}`, `${bIII}/${viiLead}`, `${iv}7`, `${ii}7`, `${bVII}sus4`] }
        ]
      };
    }
  }

  function extractChordsWithColumns(chordSegments) {
    const out = [];
    let col = 0;
    for (const seg of chordSegments || []) {
      if (seg.type === 'chord') {
        out.push({ col, chord: seg.value });
      }
      col += String(seg.value || '').length;
    }
    return out;
  }

  function makeVisualId() {
    return 'vl_' + Math.random().toString(36).slice(2, 10);
  }

  function contentToVisualLines(rawContent) {
    const trimmedAll = String(rawContent || '').replace(/\r\n/g, '\n');
    if (!trimmedAll.trim()) {
      return [
        { id: makeVisualId(), kind: 'section', label: 'Verse 1' },
        { id: makeVisualId(), kind: 'lyric', text: '', chords: [] }
      ];
    }

    const parsed = parseSongContent(trimmedAll, { transpose: 0 });
    const lines = [];
    for (const b of parsed.blocks) {
      if (b.type === 'section') {
        lines.push({ id: makeVisualId(), kind: 'section', label: b.label });
      } else if (b.type === 'tab') {
        lines.push({ id: makeVisualId(), kind: 'tab', text: (b.lines || []).join('\n') });
      } else if (b.type === 'spacer') {
        lines.push({ id: makeVisualId(), kind: 'spacer' });
      } else if (b.type === 'pair') {
        lines.push({
          id: makeVisualId(),
          kind: 'lyric',
          text: b.lyric || '',
          chords: extractChordsWithColumns(b.chordSegments)
        });
      } else if (b.type === 'chords') {
        lines.push({
          id: makeVisualId(),
          kind: 'chords',
          chords: extractChordsWithColumns(b.chordSegments)
        });
      } else if (b.type === 'lyric') {
        lines.push({
          id: makeVisualId(),
          kind: 'lyric',
          text: b.text || '',
          chords: []
        });
      }
    }
    return lines.length ? lines : [{ id: makeVisualId(), kind: 'lyric', text: '', chords: [] }];
  }

  function buildSerializedChordRow(chords) {
    const sorted = [...(chords || [])]
      .filter(c => c && String(c.chord || '').trim())
      .sort((a, b) => a.col - b.col);
    if (sorted.length === 0) return '';

    let visualCol = 0;
    let out = '';
    for (const item of sorted) {
      const ch = String(item.chord).trim();
      const targetCol = Math.max(visualCol, Math.max(0, Math.round(item.col || 0)));
      if (targetCol > visualCol) {
        out += ' '.repeat(targetCol - visualCol);
        visualCol = targetCol;
      } else if (out.length > 0) {
        out += ' ';
        visualCol += 1;
      }
      out += `[ch]${ch}[/ch]`;
      visualCol += ch.length;
    }
    return out;
  }

  function visualLinesToContent(lines) {
    const out = [];
    for (const line of lines || []) {
      if (!line) continue;
      if (line.kind === 'section') {
        out.push(`[${String(line.label || 'Section').trim()}]`);
      } else if (line.kind === 'spacer') {
        out.push('');
      } else if (line.kind === 'tab') {
        out.push(`[tab]\n${String(line.text || '').replace(/\r\n/g, '\n')}\n[/tab]`);
      } else if (line.kind === 'chords') {
        const chordRow = buildSerializedChordRow(line.chords);
        if (chordRow) out.push(chordRow);
      } else if (line.kind === 'lyric') {
        const chordRow = buildSerializedChordRow(line.chords);
        if (chordRow) out.push(chordRow);
        out.push(String(line.text ?? ''));
      }
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  }

  // ============================================================================
  // STAGE CHART CLEANER: STRIP ASCII TABS, UG CHATTER & VERTICAL SCROLL BLOAT
  // (Preserves raw chord intros/interludes/outros, section headers, chords & lyrics)
  // ============================================================================

  function isSectionLineForCleaner(trimmed) {
    if (!trimmed) return false;
    const b = trimmed.match(/^\[([^[\]]+)\]$/);
    if (b && !trimmed.includes('[ch]') && !isChordToken(b[1].trim())) return true;
    const c = trimmed.match(/^([A-Za-z][A-Za-z0-9\s\-#]{1,28}):(?:\s*\[[0-9]+\s*m\].*)?$/i);
    if (c && SECTION_NAMES.test(c[1])) return true;
    if (/^(?:verse|chorus|bridge|intro|outro|interlude|solo|instrumental|refrain|pre-?chorus|coda|tag)(?:\s*#?\d+)?$/i.test(trimmed)) return true;
    return false;
  }

  function normalizeSectionLabelForCleaner(curTrim) {
    let s = (curTrim.startsWith('[') && curTrim.endsWith(']'))
      ? curTrim.slice(1, -1).trim()
      : curTrim.trim();
    // Clean UG measure-count suffixes like "VERSE #1: [16 M]" or "CHORUS #4: [14 M] 'CODA' -"
    const mCoda = s.match(/^([A-Za-z\s-]+?)\s*#?(\d+)?\s*:\s*\[\d+\s*M\]\s*['"]?([A-Za-z0-9\s-]*)['"]?\s*-?$/i);
    if (mCoda) {
      const base = mCoda[1].trim().replace(/\b\w+/g, w => w[0].toUpperCase() + w.slice(1).toLowerCase());
      const num = mCoda[2] ? ` ${mCoda[2]}` : '';
      const extra = (mCoda[3] || '').replace(/[-]+$/g, '').trim();
      const fmtExtra = extra ? ` - ${extra[0].toUpperCase() + extra.slice(1).toLowerCase()}` : '';
      return `${base}${num}${fmtExtra}`.trim();
    }
    return s.replace(/:$/, '').replace(/\s+#(\d+)\b/, ' $1').trim();
  }

  function isPureChordRowForCleaner(line) {
    const t = line.trim();
    if (!t) return false;
    const noCh = t.replace(/\[ch\](.*?)\[\/ch\]/gi, '$1');
    // Allow slashes/strums like "G // A7 // B7 //" or "| D | A | D | A7 |" or "(x2)"
    const stripped = noCh
      .replace(/[|/\\•–—-]+/g, ' ')
      .replace(/\(\s*[xX]?\d+[xX]?\s*\)/g, ' ')
      .replace(/\b[xX]\d+\b|\b\d+[xX]\b/g, ' ')
      .replace(/%/g, ' ')
      .trim();
    if (!stripped) return false;
    return isPlainChordLine(stripped);
  }

  function isChordFingeringLegendLine(trimmed) {
    // Matches lines like "[ch]A/F#[/ch] 2x222x", "G: 320003  Cadd9: x32033", or spaced "Em  -  0  2  2  0  0  0   E  G-B-E"
    const noCh = trimmed.replace(/\[ch\](.*?)\[\/ch\]/gi, '$1').trim();
    if (/^[A-G][#b]?[a-z0-9/*]*\s*[-:=]\s*(?:[xX]|\d{1,2})(?:\s+(?:[xX]|\d{1,2})){5}\b/i.test(noCh)) {
      return true;
    }
    const fingeringMatches = noCh.match(/\b[xX0-9]{5,7}\b/g);
    if (!fingeringMatches) return false;
    // Verify at least one token looks like a real 6-string/5-string fret grid (not a year like 19750)
    if (!fingeringMatches.some(f => /^[xX0-9]{6}$/.test(f))) return false;
    const remainder = noCh
      .replace(/\b[xX0-9]{5,7}\b/g, ' ')
      .replace(/[:=(),|\-–—/*]+/g, ' ')
      .trim();
    if (!remainder) return true;
    const remTokens = remainder.split(/\s+/).filter(Boolean);
    return remTokens.every(tok => isChordToken(tok) || /^(?:chord|chords|fret|frets|tuning|eadgbe)$/i.test(tok));
  }

  function isExtraneousMetaOrJunkLine(trimmed) {
    if (!trimmed) return false;
    const noCh = trimmed.replace(/\[ch\](.*?)\[\/ch\]/gi, '$1').trim();

    // Divider rules (----, ====, ****, ____, XXXXXXXX, ----   ----)
    if (/^[-=*_~]{4,}$/.test(noCh) || /^[xX]{12,}$/.test(noCh) || /^[-=]{4,}(?:\s+[-=]{4,})+$/.test(noCh)) return true;

    // URLs & email lines (including obfuscated "at gmail dot com" / "(at)gmail.com")
    if (/^https?:\/\/\S+$/i.test(noCh) || /^www\.\S+$/i.test(noCh)) return true;
    if (/(?:youtube\.com\/watch|youtu\.be\/|ultimate-guitar\.com|open\.spotify\.com)/i.test(noCh)) return true;
    if (/^(?:e-?mail|contact)\s*:/i.test(noCh)) return true;
    if (/\b[\w.+-]+\s*(?:@|\(at\)|\s+at\s+)\s*(?:gmail|yahoo|hotmail|outlook|aol|icloud|[a-z0-9.-]+\.edu)\s*(?:\.|\s+dot\s+)?\s*(?:com|net|org|ca|co\.uk)?\b/i.test(noCh)) return true;

    // Chord fingering definitions & GUITAR/KEYBOARD string-tuning tables
    if (isChordFingeringLegendLine(trimmed)) return true;
    if (/^guitar\s+keyboard$/i.test(noCh)) return true;
    if (/^E\s+A\s+D\s+G\s+B\s+e(?:\s+|$)/.test(noCh)) return true;

    // Standalone Capo / Tuning / Key / Tempo / Difficulty / Author / Strumming / CHORDS heading metadata lines
    if (/^(?:no\s+capo|capo\s*(?:on|:|-)?\s*(?:the\s*)?(?:\d+|I{1,3}|IV|V|VI{0,3})(?:st|nd|rd|th)?(?:\s*fret)?\s*\*?\.?)$/i.test(noCh)) return true;
    if (/^capo\s+\d+\s+to\s+be\s+in\s+tune\b/i.test(noCh) && noCh.length < 70) return true;
    if (/^(?:tuning|standard\s+tuning|drop\s+[a-g]|half[- ]step\s+down|dadgad)\b/i.test(noCh) && noCh.length < 75) return true;
    if (/^(?:tabbed|transcribed|submitted|arranged|chorded|chords|created|posted|notated|written)\s+by\b/i.test(noCh)) return true;
    if (/^(?:author|artist|song|title|album|recorded|from|difficulty|tempo|bpm|time\s+signature|strumming(?:\s+pattern)?|picking(?:\s+pattern)?|chords?\s+used)\s*[:=-]/i.test(noCh)) return true;
    if (/^\d\/\d\s+time\s*@\s*\d+\s*bpm\b/i.test(noCh)) return true;
    if (/^chords?\s*:\s*\(relative\s+to\s+capo\)$/i.test(noCh)) return true;
    if (/^\*{2,}.*strumming\s+patterns.*\*{2,}$/i.test(noCh)) return true;
    if (/^(?:chords?|chords?\s+used)\s*:?$/i.test(noCh)) return true;
    if (/^page\s+\d+\s*(?:\/|of)\s*\d+$/i.test(noCh)) return true;
    if (/^(?:key|original\s+key|tonality)\s*[:=-]\s*[A-G][#b]?\s*(?:m|min|maj|major|minor)?\.?$/i.test(noCh)) return true;

    // ASCII tab technique legends & strumming D DU UDU patterns
    if (/^\*?\s*(?:h\s*=\s*hammer|p\s*=\s*pull|b\s*=\s*bend|\/\s*=\s*slide|~\s*=\s*vibrato|x\s*=\s*mute)/i.test(noCh)) return true;
    if (/^(?:[hpbrs/\\~x*]\s*=\s*[a-z-]+\s*[,;|]?\s*){2,}$/i.test(noCh)) return true;
    if (/^(?:[dDuU↓↑v^]|&|\+|[1-8]e?\+?a?)(\s+(?:[dDuU↓↑v^]|&|\+|[1-8]e?\+?a?)){4,}$/.test(noCh)) return true;

    // UG footer rating / comment pleas
    if (/^(?:please\s+rate|rate\s+and\s+comment|don'?t\s+forget\s+to\s+rate|hope\s+(?:this\s+helps|you\s+enjoy)|enjoy\s+playing|corrections?\s+welcome|feel\s+free\s+to\s+comment)/i.test(noCh) && noCh.length < 110) return true;

    return false;
  }

  // Strictly tab-author technical chatter (never common song lyric words like "strumming", "listen", or "fret"!)
  const CHATTER_KEYWORDS_RE = /\b(?:this\s+tab|my\s+first\s+tab|first\s+tab\s+so|tabbed\s+(?:in|by)|standard\s+tuning|half[- ]step\s+down|(?:6th|5th|4th|3rd|2nd|1st)\s+string|chord\s+changes\s+may|transpose\s+how\s*ever|help\s+me\s+out\s+if\s+you\s+notice|corrections?\s+appreciated|rate\s+this\s+tab)\b/i;

  const CYRILLIC_HOMOGLYPHS = {
    '\u0430': 'a', '\u0435': 'e', '\u043E': 'o', '\u0440': 'p', '\u0441': 'c', '\u0443': 'y', '\u0445': 'x',
    '\u0410': 'A', '\u0412': 'B', '\u0415': 'E', '\u041A': 'K', '\u041C': 'M', '\u041D': 'H', '\u041E': 'O', '\u0420': 'P', '\u0421': 'C', '\u0422': 'T', '\u0425': 'X'
  };

  function normalizeRawChartCharacters(str) {
    return decodeHtmlEntities(String(str || ''))
      .replace(/\r\n/g, '\n')
      // Strip zero-width invisible characters
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
      // Normalize non-monospace Unicode narrow/thin/nbsp spaces (e.g. U+2005, U+205F from UG/Genius) to standard 1ch space
      .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
      // Normalize Cyrillic lookalike homoglyphs to Latin ASCII
      .replace(/[\u0410\u0412\u0415\u041A\u041C\u041D\u041E\u0420\u0421\u0422\u0425\u0430\u0435\u043E\u0440\u0441\u0443\u0445]/g, ch => CYRILLIC_HOMOGLYPHS[ch] || ch)
      // Normalize Unicode musical sharp/flat symbols
      .replace(/♯/g, '#')
      .replace(/♭/g, 'b')
      // Fix broken UG [ch] tags erroneously wrapping letters inside a lyric word (e.g. "[ch]E[/ch]VERYTIME" -> "EVERYTIME")
      .replace(/([A-Za-z])\[ch\]([A-Za-z#b0-9/]+)\[\/ch\]/g, '$1$2')
      .replace(/\[ch\]([A-Za-z#b0-9/]+)\[\/ch\]([A-Za-z])/g, '$1$2');
  }

  // Strip annoying '|' measure barlines touching chords or sitting on chord-over-lyric rows while keeping exact column alignment
  function cleanPipesFromChordLines(lines) {
    const out = [...lines];
    for (let i = 0; i < out.length; i++) {
      const line = out[i];
      if (!line.includes('|')) continue;
      const trimmed = line.trim();
      if (!trimmed || isAsciiTabLine(trimmed)) continue;
      const hasCh = /\[ch\].*?\[\/ch\]/i.test(line);
      if (!hasCh && !isPureChordRowForCleaner(line)) continue;

      // Determine if the next non-blank (or immediate next) line is a paired lyric line
      let nextIdx = i + 1;
      // Some UG charts put a blank line between "|[ch]Em[/ch]" and the lyric line (e.g. Save The Last Dance / Turn The Page)
      if (nextIdx < out.length && !out[nextIdx].trim() && nextIdx + 1 < out.length) {
        const afterBlank = out[nextIdx + 1].trim();
        if (
          afterBlank &&
          !isSectionLineForCleaner(afterBlank) &&
          !isPureChordRowForCleaner(afterBlank) &&
          !/\[ch\].*?\[\/ch\]/i.test(afterBlank) &&
          !isAsciiTabLine(afterBlank)
        ) {
          // Collapse the artificial blank line separating a piped chord line from its lyric!
          out.splice(nextIdx, 1);
        }
      }
      const nextLine = i + 1 < out.length ? out[i + 1] : '';
      const nextTrim = nextLine.trim();
      const pairedWithLyric = Boolean(
        nextTrim &&
        !isSectionLineForCleaner(nextTrim) &&
        !isPureChordRowForCleaner(nextTrim) &&
        !/\[ch\].*?\[\/ch\]/i.test(nextLine) &&
        !isAsciiTabLine(nextTrim)
      );

      if (pairedWithLyric) {
        // Replace '|:', ':|', '|' with equal-width spaces so every chord stays locked to the exact syllable column below!
        out[i] = line.replace(/\|:|:\||\|+/g, m => ' '.repeat(m.length)).replace(/\s+$/, '');
        // If both chord line and lyric line now share an extra 1-space left indent from a leading '|', unindent both by 1 space
        if (line.startsWith('|') && out[i].startsWith(' ') && out[i + 1].startsWith(' ')) {
          out[i] = out[i].slice(1);
          out[i + 1] = out[i + 1].slice(1);
        }
      } else if (/\|\[ch\]|\[\/ch\]\|/i.test(line)) {
        // Standalone chord row with '|' touching chords (e.g. "|[ch]Em[/ch]   |[ch]Em[/ch]   |")
        const hasEmptyBar = /\|\s+\|/.test(line);
        if (!hasEmptyBar) {
          out[i] = line.replace(/\|:|:\||\|+/g, ' ').replace(/\s+$/, '').replace(/^\s+/, '');
        } else {
          out[i] = line
            .replace(/\|(\[ch\])/gi, '| $1')
            .replace(/(\[\/ch\])\|/gi, '$1 |')
            .replace(/\s+$/, '');
        }
      }
    }
    return out;
  }

  function cleanStageChart(rawContent, meta = {}) {
    if (!rawContent || !String(rawContent).trim()) return '';

    const normAlpha = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const normTitle = normAlpha(meta.title);
    const normArtist = normAlpha(meta.artist);

    // 1. Normalize entities/spaces/homoglyphs, unwrap UG [tab]...[/tab] wrappers, and strip inline "(x0545x)" 6-string fret grids
    const unwrapped = normalizeRawChartCharacters(rawContent)
      .replace(/\[tab\]/gi, '')
      .replace(/\[\/tab\]/gi, '')
      .replace(/\(\s*[xX0-9]{6}\s*\)/g, '');

    const rawLines = unwrapped.split('\n');
    const kept = [];
    let seenFirstSectionOrPair = false;
    let inChordsDiagramLegend = false;

    for (let i = 0; i < rawLines.length; i++) {
      // Strip inline right-margin ASCII credit boxes (e.g. "   ***** / * Tabbed by *") without disturbing chords or lyrics on the left
      const line = rawLines[i]
        .replace(/\s{4,}\*{5,}\s*$/, '')
        .replace(/\s{4,}\*\s*(?:tabbed\s+by|[A-Za-z .'-]{3,28})\s*\*\s*$/i, '')
        .replace(/\s+$/, '');
      const trimmed = line.trim();

      if (!trimmed) {
        kept.push('');
        continue;
      }

      // Detect UG "CHORDS" diagram header block at top of printed/downloaded PDFs (e.g. CHORDS + fretboard boxes + voicing ASCII tab)
      if (!seenFirstSectionOrPair && /^(?:chords|chords\s+used)\s*:?$/i.test(trimmed)) {
        inChordsDiagramLegend = true;
        continue;
      }

      if (inChordsDiagramLegend && !seenFirstSectionOrPair) {
        const nextNonEmpty = (() => {
          for (let k = i + 1; k < rawLines.length; k++) {
            const nt = rawLines[k].trim();
            if (nt) return nt;
          }
          return '';
        })();
        // Diagram mute/open markers ("x", "xx", "x o o"), finger number rows ("321  231  132  1 2"), or OCR box glyphs
        if (/^(?:[xXoO0-4|[\]+#\-_.\s]{1,60})$/.test(trimmed) && !isSectionLineForCleaner(trimmed)) {
          continue;
        }
        // Chord name label row inside CHORDS glossary (not immediately over a real lyric sentence)
        if (isPureChordRowForCleaner(trimmed)) {
          const nextIsRealLyric = nextNonEmpty &&
            !isPureChordRowForCleaner(nextNonEmpty) &&
            !isAsciiTabLine(nextNonEmpty) &&
            !isSectionLineForCleaner(nextNonEmpty) &&
            !isExtraneousMetaOrJunkLine(nextNonEmpty) &&
            !/^(?:[xXoO0-4|[\]+#\-_.\s]{1,60})$/.test(nextNonEmpty);
          if (!nextIsRealLyric) {
            continue;
          }
        }
        if (isAsciiTabLine(trimmed)) {
          continue;
        }
        // Any real section header, performance note "(In a moderate...)", or lyric ends the CHORDS glossary block
        inChordsDiagramLegend = false;
      }

      // Strip redundant leading "Song Title - Artist" or "Song Title chords" echo line at the very top of the body
      if (!seenFirstSectionOrPair && normTitle && i < 8) {
        const strippedEcho = trimmed
          .replace(/\s*\(live\)\s*/gi, ' ')
          .replace(/\b(?:chords?|tabs?|by|and|the)\b/gi, ' ');
        const normLine = normAlpha(strippedEcho);
        const normTitleNoThe = normAlpha(String(meta.title || '').replace(/\b(?:and|the)\b/gi, ' '));
        const normArtistNoThe = normAlpha(String(meta.artist || '').replace(/\b(?:and|the)\b/gi, ' '));
        if (
          normLine === normTitle ||
          (normTitleNoThe && normLine === normTitleNoThe) ||
          (normArtist && (normLine === normTitle + normArtist || normLine === normArtist + normTitle)) ||
          (normTitleNoThe && normArtistNoThe && (normLine === normTitleNoThe + normArtistNoThe || normLine === normArtistNoThe + normTitleNoThe))
        ) {
          continue;
        }
      }

      // Strip 6-string / 4-string ASCII tablature lines
      if (isAsciiTabLine(trimmed)) {
        const prevIdx = kept.length - 1;
        // If a chord row sat right above a chord-voicing snapshot table (e.g. e|---0------2------0---|) before the song started, drop the redundant voicing label row; otherwise compact spacing
        if (prevIdx >= 0 && isPureChordRowForCleaner(kept[prevIdx])) {
          const looksLikeVoicingTable = !seenFirstSectionOrPair && /^(?:[eEbB]|[12])\s*\|(?:-{2,}\d{1,2}){2,}-{2,}\|?$/.test(trimmed);
          if (looksLikeVoicingTable) {
            kept.pop();
          } else if (/\s{6,}/.test(kept[prevIdx])) {
            kept[prevIdx] = kept[prevIdx].trim().replace(/\s{4,}/g, '   ');
          }
        }
        continue;
      }

      // Strip URLs, chord fingering legends (2x222x), Tuning/Capo/Strumming/Tabbed-by metadata lines
      if (isExtraneousMetaOrJunkLine(trimmed)) {
        continue;
      }

      const isSec = isSectionLineForCleaner(trimmed);
      const isChordRow = isPureChordRowForCleaner(trimmed);
      const prevKept = kept.length > 0 ? kept[kept.length - 1] : '';
      const prevWasChordRow = Boolean(prevKept.trim() && isPureChordRowForCleaner(prevKept));

      if (isSec || prevWasChordRow) {
        seenFirstSectionOrPair = true;
      }

      // Strip tabber instructional prose before the song begins (never touch a lyric line sitting beneath a chord row!)
      const noCh = trimmed.replace(/\[ch\](.*?)\[\/ch\]/gi, '$1');
      if (!prevWasChordRow && !isSec && !isChordRow && (!seenFirstSectionOrPair || CHATTER_KEYWORDS_RE.test(noCh))) {
        if (CHATTER_KEYWORDS_RE.test(noCh)) {
          continue;
        }
      }

      kept.push(line);
    }

    // 2. Strip leading contributor preamble prose paragraphs before the first real Section Header or Chord Line
    let startIdx = 0;
    while (startIdx < kept.length && !kept[startIdx].trim()) startIdx++;

    let firstMusicIdx = -1;
    for (let i = startIdx; i < Math.min(kept.length, startIdx + 20); i++) {
      const t = kept[i].trim();
      if (!t) continue;
      if (isSectionLineForCleaner(t) || isPureChordRowForCleaner(t) || isChordProLine(t)) {
        firstMusicIdx = i;
        break;
      }
    }
    if (firstMusicIdx > startIdx) {
      const preLines = kept.slice(startIdx, firstMusicIdx).filter(l => l.trim());
      // Only strip pre-music lines if they are multi-word prose notes/sentences (not a short sung pickup line right before chords)
      const hasBlankGapBeforeMusic = !kept[firstMusicIdx - 1]?.trim();
      const looksLikeChatter = preLines.every(l => {
        const s = l.trim().replace(/\[ch\](.*?)\[\/ch\]/gi, '$1');
        return s.length > 48 || /[.!:]$/.test(s) || /^(?:note|notes|intro\s+is|this\s+is|played\s+)/i.test(s) || CHATTER_KEYWORDS_RE.test(s);
      });
      if (looksLikeChatter && (hasBlankGapBeforeMusic || preLines.length >= 2)) {
        startIdx = firstMusicIdx;
      }
    }

    const sliced = cleanPipesFromChordLines(kept.slice(startIdx));

    // 3. Remove empty Section Headers (e.g. [Intro] or [Solo] that ONLY contained 6-string ASCII tab!)
    //    while KEEPING [Intro] / [Solo] if raw chords remain underneath!
    const withoutEmptySections = [];
    let idx = 0;
    while (idx < sliced.length) {
      const curTrim = sliced[idx].trim();
      if (isSectionLineForCleaner(curTrim)) {
        // Look ahead to next non-blank line
        let look = idx + 1;
        while (look < sliced.length && !sliced[look].trim()) look++;
        if (look >= sliced.length || isSectionLineForCleaner(sliced[look].trim())) {
          // Empty section! Skip this section header (and its trailing blank lines)
          idx = look;
          continue;
        }
        // Normalize bare "Verse 1" / "Chorus:" / "VERSE #1: [16 M]" into clean "[Verse 1]" / "[Chorus]" and skip blank lines directly under header
        const cleanLabel = normalizeSectionLabelForCleaner(curTrim);
        if (withoutEmptySections.length > 0 && withoutEmptySections[withoutEmptySections.length - 1] !== '') {
          withoutEmptySections.push('');
        }
        withoutEmptySections.push(`[${cleanLabel}]`);
        idx = look; // Tightly hug the first chord/lyric line directly under the section header (saves wasted blank lines!)
        continue;
      }
      withoutEmptySections.push(sliced[idx]);
      idx++;
    }

    // 4. Collapse 2+ consecutive blank lines into a single blank line & trim outer whitespace
    const finalLines = [];
    for (const ln of withoutEmptySections) {
      if (!ln.trim()) {
        if (finalLines.length > 0 && finalLines[finalLines.length - 1] !== '') {
          finalLines.push('');
        }
      } else {
        finalLines.push(ln);
      }
    }

    while (finalLines.length > 0 && finalLines[finalLines.length - 1] === '') {
      finalLines.pop();
    }

    const result = finalLines.join('\n').trim();
    // Safety net: never wipe out a song completely if a song was 100% instrumental ASCII tab with zero chords/lyrics
    return result || String(rawContent).replace(/\r\n/g, '\n').trim();
  }

  const ChordEngine = {
    NOTES_SHARP,
    NOTES_FLAT,
    COMMON_SONG_KEYS,
    isChordToken,
    transposeNote,
    transposeChord,
    shouldPreferFlats,
    computeConcertKey,
    extractStoredFingerings,
    detectPlayedKey,
    parseSongContent,
    getChordVoicings,
    renderChordSvg,
    getKeyChordPalette,
    contentToVisualLines,
    visualLinesToContent,
    parseUGHtml,
    parseChordieHtml,
    parseImportedJson,
    cleanStageChart,
    isUgPersonalTabUrl,
    isSupportedUgSongUrl,
    normalizeTransposeSteps,
    extractTransposeFromUrl,
    stripTransientTransposeFromUrl,
    decodeHtmlEntities,
    UG_CONSOLE_EXPORTER_SCRIPT,
    escapeHtml
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ChordEngine;
  }
  global.ChordEngine = ChordEngine;
})(typeof window !== 'undefined' ? window : globalThis);

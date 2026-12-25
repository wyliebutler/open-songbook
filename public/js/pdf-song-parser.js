// Songbook — In-Memory PDF Chord & Lyric Extractor
// Converts proportional-font (Word, Google Docs, Pages, UG Print) and monospace PDFs
// into transposable Songbook chord sheets in RAM — zero PDF files stored on disk.

(function (global) {
  'use strict';

  const getChordEngine = () =>
    (typeof module !== 'undefined' && module.exports && typeof require === 'function')
      ? require('./chord-engine.js')
      : global.ChordEngine;

  // Relative character widths for proportional sans-serif/serif fonts (Verdana, Arial, Calibri, Times)
  function charPropWeight(ch) {
    if (' ilIjtfr.,;:\'"!|()[]`'.includes(ch)) return 0.52;
    if ('mwMW@%'.includes(ch)) return 1.48;
    if (ch === '-') return 0.62;
    if (ch >= 'A' && ch <= 'Z') return 1.18;
    return 1.0;
  }

  const INLINE_PERF_CUE_TOKEN_RE = /^\(?(?:spoken|hold|stop|break|mute|once|nc|n\.c\.|tacit|tacet|ring|optional|riff|fill|pause)\)?$/i;

  function normalizeChordCandidate(tok) {
    return String(tok || '')
      .replace(/^[([{]+|[)\]}.,;]+$/g, '')
      .replace(/♯/g, '#')
      .replace(/♭/g, 'b')
      .replace(/Δ/g, 'maj7');
  }

  function formatChordRowToken(rawTok, CE) {
    const trimmed = String(rawTok || '').trim();
    if (!trimmed) return '';
    if (/^\([^()]+\)$/.test(trimmed) && INLINE_PERF_CUE_TOKEN_RE.test(trimmed)) {
      return trimmed;
    }
    if (/^N\.?C\.?$/i.test(trimmed)) {
      return 'N.C.';
    }
    const cleaned = normalizeChordCandidate(trimmed);
    return CE.isChordToken(cleaned) ? cleaned : trimmed;
  }

  function isChordLineItems(tokens, CE) {
    if (!tokens.length) return false;
    let chordCount = 0;
    let otherCount = 0;
    for (const t of tokens) {
      const raw = t.text.trim();
      if (!raw) continue;
      if (/^(\||\/|-|–|—|N\.?C\.?|\(?x\d+\)?|\(?\d+x\)?)$/i.test(raw)) continue;
      if (/^\([^()]+\)$/.test(raw) && INLINE_PERF_CUE_TOKEN_RE.test(raw)) continue;
      const cleaned = normalizeChordCandidate(raw);
      if (CE.isChordToken(cleaned)) {
        chordCount++;
      } else {
        otherCount++;
      }
    }
    return chordCount >= 1 && otherCount === 0;
  }

  const SECTION_CUE_RE = /^(?:verse|chorus|bridge|intro|introduction|outro|interlude|solo|guitar\s+solo|fiddle\s+solo|mandolin\s+solo|harmonica\s+solo|instrumental|[\w]+\s+instrumental|key\s+change|modulation|refrain|pre-?chorus|post-?chorus|tag|coda|ending|turnaround|vamp|break)(?:\s+\d+|\s*[:\-].*)?$/i;

  function isSectionHeaderLine(fullText) {
    const s = fullText.trim();
    if (!s || s.length > 46) return false;
    if (/^\[[^\]]+\]$/.test(s)) return true;
    const stripped = s.replace(/[:\-–—]+$/, '').trim();
    return SECTION_CUE_RE.test(stripped);
  }

  function romanToInt(r) {
    const map = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 };
    return map[String(r || '').toUpperCase()] || 0;
  }

  function parseHeaderMetadata(headerLine, fallbackFilename = '') {
    let raw = String(headerLine || '').replace(/\s+/g, ' ').trim();
    let capo = 0;
    let artist = '';
    let keyHint = '';

    // Detect explicit starting key hint in title, e.g. "(F -> G)", "(Key of D)", "[Key: Am]"
    const modKeyMatch = raw.match(/\(\s*([A-G](?:#|b)?m?)\s*(?:->|→|=>|to)\s*([A-G](?:#|b)?m?)\s*\)/);
    if (modKeyMatch) {
      keyHint = modKeyMatch[1];
    } else {
      const explicitKeyMatch = raw.match(/(?:\(|\[|-|–|—|\b)\s*key(?:\s+of)?\s*[:\-]?\s*([A-G](?:#|b)?m?)\b\s*(?:\)|\])?/i);
      if (explicitKeyMatch) {
        keyHint = explicitKeyMatch[1][0].toUpperCase() + explicitKeyMatch[1].slice(1);
      }
    }

    // Extract "Capo 2" / "Capo: 3rd fret" / "(Capo 3)" / "– Capo II"
    const capoMatch = raw.match(/(?:\s*[-–—(|•,]\s*|\s+|^)\bcapo\s*[:\-]?\s*(?:on\s*)?(?:the\s*)?(?:fret\s*)?(\d{1,2}|[IVX]{1,4})(?:st|nd|rd|th)?(?:\s*fret)?\b\s*\)?/i);
    if (capoMatch) {
      capo = parseInt(capoMatch[1], 10) || romanToInt(capoMatch[1]) || 0;
      raw = (raw.slice(0, capoMatch.index) + ' ' + raw.slice(capoMatch.index + capoMatch[0].length)).replace(/\s+/g, ' ').trim();
    }
    raw = raw.replace(/[-–—|•,]+\s*$/, '').trim();

    // Extract "<Title> [chords|tab] by <Artist>" (handles UG print/PDF headers like "Coward Of The County chords by Kenny Rogers")
    const byMatch = raw.match(/^(.+?)\s+by\s+([A-Z0-9][\w\s.'’&-]{1,55})$/i);
    if (byMatch) {
      raw = byMatch[1].trim();
      artist = byMatch[2].trim();
    } else {
      // Extract "<Title> - <Artist>" (ignoring modulation arrows like "(F -> G)")
      const dashMatch = raw.match(/^(.+?)\s+[-–—]\s+([A-Za-z][\w\s.'’&]{1,48})$/);
      if (dashMatch && !/->|→/.test(raw) && !/\b(key|major|minor|version|ver|capo|arr|trad)\b/i.test(dashMatch[2])) {
        raw = dashMatch[1].trim();
        artist = dashMatch[2].trim();
      }
    }

    // Strip trailing UG type descriptor from song title (e.g. "Coward Of The County chords" -> "Coward Of The County")
    raw = raw.replace(/\s+(?:ukulele\s+chords?|guitar\s+chords?|bass\s+tabs?|drum\s+tabs?|official\s+tabs?|chords?|tabs?)$/i, '').trim();

    let cleanFallback = String(fallbackFilename || '')
      .replace(/\.pdf$/i, '')
      .replace(/[_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // If filename itself had "Song - Artist.pdf" or "Capo N" and PDF had no header
    if (!raw && cleanFallback) {
      const fbParsed = parseHeaderMetadata(cleanFallback, '');
      return {
        title: fbParsed.title || 'Imported PDF Song',
        artist: fbParsed.artist,
        capo: fbParsed.capo,
        keyHint: fbParsed.keyHint
      };
    }

    const title = raw || cleanFallback || 'Imported PDF Song';
    return { title, artist, capo, keyHint };
  }

  // Merge adjacent non-whitespace kerning fragments (e.g. "F" + "#m7" with gap < 1.8pt)
  function mergeTightKerningSpans(sortedSpans) {
    const merged = [];
    for (const sp of sortedSpans) {
      const prev = merged[merged.length - 1];
      if (
        prev &&
        prev.str.trim() &&
        sp.str.trim() &&
        !prev.str.endsWith(' ') &&
        !sp.str.startsWith(' ')
      ) {
        const prevEnd = prev.x + (prev.w || 0);
        const gap = sp.x - prevEnd;
        const maxKern = Math.max(1.6, (prev.h || 12) * 0.13);
        if (gap >= -2 && gap <= maxKern) {
          prev.str += sp.str;
          prev.w = Math.max(prev.w, (sp.x + (sp.w || 0)) - prev.x);
          continue;
        }
      }
      merged.push({ ...sp });
    }
    return merged;
  }

  function buildLyricLineAndCharX(rawSpans) {
    const spans = mergeTightKerningSpans(rawSpans);
    let lyric = '';
    const charX = [];
    let prevEndX = null;

    const heights = spans.map(s => s.h).filter(h => h > 0);
    const lineH = heights.length ? heights.reduce((a, b) => a + b, 0) / heights.length : 12;
    const spanCharWidths = spans.filter(s => s.w > 0 && s.str.trim().length >= 2).map(s => s.w / s.str.length);
    const avgCharW = spanCharWidths.length
      ? spanCharWidths.reduce((a, b) => a + b, 0) / spanCharWidths.length
      : (lineH * 0.52);
    const estSpacePt = Math.max(lineH * 0.34, avgCharW * 0.82);

    for (const sp of spans) {
      const str = sp.str.replace(/\t/g, '    ');
      if (!str) continue;

      if (prevEndX !== null && str[0] !== ' ' && !lyric.endsWith(' ')) {
        const gap = sp.x - prevEndX;
        if (gap > estSpacePt * 0.45) {
          const numSpaces = gap > estSpacePt * 2.4 ? Math.min(8, Math.round(gap / estSpacePt)) : 1;
          for (let k = 0; k < numSpaces; k++) {
            charX.push(prevEndX + (gap * (k / numSpaces)));
            lyric += ' ';
          }
        }
      }

      const weights = Array.from(str).map(charPropWeight);
      const totalW = weights.reduce((a, b) => a + b, 0) || 1;
      const spanWidth = sp.w > 0 ? sp.w : str.length * (lineH * 0.55);

      let acc = 0;
      for (let i = 0; i < str.length; i++) {
        charX.push(sp.x + (acc / totalW) * spanWidth);
        acc += weights[i];
        lyric += str[i];
      }
      prevEndX = sp.x + spanWidth;
    }

    charX.push(prevEndX !== null ? prevEndX : 72);

    const trimmedRight = lyric.replace(/\s+$/, '');
    const finalCharX = charX.slice(0, trimmedRight.length + 1);
    return {
      lyric: trimmedRight,
      charX: finalCharX,
      startX: spans[0]?.x || 72,
      endX: prevEndX || 72,
      lineH
    };
  }

  function mapChordXToCol(chordX, lyricInfo, avgCharPt) {
    const { lyric, charX, startX } = lyricInfo;
    if (!lyric.length) {
      return Math.max(0, Math.round((chordX - startX) / avgCharPt));
    }
    if (chordX <= charX[0] + avgCharPt * 0.35) return 0;
    const endX = charX[lyric.length];
    if (chordX >= endX + avgCharPt * 0.4) {
      return lyric.length + Math.max(1, Math.round((chordX - endX) / avgCharPt));
    }
    let bestCol = 0;
    let bestDist = Infinity;
    for (let i = 0; i <= lyric.length; i++) {
      const cx = i < lyric.length ? (charX[i] * 0.7 + charX[i + 1] * 0.3) : charX[i];
      const d = Math.abs(chordX - cx);
      if (d < bestDist) {
        bestDist = d;
        bestCol = i;
      }
    }
    return bestCol;
  }

  function extractChordTokensFromSpans(rawSpans) {
    const spans = mergeTightKerningSpans(rawSpans);
    const tokens = [];
    for (const sp of spans) {
      const str = sp.str;
      if (!str || !str.trim()) continue;
      const weights = Array.from(str).map(charPropWeight);
      const totalW = weights.reduce((a, b) => a + b, 0) || 1;
      const spanW = sp.w > 0 ? sp.w : str.length * 7;

      const re = /\S+/g;
      let m;
      while ((m = re.exec(str)) !== null) {
        const idx = m.index;
        const beforeW = weights.slice(0, idx).reduce((a, b) => a + b, 0);
        const tokX = sp.x + (beforeW / totalW) * spanW;
        tokens.push({ text: m[0], x: tokX });
      }
    }
    return tokens;
  }

  function buildMonospaceChordRow(placedChords) {
    let row = '';
    for (const pc of placedChords) {
      const targetCol = Math.max(0, pc.col);
      // Guarantee at least 1 space separates adjacent chords so tightly spaced chords never merge (e.g. "Dm Bb F")
      if (row.length > 0 && row.length >= targetCol) {
        row += ' ';
      } else if (row.length < targetCol) {
        row += ' '.repeat(targetCol - row.length);
      }
      row += pc.text;
    }
    return row.trimEnd();
  }

  function parsePagesFromRawSpans(pagesRawSpans, filename = '') {
    const CE = getChordEngine();
    const pagesLines = [];

    for (let pIdx = 0; pIdx < pagesRawSpans.length; pIdx++) {
      const pageEntry = pagesRawSpans[pIdx] || {};
      const p = pageEntry.page || (pIdx + 1);
      const pageHeight = Number(pageEntry.pageHeight || 792);
      const rawSpans = Array.isArray(pageEntry.rawSpans) ? pageEntry.rawSpans.slice() : [];

      rawSpans.sort((a, b) => (b.y - a.y) || (a.x - b.x));

      const lines = [];
      for (const sp of rawSpans) {
        const prev = lines[lines.length - 1];
        const tol = prev ? Math.max(3.5, Math.min(prev.h, sp.h || prev.h) * 0.45) : 4;
        if (prev && Math.abs(sp.y - prev.y) <= tol) {
          prev.spans.push(sp);
          if (sp.h > prev.h) prev.h = sp.h;
        } else {
          lines.push({ y: sp.y, h: sp.h || 12, page: p, pageHeight, spans: [sp] });
        }
      }

      const cleanLines = [];
      for (const ln of lines) {
        ln.spans.sort((a, b) => a.x - b.x);
        const lyricInfo = buildLyricLineAndCharX(ln.spans);
        const text = lyricInfo.lyric.trim();
        if (!text) continue;
        if ((ln.y < 56 || ln.y > ln.pageHeight - 36) && /^(?:page\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(text)) continue;
        if (/^https?:\/\/(?:tabs\.|www\.)?ultimate-guitar\.com/i.test(text)) continue;

        const tokens = extractChordTokensFromSpans(ln.spans);
        const isChords = isChordLineItems(tokens, CE);
        cleanLines.push({
          ...ln,
          text,
          lyricInfo,
          tokens,
          isChords,
          isSection: !isChords && isSectionHeaderLine(text)
        });
      }

      if (cleanLines.length > 0) {
        pagesLines.push(cleanLines);
      }
    }

    if (pagesLines.length === 0) {
      throw new Error('No selectable text in PDF (looks like a scanned image rather than a text PDF)');
    }

    // Skip chord-diagram cover page if Page 1 only has a title line (e.g. Mele Kalikimaka!)
    let detectedHeader = null;
    if (pagesLines.length > 1 && pagesLines[0].length === 1 && !pagesLines[0][0].isChords) {
      detectedHeader = parseHeaderMetadata(pagesLines[0][0].text, filename);
      pagesLines.shift();
    }

    const firstPage = pagesLines[0];
    const bodyHeights = firstPage.slice(1).map(l => l.h).filter(Boolean);
    const medianBodyH = bodyHeights.length
      ? bodyHeights.slice().sort((a, b) => a - b)[Math.floor(bodyHeights.length / 2)]
      : 12;

    if (firstPage.length > 0) {
      const top = firstPage[0];
      const normTop = top.text.toLowerCase().replace(/[^a-z0-9]+/g, '');
      const normDetected = detectedHeader ? detectedHeader.title.toLowerCase().replace(/[^a-z0-9]+/g, '') : '';

      if (detectedHeader && normTop === normDetected) {
        firstPage.shift();
      } else if (!detectedHeader && !top.isChords && !top.isSection) {
        const nextIsChordOrLarger = firstPage[1] && (
          firstPage[1].isChords ||
          top.h > medianBodyH * 1.08 ||
          /\b(capo|by|chords?|tabs?)\b/i.test(top.text) ||
          /^(?:tuning|capo|difficulty|key|author|chords)\b/i.test(firstPage[1].text)
        );
        if (nextIsChordOrLarger) {
          detectedHeader = parseHeaderMetadata(top.text, filename);
          firstPage.shift();
        }
      }
    }

    // Scan leading metadata lines right below the title (handles UG PDF headers: "Tuning: E A D G B E", "Capo: 3rd fret", "Key: A", "by Artist")
    let scannedMetaLines = 0;
    while (firstPage.length > 0 && scannedMetaLines < 6 && !firstPage[0].isChords && !firstPage[0].isSection) {
      const subLine = firstPage[0].text.trim();
      if (/^(?:no\s+capo|capo\s*[:\-]?\s*(?:on\s*)?(?:the\s*)?(?:fret\s*)?(?:\d{1,2}|[IVX]{1,4})(?:st|nd|rd|th)?(?:\s*fret)?)\b/i.test(subLine)) {
        const subMeta = parseHeaderMetadata(`Song - ${subLine}`, '');
        if (!detectedHeader) detectedHeader = parseHeaderMetadata('', filename);
        if (!detectedHeader.capo && subMeta.capo) detectedHeader.capo = subMeta.capo;
        firstPage.shift();
        scannedMetaLines++;
        continue;
      }
      if (/^(?:tuning|difficulty|author|tabbed\s+by|strumming)\s*[:\-]/i.test(subLine)) {
        firstPage.shift();
        scannedMetaLines++;
        continue;
      }
      const keyLineMatch = subLine.match(/^(?:key|tonality)\s*[:\-]\s*([A-G](?:#|b)?m?)\b/i);
      if (keyLineMatch) {
        if (!detectedHeader) detectedHeader = parseHeaderMetadata('', filename);
        if (!detectedHeader.keyHint) {
          detectedHeader.keyHint = keyLineMatch[1][0].toUpperCase() + keyLineMatch[1].slice(1);
        }
        firstPage.shift();
        scannedMetaLines++;
        continue;
      }
      if (detectedHeader && !detectedHeader.artist && subLine.length <= 42 && /^by\s+/i.test(subLine)) {
        detectedHeader.artist = subLine.replace(/^by\s+/i, '').trim();
        firstPage.shift();
        scannedMetaLines++;
        continue;
      }
      break;
    }

    // Strip UG "CHORDS" diagram header block at top of Page 1 (e.g. CHORDS -> A D E E7 -> x xx -> 321 231 132 1 2 -> voicing ASCII tab)
    if (firstPage.length > 0 && /^(?:chords|chords\s+used)\s*:?$/i.test(firstPage[0].text.trim())) {
      firstPage.shift();
      while (firstPage.length > 0) {
        const cur = firstPage[0];
        const t = cur.text.trim();
        if (cur.isSection) break;
        // Diagram mute/open markers, grid lines, or fingering digit clusters ("321  231  132  1 2")
        if (/^[xXoO0-4|[\]+#\-_.\s]+$/.test(t)) {
          firstPage.shift();
          continue;
        }
        // ASCII tab lines inside CHORDS legend
        if (/^(?:[eEbBgGdDaA][#b]?|[1-6])\s*\|[-0-9hHpPbBrRsS/\\~xX|.\s]{4,}/.test(t)) {
          firstPage.shift();
          continue;
        }
        // Chord label row inside CHORDS legend (only stop if this chord row sits directly above a real lyric sentence!)
        if (cur.isChords) {
          const nxt = firstPage[1];
          const nxtText = nxt ? nxt.text.trim() : '';
          const nxtIsDiagramOrTab = !nxt ||
            nxt.isChords ||
            nxt.isSection ||
            /^[xXoO0-4|[\]+#\-_.\s]+$/.test(nxtText) ||
            /^(?:[eEbBgGdDaA][#b]?|[1-6])\s*\|[-0-9hHpPbBrRsS/\\~xX|.\s]{4,}/.test(nxtText) ||
            /^(?:no\s+capo|capo\b)/i.test(nxtText);
          if (nxtIsDiagramOrTab) {
            firstPage.shift();
            continue;
          }
        }
        // Also consume redundant "Capo 3rd Fret" line right below the CHORDS diagram block while capturing capo if not set yet
        if (/^capo\s*[:\-]?\s*(?:on\s*)?(?:fret\s*)?(\d{1,2}|[IVX]{1,4})(?:st|nd|rd|th)?(?:\s*fret)?$/i.test(t)) {
          const subMeta = parseHeaderMetadata(`Song - ${t}`, '');
          if (detectedHeader && !detectedHeader.capo && subMeta.capo) detectedHeader.capo = subMeta.capo;
          firstPage.shift();
          continue;
        }
        break;
      }
    }

    const meta = detectedHeader || parseHeaderMetadata('', filename);
    const normTitle = meta.title.toLowerCase().replace(/[^a-z0-9]+/g, '');

    const allYSteps = [];
    const charPts = [];
    let minLeftX = Infinity;

    for (const pLines of pagesLines) {
      for (let i = 0; i < pLines.length; i++) {
        const ln = pLines[i];
        if (ln.lyricInfo.startX < minLeftX) minLeftX = ln.lyricInfo.startX;
        if (!ln.isChords && ln.lyricInfo.lyric.length >= 12) {
          const w = ln.lyricInfo.endX - ln.lyricInfo.startX;
          if (w > 40) charPts.push(w / ln.lyricInfo.lyric.length);
        }
        if (i > 0) {
          const dy = pLines[i - 1].y - ln.y;
          if (dy > 4 && dy < 80) allYSteps.push(dy);
        }
      }
    }

    if (!Number.isFinite(minLeftX)) minLeftX = 72;
    allYSteps.sort((a, b) => a - b);
    charPts.sort((a, b) => a - b);
    const medianStep = allYSteps.length ? allYSteps[Math.floor(allYSteps.length / 2)] : 16;
    const avgCharPt = charPts.length ? charPts[Math.floor(charPts.length / 2)] : 7.0;

    const outLines = [];
    for (let pIdx = 0; pIdx < pagesLines.length; pIdx++) {
      const pLines = pagesLines[pIdx];
      if (pIdx > 0 && outLines.length > 0 && outLines[outLines.length - 1] !== '') {
        outLines.push('');
      }

      let i = 0;
      while (i < pLines.length) {
        const ln = pLines[i];

        if (i === 0 && pIdx > 0 && !ln.isChords && ln.text.toLowerCase().replace(/[^a-z0-9]+/g, '') === normTitle) {
          i++;
          continue;
        }

        if (i > 0) {
          const prevLn = pLines[i - 1];
          const gap = prevLn.y - ln.y;
          if (gap > medianStep * 1.55 && outLines[outLines.length - 1] !== '') {
            outLines.push('');
          }
        }

        if (ln.isSection) {
          const cleanSec = ln.text.replace(/^\[|\]$/g, '').replace(/[:\-–—]+$/, '').trim();
          if (outLines.length > 0 && outLines[outLines.length - 1] !== '') outLines.push('');
          outLines.push(`[${cleanSec}]`);
          i++;
          continue;
        }

        if (ln.isChords) {
          const next = pLines[i + 1];
          const nextGap = next ? (ln.y - next.y) : Infinity;
          if (next && !next.isChords && !next.isSection && nextGap <= medianStep * 1.65) {
            const placed = ln.tokens.map(t => ({
              text: formatChordRowToken(t.text, CE),
              col: mapChordXToCol(t.x, next.lyricInfo, avgCharPt)
            }));
            outLines.push(buildMonospaceChordRow(placed));
            outLines.push(next.lyricInfo.lyric);
            i += 2;
            continue;
          } else {
            const placed = ln.tokens.map(t => ({
              text: formatChordRowToken(t.text, CE),
              col: Math.max(0, Math.round((t.x - minLeftX) / (avgCharPt * 1.15)))
            }));
            outLines.push(buildMonospaceChordRow(placed));
            i++;
            continue;
          }
        }

        outLines.push(ln.lyricInfo.lyric);
        i++;
      }
    }

    const rawJoined = outLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const content = CE.cleanStageChart
      ? CE.cleanStageChart(rawJoined, { title: meta.title, artist: meta.artist })
      : rawJoined;
    if (!content) {
      throw new Error('PDF contained no lyrics or chords');
    }

    // Detect starting played key: honor explicit key hint (e.g. "(F -> G)"), or detect from pre-modulation opening section
    const preKeyChangeContent = content.split(/\[(?:key\s+change|modulation)\]/i)[0] || content;
    const openingStanzas = preKeyChangeContent.split(/\n\n+/).slice(0, 2).join('\n\n') || preKeyChangeContent;
    const original_key = meta.keyHint || CE.detectPlayedKey(openingStanzas, '', meta.capo) || CE.detectPlayedKey(content, '', meta.capo);

    return {
      title: meta.title,
      artist: meta.artist,
      original_key,
      capo: meta.capo,
      content,
      tags: ['PDF Import']
    };
  }

  async function parsePdfWithEngine(pdfjsLib, pdfBytes, filename = '') {
    const data = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);
    const loadingTask = pdfjsLib.getDocument({
      data,
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0
    });

    const doc = await loadingTask.promise;
    try {
      if (doc.numPages > 24) {
        throw new Error(`PDF has ${doc.numPages} pages (max 24 pages per chord sheet)`);
      }
      const pagesRawSpans = [];
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const viewport = page.getViewport({ scale: 1 });
        if (viewport.width > 2000 || viewport.height > 2800) {
          try { page.cleanup(); } catch {}
          throw new Error('PDF page dimensions exceed maximum supported sheet size');
        }
        const tc = await page.getTextContent();
        try { page.cleanup(); } catch {}

        const rawSpans = [];
        const maxItems = Math.min(tc.items.length, 15000);
        for (let idx = 0; idx < maxItems; idx++) {
          const it = tc.items[idx];
          if (!it || typeof it.str !== 'string' || it.str.length === 0) continue;
          const x = Number(it.transform?.[4] || 0);
          const y = Number(it.transform?.[5] || 0);
          const h = Number(it.height || Math.abs(it.transform?.[3] || 0) || 12);
          const w = Number(it.width || 0);
          rawSpans.push({ str: it.str, x, y, w, h });
        }
        pagesRawSpans.push({ page: p, pageHeight: viewport.height, rawSpans });
      }
      return parsePagesFromRawSpans(pagesRawSpans, filename);
    } finally {
      try { await loadingTask.destroy(); } catch {}
    }
  }

  // Lazy-loaded browser pdf.js singleton (only loaded when user actually picks a .pdf file!)
  let browserPdfJsPromise = null;
  async function loadBrowserPdfJs() {
    if (!browserPdfJsPromise) {
      browserPdfJsPromise = import('/vendor/pdfjs/pdf.min.mjs')
        .then((mod) => {
          mod.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
          return mod;
        })
        .catch((err) => {
          browserPdfJsPromise = null;
          throw err;
        });
    }
    return browserPdfJsPromise;
  }

  async function parsePdfFileInBrowser(file) {
    const pdfjsLib = await loadBrowserPdfJs();
    const arrayBuf = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);
    return parsePdfWithEngine(pdfjsLib, bytes, file.name);
  }

  const PdfSongParser = {
    parsePdfWithEngine,
    parsePagesFromRawSpans,
    parsePdfFileInBrowser,
    parseHeaderMetadata
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PdfSongParser;
  }
  global.PdfSongParser = PdfSongParser;
})(typeof window !== 'undefined' ? window : globalThis);

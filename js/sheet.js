// Læser et akkordark og laver en tidslinje i slag. Ren logik uden DOM.
import { parseChord } from './music.js';

const SECTION_WORDS = /^(intro|vers|verse|omkvæd|refræn|chorus|bro|bridge|solo|mellemspil|interlude|outro|slut|riff|stykke|pre-?chorus|optakt|c-stykke|b-stykke)\s*\d*\s*(?:[x×]\s*(\d))?\s*:?$/i;
const TAB_RE = /^\s*(?:[A-Ga-g][#b]?)?\s*[|:][-\d\shpbrtsvxXPM~\/\\|()<>^.*=:]*-{2,}[-\d\shpbrtsvxXPM~\/\\|()<>^.*=:]*(?:[x×]\d+)?\s*$/;
const REPEAT_RE = /^(?:[x×](\d{1,2})|(\d{1,2})[x×])$/;

const capitalise = (t) => t[0].toUpperCase() + t.slice(1);

function chordToken(raw, loose) {
  const timed = /^(.+):(\d{1,2})$/.exec(raw);
  const body = timed ? timed[1] : raw;
  const chord = parseChord(body) || (loose ? parseChord(capitalise(body)) : null);
  if (chord) return { chord, beats: timed ? Number(timed[2]) : null };
  if (/^(n\.?c\.?)$/i.test(body)) return { chord: null, silent: true, beats: timed ? Number(timed[2]) : null };
  return null;
}

// Er linjen udelukkende akkorder/taktstreger? Giver tokens eller null.
function chordLine(line) {
  const parts = [...line.matchAll(/\|+:?|:\|+|[^\s|]+/g)].map((m) => ({ t: m[0], col: m.index }));
  if (!parts.length) return null;
  const words = parts.filter((p) => !/^[|:]+$/.test(p.t) && !/^[-–.%/]$/.test(p.t) && !REPEAT_RE.test(p.t));
  if (!words.length && !parts.some((p) => p.t.includes('%'))) return null;
  const loose = words.length > 1 || parts.some((p) => p.t.includes('|'));
  const out = [];
  for (const p of parts) {
    if (/^[|:]+$/.test(p.t)) { out.push({ bar: true }); continue; }
    if (/^[-–]$/.test(p.t)) continue;
    const rep = REPEAT_RE.exec(p.t);
    if (rep) { out.push({ repeat: Number(rep[1] || rep[2]) }); continue; }
    if (p.t === '%') { out.push({ same: true }); continue; }
    if (p.t === '.' || p.t === '/') { out.push({ hold: true }); continue; }
    const c = chordToken(p.t, loose);
    if (!c) return null;
    out.push({ ...c, col: p.col });
  }
  return out;
}

function toBars(tokens, bpb, ctx) {
  const hasBars = tokens.some((t) => t.bar);
  const repeat = tokens.find((t) => t.repeat)?.repeat || 1;
  const groups = [];
  if (hasBars) {
    let cur = [];
    for (const t of tokens) {
      if (t.bar) { if (cur.length) groups.push(cur); cur = []; } else if (!t.repeat) cur.push(t);
    }
    if (cur.length) groups.push(cur);
  } else {
    for (const t of tokens) if (!t.repeat) groups.push([t]);
  }
  const bars = groups.map((g) => {
    if (g.length === 1 && g[0].same) return { segs: (ctx.lastBar || [{ chord: null, beats: bpb }]).map((s) => ({ ...s })), same: true };
    const fixed = g.reduce((s, t) => s + (t.beats || 0), 0);
    const open = g.filter((t) => !t.beats).length;
    const share = open ? Math.max(0.5, (bpb - fixed) / open) : 0;
    const segs = [];
    for (const t of g) {
      const beats = t.beats || share;
      if (t.hold) {
        if (segs.length) segs[segs.length - 1].beats += beats;
        else segs.push({ chord: ctx.last || null, beats, tie: true });
        continue;
      }
      segs.push({ chord: t.chord || null, silent: !!t.silent, beats });
      ctx.last = t.chord || null;
    }
    ctx.lastBar = segs;
    return { segs };
  });
  return { bars, repeat };
}

function lyricFromPair(tokens, chordsRaw, text, bpb, ctx) {
  const chords = tokens.filter((t) => 'col' in t);
  const segs = [];
  if (chords[0].col > 0) {
    const lead = text.slice(0, chords[0].col);
    if (lead.trim()) segs.push({ chord: null, text: lead, beats: 0 });
  }
  chords.forEach((c, i) => {
    const end = i + 1 < chords.length ? chords[i + 1].col : undefined;
    segs.push({ chord: c.chord, text: text.slice(c.col, end), beats: c.beats || bpb });
    ctx.last = c.chord;
  });
  return { type: 'lyric', segs, repeat: tokens.find((t) => t.repeat)?.repeat || 1 };
}

function lyricFromInline(line, bpb, ctx) {
  const segs = [];
  const re = /\[([^\]]+)\]/g;
  let at = 0;
  let open = null;
  let m;
  while ((m = re.exec(line))) {
    const c = chordToken(m[1].trim(), true);
    if (!c) continue;
    const before = line.slice(at, m.index);
    if (open) open.text = before;
    else if (before.trim()) segs.push({ chord: null, text: before, beats: 0 });
    open = { chord: c.chord, text: '', beats: c.beats || bpb };
    ctx.last = c.chord;
    segs.push(open);
    at = m.index + m[0].length;
  }
  if (!open) return null;
  open.text = line.slice(at);
  return { type: 'lyric', segs, repeat: 1 };
}

function tabBlock(rows) {
  let repeat = 1;
  const strings = rows.map((r) => {
    const rep = /[x×](\d+)\s*$/.exec(r);
    if (rep) { repeat = Number(rep[1]); r = r.slice(0, rep.index); }
    const m = /^\s*([A-Ga-g][#b]?)?\s*[|:]?/.exec(r);
    return { name: m[1] || '', body: r.slice(m[0].length).replace(/\s+$/, '') };
  });
  // Del i takter ved taktstreger, der går gennem alle strenge.
  const len = Math.max(...strings.map((s) => s.body.length));
  strings.forEach((s) => { s.body = s.body.padEnd(len, s.body.endsWith('|') ? ' ' : '-'); });
  const bars = [];
  let start = 0;
  for (let i = 0; i <= len; i++) {
    const isBar = i === len || strings.every((s) => s.body[i] === '|');
    if (!isBar) continue;
    const slice = strings.map((s) => s.body.slice(start, i));
    if (slice.some((t) => /[-\d]/.test(t))) bars.push(slice);
    start = i + 1;
  }
  return { type: 'tab', names: strings.map((s) => s.name), bars, repeat };
}

// Flytter båndnumre i tab. Bevarer den lodrette flugt, også når 9 bliver til 11.
export function shiftTab(bars, semis) {
  if (!semis) return { bars, ok: true };
  const all = bars.flat().flatMap((t) => (t.match(/\d+/g) || []).map(Number));
  if (!all.length) return { bars, ok: true };
  let by = semis;
  if (Math.min(...all) + by < 0) by += 12;
  if (Math.max(...all) + by > 22) by -= 12;
  if (Math.min(...all) + by < 0) return { bars, ok: false };
  const moved = bars.map((rows) => {
    const len = Math.max(...rows.map((r) => r.length));
    const out = rows.map(() => '');
    let i = 0;
    while (i < len) {
      const cells = rows.map((r) => (/\d/.test(r[i] || '') ? /^\d+/.exec(r.slice(i))[0] : null));
      if (!cells.some(Boolean)) {
        rows.forEach((r, k) => { out[k] += r[i] ?? '-'; });
        i += 1;
        continue;
      }
      const oldW = Math.max(...cells.map((c) => (c ? c.length : 0)));
      const next = cells.map((c) => (c ? String(Number(c) + by) : null));
      const newW = Math.max(oldW, ...next.map((c) => (c ? c.length : 0)));
      rows.forEach((r, k) => {
        const raw = next[k] ?? (r.slice(i, i + oldW) || '-');
        out[k] += raw.padEnd(newW, '-');
      });
      i += oldW;
    }
    return out;
  });
  return { bars: moved, ok: true };
}

const baseName = (n) => n.toLowerCase().replace(/\s*\d+\s*$/, '').trim();

export function parseSheet(text, bpb = 4) {
  const rows = String(text || '').replace(/\r/g, '').replace(/\t/g, '    ').split('\n');
  const sections = [];
  const ctx = { last: null, lastBar: null };
  let sec = null;
  const open = (name, repeat = 1) => { sec = { name, repeat, lines: [] }; sections.push(sec); };
  const push = (line) => { if (!sec) open(''); sec.lines.push(line); };

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i].replace(/\s+$/, '');
    const line = raw.trim();
    if (!line) continue;
    if (/^\/\//.test(line)) { push({ type: 'note', text: line.slice(2).trim() }); continue; }
    const directive = /^\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}$/i.exec(line);
    if (directive) {
      if (/^(c|comment)$/i.test(directive[1]) && directive[2]) push({ type: 'note', text: directive[2] });
      continue;
    }
    const head = /^\[([^\]]+)\]\s*(?:[x×](\d))?$/.exec(line);
    if (head && !chordToken(head[1].trim(), false)) {
      const rep = /^(.*?)\s*[x×]\s*(\d)$/.exec(head[1].trim());
      open(rep ? rep[1] : head[1].trim(), Number(head[2] || (rep && rep[2]) || 1));
      continue;
    }
    const word = SECTION_WORDS.exec(line);
    if (word) { open(line.replace(/\s*[x×]\s*\d\s*:?$/, '').replace(/:$/, '').trim(), Number(word[2] || 1)); continue; }

    if (TAB_RE.test(raw)) {
      const block = [raw];
      while (i + 1 < rows.length && block.length < 8 && TAB_RE.test(rows[i + 1])) block.push(rows[++i]);
      push(tabBlock(block));
      continue;
    }
    const tokens = chordLine(raw);
    if (tokens) {
      const next = rows[i + 1] ?? '';
      const nextIsText = next.trim() && !/^\s*(\[|\/\/|\{)/.test(next) && !SECTION_WORDS.test(next.trim())
        && !TAB_RE.test(next) && !chordLine(next);
      const barred = tokens.some((t) => t.bar || t.same || t.hold);
      if (nextIsText && !barred) {
        push(lyricFromPair(tokens, raw, next.replace(/\s+$/, ''), bpb, ctx));
        i += 1;
      } else {
        const line2 = { type: 'bars', ...toBars(tokens, bpb, ctx) };
        if (nextIsText) { line2.cue = next.trim(); i += 1; }
        push(line2);
      }
      continue;
    }
    const inline = lyricFromInline(raw, bpb, ctx);
    if (inline) { push(inline); continue; }
    push({ type: 'lyric', segs: [{ chord: ctx.last, text: line, beats: bpb * 2, tie: true }], repeat: 1 });
  }

  // En tom del med et navn, der er brugt før, genbruger den tidligere del.
  sections.forEach((s, i) => {
    if (s.lines.length || !s.name) return;
    const before = sections.slice(0, i).filter((x) => x.lines.length);
    const same = before.findLast((x) => x.name.toLowerCase() === s.name.toLowerCase())
      || before.find((x) => baseName(x.name) === baseName(s.name));
    if (same) { s.lines = structuredClone(same.lines); s.reused = true; }
  });

  return buildTimeline(sections.filter((s) => s.lines.length || s.name), bpb);
}

function buildTimeline(sections, bpb) {
  const events = [];
  let beat = 0;
  let segId = 0;
  for (const s of sections) for (const l of s.lines) {
    const segs = l.type === 'lyric' ? l.segs : l.type === 'bars' ? l.bars.flatMap((b) => b.segs) : l.type === 'tab' ? l.bars.map((rows) => ({ rows })) : [];
    if (l.type === 'tab') l.segs = segs;
    segs.forEach((g) => { g.id = segId++; if (l.type === 'tab') { g.beats = bpb; g.chord = null; g.tab = true; } });
    l.flat = segs;
  }
  sections.forEach((s, si) => {
    s.start = beat;
    for (let r = 0; r < s.repeat; r++) {
      for (const l of s.lines) {
        for (let k = 0; k < (l.repeat || 1); k++) {
          for (const g of l.flat || []) {
            if (!g.beats) continue;
            events.push({ beat, dur: g.beats, chord: g.chord, seg: g.id, sec: si, tie: !!g.tie, pass: k + 1, passes: l.repeat || 1, round: r + 1, rounds: s.repeat });
            if (g.beat === undefined) g.beat = beat;
            beat += g.beats;
          }
        }
      }
    }
    s.end = beat;
  });
  return { sections, events, total: beat, bpb };
}

export function eventAt(sheet, beat) {
  const { events } = sheet;
  if (!events.length) return null;
  let lo = 0;
  let hi = events.length - 1;
  if (beat < events[0].beat) return events[0];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (events[mid].beat <= beat) lo = mid; else hi = mid - 1;
  }
  return events[lo];
}

export function nextChord(sheet, beat) {
  const now = eventAt(sheet, beat);
  if (!now) return null;
  const from = sheet.events.indexOf(now);
  for (let i = from + 1; i < sheet.events.length; i++) {
    const c = sheet.events[i].chord;
    if (c && c.text !== now.chord?.text) return sheet.events[i];
  }
  return null;
}

export const chordList = (sheet) => sheet.events.map((e) => ({ chord: e.chord, beats: e.dur }));

// Læser titel og kunstner ud af selve linkets tekst. Der hentes intet fra siden.
export function songFromLink(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const nice = (s) => decodeURIComponent(s).replace(/[-_]+/g, ' ').trim().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
  if (/(^|\.)ultimate-guitar\.com$/.test(u.hostname)) {
    const m = /^\/tab\/([^/]+)\/(.+?)(?:-(?:chords|tabs|bass|ukulele|official|pro|power|drums|video))?-\d+\/?$/.exec(u.pathname);
    if (m) return { url: u.href, artist: nice(m[1]), title: nice(m[2]) };
  }
  return { url: u.href };
}

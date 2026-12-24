// Guitar- og klavergreb samt tegning af gribebræt og tangenter.
import { intervals, mod12, parseChord } from './music.js';

export const TUNING = [4, 9, 2, 7, 11, 4]; // E A D G B E

const OPEN = {
  C: 'x32010', C7: 'x32310', Cmaj7: 'x32000', Cadd9: 'x32030', 'C/G': '332010', 'C/E': '032010', 'C/B': 'x22010',
  D: 'xx0232', Dm: 'xx0231', D7: 'xx0212', Dm7: 'xx0211', Dmaj7: 'xx0222', Dsus2: 'xx0230', Dsus4: 'xx0233', 'D/F#': '2x0232', 'D/A': 'x00232',
  E: '022100', Em: '022000', E7: '020100', Em7: '022030', Emaj7: '021100', Esus4: '022200', 'E/G#': '4x2400',
  F: '133211', Fmaj7: 'xx3210', 'F/C': 'x33211', 'F/A': 'x03211',
  G: '320003', G7: '320001', Gmaj7: '320002', G6: '320000', Gsus4: '3x0013', 'G/B': 'x20003',
  A: 'x02220', Am: 'x02210', A7: 'x02020', Am7: 'x02010', Amaj7: 'x02120', Asus2: 'x02200', Asus4: 'x02230', A7sus4: 'x02030', 'Am/G': '3x2210', 'A/C#': 'x42220', 'A/E': '002220',
  B7: 'x21202', Bm7: 'x20202',
};
// Flytbare greb. Tal er bånd i forhold til grundtonen; null er stum streng.
const x = null;
const E_SHAPE = {
  maj: [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0], maj7: [0, x, 1, 1, 0, x],
  sus4: [0, 2, 2, 2, 0, 0], '7sus4': [0, 2, 0, 2, 0, 0], 5: [0, 2, 2, x, x, x],
};
const A_SHAPE = {
  maj: [x, 0, 2, 2, 2, 0], m: [x, 0, 2, 2, 1, 0], 7: [x, 0, 2, 0, 2, 0], m7: [x, 0, 2, 0, 1, 0], maj7: [x, 0, 2, 1, 2, 0],
  sus2: [x, 0, 2, 2, 0, 0], sus4: [x, 0, 2, 2, 3, 0], '7sus4': [x, 0, 2, 0, 3, 0], 5: [x, 0, 2, 2, x, x],
  dim: [x, 0, 1, 2, 1, x], dim7: [x, 0, 1, 2, 1, 2], m7b5: [x, 0, 1, 0, 1, x], aug: [x, 0, 3, 2, 2, 1],
  6: [x, 0, 2, 2, 2, 2], m6: [x, 0, 2, 2, 1, 2], add9: [x, 0, 2, 4, 2, 0], 9: [x, 0, -1, 0, 0, 0],
  m9: [x, 0, -2, 0, 0, x], maj9: [x, 0, -1, 1, 0, x], mmaj7: [x, 0, 2, 1, 1, 0],
};

// Oversætter en akkordtype til nærmeste greb, vi kan tegne.
export function family(quality) {
  const iv = intervals(quality);
  const has = (n) => iv.includes(n);
  const exact = iv.join();
  const table = {
    '0,4,7': 'maj', '0,3,7': 'm', '0,4,7,10': '7', '0,3,7,10': 'm7', '0,4,7,11': 'maj7', '0,2,7': 'sus2', '0,5,7': 'sus4',
    '0,5,7,10': '7sus4', '0,7': '5', '0,3,6': 'dim', '0,3,6,9': 'dim7', '0,3,6,10': 'm7b5', '0,4,8': 'aug', '0,4,7,9': '6',
    '0,3,7,9': 'm6', '0,2,4,7': 'add9', '0,2,4,7,10': '9', '0,2,3,7,10': 'm9', '0,2,4,7,11': 'maj9', '0,3,7,11': 'mmaj7',
  };
  if (table[exact]) return { id: table[exact], exact: true };
  const minor = has(3) && !has(4);
  if (!has(3) && !has(4)) return { id: has(10) ? '7sus4' : has(2) ? 'sus2' : 'sus4', exact: false };
  if (has(6) && !has(7) && minor) return { id: has(10) ? 'm7b5' : 'dim', exact: false };
  if (has(8) && !has(7)) return { id: 'aug', exact: false };
  if (has(11)) return { id: minor ? 'mmaj7' : 'maj7', exact: false };
  if (has(10)) return { id: minor ? 'm7' : '7', exact: false };
  return { id: minor ? 'm' : 'maj', exact: false };
}

export function guitarShape(name) {
  const chord = parseChord(name);
  if (!chord) return null;
  const sharp = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
  const lookup = OPEN[name];
  if (lookup) return finish([...lookup].map((c) => (c === 'x' ? null : Number(c))), true, chord);
  const base = name.split('/')[0];
  const fam = family(chord.quality);
  const suffix = fam.id === 'maj' ? '' : fam.id;
  const letter = /^[A-G][#b]?/.exec(base)[0];
  const open = OPEN[(sharp[letter] || letter) + suffix];
  if (open) return finish([...open].map((c) => (c === 'x' ? null : Number(c))), fam.exact, chord);
  const options = [];
  const e = E_SHAPE[fam.id];
  const a = A_SHAPE[fam.id];
  const rootE = mod12(chord.root - 4);
  const rootA = mod12(chord.root - 9);
  const place = (tpl, r) => {
    const min = Math.min(...tpl.filter((v) => v !== null));
    const at = r + min < 0 ? r + 12 : r;
    return tpl.map((v) => (v === null ? null : v + at));
  };
  if (e) options.push(place(e, rootE));
  if (a) options.push(place(a, rootA));
  const reach = (f) => Math.max(...f.filter((v) => v !== null));
  options.sort((p, q) => reach(p) - reach(q));
  return finish(options[0], fam.exact, chord);
}

function finish(frets, exact, chord) {
  const sounding = frets.findIndex((f) => f !== null);
  const bass = mod12(TUNING[sounding] + frets[sounding]);
  const wanted = chord.bass ?? chord.root;
  return { frets, exact, bassMissing: bass !== wanted };
}

const svg = (w, h, body, cls, label) => `<svg viewBox="0 0 ${w} ${h}" class="${cls}" role="img" aria-label="${label}">${body}</svg>`;

export function guitarSvg(shape) {
  const { frets } = shape;
  const used = frets.filter((f) => f > 0);
  const max = Math.max(4, ...used);
  const base = max <= 4 ? 1 : Math.min(...used);
  const X = (s) => 14 + s * 13;
  const Y = (f) => 18 + f * 16;
  const rows = Math.max(4, max - base + 1);
  let b = '';
  for (let s = 0; s < 6; s++) b += `<line x1="${X(s)}" y1="${Y(0)}" x2="${X(s)}" y2="${Y(rows)}" class="g-line"/>`;
  for (let f = 0; f <= rows; f++) b += `<line x1="${X(0)}" y1="${Y(f)}" x2="${X(5)}" y2="${Y(f)}" class="${f === 0 && base === 1 ? 'g-nut' : 'g-line'}"/>`;
  if (base > 1) b += `<text x="${X(5) + 7}" y="${Y(0) + 12}" class="g-num">${base}</text>`;
  // Barré: samme laveste bånd på mindst to strenge, uden åbne strenge imellem.
  const low = Math.min(...used);
  const at = frets.map((f, i) => (f === low ? i : -1)).filter((i) => i >= 0);
  const span = frets.slice(at[0], at[at.length - 1] + 1);
  if (used.length > 3 && at.length >= 2 && !span.includes(0) && (frets.filter((f) => f > 0).length > 4 || at.length > 2)) {
    b += `<rect x="${X(at[0]) - 5}" y="${Y(low - base) + 3.5}" width="${X(at[at.length - 1]) - X(at[0]) + 10}" height="10" rx="5" class="g-dot"/>`;
  }
  frets.forEach((f, s) => {
    if (f === null) b += `<path d="M${X(s) - 3} 6l6 6m0 -6l-6 6" class="g-mark"/>`;
    else if (f === 0) b += `<circle cx="${X(s)}" cy="9" r="3" class="g-open"/>`;
    else b += `<circle cx="${X(s)}" cy="${Y(f - base) + 8.5}" r="5.2" class="g-dot"/>`;
  });
  const label = frets.map((f) => (f === null ? 'x' : f)).join(' ');
  return svg(96, Y(rows) + 4, b, 'diagram', `Guitargreb ${label}`);
}

const WHITE = [0, 2, 4, 5, 7, 9, 11];
const BLACK = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 };

// Tangenter over `octaves` oktaver. marks: Map(tangent-nummer -> klasse)
function keys(octaves, marks, cls, label) {
  const w = 14;
  let whites = '';
  let blacks = '';
  for (let o = 0; o < octaves; o++) {
    WHITE.forEach((pc, i) => {
      const n = o * 12 + pc;
      whites += `<rect x="${(o * 7 + i) * w + 1}" y="1" width="${w - 1}" height="56" rx="2" class="p-white ${marks.get(n) || ''}"/>`;
    });
    for (const pc of Object.keys(BLACK)) {
      const n = o * 12 + Number(pc);
      blacks += `<rect x="${(o * 7 + BLACK[pc] + 1) * w - 4}" y="1" width="8.5" height="34" rx="1.5" class="p-black ${marks.get(n) || ''}"/>`;
    }
  }
  return svg(octaves * 7 * w + 1, 58, whites + blacks, cls, label);
}

export function pianoSvg(chord) {
  const marks = new Map();
  const start = chord.root;
  for (const i of intervals(chord.quality)) if (start + i < 24) marks.set(start + i, i === 0 ? 'root' : 'tone');
  return keys(2, marks, 'diagram piano', 'Klavergreb');
}

export function pianoScaleSvg(scale, rootPc, chordTones) {
  const marks = new Map();
  for (let n = 0; n < 24; n++) {
    const pc = n % 12;
    if (chordTones.includes(pc)) marks.set(n, 'hot');
    else if (pc === rootPc) marks.set(n, 'root');
    else if (scale.includes(pc)) marks.set(n, 'tone');
  }
  return keys(2, marks, 'neck piano', 'Skala på klaver');
}

export function neckSvg(scale, rootPc, chordTones, names, fretCount = 12) {
  const FW = 30;
  const SH = 24;
  const X0 = 26;
  const Y0 = 14;
  let b = '';
  for (const f of [3, 5, 7, 9, 15]) if (f <= fretCount) b += `<circle cx="${X0 + (f - 0.5) * FW}" cy="${Y0 + 2.5 * SH}" r="4" class="n-inlay"/>`;
  if (fretCount >= 12) b += `<circle cx="${X0 + 11.5 * FW}" cy="${Y0 + 1.5 * SH}" r="4" class="n-inlay"/><circle cx="${X0 + 11.5 * FW}" cy="${Y0 + 3.5 * SH}" r="4" class="n-inlay"/>`;
  for (let f = 0; f <= fretCount; f++) b += `<line x1="${X0 + f * FW}" y1="${Y0}" x2="${X0 + f * FW}" y2="${Y0 + 5 * SH}" class="${f ? 'g-line' : 'g-nut'}"/>`;
  for (let s = 0; s < 6; s++) b += `<line x1="${X0}" y1="${Y0 + s * SH}" x2="${X0 + fretCount * FW}" y2="${Y0 + s * SH}" class="g-line"/>`;
  for (let s = 0; s < 6; s++) {
    for (let f = 0; f <= fretCount; f++) {
      const pc = mod12(TUNING[5 - s] + f);
      const hot = chordTones.includes(pc);
      if (!scale.includes(pc) && !hot) continue;
      const cx = f === 0 ? X0 - 13 : X0 + (f - 0.5) * FW;
      const cls = hot ? 'hot' : pc === rootPc ? 'root' : 'tone';
      b += `<g class="n-note ${cls}"><circle cx="${cx}" cy="${Y0 + s * SH}" r="10"/><text x="${cx}" y="${Y0 + s * SH + 3.8}">${names(pc)}</text></g>`;
    }
  }
  for (const f of [3, 5, 7, 9, 12]) if (f <= fretCount) b += `<text x="${X0 + (f - 0.5) * FW}" y="${Y0 + 5 * SH + 24}" class="g-num mid">${f}</text>`;
  return svg(X0 + fretCount * FW + 6, Y0 + 5 * SH + 30, b, 'neck', 'Skala på gribebræt');
}

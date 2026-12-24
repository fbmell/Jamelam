// Toner, akkorder, tonearter og skalaer. Ren logik uden DOM.

const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// Kvintrække: bruges til at vælge mellem fx Bb og A# ud fra tonearten.
const FIFTHS = ['Fb', 'Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#', 'E#', 'B#'];
const FIFTHS_C = 8;
const SIMPLE = { Fb: 'E', Cb: 'B', 'E#': 'F', 'B#': 'C' };
const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

export const mod12 = (n) => ((n % 12) + 12) % 12;

export function pcOf(name) {
  let pc = LETTER[name[0]];
  if (name[1] === '#') pc += 1;
  if (name[1] === 'b') pc -= 1;
  return mod12(pc);
}

const CHORD_RE = /^([A-G])([#b]?)((?:maj|min|dim|aug|sus|add|m|M|°|ø|\+|-)?(?:\d{1,2})?(?:(?:sus|add|maj|M|no|b|#|\+|-)\d{0,2}|\((?:sus|add|maj|no|b|#|\+|-|,|\d)+\))*)(?:\/([A-G])([#b]?))?$/;

export function parseChord(text) {
  const clean = String(text).replace(/♯/g, '#').replace(/♭/g, 'b').replace(/Δ/g, 'maj');
  const m = CHORD_RE.exec(clean);
  if (!m) return null;
  return {
    root: pcOf(m[1] + m[2]),
    quality: m[3] || '',
    bass: m[4] ? pcOf(m[4] + (m[5] || '')) : null,
    text: clean,
  };
}

// Intervaller over grundtonen for en akkordtype.
export function intervals(quality) {
  let q = quality.replace(/[()\s,]/g, '').replace(/^min/, 'm').replace(/^-/, 'm').replace(/M(?=\d|$)/, 'maj');
  const set = new Set([0]);
  let third = 4;
  let fifth = 7;
  if (/^5/.test(q)) return [0, 7];
  if (/^(dim|°)/.test(q)) {
    third = 3; fifth = 6;
    if (/7/.test(q)) set.add(9);
    q = q.replace(/^(dim|°)7?/, '');
  } else if (/^ø/.test(q)) {
    third = 3; fifth = 6; set.add(10);
    q = q.replace(/^ø7?/, '');
  } else if (/^(aug|\+(?!\d))/.test(q)) {
    fifth = 8;
    q = q.replace(/^(aug|\+)/, '');
  } else if (/^m(?!aj)/.test(q)) {
    third = 3;
    q = q.slice(1);
  }
  const sus = /sus(\d?)/.exec(q);
  if (sus) third = sus[1] === '2' ? 2 : 5;
  if (/no3/.test(q)) third = null;
  if (/[b-]5/.test(q)) fifth = 6;
  if (/[#+]5/.test(q)) fifth = 8;
  const add = /add(\d+)/.exec(q);
  const rest = q.replace(/add\d+/g, '').replace(/sus\d?/g, '').replace(/no\d/g, '').replace(/[b#+-]\d+/g, '');
  const isMaj7 = /maj/.test(rest);
  const num = parseInt((/\d+/.exec(rest) || ['0'])[0], 10);
  if (isMaj7) set.add(11);
  else if (num >= 7) set.add(10);
  if (num === 6) set.add(9);
  if (num === 9 || num === 13) set.add(2);
  if (num === 11) set.add(5);
  if (num === 13) set.add(9);
  if (/b9/.test(q)) set.add(1);
  if (/#9/.test(q)) set.add(3);
  if (/#11/.test(q)) set.add(6);
  if (/b13/.test(q)) set.add(8);
  if (add) set.add({ 2: 2, 4: 5, 6: 9, 9: 2, 11: 5, 13: 9 }[add[1]] ?? 2);
  if (third !== null) set.add(third);
  set.add(fifth);
  return [...set].sort((a, b) => a - b);
}

export function chordPcs(chord) {
  return intervals(chord.quality).map((i) => mod12(chord.root + i));
}

// ---- Tonearter -------------------------------------------------------------

export function parseKey(text) {
  const m = /^\s*([A-G][#b]?)\s*(m|min|mol)?\s*$/.exec(String(text || '').replace('♯', '#').replace('♭', 'b'));
  if (!m) return null;
  return { pc: pcOf(m[1]), minor: !!m[2] };
}

export function keyName(key) {
  return key.minor ? `${MINOR_NAMES[key.pc]}m` : MAJOR_NAMES[key.pc];
}

export function shiftKey(key, semis) {
  return { pc: mod12(key.pc + semis), minor: key.minor };
}

export function spell(pc, key) {
  const tonic = (key.minor ? MINOR_NAMES : MAJOR_NAMES)[key.pc];
  const at = FIFTHS.indexOf(tonic);
  for (let i = Math.max(0, at - 5); i <= Math.min(FIFTHS.length - 1, at + 6); i++) {
    if (pcOf(FIFTHS[i]) === pc) return SIMPLE[FIFTHS[i]] || FIFTHS[i];
  }
  return MAJOR_NAMES[pc];
}

// Skriver akkorden flyttet `semis` halvtoner. `key` er tonearten EFTER flytningen.
export function transposeChord(chord, semis, key) {
  if (!mod12(semis)) return chord.text;
  const root = spell(mod12(chord.root + semis), key);
  const bass = chord.bass === null ? '' : `/${spell(mod12(chord.bass + semis), key)}`;
  return root + chord.quality + bass;
}

const MAJOR_TRIADS = [[0, 4], [2, 3], [4, 3], [5, 4], [7, 4], [9, 3]];
const MINOR_TRIADS = [[0, 3], [3, 4], [5, 3], [7, 3], [7, 4], [8, 4], [10, 4]];

// Gætter tonearten ud fra akkorder: [{chord, beats}]
export function guessKey(list) {
  const items = list.filter((x) => x.chord);
  if (!items.length) return { pc: 0, minor: false };
  let best = null;
  for (let pc = 0; pc < 12; pc++) {
    for (const minor of [false, true]) {
      const table = minor ? MINOR_TRIADS : MAJOR_TRIADS;
      let score = 0;
      for (const { chord, beats } of items) {
        const iv = intervals(chord.quality);
        const third = iv.includes(3) && !iv.includes(4) ? 3 : 4;
        const rel = mod12(chord.root - pc);
        if (table.some(([r, t]) => r === rel && t === third)) score += beats;
        else if (table.some(([r]) => r === rel)) score += beats * 0.3;
        if (rel === 0 && third === (minor ? 3 : 4)) score += beats * 0.35;
      }
      const isTonic = (c) => c.root === pc && (intervals(c.quality).includes(3) && !intervals(c.quality).includes(4)) === minor;
      const total = items.reduce((s, x) => s + x.beats, 0);
      if (isTonic(items[0].chord)) score += total * 0.14;
      if (isTonic(items[items.length - 1].chord)) score += total * 0.16;
      if (!best || score > best.score + 1e-9) best = { score, pc, minor };
    }
  }
  return { pc: best.pc, minor: best.minor };
}

// Akkorder, der naturligt hører til tonearten.
export function diatonic(key) {
  const rows = key.minor
    ? [[0, 'm', 'i'], [3, '', 'III'], [5, 'm', 'iv'], [7, 'm', 'v'], [8, '', 'VI'], [10, '', 'VII']]
    : [[0, '', 'I'], [2, 'm', 'ii'], [4, 'm', 'iii'], [5, '', 'IV'], [7, '', 'V'], [9, 'm', 'vi']];
  return rows.map(([iv, q, roman]) => ({ name: spell(mod12(key.pc + iv), key) + q, roman }));
}

// ---- Skalaer ---------------------------------------------------------------

export const SCALES = {
  penta: { label: 'Pentaton', major: [0, 2, 4, 7, 9], minor: [0, 3, 5, 7, 10] },
  blues: { label: 'Blues', major: [0, 2, 3, 4, 7, 9], minor: [0, 3, 5, 6, 7, 10] },
  full: { label: 'Hele skalaen', major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] },
};

export function scalePcs(key, id) {
  return SCALES[id][key.minor ? 'minor' : 'major'].map((i) => mod12(key.pc + i));
}

// ---- Capo ------------------------------------------------------------------

const EASY = { C: 1, D: 1, E: 1, G: 1, A: 1, Am: 1, Em: 1, Dm: 1, F: 0.35, Bm: 0.3 };

// Finder den capo (0-7), der giver flest åbne greb. chords: [{chord, beats}] i klingende toneart 0.
export function bestCapo(list, transpose) {
  let best = { capo: 0, score: -1 };
  for (let capo = 0; capo <= 7; capo++) {
    let score = 0;
    let total = 0;
    for (const { chord, beats } of list) {
      if (!chord) continue;
      const iv = intervals(chord.quality);
      const name = MAJOR_NAMES[mod12(chord.root + transpose - capo)] + (iv.includes(3) && !iv.includes(4) ? 'm' : '');
      score += (EASY[name] || 0) * beats;
      total += beats;
    }
    score = total ? score / total - capo * 0.012 : 0;
    if (score > best.score + 1e-9) best = { capo, score };
  }
  return best.capo;
}

// Følger med i arket ved at lytte efter akkorder.
// Tempoet bærer positionen; lyden retter den. Ren logik uden DOM.
import { intervals, mod12 } from './music.js';

const HARMONICS = [[0, 1], [12, 0.5], [19, 0.35], [24, 0.25], [28, 0.16], [31, 0.12]];

function unit(v) {
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const c = v.map((a) => a - mean);
  const len = Math.hypot(...c) || 1;
  return c.map((a) => a / len);
}

// Forventet tonefordeling, når akkorden (flyttet `semis`) klinger.
export function chordTemplate(chord, semis = 0) {
  const v = new Array(12).fill(0);
  const add = (pc, w) => { for (const [h, a] of HARMONICS) v[mod12(pc + h)] += w * a; };
  for (const i of intervals(chord.quality)) add(chord.root + semis + i, i === 0 ? 1.25 : i === 10 || i === 11 ? 0.7 : 1);
  if (chord.bass !== null) add(chord.bass + semis, 0.8);
  return unit(v);
}

// Tonefordeling (12 tal) ud fra et spektrum med lineære styrker.
export class Chroma {
  constructor(sampleRate, fftSize) {
    this.map = [];
    const hz = sampleRate / fftSize;
    for (let k = Math.ceil(70 / hz); k <= Math.floor(1800 / hz); k++) {
      const midi = 69 + 12 * Math.log2((k * hz) / 440);
      const near = Math.round(midi);
      const off = midi - near;
      // Under ca. 130 Hz ligger halvtonerne tættere end opløsningen, så de tæller mindre.
      const w = Math.exp(-(off * off) / (2 * 0.2 * 0.2)) * (k * hz < 130 ? 0.5 : k * hz > 900 ? 0.5 : 1);
      if (w > 0.05) this.map.push([k, mod12(near), w]);
    }
  }

  read(mag) {
    const v = new Array(12).fill(0);
    let energy = 0;
    for (const [k, pc, w] of this.map) {
      const m = mag[k];
      energy += m * m;
      if (m > mag[k - 1] && m >= mag[k + 1]) v[pc] += Math.sqrt(m) * w; // kun toppe: støj og trommer fylder mindre
    }
    return { chroma: unit(v), energy: Math.sqrt(energy / this.map.length) };
  }
}

const CELL = 0.25; // slag pr. felt
const RATIOS = [0.86, 0.9, 0.94, 0.97, 1, 1.03, 1.06, 1.1, 1.14];

export class Follower {
  constructor(sheet, semis, startBeat, bpm) {
    this.sheet = sheet;
    this.n = Math.max(1, Math.round(sheet.total / CELL));
    const names = new Map();
    this.templates = [];
    this.cell = new Int16Array(this.n).fill(-1);
    for (const e of sheet.events) {
      let id = -1;
      if (e.chord) {
        id = names.get(e.chord.text) ?? -1;
        if (id < 0) { id = this.templates.length; names.set(e.chord.text, id); this.templates.push(chordTemplate(e.chord, semis)); }
      }
      for (let c = Math.round(e.beat / CELL); c < Math.round((e.beat + e.dur) / CELL) && c < this.n; c++) this.cell[c] = id;
    }
    this.starts = sheet.sections.map((s) => Math.round(s.start / CELL)).filter((c) => c < this.n);
    this.bpm = bpm;
    this.reset(startBeat);
  }

  get useful() { return this.templates.length > 1; }

  reset(beat, bpm = this.bpm) {
    this.bpm = bpm;
    this.p = RATIOS.map(() => new Float64Array(this.n));
    const at = beat / CELL;
    RATIOS.forEach((r, i) => {
      const wr = Math.exp(-((r - 1) ** 2) / (2 * 0.05 ** 2));
      for (let c = Math.max(0, Math.floor(at - 12)); c < Math.min(this.n, at + 12); c++) this.p[i][c] = wr * Math.exp(-((c - at) ** 2) / (2 * 3 ** 2));
    });
    this.normalise();
  }

  normalise() {
    let sum = 0;
    for (const row of this.p) for (let c = 0; c < this.n; c++) sum += row[c];
    if (!(sum > 0)) { for (const row of this.p) row.fill(1 / (this.n * this.p.length)); return; }
    for (const row of this.p) for (let c = 0; c < this.n; c++) row[c] /= sum;
  }

  // dt i sekunder. chroma er null, når der er stille.
  step(dt, chroma) {
    const { n } = this;
    const next = RATIOS.map(() => new Float64Array(n));
    RATIOS.forEach((r, i) => {
      const shift = (dt * this.bpm * r) / 60 / CELL;
      const whole = Math.floor(shift);
      const frac = shift - whole;
      const row = this.p[i];
      for (let c = 0; c < n; c++) {
        const v = row[c];
        if (v < 1e-12) continue;
        const a = Math.min(n - 1, c + whole);
        const b = Math.min(n - 1, c + whole + 1);
        next[i][a] += v * (1 - frac);
        next[i][b] += v * frac;
      }
    });
    // Tempoet kan glide lidt.
    const drift = Math.min(0.2, dt * 0.25);
    const mixed = next.map((row, i) => {
      const out = new Float64Array(n);
      const lo = next[Math.max(0, i - 1)];
      const hi = next[Math.min(next.length - 1, i + 1)];
      for (let c = 0; c < n; c++) out[c] = row[c] * (1 - drift) + (lo[c] + hi[c]) * drift * 0.5;
      return out;
    });
    // Lille chance for at bandet springer til en anden del.
    const jump = (0.0015 * dt) / Math.max(1, this.starts.length);
    const mid = RATIOS.indexOf(1);
    for (const s of this.starts) mixed[mid][s] += jump;
    if (chroma) {
      const sims = this.templates.map((t) => t.reduce((s, v, k) => s + v * chroma[k], 0));
      const best = Math.max(...sims, 0.0001);
      const mean = sims.reduce((a, b) => a + b, 0) / (sims.length || 1);
      const gain = 5.5 * Math.min(1, dt * 8);
      const like = sims.map((s) => Math.exp(gain * (s - best)));
      const none = Math.exp(gain * (mean - best));
      for (const row of mixed) for (let c = 0; c < n; c++) row[c] *= this.cell[c] < 0 ? none : like[this.cell[c]];
    }
    this.p = mixed;
    this.normalise();
    return this.estimate();
  }

  estimate() {
    const sum = new Float64Array(this.n);
    for (const row of this.p) for (let c = 0; c < this.n; c++) sum[c] += row[c];
    // Find det halvandet takt brede vindue med mest sandsynlighed.
    const w = 6;
    let acc = 0;
    let best = 0;
    let at = 0;
    for (let c = 0; c < this.n; c++) {
      acc += sum[c];
      if (c > 2 * w) acc -= sum[c - 2 * w - 1];
      if (acc > best) { best = acc; at = c - w; }
    }
    const lo = Math.max(0, at - w);
    const hi = Math.min(this.n - 1, at + w);
    let m = 0;
    let mw = 0;
    let rm = 0;
    let rw = 0;
    for (let c = lo; c <= hi; c++) {
      m += c * sum[c]; mw += sum[c];
      this.p.forEach((row, i) => { rm += RATIOS[i] * row[c]; rw += row[c]; });
    }
    return { beat: mw ? (m / mw) * CELL : 0, confidence: best, ratio: rw ? rm / rw : 1 };
  }
}

// Afgør, hvornår den fælles position skal rettes, så arket ikke hopper frem og tilbage.
export class Corrector {
  constructor() { this.votes = 0; this.last = -99; this.sum = 0; }

  // shown: den position, alle ser nu. Returnerer {beat, bpm} eller null.
  decide(now, est, shown, bpm) {
    const off = est.beat - shown;
    const size = Math.abs(off);
    const sure = est.confidence > (size > 4 ? 0.85 : 0.55);
    if (sure && size > 0.6 && Math.sign(off) === Math.sign(this.sum || off)) { this.votes += 1; this.sum += off; } else { this.votes = 0; this.sum = 0; }
    const need = size > 4 ? 14 : 5;
    if (this.votes < need || now - this.last < 1.2) return null;
    this.votes = 0; this.sum = 0; this.last = now;
    const ratio = size > 4 ? 1 : Math.min(1.08, Math.max(0.92, est.ratio));
    return { beat: est.beat, bpm: bpm * ratio };
  }
}

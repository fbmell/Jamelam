import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSheet, chordList } from '../js/sheet.js';
import { parseKey } from '../js/music.js';
import { Follower, Corrector, Chroma } from '../js/follower.js';
import { renderJam, spectrum, blackman } from './synth.mjs';

const POP = '[Vers]\nG D Em C x2\n[Omkvæd]\nC D G Em\nC D G G\n[Vers]\n[Omkvæd]\n[Bro]\n| Am | Am | C D | D |\n[Omkvæd]';
const LOOP = '[Loop]\nAm F C G x8';
const BLUES = '[Blues]\nA7 D7 A7 A7\nD7 D7 A7 A7\nE7 D7 A7 E7\n[Blues]\n';

export function simulate({ text, key, sheetBpm, tempo, played, noise, voice, seed, mic = true, log }) {
  const sheet = parseSheet(text);
  const jam = renderJam({ played: played ? played(sheet) : chordList(sheet), tempo, key: parseKey(key), noise, voice, seed });
  const size = 8192; // 0,5 s ved 16 kHz
  const win = blackman(size);
  const re = new Float64Array(size); const im = new Float64Array(size); const mag = new Float64Array(size / 2);
  const chroma = new Chroma(jam.rate, size);
  const f = new Follower(sheet, 0, 0, sheetBpm);
  const fix = new Corrector();
  const lag = size / jam.rate / 2;
  let anchor = { beat: 0, t: 0, bpm: sheetBpm };
  const pos = (t) => anchor.beat + ((t - anchor.t) * anchor.bpm) / 60;
  const errs = []; let fixes = 0;
  const dt = 0.125;
  for (let t = dt; t < jam.duration; t += dt) {
    if (mic) {
      const { chroma: c } = chroma.read(spectrum(jam.audio, Math.floor(t * jam.rate), size, win, re, im, mag));
      const est = f.step(dt, t > lag ? c : null);
      const now = { ...est, beat: est.beat + (lag * anchor.bpm) / 60 };
      const d = fix.decide(t, now, pos(t), anchor.bpm);
      if (d) { anchor = { beat: d.beat, t, bpm: d.bpm }; f.bpm = d.bpm; fixes++; if (log) console.log(t.toFixed(1), d); }
    }
    errs.push({ t, truth: jam.beatAt(t), shown: Math.min(sheet.total, pos(t)) });
  }
  const abs = errs.map((e) => Math.abs(e.shown - e.truth));
  const s = [...abs].sort((a, b) => a - b);
  return { mean: abs.reduce((a, b) => a + b, 0) / abs.length, p95: s[Math.floor(s.length * 0.95)], end: abs.at(-1), within2: abs.filter((e) => e < 2).length / abs.length, fixes, errs, sheet };
}

const cases = {
  'pop, 8 % langsommere end arket': { text: POP, key: 'G', sheetBpm: 100, tempo: () => 92 },
  'pop, 8 % hurtigere': { text: POP, key: 'G', sheetBpm: 100, tempo: () => 108 },
  'pop, tempoet skrider undervejs': { text: POP, key: 'G', sheetBpm: 100, tempo: (b) => 100 + 10 * Math.sin(b / 18) - b * 0.05 },
  'fire akkorder i loop, 6 % hurtigere': { text: LOOP, key: 'Am', sheetBpm: 90, tempo: () => 95.4 },
  'blues, 6 % langsommere': { text: BLUES, key: 'A', sheetBpm: 110, tempo: () => 103 },
};

for (const [name, c] of Object.entries(cases)) {
  test(`mikrofonen følger: ${name}`, () => {
    const rows = [1].map((seed) => ({ on: simulate({ ...c, seed }), off: simulate({ ...c, seed, mic: false }) }));
    const avg = (k, m) => rows.reduce((s, r) => s + r[k][m], 0) / rows.length;
    console.log(`${name}: med mik ${avg('on', 'mean').toFixed(2)} slag (inden for 2 slag ${(100 * avg('on', 'within2')).toFixed(0)} %), uden ${avg('off', 'mean').toFixed(2)} (${(100 * avg('off', 'within2')).toFixed(0)} %), rettelser ${avg('on', 'fixes').toFixed(0)}`);
    assert.ok(avg('on', 'mean') < 1.2, 'gennemsnitlig afvigelse under 1,2 slag');
    assert.ok(avg('on', 'within2') > 0.88, 'næsten altid inden for 2 slag');
    assert.ok(avg('on', 'mean') < avg('off', 'mean'));
  });
}

test('mikrofonen følger i larm: høj sang og støj', () => {
  const r = simulate({ text: POP, key: 'G', sheetBpm: 100, tempo: () => 93, seed: 4, noise: 0.25, voice: 0.6 });
  console.log(`larm: ${r.mean.toFixed(2)} slag, inden for 2 slag ${(100 * r.within2).toFixed(0)} %`);
  assert.ok(r.mean < 2);
});

test('mikrofonen gør ikke skade, når tempoet passer', () => {
  const r = simulate({ text: POP, key: 'G', sheetBpm: 100, tempo: () => 100, seed: 5 });
  console.log(`korrekt tempo: ${r.mean.toFixed(2)} slag, ${r.fixes} rettelser`);
  assert.ok(r.mean < 0.8);
});

test('bandet springer direkte til broen', () => {
  const played = (sheet) => { const l = sheet.events; return l.filter((e) => e.beat < 64 || e.beat >= 128).map((e) => ({ chord: e.chord, beats: e.dur })); };
  const sheet = parseSheet(POP);
  const r = simulate({ text: POP, key: 'G', sheetBpm: 100, tempo: () => 100, seed: 2, played });
  const late = r.errs.slice(-24).map((e) => Math.abs(e.shown - (e.truth >= 64 ? e.truth + 64 : e.truth)));
  assert.equal(sheet.total, 176);
  assert.ok(late.reduce((a, b) => a + b) / late.length < 2);
});

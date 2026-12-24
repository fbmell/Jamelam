import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChord, intervals, chordPcs, transposeChord, parseKey, keyName, shiftKey, guessKey, bestCapo, mod12, spell } from '../js/music.js';
import { parseSheet, shiftTab, chordList, eventAt, songFromLink, nextChord } from '../js/sheet.js';
import { guitarShape, TUNING, family } from '../js/shapes.js';

test('akkorder genkendes, og ord gør ikke', () => {
  for (const c of ['A', 'Am', 'F#m7', 'Bbmaj7', 'Csus4', 'D/F#', 'G7sus4', 'E7#9', 'Am7b5', 'Cadd9', 'Bdim7', 'C°', 'Faug', 'G5', 'Dm(maj7)', 'A7(b9)', 'C6/9'.slice(0, 2), 'Emaj9']) assert.ok(parseChord(c), c);
  for (const w of ['Dig', 'Alle', 'Gade', 'Bare', 'Amen', 'Hej', 'Da', 'Ed', 'Face', '']) assert.equal(parseChord(w), null, w);
});

test('intervaller', () => {
  const eq = (q, s) => assert.equal(intervals(q).join(), s, q);
  eq('', '0,4,7'); eq('m', '0,3,7'); eq('min7', '0,3,7,10'); eq('maj7', '0,4,7,11'); eq('M7', '0,4,7,11'); eq('7', '0,4,7,10');
  eq('sus4', '0,5,7'); eq('sus2', '0,2,7'); eq('sus', '0,5,7'); eq('7sus4', '0,5,7,10'); eq('dim', '0,3,6'); eq('dim7', '0,3,6,9'); eq('m7b5', '0,3,6,10');
  eq('add9', '0,2,4,7'); eq('6', '0,4,7,9'); eq('m6', '0,3,7,9'); eq('9', '0,2,4,7,10'); eq('m9', '0,2,3,7,10'); eq('5', '0,7'); eq('aug', '0,4,8'); eq('+', '0,4,8'); eq('m(maj7)', '0,3,7,11'); eq('maj9', '0,2,4,7,11');
});

test('transponering staver efter tonearten', () => {
  const t = (c, n, k) => transposeChord(parseChord(c), n, parseKey(k));
  assert.equal(t('G', 3, 'Bb'), 'Bb');
  assert.equal(t('D/F#', -2, 'F'), 'C/E');
  assert.equal(t('Em7', 2, 'A'), 'F#m7');
  assert.equal(t('C', 1, 'Db'), 'Db');
  assert.equal(t('F', -1, 'B'), 'E');
  assert.equal(t('F', 7, 'G'), 'C');
  assert.equal(t('Bb', 2, 'D'), 'C');
  assert.equal(t('Bb', 7, 'G'), 'F');
  assert.equal(spell(10, parseKey('C')), 'Bb');
  assert.equal(spell(6, parseKey('C')), 'F#');
  for (let n = 1; n < 12; n++) { // frem og tilbage giver samme tone
    const there = transposeChord(parseChord('F#m7/C#'), n, shiftKey(parseKey('A'), n));
    const c = parseChord(there);
    assert.equal(mod12(c.root - n), 6); assert.equal(mod12(c.bass - n), 1); assert.equal(c.quality, 'm7');
  }
});

test('gæt på toneart', () => {
  const k = (s) => keyName(guessKey(chordList(parseSheet(s))));
  assert.equal(k('G D Em C'), 'G');
  assert.equal(k('Am F C G Am'), 'Am');
  assert.equal(k('Am G F E Am'), 'Am');
  assert.equal(k('C Am F G C'), 'C');
  assert.equal(k('Bm G D A Bm'), 'Bm');
  assert.equal(k('A7 D7 A7 A7 D7 D7 A7 A7 E7 D7 A7 A7'), 'A');
  assert.equal(k('F Bb C F'), 'F');
});

test('ark: takter, gentagelser og genbrug af dele', () => {
  const s = parseSheet('[Vers]\nG D Em C x2\n\n[Omkvæd]\n| C D | G | C D | Em |\n\n[Vers 2]\n\n[Omkvæd x2]\n');
  assert.deepEqual(s.sections.map((x) => [x.name, x.start, x.end]), [['Vers', 0, 32], ['Omkvæd', 32, 48], ['Vers 2', 48, 80], ['Omkvæd', 80, 112]]);
  assert.equal(s.total, 112);
  assert.equal(eventAt(s, 33).chord.text, 'C');
  assert.equal(eventAt(s, 34.5).chord.text, 'D');
  assert.equal(eventAt(s, 17).chord.text, 'G');
  assert.equal(eventAt(s, 17).pass, 2);
  assert.equal(nextChord(s, 0).chord.text, 'D');
});

test('ark: tekst med akkorder, begge skrivemåder', () => {
  const a = parseSheet('To[G]nerne [C]går', 3);
  assert.deepEqual(a.sections[0].lines[0].segs.map((g) => [g.chord?.text ?? null, g.text, g.beats]), [[null, 'To', 0], ['G', 'nerne ', 3], ['C', 'går', 3]]);
  const b = parseSheet('  G     C\nTonerne går', 3);
  assert.deepEqual(b.sections[0].lines[0].segs.map((g) => [g.chord?.text ?? null, g.text]), [[null, 'To'], ['G', 'nerne '], ['C', 'går']]);
  assert.equal(b.total, 6);
});

test('ark: små bogstaver, hold, samme takt, slagtal, 3/4', () => {
  assert.equal(parseSheet('am f c g').total, 16);
  assert.deepEqual(parseSheet('| G . . C | % |').events.map((e) => [e.chord.text, e.dur]), [['G', 3], ['C', 1], ['G', 3], ['C', 1]]);
  assert.deepEqual(parseSheet('G:2 D:6').events.map((e) => e.dur), [2, 6]);
  assert.equal(parseSheet('G C', 3).total, 6);
  assert.equal(parseSheet('').total, 0);
  assert.equal(parseSheet('[Solo]').sections.length, 1);
  assert.equal(parseSheet('// stille start\nG').total, 4);
});

const TAB = 'e|-----0---|---------|\nB|---1---1-|-9-------|\nG|-0-------|---7-----|\nD|---------|---------|\nA|-3-------|---------|\nE|---------|-10------| x2';
test('tab: takter, gentagelse og flytning', () => {
  const s = parseSheet(`[Riff]\n${TAB}`);
  const tab = s.sections[0].lines[0];
  assert.equal(tab.type, 'tab'); assert.equal(tab.bars.length, 2); assert.equal(tab.repeat, 2); assert.equal(s.total, 16);
  const up = shiftTab(tab.bars, 2);
  assert.ok(up.ok);
  up.bars.forEach((rows) => assert.equal(new Set(rows.map((r) => r.length)).size, 1, 'strengene er lige lange'));
  assert.match(up.bars[1][1], /^-11-/); assert.match(up.bars[1][5], /^-12-/); assert.match(up.bars[0][0], /2/);
  const down = shiftTab(tab.bars, -2); // åbne strenge kan ikke gå under 0 -> oktav op
  assert.ok(down.ok); assert.match(down.bars[0][0], /10/);
});

test('alle guitargreb klinger rigtigt', () => {
  const roots = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'G#', 'A', 'Bb', 'B'];
  const quals = ['', 'm', '7', 'm7', 'maj7', 'sus2', 'sus4', '7sus4', '5', 'dim', 'dim7', 'm7b5', 'aug', '6', 'm6', 'add9', '9', 'm9', 'maj9', 'm(maj7)', '13', '7#9', '11', 'm11'];
  let n = 0;
  for (const r of roots) for (const q of quals) {
    const c = parseChord(r + q);
    const sh = guitarShape(r + q);
    assert.ok(sh, r + q);
    const pcs = new Set(chordPcs(c));
    const played = sh.frets.map((f, s) => (f === null ? null : mod12(TUNING[s] + f))).filter((p) => p !== null);
    if (sh.exact) {
      for (const p of played) assert.ok(pcs.has(p), `${r + q}: ${sh.frets}`);
      const third = intervals(q).find((i) => i === 3 || i === 4);
      if (third) assert.ok(played.includes(mod12(c.root + third)), `${r + q} mangler terts: ${sh.frets}`);
      assert.equal(played[0], c.root, `${r + q} grundtone i bas: ${sh.frets}`);
    }
    const fr = sh.frets.filter((f) => f > 0);
    assert.ok(Math.min(...sh.frets.filter((f) => f !== null)) >= 0 && Math.max(...fr) - Math.min(...fr) <= 4, `${r + q}: ${sh.frets}`);
    n++;
  }
  for (const s of ['C/G', 'C/E', 'C/B', 'D/F#', 'E/G#', 'F/C', 'F/A', 'G/B', 'Am/G', 'A/C#', 'D/A', 'A/E']) {
    const c = parseChord(s); const sh = guitarShape(s);
    const played = sh.frets.map((f, i) => (f === null ? null : mod12(TUNING[i] + f))).filter((p) => p !== null);
    assert.equal(played[0], c.bass, s); assert.equal(sh.bassMissing, false);
    const ok = new Set([...chordPcs(c), c.bass]); for (const p of played) assert.ok(ok.has(p), `${s}: ${sh.frets}`);
  }
  assert.equal(guitarShape('Bb/D').bassMissing, true);
  assert.equal(family('13').exact, false);
  assert.equal(n, roots.length * quals.length);
});

test('capoforslag', () => {
  const l = (s) => chordList(parseSheet(s));
  assert.equal(bestCapo(l('G D Em C'), 0), 0);
  assert.equal(bestCapo(l('G D Em C'), 1), 1);
  assert.equal(bestCapo(l('Bb F Gm Eb'), 0), 3);
});

test('link giver titel uden at hente siden', () => {
  assert.deepEqual(songFromLink('https://tabs.ultimate-guitar.com/tab/some-band/my-song-chords-12345'), { url: 'https://tabs.ultimate-guitar.com/tab/some-band/my-song-chords-12345', artist: 'Some Band', title: 'My Song' });
  assert.equal(songFromLink('javascript:alert(1)'), null);
  assert.equal(songFromLink('ikke et link'), null);
});

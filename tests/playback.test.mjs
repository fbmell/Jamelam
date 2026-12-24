import test from 'node:test';
import assert from 'node:assert/strict';
import { position, tapTempo, sortQueue, surprise, reanchor } from '../js/playback.js';
import { starters } from '../js/starters.js';
import { parseSheet, chordList } from '../js/sheet.js';
import { guessKey, keyName } from '../js/music.js';

test('position: indtælling, afspilning, gentag del, slut', () => {
  const s = { playing: true, bpm: 60, anchorBeat: 8, anchorTime: 10000 };
  assert.deepEqual(position(s, 7000, 100), { beat: 8, countIn: 3, ended: false });
  assert.equal(position(s, 15000, 100).beat, 13);
  assert.equal(position(s, 15000, 12).ended, true);
  const l = { ...s, loop: { from: 8, to: 12 } };
  assert.equal(position(l, 15000, 100).beat, 9);
  assert.equal(position(l, 10000 + 1000 * 401, 100).beat, 9);
  assert.equal(position({ ...s, anchorBeat: 20, loop: { from: 8, to: 12 } }, 11000, 100).beat, 21);
  assert.equal(position({ ...s, playing: false }, 99999, 100).beat, 8);
  assert.deepEqual(reanchor(l, 15000, 100), { anchorBeat: 9, anchorTime: 15000 });
  assert.deepEqual(reanchor(s, 9000, 100), {});
});

test('tap-tempo tåler et skævt tryk', () => {
  assert.equal(tapTempo([0, 500, 1000, 1500]), 120);
  assert.equal(tapTempo([0, 600, 1200, 2600, 3200, 3800]), 100);
  assert.equal(tapTempo([0, 500]), null);
});

test('kø og tilfældig sang', () => {
  const q = sortQueue({ a: { songId: '1', at: 1 }, b: { songId: '2', at: 2 }, c: { songId: '3', at: 3 } }, { c: { x: true, y: true }, b: { x: true } });
  assert.deepEqual(q.map((i) => i.id), ['c', 'b', 'a']);
  const base = { songs: { s1: {}, s2: {}, s3: {} }, known: { s2: { x: true, y: true } }, online: ['x', 'y'], currentId: 's1', now: 1e12, played: {}, queue: {} };
  let hits = 0;
  for (let i = 0; i < 1000; i++) { const r = surprise({ ...base, rand: () => i / 1000 }); assert.notEqual(r, 's1'); if (r === 's2') hits++; }
  assert.ok(hits > 900);
  assert.equal(surprise({ ...base, played: { s2: 1e12 - 1000 } }), 's3');
  assert.equal(surprise({ ...base, songs: { s1: {} } }), null);
});

test('startsangene har rigtig toneart og hele perioder', () => {
  for (const s of starters) {
    const sheet = parseSheet(s.sheet, s.bpb);
    assert.equal(keyName(guessKey(chordList(sheet))), s.key, s.title);
    assert.equal(sheet.total % (s.bpb * 2), 0, s.title);
  }
  assert.equal(parseSheet(starters[3].sheet, 3).total / 3, 24);
  assert.equal(parseSheet(starters[2].sheet, 3).total / 3, 20);
});

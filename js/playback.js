// Fælles position. Alle telefoner regner den ud fra samme ankerpunkt og samme ur.

export function position(state, now, total) {
  if (!state) return { beat: 0, countIn: 0, ended: false };
  const start = state.anchorBeat || 0;
  if (!state.playing) return { beat: Math.min(start, total), countIn: 0, ended: false };
  const gone = ((now - state.anchorTime) * state.bpm) / 60000;
  if (gone < 0) return { beat: start, countIn: -gone, ended: false };
  let beat = start + gone;
  const loop = state.loop;
  if (loop && loop.to > loop.from && beat >= loop.to && start < loop.to) {
    beat = loop.from + ((beat - loop.from) % (loop.to - loop.from));
  }
  if (beat >= total) return { beat: total, countIn: 0, ended: true };
  return { beat, countIn: 0, ended: false };
}

export const reanchor = (state, now, total) => {
  const p = position(state, now, total);
  // Under indtælling bevares det tidspunkt, sangen starter på.
  return p.countIn ? {} : { anchorBeat: p.beat, anchorTime: now };
};

// Tempo ud fra trykketidspunkter i ms.
export function tapTempo(taps) {
  if (taps.length < 3) return null;
  const gaps = taps.slice(1).map((t, i) => t - taps[i]).sort((a, b) => a - b);
  const mid = gaps[Math.floor(gaps.length / 2)];
  const near = gaps.filter((g) => Math.abs(g - mid) < mid * 0.25);
  const avg = near.reduce((a, b) => a + b, 0) / near.length;
  return Math.round(Math.min(240, Math.max(30, 60000 / avg)));
}

// Køens rækkefølge: flest stemmer først, derefter den der har ventet længst.
export function sortQueue(queue, votes) {
  return Object.entries(queue || {})
    .map(([id, q]) => ({ id, ...q, votes: Object.keys(votes?.[id] || {}) }))
    .sort((a, b) => b.votes.length - a.votes.length || a.at - b.at);
}

export const knownBy = (known, songId, uids) => uids.filter((u) => known?.[songId]?.[u]);

// Tilfældig sang, vægtet mod dem flest af de fremmødte kan, og som ikke lige er spillet.
export function surprise({ songs, known, played, queue, online, currentId, now, rand = Math.random }) {
  const queued = new Set(Object.values(queue || {}).map((q) => q.songId));
  const all = Object.keys(songs || {}).filter((id) => id !== currentId);
  let pool = all.filter((id) => !queued.has(id) && !(now - (played?.[id] || 0) < 3 * 3600e3));
  if (!pool.length) pool = all;
  if (!pool.length) return null;
  const weight = (id) => 0.2 + (knownBy(known, id, online).length / Math.max(1, online.length)) ** 2 * 5;
  let r = rand() * pool.reduce((s, id) => s + weight(id), 0);
  for (const id of pool) { r -= weight(id); if (r <= 0) return id; }
  return pool[pool.length - 1];
}

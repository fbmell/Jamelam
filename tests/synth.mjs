// Syntetisk jam til test: guitar, bas, trommer og en "sangstemme" med falsk tempo og støj.
import { chordPcs, mod12, scalePcs } from '../js/music.js';

export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// played: [{chord, beats}], tempo(beat) -> bpm. Returnerer {audio, beatAt(t)}
export function renderJam({ played, tempo, key, rate = 16000, noise = 0.03, voice = 0.25, drums = 0.5, seed = 1 }) {
  const rand = rng(seed);
  const total = played.reduce((s, e) => s + e.beats, 0);
  const times = [0];
  for (let b = 0; b < total; b++) times.push(times[b] + 60 / tempo(b));
  const at = (b) => { const i = Math.min(total - 1, Math.floor(b)); return times[i] + (b - i) * (times[i + 1] - times[i]); };
  const audio = new Float32Array(Math.ceil((times[total] + 0.5) * rate));
  const tone = (t0, dur, f, amp, decay, partials, vib = 0) => {
    const a = Math.floor(t0 * rate);
    const n = Math.min(audio.length - a, Math.floor(dur * rate));
    const ph = partials.map(() => rand() * 6.28);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const env = Math.min(1, t / 0.008) * Math.exp(-t * decay) * Math.min(1, (n - i) / 200) * amp;
      let v = 0;
      for (let h = 0; h < partials.length; h++) if (f * (h + 1) < rate / 2.2) v += partials[h] * Math.sin(6.28318 * f * (h + 1) * t * 1 + ph[h] + (vib ? vib * Math.sin(35 * t) * (h + 1) : 0));
      audio[a + i] += v * env;
    }
  };
  const hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const g = [1, 0.7, 0.5, 0.35, 0.22, 0.14, 0.08];
  const scale = scalePcs(key, 'full');
  let beat = 0;
  for (const e of played) {
    for (let b = 0; b < e.beats; b += 0.5) {
      if (b % 1 && rand() < 0.4) continue;
      const t = at(beat + b) + (rand() - 0.5) * 0.02;
      const len = at(Math.min(total, beat + b + 1.2)) - at(beat + b);
      if (e.chord) {
        const pcs = chordPcs(e.chord);
        for (let m = 43 + Math.floor(rand() * 3); m < 68; m++) if (pcs.includes(mod12(m))) tone(t + rand() * 0.02, len, hz(m) * (1 + (rand() - 0.5) * 0.004), 0.09, 1.6, g);
        if (b % 2 === 0) tone(t, len * 1.5, hz(28 + mod12((e.chord.bass ?? e.chord.root) - 4)), 0.3, 1.2, [1, 0.5, 0.2, 0.1]);
      }
      if (rand() < 0.7 && voice) tone(t, len * 0.9, hz(60 + scale[Math.floor(rand() * scale.length)]), voice, 0.5, [1, 0.6, 0.35, 0.2], 0.25);
      if (drums) { const a = Math.floor(t * rate); for (let i = 0; i < rate * 0.08 && a + i < audio.length; i++) audio[a + i] += (rand() - 0.5) * drums * Math.exp(-i / (rate * 0.018)); }
    }
    beat += e.beats;
  }
  for (let i = 0; i < audio.length; i++) audio[i] += (rand() - 0.5) * noise;
  const beatAt = (t) => { let i = 0; while (i < total - 1 && times[i + 1] <= t) i++; return Math.min(total, i + (t - times[i]) / (times[i + 1] - times[i])); };
  return { audio, rate, duration: times[total], beatAt, total };
}

export function spectrum(audio, end, size, win, re, im, mag) {
  re.fill(0); im.fill(0);
  for (let i = 0; i < size; i++) { const k = end - size + i; re[i] = k >= 0 && k < audio.length ? audio[k] * win[i] : 0; }
  for (let i = 1, j = 0; i < size; i++) { let bit = size >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
  for (let len = 2; len <= size; len <<= 1) {
    const ang = -2 * Math.PI / len; const wr = Math.cos(ang); const wi = Math.sin(ang);
    for (let i = 0; i < size; i += len) {
      let cr = 1; let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k; const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci; const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const n = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = n;
      }
    }
  }
  for (let i = 0; i < size / 2; i++) mag[i] = Math.hypot(re[i], im[i]) / size;
  return mag;
}

export const blackman = (n) => Float64Array.from({ length: n }, (_, i) => 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / n) + 0.08 * Math.cos((4 * Math.PI * i) / n));

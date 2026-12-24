// Mikrofon -> tonefordeling -> forslag til rettelse af den fælles position.
import { Chroma, Follower, Corrector, chordTemplate } from './follower.js';

const FFT = 16384;

export class Listener {
  // hooks: { context() -> {id, sheet, semis, bpm, beat, running}, correct({beat,bpm}), heard({level, chord, confidence}) }
  constructor(hooks) { this.hooks = hooks; this.follower = null; this.id = null; }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    await this.ctx.resume();
    this.node = this.ctx.createAnalyser();
    this.node.fftSize = FFT;
    this.node.smoothingTimeConstant = 0;
    this.node.minDecibels = -110;
    this.ctx.createMediaStreamSource(this.stream).connect(this.node);
    this.db = new Float32Array(this.node.frequencyBinCount);
    this.mag = new Float32Array(this.node.frequencyBinCount);
    this.chroma = new Chroma(this.ctx.sampleRate, FFT);
    this.lag = FFT / this.ctx.sampleRate / 2;
    this.floor = 1e-5;
    this.last = performance.now();
    this.timer = setInterval(() => this.tick(), 125);
  }

  stop() {
    clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.follower = null;
  }

  tick() {
    const nowMs = performance.now();
    const dt = Math.min(1, (nowMs - this.last) / 1000);
    this.last = nowMs;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.node.getFloatFrequencyData(this.db);
    for (let i = 0; i < this.db.length; i++) this.mag[i] = this.db[i] > -110 ? 10 ** (this.db[i] / 20) : 0;
    const { chroma, energy } = this.chroma.read(this.mag);
    // Støjgulvet følger de stille øjeblikke i rummet.
    this.floor = energy < this.floor ? energy : this.floor * (1 + dt * 0.04) + 1e-9;
    const loud = energy > Math.max(2e-5, this.floor * 2.5);
    const c = this.hooks.context();
    if (!c || !c.running || c.beat <= 0) {
      this.follower = null;
      this.hooks.heard({ loud, chord: null, confidence: 0 });
      return;
    }
    if (!this.follower || this.id !== c.id) {
      this.follower = new Follower(c.sheet, c.semis, c.beat, c.bpm);
      this.names = [...new Map(c.sheet.events.filter((e) => e.chord).map((e) => [e.chord.text, e.chord])).values()];
      this.temps = this.names.map((ch) => chordTemplate(ch, c.semis));
      this.corrector = new Corrector();
      this.id = c.id;
      return;
    }
    if (!this.follower.useful) return;
    this.follower.bpm = c.bpm;
    const est = this.follower.step(dt, loud ? chroma : null);
    est.beat += (this.lag * c.bpm) / 60;
    let chord = null;
    if (loud) {
      const s = this.temps.map((t) => t.reduce((a, v, k) => a + v * chroma[k], 0));
      const best = Math.max(...s);
      if (best > 0.45) chord = this.names[s.indexOf(best)];
    }
    this.hooks.heard({ loud, chord, confidence: est.confidence });
    if (!loud) return;
    const fix = this.corrector.decide(nowMs / 1000, est, c.beat, c.bpm);
    if (fix) this.hooks.correct({ beat: Math.min(c.sheet.total, fix.beat), bpm: Math.min(240, Math.max(30, fix.bpm)) });
  }
}

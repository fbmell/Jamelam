// Tegner arket. Hvert akkordstykke får data-seg, så afspilningen kan finde det.
import { h, icon } from './dom.js';
import { transposeChord } from './music.js';
import { shiftTab } from './sheet.js';

// semis: flytning for denne persons greb (fælles toneart minus capo). key: tonearten, der skrives i.
export function renderSheet(sheet, { semis, key, loop }) {
  const name = (c) => (c ? transposeChord(c, semis, key) : '');
  const root = h('div', { class: 'ark' });
  sheet.sections.forEach((s, i) => {
    const active = loop && loop.from === s.start && loop.to === s.end;
    root.append(h('section', { class: 'del' },
      s.name || s.end > s.start ? h('div', { class: 'del-top' },
        h('h3', {}, s.name || 'Sang', s.repeat > 1 ? h('span', { class: 'gange' }, `× ${s.repeat}`) : null),
        s.end > s.start ? h('button', { type: 'button', class: `gentag${active ? ' on' : ''}`, 'data-loop': i, 'aria-pressed': String(Boolean(active)) }, icon('loop'), active ? 'Gentages' : 'Gentag') : null) : null,
      s.lines.map((l) => line(l, name, semis))));
  });
  return root;
}

function line(l, name, semis) {
  const times = l.repeat > 1 ? h('span', { class: 'gange' }, `× ${l.repeat}`) : null;
  if (l.type === 'note') return h('p', { class: 'note' }, l.text);
  if (l.type === 'bars') {
    return h('div', { class: 'linje' },
      h('div', { class: 'takter' }, l.bars.map((b) => h('div', { class: `takt n${Math.min(4, b.segs.length)}` },
        b.segs.map((g) => h('span', { class: 'stk', 'data-seg': g.id, style: { 'flex-grow': String(g.beats) } }, g.chord ? name(g.chord) : g.silent ? 'N.C.' : '–'))))),
      times, l.cue ? h('p', { class: 'cue' }, l.cue) : null);
  }
  if (l.type === 'tab') {
    const moved = shiftTab(l.bars, semis);
    return h('div', { class: 'linje tab' },
      moved.bars.map((rows, i) => h('pre', { class: 'stk', 'data-seg': l.segs[i].id }, rows.map((r, k) => `${i ? '' : (l.names[k] || ' ').padEnd(1)}|${r}`).join('\n'))),
      times, moved.ok ? null : h('p', { class: 'note' }, 'Tabben står i den oprindelige toneart.'));
  }
  return h('p', { class: 'linje tekst' }, lyric(l, name), times);
}

// Deler teksten i ord, så lange linjer kan brydes, og akkorden bliver over sin stavelse.
function lyric(l, name) {
  const words = [];
  let word = null;
  const close = () => { if (word) words.push(word); word = null; };
  for (const g of l.segs) {
    const parts = g.text.match(/\S+\s*|^\s+/g) || [''];
    parts.forEach((p, i) => {
      const chord = i === 0 && !g.tie ? name(g.chord) : '';
      if (!p.trim() && !chord) { close(); return; }
      word ??= h('span', { class: 'ord' });
      word.append(h('span', { class: `stk${p.trim() ? '' : ' tom'}`, 'data-seg': g.beats ? g.id : null }, h('b', { class: chord ? 'a' : null }, chord || '\u200b'), h('i', {}, p.trim() || '\u00a0')));
      if (/\s$/.test(p) || !p.trim()) close();
    });
  }
  close();
  return words;
}

// Flytter "syltetøjet" hen over de stykker, der spilles lige nu.
export class Marker {
  constructor(root) {
    this.map = new Map();
    root.querySelectorAll('[data-seg]').forEach((el) => {
      const id = Number(el.dataset.seg);
      if (!this.map.has(id)) this.map.set(id, []);
      this.map.get(id).push(el);
    });
    this.on = [];
  }

  // "× 4" bliver til "2 af 4", mens stykket spilles.
  count(el, event) {
    const want = new Map();
    if (el && event.passes > 1) want.set(el.closest('.linje').querySelector('.gange'), [event.pass, event.passes]);
    if (el && event.rounds > 1) want.set(el.closest('.del').querySelector('h3 .gange'), [event.round, event.rounds]);
    this.counted?.forEach(([, n], label) => { if (!want.has(label)) label.textContent = `× ${n}`; });
    want.forEach(([i, n], label) => { const t = `${i} af ${n}`; if (label.textContent !== t) label.textContent = t; });
    this.counted = want;
  }

  show(event, beat, hold = false) {
    const els = event ? this.map.get(event.seg) || [] : [];
    if (els !== this.on) {
      this.on.forEach((el) => el.classList.remove('on'));
      els.forEach((el) => el.classList.add('on'));
      this.on = els;
    }
    this.count(els[0], event);
    if (!els.length) return null;
    const p = hold ? 1 : Math.min(1, Math.max(0, (beat - event.beat) / event.dur));
    els.forEach((el, k) => el.style.setProperty('--p', String(Math.min(1, Math.max(0, p * els.length - k)))));
    return els[0];
  }
}

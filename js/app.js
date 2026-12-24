import { h, icon, svgBox, dialog, toast } from './dom.js';
import { openRoom, online, newCode, cleanCode, validCode, newId } from './sync.js';
import { parseSheet, eventAt, nextChord, chordList, songFromLink } from './sheet.js';
import { parseKey, keyName, shiftKey, guessKey, transposeChord, chordPcs, spell, bestCapo, diatonic, scalePcs, SCALES, mod12 } from './music.js';
import { guitarShape, guitarSvg, pianoSvg, neckSvg, pianoScaleSvg } from './shapes.js';
import { position, reanchor, tapTempo, sortQueue, knownBy, surprise } from './playback.js';
import { renderSheet, Marker } from './render-sheet.js';
import { starters } from './starters.js';

const JAMS = [['Hindbær', '#f0476f'], ['Abrikos', '#ffb347'], ['Stikkelsbær', '#c3d350'], ['Blåbær', '#8c9cff'], ['Rabarber', '#ff9eb5'], ['Appelsin', '#ff8340'], ['Blomme', '#c08bff'], ['Kvæde', '#ffe066']];
const INSTRUMENTS = { guitar: 'Guitar', klaver: 'Klaver', andet: 'Andet' };
const SMEAR = '<svg viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden="true"><path d="M8 46C40 22 92 34 150 27s110-15 160-8 82 10 84 30-16 26-40 30-52-1-92 4-70 12-120 8-74-2-104-4S-10 60 8 46z" fill="#cc1f4a"/></svg>';

const app = document.getElementById('app');
const save = (k, v) => { try { localStorage.setItem(`jamelam.${k}`, JSON.stringify(v)); } catch { /* privat browsing */ } };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(`jamelam.${k}`)) ?? d; } catch { return d; } };

const me = { name: '', instrument: 'guitar', ark: 1, greb: true, capo: {}, scale: 'penta', ...read('mig', {}) };
const saveMe = () => save('mig', me);

let store = null;
let room = {};
let code = '';
let tab = 'spil';
let connected = true;
let ui = {};
let current = null; // { id, song, sheet, key, sig }
let listener = null;
let shownState = null;
let manualRev = 0; // sidst nogen selv flyttede arket, altså ikke mikrofonen
let frame = 0;
let userScrollAt = 0;
let autoScroll = null;
let filterKnown = false;
let search = '';

// ---- Opslag i jammet --------------------------------------------------------

const state = () => room.state || null;
const songs = () => room.songs || {};
const onlineIds = () => Object.keys(room.presence || {}).filter((u) => room.members?.[u]);
const member = (uid) => room.members?.[uid] || { name: 'En', jam: 0 };
const who = (uid) => (uid === store.uid ? 'Du' : member(uid).name);
const total = () => current?.sheet.total || 0;
const where = () => position(state(), store.now(), total());
const capo = () => (me.instrument === 'guitar' && current ? me.capo[`${code}/${current.id}`] || 0 : 0);
const shift = () => (current?.song.transpose || 0) - capo();
const soundingKey = () => shiftKey(current.key, current.song.transpose || 0);
const handKey = () => shiftKey(current.key, shift());
const leading = () => state()?.follow === 'leder' && state()?.leader === store.uid;
const live = (uid) => Boolean(uid && room.presence?.[uid]);
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

function guard(promise) {
  promise?.catch?.((e) => { console.error(e); toast('Det blev ikke gemt. Tjek forbindelsen, og prøv igen.'); });
  return promise;
}

function setState(patch, act = null) {
  const s = state() || {};
  // Firebase udelader tomme felter og afviser undefined, så de fjernes her.
  const next = JSON.parse(JSON.stringify({ follow: 'takt', leader: null, mic: null, loop: null, ...s, micFix: null, ...patch, by: store.uid, act, at: store.now() }));
  room.state = next; // vis straks, også før svaret fra nettet
  onState();
  return guard(store.set('state', next));
}

// ---- Handlinger, der gælder alle ---------------------------------------------

function playSong(id) {
  const song = songs()[id];
  if (!song) return;
  const map = { [`played/${id}`]: store.now() };
  for (const [qid, q] of Object.entries(room.queue || {})) if (q.songId === id) { map[`queue/${qid}`] = null; map[`votes/${qid}`] = null; }
  guard(store.update(map));
  setState({ songId: id, bpm: song.bpm || 90, playing: false, anchorBeat: 0, anchorTime: store.now(), loop: null }, { type: 'sang', text: song.title });
  go('spil');
}

const nextUp = () => sortQueue(room.queue, room.votes).find((q) => songs()[q.songId]);
function nextSong() {
  const top = nextUp();
  if (top) return playSong(top.songId);
  return surpriseUs();
}
function surpriseUs() {
  const id = surprise({ songs: songs(), known: room.known, played: room.played, queue: room.queue, online: onlineIds(), currentId: state()?.songId, now: store.now() });
  if (!id) return toast('Tilføj en sang mere først.');
  return playSong(id);
}

function togglePlay() {
  if (!current || !total()) return;
  const s = state();
  const p = where();
  if (s.playing && !p.ended) return setState({ playing: false, anchorBeat: p.beat, anchorTime: store.now() });
  const from = p.ended ? 0 : s.loop ? Math.min(Math.max(p.beat, s.loop.from), s.loop.to - 0.01) : p.beat;
  resumeFollow();
  const start = Math.floor(from / current.sheet.bpb + 1e-6) * current.sheet.bpb;
  return setState({ playing: true, follow: 'takt', leader: null, anchorBeat: start, anchorTime: store.now() + (current.sheet.bpb * 60000) / s.bpm });
}

function jump(beat, text) {
  const s = state();
  if (!s) return;
  const loop = s.loop && (beat < s.loop.from || beat >= s.loop.to) ? null : s.loop;
  resumeFollow();
  setState({ anchorBeat: beat, anchorTime: store.now(), loop }, text ? { type: 'hop', text } : null);
}

function setBpm(bpm) {
  const v = Math.round(Math.min(240, Math.max(30, bpm)));
  const s = state();
  const now = store.now();
  let anchor = reanchor(s, now, total());
  // Under indtælling flyttes starten, så der stadig tælles i det nye tempo.
  if (s.playing && s.anchorTime > now) anchor = { anchorTime: now + ((s.anchorTime - now) * s.bpm) / v };
  setState({ bpm: v, ...anchor });
  guard(store.set(`songs/${s.songId}/bpm`, v));
}

function setTranspose(n) {
  const v = ((n + 17) % 12) - 5; // hold os mellem -5 og +6
  guard(store.set(`songs/${current.id}/transpose`, v));
}

function toggleLoop(i) {
  const sec = current.sheet.sections[i];
  const s = state();
  const same = s.loop && s.loop.from === sec.start && s.loop.to === sec.end;
  setState({ loop: same ? null : { from: sec.start, to: sec.end }, ...reanchor(s, store.now(), total()) }, same ? null : { type: 'gentag', text: sec.name || 'sangen' });
}

function step(dir) {
  if (!current || !total()) return;
  const now = eventAt(current.sheet, where().beat);
  const first = lineStarts();
  const i = first.findLastIndex((b) => b <= now.beat + 1e-6);
  const to = first[Math.min(first.length - 1, Math.max(0, i + dir))];
  jump(to);
}
function lineStarts() {
  if (!current.lines) {
    const byLine = new Map();
    current.sheet.sections.forEach((s) => s.lines.forEach((l) => l.flat?.forEach((g) => byLine.set(g.id, l))));
    current.lines = [];
    let last = null;
    for (const e of current.sheet.events) { const l = byLine.get(e.seg); if (l !== last || e.seg === l.flat.find((g) => g.beats).id) current.lines.push(e.beat); last = l; }
  }
  return current.lines;
}

const queueSong = (id) => {
  if (Object.values(room.queue || {}).some((q) => q.songId === id)) return toast('Den står allerede i køen.');
  const qid = newId();
  guard(store.set(`queue/${qid}`, { songId: id, by: store.uid, at: store.now() }).then(() => store.set(`votes/${qid}/${store.uid}`, true)));
  return toast('Lagt i køen.');
};
const toggleVote = (qid) => guard(store.set(`votes/${qid}/${store.uid}`, room.votes?.[qid]?.[store.uid] ? null : true));
const toggleKnown = (id) => guard(store.set(`known/${id}/${store.uid}`, room.known?.[id]?.[store.uid] ? null : true));

// ---- Forside ------------------------------------------------------------------

function landing(message = '') {
  document.title = 'Jamelam';
  const wanted = cleanCode(location.hash.slice(1));
  const err = h('p', { class: 'fejl', role: 'alert' }, message);
  const name = h('input', { id: 'navn', maxLength: 30, autocomplete: 'given-name', value: me.name, placeholder: 'Fx Fredrik' });
  const kode = h('input', { id: 'kode', class: 'kode-felt', maxLength: 9, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, value: validCode(wanted) ? wanted : '', placeholder: 'ACD347' });
  let instrument = me.instrument;
  const pick = segmented(INSTRUMENTS, instrument, (v) => { instrument = v; });
  const ready = () => {
    if (!name.value.trim()) { err.textContent = 'Skriv dit navn, så de andre kan se, hvem du er.'; name.focus(); return false; }
    me.name = name.value.trim(); me.instrument = instrument; saveMe();
    return true;
  };
  const run = async (btn, fn) => {
    btn.disabled = true; err.textContent = '';
    try { await fn(); } catch (e) {
      console.error(e);
      err.textContent = explain(e);
      btn.disabled = false;
    }
  };
  const join = h('button', { class: 'knap vigtig bred', type: 'submit' }, 'Gå med i jammet');
  const start = h('button', { class: 'knap kant bred', type: 'button', onclick: () => ready() && run(start, async () => {
    const c = newCode();
    await enter(c, { create: { name: `${me.name}s jam`.slice(0, 60), at: Date.now() } });
  }) }, 'Start et nyt jam');
  const recent = read('seneste', []).filter((r) => r.code !== wanted);
  app.replaceChildren(h('main', { class: 'forside' },
    h('h1', { class: 'navn', 'aria-label': 'Jamelam' }, svgFrag(SMEAR), h('span', {}, 'Jamelam')),
    h('p', { class: 'om' }, 'Alle ser det samme ark, i samme toneart og på samme takt. Når I skifter sang, skifter alles telefoner.'),
    online ? null : h('p', { class: 'besked' }, 'Prøvetilstand: jammet findes kun på denne telefon, indtil Firebase er sat op.'),
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      if (!ready()) return;
      const c = cleanCode(kode.value);
      if (!validCode(c)) { err.textContent = 'Koden er på seks tegn. Den står under Jam på de andres telefoner.'; kode.focus(); return; }
      run(join, () => enter(c));
    } },
    h('label', {}, h('span', {}, 'Dit navn'), name),
    h('div', { class: 'felt' }, h('span', {}, 'Du spiller'), pick),
    h('label', {}, h('span', {}, 'Kode til jammet'), kode), err, join),
    h('div', { class: 'eller' }, start),
    recent.length ? h('div', {}, h('h2', { style: { 'font-size': '18px', 'margin-bottom': '8px' } }, 'Tidligere jam'), h('ul', { class: 'senest' }, recent.slice(0, 4).map((r) => h('li', {}, h('button', { type: 'button', onclick: () => { kode.value = r.code; if (ready()) run(join, () => enter(r.code)); } }, h('span', {}, r.name), h('span', { class: 'svag' }, r.code)))))) : null));
}
// De første fire skyldes opsætningen af Firebase, så de peger på trinnet i OPSAETNING.md.
function explain(e) {
  const c = `${e.code || ''} ${e.message || ''}`;
  if (e.code === 'no-room') return `Der er ikke noget jam med den kode${online ? '' : ' på denne telefon'}. Tjek koden, eller start et nyt jam.`;
  if (/admin-restricted|operation-not-allowed|configuration-not-found/i.test(c)) return 'Anonymt login er ikke slået til i Firebase. Se trin 3 i opsætningen.';
  if (/permission.denied/i.test(c)) return 'Databasens regler mangler i Firebase. Se trin 2 i opsætningen.';
  if (/api-key|invalid-api/i.test(c)) return 'apiKey i js/config.js passer ikke. Se trin 4 i opsætningen.';
  if (/database url|parse database/i.test(c)) return 'databaseURL i js/config.js passer ikke. Se trin 4 i opsætningen.';
  return 'Der er ingen forbindelse til jammet. Tjek nettet, og prøv igen.';
}
const svgFrag = (markup) => { const t = document.createElement('template'); t.innerHTML = markup; return t.content.firstChild; };

function segmented(options, value, onpick) {
  const box = h('div', { class: 'skift', role: 'group' });
  const draw = () => box.replaceChildren(...Object.entries(options).map(([k, label]) => h('button', { type: 'button', 'aria-pressed': String(k === value), onclick: () => { value = k; draw(); onpick(k); } }, label)));
  draw();
  return box;
}

async function enter(c, options = {}) {
  const slow = new Promise((_, no) => { setTimeout(() => no(new Error('timeout')), 15000); });
  slow.catch(() => {});
  store = await Promise.race([openRoom(c, options), slow]);
  code = c;
  room = {};
  current = null; shownState = null; tab = 'spil';
  history.replaceState(null, '', `#${c}`);
  const parts = ['meta', 'songs', 'known', 'queue', 'votes', 'played', 'members', 'presence', 'state'];
  const ready = new Set();
  await Promise.race([slow, new Promise((resolve, reject) => {
    for (const p of parts) {
      store.on(p, (v) => {
        room[p] = v;
        if (ready.has(p) && ui.root) changed(p);
        ready.add(p);
        if (ready.size === parts.length) resolve();
      }, reject);
    }
  })]);
  if (options.create) {
    const map = {};
    starters.forEach((s, i) => { map[`songs/${newId()}${i}`] = { ...s, transpose: 0, by: store.uid, at: Date.now() + i }; });
    await store.update(map);
  }
  await joinAs();
  store.presence((on) => { connected = on; ui.offline && (ui.offline.hidden = on); });
  save('seneste', [{ code: c, name: room.meta?.name || c }, ...read('seneste', []).filter((r) => r.code !== c)].slice(0, 8));
  buildJam();
}

function joinAs() {
  const mine = room.members?.[store.uid];
  const taken = new Set(Object.entries(room.members || {}).filter(([u]) => u !== store.uid).map(([, m]) => m.jam));
  const free = JAMS.findIndex((_, i) => !taken.has(i));
  const jam = mine?.jam ?? (free < 0 ? Object.keys(room.members || {}).length % JAMS.length : free);
  return store.set(`members/${store.uid}`, { name: me.name, instrument: me.instrument, jam });
}

const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
async function leave() { // uden net venter vi ikke på svar
  stopListening();
  cancelAnimationFrame(frame);
  const s = state();
  if (s && (s.mic === store.uid || s.leader === store.uid)) await Promise.race([setState({ mic: s.mic === store.uid ? null : s.mic, follow: s.leader === store.uid ? 'takt' : s.follow, leader: s.leader === store.uid ? null : s.leader }), wait(800)]);
  await Promise.race([store.close(), wait(800)]);
  store = null; ui = {}; code = '';
  history.replaceState(null, '', location.pathname);
  landing();
}

// ---- Jammets ramme --------------------------------------------------------------

const TABS = { spil: ['Spil', 'sheet'], koe: ['Kø', 'queue'], sange: ['Sange', 'songs'], solo: ['Solo', 'neck'], jam: ['Jam', 'people'] };

function buildJam() {
  document.title = `${room.meta?.name || 'Jam'} | Jamelam`;
  ui.offline = h('div', { class: 'offline', role: 'status', hidden: connected }, 'Forbindelsen er væk. Arket kører videre og retter sig ind, når den er tilbage.');
  ui.title = h('button', { type: 'button', class: 'titel', onclick: () => current && songMenu(current.id) });
  ui.people = h('span', { class: 'klatter' });
  ui.next = h('button', { type: 'button', class: 'knap', onclick: nextSong }, 'Næste');
  ui.scene = h('main', { class: 'scene' });
  ui.bottom = h('div', { class: 'bund' });
  ui.tabs = h('nav', { class: 'faner', role: 'tablist', 'aria-label': 'Jam' }, Object.entries(TABS).map(([k, [label, ic]]) => h('button', { type: 'button', role: 'tab', 'data-tab': k, onclick: () => go(k) }, icon(ic), label, k === 'koe' ? h('span', { class: 'tal', hidden: true }) : null)));
  ui.count = h('div', { class: 'taelind', hidden: true, 'aria-hidden': 'true' });
  ui.root = h('div', { class: 'jam' }, h('div', {}, ui.offline, h('header', { class: 'top' }, ui.title, ui.people, ui.next)), ui.scene, ui.bottom, ui.tabs, ui.count);
  app.replaceChildren(ui.root);
  const scrolled = () => { userScrollAt = performance.now(); autoScroll = null; };
  ui.scene.addEventListener('touchmove', scrolled, { passive: true });
  ui.scene.addEventListener('wheel', scrolled, { passive: true });
  ui.scene.addEventListener('scroll', onScroll, { passive: true });
  ui.scene.addEventListener('click', onSheetClick);
  loadCurrent();
  go('spil');
  cancelAnimationFrame(frame);
  tick();
  keepAwake();
}

function go(name) {
  tab = name;
  if (!ui.root) return;
  ui.tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  drawScene();
  drawBottom();
}

function changed(part) {
  if (part === 'state') { onState(); return; }
  if (part === 'songs') loadCurrent();
  drawTop();
  if (tab === 'spil' && part === 'songs') { drawScene(); drawBottom(); }
  if (tab === 'spil' && ['queue', 'votes', 'members', 'presence'].includes(part)) drawEnd(true);
  if (tab === 'solo' && part === 'songs') { drawScene(); drawBottom(); }
  if (tab === 'koe' || tab === 'sange' || tab === 'jam') drawScene();
}

function onState() {
  if (!ui.root) return;
  const s = state();
  const before = shownState;
  shownState = s;
  if (s && !s.micFix) manualRev = s.at;
  if (s?.act && s.by !== store.uid && before && s.at !== before.at) {
    const n = who(s.by);
    const text = { sang: `${n} valgte ${s.act.text}`, hop: `${n} rykkede til ${s.act.text}`, gentag: `${n} gentager ${s.act.text}`, leder: `${n} styrer arket nu` }[s.act.type];
    if (text) toast(text);
  }
  if (listener && s?.mic !== store.uid) stopListening();
  const newSong = s?.songId !== before?.songId;
  const newLoop = JSON.stringify(s?.loop) !== JSON.stringify(before?.loop);
  if (newSong) { resumeFollow(); loadCurrent(); drawTop(); }
  // Ny sang: alle hen til arket, undtagen den der er midt i at søge, skrive eller spille solo.
  if (newSong && s?.songId && tab !== 'spil' && tab !== 'solo' && !(tab === 'sange' && search) && !document.querySelector('dialog[open]')) { go('spil'); return; }
  if ((newSong && (tab === 'spil' || tab === 'solo')) || (newLoop && tab === 'spil')) drawScene();
  if (newSong || newLoop || !before || s.playing !== before.playing || s.bpm !== before.bpm || s.follow !== before.follow || s.leader !== before.leader || s.mic !== before.mic) drawBottom();
}

function loadCurrent() {
  const id = state()?.songId;
  const song = id && songs()[id];
  if (!song) { current = null; return; }
  const sig = `${song.sheet}|${song.bpb}`;
  if (current?.id === id && current.sig === sig) { current.song = song; current.key = parseKey(song.key) || guessKey(chordList(current.sheet)); return; }
  const sheet = parseSheet(song.sheet, song.bpb || 4);
  current = { id, song, sheet, sig, key: parseKey(song.key) || guessKey(chordList(sheet)) };
}

const blob = (uid, big = false) => {
  const m = member(uid);
  const [flavour, color] = JAMS[m.jam] || JAMS[0];
  return h('span', { class: `klat${big ? ' stor' : ''}${live(uid) ? '' : ' vaek'}`, title: `${m.name}, ${flavour}`, style: { background: color } }, (m.name[0] || '?').toUpperCase());
};
const blobs = (uids) => h('span', { class: 'klatter', 'aria-label': uids.map((u) => member(u).name).join(', ') }, uids.slice(0, 5).map((u) => blob(u)));

function drawTop() {
  ui.title.replaceChildren(h('strong', {}, current ? current.song.title : room.meta?.name || 'Jam'), h('small', {}, current ? current.song.artist || room.meta?.name : 'Vælg den første sang'));
  ui.people.replaceChildren(...onlineIds().slice(0, 4).map((u) => blob(u)));
  const n = Object.values(room.queue || {}).filter((q) => songs()[q.songId]).length;
  const badge = ui.tabs.querySelector('.tal');
  badge.hidden = !n; badge.textContent = n;
}

function drawScene() {
  const keep = tab !== 'spil' ? ui.scene.scrollTop : null;
  const focus = document.activeElement?.id;
  ui.marker = null; ui.solo = null;
  ui.scene.replaceChildren({ spil: playView, koe: queueView, sange: songsView, solo: soloView, jam: jamView }[tab]());
  drawTop();
  if (keep !== null && ui.lastTab === tab) ui.scene.scrollTop = keep;
  else if (ui.lastTab !== tab) ui.scene.scrollTop = 0;
  ui.lastTab = tab;
  if (focus === 'soeg') { const f = document.getElementById('soeg'); f?.focus(); f?.setSelectionRange(f.value.length, f.value.length); }
  autoScroll = null;
}

// ---- Spil -----------------------------------------------------------------------

function playView() {
  if (!current) {
    const none = !Object.keys(songs()).length;
    return h('div', { class: 'tom-ark' }, h('h2', {}, 'Hvad spiller I først?'),
      h('p', { class: 'svag' }, none ? 'Jammet har ingen sange endnu.' : 'Vælg en sang, eller lad Jamelam finde en, som flest af jer kan.'),
      none ? h('button', { class: 'knap vigtig', onclick: () => editSong() }, 'Tilføj en sang') : h('button', { class: 'knap vigtig', onclick: nextSong }, icon('dice'), 'Overrask os'),
      none ? null : h('button', { class: 'knap kant', onclick: () => go('sange') }, 'Vælg en sang'),
      h('button', { class: 'knap kant', onclick: invite }, 'Få de andre med'));
  }
  const { song, sheet } = current;
  const view = h('div', {});
  if (song.link) {
    const t = shift();
    view.append(h('div', { class: 'linkbar' }, h('small', {}, sheet.total && t ? `Vælg Transpose ${signed(t)} dér, så passer akkorderne med dine.` : 'Alle får den samme version.'), linkButton(song.link)));
  }
  if (!sheet.total) {
    view.append(h('div', { class: 'tom-ark' }, h('h2', {}, 'Intet ark endnu'),
      h('p', { class: 'svag' }, song.link ? 'Åbn linket, eller skriv akkorderne ind, så alle følger det samme ark.' : 'Skriv akkorderne ind, så følger alle det samme ark.'),
      h('button', { class: 'knap vigtig', onclick: () => editSong(current.id) }, icon('edit'), 'Skriv akkorder')));
    return view;
  }
  const ark = renderSheet(sheet, { semis: shift(), key: handKey(), loop: state().loop });
  ark.style.setProperty('--ark', me.ark);
  view.append(ark);
  ui.marker = new Marker(ark);
  return view;
}

function linkButton(url) {
  const host = new URL(url).hostname.replace(/^(www|tabs)\./, '');
  return h('a', { class: 'knap', href: url, target: '_blank', rel: 'noopener noreferrer' }, icon('link'), /ultimate-guitar\.com$/.test(host) ? 'Ultimate Guitar' : 'Åbn link');
}

function onSheetClick(e) {
  if (tab !== 'spil' || !current) return;
  const loop = e.target.closest('[data-loop]');
  if (loop) { toggleLoop(Number(loop.dataset.loop)); return; }
  const el = e.target.closest('[data-seg]');
  if (!el) return;
  const id = Number(el.dataset.seg);
  const now = where().beat;
  const hits = current.sheet.events.filter((x) => x.seg === id);
  if (!hits.length) return;
  const to = hits.reduce((a, b) => (Math.abs(b.beat - now) < Math.abs(a.beat - now) ? b : a));
  jump(to.beat, current.sheet.sections[to.sec].name || 'starten');
}

function resumeFollow() { userScrollAt = 0; autoScroll = null; }

let sendTimer = 0;
function onScroll() {
  if (tab !== 'spil' || !leading() || performance.now() - userScrollAt > 1500) return;
  if (performance.now() - sendTimer < 160) { clearTimeout(ui.tail); ui.tail = setTimeout(sendLead, 180); return; }
  sendLead();
}
function sendLead() {
  if (!leading() || !ui.marker) return;
  sendTimer = performance.now();
  const box = ui.scene.getBoundingClientRect();
  const line = box.top + box.height * 0.3;
  let best = null;
  for (const e of current.sheet.events) {
    const el = ui.marker.map.get(e.seg)?.[0];
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.top <= line) { if (!best || r.top > best.top + 2) best = { top: r.top, beat: e.beat }; }
  }
  const beat = best ? best.beat : 0;
  if (beat !== state().anchorBeat) setState({ anchorBeat: beat, anchorTime: store.now(), playing: false });
}

function tick() {
  frame = requestAnimationFrame(tick);
  if (!ui.root || !current || !state()) { if (ui.count) ui.count.hidden = true; return; }
  const p = where();
  const s = state();
  const { sheet } = current;
  const counting = s.playing && p.countIn > 0 && tab === 'spil';
  ui.count.hidden = !counting;
  if (counting) { const n = String(Math.max(1, sheet.bpb - Math.ceil(p.countIn) + 1)); if (ui.count.textContent !== n) ui.count.textContent = n; }
  if (!sheet.total) return;
  const ev = eventAt(sheet, Math.min(p.beat, sheet.total - 0.001));
  if (ui.beats) {
    const b = s.playing && !p.ended ? (p.countIn ? sheet.bpb - Math.ceil(p.countIn) : Math.floor(p.beat % sheet.bpb)) : -1;
    if (b !== ui.beatOn) { [...ui.beats.children].forEach((c, i) => c.classList.toggle('on', i === b)); ui.beatOn = b; }
  }
  if (ui.nowChord !== ev) { ui.nowChord = ev; drawShapes(ev); if (tab === 'solo') drawSoloNow(ev); }
  if (Boolean(ui.ended) !== p.ended) { ui.ended = p.ended; drawBottom(); }
  if (tab !== 'spil' || !ui.marker) return;
  const el = ui.marker.show(ev, p.beat, !s.playing);
  const away = userScrollAt && performance.now() - userScrollAt < 9000 && !leading();
  if (ui.follow) ui.follow.hidden = !(away && s.playing);
  if (!el || away || leading()) return;
  follow(el);
}

// Arket ligger stille på linjen og glider, når der skiftes linje.
function follow(el) {
  const box = ui.scene;
  const r = el.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const want = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, box.scrollTop + r.top - b.top - box.clientHeight * 0.3));
  autoScroll ??= box.scrollTop;
  const gap = want - autoScroll;
  if (Math.abs(gap) < 0.6) return;
  autoScroll = matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(gap) > box.clientHeight * 1.5 ? want : autoScroll + gap * 0.11;
  box.scrollTop = autoScroll;
}

// ---- Bund: metronom, greb og styring ------------------------------------------------

function drawBottom() {
  ui.beats = null; ui.shapes = null; ui.follow = null; ui.beatOn = -1; ui.nowChord = undefined;
  if (!current || (tab !== 'spil' && tab !== 'solo')) { ui.bottom.replaceChildren(); return; }
  const s = state();
  const has = total() > 0;
  const mics = live(s.mic);
  const mode = s.follow === 'leder' && live(s.leader) ? [who(s.leader) === 'Du' ? 'Dig' : who(s.leader), ''] : mics ? ['Lyden', 'hoerer'] : ['Takt', ''];
  const c = capo();
  ui.heard = h('strong', {}, mode[0]);
  ui.follow = h('button', { type: 'button', class: 'knap vigtig foelg-igen', hidden: true, onclick: resumeFollow }, 'Følg med igen');
  ui.end = h('div', {});
  ui.bottom.replaceChildren(...[
    ui.follow,
    has ? (ui.beats = h('div', { class: 'slag', 'aria-hidden': 'true' }, Array.from({ length: current.sheet.bpb }, () => h('i')))) : null,
    ui.end,
    has && tab === 'spil' && me.greb ? (ui.shapes = h('div', { class: `greb ${me.instrument}` })) : null,
    h('div', { class: 'styr' },
      h('button', { type: 'button', class: 'afspil', disabled: !has, onclick: togglePlay, 'aria-label': s.playing && !ui.ended ? 'Stop' : 'Start for alle' }, icon(s.playing && !ui.ended ? 'stop' : 'play')),
      h('button', { type: 'button', class: 'vaelg', onclick: keyDialog }, h('small', {}, 'Toneart'), h('strong', {}, keyName(soundingKey()), c ? h('em', {}, ` capo ${c}`) : null)),
      h('button', { type: 'button', class: 'vaelg', onclick: tempoDialog }, h('small', {}, 'Tempo'), h('strong', {}, Math.round(s.bpm))),
      h('button', { type: 'button', class: `vaelg ${mode[1]}`, onclick: followDialog }, h('small', {}, 'Arket følger'), ui.heard)),
  ].filter(Boolean));
  drawEnd();
}

function drawEnd(only = false) {
  if (!ui.end || (only && !ui.ended)) return;
  if (!ui.ended) { ui.end.replaceChildren(); return; }
  const up = nextUp();
  const song = up && songs()[up.songId];
  ui.end.replaceChildren(h('div', { class: 'naeste' }, h('span', {}, h('small', {}, song ? 'Næste sang' : 'Køen er tom'), h('strong', {}, song ? song.title : 'Skal Jamelam vælge?')), h('button', { class: 'knap vigtig', onclick: nextSong }, song ? 'Spil den' : 'Overrask os')));
}

function shapeFor(chord) {
  if (!chord) return null;
  const name = transposeChord(chord, shift(), handKey());
  if (me.instrument === 'guitar') { const g = guitarShape(name); return g && svgFrag(guitarSvg(g)); }
  if (me.instrument === 'klaver') return svgFrag(pianoSvg({ ...chord, root: mod12(chord.root + shift()) }));
  return null;
}
function drawShapes(ev) {
  if (!ui.shapes || !ev) return;
  const next = nextChord(current.sheet, ev.beat);
  const cell = (label, chord, tabbed) => h('div', {}, shapeFor(chord), h('span', {}, h('small', {}, label), h('strong', {}, chord ? transposeChord(chord, shift(), handKey()) : tabbed ? 'Tab' : '–')));
  ui.shapes.replaceChildren(cell('Nu', ev.chord, !ev.chord), cell('Næste', next?.chord));
}

function keyDialog() {
  const box = h('div', { class: 'krop' });
  let last = '';
  const draw = () => {
    if (!current) return;
    const t = current.song.transpose || 0;
    const c = capo();
    last = `${t}/${c}/${current.id}`;
    const best = bestCapo(chordList(current.sheet), t);
    const setCapo = (n) => { me.capo[`${code}/${current.id}`] = Math.max(0, Math.min(11, n)); saveMe(); draw(); drawScene(); drawBottom(); };
    box.replaceChildren(...[
      h('div', { class: 'felt' }, h('span', {}, 'Fælles toneart'),
        h('div', { class: 'stepper' }, h('button', { onclick: () => setTranspose(t - 1), 'aria-label': 'En halv tone ned' }, '−'), h('div', {}, h('strong', {}, keyName(soundingKey())), h('small', {}, t ? `Arket er skrevet i ${keyName(current.key)} (${signed(t)})` : 'Som arket er skrevet')), h('button', { onclick: () => setTranspose(t + 1), 'aria-label': 'En halv tone op' }, '+'))),
      me.instrument === 'guitar' ? h('div', { class: 'felt' }, h('span', {}, 'Din capo'),
        h('div', { class: 'stepper' }, h('button', { onclick: () => setCapo(c - 1), 'aria-label': 'Capo ned' }, '−'), h('div', {}, h('strong', {}, c || 'Ingen'), h('small', {}, c ? `Du tager greb i ${keyName(handKey())}` : 'Kun på din telefon')), h('button', { onclick: () => setCapo(c + 1), 'aria-label': 'Capo op' }, '+'))) : null,
      me.instrument === 'guitar' && total() && best !== c ? h('button', { class: 'knap kant', onclick: () => setCapo(best) }, best ? `Capo ${best} giver flest åbne greb` : 'Uden capo får du flest åbne greb') : null,
      h('p', { class: 'svag' }, 'Tonearten skifter for alle og huskes til næste gang. Capoen er din egen.'),
    ].filter(Boolean));
  };
  draw();
  const poll = setInterval(() => { if (`${current?.song.transpose || 0}/${capo()}/${current?.id}` !== last) draw(); }, 150);
  dialog('Toneart', box, { onclose: () => clearInterval(poll) });
}

function tempoDialog() {
  const num = h('strong', {}, Math.round(state().bpm));
  let taps = [];
  const set = (v) => { setBpm(v); num.textContent = Math.round(state().bpm); };
  dialog('Tempo', h('div', { class: 'krop' },
    h('div', { class: 'stepper' }, h('button', { onclick: () => set(state().bpm - 2), 'aria-label': 'Langsommere' }, '−'), h('div', {}, num, h('small', {}, 'slag i minuttet')), h('button', { onclick: () => set(state().bpm + 2), 'aria-label': 'Hurtigere' }, '+')),
    h('button', { class: 'knap tap', onpointerdown: () => {
      const t = performance.now();
      if (t - (taps.at(-1) || 0) > 2200) taps = [];
      taps.push(t); taps = taps.slice(-9);
      const v = tapTempo(taps);
      if (v) set(v);
    } }, 'Tap tempoet her'),
    h('p', { class: 'svag' }, 'Tempoet skifter for alle og huskes på sangen.')));
}

function followDialog() {
  const box = h('div', { class: 'krop' });
  const d = dialog('Arket følger', box);
  const s = state();
  const mine = s.mic === store.uid && listener;
  const lead = leading();
  const opt = (on, title, text, onclick) => h('button', { type: 'button', 'aria-pressed': String(Boolean(on)), onclick: () => { d.close(); onclick(); } }, h('strong', {}, title), h('small', {}, text));
  box.append(h('div', { class: 'valg' },
    opt(s.follow !== 'leder' && !live(s.mic), 'Takt og tempo', 'Arket kører i jeres tempo. Tryk på en akkord for at rykke alle dertil.', () => { stopListening(); setState({ follow: 'takt', leader: null, mic: null }); }),
    opt(mine, mine ? 'Min telefon lytter' : 'Lad min telefon lytte', mine ? 'Tryk for at slukke mikrofonen.' : 'Mikrofonen hører akkorderne og retter arket, hvis I spiller hurtigere eller langsommere. Læg telefonen tæt på en guitar eller et klaver. Lyden bliver på telefonen.', () => (mine ? setState({ mic: null }) : startListening())),
    opt(lead, lead ? 'Du styrer' : 'Jeg styrer', lead ? 'Tryk for at slippe styringen.' : 'De andres ark følger, når du scroller. En bluetooth-pedal virker også.', () => setState(lead ? { follow: 'takt', leader: null } : { follow: 'leder', leader: store.uid, mic: null, playing: false, anchorBeat: where().beat, anchorTime: store.now(), loop: null }, lead ? null : { type: 'leder', text: '' }))));
}

// ---- Mikrofon -------------------------------------------------------------------------

async function startListening() {
  if (!navigator.mediaDevices?.getUserMedia) { toast('Browseren giver ikke adgang til mikrofonen her.'); return; }
  const { Listener } = await import('./mic.js');
  stopListening();
  const l = new Listener({
    context() {
      const s = state();
      if (!current || !s) return null;
      const p = where();
      return { id: `${current.id}/${current.sig}/${current.song.transpose || 0}/${manualRev}`, sheet: current.sheet, semis: current.song.transpose || 0, bpm: s.bpm, beat: p.beat, running: s.playing && !s.loop && !p.countIn && !p.ended };
    },
    correct({ beat, bpm }) { setState({ anchorBeat: beat, anchorTime: store.now(), bpm, micFix: true }); },
    heard({ loud, chord }) {
      if (!ui.heard || state()?.mic !== store.uid) return;
      const t = chord ? `Hører ${transposeChord(chord, shift(), handKey())}` : loud ? 'Lytter' : 'Stille';
      if (ui.heard.textContent !== t) ui.heard.textContent = t;
    },
  });
  try { await l.start(); } catch (e) {
    l.stop();
    toast(e.name === 'NotAllowedError' ? 'Mikrofonen er ikke tilladt. Slå den til for siden i browserens indstillinger.' : 'Mikrofonen kunne ikke startes.');
    return;
  }
  listener = l;
  setState({ mic: store.uid, follow: 'takt', leader: null });
}
function stopListening() { listener?.stop(); listener = null; }

// ---- Kø ----------------------------------------------------------------------------------

function songLine(id, ...right) {
  const s = songs()[id];
  const knows = knownBy(room.known, id, onlineIds());
  return h('li', {}, h('button', { type: 'button', class: 'sang', onclick: () => songMenu(id) }, h('strong', {}, s.title), h('small', {}, s.artist || (s.sheet ? '' : 'Uden ark'), ' ', knows.length ? blobs(knows) : null)), right);
}

function queueView() {
  const list = sortQueue(room.queue, room.votes).filter((q) => songs()[q.songId]);
  const here = onlineIds();
  const inQueue = new Set(list.map((q) => q.songId));
  const now = store.now();
  const common = Object.keys(songs()).filter((id) => id !== current?.id && !inQueue.has(id) && here.length && knownBy(room.known, id, here).length === here.length && now - (room.played?.[id] || 0) > 3 * 3600e3).slice(0, 4);
  return h('div', { class: 'panel' },
    h('div', { class: 'raekke' }, h('button', { class: 'knap vigtig', onclick: nextSong, disabled: !list.length }, icon('next'), 'Spil næste'), h('button', { class: 'knap', onclick: surpriseUs }, icon('dice'), 'Overrask os')),
    h('section', {}, h('h2', {}, 'Kø'),
      list.length ? h('ul', { class: 'liste' }, list.map((q) => {
        const mine = q.votes.includes(store.uid);
        return songLine(q.songId,
          h('button', { type: 'button', class: `stem${mine ? ' on' : ''}`, 'aria-pressed': String(mine), 'aria-label': `Stem på ${songs()[q.songId].title}. ${q.votes.length} stemmer`, onclick: () => toggleVote(q.id) }, '▲', q.votes.length),
          h('button', { type: 'button', class: 'round', 'aria-label': `Fjern ${songs()[q.songId].title} fra køen`, onclick: () => guard(store.update({ [`queue/${q.id}`]: null, [`votes/${q.id}`]: null })) }, icon('close')));
      })) : h('p', { class: 'svag', style: { 'margin-top': '8px' } }, 'Køen er tom. Læg sange i den fra Sange, så stemmer I om rækkefølgen.')),
    common.length ? h('section', {}, h('h2', {}, here.length > 1 ? 'Den kan I alle' : 'Dem kan du'), h('ul', { class: 'liste' }, common.map((id) => songLine(id, h('button', { type: 'button', class: 'stem', onclick: () => queueSong(id) }, 'I kø'))))) : null);
}

// ---- Sange -------------------------------------------------------------------------------

function songsView() {
  const here = onlineIds();
  const q = search.trim().toLowerCase();
  const ids = Object.keys(songs()).filter((id) => {
    const s = songs()[id];
    if (q && !`${s.title} ${s.artist || ''}`.toLowerCase().includes(q)) return false;
    return !filterKnown || knownBy(room.known, id, here).length === here.length;
  }).sort((a, b) => songs()[a].title.localeCompare(songs()[b].title, 'da'));
  return h('div', { class: 'panel' },
    h('div', { class: 'raekke' }, h('button', { class: 'knap vigtig', onclick: () => editSong() }, icon('plus'), 'Ny sang')),
    h('input', { id: 'soeg', type: 'search', placeholder: 'Søg i jeres sange', 'aria-label': 'Søg i jeres sange', value: search, oninput: (e) => { search = e.target.value; drawScene(); } }),
    segmented({ alle: 'Alle sange', kan: here.length > 1 ? 'Dem alle her kan' : 'Dem jeg kan' }, filterKnown ? 'kan' : 'alle', (v) => { filterKnown = v === 'kan'; drawScene(); }),
    ids.length ? h('ul', { class: 'liste' }, ids.map((id) => {
      const mine = Boolean(room.known?.[id]?.[store.uid]);
      return songLine(id,
        h('button', { type: 'button', class: `stem${mine ? ' on' : ''}`, 'aria-pressed': String(mine), onclick: () => toggleKnown(id) }, mine ? 'Kan den' : 'Kan jeg'),
        h('button', { type: 'button', class: 'round', 'aria-label': `Læg ${songs()[id].title} i kø`, onclick: () => queueSong(id) }, icon('plus')));
    })) : h('p', { class: 'svag' }, q ? 'Ingen af jeres sange passer. Tilføj den som ny.' : filterKnown ? 'Der er ingen sange endnu, som alle her har markeret. Tryk Kan jeg på dem, du kan.' : 'Ingen sange endnu.'));
}

function songMenu(id) {
  const s = songs()[id];
  if (!s) return;
  const act = (fn) => () => { d.close(); fn(); };
  const mine = Boolean(room.known?.[id]?.[store.uid]);
  const d = dialog(s.title, h('div', { class: 'krop' },
    id === current?.id ? null : h('button', { class: 'knap vigtig', onclick: act(() => playSong(id)) }, icon('play'), 'Spil nu for alle'),
    id === current?.id ? null : h('button', { class: 'knap', onclick: act(() => queueSong(id)) }, 'Læg i kø'),
    h('button', { class: 'knap', onclick: act(() => toggleKnown(id)) }, mine ? 'Jeg kan den ikke alligevel' : 'Den kan jeg'),
    s.link ? linkButton(s.link) : null,
    h('button', { class: 'knap', onclick: act(() => editSong(id)) }, icon('edit'), 'Rediger'),
    h('button', { class: 'knap kant', onclick: () => {
      d.close();
      const e = dialog('Slet sangen?', h('div', { class: 'krop' }, h('p', {}, `${s.title} forsvinder for alle i jammet. Det kan ikke fortrydes.`), h('button', { class: 'knap vigtig', onclick: () => {
        e.close();
        const map = { [`songs/${id}`]: null, [`known/${id}/${store.uid}`]: null };
        for (const [qid, q] of Object.entries(room.queue || {})) if (q.songId === id) { map[`queue/${qid}`] = null; map[`votes/${qid}`] = null; }
        guard(store.update(map));
      } }, 'Slet sangen'), h('button', { class: 'knap', onclick: () => e.close() }, 'Behold den')));
    } }, 'Slet')));
}

const EMPTY_TAB = 'e|----------------|\nB|----------------|\nG|----------------|\nD|----------------|\nA|----------------|\nE|----------------|\n';
const EXAMPLE = '[Vers]\nG D Em C x2\n\n[Omkvæd]\n| C D | G | C D | Em |\n\n[Vers]\n[Omkvæd]';

function editSong(id = null) {
  const s = id ? songs()[id] : { title: '', artist: '', link: '', key: '', bpm: 90, bpb: 4, sheet: '' };
  const title = h('input', { value: s.title, maxLength: 120, placeholder: 'Sangens navn' });
  const artist = h('input', { value: s.artist || '', maxLength: 120 });
  const link = h('input', { type: 'url', inputmode: 'url', value: s.link || '', maxLength: 400, placeholder: 'Indsæt linket til jeres version' });
  const key = h('input', { value: s.key || '', maxLength: 4, placeholder: 'Fx G eller Am', autocapitalize: 'characters' });
  const bpm = h('input', { type: 'number', inputmode: 'numeric', min: 30, max: 240, value: s.bpm || 90 });
  const bpb = h('select', {}, [[4, '4/4'], [3, '3/4'], [6, '6/8'], [2, '2/4'], [5, '5/4']].map(([v, t]) => h('option', { value: v, selected: v === (s.bpb || 4) }, t)));
  const text = h('textarea', { class: 'arktekst', value: s.sheet || '', maxLength: 20000, spellcheck: false, autocapitalize: 'off', autocomplete: 'off', placeholder: EXAMPLE });
  const err = h('p', { class: 'fejl', role: 'alert' });
  const view = h('div', { class: 'forhaandsvis' });
  const info = h('p', { class: 'svag' });
  const draw = () => {
    const sheet = parseSheet(text.value, Number(bpb.value));
    const k = parseKey(key.value) || guessKey(chordList(sheet));
    view.replaceChildren(sheet.sections.length ? renderSheet(sheet, { semis: 0, key: k }) : h('p', { class: 'svag', style: { padding: '14px' } }, 'Her ser du arket, mens du skriver.'));
    const sec = Math.round((sheet.total * 60) / (Number(bpm.value) || 90));
    info.textContent = sheet.total ? `${Math.round((sheet.total / sheet.bpb) * 10) / 10} takter, ca. ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} min.${parseKey(key.value) ? '' : ` Tonearten ligner ${keyName(k)}.`}` : '';
  };
  const insert = (t) => () => {
    const a = text.selectionStart;
    const before = text.value.slice(0, a);
    const block = t.includes('\n') || t.startsWith('[');
    const add = (block && before && !before.endsWith('\n') ? '\n' : '') + t;
    text.setRangeText(add, a, text.selectionEnd, 'end');
    text.focus(); draw();
  };
  link.addEventListener('input', () => {
    const f = songFromLink(link.value.trim());
    if (f?.title && !title.value) title.value = f.title;
    if (f?.artist && !artist.value) artist.value = f.artist;
  });
  [text, key, bpm, bpb].forEach((e) => e.addEventListener('input', draw));
  const find = h('button', { type: 'button', class: 'knap kant bred', style: { 'margin-top': '8px' }, onclick: () => window.open(`https://www.ultimate-guitar.com/search.php?search_type=title&value=${encodeURIComponent(`${artist.value} ${title.value}`.trim())}`, '_blank', 'noopener') }, icon('link'), 'Find version på Ultimate Guitar');
  const submit = () => {
    const f = link.value.trim() ? songFromLink(link.value.trim()) : null;
    if (!title.value.trim()) { err.textContent = 'Sangen mangler et navn.'; title.focus(); return; }
    if (link.value.trim() && !f) { err.textContent = 'Linket skal begynde med https://'; link.focus(); return; }
    if (key.value.trim() && !parseKey(capital(key.value))) { err.textContent = 'Skriv tonearten som fx G, Bb eller F#m.'; key.focus(); return; }
    const sheet = parseSheet(text.value, Number(bpb.value));
    const k = parseKey(capital(key.value)) || (sheet.total ? guessKey(chordList(sheet)) : null);
    const song = {
      title: title.value.trim(), artist: artist.value.trim(), sheet: text.value.trimEnd(), bpm: Math.min(240, Math.max(30, Number(bpm.value) || 90)), bpb: Number(bpb.value),
      transpose: s.transpose || 0, by: s.by || store.uid, at: s.at || store.now(), ...(f ? { link: f.url } : {}), ...(k ? { key: keyName(k) } : {}),
    };
    const sid = id || newId();
    d.close();
    guard(store.set(`songs/${sid}`, song).then(() => {
      if (id && state()?.songId === id && state().bpm !== song.bpm) setState({ bpm: song.bpm, ...reanchor(state(), store.now(), total()) });
      toast(id ? 'Sangen er gemt.' : `${song.title} er tilføjet.`);
    }));
    if (!id) guard(store.set(`known/${sid}/${store.uid}`, true));
  };
  const d = dialog(id ? 'Rediger sang' : 'Ny sang', h('div', { class: 'krop' },
    h('label', {}, h('span', {}, 'Titel'), title),
    h('label', {}, h('span', {}, 'Kunstner'), artist),
    h('div', {}, h('label', {}, h('span', {}, 'Fælles link'), link), find),
    h('div', { class: 'felt' }, h('span', {}, 'Akkorder'),
      h('p', { class: 'svag' }, 'Hver akkord er en takt. Skal to akkorder dele en takt, så sæt streger: | C D |'),
      h('div', { class: 'vaerktoej' }, [['Vers', '[Vers]\n'], ['Omkvæd', '[Omkvæd]\n'], ['Solo', '[Solo]\n'], ['|', '| '], ['× 2', ' x2'], ['Tab', EMPTY_TAB]].map(([l, t]) => h('button', { type: 'button', onclick: insert(t) }, l))),
      text, info),
    view,
    h('p', { class: 'svag' }, 'Skriv kun [Omkvæd] igen, så gentages det, du har skrevet. Egne ord til en linje skrives lige under akkorderne.'),
    h('div', { class: 'to' }, h('label', {}, h('span', {}, 'Toneart'), key), h('label', {}, h('span', {}, 'Tempo'), bpm)),
    h('label', {}, h('span', {}, 'Taktart'), bpb),
    h('div', { class: 'gem' }, err, h('button', { type: 'button', class: 'knap vigtig bred', onclick: submit }, id ? 'Gem' : 'Tilføj sangen'))), { full: true });
  draw();
}
const capital = (t) => { const v = t.trim(); return v ? v[0].toUpperCase() + v.slice(1) : ''; };

// ---- Solo ---------------------------------------------------------------------------------

function soloView() {
  if (!current) return h('div', { class: 'tom-ark' }, h('h2', {}, 'Vælg en sang først'), h('p', { class: 'svag' }, 'Så ser du her, hvilke toner der passer til den.'));
  const key = handKey();
  const c = capo();
  ui.solo = { neck: h('div', { class: 'halsboks' }), now: h('div', {}) };
  const view = h('div', { class: 'panel' },
    ui.solo.now,
    h('section', { style: { display: 'grid', gap: '12px' } },
      h('h2', {}, `${SCALES[me.scale].label} i ${keyName(key)}`),
      segmented(Object.fromEntries(Object.entries(SCALES).map(([k, v]) => [k, v.label])), me.scale, (v) => { me.scale = v; saveMe(); drawScene(); ui.nowChord = undefined; }),
      ui.solo.neck,
      h('p', { class: 'svag' }, `De røde toner er i akkorden lige nu og klinger altid rigtigt. De gule er sangens grundtone.${c ? ` Tæl båndene fra capoen på ${c}.` : ''}`)),
    h('section', { style: { display: 'grid', gap: '10px' } }, h('h2', {}, 'Akkorder, der ofte er med'),
      h('p', { class: 'svag' }, 'Kender du ikke sangen, så gæt på en af dem her.'),
      h('div', { class: 'toner rolig' }, diatonic(key).map((d) => h('span', {}, d.name, h('small', {}, d.roman))))));
  drawSoloNow(total() ? eventAt(current.sheet, Math.min(where().beat, total() - 0.001)) : null);
  return view;
}
function drawSoloNow(ev) {
  if (!ui.solo) return;
  const key = handKey();
  const chord = ev?.chord ? { ...ev.chord, root: mod12(ev.chord.root + shift()) } : null;
  const tones = chord ? chordPcs(chord) : [];
  const scale = scalePcs(key, me.scale);
  const left = ui.solo.neck.scrollLeft;
  ui.solo.neck.replaceChildren(svgFrag(me.instrument === 'klaver' ? pianoScaleSvg(scale, key.pc, tones) : neckSvg(scale, key.pc, tones, (pc) => spell(pc, key))));
  ui.solo.neck.scrollLeft = left;
  ui.solo.now.replaceChildren(h('h2', {}, chord ? `Nu: ${transposeChord(ev.chord, shift(), key)}` : 'Nu: ingen akkord'), h('div', { class: 'toner', style: { 'margin-top': '10px' } }, tones.map((t) => h('span', {}, spell(t, key)))));
}

// ---- Jam ------------------------------------------------------------------------------------

const jamUrl = () => `${location.origin}${location.pathname}#${code}`;
function qrBox(url) {
  const box = h('div', { class: 'qr', role: 'img', 'aria-label': 'QR-kode til jammet' });
  import('../vendor/qrcode.js').then(({ default: qrcode }) => {
    const q = qrcode(0, 'M'); q.addData(url); q.make();
    const n = q.getModuleCount();
    let p = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) p += `M${c} ${r}h1v1h-1z`;
    box.innerHTML = `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><path d="${p}" fill="#2B1233"/></svg>`;
  });
  return box;
}
async function share() {
  const data = { title: 'Jamelam', text: `Kom med i ${room.meta?.name || 'jammet'}`, url: jamUrl() };
  try {
    if (navigator.share) await navigator.share(data);
    else { await navigator.clipboard.writeText(data.url); toast('Linket er kopieret.'); }
  } catch (e) { if (e.name !== 'AbortError') toast(`Del koden ${code} i stedet.`); }
}
const inviteBody = () => [online ? null : h('p', { class: 'besked' }, 'Prøvetilstand: andre telefoner kan først være med, når Firebase er sat op.'), h('div', { class: 'kode' }, code), qrBox(jamUrl()), h('p', { class: 'svag' }, 'Scan koden med kameraet, eller skriv den på forsiden.'), h('button', { class: 'knap vigtig', onclick: share }, 'Del link')];
function invite() { dialog('Få de andre med', h('div', { class: 'krop', style: { 'justify-items': 'center', 'text-align': 'center' } }, inviteBody())); }

function jamView() {
  const all = Object.keys(room.members || {}).sort((a, b) => live(b) - live(a));
  const name = h('input', { value: me.name, maxLength: 30, 'aria-label': 'Dit navn', onchange: () => { if (name.value.trim()) { me.name = name.value.trim(); saveMe(); guard(joinAs()); } } });
  return h('div', { class: 'panel' },
    h('section', { style: { display: 'grid', gap: '14px', 'justify-items': 'start' } }, inviteBody()),
    h('section', {}, h('h2', {}, 'Med i jammet'), h('ul', { class: 'liste' }, all.map((u) => h('li', {}, blob(u, true), h('div', { class: 'sang' }, h('strong', {}, member(u).name), h('small', {}, `${INSTRUMENTS[member(u).instrument] || 'Andet'}${live(u) ? '' : ', ikke til stede'}`)))))),
    h('section', { style: { display: 'grid', gap: '16px' } }, h('h2', {}, 'Din telefon'),
      h('label', {}, h('span', {}, 'Navn'), name),
      h('div', { class: 'felt' }, h('span', {}, 'Du spiller'), segmented(INSTRUMENTS, me.instrument, (v) => { me.instrument = v; saveMe(); guard(joinAs()); })),
      h('div', { class: 'felt' }, h('span', {}, 'Tekststørrelse'), segmented({ 0.82: 'Lille', 1: 'Normal', 1.22: 'Stor', 1.5: 'Kæmpe' }, String(me.ark), (v) => { me.ark = Number(v); saveMe(); })),
      h('div', { class: 'felt' }, h('span', {}, 'Greb under arket'), segmented({ ja: 'Vis', nej: 'Skjul' }, me.greb ? 'ja' : 'nej', (v) => { me.greb = v === 'ja'; saveMe(); }))),
    h('button', { class: 'knap kant', onclick: leave }, 'Forlad jammet'));
}

// ---- Tastatur, pedal og skærm -----------------------------------------------------------------

document.addEventListener('keydown', (e) => {
  if (!ui.root || tab !== 'spil' || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  const dir = { PageDown: 1, ArrowDown: 1, ArrowRight: 1, PageUp: -1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (dir) { e.preventDefault(); step(dir); }
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); togglePlay(); }
});

let wake = null;
async function keepAwake() {
  if (!store || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  try { wake = await navigator.wakeLock.request('screen'); } catch { wake = null; }
}
document.addEventListener('visibilitychange', keepAwake);
document.addEventListener('pointerup', () => { if (store && (!wake || wake.released)) keepAwake(); });
window.addEventListener('hashchange', () => { const c = cleanCode(location.hash.slice(1)); if (!validCode(c)) return; if (!store) landing(); else if (c !== code) leave().then(() => { location.hash = c; }); });

landing();

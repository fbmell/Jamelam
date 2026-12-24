// Fælles tilstand for et jam. To udgaver med samme grænseflade:
// Firebase (alle telefoner) og en lokal prøvetilstand (kun denne browser).
import { firebaseConfig } from './config.js';

export const online = Boolean(firebaseConfig.databaseURL);
const ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679'; // uden tegn, der ligner hinanden: B8, S5, Z2, O0, I1L

export function newCode() {
  const bytes = crypto.getRandomValues(new Uint32Array(6));
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}
export const cleanCode = (t) => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const validCode = (c) => /^[ACDEFGHJKMNPQRTUVWXY34679]{6}$/.test(c);
export function newId() {
  const r = crypto.getRandomValues(new Uint32Array(2));
  return Date.now().toString(36) + r[0].toString(36).slice(0, 5) + r[1].toString(36).slice(0, 3);
}

let fb = null;
async function firebase() {
  if (!fb) {
    fb = (async () => {
      const sdk = await import('../vendor/firebase.js');
      const app = sdk.initializeApp(firebaseConfig);
      const auth = sdk.getAuth(app);
      await auth.authStateReady();
      const user = auth.currentUser || (await sdk.signInAnonymously(auth)).user;
      return { sdk, db: sdk.getDatabase(app), uid: user.uid };
    })();
    fb.catch(() => { fb = null; });
  }
  return fb;
}

async function firebaseStore(code, { create }) {
  const { sdk, db, uid } = await firebase();
  const at = (path) => sdk.ref(db, `rooms/${code}${path ? `/${path}` : ''}`);
  if (create) await sdk.set(at('meta'), { ...create, by: uid });
  else if (!(await sdk.get(at('meta'))).exists()) throw Object.assign(new Error('Ukendt kode'), { code: 'no-room' });
  let offset = 0;
  const offs = [sdk.onValue(sdk.ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() || 0; })];
  const conn = newId();
  return {
    uid,
    now: () => Date.now() + offset,
    on(path, cb, fail) { const off = sdk.onValue(at(path), (s) => cb(s.val()), fail); offs.push(off); return off; },
    set: (path, value) => sdk.set(at(path), value),
    update: (map) => sdk.update(at(''), map),
    presence(cb) {
      offs.push(sdk.onValue(sdk.ref(db, '.info/connected'), (s) => {
        cb(s.val() === true);
        if (s.val() !== true) return;
        const mine = at(`presence/${uid}/${conn}`);
        const failed = (e) => console.warn('presence', e);
        sdk.onDisconnect(mine).remove().catch(failed);
        sdk.set(mine, true).catch(failed);
      }));
    },
    async close() { offs.forEach((f) => f()); await sdk.remove(at(`presence/${uid}/${conn}`)).catch(() => {}); },
  };
}

function localStore(code, { create }) {
  const key = `jamelam.room.${code}`;
  const load = () => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  let tree = load();
  let uid = localStorage.getItem('jamelam.uid');
  if (!uid) { uid = newId(); localStorage.setItem('jamelam.uid', uid); }
  if (create) tree = { meta: { ...create, by: uid } };
  else if (!tree) throw Object.assign(new Error('Ukendt kode'), { code: 'no-room' });
  const subs = new Set();
  const read = (path) => path.split('/').reduce((n, k) => (n == null ? null : n[k] ?? null), tree);
  const fire = () => subs.forEach((s) => { const v = JSON.stringify(read(s.path)); if (v !== s.last) { s.last = v; s.cb(JSON.parse(v)); } });
  const write = (path, value) => {
    const keys = path.split('/');
    const last = keys.pop();
    let n = tree;
    for (const k of keys) n = n[k] ??= {};
    if (value === null || value === undefined) delete n[last]; else n[last] = JSON.parse(JSON.stringify(value));
  };
  const save = () => { try { localStorage.setItem(key, JSON.stringify(tree)); } catch { /* fuldt lager: jammet virker, men huskes ikke */ } fire(); };
  const listen = (e) => { if (e.key === key) { tree = load() || tree; fire(); } };
  window.addEventListener('storage', listen);
  if (create) save();
  return {
    uid,
    now: () => Date.now(),
    on(path, cb) { const s = { path, cb, last: undefined }; subs.add(s); queueMicrotask(fire); return () => subs.delete(s); },
    async set(path, value) { tree = load() || tree; write(path, value); save(); },
    async update(map) { tree = load() || tree; for (const [p, v] of Object.entries(map)) write(p, v); save(); },
    presence(cb) { cb(true); write(`presence/${uid}/tab`, true); save(); },
    async close() { window.removeEventListener('storage', listen); subs.clear(); },
  };
}

export async function openRoom(code, options = {}) {
  return online ? firebaseStore(code, options) : localStore(code, options);
}

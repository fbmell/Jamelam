// Små hjælpere til at bygge siden. Tekst sættes altid som tekst, aldrig som HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') for (const [n, val] of Object.entries(v)) el.style.setProperty(n, val);
    else if (k in el && !['list', 'form', 'role'].includes(k) && !k.startsWith('aria')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}

// Kun til SVG, som koden selv tegner ud fra tal og tonenavne.
export function svgBox(markup, cls = '') { const el = h('div', { class: cls }); el.innerHTML = markup; return el; }

const PATHS = {
  play: '<path d="M7 4.5v15l12-7.5z"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  next: '<path d="M5 5v14l9-7zM16 5h3v14h-3z"/>', plus: '<path d="M10.5 4h3v6.5H20v3h-6.5V20h-3v-6.5H4v-3h6.5z"/>',
  sheet: '<path d="M4 5h16v2.6H4zM4 10.7h16v2.6H4zM4 16.4h10V19H4z"/>',
  queue: '<path d="M4 5h11v2.6H4zM4 10.7h11v2.6H4zM4 16.4h7V19H4zM17 11v8l5-4z"/>',
  songs: '<path d="M9 4l11-2v13.2a3.3 3.3 0 1 1-2.6-3.2V6.6L11.6 7.700v9.8A3.3 3.300 0 1 1 9 14.300z"/>',
  neck: '<path d="M3 5h18v2H3zM3 11h18v2H3zM3 17h18v2H3z"/><circle cx="8" cy="6" r="3"/><circle cx="15" cy="12" r="3"/><circle cx="8" cy="18" r="3"/>',
  people: '<circle cx="8" cy="8" r="3.700"/><circle cx="17" cy="9" r="2.800"/><path d="M1.500 20c0-4 2.900-6.500 6.500-6.500s6.500 2.500 6.500 6.500zM16 20c0-2.300-.700-4.300-2-5.800 3.700-1.300 8.500.300 8.500 5.800z"/>',
  close: '<path d="M6.200 4.200L12 10l5.800-5.800 2 2L14 12l5.800 5.800-2 2L12 14l-5.800 5.800-2-2L10 12 4.200 6.200z"/>',
  link: '<path d="M13 4h7v7l-2.600-2.600-6.900 6.900-1.800-1.800 6.900-6.900zM5 6h5v2.500H6.500v9h9V14H18v6H4V6z"/>',
  loop: '<path d="M7 6h10a4 4 0 0 1 4 4v3h-2.600v-3A1.500 1.500 0 0 0 17 8.500H7V11L2.500 7.200 7 3.500zM17 18H7a4 4 0 0 1-4-4v-3h2.600v3A1.500 1.500 0 0 0 7 15.500h10V13l4.500 3.800-4.500 3.700z"/>',
  mic: '<rect x="8.500" y="2.500" width="7" height="12" rx="3.500"/><path d="M5 11h2.300a4.700 4.700 0 0 0 9.400 0H19a7 7 0 0 1-5.800 6.900V21h-2.400v-3.100A7 7 0 0 1 5 11z"/>',
  dice: '<path fill-rule="evenodd" d="M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm2 3.500a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm8 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm-4 3.800a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm-4 3.800a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm8 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400z"/>',
  edit: '<path d="M4 16.500V20h3.500L18 9.500 14.500 6zM16 4.500L19.500 8l1.400-1.400a1.500 1.500 0 0 0 0-2.100l-1.400-1.400a1.500 1.500 0 0 0-2.100 0z"/>',
};
export const icon = (name) => { const s = h('span', { class: 'icon', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor">${PATHS[name]}</svg>`; return s; };

export function dialog(title, body, { full = false, onclose } = {}) {
  const d = h('dialog', { class: full ? 'sheet full' : 'sheet', 'aria-label': title });
  const close = () => d.close();
  d.append(h('header', {}, h('h2', {}, title), h('button', { class: 'round', type: 'button', onclick: close, 'aria-label': 'Luk' }, icon('close'))));
  d.append(typeof body === 'function' ? body(close) : body);
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  d.addEventListener('close', () => { d.remove(); onclose?.(); });
  document.body.append(d);
  d.showModal();
  return d;
}

let toastTimer;
export function toast(text) {
  let t = document.querySelector('.toast');
  if (!t) { t = h('div', { class: 'toast', role: 'status' }); document.body.append(t); }
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  host.append(t);
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

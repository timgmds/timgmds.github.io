// Petits utilitaires d'interface : création d'éléments, dates, toasts, fenêtres modales, menus.

// append() ignore null / false et aplatit les tableaux (pratique pour les enfants conditionnels).
const nativeAppend = Element.prototype.append;
Element.prototype.append = function (...nodes) {
  return nativeAppend.apply(this, nodes.flat(Infinity).filter((n) => n != null && n !== false));
};

/** h('div.cls#id', {attrs}, ...enfants) */
export function h(sel, attrs, ...children) {
  const m = /^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i.exec(sel) || [];
  const el = document.createElement(m[1] || 'div');
  for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs);
    attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else if (k in el && k !== 'list' && k !== 'form' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const $ = (s, root = document) => root.querySelector(s);

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

// ---------- Icônes (SVG en ligne, style trait) ----------
const ICONS = {
  branch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  tag: 'M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8zM7 7h.01',
  cloud: 'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z',
  commit: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 12h6M16 12h6',
  folder: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M19 12l-7 7-7-7',
  merge: 'M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21V9a9 9 0 0 0 9 9',
  squash: 'M4 14h16M4 10h16M12 3v4M12 21v-4M9 6l3 3 3-3M9 18l3-3 3 3',
  refresh: 'M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0 1 14.8-3.4L23 10M1 14l4.7 4.4A9 9 0 0 0 20.5 15',
  history: 'M3 3v5h5M3.05 13A9 9 0 1 0 6 5.3L3 8M12 7v5l4 2',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  copy: 'M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M20 6L9 17l-5-5',
  x: 'M18 6L6 18M6 6l12 12',
  undo: 'M3 7v6h6M21 17a9 9 0 0 0-15-6.7L3 13',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  more: 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  chart: 'M18 20V10M12 20V4M6 20v-6',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  box: 'M21 16V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.7zM3.3 7L12 12l8.7-5M12 22V12',
  external: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3',
  warn: 'M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
  home: 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10',
  cherry: 'M7 18a3 3 0 1 0 0-.01M17 18a3 3 0 1 0 0-.01M7 15c0-6 5-10 10-12M17 15c0-4-2-8-4-10',
  eye: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  key: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.78 7.78 5.5 5.5 0 0 1 7.78-7.78zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4',
};

export function icon(name, size = 16) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name] || ICONS.commit);
  svg.append(p);
  return svg;
}

// ---------- Dates ----------
const dtf = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const dtfLong = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'medium' });
const df = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });
const rtf = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });

export const fmtDate = (t) => (t ? dtf.format(new Date(t * 1000)) : '—');
export const fmtDateLong = (t) => (t ? dtfLong.format(new Date(t * 1000)) : '—');
export const fmtDay = (t) => (t ? df.format(new Date(t * 1000)) : '—');

export function fmtRelative(t) {
  if (!t) return '—';
  const diff = t - Date.now() / 1000;
  const a = Math.abs(diff);
  if (a < 60) return 'à l\'instant';
  if (a < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (a < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  if (a < 86400 * 365) return rtf.format(Math.round(diff / (86400 * 30)), 'month');
  return rtf.format(Math.round(diff / (86400 * 365)), 'year');
}

/** Valeur pour <input type="datetime-local"> à partir d'un timestamp, dans le fuseau local. */
export function toLocalInput(t) {
  const d = new Date(t * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function fromLocalInput(v) {
  const d = new Date(v);
  if (isNaN(d)) return null;
  const off = -d.getTimezoneOffset();
  const sign = off < 0 ? '-' : '+';
  const a = Math.abs(off);
  return { time: Math.floor(d.getTime() / 1000), tz: `${sign}${String(Math.floor(a / 60)).padStart(2, '0')}${String(a % 60).padStart(2, '0')}` };
}

export function fmtSize(n) {
  if (n == null) return '';
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} Ko`;
  return `${(n / 1024 / 1024).toFixed(1)} Mo`;
}

export const short = (sha) => (sha || '').slice(0, 8);

export function initials(name) {
  return (name || '?')
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

export function colorFor(str) {
  let hsh = 0;
  for (const ch of str || '') hsh = (hsh * 31 + ch.charCodeAt(0)) | 0;
  return `hsl(${Math.abs(hsh) % 360} 55% 48%)`;
}

export function avatar(name, email, size = 22) {
  return h('span.avatar', { title: `${name} <${email}>`, style: { background: colorFor(email || name), width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.42) + 'px' } }, initials(name));
}

// ---------- Toasts ----------
export function toast(message, { type = 'info', action, duration = 5000 } = {}) {
  const box = $('#toasts');
  const el = h(`div.toast.${type}`, h('span.toast-msg', message));
  if (action) el.append(h('button.btn.small', { onclick: () => { action.run(); el.remove(); } }, action.label));
  el.append(h('button.toast-x', { onclick: () => el.remove(), title: 'Fermer' }, icon('x', 14)));
  box.append(el);
  if (duration) setTimeout(() => el.remove(), type === 'error' ? Math.max(duration, 9000) : duration);
}

// ---------- Modales ----------
export function modal({ title, body, actions = [], wide = false, full = false, onClose }) {
  const overlay = h('div.overlay');
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose && onClose();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);
  const footer = h('div.modal-actions');
  const dlg = h(`div.modal${wide ? '.wide' : ''}${full ? '.full' : ''}`, { role: 'dialog', 'aria-modal': 'true' },
    h('div.modal-head', h('h2', title), h('button.icon-btn', { onclick: close, title: 'Fermer (Échap)' }, icon('x'))),
    h('div.modal-body', body),
    actions.length ? footer : null
  );
  for (const a of actions) {
    footer.append(
      h(`button.btn${a.primary ? '.primary' : ''}${a.danger ? '.danger' : ''}`, {
        onclick: async (e) => {
          const btn = e.currentTarget;
          if (a.run) {
            btn.disabled = true;
            try {
              const r = await a.run();
              if (r !== false) close();
            } finally {
              btn.disabled = false;
            }
          } else close();
        },
      }, a.label)
    );
  }
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });
  overlay.append(dlg);
  document.body.append(overlay);
  const first = dlg.querySelector('[autofocus], textarea, input, select');
  if (first) setTimeout(() => first.focus(), 30);
  return { close, el: dlg };
}

export function confirmDialog({ title, message, confirm = 'Confirmer', danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    modal({
      title,
      body: typeof message === 'string' ? h('p.pre', message) : message,
      actions: [
        { label: 'Annuler', run: () => { done = true; resolve(false); } },
        { label: confirm, primary: !danger, danger, run: () => { done = true; resolve(true); } },
      ],
      onClose: () => { if (!done) resolve(false); },
    });
  });
}

export function promptDialog({ title, label, value = '', placeholder = '', confirm = 'Valider', extra }) {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input.input', { value, placeholder, autofocus: true });
    const submit = () => { done = true; resolve(input.value.trim()); m.close(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    const m = modal({
      title,
      body: h('div.form', h('label.field', h('span', label), input), extra || null),
      actions: [
        { label: 'Annuler' },
        { label: confirm, primary: true, run: () => { done = true; resolve(input.value.trim()); } },
      ],
      onClose: () => { if (!done) resolve(null); },
    });
  });
}

// ---------- Menu contextuel ----------
export function contextMenu(x, y, items) {
  document.querySelectorAll('.ctx-menu').forEach((m) => m.remove());
  const menu = h('div.ctx-menu', { role: 'menu' });
  for (const it of items) {
    if (!it) continue;
    if (it === '-') {
      menu.append(h('div.ctx-sep'));
      continue;
    }
    menu.append(
      h(`button.ctx-item${it.danger ? '.danger' : ''}`, {
        disabled: !!it.disabled,
        title: it.hint || '',
        onclick: () => { menu.remove(); it.run(); },
      }, it.icon ? icon(it.icon, 15) : h('span.icon-space'), h('span', it.label))
    );
  }
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  menu.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  const off = (e) => {
    if (!menu.contains(e.target)) {
      menu.remove();
      document.removeEventListener('mousedown', off, true);
    }
  };
  setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  const esc = (e) => { if (e.key === 'Escape') { menu.remove(); document.removeEventListener('keydown', esc); } };
  document.addEventListener('keydown', esc);
}

export async function copy(text, what = 'Copié') {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} : ${text.length > 40 ? text.slice(0, 40) + '…' : text}`, { duration: 2000 });
  } catch {
    toast('Copie impossible', { type: 'error' });
  }
}

export function storage(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
export function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

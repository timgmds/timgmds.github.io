// Calcul des nouveaux horaires (fonctions pures, sans DOM : testées par tests/test-timeplan.mjs).
// Les heures sont en secondes Unix ; les jours et plages horaires s'entendent dans le fuseau local.

const DAY = 86400;

/** Fuseau local à un instant donné, au format git (+0100). */
export function tzAt(t) {
  const off = -new Date(t * 1000).getTimezoneOffset();
  const sign = off < 0 ? '-' : '+';
  const a = Math.abs(off);
  return `${sign}${String(Math.floor(a / 60)).padStart(2, '0')}${String(a % 60).padStart(2, '0')}`;
}

function parseHM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
  if (!m) throw new Error(`Heure invalide : « ${s} »`);
  return { h: Math.min(23, +m[1]), m: Math.min(59, +m[2]) };
}

function dayOk(date, days) {
  const wd = date.getDay(); // 0 = dimanche
  if (days === 'week') return wd >= 1 && wd <= 5;
  if (days === 'weekend') return wd === 0 || wd === 6;
  return true;
}

/**
 * Créneaux disponibles entre start et end.
 * window = { from: 'HH:MM', to: 'HH:MM' } (une plage qui passe minuit est acceptée) ou null.
 * days = 'all' | 'week' | 'weekend'
 */
export function buildIntervals(start, end, { window = null, days = 'all' } = {}) {
  if (!(end > start)) throw new Error('La fin doit être après le début.');
  if (!window && days === 'all') return [[start, end]];
  const out = [];
  const from = window ? parseHM(window.from) : { h: 0, m: 0 };
  const to = window ? parseHM(window.to) : { h: 0, m: 0 };
  const crossesMidnight = !window || to.h * 60 + to.m <= from.h * 60 + from.m;
  const first = new Date(start * 1000);
  // on part de la veille pour attraper une plage de nuit commencée la veille
  const cursor = new Date(first.getFullYear(), first.getMonth(), first.getDate() - 1);
  for (let guard = 0; guard < 3700; guard++) {
    const y = cursor.getFullYear();
    const mo = cursor.getMonth();
    const d = cursor.getDate();
    const s = new Date(y, mo, d, from.h, from.m).getTime() / 1000;
    const e = new Date(y, mo, d + (crossesMidnight ? 1 : 0), to.h, to.m).getTime() / 1000;
    if (s >= end) break;
    if (dayOk(cursor, days)) {
      const a = Math.max(s, start);
      const b = Math.min(e, end);
      if (b > a) out.push([a, b]);
    }
    cursor.setDate(d + 1);
  }
  if (!out.length) throw new Error('Aucun créneau disponible sur cette période avec ces contraintes.');
  return out;
}

function positionToTime(intervals, pos) {
  let rest = pos;
  for (const [a, b] of intervals) {
    const len = b - a;
    if (rest <= len) return a + rest;
    rest -= len;
  }
  return intervals[intervals.length - 1][1];
}

/** Garantit des positions croissantes espacées d'au moins `gap` secondes, sans dépasser total. */
function enforceGap(pos, total, gap) {
  for (let i = 1; i < pos.length; i++) if (pos[i] < pos[i - 1] + gap) pos[i] = pos[i - 1] + gap;
  if (pos[pos.length - 1] > total) {
    // pas la place : on retombe sur un espacement régulier
    const step = pos.length > 1 ? total / (pos.length - 1) : 0;
    return pos.map((_, i) => i * step);
  }
  return pos;
}

/**
 * n horaires croissants répartis entre start et end.
 * mode : 'even' (régulier), 'natural' (régulier avec des variations), 'random' (aléatoire)
 */
export function spreadTimes(n, start, end, { mode = 'even', window = null, days = 'all', rng = Math.random } = {}) {
  if (n <= 0) return [];
  const intervals = buildIntervals(start, end, { window, days });
  const total = intervals.reduce((s, [a, b]) => s + (b - a), 0);
  const step = n > 1 ? total / (n - 1) : 0;
  let pos;
  if (mode === 'random') {
    pos = Array.from({ length: n }, () => rng() * total).sort((a, b) => a - b);
  } else if (mode === 'natural') {
    // les extrémités bougent vers l'intérieur : pas d'horaire « pile » sur le début ou la fin
    const room = n > 1 ? 0.35 * step : 0.35 * total;
    pos = Array.from({ length: n }, (_, i) => {
      const base = n > 1 ? i * step : total / 2;
      if (i === 0) return Math.min(total, base + rng() * room);
      if (i === n - 1) return Math.max(0, base - rng() * room);
      return Math.min(total, Math.max(0, base + (rng() - 0.5) * 2 * room));
    }).sort((a, b) => a - b);
  } else {
    pos = Array.from({ length: n }, (_, i) => (n > 1 ? i * step : 0));
  }
  pos = enforceGap(pos, total, Math.min(60, n > 1 ? total / (n - 1) : 60));
  return pos.map((p) => Math.round(positionToTime(intervals, p)));
}

/** « +2 h 15 min », « −3 j », « = » */
export function formatDelta(sec) {
  if (!sec) return '=';
  const sign = sec > 0 ? '+' : '−';
  let a = Math.abs(Math.round(sec));
  const d = Math.floor(a / DAY);
  a -= d * DAY;
  const h = Math.floor(a / 3600);
  a -= h * 3600;
  const m = Math.floor(a / 60);
  const s = a - m * 60;
  const parts = [];
  if (d) parts.push(`${d} j`);
  if (h) parts.push(`${h} h`);
  if (m && d === 0) parts.push(`${m} min`);
  if (!parts.length) parts.push(`${s} s`);
  return `${sign}${parts.join(' ')}`;
}

/**
 * Alertes pour chaque ligne (ordre : du plus ancien au plus récent).
 * rows = [{ sha, parents, time }], boundary = { time } | null
 */
export function checkOrder(rows, { boundary = null, now = Date.now() / 1000 } = {}) {
  const timeOf = new Map(rows.map((r) => [r.sha, r.time]));
  return rows.map((r) => {
    const warnings = [];
    const parentTimes = r.parents.filter((p) => timeOf.has(p)).map((p) => timeOf.get(p));
    if (parentTimes.some((t) => r.time < t)) warnings.push('Plus ancien que le commit précédent');
    if (boundary && r.time < boundary.time) warnings.push('Plus ancien que le dernier commit poussé');
    if (r.time > now + 60) warnings.push('Dans le futur');
    return warnings;
  });
}

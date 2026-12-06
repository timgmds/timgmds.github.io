// Calcul des voies (lanes) du graphe des commits et dessin SVG ligne par ligne.
export const ROW_H = 32;
export const LANE_W = 16;
const PALETTE = ['#4f8cff', '#2fbf71', '#f5a524', '#e5484d', '#a371f7', '#14b8a6', '#ec4899', '#84cc16', '#f97316', '#06b6d4'];
export const laneColor = (i) => PALETTE[i % PALETTE.length];

/**
 * commits : liste ordonnée enfants avant parents (git log --date-order).
 * Renvoie pour chaque ligne { col, segs: [[c1, y1, c2, y2]], width } avec y ∈ {0: haut, 1: milieu, 2: bas}.
 */
export function layoutGraph(commits) {
  const lanes = [];
  const rows = [];
  let maxWidth = 1;
  for (const c of commits) {
    const before = lanes.slice();
    let col = lanes.indexOf(c.sha);
    if (col < 0) {
      col = lanes.indexOf(null);
      if (col < 0) col = lanes.length;
    }
    const segs = [];
    for (let j = 0; j < before.length; j++) {
      if (before[j] == null) continue;
      if (before[j] === c.sha) segs.push([j, 0, col, 1, j]);
      else segs.push([j, 0, j, 2, j]);
    }
    for (let j = 0; j < lanes.length; j++) if (lanes[j] === c.sha) lanes[j] = null;
    lanes[col] = null;
    c.parents.forEach((p, idx) => {
      let k = lanes.indexOf(p);
      if (k < 0) {
        if (idx === 0) k = col;
        else {
          k = lanes.indexOf(null);
          if (k < 0 || k === col) {
            const free = lanes.findIndex((v, i) => v == null && i !== col);
            k = free >= 0 ? free : Math.max(lanes.length, col + 1);
          }
        }
        lanes[k] = p;
      }
      segs.push([col, 1, k, 2, idx === 0 ? col : k]);
    });
    while (lanes.length && lanes[lanes.length - 1] == null) lanes.pop();
    const width = Math.max(before.length, lanes.length, col + 1);
    maxWidth = Math.max(maxWidth, width);
    rows.push({ col, segs, width });
  }
  return { rows, maxWidth };
}

const NS = 'http://www.w3.org/2000/svg';
const x = (c) => LANE_W / 2 + c * LANE_W + 4;
const y = (v) => (v * ROW_H) / 2;

/** SVG d'une ligne du graphe. */
export function rowSvg(row, width, { isHead, isMerge, dim }) {
  const svg = document.createElementNS(NS, 'svg');
  const w = width * LANE_W + 8;
  svg.setAttribute('width', w);
  svg.setAttribute('height', ROW_H);
  svg.setAttribute('class', 'graph-svg');
  for (const [c1, y1, c2, y2, colorLane] of row.segs) {
    const p = document.createElementNS(NS, 'path');
    const X1 = x(c1), Y1 = y(y1), X2 = x(c2), Y2 = y(y2);
    let d;
    if (X1 === X2) d = `M${X1} ${Y1}L${X2} ${Y2}`;
    else {
      const ym = (Y1 + Y2) / 2;
      d = `M${X1} ${Y1}C${X1} ${ym} ${X2} ${ym} ${X2} ${Y2}`;
    }
    p.setAttribute('d', d);
    p.setAttribute('stroke', laneColor(colorLane));
    p.setAttribute('class', 'graph-line');
    svg.append(p);
  }
  const cx = x(row.col);
  const cy = y(1);
  const color = laneColor(row.col);
  if (isHead) {
    const ring = document.createElementNS(NS, 'circle');
    ring.setAttribute('cx', cx);
    ring.setAttribute('cy', cy);
    ring.setAttribute('r', 7.5);
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', color);
    ring.setAttribute('stroke-width', 2);
    svg.append(ring);
  }
  const dot = document.createElementNS(NS, 'circle');
  dot.setAttribute('cx', cx);
  dot.setAttribute('cy', cy);
  dot.setAttribute('r', isMerge ? 4 : 4.5);
  dot.setAttribute('fill', isMerge ? 'var(--bg)' : color);
  dot.setAttribute('stroke', color);
  dot.setAttribute('stroke-width', isMerge ? 2.5 : 1.5);
  if (dim) dot.setAttribute('opacity', '0.55');
  svg.append(dot);
  return svg;
}

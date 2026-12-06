// Affichage d'un diff unifié (vue ligne à ligne ou côte à côte) et d'un fichier avec numéros de ligne.
import { h } from './util.js';

export function parseDiff(text) {
  const hunks = [];
  let cur = null;
  let oldN = 0;
  let newN = 0;
  let binary = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('@@')) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
      oldN = m ? +m[1] : 0;
      newN = m ? +m[2] : 0;
      cur = { header: line, context: m ? m[3].trim() : '', lines: [] };
      hunks.push(cur);
      continue;
    }
    if (/^Binary files .* differ$/.test(line)) binary = true;
    if (!cur) continue;
    if (line.startsWith('+')) cur.lines.push({ type: 'add', text: line.slice(1), newN: newN++ });
    else if (line.startsWith('-')) cur.lines.push({ type: 'del', text: line.slice(1), oldN: oldN++ });
    else if (line.startsWith('\\')) cur.lines.push({ type: 'note', text: line.slice(2) });
    else if (line.startsWith(' ') || line === '') {
      cur.lines.push({ type: 'ctx', text: line.slice(1), oldN: oldN++, newN: newN++ });
    }
  }
  // retire la ligne de contexte fantôme produite par le \n final
  const last = hunks[hunks.length - 1];
  if (last && last.lines.length) {
    const l = last.lines[last.lines.length - 1];
    if (l.type === 'ctx' && l.text === '' && text.endsWith('\n')) last.lines.pop();
  }
  return { hunks, binary };
}

function visibleText(t) {
  return t.replace(/\r$/, '') || '​';
}

export function renderDiff(text, { mode = 'unified' } = {}) {
  const { hunks, binary } = parseDiff(text || '');
  if (binary) return h('div.empty-state', 'Fichier binaire : les différences ne peuvent pas être affichées.');
  if (!hunks.length) return h('div.empty-state', 'Aucune différence de contenu (changement de nom ou de droits uniquement).');
  return mode === 'split' ? renderSplit(hunks) : renderUnified(hunks);
}

function renderUnified(hunks) {
  const table = h('table.diff');
  for (const hk of hunks) {
    table.append(h('tr.hunk', h('td.ln', '…'), h('td.ln', '…'), h('td.code', hk.header)));
    for (const l of hk.lines) {
      if (l.type === 'note') {
        table.append(h('tr.note', h('td.ln'), h('td.ln'), h('td.code', l.text)));
        continue;
      }
      table.append(
        h(`tr.${l.type}`,
          h('td.ln', l.type === 'add' ? '' : l.oldN),
          h('td.ln', l.type === 'del' ? '' : l.newN),
          h('td.code', h('span.sign', l.type === 'add' ? '+' : l.type === 'del' ? '−' : ' '), visibleText(l.text))
        )
      );
    }
  }
  return h('div.diff-wrap', table);
}

function renderSplit(hunks) {
  const table = h('table.diff.split');
  for (const hk of hunks) {
    table.append(h('tr.hunk', h('td.ln', '…'), h('td.code', { colSpan: 3 }, hk.header)));
    const lines = hk.lines.filter((l) => l.type !== 'note');
    for (let i = 0; i < lines.length; ) {
      const l = lines[i];
      if (l.type === 'ctx') {
        table.append(h('tr.ctx', h('td.ln', l.oldN), h('td.code', visibleText(l.text)), h('td.ln', l.newN), h('td.code', visibleText(l.text))));
        i++;
        continue;
      }
      const dels = [];
      const adds = [];
      while (i < lines.length && lines[i].type === 'del') dels.push(lines[i++]);
      while (i < lines.length && lines[i].type === 'add') adds.push(lines[i++]);
      const n = Math.max(dels.length, adds.length);
      for (let k = 0; k < n; k++) {
        const d = dels[k];
        const a = adds[k];
        table.append(
          h('tr',
            h(`td.ln${d ? '.del' : '.blank'}`, d ? d.oldN : ''),
            h(`td.code${d ? '.del' : '.blank'}`, d ? visibleText(d.text) : ''),
            h(`td.ln${a ? '.add' : '.blank'}`, a ? a.newN : ''),
            h(`td.code${a ? '.add' : '.blank'}`, a ? visibleText(a.text) : '')
          )
        );
      }
    }
  }
  return h('div.diff-wrap', table);
}

export function renderFile(content, { highlightLines } = {}) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  const table = h('table.diff.file');
  lines.forEach((l, i) => table.append(h(`tr${highlightLines && highlightLines.has(i + 1) ? '.add' : ''}`, h('td.ln', i + 1), h('td.code', l || '​'))));
  return h('div.diff-wrap', table);
}

export function diffStats(text) {
  let add = 0;
  let del = 0;
  for (const line of (text || '').split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) add++;
    else if (line.startsWith('-') && !line.startsWith('---')) del++;
  }
  return { add, del };
}

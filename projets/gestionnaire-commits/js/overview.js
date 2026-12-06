// Vue « Vue d'ensemble » : chiffres clés, activité, contributeurs, branches.
import { api } from './api.js';
import { h, clear, icon, fmtDay, fmtRelative, fmtDate, avatar, short } from './util.js';
import { app, select, runAction } from './state.js';

export function mountOverview(root) {
  let scope = 'head';

  async function render() {
    const info = app.state.info;
    if (!info) return;
    clear(root).append(h('div.loading', 'Calcul des statistiques…'));
    let s;
    try {
      s = await api.get('stats', { scope });
    } catch (e) {
      clear(root).append(h('div.empty-state.error', e.message));
      return;
    }
    const refs = app.state.refs;
    const branches = refs.filter((r) => r.type === 'branch');
    const remotes = refs.filter((r) => r.type === 'remote');
    const tags = refs.filter((r) => r.type === 'tag');
    const unpushed = app.state.commits.filter((c) => !c.pushed).length;

    const card = (ic, label, value, sub) => h('div.stat-card', h('div.sc-icon', icon(ic, 18)), h('div', h('div.sc-value', value), h('div.sc-label', label), sub ? h('div.sc-sub', sub) : null));

    clear(root).append(
      h('div.overview',
        h('div.ov-head',
          h('div', h('h2', info.name), h('div.muted.small', info.root)),
          h('span.spacer'),
          h('div.seg',
            h(`button.seg-btn${scope === 'head' ? '.active' : ''}`, { onclick: () => { scope = 'head'; render(); } }, 'Branche courante'),
            h(`button.seg-btn${scope === 'all' ? '.active' : ''}`, { onclick: () => { scope = 'all'; render(); } }, 'Toutes les branches')
          )
        ),
        h('div.stat-grid',
          card('commit', 'commits', s.total.toLocaleString('fr-FR'), scope === 'head' ? `sur ${info.branch || 'HEAD'}` : 'toutes branches'),
          card('user', 'contributeurs', s.authors.length),
          card('branch', 'branches locales', branches.length, `${remotes.length} distante${remotes.length > 1 ? 's' : ''}`),
          card('tag', 'tags', tags.length),
          card('file', 'fichiers suivis', (s.fileTotal || 0).toLocaleString('fr-FR')),
          card('clock', 'premier commit', s.first ? fmtDay(s.first) : '—', s.first ? fmtRelative(s.first) : ''),
          card('history', 'dernier commit', s.last ? fmtDay(s.last) : '—', s.last ? fmtRelative(s.last) : ''),
          card('upload', 'commits non poussés', unpushed, info.upstream ? `suivi : ${info.upstream.name}` : 'pas de branche distante suivie')
        ),
        h('section.ov-section', h('h3', 'Activité des 12 derniers mois'), calendar(s.days)),
        h('div.ov-cols',
          h('section.ov-section', h('h3', 'Contributeurs'), contributors(s.authors, s.total)),
          h('section.ov-section', h('h3', 'Jours de la semaine'), bars(['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'], s.weekdays), h('h3', 'Heures de la journée'), bars(s.hours.map((_, i) => (i % 3 === 0 ? `${i}h` : '')), s.hours, true))
        ),
        h('div.ov-cols',
          h('section.ov-section', h('h3', 'Branches'), branchTable(branches)),
          h('section.ov-section', h('h3', 'Fichiers les plus modifiés'), topFiles(s.topFiles))
        )
      )
    );
  }

  function calendar(days) {
    const counts = new Map(days.map((d) => [d.day, d.count]));
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    const start = new Date(end);
    start.setDate(start.getDate() - 364);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // lundi
    const max = Math.max(1, ...[...counts.values()]);
    const grid = h('div.cal-grid');
    const months = h('div.cal-months');
    let total = 0;
    let lastMonth = -1;
    let col = 0;
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const n = counts.get(key) || 0;
      total += n;
      const lvl = n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4));
      if (d.getDay() === 1) {
        if (d.getMonth() !== lastMonth && (lastMonth === -1 ? d.getDate() <= 7 : true)) {
          months.append(h('span', { style: { gridColumn: `${col + 1}` } }, d.toLocaleDateString('fr-FR', { month: 'short' })));
          lastMonth = d.getMonth();
        }
        col++;
      }
      grid.append(h(`div.cal-cell.l${lvl}`, { title: `${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} : ${n} commit${n > 1 ? 's' : ''}`, style: { gridRow: `${((d.getDay() + 6) % 7) + 1}` } }));
    }
    return h('div.cal', h('div.cal-scroll', months, grid), h('div.muted.small', `${total} commit${total > 1 ? 's' : ''} sur la période`, h('span.cal-legend', 'Moins ', [0, 1, 2, 3, 4].map((l) => h(`span.cal-cell.l${l}`)), ' Plus')));
  }

  function contributors(authors, total) {
    const max = Math.max(1, ...authors.map((a) => a.count));
    return h('div.contrib', authors.slice(0, 12).map((a) =>
      h('div.contrib-row',
        avatar(a.name, a.email, 26),
        h('div.contrib-info', h('div', h('strong', a.name), h('span.muted.small', ` ${a.email}`)), h('div.muted.small', `du ${fmtDay(a.first)} au ${fmtDay(a.last)}`)),
        h('div.contrib-bar', h('div.bar-fill', { style: { width: `${(a.count / max) * 100}%` } })),
        h('div.contrib-count', `${a.count}`, h('span.muted.small', ` (${Math.round((a.count / total) * 100)} %)`))
      )
    ), authors.length > 12 ? h('div.muted.small', `et ${authors.length - 12} autre(s)…`) : null);
  }

  function bars(labels, values, compact) {
    const max = Math.max(1, ...values);
    return h(`div.vbars${compact ? '.compact' : ''}`, values.map((v, i) =>
      h('div.vbar', { title: `${v} commit${v > 1 ? 's' : ''}` }, h('div.vbar-track', h('div.vbar-fill', { style: { height: `${(v / max) * 100}%` } })), h('div.vbar-label', labels[i]))
    ));
  }

  function branchTable(branches) {
    if (!branches.length) return h('p.muted', 'Aucune branche.');
    return h('table.simple',
      h('thead', h('tr', h('th', 'Branche'), h('th', 'Dernier commit'), h('th', 'Suivi distant'))),
      h('tbody', [...branches].sort((a, b) => b.date - a.date).map((b) =>
        h('tr', { onclick: () => { select(b.sha); app.emit('tab', 'history'); } },
          h('td', h(`span.ref.ref-branch${b.current ? '.current' : ''}`, icon('branch', 11), b.name)),
          h('td', h('div.ellipsis', b.subject), h('div.muted.small', `${fmtDate(b.date)} · ${short(b.sha)}`)),
          h('td.small', b.upstream ? h('span', b.upstream, b.gone ? h('span.warn-text', ' (supprimée)') : h('span.muted', ` ↑${b.ahead} ↓${b.behind}`)) : h('span.muted', '—'))
        )
      ))
    );
  }

  function topFiles(files) {
    if (!files.length) return h('p.muted', '—');
    const max = Math.max(...files.map((f) => f.count));
    return h('div.topfiles', files.map((f) => h('div.tf-row', h('span.ellipsis.mono.small', { title: f.file }, f.file), h('div.contrib-bar', h('div.bar-fill', { style: { width: `${(f.count / max) * 100}%` } })), h('span.small', f.count))));
  }

  return { render };
}

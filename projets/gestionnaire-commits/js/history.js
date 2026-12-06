// Vue « Historique » : graphe des branches + liste des commits (rendu virtualisé).
import { h, clear, icon, fmtDate, fmtRelative, fmtDateLong, short, avatar, debounce, storage, store } from './util.js';
import { app, select, refresh, refByCommit } from './state.js';
import { layoutGraph, rowSvg, ROW_H, LANE_W } from './graph.js';
import { showCommitMenu, loadDetail, editMeta } from './commitActions.js';

export function mountHistory(root) {
  let filter = '';
  let filtered = [];
  let layout = { rows: [], maxWidth: 1 };
  let refMap = new Map();
  let dateMode = storage('gc.dateMode', 'abs');

  const search = h('input.input.search', { type: 'search', placeholder: 'Rechercher : message, auteur, SHA…  (Ctrl+F)' });
  const scopeSel = h('select.input', {
    onchange: () => {
      app.state.scope = scopeSel.value;
      refresh({ status: false, info: false });
    },
  }, h('option', { value: 'all' }, 'Toutes les branches'), h('option', { value: 'head' }, 'Branche courante'));
  const count = h('span.muted.small');
  const moreBtn = h('button.btn.small', {
    onclick: () => {
      app.state.limit *= 2;
      refresh({ status: false, info: false });
    },
  }, 'Charger plus');
  const dateBtn = h('button.btn.small', {
    title: 'Basculer date exacte / relative',
    onclick: () => {
      dateMode = dateMode === 'abs' ? 'rel' : 'abs';
      store('gc.dateMode', dateMode);
      renderVisible(true);
    },
  }, icon('clock', 13), 'Dates');
  const wip = h('div.wip-banner');

  const scroller = h('div.hist-scroller', { tabIndex: 0 });
  const spacer = h('div.hist-spacer');
  const rowsBox = h('div.hist-rows');
  spacer.append(rowsBox);
  scroller.append(spacer);
  const header = h('div.hist-header', h('div.c-graph', 'Graphe'), h('div.c-msg', 'Message'), h('div.c-author', 'Auteur'), h('div.c-date', 'Date du commit'), h('div.c-sha', 'SHA'));

  clear(root).append(
    h('div.view-toolbar', icon('search', 15), search, scopeSel, dateBtn, h('span.spacer'), count, moreBtn),
    wip,
    header,
    scroller
  );

  search.addEventListener('input', debounce(() => {
    filter = search.value.trim().toLowerCase();
    compute();
  }, 120));

  function compute() {
    const all = app.state.commits;
    refMap = refByCommit();
    if (filter) {
      filtered = all.filter((c) => {
        if (c.sha.startsWith(filter)) return true;
        if (c.subject.toLowerCase().includes(filter)) return true;
        if (c.author.toLowerCase().includes(filter) || c.authorEmail.toLowerCase().includes(filter)) return true;
        const refs = refMap.get(c.sha);
        return refs ? refs.some((r) => r.name.toLowerCase().includes(filter)) : false;
      });
      layout = null;
    } else {
      filtered = all;
      layout = layoutGraph(all);
    }
    const gw = layout ? Math.min(layout.maxWidth, 24) * LANE_W + 12 : 0;
    root.style.setProperty('--graph-w', `${Math.max(gw, filter ? 0 : 40)}px`);
    count.textContent = filter
      ? `${filtered.length} résultat${filtered.length > 1 ? 's' : ''} sur ${all.length} commits chargés`
      : `${all.length} commit${all.length > 1 ? 's' : ''}${app.state.truncated ? ' (les plus récents)' : ''}`;
    moreBtn.style.display = app.state.truncated ? '' : 'none';
    spacer.style.height = `${filtered.length * ROW_H}px`;
    scopeSel.value = app.state.scope;
    renderVisible(true);
    renderWip();
  }

  let lastRange = '';
  function renderVisible(force) {
    const top = scroller.scrollTop;
    const hgt = scroller.clientHeight || 600;
    const start = Math.max(0, Math.floor(top / ROW_H) - 10);
    const end = Math.min(filtered.length, Math.ceil((top + hgt) / ROW_H) + 10);
    const key = `${start}-${end}`;
    if (!force && key === lastRange) return;
    lastRange = key;
    clear(rowsBox);
    const head = app.state.info?.head;
    for (let i = start; i < end; i++) rowsBox.append(renderRow(filtered[i], i, head));
    if (!filtered.length) {
      rowsBox.append(h('div.empty-state', app.state.info?.empty ? 'Ce dépôt n\'a encore aucun commit. Créez-en un depuis l\'onglet Modifications.' : 'Aucun commit ne correspond.'));
    }
  }

  function renderRow(c, i, head) {
    const refs = refMap.get(c.sha) || [];
    const sel = c.sha === app.state.selected;
    const row = h(`div.hist-row${sel ? '.selected' : ''}${c.parents.length > 1 ? '.merge' : ''}`, {
      style: { top: `${i * ROW_H}px` },
      'data-sha': c.sha,
      onclick: () => select(c.sha, { reveal: false }),
      ondblclick: async () => {
        const d = await loadDetail(c.sha).catch(() => null);
        if (d) editMeta(d);
      },
      oncontextmenu: (e) => {
        e.preventDefault();
        showCommitMenu(c.sha, e.clientX, e.clientY);
      },
    });
    const g = h('div.c-graph');
    if (layout) g.append(rowSvg(layout.rows[i], Math.min(layout.rows[i].width, 24), { isHead: c.sha === head, isMerge: c.parents.length > 1 }));
    const badges = refs
      .sort((a, b) => (b.current - a.current) || (a.type === 'branch' ? -1 : 1))
      .map((r) => h(`span.ref.ref-${r.type}${r.current ? '.current' : ''}`, { title: r.type === 'remote' ? `Branche distante ${r.name}` : r.type === 'tag' ? `Tag ${r.name}` : `Branche ${r.name}` },
        icon(r.type === 'tag' ? 'tag' : r.type === 'remote' ? 'cloud' : 'branch', 11), r.name));
    if (c.sha === head && app.state.info?.detached) badges.unshift(h('span.ref.ref-head', 'HEAD détaché'));
    const dateText = dateMode === 'abs' ? fmtDate(c.authorDate) : fmtRelative(c.authorDate);
    row.append(
      g,
      h('div.c-msg', badges, h('span.subject', c.subject || h('em.muted', '(sans message)')), c.pushed ? null : h('span.dot-local', { title: 'Pas encore poussé' })),
      h('div.c-author', avatar(c.author, c.authorEmail, 18), h('span.ellipsis', c.author)),
      h('div.c-date', { title: `Auteur : ${fmtDateLong(c.authorDate)}\nCommitter : ${fmtDateLong(c.commitDate)}\n${fmtRelative(c.authorDate)}` }, dateText),
      h('div.c-sha.mono', short(c.sha))
    );
    return row;
  }

  function renderWip() {
    const st = app.state.status;
    const n = st ? new Set([...st.staged.map((f) => f.path), ...st.unstaged.map((f) => f.path)]).size : 0;
    clear(wip);
    wip.style.display = n ? '' : 'none';
    if (n) {
      wip.append(
        h('span.wip-dot'),
        h('span', `${n} fichier${n > 1 ? 's' : ''} modifié${n > 1 ? 's' : ''} non commité${n > 1 ? 's' : ''}`),
        h('button.btn.small', { onclick: () => app.emit('tab', 'working') }, 'Voir et commiter')
      );
    }
  }

  function reveal(sha) {
    const i = filtered.findIndex((c) => c.sha === sha);
    if (i < 0) return;
    const top = i * ROW_H;
    if (top < scroller.scrollTop + ROW_H || top > scroller.scrollTop + scroller.clientHeight - 2 * ROW_H) {
      scroller.scrollTop = Math.max(0, top - scroller.clientHeight / 3);
    }
  }

  scroller.addEventListener('scroll', () => renderVisible(false));
  new ResizeObserver(() => renderVisible(true)).observe(scroller);
  scroller.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    let i = filtered.findIndex((c) => c.sha === app.state.selected);
    if (e.key === 'ArrowDown') i = Math.min(filtered.length - 1, i + 1);
    else if (e.key === 'ArrowUp') i = Math.max(0, i - 1);
    else if (e.key === 'Home') i = 0;
    else i = filtered.length - 1;
    if (filtered[i]) select(filtered[i].sha);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && app.state.tab === 'history' && !document.querySelector('.overlay')) {
      e.preventDefault();
      search.focus();
      search.select();
    }
  });

  app.on('log', compute);
  app.on('status', renderWip);
  app.on('select', (sha, { reveal: rv } = {}) => {
    for (const el of rowsBox.querySelectorAll('.hist-row.selected')) el.classList.remove('selected');
    const el = rowsBox.querySelector(`[data-sha="${sha}"]`);
    if (el) el.classList.add('selected');
    if (rv !== false) reveal(sha);
  });
  compute();
  return { focus: () => scroller.focus() };
}

// Point d'entrée : barre supérieure, barre latérale des branches, onglets et chargement du dépôt.
import { api } from './api.js';
import { h, clear, icon, toast, contextMenu, confirmDialog, promptDialog, copy, storage, store, short, fmtRelative, debounce } from './util.js';
import { app, refresh, select, runAction, undoLast, showError, busy } from './state.js';
import { mountHistory } from './history.js';
import { renderDetails } from './details.js';
import { mountWorking } from './working.js';
import { mountSchedule } from './schedule.js';
import { mountFiles } from './files.js';
import { mountOverview } from './overview.js';
import { mountBackups } from './backupsView.js';
import { openPicker, rememberRepo, recentRepos, forgetRepo } from './picker.js';
import { createBranchAt } from './commitActions.js';

const root = document.getElementById('app');

// ---------- Thème ----------
function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}
applyTheme(storage('gc.theme', null));
function toggleTheme() {
  const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  store('gc.theme', next);
  applyTheme(next);
}

// ---------- Structure ----------
const TABS = [
  ['history', 'Historique', 'list'],
  ['working', 'Modifications', 'edit'],
  ['schedule', 'Horaires', 'clock'],
  ['files', 'Fichiers', 'folder'],
  ['overview', 'Vue d\'ensemble', 'chart'],
  ['backups', 'Sauvegardes', 'shield'],
];
const tabBtns = {};
const views = {};
const nav = h('nav.tabs');
for (const [id, label, ic] of TABS) {
  tabBtns[id] = h('button.tab', { onclick: () => setTab(id) }, icon(ic, 15), h('span', label), h('span.tab-badge'));
  nav.append(tabBtns[id]);
}
const repoBtn = h('button.repo-btn', { onclick: () => openPicker(openRepo), title: 'Changer de dépôt' });
const branchChip = h('button.branch-chip', { title: 'Changer de branche', onclick: (e) => branchMenu(e) });
const syncBox = h('div.sync-box');
const topbar = h('header.topbar',
  h('div.brand', icon('commit', 20), h('span', 'Commits')),
  repoBtn,
  branchChip,
  nav,
  h('span.spacer'),
  syncBox,
  h('button.icon-btn', { title: "Connexion GitLab (jeton pour lever la protection lors d'un push forcé)", onclick: async () => (await import('./forge.js')).forgeSettings() }, icon('key')),
  h('button.icon-btn', { title: 'Annuler la dernière opération', onclick: () => undoLast() }, icon('undo')),
  h('button.icon-btn', { title: 'Actualiser (F5)', onclick: () => refresh() }, icon('refresh')),
  h('button.icon-btn', { title: 'Thème clair / sombre', onclick: toggleTheme }, icon('moon'))
);
const sidebar = h('aside.sidebar');
const center = h('section.center');
const detailsPanel = h('aside.details-panel');
const resizer = h('div.resizer', { title: 'Glisser pour redimensionner' });
const main = h('div.main', sidebar, center, resizer, detailsPanel);
const welcome = h('div.welcome');

for (const [id] of TABS) {
  views[id] = h(`div.view.view-${id}`);
  center.append(views[id]);
}
root.append(topbar, main, welcome);

const history = mountHistory(views.history);
const working = mountWorking(views.working);
const schedule = mountSchedule(views.schedule);
const files = mountFiles(views.files);
const overview = mountOverview(views.overview);
const backups = mountBackups(views.backups);

// redimensionnement du panneau de détails
let detailsW = storage('gc.detailsW', 460);
main.style.setProperty('--details-w', `${detailsW}px`);
resizer.addEventListener('mousedown', (e) => {
  e.preventDefault();
  const startX = e.clientX;
  const startW = detailsW;
  const move = (ev) => {
    detailsW = Math.max(320, Math.min(window.innerWidth * 0.6, startW + (startX - ev.clientX)));
    main.style.setProperty('--details-w', `${detailsW}px`);
  };
  const up = () => {
    store('gc.detailsW', detailsW);
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
    document.body.classList.remove('resizing');
  };
  document.body.classList.add('resizing');
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
});

function setTab(id) {
  app.state.tab = id;
  for (const [t, b] of Object.entries(tabBtns)) b.classList.toggle('active', t === id);
  for (const [t, v] of Object.entries(views)) v.classList.toggle('active', t === id);
  main.classList.toggle('with-details', id === 'history');
  if (id === 'files') files.render();
  if (id === 'overview') overview.render();
  if (id === 'backups') backups.render();
  if (id === 'working') working.render();
  if (id === 'schedule') schedule.render();
  if (id === 'history') setTimeout(() => history.focus(), 0);
}
app.on('tab', setTab);

// ---------- Barre supérieure ----------
function renderTop() {
  const info = app.state.info;
  if (!info) return;
  clear(repoBtn).append(icon('folder', 15), h('span.repo-name', info.name), h('span.repo-path', info.root));
  clear(branchChip).append(
    icon('branch', 14),
    h('span', info.branch || (info.detached ? `détaché (${short(info.head)})` : 'aucune branche')),
    info.operation ? h('span.pill.pill-amber', info.operation) : null,
    icon('down', 12)
  );
  clear(syncBox);
  if (info.remotes.length) {
    const up = info.upstream;
    const diverged = up && up.ahead > 0 && up.behind > 0;
    syncBox.append(
      h('button.btn.small', { title: 'Récupérer les nouveautés des dépôts distants (fetch)', onclick: () => runAction('fetch', {}, { busyMsg: 'Récupération…', success: 'Dépôts distants à jour' }) }, icon('refresh', 13), 'Fetch'),
      h('button.btn.small', { title: up ? `Tirer depuis ${up.name} (avance rapide uniquement)` : 'Aucune branche distante suivie', disabled: !up || !up.behind || diverged, onclick: () => runAction('pull', {}, { busyMsg: 'Pull…', success: 'Branche mise à jour' }) }, icon('download', 13), `Pull${up && up.behind ? ' ' + up.behind : ''}`),
      h(`button.btn.small${diverged ? '.danger' : ''}`, {
        title: diverged ? 'L\'historique local a été réécrit : un push forcé est nécessaire' : up ? `Pousser vers ${up.name}` : 'Publier la branche sur le dépôt distant',
        disabled: !info.branch || (up && !up.ahead && !diverged),
        onclick: () => push(diverged),
      }, icon('upload', 13), diverged ? `Push forcé ${up.ahead}` : `Push${up && up.ahead ? ' ' + up.ahead : ''}`)
    );
  }
  const st = app.state.status;
  const n = st ? new Set([...st.staged.map((f) => f.path), ...st.unstaged.map((f) => f.path)]).size : 0;
  tabBtns.working.querySelector('.tab-badge').textContent = n ? String(n) : '';
  const ahead = info.upstream ? info.upstream.ahead : null;
  tabBtns.schedule.querySelector('.tab-badge').textContent = ahead ? String(ahead) : '';
  tabBtns.schedule.title = "Gérer la date et l'heure des commits pas encore poussés (Alt+3)";
  document.title = `${info.name} — Gestionnaire de commits`;
}

async function push(force) {
  if (force) {
    const ok = await confirmDialog({
      title: 'Push forcé',
      message: `L'historique de « ${app.state.info.branch} » a été réécrit localement et diverge du dépôt distant.\n\nUn push forcé (--force-with-lease) va remplacer l'historique distant par le vôtre. Il échoue sans rien casser si quelqu'un d'autre a poussé entre-temps.`,
      confirm: 'Pousser en forçant',
      danger: true,
    });
    if (!ok) return;
  }
  runAction('push', { force }, { busyMsg: 'Push…', success: 'Branche poussée' });
}

function branchMenu(e) {
  const r = e.currentTarget.getBoundingClientRect();
  const branches = app.state.refs.filter((x) => x.type === 'branch');
  contextMenu(r.left, r.bottom + 4, [
    ...branches.slice(0, 25).map((b) => ({ label: b.name + (b.current ? '  ✓' : ''), icon: 'branch', disabled: b.current, run: () => checkout(b) })),
    '-',
    { label: 'Nouvelle branche ici…', icon: 'plus', run: () => createBranchAt(app.state.info.head || 'HEAD'), disabled: !app.state.info.head },
  ]);
}

async function checkout(r) {
  await runAction('checkout', { ref: r.name, remote: r.type === 'remote' }, { success: `Branche « ${r.name} »`, busyMsg: 'Changement de branche…' });
}

// ---------- Barre latérale ----------
let sideFilter = '';
const collapsed = storage('gc.collapsed', { tag: true });
function renderSidebar() {
  const refs = app.state.refs;
  const filterInput = h('input.input.small', { type: 'search', placeholder: 'Filtrer les branches…', value: sideFilter });
  filterInput.addEventListener('input', debounce(() => { sideFilter = filterInput.value.toLowerCase(); renderSidebar(); sidebar.querySelector('input').focus(); }, 150));
  clear(sidebar).append(h('div.side-filter', filterInput));
  const groups = [
    ['branch', 'Branches locales', 'branch'],
    ['remote', 'Branches distantes', 'cloud'],
    ['tag', 'Tags', 'tag'],
  ];
  for (const [type, label, ic] of groups) {
    const items = refs.filter((r) => r.type === type && (!sideFilter || r.name.toLowerCase().includes(sideFilter)));
    if (type === 'tag') items.sort((a, b) => b.date - a.date);
    const isCollapsed = collapsed[type] && !sideFilter;
    const sec = h('div.side-section',
      h('button.side-head', { onclick: () => { collapsed[type] = !collapsed[type]; store('gc.collapsed', collapsed); renderSidebar(); } },
        icon(isCollapsed ? 'down' : 'up', 12), h('span', label), h('span.count', items.length),
        type === 'branch' ? h('span.side-add', { title: 'Nouvelle branche', onclick: (e) => { e.stopPropagation(); createBranchAt(app.state.info?.head || 'HEAD'); } }, icon('plus', 13)) : null
      )
    );
    if (!isCollapsed) {
      const ul = h('ul.side-list');
      for (const r of items) ul.append(sideItem(r, ic));
      if (!items.length) ul.append(h('li.muted.small.pad', 'Aucun élément'));
      sec.append(ul);
    }
    sidebar.append(sec);
  }
}

function sideItem(r, ic) {
  return h(`li.side-item${r.current ? '.current' : ''}${r.sha === app.state.selected ? '.selected' : ''}`, {
    title: `${r.name}\n${r.subject || ''}\n${short(r.sha)} · ${fmtRelative(r.date)}`,
    onclick: () => {
      setTab('history');
      if (!app.state.commits.some((c) => c.sha === r.sha)) toast('Ce commit n\'est pas dans la liste chargée (choisissez « Toutes les branches » ou chargez plus).');
      select(r.sha);
    },
    ondblclick: () => r.type !== 'tag' && !r.current && checkout(r),
    oncontextmenu: (e) => { e.preventDefault(); refMenu(r, e.clientX, e.clientY); },
  },
    icon(ic, 14),
    h('span.ellipsis', r.name),
    r.current ? h('span.cur-dot', { title: 'Branche courante' }) : null,
    r.ahead ? h('span.ab', { title: `${r.ahead} commit(s) à pousser` }, `↑${r.ahead}`) : null,
    r.behind ? h('span.ab', { title: `${r.behind} commit(s) à récupérer` }, `↓${r.behind}`) : null,
    r.gone ? h('span.ab.warn-text', { title: 'Branche distante supprimée' }, '×') : null
  );
}

function refMenu(r, x, y) {
  const cur = app.state.info?.branch;
  const items = [];
  if (r.type === 'branch') {
    items.push(
      { label: 'Basculer sur cette branche', icon: 'branch', disabled: r.current, run: () => checkout(r) },
      { label: `Fusionner dans « ${cur} »`, icon: 'merge', disabled: r.current || !cur, run: () => mergeRef(r) },
      '-',
      { label: 'Renommer…', icon: 'edit', run: async () => { const n = await promptDialog({ title: 'Renommer la branche', label: 'Nouveau nom', value: r.name }); if (n && n !== r.name) runAction('renameBranch', { name: r.name, newName: n }, { success: 'Branche renommée' }); } },
      { label: 'Nouvelle branche à partir d\'ici…', icon: 'plus', run: () => createBranchAt(r.sha) },
      { label: 'Supprimer…', icon: 'trash', danger: true, disabled: r.current, run: () => deleteBranch(r) }
    );
  } else if (r.type === 'remote') {
    items.push(
      { label: 'Extraire en branche locale', icon: 'download', run: () => checkout(r) },
      { label: `Fusionner dans « ${cur} »`, icon: 'merge', disabled: !cur, run: () => mergeRef(r) },
      { label: 'Nouvelle branche à partir d\'ici…', icon: 'plus', run: () => createBranchAt(r.sha) }
    );
  } else {
    items.push(
      { label: 'Nouvelle branche à partir de ce tag…', icon: 'plus', run: () => createBranchAt(r.sha) },
      { label: 'Supprimer le tag', icon: 'trash', danger: true, run: async () => { if (await confirmDialog({ title: 'Supprimer le tag', message: `Supprimer le tag local « ${r.name} » ?`, confirm: 'Supprimer', danger: true })) runAction('deleteTag', { name: r.name }, { success: 'Tag supprimé' }); } }
    );
  }
  items.push('-', { label: 'Copier le nom', icon: 'copy', run: () => copy(r.name, 'Nom copié') }, { label: 'Copier le SHA', icon: 'copy', run: () => copy(r.sha, 'SHA copié') });
  contextMenu(x, y, items);
}

async function mergeRef(r) {
  const noFf = h('input', { type: 'checkbox' });
  const ok = await confirmDialog({
    title: 'Fusionner une branche',
    message: h('div.form', h('p', `Fusionner « ${r.name} » dans la branche courante « ${app.state.info.branch} » ?`), h('label.check', noFf, ' Toujours créer un commit de fusion (--no-ff)')),
    confirm: 'Fusionner',
  });
  if (ok) runAction('merge', { ref: r.name, noFf: noFf.checked }, { success: 'Fusion effectuée', busyMsg: 'Fusion…' });
}

async function deleteBranch(r) {
  const ok = await confirmDialog({ title: 'Supprimer la branche', message: `Supprimer la branche locale « ${r.name} » ?`, confirm: 'Supprimer', danger: true });
  if (!ok) return;
  const res = await api.post('action/deleteBranch', { name: r.name }).catch((e) => e);
  if (res instanceof Error) {
    if (/not fully merged|pas totalement fusionn/i.test(res.message)) {
      const force = await confirmDialog({ title: 'Branche non fusionnée', message: `« ${r.name} » contient des commits qui ne sont dans aucune autre branche. Les supprimer quand même ?`, confirm: 'Supprimer quand même', danger: true });
      if (force) runAction('deleteBranch', { name: r.name, force: true }, { success: 'Branche supprimée' });
    } else showError(res);
    return;
  }
  toast('Branche supprimée', { type: 'success' });
  refresh();
}

// ---------- Accueil ----------
function renderWelcome() {
  const recent = recentRepos();
  clear(welcome).append(
    h('div.welcome-card',
      h('div.welcome-logo', icon('commit', 44)),
      h('h1', 'Gestionnaire de commits'),
      h('p.muted', 'Visualisez le graphe de vos branches, retrouvez quand chaque fichier a été commité, corrigez les messages, les dates et même le contenu des anciens commits — avec une sauvegarde avant chaque opération.'),
      h('button.btn.primary.big', { onclick: () => openPicker(openRepo) }, icon('folder', 16), 'Ouvrir un dépôt…'),
      recent.length
        ? h('div.welcome-recent', h('h3', 'Dépôts récents'),
            recent.map((r) => h('div.recent-row', { onclick: () => openRepo(r.root) },
              icon('branch', 15), h('div', h('strong', r.name), h('div.muted.small.mono', r.root)),
              h('button.icon-btn.small', { title: 'Retirer de la liste', onclick: (e) => { e.stopPropagation(); forgetRepo(r.root); renderWelcome(); } }, icon('x', 13))
            )))
        : null
    )
  );
}

function showApp(yes) {
  topbar.style.display = yes ? '' : 'none';
  main.style.display = yes ? '' : 'none';
  welcome.style.display = yes ? 'none' : '';
}

async function openRepo(path) {
  busy(true, 'Ouverture du dépôt…');
  try {
    api.repo = path;
    const info = await api.get('info');
    api.repo = info.root;
    app.state.repo = info.root;
    app.state.info = info;
    app.state.selected = null;
    app.state.filesAt = null;
    app.state.limit = 3000;
    rememberRepo(info.root, info.name);
    store('gc.lastRepo', info.root);
    showApp(true);
    app.emit('repo');
    await refresh();
    const url = new URL(location.href);
    url.searchParams.set('repo', info.root);
    history_replace(url);
    if (app.state.commits.length) select(app.state.info.head && app.state.commits.some((c) => c.sha === app.state.info.head) ? app.state.info.head : app.state.commits[0].sha);
    setTab(app.state.tab || 'history');
  } catch (e) {
    toast(e.message, { type: 'error' });
    if (!app.state.repo) {
      showApp(false);
      renderWelcome();
    }
  } finally {
    busy(false);
  }
}
function history_replace(url) {
  try {
    window.history.replaceState(null, '', url);
  } catch {}
}

// ---------- Événements ----------
app.on('info', renderTop);
app.on('status', renderTop);
app.on('log', () => { renderSidebar(); renderTop(); });
app.on('select', (sha) => {
  renderDetails(detailsPanel, sha);
  for (const el of sidebar.querySelectorAll('.side-item.selected')) el.classList.remove('selected');
});
app.on('log', () => renderDetails(detailsPanel, app.state.selected));

document.addEventListener('keydown', (e) => {
  if (document.querySelector('.overlay')) return;
  if (e.key === 'F5') {
    e.preventDefault();
    refresh();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) {
    e.preventDefault();
    undoLast();
  }
  if (e.altKey && /^[1-6]$/.test(e.key)) {
    e.preventDefault();
    setTab(TABS[+e.key - 1][0]);
  }
});

const refreshOnFocus = debounce(() => {
  if (app.state.repo && !document.querySelector('.overlay')) refresh();
}, 400);
window.addEventListener('focus', refreshOnFocus);

// ---------- Démarrage ----------
(async () => {
  showApp(false);
  const fromUrl = new URL(location.href).searchParams.get('repo');
  let initial = fromUrl;
  if (!initial) {
    try {
      initial = (await api.getRaw('initial')).repo;
    } catch {}
  }
  initial ||= storage('gc.lastRepo', null);
  if (initial) await openRepo(initial);
  else renderWelcome();
  if (!app.state.repo) renderWelcome();
})();

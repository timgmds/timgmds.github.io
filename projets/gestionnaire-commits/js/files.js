// Vue « Fichiers » : arborescence à un commit donné, avec pour chaque entrée le dernier commit qui l'a modifiée.
import { api } from './api.js';
import { h, clear, icon, fmtDate, fmtRelative, fmtDateLong, fmtSize, short, copy, contextMenu } from './util.js';
import { app, select, showError } from './state.js';
import { renderFile } from './diff.js';
import { openFileModal, openEditor } from './fileview.js';
import { rewriteBlocker, deleteFileFromCommit } from './commitActions.js';

export function mountFiles(root) {
  let dir = '';
  let previewPath = null;
  const head = h('div.view-toolbar');
  const table = h('div.files-table');
  const preview = h('div.files-preview');
  clear(root).append(head, h('div.files-split', table, preview));

  const at = () => app.state.filesAt || 'HEAD';

  async function render() {
    if (!app.state.info || app.state.info.empty) {
      clear(head);
      clear(table).append(h('div.empty-state', 'Aucun commit : rien à afficher.'));
      clear(preview);
      return;
    }
    const sha = at();
    const c = app.state.filesAt ? app.state.commits.find((x) => x.sha === sha) : null;
    const crumbs = h('div.crumbs', h('a', { href: '#', onclick: (e) => { e.preventDefault(); dir = ''; render(); } }, icon('home', 14), app.state.info.name));
    let acc = '';
    for (const part of dir ? dir.split('/') : []) {
      acc = acc ? `${acc}/${part}` : part;
      const target = acc;
      crumbs.append(h('span.muted', ' / '), h('a', { href: '#', onclick: (e) => { e.preventDefault(); dir = target; render(); } }, part));
    }
    clear(head).append(
      crumbs,
      h('span.spacer'),
      h('span.muted.small', 'Arborescence au commit '),
      h('span.badge.mono', { title: c ? c.subject : 'Dernier commit de la branche courante' }, app.state.filesAt ? short(sha) : 'HEAD'),
      app.state.filesAt ? h('button.btn.small', { onclick: () => { app.state.filesAt = null; render(); } }, 'Revenir à HEAD') : null
    );
    clear(table).append(h('div.loading', 'Chargement…'));
    let entries;
    try {
      ({ entries } = await api.get('tree', { sha, dir }));
    } catch (e) {
      clear(table).append(h('div.empty-state.error', e.message));
      return;
    }
    const rows = new Map();
    const list = h('div.ft-body');
    if (dir) {
      list.append(h('div.ft-row.dir', { onclick: () => { dir = dir.split('/').slice(0, -1).join('/'); render(); } }, h('div.ft-name', icon('folder', 15), '..'), h('div'), h('div'), h('div')));
    }
    for (const e of entries) {
      const isDir = e.type === 'tree';
      const msgCell = h('div.ft-msg.muted', '…');
      const dateCell = h('div.ft-date.muted', '');
      const row = h(`div.ft-row${isDir ? '.dir' : ''}${previewPath === e.path ? '.selected' : ''}`, {
        onclick: () => {
          if (isDir) {
            dir = e.path;
            previewPath = null;
            render();
          } else {
            previewPath = e.path;
            for (const r of list.querySelectorAll('.ft-row.selected')) r.classList.remove('selected');
            row.classList.add('selected');
            showPreview(e);
          }
        },
        oncontextmenu: (ev) => {
          ev.preventDefault();
          if (isDir || e.type !== 'blob') return;
          fileMenu(e, ev.clientX, ev.clientY);
        },
      },
        h('div.ft-name', icon(isDir ? 'folder' : e.type === 'commit' ? 'box' : 'file', 15), h('span.ellipsis', e.name)),
        msgCell,
        dateCell,
        h('div.ft-size.muted', isDir ? '' : fmtSize(e.size))
      );
      rows.set(e.name, { msgCell, dateCell });
      list.append(row);
    }
    clear(table).append(
      h('div.ft-row.ft-header', h('div', 'Nom'), h('div', 'Dernier commit'), h('div', 'Commité le'), h('div', 'Taille')),
      list
    );
    if (previewPath) {
      const e = entries.find((x) => x.path === previewPath);
      if (e) showPreview(e);
      else clear(preview);
    } else clear(preview).append(h('div.details-empty', icon('file', 36), h('p', 'Choisissez un fichier pour l\'afficher.'), h('p.muted.small', 'La colonne « Commité le » indique la date du dernier commit qui a modifié chaque fichier.')));

    // derniers commits par entrée, chargés ensuite
    if (entries.length) {
      api.post('tree-last', { sha, dir, names: entries.map((e) => e.name) }).then(({ lastCommits }) => {
        for (const [name, cells] of rows) {
          const lc = lastCommits[name];
          clear(cells.msgCell);
          if (!lc) continue;
          cells.msgCell.classList.remove('muted');
          cells.msgCell.append(h('a.sha-link', { href: '#', title: 'Voir ce commit', onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); select(lc.sha); app.emit('tab', 'history'); } }, short(lc.sha)), ' ', h('span.ellipsis', { title: lc.subject }, lc.subject));
          cells.dateCell.textContent = fmtDate(lc.date);
          cells.dateCell.title = `${fmtDateLong(lc.date)} · ${fmtRelative(lc.date)} · par ${lc.author}`;
        }
      }).catch(() => {});
    }
  }

  async function fileMenu(e, x, y) {
    let d;
    try {
      d = await api.get('commit', { sha: at() });
    } catch (err) {
      return showError(err);
    }
    const blocker = rewriteBlocker(d);
    contextMenu(x, y, [
      { label: 'Historique du fichier (dates des commits)', icon: 'history', run: () => openFileModal({ detail: d, file: { path: e.path, status: 'M' }, tab: 'history' }) },
      { label: 'Modifier dans ce commit…', icon: 'edit', run: () => openEditor({ detail: d, path: e.path }), disabled: !!blocker, hint: blocker },
      { label: 'Retirer de ce commit et des suivants…', icon: 'trash', danger: true, run: () => deleteFileFromCommit(d, e.path), disabled: !!blocker, hint: blocker },
      '-',
      { label: 'Afficher dans l\'Explorateur', icon: 'external', run: () => api.post('open-folder', { file: e.path }).catch(showError) },
      { label: 'Copier le chemin', icon: 'copy', run: () => copy(e.path, 'Chemin copié') },
    ]);
  }

  async function showPreview(e) {
    clear(preview).append(h('div.loading', 'Chargement…'));
    try {
      const [b, hist, d] = await Promise.all([
        api.get('blob', { sha: at(), file: e.path }),
        api.get('file-history', { file: e.path, ref: at() }),
        api.get('commit', { sha: at() }),
      ]);
      if (previewPath !== e.path) return;
      const blocker = rewriteBlocker(d);
      const last = hist.history[0];
      const first = hist.history[hist.history.length - 1];
      clear(preview).append(
        h('div.fp-head',
          h('div.fp-title', icon('file', 16), h('strong.ellipsis', e.path)),
          h('div.fp-meta.small',
            last ? h('div', icon('clock', 13), ' Dernier commit : ', h('strong', fmtDateLong(last.authorDate)), ` par ${last.author}`) : null,
            first ? h('div.muted', `Créé le ${fmtDateLong(first.authorDate)} · ${hist.history.length} commit${hist.history.length > 1 ? 's' : ''} · ${fmtSize(b.size)}`) : null
          ),
          h('div.row-btns',
            h('button.btn.small', { onclick: () => openFileModal({ detail: d, file: { path: e.path, status: 'M' }, tab: 'history' }) }, icon('history', 13), 'Historique'),
            h('button.btn.small', { disabled: !!blocker || b.binary || b.tooLarge, title: blocker || 'Modifier ce fichier tel qu\'il est dans ce commit', onclick: () => openEditor({ detail: d, path: e.path }) }, icon('edit', 13), 'Modifier dans ce commit')
          )
        ),
        b.tooLarge ? h('div.empty-state', 'Fichier trop volumineux.') : b.binary ? h('div.empty-state', 'Fichier binaire.') : renderFile(b.content)
      );
    } catch (err) {
      clear(preview).append(h('div.empty-state.error', err.message));
    }
  }

  app.on('repo', () => {
    dir = '';
    previewPath = null;
  });
  return { render };
}

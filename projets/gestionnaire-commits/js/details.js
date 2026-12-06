// Panneau latéral : détails du commit sélectionné, fichiers modifiés et opérations.
import { h, clear, icon, fmtDateLong, fmtRelative, short, avatar, copy, contextMenu } from './util.js';
import { app, select, showError } from './state.js';
import { loadDetail, commitMenuItems, rewriteBlocker, editMeta, addFile, moveCommit, squashCommit, dropCommit, deleteFileFromCommit, revertFileInCommit } from './commitActions.js';
import { openFileModal, openEditor, statusBadge } from './fileview.js';

let token = 0;

export async function renderDetails(panel, sha) {
  const my = ++token;
  if (!sha) {
    clear(panel).append(
      h('div.details-empty',
        icon('commit', 40),
        h('p', 'Sélectionnez un commit pour voir ses détails.'),
        h('p.muted.small', 'Double-clic : modifier le message · Clic droit : toutes les opérations · ↑ ↓ : naviguer')
      )
    );
    return;
  }
  clear(panel).append(h('div.loading', 'Chargement…'));
  let d;
  try {
    d = await loadDetail(sha);
  } catch (e) {
    if (my === token) clear(panel).append(h('div.empty-state.error', e.message));
    return;
  }
  if (my !== token) return;

  const [subject, ...rest] = d.message.split('\n');
  const body = rest.join('\n').trim();
  const blocker = rewriteBlocker(d);
  const isMerge = d.parents.length > 1;
  const isRoot = d.parents.length === 0;
  const sameCommitter = d.author.name === d.committer.name && d.author.email === d.committer.email;
  const sameDate = d.author.time === d.committer.time;

  const tool = (ic, label, run, { disabled, hint, danger } = {}) =>
    h(`button.tool-btn${danger ? '.danger' : ''}`, { onclick: run, disabled: !!disabled, title: disabled ? hint || blocker || '' : label }, icon(ic, 15), h('span', label));

  const refsHere = app.state.refs.filter((r) => r.sha === d.sha);
  const totalAdd = d.files.reduce((s, f) => s + (f.add || 0), 0);
  const totalDel = d.files.reduce((s, f) => s + (f.del || 0), 0);

  const files = h('ul.file-list');
  for (const f of d.files) {
    const li = h('li.file-item', {
      title: f.oldPath ? `${f.oldPath} → ${f.path}` : f.path,
      onclick: () => openFileModal({ detail: d, file: f }),
      oncontextmenu: (e) => {
        e.preventDefault();
        contextMenu(e.clientX, e.clientY, [
          { label: 'Voir les différences', icon: 'list', run: () => openFileModal({ detail: d, file: f }) },
          { label: 'Voir le contenu', icon: 'file', run: () => openFileModal({ detail: d, file: f, tab: 'content' }) },
          { label: 'Historique du fichier (dates des commits)', icon: 'history', run: () => openFileModal({ detail: d, file: f, tab: 'history' }) },
          '-',
          { label: 'Modifier le fichier dans ce commit…', icon: 'edit', run: () => openEditor({ detail: d, path: f.path }), disabled: !!blocker || f.status === 'D' || f.binary, hint: blocker },
          { label: 'Annuler la modification de ce fichier', icon: 'undo', run: () => revertFileInCommit(d, f), disabled: !!blocker, hint: blocker },
          { label: 'Retirer le fichier de ce commit et des suivants', icon: 'trash', danger: true, run: () => deleteFileFromCommit(d, f.path), disabled: !!blocker || f.status === 'D', hint: blocker },
          '-',
          { label: 'Copier le chemin', icon: 'copy', run: () => copy(f.path, 'Chemin copié') },
        ]);
      },
    },
      statusBadge(f.status),
      h('span.file-name', h('span.fn-base', f.path.split('/').pop()), h('span.fn-dir', f.path.includes('/') ? ' ' + f.path.split('/').slice(0, -1).join('/') : '')),
      f.binary ? h('span.muted.small', 'binaire') : h('span.file-stat', f.add ? h('span.add', `+${f.add}`) : null, f.del ? h('span.del', `−${f.del}`) : null)
    );
    files.append(li);
  }

  clear(panel).append(
    h('div.details',
      h('div.d-head',
        h('h3.d-subject', subject),
        refsHere.length ? h('div.d-refs', refsHere.map((r) => h(`span.ref.ref-${r.type}${r.current ? '.current' : ''}`, icon(r.type === 'tag' ? 'tag' : r.type === 'remote' ? 'cloud' : 'branch', 12), r.name))) : null,
        body ? h('pre.d-body', body) : null
      ),
      h('div.d-meta',
        h('div.d-row', avatar(d.author.name, d.author.email, 28),
          h('div',
            h('div', h('strong', d.author.name), h('span.muted', ` <${d.author.email}>`)),
            h('div.muted.small', { title: fmtRelative(d.author.time) }, `Commité le ${fmtDateLong(d.author.time)} (${d.author.tz}) · ${fmtRelative(d.author.time)}`)
          )
        ),
        !sameCommitter || !sameDate
          ? h('div.d-row.small.muted', icon('user', 13), `Appliqué par ${d.committer.name} le ${fmtDateLong(d.committer.time)}`)
          : null,
        h('div.d-row.d-sha',
          h('span.mono', d.sha),
          h('button.icon-btn.small', { title: 'Copier le SHA', onclick: () => copy(d.sha, 'SHA copié') }, icon('copy', 14))
        ),
        d.parents.length
          ? h('div.d-row.small', h('span.muted', d.parents.length > 1 ? 'Parents : ' : 'Parent : '), d.parents.map((p) => h('a.sha-link', { href: '#', onclick: (e) => { e.preventDefault(); select(p); } }, short(p))))
          : h('div.d-row.small.muted', 'Premier commit du dépôt'),
        h('div.d-badges',
          d.pushed ? h('span.pill.pill-blue', { title: 'Présent sur un dépôt distant' }, icon('cloud', 12), 'Poussé') : h('span.pill.pill-green', { title: 'Uniquement sur cet ordinateur' }, icon('home', 12), 'Local'),
          d.isHead ? h('span.pill', 'HEAD') : null,
          isMerge ? h('span.pill', icon('merge', 12), 'Fusion') : null,
          d.signed ? h('span.pill', icon('shield', 12), 'Signé') : null,
          d.onCurrentBranch ? null : h('span.pill.pill-amber', { title: blocker || '' }, 'Hors branche courante')
        )
      ),
      h('div.d-tools',
        tool('edit', 'Message', () => editMeta(d), { disabled: blocker }),
        tool('clock', 'Date / auteur', () => editMeta(d, { focus: 'date' }), { disabled: blocker }),
        tool('up', 'Monter', () => moveCommit(d, 'up'), { disabled: blocker || isMerge || d.isHead, hint: d.isHead ? 'C\'est déjà le dernier commit.' : isMerge ? 'Commit de fusion.' : blocker }),
        tool('down', 'Descendre', () => moveCommit(d, 'down'), { disabled: blocker || isMerge || isRoot, hint: isRoot ? 'Premier commit.' : isMerge ? 'Commit de fusion.' : blocker }),
        tool('squash', 'Fusionner', () => squashCommit(d), { disabled: blocker || isMerge || isRoot, hint: 'Fusionner avec le commit précédent' }),
        tool('trash', 'Supprimer', () => dropCommit(d), { disabled: blocker || isMerge, danger: true }),
        h('button.tool-btn', { title: 'Plus d\'opérations', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left, r.bottom + 4, commitMenuItems(d)); } }, icon('more', 15), h('span', 'Plus'))
      ),
      blocker ? h('div.hint-box', icon('warn', 14), blocker) : null,
      h('div.d-files-head',
        h('strong', `${d.files.length} fichier${d.files.length > 1 ? 's' : ''} modifié${d.files.length > 1 ? 's' : ''}`),
        h('span.file-stat', h('span.add', `+${totalAdd}`), h('span.del', `−${totalDel}`)),
        h('span.spacer'),
        h('button.btn.small', { disabled: !!blocker || isMerge, title: blocker || 'Ajouter un nouveau fichier dans ce commit', onclick: () => addFile(d) }, icon('plus', 13), 'Fichier')
      ),
      isMerge ? h('p.muted.small', 'Différences affichées par rapport au premier parent.') : null,
      files,
      d.containing.length
        ? h('div.d-contained', h('span.muted.small', 'Présent dans : '), d.containing.slice(0, 12).map((r) => {
            const type = r.startsWith('tag:') ? 'tag' : r.startsWith('remote:') ? 'remote' : 'branch';
            return h(`span.ref.ref-${type}`, icon(type === 'tag' ? 'tag' : type === 'remote' ? 'cloud' : 'branch', 11), r.replace(/^(tag|remote):/, ''));
          }), d.containing.length > 12 ? h('span.muted.small', ` +${d.containing.length - 12}`) : null)
        : null
    )
  );
}

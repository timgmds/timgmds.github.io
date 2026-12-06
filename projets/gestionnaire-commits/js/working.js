// Vue « Modifications » : fichiers modifiés, index, création de commit, remisage (stash), opérations en cours.
import { api } from './api.js';
import { h, clear, icon, toast, confirmDialog, contextMenu, copy, fmtRelative, storage, store } from './util.js';
import { app, runAction, showError, refresh } from './state.js';
import { renderDiff } from './diff.js';
import { statusBadge, statusLabel } from './fileview.js';

export function mountWorking(root) {
  let selected = null; // { path, staged, untracked }
  let diffMode = storage('gc.diffMode', 'unified');
  const left = h('div.wk-left');
  const right = h('div.wk-right');
  const subject = h('input.input', { placeholder: 'Titre du commit (résumé court)', maxLength: 200 });
  const bodyTa = h('textarea.input', { rows: 5, placeholder: 'Description détaillée (facultatif)' });
  const amend = h('input', { type: 'checkbox' });
  const counter = h('span.muted.small');
  const commitBtn = h('button.btn.primary.block', { onclick: doCommit }, icon('check', 15), 'Commiter');

  // brouillon conservé
  const draftKey = () => `gc.draft.${app.state.repo}`;
  subject.addEventListener('input', () => { saveDraft(); updCounter(); });
  bodyTa.addEventListener('input', saveDraft);
  function saveDraft() {
    store(draftKey(), { s: subject.value, b: bodyTa.value });
  }
  function updCounter() {
    const n = subject.value.length;
    counter.textContent = n ? `${n}/72` : '';
    counter.classList.toggle('warn-text', n > 72);
  }
  amend.addEventListener('change', async () => {
    if (amend.checked && !subject.value.trim()) {
      const head = app.state.info?.head;
      if (!head) return;
      try {
        const d = await api.get('commit', { sha: head });
        const [s, ...rest] = d.message.split('\n');
        subject.value = s;
        bodyTa.value = rest.join('\n').trim();
        updCounter();
      } catch {}
    }
    render();
  });

  clear(root).append(h('div.working', left, right));

  async function doCommit() {
    const st = app.state.status;
    const msg = subject.value.trim() + (bodyTa.value.trim() ? '\n\n' + bodyTa.value.trim() : '');
    if (!subject.value.trim()) {
      toast('Écrivez un titre pour le commit.', { type: 'error' });
      subject.focus();
      return;
    }
    if (!st.staged.length && !amend.checked) {
      if (!st.unstaged.length) return toast('Aucune modification à commiter.');
      const ok = await confirmDialog({ title: 'Rien n\'est indexé', message: 'Aucun fichier n\'est prêt à être commité. Indexer toutes les modifications et commiter ?', confirm: 'Tout indexer et commiter' });
      if (!ok) return;
      const r = await runAction('stageAll', {}, { refreshLog: false });
      if (r === null) return;
    }
    const r = await runAction('commit', { message: msg, amend: amend.checked }, { success: amend.checked ? 'Dernier commit modifié' : 'Commit créé' });
    if (r) {
      subject.value = '';
      bodyTa.value = '';
      amend.checked = false;
      saveDraft();
      updCounter();
      selected = null;
      render();
    }
  }

  function fileRow(f, staged) {
    const isSel = selected && selected.path === f.path && selected.staged === staged;
    const act = staged
      ? h('button.icon-btn.small', { title: 'Retirer de l\'index', onclick: (e) => { e.stopPropagation(); runAction('unstage', { files: [f.path] }, { refreshLog: false }); } }, icon('minus', 14))
      : h('button.icon-btn.small', { title: 'Indexer (préparer pour le commit)', onclick: (e) => { e.stopPropagation(); runAction('stage', { files: [f.path] }, { refreshLog: false }); } }, icon('plus', 14));
    return h(`li.file-item${isSel ? '.selected' : ''}`, {
      title: `${statusLabel(f.status)} : ${f.path}`,
      onclick: () => { selected = { path: f.path, staged, untracked: !!f.untracked }; render(); },
      ondblclick: () => runAction(staged ? 'unstage' : 'stage', { files: [f.path] }, { refreshLog: false }),
      oncontextmenu: (e) => {
        e.preventDefault();
        contextMenu(e.clientX, e.clientY, [
          staged
            ? { label: 'Retirer de l\'index', icon: 'minus', run: () => runAction('unstage', { files: [f.path] }, { refreshLog: false }) }
            : { label: 'Indexer', icon: 'plus', run: () => runAction('stage', { files: [f.path] }, { refreshLog: false }) },
          !staged ? { label: f.untracked ? 'Supprimer le fichier…' : 'Annuler les modifications…', icon: 'undo', danger: true, run: () => discard(f) } : null,
          '-',
          { label: 'Afficher dans l\'Explorateur', icon: 'external', run: () => api.post('open-folder', { file: f.path }).catch(showError) },
          { label: 'Copier le chemin', icon: 'copy', run: () => copy(f.path, 'Chemin copié') },
        ]);
      },
    },
      statusBadge(f.status),
      h('span.file-name', h('span.fn-base', f.path.split('/').pop()), h('span.fn-dir', f.path.includes('/') ? ' ' + f.path.split('/').slice(0, -1).join('/') : '')),
      act
    );
  }

  async function discard(f) {
    const ok = await confirmDialog({
      title: f.untracked ? 'Supprimer le fichier' : 'Annuler les modifications',
      message: f.untracked
        ? `Le fichier non suivi « ${f.path} » sera supprimé du disque. Cette action est définitive.`
        : `Les modifications non indexées de « ${f.path} » seront perdues définitivement.`,
      confirm: f.untracked ? 'Supprimer' : 'Annuler les modifications',
      danger: true,
    });
    if (ok) runAction('discard', { files: [f.path], untracked: !!f.untracked }, { refreshLog: false, success: 'Modifications annulées' });
  }

  async function render() {
    const st = app.state.status;
    const info = app.state.info;
    if (!st) return;
    clear(left);
    if (st.operation) {
      left.append(
        h('div.op-banner',
          h('div', icon('warn', 16), h('strong', ` ${({ merge: 'Fusion', rebase: 'Rebase', 'cherry-pick': 'Cherry-pick', revert: 'Revert' })[st.operation]} en cours`)),
          st.conflicted.length
            ? h('p.small', `${st.conflicted.length} fichier(s) en conflit : ouvrez-les dans votre éditeur, résolvez les marqueurs <<<<<<< / >>>>>>>, puis indexez-les.`)
            : h('p.small', 'Plus de conflit : vous pouvez continuer.'),
          h('div.row-btns',
            h('button.btn.small.primary', { disabled: st.conflicted.length > 0, onclick: () => runAction('continueOperation', {}, { success: 'Opération terminée' }) }, 'Continuer'),
            h('button.btn.small.danger', { onclick: async () => { if (await confirmDialog({ title: 'Abandonner', message: 'Revenir à l\'état d\'avant l\'opération ?', confirm: 'Abandonner', danger: true })) runAction('abortOperation', {}, { success: 'Opération abandonnée' }); } }, 'Abandonner')
          )
        )
      );
    }
    const unstaged = st.unstaged;
    const staged = st.staged;
    left.append(
      h('div.wk-section',
        h('div.wk-head', h('strong', `Modifications (${unstaged.length})`), h('span.spacer'),
          unstaged.length ? h('button.btn.small', { onclick: () => runAction('stageAll', {}, { refreshLog: false }) }, icon('plus', 13), 'Tout indexer') : null),
        unstaged.length ? h('ul.file-list', unstaged.map((f) => fileRow(f, false))) : h('p.muted.small.pad', 'Aucune modification non indexée.')
      ),
      h('div.wk-section',
        h('div.wk-head', h('strong', `Prêts à commiter (${staged.length})`), h('span.spacer'),
          staged.length ? h('button.btn.small', { onclick: () => runAction('unstageAll', {}, { refreshLog: false }) }, icon('minus', 13), 'Tout retirer') : null),
        staged.length ? h('ul.file-list', staged.map((f) => fileRow(f, true))) : h('p.muted.small.pad', 'Indexez des fichiers (bouton +, ou double-clic) pour les inclure dans le commit.')
      ),
      h('div.wk-commit',
        h('div.wk-head', h('strong', amend.checked ? 'Modifier le dernier commit' : 'Nouveau commit'), h('span.spacer'), counter),
        subject,
        bodyTa,
        h('label.check', amend, ' Modifier le dernier commit (amend)', info?.empty ? null : null),
        info?.user && (!info.user.name || !info.user.email)
          ? h('div.hint-box', icon('warn', 14), 'Identité git non configurée (user.name / user.email).', h('button.btn.small', { onclick: setIdentity }, 'Configurer'))
          : h('p.muted.small', `Auteur : ${info?.user?.name || '?'} <${info?.user?.email || '?'}> · branche ${info?.branch || 'HEAD détaché'}`),
        commitBtn
      ),
      h('div.wk-section',
        h('div.wk-head', h('strong', `Remisage / stash (${st.stash.length})`), h('span.spacer'),
          unstaged.length || staged.length ? h('button.btn.small', { title: 'Mettre de côté toutes les modifications', onclick: () => runAction('stashPush', { message: subject.value.trim() || undefined }, { refreshLog: false, success: 'Modifications mises de côté' }) }, icon('box', 13), 'Mettre de côté') : null),
        st.stash.length
          ? h('ul.file-list', st.stash.map((s) => h('li.file-item', { title: s.subject },
              icon('box', 14), h('span.file-name', h('span.fn-base', s.subject), h('span.fn-dir', ' ' + fmtRelative(s.date))),
              h('button.icon-btn.small', { title: 'Réappliquer et retirer du stash', onclick: () => runAction('stashPop', { ref: s.ref }, { refreshLog: false, success: 'Modifications réappliquées' }) }, icon('download', 14)),
              h('button.icon-btn.small', { title: 'Supprimer', onclick: async () => { if (await confirmDialog({ title: 'Supprimer le stash', message: `Supprimer définitivement « ${s.subject} » ?`, danger: true, confirm: 'Supprimer' })) runAction('stashDrop', { ref: s.ref }, { refreshLog: false }); } }, icon('trash', 14))
            )))
          : null
      )
    );
    commitBtn.textContent = '';
    commitBtn.append(icon('check', 15), amend.checked ? 'Modifier le dernier commit' : staged.length ? `Commiter ${staged.length} fichier${staged.length > 1 ? 's' : ''}` : 'Commiter');

    // aperçu
    const all = [...unstaged.map((f) => ({ ...f, staged: false })), ...staged.map((f) => ({ ...f, staged: true }))];
    if (selected && !all.some((f) => f.path === selected.path && f.staged === selected.staged)) selected = null;
    if (!selected && all.length) selected = { path: all[0].path, staged: all[0].staged, untracked: !!all[0].untracked };
    clear(right);
    if (!selected) {
      right.append(h('div.details-empty', icon('check', 40), h('p', 'Tout est commité.'), h('p.muted.small', 'Aucune modification en cours dans ce dépôt.')));
      return;
    }
    right.append(
      h('div.fm-toolbar',
        h('strong.ellipsis', selected.path),
        h('span.muted.small', selected.staged ? ' (indexé)' : selected.untracked ? ' (nouveau fichier)' : ' (non indexé)'),
        h('span.spacer'),
        h('div.seg',
          h(`button.seg-btn${diffMode === 'unified' ? '.active' : ''}`, { onclick: () => { diffMode = 'unified'; store('gc.diffMode', diffMode); render(); } }, 'Unifié'),
          h(`button.seg-btn${diffMode === 'split' ? '.active' : ''}`, { onclick: () => { diffMode = 'split'; store('gc.diffMode', diffMode); render(); } }, 'Côte à côte')
        )
      )
    );
    const box = h('div.wk-diff', h('div.loading', 'Chargement…'));
    right.append(box);
    try {
      const r = await api.get('working-diff', { file: selected.path, staged: selected.staged ? '1' : '', untracked: selected.untracked ? '1' : '' });
      clear(box).append(r.binary ? h('div.empty-state', 'Fichier binaire.') : r.tooLarge ? h('div.empty-state', 'Fichier trop volumineux.') : renderDiff(r.diff, { mode: diffMode }));
    } catch (e) {
      clear(box).append(h('div.empty-state.error', e.message));
    }
  }

  async function setIdentity() {
    const { promptDialog } = await import('./util.js');
    const name = await promptDialog({ title: 'Identité git', label: 'Votre nom', value: app.state.info?.user?.name || '' });
    if (!name) return;
    const email = await promptDialog({ title: 'Identité git', label: 'Votre e-mail', value: app.state.info?.user?.email || '' });
    if (!email) return;
    await runAction('setIdentity', { name, email }, { success: 'Identité enregistrée pour ce dépôt', refreshLog: false });
  }

  app.on('status', render);
  app.on('repo', () => {
    const d = storage(draftKey(), null);
    subject.value = d?.s || '';
    bodyTa.value = d?.b || '';
    amend.checked = false;
    selected = null;
    updCounter();
  });
  return { render, focus: () => subject.focus() };
}

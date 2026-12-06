// Boîtes de dialogue des opérations sur un commit : message, dates, auteur, fichiers, suppression, fusion, déplacement…
import { api } from './api.js';
import { h, modal, confirmDialog, promptDialog, toast, copy, toLocalInput, fromLocalInput, fmtDateLong, short, icon } from './util.js';
import { app, runRewrite, runAction, showError, select, busy } from './state.js';
import { openEditor } from './fileview.js';

export async function loadDetail(sha) {
  return api.get('commit', { sha });
}

/** Raisons pour lesquelles l'historique de ce commit ne peut pas être réécrit (ou null). */
export function rewriteBlocker(d) {
  const info = app.state.info;
  if (info?.operation) return `Une opération « ${info.operation} » est en cours.`;
  if (info?.detached) return 'HEAD est détaché : placez-vous sur une branche.';
  if (!d.onCurrentBranch) return `Ce commit n'est pas sur la branche courante « ${info?.branch} ». Basculez sur sa branche pour le modifier.`;
  return null;
}

// ---------- Message, auteur, dates ----------
export function editMeta(d, { focus = 'message' } = {}) {
  const msg = h('textarea.input.mono.msg', { rows: 8, value: d.message, spellcheck: true });
  const an = h('input.input', { value: d.author.name });
  const ae = h('input.input', { value: d.author.email });
  const ad = h('input.input', { type: 'datetime-local', step: 1, value: toLocalInput(d.author.time) });
  const cd = h('input.input', { type: 'datetime-local', step: 1, value: toLocalInput(d.committer.time) });
  const sameDate = h('input', { type: 'checkbox', checked: d.author.time === d.committer.time });
  const sameIdent = h('input', { type: 'checkbox', checked: d.author.name === d.committer.name && d.author.email === d.committer.email });
  const syncCd = () => {
    cd.disabled = sameDate.checked;
    if (sameDate.checked) cd.value = ad.value;
  };
  sameDate.addEventListener('change', syncCd);
  ad.addEventListener('input', syncCd);
  syncCd();
  const counter = h('span.muted.small');
  const updCounter = () => {
    const first = msg.value.split('\n')[0];
    counter.textContent = `Titre : ${first.length} caractères${first.length > 72 ? ' (conseillé : 72 max)' : ''}`;
    counter.classList.toggle('warn-text', first.length > 72);
  };
  msg.addEventListener('input', updCounter);
  updCounter();

  const body = h('div.form',
    h('label.field', h('span', 'Message du commit'), msg, counter),
    h('div.grid2',
      h('label.field', h('span', 'Nom de l\'auteur'), an),
      h('label.field', h('span', 'E-mail de l\'auteur'), ae)
    ),
    h('div.grid2',
      h('label.field', h('span', 'Date de l\'auteur (date du commit affichée)'), ad, h('span.muted.small', `Actuellement : ${fmtDateLong(d.author.time)} (${d.author.tz})`)),
      h('label.field', h('span', 'Date du committer'), cd, h('span.muted.small', `Actuellement : ${fmtDateLong(d.committer.time)} (${d.committer.tz})`))
    ),
    h('label.check', sameDate, ' Même date pour l\'auteur et le committer'),
    h('label.check', sameIdent, ' Appliquer aussi le nom et l\'e-mail au committer'),
    d.isHead ? null : h('p.muted.small', icon('history', 13), ' Les commits suivants seront recréés (contenu identique, nouveaux identifiants).')
  );
  modal({
    title: `Modifier le commit ${short(d.sha)}`,
    wide: true,
    body,
    actions: [
      { label: 'Annuler' },
      {
        label: 'Enregistrer',
        primary: true,
        run: async () => {
          const op = { type: 'edit-meta', sha: d.sha };
          if (msg.value.trim() !== d.message.trim()) op.message = msg.value;
          if (!msg.value.trim()) {
            toast('Le message ne peut pas être vide.', { type: 'error' });
            return false;
          }
          const a = fromLocalInput(ad.value);
          const c = fromLocalInput(sameDate.checked ? ad.value : cd.value);
          if (!a || !c) {
            toast('Date invalide.', { type: 'error' });
            return false;
          }
          const author = { name: an.value.trim(), email: ae.value.trim() };
          if (!author.name || !author.email) {
            toast('Nom et e-mail obligatoires.', { type: 'error' });
            return false;
          }
          // on garde le fuseau d'origine si l'heure n'a pas changé
          const authorTime = a.time === d.author.time ? { time: d.author.time, tz: d.author.tz } : a;
          const commTime = c.time === d.committer.time ? { time: d.committer.time, tz: d.committer.tz } : c;
          if (author.name !== d.author.name || author.email !== d.author.email || authorTime.time !== d.author.time) {
            op.author = { ...author, ...authorTime };
          }
          const commIdent = sameIdent.checked ? author : { name: d.committer.name, email: d.committer.email };
          if (commIdent.name !== d.committer.name || commIdent.email !== d.committer.email || commTime.time !== d.committer.time) {
            op.committer = { ...commIdent, ...commTime };
          }
          if (!op.message && !op.author && !op.committer) {
            toast('Aucun changement.');
            return true;
          }
          await runRewrite(op, { pushed: d.pushed, title: 'Commit modifié' });
        },
      },
    ],
  });
  if (focus === 'date') setTimeout(() => ad.focus(), 50);
}

// ---------- Fichiers ----------
export async function addFile(d) {
  const p = await promptDialog({
    title: 'Ajouter un fichier à ce commit',
    label: 'Chemin du fichier (depuis la racine du dépôt)',
    placeholder: 'ex. docs/notes.md',
  });
  if (!p) return;
  openEditor({ detail: d, path: p, isNew: true });
}

export async function deleteFileFromCommit(d, path) {
  const ok = await confirmDialog({
    title: 'Retirer le fichier du commit',
    message: `Le fichier « ${path} » sera supprimé dans le commit ${short(d.sha)} et dans tous les commits suivants qui ne l'ont pas modifié.\n\nUtile pour retirer un fichier commité par erreur (mot de passe, fichier volumineux…).`,
    confirm: 'Retirer le fichier',
    danger: true,
  });
  if (ok) await runRewrite({ type: 'edit-files', sha: d.sha, changes: [{ path, delete: true }] }, { pushed: d.pushed, title: 'Fichier retiré' });
}

/** Annule les modifications d'un fichier dans ce commit (le fichier reprend sa version du parent). */
export async function revertFileInCommit(d, f) {
  const ok = await confirmDialog({
    title: 'Annuler la modification de ce fichier',
    message: `Le commit ${short(d.sha)} ne modifiera plus « ${f.path} » : le fichier reprendra la version qu'il avait avant ce commit.`,
    confirm: 'Annuler la modification',
  });
  if (!ok) return;
  const changes = [];
  busy(true);
  try {
    const parent = d.parents[0];
    const before = f.oldPath || f.path; // chemin du fichier avant ce commit
    if (f.status !== 'A') {
      // le fichier existait avant : on remet sa version d'avant, à son ancien chemin
      const b = await api.get('blob', { sha: parent, file: before, raw: '1' });
      if (b.tooLarge) throw new Error('Fichier trop volumineux pour être restauré ainsi.');
      changes.push({ path: before, content: b.base64, encoding: 'base64' });
    }
    // ajouté ou renommé dans ce commit : le nouveau chemin disparaît
    if (f.status === 'A' || (f.status === 'R' && f.oldPath !== f.path)) changes.push({ path: f.path, delete: true });
  } catch (e) {
    busy(false);
    return showError(e);
  }
  busy(false);
  await runRewrite({ type: 'edit-files', sha: d.sha, changes }, { pushed: d.pushed, title: 'Modification annulée' });
}

// ---------- Structure de l'historique ----------
export async function dropCommit(d) {
  const ok = await confirmDialog({
    title: 'Supprimer le commit',
    message: `Le commit ${short(d.sha)} « ${d.message.split('\n')[0]} » sera retiré de l'historique : ses modifications disparaissent, les commits suivants sont conservés.\n\nUne sauvegarde permet d'annuler.`,
    confirm: 'Supprimer le commit',
    danger: true,
  });
  if (ok) await runRewrite({ type: 'drop', sha: d.sha }, { pushed: d.pushed, title: 'Commit supprimé' });
}

export async function squashCommit(d) {
  let parent;
  try {
    parent = await loadDetail(d.parents[0]);
  } catch (e) {
    return showError(e);
  }
  const msg = h('textarea.input.mono.msg', { rows: 10, value: `${parent.message}\n\n${d.message}` });
  modal({
    title: 'Fusionner avec le commit précédent',
    wide: true,
    body: h('div.form',
      h('p', 'Les deux commits deviennent un seul commit (contenu final identique). Vous pouvez ajuster le message :'),
      h('div.squash-pair',
        h('div', h('span.badge', short(parent.sha)), ' ', parent.message.split('\n')[0]),
        h('div', h('span.badge', short(d.sha)), ' ', d.message.split('\n')[0])
      ),
      h('label.field', h('span', 'Message du commit fusionné'), msg)
    ),
    actions: [
      { label: 'Annuler' },
      {
        label: 'Fusionner',
        primary: true,
        run: () => runRewrite({ type: 'squash', sha: d.sha, message: msg.value }, { pushed: d.pushed || parent.pushed, title: 'Commits fusionnés' }),
      },
    ],
  });
}

export async function moveCommit(d, direction) {
  await runRewrite({ type: 'move', sha: d.sha, direction }, { pushed: d.pushed, title: direction === 'up' ? 'Commit déplacé vers le haut' : 'Commit déplacé vers le bas' });
}

// ---------- Branches, tags, reset… ----------
export async function createBranchAt(sha) {
  const checkout = h('input', { type: 'checkbox', checked: true });
  const name = await promptDialog({
    title: `Nouvelle branche sur ${short(sha)}`,
    label: 'Nom de la branche',
    placeholder: 'ex. correctif/connexion',
    confirm: 'Créer',
    extra: h('label.check', checkout, ' Basculer sur la nouvelle branche'),
  });
  if (name) await runAction('createBranch', { name, at: sha, checkout: checkout.checked }, { success: `Branche « ${name} » créée` });
}

export async function createTagAt(sha) {
  const message = h('textarea.input', { rows: 3, placeholder: 'Facultatif : un message crée un tag annoté' });
  const name = await promptDialog({
    title: `Nouveau tag sur ${short(sha)}`,
    label: 'Nom du tag',
    placeholder: 'ex. v1.2.0',
    confirm: 'Créer',
    extra: h('label.field', h('span', 'Message'), message),
  });
  if (name) await runAction('createTag', { name, at: sha, message: message.value }, { success: `Tag « ${name} » créé` });
}

export function resetTo(d) {
  const branch = app.state.info?.branch || 'HEAD';
  let mode = 'mixed';
  const opt = (value, title, desc, danger) =>
    h('label.radio-card', { class: danger ? 'danger' : '' },
      h('input', { type: 'radio', name: 'reset-mode', value, checked: value === mode, onchange: () => (mode = value) }),
      h('div', h('strong', title), h('div.muted.small', desc))
    );
  modal({
    title: `Ramener « ${branch} » sur ${short(d.sha)}`,
    wide: true,
    body: h('div.form',
      h('p', `Les commits situés après « ${d.message.split('\n')[0]} » ne feront plus partie de la branche.`),
      opt('soft', 'Douce (soft)', 'Les modifications des commits retirés restent indexées, prêtes à être recommitées.'),
      opt('mixed', 'Mixte (mixed)', 'Les modifications restent dans vos fichiers, non indexées.'),
      opt('keep', 'Sûre (keep)', 'Les fichiers reviennent à l\'état du commit, mais vos modifications locales en cours sont conservées.'),
      opt('hard', 'Totale (hard)', 'Les fichiers reviennent exactement à l\'état du commit. Les modifications locales non commitées sont perdues.', true),
      h('p.muted.small', 'Une sauvegarde est créée : l\'onglet Sauvegardes permet d\'annuler (sauf pour les modifications non commitées perdues en mode total).')
    ),
    actions: [
      { label: 'Annuler' },
      {
        label: 'Ramener la branche',
        danger: true,
        run: async () => {
          if (mode === 'hard') {
            const ok = await confirmDialog({ title: 'Confirmer le reset total', message: 'Les modifications non commitées seront définitivement perdues. Continuer ?', confirm: 'Oui, tout réinitialiser', danger: true });
            if (!ok) return false;
          }
          await runAction('reset', { to: d.sha, mode }, { success: `Branche ramenée sur ${short(d.sha)}` });
        },
      },
    ],
  });
}

/** Liste des opérations possibles pour un commit (menu contextuel et panneau). */
export function commitMenuItems(d) {
  const blocker = rewriteBlocker(d);
  const isMerge = d.parents.length > 1;
  const isRoot = d.parents.length === 0;
  const hint = blocker || '';
  return [
    { label: 'Modifier le message…', icon: 'edit', run: () => editMeta(d), disabled: !!blocker, hint },
    { label: 'Modifier la date / l\'auteur…', icon: 'clock', run: () => editMeta(d, { focus: 'date' }), disabled: !!blocker, hint },
    !d.pushed && d.onCurrentBranch ? { label: 'Gérer les heures des commits non poussés…', icon: 'history', run: () => app.emit('tab', 'schedule') } : null,
    { label: 'Ajouter un fichier à ce commit…', icon: 'plus', run: () => addFile(d), disabled: !!blocker || isMerge, hint },
    '-',
    { label: 'Déplacer vers le haut (plus récent)', icon: 'up', run: () => moveCommit(d, 'up'), disabled: !!blocker || isMerge || d.isHead, hint: d.isHead ? 'C\'est déjà le dernier commit.' : hint },
    { label: 'Déplacer vers le bas (plus ancien)', icon: 'down', run: () => moveCommit(d, 'down'), disabled: !!blocker || isMerge || isRoot, hint },
    { label: 'Fusionner avec le précédent (squash)…', icon: 'squash', run: () => squashCommit(d), disabled: !!blocker || isMerge || isRoot, hint },
    { label: 'Supprimer ce commit…', icon: 'trash', danger: true, run: () => dropCommit(d), disabled: !!blocker || isMerge, hint },
    '-',
    { label: 'Créer une branche ici…', icon: 'branch', run: () => createBranchAt(d.sha) },
    { label: 'Créer un tag ici…', icon: 'tag', run: () => createTagAt(d.sha) },
    { label: 'Parcourir les fichiers à ce commit', icon: 'folder', run: () => { app.state.filesAt = d.sha; app.emit('tab', 'files'); } },
    { label: 'Extraire ce commit (HEAD détaché)', icon: 'eye', run: () => runAction('checkout', { ref: d.sha, detach: true }, { success: `HEAD sur ${short(d.sha)}` }) },
    '-',
    { label: 'Cherry-pick sur la branche courante', icon: 'cherry', run: () => runAction('cherryPick', { sha: d.sha }, { success: 'Commit appliqué' }), disabled: d.onCurrentBranch },
    { label: 'Créer un commit inverse (revert)', icon: 'undo', run: () => runAction('revert', { sha: d.sha }, { success: 'Commit inverse créé' }), disabled: isMerge || !app.state.info?.head },
    { label: 'Ramener la branche ici (reset)…', icon: 'history', danger: true, run: () => resetTo(d), disabled: !!app.state.info?.operation },
    '-',
    { label: 'Copier le SHA', icon: 'copy', run: () => copy(d.sha, 'SHA copié') },
    { label: 'Copier le message', icon: 'copy', run: () => copy(d.message, 'Message copié') },
  ];
}

export async function showCommitMenu(sha, x, y) {
  const { contextMenu } = await import('./util.js');
  try {
    const d = await loadDetail(sha);
    select(sha, { reveal: false });
    contextMenu(x, y, commitMenuItems(d));
  } catch (e) {
    showError(e);
  }
}

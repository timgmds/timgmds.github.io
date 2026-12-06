// État partagé de l'application et opérations communes (rafraîchissement, réécriture, actions).
import { api } from './api.js';
import { h, toast, modal, confirmDialog, icon, short } from './util.js';

export const app = {
  state: {
    repo: null,
    info: null,
    commits: [],
    refs: [],
    truncated: false,
    limit: 3000,
    scope: 'all',
    status: null,
    selected: null,
    tab: 'history',
    filesAt: null, // commit dont on parcourt l'arborescence (null = HEAD)
  },
  listeners: {},
  on(evt, fn) {
    (this.listeners[evt] ||= []).push(fn);
  },
  emit(evt, ...args) {
    for (const fn of this.listeners[evt] || []) {
      try {
        fn(...args);
      } catch (e) {
        console.error(e);
      }
    }
  },
};

let busyCount = 0;
export function busy(on, message = 'Traitement en cours…') {
  const el = document.getElementById('busy');
  busyCount = Math.max(0, busyCount + (on ? 1 : -1));
  el.querySelector('.busy-msg').textContent = message;
  el.classList.toggle('show', busyCount > 0);
}

export function refByCommit() {
  const map = new Map();
  for (const r of app.state.refs) {
    if (!map.has(r.sha)) map.set(r.sha, []);
    map.get(r.sha).push(r);
  }
  return map;
}

export async function refresh({ log = true, status = true, info = true } = {}) {
  const s = app.state;
  if (!s.repo) return;
  try {
    const jobs = [];
    if (info) jobs.push(api.get('info').then((r) => (s.info = r)));
    if (status) jobs.push(api.get('status').then((r) => (s.status = r)));
    if (log) {
      jobs.push(
        api.get('log', { scope: s.scope, limit: s.limit }).then((r) => {
          s.commits = r.commits;
          s.refs = r.refs;
          s.truncated = r.truncated;
        })
      );
    }
    await Promise.all(jobs);
    if (log) {
      if (s.selected && !s.commits.some((c) => c.sha === s.selected)) s.selected = null;
      app.emit('log');
    }
    if (status) app.emit('status');
    if (info) app.emit('info');
  } catch (e) {
    toast(e.message, { type: 'error' });
  }
}

export function select(sha, { reveal = true } = {}) {
  app.state.selected = sha;
  app.emit('select', sha, { reveal });
}

/** Exécute une action simple du serveur puis rafraîchit. */
export async function runAction(name, params = {}, { success, busyMsg, refreshLog = true } = {}) {
  busy(true, busyMsg);
  try {
    const r = await api.post(`action/${name}`, params);
    if (success) toast(success, { type: 'success' });
    await refresh({ log: refreshLog });
    return r;
  } catch (e) {
    showError(e);
    await refresh({ log: refreshLog });
    return null;
  } finally {
    busy(false);
  }
}

export function showError(e) {
  const msg = e.message || String(e);
  if (/protected branch|force push code to a protected|GH006|pre-receive hook declined/i.test(msg)) return protectedBranchHelp(msg);
  if (msg.length > 160 || msg.includes('\n')) {
    modal({ title: 'Opération impossible', body: h('pre.error-box', msg), actions: [{ label: 'Fermer', primary: true }] });
  } else toast(msg, { type: 'error' });
}

/** Push refusé par le serveur (branche protégée) : explication et sortie de secours. */
function protectedBranchHelp(msg) {
  const info = app.state.info || {};
  const branch = info.branch || 'la branche';
  const up = info.upstream?.name;
  const isGitHub = /github/i.test(msg) || /GH006/.test(msg);
  const steps = isGitHub
    ? ['Sur GitHub : Settings → Branches (ou Rules) → règle qui protège « ' + branch + ' ».', 'Activer « Allow force pushes », relancer « Push forcé » ici, puis désactiver à nouveau l\'option.']
    : ['Sur GitLab : Paramètres → Dépôt → Branches protégées → ligne « ' + branch + ' ».', 'Activer « Allowed to force push » (ou retirer la protection le temps du push), relancer « Push forcé » ici, puis remettre la protection.'];
  const m = modal({
    title: 'Le serveur refuse le push forcé',
    wide: true,
    body: h('div.form',
      h('p', `La branche « ${branch} » est protégée sur le dépôt distant : il refuse qu'on remplace son historique. Rien n'a été modifié sur le serveur.`),
      h('p', h('strong', 'Deux possibilités :')),
      h('div.radio-card', h('div',
        h('strong', '1. Autoriser le push forcé sur le serveur (si vous en avez les droits)'),
        isGitHub
          ? null
          : h('div',
              h('p.small', 'Automatiquement : l\'appli lève la protection, pousse, puis la remet aussitôt (un jeton GitLab est demandé la première fois).'),
              h('button.btn.small.primary', {
                onclick: async () => {
                  m.close();
                  const { forcePushWithProtection } = await import('./forge.js');
                  forcePushWithProtection();
                },
              }, icon('upload', 13), 'Lever la protection, pousser et la remettre')
            ),
        h('details', h('summary.small.muted', isGitHub ? 'Marche à suivre' : 'Ou à la main'), h('ol.small', steps.map((s) => h('li', s))))
      )),
      h('div.radio-card', h('div',
        h('strong', `2. Abandonner les modifications locales et revenir à l'historique du serveur${up ? ` (${up})` : ''}`),
        h('p.muted.small', 'Votre branche locale redevient identique au serveur. Les commits réécrits restent récupérables dans l\'onglet Sauvegardes, et vos fichiers modifiés non commités sont conservés.')
      )),
      h('details', h('summary.small.muted', 'Message du serveur'), h('pre.error-box', msg))
    ),
    actions: [
      { label: 'Fermer' },
      up
        ? {
            label: `Revenir à ${up}`,
            run: async () => {
              m.close();
              await runAction('reset', { to: up, mode: 'keep' }, { success: `Branche « ${branch} » revenue à ${up}`, busyMsg: 'Retour à l\'historique du serveur…' });
            },
          }
        : null,
    ].filter(Boolean),
  });
}

/** Lance une réécriture d'historique avec les avertissements nécessaires. */
export async function runRewrite(op, { pushed, title } = {}) {
  const s = app.state;
  if (pushed) {
    const ok = await confirmDialog({
      title: 'Commit déjà poussé',
      message: h('div',
        h('p', 'Ce commit est déjà présent sur un dépôt distant. Le modifier réécrit l\'historique : vous devrez ensuite pousser en forçant (« Push forcé »), et les autres personnes qui ont récupéré ces commits devront se resynchroniser.'),
        h('p.muted', 'Une sauvegarde est créée automatiquement : vous pourrez annuler.')
      ),
      confirm: 'Réécrire quand même',
      danger: true,
    });
    if (!ok) return null;
  }
  busy(true, 'Réécriture de l\'historique…');
  try {
    const r = await api.post('rewrite', { op });
    const notes = [];
    if (r.otherBranches?.length) notes.push(`Les branches ${r.otherBranches.join(', ')} contiennent encore l'ancienne version.`);
    if (r.signaturesLost) notes.push(`${r.signaturesLost} signature(s) GPG retirée(s).`);
    toast(`${title || 'Historique réécrit'}.${notes.length ? ' ' + notes.join(' ') : ''}`, {
      type: 'success',
      duration: 9000,
      action: { label: 'Annuler', run: () => undoLast() },
    });
    await refresh();
    if (r.newTarget && s.commits.some((c) => c.sha === r.newTarget)) select(r.newTarget);
    return r;
  } catch (e) {
    if (e.data?.details?.conflict) {
      modal({
        title: 'Conflit : opération annulée',
        body: h('div.form',
          h('p', e.message),
          h('p.muted', 'Les commits suivants modifient les mêmes lignes. Pistes : modifiez plutôt le commit le plus récent, ou faites la modification en plusieurs fois.'),
          h('ul.file-list.compact', (e.data.details.files || []).map((f) => h('li', icon('file', 14), f)))
        ),
        actions: [{ label: 'Compris', primary: true }],
      });
    } else showError(e);
    return null;
  } finally {
    busy(false);
  }
}

export async function undoLast() {
  try {
    const { backups } = await api.get('backups');
    if (!backups.length) return toast('Aucune opération à annuler.');
    const b = backups[0];
    busy(true, 'Restauration…');
    await api.post('backups/restore', { id: b.id });
    toast(`Annulé : ${b.label}`, { type: 'success' });
    await refresh();
  } catch (e) {
    showError(e);
  } finally {
    busy(false);
  }
}

export function commitBySha(sha) {
  return app.state.commits.find((c) => c.sha === sha);
}

export function describeCommit(c) {
  return `${short(c.sha)} « ${c.subject} »`;
}

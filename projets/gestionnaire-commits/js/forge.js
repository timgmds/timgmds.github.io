// Connexion à GitLab : jeton d'accès, et push forcé qui lève puis remet la protection de la branche.
import { api } from './api.js';
import { h, icon, modal, toast, confirmDialog, fmtDateLong } from './util.js';
import { app, refresh, busy, showError } from './state.js';

const fmtIso = (iso) => (iso ? fmtDateLong(Math.floor(new Date(iso).getTime() / 1000)) : '');

/** Demande le jeton GitLab. Renvoie true si un jeton valide a été enregistré. */
export function tokenDialog(info, { reason } = {}) {
  return new Promise((resolve) => {
    let saved = false;
    const input = h('input.input.mono', { type: 'password', placeholder: 'glpat-…', autocomplete: 'off', spellcheck: false });
    const err = h('div.small.warn-text');
    const m = modal({
      title: 'Connexion à GitLab',
      wide: true,
      body: h('div.form',
        reason ? h('div.hint-box', icon('warn', 14), reason) : null,
        h('p', 'Pour changer la protection d\'une branche, l\'appli passe par l\'API de GitLab avec un jeton d\'accès personnel. Il se crée une seule fois :'),
        h('ol.steps',
          h('li', 'Ouvrez la page de création du jeton (le nom et le droit « api » sont déjà remplis) : ',
            h('a', { href: info.tokenUrl, target: '_blank', rel: 'noopener' }, 'Créer le jeton dans GitLab'), '.'),
          h('li', 'Choisissez une date d\'expiration, cliquez sur « Create personal access token », puis copiez le jeton affiché.'),
          h('li', 'Collez-le ci-dessous.')
        ),
        h('label.field', h('span', `Jeton pour ${info.base}`), input, err),
        h('p.muted.small', icon('shield', 13), ' Le jeton est chiffré avec votre compte Windows et reste sur ce PC. Il n\'est envoyé qu\'à ', h('span.mono', info.base),
          '. Votre compte doit être Maintainer du projet.')
      ),
      actions: [
        { label: 'Annuler' },
        {
          label: 'Vérifier et enregistrer',
          primary: true,
          run: async () => {
            err.textContent = '';
            try {
              const r = await api.post('forge/token', { token: input.value });
              saved = true;
              toast(`Jeton GitLab enregistré (compte « ${r.username} »).`, { type: 'success' });
              return true;
            } catch (e) {
              err.textContent = e.message;
              return false;
            }
          },
        },
      ],
      onClose: () => resolve(saved),
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') m.el.querySelector('.modal-actions .btn.primary')?.click();
    });
  });
}

/** Push forcé avec levée temporaire de la protection (GitLab). */
export async function forcePushWithProtection() {
  let info;
  try {
    info = await api.get('forge');
  } catch (e) {
    return showError(e);
  }
  if (info.type === 'github') return toast('GitHub n\'est pas encore pris en charge pour cette opération : autorisez le push forcé sur GitHub puis utilisez « Push forcé ».', { type: 'error' });
  if (info.type !== 'gitlab') return toast(info.reason || 'Le dépôt distant n\'est pas un GitLab reconnu.', { type: 'error' });
  if (!info.hasToken) {
    if (!(await tokenDialog(info))) return;
  }
  const ahead = app.state.info?.upstream?.ahead;
  const ok = await confirmDialog({
    title: 'Pousser en levant la protection',
    message: h('div.form',
      h('p', `Sur ${info.project} :`),
      h('ol.steps',
        h('li', `autoriser le push forcé sur « ${info.remoteBranch} » ;`),
        h('li', `pousser « ${info.branch} »${ahead ? ` (${ahead} commit${ahead > 1 ? 's' : ''})` : ''} en forçant, avec --force-with-lease (annulé si quelqu'un a poussé entre-temps) ;`),
        h('li', 'remettre aussitôt la protection, même si le push échoue.')
      ),
      h('p.muted.small', 'Pendant ces quelques secondes, les Maintainers du projet peuvent réécrire la branche.')
    ),
    confirm: 'Pousser',
    danger: true,
  });
  if (!ok) return;
  busy(true, 'Push forcé en cours (protection levée temporairement)…');
  try {
    const r = await api.post('forge/force-push');
    toast(r.toggled ? `Branche « ${r.remoteBranch} » poussée, protection remise.` : `Branche « ${r.remoteBranch} » poussée.`, { type: 'success', duration: 8000 });
    await refresh();
  } catch (e) {
    if (e.data?.needToken) {
      busy(false);
      if (await tokenDialog(info, { reason: e.message })) return forcePushWithProtection();
      return;
    }
    showError(e);
    await refresh();
  } finally {
    busy(false);
  }
}

/** Réglages de la connexion GitLab du dépôt courant. */
export async function forgeSettings() {
  let info;
  try {
    info = await api.get('forge');
  } catch (e) {
    return showError(e);
  }
  const rows = [];
  if (info.type === 'gitlab') {
    rows.push(
      h('div.kv', h('span.muted', 'Instance'), h('span.mono', info.base)),
      h('div.kv', h('span.muted', 'Projet'), h('a', { href: info.webUrl, target: '_blank', rel: 'noopener' }, info.project)),
      h('div.kv', h('span.muted', 'Branche suivie'), h('span.mono', `${info.remote}/${info.remoteBranch}`)),
      h('div.kv', h('span.muted', 'Jeton'), info.hasToken
        ? h('span', h('span.pill.pill-green', icon('check', 12), 'enregistré'), ` compte « ${info.tokenUser} » · ${fmtIso(info.tokenSavedAt)}`)
        : h('span.pill', 'aucun'))
    );
  }
  const m = modal({
    title: 'Connexion au dépôt distant',
    wide: true,
    body: info.type === 'gitlab'
      ? h('div.form', ...rows, h('p.muted.small', 'Le jeton sert uniquement à lever puis remettre la protection d\'une branche lors d\'un push forcé.'))
      : h('div.form', h('p', info.type === 'github' ? 'Dépôt GitHub : pas encore pris en charge.' : info.reason || 'Aucun GitLab reconnu pour ce dépôt.')),
    actions: info.type === 'gitlab'
      ? [
          info.hasToken
            ? {
                label: 'Supprimer le jeton',
                danger: true,
                run: async () => {
                  await api.post('forge/token-delete').catch(showError);
                  toast('Jeton supprimé de ce PC. Pensez à le révoquer aussi dans GitLab si vous ne l\'utilisez plus.');
                },
              }
            : null,
          { label: info.hasToken ? 'Remplacer le jeton' : 'Ajouter un jeton', primary: true, run: () => { m.close(); tokenDialog(info); } },
        ].filter(Boolean)
      : [{ label: 'Fermer', primary: true }],
  });
}

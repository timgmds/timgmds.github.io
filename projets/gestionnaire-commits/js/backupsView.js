// Vue « Sauvegardes » : journal des opérations et restauration.
import { api } from './api.js';
import { h, clear, icon, fmtDateLong, fmtRelative, short, confirmDialog } from './util.js';
import { refresh, showError, busy, select } from './state.js';
import { toast } from './util.js';

export function mountBackups(root) {
  async function render() {
    clear(root).append(h('div.loading', 'Chargement…'));
    let backups;
    try {
      ({ backups } = await api.get('backups'));
    } catch (e) {
      clear(root).append(h('div.empty-state.error', e.message));
      return;
    }
    const list = h('div.backup-list');
    for (const b of backups) {
      list.append(
        h(`div.backup-item${b.isCurrent ? '.current' : ''}`,
          h('div.bk-icon', icon(b.label.startsWith('Annulation') ? 'undo' : 'shield', 18)),
          h('div.bk-body',
            h('div.bk-label', b.label),
            h('div.muted.small', `${fmtDateLong(Math.floor(new Date(b.date).getTime() / 1000))} · ${fmtRelative(Math.floor(new Date(b.date).getTime() / 1000))} · branche ${b.branch || 'HEAD détaché'}`),
            h('div.small.mono', h('a.sha-link', { href: '#', title: 'Voir l\'état d\'avant', onclick: (e) => { e.preventDefault(); select(b.oldHead); } }, short(b.oldHead)), ' → ', h('span', short(b.newHead)), b.isCurrent ? h('span.pill.pill-green', 'état actuel') : null)
          ),
          h('div.row-btns',
            h('button.btn.small', {
              onclick: async () => {
                const ok = await confirmDialog({
                  title: 'Restaurer cette sauvegarde',
                  message: `La branche « ${b.branch} » sera remise dans l'état d'avant : « ${b.label} ».${b.isCurrent ? '' : '\n\nAttention : d\'autres opérations ont eu lieu depuis ; elles seront aussi annulées (mais restent récupérables via la sauvegarde créée par cette restauration).'}`,
                  confirm: 'Restaurer',
                });
                if (!ok) return;
                busy(true, 'Restauration…');
                try {
                  await api.post('backups/restore', { id: b.id });
                  toast('Sauvegarde restaurée', { type: 'success' });
                  await refresh();
                  render();
                } catch (e) {
                  showError(e);
                } finally {
                  busy(false);
                }
              },
            }, icon('undo', 13), 'Restaurer'),
            h('button.icon-btn.small', {
              title: 'Supprimer la sauvegarde',
              onclick: async () => {
                if (!(await confirmDialog({ title: 'Supprimer la sauvegarde', message: 'Les anciens commits qu\'elle protège pourront être effacés par git plus tard.', confirm: 'Supprimer', danger: true }))) return;
                await api.post('backups/delete', { id: b.id }).catch(showError);
                render();
              },
            }, icon('trash', 14))
          )
        )
      );
    }
    clear(root).append(
      h('div.backups',
        h('div.ov-head', h('div', h('h2', 'Sauvegardes'), h('p.muted.small', 'Avant chaque opération qui modifie l\'historique (message, date, fichiers, suppression, fusion, reset, amend…), l\'état de la branche est sauvegardé. Restaurer une sauvegarde annule l\'opération.'))),
        backups.length ? list : h('div.empty-state', 'Aucune sauvegarde pour l\'instant : elles apparaîtront après votre première modification d\'historique.')
      )
    );
  }
  return { render };
}

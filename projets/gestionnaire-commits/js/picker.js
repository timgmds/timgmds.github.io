// Choix du dépôt : explorateur de dossiers du disque, saisie directe et dépôts récents.
import { api } from './api.js';
import { h, clear, icon, modal, toast, storage, store, confirmDialog } from './util.js';

export const recentRepos = () => storage('gc.recent', []);
export function rememberRepo(root, name) {
  const list = recentRepos().filter((r) => r.root.toLowerCase() !== root.toLowerCase());
  list.unshift({ root, name, at: Date.now() });
  store('gc.recent', list.slice(0, 12));
}
export function forgetRepo(root) {
  store('gc.recent', recentRepos().filter((r) => r.root !== root));
}

export function openPicker(onPick) {
  let current = storage('gc.lastBrowse', '');
  let showHidden = false;
  const input = h('input.input.mono', { placeholder: 'C:\\chemin\\vers\\mon\\projet', value: current });
  const list = h('div.picker-list');
  const crumb = h('div.picker-crumb.small.muted');
  const hiddenChk = h('input', { type: 'checkbox', onchange: (e) => { showHidden = e.target.checked; load(current); } });
  const useBtn = h('button.btn.primary', { onclick: () => choose(input.value.trim()) }, 'Ouvrir ce dossier');

  async function load(dir) {
    clear(list).append(h('div.loading', 'Chargement…'));
    try {
      const r = await api.getRaw('browse', { dir });
      current = r.path;
      store('gc.lastBrowse', current);
      input.value = r.path;
      crumb.textContent = r.path || 'Ordinateur';
      clear(list);
      if (r.parent !== null && r.path) list.append(h('div.picker-item', { onclick: () => load(r.parent) }, icon('up', 15), h('span', '.. (dossier parent)')));
      for (const d of r.dirs.filter((x) => showHidden || !x.hidden)) {
        list.append(
          h(`div.picker-item${d.isRepo ? '.repo' : ''}`, { onclick: () => load(d.path), ondblclick: () => d.isRepo && choose(d.path), title: d.path },
            icon(d.isRepo ? 'branch' : 'folder', 15),
            h('span.ellipsis', d.name),
            d.isRepo ? h('button.btn.small.primary', { onclick: (e) => { e.stopPropagation(); choose(d.path); } }, 'Ouvrir') : null
          )
        );
      }
      if (!r.dirs.length) list.append(h('div.muted.small.pad', 'Aucun sous-dossier.'));
      useBtn.textContent = r.isRepo ? 'Ouvrir ce dépôt' : 'Ouvrir ce dossier';
    } catch (e) {
      clear(list).append(h('div.empty-state.error', e.message));
    }
  }

  async function choose(dir) {
    if (!dir) return;
    try {
      api.repo = dir;
      const info = await api.get('info');
      m.close();
      onPick(info.root);
    } catch (e) {
      if (e.data?.notRepo) {
        const ok = await confirmDialog({ title: 'Pas un dépôt git', message: `« ${dir} » n'est pas un dépôt git.\n\nVoulez-vous en créer un ici (git init) ?`, confirm: 'Créer le dépôt' });
        if (ok) {
          try {
            const r = await api.postRaw('action/init', { dir });
            m.close();
            onPick(r.root);
          } catch (err) {
            toast(err.message, { type: 'error' });
          }
        }
      } else toast(e.message, { type: 'error' });
    }
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') load(input.value.trim());
  });
  const recent = recentRepos();
  const m = modal({
    title: 'Ouvrir un dépôt',
    wide: true,
    body: h('div.picker',
      recent.length
        ? h('div.picker-recent', h('div.small.muted', 'Récents'), recent.map((r) => h('button.recent-chip', { title: r.root, onclick: () => choose(r.root) }, icon('branch', 13), r.name)))
        : null,
      h('div.picker-path', input, h('button.btn', { onclick: () => load(input.value.trim()) }, 'Aller')),
      h('div.picker-bar', crumb, h('span.spacer'), h('label.check.small', hiddenChk, ' Dossiers cachés')),
      list
    ),
    actions: [{ label: 'Annuler' }, { label: 'Ouvrir', primary: true, run: () => { choose(input.value.trim()); return false; } }],
  });
  load(current);
}

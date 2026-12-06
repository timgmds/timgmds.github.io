// Fenêtre d'un fichier dans un commit (différences, contenu, historique) et éditeur de fichier dans un commit.
import { api } from './api.js';
import { h, modal, clear, icon, fmtDate, fmtDateLong, fmtRelative, short, avatar, fmtSize, storage, store, toast } from './util.js';
import { renderDiff, renderFile } from './diff.js';
import { app, runRewrite, select, showError } from './state.js';
import { rewriteBlocker, revertFileInCommit, deleteFileFromCommit } from './commitActions.js';

const STATUS = { A: 'Ajouté', M: 'Modifié', D: 'Supprimé', R: 'Renommé', C: 'Copié', T: 'Type changé', U: 'En conflit', '?': 'Non suivi' };
export const statusLabel = (s) => STATUS[s] || s;
export const statusBadge = (s) => h(`span.st.st-${s === '?' ? 'u' : s}`, { title: statusLabel(s) }, s === '?' ? 'N' : s);

/**
 * Ouvre un fichier d'un commit.
 * file = { path, oldPath, status }, detail = détail du commit (api commit)
 */
export function openFileModal({ detail, file, tab = 'diff' }) {
  let current = { detail, file };
  let diffMode = storage('gc.diffMode', 'unified');
  let context = storage('gc.diffContext', 3);
  const content = h('div.fm-content');
  const tabs = h('div.tabs.small');
  const title = h('div.fm-title');
  const footer = h('div.fm-actions');

  const setTab = (t) => {
    tab = t;
    for (const b of tabs.children) b.classList.toggle('active', b.dataset.tab === t);
    renderTab();
  };
  for (const [id, label, ic] of [['diff', 'Différences', 'list'], ['content', 'Contenu', 'file'], ['history', 'Historique du fichier', 'history']]) {
    tabs.append(h('button.tab', { 'data-tab': id, onclick: () => setTab(id) }, icon(ic, 14), label));
  }

  async function renderTab() {
    const { detail: d, file: f } = current;
    clear(title).append(
      statusBadge(f.status || 'M'),
      h('span.fm-path', f.oldPath && f.oldPath !== f.path ? `${f.oldPath} → ${f.path}` : f.path),
      h('span.muted', ` dans `),
      h('span.badge.mono', short(d.sha)),
      h('span.muted.ellipsis', ` ${d.message.split('\n')[0]}`)
    );
    renderFooter();
    clear(content).append(h('div.loading', 'Chargement…'));
    try {
      if (tab === 'diff') {
        const r = await api.get('diff', { sha: d.sha, file: f.path, oldPath: f.oldPath, context });
        const toolbar = h('div.fm-toolbar',
          h('div.seg',
            h(`button.seg-btn${diffMode === 'unified' ? '.active' : ''}`, { onclick: () => { diffMode = 'unified'; store('gc.diffMode', diffMode); renderTab(); } }, 'Unifié'),
            h(`button.seg-btn${diffMode === 'split' ? '.active' : ''}`, { onclick: () => { diffMode = 'split'; store('gc.diffMode', diffMode); renderTab(); } }, 'Côte à côte')
          ),
          h('label.inline', 'Contexte ',
            h('select.input.small', { onchange: (e) => { context = +e.target.value; store('gc.diffContext', context); renderTab(); } },
              [3, 10, 30, 1000].map((n) => h('option', { value: n, selected: n === context }, n === 1000 ? 'Fichier entier' : `${n} lignes`))
            )
          )
        );
        clear(content).append(toolbar, renderDiff(r.diff, { mode: diffMode }));
      } else if (tab === 'content') {
        const sha = f.status === 'D' ? d.parents[0] : d.sha;
        const p = f.status === 'D' ? f.oldPath || f.path : f.path;
        const b = await api.get('blob', { sha, file: p });
        const info = h('div.fm-toolbar', h('span.muted', `${fmtSize(b.size)}${b.eol ? ' · fins de ligne ' + b.eol.toUpperCase() : ''}${f.status === 'D' ? ' · version avant suppression' : ''}`));
        if (b.tooLarge) clear(content).append(info, h('div.empty-state', 'Fichier trop volumineux pour être affiché.'));
        else if (b.binary) {
          const isImg = /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i.test(p) && b.base64;
          const ext = p.split('.').pop().toLowerCase();
          const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
          clear(content).append(info, isImg ? h('div.img-preview', h('img', { src: `data:${mime};base64,${b.base64}`, alt: p })) : h('div.empty-state', 'Fichier binaire.'));
        } else clear(content).append(info, renderFile(b.content));
      } else {
        await renderHistory();
      }
    } catch (e) {
      clear(content).append(h('div.empty-state.error', e.message));
    }
  }

  async function renderHistory() {
    const { detail: d, file: f } = current;
    let r = await api.get('file-history', { file: f.path, ref: 'HEAD' }).catch(() => ({ history: [] }));
    if (!r.history.some((x) => x.sha === d.sha)) r = await api.get('file-history', { file: f.status === 'D' ? f.oldPath || f.path : f.path, ref: d.sha });
    const list = h('div.timeline');
    const first = r.history[r.history.length - 1];
    const intro = h('div.fm-toolbar',
      h('span', h('strong', r.history.length), ` commit${r.history.length > 1 ? 's' : ''} ont modifié ce fichier`),
      first ? h('span.muted', ` · créé le ${fmtDate(first.authorDate)} par ${first.author}`) : null
    );
    for (const e of r.history) {
      const isCur = e.sha === d.sha;
      list.append(
        h(`div.tl-item${isCur ? '.current' : ''}`, {
          onclick: async () => {
            try {
              const det = await api.get('commit', { sha: e.sha });
              const ff = det.files.find((x) => x.path === e.path) || { path: e.path, oldPath: e.oldPath, status: e.status };
              current = { detail: det, file: ff };
              setTab('diff');
            } catch (err) {
              showError(err);
            }
          },
        },
          h('div.tl-dot'),
          h('div.tl-body',
            h('div.tl-head', statusBadge(e.status), h('strong.ellipsis', e.subject)),
            h('div.tl-meta', avatar(e.author, e.authorEmail, 18), h('span', e.author), h('span.muted', '·'),
              h('span', { title: fmtRelative(e.authorDate) }, fmtDateLong(e.authorDate)), h('span.badge.mono', short(e.sha)),
              e.oldPath ? h('span.muted.small', `renommé depuis ${e.oldPath}`) : null)
          )
        )
      );
    }
    clear(content).append(intro, r.history.length ? list : h('div.empty-state', 'Aucun historique trouvé.'));
  }

  function renderFooter() {
    const { detail: d, file: f } = current;
    clear(footer);
    footer.append(
      h('button.btn', { onclick: () => { m.close(); select(d.sha); app.emit('tab', 'history'); } }, icon('commit', 14), 'Voir le commit dans l\'historique')
    );
    const blocker = rewriteBlocker(d);
    if (f.status !== 'D') {
      footer.append(h('button.btn.primary', { disabled: !!blocker, title: blocker || 'Modifier le contenu de ce fichier tel qu\'il est dans ce commit', onclick: () => { m.close(); openEditor({ detail: d, path: f.path }); } }, icon('edit', 14), 'Modifier dans ce commit'));
    }
    footer.append(
      h('button.btn', { disabled: !!blocker, title: blocker || 'Le fichier reprend sa version d\'avant ce commit', onclick: () => { m.close(); revertFileInCommit(d, f); } }, icon('undo', 14), 'Annuler cette modification'),
      f.status !== 'D'
        ? h('button.btn.danger-ghost', { disabled: !!blocker, title: blocker || '', onclick: () => { m.close(); deleteFileFromCommit(d, f.path); } }, icon('trash', 14), 'Retirer le fichier')
        : null
    );
  }

  const m = modal({
    title: 'Fichier',
    full: true,
    body: h('div.file-modal', h('div.fm-head', title, tabs), content, footer),
  });
  setTab(tab);
}

/** Éditeur plein écran du contenu d'un fichier dans un commit donné. */
export async function openEditor({ detail, path, isNew = false }) {
  let original = '';
  let eol = 'lf';
  if (!isNew) {
    try {
      const b = await api.get('blob', { sha: detail.sha, file: path });
      if (b.binary) return toast('Fichier binaire : il ne peut pas être modifié ici.', { type: 'error' });
      if (b.tooLarge) return toast('Fichier trop volumineux pour être modifié ici.', { type: 'error' });
      original = b.content.replace(/\r\n/g, '\n');
      eol = b.eol;
    } catch (e) {
      return showError(e);
    }
  }
  const ta = h('textarea.editor', { spellcheck: false, value: original, wrap: 'off' });
  const gutter = h('div.editor-gutter');
  const status = h('span.muted.small');
  const eolSel = h('select.input.small', {}, h('option', { value: 'lf', selected: eol === 'lf' }, 'LF (Unix)'), h('option', { value: 'crlf', selected: eol === 'crlf' }, 'CRLF (Windows)'));
  let lastN = -1;
  const updGutter = () => {
    const n = ta.value.split('\n').length;
    if (lastN !== n) {
      lastN = n;
      gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
    }
    const changed = ta.value !== original;
    status.textContent = `${n} lignes${changed ? ' · modifié' : ''}`;
    status.classList.toggle('warn-text', changed);
  };
  ta.addEventListener('input', updGutter);
  ta.addEventListener('scroll', () => (gutter.scrollTop = ta.scrollTop));
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = ta.selectionStart;
      ta.setRangeText('\t', s, ta.selectionEnd, 'end');
      updGutter();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save();
    }
  });
  updGutter();
  const save = async () => {
    if (ta.value === original && !isNew && eolSel.value === eol) {
      toast('Aucune modification.');
      return false;
    }
    m.close();
    await runRewrite({ type: 'edit-files', sha: detail.sha, changes: [{ path, content: ta.value, eol: eolSel.value }] }, {
      pushed: detail.pushed,
      title: isNew ? `Fichier « ${path} » ajouté au commit` : `Fichier « ${path} » modifié dans le commit`,
    });
  };
  const m = modal({
    title: `${isNew ? 'Nouveau fichier' : 'Modifier'} : ${path}`,
    full: true,
    body: h('div.editor-modal',
      h('div.fm-toolbar',
        h('span', 'Commit ', h('span.badge.mono', short(detail.sha)), ' ', h('span.muted', detail.message.split('\n')[0])),
        h('span.spacer'),
        h('label.inline', 'Fins de ligne ', eolSel),
        status
      ),
      h('div.editor-box', gutter, ta),
      h('p.muted.small', icon('history', 13), ' La modification est faite dans ce commit précis, puis répercutée sur les commits suivants. Si un commit suivant modifie les mêmes lignes, rien n\'est changé et un conflit est signalé. Ctrl+S pour enregistrer.')
    ),
    actions: [{ label: 'Annuler' }, { label: 'Enregistrer dans le commit', primary: true, run: save }],
  });
  setTimeout(() => ta.focus(), 50);
}

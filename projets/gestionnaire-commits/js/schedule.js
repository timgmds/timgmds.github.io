// Onglet « Horaires » : gérer la date et l'heure des commits pas encore poussés.
import { api } from './api.js';
import { h, clear, icon, toast, fmtDate, fmtDateLong, fmtRelative, toLocalInput, fromLocalInput, short, storage, store, confirmDialog } from './util.js';
import { app, runRewrite, select } from './state.js';
import { spreadTimes, tzAt, formatDelta, checkOrder } from './timeplan.js';

const NS = 'http://www.w3.org/2000/svg';

export function mountSchedule(root) {
  let data = null;
  let rows = []; // du plus ancien au plus récent
  let loading = false;
  let dirtyRepo = true;
  const period = { start: '', end: '' };
  const opts = storage('gc.sched', {
    committer: true,
    shiftValue: 1,
    shiftUnit: 3600,
    mode: 'natural',
    useWindow: false,
    from: '18:00',
    to: '23:30',
    days: 'all',
    gapMinutes: 20,
  });
  const saveOpts = () => store('gc.sched', opts);

  async function load() {
    if (!app.state.repo || loading) return;
    loading = true;
    clear(root).append(h('div.loading', 'Recherche des commits non poussés…'));
    try {
      data = await api.get('unpushed');
      rows = [...data.commits].reverse().map((c) => ({
        c,
        sel: true,
        time: c.author.time,
        tz: c.author.tz,
      }));
      dirtyRepo = false;
      render();
    } catch (e) {
      clear(root).append(h('div.empty-state.error', e.message));
    } finally {
      loading = false;
    }
  }

  const changedRows = () => rows.filter((r) => r.time !== r.c.author.time || (opts.committer && r.time !== r.c.committer.time));
  const selected = () => rows.filter((r) => r.sel);

  function setTime(r, t) {
    r.time = Math.round(t);
    r.tz = r.time === r.c.author.time ? r.c.author.tz : tzAt(r.time);
  }

  // ---------- Outils groupés ----------
  function shift(direction) {
    const sel = selected();
    if (!sel.length) return toast('Sélectionnez au moins un commit.');
    const delta = direction * Math.abs(+opts.shiftValue || 0) * opts.shiftUnit;
    if (!delta) return toast('Indiquez une durée.');
    for (const r of sel) setTime(r, r.time + delta);
    render();
  }

  function spread(startVal, endVal) {
    const sel = selected();
    if (!sel.length) return toast('Sélectionnez au moins un commit.');
    const a = fromLocalInput(startVal);
    const b = fromLocalInput(endVal);
    if (!a || !b) return toast('Indiquez un début et une fin.', { type: 'error' });
    try {
      const times = spreadTimes(sel.length, a.time, b.time, {
        mode: opts.mode,
        window: opts.useWindow ? { from: opts.from, to: opts.to } : null,
        days: opts.days,
      });
      sel.forEach((r, i) => setTime(r, times[i]));
      render();
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
  }

  function untilNow() {
    const sel = selected();
    if (!sel.length) return toast('Sélectionnez au moins un commit.');
    const gap = Math.max(1, +opts.gapMinutes || 1) * 60;
    const now = Math.floor(Date.now() / 1000);
    const start = now - gap * (sel.length - 1);
    const times = sel.length > 1 ? spreadTimes(sel.length, start, now, { mode: opts.mode === 'even' ? 'even' : 'natural' }) : [now];
    sel.forEach((r, i) => setTime(r, times[i]));
    render();
  }

  function resetRows(list) {
    for (const r of list) {
      r.time = r.c.author.time;
      r.tz = r.c.author.tz;
    }
    render();
  }

  async function apply() {
    const list = changedRows();
    if (!list.length) return toast('Aucun horaire modifié.');
    const warnings = checkOrder(rows.map((r) => ({ sha: r.c.sha, parents: r.c.parents, time: r.time })), { boundary: data.boundary });
    const nWarn = warnings.filter((w) => w.length).length;
    if (nWarn) {
      const ok = await confirmDialog({
        title: 'Horaires inhabituels',
        message: `${nWarn} commit${nWarn > 1 ? 's ont' : ' a'} un horaire qui ne suit pas l'ordre de l'historique (ou situé dans le futur). git l'accepte, mais l'historique paraîtra désordonné. Appliquer quand même ?`,
        confirm: 'Appliquer quand même',
      });
      if (!ok) return;
    }
    const commits = list.map((r) => {
      const item = { sha: r.c.sha, author: { time: r.time, tz: r.tz } };
      if (opts.committer) item.committer = { time: r.time, tz: r.tz };
      return item;
    });
    const res = await runRewrite({ type: 'edit-dates', commits }, { title: `Horaires de ${list.length} commit${list.length > 1 ? 's' : ''} modifiés` });
    if (res) {
      dirtyRepo = true;
      await load();
    }
  }

  // ---------- Rendu ----------
  function render() {
    if (!data) return;
    const info = app.state.info;
    const blocked = data.detached ? 'HEAD est détaché : placez-vous sur une branche.' : data.operation ? `Une opération « ${data.operation} » est en cours.` : null;
    const modeText = {
      upstream: `comparés à « ${data.upstream} »`,
      remotes: 'absents de toutes les branches distantes',
      'no-remote': 'aucun dépôt distant : rien n\'a encore été poussé',
      empty: '',
    }[data.mode];

    const head = h('div.ov-head',
      h('div',
        h('h2', 'Horaires des commits non poussés'),
        h('p.muted.small', `Branche « ${data.branch || 'HEAD détaché'} » · ${rows.length} commit${rows.length > 1 ? 's' : ''} ${modeText}${data.truncated ? ' (les plus récents)' : ''}.`)
      ),
      h('span.spacer'),
      h('button.btn.small', { onclick: () => load() }, icon('refresh', 13), 'Recharger')
    );

    if (data.mode === 'empty' || !rows.length) {
      clear(root).append(
        h('div.schedule', head,
          h('div.empty-state',
            h('div', icon('check', 34)),
            h('p', data.mode === 'empty' ? 'Ce dépôt n\'a encore aucun commit.' : `Tous les commits de « ${data.branch} » sont déjà poussés.`),
            h('p.muted.small', 'Les horaires d\'un commit déjà poussé se modifient un par un depuis l\'Historique (bouton « Date / auteur ») et demandent ensuite un push forcé.')
          )
        )
      );
      return;
    }

    const warnings = checkOrder(rows.map((r) => ({ sha: r.c.sha, parents: r.c.parents, time: r.time })), { boundary: data.boundary });
    const changed = changedRows();
    const sel = selected();
    const firstSel = sel[0];
    const lastSel = sel[sel.length - 1];

    // outil : décaler
    const shiftValue = h('input.input.small.num', { type: 'number', min: 0, step: 1, value: opts.shiftValue, oninput: (e) => { opts.shiftValue = +e.target.value; saveOpts(); } });
    const shiftUnit = h('select.input.small', { onchange: (e) => { opts.shiftUnit = +e.target.value; saveOpts(); } },
      [[60, 'minute(s)'], [3600, 'heure(s)'], [86400, 'jour(s)'], [604800, 'semaine(s)']].map(([v, l]) => h('option', { value: v, selected: v === opts.shiftUnit }, l))
    );
    // outil : répartir
    // la période saisie est conservée d'un affichage à l'autre ; par défaut : celle des commits sélectionnés
    const startIn = h('input.input.small', {
      type: 'datetime-local',
      step: 1,
      value: period.start || (firstSel ? toLocalInput(Math.min(firstSel.time, firstSel.c.author.time)) : ''),
      onchange: (e) => (period.start = e.target.value),
    });
    const endIn = h('input.input.small', {
      type: 'datetime-local',
      step: 1,
      value: period.end || (lastSel ? toLocalInput(Math.max(lastSel.time, lastSel.c.author.time)) : ''),
      onchange: (e) => (period.end = e.target.value),
    });
    const modeSel = h('select.input.small', { onchange: (e) => { opts.mode = e.target.value; saveOpts(); } },
      [['even', 'Régulier'], ['natural', 'Naturel (petites variations)'], ['random', 'Aléatoire']].map(([v, l]) => h('option', { value: v, selected: v === opts.mode }, l))
    );
    const winChk = h('input', { type: 'checkbox', checked: opts.useWindow, onchange: (e) => { opts.useWindow = e.target.checked; saveOpts(); fromIn.disabled = toIn.disabled = !opts.useWindow; } });
    const fromIn = h('input.input.small', { type: 'time', value: opts.from, disabled: !opts.useWindow, onchange: (e) => { opts.from = e.target.value; saveOpts(); } });
    const toIn = h('input.input.small', { type: 'time', value: opts.to, disabled: !opts.useWindow, onchange: (e) => { opts.to = e.target.value; saveOpts(); } });
    const daysSel = h('select.input.small', { onchange: (e) => { opts.days = e.target.value; saveOpts(); } },
      [['all', 'Tous les jours'], ['week', 'Du lundi au vendredi'], ['weekend', 'Samedi et dimanche']].map(([v, l]) => h('option', { value: v, selected: v === opts.days }, l))
    );
    const gapIn = h('input.input.small.num', { type: 'number', min: 1, step: 1, value: opts.gapMinutes, oninput: (e) => { opts.gapMinutes = +e.target.value; saveOpts(); } });

    const tools = h('div.sched-tools',
      h('section.sched-tool',
        h('h3', icon('clock', 15), 'Décaler'),
        h('p.muted.small', 'Avance ou recule les commits sélectionnés de la même durée.'),
        h('div.tool-row', shiftValue, shiftUnit),
        h('div.tool-row',
          h('button.btn.small', { onclick: () => shift(-1) }, icon('undo', 13), 'Plus tôt'),
          h('button.btn.small', { onclick: () => shift(1) }, 'Plus tard', icon('external', 13))
        )
      ),
      h('section.sched-tool.wide',
        h('h3', icon('chart', 15), 'Répartir sur une période'),
        h('p.muted.small', 'Place les commits sélectionnés entre deux moments, dans l\'ordre de l\'historique.'),
        h('div.tool-grid',
          h('label.field', h('span', 'Début'), startIn),
          h('label.field', h('span', 'Fin'), h('div.tool-row', endIn, h('button.btn.small', { title: 'Fin = maintenant', onclick: () => (endIn.value = period.end = toLocalInput(Math.floor(Date.now() / 1000))) }, 'Maintenant'))),
          h('label.field', h('span', 'Répartition'), modeSel),
          h('label.field', h('span', 'Jours'), daysSel)
        ),
        h('div.tool-row', h('label.check', winChk, ' Seulement entre'), fromIn, h('span', 'et'), toIn),
        h('div.tool-row', h('button.btn.small.primary', { onclick: () => spread(startIn.value, endIn.value) }, 'Répartir la sélection'))
      ),
      h('section.sched-tool',
        h('h3', icon('history', 15), 'Raccourcis'),
        h('div.tool-row', h('span.small', 'Espacer de'), gapIn, h('span.small', 'min jusqu\'à maintenant')),
        h('div.tool-row', h('button.btn.small', { onclick: untilNow }, 'Appliquer à la sélection')),
        h('div.tool-row', h('button.btn.small', { onclick: () => resetRows(selected()) }, icon('undo', 13), 'Rétablir la sélection'))
      )
    );

    // tableau
    const allChk = h('input', { type: 'checkbox', checked: sel.length === rows.length, indeterminate: sel.length > 0 && sel.length < rows.length, onchange: (e) => { rows.forEach((r) => (r.sel = e.target.checked)); render(); } });
    const tbody = h('tbody');
    rows.forEach((r, i) => {
      const w = warnings[i];
      const delta = r.time - r.c.author.time;
      const input = h('input.input.small', {
        type: 'datetime-local',
        step: 1,
        value: toLocalInput(r.time),
        onchange: (e) => {
          const v = fromLocalInput(e.target.value);
          if (v) {
            setTime(r, v.time);
            render();
          }
        },
      });
      tbody.append(
        h(`tr${r.sel ? '.sel' : ''}${delta ? '.changed' : ''}`,
          h('td', h('input', { type: 'checkbox', checked: r.sel, onchange: (e) => { r.sel = e.target.checked; render(); } })),
          h('td.muted.small', String(i + 1)),
          h('td.msg',
            h('div.ellipsis', { title: r.c.subject }, r.c.subject || h('em.muted', '(sans message)')),
            h('div.small.muted', h('a.sha-link', { href: '#', onclick: (e) => { e.preventDefault(); select(r.c.sha); app.emit('tab', 'history'); } }, short(r.c.sha)),
              r.c.parents.length > 1 ? ' · fusion' : '', r.c.signed ? ' · signé (la signature sera retirée)' : '',
              r.c.committer.time !== r.c.author.time ? h('span', { title: `Date du committer : ${fmtDateLong(r.c.committer.time)}` }, ' · committer différent') : '')
          ),
          h('td.small', { title: fmtRelative(r.c.author.time) }, fmtDate(r.c.author.time), h('div.muted', r.c.author.tz)),
          h('td', input, delta ? h('div.muted.small', r.tz) : null),
          h(`td.small.delta${delta > 0 ? '.later' : delta < 0 ? '.earlier' : ''}`, formatDelta(delta)),
          h('td.small', w.length ? h('span.warn-text', { title: w.join('\n') }, icon('warn', 13), ' ', w[0]) : h('span.muted', '—'),
            delta ? h('button.icon-btn.small', { title: 'Rétablir cet horaire', onclick: () => resetRows([r]) }, icon('undo', 13)) : null)
        )
      );
    });
    const table = h('table.sched-table',
      h('thead', h('tr', h('th', allChk), h('th', '#'), h('th', 'Commit (du plus ancien au plus récent)'), h('th', 'Heure actuelle'), h('th', 'Nouvelle heure'), h('th', 'Écart'), h('th', 'Alertes'))),
      tbody
    );

    const committerChk = h('input', { type: 'checkbox', checked: opts.committer, onchange: (e) => { opts.committer = e.target.checked; saveOpts(); render(); } });
    const footer = h('div.sched-footer',
      h('label.check.small', committerChk, ' Mettre la même heure pour le committer (recommandé : c\'est la date que GitHub/GitLab affichent souvent)'),
      h('span.spacer'),
      h('span.small', changed.length ? h('strong', `${changed.length} commit${changed.length > 1 ? 's' : ''} modifié${changed.length > 1 ? 's' : ''}`) : h('span.muted', 'Aucun changement')),
      h('button.btn', { disabled: !changed.length, onclick: () => resetRows(rows) }, 'Tout rétablir'),
      h('button.btn.primary', { disabled: !changed.length || !!blocked, title: blocked || '', onclick: apply }, icon('check', 15), 'Appliquer les nouvelles heures')
    );

    clear(root).append(
      h('div.schedule',
        head,
        blocked ? h('div.hint-box', icon('warn', 14), blocked) : null,
        data.boundary ? h('p.small.muted', icon('cloud', 13), ` Dernier commit déjà poussé : « ${data.boundary.subject} » le ${fmtDateLong(data.boundary.time)}. Les nouveaux horaires devraient rester après.`) : null,
        tools,
        h('section.ov-section.sched-timeline', h('h3', 'Frise : avant / après'), timeline()),
        h('div.sched-table-wrap', table),
        footer
      )
    );
  }

  /** Frise SVG : position des commits avant (gris) et après (couleur). */
  function timeline() {
    const W = 1000;
    const H = 118;
    const L = 70;
    const R = 20;
    const times = rows.flatMap((r) => [r.c.author.time, r.time]);
    if (data.boundary) times.push(data.boundary.time);
    let min = Math.min(...times);
    let max = Math.max(...times);
    if (max - min < 3600) {
      min -= 1800;
      max += 1800;
    }
    const pad = (max - min) * 0.03;
    min -= pad;
    max += pad;
    const x = (t) => L + ((t - min) / (max - min)) * (W - L - R);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'timeline-svg');
    const el = (tag, attrs, text) => {
      const e = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      if (text != null) e.textContent = text;
      svg.append(e);
      return e;
    };
    const yBefore = 42;
    const yAfter = 88;
    // graduations par jour (ou par semaine si la période est longue)
    const spanDays = (max - min) / 86400;
    const stepDays = spanDays > 120 ? 30 : spanDays > 30 ? 7 : spanDays > 10 ? 2 : 1;
    const d0 = new Date(min * 1000);
    const cur = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 1);
    let n = 0;
    while (cur.getTime() / 1000 < max && n < 200) {
      const t = cur.getTime() / 1000;
      el('line', { x1: x(t), x2: x(t), y1: 18, y2: H - 8, class: 'tl-grid' });
      el('text', { x: x(t) + 3, y: 13, class: 'tl-label' }, cur.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }));
      cur.setDate(cur.getDate() + stepDays);
      n++;
    }
    if (spanDays < 1.5) {
      // période courte : graduations horaires
      const c = new Date(min * 1000);
      c.setMinutes(0, 0, 0);
      for (let k = 0; k < 48; k++) {
        c.setHours(c.getHours() + 1);
        const t = c.getTime() / 1000;
        if (t >= max) break;
        if (spanDays > 0.6 && c.getHours() % 3) continue;
        el('text', { x: x(t) + 2, y: H - 2, class: 'tl-label' }, `${c.getHours()}h`);
        el('line', { x1: x(t), x2: x(t), y1: 24, y2: H - 14, class: 'tl-grid light' });
      }
    }
    el('text', { x: 4, y: yBefore + 4, class: 'tl-row' }, 'Avant');
    el('text', { x: 4, y: yAfter + 4, class: 'tl-row' }, 'Après');
    el('line', { x1: L, x2: W - R, y1: yBefore, y2: yBefore, class: 'tl-axis' });
    el('line', { x1: L, x2: W - R, y1: yAfter, y2: yAfter, class: 'tl-axis' });
    if (data.boundary) {
      const bx = x(data.boundary.time);
      el('line', { x1: bx, x2: bx, y1: 22, y2: H - 10, class: 'tl-boundary' });
      el('text', { x: bx + 3, y: 30, class: 'tl-label boundary' }, 'dernier push');
    }
    for (const r of rows) {
      const changed = r.time !== r.c.author.time;
      if (changed) el('line', { x1: x(r.c.author.time), y1: yBefore, x2: x(r.time), y2: yAfter, class: 'tl-link' });
    }
    for (const r of rows) {
      const t1 = el('circle', { cx: x(r.c.author.time), cy: yBefore, r: 4.5, class: 'tl-before' });
      t1.append(Object.assign(document.createElementNS(NS, 'title'), { textContent: `${r.c.subject}\n${fmtDateLong(r.c.author.time)}` }));
      const t2 = el('circle', { cx: x(r.time), cy: yAfter, r: 5.5, class: `tl-after${r.sel ? '' : ' unsel'}` });
      t2.append(Object.assign(document.createElementNS(NS, 'title'), { textContent: `${r.c.subject}\n${fmtDateLong(r.time)}` }));
    }
    return svg;
  }

  app.on('repo', () => {
    dirtyRepo = true;
    data = null;
    rows = [];
    period.start = period.end = '';
  });
  app.on('log', () => {
    // l'historique a changé ailleurs : on recharge à la prochaine ouverture (ou tout de suite si l'onglet est affiché)
    dirtyRepo = true;
    if (app.state.tab === 'schedule' && !changedRows().length) load();
  });

  return {
    render: () => {
      if (dirtyRepo || !data) load();
      else render();
    },
  };
}

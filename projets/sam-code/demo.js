'use strict';
// Démo en ligne : remplace le serveur de Sam Code par le rejeu de sessions enregistrées sur mon PC
// (vrai serveur, vrai modèle local, projet d'exemple). L'interface, elle, est celle du projet, sans modification.
(() => {
  const VITESSE = 4;          // les réponses du modèle sont rejouées plus vite qu'en vrai
  const ATTENTE_MAX = 800;    // et les temps morts sont raccourcis (ms)
  const EN = new URLSearchParams(location.search).get('lang') === 'en';
  const DOSSIER = 'C:\\Projets\\carnet';
  const INSTANCE = 'demo';
  const vraiFetch = window.fetch.bind(window);
  const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const id = () => Math.random().toString(16).slice(2, 14).padEnd(12, '0');
  const donnees = vraiFetch('sessions.json').then((r) => {
    if (!r.ok) throw new Error('sessions.json');
    return r.json();
  });

  const conversations = new Map();
  const auto = { fichier: false, commande: false };
  let travail = null;   // demande en cours : { arret, reponse, glisses }

  const json = (corps, statut = 200) => new Response(JSON.stringify(corps),
    { status: statut, headers: { 'Content-Type': 'application/json' } });

  const simple = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  function trouver(scenarios, texte) {
    const t = simple(texte);
    return scenarios.find((s) => simple(s.demande) === t)
      || scenarios.find((s) => s.mots.some((m) => t.includes(m)));
  }

  async function etat() {
    const d = await donnees;
    return {
      lmstudio: { en_ligne: true, modeles: [{ id: 'demo', nom: `${d.modele} (enregistré)`, taille_go: d.taille_go, charge: true, outils: true, vision: false }] },
      modele_defaut: 'demo', contexte: d.contexte, dossier_defaut: DOSSIER, occupe: Boolean(travail), recherche_web: false,
      instance: INSTANCE, supervise: true, demarrage: {},
      fichiers_joints: { max: 5, caracteres: 48000, total: 64000 }, arret_pc: null,
    };
  }

  // Une demande : les événements enregistrés, dans l'ordre, jusqu'à la prochaine demande d'accord ; la suite dépend
  // de la réponse du visiteur (chaque branche a été enregistrée séparément).
  async function* derouler(corps, conv) {
    const { scenarios } = await donnees;
    const debut = performance.now();
    const prefixe = id().slice(0, 5);
    const messages = conv.messages;
    messages.push({ role: 'user', content: corps.texte });
    yield { conversation: { id: conv.id, titre: conv.titre } };
    const scenario = trouver(scenarios, corps.texte);
    let courant = null;
    const noter = (ev) => {
      if (ev.t) {
        if (!courant) { courant = { role: 'assistant', content: '' }; messages.push(courant); }
        courant.content += ev.t;
      } else if (ev.outil) {
        courant = null;
        messages.push({ role: 'assistant', content: '', tool_calls: [{ id: ev.outil.id, type: 'function',
          function: { name: ev.outil.nom, arguments: JSON.stringify(ev.outil.args) } }] });
      } else if (ev.resultat) {
        messages.push({ role: 'tool', tool_call_id: ev.resultat.id, content: ev.resultat.contenu, statut: ev.resultat.statut });
      } else if (ev.taches) conv.taches = ev.taches;
      else if (ev.contexte) conv.contexte_utilise = ev.contexte.utilise;
      return ev;
    };
    async function* ecrire(texte, duree) {
      const morceaux = texte.match(/\s*\S+/g) || [texte];
      const reste = texte.slice(morceaux.join('').length);
      const pas = Math.min(90, (duree * 1000) / VITESSE / morceaux.length);
      for (const m of morceaux) {
        if (travail.arret) return;
        await pause(pas);
        yield noter({ t: m });
      }
      if (reste) yield noter({ t: reste });
    }

    if (!scenario) {
      const liste = scenarios.map((s) => `- ${s.demande}`).join('\n');
      yield* ecrire(EN
        ? `This page replays recorded sessions, it is not connected to a model. Here are the requests it knows (in French, like the interface):\n\n${liste}`
        : `Cette page rejoue des sessions enregistrées, elle n'est pas reliée à un modèle. Voici les demandes qu'elle connaît :\n\n${liste}`, 3);
      yield { fin: true, etapes: 1 };
      return;
    }

    let chemin = '';
    let motif = '';
    let etapes = 0;
    for (;;) {
      const evenements = scenario.branches[chemin];
      let suivant = null;
      for (const [attente, brut] of evenements) {
        if (travail.arret) break;
        const ev = structuredClone(brut);
        for (const cle of ['outil', 'resultat']) if (ev[cle]) ev[cle].id = `${prefixe}-${ev[cle].id}`;
        if (ev.demande) {
          const dm = ev.demande;
          const risque = dm.titre.startsWith('Commande à risque');
          if (auto[dm.type] && !risque) { suivant = 'o'; motif = ''; break; }
          dm.id = id();
          dm.appel = `${prefixe}-${dm.appel}`;
          await pause(300);
          const reponse = new Promise((r) => { travail.reponse = { id: dm.id, type: dm.type, donner: r }; });
          yield ev;
          const r = await reponse;
          travail.reponse = null;
          if (travail.arret) break;
          suivant = r.accepte ? 'o' : 'n';
          motif = r.accepte ? '' : r.motif;
          break;
        }
        await pause(Math.min(ATTENTE_MAX, (attente * 1000) / VITESSE));
        if (travail.arret) break;
        if (ev.t) { yield* ecrire(ev.t, ev.d || 1); continue; }
        if (ev.outil) etapes += 1;
        if (ev.resultat && ev.resultat.statut === 'refuse' && motif) {
          ev.resultat.contenu = `L'utilisateur a refusé cette action, et il explique pourquoi : « ${motif} ». `
            + 'Tiens-en compte : adapte ce que tu fais au lieu de relancer la même action.';
        }
        if (ev.fin) {
          if (travail.glisses.length) {
            yield { glisse_lu: travail.glisses.splice(0) };
            yield* ecrire(EN
              ? 'Your message did reach me while I was working. In this demo the answers are recorded, so I cannot take it into account.'
              : 'Ton message m’est bien parvenu pendant mon travail. Dans cette démo, les réponses sont enregistrées : je ne peux pas en tenir compte.', 2);
          }
          yield ev;
          return;
        }
        yield noter(ev);
      }
      if (travail.arret) {
        yield { fin: true, arrete: true, etapes, duree_s: Math.round((performance.now() - debut) / 100) / 10 };
        return;
      }
      chemin += suivant;
    }
  }

  function envoyer(corps) {
    if (travail) return json({ erreur: 'Sam travaille déjà sur une demande : attends la fin ou clique sur Arrêter.' }, 409);
    if (!(corps.texte || '').trim()) return json({ erreur: 'Message vide' }, 400);
    auto.fichier = Boolean(corps.auto_fichiers);
    auto.commande = Boolean(corps.auto_commandes);
    let conv = conversations.get(corps.conversation);
    if (!conv) {
      conv = { id: id(), titre: corps.texte.split(/\s+/).join(' ').slice(0, 70), messages: [], taches: [] };
      conversations.set(conv.id, conv);
    }
    conv.dossier = DOSSIER;
    conv.modele = 'demo';
    conv.modifie = new Date().toISOString();
    travail = { arret: false, reponse: null, glisses: [] };
    const encodeur = new TextEncoder();
    const source = derouler(corps, conv);
    return new Response(new ReadableStream({
      async start(sortie) {
        try {
          for await (const ev of source) sortie.enqueue(encodeur.encode(`data: ${JSON.stringify(ev)}\n\n`));
        } catch (e) {
          console.error(e);
          sortie.enqueue(encodeur.encode(`data: ${JSON.stringify({ erreur: 'La démo n’a pas pu charger ses sessions enregistrées.', fin: true })}\n\n`));
        } finally {
          travail = null;
          sortie.close();
        }
      },
    }), { headers: { 'Content-Type': 'text/event-stream' } });
  }

  async function repondre(chemin, methode, corps) {
    if (methode === 'GET') {
      if (chemin === '/api/etat') return json(await etat());
      if (chemin === '/api/sante') return json({ ok: true, instance: INSTANCE });
      if (chemin === '/api/conversations') {
        return json([...conversations.values()].map(({ id: i, titre, dossier, modifie }) => ({ id: i, titre, dossier, modifie })).reverse());
      }
      const conv = conversations.get(chemin.split('/')[3]);
      return conv ? json(conv) : json({ erreur: 'Conversation introuvable' }, 404);
    }
    if (methode === 'DELETE') { conversations.delete(chemin.split('/')[3]); return json({ ok: true }); }
    if (chemin === '/api/envoyer') return envoyer(corps);
    if (chemin === '/api/accord') {
      const r = travail && travail.reponse;
      if (!r || r.id !== corps.id) return json({ erreur: "Cette demande n'est plus en attente." }, 404);
      if (corps.accepte && corps.toujours) auto[r.type] = true;
      r.donner({ accepte: Boolean(corps.accepte), motif: (corps.motif || '').trim() });
      return json({ ok: true });
    }
    if (chemin === '/api/arreter') {
      if (travail) { travail.arret = true; if (travail.reponse) travail.reponse.donner({ accepte: false, motif: '' }); }
      return json({ ok: true });
    }
    if (chemin === '/api/glisser') {
      if (!travail) return json({ erreur: 'Sam vient de terminer : envoie ton message normalement.' }, 409);
      const g = id();
      travail.glisses.push(g);
      return json({ ok: true, id: g });
    }
    if (chemin === '/api/dossier') {
      const ok = corps.chemin === DOSSIER;
      return json(ok ? { ok, chemin: DOSSIER } : { ok, message: `La démo ne connaît que le dossier d'exemple ${DOSSIER}` });
    }
    if (chemin === '/api/parcourir') return json({ chemin: DOSSIER });
    return json({ erreur: 'Introuvable' }, 404);
  }

  window.fetch = (url, options = {}) => {
    const chemin = String(url && url.url ? url.url : url);
    if (!chemin.startsWith('/api/')) return vraiFetch(url, options);
    return repondre(chemin, options.method || 'GET', options.body ? JSON.parse(options.body) : {});
  };

  // Rien ne doit rester d'une visite à l'autre : les conversations de la démo ne vivent que dans cette page.
  try { ['conversation', 'dossier', 'modele'].forEach((c) => localStorage.removeItem('sam.' + c)); } catch (e) { /* tant pis */ }

  if (EN) {
    document.documentElement.dataset.demo = 'en';
    document.querySelectorAll('[data-en]').forEach((e) => { e.textContent = e.dataset.en; });
    document.querySelectorAll('[data-en-href]').forEach((e) => { e.href = e.dataset.enHref; });
  }
})();

'use strict';
// Sam Code : interface. Aucune bibliothèque externe, pour fonctionner sans connexion.

const $ = (s) => document.querySelector(s);
const ENTETES = { 'Content-Type': 'application/json', 'X-Sam-Code': '1' };
const LIBELLES = {
  list_dir: 'Liste', find_files: 'Trouve', search: 'Cherche', read_file: 'Lit', outline: 'Plan',
  edit_file: 'Modifie', write_file: 'Écrit', run_command: 'Commande',
  web_search: 'Recherche web', web_fetch: 'Page web',
  todo: 'Tâches', undo_edit: 'Annule', error_log: 'Journal', restart_server: 'Redémarre',
};
const SUITES_AUTO_MAX = 3; // reprises automatiques d'affilée après un redémarrage, sans message de l'utilisateur
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const IMAGES_MAX = 4;
const COTE_IMAGE_MAX = 1600; // les captures plus grandes sont réduites avant l'envoi
const TITRE = document.title;

const etat = {
  conversation: null,
  occupe: false,
  contexte: 32768,
  texteCourant: null,      // bloc de texte de Sam en cours d'écriture
  reflexionCourante: null, // bloc « Réflexion » en cours
  outils: new Map(),       // identifiant d'appel -> ligne d'outil
  aRendre: new Set(),
  images: [],              // images jointes au prochain message : { data (data URL), vignette (blob URL) }
  fichiers: [],            // fichiers texte joints au prochain message : { nom, contenu }
  limitesFichiers: null,   // limites données par le serveur (null : serveur trop ancien pour les fichiers texte)
  modeles: [],
  autoWeb: false,          // « Toujours autoriser internet », pour cette page seulement
  glisses: new Map(),      // messages envoyés pendant que Sam travaille : identifiant -> bulle
  glissesVus: new Map(),   // états reçus avant que la bulle soit connue (identifiant -> lu ?)
  instance: null,          // identifiant du serveur en cours : il change quand Sam Code redémarre
  demarrage: {},           // ce que le superviseur dit du dernier démarrage
  redemarrage: null,       // redémarrage demandé par Sam pendant la demande en cours : { conversation }
  attenteRedemarrage: false,
  suitesAuto: 0,
  erreurTour: '',          // dernière erreur de la demande en cours (pour la notification de fin)
  arretPc: null,           // heure prévue de l'arrêt du PC (« Éteindre le PC à la fin »), ou null
  delaiArretPc: 120,
};

const fil = $('#fil');
const accueil = $('#accueil');

// ---------------------------------------------------------------- utilitaires

function stocker(cle, valeur) {
  try { localStorage.setItem('sam.' + cle, JSON.stringify(valeur)); } catch (e) { /* stockage indisponible */ }
}

function relire(cle, defaut) {
  try {
    const v = localStorage.getItem('sam.' + cle);
    return v === null ? defaut : JSON.parse(v);
  } catch (e) { return defaut; }
}

async function api(chemin, corps, methode) {
  const options = methode || corps !== undefined
    ? { method: methode || 'POST', headers: ENTETES, body: corps === undefined ? undefined : JSON.stringify(corps) }
    : {};
  const rep = await fetch(chemin, options);
  const donnees = await rep.json().catch(() => ({}));
  if (!rep.ok) throw new Error(donnees.erreur || `Erreur ${rep.status}`);
  return donnees;
}

function echapper(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function elt(tag, classe, texte) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

function nomDossier(chemin) {
  const morceaux = String(chemin || '').split(/[\\/]/).filter(Boolean);
  return morceaux[morceaux.length - 1] || chemin || '';
}

function dateCourte(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const auj = new Date();
  if (d.toDateString() === auj.toDateString()) return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const hier = new Date(auj); hier.setDate(auj.getDate() - 1);
  if (d.toDateString() === hier.toDateString()) return 'hier';
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

const nombre = (n) => Number(n).toLocaleString('fr-FR');

// ---------------------------------------------------------------- Markdown minimal
// Le texte est échappé avant toute mise en forme : le modèle ne peut pas injecter de HTML.

function enLigne(s) {
  const codes = [];
  s = s.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0001${codes.length - 1}\u0001`; });
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*\n]*)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => `<code>${codes[i]}</code>`);
}

function markdown(source) {
  const blocs = [];
  const src = String(source).replace(/```[^\n`]*\n?([\s\S]*?)(?:```|$)/g, (_, code) => {
    blocs.push(`<pre><code>${echapper(code.replace(/\n$/, ''))}</code></pre>`);
    return `\n\u0000${blocs.length - 1}\u0000\n`;
  });
  let html = '';
  let para = [];
  let liste = null;
  const fermerPara = () => { if (para.length) { html += `<p>${enLigne(para.join('<br>'))}</p>`; para = []; } };
  const fermerListe = () => { if (liste) { html += `</${liste}>`; liste = null; } };
  for (const ligne of echapper(src).split('\n')) {
    const bloc = ligne.match(/^\u0000(\d+)\u0000$/);
    const titre = ligne.match(/^(#{1,4})\s+(.*)$/);
    const puce = ligne.match(/^\s*[-*•]\s+(.*)$/);
    const num = ligne.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bloc) {
      fermerPara(); fermerListe(); html += blocs[Number(bloc[1])];
    } else if (titre) {
      fermerPara(); fermerListe();
      const n = Math.min(titre[1].length + 1, 4);
      html += `<h${n}>${enLigne(titre[2])}</h${n}>`;
    } else if (puce || num) {
      fermerPara();
      const type = puce ? 'ul' : 'ol';
      if (liste !== type) { fermerListe(); html += `<${type}>`; liste = type; }
      html += `<li>${enLigne((puce || num)[1])}</li>`;
    } else if (!ligne.trim()) {
      fermerPara(); fermerListe();
    } else {
      fermerListe(); para.push(ligne);
    }
  }
  fermerPara(); fermerListe();
  return html;
}

// ---------------------------------------------------------------- fil de la conversation

let collerEnBas = true;
fil.addEventListener('scroll', () => { collerEnBas = fil.scrollHeight - fil.scrollTop - fil.clientHeight < 80; });
function defiler(force) { if (force || collerEnBas) fil.scrollTop = fil.scrollHeight; }

function viderFil(avecAccueil) {
  fil.replaceChildren();
  if (avecAccueil) fil.append(accueil);
  etat.outils.clear();
  etat.texteCourant = null;
  etat.reflexionCourante = null;
}

function ajouter(el) {
  if (accueil.isConnected) accueil.remove();
  fil.append(el);
  defiler();
  return el;
}

function ajouterMoi(texte, oublie, images, auto, fichiers) {
  const bulle = elt('div', 'msg-moi' + (oublie ? ' oublie' : '') + (auto ? ' auto' : ''), texte);
  if (fichiers && fichiers.length) {
    // Chaque fichier joint s'ouvre d'un clic : on voit exactement ce que Sam a reçu.
    const rangee = elt('div', 'fichiers-msg');
    for (const f of fichiers) {
      const d = elt('details', 'fichier-joint');
      const resume = elt('summary');
      resume.append(elt('span', 'piece-nom', f.nom), elt('span', 'piece-taille', tailleCaracteres((f.contenu || '').length)));
      d.append(resume, elt('pre', '', f.contenu || ''));
      rangee.append(d);
    }
    bulle.append(rangee);
  }
  if (images && images.length) {
    const rangee = elt('div', 'images-msg');
    for (const url of images) {
      const lien = elt('a');
      lien.href = url;
      lien.target = '_blank';
      lien.rel = 'noopener';
      const img = elt('img');
      img.src = url;
      img.alt = 'Image jointe';
      lien.append(img);
      rangee.append(lien);
    }
    bulle.append(rangee);
  }
  return ajouter(bulle);
}

function nouveauTexteSam(oublie) {
  const e = ajouter(elt('div', 'msg-sam' + (oublie ? ' oublie' : '')));
  e._src = '';
  return e;
}

// Un minuteur plutôt que requestAnimationFrame : ce dernier est suspendu quand l'onglet est en arrière-plan,
// et le texte n'apparaissait alors qu'au retour sur l'onglet.
let minuterieRendu = null;
function rendreMaintenant() {
  clearTimeout(minuterieRendu);
  minuterieRendu = null;
  for (const e of etat.aRendre) e.innerHTML = markdown(e._src);
  etat.aRendre.clear();
  defiler();
}

function rendrePlusTard(el) {
  etat.aRendre.add(el);
  if (!minuterieRendu) minuterieRendu = setTimeout(rendreMaintenant, 40);
}

function nouvelleReflexion() {
  const d = elt('details', 'reflexion');
  const corps = elt('div');
  d.append(elt('summary', '', 'Réflexion'), corps);
  d._corps = corps;
  d._src = '';
  return ajouter(d);
}

function ajouterErreur(message) {
  ajouter(elt('div', 'erreur-bloc', message));
}

function ajouterInfo(message, alerte) {
  ajouter(elt('div', 'info-bloc' + (alerte ? ' alerte' : ''), message));
}

// ---------------------------------------------------------------- notifications Windows (case « Me prévenir »)
// Seulement quand tu n'as pas les yeux sur l'onglet : Sam attend ton accord, a fini, s'est arrêté, a redémarré.
// C'est le navigateur qui les affiche (autorisé pour 127.0.0.1) : rien ne sort de ce PC.

function notificationsPossibles() { return 'Notification' in window; }

function notificationsActives() {
  return notificationsPossibles() && $('#notifications').checked && Notification.permission === 'granted';
}

function surLaPage() { return !document.hidden && document.hasFocus(); }

function notifier(titre, texte, options = {}) {
  if (!notificationsActives() || surLaPage()) return;
  if (options.titreOnglet) document.title = options.titreOnglet + ' · ' + TITRE;
  try {
    const n = new Notification(titre, {
      body: String(texte || '').replace(/\s+/g, ' ').trim().slice(0, 180),
      icon: '/icone.svg',
      tag: options.tag || 'sam',          // une nouvelle notification du même genre remplace l'ancienne
      requireInteraction: Boolean(options.insistante), // reste affichée jusqu'au clic (accord, blocage)
    });
    n.onclick = () => {
      window.focus();
      n.close();
      if (options.auClic) options.auClic();
    };
  } catch (e) { /* notifications indisponibles dans ce navigateur */ }
}

// Le titre « ✓ Sam a fini » de l'onglet disparaît quand on revient sur la page.
window.addEventListener('focus', () => {
  if (!etat.occupe && !document.querySelector('.demande')) document.title = TITRE;
});

async function basculerNotifications() {
  const caseN = $('#notifications');
  if (caseN.checked && Notification.permission !== 'granted') {
    const reponse = await Notification.requestPermission();
    if (reponse !== 'granted') {
      caseN.checked = false;
      statut(reponse === 'denied'
        ? 'Le navigateur bloque les notifications de Sam Code : autorise-les dans les réglages du site '
          + '(cadenas ou icône à gauche de l’adresse), puis recoche « Me prévenir ».'
        : 'Notifications non autorisées : recoche « Me prévenir » pour réessayer.');
    }
  }
  stocker('notifications', caseN.checked);
  if (!caseN.checked) return;
  statut('Sam te préviendra quand tu n’es pas sur cet onglet.');
  try {
    new Notification('Sam Code', { body: 'Notifications activées : tu seras prévenu quand Sam attend ton accord ou a fini.',
      icon: '/icone.svg', tag: 'sam-test' });
  } catch (e) { /* rien */ }
}

function dureeLisible(s) {
  const t = Math.round(s);
  return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min${t % 60 ? ` ${t % 60} s` : ''}`;
}

function derniereReponseSam() {
  const blocs = fil.querySelectorAll('.msg-sam');
  const src = blocs.length ? blocs[blocs.length - 1]._src || '' : '';
  return src.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/[`*#>_]/g, '');
}

// ---------------------------------------------------------------- éteindre le PC quand Sam a fini
// La case ne se garde jamais d'une visite à l'autre : un arrêt du PC se décide à chaque fois.

let minuterieArretPc = null;

function afficherArretPc(heure) {
  if (heure === etat.arretPc) return;
  etat.arretPc = heure || null;
  clearInterval(minuterieArretPc);
  $('#arret-pc').hidden = !heure;
  if (!heure) return;
  const fin = new Date(heure).getTime();
  const maj = () => {
    const reste = Math.max(0, Math.round((fin - Date.now()) / 1000));
    $('#arret-pc-texte').textContent = reste
      ? `Sam a fini : le PC s’éteint dans ${Math.floor(reste / 60)}:${String(reste % 60).padStart(2, '0')}.`
      : 'Le PC s’éteint…';
    if (!reste) clearInterval(minuterieArretPc);
  };
  maj();
  minuterieArretPc = setInterval(maj, 1000);
}

async function annulerArretPc() {
  try {
    await api('/api/arret-pc/annuler', {});
    afficherArretPc(null);
    $('#eteindre-pc').checked = false; // sinon la prochaine demande reprogrammerait l'arrêt
    statut('Arrêt du PC annulé.');
  } catch (e) {
    statut(`Impossible d’annuler l’arrêt : ${e.message}. Tape « shutdown /a » dans un terminal si le PC s’éteint quand même.`);
  }
}

// ---------------------------------------------------------------- liste de tâches de Sam (outil todo)

const SIGNES_TACHES = { fait: 'faite', en_cours: 'en cours', a_faire: 'à faire' };

function afficherTaches(taches) {
  const panneau = $('#taches');
  const liste = taches || [];
  panneau.hidden = !liste.length;
  if (!liste.length) return;
  const faites = liste.filter((t) => t.etat === 'fait').length;
  $('#taches-titre').textContent = `Tâches de Sam · ${faites}/${liste.length}`;
  $('#taches-liste').replaceChildren(...liste.map((t) => {
    const li = elt('li', t.etat, t.texte);
    li.title = SIGNES_TACHES[t.etat] || '';
    return li;
  }));
}

function resumeOutil(nom, args) {
  if (!args || typeof args !== 'object') return String(args || '');
  switch (nom) {
    case 'list_dir':
    case 'outline': return args.path || '.';
    case 'find_files': return args.pattern || '';
    case 'search':
      return `« ${args.pattern || ''} »` + (args.path && args.path !== '.' ? ` dans ${args.path}` : '')
        + (args.glob ? ` (${args.glob})` : '');
    case 'read_file':
      return (args.path || '') + (args.start_line || args.end_line
        ? `  (lignes ${args.start_line || 1} à ${args.end_line || '…'})` : '');
    case 'edit_file':
    case 'write_file': return (args.path || '') + (args.append ? '  (ajout à la fin)' : '');
    case 'run_command': return args.command || '';
    case 'web_search': return `« ${args.query || ''} »`;
    case 'web_fetch': return (args.url || '') + (args.start ? `  (à partir du caractère ${args.start})` : '');
    case 'todo': {
      const lignes = String(args.tasks || '').split('\n').filter((l) => l.trim());
      const faites = lignes.filter((l) => /^\s*(?:[-*•]\s*)?\[\s*[xX✓✔]\s*\]/.test(l)).length;
      return lignes.length ? `${faites}/${lignes.length} faites` : 'liste vidée';
    }
    case 'undo_edit': return args.path || '(liste des dernières modifications)';
    case 'error_log': return args.contains ? `« ${args.contains} »` : `${args.lines || 60} dernières lignes`;
    case 'restart_server': return 'serveur de Sam Code';
    default: return JSON.stringify(args);
  }
}

function ajouterOutil(id, nom, args, oublie) {
  const d = elt('details', 'outil en-cours' + (oublie ? ' oublie' : ''));
  const s = elt('summary');
  const cible = elt('code', 'cible', resumeOutil(nom, args));
  cible.title = cible.textContent;
  s.append(elt('span', 'pastille'), elt('span', 'verbe', LIBELLES[nom] || nom || 'Outil'), cible);
  const sortie = elt('pre', 'sortie', '…');
  d.append(s, sortie);
  d._sortie = sortie;
  etat.outils.set(id, d);
  etat.texteCourant = null;
  etat.reflexionCourante = null;
  return ajouter(d);
}

function remplirSortie(pre, texte) {
  // Colore les lignes d'un diff unifié quand il y en a un.
  const lignes = String(texte).split('\n');
  const debut = lignes.findIndex((l) => l.startsWith('--- a/'));
  if (debut < 0) { pre.classList.remove('diff'); pre.textContent = texte; return; }
  pre.classList.add('diff');
  pre.innerHTML = lignes.map((l, i) => {
    if (i < debut) return echapper(l);
    const c = l.startsWith('+++') || l.startsWith('---') ? 'meta' : l.startsWith('@@') ? 'hunk'
      : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : '';
    return c ? `<span class="${c}">${echapper(l)}</span>` : echapper(l);
  }).join('\n');
}

function definirResultat(id, contenu, statutOutil) {
  const d = etat.outils.get(id);
  if (!d) return;
  d.classList.remove('en-cours', 'attente');
  d.classList.add(statutOutil || 'ok');
  remplirSortie(d._sortie, contenu);
}

function afficherDemande(dm) {
  const ligne = etat.outils.get(dm.appel);
  if (ligne) { ligne.classList.remove('en-cours'); ligne.classList.add('attente'); }
  const carte = elt('div', 'demande');
  carte.dataset.id = dm.id;
  const pre = elt('pre', dm.format === 'commande' ? 'commande' : '');
  if (dm.format === 'diff') remplirSortie(pre, dm.apercu || '(aucun changement)');
  else pre.textContent = dm.apercu;
  const commande = dm.type === 'commande';
  const web = dm.type === 'web';
  const oui = elt('button', 'bouton principal-btn', commande ? 'Lancer' : web ? 'Autoriser' : 'Appliquer');
  const non = elt('button', 'bouton', 'Refuser');
  const toujours = elt('button', 'lien', commande ? 'Toujours autoriser les commandes'
    : web ? 'Toujours autoriser internet (jusqu’à la fermeture de la page)' : 'Toujours autoriser les modifications');
  // Un refus peut s'expliquer : Sam lit le motif au lieu de deviner ce qui n'allait pas.
  const motif = elt('input', 'motif');
  motif.type = 'text';
  motif.maxLength = 1000;
  motif.placeholder = 'Si tu refuses : pourquoi ? (facultatif, Sam le lira)';
  motif.setAttribute('aria-label', 'Motif du refus');
  const boutons = [oui, non, toujours, motif];
  boutons.forEach((b) => { if (b.tagName === 'BUTTON') b.type = 'button'; });
  const repondre = async (accepte, tout) => {
    boutons.forEach((b) => { b.disabled = true; });
    try {
      await api('/api/accord', { id: dm.id, accepte, toujours: tout, motif: accepte ? '' : motif.value.trim() });
      if (tout && web) etat.autoWeb = true;
      else if (tout) $(commande ? '#auto-commandes' : '#auto-fichiers').checked = true;
      carte.remove();
      // Une action rapide peut avoir déjà renvoyé son résultat (la ligne n'est plus « en attente ») : on n'y touche pas.
      if (ligne && ligne.classList.contains('attente')) {
        ligne.classList.remove('attente');
        ligne.classList.add(accepte ? 'en-cours' : 'refuse');
      }
      document.title = TITRE;
      statut(accepte ? 'Sam continue…' : 'Refusé', accepte);
    } catch (e) {
      boutons.forEach((b) => { b.disabled = false; });
      carte.append(elt('div', 'erreur-bloc', e.message));
    }
  };
  oui.onclick = () => repondre(true, false);
  non.onclick = () => repondre(false, false);
  toujours.onclick = () => repondre(true, true);
  motif.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); repondre(false, false); }
  });
  motif.addEventListener('input', () => { non.textContent = motif.value.trim() ? 'Refuser avec ce motif' : 'Refuser'; });
  const actions = elt('div', 'demande-actions');
  actions.append(oui, non, toujours);
  carte.append(elt('div', 'demande-titre', dm.titre), pre, motif, actions);
  if (dm.expire_s) {
    // Mode absent (« Éteindre le PC à la fin ») : sans réponse, la demande sera refusée toute seule.
    const expire = elt('div', 'demande-expire');
    const fin = Date.now() + dm.expire_s * 1000;
    const maj = () => {
      const reste = Math.max(0, Math.round((fin - Date.now()) / 1000));
      expire.textContent = `Tu es noté absent : sans réponse, refus automatique dans ${Math.floor(reste / 60)}:`
        + `${String(reste % 60).padStart(2, '0')}. Sam fera sans, et l’action sera listée pour ton retour.`;
      if (!reste || !carte.isConnected) clearInterval(minuterie);
    };
    const minuterie = setInterval(maj, 1000);
    maj();
    carte.append(expire);
  }
  if (ligne) ligne.after(carte); else ajouter(carte);
  defiler(true);
  oui.focus({ preventScroll: true });
  document.title = '● Accord demandé · ' + TITRE;
  statut('Sam attend ton accord.');
  notifier('Sam attend ton accord', dm.format === 'diff' ? dm.titre : `${dm.titre} : ${dm.apercu}`, {
    tag: 'sam-accord',
    insistante: true,
    auClic: () => { defiler(true); oui.focus({ preventScroll: true }); },
  });
}

// Mode absent : la demande est restée sans réponse, le serveur l'a refusée à ta place.
function expirerDemande(d) {
  const carte = document.querySelector(`.demande[data-id="${CSS.escape(d.id)}"]`);
  if (carte) carte.remove();
  const ligne = etat.outils.get(d.appel);
  if (ligne) { ligne.classList.remove('attente', 'en-cours'); ligne.classList.add('refuse'); }
  if (document.title.startsWith('●')) document.title = TITRE;
  statut('Pas de réponse : action refusée automatiquement, Sam continue sans.', true);
}

// Ce qui a été refusé pendant ton absence, à valider toi-même : gardé dans la conversation jusqu'à ton prochain message.
function afficherAValider(liste) {
  document.querySelectorAll('.a-valider').forEach((b) => b.remove());
  const bloc = elt('div', 'info-bloc alerte a-valider');
  bloc.append(elt('div', 'a-valider-titre', `Pendant ton absence, ${liste.length} action${liste.length > 1 ? 's ont' : ' a'} `
    + 'été refusée' + (liste.length > 1 ? 's' : '') + ' automatiquement. À toi de voir s’il faut les faire :'));
  const ul = elt('ul');
  for (const a of liste) {
    const li = elt('li');
    li.append(elt('strong', '', a.titre));
    if (a.apercu) li.append(elt('pre', '', a.apercu));
    ul.append(li);
  }
  bloc.append(ul);
  ajouter(bloc);
}

function afficherConversation(conv) {
  viderFil(false);
  let avaitOubli = false;
  let separateurMis = false;
  for (const m of conv.messages) {
    if (m.oublie) avaitOubli = true;
    else if (avaitOubli && !separateurMis) {
      separateurMis = true;
      ajouter(elt('div', 'separateur', 'Sam a oublié ce qui précède pour garder de la place'));
    }
    if (m.role === 'user') {
      ajouterMoi(m.content, m.oublie, (m.images || []).map((nom) => `/api/images/${conv.id}/${nom}`), m.auto, m.fichiers);
    } else if (m.role === 'assistant') {
      if ((m.content || '').trim()) {
        const e = nouveauTexteSam(m.oublie);
        e._src = m.content;
        e.innerHTML = markdown(m.content);
      }
      for (const a of m.tool_calls || []) {
        let args;
        try { args = JSON.parse(a.function.arguments); } catch (e) { args = a.function.arguments; }
        ajouterOutil(a.id, a.function.name, args, m.oublie);
      }
    } else if (m.role === 'tool') {
      definirResultat(m.tool_call_id, m.complet || m.content, m.statut);
    }
  }
  if (!conv.messages.length) fil.append(accueil);
  afficherTaches(conv.taches);
  if (conv.a_valider && conv.a_valider.length) afficherAValider(conv.a_valider);
  jauge(conv.contexte_utilise || 0, etat.contexte);
  etat.texteCourant = null;
  etat.reflexionCourante = null;
  defiler(true);
}

// ---------------------------------------------------------------- barre d'état et jauge

function statut(texte, actif) {
  const s = $('#statut');
  s.textContent = texte || '';
  s.classList.toggle('actif', Boolean(actif && texte));
}

function jauge(utilise, max) {
  const p = max ? Math.min(100, Math.round((utilise / max) * 100)) : 0;
  $('#jauge-plein').style.width = p + '%';
  $('#jauge-texte').textContent = `Mémoire ${p} %`;
  $('#jauge').title = `${nombre(utilise)} tokens sur ${nombre(max)} : au-delà, Sam oublie le plus ancien`;
  $('#jauge').classList.toggle('pleine', p >= 75);
}

function majEtatLm(enLigne, texte) {
  const e = $('#etat-lm');
  e.classList.toggle('en-ligne', enLigne);
  e.classList.toggle('hors-ligne', !enLigne);
  $('#etat-lm-texte').textContent = texte;
}

// ---------------------------------------------------------------- envoi et réception

function traiter(ev) {
  if (ev.conversation) {
    etat.conversation = ev.conversation.id;
    stocker('conversation', etat.conversation);
    chargerListe();
  }
  if (ev.info) statut(ev.info, true);
  if (ev.r) {
    if (!etat.reflexionCourante) etat.reflexionCourante = nouvelleReflexion();
    const r = etat.reflexionCourante;
    r._src += ev.r;
    r._corps.textContent = r._src;
    r._corps.scrollTop = r._corps.scrollHeight;
    statut('Sam réfléchit…', true);
    defiler();
  }
  if (ev.t) {
    etat.reflexionCourante = null;
    if (!etat.texteCourant) etat.texteCourant = nouveauTexteSam();
    etat.texteCourant._src += ev.t;
    rendrePlusTard(etat.texteCourant);
    statut('Sam écrit…', true);
  }
  if (ev.prepare) {
    const quoi = LIBELLES[ev.prepare.nom] || ev.prepare.nom || 'un outil';
    statut(`Sam prépare : ${quoi}… (${nombre(ev.prepare.taille)} caractères)`, true);
  }
  if (ev.outil) {
    ajouterOutil(ev.outil.id, ev.outil.nom, ev.outil.args);
    statut(`${LIBELLES[ev.outil.nom] || ev.outil.nom}…`, true);
  }
  if (ev.demande) afficherDemande(ev.demande);
  if (ev.demande_expiree) expirerDemande(ev.demande_expiree);
  if (ev.a_valider) afficherAValider(ev.a_valider);
  if (ev.resultat) {
    definirResultat(ev.resultat.id, ev.resultat.contenu, ev.resultat.statut);
    statut('Sam lit le résultat…', true);
  }
  if (ev.taches) afficherTaches(ev.taches);
  if (ev.arret_pc_annule) afficherArretPc(null);
  if (ev.arret_pc) {
    afficherArretPc(ev.arret_pc.heure);
    notifier(`Le PC s’éteint dans ${dureeLisible(ev.arret_pc.dans_s)}`, 'Sam a fini. Ouvre Sam Code pour annuler l’arrêt.',
      { tag: 'sam-arret', insistante: true });
  }
  if (ev.glisse_lu) ev.glisse_lu.forEach((id) => marquerGlisse(id, true));
  if (ev.glisse_non_lu) ev.glisse_non_lu.forEach((id) => marquerGlisse(id, false));
  if (ev.contexte) jauge(ev.contexte.utilise, ev.contexte.max);
  if (ev.erreur) { ajouterErreur(ev.erreur); etat.erreurTour = ev.erreur; }
  if (ev.fin) terminer(ev);
}

function terminer(ev) {
  rendreMaintenant();
  const morceaux = [];
  if (ev.arrete) morceaux.push('Arrêté');
  if (ev.duree_s) morceaux.push(`${nombre(ev.duree_s)} s`);
  if (ev.etapes > 1) morceaux.push(`${ev.etapes} étapes`);
  if (ev.stats && ev.stats.tokens_par_s) morceaux.push(`${nombre(ev.stats.tokens_par_s)} tokens/s`);
  if (morceaux.length) ajouter(elt('div', 'bilan', morceaux.join(' · ')));
  for (const d of etat.outils.values()) {
    if (d.classList.contains('en-cours') || d.classList.contains('attente')) {
      d.classList.remove('en-cours', 'attente');
      d.classList.add('refuse');
      d._sortie.textContent = 'Interrompu.';
    }
  }
  document.querySelectorAll('.demande').forEach((c) => c.remove());
  document.title = TITRE;
  statut('');
  if (ev.redemarrage) {
    etat.redemarrage = { conversation: etat.conversation };
  } else if (etat.erreurTour) {
    notifier('Sam s’est arrêté', etat.erreurTour, { tag: 'sam-fin', titreOnglet: '! Sam s’est arrêté' });
  } else if (!ev.arrete) {
    notifier(`Sam a fini${ev.duree_s ? ` (${dureeLisible(ev.duree_s)})` : ''}`, derniereReponseSam() || 'Travail terminé.',
      { tag: 'sam-fin', titreOnglet: '✓ Sam a fini' });
  }
}

// ---------------------------------------------------------------- redémarrage de Sam Code
// Prévu (outil restart_server) ou non (Sam Code arrêté en plein travail, relancé par le superviseur) : la page
// attend le nouveau serveur, affiche le résultat, puis le renvoie à Sam pour qu'il continue seul
// (3 fois d'affilée au plus, pour ne pas tourner en rond si chaque reprise le fait retomber).

const MESSAGE_RELANCE = 'Sam Code a été relancé pendant ton travail, qui a été interrompu. Reprends-le là où il '
  + "s'est arrêté. Pour te redémarrer, utilise restart_server : tu reprends ensuite automatiquement.";

async function attendreRedemarrage() {
  const { conversation, imprevu } = etat.redemarrage;
  const ancienne = etat.instance;
  etat.redemarrage = null;
  etat.attenteRedemarrage = true;
  statut(imprevu ? 'Connexion coupée : j’attends que Sam Code revienne…' : 'Sam Code redémarre…', true);
  let revenu = false;
  let toujoursLa = false;
  for (const limite = Date.now() + 120000; Date.now() < limite;) {
    await pause(1000);
    try {
      const s = await api('/api/sante');
      if (s.instance && s.instance !== ancienne) { revenu = true; break; }
      if (imprevu && s.instance === ancienne) { toujoursLa = true; break; } // le serveur n'a pas redémarré
    } catch (e) { /* serveur encore arrêté */ }
  }
  if (revenu) await rafraichirEtat(false);
  etat.attenteRedemarrage = false;
  statut('');
  if (toujoursLa) {
    if (conversation) await ouvrirConversation(conversation);
    ajouterErreur('La connexion avec Sam Code a été coupée et Sam s’est arrêté. Dis-lui « continue » pour qu’il reprenne.');
    notifier('Sam s’est arrêté', 'La connexion a été coupée : dis-lui « continue » pour qu’il reprenne.',
      { tag: 'sam-fin', titreOnglet: '! Sam s’est arrêté' });
    return;
  }
  if (!revenu) {
    ajouterErreur("Sam Code n'est pas revenu au bout de 2 minutes. Lance redemarrer-sam-code.bat, "
      + 'puis regarde sam-code\\donnees\\erreur.log.');
    notifier('Sam Code ne revient pas', 'Il n’a pas redémarré au bout de 2 minutes : lance redemarrer-sam-code.bat.',
      { tag: 'sam-redemarrage', insistante: true, titreOnglet: '! Sam Code arrêté' });
    return;
  }
  const d = etat.demarrage || {};
  const message = (d.resultat === 'premier' ? '' : d.message) || (imprevu ? MESSAGE_RELANCE : 'Redémarrage terminé.');
  // Après une coupure, la conversation est relue telle que le serveur l'a gardée (action interrompue comprise).
  if (imprevu && conversation) await ouvrirConversation(conversation);
  ajouterInfo(message, d.resultat !== 'ok');
  notifierDemarrage(d, imprevu);
  if (!conversation || conversation !== etat.conversation || etat.occupe) return;
  if (etat.suitesAuto >= SUITES_AUTO_MAX) {
    ajouterInfo(`Sam a déjà repris seul ${SUITES_AUTO_MAX} fois de suite après un redémarrage : `
      + 'dis-lui « continue » quand tu veux qu’il reprenne.');
    notifier('Sam attend que tu lui dises « continue »',
      `Il a déjà repris seul ${SUITES_AUTO_MAX} fois de suite après un redémarrage.`,
      { tag: 'sam-fin', insistante: true, titreOnglet: '● Sam attend' });
    return;
  }
  etat.suitesAuto += 1;
  envoyer(message);
}

// Un redémarrage réussi et prévu ne dérange personne (Sam continue seul) ; une version remise ou un arrêt brutal, si.
function notifierDemarrage(d, imprevu) {
  if (d.resultat === 'restaure') {
    notifier('Sam Code a remis l’ancienne version', 'Sa modification empêchait Sam Code de démarrer. Sam va la corriger.',
      { tag: 'sam-redemarrage' });
  } else if (d.resultat === 'plantage' || (imprevu && d.resultat !== 'ok')) {
    notifier('Sam Code a été relancé', 'Il s’était arrêté en plein travail ; le superviseur l’a relancé.',
      { tag: 'sam-redemarrage' });
  }
}

const PLACEHOLDER = $('#texte').placeholder;

function occupe(oui) {
  etat.occupe = oui;
  for (const id of ['#nouveau', '#modele', '#dossier', '#parcourir']) $(id).disabled = oui;
  $('#texte').placeholder = oui
    ? 'Sam travaille… Écris-lui pour préciser ou corriger : il lira ton message à sa prochaine étape (Échap pour arrêter)'
    : PLACEHOLDER;
  majBouton();
}

// Pendant que Sam travaille, le bouton envoie le message tapé, ou arrête Sam si la zone est vide.
function aEnvoyer() { return Boolean($('#texte').value.trim() || etat.images.length || etat.fichiers.length); }
function majBouton() {
  const arreter = etat.occupe && !aEnvoyer();
  const bouton = $('#envoyer');
  bouton.textContent = arreter ? 'Arrêter' : 'Envoyer';
  bouton.classList.toggle('arreter', arreter);
}

// ---------------------------------------------------------------- écrire à Sam pendant qu'il travaille

async function glisser() {
  const zone = $('#texte');
  const texte = zone.value.trim();
  const images = etat.images.slice();
  const fichiers = etat.fichiers.slice();
  if (!texte && !images.length && !fichiers.length) return;
  const m = modeleChoisi();
  if (images.length && m && !m.vision) { verifierVision(); return; }
  zone.value = '';
  ajusterHauteur();
  etat.images = [];
  etat.fichiers = [];
  afficherPieces();
  const bulle = ajouterMoi(texte, false, images.map((i) => i.vignette), false, fichiers);
  bulle.classList.add('en-attente');
  bulle._note = elt('div', 'note-glisse', 'En attente : Sam le lira à sa prochaine étape');
  bulle.append(bulle._note);
  defiler(true);
  try {
    const r = await api('/api/glisser', { conversation: etat.conversation, texte, images: images.map((i) => i.data), fichiers });
    etat.glisses.set(r.id, bulle);
    if (etat.glissesVus.has(r.id)) marquerGlisse(r.id, etat.glissesVus.get(r.id));
  } catch (e) {
    bulle.remove(); // rien n'est perdu : le texte, les images et les fichiers reviennent dans la zone de saisie
    zone.value = texte;
    ajusterHauteur();
    etat.images = images.concat(etat.images);
    etat.fichiers = fichiers.concat(etat.fichiers);
    afficherPieces();
    statut(e.message);
  }
}

function marquerGlisse(id, lu) {
  const bulle = etat.glisses.get(id);
  if (!bulle) { etat.glissesVus.set(id, lu); return; }
  etat.glisses.delete(id);
  etat.glissesVus.delete(id);
  if (lu) {
    bulle.classList.remove('en-attente');
    if (bulle._note) bulle._note.remove();
    ajouter(bulle); // replacée là où Sam l'a lue : sa suite s'affiche dessous
    etat.texteCourant = null;
    etat.reflexionCourante = null;
    statut('Sam a lu ton message.', true);
  } else if (bulle._note) {
    bulle._note.textContent = "Sam s'est arrêté avant de le lire : il partira avec ton prochain message.";
  }
}

// ---------------------------------------------------------------- images et fichiers texte joints

function tailleCaracteres(n) {
  return n < 1000 ? `${n} car.` : `${nombre(Math.round(n / 100) / 10)} k car.`;
}

function afficherPieces() {
  const zone = $('#pieces');
  const textes = etat.fichiers.map((f, i) => {
    const p = elt('div', 'piece-texte');
    p.title = `${f.nom} · ${nombre(f.contenu.length)} caractères`;
    const retirer = elt('button', '', '×');
    retirer.type = 'button';
    retirer.title = 'Retirer ce fichier';
    retirer.onclick = () => {
      etat.fichiers.splice(i, 1);
      afficherPieces();
    };
    p.append(elt('span', 'piece-nom', f.nom), elt('span', 'piece-taille', tailleCaracteres(f.contenu.length)), retirer);
    return p;
  });
  zone.replaceChildren(...etat.images.map((img, i) => {
    const p = elt('div', 'piece');
    const vignette = elt('img');
    vignette.src = img.vignette;
    vignette.alt = `Image ${i + 1}`;
    const retirer = elt('button', '', '×');
    retirer.type = 'button';
    retirer.title = 'Retirer cette image';
    retirer.onclick = () => {
      URL.revokeObjectURL(img.vignette);
      etat.images.splice(i, 1);
      afficherPieces();
    };
    p.append(vignette, retirer);
    return p;
  }), ...textes);
  zone.hidden = !etat.images.length && !etat.fichiers.length;
  majBouton();
}

// Un fichier texte est lu ici, sur ton PC, puis envoyé avec le message : Sam n'a pas à sortir de son dossier.
async function lireFichierTexte(f) {
  const octets = new Uint8Array(await f.arrayBuffer());
  if (octets.subarray(0, 8192).includes(0)) throw new Error(`${f.name} n’est pas un fichier texte : il ne peut pas être joint.`);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(octets).replace(/\r\n/g, '\n');
  } catch (e) {
    return new TextDecoder('windows-1252').decode(octets).replace(/\r\n/g, '\n'); // ancien fichier Windows
  }
}

async function ajouterTextes(fichiers) {
  const lim = etat.limitesFichiers;
  if (!lim) {
    statut('Pour joindre des fichiers texte, redémarre Sam Code : son serveur date d’avant cette nouveauté.');
    return;
  }
  const trop = (nom) => `${nom} est trop gros pour être joint : mets-le dans le dossier de travail, Sam le lira par morceaux.`;
  for (const f of fichiers) {
    if (etat.fichiers.length >= lim.max) { statut(`${lim.max} fichiers au plus par message.`); break; }
    if (f.size > lim.caracteres * 4) { statut(trop(f.name)); continue; }
    try {
      const contenu = await lireFichierTexte(f);
      if (contenu.length > lim.caracteres) { statut(trop(f.name)); continue; }
      const total = etat.fichiers.reduce((n, x) => n + x.contenu.length, 0) + contenu.length;
      if (total > lim.total) { statut(`Fichiers joints trop gros ensemble (${nombre(lim.total)} caractères au plus).`); continue; }
      etat.fichiers.push({ nom: f.name, contenu });
    } catch (e) {
      statut(e.message || `Fichier illisible : ${f.name}`);
    }
  }
  afficherPieces();
}

// Bouton, glisser-déposer ou Ctrl+V : les images vont d'un côté, les fichiers texte de l'autre.
async function ajouterFichiers(liste) {
  const tous = [...liste].filter(Boolean);
  const images = tous.filter((f) => f.type.startsWith('image/'));
  const textes = tous.filter((f) => !f.type.startsWith('image/'));
  if (images.length) await ajouterImages(images);
  if (textes.length) await ajouterTextes(textes);
  $('#texte').focus();
}

// Réduit les grandes captures (le modèle n'en voit pas plus, et la mémoire coûte moins cher).
async function preparerImage(fichier) {
  const bitmap = await createImageBitmap(fichier);
  const echelle = Math.min(1, COTE_IMAGE_MAX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * echelle));
  canvas.height = Math.max(1, Math.round(bitmap.height * echelle));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let data = canvas.toDataURL('image/png');
  if (data.length > 6_000_000) data = canvas.toDataURL('image/jpeg', 0.9); // photo : le JPEG est bien plus léger
  return { data, vignette: URL.createObjectURL(fichier) }; // blob: est permis par la CSP pour les images
}

async function ajouterImages(fichiers) {
  const images = [...fichiers].filter((f) => f && f.type.startsWith('image/'));
  if (!images.length) return;
  for (const f of images) {
    if (etat.images.length >= IMAGES_MAX) { statut(`${IMAGES_MAX} images au plus par message.`); break; }
    try {
      etat.images.push(await preparerImage(f));
    } catch (e) {
      statut(`Image illisible : ${f.name || 'capture'}`);
    }
  }
  afficherPieces();
  verifierVision();
  $('#texte').focus();
}

function modeleChoisi() { return etat.modeles.find((m) => m.id === $('#modele').value); }

function verifierVision() {
  const m = modeleChoisi();
  if (etat.images.length && m && !m.vision) statut(`${m.nom} ne lit pas les images : choisis un modèle marqué « images ».`);
}

// texteAuto : message envoyé par la page elle-même (résultat d'un redémarrage), pas tapé par l'utilisateur.
async function envoyer(texteAuto) {
  const auto = typeof texteAuto === 'string';
  const zone = $('#texte');
  const texte = auto ? texteAuto : zone.value.trim();
  const images = auto ? [] : etat.images.slice();
  const fichiers = auto ? [] : etat.fichiers.slice();
  if ((!texte && !images.length && !fichiers.length) || etat.occupe) return;
  if (etat.attenteRedemarrage) { statut('Sam Code redémarre : attends quelques secondes.'); return; }
  const dossier = $('#dossier').value.trim();
  if (!dossier) { statut("Choisis d'abord un dossier de travail, en haut."); $('#dossier').focus(); return; }
  const m = modeleChoisi();
  if (images.length && m && !m.vision) { verifierVision(); return; }
  if (!auto) etat.suitesAuto = 0;
  etat.erreurTour = '';
  occupe(true);
  const bulle = ajouterMoi(texte, false, images.map((i) => i.vignette), auto, fichiers);
  defiler(true);
  if (!auto) {
    zone.value = '';
    ajusterHauteur();
    etat.images = [];
    etat.fichiers = [];
    afficherPieces();
  }
  etat.texteCourant = null;
  etat.reflexionCourante = null;
  statut('Envoi…', true);
  let fluxOuvert = false; // la réponse a commencé : une coupure ensuite veut dire que le serveur s'est arrêté
  try {
    const rep = await fetch('/api/envoyer', {
      method: 'POST',
      headers: ENTETES,
      body: JSON.stringify({
        conversation: etat.conversation, texte, dossier, modele: $('#modele').value,
        images: images.map((i) => i.data),
        fichiers,
        reflechir: $('#reflechir').checked,
        auto_fichiers: $('#auto-fichiers').checked,
        auto_commandes: $('#auto-commandes').checked,
        internet: $('#internet').checked,
        auto_web: etat.autoWeb,
        automatique: auto,
        eteindre_pc: $('#eteindre-pc').checked,
      }),
    });
    if (!rep.ok) {
      const d = await rep.json().catch(() => ({}));
      bulle.remove();
      if (!auto) {
        zone.value = texte;
        ajusterHauteur();
        etat.images = images.concat(etat.images); // rien n'est perdu : on peut corriger et renvoyer
        etat.fichiers = fichiers.concat(etat.fichiers);
        afficherPieces();
      }
      throw new Error(d.erreur || `Erreur ${rep.status}`);
    }
    fluxOuvert = true;
    const lecteur = rep.body.getReader();
    const decodeur = new TextDecoder();
    let tampon = '';
    for (;;) {
      const { value, done } = await lecteur.read();
      if (done) break;
      tampon += decodeur.decode(value, { stream: true });
      let i;
      while ((i = tampon.indexOf('\n\n')) >= 0) {
        const bloc = tampon.slice(0, i);
        tampon = tampon.slice(i + 2);
        for (const ligne of bloc.split('\n')) {
          if (!ligne.startsWith('data: ')) continue;
          try { traiter(JSON.parse(ligne.slice(6))); } catch (e) { console.error(e); }
        }
      }
    }
  } catch (e) {
    if (fluxOuvert && e instanceof TypeError && !etat.redemarrage) {
      // Le serveur s'est arrêté pendant le travail (Sam a testé une modification, ou un processus l'a tué) :
      // le superviseur va le relancer, et Sam reprendra.
      ajouterInfo('La connexion avec Sam Code a été coupée pendant son travail. J’attends qu’il revienne pour '
        + 'que Sam reprenne…', true);
      etat.redemarrage = { conversation: etat.conversation, imprevu: true };
    } else {
      ajouterErreur(e.message === 'Failed to fetch'
        ? 'Sam Code ne répond pas : la fenêtre du serveur est-elle toujours ouverte ?' : e.message);
    }
    statut('');
  } finally {
    occupe(false);
    if (document.title.startsWith('●')) document.title = TITRE; // garde « ✓ Sam a fini » jusqu'au retour sur l'onglet
    chargerListe();
    if (etat.redemarrage) attendreRedemarrage();
  }
}

async function arreter() {
  statut('Arrêt…', true);
  try { await api('/api/arreter', {}); } catch (e) { statut(e.message); }
}

// ---------------------------------------------------------------- conversations

async function chargerListe() {
  let liste;
  try { liste = await api('/api/conversations'); } catch (e) { return; }
  const nav = $('#liste');
  nav.replaceChildren();
  if (!liste.length) { nav.append(elt('div', 'liste-vide', "Aucune conversation pour l'instant.")); return; }
  for (const c of liste) {
    const ligne = elt('div', 'conv' + (c.id === etat.conversation ? ' active' : ''));
    ligne.tabIndex = 0;
    ligne.setAttribute('role', 'button');
    const texte = elt('span', 'conv-texte');
    texte.append(elt('span', 'conv-titre', c.titre), elt('span', 'conv-dossier', `${nomDossier(c.dossier)} · ${dateCourte(c.modifie)}`));
    texte.title = `${c.titre}\n${c.dossier || ''}`;
    const suppr = elt('button', 'conv-suppr', '×');
    suppr.type = 'button';
    suppr.title = 'Supprimer';
    suppr.setAttribute('aria-label', `Supprimer « ${c.titre} »`);
    suppr.onclick = async (e) => {
      e.stopPropagation();
      if (etat.occupe && c.id === etat.conversation) return;
      if (!confirm(`Supprimer la conversation « ${c.titre} » ?\n(Elle est déplacée dans sam-code\\donnees\\corbeille.)`)) return;
      try { await api('/api/conversations/' + c.id, undefined, 'DELETE'); } catch (err) { statut(err.message); return; }
      if (c.id === etat.conversation) nouvelleConversation();
      chargerListe();
    };
    ligne.onclick = () => ouvrirConversation(c.id);
    ligne.onkeydown = (e) => { if (e.key === 'Enter') ouvrirConversation(c.id); };
    ligne.append(texte, suppr);
    nav.append(ligne);
  }
}

async function ouvrirConversation(id) {
  if (etat.occupe) return;
  try {
    const conv = await api('/api/conversations/' + id);
    etat.conversation = conv.id;
    stocker('conversation', conv.id);
    if (conv.dossier) { $('#dossier').value = conv.dossier; verifierDossier(); }
    afficherConversation(conv);
    document.querySelectorAll('.conv').forEach((e) => e.classList.remove('active'));
    chargerListe();
    fermerCote();
  } catch (e) {
    stocker('conversation', null);
    nouvelleConversation();
  }
}

function nouvelleConversation() {
  if (etat.occupe) return;
  etat.conversation = null;
  stocker('conversation', null);
  viderFil(true);
  afficherTaches([]);
  jauge(0, etat.contexte);
  statut('');
  chargerListe();
  fermerCote();
  $('#texte').focus();
}

// ---------------------------------------------------------------- dossier, modèle, état de LM Studio

let minuterieDossier;
async function verifierDossier() {
  const champ = $('#champ-dossier');
  const valeur = $('#dossier').value.trim();
  champ.classList.remove('ok', 'ko');
  champ.title = '';
  if (!valeur) return;
  try {
    const r = await api('/api/dossier', { chemin: valeur });
    champ.classList.add(r.ok ? 'ok' : 'ko');
    champ.title = r.ok ? r.chemin : r.message;
    if (r.ok) stocker('dossier', valeur);
  } catch (e) { /* serveur injoignable : rien à signaler ici */ }
}

async function choisirDossier() {
  const bouton = $('#parcourir');
  bouton.disabled = true;
  statut("Choisis le dossier dans la fenêtre Windows qui vient de s'ouvrir (elle peut être derrière le navigateur).");
  try {
    const r = await api('/api/parcourir', { initial: $('#dossier').value.trim() });
    if (r.chemin) { $('#dossier').value = r.chemin; verifierDossier(); }
    statut('');
  } catch (e) {
    statut(e.message);
  } finally {
    bouton.disabled = etat.occupe;
  }
}

async function rafraichirEtat(premiere) {
  let e;
  try { e = await api('/api/etat'); } catch (err) { majEtatLm(false, 'Serveur Sam Code injoignable'); return; }
  // Sam Code a redémarré sans qu'on l'attende (plantage relancé par le superviseur, version restaurée…) : on le dit.
  if (etat.instance && e.instance !== etat.instance && !etat.attenteRedemarrage) {
    const d = e.demarrage || {};
    if (d.message && d.resultat !== 'premier') ajouterInfo(d.message, d.resultat !== 'ok');
    notifierDemarrage(d, false);
  }
  etat.instance = e.instance || null;
  etat.demarrage = e.demarrage || {};
  etat.contexte = e.contexte;
  etat.limitesFichiers = e.fichiers_joints || null;
  etat.delaiArretPc = e.delai_arret_pc || etat.delaiArretPc;
  $('#label-eteindre').hidden = !('delai_arret_pc' in e); // serveur trop ancien : l'option n'existe pas encore
  afficherArretPc(e.arret_pc || null);                    // compte à rebours en cours (page rechargée, par exemple)
  const lm = e.lmstudio;
  if (lm.en_ligne) etat.modeles = lm.modeles;
  $('#label-internet').title = e.recherche_web
    ? 'Sam peut chercher sur internet et ouvrir des pages web. Il te demande ton accord à chaque accès.'
    : "Sam peut ouvrir des pages web dont il connaît l'adresse (aucun moteur de recherche configuré). "
      + 'Il te demande ton accord à chaque accès.';
  const charge = lm.modeles.find((m) => m.charge);
  if (!lm.en_ligne) majEtatLm(false, 'LM Studio éteint (Sam essaiera de le démarrer)');
  else majEtatLm(true, charge ? `En mémoire : ${charge.nom}` : 'LM Studio prêt, aucun modèle chargé');
  const select = $('#modele');
  const ids = lm.modeles.map((m) => `${m.id}:${m.outils}:${m.vision}`).join('|');
  if (lm.en_ligne && select.dataset.ids !== ids) {
    const voulu = select.value || relire('modele', e.modele_defaut);
    select.replaceChildren(...lm.modeles.map((m) => {
      const o = elt('option', '', `${m.nom} (${m.taille_go.toLocaleString('fr-FR')} Go)${m.outils ? '' : ' · sans outils'}`
        + (m.vision ? ' · images' : ''));
      o.value = m.id;
      return o;
    }));
    select.dataset.ids = ids;
    const existe = (id) => lm.modeles.some((m) => m.id === id);
    select.value = existe(voulu) ? voulu : existe(e.modele_defaut) ? e.modele_defaut : (lm.modeles[0] || {}).id || '';
  }
  if (premiere && !$('#dossier').value) {
    $('#dossier').value = relire('dossier', e.dossier_defaut) || '';
    verifierDossier();
  }
}

// ---------------------------------------------------------------- saisie et colonne latérale

function ajusterHauteur() {
  const t = $('#texte');
  t.style.height = 'auto';
  t.style.height = Math.min(t.scrollHeight, 220) + 'px';
}

function fermerCote() { $('#app').classList.remove('cote-ouverte'); }

$('#formulaire').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!etat.occupe) envoyer();
  else if (aEnvoyer()) glisser();
  else arreter();
});
$('#texte').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (etat.occupe) glisser(); else envoyer();
  }
});
$('#texte').addEventListener('input', () => { ajusterHauteur(); majBouton(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && etat.occupe) arreter(); });
$('#nouveau').addEventListener('click', nouvelleConversation);
$('#parcourir').addEventListener('click', choisirDossier);
$('#dossier').addEventListener('input', () => { clearTimeout(minuterieDossier); minuterieDossier = setTimeout(verifierDossier, 400); });
$('#modele').addEventListener('change', () => { stocker('modele', $('#modele').value); verifierVision(); });
$('#joindre').addEventListener('click', () => $('#fichier-image').click());
$('#fichier-image').addEventListener('change', (e) => { ajouterFichiers(e.target.files); e.target.value = ''; });
$('#texte').addEventListener('paste', (e) => {
  const fichiers = [...(e.clipboardData ? e.clipboardData.files : [])];
  if (!fichiers.length) return;
  if (!e.clipboardData.getData('text/plain')) e.preventDefault(); // une capture ou un fichier seul : rien à coller comme texte
  ajouterFichiers(fichiers);
});
const saisie = document.querySelector('.saisie');
saisie.addEventListener('dragover', (e) => {
  if (![...e.dataTransfer.types].includes('Files')) return;
  e.preventDefault();
  saisie.classList.add('survol');
});
saisie.addEventListener('dragleave', (e) => { if (!saisie.contains(e.relatedTarget)) saisie.classList.remove('survol'); });
saisie.addEventListener('drop', (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  saisie.classList.remove('survol');
  ajouterFichiers(e.dataTransfer.files);
});
$('#basculer-cote').addEventListener('click', () => $('#app').classList.toggle('cote-ouverte'));
$('#voile').addEventListener('click', fermerCote);
$('#suggestions').addEventListener('click', (e) => {
  const puce = e.target.closest('.puce');
  if (!puce) return;
  $('#texte').value = puce.textContent;
  ajusterHauteur();
  $('#texte').focus();
});

// « Réfléchir » est gardé d'une visite à l'autre. Les deux autorisations automatiques repartent
// toujours décochées : on les active en connaissance de cause, pour la session en cours.
$('#reflechir').checked = relire('reflechir', false);
$('#reflechir').addEventListener('change', () => stocker('reflechir', $('#reflechir').checked));

$('#arret-pc-annuler').addEventListener('click', annulerArretPc);
$('#eteindre-pc').addEventListener('change', () => {
  if (!$('#eteindre-pc').checked) return;
  statut(`Le PC s’éteindra ${dureeLisible(etat.delaiArretPc)} après la fin du travail de Sam (annulable). Si tu `
    + 't’absentes, coche aussi les autorisations automatiques : sinon Sam attendra ton accord et le PC restera allumé.');
});

// « Me prévenir » est gardé d'une visite à l'autre, tant que le navigateur garde son autorisation.
if (notificationsPossibles()) {
  $('#notifications').checked = relire('notifications', false) && Notification.permission === 'granted';
  $('#notifications').addEventListener('change', basculerNotifications);
} else {
  $('#label-notifications').hidden = true;
}

(async function demarrer() {
  await rafraichirEtat(true);
  setInterval(() => rafraichirEtat(false), 10000);
  await chargerListe();
  const derniere = relire('conversation', null);
  if (derniere) await ouvrirConversation(derniere);
  else viderFil(true);
  $('#texte').focus();
})();

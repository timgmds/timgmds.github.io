// Démo en ligne : remplace le client du serveur local. Les réponses viennent d'un enregistrement fait sur un
// dépôt fictif (« station météo ») ; les opérations qui modifient l'historique sont désactivées.
export class ApiError extends Error {
  constructor(message, data) {
    super(message);
    this.data = data || {};
  }
}

const READ_ONLY = "Démo en lecture seule : dans le logiciel, cette opération modifie l'historique après une sauvegarde automatique.";
let data = null;
async function load() {
  if (!data) data = await (await fetch(new URL("../donnees.json", import.meta.url))).json();
  return data;
}
const resolveRef = (d, sha) => (sha && d.commit[sha] ? sha : "HEAD");
function pick(table, ref, key) {
  const t = table[ref] || table.HEAD || {};
  return key in t ? t[key] : undefined;
}

async function get(name, q = {}) {
  const d = await load();
  const ref = resolveRef(d, q.sha || q.ref);
  switch (name) {
    case "initial": return { repo: d.info.root };
    case "browse": return { dir: "C:/Projets", parent: null, entries: [{ name: "station-meteo", path: d.info.root, isRepo: true }] };
    case "info": return d.info;
    case "status": return d.status;
    case "refs": return d.refs;
    case "log": {
      const base = q.scope === "all" || !q.scope ? d.log.all : d.log.head;
      const s = (q.search || "").toLowerCase();
      if (!s) return base;
      return { ...base, commits: base.commits.filter((c) => JSON.stringify(c).toLowerCase().includes(s)) };
    }
    case "stats": return d.stats[q.scope === "all" ? "all" : "HEAD"];
    case "unpushed": return d.unpushed;
    case "forge": return d.forge;
    case "backups": return { backups: [] };
    case "working-diff": return { diff: "", lines: [], binary: false };
    case "commit": {
      const c = d.commit[ref];
      if (!c) throw new ApiError("Commit introuvable dans la démo.");
      return c;
    }
    case "tree": {
      const t = pick(d.tree, ref, q.dir || "");
      if (!t) throw new ApiError("Dossier introuvable dans la démo.");
      return t;
    }
    case "blob": {
      const t = pick(q.raw === "1" ? d.blobRaw : d.blob, ref, q.file);
      if (!t) throw new ApiError("Ce fichier n'existe pas dans ce commit.");
      return t;
    }
    case "diff": {
      const t = (d.diff[ref] || {})[q.file];
      if (!t) throw new ApiError("Différence indisponible dans la démo.");
      return t;
    }
    case "file-history": return pick(d.history, ref, q.file) || { history: [] };
    default: throw new ApiError(`API inconnue : ${name}`);
  }
}
async function post(name, q = {}) {
  const d = await load();
  if (name === "tree-last") return pick(d.treeLast, resolveRef(d, q.sha), q.dir || "") || { lastCommits: {} };
  throw new ApiError(READ_ONLY);
}

export const api = {
  repo: null,
  get: (name, params = {}) => get(name, params),
  post: (name, params = {}) => post(name, params),
  getRaw: (name, params = {}) => get(name, params),
  postRaw: (name, params = {}) => post(name, params),
};

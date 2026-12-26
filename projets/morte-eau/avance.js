// Ce qui aide le jeu à tourner dans un navigateur.
(() => {
  const P = WebGL2RenderingContext.prototype, N = {};
  for (const k of ["shaderSource", "compileShader", "getShaderParameter", "getShaderInfoLog", "attachShader", "transformFeedbackVaryings", "linkProgram", "getProgramParameter", "vertexAttribPointer",
    "bindFramebuffer", "checkFramebufferStatus", "getParameter", "deleteFramebuffer", "enable", "disable"]) N[k] = P[k];

  // 1. Les couleurs portées par les sommets : le moteur n'annonce qu'une composante sur quatre (ou deux sur quatre).
  P.vertexAttribPointer = function (i, n, type, norm, pas, ou) {
    if (i >= 6 && i <= 9) { if (n === 1 && (type === 0x1401 || type === 0x1400)) n = 4; else if (type === 0x140B && n <= 2) n *= 2; }
    return N.vertexAttribPointer.call(this, i, n, type, norm, pas, ou);
  };

  // 2. Les lumières en surface n'existent pas dans ce jeu : sans elles, chaque nuanceur se prépare bien plus vite.
  const alleger = (t) => t.includes("DISABLE_LIGHT_AREA") && !t.includes("#define DISABLE_LIGHT_AREA") ? t.replace(/^(#version [^\n]*\n)/, "$1#define DISABLE_LIGHT_AREA\n") : t;

  // 3. La réserve : les nuanceurs du jeu se préparent tous ensemble pendant le téléchargement. Quand le moteur en demande un,
  //    il reçoit celui qui est déjà prêt au lieu d'attendre.
  const textes = new WeakMap(), remis = new WeakSet(), pieces = new WeakMap(), sorties = new WeakMap(), vrais = new WeakMap(), cles = new WeakMap();
  const prets = new Map(), connus = new Set(), V = (p) => (p && vrais.get(p)) || p;
  const etat = window.reserve = { total: 0, prets: 0, pris: 0, manques: 0, rates: 0, gardes: 0 };
  const cle = (v, f, t) => v + "\u0000" + f + "\u0000" + (t ? t[0].join() + t[1] : "");
  P.shaderSource = function (s, t) { t = alleger(t); textes.set(s, t); return N.shaderSource.call(this, s, t); };
  P.compileShader = function (s) { if (connus.has(textes.get(s))) { remis.add(s); return; } return N.compileShader.call(this, s); };
  P.getShaderParameter = function (s, q) { return remis.has(s) && q === 0x8B81 ? true : N.getShaderParameter.call(this, s, q); };
  P.getShaderInfoLog = function (s) { return remis.has(s) ? "" : N.getShaderInfoLog.call(this, s); };
  P.attachShader = function (p, s) { (pieces.get(p) ?? pieces.set(p, []).get(p)).push(s); return N.attachShader.call(this, p, s); };
  P.transformFeedbackVaryings = function (p, n, m) { sorties.set(p, [[...n], m]); return N.transformFeedbackVaryings.call(this, p, n, m); };
  P.linkProgram = function (p) {
    const l = pieces.get(p) ?? [], k = l.length === 2 ? cle(textes.get(l[0]), textes.get(l[1]), sorties.get(p)) : "", r = prets.get(k);
    if (r) { prets.delete(k); if (N.getProgramParameter.call(this, r, 0x8B82)) { vrais.set(p, r); cles.set(p, k); etat.pris++; return; } etat.rates++; }
    if (k) cles.set(p, k);
    etat.manques++; attente.delete(k);
    for (const s of l) if (remis.has(s)) { remis.delete(s); N.compileShader.call(this, s); }
    return N.linkProgram.call(this, p);
  };
  for (const n of ["useProgram", "getProgramParameter", "getProgramInfoLog", "getUniformLocation", "getUniformBlockIndex", "uniformBlockBinding", "getActiveUniform", "getActiveUniforms",
    "getActiveUniformBlockParameter", "getActiveUniformBlockName", "getActiveAttrib", "getAttribLocation", "getUniform", "getUniformIndices", "getFragDataLocation", "validateProgram"]) {
    const f = P[n]; P[n] = function (p, ...a) { return f.call(this, V(p), ...a); };
  }
  // Le jeu jette tout en passant d'une scène à l'autre, puis redemande la même chose : on garde au lieu de détruire.
  const jeter = P.deleteProgram;
  P.deleteProgram = function (p) {
    const k = p && cles.get(p), r = V(p);
    if (k && !prets.has(k) && N.getProgramParameter.call(this, r, 0x8B82)) { cles.delete(p); vrais.delete(p); prets.set(k, r); etat.gardes++; return; }
    return jeter.call(this, r);
  };
  const attente = new Map();
  // d : { b: blocs de texte, s: sources (listes de blocs), p: [sommets, pixels, sorties] } ; suivi(prets, total)
  window.preparerNuanceurs = async (gl, d, suivi = () => {}) => {
    const S = d.s.map((l) => l.map((i) => d.b[i]).join("\n\n")), faits = new Map(), parallele = gl.getExtension("KHR_parallel_shader_compile"), enCours = [];
    if (!parallele) return;                                   // sans préparation en parallèle, on n'y gagnerait rien
    const nuanceur = (type, i) => { if (!faits.has(i)) { const s = gl.createShader(type); N.shaderSource.call(gl, s, S[i]); N.compileShader.call(gl, s); faits.set(i, s); } return faits.get(i); };
    for (const [v, f, t] of d.p) attente.set(cle(S[v], S[f], t), [v, f, t]);
    etat.total = attente.size;
    while (attente.size || enCours.length) {
      while (attente.size && enCours.length < 32) {
        const [k, [v, f, t]] = attente.entries().next().value; attente.delete(k);
        const p = gl.createProgram(); const envers = S[f].includes("gl_Position") || !S[v].includes("gl_Position");   // le moteur donne presque toujours les pixels avant les sommets
        N.attachShader.call(gl, p, nuanceur(envers ? 0x8B30 : 0x8B31, v)); N.attachShader.call(gl, p, nuanceur(envers ? 0x8B31 : 0x8B30, f));
        if (t) N.transformFeedbackVaryings.call(gl, p, t[0], t[1]);
        N.linkProgram.call(gl, p); connus.add(S[v]); connus.add(S[f]); prets.set(k, p); enCours.push(p);
      }
      await new Promise((r) => setTimeout(r, 40));
      for (let i = enCours.length - 1; i >= 0; i--) if (gl.isContextLost() || gl.getProgramParameter(enCours[i], parallele.COMPLETION_STATUS_KHR)) { const q = enCours.splice(i, 1)[0]; etat.prets++; if (!gl.getProgramParameter(q, 0x8B82)) etat.rates++; }
      suivi(etat.prets, etat.total);
      if (etat.manques > 12 && etat.pris === 0) { attente.clear(); }                 // cette carte demande d'autres nuanceurs : inutile de continuer
    }
    suivi(etat.total, etat.total);
  };

  // 4. Le moteur redemande sans cesse à la carte des choses qu'on sait déjà, et chaque question arrête tout le temps
  //    de la réponse. On les retient ici.
  const FB = 0x8D40, LECTURE = 0x8CA8, DESSIN = 0x8CA9, COMPLET = 0x8CD5, LIE = 0x8CA6, LIE_LECTURE = 0x8CAA, CISEAUX = 0x0C11;
  let dessin = null, lecture = null, ciseaux = false; const complets = new WeakSet(), retenus = new Map();
  P.bindFramebuffer = function (cible, f) { if (cible !== LECTURE) dessin = f; if (cible !== DESSIN) lecture = f; return N.bindFramebuffer.call(this, cible, f); };
  P.deleteFramebuffer = function (f) { if (f && f === dessin) dessin = null; if (f && f === lecture) lecture = null; return N.deleteFramebuffer.call(this, f); };
  for (const n of ["framebufferTexture2D", "framebufferTextureLayer", "framebufferRenderbuffer"]) { const d = P[n]; P[n] = function (cible, ...a) { const f = cible === LECTURE ? lecture : dessin; if (f) complets.delete(f); return d.call(this, cible, ...a); }; }
  P.checkFramebufferStatus = function (cible) {
    const f = cible === LECTURE ? lecture : dessin;
    if (!f || complets.has(f)) return COMPLET;
    const r = N.checkFramebufferStatus.call(this, cible); if (r === COMPLET) complets.add(f); return r;
  };
  const FIXES = new Set([0x0D33, 0x84E8, 0x8D57, 0x8869, 0x8872, 0x8B4C, 0x8B4D, 0x8A2F, 0x8A30, 0x8A34, 0x88FF, 0x8073, 0x84FF, 0x851C, 0x8824, 0x8CDF, 0x1F00, 0x1F01, 0x1F02, 0x8B8C]);
  P.enable = function (q) { if (q === CISEAUX) ciseaux = true; return N.enable.call(this, q); };
  P.disable = function (q) { if (q === CISEAUX) ciseaux = false; return N.disable.call(this, q); };
  P.getParameter = function (q) {
    if (q === CISEAUX) return ciseaux;
    if (q === LIE) return dessin;
    if (q === LIE_LECTURE) return lecture;
    if (retenus.has(q)) return retenus.get(q);
    const r = N.getParameter.call(this, q); if (FIXES.has(q)) retenus.set(q, r); return r;
  };
})();

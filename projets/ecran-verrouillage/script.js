/* Écran de verrouillage animé
 * Fond « web » pour Wallpaper Engine : aurores boréales en WebGL, montagnes, étoiles,
 * horloge et date façon écran de verrouillage Windows.
 * Fonctionne aussi dans un navigateur : les réglages passent alors par l'adresse,
 * par ex. index.html?palette=ocean&position=basgauche&secondes=1
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------- Réglages

  const PALETTES = {
    aurore:     { haut: '#03050f', bas: '#0a1a2c', c1: '#2bffb0', c2: '#1fd0e8', c3: '#9b5cff', mont1: '#0a1424', mont2: '#03070d' },
    crepuscule: { haut: '#0e0820', bas: '#38132e', c1: '#ff8a5b', c2: '#ff4f8b', c3: '#ffd27a', mont1: '#240c1e', mont2: '#0c040c' },
    ocean:      { haut: '#020712', bas: '#062238', c1: '#3ec8ff', c2: '#2ee6c8', c3: '#6a6cff', mont1: '#06182a', mont2: '#020910' },
    glace:      { haut: '#05070f', bas: '#141c2e', c1: '#cfe8ff', c2: '#8fb8ff', c3: '#e6d4ff', mont1: '#0f1626', mont2: '#05080f' }
  };

  const reglages = {
    palette: 'aurore',
    couleur1: [0.17, 1.0, 0.69],
    couleur2: [0.61, 0.36, 1.0],
    vitesse: 1,          // 0 à 2
    intensite: 1,        // 0 à ~1,7
    etoiles: true,
    montagnes: true,
    position: 'haut',    // haut | centre | basgauche
    format24h: true,
    secondes: false,
    langue: 'fr',        // fr | en | auto
    message: '',
    indice: true,
    antimarquage: true,
    qualite: 1,          // 1 | 0.75 | 0.5
    fps: 30,
    horloge: true
  };

  const TEXTES = {
    fr: 'Appuyez sur une touche pour déverrouiller',
    en: 'Press any key to unlock'
  };

  // ---------------------------------------------------------------- Outils

  const hexVersRvb = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  };
  const melange = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);
  const fois = (a, k) => a.map((v) => v * k);
  const plus = (a, b) => a.map((v, i) => v + b[i]);
  // Wallpaper Engine donne les couleurs sous la forme « 0.5 0.2 1 »
  const lireCouleurWE = (s) => {
    const c = String(s).trim().split(/\s+/).map(Number);
    return c.length >= 3 && c.every((v) => !Number.isNaN(v)) ? c.slice(0, 3) : null;
  };

  function couleursActives() {
    const p = PALETTES[reglages.palette];
    if (p) {
      const r = {};
      for (const k in p) r[k] = hexVersRvb(p[k]);
      return r;
    }
    // Palette personnalisée, construite à partir des deux couleurs choisies
    const c1 = reglages.couleur1;
    const c2 = reglages.couleur2;
    const milieu = melange(c1, c2, 0.5);
    const bas = plus(fois(milieu, 0.10), [0.012, 0.02, 0.04]);
    return {
      c1, c2,
      c3: melange(milieu, [1, 1, 1], 0.25),
      haut: plus(fois(c2, 0.025), [0.008, 0.012, 0.03]),
      bas,
      mont1: fois(bas, 0.7),
      mont2: fois(bas, 0.28)
    };
  }

  // ---------------------------------------------------------------- Fond WebGL

  const VERTEX = `
    attribute vec2 aPos;
    void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
  `;

  const FRAGMENT = `
    precision highp float;
    uniform vec2 uRes;
    uniform float uTemps;
    uniform vec3 uC1, uC2, uC3, uHaut, uBas, uMont1, uMont2;
    uniform float uIntensite, uEtoiles, uMontagnes;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float bruit(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                 mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }

    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
      for (int i = 0; i < 5; i++) {
        v += a * bruit(p);
        p = r * p * 2.03 + 1.7;
        a *= 0.5;
      }
      return v;
    }

    // Relief montagneux (bruit « crêté »)
    float crete(float x, float graine) {
      float v = 0.0, a = 0.5, f = 1.0;
      for (int i = 0; i < 6; i++) {
        float n = bruit(vec2(x * f + graine, graine * 0.37));
        v += a * (1.0 - abs(n * 2.0 - 1.0));
        f *= 2.1;
        a *= 0.47;
      }
      return v;
    }

    // Un rideau d'aurore : bord inférieur net et lumineux, fondu vers le haut, rayons verticaux
    vec3 rideau(vec2 uv, float t, float graine, float base, vec3 cBas, vec3 cHaut) {
      float x = uv.x;
      float ond = fbm(vec2(x * 0.8 + graine, t * 0.05 + graine));
      float bord = base + (ond - 0.5) * 0.45 + 0.04 * sin(x * 2.3 + t * 0.25 + graine * 5.0);
      float d = uv.y - bord;
      float bas = smoothstep(-0.012, 0.03, d);
      float haut = exp(-max(d, 0.0) * 5.5);
      float rayons = fbm(vec2(x * 22.0 + ond * 10.0 - t * 0.1, graine + t * 0.05));
      rayons = 0.15 + 2.2 * rayons * rayons;
      float scint = 0.7 + 0.3 * sin(x * 5.0 - t * 0.6 + graine * 2.0);
      float masque = bas * haut * rayons * scint;
      masque *= smoothstep(0.26, 0.62, fbm(vec2(x * 0.5 - t * 0.02, graine * 3.1)));
      return mix(cBas, cHaut, smoothstep(0.0, 0.32, d)) * masque;
    }

    float etoiles(vec2 fc, float t) {
      float s = 0.0;
      float echelle = uRes.y / 1080.0;
      for (int k = 0; k < 2; k++) {
        float taille = (k == 0) ? 26.0 : 47.0;
        float seuil = (k == 0) ? 0.90 : 0.82;
        vec2 p = fc / (taille * echelle);
        vec2 id = floor(p);
        vec2 f = fract(p) - 0.5;
        float h = hash(id + float(k) * 19.7);
        if (h > seuil) {
          vec2 dec = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.6;
          float d = length(f - dec);
          float r = mix(0.035, 0.075, hash(id + 11.3));
          float scint = 0.55 + 0.45 * sin(t * (0.8 + 2.5 * hash(id + 5.2)) + h * 50.0);
          s += smoothstep(r, 0.0, d) * scint * (0.5 + 0.5 * (h - seuil) / (1.0 - seuil));
        }
      }
      return s;
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / uRes.y;
      float y = gl_FragCoord.y / uRes.y;
      float t = uTemps;

      // Ciel
      vec3 col = mix(uBas, uHaut, smoothstep(0.0, 1.0, y));

      // Aurores (trois rideaux superposés)
      vec3 a = rideau(uv, t, 1.3, 0.52, uC1, uC3)
             + 0.75 * rideau(uv + vec2(3.7, 0.0), t * 0.85, 7.9, 0.66, uC2, uC3)
             + 0.35 * rideau(uv + vec2(-2.1, 0.0), t * 1.1, 13.4, 0.46, uC1, uC2);
      a *= uIntensite;
      float lumA = dot(a, vec3(0.299, 0.587, 0.114));

      // Étoiles, un peu masquées par les aurores
      if (uEtoiles > 0.5) {
        col += vec3(0.92, 0.95, 1.0) * etoiles(gl_FragCoord.xy, t) * smoothstep(0.22, 0.65, y) * (1.0 - clamp(lumA, 0.0, 1.0) * 0.6);
      }

      // Lueur diffuse dans le ciel
      float halo = exp(-pow((y - 0.45) * 2.4, 2.0)) * 0.06 * uIntensite;
      col += mix(uC1, uC2, 0.5 + 0.5 * sin(uv.x * 0.7 + t * 0.05)) * halo;
      col += a;

      // Montagnes : deux plans, reflet de l'aurore sur les crêtes, brume entre les deux
      if (uMontagnes > 0.5) {
        float px = 1.5 / uRes.y;
        float c1 = crete(uv.x * 1.4 + 3.0, 11.0);
        float h1 = 0.10 + 0.32 * c1 * c1;
        float m1 = smoothstep(h1 + px, h1 - px, y);
        vec3 cm1 = uMont1 + (uC1 * 0.025 + uC2 * 0.015) * uIntensite;
        cm1 += uC1 * 0.12 * uIntensite * exp(-(h1 - y) * 90.0);
        col = mix(col, cm1, m1);

        float brume = smoothstep(h1, 0.0, y) * 0.16;
        col = mix(col, uBas * 1.25 + uC2 * 0.02 * uIntensite, brume);

        float c2 = crete(uv.x * 2.3 + 5.0, 37.0);
        float h2 = 0.03 + 0.20 * c2 * c2;
        float m2 = smoothstep(h2 + px, h2 - px, y);
        col = mix(col, uMont2, m2);
      }

      // Douce saturation des hautes lumières, vignette, tramage anti-bandes
      col = 1.0 - exp(-col * 1.15);
      vec2 q = gl_FragCoord.xy / uRes - 0.5;
      col *= 1.0 - 0.32 * dot(q * vec2(1.0, 1.1), q * vec2(1.0, 1.1)) * 2.0;
      col += (hash(gl_FragCoord.xy + fract(t * 7.0)) - 0.5) / 255.0;

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const canvas = document.getElementById('ciel');
  let gl = null;
  let uni = {};

  function initWebGL() {
    gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) return false;
    const compiler = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error(gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = compiler(gl.VERTEX_SHADER, VERTEX);
    const fs = compiler(gl.FRAGMENT_SHADER, FRAGMENT);
    if (!vs || !fs) return false;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(prog));
      return false;
    }
    gl.useProgram(prog);

    // Un seul triangle qui couvre tout l'écran
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    for (const nom of ['uRes', 'uTemps', 'uC1', 'uC2', 'uC3', 'uHaut', 'uBas', 'uMont1', 'uMont2', 'uIntensite', 'uEtoiles', 'uMontagnes']) {
      uni[nom] = gl.getUniformLocation(prog, nom);
    }
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { uni = {}; initWebGL() && appliquer(); });
    return true;
  }

  function redimensionner() {
    if (!gl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let l = Math.round(window.innerWidth * dpr * reglages.qualite);
    let h = Math.round(window.innerHeight * dpr * reglages.qualite);
    const max = 2560;
    if (l > max) { h = Math.round(h * max / l); l = max; }
    if (canvas.width !== l || canvas.height !== h) {
      canvas.width = l;
      canvas.height = h;
      gl.viewport(0, 0, l, h);
    }
    gl.uniform2f(uni.uRes, l, h);
  }

  function envoyerCouleurs() {
    if (!gl) return;
    const c = couleursActives();
    gl.uniform3fv(uni.uC1, c.c1);
    gl.uniform3fv(uni.uC2, c.c2);
    gl.uniform3fv(uni.uC3, c.c3);
    gl.uniform3fv(uni.uHaut, c.haut);
    gl.uniform3fv(uni.uBas, c.bas);
    gl.uniform3fv(uni.uMont1, c.mont1);
    gl.uniform3fv(uni.uMont2, c.mont2);
    gl.uniform1f(uni.uIntensite, reglages.intensite);
    gl.uniform1f(uni.uEtoiles, reglages.etoiles ? 1 : 0);
    gl.uniform1f(uni.uMontagnes, reglages.montagnes ? 1 : 0);
  }

  let temps = 40;           // on démarre avec des aurores déjà formées
  let dernier = performance.now();
  let enPause = false;

  function dessiner() {
    if (!gl) return;
    gl.uniform1f(uni.uTemps, temps);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function boucle(maintenant) {
    requestAnimationFrame(boucle);
    if (enPause) { dernier = maintenant; return; }
    const dt = maintenant - dernier;
    if (dt < 1000 / reglages.fps - 2) return;
    dernier = maintenant;
    temps += Math.min(dt, 100) / 1000 * reglages.vitesse;
    dessiner();
  }

  // ---------------------------------------------------------------- Horloge

  const elEcran = document.getElementById('ecran');
  const elBloc = document.getElementById('bloc-heure');
  const elHeure = document.getElementById('heure');
  const elDate = document.getElementById('date');
  const elMessage = document.getElementById('message');
  const elIndice = document.getElementById('indice-texte');

  let signature = '';
  let cases = [];
  let elAmPm = null;

  function creerCase(parent) {
    const el = document.createElement('span');
    el.className = 'chiffre';
    const interieur = document.createElement('span');
    el.appendChild(interieur);
    parent.appendChild(el);
    return { el, interieur, val: null };
  }

  function majCase(c, val, anime) {
    if (c.val === val) return;
    if (c.val === null || !anime) {
      c.interieur.textContent = val;
      c.val = val;
      return;
    }
    const ancien = c.interieur;
    ancien.classList.remove('entrant');
    ancien.classList.add('sortant');
    ancien.addEventListener('animationend', () => ancien.remove(), { once: true });
    setTimeout(() => ancien.remove(), 1500); // filet de sécurité si l'animation ne se termine pas
    const neuf = document.createElement('span');
    neuf.className = 'entrant';
    neuf.textContent = val;
    c.el.appendChild(neuf);
    c.interieur = neuf;
    c.val = val;
  }

  function construireHeure(groupes, ampm) {
    elHeure.textContent = '';
    cases = [];
    elAmPm = null;
    groupes.forEach((g, i) => {
      if (i === 2) {
        const s = document.createElement('span');
        s.className = 'secondes';
        elHeure.appendChild(s);
        for (let k = 0; k < g.length; k++) cases.push(creerCase(s));
        return;
      }
      if (i === 1) {
        const dp = document.createElement('span');
        dp.className = 'deux-points';
        dp.textContent = ':';
        elHeure.appendChild(dp);
      }
      for (let k = 0; k < g.length; k++) cases.push(creerCase(elHeure));
    });
    if (ampm) {
      elAmPm = document.createElement('span');
      elAmPm.className = 'ampm';
      elHeure.appendChild(elAmPm);
    }
  }

  function locale() {
    if (reglages.langue === 'en') return 'en-US';
    if (reglages.langue === 'auto') return navigator.language || 'fr-FR';
    return 'fr-FR';
  }

  function majHorloge(anime) {
    const d = new Date();
    let h = d.getHours();
    let ampm = '';
    if (!reglages.format24h) {
      ampm = h < 12 ? 'AM' : 'PM';
      h = h % 12 || 12;
    }
    const groupes = [
      reglages.format24h ? String(h).padStart(2, '0') : String(h),
      String(d.getMinutes()).padStart(2, '0')
    ];
    if (reglages.secondes) groupes.push(String(d.getSeconds()).padStart(2, '0'));

    const sig = groupes.map((g) => g.length).join('-') + (ampm ? 'a' : '');
    if (sig !== signature) {
      construireHeure(groupes, !!ampm);
      signature = sig;
      anime = false;
    }
    const chiffres = groupes.join('');
    for (let i = 0; i < cases.length; i++) majCase(cases[i], chiffres[i], anime);
    if (elAmPm) elAmPm.textContent = ampm;

    let date = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
    date = date.charAt(0).toUpperCase() + date.slice(1);
    if (elDate.textContent !== date) elDate.textContent = date;
  }

  function tic() {
    majHorloge(true);
    setTimeout(tic, 1000 - (Date.now() % 1000) + 15);
  }

  // Anti-marquage (écrans OLED) : l'horloge se déplace de quelques pixels de temps en temps
  function deriver() {
    const r = () => (reglages.antimarquage ? Math.round((Math.random() * 2 - 1) * 14) : 0);
    elBloc.style.setProperty('--decalage-x', r() + 'px');
    elBloc.style.setProperty('--decalage-y', r() + 'px');
  }

  // ---------------------------------------------------------------- Application des réglages

  function appliquer() {
    const c = couleursActives();
    document.documentElement.style.setProperty('--lueur', c.c1.map((v) => Math.round(v * 255)).join(', '));
    elEcran.className = 'pos-' + (['haut', 'centre', 'basgauche'].includes(reglages.position) ? reglages.position : 'haut');
    elMessage.textContent = reglages.message || '';
    elIndice.textContent = reglages.langue === 'en' || (reglages.langue === 'auto' && !/^fr/i.test(navigator.language)) ? TEXTES.en : TEXTES.fr;
    document.body.classList.toggle('sans-indice', !reglages.indice);
    document.body.classList.toggle('sans-horloge', !reglages.horloge);
    signature = '';           // reconstruit l'horloge (format, secondes…)
    majHorloge(false);
    deriver();
    redimensionner();
    envoyerCouleurs();
    dessiner();
  }

  // Réglages venant de Wallpaper Engine
  window.wallpaperPropertyListener = {
    applyUserProperties(p) {
      if (p.palette) reglages.palette = p.palette.value;
      if (p.couleur1) reglages.couleur1 = lireCouleurWE(p.couleur1.value) || reglages.couleur1;
      if (p.couleur2) reglages.couleur2 = lireCouleurWE(p.couleur2.value) || reglages.couleur2;
      if (p.vitesse) reglages.vitesse = Number(p.vitesse.value) / 50;
      if (p.intensite) reglages.intensite = Number(p.intensite.value) / 60;
      if (p.etoiles) reglages.etoiles = !!p.etoiles.value;
      if (p.montagnes) reglages.montagnes = !!p.montagnes.value;
      if (p.position) reglages.position = p.position.value;
      if (p.format24h) reglages.format24h = !!p.format24h.value;
      if (p.secondes) reglages.secondes = !!p.secondes.value;
      if (p.langue) reglages.langue = p.langue.value;
      if (p.message) reglages.message = String(p.message.value || '');
      if (p.indice) reglages.indice = !!p.indice.value;
      if (p.antimarquage) reglages.antimarquage = !!p.antimarquage.value;
      if (p.qualite) reglages.qualite = Number(p.qualite.value) || 1;
      appliquer();
    },
    applyGeneralProperties(p) {
      if (p.fps) reglages.fps = Math.max(1, Number(p.fps) || 30);
    },
    setPaused(etat) {
      enPause = !!etat;
    }
  };

  // Réglages venant de l'adresse (utilisation dans un navigateur)
  const params = new URLSearchParams(location.search);
  const oui = (v) => ['1', 'true', 'oui', 'yes'].includes(String(v).toLowerCase());
  const lireHex = (v) => (/^#?[0-9a-f]{6}$/i.test(v) ? hexVersRvb('#' + v.replace('#', '')) : null);
  const depuisAdresse = {
    palette: (v) => v,
    couleur1: (v) => lireHex(v) || reglages.couleur1,
    couleur2: (v) => lireHex(v) || reglages.couleur2,
    vitesse: (v) => Number(v) / 50,
    intensite: (v) => Number(v) / 60,
    etoiles: oui, montagnes: oui, format24h: oui, secondes: oui, indice: oui, antimarquage: oui, horloge: oui,
    position: (v) => v,
    langue: (v) => v,
    message: (v) => v,
    qualite: (v) => Number(v) || 1,
    fps: (v) => Math.max(1, Number(v) || 30)
  };
  for (const [cle, lire] of Object.entries(depuisAdresse)) {
    if (params.has(cle)) reglages[cle] = lire(params.get(cle));
  }
  const apercu = params.has('apercu');
  if (params.has('t')) temps = Number(params.get('t')) || temps;

  // ---------------------------------------------------------------- Démarrage

  if (!initWebGL()) document.body.classList.add('sans-webgl');
  if (apercu) document.body.classList.add('apercu');
  window.addEventListener('resize', () => { redimensionner(); dessiner(); });

  appliquer();
  tic();
  setInterval(deriver, 75000);
  requestAnimationFrame(boucle);
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('pret')));
})();

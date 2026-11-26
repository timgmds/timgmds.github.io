// WebGL - Aassif Benassarou

import * as data from "./data.js";

/**
  Déclaration préalable du type de "callback".
  @typedef {function (VBO)} BufferBoundCallback
**/

let BufferBoundCallback; // jsdoc

/**
  VBO générique.
  Privilégier l'utilisation des classes filles :
  - ArrayBuffer,
  - ElementArrayBuffer.
**/

class VBO
{

  /**
    Construction d'un VBO générique.
    @param {WebGLRenderingContext} gl - Contexte WebGL
    @param {number} target - gl.ARRAY_BUFFER ou gl.ELEMENT_ARRAY_BUFFER
    @param {TypedArray|number} data - Tableau typé à charger dans le VBO (ou taille)
    @param {number} usage - Type d'utilisation (gl.STATIC_DRAW, etc.)
  **/

  constructor (gl, target = gl.ARRAY_BUFFER, data = 0, usage = gl.STATIC_DRAW)
  {
    this.target = target;

    this.id = gl.createBuffer ();
    this.gl = gl;

    gl.bindBuffer (this.target, this.id);
    gl.bufferData (this.target, data, usage);
    gl.bindBuffer (this.target, null);
  }

  /**
    Activation temporaire du VBO.
    @param {BufferBoundCallback} func - Fonction exécutée quand le VBO est actif
    @param {boolean} unbind - Désactiver le "buffer" après utilisation ?
  **/

  bind (func, unbind = true)
  {
    this.gl.bindBuffer (this.target, this.id);

    func (this); // Appel du "callback".

    if (unbind)
      this.gl.bindBuffer (this.target, null);
  }

};

/**
  Attribut de sommet.
  @typedef {{
    index: number,
    size: number,
    type: number,
    normalized: boolean,
    stride: number,
    offset: number,
    divisor: number
  }} VertexAttrib
  @property {number} index - Indice de l'attribut (optionnel)
  @property {number} size - Nombre de composantes (1, 2, 3 ou 4)
  @property {number} type - Type d'un attribut (gl.FLOAT, etc.)
  @property {boolean} normalized - Normalisation des valeurs ?
  @property {number} stride - Distance entre deux attributs consécutifs (en octets)
  @property {number} offset - Point de départ dans le VBO (en octets)
  @property {number} divisor - Diviseur d'instanciation (0 = non instancié)
**/

let VertexAttrib; // jsdoc

/**
  Activation des attributs de sommets.
  @param {WebGLRenderingContext} gl - Contexte WebGL
  @param {Array<VertexAttrib>} attribs[] - Tableau d'attributs
  @param {number} divisor - Diviseur d'instanciation par défaut
**/

function ATTRIBS (gl, attribs, divisor = 0)
{
  for (let i = 0; i < attribs.length; ++i)
  {
    let {index = i,
         size, type, normalized = false,
         stride = 0, offset = 0,
         divisor: d = divisor} = attribs [i];

    gl.enableVertexAttribArray (index);
    gl.vertexAttribPointer (index, size, type, normalized, stride, offset);
    gl.vertexAttribDivisor (index, d);
  }
};

/**
  Commande de dessin en mode direct.
  @typedef {Object} DirectDrawCommand
  @property {number} mode - Type de primitives à interpréter
  @property {number} first - Indice de départ
  @property {number} count - Nombre de sommets
**/

let DirectDrawCommand; // jsdoc

/**
  Tableau de sommets.
  @extends VBO
**/

class ArrayBuffer extends VBO
{

  /**
    Construction d'un VBO de type "Array Buffer".
    @param {WebGLRenderingContext} gl - Contexte WebGL
    @param {Float32Array|number} data - Données du VBO (tableau typé)
    @param {Array<Object>} attribs - Tableau d'attributs
    @param {number=} usage - Type d'utilisation (gl.STATIC_DRAW, etc.)
    @see ATTRIBS
  **/

  constructor (gl, data = 0, attribs = [], usage = gl.STATIC_DRAW)
  {
    super (gl, gl.ARRAY_BUFFER, data, usage);
    this.attribs = attribs;
  }

  /**
    Activation temporaire du VBO.
    @param {BufferBoundCallback} func - Fonction exécutée quand le VBO est actif
    @param {boolean=} unbind - Désactiver le "buffer" après utilisation ?
  **/

  bind (func, unbind = true)
  {
    super.bind (() => {
      // Activation et description des attributs.
      ATTRIBS (this.gl, this.attribs);
      // Appel du "callback".
      func (this);
    }, unbind);
  }

  /**
    Dessin du VBO en mode direct (gl.drawArrays).
    @param {DirectDrawCommand} cmd - Commande de dessin
    @see DirectDrawCommand
  **/

  draw ({mode, first = 0, count})
  {
    this.bind (() => this.gl.drawArrays (mode, first, count));
  }

};

/**
  Typage optimal d'un tableau d'indices.
  @param {WebGLRenderingContext} gl - Contexte WebGL
  @param {!Array<number>} e - Tableau d'indices
**/

function ELEMENTS (gl, e)
{
  const n = Math.max (...e);
  if (n < 256) return {data: data.UINT8  (e), type: gl.UNSIGNED_BYTE};
  else         return {data: data.UINT16 (e), type: gl.UNSIGNED_SHORT};
}

/**
  Commande de dessin en mode indexé (gl.drawElements).
  @typedef {Object} IndexedDrawCommand
  @property {number} mode - Type de primitives à interpréter
  @property {number} count - Nombre de sommets
  @property {number} offset - Point de départ (en octets)
**/

let IndexedDrawCommand; // jsdoc

/**
  Tableau d'indices.
  @extends VBO
**/

class ElementArrayBuffer extends VBO
{

  /**
    Construction d'un VBO de type "Element Array Buffer".
    @param {WebGLRenderingContext} gl - Contexte WebGL
    @param {TypedArray|number} data - Tableau typé d'indices (ou taille)
    @param {number} type - gl.UNSIGNED_BYTE | gl.UNSIGNED_SHORT | gl.UNSIGNED_INT
    @param {number} usage - Type d'utilisation (gl.STATIC_DRAW, etc.)
  **/

  constructor (gl, data, type, usage = gl.STATIC_DRAW)
  {
    super (gl, gl.ELEMENT_ARRAY_BUFFER, data, usage);
    this.type = type;
  }

  /**
    Dessin du VBO en mode indexé (gl.drawElements).
    Un VBO.ArrayBuffer doit préalablement été activé.
    @param {IndexedDrawCommand} cmd - Command de dessin
    @see IndexedDrawCommand
  **/

  draw ({mode, count, offset = 0})
  {
    this.bind (() => this.gl.drawElements (mode, count, this.type, offset));
  }

};

export {VBO, ATTRIBS, ArrayBuffer, ELEMENTS, ElementArrayBuffer};


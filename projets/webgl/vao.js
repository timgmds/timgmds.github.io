// WebGL - Aassif Benassarou

import * as vbo from "./vbo.js";

/**
  Déclaration préalable du type de callback.
  @typedef {function (VAO)} ArrayBoundCallback
**/

let ArrayBoundCallback; // jsdoc

/**
  VAO générique.
  Privilégier l'utilisation des classes filles :
  - DirectVAO : sommets seuls (gl.drawArrays),
  - IndexedVAO : sommets + indices (gl.drawElements).
**/

class VAO
{

  /**
    Construction d'un VAO générique.
    @param {WebGLRenderingContext} gl - Contexte WebGL
  **/

  constructor (gl)
  {
    // Création du VAO.
    this.array = gl.createVertexArray ();
    this.gl = gl;
  }

  /**
    Activation temporaire du VAO.
    @param {ArrayBoundCallback} func - Fonction exécutée quand le VAO est actif
  **/

  bind (func)
  {
    this.gl.bindVertexArray (this.array);
    func (this); // Appel du "callback".
    this.gl.bindVertexArray (null);
  }

}

/**
  Paramètres des sommets d'un VAO.
  @typedef {Object} VertexParams
  @property {Float32Array} data - Données du VBO (tableau typé)
  @property {Object[]} attribs - Description des attributs du VBO
  @property {number=} usage - Type d'utilisation (gl.STATIC_DRAW, etc.)
**/

let VertexParams; // jsdoc

/**
  Commande de dessin en mode direct (gl.drawArrays).
  @typedef {Object} DirectDrawCommand
  @property {number} mode - Type de primitives à interpréter
  @property {number} first - Indice de départ
  @property {number} count - Nombre de sommets
  @property {number} primcount - Nombre d'instances
**/

let DirectDrawCommand; // jsdoc

/**
  VAO direct.
  @extends VAO
**/

class DirectVAO extends VAO
{

  /**
    Construction d'un VAO direct.
    @param {WebGLRenderingContext} gl - Contexte WebGL
    @param {VertexParams} v - Paramètres du tableau de sommets
    @see VAO
    @see VertexParams
    @see vbo.ATTRIBS
  **/

  constructor (gl, v)
  {
    super (gl);

    // Création du VBO de type "Array Buffer".
    this.vertices = new vbo.ArrayBuffer (gl, v.data, v.attribs, v.usage);

    // Activation et description des attributs.
    super.bind (() => {
      this.vertices.bind (() => {}, false);
    });
  }

  /**
    Dessin du VAO en mode direct (gl.drawArrays).
    @param {DirectDrawCommand} cmd - Commande de dessin
  **/

  draw ({mode, first = 0, count, primcount = 1})
  {
    this.bind (() => this.gl.drawArraysInstanced (mode, first, count, primcount));
  }

}

class DirectDraw
{

  /**
    Construction d'un VAO direct avec commande de rendu.
    @param {WebGLRenderingContext} gl - Contexte WebGL
    @param {VertexParams} v - Paramètres du tableau de sommets
    @param {DirectDrawCommand} cmd - Commande de dessin
    @see DirectVAO
    @see VertexParams
    @see DirectDrawCommand
    @see vbo.ATTRIBS
  **/

  constructor (gl, v, cmd)
  {
    this.vao = new DirectVAO (gl, v);
    this.cmd = {first: 0, ...cmd};
  }

  /**
    Dessin du VAO en mode direct (gl.drawArrays).
    @param {number=} primcount - Nombre d'instances
  **/

  draw (primcount = 1)
  {
    this.vao.draw ({...this.cmd, primcount});
  }

}

/**
  @typedef {Object} ElementParams
  @property {TypedArray} data - Tableau typé d'indices
  @property {number} type - gl.UNSIGNED_BYTE | gl.UNSIGNED_SHORT | gl.UNSIGNED_INT
  @property {number} usage - Type d'utilisation (gl.STATIC_DRAW, etc.)
**/

let ElementParams; // jsdoc

/**
  Commande de dessin en mode indexé (gl.drawElements).
  @typedef {Object} IndexedDrawCommand
  @property {number} mode - Type de primitives à interpréter
  @property {number} count - Nombre de sommets
  @property {number} offset - Point de départ (en octets)
  @property {number} primcount - Nombre d'instances
**/

let IndexedDrawCommand; // jsdoc

/**
  VAO indexé.
  @extends VAO
**/

class IndexedVAO extends VAO
{

  /**
    Construction d'un VAO indexé.
    @param {WebGLRenderingContext} gl - Contexte WebGL
    @param {VertexParams} v - Paramètres du tableau de sommets
    @param {ElementParams} e - Paramètres du tableau d'indices
    @see VAO
    @see VertexParams
    @see ElementParams
    @see vbo.ATTRIBS
  **/

  constructor (gl, v, e)
  {
    super (gl);

    // Création des VBO.
    this.vertices = new vbo.ArrayBuffer (gl, v.data, v.attribs, v.usage);
    this.elements = new vbo.ElementArrayBuffer (gl, e.data, e.type, e.usage);

    // Activation et description des attributs.
    super.bind (() => {
      this.vertices.bind (() => {}, false);
      this.elements.bind (() => {}, false);
    });
  }

  /**
    Dessin du VAO en mode indexé (gl.drawElements).
    @param {IndexedDrawCommand} cmd - Commande de dessin
  **/

  draw ({mode, count, offset = 0, primcount = 1})
  {
    this.bind (() => this.gl.drawElementsInstanced (mode, count, this.elements.type, offset, primcount));
  }

}

class IndexedDraw
{

  /**
    Construction d'un VAO indexé avec commande de rendu.
    @param {WebGLRenderingContext} gl - Contexte WebGL
    @param {VertexParams} v - Paramètres du tableau de sommets
    @param {ElementParams} e - Paramètres du tableau d'indices
    @param {IndexedDrawCommand} cmd - Commande de dessin
    @see IndexedVAO
    @see VertexParams
    @see ElementParams
    @see IndexedDrawCommand
    @see vbo.ATTRIBS
  **/

  constructor (gl, v, e, cmd)
  {
    this.vao = new IndexedVAO (gl, v, e);
    this.cmd = {offset: 0, ...cmd};
  }

  /**
    Dessin du VAO en mode indexé (gl.drawElements).
    @param {number=} primcount - Nombre d'instances
  **/

  draw (primcount = 1)
  {
    this.vao.draw ({primcount, ...this.cmd});
  }

}

export {
  VAO,
  DirectVAO, DirectDraw,
  IndexedVAO, IndexedDraw
};


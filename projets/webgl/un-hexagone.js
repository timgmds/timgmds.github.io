// WebGL - TP nº 2 : un hexagone

import * as matrix  from "gl.js/matrix.js";
import ColoringBook from "gl.js/program/coloring-book.js";
import Polygone     from "./polygone.js";

class UnHexagone
{
  constructor (id)
  {
    const canvas = document.getElementById (id);
    const gl = canvas.getContext ('webgl2');
    gl.viewport (0, 0, canvas.width, canvas.height);
    gl.clearColor (0, 1, 0, 1);

    // Projection : coordonnées en pixels, origine en bas à gauche.
    const P = matrix.ORTHO (0, canvas.width, 0, canvas.height, -1, +1);
    this.program = new ColoringBook (gl, P);
    this.hexagone = new Polygone (gl, 6, 200);
    this.gl = gl;

    this.animate ();
  }

  animate ()
  {
    this.gl.clear (this.gl.COLOR_BUFFER_BIT);

    this.program.use (p => {
      p.setModelView (matrix.TRANSLATION (300, 300, 0));
      p.setColor ([1, 1, 1, 1]);
      this.hexagone.draw ();
    });

    requestAnimationFrame (() => this.animate ());
  }
}

export default UnHexagone;

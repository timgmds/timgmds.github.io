// WebGL - TP nº 2 : trois étoiles

import * as matrix  from "gl.js/matrix.js";
import ColoringBook from "gl.js/program/coloring-book.js";
import Etoile       from "./etoile.js";

class TroisEtoiles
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

    this.etoiles = [
      {etoile: new Etoile (gl, 5, 75, 150), p: [150, 300]},
      {etoile: new Etoile (gl, 5, 50, 100), p: [450, 150]},
      {etoile: new Etoile (gl, 5, 25,  50), p: [450, 450]}
    ];

    this.echelle = 1;
    this.gl = gl;

    window.addEventListener ('keydown', e => this.clavier (e));

    this.animate ();
  }

  // Gestionnaire clavier : '+' double, '-' divise par deux les dimensions.
  clavier (e)
  {
    switch (e.key)
    {
      case '+': this.echelle *= 2; break;
      case '-': this.echelle /= 2; break;
      default: return;
    }
    e.preventDefault ();
  }

  animate ()
  {
    this.gl.clear (this.gl.COLOR_BUFFER_BIT);

    const s = this.echelle;
    this.program.use (p => {
      p.setColor ([1, 1, 1, 1]);
      for (const {etoile, p: [x, y]} of this.etoiles)
      {
        // Mise à l'échelle autour du centre puis translation en (x, y).
        p.setModelView ([
          [s, 0, 0, 0],
          [0, s, 0, 0],
          [0, 0, 1, 0],
          [x, y, 0, 1]
        ]);
        etoile.draw ();
      }
    });

    requestAnimationFrame (() => this.animate ());
  }
}

export default TroisEtoiles;

// WebGL - TP nº 2 : étoile à n branches

import * as data from "gl.js/data.js";
import * as vao  from "gl.js/vao.js";

class Etoile extends vao.DirectDraw
{
  constructor (gl, n, r1, r2)
  {
    const v = data.FLOAT32 (Etoile.VERTICES (n, r1, r2));
    const a = {size: 2, type: gl.FLOAT};
    const cmd = {mode: gl.TRIANGLE_FAN, first: 0, count: 2 * n + 2};
    super (gl, {data: v, attribs: [a]}, cmd);
  }
};

// Centre + 2n+1 sommets alternant rayon extérieur (r2) et intérieur (r1),
// première branche orientée vers le haut.
Etoile.VERTICES = (n, r1, r2) => [
  [0, 0],
  ...data.RANGE (0, 2 * n + 1, k => {
    const r = (k % 2) ? r1 : r2;
    const t = Math.PI / 2 + Math.PI * k / n;
    return [r * Math.cos (t), r * Math.sin (t)];
  })
];

export default Etoile;

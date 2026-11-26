// WebGL - TP nº 2 : polygone régulier à n côtés

import * as data from "gl.js/data.js";
import * as vao  from "gl.js/vao.js";

class Polygone extends vao.DirectDraw
{
  constructor (gl, n, r)
  {
    const v = data.FLOAT32 (Polygone.VERTICES (n, r));
    const a = {size: 2, type: gl.FLOAT};
    const cmd = {mode: gl.TRIANGLE_FAN, first: 0, count: n + 2};
    super (gl, {data: v, attribs: [a]}, cmd);
  }
};

// Centre + n+1 sommets (le premier est répété pour fermer l'éventail).
Polygone.VERTICES = (n, r) => [
  [0, 0],
  ...data.RANGE (0, n + 1, k => {
    const t = 2 * Math.PI * k / n;
    return [r * Math.cos (t), r * Math.sin (t)];
  })
];

export default Polygone;

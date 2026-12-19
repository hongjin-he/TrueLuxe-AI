// Perceptual hash (pHash, DCT-based) shared by the browser app and the Node evaluation scripts.
// Input: 32x32 grayscale pixels (Float32Array or Array, length 1024, values 0..255).
const N = 32;
const COS = (() => {
  const t = new Float64Array(N * N);
  for (let k = 0; k < N; k++) for (let n = 0; n < N; n++) t[k * N + n] = Math.cos((Math.PI / N) * (n + 0.5) * k);
  return t;
})();

export function phashFromGray32(g) {
  // 2D DCT-II, keep the top-left 8x8 block
  const rows = new Float64Array(N * 8);
  for (let y = 0; y < N; y++) for (let k = 0; k < 8; k++) {
    let s = 0; for (let x = 0; x < N; x++) s += g[y * N + x] * COS[k * N + x];
    rows[y * 8 + k] = s;
  }
  const c = new Float64Array(64);
  for (let k = 0; k < 8; k++) for (let j = 0; j < 8; j++) {
    let s = 0; for (let y = 0; y < N; y++) s += rows[y * 8 + j] * COS[k * N + y];
    c[k * 8 + j] = s;
  }
  const ac = Array.from(c).slice(1);
  const med = ac.slice().sort((a, b) => a - b)[Math.floor(ac.length / 2)];
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    let nib = 0;
    for (let b = 0; b < 4; b++) nib = (nib << 1) | (c[i + b] > med ? 1 : 0);
    hex += nib.toString(16);
  }
  return hex;
}

const POP = Array.from({ length: 16 }, (_, i) => ((i >> 3) & 1) + ((i >> 2) & 1) + ((i >> 1) & 1) + (i & 1));
export function hamming(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += POP[parseInt(a[i], 16) ^ parseInt(b[i], 16)];
  return d;
}

// Sharpness: variance of the Laplacian on a grayscale image (w x h).
export function laplacianVar(g, w, h) {
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    s += v; s2 += v * v; n++;
  }
  const m = s / n; return s2 / n - m * m;
}

export function cosine(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

// Bounding box of the content inside a uniform border (screenshots, letterboxing).
// rgba: Uint8(Clamped)Array of w*h*4. Returns {x, y, w, h}.
export function trimBox(rgba, w, h, tol = 14) {
  const px = (x, y) => { const i = 4 * (y * w + x); return [rgba[i], rgba[i + 1], rgba[i + 2]]; };
  const bg = px(0, 0);
  const diff = (x, y) => { const p = px(x, y); return Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > tol * 3; };
  const rowHas = (y) => { let n = 0; for (let x = 0; x < w; x++) if (diff(x, y)) n++; return n > w * 0.02; };
  const colHas = (x, y0, y1) => { let n = 0; for (let y = y0; y <= y1; y++) if (diff(x, y)) n++; return n > (y1 - y0 + 1) * 0.02; };
  let y0 = 0, y1 = h - 1, x0 = 0, x1 = w - 1;
  while (y0 < y1 && !rowHas(y0)) y0++;
  while (y1 > y0 && !rowHas(y1)) y1--;
  while (x0 < x1 && !colHas(x0, y0, y1)) x0++;
  while (x1 > x0 && !colHas(x1, y0, y1)) x1--;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Crop boxes (fractions) used for the gallery index and for queries. Shared so that the browser
// and the evaluation build exactly the same variants.
export const GALLERY_CROPS = [[0, 0, 1, 1], [0.1, 0.1, 0.8, 0.8],
  ...[0, 0.2, 0.4].flatMap((y) => [0, 0.2, 0.4].map((x) => [x, y, 0.6, 0.6]))];
export const QUERY_CROPS = [[0, 0, 1, 1], [0.15, 0.15, 0.7, 0.7]];

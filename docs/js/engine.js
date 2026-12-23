// In-browser inference: CLIP image embeddings, pHash, photo-quality gate, view coverage,
// stolen-photo search and the experimental detail score. Nothing leaves the device.
import { phashFromGray32, hamming, laplacianVar, cosine, trimBox, QUERY_CROPS } from './phash.js?v=20261224a';

const TF_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
const MODEL = 'Xenova/clip-vit-base-patch32';
const base = new URL('..', import.meta.url).href;
const V = '?v=20261224a';

let T, processor, vision, prompts, gallery, galleryEmb, detail;

export async function loadAssets() {
  const j = (p) => fetch(base + p + V).then((r) => r.json());
  [prompts, gallery, detail] = await Promise.all([j('model/prompts.json'), j('model/gallery.json'), j('model/detail_model.json')]);
  const buf = new Int8Array(await (await fetch(base + 'model/gallery_emb.bin' + V)).arrayBuffer());
  const K = gallery.crops;
  galleryEmb = gallery.items.map((it, i) => it.scales.map((sc, k) => Float32Array.from(buf.subarray((i * K + k) * 512, (i * K + k + 1) * 512), (v) => v * sc)));
  return { gallery: gallery.items.length, detail };
}

export async function loadModel(onProgress) {
  T = await import(TF_URL);
  T.env.allowLocalModels = false;
  const opts = { dtype: 'q8', progress_callback: onProgress };
  try {
    processor = await T.AutoProcessor.from_pretrained(MODEL);
    vision = await T.CLIPVisionModelWithProjection.from_pretrained(MODEL, opts);
  } catch (e) {
    T.env.remoteHost = 'https://hf-mirror.com/'; // fallback mirror (mainland China)
    processor = await T.AutoProcessor.from_pretrained(MODEL);
    vision = await T.CLIPVisionModelWithProjection.from_pretrained(MODEL, opts);
  }
}

export function fileToImage(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = typeof file === 'string' ? file : URL.createObjectURL(file);
  });
}

function canvasOf(img, maxSide) {
  const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

function sub(c, x, y, w, h) {
  const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(w)); t.height = Math.max(1, Math.round(h));
  t.getContext('2d').drawImage(c, x, y, w, h, 0, 0, t.width, t.height);
  return t;
}
function trimmed(c) {
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
  const b = trimBox(d, c.width, c.height);
  if (b.w < 16 || b.h < 16 || (b.w === c.width && b.h === c.height)) return c;
  return sub(c, b.x, b.y, b.w, b.h);
}

function gray(c, w, h) {
  const t = document.createElement('canvas'); t.width = w; t.height = h;
  const x = t.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data; const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.2126 * d[4 * i] + 0.7152 * d[4 * i + 1] + 0.0722 * d[4 * i + 2];
  return g;
}

async function embedCanvas(c) {
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const img = await T.RawImage.fromBlob(blob);
  const { image_embeds } = await vision(await processor(img));
  const v = Float32Array.from(image_embeds.data); const n = Math.hypot(...v);
  return v.map((x) => x / n);
}

function zeroShot(emb, group) {
  const keys = Object.keys(group);
  const logits = keys.map((k) => 100 * cosine(emb, group[k].emb));
  const m = Math.max(...logits); const e = logits.map((l) => Math.exp(l - m)); const s = e.reduce((a, b) => a + b, 0);
  const p = Object.fromEntries(keys.map((k, i) => [k, e[i] / s]));
  const top = keys[e.indexOf(Math.max(...e))];
  return { top, p };
}

export const QUALITY = { minSide: 300, minSharp: 60, minMean: 35, maxMean: 247 };

export async function analyse(img) {
  const t0 = performance.now();
  const big = canvasOf(img, 1024);
  // quality gate
  const g256 = gray(big, 256, Math.max(1, Math.round(256 * big.height / big.width)));
  const sharp = laplacianVar(g256, 256, Math.round(256 * big.height / big.width));
  const mean = g256.reduce((a, b) => a + b, 0) / g256.length;
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const quality = { side, sharp: Math.round(sharp), mean: Math.round(mean),
    ok: side >= QUALITY.minSide && sharp >= QUALITY.minSharp && mean >= QUALITY.minMean && mean <= QUALITY.maxMean };
  quality.issues = [side < QUALITY.minSide && 'low_res', sharp < QUALITY.minSharp && 'blurry', mean < QUALITY.minMean && 'dark', mean > QUALITY.maxMean && 'overexposed'].filter(Boolean);
  // pHash + embeddings of the query variants (whole, content inside borders, centre 70%)
  const trim = trimmed(big);
  const phash = phashFromGray32(gray(trim, 32, 32)), phash2 = phashFromGray32(gray(big, 32, 32));
  const t1 = performance.now();
  const emb = await embedCanvas(big);
  const [fx, fy, fw, fh] = QUERY_CROPS[1];
  // the trimmed view is only embedded when trimming changed the image (otherwise it equals the whole view)
  const qembs = [emb, trim === big ? emb : await embedCanvas(trim), await embedCanvas(sub(trim, fx * trim.width, fy * trim.height, fw * trim.width, fh * trim.height))];
  const t2 = performance.now();
  const view = zeroShot(emb, prompts.groups.view);
  const scene = zeroShot(emb, prompts.groups.scene);
  // stolen-photo search
  let bh = 99, bhi = -1;
  const per = new Float32Array(galleryEmb.length).fill(-2);
  for (let i = 0; i < galleryEmb.length; i++) {
    const it = gallery.items[i];
    for (const gh of [it.phash, it.phashFlip]) for (const qh of [phash, phash2]) { const h = hamming(qh, gh); if (h < bh) { bh = h; bhi = i; } }
    for (const ge of galleryEmb[i]) for (const qe of qembs) { const c = cosine(qe, ge); if (c > per[i]) per[i] = c; }
  }
  let bci = 0; for (let i = 1; i < per.length; i++) if (per[i] > per[bci]) bci = i;
  let second = -2; for (let i = 0; i < per.length; i++) if (i !== bci && per[i] > second) second = per[i];
  const bc = per[bci], margin = bc - second;
  const th = gallery.thresholds;
  const clipHit = bc >= th.clip || (bc >= th.clip2 && margin >= th.margin);
  const hit = bh <= th.phash ? { by: 'pHash', idx: bhi } : clipHit ? { by: 'CLIP', idx: bci } : null;
  const stolen = { hit: !!hit, by: hit?.by, cos: +bc.toFixed(3), margin: +margin.toFixed(3), ham: bh,
    match: hit ? gallery.items[hit.idx] : null, nearest: gallery.items[bci] };
  // experimental detail score (never auto-decides; see detail_model.json policy)
  let z = detail.intercept; for (let i = 0; i < 512; i++) z += detail.coef[i] * emb[i];
  const t3 = performance.now();
  return { quality, phash, view: view.top, viewP: view.p, scene: scene.top, sceneP: scene.p[scene.top], stolen,
    detail: { z: +z.toFixed(3), p: +(1 / (1 + Math.exp(-z))).toFixed(3) },
    ms: { hash: Math.round(t1 - t0), embed: Math.round(t2 - t1), search: Math.round(t3 - t2), total: Math.round(t3 - t0) } };
}

export function thumb(img, side = 320) {
  return canvasOf(img, side).toDataURL('image/jpeg', 0.72);
}

export const galleryBase = base + 'gallery/';

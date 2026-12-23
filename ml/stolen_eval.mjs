// Stolen-photo (reverse image search) evaluation + browser gallery export.
//
// Setting: a fraudster lists an item using a photo that already exists online (brand site, someone
// else's listing) after editing it: crop, recompress, screenshot, mirror, watermark, colour shift.
// We index de-duplicated "web" images, edit some of them, and check whether we find the source.
// Photos that were never indexed are the negatives: they must NOT be flagged as stolen.
//
// Usage: node ml/stolen_eval.mjs <dataset_root> <feats.jsonl> <samples.json> <docs_dir>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { loadClip, gray32 } from './embed.mjs';
import { phashFromGray32, hamming, cosine, trimBox, GALLERY_CROPS, QUERY_CROPS } from '../docs/js/phash.js';

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
export const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const svgText = (w, h, text) => Buffer.from(
  `<svg width="${w}" height="${h}"><text x="${w * 0.08}" y="${h * 0.9}" font-size="${Math.round(h / 12)}" font-family="Arial" fill="white" fill-opacity="0.75" stroke="black" stroke-opacity="0.4">${text}</text></svg>`);

async function base(buf) { return sharp(buf).rotate().removeAlpha(); }

export const TRANSFORMS = {
  crop80: async (b) => { const m = await (await base(b)).metadata(); const w = Math.round(m.width * 0.8), h = Math.round(m.height * 0.8);
    return (await base(b)).extract({ left: Math.round((m.width - w) / 2), top: Math.round((m.height - h) / 2), width: w, height: h }).jpeg({ quality: 85 }).toBuffer(); },
  crop60: async (b) => { const m = await (await base(b)).metadata(); const w = Math.round(m.width * 0.6), h = Math.round(m.height * 0.6);
    return (await base(b)).extract({ left: Math.round((m.width - w) * 0.25), top: Math.round((m.height - h) * 0.6), width: w, height: h }).jpeg({ quality: 85 }).toBuffer(); },
  jpeg20: async (b) => { const m = await (await base(b)).metadata(); return (await base(b)).resize(Math.max(64, Math.round(m.width / 2))).jpeg({ quality: 20 }).toBuffer(); },
  mirror: async (b) => (await base(b)).flop().jpeg({ quality: 85 }).toBuffer(),
  screenshot: async (b) => { const img = await (await base(b)).resize(1080).jpeg().toBuffer(); const m = await sharp(img).metadata();
    return sharp({ create: { width: 1170, height: m.height + 900, channels: 3, background: '#f4f4f4' } })
      .composite([{ input: img, left: 45, top: 420 }, { input: svgText(1170, 300, '¥ 6,800  包邮  95新'), left: 0, top: m.height + 480 }]).jpeg({ quality: 80 }).toBuffer(); },
  watermark: async (b) => { const m = await (await base(b)).metadata(); return (await base(b)).composite([{ input: svgText(m.width, m.height, '@luxury_seller_88') }]).jpeg({ quality: 85 }).toBuffer(); },
  color_rotate: async (b) => (await base(b)).modulate({ brightness: 1.15, saturation: 0.7 }).rotate(4, { background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer(),
  combo: async (b) => TRANSFORMS.watermark(await TRANSFORMS.jpeg20(await TRANSFORMS.crop80(b))),
};
const NEG_TRANSFORMS = ['crop80', 'jpeg20'];

async function cropFrac(buf, [fx, fy, fw, fh]) {
  const m = await sharp(buf).metadata();
  const box = { left: Math.round(fx * m.width), top: Math.round(fy * m.height), width: Math.max(8, Math.round(fw * m.width)), height: Math.max(8, Math.round(fh * m.height)) };
  box.width = Math.min(box.width, m.width - box.left); box.height = Math.min(box.height, m.height - box.top);
  return sharp(buf).extract(box).png().toBuffer();
}
// same as the browser: at most 1024 px on the long side before anything else
export async function norm(buf) { return sharp(buf).rotate().removeAlpha().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 1 }).toBuffer(); }
async function trimmed(buf) {
  const { data, info } = await sharp(buf).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  const b = trimBox(data, info.width, info.height);
  if (b.w < 16 || b.h < 16 || (b.w === info.width && b.h === info.height)) return buf;
  return sharp(buf).extract({ left: b.x, top: b.y, width: b.w, height: b.h }).png().toBuffer();
}
// query: whole image, content inside uniform borders, centre 70% (all embedded; best match wins)
export async function queryFeatures(buf, embed) {
  const n = await norm(buf); const t = await trimmed(n);
  const e0 = await embed(n);
  const embs = [e0, t === n ? e0 : await embed(t), await embed(await cropFrac(t, QUERY_CROPS[1]))];
  return { phash: phashFromGray32(await gray32(t)), phash2: phashFromGray32(await gray32(n)), embs };
}

function search(q, gallery) {
  let bestH = 99, bestHi = -1;
  const per = new Float32Array(gallery.length).fill(-2);
  for (let i = 0; i < gallery.length; i++) {
    for (const gh of [gallery[i].phash, gallery[i].phashFlip]) for (const qh of [q.phash, q.phash2]) {
      const h = hamming(qh, gh); if (h < bestH) { bestH = h; bestHi = i; } }
    for (const ge of gallery[i].embs) for (const qe of q.embs) { const c = cosine(qe, ge); if (c > per[i]) per[i] = c; }
  }
  let bestCi = 0; for (let i = 1; i < per.length; i++) if (per[i] > per[bestCi]) bestCi = i;
  let second = -2; for (let i = 0; i < per.length; i++) if (i !== bestCi && per[i] > second) second = per[i];
  return { bestH, bestHi, bestC: per[bestCi], bestCi, margin: per[bestCi] - second };
}

async function main() {
  const [root, feats, samplesPath, docs] = process.argv.slice(2);
  const samples = new Set(JSON.parse(fs.readFileSync(samplesPath)).holdout.map((s) => s.path));
  const recs = fs.readFileSync(feats, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => !samples.has(r.path));
  // de-duplicate: keep one representative per near-duplicate cluster
  const reps = [];
  for (const r of shuffle(recs.slice())) {
    if (!reps.some((s) => hamming(s.phash, r.phash) <= 6 || cosine(s.emb, r.emb) >= 0.95)) reps.push(r);
  }
  const nIdx = Math.round(reps.length * 0.7);
  const gallery = reps.slice(0, nIdx), unseen = reps.slice(nIdx);
  console.log('records', recs.length, 'unique', reps.length, 'gallery', gallery.length, 'unseen', unseen.length);

  const embed = await loadClip();
  // resumable cache: every computed feature is appended to disk, so an interrupted run picks up where it stopped
  const cacheFile = path.join(path.dirname(feats), 'stolen_cache.jsonl');
  const cache = new Map();
  if (fs.existsSync(cacheFile)) for (const l of fs.readFileSync(cacheFile, 'utf8').split('\n')) { if (l) { try { const o = JSON.parse(l); cache.set(o.k, o.v); } catch {} } }
  const cw = fs.createWriteStream(cacheFile, { flags: 'a' });
  const round = (e) => e.map((x) => +x.toFixed(5));
  const cached = async (k, fn) => { if (cache.has(k)) return cache.get(k); const v = await fn(); cw.write(JSON.stringify({ k, v }) + '\n'); cache.set(k, v); return v; };
  console.log('cache entries', cache.size);
  const featOfKey = (k, mk) => cached(k, async () => { const f = await queryFeatures(await mk(), embed); f.embs = f.embs.map(round); return f; });
  let gi = 0;
  for (const g of gallery) {
    const v = await cached('g|' + g.path, async () => {
      const buf = await norm(fs.readFileSync(path.join(root, g.path)));
      const embs = [];
      for (const c of GALLERY_CROPS) embs.push(round(await embed(await cropFrac(buf, c))));
      return { phashFlip: phashFromGray32(await gray32(await sharp(buf).flop().toBuffer())), embs };
    });
    g.phashFlip = v.phashFlip; g.embs = v.embs;
    if (++gi % 100 === 0) console.log('gallery', gi);
  }
  const pos = [], neg = [];
  const qPos = shuffle(gallery.slice()).slice(0, 160), qNeg = shuffle(unseen.slice()).slice(0, 200);
  let k = 0;
  for (const r of qPos) {
    const buf = fs.readFileSync(path.join(root, r.path));
    for (const [t, fn] of Object.entries(TRANSFORMS)) {
      const f = await featOfKey(`p|${r.path}|${t}`, () => fn(buf));
      pos.push({ t, src: gallery.indexOf(r), split: k % 2, ...search(f, gallery) });
    }
    if (++k % 20 === 0) console.log('pos', k);
  }
  k = 0;
  for (const r of qNeg) {
    const buf = fs.readFileSync(path.join(root, r.path));
    for (const t of NEG_TRANSFORMS) { const f = await featOfKey(`n|${r.path}|${t}`, () => TRANSFORMS[t](buf)); neg.push({ t, split: k % 2, ...search(f, gallery) }); }
    const f0 = await featOfKey(`n|${r.path}|original`, async () => buf); neg.push({ t: 'original', split: k % 2, ...search(f0, gallery) });
    if (++k % 50 === 0) console.log('neg', k);
  }

  // thresholds picked on split 0 negatives (target false-alarm rate <= 1%), evaluated on split 1
  const q = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const cal = neg.filter((n) => n.split === 0), test = neg.filter((n) => n.split === 1);
  const T = { clip: q(cal.map((n) => n.bestC), 0.99) + 1e-6, phash: Math.max(0, q(cal.map((n) => n.bestH), 0.01) - 1) };
  // second CLIP rule: a lower similarity is enough when the best match clearly beats the runner-up
  const calPos = pos.filter((p) => p.split === 0);
  let best = { tpr: -1 };
  for (let c2 = 0.80; c2 < T.clip; c2 += 0.005) for (let m = 0.0; m <= 0.10; m += 0.005) {
    const fa = cal.filter((n) => n.bestH > T.phash && n.bestC < T.clip && n.bestC >= c2 && n.margin >= m).length / cal.length;
    if (fa > 0.01) continue;
    const tpr = calPos.filter((p) => p.bestH <= T.phash || p.bestC >= T.clip || (p.bestC >= c2 && p.margin >= m)).length / calPos.length;
    if (tpr > best.tpr) best = { tpr, c2: +c2.toFixed(3), m: +m.toFixed(3) };
  }
  T.clip2 = best.c2; T.margin = best.m;
  const clipHit = (r) => r.bestC >= T.clip || (r.bestC >= T.clip2 && r.margin >= T.margin);
  const decide = {
    phash: (r) => r.bestH <= T.phash && r.bestHi,
    clip: (r) => clipHit(r) && r.bestCi,
    fused: (r) => (r.bestH <= T.phash ? r.bestHi : clipHit(r) ? r.bestCi : false),
  };
  const out = { thresholds: T, gallery_size: gallery.length, n_pos_queries: pos.filter((p) => p.split === 1).length,
    n_neg_queries: test.length, per_transform: {}, overall: {}, false_alarm_rate: {} };
  for (const [m, fn] of Object.entries(decide)) {
    const P = pos.filter((p) => p.split === 1);
    out.overall[m] = P.filter((p) => fn(p) === p.src).length / P.length;
    out.false_alarm_rate[m] = test.filter((n) => fn(n) !== false).length / test.length;
    for (const t of Object.keys(TRANSFORMS)) {
      const Pt = P.filter((p) => p.t === t);
      (out.per_transform[t] ||= {})[m] = Pt.filter((p) => fn(p) === p.src).length / Pt.length;
    }
  }
  console.log(JSON.stringify(out, null, 1));
  fs.mkdirSync(path.join(docs, 'results'), { recursive: true });
  fs.writeFileSync(path.join(docs, 'results', 'stolen_results.json'), JSON.stringify(out, null, 1));

  // browser gallery: int8 embeddings + pHash + 96px thumbnails (attribution: dataset path)
  fs.mkdirSync(path.join(docs, 'gallery'), { recursive: true });
  const items = [];
  for (let i = 0; i < gallery.length; i++) {
    const r = gallery[i];
    const thumb = `g${String(i).padStart(4, '0')}.webp`;
    await sharp(fs.readFileSync(path.join(root, r.path))).rotate().resize(128, 128, { fit: 'inside' }).webp({ quality: 60 }).toFile(path.join(docs, 'gallery', thumb));
    items.push({ id: i, src: `kaggle:prashanthgolla/fake-brand-data/${r.path}`, brand: r.brand, phash: r.phash, phashFlip: r.phashFlip, thumb });
  }
  const K = GALLERY_CROPS.length;
  const q8 = new Int8Array(gallery.length * K * 512);
  gallery.forEach((r, i) => { items[i].scales = r.embs.map((e, k) => { const sc = Math.max(...e.map(Math.abs)) / 127;
    e.forEach((v, j) => { q8[(i * K + k) * 512 + j] = Math.round(v / sc); }); return +sc.toPrecision(6); }); });
  fs.writeFileSync(path.join(docs, 'model', 'gallery_emb.bin'), Buffer.from(q8.buffer));
  fs.writeFileSync(path.join(docs, 'model', 'gallery.json'), JSON.stringify({ dim: 512, crops: K, thresholds: T, items }));
  console.log('gallery exported', items.length);
}
if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();

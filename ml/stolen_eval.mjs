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
import sharp from 'sharp';
import { loadClip, gray32 } from './embed.mjs';
import { phashFromGray32, hamming, cosine } from '../docs/js/phash.js';

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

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

function search(q, gallery) {
  let bestH = 99, bestHi = -1, bestC = -2, bestCi = -1;
  for (let i = 0; i < gallery.length; i++) {
    const h = hamming(q.phash, gallery[i].phash); if (h < bestH) { bestH = h; bestHi = i; }
    const c = cosine(q.emb, gallery[i].emb); if (c > bestC) { bestC = c; bestCi = i; }
  }
  return { bestH, bestHi, bestC, bestCi };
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
  const featOf = async (buf) => ({ phash: phashFromGray32(await gray32(buf)), emb: await embed(buf) });
  const pos = [], neg = [];
  const qPos = shuffle(gallery.slice()).slice(0, 160), qNeg = shuffle(unseen.slice()).slice(0, 200);
  let k = 0;
  for (const r of qPos) {
    const buf = fs.readFileSync(path.join(root, r.path));
    for (const [t, fn] of Object.entries(TRANSFORMS)) {
      const f = await featOf(await fn(buf));
      pos.push({ t, src: gallery.indexOf(r), split: k % 2, ...search(f, gallery) });
    }
    if (++k % 20 === 0) console.log('pos', k);
  }
  k = 0;
  for (const r of qNeg) {
    const buf = fs.readFileSync(path.join(root, r.path));
    for (const t of NEG_TRANSFORMS) { const f = await featOf(await TRANSFORMS[t](buf)); neg.push({ t, split: k % 2, ...search(f, gallery) }); }
    const f0 = await featOf(buf); neg.push({ t: 'original', split: k % 2, ...search(f0, gallery) });
    if (++k % 50 === 0) console.log('neg', k);
  }

  // thresholds picked on split 0 negatives (target false-alarm rate <= 1%), evaluated on split 1
  const q = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const cal = neg.filter((n) => n.split === 0), test = neg.filter((n) => n.split === 1);
  const T = { clip: q(cal.map((n) => n.bestC), 0.99) + 1e-6, phash: Math.max(0, q(cal.map((n) => n.bestH), 0.01) - 1) };
  const decide = {
    phash: (r) => r.bestH <= T.phash && r.bestHi,
    clip: (r) => r.bestC >= T.clip && r.bestCi,
    fused: (r) => (r.bestH <= T.phash ? r.bestHi : r.bestC >= T.clip ? r.bestCi : false),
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
    items.push({ id: i, src: `kaggle:prashanthgolla/fake-brand-data/${r.path}`, brand: r.brand, phash: r.phash, thumb });
  }
  const q8 = new Int8Array(gallery.length * 512);
  gallery.forEach((r, i) => { const mx = Math.max(...r.emb.map(Math.abs)); items[i].scale = +(mx / 127).toPrecision(6);
    r.emb.forEach((v, j) => { q8[i * 512 + j] = Math.round(v / items[i].scale); }); });
  fs.writeFileSync(path.join(docs, 'model', 'gallery_emb.bin'), Buffer.from(q8.buffer));
  fs.writeFileSync(path.join(docs, 'model', 'gallery.json'), JSON.stringify({ dim: 512, thresholds: T, items }));
  console.log('gallery exported', items.length);
}
main();

// How does stolen-photo detection behave as the web-image index grows?
//
// Thresholds stay fixed at the values shipped in the demo (docs/results/stolen_results.json).
// We search nested index sizes (25/50/75/100%), averaged over random subsets, and use every
// photo that was never indexed as a negative, not only the 200 used in stolen_eval.mjs.
// Photos used to choose the thresholds are left out of all numbers here.
//
// Usage: node ml/stolen_scale.mjs <dataset_root> <feats.jsonl> <samples.json> <docs_dir>
import fs from 'node:fs';
import path from 'node:path';
import { loadClip } from './embed.mjs';
import { shuffle, queryFeatures, TRANSFORMS } from './stolen_eval.mjs';
import { hamming, cosine } from '../docs/js/phash.js';

const [root, feats, samplesPath, docs] = process.argv.slice(2);
const NEG = ['original', 'crop80', 'jpeg20'];
const FRACS = [0.25, 0.5, 0.75, 1], REPS = 40;

// same order of random draws as stolen_eval.mjs, so the index and the splits are identical
const samples = new Set(JSON.parse(fs.readFileSync(samplesPath)).holdout.map((s) => s.path));
const recs = fs.readFileSync(feats, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => !samples.has(r.path));
const reps = [];
for (const r of shuffle(recs.slice())) if (!reps.some((s) => hamming(s.phash, r.phash) <= 6 || cosine(s.emb, r.emb) >= 0.95)) reps.push(r);
const nIdx = Math.round(reps.length * 0.7);
const gallery = reps.slice(0, nIdx), unseen = reps.slice(nIdx);
const qPos = shuffle(gallery.slice()).slice(0, 160), negOrder = shuffle(unseen.slice());

const cacheFile = path.join(path.dirname(feats), 'stolen_cache.jsonl');
const cache = new Map();
for (const l of fs.readFileSync(cacheFile, 'utf8').split('\n')) if (l) { try { const o = JSON.parse(l); cache.set(o.k, o.v); } catch {} }
const cw = fs.createWriteStream(cacheFile, { flags: 'a' });
let embed = null, computed = 0;
async function feat(key, r, t) {
  if (cache.has(key)) return cache.get(key);
  embed ||= await loadClip();
  const buf = fs.readFileSync(path.join(root, r.path));
  const f = await queryFeatures(t === 'original' ? buf : await TRANSFORMS[t](buf), embed);
  f.embs = f.embs.map((e) => e.map((x) => +x.toFixed(5)));
  cw.write(JSON.stringify({ k: key, v: f }) + '\n'); cache.set(key, f);
  if (++computed % 100 === 0) console.log('new features', computed);
  return f;
}
for (const g of gallery) { const v = cache.get('g|' + g.path); if (!v) throw new Error('run stolen_eval.mjs first'); g.phashFlip = v.phashFlip; g.embs = v.embs.map((e) => Float32Array.from(e)); }
const T = JSON.parse(fs.readFileSync(path.join(docs, 'results', 'stolen_results.json'))).thresholds;

// score of one query against every indexed image; subsets then only need a max over these
function scores(f) {
  const H = new Uint8Array(gallery.length), C = new Float32Array(gallery.length), qs = f.embs.map((e) => Float32Array.from(e));
  gallery.forEach((g, i) => {
    H[i] = Math.min(...[g.phash, g.phashFlip].flatMap((a) => [f.phash, f.phash2].map((b) => hamming(a, b))));
    let c = -2; for (const e of g.embs) for (const q of qs) { const x = cosine(q, e); if (x > c) c = x; } C[i] = c;
  });
  return { H, C };
}
function decide(s, ids) {
  let h = 99, hi = -1, c = -2, ci = -1, c2 = -2;
  for (const i of ids) { if (s.H[i] < h) { h = s.H[i]; hi = i; } if (s.C[i] > c) { c2 = c; c = s.C[i]; ci = i; } else if (s.C[i] > c2) c2 = s.C[i]; }
  if (h <= T.phash) return hi;
  return c >= T.clip || (c >= T.clip2 && c - c2 >= T.margin) ? ci : -1;
}

const pos = [], neg = [];
for (let k = 1; k < qPos.length; k += 2) for (const t of Object.keys(TRANSFORMS)) // odd k = test split
  pos.push({ src: gallery.indexOf(qPos[k]), ...scores(await feat(`p|${qPos[k].path}|${t}`, qPos[k], t)) });
for (let k = 0; k < negOrder.length; k++) {
  if (k < 200 && k % 2 === 0) continue; // calibration photos
  for (const t of NEG) neg.push({ photo: k, t, ...scores(await feat(`n|${negOrder[k].path}|${t}`, negOrder[k], t)) });
}
await new Promise((r) => cw.end(r));

const all = gallery.map((_, i) => i), photos = new Set(neg.map((n) => n.photo)).size;
const out = { thresholds: 'fixed, from stolen_results.json', n_neg_photos: photos, n_neg_queries: neg.length, n_pos_queries: pos.length, subsets_per_size: REPS, sizes: [] };
for (const f of FRACS) {
  const n = Math.round(gallery.length * f), R = f === 1 ? 1 : REPS;
  let hit = 0, np = 0, fa = 0; const byT = Object.fromEntries(NEG.map((t) => [t, 0]));
  for (let r = 0; r < R; r++) {
    const ids = f === 1 ? all : shuffle(all.slice()).slice(0, n), inIdx = new Set(ids);
    for (const p of pos) if (inIdx.has(p.src)) { np++; if (decide(p, ids) === p.src) hit++; }
    for (const q of neg) if (decide(q, ids) !== -1) { fa++; byT[q.t]++; }
  }
  out.sizes.push({ index_size: n, detection: hit / np, false_alarm: fa / (neg.length * R), false_alarms_per_run: fa / R,
    false_alarm_by_edit: Object.fromEntries(NEG.map((t) => [t, byT[t] / (photos * R)])) });
}
// photos behind the false alarms at full size: near-identical products or real mistakes?
out.false_alarm_examples = neg.map((q) => ({ q, m: decide(q, all) })).filter((x) => x.m !== -1)
  .map(({ q, m }) => ({ photo: negOrder[q.photo].path, edit: q.t, matched: gallery[m].path, clip: +q.C[m].toFixed(3), phash: q.H[m] }));
// Every flagged pair at full size was looked at by eye (ml/scale_review.csv). Pairs that are the same photo
// with another crop are correct finds that de-duplication missed, so those photos are not valid negatives.
const review = new Map(fs.readFileSync(new URL('./scale_review.csv', import.meta.url), 'utf8').trim().split('\n').slice(1).map((l) => { const [a, b, v] = l.split(','); return [a + '|' + b, v]; }));
for (const e of out.false_alarm_examples) e.verdict = review.get(e.photo + '|' + e.matched) || 'not_reviewed';
const same = new Set(out.false_alarm_examples.filter((e) => e.verdict === 'same_photo').map((e) => e.photo));
const wrong = out.false_alarm_examples.filter((e) => !same.has(e.photo));
out.after_review = { index_size: gallery.length, flagged_photos: new Set(out.false_alarm_examples.map((e) => e.photo)).size, same_photo: same.size,
  really_different: new Set(wrong.map((e) => e.photo)).size, n_neg_queries: neg.length - same.size * NEG.length, false_alarm: wrong.length / (neg.length - same.size * NEG.length) };
fs.writeFileSync(path.join(docs, 'results', 'stolen_scale.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ sizes: out.sizes, after_review: out.after_review }, null, 1));

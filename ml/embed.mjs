// Compute CLIP image embeddings (same quantized model the browser uses), pHash and file metadata
// for every image of a dataset folder laid out as <root>/<brand>_<label>/<file>.
// Usage: node ml/embed.mjs <dataset_root> <out.jsonl>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { AutoProcessor, CLIPVisionModelWithProjection, RawImage } from '@huggingface/transformers';
import { phashFromGray32 } from '../docs/js/phash.js';

export const MODEL_ID = 'Xenova/clip-vit-base-patch32';
export const DTYPE = 'q8';

export async function loadClip() {
  const processor = await AutoProcessor.from_pretrained(MODEL_ID);
  const model = await CLIPVisionModelWithProjection.from_pretrained(MODEL_ID, { dtype: DTYPE });
  return async (buf) => {
    const png = await sharp(buf).rotate().removeAlpha().png().toBuffer();
    const img = await RawImage.fromBlob(new Blob([png]));
    const inputs = await processor(img);
    const { image_embeds } = await model(inputs);
    const v = Array.from(image_embeds.data); const n = Math.hypot(...v);
    return v.map((x) => x / n);
  };
}

export async function gray32(buf) {
  const raw = await sharp(buf).rotate().removeAlpha().greyscale().resize(32, 32, { fit: 'fill' }).raw().toBuffer();
  return Float32Array.from(raw);
}

async function main() {
  const [root, out] = process.argv.slice(2);
  const embed = await loadClip();
  const dirs = fs.readdirSync(root).filter((d) => fs.statSync(path.join(root, d)).isDirectory()).sort();
  const ws = fs.createWriteStream(out);
  let n = 0; const t0 = Date.now();
  for (const d of dirs) {
    const [brand, label] = d.split('_');
    for (const f of fs.readdirSync(path.join(root, d)).sort()) {
      const p = path.join(root, d, f);
      try {
        const buf = fs.readFileSync(p);
        const meta = await sharp(buf).rotate().metadata();
        const rec = {
          path: path.relative(root, p), brand, label, w: meta.width, h: meta.height, bytes: buf.length,
          fmt: meta.format, phash: phashFromGray32(await gray32(buf)),
          emb: (await embed(buf)).map((x) => +x.toFixed(6)),
        };
        ws.write(JSON.stringify(rec) + '\n'); n++;
        if (n % 100 === 0) console.log(n, ((Date.now() - t0) / n).toFixed(0), 'ms/img');
      } catch (e) { console.error('skip', p, e.message); }
    }
  }
  ws.end(); console.log('done', n);
}
if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();

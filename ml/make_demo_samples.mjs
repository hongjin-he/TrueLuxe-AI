// Demo photos for the web app: two edited copies of indexed web images (stolen-photo cases)
// and a blurred copy of an own photo (quality gate). Usage: node ml/make_demo_samples.mjs <dataset_root> docs
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { TRANSFORMS } from './stolen_eval.mjs';

const [root, docs] = process.argv.slice(2);
const g = JSON.parse(fs.readFileSync(path.join(docs, 'model/gallery.json')));
const pick = g.items.filter((it) => it.brand === 'gucci' && it.src.includes('gucci_genuine')).slice(0, 2);
const rel = (it) => it.src.replace('kaggle:prashanthgolla/fake-brand-data/', '');
const out = path.join(docs, 'samples');
const a = await TRANSFORMS.screenshot(fs.readFileSync(path.join(root, rel(pick[0]))));
await sharp(a).resize(720).jpeg({ quality: 82 }).toFile(path.join(out, 'stolen1.jpg'));
const b = await TRANSFORMS.combo(fs.readFileSync(path.join(root, rel(pick[1]))));
await sharp(b).resize(720, 720, { fit: 'inside' }).jpeg({ quality: 82 }).toFile(path.join(out, 'stolen2.jpg'));
await sharp(path.join(out, 's1.jpg')).blur(5).jpeg({ quality: 85 }).toFile(path.join(out, 'blurry.jpg'));
const meta = JSON.parse(fs.readFileSync(path.join(out, 'samples.json')));
meta.edited = [{ file: 'stolen1.jpg', from: rel(pick[0]), edit: 'phone screenshot with price text' },
  { file: 'stolen2.jpg', from: rel(pick[1]), edit: 'crop 80% + downscale + JPEG q20 + watermark' },
  { file: 'blurry.jpg', from: 's1.jpg', edit: 'Gaussian blur sigma 5' }];
fs.writeFileSync(path.join(out, 'samples.json'), JSON.stringify(meta, null, 1));
console.log(meta.edited);

// Embed the zero-shot text prompts once (CLIP text tower) so the browser only needs the image tower.
// Usage: node ml/text_embed.mjs docs/model/prompts.json
import fs from 'node:fs';
import { AutoTokenizer, CLIPTextModelWithProjection } from '@huggingface/transformers';
import { MODEL_ID, DTYPE } from './embed.mjs';

export const PROMPTS = {
  // what part of the item is in the photo (drives the guided-capture checklist).
  // 'sole' was dropped: every sole prompt we tried also captured ordinary side views of shoes.
  view: {
    whole: ['a photo of a shoe', 'a photo of a handbag', 'a photo of a pair of sneakers'],
    logo: 'a close-up photo of a brand logo',
    stitching: 'a close-up photo of stitching on leather',
    hardware: 'a close-up photo of a metal buckle or zipper',
    label: 'a close-up photo of a tag with printed text and a serial number',
    box: 'a photo of a product box and dust bag',
  },
  // is it a product photo at all
  scene: {
    product: 'a photo of a fashion product',
    person: 'a selfie of a person',
    document: 'a photo of a document or receipt',
    screen: 'a screenshot of a phone screen',
    other: 'a photo of a landscape or a room',
  },
  // zero-shot authenticity baseline (evaluated on the controlled pairs)
  authenticity: {
    genuine: 'a photo of an authentic designer product with high quality craftsmanship',
    fake: 'a photo of a counterfeit fake designer product with poor quality craftsmanship',
  },
  // annotation overlays that leak the label in scraped "legit check" images (dataset audit only)
  overlay: {
    annotated: 'an image with arrows, circles and the word fake or authentic written on it',
    comparison: 'a side by side comparison of two products with text labels',
    watermark: 'a product photo with a website watermark text',
    clean: 'a clean product photo',
  },
};

async function main() {
  const tok = await AutoTokenizer.from_pretrained(MODEL_ID);
  const model = await CLIPTextModelWithProjection.from_pretrained(MODEL_ID, { dtype: DTYPE });
  const out = { model: MODEL_ID, dtype: DTYPE, groups: {} };
  for (const [g, items] of Object.entries(PROMPTS)) {
    out.groups[g] = {};
    for (const [k, text] of Object.entries(items)) {
      // a list of texts is averaged (prompt ensemble)
      const texts = Array.isArray(text) ? text : [text];
      const v = new Array(512).fill(0);
      for (const t of texts) {
        const { text_embeds } = await model(tok([t], { padding: true, truncation: true }));
        const e = Array.from(text_embeds.data); const m = Math.hypot(...e);
        e.forEach((x, i) => { v[i] += x / m; });
      }
      const n = Math.hypot(...v);
      out.groups[g][k] = { text, emb: v.map((x) => +(x / n).toFixed(6)) };
    }
  }
  fs.writeFileSync(process.argv[2], JSON.stringify(out));
  console.log('wrote', process.argv[2]);
}
main();

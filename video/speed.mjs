// Time one photo check in headless Chrome at a phone-sized viewport, with and without CPU slowdown.
// This is a simulated slow device, not a real phone. Usage: node video/speed.mjs [out.json]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const docs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => { const p = path.join(docs, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(docs) || !fs.existsSync(p)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 180000 });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`, { waitUntil: 'domcontentloaded' });
await page.evaluate(async () => { const e = await import(new URL('js/engine.js', location.href).href); await Promise.all([e.loadAssets(), e.loadModel()]);
  window.__run = async (s) => (await e.analyse(await e.fileToImage(`samples/${s}.jpg`))).ms; await window.__run('s1'); });
const out = { note: 'headless Chrome, 390x844 viewport, simulated CPU slowdown, not a real phone; threads=' + await page.evaluate(() => crossOriginIsolated ? navigator.hardwareConcurrency : 1), runs: [] };
const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
for (const rate of [1, 4]) {
  await page.emulateCPUThrottling(rate);
  const ms = []; for (const s of ['s1', 's2', 's3', 's4', 's5']) ms.push(await page.evaluate((x) => window.__run(x), s));
  out.runs.push({ cpu_slowdown: rate, photos: ms.length, median_ms: Object.fromEntries(['hash', 'embed', 'search', 'total'].map((k) => [k, med(ms.map((m) => m[k]))])), total_ms: ms.map((m) => m.total) });
}
await browser.close(); srv.close();
console.log(JSON.stringify(out, null, 1)); if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));

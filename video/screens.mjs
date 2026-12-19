// Phone-size screenshots of the live demo for the pitch deck. Usage: node video/screens.mjs pitch/assets
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || path.join(here, 'out');
const root = path.resolve(here, '../docs');
const srv = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  const t = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp' }[path.extname(p)];
  res.writeHead(200, t ? { 'Content-Type': t } : {}); fs.createReadStream(p).pipe(res);
}).listen(8772, '127.0.0.1');
const base = 'http://127.0.0.1:8772/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto(base + '#/scan', { waitUntil: 'networkidle2' });
await page.evaluate(() => localStorage.clear());
await page.waitForFunction(() => document.querySelector('#mstatus')?.textContent.includes('模型已就绪'), { timeout: 300000 });
for (const l of ['新照片 A', '盗用网图·截屏']) {
  await page.evaluate((x) => [...document.querySelectorAll('.samples button')].find((b) => b.textContent.includes(x)).click(), l);
  await sleep(200);
}
await page.waitForFunction(() => document.querySelectorAll('.ph').length >= 2 && !document.body.textContent.includes('分析中'), { timeout: 120000 });
await page.evaluate(() => document.querySelector('#photos').scrollIntoView({ block: 'start' }));
await sleep(500); await page.screenshot({ path: path.join(out, 'scan.png') });
await page.evaluate(() => [...document.querySelectorAll('.ph')].find((c) => c.textContent.includes('网上已有此图'))?.querySelector('[data-del]').click());
await page.click('#submit'); await sleep(600);
await page.click('a.btn[href^="#/review/"]'); await sleep(800);
await page.type('#why', 'Logo 字距、走线密度与正品参照一致。');
await page.click('[data-v="authentic"]');
await page.waitForSelector('.cert'); await page.evaluate(() => document.querySelector('.cert').scrollIntoView({ block: 'start' }));
await sleep(500); await page.screenshot({ path: path.join(out, 'review.png') });
await page.click('.cert a.btn'); await page.waitForSelector('#vres .cert');
await page.evaluate(() => document.querySelector('#vres').scrollIntoView({ block: 'start' }));
await sleep(500); await page.screenshot({ path: path.join(out, 'verify.png') });
await browser.close(); srv.close();
console.log('screens in', out);

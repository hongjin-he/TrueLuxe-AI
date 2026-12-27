// Headless-Chrome screen recording of the live demo, with burned-in captions and an .srt file.
// Usage: node video/record.mjs <short|long> <out_dir> [base_url]
//   base_url defaults to a local static server over ../docs (started here).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { SCRIPTS } from './scripts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [which = 'short', outDir = path.join(here, 'out'), baseArg] = process.argv.slice(2);
const W = 1280, H = 720, FPS = 25;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function serve(root, port) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.bin': 'application/octet-stream', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const srv = http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r(srv)));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srt = (t) => { const ms = Math.round(t * 1000); const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const srv = baseArg ? null : await serve(path.resolve(here, '../docs'), 8771);
  const base = baseArg || 'http://127.0.0.1:8771/';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', defaultViewport: { width: W, height: H },
    args: ['--no-first-run', '--disable-features=Translate', `--window-size=${W},${H}`, '--lang=zh-CN', '--hide-scrollbars'] });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  // warm-up: download the model once so the recording does not show a long progress bar
  await page.goto(base + '#/scan', { waitUntil: 'networkidle2' });
  await page.evaluate(() => localStorage.clear());
  await page.waitForFunction(() => document.querySelector('#mstatus')?.textContent.includes('模型已就绪'), { timeout: 300000 });
  console.log('model warm');

  const ctx = { page, base, sleep };
  const caption = async (text) => page.evaluate((t) => {
    let el = document.getElementById('__cap');
    if (!el) { el = document.createElement('div'); el.id = '__cap';
      el.style.cssText = 'pointer-events:none;position:fixed;left:50%;bottom:22px;transform:translateX(-50%);max-width:1100px;z-index:99999;background:rgba(20,17,13,.86);color:#f6efe2;font:500 24px/1.45 "PingFang SC","Hiragino Sans GB",sans-serif;padding:12px 22px;border-radius:12px;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.25)';
      document.body.appendChild(el); }
    el.style.display = t ? 'block' : 'none'; el.textContent = t || '';
  }, text);

  // recorder: keep the latest screencast frame, write it to ffmpeg at a constant FPS
  const file = path.join(outDir, `trueluxe_demo_${which}.mp4`);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-vf', `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', file]);
  const cdp = await page.createCDPSession();
  let last = null;
  cdp.on('Page.screencastFrame', async (f) => { last = Buffer.from(f.data, 'base64'); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  await page.goto(base + '#/scan', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.querySelector('#mstatus')?.textContent.includes('模型已就绪'), { timeout: 120000 });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await sleep(400);
  const t0 = Date.now(); let frames = 0;
  const tick = setInterval(() => { if (!last) return; const due = Math.floor(((Date.now() - t0) / 1000) * FPS); while (frames < due) { ff.stdin.write(last); frames++; } }, 1000 / FPS / 2);

  const cues = [];
  let open = null;
  const say = async (text) => {
    const t = (Date.now() - t0) / 1000;
    if (open) { open.end = t; cues.push(open); }
    open = text ? { start: t, text } : null;
    await caption(text);
  };
  for (const step of SCRIPTS[which]) {
    if (step.say !== undefined) await say(step.say);
    if (step.do) await step.do(ctx);
    // the long cut holds each caption longer so it can be read (and voiced) at a natural pace
    if (step.wait) await sleep(step.wait * (which === 'long' ? 1.45 : 1));
  }
  await say(null);
  await sleep(500);
  clearInterval(tick);
  await cdp.send('Page.stopScreencast');
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  fs.writeFileSync(file.replace('.mp4', '.srt'), cues.map((c, i) => `${i + 1}\n${srt(c.start)} --> ${srt(c.end)}\n${c.text}\n`).join('\n'));
  // screenshots for the deck
  await browser.close(); srv?.close();
  console.log('wrote', file, ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
main().catch((e) => { console.error(e); process.exit(1); });

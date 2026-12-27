// Shot lists for the 1-minute and 2–3-minute demo videos. Caption numbers are read from the
// evaluation results so the video never says a number the repository cannot reproduce.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { costs } from '../docs/js/cost.js';

const docs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs');
const R = (f) => JSON.parse(fs.readFileSync(path.join(docs, 'results', f)));
const A = R('auth_results.json'), P = R('pairs_results.json'), St = R('stolen_results.json');
const pct = (v) => Math.round(v * 100) + '%';
const naive = pct(A.models.gucci.all_images.acc), ctrl = pct(P.naive_model.pairwise_acc), paired = pct(P.paired_model_loo.pairwise_acc);
const rec = pct(St.overall.fused), fa = (St.false_alarm_rate.fused * 100).toFixed(1) + '%';

const c1500 = costs(1500), hk = (v) => Math.round(v) + ' 港元';

const sample = (label) => async ({ page }) => {
  await page.evaluate((l) => [...document.querySelectorAll('.samples button')].find((b) => b.textContent.includes(l)).click(), label);
};
const analysed = (n) => async ({ page }) => page.waitForFunction((k) => document.querySelectorAll('.ph').length >= k && !document.body.textContent.includes('分析中'), { timeout: 120000 }, n);
const scrollTo = (sel, block = 'start') => async ({ page }) => page.evaluate((s, b) => document.querySelector(s)?.scrollIntoView({ behavior: 'smooth', block: b }), sel, block);
const scrollBy = (y) => async ({ page }) => page.evaluate((d) => window.scrollBy({ top: d, behavior: 'smooth' }), y);
const top = async ({ page }) => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
const click = (sel) => async ({ page }) => { await page.waitForSelector(sel, { timeout: 60000 }); await page.click(sel); };
const go = (hash) => async ({ page, base }) => { await page.evaluate((h) => { location.hash = h; }, hash); };
const removePhoto = (flag) => async ({ page }) => page.evaluate((f) => {
  const card = [...document.querySelectorAll('.ph')].find((c) => c.textContent.includes(f));
  if (!card) throw new Error('no photo is marked ' + f);
  card.querySelector('[data-del]').click();
}, flag);
const typeInto = (sel, text) => async ({ page }) => { await page.waitForSelector(sel); await page.click(sel, { clickCount: 3 }); await page.type(sel, text, { delay: 35 }); };
// drag the price slider (log10 HKD) to a target value, step by step so it is visible on screen
const dragPrice = (to) => async ({ page, sleep }) => {
  const from = await page.$eval('#v', (e) => +e.value);
  for (let i = 1; i <= 24; i++) { await page.$eval('#v', (e, x) => { e.value = x; e.dispatchEvent(new Event('input')); }, from + (to - from) * i / 24); await sleep(45); }
};
const reviewLatest = async ({ page }) => { await page.waitForSelector('a.btn[href^="#/review/"]'); await page.click('a.btn[href^="#/review/"]'); };

const flow = (long) => [
  { say: '二手奢侈品交易最大的障碍是信任：买家怕买到假货，卖家很难证明自己卖的是正品。', wait: long ? 5200 : 4200 },
  { say: 'TrueLuxe AI：卖家用手机拍几张照片，AI 在手机上本地运行，照片不出设备。', do: scrollTo('#views', 'center'), wait: long ? 4500 : 3000 },
  ...(long ? [{ say: '先填商品信息。', do: typeInto('#model', 'Ace 小白鞋'), wait: 1500 }] : []),
  { say: '每张照片自动检查三件事：拍的是哪个部位、清不清楚、是不是从网上盗来的图。', do: sample('新照片 A'), wait: 400 },
  { do: sample('新照片 B') }, { do: analysed(2) }, { do: scrollTo('#photos', 'center'), wait: long ? 4000 : 2500 },
  ...(long ? [{ say: '照片拍糊了会被要求重拍。', do: sample('模糊照片') }, { do: analysed(3) }, { do: scrollTo('#photos', 'end'), wait: 3500 }] : []),
  { say: '这张是把别人商品页的图截屏后再上传：系统在已收录的网图里找到了原图。', do: sample('盗用网图·截屏') },
  { do: analysed(long ? 4 : 3) }, { do: scrollTo('#photos', 'end'), wait: long ? 5000 : 3800 },
  ...(long ? [{ say: `测试中，被裁剪、压缩、截屏、加水印的网图有 ${rec} 被找回，原创照片误报 ${fa}。`, wait: 5000 }] : []),
  { say: long ? '删掉盗图和糊掉的照片，用自己拍的提交。' : '删掉盗图，用自己拍的照片提交。', do: removePhoto('网上已有此图'), wait: 1200 },
  ...(long ? [{ do: removePhoto('照片模糊'), wait: 900 }] : []),
  { do: click('#submit') }, { do: scrollTo('#result', 'start'), wait: 600 },
  { say: `细节模型挑假货，真假并排测试只对 ${paired}，没到放行门槛，所以真假交给鉴定师。`, wait: long ? 6500 : 4000 },
  { say: '鉴定师后台：AI 把证据摆好，鉴定师下结论、写理由。', do: reviewLatest, wait: 1500 },
  { do: scrollTo('#detail', 'start'), wait: long ? 3000 : 1800 },
  { do: typeInto('#why', '走线密度、Logo 字距与正品参照一致，五金刻字清晰。') },
  { say: '判定正品后，系统签发证书，二维码里带着数字签名。', do: click('[data-v="authentic"]') },
  { do: async ({ page }) => page.waitForSelector('.cert', { timeout: 30000 }) }, { do: scrollTo('.cert', 'center'), wait: long ? 5000 : 3500 },
  { say: '任何人扫码就能验真，不需要服务器，也不需要区块链。', do: click('.cert a.btn') },
  { do: async ({ page }) => page.waitForSelector('#vres .cert', { timeout: 30000 }) }, { do: scrollTo('#vres', 'start'), wait: long ? 3500 : 2500 },
  { say: '如果有人把结论改掉，签名立刻失效。', do: click('#tamper') },
  { do: async ({ page }) => page.waitForFunction(() => document.querySelector('#vres')?.textContent.includes('签名无效')) }, { do: scrollTo('#vres', 'start'), wait: long ? 4000 : 3200 },
  { say: `店主为什么用：收一件 1,500 港元的货，先用手机筛、可疑的才请真人，平均每件 ${hk(c1500.triage)}，每件都请真人是 ${hk(c1500.human)}。`, do: go('#/value'), wait: 600 },
  { do: async ({ page }) => page.waitForSelector('#cb .best') }, { do: scrollTo('#say', 'start'), wait: long ? 6000 : 5000 },
  { say: '货价和假货比例都能自己拖。贵的货，页面会直接说请真人更划算。', do: top, wait: 700 },
  { do: dragPrice(4.0), wait: long ? 4500 : 2800 },
  { say: `准确率我们照实说：公开数据上看起来有 ${naive}，换成同一张照片里的真假对照，只剩 ${ctrl}。`, do: go('#/tech'), wait: 900 },
  { do: async ({ page }) => page.waitForFunction(() => document.body.textContent.includes('我们为什么不相信')) },
  { do: scrollTo('.card:nth-of-type(3)', 'start'), wait: long ? 5500 : 4300 },
  ...(long ? [{ say: '跟抛硬币一样。所以我们只放行验证过的部分，真假由鉴定师定。', do: scrollBy(330), wait: 5000 }] : []),
  ...(long ? [
    { say: '鉴定师每判一件，就多一对同条件的训练样本。目前看样本越多，平均准确率越高，但样本还少，要继续攒。', do: scrollBy(380), wait: 6500 },
    { say: '盗图检测的逐项结果、局限和复现脚本都在 GitHub 仓库里。', do: go('#/tech'), wait: 800 },
    { do: scrollTo('.card:nth-of-type(2)', 'start'), wait: 5000 },
  ] : []),
  { say: 'TrueLuxe AI：先把能验证的做扎实。github.com/hongjin-he/TrueLuxe-AI', do: top, wait: long ? 4500 : 3500 },
];

export const SCRIPTS = { short: flow(false), long: flow(true) };

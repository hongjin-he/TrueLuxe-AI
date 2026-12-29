import * as E from './engine.js?v=20261229a';
import { issue, verify, tamper, sha256hex } from './cert.js?v=20261229a';
import { BASE, costs, cheapest, triageRange } from './cost.js?v=20261229a';

const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const VIEWS = { whole: '整体 Whole', logo: 'Logo', stitching: '走线 Stitching', hardware: '五金 Hardware', label: '标签/编码 Tag', box: '包装 Box' };
const REQUIRED = ['whole', 'logo', 'stitching', 'hardware', 'label'];
const ISSUES = { low_res: '分辨率太低', blurry: '照片模糊', dark: '太暗', overexposed: '过曝' };
const SAMPLES = [
  { f: 'samples/s1.jpg', t: '新照片 A' }, { f: 'samples/s4.jpg', t: '新照片 B' }, { f: 'samples/s2.jpg', t: '新照片 C' },
  { f: 'samples/stolen1.jpg', t: '盗用网图·截屏' }, { f: 'samples/stolen2.jpg', t: '盗用网图·加水印' }, { f: 'samples/blurry.jpg', t: '模糊照片' },
];

// ---------- storage (demo: cases live in this browser) ----------
const store = {
  all: () => JSON.parse(localStorage.getItem('tl_cases') || '[]'),
  save: (cs) => localStorage.setItem('tl_cases', JSON.stringify(cs.slice(0, 40))),
  put(c) { const cs = store.all().filter((x) => x.id !== c.id); cs.unshift(c); store.save(cs); },
  get: (id) => store.all().find((c) => c.id === id),
};

// ---------- model status ----------
const S = { assets: null, model: 'idle', progress: 0, photos: [], busy: false };
let modelPromise = null;
function ensureModel() {
  if (!modelPromise) {
    S.model = 'loading';
    const files = {};
    modelPromise = (async () => {
      S.assets = await E.loadAssets();
      await E.loadModel((p) => {
        if (p.status === 'progress' && p.total) { files[p.file] = [p.loaded, p.total];
          const v = Object.values(files); S.progress = v.reduce((a, b) => a + b[0], 0) / v.reduce((a, b) => a + b[1], 0); paintStatus(); }
      });
      S.model = 'ready'; paintStatus();
    })().catch((e) => { S.model = 'error'; S.err = String(e); paintStatus(); });
  }
  return modelPromise;
}
function paintStatus() {
  const el = $('#mstatus'); if (!el) return;
  if (S.model === 'ready') el.innerHTML = `<span class="tag ok">模型已就绪</span> CLIP ViT-B/32 在本机运行 · 盗图库 ${S.assets.gallery} 张`;
  else if (S.model === 'error') el.innerHTML = `<span class="tag bad">模型加载失败</span> ${esc(S.err)}`;
  else el.innerHTML = `<span>首次加载视觉模型（约 88 MB，之后走缓存）</span><div class="bar"><i style="width:${Math.round(S.progress * 100)}%"></i></div><span>${Math.round(S.progress * 100)}%</span>`;
  const b = $('#submit'); if (b) b.disabled = S.model !== 'ready' || !S.photos.length || S.busy;
}

// ---------- scan view ----------
function viewScan() {
  app.innerHTML = `
  <h1>手机拍照，当场完成初检</h1>
  <p class="sub">盗图检测 → 细节初筛 → 鉴定师复核 → 签发可扫码验证的证书。不需要显微镜或任何专用硬件。</p>
  <div class="card"><div class="status" id="mstatus"></div></div>
  <div class="card">
    <h2>1 · 商品信息</h2>
    <div class="row">
      <div class="grow"><label class="f">品牌</label><select id="brand"><option>Gucci</option><option>Louis Vuitton</option><option>Hermès</option><option>Chanel</option><option>其他</option></select></div>
      <div class="grow"><label class="f">款式 / 型号</label><input id="model" type="text" placeholder="例如 Ace 小白鞋"></div>
    </div>
  </div>
  <div class="card">
    <h2>2 · 按标准角度拍照</h2>
    <div class="chips" id="views">${Object.entries(VIEWS).map(([k, v]) => `<span class="chip ${REQUIRED.includes(k) ? 'req' : ''}" data-v="${k}">${v}</span>`).join('')}</div>
    <p class="small">* 为必拍角度。AI 会自动识别每张照片拍的是哪个部位，并检查清晰度和曝光。</p>
    <details class="how"><summary>怎么拍、有什么要求</summary>
      <ul><li><b>5 张</b>：整体、Logo、走线、五金、标签或编码，每个部位一张。细节那四张靠近拍，让部位占满大半个画面。</li>
      <li><b>自己拍的原图</b>。不要截图、不要拼图、不要加滤镜或文字，网上存的图会被拦下。</li>
      <li><b>看得清</b>：光线均匀，别反光，手别抖。短边至少 ${E.QUALITY.minSide} 像素，手机原图都够。</li>
      <li><b>格式</b>用 JPG、PNG 或 WebP。电脑上打不开 iPhone 的 HEIC，先存成 JPG，或者直接用手机打开本页。</li></ul></details>
    <div class="pick"><label class="btn gold">拍照<input id="shoot" type="file" accept="image/*" capture="environment"></label>
      <label class="btn ghost">从相册选（可多选）<input id="file" type="file" accept="image/*" multiple></label></div>
    <p class="small" id="fileerr" role="status"></p>
    <p class="small">照片只在你的设备上处理，不会上传。</p>
    <div class="small" style="margin-top:12px">没有实物？试试示例照片（来自公开数据集；「新照片」不在网图库里，也没参与训练）：</div>
    <div class="samples">${SAMPLES.map((s) => `<button data-s="${s.f}"><img src="${s.f}" alt=""><span>${s.t}</span></button>`).join('')}</div>
  </div>
  <div id="photos" class="photos"></div>
  <div style="margin:14px 0"><button class="btn gold" id="submit" disabled>开始鉴定</button> <button class="btn ghost" id="clear">清空</button></div>
  <div id="result"></div>`;
  paintStatus(); ensureModel(); paintPhotos();
  for (const id of ['#shoot', '#file']) $(id).onchange = (e) => { const fs = [...e.target.files]; e.target.value = ''; addPhotos(fs); };
  app.querySelectorAll('.samples button').forEach((b) => (b.onclick = () => addPhotos([b.dataset.s])));
  $('#clear').onclick = () => { S.photos = []; paintPhotos(); $('#result').innerHTML = ''; };
  $('#submit').onclick = submit;
}

async function addPhotos(list) {
  await ensureModel();
  const failed = [];
  $('#fileerr').textContent = '';
  for (const f of list) {
    let img;
    try { img = await E.fileToImage(f); } catch { failed.push(f.name || f); continue; }
    const p = { id: crypto.randomUUID().slice(0, 8), thumb: E.thumb(img), name: typeof f === 'string' ? f.split('/').pop() : f.name, pending: true };
    S.photos.push(p); paintPhotos();
    p.a = await E.analyse(img); p.pending = false; paintPhotos();
  }
  const el = $('#fileerr');
  if (el && failed.length) el.innerHTML = `<span class="tag bad">打不开</span> ${failed.map(esc).join('、')}。请换成 JPG、PNG 或 WebP；iPhone 的 HEIC 照片可以直接用手机打开本页来选。`;
}

function photoCard(p) {
  const a = p.a;
  if (!a) return `<div class="ph"><div class="img"><img src="${p.thumb}"></div><div class="body"><span class="tag info">分析中…</span></div></div>`;
  const st = a.stolen;
  return `<div class="ph"><div class="img"><img src="${p.thumb}"><button class="x" data-del="${p.id}">×</button></div><div class="body">
    <div class="kv"><span>部位</span><span>${VIEWS[a.view]} <span class="small">${Math.round(a.viewP[a.view] * 100)}%</span></span></div>
    <div class="kv"><span>质量</span><span>${a.quality.ok ? '<span class="tag ok">合格</span>' : `<span class="tag warn">${a.quality.issues.map((i) => ISSUES[i]).join('、')}</span>`}</span></div>
    ${a.scene !== 'product' ? `<div class="kv"><span>内容</span><span class="tag warn">不像商品照片</span></div>` : ''}
    <div class="kv"><span>盗图检测</span><span>${st.hit ? '<span class="tag bad">网上已有此图</span>' : '<span class="tag ok">未发现</span>'}</span></div>
    ${st.hit ? `<div class="match"><img src="${E.galleryBase + st.match.thumb}"><div class="small">与已收录网图匹配（${st.by}：${st.by === 'pHash' ? '汉明距离 ' + st.ham : '相似度 ' + st.cos}）<br>来源 ${esc(st.match.src.split('/').slice(-2).join('/'))}</div></div>` : ''}
    <div class="kv"><span>耗时</span><span>${a.ms.total} ms</span></div>
  </div></div>`;
}

function paintPhotos() {
  const el = $('#photos'); if (!el) return;
  el.innerHTML = S.photos.map(photoCard).join('');
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { S.photos = S.photos.filter((p) => p.id !== b.dataset.del); paintPhotos(); }));
  const seen = new Set(S.photos.filter((p) => p.a).map((p) => p.a.view));
  app.querySelectorAll('#views .chip').forEach((c) => c.classList.toggle('on', seen.has(c.dataset.v)));
  paintStatus();
}

async function submit() {
  if (S.photos.some((p) => p.pending)) return;
  S.busy = true; paintStatus();
  const t0 = performance.now();
  const photos = S.photos.map((p) => ({ thumb: p.thumb, name: p.name, ...p.a }));
  const stolen = photos.filter((p) => p.stolen.hit);
  const bad = photos.filter((p) => !p.quality.ok);
  const covered = REQUIRED.filter((v) => photos.some((p) => p.view === v));
  const det = S.assets.detail;
  const c = {
    id: 'TL-' + Date.now().toString(36).toUpperCase().slice(-6), created: new Date().toISOString(),
    item: { brand: $('#brand').value, model: $('#model').value || '未填写' },
    photos, coverage: covered,
    status: stolen.length ? 'flagged' : 'review',
    route: stolen.length ? 'stolen_photo' : det.auto_decision_enabled ? 'auto' : 'model_below_threshold',
  };
  c.ms = Math.round(photos.reduce((s, p) => s + p.ms.total, 0) + (performance.now() - t0));
  store.put(c);
  S.busy = false; paintStatus();
  const missing = REQUIRED.filter((v) => !covered.includes(v)).map((v) => VIEWS[v]);
  $('#result').innerHTML = (stolen.length ? `
    <div class="verdict bad"><h2>⛔ 发现盗图，listing 已拦截</h2>
    <p>${stolen.length} 张照片与网上已收录的图片是同一张（裁剪、截屏、压缩、加水印后照样能认出来）。卖家需要上传自己拍的实物照片；案件已转鉴定师复核。</p></div>` : `
    <div class="verdict wait"><h2>🕒 已转人工鉴定师复核</h2>
    <p>在已收录的 ${S.assets.gallery} 张网图里没有找到这些照片。这个库还很小，没找到不等于一定是自己拍的。细节模型 v0 在受控测试中两两判断正确率 ${(det.pairwise_acc_loo * 100).toFixed(0)}%（95% 区间 ${(det.ci95[0] * 100).toFixed(0)}–${(det.ci95[1] * 100).toFixed(0)}%），还没达到「下限 ≥95%」的自动放行门槛，所以真假由鉴定师决定。鉴定师的每个判断都会成为新的训练数据。</p></div>`) + `
    <div class="card"><div class="kv"><span>案件编号</span><span class="mono">${c.id}</span></div>
    <div class="kv"><span>AI 初检总耗时</span><span>${(c.ms / 1000).toFixed(1)} 秒（${photos.length} 张照片，本机运行）</span></div>
    <div class="kv"><span>必拍角度</span><span>${covered.length}/${REQUIRED.length}${missing.length ? ' · 缺 ' + missing.join('、') : ''}</span></div>
    <div class="kv"><span>需要重拍</span><span>${bad.length ? bad.length + ' 张（' + [...new Set(bad.flatMap((p) => p.quality.issues))].map((i) => ISSUES[i]).join('、') + '）' : '无'}</span></div>
    <p style="margin:12px 0 0"><a class="btn" href="#/review/${c.id}">打开鉴定师后台 →</a></p></div>`;
  $('#result').scrollIntoView({ behavior: 'smooth' });
}

// ---------- appraiser console ----------
function viewReview(id) {
  const cs = store.all();
  const cur = cs.find((c) => c.id === id) || cs[0];
  const lbl = (c) => ({ flagged: '<span class="tag bad">盗图</span>', review: '<span class="tag warn">待复核</span>', done: c.decision?.verdict === 'authentic' ? '<span class="tag ok">正品</span>' : c.decision?.verdict === 'counterfeit' ? '<span class="tag bad">假货</span>' : '<span class="tag info">已处理</span>' }[c.status]);
  const labelled = cs.filter((c) => c.status === 'done' && c.decision && c.decision.verdict !== 'more_photos').length;
  app.innerHTML = `
  <h1>鉴定师后台</h1>
  <p class="sub">AI 拿不准或发现异常的案件都进这里。鉴定师看证据、下结论、写理由，系统签发证书；每个结论同时存成一条带标签的训练样本。</p>
  <div class="stats"><div class="stat"><div class="big">${cs.filter((c) => c.status !== 'done').length}</div><div class="small">待处理案件</div></div>
  <div class="stat"><div class="big">${labelled}</div><div class="small">新增训练样本（本浏览器）</div></div>
  <div class="stat"><div class="big">${cs.filter((c) => c.status === 'flagged').length}</div><div class="small">盗图拦截</div></div></div>
  <h3>案件队列</h3>
  ${cs.length ? `<div class="cases">${cs.map((c) => `<a class="case ${c.id === cur?.id ? 'on' : ''}" href="#/review/${c.id}" style="text-decoration:none;color:inherit">
    <img src="${c.photos[0]?.thumb || ''}"><div class="grow"><b>${esc(c.item.brand)} · ${esc(c.item.model)}</b><div class="small mono">${c.id} · ${new Date(c.created).toLocaleString()}</div></div>${lbl(c)}</a>`).join('')}</div>`
    : `<div class="card">队列是空的。先到「鉴定」页上传几张照片（或点示例照片）。</div>`}
  <div id="detail"></div>`;
  if (cur) paintCase(cur);
}

function paintCase(c) {
  const det = S.assets?.detail;
  const ev = c.photos.map((p, i) => `<div class="ph"><div class="img"><img src="${p.thumb}"></div><div class="body">
    <div class="kv"><span>#${i + 1} 部位</span><span>${VIEWS[p.view]}</span></div>
    <div class="kv"><span>质量</span><span>${p.quality.ok ? '合格' : p.quality.issues.map((x) => ISSUES[x]).join('、')}（清晰度 ${p.quality.sharp}）</span></div>
    <div class="kv"><span>盗图</span><span>${p.stolen.hit ? `<b style="color:var(--bad)">命中</b>（${p.stolen.by}）` : `无（最近相似度 ${p.stolen.cos}）`}</span></div>
    ${p.stolen.hit ? `<div class="match"><img src="${E.galleryBase + p.stolen.match.thumb}"><div class="small">${esc(p.stolen.match.src.split('/').slice(-2).join('/'))}</div></div>` : ''}
    <div class="kv"><span>细节分（实验）</span><span>${p.detail.p}</span></div></div></div>`).join('');
  const d = c.decision;
  $('#detail').innerHTML = `<h3>证据 · ${c.id}</h3>
  <div class="card small">路由原因：${{ stolen_photo: '盗图检测命中，自动拦截', model_below_threshold: '细节模型未达自动放行门槛（受控测试下限 < 95%），按规则全部人工复核', auto: '模型高置信' }[c.route]}。
  细节分只作参考：受控测试中两两判断正确率 ${det ? (det.pairwise_acc_loo * 100).toFixed(0) + '%' : '—'}。</div>
  <div class="photos">${ev}</div>
  ${d ? '' : `<div class="card" style="margin-top:14px"><h2>鉴定结论</h2>
    <label class="f">鉴定师</label><input id="who" type="text" value="${esc(localStorage.getItem('tl_who') || '鉴定师 A')}">
    <label class="f" style="margin-top:10px">理由（写进证书）</label><textarea id="why" placeholder="例如：Logo 字距、走线密度与正品参照一致；五金刻字清晰。"></textarea>
    <div class="row" style="margin-top:10px"><button class="btn ok" data-v="authentic">判定正品，签发证书</button><button class="btn bad" data-v="counterfeit">判定假货</button><button class="btn ghost" data-v="more_photos">要求补拍</button></div></div>`}
  <div id="certbox"></div>`;
  $('#detail').querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => decide(c, b.dataset.v)));
  if (d?.token) paintCert(d.token, $('#certbox'));
  else if (d) $('#certbox').innerHTML = `<div class="card">已处理：${{ counterfeit: '判定假货（不签发正品证书）', more_photos: '已要求卖家补拍' }[d.verdict]} · ${esc(d.who)} · ${esc(d.why)}</div>`;
}

async function decide(c, verdict) {
  const who = $('#who').value.trim() || '鉴定师', why = $('#why').value.trim() || '（未填写）';
  localStorage.setItem('tl_who', who);
  c.decision = { verdict, who, why, at: new Date().toISOString() };
  c.status = 'done';
  if (verdict !== 'more_photos') {
    const { token } = await issue({
      id: c.id, item: c.item, verdict, appraiser: who, reason: why,
      photos: c.photos.map((p) => p.phash), photos_sha256: await sha256hex(c.photos.map((p) => p.phash).join(',')),
      checks: { stolen_photo: c.photos.some((p) => p.stolen.hit), views: c.coverage, model: 'detail-model v0 (advisory)' },
    });
    c.decision.token = token;
  }
  store.put(c); viewReview(c.id);
}

function verifyUrl(token) { return location.href.split('#')[0] + '#/verify/' + token; }

function qrSvg(text) {
  if (!window.qrcode) return '<div class="small">二维码组件未加载</div>';
  const q = window.qrcode(0, 'L'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

function paintCert(token, el, check) {
  const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((token.split('.')[0].length + 3) % 4)), (ch) => ch.charCodeAt(0))));
  const url = verifyUrl(token);
  el.innerHTML = `<div class="cert" style="margin-top:14px"><div class="head"><div><div class="seal">TRUELUXE · CERTIFICATE</div>
    <h2 style="margin:6px 0">${payload.verdict === 'authentic' ? '正品鉴定证书' : '鉴定结论：假货'}</h2></div>${check || ''}</div>
    <div class="row" style="align-items:flex-start"><div class="grow">
      <div class="kv"><span>编号</span><span class="mono">${esc(payload.id)}</span></div>
      <div class="kv"><span>商品</span><span>${esc(payload.item.brand)} · ${esc(payload.item.model)}</span></div>
      <div class="kv"><span>结论</span><span>${payload.verdict === 'authentic' ? '<span class="tag ok">正品 Authentic</span>' : '<span class="tag bad">假货 Counterfeit</span>'}</span></div>
      <div class="kv"><span>鉴定师</span><span>${esc(payload.appraiser)}</span></div>
      <div class="kv"><span>理由</span><span>${esc(payload.reason)}</span></div>
      <div class="kv"><span>盗图检测</span><span>${payload.checks.stolen_photo ? '命中' : '通过'}</span></div>
      <div class="kv"><span>照片指纹</span><span class="mono">${esc(payload.photos_sha256.slice(0, 16))}…</span></div>
      <div class="kv"><span>签发</span><span>${new Date(payload.issued).toLocaleString()} · ${esc(payload.iss)}</span></div>
    </div><div class="qr">${qrSvg(url)}</div></div>
    <p class="small">扫码或打开链接即可验真：证书内容和 ECDSA P-256 签名都在二维码里，改动任何一个字都会验证失败。不需要服务器，也不需要区块链。</p>
    <a class="btn small" href="#/verify/${token}">打开验证页</a></div>`;
}

// ---------- verify ----------
async function viewVerify(token) {
  app.innerHTML = `<h1>验证证书</h1><p class="sub">扫证书上的二维码会直接打开这一页；也可以把证书链接粘贴到下面。</p>
  <div class="card"><textarea id="tok" placeholder="粘贴证书链接或令牌">${esc(token || '')}</textarea>
  <div class="row" style="margin-top:8px"><button class="btn" id="go">验证</button><button class="btn ghost hide" id="tamper">篡改测试：把结论改成「正品」</button></div></div><div id="vres"></div>`;
  const run = async (tk) => {
    tk = tk.includes('#/verify/') ? tk.split('#/verify/')[1] : tk;
    if (!tk) return;
    const r = await verify(tk);
    const badge = r.ok ? '<span class="tag ok" style="font-size:14px">✔ 签名有效</span>' : '<span class="tag bad" style="font-size:14px">✘ 签名无效：证书被改过或是伪造的</span>';
    if (r.payload) paintCert(tk, $('#vres'), badge); else $('#vres').innerHTML = `<div class="verdict bad"><h2>无法解析</h2><p class="small">${esc(r.error)}</p></div>`;
    $('#tamper').classList.toggle('hide', !r.ok);
    $('#tamper').onclick = () => { const t2 = tamper(tk, (p) => { p.verdict = p.verdict === 'authentic' ? 'counterfeit' : 'authentic'; p.reason += '（已被篡改）'; }); $('#tok').value = t2; run(t2); };
  };
  $('#go').onclick = () => run($('#tok').value);
  if (token) run(token);
}

// ---------- results ----------
function bars(rows, max = 1, fmt = (v) => (v * 100).toFixed(0) + '%') {
  return `<div>${rows.map(([name, v, color, note]) => `<div style="margin:6px 0"><div class="row" style="justify-content:space-between;font-size:13px"><span>${name}</span><b>${fmt(v)}</b></div>
  <div class="bar" style="height:10px"><i style="width:${(v / max) * 100}%;background:${color}"></i></div>${note ? `<div class="small">${note}</div>` : ''}</div>`).join('')}</div>`;
}

async function viewTech() {
  app.innerHTML = '<p class="sub">加载评测结果…</p>';
  const j = (p) => fetch(p + '?v=20261229a').then((r) => r.json());
  const [A, P, St, Sc] = await Promise.all(['auth_results', 'pairs_results', 'stolen_results', 'stolen_scale'].map((n) => j(`results/${n}.json`)));
  const R = Sc.after_review;
  const g = A.models.gucci.all_images, aud = A.audit.gucci;
  const TN = { crop80: '裁掉 20%', crop60: '只留 60%', jpeg20: '缩小+重压缩', mirror: '左右镜像', screenshot: '手机截屏', watermark: '加水印', color_rotate: '调色+旋转', combo: '裁剪+压缩+水印' };
  const lc = P.learning_curve;
  app.innerHTML = `
  <h1>技术与评测</h1><p class="sub">所有数字都由仓库里的脚本在公开数据上复现，测试集、样本量和局限写在旁边。</p>
  <div class="card"><h2>系统流程</h2><div class="pipe">
    <div><b>① 拍照质检</b>分辨率、清晰度、曝光；CLIP 识别拍的是哪个部位</div>
    <div><b>② 盗图检测</b>pHash + CLIP 向量，与已收录网图比对</div>
    <div><b>③ 细节初筛</b>CLIP 向量 + 线性模型（实验，仅供参考）</div>
    <div><b>④ 置信度路由</b>未达门槛一律转鉴定师</div>
    <div><b>⑤ 签名证书</b>ECDSA 签名 + 二维码离线验真</div></div>
    <p class="small">全部在浏览器里运行（transformers.js + WebAssembly），照片不出设备，服务器成本为零。</p></div>
  <div class="card"><h2>盗图检测：能认出被改过的网图吗？</h2>
    <div class="stats"><div class="stat"><div class="big">${(St.overall.fused * 100).toFixed(1)}%</div><div class="small">改过的网图被找回（pHash+CLIP，n=${St.n_pos_queries}）</div></div>
    <div class="stat"><div class="big">${(St.false_alarm_rate.fused * 100).toFixed(1)}%</div><div class="small">原创照片被误判为盗图（n=${St.n_neg_queries}）</div></div>
    <div class="stat"><div class="big">${St.gallery_size}</div><div class="small">已收录网图（去重后）</div></div></div>
    <h3>按改图方式（召回率）</h3>
    ${bars(Object.entries(St.per_transform).map(([t, v]) => [TN[t] || t, v.fused, '#2f7d4f', `仅 pHash ${(v.phash * 100).toFixed(0)}% · 仅 CLIP ${(v.clip * 100).toFixed(0)}%`]))}
    <p class="small">阈值在一半原创照片上选定（误报 ≤1%），在另一半上测试。网图库来自公开数据集，代表「已经被我们爬过的网图」；真实部署时库要更大。</p>
    <h3>网图库变大以后（阈值不变）</h3>
    ${bars(Sc.sizes.map((s) => [`${s.index_size} 张网图`, s.detection, '#2f7d4f', `找回率；原创照片被报警 ${(s.false_alarm * 100).toFixed(1)}%（n=${Sc.n_neg_queries}）`]))}
    <p class="small">库越大，找回率越低，报警越多，所以真实规模的库要重新选阈值。最大一档标出的 ${R.flagged_photos} 张照片逐张对过图：${R.same_photo} 张其实和库里是同一张图，${R.really_different} 张是真的误判；去掉前者后误报 ${(R.false_alarm * 100).toFixed(1)}%。</p></div>
  <div class="card"><h2>细节鉴定：我们为什么不相信自己的 ${(g.acc * 100).toFixed(0)}%</h2>
    <p>在公开数据集（Gucci，n=${g.n}）上直接训练，交叉验证准确率 ${(g.acc * 100).toFixed(1)}%，AUC ${g.auc.toFixed(2)}。看起来很好，但我们做了审计：</p>
    <div class="stats"><div class="stat"><div class="big">${(aud.label_word_rate_fake * 100).toFixed(0)}%</div><div class="small">「假货」图片上直接印着 FAKE/REAL 等字样（正品图 ${(aud.label_word_rate_genuine * 100).toFixed(0)}%）</div></div>
    <div class="stat"><div class="big">${aud.metadata_only_auc.toFixed(2)}</div><div class="small">只看文件尺寸和大小就能猜标签的 AUC（0.5 = 瞎猜）</div></div>
    <div class="stat"><div class="big">${A.dataset.conflicting_label_groups}</div><div class="small">同一张图既被标成真又被标成假的组</div></div></div>
    <p>正品图多是商家棚拍，假货图多是鉴定帖里的局部特写，模型学到的是「拍摄风格」而不是真假。所以我们做了一个受控测试：从同一张对比图里切出正品和假货两半（同一个人、同一盏灯、同一部手机），看模型能不能分对。</p>
    ${bars([['直接训练的模型（看起来 ' + (g.acc * 100).toFixed(0) + '%）', P.naive_model.pairwise_acc, '#b4372f', `受控测试 ${P.naive_model.k}/${P.naive_model.n}，和抛硬币一样`],
      ['CLIP 零样本（"正品" vs "假货"提示词）', P.zero_shot.pairwise_acc, '#b7791f', `${P.zero_shot.k}/${P.zero_shot.n}`],
      ['用成对样本训练（留一法）', P.paired_model_loo.pairwise_acc, '#2f7d4f', `${P.paired_model_loo.k}/${P.paired_model_loo.n}，95% 区间 ${(P.paired_model_loo.ci95[0] * 100).toFixed(0)}–${(P.paired_model_loo.ci95[1] * 100).toFixed(0)}%，p=${P.paired_model_loo.p_vs_chance.toFixed(3)}`]])}
    <h3>数据飞轮：成对样本越多，平均准确率越高（样本还少，区间很宽）</h3>
    ${bars(lc.map(([n, m, lo, hi]) => [`${n} 对训练样本`, m, '#b8913f', `10–90% 区间 ${(lo * 100).toFixed(0)}–${(hi * 100).toFixed(0)}%`]))}
    <p class="small">结论：公开数据不够做可靠的自动鉴定。产品因此这样设计：AI 先做它已经做得可靠的事（盗图、质检、角度），真假交给鉴定师；鉴定师每判一件，就多一对同条件的训练样本。自动放行的门槛是受控测试下限 ≥95%，现在没有达到，所以自动放行是关的。</p></div>
  <div class="card"><h2>局限</h2><ul class="small">
    <li>受控测试只有 ${P.paired_model_loo.n} 对（Gucci、LV、Nike、Adidas），区间很宽；跨品类不迁移（只用 Gucci/LV 训练测球鞋：6/14 = 43%）；同品类内不同款式、不同角度的泛化没测。</li>
    <li>盗图库只有 ${St.gallery_size} 张；库从 ${Sc.sizes[0].index_size} 张加到 ${St.gallery_size} 张时找回率已经在下降，更大的库需要重新标定阈值。</li>
    <li>证书在演示里用公开的 demo 私钥在浏览器签名；正式版私钥放在服务器 HSM，二维码验证方式不变。</li>
    <li>数据集许可 CC BY-NC 4.0，只用于非商业演示。商业化需要自建数据（鉴定师复核产生的成对样本）。</li></ul></div>`;
}

// ---------- business value: what a shop should do with one incoming item ----------
const PLANS = {
  none: ['不鉴定，直接收', '漏掉的假货全亏'],
  triage: ['TrueLuxe：手机初筛，可疑的转人工', '我们的方案'],
  human: ['每件都请真人看图', '每件都付一次鉴定费'],
  spec: ['专业 AI 鉴定服务', '约 25 美元一件'],
  inp: ['拿去门店当面鉴定', '300 港元加路费'],
  app: ['手机初筛，机器直接拍板', '准确率没到门槛，我们没有开放'],
  stolen: ['只查盗图', '不看细节'],
  app_human: ['先查盗图，其余全部真人看图', ''],
};
const hk = (v) => 'HK$' + Math.round(v).toLocaleString('en-US');
function viewValue() {
  const toV = (x) => { const v = 10 ** x; const u = v < 1000 ? 10 : v < 10000 ? 100 : 1000; return Math.round(v / u) * u; };
  app.innerHTML = `
  <h1>店里收一件二手货，怎么验最省？</h1>
  <p class="sub">一件货的平均成本 = 鉴定费 + 漏掉假货的损失 + 冤枉真货的损失。拖动下面三项，看哪种做法最便宜。</p>
  <div class="card">
    <div class="sl"><label for="v">货价</label><output id="vo"></output><input id="v" type="range" min="2.3" max="4.9" step="0.01" value="3.176"></div>
    <div class="sl"><label for="pp">收来的货里，假货占多少</label><output id="po"></output><input id="pp" type="range" min="1" max="30" step="1" value="8"></div>
    <div class="sl"><label for="hf">请真人看一次图</label><output id="ho"></output><input id="hf" type="range" min="20" max="200" step="2" value="78"></div>
  </div>
  <div class="verdict" id="say" aria-live="polite"></div>
  <div class="card"><h2>每件货的平均成本</h2><div id="cb"></div>
    <p class="small" id="rng"></p></div>
  <div class="card"><h2>这些数从哪来</h2><ul class="small">
    <li><b>我们测的：</b>改过的盗图找回 73.6%，原创照片误报 1.0%；细节初筛单件约 66%（由 51 对并排对照的 73% 按正态假设换算）。</li>
    <li><b>公开价格：</b>真人看图 10 美元起，专业 AI 服务每次约 21–28 美元，香港门店当面鉴定 300 港元。</li>
    <li><b>假设，还没有店主数据：</b>假货占 8%、收到假货亏掉整个货价、毛利 15%、真人看图识别率 95%、店员拍照每件 5 港元。</li>
    <li>高价货请真人看图更划算，所以我们只说自己是花钱鉴定之前的第一道筛查。模型和敏感性分析在仓库 <a href="https://github.com/hongjin-he/TrueLuxe-AI/tree/main/business">business/</a>。</li></ul></div>`;
  const draw = () => {
    const V = toV(+$('#v').value), p = +$('#pp').value / 100, h = +$('#hf').value;
    const o = { p, c_human: h }, c = costs(V, o), best = cheapest(c);
    $('#vo').textContent = hk(V); $('#po').textContent = Math.round(p * 100) + '%'; $('#ho').textContent = hk(h);
    const keys = ['triage', 'none', 'human', 'spec', 'inp', 'app']; if (!keys.includes(best)) keys.push(best);
    const max = Math.max(...keys.map((k) => c[k]));
    $('#cb').innerHTML = keys.map((k) => `<div class="cr ${k === best ? 'best' : ''}"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><span>${PLANS[k][0]}${k === best ? ' <span class="tag ok">最省</span>' : ''}</span><b>${hk(c[k])}</b></div>
      <div class="bar" style="height:10px"><i style="width:${(c[k] / max) * 100}%;background:${k === best ? 'var(--ok)' : '#cdbfa6'}"></i></div><div class="small">${PLANS[k][1]}</div></div>`).join('');
    const others = Object.entries(c).filter(([k]) => !['triage', 'app', 'stolen', 'app_human'].includes(k)).map(([, v]) => v);
    const save = Math.min(...others) - c.triage, el = $('#say');
    el.className = 'verdict ' + (best === 'triage' ? 'ok' : 'wait');
    el.innerHTML = best === 'triage'
      ? `<h2>先用手机筛一遍，每件平均省 ${hk(save)}</h2><p style="margin:0">比「${PLANS[Object.keys(c).filter((k) => ['none', 'human', 'spec', 'inp'].includes(k)).reduce((a, b) => (c[b] < c[a] ? b : a))][0]}」便宜。只有筛出来可疑的，才付真人鉴定费。</p>`
      : `<h2>这个价位，${PLANS[best][0]}更划算</h2><p style="margin:0">手机初筛加人工每件平均 ${hk(c.triage)}，最省的做法是 ${hk(c[best])}。${best === 'app' ? '不过机器单独判断的准确率还没到门槛，我们不建议这样做。' : ''}</p>`;
    const r = triageRange(o);
    $('#rng').textContent = r ? `假货占 ${Math.round(p * 100)}%、真人看图 ${hk(h)} 时，「手机初筛 + 可疑转人工」在货价约 ${hk(Math.round(r[0] / 10) * 10)} 到 ${hk(Math.round(r[1] / 10) * 10)} 之间最省。` : '在这组条件下，没有哪个货价是「手机初筛 + 可疑转人工」最省。';
  };
  ['#v', '#pp', '#hf'].forEach((k) => { $(k).oninput = draw; });
  draw();
}

// ---------- router ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [r, ...rest] = h.split('/');
  const name = r || 'scan';
  document.querySelectorAll('.top nav a').forEach((a) => a.classList.toggle('on', a.dataset.route === name));
  if (name === 'review') { ensureModel(); viewReview(rest[0]); }
  else if (name === 'verify') viewVerify(rest.join('/'));
  else if (name === 'value') viewValue();
  else if (name === 'tech') viewTech();
  else viewScan();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();

# TrueLuxe AI · 二手奢侈品 AI 鉴定

**在线 Demo：<https://hongjin-he.github.io/TrueLuxe-AI/>**（手机、电脑都能打开；第一次加载要下载约 88 MB 的视觉模型，之后走缓存）

**一分钟演示视频：<https://hongjin-he.github.io/TrueLuxe-AI/video/trueluxe_demo_1min.mp4>**（55 秒，中文字幕）

**完整流程视频：<https://hongjin-he.github.io/TrueLuxe-AI/video/trueluxe_demo_2min.mp4>**（2 分 24 秒，中文字幕；多了糊照片重拍、盗图检测的测试数字、样本量与准确率）

**一句话：** 卖家用手机按标准角度拍几张照片，TrueLuxe AI 在几秒内完成「盗图检测 + 拍照质检 + 细节初筛」，拿不准的转给人工鉴定师复核，最后签发一张扫码即可验真的数字签名证书。不需要显微镜，也不需要任何专用硬件；模型在用户的浏览器里运行，照片不出设备。

> Hackbridge Global AI Hackathon 2027（Cambridge × Hong Kong）· 赛道 05 AI × Business 产业落地

## 想法（中文）

二手奢侈品买卖最大的障碍是信任。买家隔着屏幕摸不到实物，担心买到假货；卖家明明是正品，却很难自证，只能接受压价，或者把货寄给鉴定机构，等上几天、付一笔不低的费用。现有的 AI 鉴定工具主要服务 B2B 商家，按月订阅（Entrupy 自 2026-05-18 起也只用手机拍照，入门价 139 美元/月），进不了闲鱼这类开放的 C2C 交易流程。线上还有另一类常见骗局：卖家盗用别人的正品图片或官网图来卖假货，买家根本无从分辨。

TrueLuxe AI 把鉴定做成交易流程里的一步，分五层：

1. **拍照质检**：检查分辨率、清晰度、曝光，并用 CLIP 识别每张照片拍的是哪个部位（整体、Logo、走线、五金、标签），缺哪个角度就提示补拍。
2. **盗图检测**：感知哈希（pHash，含镜像）加多尺度 CLIP 向量做以图搜图，查这组照片是不是网图或别人的商品图。裁剪、压缩、截屏、加水印之后照样能认出来。
3. **细节初筛**：CLIP 向量上的线性模型，给出细节分（目前只作参考，见下文评测）。
4. **置信度路由**：自动放行的门槛是「受控测试准确率的 95% 置信下限 ≥ 95%」。没达到就全部转人工鉴定师；鉴定师在后台看证据、下结论、写理由。
5. **可验证证书**：结论签成 ECDSA P-256 数字签名证书，整张证书编码在二维码里。任何人扫码都能离线验真，改动任何一个字签名就失效。不需要服务器，也不需要区块链。

## Idea (English)

Trust is the bottleneck of the second-hand luxury market. Buyers cannot touch the item, so they fear counterfeits; honest sellers cannot easily prove authenticity, so they accept lower prices or ship the item to an authentication service and wait days for a costly report. Existing AI authenticators mostly serve B2B merchants on monthly plans (Entrupy has also been phone-only since 18 May 2026, from $139/month), so they do not fit open C2C marketplaces such as Xianyu. A second common fraud is photo theft: a seller lists a fake item using someone else's genuine photos or official product shots.

TrueLuxe AI turns authentication into one step of the transaction, using nothing but a phone camera, with all inference running on the user's device:

1. **Photo quality and coverage** — resolution, sharpness and exposure checks; CLIP recognises which part each photo shows and asks for missing angles.
2. **Stolen-photo check** — perceptual hashing (mirror-aware) plus multi-crop CLIP embeddings for reverse image search, robust to crops, recompression, screenshots and watermarks.
3. **Detail pre-screen** — a linear model on CLIP embeddings produces an advisory detail score.
4. **Confidence routing** — automatic decisions are allowed only when the lower 95% bound of controlled-test accuracy is at least 95%. Until then every case goes to a human appraiser, who reviews the evidence in a console and records a reason.
5. **Verifiable certificate** — the verdict is signed with ECDSA P-256 and the whole certificate is encoded in a QR code. Anyone can verify it offline; changing one character breaks the signature. No server and no blockchain needed.

Every accuracy number in this repository is measured by us on public data, with the test set, sample size and limitations stated.

## 结果 Results

所有数字由下面「复现」一节的脚本生成，原始结果在 [`docs/results/`](docs/results/)。

### 1. 盗图检测（以图搜图）

把 1,010 张去重后的公开商品图当作「已收录网图」，从中抽 160 张，各做 8 种改图，检查能否找回原图；另取 200 张从未收录的照片（原图、裁剪、压缩各一份）做负样本。一半数据用来选阈值（负样本误报 ≤ 1%），另一半用来测试，下表是测试那一半。网图库每张存 11 个裁剪尺度的 CLIP 向量和正反两个 pHash；查询图取整图、去边框后的图、中心 70% 三个视图。

| 改图方式 | pHash | CLIP | 合并 |
|---|---|---|---|
| 裁掉四周 20% | 1% | 100% | 100% |
| 只留 60%（偏下） | 1% | 54% | 54% |
| 缩小一半 + JPEG 质量 20 | 99% | 35% | 99% |
| 左右镜像 | 100% | 88% | 100% |
| 手机截屏（加价格文字） | 0% | 54% | 54% |
| 加水印 | 99% | 81% | 100% |
| 调色 + 旋转 4° | 4% | 69% | 71% |
| 裁剪 + 缩小压缩 + 水印 | 0% | 11% | 11% |
| **全部（n=640）** | 38.0% | 61.4% | **73.6%** |
| 原创照片误报（n=300） | 0.0% | 1.0% | **1.0%** |

**网图库变大以后会怎样（2026-12-24）。** 阈值不变，把网图库分别缩到 25% / 50% / 75% / 100%（每档随机抽 40 次取平均）；原创照片从测试用的 100 张加到 333 张，每张 3 种版本，选阈值用过的 100 张不算在内。

| 网图库大小 | 改过的网图找回 | 原创照片被报警（n=999） |
|---|---|---|
| 253 | 80.8% | 1.7% |
| 505 | 77.6% | 1.9% |
| 758 | 74.9% | 2.0% |
| 1,010 | 73.6% | 2.3% |

库大到 4 倍，找回率掉约 7 个百分点，报警也在变多。真实网图库会比 1,010 张大得多，**这组数字不能直接搬到真实场景**，要在大库上重新选阈值。

1,010 张那一档一共标出 14 张照片，我们逐张对过图（[`ml/scale_review.csv`](ml/scale_review.csv)）：9 张其实和库里是同一张图的不同裁剪，是去重时漏掉的，报警是对的；5 张确实是不同的照片，被误判了。去掉那 9 张后，误报是 8/972 = 0.8%。只复查了被标出来的照片，没标出来的没有逐张看。

### 2. 细节鉴定：我们为什么不相信自己的 89%

数据：Kaggle 公开数据集 *Fake Brand Dataset*（prashanthgolla/fake-brand-data，CC BY-NC 4.0），1,559 张图，含 Gucci、LV、Nike、Adidas、Puma 的「真 / 假」两类。

| 测试 | 结果 |
|---|---|
| 直接训练（Gucci，n=335，按近重复分组 5 折 × 3 次交叉验证） | 准确率 **89.1%**（95% 区间 85–92%），AUC 0.94 |
| 审计：OCR 在「假货」图上读到 FAKE / REAL 等字样的比例 | 假货 30%，正品 2% |
| 审计：只用文件尺寸、长宽比、字节数猜标签 | AUC 0.68（0.5 为瞎猜） |
| 审计：同一张图同时被标成真和假 | 15 组（35 张，已剔除） |
| **受控测试：同一张对比图切出的真 / 假两半，直接训练的模型** | **24/51 = 47%**（p=0.78，和抛硬币没有区别） |
| 受控测试：CLIP 零样本（"authentic" vs "counterfeit" 提示词） | 25/51 = 49% |
| 受控测试：用成对样本训练（留一法） | 37/51 = 73%（95% 区间 59–83%，p=0.002）。这是「真假并排，挑出假的」的正确率；只看单件、没有对照时，按等方差正态假设换算约 66%（56–75%） |
| 跨品类：只用 Gucci/LV 的对训练，测 Nike/Adidas 的对 | 6/14 = 43%（没有迁移） |

正品图多是商家棚拍，假货图多是鉴定帖里带标注的局部特写，模型学到的是拍摄风格。受控测试把拍摄条件固定住（同一个人、同一盏灯、同一部手机），只剩商品本身的差别，结果接近随机。成对训练有提升：12 月 21 日把对照集从 37 对（Gucci、LV）扩到 51 对（加入 Nike 7 对、Adidas 7 对），留一法从 24/37 = 65%（p=0.10）升到 37/51 = 73%（p=0.002），第一次显著好于随机；原来 37 对在更大训练集下是 27/37，新加的 14 对是 10/14。但这个提升只在同品类内成立：只用 Gucci/LV 训练去测球鞋，6/14 = 43%，和随机一样。所以数据飞轮要按款式分别攒样本。学习曲线（6 → 30 对训练样本：56% → 63%，混合品类后同样样本数略低于之前的 57% → 65%）见 Demo 的「评测」页。

**扩充过程（2026-12-21）：** 人工逐张查看了 nike_fake（253 张）、adidas_fake（140 张）、puma_fake（91 张）的编号缩略图，以及三个品牌正品文件夹里 166 张编号网图（只找到和假货文件夹重复的对比图）。挑出 36 张「同一款、左右或上下并排、图上文字写明哪边是 Real/Authentic」的对比图写进 `ml/pairs_annotation.csv`（p063–p098）；两边颜色或款式不同、或分不清哪边是真的图没有收。切图后逐对目检，剔除 20 对（写进 `ml/pairs_excluded.csv`）：14 对切完仍看得到 REAL/FAKE 字样或贴纸（Puma 的 5 对全在此列；其中 1 对两件 T 恤图案也不同），5 对真假两边的标注颜色不同（正品画绿圈、假货画红圈，等于把答案写在图上），1 对两边不是同一件商品。剩下 16 对里 2 对是重复图，实际新增 14 对。另有 1 对新图与另一对相似度 0.94（未达 0.95 的去重线），去掉它结果是 37/50 = 74%，结论不变。

**所以产品这样设计：** AI 先做它已经做得可靠的事（盗图检测、拍照质检、角度识别），真假由鉴定师决定；鉴定师每判一件，就多一对同条件的训练样本。自动放行目前是关的，等受控测试的下限达到 95% 才打开。

### 3. 速度

单张照片在浏览器里完成质检、pHash、2–3 次 CLIP 推理和 1,010 × 11 个向量的检索。实测（2026-12-20，M 系列 MacBook，系统负载较高时的 Chrome）：每张 2.4–3.6 秒，页面会显示每张的实际耗时。2026-12-24 在电脑较空闲时重测：手机大小的无头 Chrome 里每张中位数约 0.3 秒，用开发者工具把 CPU 降速 4 倍后约 1.2 秒（各 5 张，`node video/speed.mjs`）。这是模拟，真手机还没有实测。模型首次加载约 88 MB，之后走浏览器缓存。

结论很直白：盗图检测对裁剪、镜像、加水印、重压缩已经可靠；对大幅裁剪、截屏和多种改动叠加还不行（11%–54%），这是下一步要补的。

### 4. 店主能省多少

用公开价格和上面的实测准确率，算一家二手店收一件货的平均成本。假货占 8%、真人看图 78 港元时，「手机初筛，可疑的转人工」在货价约 660–2,070 港元之间最省，每件最多省约 22 港元；更贵的货，每件都请真人看图更划算。假货比例、毛利等是假设，还没有店主数据。Demo 的「省多少」页可以自己拖参数，模型在 [`business/`](business/)。

## 架构 Architecture

```mermaid
flowchart LR
  A[手机拍照<br/>标准角度] --> B[拍照质检<br/>清晰度/曝光/分辨率]
  A --> C[CLIP ViT-B/32 q8<br/>浏览器内 WASM]
  C --> D[部位识别<br/>零样本]
  C --> E[盗图检测<br/>pHash + 多尺度 CLIP<br/>1,010 张网图库]
  C --> F[细节初筛 v0<br/>成对训练的线性模型]
  B & D & E & F --> G{置信度路由<br/>下限 ≥95% 才自动}
  G -->|盗图命中| H[拦截 + 转人工]
  G -->|未达门槛| I[鉴定师后台<br/>证据 + 结论 + 理由]
  I --> J[ECDSA P-256 签名证书<br/>二维码离线验真]
  I --> K[(成对训练样本<br/>数据飞轮)]
  K --> F
```

- 前端：纯静态页面（GitHub Pages），`docs/`。推理用 [transformers.js](https://github.com/huggingface/transformers.js) 加载 `Xenova/clip-vit-base-patch32` 的 8-bit 量化视觉模型。
- 评测：`ml/` 下的 Node 脚本用**同一个量化模型、同一份 pHash 代码**（`docs/js/phash.js`）计算特征，保证线上线下一致；Python 脚本做审计、交叉验证和受控测试。
- 证书：`docs/js/cert.js`，WebCrypto ECDSA P-256 + SHA-256，对规范化 JSON 签名。

## 运行步骤 How to run

### 只看 Demo
打开 <https://hongjin-he.github.io/TrueLuxe-AI/>。「鉴定」页可以用示例照片；「鉴定师」页处理案件、签发证书；「验证」页扫码或粘贴证书验真，还有篡改测试；「省多少」页算店主用哪种鉴定方式最省；「评测」页是全部结果。

### 用自己的照片试
1. 手机打开上面的网址，停在「鉴定」页。第一次要等约 88 MB 的模型下完，最好连 Wi-Fi。
2. 选品牌，写款式。
3. 点「拍照」一张一张拍，或点「从相册选」一次选多张。要 5 张：整体、Logo、走线、五金、标签或编码。
4. 每张照片下面会显示认出的部位、质量是否合格、有没有命中网图。不合格的删掉重拍。
5. 点「开始鉴定」，再到「鉴定师」页看证据、下结论、出证书。

照片要求：自己拍的原图，不要截图、拼图或加滤镜；短边至少 300 像素；光线均匀、不糊；JPG、PNG 或 WebP。照片不会上传，都在手机里算。

现在能信的和不能信的：盗图检测、照片质量、部位识别可以看；**真假由鉴定师定**，细节分只作参考。盗图库只有 1,010 张，没命中不等于一定是自己拍的。

### 本地运行 Demo
```bash
git clone https://github.com/hongjin-he/TrueLuxe-AI.git
cd TrueLuxe-AI/docs
python3 -m http.server 8000
```
浏览器打开 <http://localhost:8000>。需要联网下载模型（huggingface.co，失败时自动改用 hf-mirror.com）。

### 复现评测（约 1 小时，CPU 即可）
需要 Node ≥ 20、Python ≥ 3.10、tesseract、Kaggle API。
```bash
pip install numpy scikit-learn pillow
cd ml && npm install && cd ..
kaggle datasets download -d prashanthgolla/fake-brand-data -p data/raw/fakebrand --unzip
node ml/text_embed.mjs docs/model/prompts.json
node ml/embed.mjs data/raw/fakebrand/train data/feats/fakebrand.jsonl
bash ml/ocr_audit.sh data/raw/fakebrand/train data/ocr
python3 ml/select_samples.py data/feats/fakebrand.jsonl docs/model/prompts.json data/raw/fakebrand/train docs/samples
python3 ml/train_eval.py data/feats/fakebrand.jsonl docs/model/prompts.json docs docs/samples/samples.json
python3 ml/make_pairs.py ml/pairs_annotation.csv data/raw/fakebrand/train data/pairs
node ml/embed.mjs data/pairs data/feats/pairs.jsonl
python3 ml/pairs_eval.py data/feats/fakebrand.jsonl data/feats/pairs.jsonl ml/pairs_annotation.csv ml/pairs_excluded.csv docs/model/prompts.json docs/results/pairs_results.json
node ml/stolen_eval.mjs data/raw/fakebrand/train data/feats/fakebrand.jsonl docs/samples/samples.json docs
node ml/stolen_scale.mjs data/raw/fakebrand/train data/feats/fakebrand.jsonl docs/samples/samples.json docs
node ml/make_demo_samples.mjs data/raw/fakebrand/train docs
```
`ml/pairs_annotation.csv` 是人工从对比图上的文字读出的「哪一半是正品」；`ml/pairs_excluded.csv` 列出裁剪后仍能看到标签字样、因此被剔除的对，以及剔除原因。

### 录制演示视频
```bash
cd video && npm install && cd ..
node video/record.mjs short video/out   # 约 1 分钟
node video/record.mjs long video/out    # 约 2 分 25 秒
```
用本机 Chrome 无头模式录屏，字幕直接烧进画面，同时输出 `.srt`。字幕里的准确率从 `docs/results/` 读取，成本从 `docs/js/cost.js` 计算。成片在 [`docs/video/`](docs/video/)。

## 局限 Limitations

- 受控测试只有 51 对（Gucci 25、LV 12、Nike 7、Adidas 7），置信区间仍宽（59–83%）；跨品类不迁移（Gucci/LV → 球鞋 43%），同品类内不同款式、不同部位之间的泛化没有单独测。对比图来自网上鉴定帖，切图后部分仍带手指 emoji、红框等标注（只保留真假两边都有、颜色相同的）。
- 盗图库只有 1,010 张；库从 253 张加到 1,010 张时，找回率从 80.8% 降到 73.6%，报警从 1.7% 升到 2.3%；库再大多少会怎样没有测，阈值需要在大库上重新标定。真实部署要接入爬虫和平台商品库。
- 演示里的证书用仓库中公开的 demo 私钥在浏览器签名，只能证明流程；正式版私钥放在服务器 HSM，验证方式不变。
- 案件队列存在浏览器本地（localStorage），没有多用户后端。
- 数据集许可为 CC BY-NC 4.0，只用于非商业演示；商业化需要自建数据，来源是鉴定师复核产生的成对样本。
- 商业计划书里「最高 99.86% 识别率」没有出处，本项目不引用。

## 团队 Team

- HE Hongjin（[@hongjin-he](https://github.com/hongjin-he)）
- 其他成员待补（收到 GitHub 用户名后加入）

## 项目来源 Origin & credit

TrueLuxe AI 的商业构想来自 HKUST ISOM2010 L01 Project Group 9 的商业计划书《TrueLuxe AI – An AI-powered mobile APP that accurately and efficiently authenticates second-hand luxury goods》（2026-05-03），作者：FENG Boyuan、LUO Ruihong、PAN Yining、WANG Yaxi、WU Peixuan、ZHAO Ruyi。本仓库的代码、模型和 demo 是为本次黑客松从零新建的。

The business concept comes from the HKUST ISOM2010 L01 Group 9 business plan (3 May 2026) by the authors above. All code, models and the demo in this repository are built from scratch for this hackathon.

数据与模型：Kaggle *Fake Brand Dataset*（prashanthgolla，CC BY-NC 4.0）；OpenAI CLIP ViT-B/32（MIT），量化版来自 Xenova；transformers.js（Apache-2.0）；qrcode-generator（MIT）。

---
仓库第一版登记的想法 CrashReplay 已归档在 [`_archive_crashreplay/`](_archive_crashreplay/)，与本项目无关。

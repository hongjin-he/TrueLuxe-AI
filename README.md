# TrueLuxe AI · 二手奢侈品 AI 鉴定

**一句话：** 卖家用手机按标准角度拍几张照片，TrueLuxe AI 在几秒内完成「盗图检测 + 细节鉴定」，拿不准的转给人工鉴定师复核，最后签发一张扫码即可验真的数字证书。不需要显微镜，也不需要任何专用硬件。

> Hackbridge Global AI Hackathon 2027（Cambridge × Hong Kong）· 赛道 05 AI × Business 产业落地

## 想法（中文）

二手奢侈品买卖最大的障碍是信任。买家隔着屏幕摸不到实物，担心买到假货；卖家明明是正品，却很难自证，只能接受压价，或者把货寄给鉴定机构，等上 3–5 天、付一笔不低的费用。现有的 AI 鉴定工具大多要配专用显微镜，主要服务 B2B 商家，进不了闲鱼这类开放的 C2C 交易流程。线上还有另一类常见骗局：卖家盗用别人的正品图片或官网图来卖假货，买家根本无从分辨。

TrueLuxe AI 把鉴定做成交易流程里的一步，分四层：

1. **盗图检测**：用感知哈希加 CLIP 图像向量做以图搜图，查这组照片是不是网图，或者是不是从别人的商品页盗来的。裁剪、压缩、截屏、加水印之后照样能认出来。
2. **细节鉴定**：针对一个具体品类，用视觉模型分析走线、logo、五金这些细节，给出真伪概率。
3. **置信度路由**：模型有把握就直接出结果；拿不准（比如遇到「超 A 货」）就自动进入人工鉴定师的复核队列，鉴定师在后台复核并留下理由。
4. **可验证证书**：每份鉴定结果都签发带数字签名的证书，附二维码，任何人扫码都能核对证书有没有被篡改。

所有准确率数字都由我们在公开数据集上自己测出，写明测试集、样本量和局限，不引用无出处的数字。

## Idea (English)

Trust is the bottleneck of the second-hand luxury market. Buyers cannot touch the item, so they fear counterfeits; honest sellers cannot easily prove authenticity, so they accept lower prices or ship the item to an authentication service and wait 3–5 days for a costly report. Existing AI authenticators mostly require dedicated microscope hardware and serve B2B merchants, so they do not fit open C2C marketplaces such as Xianyu. A second common fraud is photo theft: a seller lists a fake item using someone else's genuine photos or official product shots.

TrueLuxe AI turns authentication into one step of the transaction, using nothing but a phone camera:

1. **Stolen-photo check** — perceptual hashing plus CLIP embeddings for reverse image search, robust to crops, recompression, screenshots and watermarks.
2. **Detail authentication** — a vision model scores fine details (stitching, logo, hardware) for one narrow product category and outputs a probability.
3. **Confidence routing** — confident results are returned instantly; uncertain cases ("super-fakes") go to a human appraiser review queue with a reviewer console.
4. **Verifiable certificate** — every result is issued as a digitally signed certificate with a QR code that anyone can scan to check it has not been altered.

Every accuracy number in this repository is measured by us on public data, with the test set, sample size and limitations stated.

## 团队 Team

- HE Hongjin（[@hongjin-he](https://github.com/hongjin-he)）
- 其他成员待补（收到 GitHub 用户名后加入）

## 项目来源 Origin & credit

TrueLuxe AI 的商业构想来自 HKUST ISOM2010 L01 Project Group 9 的商业计划书《TrueLuxe AI – An AI-powered mobile APP that accurately and efficiently authenticates second-hand luxury goods》（2026-05-03），作者：FENG Boyuan、LUO Ruihong、PAN Yining、WANG Yaxi、WU Peixuan、ZHAO Ruyi。本仓库的代码、模型和 demo 是为本次黑客松从零新建的。

The business concept comes from the HKUST ISOM2010 L01 Group 9 business plan (3 May 2026) by the authors above. All code, models and the demo in this repository are built from scratch for this hackathon.

## 运行步骤 How to run

（12/28 检查点前补充）

---
仓库第一版登记的想法 CrashReplay 已归档在 [`_archive_crashreplay/`](_archive_crashreplay/)，与本项目无关。

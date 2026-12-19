"""Build the pitch deck (pitch/TrueLuxe_AI_pitch.pptx) from the evaluation results.
Every number on the slides is read from docs/results/*.json or cited in pitch/sources.md.
Usage: python3 pitch/build_deck.py
"""
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "pitch"
ASSETS = OUT / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)
R = lambda f: json.load(open(ROOT / "docs" / "results" / f))
A, P, S = R("auth_results.json"), R("pairs_results.json"), R("stolen_results.json")

for f in ["/System/Library/Fonts/Hiragino Sans GB.ttc", "/System/Library/Fonts/STHeiti Medium.ttc"]:
    if Path(f).exists():
        font_manager.fontManager.addfont(f)
        plt.rcParams["font.family"] = font_manager.FontProperties(fname=f).get_name()
        break
plt.rcParams["axes.unicode_minus"] = False

INK, GOLD, PAPER, MUTE = RGBColor(0x14, 0x11, 0x0D), RGBColor(0xB8, 0x91, 0x3F), RGBColor(0xFA, 0xF7, 0xF2), RGBColor(0x7A, 0x70, 0x62)
OK, BAD = RGBColor(0x2F, 0x7D, 0x4F), RGBColor(0xB4, 0x37, 0x2F)
FONT = "PingFang SC"
pct = lambda v: f"{v * 100:.0f}%"


# ---------------- charts ----------------
def chart_truth():
    g = A["models"]["gucci"]["all_images"]
    names = ["公开数据直接训练\n（交叉验证）", "同一模型\n受控真假对照", "CLIP 零样本\n受控真假对照", "成对样本训练\n受控（留一法）"]
    vals = [g["acc"], P["naive_model"]["pairwise_acc"], P["zero_shot"]["pairwise_acc"], P["paired_model_loo"]["pairwise_acc"]]
    lo = [g["acc_ci95"][0], P["naive_model"]["ci95"][0], P["zero_shot"]["ci95"][0], P["paired_model_loo"]["ci95"][0]]
    hi = [g["acc_ci95"][1], P["naive_model"]["ci95"][1], P["zero_shot"]["ci95"][1], P["paired_model_loo"]["ci95"][1]]
    fig, ax = plt.subplots(figsize=(7.2, 3.8), dpi=200)
    cols = ["#9c9488", "#b4372f", "#b7791f", "#2f7d4f"]
    ax.bar(names, vals, color=cols, width=0.62, yerr=[[v - l for v, l in zip(vals, lo)], [h - v for v, h in zip(vals, hi)]], capsize=4, ecolor="#555")
    ax.axhline(0.5, color="#333", ls="--", lw=1); ax.text(3.42, 0.51, "抛硬币 50%", ha="right", fontsize=9, color="#333")
    for i, v in enumerate(vals):
        ax.text(i, v + 0.06, pct(v), ha="center", fontsize=13, weight="bold")
    ax.set_ylim(0, 1.08); ax.set_yticks([0, .25, .5, .75, 1]); ax.set_yticklabels(["0", "25%", "50%", "75%", "100%"])
    ax.spines[["top", "right"]].set_visible(False); ax.tick_params(axis="x", labelsize=10)
    ax.set_title("细节鉴定：看似 89%，控制拍摄条件后接近随机（误差线 = 95% 区间）", fontsize=11)
    fig.tight_layout(); fig.savefig(ASSETS / "truth.png"); plt.close(fig)


def chart_stolen():
    tn = {"crop80": "裁掉20%", "crop60": "只留60%", "jpeg20": "缩小+压缩", "mirror": "镜像", "screenshot": "截屏", "watermark": "加水印", "color_rotate": "调色+旋转", "combo": "组合"}
    keys = list(S["per_transform"])
    fig, ax = plt.subplots(figsize=(7.2, 3.6), dpi=200)
    x = range(len(keys))
    ax.bar([i - 0.27 for i in x], [S["per_transform"][k]["phash"] for k in keys], 0.27, color="#cdbfa6", label="仅 pHash")
    ax.bar([i for i in x], [S["per_transform"][k]["clip"] for k in keys], 0.27, color="#b8913f", label="仅 CLIP")
    ax.bar([i + 0.27 for i in x], [S["per_transform"][k]["fused"] for k in keys], 0.27, color="#2f7d4f", label="合并")
    ax.set_xticks(list(x)); ax.set_xticklabels([tn[k] for k in keys], fontsize=9.5)
    ax.set_ylim(0, 1.05); ax.set_yticks([0, .5, 1]); ax.set_yticklabels(["0", "50%", "100%"])
    ax.legend(frameon=False, fontsize=9, ncol=3, loc="upper center", bbox_to_anchor=(0.5, 1.13))
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout(); fig.savefig(ASSETS / "stolen.png"); plt.close(fig)


def chart_curve():
    lc = P["learning_curve"]
    fig, ax = plt.subplots(figsize=(5.2, 3.2), dpi=200)
    n = [r[0] for r in lc]; m = [r[1] for r in lc]
    ax.fill_between(n, [r[2] for r in lc], [r[3] for r in lc], color="#e9dcc0")
    ax.plot(n, m, "o-", color="#8a6a26", lw=2)
    ax.axhline(0.5, color="#333", ls="--", lw=1)
    ax.set_xlabel("成对训练样本数（鉴定师每判一件 +1）"); ax.set_ylabel("留出对照准确率")
    ax.set_ylim(0.3, 0.9); ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout(); fig.savefig(ASSETS / "curve.png"); plt.close(fig)


chart_truth(); chart_stolen(); chart_curve()

# ---------------- slides ----------------
prs = Presentation()
prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
BLANK = prs.slide_layouts[6]


def box(slide, x, y, w, h, fill=None, line=None):
    s = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    s.adjustments[0] = 0.08
    if fill: s.fill.solid(); s.fill.fore_color.rgb = fill
    else: s.fill.background()
    if line: s.line.color.rgb = line; s.line.width = Pt(1)
    else: s.line.fill.background()
    s.shadow.inherit = False
    return s


def text(slide, x, y, w, h, runs, size=18, color=INK, bold=False, align=PP_ALIGN.LEFT, spacing=1.15):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame; tf.word_wrap = True
    paras = runs if isinstance(runs, list) else [runs]
    for i, p in enumerate(paras):
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.alignment = align; para.line_spacing = spacing
        segs = p if isinstance(p, tuple) else (p,)
        for seg in segs:
            t, kw = (seg, {}) if isinstance(seg, str) else seg
            r = para.add_run(); r.text = t
            r.font.name = FONT; r.font.size = Pt(kw.get("size", size)); r.font.bold = kw.get("bold", bold)
            r.font.color.rgb = kw.get("color", color)
    return tb


def frame(title, tag, n):
    s = prs.slides.add_slide(BLANK)
    s.background.fill.solid(); s.background.fill.fore_color.rgb = PAPER
    text(s, 0.6, 0.35, 9.5, 0.8, title, size=30, bold=True)
    if tag:
        b = box(s, 10.35, 0.45, 2.4, 0.5, fill=INK)
        tf = b.text_frame; tf.paragraphs[0].alignment = PP_ALIGN.CENTER
        r = tf.paragraphs[0].add_run(); r.text = tag; r.font.size = Pt(13); r.font.name = FONT; r.font.color.rgb = RGBColor(0xD8, 0xB5, 0x6A); r.font.bold = True
    text(s, 0.6, 7.0, 12, 0.3, f"TrueLuxe AI · Hackbridge 2027 · {n}", size=10, color=MUTE)
    return s


def stat(s, x, y, big, small, color=INK, w=2.9):
    box(s, x, y, w, 1.45, fill=RGBColor(0xFF, 0xFF, 0xFF), line=RGBColor(0xE6, 0xDF, 0xD3))
    text(s, x + 0.2, y + 0.12, w - 0.4, 0.7, big, size=30, bold=True, color=color)
    text(s, x + 0.2, y + 0.8, w - 0.4, 0.6, small, size=12, color=MUTE)


g = A["models"]["gucci"]["all_images"]
shot = lambda n: ASSETS / n

# 1 cover
s = prs.slides.add_slide(BLANK)
s.background.fill.solid(); s.background.fill.fore_color.rgb = INK
text(s, 0.9, 1.6, 11, 1.2, [(("TrueLuxe ", {"color": RGBColor(0xF3, 0xEA, 0xD9)}), ("AI", {"color": RGBColor(0xD8, 0xB5, 0x6A)}))], size=60, bold=True)
text(s, 0.9, 2.9, 11, 1, "手机拍照的二手奢侈品鉴定：盗图检测 · 拍照质检 · 鉴定师复核 · 扫码验真的签名证书", size=24, color=RGBColor(0xF3, 0xEA, 0xD9))
text(s, 0.9, 4.1, 11, 1.4, ["不需要显微镜，不需要专用硬件；模型在用户手机上运行，照片不出设备。",
                            "所有准确率都在公开数据上实测，并写明我们自己查出来的问题。"], size=18, color=RGBColor(0xCF, 0xC4, 0xB0))
text(s, 0.9, 6.2, 11.5, 0.8, "Hackbridge Global AI Hackathon 2027 · 赛道 05 AI × Business 产业落地 · hongjin-he.github.io/TrueLuxe-AI", size=14, color=RGBColor(0xB8, 0x91, 0x3F))

# 2 problem
s = frame("问题：二手奢侈品卡在「信任」上", "问题价值 20%", 2)
stat(s, 0.6, 1.4, "$210–220B", "全球二手时尚与奢侈品市场（2025），2030 年预计 $320–360B，年增约 10%（BCG × Vestiaire）", w=4.0)
stat(s, 4.8, 1.4, "几天 · ¥百元级", "寄送实物鉴定的时间与费用（闲鱼验货宝箱包约 ¥100–200，第三方报道，以 App 内为准）", w=4.0)
stat(s, 9.0, 1.4, "$119+/月", "Entrupy 起步套餐，并且要配它的专用显微镜硬件（官网定价页）", w=3.75)
text(s, 0.6, 3.2, 12.1, 3.5, [
    (("买家：", {"bold": True}), "隔着屏幕摸不到实物，怕买到假货，宁可不买。"),
    (("卖家：", {"bold": True}), "正品也难自证，只能被压价，或者把货寄出去等鉴定。"),
    (("平台：", {"bold": True}), "人工鉴定贵、慢、难扩容；还有一类骗局专门盗用别人的正品图卖假货，买家根本分不出。"),
    (("空白：", {"bold": True}), "得物有自研 AI 鉴别，但走的是「先寄到仓库、再鉴别发货」；Entrupy 要专用硬件。开放的 C2C 交易（闲鱼、小红书、朋友圈）在下单前没有可用的工具。"),
], size=19, spacing=1.35)

# 3 solution
s = frame("方案：把鉴定变成交易里的一步", "产品", 3)
steps = [("① 拍照质检", "清晰度、曝光、分辨率；AI 识别拍的是哪个部位，缺角度就提示补拍"),
         ("② 盗图检测", "pHash + 多尺度 CLIP 以图搜图：截屏、裁剪、加水印的网图照样认出"),
         ("③ 细节初筛", "CLIP 向量上的线性模型，给出参考分"),
         ("④ 置信度路由", "受控测试下限 ≥95% 才自动放行；现在全部转鉴定师"),
         ("⑤ 签名证书", "ECDSA 签名写进二维码，任何人扫码离线验真")]
for i, (h, d) in enumerate(steps):
    y = 1.35 + i * 1.08
    box(s, 0.6, y, 5.6, 0.95, fill=RGBColor(0xFF, 0xFF, 0xFF), line=RGBColor(0xE6, 0xDF, 0xD3))
    text(s, 0.8, y + 0.08, 5.3, 0.9, [((h, {"bold": True, "size": 17}),), (d,)], size=13)
if shot("scan.png").exists():
    s.shapes.add_picture(str(shot("scan.png")), Inches(6.5), Inches(1.35), height=Inches(5.4))

# 4 tech
s = frame("技术实现：全部在浏览器里跑", "技术实现 30%", 4)
text(s, 0.6, 1.3, 6.2, 5.4, [
    (("视觉模型：", {"bold": True}), "CLIP ViT-B/32，8-bit 量化，transformers.js + WebAssembly；服务器推理成本为零，照片不出设备。"),
    (("线上线下一致：", {"bold": True}), "评测脚本用同一个量化模型、同一份 pHash 代码算特征。"),
    (("盗图检测：", {"bold": True}), f"pHash（含镜像）+ 11 个裁剪尺度的网图向量 + 3 个查询视图；第二条规则看「最佳匹配领先第二名多少」。阈值在一半数据上定、另一半上测。"),
    (("证书：", {"bold": True}), "WebCrypto ECDSA P-256 对规范化 JSON 签名，整张证书编进二维码，离线验真，篡改即失效。"),
    (("可复现：", {"bold": True}), "README 里一串命令从下载数据跑到全部结果，约 1 小时，CPU 即可。"),
], size=15, spacing=1.3)
s.shapes.add_picture(str(ASSETS / "stolen.png"), Inches(6.9), Inches(1.4), width=Inches(6.0))
stat(s, 6.9, 4.75, pct(S["overall"]["fused"]), f"改过的网图被找回（n={S['n_pos_queries']}）", color=OK, w=2.9)
stat(s, 9.95, 4.75, f"{S['false_alarm_rate']['fused'] * 100:.1f}%", f"原创照片误报（n={S['n_neg_queries']}）", color=OK, w=2.9)

# 5 honest evaluation
s = frame("我们为什么不相信自己的 89%", "技术实现 30%", 5)
s.shapes.add_picture(str(ASSETS / "truth.png"), Inches(0.5), Inches(1.3), width=Inches(7.3))
text(s, 8.05, 1.35, 4.8, 5.4, [
    (("审计发现：", {"bold": True}),),
    f"· 「假货」图上印着 FAKE/REAL 字样的占 {pct(A['audit']['gucci']['label_word_rate_fake'])}（正品 {pct(A['audit']['gucci']['label_word_rate_genuine'])}）",
    f"· 只看文件尺寸就能猜标签：AUC {A['audit']['gucci']['metadata_only_auc']:.2f}",
    f"· {A['dataset']['conflicting_label_groups']} 组图片同时被标成真和假",
    (("受控测试：", {"bold": True}),),
    f"从同一张对比图切出真假两半（同一个人、同一盏灯），共 {P['paired_model_loo']['n']} 对。直接训练的模型 {pct(P['naive_model']['pairwise_acc'])}，和抛硬币一样。",
    (("结论：", {"bold": True}),),
    "公开数据训练不出可靠的自动鉴定。所以自动放行先关着，真假交给鉴定师。",
], size=14, spacing=1.3)

# 6 innovation
s = frame("创新：可验证的部分先上线，其余靠数据飞轮", "创新 20%", 6)
text(s, 0.6, 1.3, 6.4, 5.5, [
    (("1. 不靠硬件：", {"bold": True}), "手机照片 + 浏览器端模型，和 Entrupy 的显微镜方案相比，边际成本接近零。"),
    (("2. 先防盗图：", {"bold": True}), "C2C 里最常见、也最容易自动化的骗局先拦住，这一层现在就可靠。"),
    (("3. 诚实路由：", {"bold": True}), "自动放行看的是受控测试的置信下限，而不是好看的交叉验证分数。"),
    (("4. 成对数据飞轮：", {"bold": True}), "鉴定师每复核一件，系统就存下一对同条件的真假样本，正好是公开数据缺的那种。样本越多，细节模型越准；过线后自动放行才打开。"),
    (("5. 不上链的可信证书：", {"bold": True}), "签名 + 二维码就能防篡改，不付 gas、不等出块，用户扫码即验。"),
], size=15, spacing=1.35)
s.shapes.add_picture(str(ASSETS / "curve.png"), Inches(7.3), Inches(1.5), width=Inches(5.6))
text(s, 7.3, 5.15, 5.6, 1.4, f"成对样本从 6 对增加到 30 对，留出对照准确率从 {pct(P['learning_curve'][0][1])} 升到 {pct(P['learning_curve'][-1][1])}（阴影为 10–90% 区间）。样本还少，趋势需要更多数据确认。", size=12, color=MUTE)

# 7 completeness
s = frame("完成度：今天就能用的端到端流程", "完成度 15%", 7)
items = [("在线 Demo", "hongjin-he.github.io/TrueLuxe-AI · 手机和电脑都能打开"),
         ("卖家端", "填信息 → 按角度拍照 → 每张即时出质检、部位、盗图结果"),
         ("鉴定师后台", "案件队列、AI 证据、结论与理由、一键签发证书"),
         ("验证页", "扫码验签；内置篡改测试"),
         ("评测页", "全部结果与局限，数字直接读仓库里的结果文件"),
         ("开源仓库", "代码、评测脚本、人工标注表、剔除理由、录屏脚本，一串命令可复现")]
for i, (h, d) in enumerate(items):
    y = 1.3 + i * 0.9
    box(s, 0.6, y, 6.6, 0.78, fill=RGBColor(0xFF, 0xFF, 0xFF), line=RGBColor(0xE6, 0xDF, 0xD3))
    text(s, 0.8, y + 0.12, 6.3, 0.6, [((h + "  ", {"bold": True}), (d, {"color": MUTE}))], size=14)
for f, x in [("review.png", 7.5), ("verify.png", 10.2)]:
    if shot(f).exists():
        s.shapes.add_picture(str(shot(f)), Inches(x), Inches(1.3), width=Inches(2.55))

# 8 business
s = frame("商业：先做卖家的「下单前鉴定」", "问题价值 · 商业", 8)
text(s, 0.6, 1.3, 6.2, 5.6, [
    (("用户：", {"bold": True}), "闲鱼、小红书、朋友圈里卖二手包和鞋的个人卖家与小商家；买家免费扫码验证书。"),
    (("收入：", {"bold": True}), "按次收费（盗图检测 + 鉴定师复核）、卖家订阅、平台 API。定价要锚定真实对标：Entrupy 起步套餐约 $119/月，闲鱼验货宝箱包约 ¥100–200 一次（第三方报道）。计划书里 $800/月的个人档明显偏高，需要用户访谈重新定价。"),
    (("成本：", {"bold": True}), "AI 推理在用户设备上，服务器只存证书和案件；主要成本是鉴定师的时间，AI 用来压缩每件的复核时长。"),
    (("护城河：", {"bold": True}), "鉴定师复核积累的同条件成对样本，以及证书带来的买家端传播（每张证书都是一次获客）。"),
], size=14, spacing=1.3)
text(s, 7.1, 1.3, 5.7, 5.6, [
    (("竞争格局（Five Forces 摘要）", {"bold": True, "size": 16}),),
    "· 现有对手：得物自研 AI 鉴别（官方称 2–5 秒出报告），但在自家平台、先寄仓库；Entrupy 要专用硬件。",
    "· 平台议价与包抄：闲鱼有验货宝，平台自己做的风险高 → 定位成给平台导流的「下单前初筛」，减少无效寄检。",
    "· 替代品：人工鉴定和寄检会一直存在，我们把它变成流程里的最后一步，而不是第一步。",
    "· 新进入者：模型可以复制，成对数据和鉴定师网络难复制。",
    (("与闲鱼等平台合作是目标，目前没有任何合作关系。", {"color": BAD}),),
], size=13, spacing=1.3)

# 9 roadmap / presentation
s = frame("下一步：三个关口", "表达与答辩 15%", 9)
gates = [("1 月 · 半决赛前", "接入 3–5 位合作鉴定师，收集 ≥200 对同条件样本（Gucci Ace 一个款）", "看：受控准确率与置信下限"),
         ("3 月", "盗图库扩到 10 万张公开商品图，在大库上重新标定阈值", "看：误报 ≤1% 时的召回率"),
         ("6 月", "下限 ≥95% 时打开该款式的自动放行；其余继续人工", "看：自动放行比例、复核时长")]
for i, (when, what, check) in enumerate(gates):
    x = 0.6 + i * 4.15
    box(s, x, 1.4, 3.95, 3.3, fill=RGBColor(0xFF, 0xFF, 0xFF), line=GOLD)
    text(s, x + 0.2, 1.55, 3.6, 3.0, [((when, {"bold": True, "size": 18, "color": GOLD}),), (what,), ((check, {"color": MUTE, "size": 13}),)], size=15, spacing=1.35)
text(s, 0.6, 5.0, 12.2, 1.8, [
    (("我们想要的：", {"bold": True}), "合作鉴定师、二手平台的试点、以及评委对受控评测方法的批评。"),
    (("我们不说的：", {"bold": True}), "「99.86% 准确率」「已与闲鱼合作」——这些没有证据，我们不说。"),
], size=17, spacing=1.4)

# 10 team & sources
s = frame("团队与来源", None, 10)
text(s, 0.6, 1.3, 12.2, 5.5, [
    (("商业构想：", {"bold": True}), "HKUST ISOM2010 L01 Project Group 9 商业计划书（2026-05-03）：FENG Boyuan、LUO Ruihong、PAN Yining、WANG Yaxi、WU Peixuan、ZHAO Ruyi。"),
    (("黑客松实现：", {"bold": True}), "代码、模型、Demo 为本次比赛从零新建：github.com/hongjin-he/TrueLuxe-AI"),
    (("数据：", {"bold": True}), "Kaggle Fake Brand Dataset（prashanthgolla，CC BY-NC 4.0），仅用于非商业演示。"),
    (("市场数据：", {"bold": True}), "BCG × Vestiaire Collective《Resale's Next Chapter》（2025-10）。"),
    (("对标：", {"bold": True}), "Entrupy 官网定价页；得物 AI 鉴别（澎湃新闻 2025 进博会、2026 WAIC 报道，数字为公司口径）；闲鱼验货宝费用（第三方报道）。"),
    "完整链接见仓库 pitch/sources.md。",
], size=15, spacing=1.4)

prs.save(OUT / "TrueLuxe_AI_pitch.pptx")
print("wrote", OUT / "TrueLuxe_AI_pitch.pptx")

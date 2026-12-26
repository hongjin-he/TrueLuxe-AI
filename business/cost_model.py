#!/usr/bin/env python3
"""TrueLuxe 期望成本模型：一家二手店收一件货，用哪种鉴定方式平均亏得最少？

只用标准库。运行：python3 cost_model.py
每个参数都标了来源：[实测]=我们仓库的结果，[公开价]=官网价格，[推算]=由前两者算出，[假设]=没有数据，自己定的。
单位：港元/件。1 美元按 7.8 港元 [假设]。

一件货的期望成本 = 鉴定费 + 漏掉假货的损失 + 冤枉真货的损失
  漏假：p × (1-Se) × L × V      p 假货比例，Se 假货识别率，L 收到假货亏掉货价的几成，V 货价
  冤枉：(1-p) × (1-Sp) × m × V  Sp 真货通过率，m 一单的毛利率
"""
import csv, math, os
from statistics import NormalDist
ND = NormalDist()
HERE = os.path.dirname(os.path.abspath(__file__))


def single_item_acc(pair_acc):
    """51 对测试是「真假并排，挑出假的」，等于 AUC。真实场景只有一件货、没有对照。
    按等方差正态假设换算成单件、两类错误相等时的正确率：Phi(z(AUC)/sqrt2)。[推算]"""
    return ND.cdf(ND.inv_cdf(pair_acc) / math.sqrt(2))


BASE = dict(
    p=0.08,          # [假设] 假货比例。参照 Entrupy 2025 年「未能确认」8.1%、Bunjang 约 7%，两者都不等于确证假货率
    L=1.0,           # [假设] 收到假货亏掉整件货价（买断模式）；寄售模式会低很多
    m=0.15,          # [假设] 一单毛利率
    pair=37 / 51,    # [实测] 细节检测，成对测试 37/51
    g=0.10,          # [假设] 问题货里，用了盗图、而且原图恰好在我们图库里的比例
    r_stolen=0.736,  # [实测] 盗图找回率
    f_stolen=0.010,  # [实测] 原创照片误报率
    drop=0.10,       # [假设] 被误报的诚实卖家，嫌重拍麻烦而走掉的比例
    c_app=5.0,       # [假设] 手机初筛每件的成本，主要是店员拍照的时间
    c_human=78.0,    # [公开价] LegitApp 包袋 10 美元起（3 小时）
    se_h=0.95, sp_h=0.98,   # [假设] 真人看图的识别率。同行自称 99.9%+，没有公开测试，这里往低取
    c_spec=195.0,    # [公开价] Entrupy LV/Gucci 档 5 个 token，21-28 美元，取中间约 25 美元
    se_s=0.99, sp_s=0.97,   # [假设] Entrupy 自称 99.86%，没有公开测试；真货有时会「未能确认」
    guar=0.8,        # [假设] 漏掉的假货里，能按担保赔回来的比例（担保只赔付费商家，有条款）
    c_inp=350.0,     # [公开价+假设] 香港门店面鉴 300 港元，加 50 港元路费和时间
    se_i=0.99, sp_i=0.99,   # [假设]
)
NAMES = {
    'none': '不鉴定', 'stolen': '只用手机查盗图', 'app': '只用手机初筛，机器直接拍板', 'triage': '手机初筛，可疑的转人工',
    'human': '全部真人看图', 'app_human': '手机查盗图，其余全部真人看图',
    'spec': '专业 AI 服务（Entrupy 档）', 'inp': '门店当面鉴定',
    'rival': '对手的纯 AI 档（Clue:be 5 美元）'}
PHONE = ('stolen', 'app', 'triage', 'app_human')


def costs(V, **kw):
    q = {**BASE, **kw}
    p, L, m = q['p'], q['L'], q['m']
    a = q.get('acc', single_item_acc(q['pair']))      # 单件细节检测，Se = Sp = a
    se_d, sp_d = q.get('se_d', a), q.get('sp_d', a)

    def plain(fee, se, sp, refund=0.0):
        return fee + p*(1-se)*(1-refund)*L*V + (1-p)*(1-sp)*m*V

    # 第一步盗图检测：命中的请卖家当场重拍。盗图的人拍不出来，出局；诚实卖家少数会走掉
    out = p*q['g']*q['r_stolen']                      # 被挡掉的问题货
    left_g = (1-p)*(1-q['f_stolen']*q['drop'])        # 留下的真货
    left_p = p - out
    pre = q['c_app'] + (1-p)*q['f_stolen']*q['drop']*m*V

    r = {}
    r['none'] = p*L*V
    r['stolen'] = pre + left_p*L*V
    r['app'] = pre + left_p*(1-se_d)*L*V + left_g*(1-sp_d)*m*V
    flagged = left_p*se_d + left_g*(1-sp_d)
    r['triage'] = (pre + flagged*q['c_human'] + left_p*(1-se_d*q['se_h'])*L*V
                   + left_g*(1-sp_d)*(1-q['sp_h'])*m*V)
    r['human'] = plain(q['c_human'], q['se_h'], q['sp_h'])
    r['app_human'] = (pre + (left_p+left_g)*q['c_human'] + left_p*(1-q['se_h'])*L*V
                      + left_g*(1-q['sp_h'])*m*V)
    r['spec'] = plain(q['c_spec'], q['se_s'], q['sp_s'], q['guar'])
    r['inp'] = plain(q['c_inp'], q['se_i'], q['sp_i'])
    if q.get('rival'):   # 对手的纯 AI 档：Clue:be 5 美元 [公开价]，单件准确率由调用者给
        r['rival'] = plain(39.0, q['rival'], q['rival'])
    return r


GRID = [round(100*1.02**i) for i in range(0, 350)]    # 100 ~ 约 10 万港元
GRID = sorted({v for v in GRID if v <= 100000})


def zones(**kw):
    """沿货价扫描，返回 [(起, 止, 最省方案)]"""
    out = []
    for V in GRID:
        c = costs(V, **kw); w = min(c, key=c.get)
        if out and out[-1][2] == w: out[-1][1] = V
        else: out.append([V, V, w])
    return out


def phone_gain(**kw):
    """手机方案比最好的非手机方案最多省多少，以及发生在什么货价"""
    best = (0.0, None)
    for V in GRID:
        c = costs(V, **kw)
        d = min(v for k, v in c.items() if k not in PHONE) - min(c[k] for k in PHONE)
        if d > best[0]: best = (d, V)
    return best


def triage_zone(**kw):
    vs = [V for V in GRID if min(costs(V, **kw), key=costs(V, **kw).get) == 'triage']
    return (vs[0], vs[-1]) if vs else None


def rnd(v): return int(round(v, -2)) if v >= 1000 else int(round(v, -1))
def zfmt(z): return '没有' if z is None else f'{rnd(z[0]):,} ~ {rnd(z[1]):,}'


def main():
    L = []; P = L.append
    acc = single_item_acc(37/51); lo, hi = single_item_acc(.5905), single_item_acc(.8289)
    P('TrueLuxe 期望成本模型  运行结果'); P('='*60)
    P(f'成对测试 37/51 = {37/51:.1%} → 单件判断约 {acc:.1%}（区间 59.1%~82.9% → {lo:.1%}~{hi:.1%}）[推算]')
    P('\n基准参数：'); [P(f'  {k:9s}= {v:.4g}') for k, v in BASE.items()]

    P('\n表 1  每件期望成本（港元），假货比例 8%')
    vs = [500, 1000, 2000, 5000, 10000, 30000, 80000]
    P('  ' + '方案'.ljust(20) + ''.join(f'{v:>9,}' for v in vs))
    rows = []
    for k in list(NAMES)[:8]:
        r = [costs(v)[k] for v in vs]; rows.append([NAMES[k]] + [round(x, 1) for x in r])
        P(f'  {NAMES[k]:<18}' + ''.join(f'{x:>9.0f}' for x in r))
    with open(os.path.join(HERE, '表1_每件期望成本.csv'), 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f); w.writerow(['方案'] + vs); w.writerows(rows)

    P('\n表 2  各假货比例下，每个货价区间谁最省')
    with open(os.path.join(HERE, '表2_最省方案区间.csv'), 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f); w.writerow(['假货比例', '货价起', '货价止', '最省方案'])
        for p in (.01, .03, .05, .08, .20, .40):
            P(f'  假货比例 {p:.0%}')
            for a, b, k in zones(p=p):
                P(f'     {rnd(a):>7,} ~ {rnd(b):>7,}  {NAMES[k]}'); w.writerow([p, a, b, NAMES[k]])
            d, v = phone_gain(p=p)
            P(f'     手机方案最多比其他方案省 {d:.0f} 港元/件' + (f'（货价约 {rnd(v):,}）' if v else ''))

    P('\n表 3  敏感性：一次只改一个参数（假货比例 8%）')
    P(f'  {"改动":<34}{"「初筛+可疑转人工」最省的货价":<22}  最多省（港元/件）')
    S = [('基准', {}),
         ('假货比例 3%', dict(p=.03)), ('假货比例 20%', dict(p=.20)),
         ('细节检测取区间下限（59%）', dict(pair=.5905)), ('细节检测取区间上限（83%）', dict(pair=.8289)),
         ('细节检测等于瞎猜（换品类）', dict(pair=.5)),
         ('直接把 73% 当单件准确率', dict(acc=37/51)),
         ('同一条曲线，偏抓假 80/50', dict(se_d=ND.cdf(math.sqrt(2)*ND.inv_cdf(37/51)-ND.inv_cdf(.5)), sp_d=.5)),
         ('同一条曲线，偏少打扰 50/80', dict(se_d=.5, sp_d=ND.cdf(math.sqrt(2)*ND.inv_cdf(37/51)-ND.inv_cdf(.5)))),
         ('能抓到的盗图占 0%', dict(g=0.)), ('能抓到的盗图占 30%', dict(g=.3)),
         ('能抓到的盗图占 30%，细节检测瞎猜', dict(g=.3, pair=.5)),
         ('真人看图识别率 90%', dict(se_h=.90)), ('真人看图识别率 99%', dict(se_h=.99)),
         ('真人看图 40 港元（批量价）', dict(c_human=40.)), ('真人看图 200 港元', dict(c_human=200.)),
         ('寄售：假货只亏货价 30%', dict(L=.3)), ('收到假货亏 1.5 倍货价', dict(L=1.5)),
         ('毛利率 30%', dict(m=.30)),
         ('初筛成本 0', dict(c_app=0.)), ('初筛成本 20 港元', dict(c_app=20.)),
         ('Entrupy 档没有担保', dict(guar=0.)),
         ('加入 Clue:be 纯 AI 档，它自称的 93.1% 属实', dict(rival=.931)),
         ('加入 Clue:be 纯 AI 档，实际只有 80%', dict(rival=.80))]
    with open(os.path.join(HERE, '表3_敏感性.csv'), 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f); w.writerow(['改动', '初筛转人工最省_货价起', '止', '手机方案最多省', '发生在货价'])
        for n, kw in S:
            z = triage_zone(**kw); d, v = phone_gain(**kw)
            P(f'  {n:<30}{zfmt(z):<24}{d:>6.0f}'); w.writerow([n, *(z or ('', '')), round(d, 1), v or ''])

    P('\n检查')
    # 机器直接拍板比什么都不做更好，需要的最低假货比例（忽略初筛成本和盗图）
    for nm, a in (('基准', acc), ('下限', lo), ('上限', hi)):
        odds = (1-a)*BASE['m']/(a*BASE['L']); P(f'  机器直接拍板（{nm} {a:.0%}）要假货比例高于 {odds/(1+odds):.1%} 才比不鉴定强')
    P(f'  全部回答「真」，在 91.9% 是真货的样本上「准确率」= 91.9%')
    for prev in (.03, .08, .20):
        ppv = prev*acc/(prev*acc+(1-prev)*(1-acc)); P(f'  假货比例 {prev:.0%}：机器标可疑的货里，真是假货的只有 {ppv:.0%}')
    # 自检
    c = costs(1000, pair=.5, g=0., f_stolen=0., c_app=0.)
    assert abs(c['triage'] - (c['none']+c['human'])/2) < 1e-9   # 瞎猜的初筛 = 随机抽一半送人工
    assert abs(costs(1000)['none'] - 80) < 1e-9
    assert abs(single_item_acc(.5) - .5) < 1e-12
    P('  自检通过：瞎猜的初筛恰好等于「不鉴定」和「全部人工」的平均')
    txt = '\n'.join(L); print(txt)
    open(os.path.join(HERE, '运行结果.txt'), 'w', encoding='utf-8').write(txt + '\n')


if __name__ == '__main__':
    main()

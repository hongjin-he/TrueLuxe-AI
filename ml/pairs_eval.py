"""Controlled test on same-scene pairs (see ml/make_pairs.py): is the genuine crop scored as more
genuine than the fake crop of the same pair? Chance is 50%.

Methods compared:
  A. naive model   – logistic regression on CLIP embeddings trained on the whole public dataset
                     (minus every comparison image and its near-duplicates), i.e. what you get if you
                     trust the dataset labels as they are.
  B. zero-shot     – CLIP text prompts "authentic ... high quality" vs "counterfeit ... poor quality".
  C. paired model  – logistic regression on embedding differences, leave-one-pair-out.
     Also reported per brand, and trained on Gucci/LV pairs only then tested on the sneaker pairs
     (does what is learned on one category transfer to another?).
Usage: python3 ml/pairs_eval.py data/feats/fakebrand.jsonl data/feats/pairs.jsonl ml/pairs_annotation.csv \
       ml/pairs_excluded.csv docs/model/prompts.json docs/results/pairs_results.json
"""
import csv, json, sys
from math import comb, sqrt
import numpy as np
from sklearn.linear_model import LogisticRegression
sys.path.insert(0, __import__("os").path.dirname(__file__))
from train_eval import load, dup_groups, hamming_matrix

full_f, pairs_f, ann_f, excl_f, prompts_f, out_f = sys.argv[1:7]


def wilson(k, n, z=1.96):
    p = k / n; d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d; h = z * sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [c - h, c + h]


def binom_p(k, n):  # two-sided exact test against 0.5
    tail = sum(comb(n, i) for i in range(0, min(k, n - k) + 1)) / 2 ** n
    return min(1.0, 2 * tail)


def summary(wins, name):
    k, n = int(np.sum(wins)), len(wins)
    r = {"pairwise_acc": k / n, "k": k, "n": n, "ci95": wilson(k, n), "p_vs_chance": binom_p(k, n)}
    print(f"{name:14s} {k}/{n} = {k/n:.3f}  95% CI [{r['ci95'][0]:.2f}, {r['ci95'][1]:.2f}]  p={r['p_vs_chance']:.3f}")
    return r


recs, X = load(full_f)
prec, PX = load(pairs_f)
excluded = {r["pair"] for r in csv.DictReader(open(excl_f))}
src = [r["path"] for r in csv.DictReader(open(ann_f))]
emb = {r["path"]: PX[i] for i, r in enumerate(prec)}
ph = {r["path"]: r["phash"] for r in prec}
ids = [f"p{k:03d}" for k in range(len(src)) if f"p{k:03d}" not in excluded]
# drop duplicate pairs (same comparison image posted twice)
keep = []
for i in ids:
    g = emb[f"pair_genuine/{i}.jpg"]
    if all(float(g @ emb[f"pair_genuine/{j}.jpg"]) < 0.95 for j in keep):
        keep.append(i)
print(f"pairs: annotated {len(src)}, excluded {len(excluded)}, duplicates {len(ids) - len(keep)}, used {len(keep)}")
G = np.array([emb[f"pair_genuine/{i}.jpg"] for i in keep]); F = np.array([emb[f"pair_fake/{i}.jpg"] for i in keep])
res = {"n_annotated": len(src), "n_excluded": len(excluded), "n_duplicates": len(ids) - len(keep), "pairs": keep}

# A. naive model: all dataset images except comparison sources and their near-duplicates
g_all = dup_groups(recs, X)
src_idx = [i for i, r in enumerate(recs) if r["path"] in set(src)]
bad = set(g_all[src_idx])
tr = np.array([g not in bad for g in g_all])
y = np.array([r["label"] == "genuine" for r in recs], int)
naive = LogisticRegression(C=1.0, max_iter=5000).fit(X[tr], y[tr])
pg, pf = naive.predict_proba(G)[:, 1], naive.predict_proba(F)[:, 1]
res["naive_model"] = summary(pg > pf, "naive model")
res["naive_model"]["share_of_crops_called_fake"] = float(np.mean(np.r_[pg, pf] < 0.5))
res["naive_model"]["trained_on"] = int(tr.sum())
# B. zero-shot
P = json.load(open(prompts_f))["groups"]["authenticity"]
t = np.array(P["genuine"]["emb"]) - np.array(P["fake"]["emb"])
res["zero_shot"] = summary(G @ t > F @ t, "zero-shot")
# C. paired model, leave-one-pair-out
D = G - F
wins = []
for i in range(len(D)):
    m = np.arange(len(D)) != i
    Xt = np.r_[D[m], -D[m]]; yt = np.r_[np.ones(m.sum()), np.zeros(m.sum())]
    clf = LogisticRegression(C=1.0, fit_intercept=False, max_iter=5000).fit(Xt, yt)
    wins.append(float(D[i] @ clf.coef_[0]) > 0)
res["paired_model_loo"] = summary(np.array(wins), "paired LOO")
brand = np.array([src[int(i[1:])].split("_")[0] for i in keep])
res["paired_model_loo"]["by_brand"] = {b: [int(np.sum(np.array(wins)[brand == b])), int(np.sum(brand == b))] for b in sorted(set(brand))}
print("paired LOO by brand (wins, n):", res["paired_model_loo"]["by_brand"])
# cross-category: train on the luxury pairs only, test on the sneaker pairs
lux = np.isin(brand, ["gucci", "lv"])
if lux.any() and (~lux).any():
    clf = LogisticRegression(C=1.0, fit_intercept=False, max_iter=5000).fit(np.r_[D[lux], -D[lux]], np.r_[np.ones(lux.sum()), np.zeros(lux.sum())])
    res["paired_luxury_to_sneaker"] = summary(D[~lux] @ clf.coef_[0] > 0, "lux -> sneaker")

# learning curve: train the paired model on n pairs, test on the rest (random splits)
rng = np.random.default_rng(0)
curve = []
for n in [6, 10, 14, 18, 22, 26, 30]:
    accs = []
    for _ in range(300):
        perm = rng.permutation(len(D)); a, b = perm[:n], perm[n:]
        clf = LogisticRegression(C=1.0, fit_intercept=False, max_iter=5000).fit(np.r_[D[a], -D[a]], np.r_[np.ones(n), np.zeros(n)])
        accs.append(float(np.mean(D[b] @ clf.coef_[0] > 0)))
    curve.append([n, float(np.mean(accs)), float(np.percentile(accs, 10)), float(np.percentile(accs, 90))])
    print(f"learning curve n={n:2d}: {np.mean(accs):.3f}")
res["learning_curve"] = curve
json.dump(res, open(out_f, "w"), indent=1)

# browser model: paired direction trained on all pairs; bias centres the pair midpoints at 0.
clf = LogisticRegression(C=1.0, fit_intercept=False, max_iter=5000).fit(np.r_[D, -D], np.r_[np.ones(len(D)), np.zeros(len(D))])
w = clf.coef_[0]
b = -float(np.mean(((G + F) / 2) @ w))
auto = res["paired_model_loo"]["ci95"][0] >= 0.95
json.dump({
    "name": "detail-model v0 (paired)", "embedding": "Xenova/clip-vit-base-patch32 (q8)",
    "coef": [round(float(v), 6) for v in w], "intercept": b, "trained_pairs": len(D),
    "pairwise_acc_loo": res["paired_model_loo"]["pairwise_acc"], "ci95": res["paired_model_loo"]["ci95"],
    "auto_decision_enabled": bool(auto),
    "policy": "Auto-decide only when the lower 95% bound of held-out accuracy is >= 95%. Until then every case goes to an appraiser.",
}, open(out_f.replace("results/pairs_results.json", "model/detail_model.json"), "w"))
print("auto decision enabled:", auto)

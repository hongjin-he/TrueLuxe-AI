"""Train and evaluate the detail-authentication model on CLIP embeddings, with a dataset audit.

Usage: python3 ml/train_eval.py data/feats/fakebrand.jsonl docs/model/prompts.json docs docs/samples/samples.json

What it does (all numbers it prints are written to docs/results/auth_results.json):
  1. Near-duplicate grouping (pHash Hamming <= 6 or CLIP cosine >= 0.95). Duplicates always stay
     in the same fold, and groups whose copies carry both labels are dropped as label noise.
  2. Shortcut audit: how well can we guess the label from file metadata alone (size, aspect,
     bytes), and how often does OCR find label words ("FAKE", "REAL", "Authentic") printed on the
     image? The model is also evaluated on images with no label words.
  3. Model: L2-regularised logistic regression on L2-normalised CLIP ViT-B/32 image embeddings.
     Outer StratifiedGroupKFold (5 folds x 5 repeats); C is chosen by an inner group CV.
  4. Confidence routing: inside every outer fold, thresholds are picked on inner out-of-fold
     predictions so that auto-decided cases reach >= 95% accuracy; the remaining cases are routed
     to a human appraiser. We report the outer-fold coverage and accuracy of that policy.
  This is the "naive benchmark": what you would report if you trusted the scraped labels.
  The controlled same-scene test is in ml/pairs_eval.py.
"""
import json
import sys
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, balanced_accuracy_score, roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold

RNG = np.random.default_rng(0)
TARGET_ACC = 0.95
C_GRID = [0.3, 1.0, 3.0, 10.0]


def load(path):
    recs = [json.loads(l) for l in open(path)]
    X = np.array([r["emb"] for r in recs], dtype=np.float32)
    return recs, X


def hamming_matrix(hashes):
    b = np.array([[int(h[i : i + 2], 16) for i in range(0, 16, 2)] for h in hashes], dtype=np.uint8)
    bits = np.unpackbits(b, axis=1).astype(np.int16)
    return (bits[:, None, :] != bits[None, :, :]).sum(-1)


def dup_groups(recs, X, ham_thr=6, cos_thr=0.95):
    n = len(recs)
    parent = list(range(n))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    H = hamming_matrix([r["phash"] for r in recs])
    S = X @ X.T
    ii, jj = np.where(np.triu((H <= ham_thr) | (S >= cos_thr), 1))
    for i, j in zip(ii, jj):
        parent[find(i)] = find(j)
    return np.array([find(i) for i in range(n)])


def zero_shot(X, group):
    keys = list(group)
    T = np.array([group[k]["emb"] for k in keys], dtype=np.float32)
    logits = 100.0 * X @ T.T
    p = np.exp(logits - logits.max(1, keepdims=True))
    return keys, p / p.sum(1, keepdims=True)


def meta_features(recs):
    f = []
    for r in recs:
        w, h, b = r["w"], r["h"], r["bytes"]
        f.append([np.log(w), np.log(h), np.log(w / h), np.log(b), np.log(b / (w * h)), r["fmt"] == "png", r["fmt"] == "webp"])
    return np.array(f, dtype=np.float32)


def fit_lr(X, y, C):
    return LogisticRegression(C=C, max_iter=5000).fit(X, y)


def inner_oof(X, y, g, C, seed):
    oof = np.zeros(len(y))
    k = min(5, len(np.unique(g)))
    for tr, te in StratifiedGroupKFold(k, shuffle=True, random_state=seed).split(X, y, g):
        oof[te] = fit_lr(X[tr], y[tr], C).predict_proba(X[te])[:, 1]
    return oof


def choose_C(X, y, g, seed):
    best = None
    for C in C_GRID:
        oof = inner_oof(X, y, g, C, seed)
        ll = -np.mean(y * np.log(oof + 1e-9) + (1 - y) * np.log(1 - oof + 1e-9))
        if best is None or ll < best[0]:
            best = (ll, C, oof)
    return best[1], best[2]


def routing_threshold(p, y, target=TARGET_ACC):
    """Smallest margin m such that cases with |p-0.5| >= m are >= target accurate (max coverage)."""
    margin = np.abs(p - 0.5)
    correct = (p >= 0.5) == (y == 1)
    order = np.argsort(-margin)
    cum = np.cumsum(correct[order]) / np.arange(1, len(p) + 1)
    ok = np.where(cum >= target)[0]
    if len(ok) == 0:
        return 0.5  # route everything to humans
    k = ok.max()
    return float(margin[order][k])


def evaluate(X, y, g, repeats=3, folds=5, label=""):
    rows, oofs = [], []
    for rep in range(repeats):
        oof = np.zeros(len(y))
        auto, auto_correct = np.zeros(len(y), bool), np.zeros(len(y), bool)
        for tr, te in StratifiedGroupKFold(folds, shuffle=True, random_state=100 + rep).split(X, y, g):
            C, inner = choose_C(X[tr], y[tr], g[tr], seed=rep)
            m = routing_threshold(inner, y[tr])
            p = fit_lr(X[tr], y[tr], C).predict_proba(X[te])[:, 1]
            oof[te] = p
            a = np.abs(p - 0.5) >= m
            auto[te] = a
            auto_correct[te] = a & ((p >= 0.5) == (y[te] == 1))
        rows.append({
            "acc": accuracy_score(y, oof >= 0.5),
            "bal_acc": balanced_accuracy_score(y, oof >= 0.5),
            "auc": roc_auc_score(y, oof),
            "coverage": auto.mean(),
            "auto_acc": auto_correct.sum() / max(auto.sum(), 1),
        })
        oofs.append(oof)
    agg = {k: float(np.mean([r[k] for r in rows])) for k in rows[0]}
    agg.update({k + "_sd": float(np.std([r[k] for r in rows])) for k in rows[0]})
    # bootstrap CI (by duplicate group) on the first repeat
    oof = oofs[0]
    ug = np.unique(g)
    accs, aucs = [], []
    for _ in range(1000):
        pick = RNG.choice(ug, len(ug), replace=True)
        idx = np.concatenate([np.where(g == q)[0] for q in pick])
        if len(np.unique(y[idx])) < 2:
            continue
        accs.append(accuracy_score(y[idx], oof[idx] >= 0.5))
        aucs.append(roc_auc_score(y[idx], oof[idx]))
    agg["acc_ci95"] = [float(np.percentile(accs, 2.5)), float(np.percentile(accs, 97.5))]
    agg["auc_ci95"] = [float(np.percentile(aucs, 2.5)), float(np.percentile(aucs, 97.5))]
    agg.update({"n": int(len(y)), "n_genuine": int(y.sum()), "n_fake": int((1 - y).sum()), "n_groups": int(len(ug))})
    print(f"{label:28s} n={len(y):4d} acc={agg['acc']:.3f}±{agg['acc_sd']:.3f} auc={agg['auc']:.3f} "
          f"cover={agg['coverage']:.2f} auto_acc={agg['auto_acc']:.3f}")
    return agg, oofs[0]


def coverage_curve(p, y):
    margin = np.abs(p - 0.5)
    correct = (p >= 0.5) == (y == 1)
    out = []
    for cov in np.linspace(0.1, 1.0, 19):
        k = max(1, int(round(cov * len(p))))
        idx = np.argsort(-margin)[:k]
        out.append([float(cov), float(correct[idx].mean())])
    return out


def main():
    feats, prompts, outdir = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    (outdir / "results").mkdir(parents=True, exist_ok=True)
    (outdir / "model").mkdir(parents=True, exist_ok=True)
    recs, X = load(feats)
    if len(sys.argv) > 4:  # demo hold-out photos never touch training or evaluation
        hold = {h["path"] for h in json.load(open(sys.argv[4]))["holdout"]}
        sel = np.array([r["path"] not in hold for r in recs])
        recs, X = [r for r, k in zip(recs, sel) if k], X[sel]
    P = json.load(open(prompts))["groups"]
    brand = np.array([r["brand"] for r in recs])
    y_all = np.array([r["label"] == "genuine" for r in recs], dtype=int)

    # 1. duplicates
    g_all = dup_groups(recs, X)
    conflict = set()
    for q in np.unique(g_all):
        idx = np.where(g_all == q)[0]
        if len(set(y_all[idx])) > 1:
            conflict.add(q)
    keep = np.array([q not in conflict for q in g_all])
    n_dup = int(len(recs) - len(np.unique(g_all)))
    print(f"images={len(recs)} duplicate-extra={n_dup} conflicting-groups={len(conflict)} dropped={int((~keep).sum())}")

    # 2. label words printed on the image (tesseract OCR, see ml/ocr_audit.sh)
    import re
    leak = re.compile(r"\b(fake|real|authentic|legit|replica|rep|original|counterfeit|vs|genuine)\b", re.I)
    ocr_dir = Path(feats).parent.parent / "ocr"
    flagged = np.array([bool(leak.search(open(ocr_dir / (r["path"].replace("/", "__") + ".txt"), errors="ignore").read()))
                        if (ocr_dir / (r["path"].replace("/", "__") + ".txt")).exists() else False for r in recs])
    overlay_score = flagged.astype(float)

    results = {
        "dataset": {
            "name": "Fake Brand Dataset (Adidas, Nike, Gucci, Puma, LV) — Kaggle prashanthgolla/fake-brand-data",
            "license": "CC BY-NC 4.0",
            "images": len(recs),
            "duplicate_extra_copies": n_dup,
            "conflicting_label_groups": len(conflict),
            "dropped_for_label_conflict": int((~keep).sum()),
            "per_class": {f"{b}_{l}": int(((brand == b) & (y_all == (l == "genuine"))).sum()) for b in np.unique(brand) for l in ["genuine", "fake"]},
        },
        "audit": {},
        "models": {},
        "routing_target_accuracy": TARGET_ACC,
    }

    for b in ["gucci", "lv", "all"]:
        sel = keep & ((brand == b) if b != "all" else True)
        Xb, yb, gb = X[sel], y_all[sel], g_all[sel]
        fl = flagged[sel]
        audit = {
            "label_word_rate_fake": float(fl[yb == 0].mean()),
            "label_word_rate_genuine": float(fl[yb == 1].mean()),
        }
        # metadata-only shortcut classifier
        M = meta_features([r for r, s in zip(recs, sel) if s])
        M = (M - M.mean(0)) / (M.std(0) + 1e-6)
        mo = np.zeros(len(yb))
        for tr, te in StratifiedGroupKFold(5, shuffle=True, random_state=7).split(M, yb, gb):
            mo[te] = fit_lr(M[tr], yb[tr], 1.0).predict_proba(M[te])[:, 1]
        audit["metadata_only_auc"] = float(roc_auc_score(yb, mo))
        results["audit"][b] = audit
        print(f"[{b}] audit: metadata-only AUC={audit['metadata_only_auc']:.3f}  "
              f"label words on image: fake={audit['label_word_rate_fake']:.2f} genuine={audit['label_word_rate_genuine']:.2f}")
        res_all, oof = evaluate(Xb, yb, gb, label=f"{b}: all images")
        res_all["coverage_curve"] = coverage_curve(oof, yb)
        entry = {"all_images": res_all}
        clean = ~fl
        if (yb[clean] == 0).sum() >= 15 and (yb[clean] == 1).sum() >= 15:
            res_clean, oofc = evaluate(Xb[clean], yb[clean], gb[clean], label=f"{b}: no label words")
            res_clean["coverage_curve"] = coverage_curve(oofc, yb[clean])
            entry["clean_only"] = res_clean
        results["models"][b] = entry

    json.dump(results, open(outdir / "results" / "auth_results.json", "w"), indent=1)


if __name__ == "__main__":
    main()

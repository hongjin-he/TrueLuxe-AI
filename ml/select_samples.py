"""Pick the demo hold-out photos: clean (no annotation overlay) Gucci images with no near-duplicate
anywhere in the dataset. They are excluded from model training, the CV evaluation and the
stolen-photo gallery, so what the demo shows on them is an honest out-of-sample prediction.
Usage: python3 ml/select_samples.py data/feats/fakebrand.jsonl docs/model/prompts.json data/raw/fakebrand/train docs/samples
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageOps
sys.path.insert(0, str(Path(__file__).parent))
from train_eval import load, dup_groups, zero_shot

feats, prompts, root, out = sys.argv[1:5]
recs, X = load(feats)
P = json.load(open(prompts))["groups"]
g = dup_groups(recs, X)
import re
leak = re.compile(r"\b(fake|real|authentic|legit|replica|original|vs)\b", re.I)
ocr = Path(feats).parent.parent / "ocr"
clean = np.array([0.0 if leak.search(open(ocr / (r["path"].replace("/", "__") + ".txt"), errors="ignore").read()) else 1.0 for r in recs])
counts = {q: int((g == q).sum()) for q in np.unique(g)}
rng = np.random.default_rng(3)
hold = []
for label in ["genuine", "fake"]:
    idx = [i for i, r in enumerate(recs) if r["brand"] == "gucci" and r["label"] == label and counts[g[i]] == 1
           and clean[i] > 0.5 and min(r["w"], r["h"]) >= 300]
    for i in rng.choice(idx, 3, replace=False):
        hold.append(int(i))
Path(out).mkdir(parents=True, exist_ok=True)
items = []
for k, i in enumerate(hold):
    r = recs[i]
    name = f"s{k+1}.jpg"
    im = ImageOps.exif_transpose(Image.open(Path(root) / r["path"])).convert("RGB")
    im.thumbnail((640, 640)); im.save(Path(out) / name, quality=85)
    items.append({"file": name, "path": r["path"], "brand": r["brand"], "truth": r["label"]})
json.dump({"note": "Demo hold-out images: excluded from training, CV and the gallery. Source: Kaggle prashanthgolla/fake-brand-data (CC BY-NC 4.0).",
           "holdout": items}, open(Path(out) / "samples.json", "w"), indent=1)
print(items)

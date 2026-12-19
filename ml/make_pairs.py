"""Cut the side-by-side "legit check" comparison images into a genuine crop and a fake crop.

Both crops of a pair show the same detail of the same model, shot by the same person with the same
light and camera, so photo style cannot separate them: only the product itself can. Labels come from
ml/pairs_annotation.csv (read manually from the text on each image: which panel says Real/Authentic).
Each half is centre-cropped to 55% to drop corner labels; crops in which tesseract still finds a
label word are reported; after a visual check, pairs listed in ml/pairs_excluded.csv are dropped.
Usage: python3 ml/make_pairs.py ml/pairs_annotation.csv data/raw/fakebrand/train data/pairs
"""
import csv, re, subprocess, sys
from pathlib import Path
from PIL import Image, ImageOps

ann, root, out = sys.argv[1:4]
out = Path(out); (out / "pair_genuine").mkdir(parents=True, exist_ok=True); (out / "pair_fake").mkdir(parents=True, exist_ok=True)
LEAK = re.compile(r"\b(fake|real|authentic|legit|original|replica|vs)\b", re.I)
flag = []
for k, r in enumerate(csv.DictReader(open(ann))):
    im = ImageOps.exif_transpose(Image.open(Path(root) / r["path"])).convert("RGB")
    w, h = im.size
    halves = ([(0, 0, w // 2, h), (w // 2, 0, w, h)] if r["layout"] == "LR" else [(0, 0, w, h // 2), (0, h // 2, w, h)])
    real_first = r["real_side"] in ("left", "top")
    for j, box in enumerate(halves):
        x0, y0, x1, y1 = box
        cw, ch = (x1 - x0) * 0.55, (y1 - y0) * 0.55
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        crop = im.crop((int(cx - cw / 2), int(cy - ch / 2), int(cx + cw / 2), int(cy + ch / 2)))
        label = "genuine" if (j == 0) == real_first else "fake"
        p = out / f"pair_{label}" / f"p{k:03d}.jpg"
        crop.save(p, quality=92)
        txt = subprocess.run(["tesseract", str(p), "-", "--psm", "11"], capture_output=True, text=True).stdout
        if LEAK.search(txt):
            flag.append(f"p{k:03d}")
print("pairs", k + 1, "crops with a label word still visible:", sorted(set(flag)))
open(out / "leak_flagged.txt", "w").write("\n".join(sorted(set(flag))))

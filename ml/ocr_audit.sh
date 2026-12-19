#!/bin/bash
# OCR every image with tesseract (text overlays such as "FAKE", "REAL", "Legit Check" leak the label).
# Usage: bash ml/ocr_audit.sh data/raw/fakebrand/train data/ocr
root="$1"; out="$2"; mkdir -p "$out"
find "$root" -type f | while read -r f; do
  rel="${f#$root/}"; key="${rel//\//__}"
  [ -s "$out/$key.txt" ] || echo "$f|$out/$key"
done | xargs -P 8 -I{} sh -c 'f="${1%%|*}"; o="${1##*|}"; tesseract "$f" "$o" --psm 11 >/dev/null 2>&1 || : > "$o.txt"' _ {}

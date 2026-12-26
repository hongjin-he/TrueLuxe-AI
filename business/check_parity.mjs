// Compares docs/js/cost.js (used by the web page) with business/cost_model.py on a grid.
// Usage: node business/check_parity.mjs
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { costs, triageRange } from '../docs/js/cost.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const py = `
import json, sys
sys.path.insert(0, sys.argv[1])
import cost_model as m
out = []
for V in (100, 500, 1000, 2000, 5000, 10000, 80000):
    for p in (.01, .03, .08, .2, .4):
        for L in (.3, 1.):
            for h in (40., 78., 200.):
                out.append([V, dict(p=p, L=L, c_human=h, acc=.6641), m.costs(V, p=p, L=L, c_human=h, acc=.6641)])
print(json.dumps(dict(grid=out, acc=m.single_item_acc(37/51), zones=[[p, m.triage_zone(p=p, acc=.6641)] for p in (.03, .05, .08, .2)])))
`;
const ref = JSON.parse(execFileSync('python3', ['-c', py, here], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }));
let worst = 0, n = 0;
for (const [V, over, want] of ref.grid) {
  const got = costs(V, over);
  for (const k of Object.keys(want)) { worst = Math.max(worst, Math.abs(got[k] - want[k]) / Math.max(1, want[k])); n++; }
}
let ok = worst < 1e-9 && Math.abs(ref.acc - 0.6641) < 5e-4;
for (const [p, z] of ref.zones) {
  const got = triageRange({ p });
  if (JSON.stringify(got) !== JSON.stringify(z)) { ok = false; console.log('range differs at p =', p, got, z); }
}
console.log(`${n} values compared, largest relative difference ${worst.toExponential(1)}; single-item accuracy ${ref.acc.toFixed(4)}; ranges`, JSON.stringify(ref.zones));
console.log(ok ? 'OK' : 'FAILED');
process.exit(ok ? 0 : 1);

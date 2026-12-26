// Expected cost of receiving one second-hand item, by authentication plan (HKD per item).
// Port of business/cost_model.py; business/check_parity.mjs compares the two on a grid.
// Measured here: r_stolen, f_stolen, acc. Public list prices: c_human, c_spec, c_inp. The rest are assumptions.
export const BASE = {
  p: 0.08, L: 1, m: 0.15, acc: 0.6641, g: 0.10, r_stolen: 0.736, f_stolen: 0.010, drop: 0.10,
  c_app: 5, c_human: 78, se_h: 0.95, sp_h: 0.98, c_spec: 195, se_s: 0.99, sp_s: 0.97, guar: 0.8, c_inp: 350, se_i: 0.99, sp_i: 0.99,
};

export function costs(V, over = {}) {
  const q = { ...BASE, ...over }, { p, L, m, acc: a } = q;
  const plain = (fee, se, sp, refund = 0) => fee + p * (1 - se) * (1 - refund) * L * V + (1 - p) * (1 - sp) * m * V;
  const leftP = p - p * q.g * q.r_stolen;                       // problem items that pass the stolen-photo check
  const leftG = (1 - p) * (1 - q.f_stolen * q.drop);            // genuine sellers who stay after a false alarm
  const pre = q.c_app + (1 - p) * q.f_stolen * q.drop * m * V;
  const flagged = leftP * a + leftG * (1 - a);
  return {
    none: p * L * V,
    stolen: pre + leftP * L * V,
    app: pre + leftP * (1 - a) * L * V + leftG * (1 - a) * m * V,
    triage: pre + flagged * q.c_human + leftP * (1 - a * q.se_h) * L * V + leftG * (1 - a) * (1 - q.sp_h) * m * V,
    human: plain(q.c_human, q.se_h, q.sp_h),
    app_human: pre + (leftP + leftG) * q.c_human + leftP * (1 - q.se_h) * L * V + leftG * (1 - q.sp_h) * m * V,
    spec: plain(q.c_spec, q.se_s, q.sp_s, q.guar),
    inp: plain(q.c_inp, q.se_i, q.sp_i),
  };
}

export const cheapest = (c) => Object.keys(c).reduce((a, b) => (c[b] < c[a] ? b : a));

// price range (HKD) where "phone screening, suspicious items go to a human" is the cheapest plan
export function triageRange(over = {}) {
  let lo = null, hi = null;
  for (let i = 0; i < 350; i++) {
    const V = Math.round(100 * 1.02 ** i);
    if (V > 100000) break;
    if (cheapest(costs(V, over)) === 'triage') { lo ??= V; hi = V; }
  }
  return lo === null ? null : [lo, hi];
}

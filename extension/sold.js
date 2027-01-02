// Near mint cards Derek has sold before (cardcomp-data sold/sold.json, built there once a day from the Shipped Log): product,
// printing, copies, last day; then, only for cards that sell on Direct over market, how far over and the day that was worked out. Read-only; rides along with the listed copies (pricing-bg.js invHandle). null = not known.
"use strict";
let SOLD_CACHE = null;
function soldClean(j) {
  if (!j || j.v !== 1 || !Array.isArray(j.rows)) return null;
  return { since: String(j.since || "").slice(0, 10), rows: j.rows.filter((r) => Array.isArray(r) && /^\d+$/.test(r[0]) && r[2] > 0).map((r) => [String(r[0]), String(r[1]), Math.floor(+r[2]), String(r[3] || "").slice(0, 10)].concat(r[4] > 1 && r[4] <= 1.3 && /^\d{4}-\d\d-\d\d$/.test(r[5]) ? [+r[4], r[5]] : [])) };
}
async function soldGet(deps) {
  deps = deps || {};
  if (SOLD_CACHE && Date.now() - SOLD_CACHE.t < 6 * 3600e3) return SOLD_CACHE.v;
  try {
    const get = deps.fetch || fetch, tok = deps.token != null ? deps.token : await token();
    if (!tok) return null;
    const r = await get(`https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/sold/sold.json?ref=${LOG.branch}`,
      { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw" }, cache: "no-store" });
    const v = r.ok ? soldClean(JSON.parse(await r.text())) : null;
    if (v) SOLD_CACHE = { t: Date.now(), v };
    return v;
  } catch (_) { return null; }
}
if (typeof module !== "undefined") module.exports = { soldClean, soldGet };

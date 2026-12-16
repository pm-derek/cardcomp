// Uncosted stack cards for the confirm-wins queue (Derek, 2026-12-15: "of the cards that were uploaded to TCGplayer, these
// cards didn't have a cost. Those cards are likely candidates to match with the unmatched purchases on CardComp").
// The Pull Sheet writes locations-open.json to the private log repo after each Match CardComp costs: Locations rows with no
// cost {b batch, pos, n name, num, c condition, pr printing, sku, old, q, d intake YYYY-MM-DD, cl cleared} and, per matched
// purchase, the batch it went into (landed: {k purchase key, b, d, c}). Locations has no set column, so each row gets its
// set, number and market from pricecheck.json (the Live export the extension already saves) by SKU; a row whose SKU is no
// longer listed keeps only what the Pull Sheet sent, and CardComp leaves it unmatched rather than guess. Read-only.
// Needs the GitHub token the log already uses (store.js token / LOG).
const LO_TTL = 10 * 60 * 1000;
let LO_CACHE = null;
async function locOpen(deps) {
  deps = deps || {};
  if (!deps.force && LO_CACHE && Date.now() - LO_CACHE.t < LO_TTL) return LO_CACHE.v;
  const get = deps.fetch || fetch, tok = deps.token != null ? deps.token : await token();
  if (!tok) return { ok: false, why: "no GitHub token" };
  const raw = (p) => get(`https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/${p}?ref=${LOG.branch}`,
    { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw" }, cache: "no-store" });
  const r = await raw("locations-open.json");
  if (r.status === 404) return { ok: false, why: "none", none: true };   // the Pull Sheet has not sent any yet
  if (!r.ok) return { ok: false, why: "GitHub " + r.status };
  const d = JSON.parse(await r.text());
  if (!d || d.v !== 1 || !Array.isArray(d.rows)) return { ok: false, why: "unknown file format" };
  const bySku = new Map();
  try {
    const p = await raw("pricecheck.json");
    if (p.ok) { const pc = await p.json(), c = pc.cols || [], ix = (h) => c.indexOf(h);
      const S = ix("sku"), N = ix("name"), T = ix("set"), U = ix("num"), M = ix("market"), L = ix("line");
      if (S >= 0) for (const x of pc.rows || []) bySku.set(String(x[S]), { n: x[N], s: x[T], u: x[U], m: +x[M] || 0, l: x[L] }); }
  } catch (_) { /* rows go without a set */ }
  const str = (v, n) => String(v == null ? "" : v).slice(0, n || 120);
  const rows = d.rows.slice(0, 20000).map((x) => {
    const p = bySku.get(str(x.sku)) || bySku.get(str(x.old)) || null;
    return { b: str(x.b, 12), pos: str(x.pos, 16), n: str(p ? p.n : x.n), num: str(p && p.u ? p.u : x.num, 24), s: p ? str(p.s) : "",
             m: p ? p.m : 0, l: p ? str(p.l, 40) : "", c: str(x.c, 40), pr: str(x.pr, 60), sku: str(x.sku, 16), q: +x.q || 1,
             d: /^\d{4}-\d{2}-\d{2}$/.test(x.d) ? x.d : "", cl: x.cl ? 1 : 0 };
  }).filter((x) => x.d);
  const landed = (d.landed || []).slice(0, 40000).map((x) => ({ k: str(x.k, 200), b: str(x.b, 12), d: str(x.d, 10), c: str(x.c, 40) }));
  const v = { ok: true, built: str(d.built, 30), rows, landed, sets: rows.filter((x) => x.s).length };
  LO_CACHE = { t: Date.now(), v };
  return v;
}
if (typeof module !== "undefined") module.exports = { locOpen };

// Monthly goals: budget.json, which the Sales Tracker writes to the private log repo from its Cash forecast (month, balance
// date, Amex close, safe extra spend, planned Whatnot buys for the month and to the close, profit goal, cushion). No
// balances. Read-only here; CardComp works out spent and profit from its own log. Same GitHub token as the log (store.js).
const BUDGET_TTL = 10 * 60 * 1000;
let BUDGET_CACHE = null;
function budgetClean(d) {
  if (!d || d.v !== 1 || !/^\d{4}-\d{2}$/.test(d.month)) return null;
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ""), n = (v) => (Number.isFinite(+v) ? Math.round(+v) : 0);
  return { v: 1, month: d.month, asOf: day(d.asOf), close: day(d.close), safe: n(d.safe), planToClose: n(d.planToClose),
           planMonth: n(d.planMonth), goal: n(d.goal), buffer: n(d.buffer), at: String(d.at || "").slice(0, 30) };
}
async function budgetGet(deps) {
  deps = deps || {};
  if (!deps.force && BUDGET_CACHE && Date.now() - BUDGET_CACHE.t < BUDGET_TTL) return BUDGET_CACHE.v;
  const get = deps.fetch || fetch, tok = deps.token != null ? deps.token : await token();
  if (!tok) return { ok: false, why: "no GitHub token" };
  const r = await get(`https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/budget.json?ref=${LOG.branch}`,
    { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw" }, cache: "no-store" });
  if (r.status === 404) return { ok: false, why: "none", none: true };   // the Sales Tracker has not sent one yet
  if (!r.ok) return { ok: false, why: "GitHub " + r.status };
  const b = budgetClean(JSON.parse(await r.text()));
  const v = b ? { ok: true, b } : { ok: false, why: "unknown file format" };
  BUDGET_CACHE = { t: Date.now(), v };
  return v;
}
if (typeof module !== "undefined") module.exports = { budgetClean, budgetGet };

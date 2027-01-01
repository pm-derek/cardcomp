// PRICECHECK: the numbers beside each card on the Pricing page's lists (Derek, 2026-12-30: "market, lowest listed, median of 3
// lowest listed, last sale, median of last sale ... at a glance"). Read-only, one card at a time as it comes into view, kept
// 6 hours. Loaded by bg.js after review-bg.js (shares its helpers). Only the extension's own Pricing and Price update pages can ask.
// - The product ids sent along are guesses (private repo, cohorts/pids.json). One counts only when that product's own SKU list
//   holds this very SKU; its condition, printing and language are then the card's. No product holds it = nothing is shown.
// - Photo listings and photo sales are left out: often another language, far under the real cheapest.
const PF_KEEP_MS = 6 * 3600e3, PF_MOST = 400;
let PF_GAP_MS = 250, PF_CHAIN = Promise.resolve(), PF_MEM = null;

const pfSkus = (d) => (d && (d.skus || (d.result && d.result.skus) || (d.results && d.results[0] && d.results[0].skus))) || [];
/** {sku, pid, cond, asks:[[price with shipping, seller no., price]] (the 10 cheapest), sales:[[price, time]] (the 5 newest), cut: 100 sales read and under 5 were this condition, errs} */
async function pfRead(sku, pids) {
  const out = { sku, at: Date.now(), errs: [] };
  let me = null, failed = "";
  for (const pid of pids) {
    try { me = pfSkus(await tcgJson(`https://mp-search-api.tcgplayer.com/v2/product/${pid}/details`)).find((x) => String(+(x.sku || x.skuId || x.id)) === sku); } catch (e) { failed = String(e.message).slice(0, 80); }
    if (me) { out.pid = pid; break; }
  }
  if (!me || !rvCode(me.condition)) { out.errs.push(failed || "not matched"); out.none = !failed; return out; }
  const cond = rvCode(me.condition), printing = me.variant || me.printing || "", lang = me.language, lk = lang ? tcgLangKey(lang) : 1;
  const mine = (x) => rvCode(x.condition) === cond && !tcgPhoto(x) && tcgPrintOK(x.variant || x.printing, printing) && (x.language ? tcgLangKey(x.language) === lk : lk === 1);
  const step = async (name, fn) => { try { await fn(); } catch (e) { out.errs.push(name + ": " + String(e.message).slice(0, 80)); } };
  out.cond = cond; out.print = String(printing).slice(0, 40);
  await Promise.all([step("listings", async () => {
    const term = { sellerStatus: "Live", channelId: 0, language: [typeof lang === "string" && lang ? lang : lk === 7 ? "Japanese" : "English"] }, asks = [], no = new Map();
    if (printing) term.printing = [printing];
    for (let from = 0; from < 100; from += 50) {
      const page = tcgList(await tcgJson(`https://mp-search-api.tcgplayer.com/v1/product/${out.pid}/listings`, { filters: { term, range: { quantity: { gte: 1 } }, exclude: { channelExclusion: 0 } },
        from, size: 50, sort: { field: "price+shipping", order: "asc" }, context: { shippingCountry: "US", cart: {} }, aggregations: ["listingType"] }));
      for (const x of page) {
        const p = +x.price; if (!(p > 0) || !mine(x)) continue;
        const s = String(x.sellerKey || x.sellerId || x.sellerName || ""); if (s && !no.has(s)) no.set(s, no.size + 1);
        asks.push([rvCents(p + (+x.shippingPrice || 0)), s ? no.get(s) : 0, rvCents(p)]);
      }
      if (page.length < 50 || asks.length >= 10) break;
    }
    asks.sort((a, b) => a[0] - b[0]); out.asks = asks.slice(0, 10);
  }), step("sales", async () => {
    const sales = [];
    for (let offset = 0; offset < 100; offset += 25) {
      const page = tcgList(await tcgJson(`https://mpapi.tcgplayer.com/v2/product/${out.pid}/latestsales`, { conditions: [], languages: typeof lk === "number" ? [lk] : [], variants: [], listingType: "All", limit: 25, offset }));
      for (const x of page) { const p = +x.purchasePrice, t = Date.parse(x.orderDate || x.date || ""); if (p > 0 && t > 0 && mine(x)) sales.push([rvCents(p), t]); }
      if (page.length < 25 || sales.length >= 5) break;
      out.cut = offset >= 75;
    }
    sales.sort((a, b) => b[1] - a[1]); out.sales = sales.slice(0, 5);
  })]);
  return out;
}

const pfKept = async () => PF_MEM || (PF_MEM = (await pcGet(["pfFacts"])).pfFacts || {});
/** One card at a time with a pause. Kept only when both reads worked, or when no product holds the SKU. */
function pfGet(sku, pids) {
  const job = PF_CHAIN.then(async () => {
    const K = await pfKept(), old = K[sku];
    if (old && Date.now() - old.at < PF_KEEP_MS) return old;
    const r = await pfRead(sku, pids);
    if (!r.errs.length || r.none) {
      K[sku] = r;
      const ids = Object.keys(K); if (ids.length > PF_MOST) ids.sort((a, b) => K[a].at - K[b].at).slice(0, ids.length - PF_MOST).forEach((i) => delete K[i]);
      await pcSet({ pfFacts: K });
    }
    await new Promise((x) => setTimeout(x, PF_GAP_MS));
    return r;
  });
  PF_CHAIN = job.catch(() => {});
  return job;
}
function pfHandle(msg, sender, reply) {
  if (msg.type !== "cardcomp-pf-get") return false;
  const u = String((sender && sender.url) || "").split(/[?#]/)[0];
  if (!sender || sender.id !== chrome.runtime.id || !["pricing/console.html", "pricing/update.html"].some((p) => u === chrome.runtime.getURL(p))) { reply({ errs: ["refused: not a pricing page"] }); return true; }
  const sku = String(msg.sku || ""), pids = (Array.isArray(msg.pids) ? msg.pids : []).map(String).filter((p) => /^\d{1,9}$/.test(p)).slice(0, 6);
  if (!/^\d{1,12}$/.test(sku) || !pids.length) { reply({ errs: ["not matched"], none: true }); return true; }
  pfGet(sku, pids).then(reply, (e) => reply({ errs: [String(e.message)] }));
  return true;
}

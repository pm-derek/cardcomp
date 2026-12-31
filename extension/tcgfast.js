// Fast TCGplayer read (Derek, 2026-10-23: "loading these on TCGplayer is slow"). Instead of loading the product page in
// a background tab and reading what it draws (several seconds; Chrome gives background tabs low priority), ask the same
// data services the page itself calls: the condition's market price (per SKU), the cheapest listing and how many are
// listed, and the recent sales of that condition and printing. Undocumented endpoints: every step is optional, and when
// no market price comes back CardComp falls back to the page read as before. Loaded by bg.js.
const TCG_FAST_COND = { NM: "Near Mint", LP: "Lightly Played", MP: "Moderately Played", HP: "Heavily Played", DMG: "Damaged" };
const tcgNorm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
async function tcgJson(url, body) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 5000);
  try {
    const r = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal } : { signal: ctl.signal });
    if (!r.ok) throw new Error(new URL(url).host + " " + r.status);
    return await r.json();
  } catch (e) { throw new Error(e.name === "AbortError" ? new URL(url).host + " timed out" : e.message); }
  finally { clearTimeout(t); }
}
// Pull a list out of the shapes these services use ({data:[...]}, {results:[{results:[...]}]}, [...]).
const tcgList = (j) => Array.isArray(j) ? j : j && Array.isArray(j.data) ? j.data : j && Array.isArray(j.results) ? (j.results[0] && Array.isArray(j.results[0].results) ? j.results[0].results : j.results) : [];
const tcgPrintOK = (v, printing) => !printing || tcgNorm(v) === tcgNorm(printing);
const tcgEnglish = (l) => !l || /english/i.test(String(l)) || l === 1;
// Japanese products (Derek, 2026-12-10, Dragonite Mystery of the Fossils jp:575682: "market: no SKUs for Holofoil (5 SKUs)"):
// their SKUs are all Japanese, and the English-only filter left none. English stays first; a printing with no English SKU
// whose SKUs are all one language takes that language (out.lang), and its listings and sales are read again in it.
// A photo listing (Derek, 2026-12-23): sellers put Chinese, Korean and odd copies on the English product with their own title,
// far under the real cheapest. The lowest listing, the counts and the 3rd seller are for plain listings only.
// Listings say "standard" / "custom"; sales say "ListingWithoutPhotos" / "ListingWithPhotos", and a sale's title is the product name.
const tcgPhoto = (x) => /custom|withphoto/i.test(String(x.listingType || "")) || !/^0?$/.test(String(x.customListingId || "")) || !!(x.customData && x.customData.title);
const TCG_LANG_ID = { english: 1, japanese: 7 };
const tcgLangKey = (l) => typeof l === "number" ? l : TCG_LANG_ID[tcgNorm(l)] || tcgNorm(l);
// Per printing for the export: English SKUs where a printing has them, else that printing's one other language.
function tcgPickSkusAny(skus, ok) {
  const by = {};
  for (const x of skus) (by[tcgNorm(x.variant || x.printing)] = by[tcgNorm(x.variant || x.printing)] || []).push(x);
  return Object.values(by).flatMap((g) => tcgPickSkus(g, ok).mine);
}
function tcgPickSkus(skus, ok) {   // ok(sku) = condition + printing fit; returns { mine, lang } (lang null = English)
  const fit = skus.filter(ok), en = fit.filter((x) => tcgEnglish(x.language));
  if (en.length) return { mine: en, lang: null };
  const langs = [...new Set(fit.map((x) => tcgLangKey(x.language)))];
  if (langs.length !== 1 || !langs[0]) return { mine: [], lang: null };
  return { mine: fit, lang: fit[0].language };
}

// One tap reads every condition of the printing (Derek, 2026-10-23: "1 tap to grab it all?"): the SKU list, the market
// price request and the sales request already cover all conditions, and one listings request (sorted cheapest first)
// is grouped by condition. Returns { conds: { NM: {market, low, listed, sales, salesN}, LP: {...}, ... } } plus the
// tapped condition's fields at the top level.
async function tcgFast(q) {
  const t0 = Date.now(), pid = String(q.pid || ""), printing = q.printing || "";
  const out = { pid, printing, cond: q.cond, fast: true, errs: [], conds: {} };
  if (!/^\d+$/.test(pid)) { out.errs.push("no product id"); return out; }
  const codeOf = (name) => Object.keys(TCG_FAST_COND).find((k) => tcgNorm(TCG_FAST_COND[k]) === tcgNorm(name));
  const slot = (c) => out.conds[c] = out.conds[c] || {};
  const step = async (name, fn) => { try { await fn(); } catch (e) { out.errs.push(name + ": " + e.message); } };
  await Promise.all([
    // 1. this printing's English SKUs (one per condition), then all their market prices in one request
    step("market", async () => {
      const d = await tcgJson(`https://mp-search-api.tcgplayer.com/v2/product/${pid}/details`);
      const skus = (d && (d.skus || (d.result && d.result.skus) || (d.results && d.results[0] && d.results[0].skus))) || [];
      const pick = tcgPickSkus(skus, (x) => codeOf(x.condition) && tcgPrintOK(x.variant || x.printing, printing));
      if (pick.lang != null) out.lang = pick.lang;
      const mine = pick.mine.map((x) => ({ sku: x.sku || x.skuId || x.id, cond: codeOf(x.condition) })).filter((x) => x.sku);
      if (!mine.length) throw new Error(`no SKUs for ${printing || "this printing"} (${skus.length} SKUs)`);
      const p = await tcgJson("https://mpgateway.tcgplayer.com/v1/pricepoints/marketprice/skus/search", { skuIds: mine.map((x) => +x.sku) });
      const rows = tcgList(p);
      for (const x of mine) { const r = rows.find((y) => String(y.skuId) === String(x.sku)); if (r && +r.marketPrice > 0) slot(x.cond).market = +r.marketPrice; }
      if (!Object.values(out.conds).some((c) => c.market > 0)) throw new Error("no market prices for " + mine.length + " SKUs");
    }),
    step("listings", () => listings(null)),
    step("sales", () => sales(null)),
  ]);
  if (out.lang != null) {   // a Japanese (or other one-language) product: the English listings and sales were the wrong ones
    for (const c in out.conds) { const o = out.conds[c]; delete o.listed; delete o.low; delete o.low3; delete o.sales; delete o.salesN; }
    await Promise.all([step("listings", () => listings(out.lang)), step("sales", () => sales(out.lang))]);
  }
  Object.assign(out, out.conds[q.cond] || {});   // the tapped condition, at the top level
  out.ms = Date.now() - t0;
  return out;
  // 2. listings of this printing, cheapest first: the cheapest and a count per condition
  async function listings(lang) {
      const lk = lang == null ? 1 : tcgLangKey(lang), langOK = (l) => lang == null ? tcgEnglish(l) : l == null || l === "" || tcgLangKey(l) === lk;
      const name = lang == null ? "English" : typeof lang === "string" ? lang : lk === 7 ? "Japanese" : "";
      const term = { sellerStatus: "Live", channelId: 0 };
      if (name) term.language = [name];
      if (printing) term.printing = [printing];
      const l = await tcgJson(`https://mp-search-api.tcgplayer.com/v1/product/${pid}/listings`, { filters: { term, range: { quantity: { gte: 1 } }, exclude: { channelExclusion: 0 } },
        from: 0, size: 50, sort: { field: "price+shipping", order: "asc" }, context: { shippingCountry: "US", cart: {} }, aggregations: ["listingType"] });
      const page = tcgList(l), rows = page.filter((x) => !tcgPhoto(x) && tcgPrintOK(x.printing || x.variant, printing) && langOK(x.language));
      const by = {};   // condition -> seller -> their cheapest copy, shipped
      for (const x of rows) {
        const c = codeOf(x.condition), v = +x.price; if (!c || !(v > 0)) continue;
        const o = slot(c); o.listed = (o.listed || 0) + 1; if (!(o.low > 0) || v < o.low) o.low = v;
        const s = x.sellerKey || x.sellerId || x.sellerName, d = v + (+x.shippingPrice || 0); if (!s) continue;
        const m = by[c] = by[c] || {}; if (!(m[s] <= d)) m[s] = d;
      }
      // the 3rd cheapest seller's price: 3 sellers are at or under it (index.html crowdCut). No seller named: left out.
      for (const c in by) { const p = Object.values(by[c]).sort((a, b) => a - b)[2]; if (p > 0) slot(c).low3 = Math.round(p * 100) / 100; }
      out.listMore = page.length >= 50;   // counts are "50+" style when the page is full
  }
  // 3. recent sales of this printing, newest first, per condition
  async function sales(lang) {
      const lk = lang == null ? 1 : tcgLangKey(lang), langOK = (l) => lang == null ? tcgEnglish(l) : l == null || l === "" || tcgLangKey(l) === lk;
      const at = (x) => Date.parse(x.orderDate || x.date || ""), mine = (x) => !tcgPhoto(x) && tcgPrintOK(x.variant || x.printing, printing) && langOK(x.language);   // photo sales are often another language
      // A thin printing (Derek, 2026-12-15, Jirachi Hidden Legends Reverse Holo: LP sold $100-127, but the Holo printing filled
      // the product's last 25 sales, so none of them reached the app): page back up to 100 sales while this printing has
      // fewer than 10 among them, so its own played sales can price NM (index.html thinNM).
      const all = []; let lim = 0;
      for (let off = 0; off < 100; off += 25) {
        const s = await tcgJson(`https://mpapi.tcgplayer.com/v2/product/${pid}/latestsales`, { conditions: [], languages: typeof lk === "number" ? [lk] : [], variants: [], listingType: "All", limit: 25, offset: off });
        const page = tcgList(s); all.push(...page); lim += 25;
        if (page.length < 25 || all.filter(mine).length >= 10) break;
      }
      out.salesSeen = all.length;
      // volume (Derek, 2026-12-11: "a single statistic for sales volume, highlight low-volume cards"): this printing's sales
      // among the latest sales of the product read, and how far back they reach, so the app can work out sales a month
      let vn = 0, old = 0;
      for (const x of all) { const t = at(x); if (!(t > 0)) continue; if (!old || t < old) old = t; if (mine(x)) vn++; }
      out.vol = { n: vn, seen: all.length, lim, oldest: old };
      for (const x of all) {
        const c = codeOf(x.condition), p = +x.purchasePrice, t = at(x);
        if (!c || !(p > 0) || !(t > 0) || !mine(x)) continue;
        const o = slot(c); (o.sales = o.sales || []).push({ p, at: t });
      }
      for (const c in out.conds) { const o = out.conds[c]; if (o.sales) { o.sales.sort((a, b) => b.at - a.at); o.salesN = o.sales.length; o.sales = o.sales.slice(0, 5); } }
  }
}
// SKUs for the purchases export (Derek, 2026-11-03: TCGCSV has product ids, not SKUs; the Pull Sheet joins on SKU).
// One product details request per product id (the same one tcgFast makes), 4 at a time, English SKUs only:
// {pid: [{s: sku, c: "NM", p: "Holofoil"}]}. A product that fails is left out (the export leaves its SKU blank).
async function tcgSkus(msg) {
  const pids = [...new Set((msg.pids || []).map(String).filter((p) => /^\d+$/.test(p)))].slice(0, 200);
  const codeOf = (name) => Object.keys(TCG_FAST_COND).find((k) => tcgNorm(TCG_FAST_COND[k]) === tcgNorm(name));
  const skus = {}, errs = [];
  let i = 0;
  const work = async () => {
    while (i < pids.length) {
      const pid = pids[i++];
      try {
        const d = await tcgJson(`https://mp-search-api.tcgplayer.com/v2/product/${pid}/details`);
        const all = (d && (d.skus || (d.result && d.result.skus) || (d.results && d.results[0] && d.results[0].skus))) || [];
        const mine = tcgPickSkusAny(all, (x) => codeOf(x.condition))
          .map((x) => ({ s: String(x.sku || x.skuId || x.id || ""), c: codeOf(x.condition), p: x.variant || x.printing || "" })).filter((x) => x.s);
        if (mine.length) skus[pid] = mine;
      } catch (e) { if (errs.length < 5) errs.push(pid + ": " + e.message); }
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  // market: true also reads TCGplayer's market price of every one of those listing ids (the scans page's Japanese upload file)
  if (msg.market === true) {
    const all = Object.values(skus).flat();
    for (let k = 0; k < all.length; k += 200) {
      try {
        const rows = tcgList(await tcgJson("https://mpgateway.tcgplayer.com/v1/pricepoints/marketprice/skus/search", { skuIds: all.slice(k, k + 200).map((x) => +x.s) }));
        for (const x of all.slice(k, k + 200)) { const r = rows.find((y) => String(y.skuId) === x.s); if (r && +r.marketPrice > 0) x.m = +r.marketPrice; }
      } catch (e) { if (errs.length < 5) errs.push("market prices: " + e.message); }
    }
  }
  return { ok: true, skus, errs, n: pids.length };
}
// Relay for CardComp's own TCGplayer requests (Chinese copy prices, index.html zhLookup): the page cannot call
// TCGplayer's data services itself (cross-site), the extension can. Only the listings search and the latest sales of one product.
const TCG_POST_OK = /^https:\/\/(mp-search-api\.tcgplayer\.com\/v1\/product\/\d+\/listings|mpapi\.tcgplayer\.com\/v2\/product\/\d+\/latestsales)$/;
async function tcgPostRelay(msg) {
  if (!TCG_POST_OK.test(String(msg.url || ""))) return { ok: false, err: "not a TCGplayer listings address" };
  try { return { ok: true, j: await tcgJson(msg.url, msg.body || {}) }; } catch (e) { return { ok: false, err: e.message }; }
}
if (typeof module !== "undefined" && module.exports) module.exports = { tcgFast, tcgPostRelay, tcgSkus };

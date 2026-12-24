// PRICECHECK: raw TCGplayer facts for the hard cards of a price review (Derek, 2026-12-21: "low-volume cards, cards that
// need a little bit of strategy ... check the lowest listed, market prices and last sales ... bring that over to me").
// The list of cards comes from the PRIVATE cardcomp-data repo (price-review/watch.json {v:1, built, rows:[{sku, pid,
// printing}]}); for each, every condition's market, the listings and the recent sales go back to the same private repo
// (price-review/evidence.json). Nothing is judged here: which cards are hard and what they should cost never goes in this
// public repo. Reads TCGplayer only, changes nothing there.
// - The SKU must be one of the product's own SKUs for that printing, else the row carries an error and no facts.
// - Only numbers, dates and condition codes are kept. Listing titles, descriptions and seller names are other people's
//   text: left out, since an AI reads this file. A seller is a number (1, 2, 3 per card), enough to count them.
// - One card at a time with a pause; at most RV_MAX cards; once a day, or when the list is newer than the last read.
// - Runs off its own alarm only: no message from any page starts it.
const RV_DIR = "price-review/", RV_MAX = 60, RV_EVERY_MS = 20 * 3600e3, RV_RETRY_MS = 3 * 3600e3, RV_DAYS = 120;
let RV_GAP_MS = 1200, RV_BUSY = false;
const rvApi = (p) => `https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/${RV_DIR}${p}`;
const rvCode = (name) => Object.keys(TCG_FAST_COND).find((k) => tcgNorm(TCG_FAST_COND[k]) === tcgNorm(name));
const rvCents = (v) => Math.round(+v * 100) / 100;

/** watch.json -> clean rows: numeric SKU and product id, a short printing name, no repeats. */
function rvWatch(j) {
  if (!j || j.v !== 1 || !Array.isArray(j.rows)) return null;
  const seen = new Set();
  return j.rows.map((r) => ({ sku: String((r && r.sku) || ""), pid: String((r && r.pid) || ""), printing: String((r && r.printing) || "").slice(0, 40) }))
    .filter((r) => /^\d{1,12}$/.test(r.sku) && /^\d{1,9}$/.test(r.pid) && /^[\w &'-]*$/.test(r.printing) && !seen.has(r.sku) && seen.add(r.sku)).slice(0, RV_MAX);
}

/** One card: {sku, pid, printing, cond, market:{NM:..}, asks:[[cond, price, qty, seller no., shipping, direct]], photos (listings with a photo, left out), sales:[[cond, price, qty, day, photo]], ...}. */
async function rvRead(w) {
  const out = { sku: w.sku, pid: w.pid, printing: w.printing, errs: [] };
  const d = await tcgJson(`https://mp-search-api.tcgplayer.com/v2/product/${w.pid}/details`);
  const skus = (d && (d.skus || (d.result && d.result.skus) || (d.results && d.results[0] && d.results[0].skus))) || [];
  const me = skus.find((x) => String(x.sku || x.skuId || x.id) === w.sku);
  if (!me || !rvCode(me.condition) || !tcgPrintOK(me.variant || me.printing, w.printing)) { out.errs.push("sku is not this product and printing"); return out; }
  const printing = me.variant || me.printing || w.printing, lang = me.language, lk = lang ? tcgLangKey(lang) : 1;
  const mine = (x) => tcgPrintOK(x.variant || x.printing, printing) && (x.language ? tcgLangKey(x.language) === lk : lk === 1);
  out.cond = rvCode(me.condition); out.printing = String(printing).slice(0, 40);
  const step = async (name, fn) => { try { await fn(); } catch (e) { out.errs.push(name + ": " + String(e.message).slice(0, 80)); } };
  await step("market", async () => {
    const all = skus.filter((x) => mine(x) && rvCode(x.condition)).map((x) => ({ sku: +(x.sku || x.skuId || x.id), c: rvCode(x.condition) }));
    const rows = tcgList(await tcgJson("https://mpgateway.tcgplayer.com/v1/pricepoints/marketprice/skus/search", { skuIds: all.map((x) => x.sku) }));
    out.market = {};
    for (const x of all) { const r = rows.find((y) => +y.skuId === x.sku); if (r && +r.marketPrice > 0) out.market[x.c] = rvCents(r.marketPrice); }
  });
  await step("listings", async () => {
    const term = { sellerStatus: "Live", channelId: 0, printing: [printing] }, no = new Map(), asks = []; let photos = 0;
    term.language = [typeof lang === "string" && lang ? lang : lk === 7 ? "Japanese" : "English"];
    for (let from = 0; from < 100; from += 50) {
      const page = tcgList(await tcgJson(`https://mp-search-api.tcgplayer.com/v1/product/${w.pid}/listings`, { filters: { term, range: { quantity: { gte: 1 } }, exclude: { channelExclusion: 0 } },
        from, size: 50, sort: { field: "price+shipping", order: "asc" }, context: { shippingCountry: "US", cart: {} }, aggregations: ["listingType"] }));
      for (const x of page) {
        const c = rvCode(x.condition), p = +x.price; if (!c || !(p > 0) || !mine(x)) continue;
        if (tcgPhoto(x)) { photos++; continue; }   // often another language, far under the real cheapest
        const s = x.sellerKey || x.sellerId || x.sellerName;   // 0 = the reply named no seller
        if (s && !no.has(String(s))) no.set(String(s), no.size + 1);
        asks.push([c, rvCents(p), +x.quantity || 1, s ? no.get(String(s)) : 0, rvCents(x.shippingPrice || 0), x.directListing || x.directProduct ? 1 : 0]);
      }
      out.asksMore = page.length >= 50;   // the last page read was full: more are listed
      if (page.length < 50) break;
    }
    out.asks = asks; out.photos = photos;
  });
  await step("sales", async () => {
    const sales = []; let seen = 0, oldest = 0, page = [];
    for (let offset = 0; offset < 100; offset += 25) {
      page = tcgList(await tcgJson(`https://mpapi.tcgplayer.com/v2/product/${w.pid}/latestsales`, { conditions: [], languages: typeof lk === "number" ? [lk] : [], variants: [], listingType: "All", limit: 25, offset }));
      seen += page.length;
      for (const x of page) {
        const c = rvCode(x.condition), p = +x.purchasePrice, t = Date.parse(x.orderDate || x.date || "");
        if (t > 0 && (!oldest || t < oldest)) oldest = t;
        if (c && p > 0 && t > 0 && mine(x)) sales.push([c, rvCents(p), +x.quantity || 1, new Date(t).toISOString().slice(0, 10), x.title || x.customListingId || tcgPhoto(x) ? 1 : 0]);
      }
      if (page.length < 25 || (oldest && Date.now() - oldest > RV_DAYS * 864e5)) break;
    }
    out.sales = sales; out.salesSeen = seen; out.salesBack = oldest ? new Date(oldest).toISOString().slice(0, 10) : "";
    out.salesCut = seen === 5;   // TCGplayer gives some readers the 5 newest only: a sample, not the history
  });
  return out;
}

async function rvPut(obj, tok, file) {
  file = file || "evidence.json";
  const hdr = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
  for (let attempt = 0; attempt < 2; attempt++) {
    let sha;
    const g = await fetch(`${rvApi(file)}?ref=${LOG.branch}&t=${Date.now()}`, { headers: hdr, cache: "no-store" });
    if (g.ok) sha = (await g.json()).sha; else if (g.status !== 404) return "GitHub GET " + g.status;
    const body = { message: "Price review facts " + obj.readAt.slice(0, 16), branch: LOG.branch, content: b64enc(JSON.stringify(obj)) };
    if (sha) body.sha = sha;
    const p = await fetch(rvApi(file), { method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, hdr), body: JSON.stringify(body) });
    if (p.ok) return "";
    if (p.status !== 409 && p.status !== 422) return "GitHub PUT " + p.status;
  }
  return "GitHub PUT conflict";
}

/** One run: nothing to do unless the list is new or the last read is a day old. A run where every card failed writes nothing. */
async function rvRun(now) {
  if (RV_BUSY) return { ok: false, why: "busy" };
  RV_BUSY = true;
  now = now || Date.now();
  const last = (await pcGet(["rvLast"])).rvLast || {};
  const note = async (o) => { await pcSet({ rvLast: Object.assign({}, last, { tried: now }, o) }); return Object.assign({ ok: !o.error }, o); };
  try {
    const tok = await token();
    if (!tok) return { ok: false, why: "no GitHub token" };
    const g = await fetch(`${rvApi("watch.json")}?ref=${LOG.branch}`, { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw" }, cache: "no-store" });
    if (g.status === 404) return { ok: true, skipped: true, why: "no list" };
    if (!g.ok) return { ok: false, why: "GitHub " + g.status };
    const j = await g.json(), rows = rvWatch(j), built = String((j && j.built) || "").slice(0, 30);
    if (!rows || !rows.length) return { ok: true, skipped: true, why: "empty or unknown list" };
    if (last.built === built && last.at && now - last.at < RV_EVERY_MS) return { ok: true, skipped: true };
    if (last.error && last.triedBuilt === built && now - last.tried < RV_RETRY_MS) return { ok: true, skipped: true };
    const cards = [];
    for (const w of rows) {
      if (cards.length) await new Promise((r) => setTimeout(r, RV_GAP_MS));
      try { cards.push(await rvRead(w)); } catch (e) { cards.push({ sku: w.sku, pid: w.pid, printing: w.printing, errs: ["details: " + String(e.message).slice(0, 80)] }); }
      await pcGet(["rvLast"]);   // an extension call keeps the worker awake: without it Chrome can stop a read of a few minutes halfway
    }
    const good = cards.filter((c) => c.asks || c.sales || c.market).length;
    if (!good) return await note({ triedBuilt: built, error: "no card could be read" });
    const err = await rvPut({ v: 1, readAt: new Date(now).toISOString(), built, asksCols: ["cond", "price", "qty", "seller", "shipping", "direct"], salesCols: ["cond", "price", "qty", "day", "photo"], cards }, tok);
    if (err) return await note({ triedBuilt: built, error: err });
    return await note({ at: now, built, error: "", good, n: cards.length });
  } catch (e) { return { ok: false, why: String(e.message) }; }
  finally { RV_BUSY = false; }
}

if (chrome.alarms) {
  chrome.alarms.get("price-review", (a) => { if (!a) chrome.alarms.create("price-review", { delayInMinutes: 3, periodInMinutes: 60 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === "price-review") rvRun().catch(() => {}); });
}

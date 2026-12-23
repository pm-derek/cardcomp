// PRICECHECK: raw TCGplayer facts for photo listings in another language (Derek, 2026-12-23: "a way to manage pricing for
// Chinese and Korean cards in my inventory, where we look through the pages and find the lowest listed listings").
// TCGplayer has no Chinese or Korean Pokemon catalog: sellers put those copies on the English or Japanese product as photo
// listings, with the language in the title. The products to read come from the PRIVATE cardcomp-data repo
// (price-review/photo-watch.json {v:1, built, pids:["610504"], mine:["4738971"]}); each one's photo listings and its recent
// Chinese / Korean sales go back there (price-review/photo-evidence.json). Nothing is judged here: what a card should cost
// never goes in this public repo. Reads TCGplayer only, changes nothing there.
// - No title, description or seller name is kept (other people's text, read by an AI): only a language, a card number like
//   "129/103", flags, prices and dates. A seller is a number, the same one across the whole read.
// - mine = 1 when a listing carries one of the listing ids in the list (his own copy is not competition).
// - One product at a time with a pause, at most PH_MAX; once a day, or when the list is newer. Its own alarm only.
const PH_MAX = 130, PH_DAYS = 90;
let PH_GAP_MS = 1000, PH_BUSY = false;
const PH_ZH = /chinese|中文|简体|簡體|繁体|繁體|\b[st]?-?chn\b|\bcn\b/i, PH_KO = /korean|한국어|한국판|한글|\bkor\b/i;

/** photo-watch.json -> {pids, mine}, digits only, no repeats; null when it isn't the list. */
function phWatch(j) {
  if (!j || j.v !== 1 || !Array.isArray(j.pids)) return null;
  const ids = (a, n) => [...new Set((Array.isArray(a) ? a : []).map(String).filter((x) => /^\d{1,12}$/.test(x)))].slice(0, n);
  return { pids: ids(j.pids, PH_MAX), mine: ids(j.mine, 500) };
}

/** Title and description -> [language, card number, flags]. Two languages named in one text: unknown, never a guess. */
function phText(title, desc) {
  const of = (t) => { const z = PH_ZH.test(t), k = PH_KO.test(t); return z && k ? "?" : z ? "zh" : k ? "ko" : ""; };
  title = String(title || ""); desc = String(desc || "");
  let lang = of(title), fl = "";
  if (!lang && of(desc)) { lang = of(desc); fl += "d"; }   // d = only the description names the language
  if (/\b(psa|cgc|bgs|sgc|tag|ace)\s*\d|graded|slab/i.test(title)) fl += "g";
  if (/sealed/i.test(title)) fl += "s";
  const m = /(?:^|[^A-Za-z0-9])([A-Za-z]{0,3}\d{1,4})\s*\/\s*([A-Za-z]{0,3}\d{1,4}|[A-Za-z]{1,3}-P)(?![A-Za-z0-9])/.exec(title);
  return [lang === "?" ? "" : lang, m ? (m[1] + "/" + m[2]).toUpperCase() : "", lang === "?" ? fl + "?" : fl];
}

/** One product: {pid, asks:[[lang, number, cond, price, shipping, qty, seller no., mine, flags]], sales:[[lang, number, cond, price, qty, day, flags]], ...}. */
async function phRead(pid, mine, sellers) {
  const out = { pid, errs: [] };
  const step = async (name, fn) => { try { await fn(); } catch (e) { out.errs.push(name + ": " + String(e.message).slice(0, 80)); } };
  await Promise.all([step("listings", async () => {
    const asks = [], seen = new Set();
    for (let from = 0; from < 100; from += 50) {
      const page = tcgList(await tcgJson(`https://mp-search-api.tcgplayer.com/v1/product/${pid}/listings`, { filters: { term: { sellerStatus: "Live", channelId: 0, listingType: ["custom"] }, range: { quantity: { gte: 1 } }, exclude: { channelExclusion: 0 } },
        from, size: 50, sort: { field: "price+shipping", order: "asc" }, context: { shippingCountry: "US", cart: {} }, aggregations: ["listingType"] }));
      for (const x of page) {
        const cd = x.customData || {}, c = rvCode(x.condition), p = +x.price;
        if (!c || !(p > 0)) continue;
        const vals = Object.values(x).concat(Object.values(cd)).filter((v) => typeof v === "number" || typeof v === "string").map((v) => String(v).replace(/^C-/i, ""));
        const s = String(x.sellerKey || x.sellerId || x.sellerName || ""), own = vals.some((v) => mine.has(v)) ? 1 : 0;
        const id = String(x.listingId || x.customListingId || ""); if (id && seen.has(id)) continue; seen.add(id);
        if (s && !sellers.has(s)) sellers.set(s, sellers.size + 1);
        const [lang, num, fl] = phText(cd.title || x.title, cd.description || x.description);
        asks.push([lang, num, c, rvCents(p), rvCents(x.shippingPrice || 0), +x.quantity || 1, s ? sellers.get(s) : 0, own, fl]);
      }
      out.asksMore = page.length >= 50;
      if (page.length < 50) break;
    }
    out.asks = asks;
  }), step("sales", async () => {
    const sales = []; let seen = 0, oldest = 0;
    for (let offset = 0; offset < 100; offset += 25) {
      const page = tcgList(await tcgJson(`https://mpapi.tcgplayer.com/v2/product/${pid}/latestsales`, { conditions: [], languages: [], variants: [], listingType: "All", limit: 25, offset }));
      seen += page.length;
      for (const x of page) {
        const c = rvCode(x.condition), p = +x.purchasePrice, t = Date.parse(x.orderDate || x.date || "");
        if (t > 0 && (!oldest || t < oldest)) oldest = t;
        const [lang, num, fl] = phText(x.title || x.listingTitle || x.customListingTitle || (x.customData && x.customData.title), "");
        if (lang && c && p > 0 && t > 0) sales.push([lang, num, c, rvCents(p), +x.quantity || 1, new Date(t).toISOString().slice(0, 10), fl]);
      }
      if (page.length < 25 || (oldest && Date.now() - oldest > PH_DAYS * 864e5)) break;
    }
    out.sales = sales; out.salesSeen = seen; out.salesBack = oldest ? new Date(oldest).toISOString().slice(0, 10) : "";
    out.salesCut = seen === 5;   // the 5 newest only: a sample, not the history
  })]);
  return out;
}

/** One run: nothing to do unless the list is new or the last read is a day old. A run where every product failed writes nothing. */
async function phRun(now) {
  if (PH_BUSY) return { ok: false, why: "busy" };
  PH_BUSY = true;
  now = now || Date.now();
  const last = (await pcGet(["phLast"])).phLast || {};
  const note = async (o) => { await pcSet({ phLast: Object.assign({}, last, { tried: now }, o) }); return Object.assign({ ok: !o.error }, o); };
  try {
    const tok = await token();
    if (!tok) return { ok: false, why: "no GitHub token" };
    const g = await fetch(`${rvApi("photo-watch.json")}?ref=${LOG.branch}`, { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw" }, cache: "no-store" });
    if (g.status === 404) return { ok: true, skipped: true, why: "no list" };
    if (!g.ok) return { ok: false, why: "GitHub " + g.status };
    const j = await g.json(), w = phWatch(j), built = String((j && j.built) || "").slice(0, 30);
    if (!w || !w.pids.length) return { ok: true, skipped: true, why: "empty or unknown list" };
    if (last.built === built && last.at && now - last.at < RV_EVERY_MS) return { ok: true, skipped: true };
    if (last.error && last.triedBuilt === built && now - last.tried < RV_RETRY_MS) return { ok: true, skipped: true };
    const items = [], sellers = new Map(), mine = new Set(w.mine);
    for (const pid of w.pids) {
      if (items.length) await new Promise((r) => setTimeout(r, PH_GAP_MS));
      items.push(await phRead(pid, mine, sellers));
      await pcGet(["phLast"]);   // an extension call keeps the worker awake through a read of a few minutes
    }
    const good = items.filter((c) => c.asks || c.sales).length;
    if (!good) return await note({ triedBuilt: built, error: "no product could be read" });
    const err = await rvPut({ v: 1, readAt: new Date(now).toISOString(), built, asksCols: ["lang", "number", "cond", "price", "shipping", "qty", "seller", "mine", "flags"],
      salesCols: ["lang", "number", "cond", "price", "qty", "day", "flags"], items }, tok, "photo-evidence.json");
    if (err) return await note({ triedBuilt: built, error: err });
    return await note({ at: now, built, error: "", good, n: items.length });
  } catch (e) { return { ok: false, why: String(e.message) }; }
  finally { PH_BUSY = false; }
}

if (chrome.alarms) {
  chrome.alarms.get("photo-review", (a) => { if (!a) chrome.alarms.create("photo-review", { delayInMinutes: 2, periodInMinutes: 60 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === "photo-review") phRun().catch(() => {}); });
}

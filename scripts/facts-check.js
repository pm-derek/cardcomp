// facts-bg.js: the listings and sales beside each card on the Pricing page. Run: node scripts/facts-check.js. Made-up data.
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const X = (f) => fs.readFileSync(path.join(__dirname, "..", "extension", f), "utf8"); let n = 0; const ok = (m) => { n++; console.log("  ok " + m); };
const DAY = 864e5, NOW = Date.now(), iso = (d) => new Date(NOW - d * DAY).toISOString(); let calls = [], W, mem = {};
const L = (condition, price, o) => Object.assign({ condition, price, shippingPrice: 0, quantity: 1, sellerKey: "s" + price, printing: "Holofoil", language: "English", listingType: "standard" }, o);
const V = (condition, purchasePrice, d, o) => Object.assign({ condition, purchasePrice, orderDate: iso(d), variant: "Holofoil", language: "English", listingType: "ListingWithoutPhotos" }, o);
const reset = () => { calls = []; W = { skus: { 11: [{ sku: 500, condition: "Near Mint", variant: "Holofoil", language: "English" }], 12: [{ sku: 777, condition: "Near Mint", variant: "Holofoil", language: "English" }, { sku: 778, condition: "Lightly Played", variant: "Holofoil", language: "English" }], 13: [{ sku: 900, condition: "Near Mint", variant: "Normal", language: "Japanese" }] },
  asks: [L("Lightly Played", 5), L("Near Mint", 9, { shippingPrice: 1.5 }), L("Near Mint", 10), L("Near Mint", 7, { listingType: "custom" }), L("Near Mint", 8, { printing: "Reverse Holofoil" }), L("Near Mint", 12)], sales: [V("Near Mint", 9.5, 3), V("Near Mint", 11, 1), V("Lightly Played", 4, 0), V("Near Mint", 3, 0, { listingType: "ListingWithPhotos" })], fail: "" }; };
const box = { console, URL, setTimeout, clearTimeout, AbortController, Date, LOG: {}, chrome: { runtime: { id: "me", getURL: (p) => "chrome-extension://me/" + p } }, importScripts() {},
  pcGet: async () => ({ pfFacts: mem.pfFacts }), pcSet: async (o) => { Object.assign(mem, JSON.parse(JSON.stringify(o))); },
  fetch: async (u, o) => { calls.push(u); const j = (x) => ({ ok: true, json: async () => x }); if (W.fail && u.includes(W.fail)) return { ok: false, status: 403 };
    const p = /product\/(\d+)\/(\w+)/.exec(u), b = o && o.body ? JSON.parse(o.body) : {}; if (p[2] === "details") return j({ skus: W.skus[p[1]] || [] });
    if (p[2] === "listings") return j({ results: [{ results: W.asks.slice(b.from, b.from + 50) }] }); return j({ data: W.sales.slice(b.offset, b.offset + 25) }); } };
vm.createContext(box); for (const f of ["tcgfast.js", "pricing/review-bg.js", "pricing/facts-bg.js"]) vm.runInContext(X(f), box, { filename: f }); vm.runInContext("PF_GAP_MS = 0", box);
const page = { id: "me", url: "chrome-extension://me/pricing/console.html#x" }, ask = (m, s) => new Promise((r) => { if (!box.pfHandle(Object.assign({ type: "cardcomp-pf-get" }, m), s || page, (x) => r(JSON.parse(JSON.stringify(x))))) r(null); });
(async () => {
  reset(); let r = await ask({ sku: "777", pids: ["11", "12"] });
  assert.strictEqual(r.pid, "12"); assert.deepStrictEqual(r.asks.map((x) => x[0]), [10, 10.5, 12]); assert.deepStrictEqual(r.sales.map((x) => x[0]), [11, 9.5]); assert.deepStrictEqual([...r.errs], []);
  ok("only the product that holds the SKU; same condition and printing, shipping added, cheapest first; photo listings and photo sales out");
  const k = calls.length; await ask({ sku: "777", pids: ["11", "12"] }); assert.strictEqual(calls.length, k); ok("kept: the same card is not read twice");
  reset(); W.sales = Array.from({ length: 130 }, (_, i) => V(i === 9 || i > 100 ? "Lightly Played" : "Near Mint", 9, i)); r = await ask({ sku: "778", pids: ["12"] }); assert.strictEqual(r.sales.length, 1); assert.strictEqual(r.cut, true); mem.pfFacts = {}; vm.runInContext("PF_MEM = null", box); ok("100 sales read and few in this condition: says the count is cut");
  reset(); r = await ask({ sku: "555", pids: ["11", "12"] }); assert(r.none && !r.asks && !r.sales); assert(!calls.some((u) => /listings|latestsales/.test(u))); ok("no product holds the SKU: nothing is read or shown, never a near match");
  reset(); W.fail = "details"; r = await ask({ sku: "556", pids: ["11"] }); assert(!r.none && r.errs.length); assert(!mem.pfFacts[556]); ok("a refused read is not taken for 'not matched', and is not kept");
  reset(); W.fail = "latestsales"; r = await ask({ sku: "778", pids: ["12"] }); assert(r.asks.length && !r.sales && r.errs.length && !mem.pfFacts[778]); ok("half an answer: that half only, and it is asked again next time");
  reset(); r = await ask({ sku: "777", pids: ["12"] }, { id: "me", url: "chrome-extension://me/pricing/update.html" }); assert.strictEqual(r.pid, "12"); ok("the Price update page asks the same way");
  reset(); r = await ask({ sku: "900", pids: ["13"] }); assert.deepStrictEqual([r.asks.length, r.sales.length], [0, 0]); ok("a Japanese card never shows English listings or sales");
  reset(); for (const s of [{ id: "me", url: "https://store.tcgplayer.com/" }, { id: "other", url: page.url }, { id: "me", url: "chrome-extension://me/pricing/photo.html" }]) assert((await ask({ sku: "777", pids: ["12"] }, s)).errs[0].startsWith("refused"));
  for (const m of [{ sku: "C-1", pids: ["12"] }, { sku: "777", pids: ["../x"] }, { sku: "777" }]) assert((await ask(m)).none); assert.strictEqual(calls.length, 0); ok("only the two pricing pages can ask, and only for a number");
  assert(!/updateinventory|store\.tcgplayer|chrome\.tabs/.test(X("pricing/facts-bg.js"))); ok("reads only");
  console.log("facts: " + n + " checks pass");
})().catch((e) => { console.error(e); process.exit(1); });

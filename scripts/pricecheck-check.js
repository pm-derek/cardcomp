// Checks for the daily price check (extension/pricing/pricing-bg.js). No network, made-up cards and prices.
// Run: node scripts/pricecheck-check.js
//  1. pcRows: the Live export's columns, quoted commas, only listed rows (qty > 0, a price), a non-export page = null.
//  2. pcCompare: first read remembers the market; a later read flags moves of 15%+ (by $ x copies) and under-market rows;
//     a changed price resets the base; the threshold setting.
//  3. pcCheck with a mocked fetch: skips within 20 h, forced run, signed out kept as an error, one notification only for
//     newly flagged cards.
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
let n = 0; const ok = (name) => { n++; console.log("  ok  " + name); };

const HEAD = "TCGplayer Id,Product Line,Set Name,Product Name,Title,Number,Rarity,Condition,TCG Market Price,TCG Direct Low,TCG Low Price With Shipping,TCG Low Price,Total Quantity,Add to Quantity,TCG Marketplace Price,Photo URL";
const row = (id, name, cond, market, qty, price, set) => [id, "Pokemon", set || "Test Set", name, "", "001/100", "Rare", cond, market, "", "", "", qty, 0, price, ""]
  .map((v) => (/[,"]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v)).join(",");
const csv = (rows) => "﻿" + HEAD + "\r\n" + rows.join("\r\n") + "\r\n";

function load(fetchImpl, store, notes) {
  const ctx = { console, JSON, Object, Promise, String, Array, Error, Date, Math, parseFloat, isFinite, Set, fetch: fetchImpl,
    chrome: { storage: { local: { get: (k, cb) => cb(Object.fromEntries((Array.isArray(k) ? k : [k]).map((x) => [x, store[x]]))), set: (o, cb) => { Object.assign(store, JSON.parse(JSON.stringify(o))); cb && cb(); } } },
      notifications: { create: (id, o, cb) => { notes.push(o); cb && cb(); }, onClicked: { addListener() {} }, clear() {} },
      runtime: { lastError: null, id: "ext", getURL: (p) => "chrome-extension://ext/" + p }, tabs: { create() {} },
      alarms: { get: (nm, cb) => cb(null), create() {}, onAlarm: { addListener() {} } } } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "extension", "pricing", "pricing-bg.js"), "utf8") +
    "\nthis.pcRows = pcRows; this.pcCompare = pcCompare; this.pcCheck = pcCheck; this.pcHandle = pcHandle;", ctx);
  return ctx;
}

async function main() {
  console.log("1. pcRows");
  const c0 = load(async () => ({}), {}, []);
  const t1 = csv([row(1001, "Alpha", "Near Mint", 10, 2, 12.49), row(1002, 'Beta, "the" Second', "Lightly Played", 4, 1, 4.99),
    row(1003, "Gamma", "Near Mint", 3, 0, 3.49), row(1004, "Delta", "Near Mint", 5, 1, "")]);
  const r1 = c0.pcRows(t1);
  assert.strictEqual(r1.length, 2); ok("only listed rows (qty > 0 and a price)");
  assert.strictEqual(r1[1].name, 'Beta, "the" Second'); assert.strictEqual(r1[0].price, 12.49); assert.strictEqual(r1[0].qty, 2);
  assert.strictEqual(r1[0].market, 10); assert.strictEqual(r1[0].sku, "1001"); ok("quoted commas, numbers, SKU");
  assert.strictEqual(c0.pcRows("<html><body>Sign in</body></html>"), null); ok("login page = null");

  console.log("2. pcCompare");
  let res = c0.pcCompare(r1, {}, { thr: 0.15, minUsd: 0.5 }, "2026-12-01");
  assert.strictEqual(res.flags.length, 0); assert.deepStrictEqual(JSON.parse(JSON.stringify(res.base["1001"])), [12.49, 10, "2026-12-01"]); ok("first read: remembers market, nothing flagged");
  const t2 = c0.pcRows(csv([row(1001, "Alpha", "Near Mint", 12, 2, 12.49), row(1002, 'Beta, "the" Second', "Lightly Played", 4.4, 1, 4.99)]));
  let res2 = c0.pcCompare(t2, res.base, { thr: 0.15, minUsd: 0.5 }, "2026-12-02");
  assert.strictEqual(res2.flags.length, 1); assert.strictEqual(res2.flags[0].sku, "1001"); assert.deepStrictEqual(Array.from(res2.flags[0].why), ["up"]);
  assert.strictEqual(res2.flags[0].move, 0.2); assert.strictEqual(res2.flags[0].usd, 4); ok("market +20% flagged ($2 x 2 copies); +10% not");
  const t3 = c0.pcRows(csv([row(1001, "Alpha", "Near Mint", 13, 2, 12.49)]));
  const res3 = c0.pcCompare(t3, res2.base, { thr: 0.15 }, "2026-12-03");
  assert.deepStrictEqual(Array.from(res3.flags[0].why), ["up", "under", "check"]); ok("listed under market also flagged (a 30% move also says check first)");
  const t4 = c0.pcRows(csv([row(1001, "Alpha", "Near Mint", 13, 2, 15.99)]));
  const res4 = c0.pcCompare(t4, res3.base, { thr: 0.15 }, "2026-12-04");
  assert.strictEqual(res4.flags.length, 0); assert.strictEqual(res4.base["1001"][1], 13); ok("new price resets the base");
  const res5 = c0.pcCompare(t2, res.base, { thr: 0.25 }, "2026-12-02");
  assert.strictEqual(res5.flags.length, 0); ok("25% threshold: +20% not flagged");
  const t6 = c0.pcRows(csv([row(1005, "Cheap", "Near Mint", 1, 1, 1.29)]));
  const b6 = c0.pcCompare(t6, {}, {}, "2026-12-01").base;
  const r6 = c0.pcCompare(c0.pcRows(csv([row(1005, "Cheap", "Near Mint", 1.3, 1, 1.29)])), b6, {}, "2026-12-02");
  assert.ok(r6.flags.every((f) => !f.why.includes("up"))); ok("a 30% move worth $0.30 is not flagged as a move");

  console.log("3. pcCheck");
  const store = {}, notes = [];
  let body = t1, status = 200, calls = 0;
  const f = async (url, opt) => { calls++; assert.ok(/DownloadMyExportCSV\?type=Pricing/.test(url)); assert.strictEqual(opt.credentials, "include"); return { ok: status === 200, status, text: async () => body }; };
  const c = load(f, store, notes);
  const T = Date.UTC(2026, 11, 1, 18);
  let r = await c.pcCheck(false, T);
  assert.strictEqual(r.ok, true); assert.strictEqual(store.pcLast.listed, 2); assert.strictEqual(store.pcLast.first, true); assert.strictEqual(notes.length, 0); ok("first run: stored, no notification");
  r = await c.pcCheck(false, T + 3600e3);
  assert.strictEqual(r.skipped, true); assert.strictEqual(calls, 1); ok("skips within 20 h");
  body = csv([row(1001, "Alpha", "Near Mint", 12, 2, 12.49), row(1002, 'Beta, "the" Second', "Lightly Played", 4, 1, 4.99)]);
  r = await c.pcCheck(false, T + 21 * 3600e3);
  assert.strictEqual(r.count, 1); assert.strictEqual(notes.length, 1); assert.ok(/1 cards to reprice/.test(notes[0].title)); ok("next day: flagged, one notification");
  r = await c.pcCheck(true, T + 22 * 3600e3);
  assert.strictEqual(r.count, 1); assert.strictEqual(notes.length, 1); ok("same flags again: no second notification");
  body = "<html>login</html>";
  r = await c.pcCheck(true, T + 23 * 3600e3);
  assert.strictEqual(r.ok, false); assert.ok(/signed out/.test(store.pcLast.error)); assert.strictEqual(store.pcLast.count, 1); ok("signed out: error kept, last result kept");
  const PAGE = { id: "ext", url: "chrome-extension://ext/pricing/drift.html" };
  const ask = (m, sender) => new Promise((res) => c.pcHandle(m, sender, res));
  const got = await ask({ type: "cardcomp-pc-get" }, PAGE);
  assert.strictEqual(got.last.count, 1); assert.strictEqual(got.opt.thr, 0.15); ok("page message: last result + threshold");
  await ask({ type: "cardcomp-pc-opt", thr: 0.2 }, PAGE);
  assert.strictEqual(store.pcOpt.thr, 0.2); ok("threshold saved");
  for (const sender of [{ id: "ext", url: "https://store.tcgplayer.com/admin/pricing", tab: { id: 3 } }, { id: "ext", url: "https://pm-derek.github.io/cardcomp/" },
    { id: "other", url: "chrome-extension://other/pricing/drift.html" }, {}]) {
    const r1 = await ask({ type: "cardcomp-pc-get" }, sender), r2 = await ask({ type: "cardcomp-pc-opt", thr: 0.45 }, sender);
    assert.ok(!r1.last && /refused/.test(r1.why) && /refused/.test(r2.why));
  }
  assert.strictEqual(store.pcOpt.thr, 0.2); ok("refused from content scripts, web pages and other extensions: no read, no setting");
  for (const t of [0, 0.99, 2, -1, "x"]) { const r3 = await ask({ type: "cardcomp-pc-opt", thr: t }, PAGE); assert.strictEqual(r3.ok, false); }
  assert.strictEqual(store.pcOpt.thr, 0.2); ok("threshold outside 5-50% refused (alerts can't be switched off)");
  const t7 = c0.pcRows(csv([row(1006, "Spike", "Near Mint", 10, 1, 12.49)])), b7 = c0.pcCompare(t7, {}, {}, "2026-12-01").base;
  const r7 = c0.pcCompare(c0.pcRows(csv([row(1006, "Spike", "Near Mint", 16, 1, 12.49)])), b7, {}, "2026-12-02");
  assert.ok(r7.flags[0].why.includes("check")); ok("a 60% move is tagged check first");
  console.log(n + " checks passed");
}
main().catch((e) => { console.error(e); process.exit(1); });

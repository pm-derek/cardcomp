// Checks for the daily price check (extension/pricing/pricing-bg.js). No network, made-up cards and prices.
// Run: node scripts/pricecheck-check.js
//  1. pcRows: the Live export's columns, quoted commas, only listed rows (qty > 0, a price), a non-export page = null.
//  2. pcCompare: first read remembers the market; a later read flags moves of 15%+ (by $ x copies) and under-market rows;
//     a changed price resets the base; the threshold setting.
//  3. pcCheck with a mocked fetch: skips within 2.5 h, forced run, signed out kept as an error, the alarm summary written
//     to pricecheck.json in the private cardcomp-data repo.
//  4. Direct: undercut (1 cent under another seller's Direct Low, never below market x1.05), room to raise (1 cent under,
//     capped at market x1.5 + $2), the rows written for the tracker.
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
let n = 0; const ok = (name) => { n++; console.log("  ok  " + name); };

const HEAD = "TCGplayer Id,Product Line,Set Name,Product Name,Title,Number,Rarity,Condition,TCG Market Price,TCG Direct Low,TCG Low Price With Shipping,TCG Low Price,Total Quantity,Add to Quantity,TCG Marketplace Price,Photo URL";
const row = (id, name, cond, market, qty, price, set, dl) => [id, "Pokemon", set || "Test Set", name, "", "001/100", "Rare", cond, market, dl == null ? "" : dl, "", "", qty, 0, price, ""]
  .map((v) => (/[,"]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v)).join(",");
const csv = (rows) => "﻿" + HEAD + "\r\n" + rows.join("\r\n") + "\r\n";

function load(fetchImpl, store, notes) {
  const ctx = { console, JSON, Object, Promise, String, Array, Error, Date, Math, parseFloat, isFinite, Set, fetch: fetchImpl,
    token: async () => store.ghToken || "", b64enc: (x) => Buffer.from(unescape(encodeURIComponent(x)), "binary").toString("base64"),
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
  const puts = [];
  const f = async (url, opt) => {
    if (/api\.github\.com/.test(url)) {
      assert.ok(/repos\/pm-derek\/cardcomp-data\/contents\/pricecheck\.json/.test(url), "only the private repo");
      if (opt && opt.method === "PUT") { puts.push(JSON.parse(opt.body)); return { ok: true, status: 201, json: async () => ({}) }; }
      return { ok: false, status: 404, json: async () => ({}) };
    }
    calls++; assert.ok(/DownloadMyExportCSV\?type=Pricing/.test(url)); assert.strictEqual(opt.credentials, "include"); return { ok: status === 200, status, text: async () => body };
  };
  store.ghToken = "t";
  const c = load(f, store, notes);
  const T = Date.UTC(2026, 11, 1, 18);
  let r = await c.pcCheck(false, T);
  assert.strictEqual(r.ok, true); assert.strictEqual(store.pcLast.listed, 2); assert.strictEqual(store.pcLast.first, true); assert.strictEqual(notes.length, 0); ok("first run: stored, no pop-up");
  assert.strictEqual(puts.length, 1); const file = JSON.parse(Buffer.from(puts[0].content, "base64").toString());
  assert.strictEqual(puts[0].branch, "main"); assert.strictEqual(file.v, 2); assert.strictEqual(file.listed, 2); assert.strictEqual(file.rows.length, 2);
  assert.strictEqual(file.alarm, undefined); assert.strictEqual(file.cols.length, file.rows[0].length); ok("every listed SKU written to cardcomp-data/pricecheck.json, no alarm decided here");
  r = await c.pcCheck(false, T + 3600e3);
  assert.strictEqual(r.skipped, true); assert.strictEqual(calls, 1); ok("skips within 2.5 h");
  body = csv([row(1001, "Alpha", "Near Mint", 12, 2, 12.49), row(1002, 'Beta, "the" Second', "Lightly Played", 4, 1, 4.99)]);
  r = await c.pcCheck(false, T + 3 * 3600e3);
  assert.strictEqual(r.count, 1); assert.strictEqual(notes.length, 0); ok("3 h later: flagged, still no pop-up (email + banner instead)");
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

  console.log("4. Direct rules (drift page) and the tracker rows");
  const D = (rows) => c0.pcCompare(c0.pcRows(csv(rows)), {}, {}, "2026-12-01");
  let d = D([row(2001, "Under", "Near Mint Holofoil", 10, 2, 12.49, "S", 11.25)]);
  assert.strictEqual(d.undercut.length, 1); assert.strictEqual(d.undercut[0].target, 11.24); assert.strictEqual(d.undercut[0].usd, 24.98); ok("undercut: next update 1 cent under ($11.24), $ listed at stake");
  d = D([row(2002, "Floor", "Near Mint", 10, 1, 12.49, "S", 10.15)]);
  assert.strictEqual(d.undercut.length, 0); ok("Direct Low under the follow floor (market x1.02, AE70): not flagged");
  d = D([row(2007, "Floor ok", "Near Mint", 10, 1, 12.49, "S", 10.4)]);
  assert.strictEqual(d.undercut.length, 1); assert.strictEqual(d.undercut[0].target, 10.39); ok("1 cent under $10.40 = $10.39, over market x1.02: flagged");
  d = D([row(2003, "Cheap", "Near Mint", 2.2, 1, 2.99, "S", 2.5)]);
  assert.strictEqual(d.undercut.length, 0); ok("market under $2.50: Direct rules don't apply");
  d = D([row(2004, "Room", "Lightly Played", 10, 3, 10.99, "S", 13.5)]);
  assert.strictEqual(d.left.length, 1); assert.strictEqual(d.left[0].target, 13.49); assert.strictEqual(d.left[0].usd, 7.5); ok("room to raise: 1 cent under the next seller, $ gain x copies");
  d = D([row(2005, "Cap", "Near Mint", 4, 1, 6.99, "S", 30)]);
  assert.strictEqual(d.left[0].target, 8); ok("raise capped at market x1.5 + $2");
  d = D([row(2006, "Mine", "Near Mint", 10, 1, 11.99, "S", 11.99)]);
  assert.strictEqual(d.undercut.length + d.left.length, 0); ok("Direct Low is your own price: nothing to do");
  assert.strictEqual(d.alarm, undefined); ok("no alarm in the extension: the tracker decides");
  const rs = c0.pcRows(csv([row(2301, "X".repeat(300), "Near Mint", 7, 2, 7.49, "S", 7.25)]));
  const tr = c0.pcTrackerRows(rs, { "2301": [7.49, 6.5, "2026-11-20"] });
  assert.strictEqual(JSON.stringify(tr[0].slice(0, 8)), JSON.stringify(["2301", 2, 7.49, 7, 7.25, 0, 6.5, "2026-11-20"])); assert.strictEqual(tr[0][8].length, 120);
  ok("tracker row: sku, qty, price, market, Direct Low, low, market then, since; long text capped");
  assert.strictEqual(c0.pcTrackerRows(rs, {})[0][6], 0); ok("no base yet: market then 0");
  assert.strictEqual(tr[0][12], "Pokemon"); assert.strictEqual(tr[0][13], "Rare"); assert.strictEqual(tr[0].length, 14); ok("product line and rarity ride along");
  console.log(n + " checks passed");
}
main().catch((e) => { console.error(e); process.exit(1); });

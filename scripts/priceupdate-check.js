// Price update, phase 2 (apply on TCGplayer): the Price update page end to end against a mock Seller Portal in headless
// Chromium. Run: node scripts/priceupdate-check.js (needs playwright, jquery 1.x and papaparse 4.x installed; checks.yml does it).
// The mock follows Derek's two captures (2026-12-19: a 2-card and a 10,341-card Import to Staged + Move to Live) and TCGplayer's
// main-built.31401.js: initializeexportcsv -> uploadexportcsv (750 a batch) -> finalizeexportcsv, rollbackexportcsv,
// movetolive (scope 3), custom "C-" listings silently not counted, "<id> does not match product details" refused alone.
// The page runs with a stand-in for the chrome.* calls it uses (storage, tabs, scripting); scripting runs the injected
// function in the mock Pricing tab, like world MAIN.
const assert = require("assert"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const EXT = path.join(__dirname, "..", "extension", "pricing");
const PU = require(path.join(EXT, "update-core.js"));
const need = (m) => { try { return require.resolve(m); } catch (_) { return require.resolve(m, { paths: [process.cwd(), "/tmp/pu/nm"] }); } };
const JQ = fs.readFileSync(path.join(path.dirname(need("jquery/package.json")), "dist", "jquery.min.js"), "utf8");
const PAPA = fs.readFileSync(path.join(path.dirname(need("papaparse/package.json")), "papaparse.min.js"), "utf8");
const ORIGIN = "https://cardcomp.test";
let n = 0; const ok = (m) => { n++; console.log("  ok " + m); };

// ---- mock Seller Portal ----
const card = (sku, name, price, qty) => [String(sku), "Pokemon", "Base Set", name, "", "1/102", "Rare", "Near Mint", "10.00", "", "", "9.00", String(qty == null ? 1 : qty), "", price.toFixed(2), ""];
const photo = (r) => { r[15] = "https://static.tcgplayer.com/0000-photo"; return r; };
function freshLive() {
  return [card(5001, "Alpha", 10), card(5002, "Beta", 4), card(5003, "Gamma", 2), card(5004, "Delta (big move)", 40), card(5005, "Epsilon", 8),
    card("C-77", "Custom Zeta", 20), card(5007, "Eta (refused)", 3), card(5008, "Theta (unchanged)", 5), photo(card(5009, "Iota Chinese (photo)", 30))];
}
// the Pull Sheet's answer: [sku, new, current, route, why]
const SHEET = [["5001", 11, 10, "priced", "market +3%"], ["5002", 3.5, 4, "priced", "market"], ["5003", 2.2, 2, "priced", "market"],
  ["5004", 25, 40, "priced", "market"], ["5005", 8.5, 8, "priced", "market"], ["C-77", 22, 20, "priced", "market"],
  ["5007", 3.3, 3, "priced", "market"], ["5008", 5, 5, "priced", "market"], ["5009", 33, 30, "custom", "photo listing: your price kept x1.10"]];
let M;
// Intake (section 8): a made-up Scan & Identify batch, the export's columns as in Derek's capture of batch 81
const INTAKE_CSV = "Card Name,Card #,Condition,Printing,Language,Rarity,Listing Price,Qty,Import Sequence,Bin,Set Name,TCGplayer ID\r\n" +
  "Alpha,26/112,Damaged,Reverse Holofoil,English,Rare,6.71,1,1,Bin3,Set A,1001\r\n" +
  "Beta (Cosmos Holo),20/149,Damaged,Holofoil,English,Promo,6.20,1,2,Bin3,Blister Exclusives,1002\r\n" +
  "Gamma,063/102,Heavily Played,Normal,English,Common,0.69,1,3,Bin2,Set B,1003\r\n" +
  "Delta,7/102,Damaged,1st Edition Holofoil,English,Holo Rare,11.31,1,4,Bin2,Set B,1004\r\n" +
  "Gamma,063/102,Heavily Played,Normal,English,Common,0.69,1,5,Bin2,Set B,1003\r\n" +
  "\"Epsilon, the \"\"big\"\" one\",100/108,Damaged,Holofoil,English,Ultra Rare,35.90,1,6,Bin2,Set C,1006\r\n";
let QL = [], PICS = [], QL_UNID = 1, QL_401 = false, QL_TWO = false;
// one button (section 11): Scan & Identify's own list of the batch's scans, and its push to Staged
let QLP = {};
// conditions (2027-01-01): QLP.cond = { seq: condition } is what the mock Scan & Identify holds after a change; a changed scan gets another TCGplayer Id
const CONDS5 = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];
const csvNow = () => INTAKE_CSV.split("\r\n").map((l) => { const m = l.match(/^(.*),(Near Mint|Lightly Played|Moderately Played|Heavily Played|Damaged),(.*,1,(\d+),Bin\d,[^,]+,)(\d+)$/); const c = m && QLP.cond && QLP.cond[m[4]];
  return c ? m[1] + "," + c + "," + m[3] + (Number(m[5]) + 10000 * (CONDS5.indexOf(c) + 1)) : l; }).join("\r\n");
const scanItems = () => csvNow().trim().split("\r\n").slice(1).map((l) => { const m = l.match(/,1,(\d+),Bin\d,[^,]+,(\d+)$/); const seq = Number(m[1]);
  return { condition: CONDS5.find((c) => l.indexOf("," + c + ",") > 0), productCatalogId: "cat" + (QLP.badCat === seq ? "!" : "") + "AbC" + seq, version: (QLP.ver && QLP.ver[seq]) || 0, batchItemId: 9000 + seq, legacyId: 500 + seq, imageUrl: seq === 6 ? "https://evil.example/x.jpg" : "https://ql-api.tcgplayer.com/images/81001/" + (9000 + seq) + "/thumb.jpg", sequenceId: seq, productConditionId: QLP.changed === seq ? 4242 : Number(m[2]), isPushed: !!QLP.pushed, pushStatus: null, batchPushedAt: null, bin: "Bin2" }; });
function resetMock(o) { M = Object.assign({ live: freshLive(), staged: [], calls: [], sheetCalls: [], refuse: "", short: false, misread: false, failMove: false, extraStaged: false, batches: [], nextId: 900 }, o || {}); }
const toCSV = (rows) => [PU.PU_HEAD].concat(rows).map((r) => r.map((c) => (/[",\r\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join(",")).join("\r\n") + "\r\n";
const WORKER = `onmessage = (e) => { const d = e.data; if (d.message !== "process") return;
  const out = d.content.map((r, i) => { const x = Array.isArray(r.data) ? r.data[0] : r.data; let p = x["TCG Marketplace Price"];
    if (self.MISREAD && i === 0) p = (parseFloat(p) + 1).toFixed(2);
    return JSON.stringify({ Id: String(i + 1), ProductConditionId: x["TCGplayer Id"], CategoryName: x["Product Line"], SetName: x["Set Name"], ProductName: x["Product Name"],
      ConditionName: x["Condition"], AddToQuantity: parseInt(x["Add to Quantity"] || "0", 10) || 0, MyPrice: p, isPriceValid: true }); });
  postMessage({ message: "processdone", content: out }); };`;
const PAGE = `<!doctype html><html><body>Pricing<script src="/mock/jquery.js"></script><script src="/mock/papa.js"></script><script>
  window.config = { "pricing-settings": { type: "Pricing", isSecondChannelEnabled: false, maxProductPrice: 100000 } };
  jQuery.connection = { hub: { id: "conn-1", start() { return jQuery.Deferred().resolve().promise(); }, stop() {} }, pricingHub: { client: {} } };
</script></body></html>`;

function rowsOf(body) {
  const q = new URLSearchParams(body), rows = {};
  for (const [k, v] of q) { const m = /^data\[(\d+)\]\[(\w+)\]$/.exec(k); if (m) (rows[m[1]] = rows[m[1]] || {})[m[2]] = v; }
  return { q, rows: Object.values(rows) };
}
async function portal(route) {
  const req = route.request(), u = new URL(req.url()), p = u.pathname.toLowerCase();
  const cors = { "access-control-allow-origin": ORIGIN, "access-control-allow-credentials": "true" };
  const json = (o) => route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(o) });
  if (req.method() === "GET") {
    if (p === "/admin/pricing/downloadmyexportcsv" && M.lagMove && M.lag-- <= 0) { M.lagMove(); M.lagMove = null; }
    if (p === "/admin/pricing/downloadmyexportcsv") return route.fulfill({ status: 200, contentType: "text/csv", headers: cors, body: toCSV(M.live) });
    if (p === "/admin/pricing/downloadstagedinventoryexportcsv" && QLP.land && QLP.lag-- <= 0) { QLP.land(); QLP.land = null; }
    if (p === "/admin/pricing/downloadstagedinventoryexportcsv") return route.fulfill({ status: 200, contentType: "text/csv", headers: cors, body: toCSV(M.staged) });
    if (p === "/admin/pricing") return route.fulfill({ status: 200, contentType: "text/html", body: PAGE });
    if (p === "/mock/jquery.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: JQ });
    if (p === "/mock/papa.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: PAPA });
    if (p === "/admin/scripts/pricing/pricing-web-worker.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: (M.misread ? "self.MISREAD = true;\n" : "") + WORKER });
    return route.fulfill({ status: 404, body: "" });
  }
  const { q, rows } = rowsOf(req.postData() || "");
  M.calls.push(p.split("/").pop()); (M.seq = M.seq || []).push(p.split("/").pop());
  if (p === "/admin/pricing/initializeexportcsv") { M.up = { id: ++M.nextId, rows: [] }; return json({ StagedPricingUploadId: M.up.id }); }
  if (p === "/admin/pricing/uploadexportcsv") {
    assert.strictEqual(q.get("stagedPricingUploadId"), String(M.up.id));
    let count = 0; const msgs = []; M.batches.push(rows.length);
    for (const r of rows) {
      if (/^C-/.test(r.ProductConditionId)) continue;                       // the real import skips custom listings silently
      if (r.ProductConditionId === M.refuse) { msgs.push(r.ProductConditionId + " does not match product details"); continue; }
      M.up.rows.push(r); count++;
    }
    if (M.short) count--;
    return json({ Success: true, Messages: msgs, StagedPricingUploadId: M.up.id, SuccessfulProductCount: count, DecommissionedProductErrors: [] });
  }
  if (p === "/admin/pricing/clearstagedinventory") {
    assert.strictEqual(q.get("type"), "Pricing");
    if (M.failClear) { if (M.clearThenFail) M.staged = []; return route.fulfill({ status: 500, headers: cors, body: "" }); }
    M.staged = []; return route.fulfill({ status: 200, headers: cors, body: "" });
  }
  if (p === "/admin/pricing/finalizeexportcsv") {
    M.staged = M.up.rows.map((r) => {
      const l = M.live.find((x) => x[0] === r.ProductConditionId) || (M.cat || []).find((x) => x[0] === r.ProductConditionId); const c = l.slice();
      c[14] = Number(r.MyPrice).toFixed(2); if (Number(r.AddToQuantity) > 0) c[13] = String(r.AddToQuantity); return c; });
    if (M.extraStaged) M.staged.push(card(6001, "Not in the update", 1));
    return json({ success: true });
  }
  if (p === "/admin/pricing/rollbackexportcsv") { M.up.rows = []; M.staged = []; return json({}); }
  if (p === "/admin/pricing/movetolive") {
    assert.strictEqual(q.get("scope"), "3"); assert.strictEqual(q.get("stagedPricingUploadId"), String(M.up.id)); assert.strictEqual(q.get("connectionId"), "conn-1");
    if (M.failMove) return route.fulfill({ status: 500, headers: cors, body: "boom" });
    if (M.dropMove === "lost") return route.abort();   // no answer at all, and it did not move
    // "moved": it does move, the answer is lost (falls through, aborted below)
    const st = M.staged.slice(), go = () => st.forEach((s) => {   // intake adds copies (new cards join Live)
      const l = M.live.find((x) => x[0] === s[0]), add = parseInt(s[13], 10) || 0;
      if (!l) { const c = s.slice(); c[12] = String(add); c[13] = ""; M.live.push(c); return; }
      l[14] = s[14]; if (add) l[12] = String((parseInt(l[12], 10) || 0) + add); });
    if (M.lag) M.lagMove = go; else go();
    const upd = M.staged.map((s) => { return { ProductConditionId: Number(s[0]), ProductName: s[3], ChannelName: "Marketplace" }; });
    M.staged = [];
    if (M.dropMove === "moved") return route.abort();
    return json({ Success: [], Warning: [], Error: [], Update: upd });
  }
  return route.fulfill({ status: 404, body: "" });
}

// ---- the page, with a stand-in for chrome.* ----
const CHROME = `(() => {
  // kept in sessionStorage so it outlives a reload, like chrome.storage
  const store = new Proxy(JSON.parse(sessionStorage.getItem("__cs") || "{}"), { set(t, k, v) { t[k] = v; sessionStorage.setItem("__cs", JSON.stringify(t)); return true; } });
  const listeners = [], changed = [];
  window.chrome = {
    // the worker's read of Live for the pricing rules: __pcRun (session) is its answer, default "read long ago" so any list is newer
    runtime: { lastError: undefined, sendMessage(m, cb) { if (m.type === "cardcomp-pf-get") { const a = JSON.parse(sessionStorage.getItem("__pfAsk") || "[]"); a.push(m); sessionStorage.setItem("__pfAsk", JSON.stringify(a)); setTimeout(() => cb && cb((JSON.parse(sessionStorage.getItem("__pf") || "{}"))[m.sku] || { errs: ["no answer"] }), 20); return; }
      const n = JSON.parse(sessionStorage.getItem("__pcAsk") || "[]"); n.push(m); sessionStorage.setItem("__pcAsk", JSON.stringify(n));
      setTimeout(() => cb && cb(JSON.parse(sessionStorage.getItem("__pcRun") || '{"ok":true,"wrote":true,"at":"2026-12-01T00:00:00.000Z"}')), 20); } },
    storage: { local: {
      get(k, cb) { const o = {}; [].concat(k).forEach((x) => { if (x in store) o[x] = JSON.parse(JSON.stringify(store[x])); }); cb(o); },
      set(o, cb) { const c = JSON.parse(JSON.stringify(o)), ch = {}; Object.keys(c).forEach((k) => { store[k] = c[k]; ch[k] = { newValue: c[k] }; }); cb && cb(); changed.forEach((f) => f(ch, "local")); },
      remove(k, cb) { [].concat(k).forEach((x) => { delete store[x]; }); sessionStorage.setItem("__cs", JSON.stringify(store)); cb && cb(); } },
      onChanged: { addListener(f) { changed.push(f); } } },
    tabs: {
      create(opts, cb) { window.__openTab(opts.url).then((id) => { cb({ id }); setTimeout(() => listeners.slice().forEach((f) => f(id, { status: "complete" }, { id, url: opts.url })), 50); }); },
      remove(id, cb) { if (id === "self") { sessionStorage.setItem("__closedSelf", "1"); return cb && cb(); } window.__closeTab(id).then(() => cb && cb()); },
      get(id, cb) { window.__hasTab(id).then((x) => cb(x ? { id } : undefined)); },
      getCurrent(cb) { cb({ id: "self" }); },
      onUpdated: { addListener(f) { listeners.push(f); }, removeListener(f) { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); } } },
    scripting: { executeScript(o) { if (o.world !== "MAIN") throw new Error("not MAIN"); return window.__exec(o.target.tabId, o.func.toString(), o.args).then((result) => [{ result }]); } }
  };
  window.__store = store;
  window.__puCurveWait = window.__puCurveWait || [150, 8];
  // one workflow shows at a time and steps fold; the tests of the runs need everything in reach (section 13 looks at the page as he sees it)
  if (!sessionStorage.getItem("__folded")) document.addEventListener("DOMContentLoaded", () => { const st = document.createElement("style"); st.textContent =
    "#curve, #full, #autos { display: block !important; } #full .step.folded > :not(.sh):not([hidden]) { display: revert !important; }"; document.head.append(st); });
})();`;

let APPR = null;   // approved.json as the private repo would answer it
const LA0 = () => ({ low: { 1: 120, 5: 110, 25: 110, 75: 104 }, beat: { 1: 120, 5: 105, 25: 105, 75: 100 }, none: { 1: 120, 5: 105, 25: 105, 75: 100 } });
const laF = (f) => { const j = { v: 1, base: LA0(), typed: LA0() }; if (f) f(j.typed, j); return j; };   // made-up numbers
let CURVE = null, LIST = { v: laF(), sha: "a" }; let NUMS = null;  // price-curve/curve.json, the same way
async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(process.env.SHOT ? { deviceScaleFactor: 2, viewport: { width: 1100, height: 900 } } : {});   // SHOT=<file>: a picture of the Intake page after a send
  const tabs = {}; let tabN = 0;
  await ctx.route("https://store.tcgplayer.com/**", portal);
  await ctx.route("https://script.google.com/**", async (route) => {   // the Pull Sheet web app: logs what went live
    const b = JSON.parse(route.request().postData() || "{}"); M.sheetCalls.push(b);
    const sj = (o) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": ORIGIN, "access-control-allow-credentials": "true" }, body: JSON.stringify(o) });
    if (b.op === "propose" && M.propose) return sj(M.propose);
    if (b.op === "applied" && M.busyApplied) { M.busyApplied--; return sj({ ok: false, why: "the Pull Sheet is still busy after 2.5 minutes (another run is going). Nothing was changed: wait a minute, then press the button again" }); }
    if (b.op === "batchcheck") return sj({ ok: true, total: 6, flags: [{ seq: 6, why: "high value" }, ...(M.mix2 ? [{ seq: 1, why: "MIX-UP: 1st Edition: check the stamp is there; also printed in Base Set 2: check the set symbol", mix: "1st Edition: check the stamp is there; also printed in Base Set 2: check the set symbol", mk: [["first", ""], ["set", "Base Set = no symbol; also in Base Set 2"]] }] : []), { seq: 4, why: "MIX-UP: 1st Edition: check the stamp is there; also printed in Base Set 2: check the set symbol | high value", mix: "1st Edition: check the stamp is there; also printed in Base Set 2: check the set symbol", rest: "high value", mk: [["first", ""], ["set", "Base Set = no symbol; also in Base Set 2"]] }, { seq: 2, why: "special set (Blister Exclusives)" }] });
    if (b.op === "stagedsave") { const rs = b.csv.trim().split("\r\n").slice(1); return sj(M.stWhy ? { ok: false, why: M.stWhy } : { ok: true, rows: rs.length, copies: 5, idsOff: 0, batch: b.batch || "", note: M.stNote || "" }); }
    // the sheet's send marks, as inSent_ / stUpload_ keep them: moving before the move, live after, never handed over twice
    if (b.op === "intakesent") {
      (M.seq = M.seq || []).push("sheet:" + b.state);
      if (M.failMark || b.print !== "4.40.test") return sj({ ok: false, why: "busy" });
      if (b.state === "moving") { if (M.sent === "live") return sj({ ok: false, why: "this batch already went to Live" });
        assert(Array.isArray(b.live) && b.live.length && b.live.every((r) => r.length === 4 && Number.isInteger(r[1]) && Number.isInteger(r[2]) && Number.isInteger(r[3]) && r[3] > 0), "moving carries Live before + copies"); M.mvLive = b.live; M.sent = "moving"; }
      else if (M.sent !== "moving") return sj({ ok: false, why: "no Send was started for this batch" });
      else if (b.state === "notlive") {
        if (M.early) return sj({ ok: false, waitMin: 7, why: "too early to tell: Live can take minutes to show a move. Try again in 7 minutes." });
        const cur = {}; (b.now || []).forEach((r) => { cur[r[0]] = r[1]; });
        if (!Array.isArray(b.now) || !b.now.every((r) => r.length === 2 && M.mvLive.some((m) => m[0] === r[0])) || !Array.isArray(b.staged) || !b.staged.every((r) => r.length === 3 && Number.isInteger(r[1]) && Number.isInteger(r[2]))) return sj({ ok: false, why: "the page didn't say what Live and Staged hold now" });
        M.nlStaged = b.staged;
        if (M.mvLive.some((r) => (cur[r[0]] || 0) > r[1])) { M.sent = "live"; return sj({ ok: false, went: true, why: "Live shows more copies than before the Send, so the batch DID go Live. It is marked as Live and will not be sent again." }); }
        M.sent = "notlive";
      } else M.sent = b.state;
      return sj({ ok: true, state: b.state });
    }
    if (b.op === "intakeupload" && M.sent === "live") return sj({ ok: false, sent: true, moving: false, print: "4.40.test", why: "not handed over: exactly these cards and copies already went to Live on Dec 21, 3:05 PM (batch 82). Sending them again would list cards you don't have." });
    if (b.op === "intakeupload" && M.sent === "moving") return sj({ ok: false, sent: true, moving: true, print: "4.40.test", ids: M.mvLive.map((r) => r[0]), why: "not handed over: a Send of exactly these cards started at Dec 21, 3:05 PM and never reported back, so they may already be Live." });
    if (b.op === "intakeupload" && M.noPrint) return sj({ ok: true, tab: "Upload batch 82", head: PU.PU_HEAD, rows: M.upRows });
    if (b.op === "intakecosts") { (M.seq = M.seq || []).push("costs"); return sj(M.costsWhy ? { ok: false, why: M.costsWhy } : { ok: true, costs: "Costs: Matched now: 3 card(s), $12.00 of cost. Left blank: 2 (Cost Review tab). <b>x</b>" }); }
    if (b.op === "intakewhere") { while (M.whereHold) await new Promise((r) => setTimeout(r, 50)); return sj(M.where ? M.where(b) : { ok: false, why: "unknown request" }); }
    if (b.op === "intakerun") return sj(M.run ? M.run(b) : { ok: false, why: "unknown request" });
    if (b.op === "intakeupload") return sj({ ok: true, tab: "Upload batch 82", head: PU.PU_HEAD, rows: M.upRows, print: "4.40.test", batch: "82" });
    if (b.op === "batchsave" && b.push && M.pushWhy) return sj({ ok: false, why: M.pushWhy });
    if (b.op === "batchsave") return sj({ ok: true, pushOk: b.push === true && !M.oldScript ? true : undefined, rows: 6, kept: Object.keys(b.bins || {}).length, left: 2 - Object.keys(b.bins || {}).length, backedUp: 3, moved: b.b3top === true && !M.noTop ? Object.keys(b.bins || {}).length : undefined });
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": ORIGIN, "access-control-allow-credentials": "true" }, body: JSON.stringify({ ok: true, logged: "Logged on \"Price Log\" (+" + (b.done || []).length + " rows)." }) });
  });
  await ctx.route("https://api.github.com/**", async (route) => {   // the reviewed prices (private repo)
    const rq = route.request(), h = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (rq.method() === "OPTIONS") return route.fulfill({ status: 200, headers: h, body: "" });
    if (/\/price-curve\/list-at\.json/.test(rq.url())) {   // the List at table: { v, sha }, or { fail }
      const put = rq.method() === "PUT", sj = (status, o) => route.fulfill({ status, contentType: "application/json", headers: h, body: JSON.stringify(o) });
      if (LIST.fail) return sj(500, {});
      if (!put) return sj(200, { content: Buffer.from(typeof LIST.v === "string" ? LIST.v : JSON.stringify(LIST.v)).toString("base64").replace(/(.{20})/g, "$1\n"), sha: LIST.sha });
      const b = JSON.parse(rq.postData()); M.listPuts = (M.listPuts || []).concat(b);
      if ((b.sha || "") !== LIST.sha) return sj(409, {});
      LIST = { v: JSON.parse(Buffer.from(b.content, "base64").toString()), sha: "s" + M.listPuts.length }; if (CURVE && !CURVE.stale) CURVE.list = { base: LIST.v.base, typed: LIST.v.typed };
      return sj(200, { content: { sha: LIST.sha } });
    }
    if (/\/price-curve\/curve\.json/.test(rq.url())) {
      M.ghCurve = (M.ghCurve || []).concat(rq.method() + " " + rq.url());
      if (CURVE && CURVE.next && CURVE.seen++) CURVE.list = CURVE.next;   // the first look finds the old list, the next one the new
      return CURVE && !CURVE.fail ? route.fulfill({ status: 200, contentType: "application/json", headers: h, body: JSON.stringify(CURVE) }) : route.fulfill({ status: CURVE ? 500 : 404, headers: h, body: "{}" });
    }
    { const nb = /\/(cohorts\/pids|price-curve\/console|cohorts\/cohorts)\.json/.exec(rq.url());   // what the numbers beside a card need
      if (nb) return route.fulfill({ status: NUMS ? 200 : 404, contentType: "application/json", headers: h, body: JSON.stringify(NUMS ? NUMS[nb[1]] : {}) }); }
    if (APPR && APPR.hold) await APPR.hold;
    M.gh = (M.gh || []).concat(rq.method() + " " + rq.url() + " " + (rq.headers().authorization || ""));
    if (!APPR || APPR.fail) return route.fulfill({ status: APPR ? 500 : 404, headers: h, body: "{}" });
    return route.fulfill({ status: 200, contentType: "application/json", headers: h, body: JSON.stringify(APPR) });
  });
  await ctx.route("https://sellerportal.tcgplayer.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Scan & Identify</title>" }));
  const PNG1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  await ctx.route("https://product-images.tcgplayer.com/**", (route) => { PICS.push(route.request().url()); return /\/506\.jpg$/.test(route.request().url()) ? route.fulfill({ status: 403, body: "" }) : route.fulfill({ status: 200, contentType: "image/png", body: PNG1 }); });
  await ctx.route("https://ql-api.tcgplayer.com/**", (route) => {
    const req = route.request(), u = new URL(req.url());
    if (u.pathname.startsWith("/images/")) { PICS.push(req.url()); const h = { "access-control-allow-origin": req.headers().origin || "*", "access-control-allow-credentials": "true" };
      return /\/9005\//.test(u.pathname) ? route.fulfill({ status: 401, headers: h, body: "" }) : route.fulfill({ status: 200, contentType: "image/png", headers: h, body: PNG1 }); }
    const cors = { "access-control-allow-origin": "https://sellerportal.tcgplayer.com", "access-control-allow-credentials": "true",
      "access-control-allow-headers": "Authorization, Cache-Control, Content-Type", "access-control-allow-methods": "POST,GET,OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors, body: "" });
    QL.push(req.method() + " " + u.pathname);
    if (QL_401) return route.fulfill({ status: 401, headers: cors, body: "" });
    const js = (o) => route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(o) });
    if (u.pathname === "/search/batch/summaries") return js({ batchSummaries: [{ id: 81001, name: "PKM-TEST", createdAt: "2026-12-21T05:32:34Z", totalItemCount: 7, unidentifiedItemsCount: QL_UNID, totalPrice: 61.5 }].concat(QL_TWO ? [{ id: 81002, name: "PKM-OTHER", createdAt: "2026-12-21T06:32:34Z", totalItemCount: 6, unidentifiedItemsCount: 0, totalPrice: 61.5 }] : []) });
    if (u.pathname === "/batch/81001" || u.pathname === "/batch/81002") return js({ id: Number(u.pathname.slice(7)), unidentifiedCount: u.pathname === "/batch/81002" ? 0 : QL_UNID, identifiedCount: 6 });
    if (u.pathname === "/search/batch/81001/matched-items/export" || u.pathname === "/search/batch/81002/matched-items/export") return route.fulfill({ status: 200, contentType: "text/csv", headers: cors, body: (M.mixed ? csvNow().replace(",1,3,Bin2,", ",1,3,Bin1,") : csvNow()).replace("Alpha,26/112,", M.ren || "Alpha,26/112,") });
    if (u.pathname === "/search/batch/81001/matched-items") { const b = JSON.parse(req.postData()), all = scanItems(), per = QLP.per || 100;
      return js({ page: b.page, results: all.slice((b.page - 1) * per, b.page * per), totalResults: all.length }); }
    if (u.pathname === "/batch/81001/update-items-with-version") {
      const b = JSON.parse(req.postData()); (QLP.conds = QLP.conds || []).push(b);
      if (QLP.condOne && b.updates.length > 1) return route.fulfill({ status: 400, headers: cors, body: "" });
      if (QLP.cond500) return route.fulfill({ status: 500, headers: cors, body: "" });   // a server that takes one scan a call
      const now = scanItems(), good = [], bad = [];
      for (const x of b.updates) { const it = now.find((i) => i.batchItemId === x.batchItemId);
        if (!it || it.version !== x.version || it.condition !== x.prevCondition || it.productCatalogId !== x.productCatalogId || QLP.condFail === it.sequenceId) { bad.push({ batchItemId: x.batchItemId }); continue; }
        if (!QLP.condLost) { (QLP.cond = QLP.cond || {})[it.sequenceId] = x.condition; (QLP.ver = QLP.ver || {})[it.sequenceId] = it.version + 1; }
        good.push({ batchItemId: x.batchItemId, productCatalogId: x.productCatalogId, condition: x.condition, pricing: 1.23, version: it.version + 1 }); }
      return js({ successful: good, failed: bad, totalPrice: 9.99 });
    }
    if (u.pathname === "/batch/81001/push/presale-summary") return js({ totalBatchItems: 6, presaleEnabled: false, presaleBatchItems: QLP.presale || 0 });
    if (u.pathname === "/batch/81001/push/staged") {
      const b = JSON.parse(req.postData()); (QLP.pushes = QLP.pushes || []).push(b);
      if (QLP.fail) return route.fulfill({ status: 500, headers: cors, body: "" });
      // Staged gets the pushed scans: copies per TCGplayer Id at the scan's listing price
      const by = {}; scanItems().filter((x) => b.batchItemIds.indexOf(x.batchItemId) >= 0 && !(QLP.drop === x.sequenceId)).forEach((x) => { const k = QLP.swap && x.sequenceId === 4 ? 4999 : x.productConditionId; by[k] = (by[k] || 0) + 1; });
      const land = () => { M.staged = M.staged.concat(Object.keys(by).map((id) => { const r = card(id, "Card " + id, 1.5, 0); r[13] = String(by[id]); return r; })); };
      if (QLP.lag) QLP.land = land; else land();
      QLP.polls = 0; if (QLP.lost) return route.abort();
      return js({ batchPushId: 777 });
    }
    if (u.pathname === "/batch/81001/push/777") { const n = (QLP.pushes[0].batchItemIds || []).length; QLP.polls++;
      if (QLP.polls < 2) return js({ pushComplete: false, liveCount: 0, stagedCount: 0, itemsMissingPrices: [], itemsWithErrors: [] });
      return js({ pushComplete: true, liveCount: QLP.live || 0, stagedCount: QLP.drop ? n - 1 : n, itemsMissingPrices: [], itemsWithErrors: QLP.drop ? [{ batchItemId: 9000 + QLP.drop }] : [] }); }
    return route.fulfill({ status: 404, headers: cors, body: "" });
  });
  await ctx.route(ORIGIN + "/**", (route) => {
    const pn = new URL(route.request().url()).pathname;
    const f = path.join(/^\/ui\//.test(pn) ? path.join(EXT, "..", "ui") : EXT, path.basename(pn));   // /ui/ = the shared look (extension/ui)
    const type = f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : f.endsWith(".woff2") ? "font/woff2" : "text/javascript";
    return fs.existsSync(f) ? route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(f) }) : route.fulfill({ status: 404, body: "" });
  });
  await ctx.exposeFunction("__openTab", async (url) => { const pg = await ctx.newPage(); await pg.goto(url); const id = ++tabN; tabs[id] = pg; return id; });
  await ctx.exposeFunction("__closeTab", async (id) => { if (tabs[id]) { await tabs[id].close(); delete tabs[id]; } });
  await ctx.exposeFunction("__hasTab", async (id) => !!tabs[id]);
  await ctx.exposeFunction("__exec", async (id, src, args) => tabs[id].evaluate("(" + src + ").apply(null, " + JSON.stringify(args) + ")"));
  await ctx.addInitScript(CHROME);
  await ctx.addInitScript("window.__puLiveWait = [100, 1, 200]; window.__inPushGap = 60; window.__inCondWait = 1; window.__inCondGap = 60;");
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { console.error("page error:", e.message); process.exitCode = 1; });

  async function open(o, sheet, at) {
    resetMock(o);
    await page.goto(ORIGIN + "/update.html");
    await page.evaluate(({ text, sheet, at }) => {
      window.__store.puUrl = "https://script.google.com/macros/s/AKfycbx_abcdefghijklmnopqrstuvwxyz0123/exec"; window.__store.puKey = "k".repeat(40);
      localStorage.removeItem("puUndo"); localStorage.removeItem("puPend"); localStorage.removeItem("puPick");
      localStorage.setItem("puLast", JSON.stringify({ at: at || new Date().toISOString(), text, resp: { ok: true, sheet: "Pull Sheet", rows: sheet } }));
    }, { text: toCSV(M.live), sheet: sheet || SHEET, at });
    await page.reload();
    await page.waitForSelector("#apply:not([hidden])", { state: "attached" });
  }
  const press = async (sel) => { await page.$eval("#alog", (e) => e.replaceChildren()); await page.click(sel); };
  const logText = () => page.$eval("#alog", (e) => e.textContent);
  const waitLog = (rx, ms) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("alog").textContent), rx.source, { timeout: ms || 40000 });
  const writes = () => M.calls.filter((c) => c !== "rollbackexportcsv");
  const price = (sku) => Number(M.live.find((r) => r[0] === sku)[14]);

  console.log("1. what goes: changes only, big moves held until ticked, custom listings left out");
  await open();
  const aplan = () => page.$eval("#apply", (e) => e.querySelector("#aplan").textContent + " | " + e.querySelector("#asend").textContent);
  const plan = await aplan();
  assert(/^Apply sends 5 price changes: 4 up \(\+\$2\.00\), 1 down \(-\$0\.50\)/.test(plan), plan); assert(/5 as your sheet priced them/.test(plan), plan);
  assert(/Not sent: 1 keep today's price \(1 held back/.test(plan), plan); assert(/1 photo listing\(s\), never sent/.test(plan), plan); assert(/1 custom listing\(s\).*Custom Zeta \$22\.00/.test(plan), plan);
  ok("plan: 5 changes (4 up +$2.00, 1 down), the $15 drop held as a big move, the custom listing named, the photo listing left out, the unchanged card not sent");

  console.log("2. check only: TCGplayer's converter reads it, nothing is written");
  await press("#dry"); await waitLog(/Check only: nothing was sent/);
  assert.deepStrictEqual(writes(), []); assert.strictEqual(price("5001"), 10); assert(/reads all \d+ exactly as reviewed/.test(await logText()));
  ok("check only: converter read every price, no POST to TCGplayer, Live unchanged");

  console.log("3. stops before any write");
  await open({ staged: [card(6000, "Someone else's", 1)] });
  await press("#go"); await waitLog(/Staged already holds 1 card/);
  assert.deepStrictEqual(writes(), []); ok("Staged not empty: stops, nothing written");
  await open({ misread: true });
  await press("#go"); await waitLog(/read the file differently/);
  assert.deepStrictEqual(writes(), []); ok("TCGplayer's converter reads another price than reviewed: stops, nothing written");
  await open();
  await page.click("#go"); await page.waitForTimeout(1200); await press("#go"); await waitLog(/Cancelled/);
  await page.waitForTimeout(5500); assert.deepStrictEqual(writes(), []); ok("a second tap in the countdown cancels: nothing written");

  console.log("4. apply: stage, check Staged, Move to Live, check Live");
  await open({ refuse: "5007" });
  M.live.find((r) => r[0] === "5002")[14] = "4.25";   // Derek changed Beta by hand after the review
  await press("#go"); await waitLog(/prices took|new prices are Live|Stopped/, 60000);
  const L4 = await logText();
  assert(/1 card\(s\) skipped: their Live price changed.*Beta now \$4\.25/.test(L4), L4);
  assert(/1 card\(s\) TCGplayer refused.*Eta \(refused\)/.test(L4), L4);
  assert(/Done: all 3 new prices are Live/.test(L4), L4);
  assert.deepStrictEqual([price("5001"), price("5002"), price("5003"), price("5004"), price("5005"), price("C-77"), price("5007"), price("5008")], [11, 4.25, 2.2, 40, 8.5, 20, 3, 5]);
  assert.deepStrictEqual(M.calls, ["initializeexportcsv", "uploadexportcsv", "finalizeexportcsv", "movetolive"]);
  if (process.env.PU_SHOT) { await page.setViewportSize({ width: 1100, height: 900 }); await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: process.env.PU_SHOT, fullPage: true }); }
  assert.strictEqual(price("5009"), 30);
  ok("applied 3: skipped the card changed by hand, held the big move, left the custom and photo listings, the refused card stays; one upload, Move to Live once");
  await waitLog(/Pull Sheet: Logged/, 10000);
  assert.deepStrictEqual(M.sheetCalls.map((c) => [c.op, c.undo, c.done]), [["applied", false, [["5001", 10, 11], ["5003", 2, 2.2], ["5005", 8, 8.5]]]]);
  ok("the Pull Sheet is told only the 3 cards that went live, with old and new prices (Price Log / History)");
  const sc = M.sheetCalls[0];
  assert.deepStrictEqual(sc.holds.map((h) => [h[3], h[4]]), [["big move", "held"]], JSON.stringify(sc.holds));
  assert.deepStrictEqual(sc.run, { skipped: 1, refused: 1, notTaken: 0, held: 1, forced: 0, mine: 0, photo: 1, custom: 1 }, JSON.stringify(sc.run));
  ok("and each hold with what you did with it, plus what the run left out (Price Holds, Price Log note)");
  const undo = await page.evaluate(() => JSON.parse(localStorage.getItem("puUndo")));
  assert.deepStrictEqual(undo.rows.map((r) => r.slice(0, 3)), [["5001", 10, 11], ["5003", 2, 2.2], ["5005", 8, 8.5], ["5007", 3, 3.3]]);
  ok("old prices kept for Put back once the run reached Live (in the page's own storage)");

  console.log("5. put back the old prices");
  M.calls = []; M.live.find((r) => r[0] === "5003")[14] = "2.75";   // changed again by hand: not put back
  await page.waitForSelector("#undo:not([hidden])");
  await press("#undo"); await waitLog(/new prices are Live|prices took|Stopped/, 60000);
  assert.deepStrictEqual([price("5001"), price("5003"), price("5005"), price("5007")], [10, 2.75, 8, 3], await logText());
  assert(/2 card\(s\) skipped/.test(await logText()), await logText());
  ok("undo: old prices back where Live still showed this run's price (a card changed since is left alone)");

  assert.deepStrictEqual(M.sheetCalls.slice(-1).map((c) => [c.op, c.undo, c.done.length]), [["applied", true, 2]]); ok("put back is logged as an undo");
  assert.deepStrictEqual(M.sheetCalls.slice(-1)[0].holds, []); ok("a put back logs no holds");

  console.log("4b. Live shows the move late (Dec 20: 0 of 3,504 right after the move)");
  await open({ lag: 2 });
  await press("#go"); await waitLog(/so far|new prices are Live|Stopped/, 60000);
  await page.waitForSelector("#recheck:not([hidden])", { timeout: 20000 });
  let L4b = await logText();
  assert(/Moved to Live/.test(L4b) && !/Done: all/.test(L4b), L4b);
  assert.deepStrictEqual(M.sheetCalls, []); { const rt = await page.$eval("#recheck", (e) => e.textContent); assert(/Check Live again \(5 not shown yet\)/.test(rt), rt + " | " + await logText()); }
  ok("Live still old after the reads: nothing logged yet, \"Check Live again\" offered");
  await page.click("#recheck"); await waitLog(/new prices are Live|not yet/, 20000);
  await waitLog(/Pull Sheet|didn.t log/, 10000).catch(async () => { throw new Error(await logText()); });
  assert.deepStrictEqual(M.sheetCalls.map((c) => [c.op, c.done.length, c.holds.length, c.run.notTaken]), [["applied", 5, 1, 0]]);
  assert(await page.$eval("#recheck", (e) => e.hidden)); assert.strictEqual(await page.evaluate(() => localStorage.getItem("puPend")), null);
  ok("Check Live again: the Pull Sheet logs them once they show, with the holds; nothing left waiting");
  await page.evaluate(() => localStorage.setItem("puUndo", JSON.stringify({ at: new Date().toISOString(), rows: [["5001", 10, 11, "Alpha"], ["5003", 2, 2.2, "Gamma"]] })));
  await page.reload(); await page.waitForSelector("#recheck:not([hidden])", { timeout: 10000 });
  assert(/\(2 not shown yet\)/.test(await page.$eval("#recheck", (e) => e.textContent)));
  await page.reload(); assert(/\(2 not shown yet\)/.test(await page.$eval("#recheck", (e) => e.textContent)));
  ok("a round from 0.9.52 that was never logged (its undo record) can still be logged with Check Live again, once");

  console.log("5b. held back: the sheet's check rows, raises off your own listing; the circuit breaker");
  const own = card(5101, "Own cheapest", 50); own[11] = "50.00";
  const chk = card(5102, "Check row", 20);
  await open({ live: [own, chk, card(5103, "Plain", 10)] }, [["5101", 52, 50, "priced", "matches cheapest listing $50.00"], ["5102", 21, 20, "priced", "check: lowest listed 3.0x market · matches cheapest listing $60.00"], ["5103", 10.2, 10, "priced", "market"]]);
  let p5 = await aplan();
  assert(/^Apply sends 1 price changes/.test(p5) && /2 held back/.test(p5), p5); ok("a raise that only follows your own cheapest listing, and a \"check:\" row, are held");
  assert.strictEqual(await page.$eval("#chips button.on", (e) => e.dataset.f), "held"); assert.strictEqual(await page.$$eval("#rows tr", (r) => r.length), 2);
  assert(/2 held back for you to decide/.test(await page.$eval("#needs", (e) => e.textContent))); ok("the page opens on Held back and says how many wait for you");
  assert.deepStrictEqual(await page.$$eval("#rows input[type=radio]:checked", (r) => r.map((x) => x.value)), ["keep", "keep"]); ok("each held card starts on Keep");
  await page.click('#rows tr:nth-child(1) input[type=radio][value=sheet]'); await page.click('#rows tr:nth-child(2) input[type=radio][value=sheet]');
  p5 = await aplan(); assert(/^Apply sends 3 price changes/.test(p5) && /2 held back that you chose to send at the sheet's price/.test(p5), p5); ok("choosing Sheet sends them, and the summary says so");
  assert(/All 2 held back cards decided/.test(await page.$eval("#needs", (e) => e.textContent))); ok("the callout counts what's decided");
  await open({ live: [card(5201, "Sold out big drop", 40, 0), card(5202, "In stock big drop", 40, 1)] }, [["5201", 20, 40, "priced", "market"], ["5202", 20, 40, "priced", "market"]]);
  p5 = await aplan(); assert(/^Apply sends 1 price changes/.test(p5) && /1 as your sheet priced them/.test(p5) && /1 held back/.test(p5), p5);
  assert.deepStrictEqual(await page.$$eval("#rows tr", (r) => r.map((x) => x.cells[0].firstChild.textContent)), ["In stock big drop"]); ok("only cards in stock are held: a sold-out one goes as the sheet priced it");

  console.log("5c. your price: typed, checked, far from market needs a yes, survives a reload, sent and logged as yours");
  await open({ live: [own, chk, card(5103, "Plain", 10)] }, [["5101", 52, 50, "priced", "matches cheapest listing $50.00"], ["5102", 21, 20, "priced", "check: lowest listed 3.0x market · matches cheapest listing $60.00"], ["5103", 10.2, 10, "priced", "market"]]);
  await page.click('#rows tr:nth-child(2) input[type=radio][value=mine]');   // Check row (market $10): my price
  const typ = async (sel, v) => { await page.fill(sel, v); await page.$eval(sel, (e) => e.dispatchEvent(new Event("change"))); };
  await page.fill("input.mine", "abc"); assert(/type a price like/.test(await page.$eval("#rows", (e) => e.textContent))); ok("a price that isn't a number is refused on the spot");
  await typ("input.mine", "24.50");
  p5 = await aplan(); assert(/^Apply sends 1 price changes/.test(p5), p5); assert(!/at your price/.test(p5), p5);
  assert(/245% of market \$10\.00: yes, \$24\.50/.test(await page.$eval("#rows", (e) => e.textContent))); ok("over 2x market: not counted until you tick yes");
  await page.click("#rows .msg input[type=checkbox]");
  p5 = await aplan(); assert(/^Apply sends 2 price changes/.test(p5) && /1 at your price/.test(p5), p5); ok("ticked: sent at your price");
  await page.reload(); await page.waitForSelector("#apply:not([hidden])");
  p5 = await aplan(); assert(/1 at your price/.test(p5), p5); assert.strictEqual(await page.$eval("input.mine", (e) => e.value), "24.50"); ok("your choices survive a reload of the page");
  await page.click("#chips button[data-f=changes]");
  await page.click("#rows tr:nth-child(3) a.mylink");                         // Plain: my price on a card that isn't held
  await typ("input.mine[data-sku='5103']", "10");
  p5 = await aplan(); assert(/^Apply sends 1 price changes/.test(p5) && /1 where your price equals today's/.test(p5), p5); ok("your price equal to today's keeps the card");
  await typ("input.mine[data-sku='5103']", "10.80");
  p5 = await aplan(); assert(/^Apply sends 2 price changes/.test(p5) && /2 at your price/.test(p5), p5); ok("my price works on any changing card, not only held ones");
  await press("#go"); await waitLog(/new prices are Live|Stopped/, 60000);
  assert.deepStrictEqual([price("5101"), price("5102"), price("5103")], [50, 24.5, 10.8], await logText());
  await waitLog(/Pull Sheet: Logged/, 10000);
  const c5 = M.sheetCalls[0];
  assert.deepStrictEqual(c5.done, [["5102", 20, 24.5, "y"], ["5103", 10, 10.8, "y"]], JSON.stringify(c5.done));
  assert.deepStrictEqual(c5.holds.map((h) => [h[0], h[2], h[4]]), [["5101", 52, "held"], ["5102", 21, "your price"]], JSON.stringify(c5.holds));
  assert.strictEqual(c5.run.mine, 2);
  ok("sent at your prices; the Pull Sheet is told which prices were yours (\"y\") and the hold's decision \"your price\"");
  console.log("5d. reviewed prices: filled in as yours, on cards the sheet leaves alone too; never replaced by the sheet's");
  const day = new Date().toISOString().slice(0, 10), radios = () => page.$$eval("#rows tr", (r) => r.map((x) => [x.cells[0].firstChild.textContent, (x.querySelector("input[type=radio]:checked") || {}).value || ""]));
  const L5 = () => [card(5301, "Sheet same", 12), card(5302, "Sheet raises", 12), card(5303, "Moved since", 11), card(5304, "Live already", 9), card(5305, "Far off", 12), card(5306, "Plain", 10)];
  const S5 = [["5301", 12, 12, "priced", "market"], ["5302", 12.5, 12, "priced", "market"], ["5303", 11.5, 11, "priced", "market"], ["5304", 9.4, 9, "priced", "market"], ["5305", 12.4, 12, "priced", "market"], ["5306", 10.2, 10, "priced", "market"]];
  const AP = () => ({ v: 1, rows: [["5301", 9.5, 12, day], ["5302", 9.75, 12, day], ["5303", 9, 12, day], ["5304", 9, 12, day], ["5305", 4, 12, day], ["7777", 3, 4, day]] });
  const review = async (a, o, s) => { await open(o || { live: L5() }, s || S5); APPR = a; await page.evaluate(() => { localStorage.removeItem("puAppr"); localStorage.removeItem("puApprNo"); localStorage.removeItem("puPick"); window.name = "k"; }); await page.reload(); await page.waitForSelector("#apply:not([hidden])"); };
  await ctx.addInitScript(() => { if (window.name === "k" && window.__store) window.__store.ghToken = "ghp_test"; });
  await review(AP());
  assert.deepStrictEqual(M.gh, ["GET https://api.github.com/repos/pm-derek/cardcomp-data/contents/price-review/approved.json?ref=main Bearer ghp_test"]);
  let nd = await page.$eval("#reviewed", (e) => e.textContent);
  assert(/3 reviewed prices filled in, 1 far from market: tick yes to send it/.test(nd) && /1 changed price since the review/.test(nd), nd);
  p5 = await aplan(); assert(/^Apply sends 3 price changes/.test(p5) && /1 as your sheet priced them/.test(p5) && /2 at your price \(2 from your review\)/.test(p5) && /3 from a review/.test(p5), p5);
  ok("two go at the reviewed price (one the sheet left alone); far from market waits for a yes; moved and already Live keep today's price");
  await page.click("#chips button[data-f=review]");
  assert.deepStrictEqual((await radios()).sort(), [["Far off", "mine"], ["Live already", "keep"], ["Moved since", "keep"], ["Sheet raises", "mine"], ["Sheet same", "mine"]]); ok("the Reviewed view lists them all with what each is set to");
  if (process.env.SHOT_REVIEW) await page.setViewportSize({ width: 1100, height: 900 }), await page.evaluate(() => scrollTo(0, 0)), await page.screenshot({ path: process.env.SHOT_REVIEW, fullPage: true });
  await page.click("#rows .msg input[type=checkbox]"); assert(await page.$$eval("#rows tr", (r) => r.some((x) => /Far off/.test(x.textContent) && /-\$8\.00/.test(x.cells[3].textContent)))); nd = await aplan(); assert(/^Can't apply.*8%/.test(nd) && /3 at your price/.test(nd), nd);
  await page.click("#rows .msg input[type=checkbox]"); ok("ticking yes moves New and the send list together (here the bigger cut also trips the 8% breaker)");
  await page.click('#rows input[name=pk5302][value=keep]'); await page.reload(); await page.waitForSelector("#apply:not([hidden])");
  p5 = await aplan(); assert(/1 at your price \(1 from your review\)/.test(p5) && /4 from a review/.test(p5), p5); ok("set one to Keep: a reload doesn't fill it in again, and the sheet's price doesn't go either");
  await press("#go"); await waitLog(/new prices are Live|Stopped/, 60000);
  assert.deepStrictEqual(["5301", "5302", "5303", "5304", "5305", "5306"].map(price), [9.5, 12, 11, 9, 12, 10.2], await logText());
  await waitLog(/Pull Sheet: Logged/, 10000);
  assert.deepStrictEqual(M.sheetCalls[0].done.slice().sort(), [["5301", 12, 9.5, "y"], ["5306", 10, 10.2]]); ok("sent, and logged to the Pull Sheet as your price");
  await review(AP()); APPR = { fail: true }; await page.reload(); await page.waitForSelector("#apply:not([hidden])");
  nd = await page.$eval("#reviewed", (e) => e.textContent); assert(/Couldn't read your reviewed prices \(GitHub answered 500\): using the last copy/.test(nd), nd); assert(/2 from your review/.test(await aplan())); ok("GitHub down: the last copy is used and the page says so");
  await review({ v: 1, rows: [["5301", 9.5, 12, day], ["5302", -1, 12, day]] });
  nd = await page.$eval("#reviewed", (e) => e.textContent); assert(/can't be right/.test(nd) && /Apply waits until they are read/.test(nd), nd);
  assert(/Can't apply: your reviewed prices couldn't be read/.test(await aplan())); assert(await page.$eval("#go", (e) => e.disabled)); await page.click("#rvskip"); assert(!(await page.$eval("#go", (e) => e.disabled))); 
  await page.click("#chips button[data-f=changes]"); await page.click("#rows tr:has(input[name=pk5306], a.mylink):last-child a.mylink"); const ty = await page.$eval("input.mine", (e) => e.dataset.sku);
  await typ("input.mine", "10.70"); assert(/1 at your price/.test(await aplan()), await aplan()); await page.click('#rows input[name=pk' + ty + '][value=sheet]'); assert(!/at your price/.test(await aplan())); ok("going on without the list: my price and undoing it still work");
  ok("a list with a bad row: nothing filled in, Apply blocked until read or waved through");
  await review(AP()); APPR = null; await page.reload(); await page.waitForSelector("#apply:not([hidden])");
  assert(/GitHub can't find the list: check the key on the Home page\): using the last copy/.test(await page.$eval("#reviewed", (e) => e.textContent))); ok("GitHub says not found after a list was read (a key without access looks like that): the copy stays and it says so");
  await review(AP());
  APPR = { v: 1, rows: [["5301", 11, 12, day]] }; await press("#go"); await waitLog(/reviewed prices changed since this page read them/);
  assert.deepStrictEqual(writes(), []); assert.strictEqual(await page.$eval("input.mine[data-sku='5301']", (e) => e.value), "11.00"); p5 = await aplan();
  assert(/1 at your price \(1 from your review\)/.test(p5), p5); ok("approvals changed after the page read them: Apply stops, the new price replaces the old one, a withdrawn one is gone");
  await page.click("#chips button[data-f=review]"); await typ("input.mine[data-sku='5301']", "10.50"); APPR = { v: 1, rows: [["5301", 11, 12, day]] };
  await page.reload(); await page.waitForSelector("#apply:not([hidden])"); await page.click("#chips button[data-f=review]");
  assert.strictEqual(await page.$eval("input.mine[data-sku='5301']", (e) => e.value), "10.50"); ok("a price you typed over the reviewed one stays yours");
  await page.click('#rows input[name=pk5301][value=keep]'); await page.evaluate(() => localStorage.removeItem("puPick")); await page.reload(); await page.waitForSelector("#apply:not([hidden])");
  assert(!/at your price/.test(await aplan())); ok("a reviewed price you turned down isn't filled in again next round");
  await review(AP()); await page.click("#chips button[data-f=review]"); await page.click('#rows input[name=pk5302][value=sheet]'); assert(/2 as your sheet priced them/.test(await aplan()));
  await page.evaluate(() => localStorage.removeItem("puPick")); await page.reload(); await page.waitForSelector("#apply:not([hidden])"); p5 = await aplan(); assert(/1 as your sheet priced them/.test(p5) && /1 at your price/.test(p5), p5); ok("Sheet picked but never sent: next round the reviewed card stays at today's price");
  await page.click("#chips button[data-f=review]"); await page.click('#rows input[name=pk5302][value=sheet]'); await press("#go"); await waitLog(/Pull Sheet: Logged/, 60000); assert.strictEqual(price("5302"), 12.5);
  await page.evaluate(() => localStorage.removeItem("puPick")); await page.reload(); await page.waitForSelector("#apply:not([hidden])"); await page.click("#chips button[data-f=review]"); assert(/you chose the sheet's price since/.test(await page.$eval("#rows", (e) => e.textContent))); ok("Sheet picked and sent: the card is the sheet's again, and says so");
  await review(AP()); APPR = { fail: true }; await press("#go"); await waitLog(/couldn't check your reviewed prices again/); assert.deepStrictEqual(writes(), []); ok("the list can't be read again at Apply: stops once and says so");
  await review(AP()); let go; APPR = Object.assign(AP(), { hold: new Promise((r) => { go = r; }) });
  M.propose = { ok: true, sheet: "Pull Sheet", rows: S5.map((r) => r[0] === "5306" ? ["5306", 9.8, 10, "priced", "market"] : r) };
  await page.click("#run"); await page.waitForTimeout(1500);
  assert.deepStrictEqual(await page.$$eval("#go, #dry, #run", (b) => b.map((x) => x.disabled)), [true, true, true]); assert(!/9\.80/.test(await page.$eval("#rows", (e) => e.textContent)));
  go(); await page.waitForFunction(() => /^Done in/.test(document.getElementById("status").textContent)); assert(!(await page.$eval("#go", (e) => e.disabled))); await page.click("#chips button[data-f=changes]");
  assert(/9\.80/.test(await page.$eval("#rows", (e) => e.textContent))); assert(/2 from your review/.test(await aplan())); ok("Apply is locked while a new price update runs, until its prices are on screen");
  M.propose = null;
  await review(AP()); await press("#go"); await waitLog(/Pull Sheet: Logged/, 60000); APPR = AP();
  await page.waitForSelector("#undo:not([hidden])", { timeout: 5000 }); await press("#undo"); await waitLog(/new prices are Live|Stopped/, 60000); assert.strictEqual(price("5301"), 12, await logText());
  await page.evaluate(() => localStorage.removeItem("puPick")); await page.reload(); await page.waitForSelector("#apply:not([hidden])"); assert(!/from your review/.test(await aplan())); ok("Put back: the reviewed prices you undid aren't filled in again");
  const ago = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10), d3 = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
  await review({ v: 1, rows: [["5302", 9.75, 12, ago], ["5301", 12, 13, d3]] }); assert(/1 reviewed over 30 days ago: your sheet prices it again/.test(await page.$eval("#reviewed", (e) => e.textContent)));
  assert(/6 as your|5 as your|4 as your/.test(await aplan()) && !/from a review/.test(await aplan())); await page.click("#chips button[data-f=review]");
  nd = await page.$eval("#rows", (e) => e.textContent); assert(/AI reviewed \w+ \d+, \d+ days ago: \$9\.75, over 30 days/.test(nd) && /AI reviewed \w+ \d+, [23] days ago, Live now/.test(nd), nd); ok("the AI reviewed view keeps every reviewed card with how long ago: old ones say the sheet prices them again, settled ones stay listed");
  await review({ v: 1, rows: [] }); assert.strictEqual(await page.$("#reviewed"), null); ok("an empty list: the page looks as before");
  await review(null); assert(/GitHub can't find the list.*none are filled in/.test(await page.$eval("#reviewed", (e) => e.textContent))); ok("no list found: says so instead of taking it for no reviews");
  await page.evaluate(() => { window.name = ""; });
  const many = [], drop = [];
  for (let i = 0; i < 300; i++) { const sku = String(80000 + i); many.push(card(sku, "Card " + i, 10)); drop.push([sku, 9, 10, "priced", "market"]); }
  await open({ live: many }, drop);
  p5 = await page.$eval("#aplan", (e) => e.textContent);
  assert(/Can't apply: these changes take \$300 \(10%\) off your listed value/.test(p5), p5); assert(await page.$eval("#go", (e) => e.disabled)); ok("circuit breaker: 10% off listed value in one run is stopped");
  for (let i = 0; i < 300; i++) { many[i][12] = i < 10 ? "1" : "0"; drop[i][1] = i < 10 ? 9.95 : 9; }
  await open({ live: many }, drop);
  p5 = await page.$eval("#aplan", (e) => e.textContent);
  assert(/Can't apply: 300 of 300 cards go down in one run/.test(p5), p5); ok("circuit breaker: most cards going down in one run is stopped");

  console.log("6. failures roll back and never move to Live");
  await open({ short: true });
  await press("#go"); await waitLog(/Stopped/, 60000);
  assert(/without saying why.*rolled back/.test(await logText()), await logText());
  assert(M.calls.includes("rollbackexportcsv") && !M.calls.includes("movetolive") && !M.calls.includes("finalizeexportcsv")); assert.strictEqual(price("5001"), 10);
  ok("a shortfall TCGplayer doesn't explain: rolled back, nothing moved");
  await open({ failMove: true });
  await press("#go"); await waitLog(/Stopped/, 60000);
  assert(/Move to Live failed.*Your update is in Staged \(upload \d+\)/.test(await logText()), await logText()); assert.strictEqual(price("5001"), 10);
  ok("Move to Live fails: says so, Live unchanged");

  console.log("6b. one run at a time, stale review, big files, Staged surprises");
  await open();
  await page.click("#go"); await page.waitForTimeout(800);
  await page.selectOption("#flt", "big");                       // a repaint during the countdown (Big moves filter)
  assert(await page.$eval("#dry", (e) => e.disabled)); assert(await page.$eval("#run", (e) => e.disabled));
  await page.waitForFunction(() => /Done|Stopped/.test(document.getElementById("alog").textContent), null, { timeout: 60000 });
  assert.deepStrictEqual(M.calls.filter((c) => c === "initializeexportcsv"), ["initializeexportcsv"]); ok("countdown locks the page: a repaint doesn't re-enable Check only, one upload");
  await open({}, null, new Date(Date.now() - 3 * 3600e3).toISOString());
  assert(await page.$eval("#go", (e) => e.disabled)); assert(/over 2 hours old/.test(await page.$eval("#aplan", (e) => e.textContent))); ok("a review over 2 h old can't be applied");
  const big = []; const bigSheet = [];
  for (let i = 0; i < 1600; i++) { const sku = String(70000 + i); big.push(card(sku, "Card " + i, 3)); bigSheet.push([sku, 3.1, 3, "priced", "market"]); }
  await open({ live: big, refuse: "70900" }, bigSheet);
  await press("#go"); await waitLog(/Done|prices took|Stopped/, 90000);
  assert.deepStrictEqual(M.batches, [750, 750, 100]); assert(/Done: all 1,599 new prices are Live/.test(await logText()), await logText());
  ok("1,600 changes: 3 batches one at a time, a refusal in batch 2 leaves only that card");
  await open({ extraStaged: true });
  await press("#go"); await waitLog(/Stopped/, 60000);
  const L6 = await logText();
  assert(/NOT moved to Live: Staged holds a card that isn't in the update.*in Staged \(upload \d+\)/.test(L6), L6); assert(!M.calls.includes("movetolive"));
  assert.strictEqual(await page.evaluate(() => localStorage.getItem("puUndo")), null); ok("Staged holds something else after the upload: not moved, says the update is in Staged, no undo saved");

  console.log("7. the page's own rules");
  const pg = fs.readFileSync(path.join(EXT, "update.js"), "utf8"), tcg = fs.readFileSync(path.join(EXT, "update-tcg.js"), "utf8");
  assert(!/onMessage|onMessageExternal|addEventListener\("message"/.test(pg)); ok("no message listener: only this page's buttons start a write");
  assert.deepStrictEqual([...pg.matchAll(/func: (\w+)/g)].map((m) => m[1]).concat([...pg.matchAll(/inPage\(tabId, (\w+)/g)].map((m) => m[1])).filter((x) => x !== "func").sort(),
    ["puTcgConvert", "puTcgMove", "puTcgUpload"]); assert(/world: "MAIN"/.test(pg)); ok("injects only the three TCGplayer functions");
  const posts = [...new Set([...tcg.matchAll(/"(\/admin\/pricing\/\w+)"/g)].map((m) => m[1]))].sort();
  assert.deepStrictEqual(posts, ["/admin/pricing/finalizeexportcsv", "/admin/pricing/initializeexportcsv", "/admin/pricing/movetolive", "/admin/pricing/rollbackexportcsv", "/admin/pricing/uploadexportcsv"]);
  assert(!/clearstaged|clearlive|updateinventory|bulkpricematch/i.test(tcg + pg)); ok("calls only Import to Staged, its rollback and Move to Live (never Clear Staged / Live)");
  const it = fs.readFileSync(path.join(EXT, "intake-tcg.js"), "utf8");
  assert.deepStrictEqual([...it.matchAll(/"(\/admin\/\w+\/\w+)"/g)].map((m) => m[1]), ["/admin/pricing/clearstagedinventory", "/admin/pricing/rollbackexportcsv"]); assert(!/clearlive|movetolive|uploadexportcsv/i.test(it));
  ok("intake-tcg.js only clears Staged (the one file that may) and rolls back its own upload");
  assert(!/innerHTML|insertAdjacentHTML|document\.write/.test(pg + tcg)); ok("text only");

  console.log("8. Intake page: reads a batch, checks it in the sheet, saves it to Batch Import; reads only from TCGplayer");
  const IN = require(path.join(EXT, "intake-core.js"));
  for (const [m, u, want] of [["POST", "https://ql-api.tcgplayer.com/search/batch/summaries", true], ["GET", "https://ql-api.tcgplayer.com/batch/81001", true],
    ["POST", "https://ql-api.tcgplayer.com/search/batch/81001/matched-items/export", true], ["POST", "https://ql-api.tcgplayer.com/batch/81001/push/staged", false],
    ["POST", "https://ql-api.tcgplayer.com/search/batch/81001/matched-items", true], ["POST", "https://ql-api.tcgplayer.com/batch/81001/push/presale-summary", true],
    ["GET", "https://ql-api.tcgplayer.com/batch/81001/push/777", true], ["POST", "https://ql-api.tcgplayer.com/batch/81001/push/777", false], ["POST", "https://ql-api.tcgplayer.com/batch/81001/push/live", false],
    ["POST", "https://ql-api.tcgplayer.com/batch/81001/update-items-with-version", false], ["POST", "https://ql-api.tcgplayer.com/batch/81001/delete-items", false],
    ["GET", "https://ql-api.tcgplayer.com/batch/81001?x=1", false], ["POST", "https://ql-api.tcgplayer.com/batch/81001", false],
    ["POST", "https://evil.test/search/batch/summaries", false], ["POST", "https://ql-api.tcgplayer.com.evil.test/search/batch/summaries", false]]) assert.strictEqual(IN.inAllowed(m, u), want, m + " " + u);
  ok("only four reads allowed: no push, fix, delete, other host or query");
  const P = IN.inParse(INTAKE_CSV); assert.strictEqual(P.cards.length, 6); assert.strictEqual(P.cards[5].name, 'Epsilon, the "big" one');
  assert(/twice/.test(IN.inParse(INTAKE_CSV + "Zeta,1/1,Damaged,Normal,English,Common,1,1,6,Bin2,S,9\r\n").why)); assert(/not a Scan/.test(IN.inParse("a,b\n1,2").why));
  const pos = IN.inPositions(P.cards, { 1: "2", 2: "out" }); assert.deepStrictEqual([pos[6], pos[5], pos[4], pos[3], pos[1], pos[2]], [1, 2, 3, 4, 5, undefined]);
  ok("export parsed (quotes, commas), a repeated scan refused; # from front counts the kept bin 3 card at the back of Bin 2");
  QL = []; QL_UNID = 1; M.sheetCalls = [];
  await page.goto(ORIGIN + "/intake.html");
  await page.evaluate(() => { window.__store.puUrl = "https://script.google.com/macros/s/AKfycbx_abcdefghijklmnopqrstuvwxyz0123/exec"; window.__store.puKey = "k".repeat(40); localStorage.removeItem("inBins"); });
  await page.reload(); await page.waitForSelector("#flow:not([hidden])");
  await page.click("#list"); await page.waitForSelector("#batches:not([hidden]) tbody tr");
  await page.click("#batches tbody tr"); await page.waitForFunction(() => /Read /.test(document.getElementById("rst").textContent), null, { timeout: 20000 });
  assert(/1 scan\(s\) not identified/.test(await page.$eval("#block", (e) => e.textContent))); assert(await page.$eval("#save", (e) => e.disabled));
  ok("a scan not identified blocks the save (the export leaves it out)");
  QL_UNID = 0; await page.click("#again"); await page.waitForFunction(() => /2 bin 3 card/.test(document.getElementById("block").textContent), null, { timeout: 20000 });
  assert(await page.$eval("#save", (e) => e.disabled)); ok("undecided bin 3 cards block the save");
  const rowsOf = (sel) => page.$$eval(sel, (rs) => rs.map((r) => ["", r.dataset.bin, r.dataset.pos, r.dataset.seq, "", "", "", "", r.textContent]));
  const flagRows = () => rowsOf("#flags .cr"), mixRows = () => rowsOf("#mxg .cr");
  let fr = await flagRows(); assert.strictEqual(fr.length, 2); assert.deepStrictEqual(fr.map((r) => r[3]), ["6", "2"]); assert.strictEqual(fr[1][1], "Bin 3 (choose)");
  let mr = await mixRows(); assert.deepStrictEqual(mr.map((r) => r[3]), ["4"]);   // one card, two kinds of check: once, in the group that asks both
  assert.deepStrictEqual(await page.$$eval("#mxg .mxg", (g) => g.map((x) => x.dataset.k)), ["first+set"]);
  assert(/1st Edition stamp on each\?Set symbol matches the set\?/.test(await page.$eval("#mxg .mxg .mxq", (e) => e.textContent)));
  assert(/Base Set = no symbol; also in Base Set 2/.test(mr[0][8]) && /high value/.test(mr[0][8]), mr[0][8]);
  assert(!(await page.$eval("#mxwrap", (e) => e.hidden))); assert(/Common mix-ups\s*1/.test(await page.$eval("#tiles", (e) => e.textContent.replace(/(\D)(\d)/g, "$1 $2"))));
  ok("common mix-ups show above the other checks: a card once, under the questions it shares with others, with its other flag");
  await page.click("#mxg .mxg .cr"); assert(await page.$eval("#mxg .mxg .cr", (e) => e.classList.contains("fix")));
  assert(/1 card\(s\) marked wrong: fix them in Scan & Identify/.test(await page.$eval("#mxsum", (e) => e.textContent)));
  assert(await page.$eval("#mxg .mxg .mxok", (b) => b.disabled && b.textContent === "Marked wrong") && await page.$eval("#mxg .mxg", (e) => !e.classList.contains("done")));
  await page.click("#mxg .mxg .cr"); assert(await page.$eval("#mxg .mxg .mxok", (b) => !b.disabled && b.textContent === "Looks right"));
  await page.click("#mxg .mxg .mxok"); assert(await page.$eval("#mxg .mxg", (e) => e.classList.contains("done") && !e.querySelector(".cr")));
  assert(/1 of 1 groups checked/.test(await page.$eval("#mxsum", (e) => e.textContent)));
  await page.click("#mxg .mxg .mxok"); assert.strictEqual((await mixRows()).length, 1);
  ok("a group ticked folds to one line; a group whose every card is marked wrong has nothing left to tick; both are notes that block nothing");
  {
    // Derek, 2027-01-01: "once i validate cards, they sdhoulnt show up again if i 're-read' the batch (which ahppens after i fix those cards on tcgp)"
    const again = async () => { await page.click("#again"); await page.waitForTimeout(250); await page.waitForFunction(() => /^Read /.test(document.getElementById("rst").textContent), null, { timeout: 20000 }); };
    const seqs = async () => (await mixRows()).map((r) => r[3]).sort(), grp = () => page.$eval("#mxg .mxg", (e) => [e.classList.contains("done"), e.querySelector(".mxok").textContent, e.querySelector(".mxq").textContent]);
    const ql0 = QL.length, sc0 = M.sheetCalls.length, pc0 = PICS.length;
    M.mix2 = true; await again(); assert.deepStrictEqual(await seqs(), ["1", "4"]);
    await page.click("#mxg .mxg .mxok"); assert.deepStrictEqual(await seqs(), []); assert((await grp())[0]);
    await again(); assert.deepStrictEqual(await seqs(), []); assert((await grp())[0]);
    ok("Read again with nothing changed: the cards he checked stay checked");
    QLP.cond = { 1: "Lightly Played", 4: "Lightly Played" }; await again(); assert.deepStrictEqual(await seqs(), []); assert((await grp())[0], "a condition change is not a different card: checks stay");
    M.ren = "Alpha,27/112,"; await again();
    let g = await grp(); assert.deepStrictEqual(await seqs(), ["1"]); assert(!g[0] && g[1] === "The rest look right" && /2 cards.*1 already checked/.test(g[2]), g.join(" / "));
    ok("Read again after one scan changed: only that scan shows again, the other stays checked");
    await page.click("#mxg .mxg .mxok"); assert((await grp())[0]); await again(); assert((await grp())[0]);
    await page.click("#mxg .mxg .mxok"); assert.deepStrictEqual(await seqs(), ["1", "4"]);   // undo brings the whole group back
    await page.click('#mxg .cr[data-seq="1"]'); assert(await page.$eval('#mxg .cr[data-seq="1"]', (e) => e.classList.contains("fix")));
    await page.click("#mxg .mxg .mxok"); assert.deepStrictEqual(await seqs(), ["1"]);   // the rest look right: the wrong one stays in sight
    await again(); assert(await page.$eval('#mxg .cr[data-seq="1"]', (e) => e.classList.contains("fix")));
    QLP.cond = null; await again(); assert(await page.$eval('#mxg .cr[data-seq="1"]', (e) => e.classList.contains("fix")), "a condition change keeps the wrong mark");
    M.ren = ""; await again();
    g = await grp(); assert.deepStrictEqual(await seqs(), ["1"]); assert(!(await page.$eval('#mxg .cr[data-seq="1"]', (e) => e.classList.contains("fix"))) && !g[0] && /1 already checked/.test(g[2]), g.join(" / "));
    ok("a card marked wrong and then fixed in Scan & Identify: the mark is gone after Read again and it asks to be checked, the rest stay checked");
    M.mix2 = false; M.ren = ""; QLP.cond = null; await page.evaluate(() => localStorage.removeItem("inMixOk")); await again(); assert.deepStrictEqual(await seqs(), ["4"]);
    QL.length = ql0; M.sheetCalls.length = sc0; PICS.length = pc0;   // the later counts are of the first read and the save
  }
  await page.setViewportSize({ width: 900, height: 800 });
  assert(await page.$$eval("#flags, #mxg", (ts) => ts.every((t) => t.scrollWidth <= t.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1)), "a list scrolls sideways at 900 px");
  ok("both lists fit a 900 px window with no sideways scrolling");
  assert.strictEqual(fr[0][2], "#1"); ok("flags priciest first, with # from front; an undecided bin 3 card shows its flag");
  await page.click("button[data-all='2']"); await page.click("#b3 tbody tr:nth-child(2) label:nth-child(3) input");
  fr = await flagRows(); assert.deepStrictEqual(fr.map((r) => r[3]), ["6"]); assert.deepStrictEqual((await mixRows()).map((r) => r[3]), ["4"]); assert(!(await page.$eval("#save", (e) => e.disabled)));
  assert(/Saves 5 card\(s\).*\(1 copy left out\)/.test(await page.$eval("#savesum", (e) => e.textContent)));
  ok("All to Bin 2, then leave one out: its flag goes, save opens (5 kept, 1 left out)");
  // Derek, 2027-01-01: "i only want to do the 48 but it says its about to do 60 ... i want the ability to pick which bin"
  {
    const MIX = INTAKE_CSV.replace(",1,3,Bin2,", ",1,3,Bin1,"), mc = IN.inParse(MIX).cards, bb = { 1: "2", 2: "out", bin1: "out" };
    assert.strictEqual(IN.inBin(mc[2], bb), "out"); assert.strictEqual(IN.inBin(mc[3], bb), "2"); assert.strictEqual(IN.inBin(mc[0], { 1: "1", bin1: "out" }), "", "a bin 3 card can't be kept into a left-out bin");
    assert.deepStrictEqual(IN.inTotals(mc, bb), { cards: 4, value: IN.inTotals(mc, bb).value, out: 2 }); assert.strictEqual(IN.inPositions(mc, bb)[3], undefined);
    assert(/Bin 2 or leave out/.test(IN.inBlock(mc, { bin1: "out" }, 0)) && !/Bin 1/.test(IN.inBlock(mc, { bin1: "out" }, 0))); assert(/No card is kept/.test(IN.inBlock(mc, { 1: "out", 2: "out", bin1: "out", bin2: "out" }, 0)));
    const its = () => MIX.trim().split("\r\n").slice(1).map((l) => { const m = l.match(/,1,(\d+),Bin\d,[^,]+,(\d+)$/); return { sequenceId: Number(m[1]), batchItemId: 9000 + Number(m[1]), productConditionId: Number(m[2]) }; });
    assert.deepStrictEqual(IN.inPushPlan(mc, bb, its()).ids.slice().sort(), [9001, 9004, 9005, 9006], "the left-out bin's scans are never pushed");
    const stg = (ids) => ids.map((id) => ({ id: String(id), add: 1 }));
    { // where the batch goes: what is asked, what is accepted from the sheet, and whether filing landed there
      const cs = [{ seq: 1, bin: "1", qty: 2, cond: "Lightly Played", name: "A", num: "1/9" }, { seq: 2, bin: "2", qty: 1, cond: "Near Mint", name: "B", num: "2/9" }, { seq: 3, bin: "3", qty: 4, cond: "Damaged", name: "C", num: "3/9" }];
      const wa = (x) => x && { n: x.n, conds: x.conds };
      assert.deepStrictEqual(wa(IN.inWhereAsk(cs, {})), { n: 3, conds: ["Lightly Played", "Near Mint"] });
      assert.deepStrictEqual(wa(IN.inWhereAsk(cs, { bin2: "out", 3: "1" })), { n: 6, conds: ["Damaged", "Lightly Played"] });
      // 2027-01-01: the kept cards go along (name, number, condition, copies) so the sheet can place a mixed scan
      { const a1 = IN.inWhereAsk(cs, {}), a2 = IN.inWhereAsk(cs, { bin2: "out", 3: "1" });
        assert(a1.cards.length && a1.cards.every((c) => c.length === 4 && typeof c[0] === "string" && typeof c[2] === "string" && Number.isInteger(c[3])), JSON.stringify(a1.cards));
        assert.strictEqual(a1.cards.reduce((t, c) => t + c[3], 0), a1.n); assert.strictEqual(a2.cards.reduce((t, c) => t + c[3], 0), a2.n);
        assert.deepStrictEqual([...new Set(a1.cards.map((c) => c[2]))].sort(), a1.conds);
        assert(a1.sig !== a2.sig && a1.sig === IN.inWhereAsk(cs, {}).sig, "sig follows the cards");
        assert.strictEqual(IN.inWhereAsk(cs.map((c, i) => (i ? c : Object.assign({}, c, { cond: "" }))), {}).cards, undefined, "a card with no condition: no list is sent"); }
      assert.strictEqual(IN.inWhereAsk(cs, { bin1: "out", bin2: "out" }), null);
      const good = { ok: true, n: 5, options: [{ batch: 65, col: "7", start: 90, end: 94, left: 67, shift: 244 }], fresh: { batch: 82, col: "9", fits: true } };
      const w = IN.inWhereRead(good, 5); assert(w && w.options.length === 1 && w.fresh.batch === 82);
      for (const bad of [null, { ok: false }, Object.assign({}, good, { n: 6 }), Object.assign({}, good, { options: [Object.assign({}, good.options[0], { end: 95 })] }), Object.assign({}, good, { options: [Object.assign({}, good.options[0], { batch: "65" })] }),
        Object.assign({}, good, { options: [Object.assign({}, good.options[0], { col: "<i>7</i>" })] }), Object.assign({}, good, { options: [good.options[0], good.options[0]] }), Object.assign({}, good, { fresh: { batch: 0 } }), Object.assign({}, good, { options: "x" })])
        assert.strictEqual(IN.inWhereRead(bad, 5), null, JSON.stringify(bad));
      assert(IN.inWhereFiled(w, "65", "65 #90-94") && !IN.inWhereFiled(w, "65", "65 #100-104") && !IN.inWhereFiled(w, "65", "00082") && IN.inWhereFiled(w, "new", "00082") && !IN.inWhereFiled(w, "new", "00083") && !IN.inWhereFiled(w, "new", "65 #90-94"));
      assert(/short of room/.test(IN.inWhereLine(Object.assign({}, w, { fresh: { batch: 82, col: "9", fits: false } }), "new")));
    }
    const sc = IN.inSheetCsv(MIX, mc, bb), back = IN.inParse(sc).cards; assert.deepStrictEqual(back.map((c) => c.bin), ["3", "3", "3", "2", "2", "2"]); assert.deepStrictEqual(back.map((c) => [c.seq, c.name, c.id, c.price, c.set]), mc.map((c) => [c.seq, c.name, c.id, c.price, c.set]));
    assert.strictEqual(IN.inSheetCsv(MIX, mc, { 1: "2" }), MIX); assert.strictEqual(IN.inSheetCsv(MIX, mc.concat([{ seq: 99, bin: "1" }]), bb), null);
    ok("a left-out bin: its cards are out of the totals, the spots and the push, and go to the sheet marked set aside; nothing else in the export changes");
    const ql0 = QL.length; M.mixed = true; await page.click("#again"); await page.waitForFunction(() => !document.getElementById("binpick").hidden && /^Read /.test(document.getElementById("rst").textContent));
    assert.deepStrictEqual(await page.$$eval("#binpick label", (l) => l.map((x) => x.textContent)), ["Bin 1 · 1 card", "Bin 2 · 3 cards"]); assert(/Saves 5 card/.test(await page.$eval("#savesum", (e) => e.textContent)));
    await page.click('#binpick input[data-bin="1"]'); assert(/Saves 4 card\(s\).*\(2 copies left out\)/.test(await page.$eval("#savesum", (e) => e.textContent))); assert(/Bin 1 is not pushed, saved or listed/.test(await page.$eval("#binpick", (e) => e.textContent)));
    assert(await page.$eval("#b3 tbody tr:nth-child(1) label:nth-child(1) input", (e) => e.disabled), "bin 3 can't be kept into the left-out bin");
    await page.click("#save"); await page.waitForFunction(() => /Batch Import holds|older than/.test(document.getElementById("sst").textContent), null, { timeout: 20000 });
    const bs = M.sheetCalls.find((b) => b.op === "batchsave"); assert(/,1,3,Bin3,Set B,1003/.test(bs.csv) && /,1,4,Bin2,/.test(bs.csv) && /"Epsilon, the ""big"" one"/.test(bs.csv), bs.csv); assert.deepStrictEqual(bs.bins, { 1: "2" }); M.sheetCalls = M.sheetCalls.filter((b) => b.op !== "batchsave");
    await page.click('#binpick input[data-bin="1"]'); M.mixed = false; await page.click("#again"); await page.waitForFunction(() => document.getElementById("binpick").hidden && /^Read /.test(document.getElementById("rst").textContent));
    QL.length = ql0;   // these two extra reads are not part of what the checks below count
    assert(/Saves 5 card\(s\).*\(1 copy left out\)/.test(await page.$eval("#savesum", (e) => e.textContent)));
    ok("he unticks a bin on the page: the count follows, the sheet gets that bin marked set aside, and a batch with one bin shows no picker");
  }
  // Conditions (Derek, 2027-01-01: "easily mix piles of cards together ... make it very clear when there are 2 of the exact same card
  // in 2 different conditions"; "I think it's okay for the intake page to change conditions on my behalf")
  {
    const C6 = IN.inParse(INTAKE_CSV).cards, items = () => scanItems(), U = "https://ql-api.tcgplayer.com/batch/81001/update-items-with-version";
    for (const [m, u, want] of [["POST", U, true], ["GET", U, false], ["PUT", U, false], ["POST", U + "?x=1", false], ["POST", U + "/x", false], ["POST", "https://evil.test/batch/81001/update-items-with-version", false],
      ["POST", "https://ql-api.tcgplayer.com/batch/81001/update-items", false], ["POST", "https://ql-api.tcgplayer.com/batch/81001/delete-items", false], ["POST", "https://ql-api.tcgplayer.com/batch/x/update-items-with-version", false]]) assert.strictEqual(IN.inCondAllowed(m, u), want, m + " " + u);
    assert(!IN.inAllowed("POST", U) && !IN.inPushAllowed("POST", U) && !IN.inCondAllowed("POST", "https://ql-api.tcgplayer.com/batch/81001/push/staged"), "the three kinds of request never stand in for each other");
    ok("a condition change is its own allowed request: POST to that one path only, never a read or a push");
    // piles by scan order; a choice equal to what the batch has is no change; unknown names are dropped
    assert.deepStrictEqual(IN.inCondFill(C6, {}, 3, "Moderately Played", true), { 3: "Moderately Played", 4: "Moderately Played", 5: "Moderately Played", 6: "Moderately Played" });
    assert.deepStrictEqual(IN.inCondFill(C6, {}, 3, "Damaged", true), { 3: "Damaged", 5: "Damaged" }); assert.deepStrictEqual(IN.inCondFill(C6, { 1: "Near Mint" }, 6, "Lightly Played", false), { 1: "Near Mint", 6: "Lightly Played" });
    assert.deepStrictEqual(IN.inCondFill(C6, {}, 3, "Mint", true), {});
    // a pile stops at his next pile, passes over a left-out card, two copies in one scan and a condition outside the five
    assert.deepStrictEqual(IN.inCondReach(C6, { 5: "Near Mint" }, 2, {}), { seqs: [3, 4], stop: true }); assert.deepStrictEqual(IN.inCondFill(C6, { 5: "Near Mint" }, 2, "Lightly Played", true, {}), { 2: "Lightly Played", 3: "Lightly Played", 4: "Lightly Played", 5: "Near Mint" });
    assert.deepStrictEqual(IN.inCondReach(C6, {}, 2, { x4: "out", bin2: "out" }).seqs, []); assert.deepStrictEqual(IN.inCondReach(C6, {}, 2, { x4: "out" }).seqs, [3, 5, 6]);
    { const odd = C6.map((c) => (c.seq === 4 ? Object.assign({}, c, { qty: 2 }) : c.seq === 5 ? Object.assign({}, c, { cond: "Unopened" }) : c));
      assert.deepStrictEqual(IN.inCondFill(odd, {}, 3, "Near Mint", true, {}), { 3: "Near Mint", 6: "Near Mint" }); assert.deepStrictEqual(IN.inCondClean(odd, { 4: "Near Mint", 5: "Near Mint" }), {}); } assert.deepStrictEqual(IN.inCondClean(C6, { 1: "Damaged", 2: "Poor", 99: "Near Mint", 4: "Near Mint" }), { 4: "Near Mint" });
    const w = { 4: "Near Mint", 6: "Lightly Played" }, pl = IN.inCondPlan(C6, w, items());
    assert.deepStrictEqual(pl.updates, [{ batchItemId: 9004, productCatalogId: "catAbC4", condition: "Near Mint", version: 0, prevProductCatalogId: "catAbC4", prevCondition: "Damaged" },
      { batchItemId: 9006, productCatalogId: "catAbC6", condition: "Lightly Played", version: 0, prevProductCatalogId: "catAbC6", prevCondition: "Damaged" }]);
    assert.deepStrictEqual(IN.inCondBody(pl.updates), { updates: pl.updates, waitForIndexing: true });
    const bad = (f, rx) => { const it = items(); f(it); const r = IN.inCondPlan(C6, w, it); assert(!r.updates && rx.test(r.why), JSON.stringify(r)); };
    bad((it) => it.pop(), /lists 5 scans/); bad((it) => { it[3].condition = "Heavily Played"; }, /changed since you reviewed/); bad((it) => { it[0].productConditionId = 7; }, /changed since you reviewed/);
    bad((it) => { it[3].isPushed = true; }, /already pushed/); bad((it) => { it[0].pushStatus = "x"; }, /already pushed/); bad((it) => { it[3].productCatalogId = "a b"; }, /card id/); bad((it) => { it[3].version = "1"; }, /version/);
    bad((it) => { it[5].batchItemId = it[4].batchItemId; }, /listed twice/); bad((it) => { it[3].sequenceId = 0; }, /no usable id/);
    assert(/no condition to change/.test(IN.inCondPlan(C6, {}, items()).why)); assert.deepStrictEqual(IN.inCondPlan(C6.map((c) => (c.seq === 4 ? Object.assign({}, c, { qty: 2 }) : c)), w, items()).updates.map((u) => u.batchItemId), [9006], "two copies in one scan are never sent");
    assert(/changed since you reviewed/.test(IN.inCondPlan(C6.map((c) => (c.seq === 1 ? Object.assign({}, c, { id: "" }) : c)), w, items().map((it) => (it.sequenceId === 1 ? Object.assign({}, it, { productConditionId: "" }) : it))).why), "a scan with no TCGplayer Id stops it");
    for (const f of [(u) => { u[0].condition = "Mint"; }, (u) => { u[0].prevProductCatalogId = "catAbC9"; }, (u) => { u[0].condition = u[0].prevCondition; }, (u) => { u[1].batchItemId = u[0].batchItemId; }, (u) => { u[0].version = -1; }, (u) => { u[0].batchItemId = "9004"; }, (u) => { u.length = 0; }]) {
      const u = JSON.parse(JSON.stringify(pl.updates)); f(u); assert.strictEqual(IN.inCondBody(u), null); }
    assert.deepStrictEqual(Object.keys(IN.inCondBody([Object.assign({ price: 1, extra: "x" }, pl.updates[0])]).updates[0]), ["batchItemId", "productCatalogId", "condition", "version", "prevProductCatalogId", "prevCondition"], "nothing but the six fields goes out");
    const yes = { successful: pl.updates.map((u) => ({ batchItemId: u.batchItemId, productCatalogId: u.productCatalogId, condition: u.condition })), failed: [] };
    assert.strictEqual(IN.inCondDone(yes, pl.updates), ""); assert(/refused 1 of 2/.test(IN.inCondDone(Object.assign({}, yes, { failed: [{}] }), pl.updates))); assert(/confirmed 1 of 2/.test(IN.inCondDone({ successful: yes.successful.slice(1), failed: [] }, pl.updates)));
    assert(/confirmed 1 of 2/.test(IN.inCondDone({ successful: [Object.assign({}, yes.successful[0], { condition: "Damaged" }), yes.successful[1]] }, pl.updates))); assert(/wasn't readable/.test(IN.inCondDone({}, pl.updates)));
    ok("the plan: only cards whose condition really changes, each with TCGplayer's own version and card id read just now; a pushed, changed or odd scan stops it; the body carries six fields");
    // same card in two conditions, with his choices and his left-out cards
    const b0 = { 1: "2", 2: "out" };
    assert.deepStrictEqual(IN.inCondTwins(C6, b0, {}), []); const tw = IN.inCondTwins(C6, b0, { 5: "Damaged" }); assert.deepStrictEqual(tw.map((t) => [t.name, t.cards.map((c) => c.seq)]), [["Gamma", [3, 5]]]);
    assert.deepStrictEqual(IN.inCondTwins(C6, Object.assign({ x5: "out" }, b0), { 5: "Damaged" }), []); assert.deepStrictEqual(IN.inCondTwins(C6, b0, { 3: "Damaged", 5: "Damaged" }), []);
    assert.strictEqual(IN.inBin(C6[4], { x5: "out" }), "out"); assert.strictEqual(IN.inTotals(C6, Object.assign({ x5: "out" }, b0)).cards, 4); assert.strictEqual(IN.inPushPlan(C6, Object.assign({ x5: "out" }, b0), items()).ids.length, 4);
    assert(/,1,5,Bin3,Set B,1003/.test(IN.inSheetCsv(INTAKE_CSV, C6, Object.assign({ x5: "out" }, b0))), "a single card left out reaches the sheet marked set aside");
    const mx = IN.inCondMix(C6, b0, {}); assert.strictEqual(mx.line, "2 HP · 3 DMG"); assert.strictEqual(mx.warn, "");
    assert.strictEqual(IN.inCondMix(C6, b0, { 6: "Lightly Played" }).warn, ""); assert(/Near Mint and Lightly Played each belong/.test(IN.inCondMix(C6, b0, { 6: "Lightly Played", 4: "Lightly Played" }).warn));
    assert(/Mostly Near Mint, with 2 cards/.test(IN.inCondMix(C6, b0, { 1: "Near Mint", 3: "Near Mint", 4: "Near Mint" }).warn));
    ok("the same card in two conditions is found (kept cards, his choices counted); one card can be left out by itself; MP / HP / Damaged mix freely, one stray card is fine");

    // on the page
    const ql0 = QL.length, cd = (sel) => page.$eval(sel, (e) => e.textContent), rdy = () => page.waitForFunction(() => /^Read /.test(document.getElementById("rst").textContent));
    assert.strictEqual(await cd("#cdline"), "2 HP · 3 DMG"); assert(await page.$eval("#cdbar", (e) => e.hidden) && await page.$eval("#cdtw", (e) => e.hidden) && !(await page.$eval("#cdd", (e) => e.open)), "quiet until opened");
    await page.click("#cdd summary"); await page.waitForSelector("#cdl .cr");
    assert.deepStrictEqual(await page.$$eval("#cdl .cr", (l) => l.map((r) => r.dataset.seq + ":" + r.querySelector("select").value)), ["1:Damaged", "2:Damaged", "3:Heavily Played", "4:Damaged", "5:Heavily Played", "6:Damaged"]);
    assert(/^scan 4$/.test(await cd('#cdl .cr[data-seq="4"] .crw span')) && /scan 2 · left out/.test(await cd('#cdl .cr[data-seq="2"] .crw span')) && await page.$eval('#cdl select[data-cond="2"]', (e) => e.disabled), "each row names its scan; a left-out card can't be picked");
    // nothing moves under the mouse: the rows keep their place through a pick, the pile tap and the red box (review, 2027-01-01)
    const ys = () => page.$$eval("#cdl .cr", (l) => l.map((r) => Math.round(r.getBoundingClientRect().top + scrollY) + "/" + Math.round(r.getBoundingClientRect().height)).join(" ")), y0 = await ys();
    // a pile (Derek, 2027-01-01: "i need to be able to quickly select multiple cards at once. could be a shift click like on spreadsheets"):
    // click its first card, Shift+click its last, then one pick for all of them
    const tk = () => page.$$eval("#cdl .cdk", (l) => l.filter((k) => k.checked).map((k) => k.dataset.tick).join(","));
    await page.click('#cdl .cdk[data-tick="4"]'); assert.strictEqual(await tk(), "4"); assert.strictEqual(await cd("#cdseln"), "1 selected (scan 4): set to"); assert.strictEqual(await ys(), y0, "the list stays put after a tick");
    await page.click('#cdl .cr[data-seq="6"] .crc b', { modifiers: ["Shift"] }); assert.strictEqual(await tk(), "4,5,6"); assert.strictEqual(await cd("#cdseln"), "3 selected (scan 4 to 6): set to");
    assert(await page.$eval('#cdl .cr[data-seq="5"]', (r) => r.classList.contains("sel")) && await page.$eval("#cdgo", (e) => e.hidden)); assert.strictEqual((QLP.conds || []).length, 0, "ticking sends nothing");
    await page.click('#cdl .cr[data-seq="5"] .crc b'); assert.strictEqual(await tk(), "4,6", "a click on a ticked row unticks it"); await page.click('#cdl .cdk[data-tick="5"]'); assert.strictEqual(await tk(), "4,5,6");
    await page.click("#cdselx"); assert.strictEqual(await tk(), ""); assert(await page.$eval("#cdbar", (e) => e.hidden));
    await page.click('#cdl .cdk[data-tick="4"]'); await page.click('#cdl .cdk[data-tick="4"]'); await page.click('#cdl .cr[data-seq="6"] .crc b', { modifiers: ["Shift"] }); assert.strictEqual(await tk(), "6", "Shift+click never runs from a row that is no longer ticked"); await page.click("#cdselx");
    await page.click('#cdl .cdk[data-tick="6"]'); await page.click('#cdl .cdk[data-tick="4"]', { modifiers: ["Shift"] }); assert.strictEqual(await tk(), "4,5,6", "Shift+click works upwards too");
    await page.selectOption('#cdl select[data-cond="4"]', "Moderately Played");   // a pick on a ticked row is a pick for all the ticked rows
    assert.strictEqual(await tk(), ""); assert(await page.$eval("#cdsel", (e) => e.hidden)); assert.strictEqual(await ys(), y0, "the list stays put after a pick");
    assert.deepStrictEqual(await page.$$eval("#cdl .cr.chg", (l) => l.map((r) => r.dataset.seq + ":" + r.querySelector("select").value)), ["4:Moderately Played", "5:Moderately Played", "6:Moderately Played"]);
    assert.strictEqual(await cd("#cdline"), "3 MP · 1 HP · 1 DMG after your 3 changes"); assert.strictEqual(await cd("#cdgo"), "Change 3 conditions in Scan & Identify");
    // the two Gammas (scan 3 Heavily Played, scan 5 now Moderately Played) are the same card in two conditions
    assert(/same card is in this batch in two conditions/.test(await cd("#cdtw")) && /Gamma/.test(await cd("#cdtw"))); assert.strictEqual(await ys(), y0, "the list stays put when the red box shows");
    assert(await page.$eval("#go", (e) => e.disabled) && /3 condition changes are not in Scan & Identify yet/.test(await cd("#savesum")) && await page.$eval("#block", (e) => e.hidden), "step 3 waits for the changes, and says so in step 3");
    assert.strictEqual((QLP.conds || []).length, 0, "choosing sends nothing");
    // a second pile marked before sending: the first pile's picks stay as they are (coordinator, 2027-01-01: the old "also the N
    // scanned after" button gave MMM HMM DMM for three piles marked in a row), and a left-out card is never ticked
    await page.click('#cdl .cdk[data-tick="1"]'); await page.click('#cdl .cr[data-seq="3"] .crc b', { modifiers: ["Shift"] }); assert.strictEqual(await tk(), "1,3");
    assert(await page.$eval('#cdl .cdk[data-tick="2"]', (k) => k.disabled));
    if (process.env.SHOTC) { await page.evaluate(() => document.querySelectorAll("body *").forEach((e) => { if (/fixed|sticky/.test(getComputedStyle(e).position) && !e.closest("#cdwrap")) e.style.visibility = "hidden"; })); await page.locator("#cdwrap").screenshot({ path: process.env.SHOTC }); }
    await page.click('#cdsel button[data-set="Lightly Played"]');
    assert.deepStrictEqual(await page.$$eval("#cdl .cr.chg", (l) => l.map((r) => r.dataset.seq + ":" + r.querySelector("select").value)), ["1:Lightly Played", "3:Lightly Played", "4:Moderately Played", "5:Moderately Played", "6:Moderately Played"]);
    assert.strictEqual(await cd("#cdgo"), "Change 5 conditions in Scan & Identify"); assert.strictEqual((QLP.conds || []).length, 0);
    await page.selectOption('#cdl select[data-cond="1"]', "Damaged"); await page.selectOption('#cdl select[data-cond="3"]', "Heavily Played"); assert.strictEqual(await cd("#cdgo"), "Change 3 conditions in Scan & Identify");
    // narrow window: no row grows or overflows
    { await page.setViewportSize({ width: 660, height: 900 }); const hs = await page.$$eval("#cdl .cr", (l) => l.map((r) => [Math.round(r.getBoundingClientRect().height), r.scrollWidth <= r.clientWidth + 1]));
      assert(hs.every((h) => h[0] <= 140 && h[1]), JSON.stringify(hs)); await page.setViewportSize({ width: 1280, height: 900 }); }
    // the button counts down and can be cancelled; during the countdown nothing can be picked, so what he confirmed is what goes
    await page.click("#cdgo"); assert(/^Cancel \(changing in/.test(await cd("#cdgo"))); assert(await page.$eval('#cdl .cdk[data-tick="1"]', (e) => e.disabled) && await page.$eval('#cdl select[data-cond="1"]', (e) => e.disabled) && await page.$eval("#cdundo", (e) => e.disabled), "locked during the countdown");
    await page.click("#cdgo"); assert(/Cancelled\. Nothing was changed/.test(await cd("#cdst"))); assert.strictEqual((QLP.conds || []).length, 0); assert(!(await page.$eval('#cdl select[data-cond="1"]', (e) => e.disabled)));
    // a push on record for this batch: nothing is sent
    await page.evaluate(() => localStorage.setItem("inPushAt", JSON.stringify({ 81001: Date.now() })));
    await page.click("#cdgo"); await page.waitForFunction(() => /Stopped: this page pushed this batch to Staged.*Nothing was changed/.test(document.getElementById("cdst").textContent), null, { timeout: 30000 }); assert.strictEqual((QLP.conds || []).length, 0);
    await page.evaluate(() => localStorage.removeItem("inPushAt"));
    await page.click("#cdgo"); await page.waitForFunction(() => /^✓ 3 conditions changed/.test(document.getElementById("cdst").textContent), null, { timeout: 30000 });
    assert.strictEqual(QLP.conds.length, 1); assert.deepStrictEqual(QLP.conds[0], { updates: [4, 5, 6].map((q) => ({ batchItemId: 9000 + q, productCatalogId: "catAbC" + q, condition: "Moderately Played", version: 0, prevProductCatalogId: "catAbC" + q, prevCondition: q === 5 ? "Heavily Played" : "Damaged" })), waitForIndexing: true });
    assert.strictEqual(await cd("#cdline"), "3 MP · 1 HP · 1 DMG"); assert.strictEqual(await page.$$eval("#cdl .cr.chg", (l) => l.length), 0); assert(await page.$eval("#cdgo", (e) => e.hidden) && await page.$eval("#cdsel", (e) => e.hidden));
    assert(!/condition change/.test(await cd("#savesum")), "step 3 opens again");
    ok("a pile by click and Shift+click then one pick, a second pile that leaves the first alone, rows that never move, a countdown he can cancel with the pickers locked, one call with exactly those scans, then the batch read fresh");
    // leave one of the two Gammas out, and put it back
    await page.click('#cdtw button[data-out="5"]'); assert(await page.$eval("#cdtw", (e) => e.hidden)); assert(/Left out of this intake:.*Gamma · MP · scan 5/.test(await cd("#cdout"))); assert(/Saves 4 card/.test(await cd("#savesum")));
    await page.click('#cdout button[data-back="5"]'); assert(!(await page.$eval("#cdtw", (e) => e.hidden)) && await page.$eval("#cdout", (e) => e.hidden));
    ok("the red list names the card and each copy's spot; one tap leaves a copy out of the whole intake, one tap puts it back");
    // a server that takes one scan a call: the page reads again and goes one at a time
    QLP.condOne = true; QLP.conds = [];
    await page.selectOption('#cdl select[data-cond="3"]', "Moderately Played"); await page.selectOption('#cdl select[data-cond="1"]', "Heavily Played");
    await page.click("#cdgo"); await page.waitForFunction(() => /^✓ 2 conditions changed/.test(document.getElementById("cdst").textContent), null, { timeout: 30000 });
    assert.deepStrictEqual(QLP.conds.map((b) => b.updates.length), [2, 1, 1]); assert.strictEqual(await cd("#cdline"), "4 MP · 1 HP"); assert(await page.$eval("#cdtw", (e) => e.hidden), "both Gammas are Moderately Played now");
    // server trouble is not a reason to go one at a time
    QLP.condOne = false; QLP.cond500 = true; QLP.conds = [];
    await page.selectOption('#cdl select[data-cond="6"]', "Damaged"); await page.click("#cdgo");
    await page.waitForFunction(() => /Stopped: TCGplayer answered HTTP 500.*0 of 1 changed/.test(document.getElementById("cdst").textContent), null, { timeout: 40000 }); assert.strictEqual(QLP.conds.length, 1);
    // TCGplayer says yes but the batch does not show it: the page believes the batch, keeps his choice and says so
    QLP.cond500 = false; QLP.condLost = true; QLP.conds = []; await page.click("#cdgo");
    await page.waitForFunction(() => /^0 of 1 changed\. 1 still show/.test(document.getElementById("cdst").textContent), null, { timeout: 40000 });
    assert.strictEqual(await page.$$eval("#cdl .cr.chg", (l) => l.length), 1); assert(await page.$eval("#go", (e) => e.disabled));
    // a refusal on one scan
    QLP.condLost = false; QLP.condFail = 6; QLP.conds = []; await page.click("#cdgo");
    await page.waitForFunction(() => /refused 1 of 1/.test(document.getElementById("cdst").textContent), null, { timeout: 40000 }); assert.strictEqual((QLP.cond || {})[6], "Moderately Played");
    // the batch changed under him: nothing is sent
    QLP.condFail = 0; QLP.conds = []; QLP.cond[2] = "Near Mint"; await page.click("#cdgo");
    await page.waitForFunction(() => /Stopped: the batch changed since you reviewed it.*Nothing was changed/.test(document.getElementById("cdst").textContent), null, { timeout: 30000 }); assert.strictEqual(QLP.conds.length, 0);
    // Undo after changes were sent and not all shown: the batch is read fresh before step 3 can go
    const rd0 = QL.filter((x) => /matched-items\/export$/.test(x)).length;
    await page.click("#cdundo"); await rdy(); await page.waitForFunction(() => !document.querySelector("#cdl .cr.chg"));
    assert(QL.filter((x) => /matched-items\/export$/.test(x)).length > rd0, "Undo read the batch again");
    ok("one scan a call is handled by itself; server trouble, an answer the batch does not bear out, a refusal and a batch that changed meanwhile each stop with the choice kept and a plain line");
    QLP.cond = null; QLP.ver = null; QLP.conds = []; await page.click("#cdd summary"); await page.click("#again"); await rdy(); QL.length = ql0;
    assert.strictEqual(await cd("#cdline"), "2 HP · 3 DMG");
  }
  // Bin 3 pile on top (Derek, 2026-12-30): on by default; the kept bin 3 card is #1 of its bin; an older script is caught
  assert(await page.$eval("#b3top", (e) => e.checked), "bin 3 on top starts on");
  assert.deepStrictEqual(IN.inTopSeq(P.cards, { 1: "2", 2: "1" }), { 1: 7, 2: 8 });
  { const t = IN.inPositions(P.cards, { 1: "2", 2: "out" }, true), o = IN.inPositions(P.cards, { 1: "2", 2: "out" });
    assert.strictEqual(t[1], 1, "the kept bin 3 card is the front of its bin"); assert.strictEqual(o[1], 5); assert.strictEqual(t[2], undefined); }
  assert(/Bin 2 #1$/.test(await page.$eval("#b3 tbody tr:nth-child(1) td:last-child", (e) => e.textContent)), "its spot shows in the bin 3 table");
  assert(/lay it face up on top/.test(await page.$eval("#b3how", (e) => e.textContent)));
  M.noTop = true; await page.click("#save");
  await page.waitForFunction(() => /older than this page and can't put the bin 3 pile on top/.test(document.getElementById("sst").textContent), null, { timeout: 20000 });
  assert(M.sheetCalls.filter((b) => b.op === "batchsave").every((b) => b.b3top === true)); M.noTop = false; M.sheetCalls = M.sheetCalls.filter((b) => b.op !== "batchsave");
  const spot3 = () => page.$eval("#b3 tbody tr:nth-child(1) td:last-child", (e) => e.textContent);
  assert(!(await page.$eval("#b3top", (e) => e.checked)) && /Bin 2 #5$/.test(await spot3()), "an older script saved at scan spots: the switch goes off and the spots shown are scan spots");
  ok("bin 3 pile on top: on by default, kept card is #1; an older script is said in plain words and the page shows what the sheet really filed");
  await page.click("#save"); await page.waitForFunction(() => /Batch Import holds/.test(document.getElementById("sst").textContent), null, { timeout: 20000 });
  assert.strictEqual(M.sheetCalls.find((b) => b.op === "batchsave").b3top, undefined); M.sheetCalls = M.sheetCalls.filter((b) => b.op !== "batchsave");
  ok("switched off: the card keeps its scan spot and the save asks for nothing new");
  await page.click("#b3top");
  assert(/Bin 2 #5$/.test(await spot3()) && /saved with the pile at scan spots.*Save again/.test(await page.$eval("#b3how", (e) => e.textContent)), "a switch flipped after saving doesn't move the spots: they follow the save");
  await page.click("#save"); await page.waitForFunction(() => /Batch Import holds.*on top of the stack/.test(document.getElementById("sst").textContent), null, { timeout: 20000 });
  assert(/Bin 2 #1$/.test(await spot3()) && !/Save again/.test(await page.$eval("#b3how", (e) => e.textContent)));
  ok("the spots follow how the batch was saved, never a switch flipped afterwards");
  const sv = M.sheetCalls.find((b) => b.op === "batchsave"); assert.strictEqual(sv.b3top, true);
  assert(/^\d+$/.test(sv.sid), "Save to Batch Import names the Scan & Identify batch id");
  assert.deepStrictEqual(sv.bins, { 1: "2" }); assert.strictEqual(sv.csv, INTAKE_CSV); assert.strictEqual(sv.batch, "PKM-TEST");
  assert(/1 bin 3 kept on top of the stack, 1 scan left out\. The 3 row\(s\) it held are in Batch Import backup/.test(await page.$eval("#sst", (e) => e.textContent)));
  ok("save sends the export as read and only the kept bin 3 choice; says what was backed up");
  assert(QL.length && QL.every((x) => /^(POST \/search\/batch\/summaries|GET \/batch\/81001|POST \/search\/batch\/81001\/matched-items(\/export)?)$/.test(x)), QL.join(" | "));
  ok("TCGplayer saw only reads (" + QL.length + "): batch list, batch, export, scan list");
  {
    await page.waitForFunction(() => { const i = document.querySelector('#mxg .cr[data-seq="4"] .crpic img[alt=scan]'); return i && /^blob:/.test(i.src) && i.naturalWidth > 0; }, null, { timeout: 15000 });
    const pics = await page.$$eval("#mxg .cr, #flags .cr", (rs) => rs.map((r) => [r.dataset.seq, [...r.querySelectorAll(".crpic img")].map((i) => i.alt + " " + i.src.replace(/^blob:.*/, "blob"))]));
    const of = (q) => (pics.find((x) => x[0] === String(q)) || [0, []])[1];
    // the scan is fetched by the page, signed in (2026-12-30: a plain picture tag showed only the stock picture on Derek's Chrome)
    assert.deepStrictEqual(of(4), ["scan blob", "matched https://product-images.tcgplayer.com/fit-in/437x437/504.jpg"], JSON.stringify(pics));
    assert(PICS.includes("https://ql-api.tcgplayer.com/images/81001/9004/thumb.jpg"));
    { const rows = await page.$$eval(".cr", (rs) => rs.map((r) => [r.dataset.seq, (r.querySelector(".noscan") || { dataset: {} }).dataset.why || ""]));
      const five = rows.find((x) => x[0] === "5"); if (five) assert(/wants a sign-in for the scan photo \(401\)/.test(five[1]), JSON.stringify(rows)); }
    assert(!PICS.some((u) => /9006|evil/.test(u)), "an image address that is not Scan & Identify's own is never loaded: " + PICS.join(" "));
    assert(PICS.length && PICS.every((u) => /^https:\/\/(ql-api\.tcgplayer\.com\/images\/81001\/90\d\d\/thumb\.jpg|product-images\.tcgplayer\.com\/fit-in\/437x437\/50\d\.jpg)$/.test(u)), PICS.join(" "));
    await page.$eval('#flags .cr[data-seq="6"]', (r) => r.scrollIntoView({ block: "center" }));
    await page.waitForFunction(() => { const r = document.querySelector('#flags .cr[data-seq="6"]'); return r && !r.querySelector(".crpic"); }, null, { timeout: 15000 });
    await page.focus('#mxg .cr[data-seq="4"] .crpic'); await page.waitForTimeout(250);   // the focus may scroll the row into view, and a scroll puts the large view away
    await page.keyboard.press("Enter");
    assert(await page.$("#picov") && !(await page.$eval('#mxg .cr[data-seq="4"]', (r) => r.classList.contains("fix"))), "Enter on the picture opens it and marks nothing");
    await page.keyboard.press("Escape");
    assert.strictEqual(QL.filter((x) => /\/matched-items$/.test(x)).length, 2, "one scan-list read (2 pages in the mock) for the pictures");
    // 2027-01-01: the large view comes up on mouseover, with no click, and goes when the mouse leaves; a click elsewhere while it is up only closes it
    await page.hover('#mxg .cr[data-seq="4"] .crpic');
    assert(await page.$eval("#picov", (o) => o.querySelectorAll("img").length === 2 && /Delta/.test(o.textContent) && getComputedStyle(o).pointerEvents === "none") && !(await page.$eval('#mxg .cr[data-seq="4"]', (r) => r.classList.contains("fix"))), "mouseover shows both pictures large and marks nothing");
    const tk = await page.$eval('#mxg .cr[data-seq="4"]', (r) => { const b = r.getBoundingClientRect(); return { x: b.right - 20, y: b.top + b.height / 2, fix: r.classList.contains("fix") }; });
    await page.mouse.move(2, 2); assert(!(await page.$("#picov")), "moving the mouse off puts the large view away");
    // a finger has no hover: its pointer events never open or close the view, so a tap elsewhere is caught by the guard
    await page.$eval('#mxg .cr[data-seq="4"] .crpic', (b) => b.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "touch", clientX: 5, clientY: 5 })));
    assert(!(await page.$("#picov")), "a touch never opens it by hover");
    await page.focus('#mxg .cr[data-seq="4"] .crpic'); await page.waitForTimeout(250); await page.keyboard.press("Enter"); assert(await page.$("#picov"));   // opened from the keyboard, it stays up with the mouse elsewhere
    await page.$eval('#mxg .cr[data-seq="4"] .crpic', (b) => b.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "touch" })));
    assert(await page.$("#picov"), "opened by a tap or the keyboard, it is not closed by a pointer leaving");
    await page.mouse.click(tk.x, tk.y);
    assert(!(await page.$("#picov")) && (await page.$eval('#mxg .cr[data-seq="4"]', (r) => r.classList.contains("fix"))) === tk.fix, "a click while the large view is up only closes it");

    assert(await page.evaluate(() => [...document.querySelectorAll("#flags, #mxg")].every((e) => e.scrollWidth <= e.clientWidth + 1)));
    ok("review rows show the scan beside the matched card's picture: built addresses only, a row whose pictures fail goes back to text, mouseover enlarges and marks nothing");
  }
  for (const [m, u, want] of [["POST", "https://ql-api.tcgplayer.com/batch/81001/push/staged", true], ["GET", "https://ql-api.tcgplayer.com/batch/81001/push/staged", false],
    ["POST", "https://ql-api.tcgplayer.com/batch/81001/push/live", false], ["POST", "https://ql-api.tcgplayer.com/batch/81001/push/staged?x=1", false], ["POST", "https://ql-api.tcgplayer.com/batch/81001/push/staged/x", false],
    ["POST", "https://evil.test/batch/81001/push/staged", false], ["POST", "https://ql-api.tcgplayer.com/batch/81001/delete-items", false]]) assert.strictEqual(IN.inPushAllowed(m, u), want, m + " " + u);
  ok("the one push allowed is to Staged, on TCGplayer, nothing else");

  console.log("9. Intake page: Staged -> Calculate!, then Clear Staged, upload with copies, Move to Live after review");
  // the batch as pushed: kept copies 1001 x1, 1003 x2 (Gamma, two scans), 1004 x1, 1006 x1; Live already holds one Gamma
  const stg = (id, name, price, add) => { const r = card(id, name, price, 0); r[13] = String(add); return r; };
  const PUSHED = () => [stg(1001, "Alpha", 6.71, 1), stg(1003, "Gamma", 0.69, 2), stg(1004, "Delta", 11.31, 1), stg(1006, 'Epsilon, the "big" one', 35.9, 1)];
  const priced = (rows, ps) => rows.map((r) => { const c = r.slice(); c[14] = ps[c[0]].toFixed(2); return c; });
  const PRICES = { 1001: 12, 1003: 0.99, 1004: 14, 1006: 15 };
  const stTxt = () => page.$eval("#gst", (e) => e.textContent), upTxt = () => page.$eval("#ust", (e) => e.textContent), logTxt = () => page.$eval("#ulog", (e) => e.textContent);
  const fresh9 = () => { M.live = freshLive(); M.live.push(card(1003, "Gamma", 1, 1)); M.cat = PUSHED(); M.staged = PUSHED(); M.calls = []; M.sheetCalls = []; M.upRows = priced(PUSHED(), PRICES); M.misread = false; M.refuse = ""; M.extraStaged = false; M.short = false; M.failMove = false; M.failClear = false; M.dropMove = false; M.sent = ""; M.failMark = false; M.noPrint = false; M.seq = []; M.stWhy = ""; M.stNote = ""; };
  fresh9();
  await page.evaluate(() => localStorage.setItem("puPend", JSON.stringify({ at: 1 })));
  await page.click("#getst"); await page.waitForFunction(() => /still waiting to be logged/.test(document.getElementById("gst").textContent));
  assert(!M.sheetCalls.some((b) => b.op === "stagedsave")); await page.evaluate(() => localStorage.removeItem("puPend"));
  ok("a price round not yet logged blocks Get Staged (Calculate! untouched)");
  M.staged = [];
  await page.click("#getst"); await page.waitForFunction(() => /Staged is empty/.test(document.getElementById("gst").textContent)); ok("empty Staged says to push first");
  M.staged = PUSHED(); M.staged[1][13] = "1";
  await page.click("#getst"); await page.waitForFunction(() => /adds 4 copies and the batch keeps 5/.test(document.getElementById("gst").textContent));
  assert.deepStrictEqual(await page.$$eval("#stdiff tbody tr", (rs) => rs.map((r) => r.textContent)), ["100321"]);
  assert(!M.sheetCalls.some((b) => b.op === "stagedsave")); ok("a copy short: stops, names the card (keeps 2, Staged 1), Calculate! untouched");
  M.staged = PUSHED(); M.staged.push(card(7777, "Someone else's card", 3, 0)); M.staged[4][13] = "1";
  await page.click("#getst"); await page.waitForFunction(() => /adds 6 copies/.test(document.getElementById("gst").textContent)); ok("an extra card in Staged stops it");
  M.staged = PUSHED();
  await page.click("#getst"); await page.waitForFunction(() => /Calculate! holds Staged/.test(document.getElementById("gst").textContent));
  assert.strictEqual(M.sheetCalls.find((b) => b.op === "stagedsave").csv, toCSV(PUSHED())); assert(!M.calls.length);
  ok("exact Staged goes to the sheet as read (" + (await stTxt()).slice(0, 60) + "…); nothing written to TCGplayer");
  await page.click("#rdup"); await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent));
  assert.deepStrictEqual(await page.$$eval("#upflags tbody tr", (rs) => rs.map((r) => r.cells[0].textContent + " " + r.cells[6].textContent)), ["Gamma under half of market"]);
  assert(await page.$eval("#upgo", (e) => e.disabled)); await page.check("#looked"); assert(!(await page.$eval("#upgo", (e) => e.disabled)));
  ok("upload read: 4 cards, 5 copies; the price under half of market needs a tick before Send");
  const runOnly = async () => { await page.click("#updry"); await page.waitForFunction(() => !document.getElementById("updry").disabled && /Stopped|Check only/.test(document.getElementById("ulog").textContent), null, { timeout: 30000 }); return logTxt(); };
  let lt = await runOnly(); assert(/reads all 4 cards exactly/.test(lt) && /Check only: nothing was sent/.test(lt), lt);
  assert(!M.calls.length); ok("Check only: TCGplayer reads prices and copies right; no call to TCGplayer");
  M.misread = true; lt = await runOnly(); assert(/read the upload differently/.test(lt), lt); M.misread = false; assert(!M.calls.length); ok("a converter misread stops before anything is cleared");
  M.staged.push(card(7777, "Someone else's card", 3, 0)); lt = await runOnly(); assert(/Staged changed since you read the upload/.test(lt), lt); assert(!M.calls.length);
  M.staged = PUSHED(); ok("Staged changed since the review: stops, nothing cleared");
  await page.click("#upgo"); await page.waitForTimeout(1200); await page.click("#upgo");
  assert(/Cancelled/.test(await logTxt())); await page.waitForTimeout(5000); assert(!M.calls.length); ok("Send counts down and a second tap cancels: nothing sent");
  assert(!M.seq.includes("costs") && await page.$eval("#costs", (e) => e.hidden), "no cost run before a Send");
  await page.evaluate(() => localStorage.setItem("inCostsDue", String(Date.now())));   // as a filing that left its costs for later does
  await page.click("#upgo");
  await page.waitForFunction(() => /Done here|Stopped/.test(document.getElementById("ulog").textContent), null, { timeout: 60000 });
  lt = await logTxt(); assert(/Done here\. The check that Live shows it runs below/.test(lt), lt);
  assert.strictEqual(await page.$eval("#sres", (e) => e.dataset.st + "|" + e.hidden), "done|false"); assert(/is sent/.test(await page.$eval("#sresh", (e) => e.textContent)));
  assert(!(await page.$eval("#udet", (e) => e.open)) && !(await page.$eval("#snext", (e) => e.hidden)));
  ok("Send ends on one plain line (sent, nothing more to do), the run's lines folded under it");
  await page.waitForFunction(() => /Costs matched in the background/.test(document.getElementById("costs").textContent), null, { timeout: 20000 });
  const ct = await page.$eval("#costs", (e) => e.textContent + "|" + e.children.length);
  assert(/Costs matched in the background \(\d+ s\)\. Costs: Matched now: 3 card\(s\), \$12\.00 of cost\. Left blank: 2 \(Cost Review tab\)\. <b>x<\/b>\|0$/.test(ct), ct);
  assert.deepStrictEqual(M.seq.filter((x) => /^sheet:|movetolive|costs/.test(x)), ["sheet:moving", "movetolive", "sheet:live", "costs"]);
  assert.strictEqual(await page.evaluate(() => localStorage.getItem("inCostsDue")), null);
  ok("costs left by the filing are matched only after the sheet's Live mark, once, shown as text");
  assert(!(await page.$eval("#rdup", (e) => e.disabled)), "the page is free again as soon as the batch is moved and marked");
  await page.waitForFunction(() => /All 4 cards are Live/.test(document.getElementById("livebg").textContent), null, { timeout: 60000 });
  lt = await page.$eval("#livebg", (e) => e.textContent); assert(/All 4 cards are Live at their new price with their copies added/.test(lt), lt);
  ok("Send ends once the batch is moved and the sheet knows; the Live readout finishes below, by itself");
  if (!process.env.SHOT) {
    await page.click("#snext");
    await page.waitForFunction(() => document.getElementById("s2").hidden && document.getElementById("sres").hidden && !document.getElementById("ulog").children.length && /Tap your batch|No batches/.test(document.getElementById("lst").textContent), null, { timeout: 20000 });
    assert(/All 4 cards are Live/.test(await page.$eval("#livebg", (e) => e.textContent)) && !(await page.$$eval(".bname", (b) => b.some((x) => x.textContent))));
    ok("Start the next batch: a clean page with nothing of the last batch but its one sent line");
    await page.evaluate(() => { localStorage.setItem("inMixOk", JSON.stringify({ 81001: { ok: { "first+set": "9" }, fix: {} } })); });
    await page.click("#batches tbody tr"); await page.waitForFunction(() => /Read /.test(document.getElementById("rst").textContent), null, { timeout: 20000 });
    assert(!(await page.$eval("#s2", (e) => e.hidden)) && await page.$eval("#mxg .mxg", (e) => !e.classList.contains("done") && !!e.querySelector(".cr")));
    ok("a tick given for other cards does not fold a group: its cards show again");
  }
  assert.deepStrictEqual(M.calls.filter((c) => c !== "uploadexportcsv"), ["clearstagedinventory", "initializeexportcsv", "finalizeexportcsv", "movetolive"]);
  const L = (id) => M.live.find((x) => x[0] === String(id));
  assert.deepStrictEqual([L(1001)[14], L(1001)[12], L(1003)[14], L(1003)[12], L(1006)[14]], ["12.00", "1", "0.99", "3", "15.00"]);
  assert.strictEqual(await page.evaluate(() => localStorage.getItem("inStagedBak")), null); assert(await page.$eval("#bakdl", (e) => e.hidden));
  ok("Send: Staged saved, cleared, upload with copies (Gamma 1 + 2 = 3), Move to Live, Live checked; the saved Staged file is gone once the batch is Live");
  const sq = M.seq.filter((x) => /^sheet:|movetolive/.test(x));
  assert.deepStrictEqual(sq, ["sheet:moving", "movetolive", "sheet:live"], sq.join()); assert.strictEqual(M.sent, "live");
  ok("the sheet is told \"moving\" before Move to Live and \"live\" after it");
  if (process.env.SHOT) await page.evaluate(() => scrollTo(0, 0)), await page.screenshot({ path: process.env.SHOT, fullPage: true });
  await page.click("#rdup"); await page.waitForFunction(() => /already went to Live/.test(document.getElementById("ust").textContent));
  assert(await page.$eval("#upgo", (e) => e.disabled)); ok("after a send, the same upload can't go again");
  // the batch pushed to Staged a second time after it went Live (the double listing Derek named, 2026-12-21)
  M.staged = PUSHED(); M.calls = [];
  await page.click("#rdup"); await page.waitForFunction(() => /already went to Live/.test(document.getElementById("ust").textContent));
  assert(await page.$eval("#upgo", (e) => e.disabled) && await page.$eval("#updry", (e) => e.disabled) && await page.$eval("#mvw", (e) => e.hidden)); assert(!M.calls.length);
  ok("the same batch pushed to Staged again after it went Live: the upload is not handed over, Send stays off, no way round it on the page");
  M.stWhy = "Staged holds a batch that was sent before: exactly these cards and copies already went to Live on Dec 21, 3:05 PM (batch 82). Nothing was changed.";
  await page.click("#getst"); await page.waitForFunction(() => /sent before/.test(document.getElementById("gst").textContent)); M.stWhy = "";
  ok("...and Get Staged says so first");
  fresh9(); M.refuse = "1004";
  await page.click("#rdup"); await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent)); await page.check("#looked");
  await page.click("#upgo"); await page.waitForFunction(() => /Stopped/.test(document.getElementById("ulog").textContent), null, { timeout: 60000 });
  lt = await logTxt(); assert(/refused 1 card\(s\) \(1004\), so it was NOT moved to Live/.test(lt) && /taken back out of Staged/.test(lt), lt);
  assert(!M.calls.includes("movetolive") && M.calls.includes("rollbackexportcsv") && !M.staged.length);
  ok("a card TCGplayer refuses: stops before Move to Live and takes the partial batch back out of Staged");
  fresh9(); M.failClear = true;
  await page.click("#rdup"); await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent)); await page.check("#looked");
  await page.click("#upgo"); await page.waitForFunction(() => /Stopped/.test(document.getElementById("ulog").textContent), null, { timeout: 60000 });
  lt = await logTxt(); assert(!M.calls.includes("initializeexportcsv") && /Staged still holds the batch as you pushed it and nothing was sent/.test(lt) && !/import|push the batch again/.test(lt), lt);
  ok("Clear Staged refused, Staged untouched: nothing uploaded, and it doesn't tell you to put anything back");
  M.clearThenFail = true; M.staged = PUSHED(); M.calls = [];
  await page.click("#rdup"); await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent)); await page.check("#looked");
  await page.click("#upgo"); await page.waitForFunction(() => /Stopped/.test(document.getElementById("ulog").textContent), null, { timeout: 60000 });
  lt = await logTxt(); M.failClear = false; M.clearThenFail = false;
  assert(!M.calls.includes("initializeexportcsv") && /Do ONE of these, not both/.test(lt), lt); assert.strictEqual((await page.evaluate(() => JSON.parse(localStorage.getItem("inStagedBak")))).text, toCSV(PUSHED()));
  ok("Clear Staged answered with an error but Staged is empty: Staged as it was is kept to download, says to put it back one way only");
  const sendIt = async () => { await page.click("#rdup"); await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent)); await page.check("#looked");
    const n0 = await page.$$eval("#livebg li", (a) => a.length);
    await page.click("#upgo"); await page.waitForFunction((n) => { const a = document.querySelectorAll("#livebg li"); return /Stopped/.test(document.getElementById("ulog").textContent) || (a.length > n && /are Live|Not showing|couldn't check/.test(a[a.length - 1].textContent)); }, n0, { timeout: 60000 });
    return (await logTxt()) + " " + await page.$$eval("#livebg li", (a, n) => a.slice(n).map((x) => x.textContent).join(" "), n0); };
  fresh9(); M.failMark = true; lt = await sendIt();
  assert(/couldn't note this Send/.test(lt) && /NOT moved to Live/.test(lt) && /Send again/.test(lt), lt); assert(!M.calls.includes("movetolive"));
  ok("the sheet can't note the Send: nothing is moved to Live");
  const stuck = async () => { await page.click("#rdup"); await page.waitForFunction(() => /never reported back/.test(document.getElementById("ust").textContent));
    assert(!(await page.$eval("#mvw", (e) => e.hidden)) && await page.$eval("#mvgo", (e) => e.disabled) && await page.$eval("#upgo", (e) => e.disabled)); };
  // TCGplayer answers the move with an error: only Live can say whether it moved (an error page can come back while the move runs)
  fresh9(); M.failMove = true; lt = await sendIt();
  assert(/NOT clear whether the batch went Live/.test(lt) && /Don't push the batch again/.test(lt) && !/Send again/.test(lt), lt);
  assert.deepStrictEqual(M.seq.filter((x) => /^sheet:|movetolive/.test(x)), ["sheet:moving", "movetolive"]); assert.strictEqual(M.sent, "moving");
  assert.strictEqual(await page.evaluate(() => localStorage.getItem("inStagedBak")), null);
  ok("Move to Live answered with an error: the mark stays, no file is left to import, nothing says to send or push again");
  M.failMove = false; M.calls = []; await stuck(); assert(!M.calls.length);
  M.early = true; await page.check("#mvchk"); await page.click("#mvgo"); await page.waitForFunction(() => /too early to tell/.test(document.getElementById("ust").textContent)); assert.strictEqual(M.sent, "moving"); M.early = false;
  ok("...asked too soon, the sheet says to wait (Live lags)");
  await page.waitForFunction(() => !document.getElementById("mvgo").disabled); await page.click("#mvgo"); await page.waitForFunction(() => /did not go through/.test(document.getElementById("ust").textContent)); assert.strictEqual(M.sent, "notlive");
  lt = await sendIt(); assert(/All 4 cards are Live/.test(lt), lt); assert.strictEqual(M.live.find((x) => x[0] === "1003")[12], "3");
  ok("...Live shows none of the new copies: the batch can be read and sent again, copies added once");
  // Live lags the move: the page is free at once, the readout goes on below and keeps the lock a Price update needs
  fresh9(); M.lag = 1; await page.evaluate(() => { document.getElementById("ust").textContent = ""; });
  await page.click("#rdup"); await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent)); await page.check("#looked");
  await page.waitForFunction(() => !document.getElementById("upgo").disabled); await page.click("#upgo"); await page.waitForFunction(() => /Sending in/.test(document.getElementById("upgo").textContent));
  const held = () => page.evaluate(async () => (await navigator.locks.query()).held.some((l) => l.name === "pu-apply"));
  const n9 = await page.$$eval("#livebg li", (a) => a.length);
  await page.waitForFunction((n) => { const a = document.querySelectorAll("#livebg li");
    return /Done here/.test(document.getElementById("ulog").textContent) && a.length > n && !document.getElementById("rdup").disabled; }, n9, { timeout: 60000 });
  const mid = await page.$$eval("#livebg li", (a) => a[a.length - 1].textContent);
  assert(/checking Live…|so far…/.test(mid), mid); assert(await held(), "the Live readout keeps the apply lock");
  await page.waitForFunction((n) => { const a = document.querySelectorAll("#livebg li"); return a.length > n && /are Live/.test(a[a.length - 1].textContent); }, n9, { timeout: 60000 });
  await page.waitForTimeout(300); assert(!(await held()), "the lock is let go when the readout ends");
  assert.deepStrictEqual(M.seq.filter((x) => /^sheet:|movetolive/.test(x)), ["sheet:moving", "movetolive", "sheet:live"]);
  M.lag = 0; ok("Live lags: Send is over and the page is free, the Live readout runs on below holding the apply lock until it ends");
  // the next batch's Check only pressed while the last readout still runs: it waits for it and then runs, it is not refused
  fresh9(); await page.evaluate(() => { window.__puLiveWait = [3000, 1, 200]; document.getElementById("ust").textContent = ""; });
  await page.click("#rdup"); await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent)); await page.check("#looked");
  await page.waitForFunction(() => !document.getElementById("upgo").disabled); await page.click("#upgo");
  await page.waitForFunction(() => /Done here/.test(document.getElementById("ulog").textContent), null, { timeout: 60000 });
  M.sent = ""; M.staged = PUSHED(); M.live = freshLive(); M.live.push(card(1003, "Gamma", 1, 1)); M.calls = [];
  await page.evaluate(() => { document.getElementById("ust").textContent = ""; });
  await page.click("#rdup"); await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent)); await page.check("#looked");
  assert(await held(), "the last readout is still running"); await page.click("#updry");
  await page.waitForFunction(() => /Waiting for the last batch/.test(document.getElementById("ulog").textContent));
  await page.waitForFunction(() => !document.getElementById("updry").disabled && /Stopped|Check only/.test(document.getElementById("ulog").textContent), null, { timeout: 30000 });
  lt = await logTxt(); assert(!/Stopped/.test(lt) && /Check only/.test(lt), lt); assert(!M.calls.length);
  await page.evaluate(() => { window.__puLiveWait = [100, 1, 200]; }); await page.waitForTimeout(300); assert(!(await held()));
  ok("Check only for the next batch during the last readout: waits for it, then runs; not refused, and the lock is let go after");
  // the Live check gives up while nobody watches: it is saved, a red box says so, and the next Send waits for it
  const boxTxt = (pg) => (pg || page).$eval("#livebox", (e) => (e.hidden ? "" : e.textContent));
  const logOf = () => page.evaluate(() => JSON.parse(localStorage.getItem("inLiveLog") || "[]"));
  // (the test above swapped Live under its first readout, so that one ended "look": the box is up; clear it with the tick)
  assert((await logOf()).slice(0, -1).every((x) => x.st === "ok" && !x.expect) && (await logOf()).pop().st === "look", JSON.stringify(await logOf()));
  await page.waitForFunction(() => !document.getElementById("livebox").hidden); await page.click("#livebox .lb button:nth-child(2)");
  await page.waitForFunction(() => document.getElementById("livebox").hidden);
  ok("Live checks that ended well are saved as ok with no box; one that did not shows the box until your tick");
  fresh9(); M.lag = 99; lt = await sendIt();
  assert(/Not showing/.test(lt), lt); await page.waitForFunction(() => !document.getElementById("livebox").hidden);
  assert(/needs a look before the next Send/.test(await boxTxt()) && /PKM-TEST/.test(await boxTxt()) && /Not showing/.test(await boxTxt()), await boxTxt());
  let lb9 = (await logOf()).pop(); assert(lb9.st === "look" && lb9.expect && Object.keys(lb9.before).length === Object.keys(lb9.expect).length, JSON.stringify(lb9));
  M.sent = ""; M.staged = PUSHED(); M.calls = []; M.seq = [];
  lt = await sendIt(); assert(/Stopped: batch PKM-TEST was sent earlier and its Live check needs a look first/.test(lt) && /Nothing was sent/.test(lt), lt);
  assert(!M.calls.length && !M.seq.length, "a Send blocked by an open Live check calls nothing");
  ok("the Live check gave up: saved, red box, and the next Send is refused before anything is read or sent");
  // a second tab (or the page reopened later) shows the same box
  const pg2 = await ctx.newPage(); await pg2.goto(ORIGIN + "/intake.html"); await pg2.waitForFunction(() => !document.getElementById("livebox").hidden);
  assert(/Not showing/.test(await boxTxt(pg2))); await pg2.close();
  ok("...and the box is there when the page is opened again");
  M.lag = 0; await page.click("#livebox .lb button");   // Check Live again: Live shows it now
  await page.waitForFunction(() => document.getElementById("livebox").hidden, null, { timeout: 30000 });
  lb9 = (await logOf()).pop(); assert(lb9.st === "ok" && !lb9.expect, JSON.stringify(lb9)); await page.waitForTimeout(300); assert(!(await held()));
  M.lag = 0;   // the mock counts it down past zero
  ok("Check Live again: Live shows every card now, the box goes and the lock is let go");
  // a check that never finished (tab closed mid-check): asked about on the next visit, cleared only by a look or a tick
  await page.evaluate(() => { const a = JSON.parse(localStorage.getItem("inLiveLog")); a.push({ k: Date.now() - 3600e3, name: "PKM-OLD", st: "checking", text: "", before: { 1003: 1 }, expect: { 1003: { q: 5, p: 9.99 } }, ack: "" }); localStorage.setItem("inLiveLog", JSON.stringify(a)); });
  const pg3 = await ctx.newPage(); await pg3.goto(ORIGIN + "/intake.html"); await pg3.waitForFunction(() => !document.getElementById("livebox").hidden);
  assert(/PKM-OLD/.test(await boxTxt(pg3)) && /never finished/.test(await boxTxt(pg3)), await boxTxt(pg3));
  await pg3.click("#livebox .lb button"); await pg3.waitForFunction(() => /Not showing/.test(document.getElementById("livebox").textContent), null, { timeout: 30000 });
  assert((await logOf()).pop().st === "look"); await pg3.click("#livebox .lb button:nth-child(2)"); await pg3.waitForFunction(() => document.getElementById("livebox").hidden);
  assert((await logOf()).pop().ack); await pg3.close(); await page.waitForFunction(() => document.getElementById("livebox").hidden);
  ok("a check that never finished is shown on the next visit; Check Live again that still finds cards missing keeps the box; only your tick clears it");
  // review round: an unfinished check stays on screen when it stops a Send; "more copies" is never closed by a re-check; a broken list is a problem too
  const inject = (e) => page.evaluate((e) => { let a = []; try { a = JSON.parse(localStorage.getItem("inLiveLog")); } catch (_) {} if (e) { a.push(e); localStorage.setItem("inLiveLog", JSON.stringify(a)); } window.dispatchEvent(new Event("focus")); }, e);
  const boxUp = () => page.waitForFunction(() => !document.getElementById("livebox").hidden), boxGone = () => page.waitForFunction(() => document.getElementById("livebox").hidden);
  await inject({ k: Date.now() - 7200e3, name: "PKM-GONE", st: "checking", text: "", before: { 1003: 1 }, expect: { 1003: { q: 2, p: 0.99 } }, ack: "" }); await boxUp();
  M.sent = ""; M.staged = PUSHED(); M.calls = []; M.seq = [];
  lt = await sendIt(); assert(/its Live check needs a look first/.test(lt), lt); await page.waitForTimeout(400);
  assert(/PKM-GONE/.test(await boxTxt()) && /never finished/.test(await boxTxt()) && !M.calls.length, await boxTxt());
  await page.click("#livebox .lb button:nth-child(2)"); await boxGone();
  ok("a Send stopped by a check that never finished leaves the red box on screen, with its tick");
  await inject({ k: Date.now() - 3000e3, name: "PKM-OVER", st: "look", ov: true, text: "More copies than the batch added.", before: { 1003: 1 }, expect: { 1003: { q: 2, p: 0.99 } }, ack: "" }); await boxUp();
  await page.click("#livebox .lb button"); await page.waitForFunction(() => /earlier check saw more copies/.test(document.getElementById("livebox").textContent), null, { timeout: 30000 });
  assert((await logOf()).pop().st === "look"); await page.waitForTimeout(300); assert(!(await held()));
  await page.waitForFunction(() => !document.querySelector("#livebox .lb button:nth-child(2)").disabled); await page.click("#livebox .lb button:nth-child(2)"); await boxGone();
  ok("a check that once saw more copies than the batch added is not closed by a later check, only by your tick");
  await page.evaluate(() => { localStorage.setItem("inLiveLog", "{broken"); window.dispatchEvent(new Event("focus")); }); await boxUp();
  assert(/could not be read/.test(await boxTxt())); await page.click("#livebox .lb button:nth-child(2)"); await boxGone();
  assert(Array.isArray(await logOf()));
  ok("a saved list that can't be read shows as something to look at, and your tick writes a clean one");
  // the move went through but its answer was lost: the tick can't unblock it
  fresh9(); M.dropMove = "moved"; lt = await sendIt();
  assert(/NOT clear whether the batch went Live/.test(lt), lt); assert.strictEqual(M.sent, "moving"); assert.strictEqual(M.live.find((x) => x[0] === "1003")[12], "3");
  M.dropMove = false; M.staged = PUSHED(); M.calls = []; await stuck();
  await page.check("#mvchk"); await page.click("#mvgo"); await page.waitForFunction(() => /DID go Live/.test(document.getElementById("ust").textContent));
  assert.strictEqual(M.sent, "live"); assert(await page.$eval("#mvw", (e) => e.hidden)); assert(!M.calls.length);
  await page.click("#rdup"); await page.waitForFunction(() => /already went to Live/.test(document.getElementById("ust").textContent)); assert(await page.$eval("#upgo", (e) => e.disabled));
  assert.strictEqual(M.live.find((x) => x[0] === "1003")[12], "3");
  ok("Move to Live went through but its answer was lost, batch pushed again, tick given: Live shows the copies, so it is marked Live and never sent again");
  fresh9(); M.noPrint = true;
  await page.click("#rdup"); await page.waitForFunction(() => /older than this page/.test(document.getElementById("ust").textContent)); assert(await page.$eval("#upgo", (e) => e.disabled));
  ok("a Pull Sheet script without the send marks: the page won't send");
  // a batch switched midway: steps 4-6 forget the other batch
  fresh9(); QL_TWO = true;
  await page.click("#rdup"); await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent));
  await page.click("#list"); await page.waitForFunction(() => document.querySelectorAll("#batches tbody tr").length === 2);
  await page.click("#batches tbody tr:nth-child(2)"); await page.waitForFunction(() => /PKM-OTHER/.test(document.getElementById("bname").textContent));
  assert(await page.$eval("#upgo", (e) => e.disabled) && await page.$eval("#updry", (e) => e.disabled) && !(await upTxt()) && !(await stTxt()));
  assert.strictEqual(await page.$eval("#sst", (e) => e.textContent), ""); assert(/PKM-OTHER/.test(await page.$eval("#s4 .bname", (e) => e.textContent)));
  await page.waitForSelector("button[data-all='2']"); await page.click("button[data-all='2']"); await page.click("#b3 tbody tr:nth-child(2) label:nth-child(3) input");
  M.stWhy = "Batch Import holds batch PKM-TEST, and the page has batch PKM-OTHER open: save batch PKM-OTHER (step 3) first, or pick batch PKM-TEST. Nothing was changed.";
  await page.click("#getst"); await page.waitForFunction(() => /holds batch PKM-TEST/.test(document.getElementById("gst").textContent));
  assert.strictEqual(M.sheetCalls.filter((b) => b.op === "stagedsave").pop().batch, "PKM-OTHER"); M.stWhy = ""; QL_TWO = false;
  await page.click("#batches tbody tr:nth-child(1)"); await page.waitForFunction(() => /PKM-TEST/.test(document.getElementById("bname").textContent));
  ok("another batch picked midway: the review of the first is dropped, and Get Staged names the batch so the sheet can refuse a mix");
  await page.waitForFunction(() => /^Read /.test(document.getElementById("rst").textContent));
  await page.evaluate(() => { const r = document.querySelectorAll("#batches tbody tr"); r[0].click(); r[1].click(); });   // the second tap lands while the first is still reading
  assert(/Still working on batch PKM-TEST/.test(await page.$eval("#lst", (e) => e.textContent)) && await page.$eval("#batches tbody tr:nth-child(1)", (e) => e.classList.contains("on")));
  await page.waitForFunction(() => /^Read /.test(document.getElementById("rst").textContent)); assert(/PKM-TEST/.test(await page.$eval("#bname", (e) => e.textContent)));
  ok("a batch tapped while a step runs is not switched, and the page says so");
  // ---- 10: File the batch (New batch (2) run from the page) ----
  const fTxt = () => page.$eval("#fst", (e) => e.textContent), runs = () => M.sheetCalls.filter((b) => b.op === "intakerun");
  const ASK1 = { id: "Intake batch", kind: "text", title: "Intake batch", lines: ["Leave blank for new batch 82.", "To put these cards behind an older batch, type its number (for example 77)."] };
  const ASK2 = { id: "File 5 NM cards here?", kind: "pick", title: "File 5 NM cards here?", lines: ["→ behind batch 11's last card (column 1) as #450-454."], options: ["YES", "NO", "CANCEL"] };
  const FILED = { ok: true, state: "filed", as: "00082", where: ["→ New batch 82 (#1-5), back of column 9."], msgs: [{ title: "✅ Upload ready", lines: ["📦 5 cards added. File them in scan order (front = last scanned):", "→ New batch 82 (#1-5), back of column 9.", "Next: download CSV → clear staged → upload → check counts → Move to Live."], details: [] }] };
  fresh9(); M.run = null;
  await page.click("#file"); await page.waitForFunction(() => /older than this page/.test(document.getElementById("fst").textContent));
  ok("a Pull Sheet script without the new step says to paste the newest script");
  M.run = (b) => { const a = b.answers || {}; if (!("Intake batch" in (a.prompts || {}))) return { ok: true, state: "ask", ask: ASK1 }; if (!(a.asks || {})[ASK2.id]) return { ok: true, state: "ask", ask: ASK2 }; return FILED; };
  M.sheetCalls = [];
  await page.click("#file"); await page.waitForSelector("#ask:not([hidden]) #askin");
  assert(/new batch 82/.test(await page.$eval("#ask", (e) => e.textContent)));
  await page.fill("#askin", "7x"); await page.click("#askok"); await page.waitForTimeout(200); assert.strictEqual(runs().length, 1);
  await page.fill("#askin", ""); await page.click("#askok"); await page.waitForSelector('#ask:not([hidden]) button[data-ans="NO"]');
  assert.strictEqual(runs()[1].answers.prompts["Intake batch"], ""); ok("the batch number is asked on the page (only a number or blank is sent)");
  await page.click('#ask button[data-ans="CANCEL"]'); await page.waitForFunction(() => /Stopped: nothing was added/.test(document.getElementById("fst").textContent));
  assert.strictEqual(runs().length, 2); ok("Stop on a placement question sends nothing more");
  await page.click("#file"); await page.waitForSelector("#ask:not([hidden]) #askin"); await page.click("#askok");
  await page.waitForSelector('#ask:not([hidden]) button[data-ans="NO"]');
  if (process.env.SHOT2) await (await page.$("#s4b")).screenshot({ path: process.env.SHOT2 });
  await page.click('#ask button[data-ans="NO"]');
  await page.waitForFunction(() => /Filed as batch 82/.test(document.getElementById("fst").textContent));
  assert.strictEqual(runs().pop().answers.asks[ASK2.id], "NO");
  await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent));
  assert(/New batch 82 \(#1-5\), back of column 9/.test(await page.$eval("#flog", (e) => e.textContent)) && !/download CSV/.test(await page.$eval("#flog", (e) => e.textContent)));
  assert(!M.calls.length); ok("answers go back, the batch is filed, where to file shows, the upload is read by itself; nothing sent to TCGplayer");
  const FIXR = { ok: true, state: "stopped", filed: false, msgs: [{ title: "⛔ Intake stopped: nothing added", lines: ["1 in the batch, not in staged"], details: ["in the batch, not in staged: #3 <b>C</b> 3/102"] }],
    fix: { rows: [["Leave", "None", 3, "C 3/102 · near mint · Set", "", 4]], options: ["r4 · C 3/102 · Lightly Played Holofoil"] } };
  M.run = (b) => b.fixes ? FILED : (b.answers.prompts && "Intake batch" in b.answers.prompts) ? FIXR : { ok: true, state: "ask", ask: ASK1 };
  M.sheetCalls = [];
  await page.click("#file"); await page.waitForSelector("#ask:not([hidden]) #askin"); await page.click("#askok");
  await page.waitForSelector("#fixw:not([hidden]) #fixt tbody tr");
  assert(/#3 <b>C<\/b> 3\/102/.test(await page.$eval("#flog", (e) => e.textContent)) && !(await page.$("#flog b")));
  await page.selectOption("#fixt tbody tr select", "Use staged row"); await page.click("#fixgo");
  await page.waitForFunction(() => /Scan #3: pick its Staged row/.test(document.getElementById("fst").textContent)); assert.strictEqual(runs().length, 2);
  await page.selectOption("#fixt tbody tr td:nth-child(5) select", "r4 · C 3/102 · Lightly Played Holofoil"); await page.click("#fixgo");
  await page.waitForFunction(() => /Filed as batch 82/.test(document.getElementById("fst").textContent));
  assert.deepStrictEqual(runs().pop().fixes, [{ seq: "3", action: "Use staged row", staged: "r4 · C 3/102 · Lightly Played Holofoil" }]);
  assert.strictEqual(runs().pop().answers.prompts["Intake batch"], "");   // the batch answer goes along with the pairings
  if (process.env.SHOT3) await page.evaluate(() => scrollTo(0, 0)), await page.screenshot({ path: process.env.SHOT3, fullPage: true });
  ok("a card that doesn't match Staged is paired on the page (text only), then filed");
  // a batch filed but not sent is remembered: box here and on a second Intake tab, another batch needs a second tap
  {
    const u = await page.evaluate(() => JSON.parse(localStorage.getItem("inUnsent") || "null"));
    assert(u && u.as === "82" && u.name && u.at, JSON.stringify(u));
    assert(/is filed as batch 82 but NOT sent to TCGplayer/.test(await page.$eval("#unsentbox", (e) => (e.hidden ? "" : e.textContent))));
    const other = await page.evaluate((id) => { const r = [...document.querySelectorAll("#batches tbody tr")]; return r.length; }, u.id);
    if (other > 1) {
      const idx = await page.evaluate((nm) => [...document.querySelectorAll("#batches tbody tr")].findIndex((tr) => tr.cells[0].textContent !== nm) + 1, u.name);
      const before = await page.$eval(".bname", (e) => e.textContent);
      await page.click("#batches tbody tr:nth-child(" + idx + ")");
      assert(/filed but NOT sent to TCGplayer yet/.test(await page.$eval("#lst", (e) => e.textContent)));
      assert.strictEqual(await page.$eval(".bname", (e) => e.textContent), before);   // not switched on the first tap
    }
    const pgU = await ctx.newPage(); await pgU.goto(ORIGIN + "/intake.html"); await pgU.waitForFunction(() => !document.getElementById("unsentbox").hidden);
    await pgU.click("#unsentbox .lb button:nth-child(2)"); await pgU.waitForFunction(() => document.getElementById("unsentbox").hidden); await pgU.close();
    await page.waitForFunction(() => document.getElementById("unsentbox").hidden);   // the other tab hid it: this one follows
    assert.strictEqual(await page.evaluate(() => localStorage.getItem("inUnsent")), null);
    ok("a batch filed but not sent stays on screen (and in a new tab) until it is sent or dismissed; another batch needs a second tap");
  }

  console.log("11. One button: save, push to Staged (only when empty), Get Staged, File");
  {
    const cards = IN.inParse(INTAKE_CSV).cards, bins = { 1: "2", 2: "out" }, items = () => { QLP = {}; return scanItems(); };
    let pl = IN.inPushPlan(cards, bins, items());
    assert.deepStrictEqual(pl.ids.slice().sort(), [9001, 9003, 9004, 9005, 9006]); assert.strictEqual(pl.copies, 5);
    assert(/bin choice/.test(IN.inPushPlan(cards, { 1: "2" }, items()).why)); assert(/lists 5 scans/.test(IN.inPushPlan(cards, bins, items().slice(1)).why));
    let it = items(); it[2].productConditionId = 4242; assert(/scan #3 .*changed since/.test(IN.inPushPlan(cards, bins, it).why));
    it = items(); it[1].sequenceId = 1; assert(/listed twice/.test(IN.inPushPlan(cards, bins, it).why));
    it = items(); it[5].isPushed = true; pl = IN.inPushPlan(cards, bins, it); assert(pl.pushed && !pl.ids && /already pushed/.test(pl.why));
    it = items(); it[0].batchItemId = "x1"; assert(/usable id/.test(IN.inPushPlan(cards, bins, it).why));
    const c2 = cards.map((c) => Object.assign({}, c)); c2[2].qty = 2; assert(/quantity 2/.test(IN.inPushPlan(c2, bins, items()).why));
    ok("only the kept scans are pushed, each the card that was reviewed; a changed, missing, repeated or already pushed scan stops it");
    const D = (o) => Object.assign({ pushComplete: true, liveCount: 0, stagedCount: 5, itemsMissingPrices: [], itemsWithErrors: [] }, o);
    assert.strictEqual(IN.inPushDone(D({}), 5), ""); assert(/didn't finish/.test(IN.inPushDone(D({ pushComplete: false }), 5))); assert(/LIVE/.test(IN.inPushDone(D({ liveCount: 1 }), 5)));
    assert(/refused 1/.test(IN.inPushDone(D({ itemsWithErrors: [{}] }), 5))); assert(/no price/.test(IN.inPushDone(D({ itemsMissingPrices: [1] }), 5))); assert(/staged 4 of 5/.test(IN.inPushDone(D({ stagedCount: 4 }), 5)));
    assert(/didn't finish/.test(IN.inPushDone(null, 5)));
    ok("a push counts only when its own report says all in Staged, none Live, none refused");
  }
  const sTxt = () => page.$eval("#sst", (e) => e.textContent);
  const pick11 = async () => {
    await page.reload(); await page.waitForSelector("#flow:not([hidden])"); QL_UNID = 0;
    await page.click("#list"); await page.waitForSelector("#batches:not([hidden]) tbody tr");
    await page.click("#batches tbody tr"); await page.waitForFunction(() => /Read /.test(document.getElementById("rst").textContent), null, { timeout: 20000 });
    await page.click("button[data-all='2']"); await page.click("#b3 tbody tr:nth-child(2) label:nth-child(3) input");
  };
  const go11 = async (rx) => { await page.evaluate(() => { document.getElementById("sst").textContent = ""; }); await page.click("#go"); await page.waitForFunction((r) => new RegExp(r).test(document.getElementById("sst").textContent), rx, { timeout: 30000 }); return sTxt(); };
  const pushes = () => (QLP.pushes || []).length;
  const unmark = () => page.evaluate(() => localStorage.removeItem("inPushAt"));
  fresh9(); M.staged = []; QLP = {}; M.run = () => Object.assign({}, FILED, { costsDue: true, pre: 3.2, ticks: [[1, "Calculate! + Locations read"], [41.5, "Match CardComp costs"], [42, "<b>odd</b>"], [30, "back in time"], [62, "upload tab written"], ["x", "bad"]] }); await pick11();
  await page.waitForFunction(() => !document.getElementById("go").disabled);   // it opens once the box has said where the batch goes (or that the sheet will ask)
  assert(await page.$eval("#go", (e) => !e.disabled && e.classList.contains("main"))); assert(/pushes them to Staged \(only if Staged is empty\)/.test(await page.$eval("#savesum", (e) => e.textContent)));
  // the happy path, Staged's export trailing the push by two reads
  QL = []; QLP = { lag: 2, per: 4 }; M.sheetCalls = []; M.upRows = priced([stg(1001, "Card 1001", 1.5, 1), stg(1003, "Card 1003", 1.5, 2), stg(1004, "Card 1004", 1.5, 1), stg(1006, "Card 1006", 1.5, 1)], PRICES);
  let t11 = await go11("checked and filed|Stopped|needs you");
  assert(/Saved, pushed to Staged, checked and filed/.test(t11), t11);
  const tk = await page.evaluate(() => { const e = document.getElementById("took"); return e.hidden ? "" : e.textContent; });
  assert(/^Waiting so far on this batch: \d+ s\. Pull Sheet \d+ s in \d+ calls \(.*save \d+ s.*Get Staged \d+ s.*file \d+ s.*\) · TCGplayer \d+ s\. Inside file: Match CardComp costs 41 s, upload tab written 20 s, Listing History check 3 s(, outside the steps \d+ s)?\.$/.test(tk) && !/odd|back in time|bad/.test(tk), tk); ok("the page says where the waiting went: Pull Sheet per step, and TCGplayer");
  assert.strictEqual(pushes(), 1); assert.deepStrictEqual(QLP.pushes[0], { batchItemIds: QLP.pushes[0].batchItemIds, overwritePrices: false, pricingOption: "listingPrice" });
  assert.deepStrictEqual(QLP.pushes[0].batchItemIds.slice().sort(), [9001, 9003, 9004, 9005, 9006]);
  assert.deepStrictEqual(M.sheetCalls.map((b) => b.op).filter((o) => o !== "batchcheck"), ["batchsave", "stagedsave", "intakerun", "intakeupload"]);
  assert(M.sheetCalls.filter((b) => b.op === "intakerun").every((b) => b.costs === "later"), "every filing call asks for costs later");
  assert(Number(await page.evaluate(() => localStorage.getItem("inCostsDue"))) > Date.now() - 60000, "the filing's costsDue is remembered"); await page.evaluate(() => localStorage.removeItem("inCostsDue"));
  ok("File this batch asks the sheet to leave cost matching for after Send, and remembers it is due");
  assert.strictEqual(await page.evaluate(() => (JSON.parse(localStorage.getItem("inBins") || "{}")[81001] || {}).pin), "1", "once pushed, the batch's bins are settled");
  assert.strictEqual(M.sheetCalls.find((b) => b.op === "batchsave").push, true); assert.strictEqual(M.sheetCalls.find((b) => b.op === "batchsave").sid, "81001");
  assert(/Calculate! holds Staged/.test(await stTxt())); assert(/Filed as batch 82/.test(await fTxt()));
  await page.waitForFunction(() => /matches Staged/.test(document.getElementById("ust").textContent));
  assert.strictEqual(QL.filter((x) => /\/matched-items$/.test(x)).length, 2, "paged"); assert(!M.calls.some((c) => /clearstaged|movetolive|uploadexport/i.test(c.path || c)), "nothing on the Pricing page");
  assert(await page.$eval("#upgo", (e) => !e.disabled || !!document.getElementById("looked")));
  if (process.env.SHOT4) await page.evaluate(() => scrollTo(0, 0)), await page.screenshot({ path: process.env.SHOT4, fullPage: true });
  ok("one click: saved, pushed the 5 kept scans to Staged at their listing price, waited for Staged, filled Calculate!, filed, read the upload; nothing sent toward Live");
  // pressing it again with the batch sitting in Staged never pushes twice
  QLP.pushes = []; QLP.pushed = true; t11 = await go11("checked and filed|Stopped");
  assert(/already in Staged/.test(t11) && pushes() === 0, t11); ok("pressed again with exactly this batch in Staged: no second push, it carries on");
  // Staged holds something else
  M.staged = [stg(7777, "Someone else's card", 3, 1)]; QLP = {}; t11 = await go11("Stopped");
  assert(/push may still be landing\. Don't push and don't clear Staged/.test(t11) && pushes() === 0, t11); ok("Staged not this batch minutes after this page's push: told to wait, never to clear");
  await unmark(); M.sheetCalls = []; t11 = await go11("Stopped");
  assert(/Staged isn't empty/.test(t11) && /Nothing was saved or pushed/.test(t11) && pushes() === 0 && !M.sheetCalls.some((b) => b.op === "batchsave"), t11);
  ok("Staged not empty and not this batch: nothing saved, nothing pushed");
  // already pushed once and Staged is empty: it may be Live
  await page.evaluate(() => localStorage.setItem("inPushAt", JSON.stringify({ 81001: Date.now() - 60e3, 5: 1 }))); M.staged = []; QLP = {}; t11 = await go11("Stopped");
  assert(/this page already pushed this batch at .* Staged doesn't show it yet\. Don't push again/.test(t11) && pushes() === 0, t11); ok("Staged empty within 30 minutes of this page's push: no second push, whatever TCGplayer's fields say");
  await page.reload(); await page.waitForSelector("#flow:not([hidden])"); await pick11(); t11 = await go11("Stopped");
  assert(/already pushed this batch/.test(t11) && pushes() === 0, t11); ok("...also after a reload");
  await unmark(); M.staged = []; QLP = { pushed: true }; t11 = await go11("Stopped");
  assert(/already pushed once and Staged is empty, so the batch may already be Live\. Look up 2 or 3 of its cards in your Live inventory first/.test(t11) && pushes() === 0, t11); ok("a batch pushed before with Staged empty is never pushed again");
  // the sheet knows this scan batch went Live
  QLP = {}; M.pushWhy = "this Scan & Identify batch already went to Live on Dec 21, 3:05 PM (batch 82). Nothing was changed or pushed."; t11 = await go11("Stopped");
  assert(/already went to Live/.test(t11) && pushes() === 0, t11); M.pushWhy = ""; ok("the sheet refuses a scan batch that went Live before anything is pushed");
  M.oldScript = true; t11 = await go11("Stopped"); assert(/older than this page/.test(t11) && pushes() === 0, t11); M.oldScript = false; ok("a Pull Sheet script that can't make that check: no push");
  // a card fixed in Scan & Identify after the review
  QLP = { changed: 3 }; t11 = await go11("Stopped"); assert(/scan #3 .*changed since you reviewed/.test(t11) && pushes() === 0, t11); ok("a scan changed since the review: no push, Read again");
  QLP = { presale: 1 }; t11 = await go11("Stopped"); assert(/presale/.test(t11) && pushes() === 0, t11); ok("presale cards: left to Scan & Identify");
  await page.evaluate(() => localStorage.setItem("puPend", JSON.stringify({ at: 1 }))); QLP = {}; t11 = await go11("Stopped");
  assert(/price update is still waiting/.test(t11) && pushes() === 0, t11); await page.evaluate(() => localStorage.removeItem("puPend")); ok("a price update waiting to be logged: no push");
  // TCGplayer refuses one card of the push
  await unmark(); M.staged = []; QLP = { drop: 4 }; M.sheetCalls = []; t11 = await go11("Stopped");
  assert(/refused 1 card/.test(t11) && /DON'T push again/.test(t11) && pushes() === 1 && !M.sheetCalls.some((b) => b.op === "stagedsave" || b.op === "intakerun"), t11);
  ok("TCGplayer refuses a card of the push: stops, nothing filed, says not to push again");
  await page.click("#getst"); await page.waitForFunction(() => /adds 4 copies and the batch keeps 5/.test(document.getElementById("gst").textContent)); ok("...and Get Staged then names what Staged holds");
  await unmark(); M.staged = []; QLP = { live: 1 }; t11 = await go11("Stopped"); assert(/straight to LIVE/.test(t11), t11); ok("a push report with a Live count is shouted");
  await unmark(); M.staged = []; QLP = { fail: true }; t11 = await go11("Stopped"); assert(/HTTP 500/.test(t11) && /DON'T push again/.test(t11), t11); ok("TCGplayer errors on the push: treated as maybe pushed");
  // the answer to the push is lost but it landed: the next press finds the batch in Staged and carries on without pushing
  await unmark(); M.staged = []; QLP = { lost: true, lag: 99 }; t11 = await go11("Stopped"); assert(/DON'T push again/.test(t11) && M.staged.length === 0, t11);
  QLP.pushes = []; t11 = await go11("Stopped"); assert(/already pushed this batch at/.test(t11) && pushes() === 0, t11); ok("a push whose answer was lost and Staged still empty: the next press does not push");
  QLP.land(); QLP.land = null; assert.strictEqual(M.staged.length, 4);
  QLP.pushes = []; t11 = await go11("checked and filed|Stopped"); assert(/already in Staged/.test(t11) && pushes() === 0, t11); ok("a push whose answer was lost: the next press sees the batch in Staged and does not push again");
  // the batch needs an answer: the chain stops at step 5 and waits
  await unmark(); M.staged = []; QLP = {}; M.run = (b) => ("Intake batch" in ((b.answers || {}).prompts || {})) ? FILED : { ok: true, state: "ask", ask: ASK1 };
  t11 = await go11("needs you|Stopped|checked and filed"); assert(/Step 5 needs you/.test(t11), t11); await page.waitForSelector("#ask:not([hidden]) #askin"); await page.click("#askok");
  await page.waitForFunction(() => /Filed as batch 82/.test(document.getElementById("fst").textContent)); ok("the sheet's question still comes to you, then it files");
  // 2027-01-01 (Derek: "at what point can cardcomp start doing this without me messaging you each time"): step 3 shows where the
  // batch goes, asked from the Pull Sheet (read only), and filing answers the sheet's batch question with his pick
  assert(await page.$eval("#where", (w) => !w.hidden && /older than this page/.test(w.textContent)), "an older script: the box says the sheet will ask");
  const WH = (b) => ({ ok: true, n: b.n, conds: b.conds, options: [{ batch: 65, col: "7", start: 90, end: 89 + b.n, left: 67, shift: 244, colLeft: 684, colFull: 757 }, { batch: 68, col: "7", start: 100, end: 99 + b.n, left: 0, shift: 0 }], bad: [], fresh: { batch: 82, col: "9", room: 300, fits: true } });
  const reread = async () => { await page.click("#again"); await page.waitForFunction(() => /✓|Read/.test(document.getElementById("rst").textContent) && !document.getElementById("go").disabled, null, { timeout: 30000 }); };
  const whereTxt = () => page.$eval("#where", (w) => [...w.querySelectorAll("label")].map((l) => (l.querySelector("input").checked ? "[x] " : "[ ] ") + l.textContent).join(" || "));
  M.where = WH; M.sheetCalls = []; await reread(); await page.waitForSelector("#where label");
  const wq = M.sheetCalls.filter((b) => b.op === "intakewhere"); assert(wq.length === 1 && wq[0].n === 5 && Array.isArray(wq[0].conds) && wq[0].conds.length >= 1 && !("csv" in wq[0]) && Array.isArray(wq[0].cards) && wq[0].cards.reduce((t, c) => t + c[3], 0) === 5, JSON.stringify(wq));
  // the box has its room from the start: the gold button sits where it sat while the spot was still loading
  M.whereHold = true; await page.click("#again"); await page.waitForFunction(() => /Finding the spot/.test(document.getElementById("where").textContent) && !document.getElementById("again").disabled, null, { timeout: 30000 });
  assert(await page.$eval("#go", (b) => b.disabled) && !(await page.$eval("#save", (b) => b.disabled)), "the gold button waits for the spot, so a pick he has not seen is never sent");
  const goY = await page.$eval("#go", (b) => b.getBoundingClientRect().top + scrollY);
  M.sheetCalls = []; M.whereHold = false; await page.waitForSelector("#where label"); await page.waitForFunction(() => !document.getElementById("go").disabled);
 
  let wt = await whereTxt(); assert(/^\[x\] Behind batch 65 · column 7 · #90 to 94 · 244 cards behind it shift backSuggested \|\| \[ \] Behind batch 68 · column 7 · #100 to 104 · nothing behind it moves · sold out, keep its divider \|\| \[ \] New batch 82 · back of column 9 · #1 to 5$/.test(wt), wt);
  assert.strictEqual(await page.$eval("#go", (b) => b.getBoundingClientRect().top + scrollY), goY, "the gold button did not move when the spot loaded");
  ok("step 3 shows where the batch goes: the Pull Sheet's first spot suggested, the next one and a new batch under it, and the button stays put");
  const F65 = Object.assign({}, FILED, { as: "65 #90-94", where: ["→ behind batch 65's last card (column 7) as #90-94."] });
  const lastAns = () => { const r = M.sheetCalls.filter((b) => b.op === "intakerun").pop(); return r && r.answers.prompts["Intake batch"]; };
  await unmark(); M.staged = []; QLP = {}; M.run = (b) => { const v = ((b.answers || {}).prompts || {})["Intake batch"]; return v === "65" ? F65 : v === "" ? FILED : { ok: true, state: "ask", ask: ASK1 }; };
  t11 = await go11("needs you|Stopped|checked and filed"); assert(/checked and filed/.test(t11), t11);
  assert(lastAns() === "65" && await page.$eval("#ask", (a) => a.hidden) && /Filed as batch 65 #90-94/.test(await page.$eval("#fst", (e) => e.textContent)) && !/not the spot/.test(await page.$eval("#flog", (e) => e.textContent)));
  ok("the one button files behind the batch he picked without asking the batch number");
  await reread(); await page.waitForSelector("#where label"); await page.click('#where input[value="new"]');
  assert(/^\[ \] Behind batch 65/.test(await whereTxt()) && /^\[x\] New batch 82/m.test((await whereTxt()).split(" || ").pop()));
  await unmark(); M.staged = []; t11 = await go11("needs you|Stopped|checked and filed"); assert(/checked and filed/.test(t11) && lastAns() === "", t11 + " / " + lastAns());
  ok("picking the new batch sends a blank batch answer");
  // the sheet numbered the block differently from what step 3 showed: said in plain words, never hidden
  await reread(); await page.waitForSelector("#where label");
  await unmark(); M.staged = []; M.run = (b) => ("Intake batch" in ((b.answers || {}).prompts || {})) ? Object.assign({}, F65, { as: "65 #100-104" }) : { ok: true, state: "ask", ask: ASK1 };
  t11 = await go11("needs you|Stopped|checked and filed"); assert(/Filed as 65 #100-104, which is not the spot shown in step 3 \(Behind batch 65, column 7, #90 to 94\)/.test(await page.$eval("#flog", (e) => e.textContent)), await page.$eval("#flog", (e) => e.textContent));
  ok("a block the sheet numbered differently from the spot shown is flagged");
  // an answer that is not a clean list of spots is not shown, and the sheet's own question comes to him as before
  M.where = (b) => Object.assign(WH(b), { options: [{ batch: "<b>65</b>", col: "7", start: 90, end: 94, left: 1, shift: 0 }] });
  await reread(); await page.waitForFunction(() => /didn't say where/.test(document.getElementById("where").textContent)); assert(!(await page.$("#where label")));
  await unmark(); M.staged = []; M.run = (b) => ("Intake batch" in ((b.answers || {}).prompts || {})) ? FILED : { ok: true, state: "ask", ask: ASK1 };
  t11 = await go11("needs you|Stopped|checked and filed"); assert(/Step 5 needs you/.test(t11), t11); await page.waitForSelector("#ask:not([hidden]) #askin"); await page.click("#askok");
  await page.waitForFunction(() => /Filed as batch 82/.test(document.getElementById("fst").textContent));
  ok("an odd answer from the sheet shows no spot, and the batch question comes to him as before");
  M.where = null; await reread();
  // two clicks in one tick push once
  // a card swapped in Scan & Identify after the last look: Staged has the right copies but another card, so nothing is filed
  await unmark(); M.staged = []; QLP = { swap: true }; M.run = () => FILED; M.sheetCalls = []; t11 = await go11("Stopped|stopped|checked and filed");
  assert(/Staged check stopped/.test(t11) && /Don't push again and don't clear Staged/.test(t11) && !M.sheetCalls.some((b) => b.op === "stagedsave" || b.op === "intakerun"), t11);
  assert(/doesn't show the batch exactly as pushed/.test(await stTxt())); ok("after its own push, Staged with the right copies but another card is not filed");
  // bins and step 3 are locked while it runs
  await unmark(); M.staged = []; QLP = { lag: 4 }; await page.evaluate(() => { document.getElementById("sst").textContent = ""; document.getElementById("go").click(); });
  await page.waitForFunction(() => /Pushing|Checking Staged/.test(document.getElementById("sst").textContent));
  assert(await page.$eval("#b3 input", (e) => e.disabled) && await page.$eval("#save", (e) => e.disabled) && await page.$eval("button[data-all='1']", (e) => e.disabled));
  await page.waitForFunction(() => /checked and filed|Stopped/.test(document.getElementById("sst").textContent), null, { timeout: 30000 });
  assert(!(await page.$eval("#b3 input", (e) => e.disabled)) && !(await page.$eval("#go", (e) => e.disabled))); ok("bin choices and the save button are locked while the one button runs, open again after");
  await unmark(); M.staged = []; QLP = {}; M.run = () => FILED; await page.evaluate(() => { document.getElementById("sst").textContent = ""; const b = document.getElementById("go"); b.click(); b.click(); });
  await page.waitForFunction(() => /checked and filed|Stopped/.test(document.getElementById("sst").textContent), null, { timeout: 30000 }); assert.strictEqual(pushes(), 1); ok("a double click pushes once");
  QLP = {};
  await page.reload(); await page.waitForSelector("#flow:not([hidden])"); QL_401 = true;
  await page.click("#list"); await page.waitForFunction(() => /sign in to the Seller Portal/.test(document.getElementById("lst").textContent), null, { timeout: 20000 });
  QL_401 = false; ok("TCGplayer refusing says to sign in");
  const ij = fs.readFileSync(path.join(EXT, "intake.js"), "utf8");
  assert(!/onMessage|addEventListener\("message"/.test(ij)); assert(!/innerHTML|insertAdjacentHTML|document\.write/.test(ij));
  assert.strictEqual((ij.match(/executeScript/g) || []).length, 2); assert(/inAllowed\(method, url\)/.test(ij));
  assert.strictEqual((ij.match(/qlPush\(/g) || []).length, 2, "qlPush: defined once, called once"); assert(/inPushAllowed\("POST", url\)/.test(ij));
  assert.strictEqual((ij.match(/portalFetch\(/g) || []).length, 4, "the tab's fetch is reached only through ql, qlPush and qlCond");
  // conditions (Derek, 2027-01-01): one more write, its own gate, built in one place and called from condRun only
  assert.strictEqual((ij.match(/qlCond\(/g) || []).length, 3, "qlCond: defined once, called for the list and for one scan at a time"); assert(/inCondAllowed\("POST", url\) \|\| !body/.test(ij));
  { const both = ij + fs.readFileSync(path.join(EXT, "intake-core.js"), "utf8");
    assert(!/delete-items|push\/live/.test(both)); assert.strictEqual((both.match(/update-items/g) || []).length, 2, "the condition path is named once in the gate and once where the request is built");
    assert(!/update-items(?!-with-version)/.test(both)); }
  assert.deepStrictEqual([...new Set([...ij.matchAll(/inPage\(tabId, (\w+)/g)].map((m) => m[1]))].filter((x) => x !== "func").sort(), ["inTcgClear", "inTcgRollback", "puTcgConvert", "puTcgMove", "puTcgUpload"]);
  ok("intake.js: no message listener, text only; injects the checked Scan & Identify read and only the five Pricing page functions");
  M.seq = []; M.costsWhy = "the Pull Sheet is still busy"; QL_401 = false;
  await page.evaluate(() => localStorage.setItem("inCostsDue", String(Date.now() - 5 * 60e3))); await page.reload(); await page.waitForTimeout(6000);
  assert(!M.seq.includes("costs"), "costs due under 20 minutes are left for the Send");
  await page.evaluate(() => localStorage.setItem("inCostsDue", String(Date.now() - 30 * 60e3))); await page.reload();
  await page.waitForFunction(() => /Costs not matched yet/.test(document.getElementById("costs").textContent), null, { timeout: 20000 });
  assert(/still busy/.test(await page.$eval("#costs", (e) => e.textContent)) && await page.evaluate(() => !!localStorage.getItem("inCostsDue")), "a failed cost run stays due");
  M.costsWhy = ""; M.seq = []; await page.reload(); await page.waitForFunction(() => /Costs matched in the background/.test(document.getElementById("costs").textContent), null, { timeout: 20000 });
  assert.strictEqual(await page.evaluate(() => localStorage.getItem("inCostsDue")), null); assert.deepStrictEqual(M.seq, ["costs"]);
  ok("a cost run left over (tab closed, no Send) is asked for on a later load after 20 minutes; a failure keeps it due and says so");
  assert(/sheet0\(\{ op: "intakecosts" \}\)/.test(ij) && (ij.match(/intakecosts/g) || []).length === 1, "one cost call, no arguments");


  // ---- 12: a round with no one looking (Derek, 2026-12-22) ----
  console.log("12. a round by itself: only with the switch on and the worker's ticket; safe changes go, the rest waits");
  const AB = require(path.join(EXT, "auto-bg.js"));
  const auto = async (o, st) => {   // st: what chrome.storage holds when the page opens as #auto
    await open(Object.assign({ propose: { ok: true, sheet: "Pull Sheet", rows: (o && o.sheet) || SHEET } }, o)); APPR = (o && "appr" in o) ? o.appr : { v: 1, rows: [] };
    await page.evaluate((st) => { localStorage.removeItem("puAppr"); localStorage.removeItem("puApprNo"); localStorage.removeItem("puLast"); ["puPend", "puUndo", "puUndoCurve", "puCurveCopy"].forEach((k) => localStorage.removeItem(k)); sessionStorage.removeItem("__closedSelf"); window.name = "k";
      ["puAuto", "puAutoGo", "puAutoLast", "puCurveLast", "puRound", "puAutoSum", "puRoundErr", "puMailRuns", "puMailDone"].forEach((k) => { delete window.__store[k]; }); const s = JSON.parse(sessionStorage.getItem("__cs") || "{}");
      ["puAuto", "puAutoGo", "puAutoLast", "puCurveLast", "puCurveBack", "puRound", "puAutoSum", "puRoundErr", "puMailRuns", "puMailDone"].forEach((k) => { delete s[k]; }); Object.assign(s, st, { ghToken: "ghp_test" }); sessionStorage.setItem("__cs", JSON.stringify(s));
      if (st.pend) localStorage.setItem("puPend", JSON.stringify(st.pend)); }, Object.assign({}, st, { puAutoGo: st.puAutoGo === "now" ? { at: Date.now() } : st.puAutoGo }));
    await page.goto(ORIGIN + "/update.html#auto"); await page.reload();   // reload: same-page hash change does not load
  };
  const stored = (k) => page.evaluate((k) => JSON.parse(sessionStorage.getItem("__cs") || "{}")[k], k);
  const lastRes = (rx) => page.waitForFunction((s) => { const l = JSON.parse(sessionStorage.getItem("__cs") || "{}").puAutoLast; return l && new RegExp(s).test(l.res || ""); }, rx.source, { timeout: 40000 });
  const ON = { puAuto: { on: true, hour: 6 }, puAutoGo: "now" };

  await auto({}, { puAuto: { on: true, hour: 6 } }); await page.waitForTimeout(1200);
  assert.deepStrictEqual(writes(), []); assert.strictEqual(M.sheetCalls.length, 0); assert.strictEqual(await stored("puAutoLast"), undefined);
  ok("opened as #auto with no ticket from the worker: the page as usual, nothing read, nothing sent");
  await auto({}, { puAuto: { on: false, hour: 6 }, puAutoGo: "now" }); await page.waitForTimeout(1200);
  assert.deepStrictEqual(writes(), []); assert.strictEqual(M.sheetCalls.length, 0); assert.strictEqual(await stored("puAutoGo"), undefined);
  ok("switch off: a ticket does nothing and is used up");
  await auto({}, { puAuto: { on: true, hour: 6 }, puAutoGo: { at: Date.now() - 4 * 60e3 } }); await page.waitForTimeout(1200);
  assert.deepStrictEqual(writes(), []); assert.strictEqual(M.sheetCalls.length, 0);
  ok("a ticket over 3 minutes old does nothing");

  await auto({}, ON); await lastRes(/^sent /);
  assert.strictEqual(price("5001"), 11); assert.strictEqual(price("5003"), 2.2); assert.strictEqual(price("5005"), 8.5);
  assert.strictEqual(price("5004"), 40, "the big move waits"); assert.strictEqual(price("5002"), 4, "a cut to far under market waits"); assert.strictEqual(price("C-77"), 20); assert.strictEqual(price("5009"), 30);
  let rd = await stored("puRound"), al = await stored("puAutoLast");
  assert(rd && rd.v === 1 && rd.auto === true && rd.stop === "", JSON.stringify(rd)); assert.deepStrictEqual(rd.sent.map((r) => r[0]).sort(), ["5001", "5003", "5005", "5007"]);
  assert.deepStrictEqual(rd.sent.find((r) => r[0] === "5001"), ["5001", 10, 11]); assert.strictEqual(rd.up, 4); assert.strictEqual(rd.down, 0);
  assert.deepStrictEqual(rd.held.map((h) => h[0]).sort(), ["5002", "5004"]); assert(/under market/.test(rd.held.find((h) => h[0] === "5002")[3])); assert.strictEqual(rd.held.find((h) => h[0] === "5004")[3], "big move");
  assert(/^sent 4 price changes, 2 wait for you/.test(al.res), al.res); assert.strictEqual(await stored("puAutoGo"), undefined, "the ticket is used once");
  const applied = M.sheetCalls.find((c) => c.op === "applied"); assert(applied && applied.done.length === 4, "logged in the Pull Sheet like any round");
  assert.deepStrictEqual(applied.holds.map((h) => [h[0], h[4]]).sort(), [["5002", "held"], ["5004", "held"]]);
  await page.waitForFunction(() => sessionStorage.getItem("__closedSelf") === "1", null, { timeout: 8000 });
  ok("the round: 4 safe changes go Live, the big move and the cut to under market wait, photo and custom untouched; recorded, logged in the sheet, tab closed");
  assert(AB.paClean(rd) && AB.paClean(rd).sent.length === 4 && AB.paClean(rd).held.length === 2); ok("the round's record passes the worker's check as written");

  await auto({ staged: [card(1, "Something else", 5)] }, ON); await lastRes(/^stopped/);
  assert.deepStrictEqual(writes(), []); assert.strictEqual(price("5001"), 10); rd = await stored("puRound"); assert(/Staged/.test(rd.stop) && rd.sent.length === 0, JSON.stringify(rd));
  await page.waitForTimeout(4600); assert.strictEqual(await page.evaluate(() => sessionStorage.getItem("__closedSelf")), null, "a stop keeps the tab open");
  ok("Staged holds something: nothing sent, the stop is recorded with its reason, the tab stays");

  await auto({ appr: { fail: true } }, ON); await lastRes(/^stopped.*reviewed prices couldn't be checked/);
  assert.deepStrictEqual(writes(), []); ok("the reviewed-price list can't be read: nothing sent");

  const day12 = new Date().toISOString().slice(0, 10);
  await auto({ appr: { v: 1, rows: [["5001", 12.5, 10, day12]] } }, ON); await lastRes(/^sent /);
  assert.strictEqual(price("5001"), 10, "a reviewed card is never moved by a round by itself"); assert.strictEqual(price("5003"), 2.2); al = await stored("puAutoLast"); assert(/1 reviewed left alone/.test(al.res), al.res);
  ok("a card with a reviewed price is left exactly as it is (neither the sheet's price nor the reviewed one goes without him)");

  await auto({}, Object.assign({ pend: { at: new Date().toISOString(), undo: false, rows: [["5001", 10, 99]], holds: [], run: {} } }, ON)); await lastRes(/^stopped.*haven't all shown on Live/);
  assert.deepStrictEqual(writes(), []); ok("the last round still isn't on Live: no new round on top of it");

  const manyL = [], manyS = []; for (let i = 0; i < 12; i++) { manyL.push(card(6000 + i, "Slide " + i, 10)); manyS.push([String(6000 + i), 9.4, 10, "priced", "market"]); }
  await auto({ live: manyL, sheet: manyS }, ON); await lastRes(/^stopped.*off your listed value/);
  assert.deepStrictEqual(writes(), []); rd = await stored("puRound"); assert(/more than a round by itself may/.test(rd.stop)); ok("a round that takes over 4% off listed value sends nothing (6% here, which Apply would allow)");

  const wkL = [], wkS = []; for (let i = 0; i < 12; i++) { wkL.push(card(6100 + i, "Week " + i, 10)); wkS.push([String(6100 + i), 9.7, 10, "priced", "market"]); }
  await auto({ live: wkL, sheet: wkS }, Object.assign({ puAutoSum: [[Date.now() - 2 * 864e5, 4], [Date.now() - 4 * 864e5, 3.5], [Date.now() - 9 * 864e5, 500]] }, ON)); await lastRes(/^stopped.*in 7 days/);
  assert.deepStrictEqual(writes(), []); ok("3% today is fine alone, but with the week's earlier rounds it passes 8%: nothing sent (a round 9 days back no longer counts)");
  await auto({ live: wkL, sheet: wkS }, Object.assign({ puAutoSum: [[Date.now() - 2 * 864e5, 2]] }, ON)); await lastRes(/^sent 12 price changes/);
  { const su = await stored("puAutoSum"); assert(su.length === 2 && Math.abs(su[1][1] - 3.6) < 0.01, JSON.stringify(su)); } ok("a round that goes adds what it took off to the week's count");

  await auto({ sheet: SHEET.map((r) => [r[0], r[2], r[2], r[3], r[4]]) }, ON); await lastRes(/^nothing to change/);
  assert.deepStrictEqual(writes(), []); rd = await stored("puRound"); assert(rd.quiet === true); ok("nothing to change: quiet, nothing sent");

  await auto({ failMove: true }, ON); await lastRes(/^stopped/); rd = await stored("puRound"); assert(rd.stop && rd.sent.length === 0, JSON.stringify(rd)); assert.strictEqual(price("5001"), 10);
  ok("Move to Live fails: recorded as a stop, nothing claimed as sent");

  // the sheet is busy when a round is logged (Derek's round of 2026-12-22): the record is kept and sent again, never the prices
  await open({ busyApplied: 1 }); await press("#go"); await waitLog(/do NOT press Apply again/, 60000);
  let lg = await logText(); assert(/Your prices are Live and correct/.test(lg) && /press "Log this round in the Pull Sheet"/.test(lg) && !/press the button again/.test(lg), lg);
  await page.waitForSelector("#recheck:not([hidden])"); assert(/^Log this round in the Pull Sheet \(5 prices\)$/.test(await page.$eval("#recheck", (e) => e.textContent)));
  const w0 = writes().length; await page.reload(); await page.waitForSelector("#recheck:not([hidden])"); await press("#recheck"); await waitLog(/Pull Sheet: Logged/);
  const ap2 = M.sheetCalls.filter((c) => c.op === "applied"); assert.strictEqual(ap2.length, 2); assert.deepStrictEqual(ap2[1].done, ap2[0].done); assert.deepStrictEqual(ap2[1].holds, ap2[0].holds, "holds go with the record that lands");
  assert.strictEqual(writes().length, w0, "nothing more is sent to TCGplayer"); assert.strictEqual(await page.$eval("#recheck", (e) => e.hidden), true);
  // (checked before the resend above would be simpler, so once more: a record still unlogged blocks Apply and Put back)
  await open({ busyApplied: 1 }); await press("#go"); await waitLog(/do NOT press Apply again/, 60000); await page.reload(); await page.waitForSelector("#apply:not([hidden])");
  assert.strictEqual(await page.$eval("#go", (e) => e.disabled), true); assert(/isn't in the Pull Sheet's record yet/.test(await page.$eval("#aplan", (e) => e.textContent)));
  const w1 = writes().length, sc1 = M.sheetCalls.length; await page.$eval("#undo", (e) => e.click()); await waitLog(/Not yet: the last round isn't in the Pull Sheet's record/);
  assert.strictEqual(writes().length, w1); assert.strictEqual(M.sheetCalls.length, sc1); assert((await page.evaluate(() => JSON.parse(localStorage.getItem("puPend")).tolog.length)) === 5);
  await press("#recheck"); await waitLog(/Pull Sheet: Logged/); assert(M.sheetCalls.slice(-1)[0].round && M.sheetCalls.slice(-1)[0].round === M.sheetCalls.filter((c) => c.op === "applied")[0].round, "the resend names the same round");
  ok("sheet busy at the log: says the prices are Live and not to press Apply, keeps the record over a reload, one button sends it again with its holds");

  // the switch
  await open(); await page.evaluate(() => { const c = JSON.parse(sessionStorage.getItem("__cs") || "{}"); delete c.puAuto; delete c.puAutoLast; sessionStorage.setItem("__cs", JSON.stringify(c)); }); await page.reload(); await page.waitForSelector("#apply:not([hidden])");
  assert.strictEqual(await page.$eval("#autoon", (e) => e.checked), false); assert(/^Off: prices change only when you press Apply/.test(await page.$eval("#autolast", (e) => e.textContent)));
  await page.check("#autoon"); await page.waitForFunction(() => /^On: one round a day/.test(document.getElementById("autolast").textContent));
  assert.deepStrictEqual(await stored("puAuto"), { on: true, curve: false, hour: 6 }); await page.selectOption("#autohr", "8"); await page.waitForFunction(() => (JSON.parse(sessionStorage.getItem("__cs")).puAuto || {}).hour === 8);
  await page.uncheck("#autoon"); await page.waitForFunction(() => (JSON.parse(sessionStorage.getItem("__cs")).puAuto || {}).on === false);
  ok("the switch is off until he turns it on, keeps the hour, and turns off again");

  // ---- 13: the new-card price curve (Derek, 2026-12-23: "try it out on the next cohort of cards") ----
  console.log("13. new-card curve: the private list's steps, each checked against Live, on their own button and their own switch");
  const nowS = new Date().toISOString(), CL = () => ({ v: 1, at: nowS, start: "2026-12-24", plan: "0123456789ab", on: ["7001", "7002", "7003", "7004", "7005", "7006", "7007"],
    rows: [["7001", 9, 10, 31, 0.9], ["7002", 9, 10.5, 8, 0.9], ["7003", 8, 10, 8, 0.9], ["7004", 12.5, 10, 0, 0.99], ["7005", 12.5, 10, 0, 0.99], ["7006", 9.5, 10, 8, 0.9]], wait: [["7007", "thin"]] });
  const cvRow = (id, n, p, o) => card(id, n, p, o);
  // enough other stock that the steps are small beside the listed value; 7004 has his price as the lowest Direct, 7005 doesn't
  const DLc = PU.PU_HEAD.indexOf("TCG Direct Low"), MKc = PU.PU_HEAD.indexOf("TCG Market Price"); assert(DLc > 0 && MKc > 0);
  const L7 = () => { const a = [cvRow(7001, "Step due", 10), cvRow(7002, "Moved since", 10), cvRow(7003, "Cut too deep", 10), cvRow(7004, "First price", 10), cvRow(7005, "Not lowest Direct", 10), cvRow(7006, "Reviewed", 10), cvRow(7007, "Waits", 10), cvRow(7100, "Old stock", 200)];
    a.forEach((r) => { r[MKc] = String(r[0]) === "7100" ? "200" : "10"; r[DLc] = ""; }); a[3][DLc] = "10"; return a; };
  const AP7 = () => ({ v: 1, rows: [["7006", 11, 10, nowS.slice(0, 10)]] });
  const SH7 = [["7001", 11, 10, "priced", "market"], ["7100", 201, 200, "priced", "market"]].concat(["7002", "7003", "7004", "7005", "7006", "7007"].map((k) => [k, 10, 10, "priced", "market"]));
  const cvNote = () => page.$eval("#cvnote", (e) => e.textContent), cvLast = (rx) => page.waitForFunction((s) => { const l = JSON.parse(sessionStorage.getItem("__cs") || "{}").puCurveLast; return l && new RegExp(s).test(l.res || ""); }, rx.source, { timeout: 40000 });
  CURVE = null; await auto({ live: L7(), sheet: SH7, appr: AP7() }, {}); await page.waitForFunction(() => /No cards on it yet/.test(document.getElementById("cvnote").textContent));
  assert.strictEqual(await page.$eval("#cvgo", (e) => e.hidden), true); assert.strictEqual(await page.$eval("#cvon", (e) => e.checked), false); ok("no list yet: says so, nothing to press, switch off");
  CURVE = CL(); await auto({ live: L7(), sheet: SH7, appr: AP7() }, {}); await page.waitForFunction(() => /7 cards on it/.test(document.getElementById("cvnote").textContent));
  assert.deepStrictEqual(writes(), []); await press("#cvsee"); await page.waitForSelector("#cvgo:not([hidden])");
  let cn = await cvNote(); assert(/2 price changes ready/.test(cn) && /4 left out/.test(cn), cn); assert.strictEqual(await page.$$eval("#cvrows tr", (r) => r.length), 2); assert.deepStrictEqual(writes(), []);
  if (process.env.SHOT_CURVE) await (await page.$("#curve")).screenshot({ path: process.env.SHOT_CURVE });
  ok("shows the steps that pass; moved since, over 15%, a raise over 15% without the lowest Direct price and a reviewed card are left out");
  await press("#cvgo"); await waitLog(/new prices are Live|Stopped/, 60000);
  assert.deepStrictEqual(["7001", "7002", "7003", "7004", "7005", "7006", "7007", "7100"].map(price), [9, 10, 10, 12.5, 10, 10, 10, 200], await logText()); await page.waitForFunction(() => JSON.parse(sessionStorage.getItem("__cs") || "{}").puCurveSeen === "0123456789ab", null, { timeout: 8000 });
  await page.waitForSelector("#cvundo:not([hidden])"); assert.strictEqual(M.sheetCalls.filter((c) => c.op === "applied").length, 0); rd = await stored("puRound");
  assert(rd.kind === "curve" && rd.auto === false && rd.sent.length === 2, JSON.stringify(rd)); assert.strictEqual(AB.paClean(rd).kind, "curve"); assert.strictEqual(await page.evaluate(() => localStorage.getItem("puUndo")), null);
  ok("Send: exactly those two go Live, filed as a curve round, its own way back kept apart from Apply's");
  await press("#cvundo"); await waitLog(/old prices are Live|prices are Live|Stopped/, 60000); await page.waitForFunction(() => !localStorage.getItem("puUndoCurve"), null, { timeout: 30000 });
  assert.deepStrictEqual(["7001", "7004"].map(price), [10, 10], await logText()); ok("Put back returns both");
  assert.deepStrictEqual(Object.keys(await stored("puCurveBack")).sort(), ["7001", "7004"]); await press("#cvsee"); await page.waitForFunction(() => /Nothing to send: no steps due/.test(document.getElementById("cvnote").textContent)); assert(/6 left out/.test(await cvNote()));
  ok("...and those cards stay off the curve: the same list doesn't send them again");
  { const lv = L7(), mk = (r, o) => PU.puCurvePlan(lv, Object.assign({ at: nowS, why: "", on: { 7001: 1, 7004: 1 }, rows: [r] }, o), {}, Date.now());
    const row = (sku, p, floor) => ({ sku, p, was: 10, age: 8, floor });
    assert.strictEqual(mk(row("7001", 9.85, 0.99)).skip[0][1], "too far under market"); assert.strictEqual(mk(row("7001", 9.9, 0.99)).send.length, 1);
    lv[3][DLc] = "9.99"; assert(/raise over 15% without the lowest Direct/.test(mk(row("7004", 12.5, 0.99)).skip[0][1]));
    assert.strictEqual(mk(row("7004", 11.5, 0.99)).send.length, 1); assert(/raise over 15%/.test(mk(row("7001", 11.6, 0.99)).skip[0][1])); lv[0][PU.PU_HEAD.indexOf("TCG Market Price")] = "8"; assert.strictEqual(mk(row("7001", 11, 0.99)).skip[0][1], "too far over market"); lv[0][PU.PU_HEAD.indexOf("TCG Market Price")] = "10"; assert(/looks incomplete/.test(mk(row("7001", 9.9, 0.99), { why: "short" }).stop));
    ok("each row's own floor holds against today's market; 1 cent under him is another seller; an incomplete read sends nothing"); }

  // over $75 (Derek, 2026-12-29: "shouldn't all cards have a consistent and aligned pricing curve?"): the same list, each one on his tick
  const LD = () => L7().concat([[7201, "Dear drop", 110], [7202, "Dear drop two", 120], [7203, "Dear, not marked", 110], [7204, "Dear raise", 148]].map(([id, n, p]) => { const r = cvRow(id, n, p); r[MKc] = "100"; r[DLc] = ""; return r; }));
  const CD75 = (o) => { const c = CL(); c.on = c.on.concat(["7201", "7202", "7203", "7204"]); c.rows = c.rows.concat([["7203", 99.99, 110, 31, 0.99]]); c.over = [["7201", 99.99, 110, 31, 0.99], ["7202", 109.99, 120, 0, 0.99], ["7204", 159.99, 148, 0, 0.99]];
    c.look = [["7201", "Dear drop", "NM", 110, 99.99, 100, 1, ["market fell 14% lately", "<b>over $75</b>", "priced at 1.7x market", "waiting since Dec 31: a 12% cut"]], ["7202", "x"], "odd"]; return Object.assign(c, o); };
  CURVE = CD75(); await auto({ live: LD(), sheet: SH7, appr: AP7() }, {}); await page.waitForFunction(() => /11 cards on it/.test(document.getElementById("cvnote").textContent)); await press("#cvsee"); await page.waitForSelector("#cvask:not([hidden])");
  cn = await cvNote(); assert(/2 price changes ready/.test(cn) && /3 more wait for your tick/.test(cn), cn); assert.strictEqual(await page.$$eval("#cvarows input", (a) => a.filter((x) => x.checked).length), 0);
  assert.strictEqual(await page.$$eval("#cvarows tr:not(.fxr)", (r) => r.length), 3); assert(/Send 2 prices/.test(await page.$eval("#cvgo", (e) => e.textContent)));
  { const t = await page.$eval("#cvarows", (e) => e.textContent); assert(/Market fell 14% lately, <b>over \$75<\/b>/.test(t), t); const W = await page.$$eval("#cvarows .why", (a) => a.map((e) => e.textContent)); assert(W.length === 3 && W.filter((x) => x === "Over $75").length === 2, W.join("|"));
    const v = page.viewportSize(); for (const w of [1280, 390]) { await page.setViewportSize({ width: w, height: 1500 }); const d = await page.evaluate(() => { const t = document.getElementById("cvarows").closest("table"), a = t.scrollWidth, y = [...document.querySelectorAll("#cvarows .why")]; y.forEach((e) => { e.style.display = "none"; }); const b = t.scrollWidth; y.forEach((e) => { e.style.display = ""; }); return a - b; }); assert.strictEqual(d, 0, "a long reason widens the table at " + w); } await page.setViewportSize(v);
    ok("each waiting card shows why, as plain text; an odd reason is left out and stops nothing"); }
  await page.click('#cvarows [data-sku="7201"]'); assert(/Send 3 prices/.test(await page.$eval("#cvgo", (e) => e.textContent))); assert(/3 price changes ready, -\$8\.51 in total\. 2 more wait/.test(await cvNote()), await cvNote());
  await page.click("#cvgo"); await page.waitForFunction(() => /tap to cancel/.test(document.getElementById("cvgo").textContent)); await page.click("#cvask th[data-s=name]"); await page.click("#cvgo"); assert.strictEqual(await page.$$eval("#cvarows input", (a) => a.filter((x) => x.disabled).length), 0);
  await page.click('#cvarows [data-sku="7202"]'); await page.click('#cvarows [data-sku="7202"]');
  assert(/Send 3 prices/.test(await page.$eval("#cvgo", (e) => e.textContent))); if (process.env.SHOT_OVER) await (await page.$("#curve")).screenshot({ path: process.env.SHOT_OVER });
  await press("#cvgo"); await waitLog(/new prices are Live|Stopped/, 60000); assert.deepStrictEqual(["7001", "7201", "7202", "7203", "7204"].map(price), [9, 99.99, 120, 110, 148], await logText());
  ok("over $75: nothing ticked at first, only the ticked card goes with the rest; one the list didn't mark waits as well; no raise over $150");
  CURVE = CD75({ rows: [] }); await auto({ live: LD(), sheet: SH7, appr: AP7() }, {}); await page.waitForFunction(() => /11 cards on it/.test(document.getElementById("cvnote").textContent)); await press("#cvsee"); await page.waitForSelector("#cvask:not([hidden])");
  assert.strictEqual(await page.$eval("#cvgo", (e) => e.hidden), true); ok("only dear cards: no Send until one is ticked");
  { const cv = { send: [], ask: [{ sku: "1", dir: "down", usd: -50 }, { sku: "2", dir: "down", usd: -5 }], before: 1000 }; assert(/off your listed value/.test(PU.puCurvePick(cv, { 1: true }).stop)); assert.strictEqual(PU.puCurvePick(cv, { 2: true }).stop, ""); assert.strictEqual(PU.puCurvePick(cv, { 2: "yes" }).send.length, 0);
    assert.strictEqual(PU.puCurve(CD75({ over: [["7201", 99.99, 110, 31, 0.5]] }), Date.now()), null); assert.strictEqual(PU.puCurve(CD75({ over: [["7001", 9, 10, 8, 0.9]] }), Date.now()), null); assert.strictEqual(PU.puCurve(CD75({ over: "x" }), Date.now()), null); ok("ticks count toward the day's limit; an odd dear row, or one in both lists, refuses the whole list"); }

  // the numbers beside a card (Derek, 2027-01-01: "I want to understand lowest listed, lowest direct, median of recent sales, just everything we said before")
  { const D = 864e5, T = Date.now(), co = (id, c) => { const a = Array(16).fill(0); a[15] = id; return a; };
    NUMS = { "cohorts/pids": { v: 1, ids: { 7201: ["11"], 7202: ["12"], 7001: ["13"] } }, "price-curve/console": { facts: { days: 30, sales: 3, sellers: 3, near: 1.1 } }, "cohorts/cohorts": { v: 1, sku: [co(7201), co(7202)], rows: [[0, 0, 0, 0, 0, -1, 0, 60], [1, 0, 0, 0, 0, 4, 0, 50]] } };
    const s3 = [[104, T - D], [100, T - 2 * D], [96, T - 3 * D]], a3 = [[101, "a", 101], [102, "b", 102], [105, "c", 105]];
    CURVE = CD75(); const lv = LD(); lv.find((r) => String(r[0]) === "7202")[DLc] = "110"; await auto({ live: lv, sheet: SH7, appr: AP7() }, {}); await page.waitForFunction(() => /11 cards on it/.test(document.getElementById("cvnote").textContent));
    await page.evaluate((o) => sessionStorage.setItem("__pf", JSON.stringify(o)), { 7201: { pid: "11", errs: [], asks: a3, sales: s3, print: "Holofoil" }, 7202: { pid: "12", errs: [], asks: [[115, "a", 115]], sales: [] }, 7001: { none: 1, errs: [] } });
    await press("#cvsee"); await page.waitForSelector("#cvask:not([hidden])"); const fx = (k) => page.$eval(`[data-fx="${k}"]`, (e) => [...e.querySelectorAll(".f")].map((b) => b.innerText.replace(/\s+/g, " ").trim()).concat(e.querySelector(".fw").innerText)), H = () => page.$eval("#cvask", (e) => e.scrollHeight);
    assert.strictEqual(await page.$$eval("#cvarows .fx", (r) => r.length), 3); const h0 = await H(); await page.$eval("#cvask", (e) => e.scrollIntoView()); await page.waitForFunction(() => /Median, 3 sales/.test((document.querySelector('[data-fx="7201"]') || {}).innerText || ""));
    const a = await fx(7201); assert(/^Sells for \$100\.00 Median, 3 sales Last \$104\.00/.test(a[0]), a[0]); assert(/None right now/.test(a[1])); assert(/\$100\.00 New is 100%/.test(a[2]), a[2]); assert(/Others ask \$102\.00 Median, 3 lowest Lowest \$101\.00/.test(a[3]), a[3]); assert(/You paid \$60\.00/.test(a[4]), a[4]); assert(/Sells often: 3 sales in 30 days/.test(a[5]), a[5]);
    assert.strictEqual(await page.$eval('[data-fx="7201"] .lead i', (e) => e.textContent), "Sells for"); assert(/^https:\/\/www\.tcgplayer\.com\/product\/11\?/.test(await page.$eval('[data-fx="7201"] a', (e) => e.href)));
    await page.$eval('[data-fx="7202"]', (e) => e.scrollIntoView({ block: "center" })); await page.waitForFunction(() => /No sales found/.test(document.querySelector('[data-fx="7202"]').innerText)); const b = await fx(7202); assert(/\$110\.00 Another seller New: \$0\.01 under/.test(b[1]), b[1]); assert(/1 cent under the lowest Direct/.test(b[5])); assert(/Not recorded/.test(b[4]), "a sold copy's cost is not this one's: " + b[4]);
    const c = await fx(7203); assert(/Not matched/.test(c[5]), c[5]); assert(/search\/all/.test(await page.$eval('[data-fx="7203"] a', (e) => e.href))); assert.strictEqual(await H(), h0); assert(await page.evaluate(() => { const r = document.querySelector('[data-fx="7201"]').getBoundingClientRect(), d = document.querySelector('#cvarows [data-sku="7201"]').closest("td").querySelector(".nm ~ .dim:last-child").getBoundingClientRect(); return r.top - d.bottom < 16; }), "the boxes sit right under their card");
    ok("numbers under each waiting card: sales, Direct, market, listings, what he paid; gold on the one to go by; not matched says so; nothing moves as they arrive");
    const go0 = await page.$eval("#cvgo", (e) => e.textContent), pf = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("__pfAsk") || "[]").map((m) => m.sku)), n0 = (await pf()).length; await page.click('#cvarows [data-sku="7201"]'); await page.waitForTimeout(150); assert(/Median, 3 sales/.test((await fx(7201))[0])); assert.strictEqual((await pf()).filter((x) => x === "7201").length, 1); await page.click('#cvarows [data-sku="7201"]');
    assert.strictEqual(await page.$$eval("#cvrows .fx", (r) => r.length), 0); await page.click('[data-nb="7001"]'); assert.strictEqual(await page.$$eval("#cvrows .fx", (r) => r.length), 1); await page.waitForFunction(() => /Not matched/.test(document.querySelector('[data-fx="7001"]').innerText)); await page.click('[data-nb="7001"]'); assert.strictEqual(await page.$$eval("#cvrows .fx", (r) => r.length), 0);
    assert.strictEqual(await page.$eval("#cvgo", (e) => e.textContent), go0); assert(n0 >= 1); assert.deepStrictEqual(writes(), []); ok("a tick keeps the numbers without reading again; an everyday card opens its own; what would be sent is the same");
    if (process.env.SHOT_NUMS) { await page.click('[data-nb="7001"]'); const v = page.viewportSize(); for (const w of [1280, 660, 390]) { await page.setViewportSize({ width: w, height: 1500 }); await page.waitForTimeout(300); await (await page.$("#curve")).screenshot({ path: process.env.SHOT_NUMS.replace(".png", "-" + w + ".png") }); } await page.setViewportSize(v); }
    NUMS = null; await auto({ live: LD(), sheet: SH7, appr: AP7() }, {}); await page.waitForFunction(() => /11 cards on it/.test(document.getElementById("cvnote").textContent)); await press("#cvsee"); await page.waitForSelector("#cvask:not([hidden])"); await page.waitForFunction(() => /Couldn't be read[^]*couldn't be looked up/.test(document.querySelector('[data-fx="7201"]').innerText));
    assert(/Send 2 prices/.test(await page.$eval("#cvgo", (e) => e.textContent))); ok("numbers that can't be read: the boxes say so, the list and Send work as before"); }

  const CON = { puAuto: { on: false, curve: true, hour: 6 }, puAutoGo: "now", puCurveSeen: "0123456789ab" };
  CURVE = CD75(); await auto({ live: LD(), sheet: SH7, appr: AP7() }, CON); await cvLast(/^sent 2 prices/); assert.deepStrictEqual(["7001", "7201", "7202", "7203"].map(price), [9, 110, 120, 110]);
  CURVE = CD75({ rows: [] }); await auto({ live: LD(), sheet: SH7, appr: AP7() }, CON); await cvLast(/^nothing to change, 2 wait for your tick/); assert.deepStrictEqual(writes(), []); ok("its switch on: dear cards never go by themselves"); CURVE = CL();
  await auto({ live: L7(), sheet: SH7, appr: AP7() }, { puAuto: { on: false, curve: false, hour: 6 }, puAutoGo: "now" }); await page.waitForTimeout(1200); assert.deepStrictEqual(writes(), []); ok("both switches off: a ticket sends nothing");
  await auto({ live: L7(), sheet: SH7, appr: AP7() }, CON); await cvLast(/^sent 2 prices, 4 left out/);
  { await page.waitForFunction(() => JSON.parse(sessionStorage.getItem("__cs") || "{}").puMailDone); const ml = await stored("puMailRuns"), m = ml && ml[0]; assert(ml.length === 1 && m.kind === "curve" && m.state === "sent" && m.n === 2 && m.down === 1 && m.up === 1 && m.value > 0, JSON.stringify(ml));
    const c = m.cards.find((x) => x[3] === 9); assert(c && c[2] === 10 && c[6].includes("cut 10%"), JSON.stringify(m.cards)); assert.deepStrictEqual(AB.paRun(m), m); ok("the run leaves its report for the e-mail: counts, dollars, the 10% cut flagged"); }
  assert.strictEqual(price("7001"), 9); assert.strictEqual(price("7100"), 200, "the full round's switch is off"); assert.strictEqual(M.sheetCalls.length, 0, "the Pull Sheet isn't asked for anything");
  await page.waitForFunction(() => sessionStorage.getItem("__closedSelf") === "1", null, { timeout: 8000 }); ok("its switch on: the two steps go by themselves, old stock untouched, tab closed");
  // guards before it may ever run alone (Derek, 2026-12-31: nothing "to sell for a stupid low price")
  await auto({ live: L7(), sheet: SH7, appr: AP7() }, Object.assign({}, CON, { puCurveSeen: "ba9876543210" })); await cvLast(/^stopped.*percentages changed/); assert.deepStrictEqual(writes(), []); { await page.waitForFunction(() => JSON.parse(sessionStorage.getItem("__cs") || "{}").puMailDone); const m = (await stored("puMailRuns"))[0]; assert(m.state === "stopped" && m.n === 0 && !m.mid && /percentages changed/.test(m.why), JSON.stringify(m)); } ok("his percentages changed since his last Send: nothing goes by itself");
  CURVE = Object.assign(CL(), { plan: undefined }); await auto({ live: L7(), sheet: SH7, appr: AP7() }, CON); await cvLast(/^stopped.*percentages changed/); assert.deepStrictEqual(writes(), []); CURVE = CL();
  CURVE.rows[0][3] = 12; await auto({ live: L7(), sheet: SH7, appr: AP7() }, CON); await cvLast(/^sent 1 prices, 4 left out, 1 drops on newer cards wait/); assert.strictEqual(price("7001"), 10); assert.notStrictEqual(price("7004"), 10); CURVE = CL(); ok("a drop on a card under 30 days with no Direct price waits for him");
  { const cv = (usd, before) => ({ send: [{ sku: "1", dir: "down", usd, dl: 0, age: 40 }], before }), A = PU.puCurveAlone;
    assert(/1\.5% in a day/.test(A(cv(-16, 1000), "a", "a", 0).stop)); assert.strictEqual(A(cv(-14, 1000), "a", "a", 0).stop, ""); assert(/in 7 days/.test(A(cv(-14, 1000), "a", "a", 30).stop)); assert(/percentages/.test(A(cv(-1, 1000), "", "", 0).stop));
    const lv = L7(); lv[7][MKc] = "60"; const x = PU.puCurvePlan(lv, { at: nowS, why: "", on: { 7100: 1 }, rows: [{ sku: "7100", p: 180, was: 200, age: 40, floor: 0.95 }] }, {}, Date.now()); assert.strictEqual(x.send.length, 0); assert.strictEqual(x.ask.length, 1);
    lv[0][PU.PU_HEAD.indexOf("TCG Marketplace Price")] = "8"; const u = PU.puCurvePlan(lv, { at: nowS, why: "", on: { 7001: 1 }, rows: [{ sku: "7001", p: 9.1, was: 8, age: 40, floor: 0.95 }] }, {}, Date.now()); assert.strictEqual(u.send.length, 1, JSON.stringify(u.skip));
    ok("1.5% a day and 4% in 7 days by itself; a $200 card whose market reads $60 needs his tick; a step back up to the floor isn't refused for being under it"); }
  for (const [what, set, o, rx] of [["Staged holds something", {}, { staged: [card(1, "Something else", 5)] }, /^stopped.*Staged/], ["the list can't be read", { fail: true }, {}, /^stopped.*couldn't be read/],
    ["one bad row in the list", { rows: CL().rows.concat([["7007", -1, 10, 3, 0.99]]) }, {}, /^stopped.*can't be right/], ["a row for a card not on the curve", { rows: [["7100", 180, 200, 9, 0.9]] }, {}, /^stopped.*can't be right/],
    ["a list over a day old", { at: new Date(Date.now() - 25 * 36e5).toISOString() }, {}, /^stopped.*over a day old/], ["the reviewed list can't be read", {}, { appr: { fail: true } }, /^stopped.*reviewed prices/]]) {
    CURVE = Object.assign(CL(), set); await auto(Object.assign({ live: L7(), sheet: SH7, appr: AP7() }, o), CON); await cvLast(rx); assert.deepStrictEqual(writes(), [], what); assert.strictEqual((await stored("puRound")).kind, "curve"); ok(what + ": nothing sent, the reason kept");
  }
  { const L = [], R = [], on = []; for (let i = 0; i < 12; i++) { const c = card(7200 + i, "New " + i, 10); c[MKc] = "9"; L.push(c); on.push(String(7200 + i)); R.push([String(7200 + i), 9.4, 10, 8, 0.9]); }
    CURVE = Object.assign(CL(), { on, rows: R }); await auto({ live: L, sheet: SH7, appr: AP7() }, CON); await cvLast(/^stopped.*off your listed value/); assert.deepStrictEqual(writes(), []); ok("steps over 4% of listed value: nothing sent"); }
  CURVE = CL(); await auto({ live: L7(), sheet: SH7, appr: AP7() }, Object.assign({ puAutoSum: [[Date.now() - 2 * 864e5, 21]] }, CON)); await cvLast(/^stopped.*in 7 days/); assert.deepStrictEqual(writes(), []); ok("with the week's earlier rounds over 8%: nothing sent");
  await auto({ live: L7(), sheet: SH7, appr: AP7() }, { pend: { at: nowS, undo: false, rows: [["7100", 200, 199]], holds: [], run: {} } }); await page.waitForFunction(() => /7 cards on it/.test(document.getElementById("cvnote").textContent)); await press("#cvsee"); await page.waitForSelector("#cvgo:not([hidden])"); await press("#cvgo"); await waitLog(/Not yet: .*haven't all shown on Live. Press "Check Live again .* first/); assert.deepStrictEqual(writes(), []); ok("another round still unfinished: Send waits, its record isn't replaced");

  // one button (Derek, 2026-12-24: "We should have a single stream"): only a list made from this very read counts as today's
  const pcSet = (o) => page.evaluate((v) => { sessionStorage.setItem("__pcRun", JSON.stringify(v)); sessionStorage.setItem("__pcAsk", "[]"); }, o), pcAsk = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("__pcAsk") || "[]"));
  const noteIs = (rx) => page.waitForFunction((r) => new RegExp(r).test(document.getElementById("cvnote").textContent), rx.source, { timeout: 15000 });
  const noSend = async () => { assert.strictEqual(await page.$eval("#cvgo", (e) => e.hidden), true); assert.strictEqual(await page.$eval("#cvwrap", (e) => e.hidden), true); assert.deepStrictEqual(writes(), []); };
  await page.evaluate(() => sessionStorage.setItem("__folded", "1")); CURVE = CL(); await auto({ live: L7(), sheet: SH7, appr: AP7() }, {}); await noteIs(/7 cards on it/);
  assert(await page.isVisible("#cvsee")); assert(!(await page.isVisible("#run"))); assert(!(await page.isVisible("#cvon"))); ok("the page opens on today's prices, the other workflows on their own tabs");
  const later = new Date(Date.now() + 60e3).toISOString(); await pcSet({ ok: true, wrote: true, at: later }); await page.click("#cvsee"); await noteIs(/working out new prices/); await noSend();
  await noteIs(/the new list isn't ready yet/); await noSend(); ok("the list on file is older than this read: it is not shown as today's, nothing to send");
  CURVE = Object.assign(CL(), { at: later }); await page.click("#cvsee"); await noteIs(/2 price changes ready/); assert.deepStrictEqual(await pcAsk(), [{ type: "cardcomp-pc-run" }]); ok("pressed again: goes on waiting for the same read, then shows the new list");
  if (process.env.SHOT_TODAY) await page.screenshot({ path: process.env.SHOT_TODAY });
  assert(await page.isVisible("#cvgo")); await page.click("#cvgo"); await waitLog(/new prices are Live|Stopped/, 60000); assert.strictEqual(price("7001"), 9); assert(await page.$eval("#alog", (e) => !!e.closest("#curve") && e.offsetHeight > 0)); assert(!(await page.isVisible("#full"))); ok("Send works and its lines show right under the button");
  for (const [what, r, rx] of [["signed out", { ok: false, why: "signed out" }, /signed out of TCGplayer: sign in/], ["the read couldn't be saved", { ok: true, wrote: false, why: "GitHub PUT 500", at: later }, /couldn't be saved.*GitHub PUT 500/], ["no answer from the extension", null, /gave no answer/]]) {
    await auto({ live: L7(), sheet: SH7, appr: AP7() }, {}); await noteIs(/7 cards on it/); await pcSet(r); await page.click("#cvsee"); await noteIs(rx); await noSend(); ok(what + ": says so, no old list offered"); }
  await auto({ live: L7(), sheet: SH7, appr: AP7() }, { pend: { at: nowS, undo: false, curve: true, rows: [["7001", 10, 9]], holds: [], run: {} } }); await noteIs(/7 cards on it/); await pcSet({ ok: true, wrote: true, at: nowS }); await page.click("#cvsee"); await noteIs(/last send hasn't all shown on Live/); assert.deepStrictEqual(await pcAsk(), []); await noSend(); ok("the last send not all on Live yet: no new read from its old prices");
  const hrAgo = new Date(Date.now() - 2 * 3600e3).toISOString(), pend = (at, nw) => ({ pend: { at, undo: false, curve: true, rows: [["7001", 11, nw]], holds: [], run: {} } });
  for (const [what, at, was] of [["a card changed since the last send (Live shows a third price)", nowS, 11], ["a price Live never showed, an hour on", hrAgo, 10]]) {
    const pd = pend(at, 12); pd.pend.rows[0][1] = was; CURVE = Object.assign(CL(), { at: later }); await auto({ live: L7(), sheet: SH7, appr: AP7() }, pd); await noteIs(/7 cards on it/); await pcSet({ ok: true, wrote: true, at: later });
    await page.click("#cvsee"); await noteIs(/2 price changes ready/); assert(/1 price from your last send never showed on Live/.test(await logText())); ok(what + ": named, and the button still works"); }
  CURVE = Object.assign(CL(), { rows: [["7001", 9]] }); await auto({ live: L7(), sheet: SH7, appr: AP7() }, {}); await noteIs(/Couldn't read the curve/); await pcSet({ ok: false, why: "signed out" }); await page.click("#cvsee"); await noteIs(/signed out of TCGplayer/); ok("what stopped this press is what shows, not an older reading problem");

  // layout (Derek, 2026-12-24): a tab a workflow, steps that fold, tables that sort by $ and % change; none of it changes what is sent
  const names = (b) => page.$$eval(b + " tr", (r) => r.map((x) => x.cells[0].firstChild.textContent)), colOf = (b, n) => page.$$eval(b + " tr", (r, n) => r.map((x) => x.cells[n].textContent), n);
  const head = (b, k) => page.$eval(b, (e, k) => { e.closest("table").querySelector("th[data-s=" + k + "] button").click(); return e.closest("table").querySelector("th[data-s=" + k + "]").getAttribute("aria-sort"); }, k);
  const nums = (l) => l.map((t) => Number(t.replace(/[^0-9.-]/g, ""))), asc = (l) => l.every((v, i) => !i || l[i - 1] <= v), desc = (l) => asc(l.slice().reverse());
  CURVE = CL(); await auto({ live: L7(), sheet: SH7, appr: AP7() }, {}); await noteIs(/7 cards on it/); await pcSet({ ok: true, wrote: true, at: CURVE.at }); await page.click("#cvsee"); await noteIs(/2 price changes ready/);
  const sendTxt = await page.$eval("#cvgo", (e) => e.textContent);
  assert.strictEqual(await head("#cvrows", "d"), "ascending"); assert(asc(nums(await colOf("#cvrows", 3)))); assert.strictEqual(await head("#cvrows", "d"), "descending"); assert(desc(nums(await colOf("#cvrows", 3))));
  assert.strictEqual(await head("#cvrows", "pct"), "ascending"); assert(asc(nums(await colOf("#cvrows", 4)))); assert((await colOf("#cvrows", 4)).every((t) => /%$/.test(t)));
  assert.strictEqual(await page.$eval("#cvgo", (e) => e.textContent), sendTxt); ok("today's list sorts by $ change and % change, both ways; Send stays the same");
  await page.evaluate(() => sessionStorage.setItem("__folded", "1")); await open(); assert(!(await page.isVisible("#full")));
  await page.click("#tab-round"); assert(await page.isVisible("#go")); assert(!(await page.isVisible("#curve"))); assert(!(await page.isVisible("#run"))); assert(/\S/.test(await page.$eval("#full .step:nth-child(1) .fsum", (e) => e.textContent)));
  ok("Full price round tab: step 1 is folded to one line once a price update is on screen");
  await page.click("#chips button[data-f=changes]"); const plan0 = await aplan(), all0 = await names("#rows");
  await head("#rows", "d"); assert(asc(nums((await colOf("#rows", 3)).filter((t) => /\d/.test(t))))); await head("#rows", "pct"); await head("#rows", "pct"); assert(desc(nums((await colOf("#rows", 4)).filter((t) => /\d/.test(t)))));
  assert.deepStrictEqual((await names("#rows")).sort(), all0.slice().sort()); assert.strictEqual(await aplan(), plan0); ok("the full round's table sorts too: same cards, same send plan");
  await page.click("#full .step:nth-child(2) .fold"); assert(!(await page.isVisible("#rows"))); assert(await page.isVisible("#go")); assert(/held back|price changes/.test(await page.$eval("#full .step:nth-child(2) .fsum", (e) => e.textContent)));
  await page.click("#full .step:nth-child(2) .sh > b"); assert(await page.isVisible("#rows")); ok("step 2 folds to a line that still says what needs you, and opens again");
  await page.click("#tab-auto"); assert(await page.isVisible("#cvon")); assert(await page.isVisible("#autoon")); assert(await page.isVisible("#reconnect")); assert(!(await page.isVisible("#go"))); assert.deepStrictEqual(writes(), []); ok("Automatic tab: both switches and the time in one place");
  // nothing that needs him can be put out of sight (review of 2026-12-24)
  await page.click("#tab-round"); await page.click("#go"); await page.waitForFunction(() => /tap to cancel/.test(document.getElementById("go").textContent));
  assert(await page.isDisabled("#tab-daily")); assert(await page.isDisabled("#tab-auto")); assert(await page.isDisabled("#apply .fold")); await page.click("#apply .sh > b"); assert(await page.isVisible("#go"));
  await page.click("#go"); assert(!(await page.isDisabled("#tab-daily"))); assert.deepStrictEqual(writes(), []); ok("while a send counts down or runs, its tab and its step can't be hidden");
  M.staged = [card(1, "Something else", 5)]; await page.click("#dry"); await page.waitForSelector("#alog li.err, #alog li.warn"); await page.waitForFunction(() => !document.getElementById("tab-daily").disabled);
  await page.click("#apply .fold"); assert(!(await page.isVisible("#go"))); assert(/Staged/.test(await page.$eval("#apply .fsum.warn", (e) => e.textContent))); await page.click("#apply .fold"); M.staged = []; ok("step 3 folded after a stop says the stop, not the plan");
  await page.evaluate(() => localStorage.setItem("puPend", JSON.stringify({ at: new Date().toISOString(), undo: false, rows: [], tolog: [["5001", 10, 11]], holds: [], run: {} }))); await page.reload(); await page.waitForSelector("#recheck", { state: "visible" });
  for (const t of ["daily", "round"]) { await page.click("#tab-" + t); assert(await page.isVisible("#recheck")); } await page.evaluate(() => localStorage.removeItem("puPend")); ok("the unlogged round's button is on whichever tab is open");
  await page.evaluate(() => { sessionStorage.removeItem("__folded"); sessionStorage.removeItem("__pcRun"); });

  // the sheet's price must not undo the curve, by hand or by itself
  CURVE = CL(); await auto({ live: L7(), sheet: SH7, appr: AP7() }, { puAuto: { on: true, curve: false, hour: 6 }, puAutoGo: "now" }); await lastRes(/^sent 1 price/);
  assert.strictEqual(price("7001"), 10, "on the curve"); assert.strictEqual(price("7100"), 201); ok("a full round by itself leaves cards on the curve alone");
  CURVE = { fail: true }; await auto({ live: L7(), sheet: SH7, appr: AP7() }, { puAuto: { on: true, curve: false, hour: 6 }, puAutoGo: "now" }); await lastRes(/^stopped.*curve's list/); assert.deepStrictEqual(writes(), []); ok("...and stops when it can't tell which cards those are");
  await open({ live: L7() }, SH7); await page.evaluate(() => { window.name = "k"; }); await page.reload(); await page.waitForSelector("#cvskip"); assert(/couldn't be checked/.test(await aplan())); assert.strictEqual(await page.$eval("#go", (e) => e.disabled), true);
  await page.click("#cvskip"); assert.strictEqual(await page.$eval("#go", (e) => e.disabled), false); ok("by hand: Apply waits when the list can't be read, unless he says go on");
  CURVE = null;
  await page.check("#cvon"); await page.waitForFunction(() => (JSON.parse(sessionStorage.getItem("__cs")).puAuto || {}).curve === true); assert.strictEqual((await stored("puAuto")).on, true, "the other switch is as it was"); await page.uncheck("#cvon"); ok("its switch leaves the full round's alone");

  // the worker's rules (auto-bg.js)
  const at = (h, m) => new Date(2026, 11, 23, h, m || 0).getTime();
  assert.strictEqual(AB.paDue({ on: true, hour: 6 }, null, at(5, 59)), false); assert.strictEqual(AB.paDue({ on: true, hour: 6 }, null, at(6, 1)), true);
  assert.strictEqual(AB.paDue({ on: true, hour: 6 }, { at: new Date(at(6, 1)).toISOString() }, at(9)), false, "one a day"); assert.strictEqual(AB.paDue({ on: false, curve: true, hour: 6 }, null, at(6, 1)), true, "the curve's switch alone"); assert.strictEqual(AB.paDue({ on: false, curve: true, hour: 6 }, { at: new Date(at(6, 1)).toISOString() }, at(9)), false); assert.strictEqual(AB.paDue({ on: true, hour: 6 }, { at: new Date(at(6, 1) - 864e5).toISOString() }, at(6, 5)), true);
  assert.strictEqual(AB.paDue({ on: true, hour: 4 }, { at: new Date(at(4, 30) - 6 * 3600e3).toISOString() }, at(4, 30)), false, "yesterday 10:30 PM, today 4:30 AM: under 20 hours apart");
  assert.strictEqual(AB.paDue({ on: "true", hour: 6 }, null, at(9)), false); assert.strictEqual(AB.paDue(undefined, null, at(9)), false); assert.strictEqual(AB.paDue({ on: true, hour: 99 }, null, at(5)), false);
  assert.strictEqual(AB.paClean({ v: 1, at: "2026-12-23T14:00:00.000Z", sent: [["12", 1, 2], ["x; rm", 1, 2]], held: [] }), null, "a bad sku refuses the record");
  assert.strictEqual(AB.paClean({ v: 1, at: "nope", sent: [], held: [] }), null); assert.strictEqual(AB.paClean({ v: 1, at: "2026-12-23T14:00:00.000Z", sent: [["12", 1, 99999999]], held: [] }), null);
  const cl = AB.paClean({ v: 1, at: "2026-12-23T14:00:00.000Z", auto: 1, stop: "x".repeat(900), sent: [["12", 1, 2]], held: [["13", 4, 3, "<b>big</b>".repeat(40)]], extra: "dropped" });
  assert(cl && cl.stop.length <= 300 && cl.held[0][3].length <= 80 && !("extra" in cl) && cl.auto === false && !/[<>]/.test(cl.held[0][3]));
  const abs = fs.readFileSync(path.join(EXT, "auto-bg.js"), "utf8");
  const absCode = abs.replace(/^\s*\/\/.*$/gm, "");
  assert(!/onMessage|tcgplayer\.com|scripting|XMLHttpRequest/.test(absCode), "auto-bg.js: no message listener, no TCGplayer call");
  assert.strictEqual((absCode.match(/fetch\(/g) || []).length, 2); assert(/const api = `https:\/\/api\.github\.com\/repos\/\$\{PA_REPO\.owner\}\/\$\{PA_REPO\.repo\}\/contents\/\$\{PA_REPO\.dir\}\//.test(absCode), "both fetches go to the private repo's price-rounds folder");
  assert.strictEqual((absCode.match(/tabs\.create/g) || []).length, 1); assert(/getURL\("pricing\/update\.html#auto"\)/.test(absCode), "the only tab it opens is the Price update page");
  ok("worker: due once a day after the hour with the switch on; a record with anything odd in it is refused; it only opens the page and writes to the private repo");
  // the e-mail's file (auto.json)
  { const it = (sku, cur, nw, market, o) => Object.assign({ sku, name: "N" + sku, num: "1/2", cond: "NM", market, dl: 0, qty: 1, cur, nw }, o), M = (items, o) => PU.puRunMail(Object.assign({ kind: "curve", res: "sent 1", items, sent: items.map((i) => [i.sku, i.cur, i.nw]), before: 1000, wait: 2 }, o), at(9)), fl = (i, o) => M([i], o).cards[0][6].join("; ");
    assert.strictEqual(fl(it("1", 10, 9.5, 9.4)), ""); assert.strictEqual(fl(it("1", 10, 8.7, 8.5)), "cut 13%"); assert.strictEqual(fl(it("1", 10, 8.7, 8)), "", "still well over market"); assert.strictEqual(fl(it("1", 6, 5.3, 5.4)), "", "cents"); assert.strictEqual(fl(it("1", 10, 9.5, 0)), "no market price to check against"); assert.strictEqual(fl(it("1", 60, 54.5, 54, { qty: 2 })), "$11 off in all"); assert.strictEqual(fl(it("1", 20, 19, 20)), "5% under market");
    assert.strictEqual(fl(it("1", 10, 9.5, 9), { soft: { 1: 10.5 } }), "its market fell 14% lately"); assert.strictEqual(fl(it("1", 9, 9.5, 9), { soft: { 1: 10.5 } }), "", "a raise"); assert.strictEqual(fl(it("1", 5.3, 5.05, 5)), "just over a fee step"); assert.strictEqual(fl(it("1", 5.3, 5.05, 5, { dl: 5.3 })), ""); assert.strictEqual(fl(it("1", 49.99, 51.48, 51.99)), "just over a fee step"); assert.strictEqual(fl(it("1", 49.99, 51.48, 51.99, { dl: 49.99 })), "", "his own is the lowest Direct price");
    const many = []; for (let i = 0; i < 40; i++) many.push(it(String(i), 10, i < 15 ? 8.5 : 9.5, i < 15 ? 8.4 : 9)); const m = M(many); assert(m.n === 40 && m.risky === 15 && m.cards.length === 17 && m.cards.slice(0, 12).every((c) => c[6].length)); assert.strictEqual(M([], { res: "stopped: x", why: "x" }).state, "stopped");
    assert.deepStrictEqual(PU.puCurve(Object.assign(CL(), { soft: { 7001: 12, 9999: 4, 7002: "x" } }), Date.now()).soft, { 7001: 12 }); assert.deepStrictEqual(PU.puCurve(Object.assign(CL(), { soft: "odd" }), Date.now()).soft, {});
    assert.strictEqual(AB.paMailOf({}), null); assert.strictEqual(AB.paMailOf({ puAuto: { on: false, curve: false, hour: 6 } }), null); const f = AB.paMailOf({ puAuto: { curve: true, hour: 9 }, puMailSince: "2026-12-23T14:00:00.000Z", puMailStart: "junk", puMailRuns: [m, { at: "no" }, null] }); assert(f.on && f.hour === 9 && f.started === "" && f.runs.length === 1);
    assert.strictEqual(f.curve, true); assert.strictEqual(AB.paMailOf({ puAuto: { on: true, curve: false } }).curve, false, "the full round's switch is not the daily one");
    assert.strictEqual(AB.paMailOf({ puAuto: { curve: false }, puMailFiled: "{}" }).on, false, "switched off later: that is filed too"); assert(!/[<>]|http/.test(JSON.stringify(AB.paRun(Object.assign({}, m, { why: "<b>https://x</b>", cards: [["<i>", "", 1, 2, 3, 1, ["http://y"]]] })))));
    ok("the e-mail's file: each risk flagged on its own, flagged cards first, plain text only, nothing filed until a switch has been on"); }
  // puAutoPlan
  const mk = (sku, cur, nw, o) => Object.assign({ sku: String(sku), name: "n", cur, nw, qty: 1, market: cur, dir: nw > cur ? "up" : nw < cur ? "down" : "same", diff: nw - cur, usd: nw - cur, pct: (nw - cur) / cur }, o);
  const LL = { at: new Date().toISOString(), resp: { ok: true, rows: [] } };
  let ap = PU.puAutoPlan(LL, [mk(1, 10, 10.5), mk(2, 10, 8.4), mk(3, 10, 9.2), mk(4, 0.9, 0.5), mk(5, 10, 8.4, { qty: 0 }), mk(6, 20, 21, { hold: "the sheet says check" }), mk(7, 500, 500)], {}, Date.now()); assert.strictEqual(ap.stop, "", ap.stop);
  assert.deepStrictEqual(ap.send.map((i) => i.sku), ["1", "3", "4", "5"], JSON.stringify(ap.send.map((i) => i.sku))); assert.deepStrictEqual(ap.wait.map((w) => w[0].sku).sort(), ["2", "6"]);
  ap = PU.puAutoPlan(LL, [mk(1, 3, 2.51, { qty: 50, market: 10, usd: -24.5 }), mk(2, 3, 2.9, { qty: 1, market: 10 }), mk(3, 1000, 1, { qty: 0 }), mk(4, 10, 8, { qty: 0 }), mk(7, 5000, 5000)], {}, Date.now());
  assert.deepStrictEqual(ap.send.map((i) => i.sku), ["2", "4"], JSON.stringify([ap.stop, ap.send.map((i) => i.sku)]));
  ok("puAutoPlan: cents a copy far under market wait when the copies add up; a sold-out card cut in half or more waits");
  ok("puAutoPlan: a 16% cut on a card in stock waits, an 8% cut and a small-money cut go, a sold-out card goes, the sheet's holds wait");

  // ---- 14: the % of market strip (Derek, 2026-12-24: "what the current live percentages are", beside what he is about to send) ----
  console.log("14. % of market strip: Live now by kind of card, beside what is about to be sent, and never in the way of a send");
  { const MX = require("../extension/pricing/mix-core.js"), I = (price, market, dl, o) => Object.assign({ sku: "1", line: "Pokemon", price, market, dl: dl || 0, qty: 1 }, o);
    const m = MX.mixOf([I(11, 10, 11), I(12, 10, 11), I(9, 10), I(10.5, 10, 0, { qty: 3 }), I(4, 2), I(30, 30), I(100, 80), I(50, 10, 0, { sku: "C-5" }), I(50, 10, 0, { line: "Magic" }), I(50, 0), I(50, 10, 0, { qty: 0 }), I(5, 10, NaN)]);
    const pct = (k) => (m.cats[k] || {}).pct; assert.strictEqual(m.v, 2);
    assert.deepStrictEqual(["low|a5", "low|p5", "beat|p5", "all|p1", "none|p1", "all|p75", "all|p5", "beat|p25", "all|p25"].map(pct), [1.1, 1.1, 1.2, 2, 2, 1.25, 1.05, undefined, 1]); assert.strictEqual(m.cats["all|a5"].n, 7); assert.strictEqual(m.cats["all|p1"].n, 1);
    assert.deepStrictEqual([0.5, 1, 4.99, 5, 24.99, 25, 74.99, 75].map((mk) => MX.mixCats(mk, 0, mk).filter((k) => /^all/.test(k)).pop() || ""), ["", "all|p1", "all|p1", "all|p5", "all|p5", "all|p25", "all|p25", "all|p75"]);
    assert.strictEqual(MX.mixOf([I(8, 10), I(12, 10)]).cats["all|a5"].pct, 1); assert(MX.mixOf([I(11, 10, 10, { was: 10 })]).cats["low|p5"]); assert(MX.mixOf([I(11, 10, 10, { was: 12 })]).cats["beat|p5"]);
    const af = MX.mixAfter([I(10, 10, 0, { sku: "1" }), I(10, 10, 0, { sku: "2" }), I(10, 10, 0, { sku: "3" })], [{ sku: "1", price: 12 }, { sku: "2", price: 12 }]).cats["all|p5"]; assert.strictEqual(af.pct, 1.2); assert.strictEqual(af.n, 3);
    ok("the middle copy by Direct position and price range; photo listings, other games, sold out and no-market cards are left out; 'after' = Live with the new prices in"); }
  const cellN = (row, col) => page.$eval("#mix .mr." + row + " > div:nth-child(" + (col + 2) + ")", (e) => e.textContent);
  const mixTxt = (c) => page.$eval("#mix ." + c, (e) => e.textContent), rowsN = () => page.$$eval("#mix .mr", (r) => r.length);
  CURVE = CL(); await auto({ live: L7(), sheet: SH7, appr: AP7() }, {}); await page.evaluate(() => { const s = window.__store; delete s.pcMix; delete s.pcMixSent; sessionStorage.setItem("__cs", JSON.stringify(s)); localStorage.removeItem("mixOpen"); history.replaceState(null, "", location.pathname); });   // from the page's own copy (its next save would write an earlier section's send back), and off #auto, where the strip leaves Live alone
  await page.reload(); await page.waitForFunction(() => /^100%8$/.test((document.querySelector("#mix .mr.all > div:nth-child(2)") || {}).textContent || "")); assert.strictEqual(await rowsN(), 10);
  assert.deepStrictEqual([await cellN("all", 2), await cellN("all", 4), await cellN("low", 2), await cellN("beat", 0)], ["100%7", "100%1", "100%1", "–"]); assert.deepStrictEqual(writes(), []);
  ok("nothing saved yet: reads Live once by itself, shows Live now, writes nothing to TCGplayer");
  await press("#cvsee"); await page.waitForSelector("#cvgo:not([hidden])"); assert(/About to send 2 daily prices → 100%/.test(await mixTxt("next")), await mixTxt("next")); assert.strictEqual(await cellN("low", 2), "100%→ 125%1");
  await page.click("#tab-round"); assert(!(await page.$("#mix .next")) || !/daily/.test(await mixTxt("next"))); await page.click("#tab-daily"); assert(/daily/.test(await mixTxt("next"))); ok("each cell shows where Live would be after what the open tab is about to send");
  await page.click("#mix .mb:last-child"); assert.strictEqual(await rowsN(), 0); assert(/Live now 100%/.test(await mixTxt("ms"))); await page.reload(); await page.waitForSelector("#mix .ms"); assert.strictEqual(await rowsN(), 0); await page.click("#mix .mb:last-child"); assert.strictEqual(await rowsN(), 10); ok("Hide folds it to one line and is remembered");
  await press("#cvsee"); await page.waitForSelector("#cvgo:not([hidden])"); await page.evaluate(() => { const el = document.getElementById("mix"); el.replaceChildren = () => { throw new Error("strip broke"); }; });
  await press("#cvgo"); await waitLog(/new prices are Live|Stopped/, 60000); assert.strictEqual(price("7001"), 9, await logText()); assert.strictEqual(price("7004"), 12.5);
  assert.strictEqual((await stored("pcMixSent")).n, 2); await page.reload(); await page.waitForSelector("#mix .last"); assert(/Last sent/.test(await mixTxt("last"))); ok("a strip that breaks never stops a send, and what went shows as Last sent after a reload");
  assert(/was 100%/.test(await mixTxt("last"))); await page.waitForFunction(() => /125%/.test((document.querySelector("#mix .mr.beat > div:nth-child(4)") || {}).textContent || "")); await page.focus("#mix .mb:last-child"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); assert.strictEqual(await rowsN(), 10);
  await press("#cvundo"); await waitLog(/old prices are Live|prices are Live|Stopped/, 60000); await page.waitForFunction(() => !document.querySelector("#mix .last")); ok("the row says what the prices were; Put back takes it away; the keyboard keeps its place");
  await open({}); await page.click("#tab-round"); assert(/About to send/.test(await mixTxt("next"))); await page.click("#go"); await waitLog(/new prices are Live|Stopped/, 60000); assert(!(await page.$("#mix .next")) && /round/.test(await mixTxt("last")), await logText());
  await page.reload(); await page.click("#tab-round"); await page.waitForSelector("#mix .last"); assert(!(await page.$("#mix .next"))); ok("a full round that went Live is Last sent, not About to send, also after a reload");

  // ---- 15: the List at table (Derek, 2026-12-25: "I can go in there and manually update a field") ----
  console.log("15. List at: typed boxes, saved by Save or Get today's prices; a list made with other numbers is never sent");
  { const good = (f) => !!PU.puListAt(laF(f));
    assert.deepStrictEqual([undefined, (t) => { t.none[5] = 109; }, (t) => { t.none[5] = 118; }, (t) => { t.none[5] = 107.5; }, (t) => { t.none[5] = "109"; }, (t) => { delete t.low; }, (t, j) => { j.v = 2; }, (t, j) => { j.base = null; }].map(good), [true, true, false, false, false, false, false, false]);
    assert(PU.puListSame(null, PU.puListAt(laF())) && !PU.puListSame(null, PU.puListAt(laF((t) => { t.none[5] = 109; }))) && PU.puListSame(null, PU.puListAt(laF((t) => { t.none[1] = 124; })), PU.PU_LIST.daily));
    assert.strictEqual(PU.puCurve(Object.assign(CL(), { list: { base: LA0(), typed: 3 } }), Date.now()).listAt, "odd"); ok("whole numbers within 10% of usual only; a list without the table counts as usual; $1 to $5 alone never makes a daily list stale"); }
  const bx = (k) => "#mix [data-b=la" + k + "]", bv = (k) => page.$eval(bx(k), (e) => e.value), bnote = () => page.$eval("#mix .bnote", (e) => e.textContent), ready = () => page.waitForFunction(() => { const b = document.querySelector("#mix [data-b=lanone5]"); return b && !b.disabled; });
  const cvn = (rx) => page.waitForFunction((r) => new RegExp(r).test(document.getElementById("cvnote").textContent), rx), noGo = async () => assert.strictEqual(await page.$eval("#cvgo", (e) => e.hidden), true), LV = (f) => { const j = laF(f); return { base: j.base, typed: j.typed }; };
  const go15 = async (list, curve) => { LIST = list || { v: laF(), sha: "a" }; CURVE = Object.assign(CL(), curve); await auto({ live: L7(), sheet: SH7, appr: AP7() }, {}); await page.evaluate(() => history.replaceState(null, "", location.pathname)); await page.reload(); };
  await go15(); await ready(); assert.strictEqual(await bv("none5"), "105"); assert.strictEqual(await page.$$eval("#mix .lrow input", (e) => e.length), 12); await press("#cvsee"); await page.waitForSelector("#cvgo:not([hidden])"); assert(!(M.listPuts || []).length); ok("12 boxes with the saved numbers; untouched: nothing is saved");
  await page.click(bx("none5")); await page.keyboard.press("End"); await page.keyboard.press("Backspace"); await page.keyboard.type("9"); assert.strictEqual(await bv("none5"), "109"); assert(/1 number not saved yet/.test(await bnote())); await noGo(); assert(!(M.listPuts || []).length); assert.deepStrictEqual(writes(), []); ok("typing keeps the cursor, takes the old list off the screen and saves nothing");
  await press("#cvsee"); await page.waitForSelector("#cvgo:not([hidden])"); assert.strictEqual(M.listPuts.length, 1); assert.deepStrictEqual(LIST.v.typed, laF((t) => { t.none[5] = 109; }).typed); assert.deepStrictEqual(LIST.v.base, LA0()); assert.strictEqual(M.listPuts[0].branch, "main"); assert.deepStrictEqual(writes(), []); ok("Get today's prices saves it once, the usual numbers untouched, then shows the list made with it");
  await page.fill(bx("low1"), "124"); assert.strictEqual(await page.$eval("#cvgo", (e) => e.hidden), false); await page.click("#mix [data-b=lasave]"); await page.waitForFunction(() => /^Saved/.test(document.querySelector("#mix .bnote").textContent)); assert.strictEqual(LIST.v.typed.low[1], 124); assert.strictEqual(await page.$eval("#mix [data-b=lasave]", (e) => e.hidden), true); ok("a new-uploads-only box: Save saves it, today's list stays");
  for (const x of ["130", "", "9x", "1"]) { await page.fill(bx("none25"), x); assert(/No Direct price, \$25 to \$75: a whole number from 95 to 115/.test(await bnote()), x); assert.strictEqual(await page.$eval("#mix [data-b=lasave]", (e) => e.disabled), true); }
  await press("#cvsee"); await cvn("fix the red box"); assert.strictEqual(M.listPuts.length, 2); await noGo(); ok("a number out of reach, blank or not a number: named, can't be saved, no list");
  await go15({ v: laF((t) => { t.none[5] = 109; }), sha: "a" }, { list: LV(), stale: true }); await ready(); await press("#cvsee"); await cvn("made with other List at"); await noGo(); assert.deepStrictEqual(writes(), []); ok("a list made with other numbers: stops, no Send");
  await go15(null, { list: LV() }); await ready(); LIST = { v: laF((t) => { t.none[5] = 104; }), sha: "b" }; await page.fill(bx("none5"), "110"); await press("#cvsee"); await cvn("changed somewhere else"); assert.strictEqual(await bv("none5"), "104"); assert.strictEqual(LIST.v.typed.none[5], 104); await noGo(); ok("changed in another tab: not overwritten, the boxes show the saved numbers");
  await go15(null, { list: LV((t) => { t.none[5] = 104; t.low[5] = 112; }) }); await ready(); LIST = { v: laF((t) => { t.none[5] = 104; }), sha: "b" }; await page.fill(bx("low5"), "112"); await press("#cvsee"); await page.waitForSelector("#cvgo:not([hidden])"); assert.deepStrictEqual(LIST.v.typed, laF((t) => { t.none[5] = 104; t.low[5] = 112; }).typed); ok("another box changed in another tab: both changes are kept");
  LIST = { v: laF((t) => { t.none[5] = 109; }), sha: "c" }; const wr = writes().length; await press("#cvgo"); await page.waitForFunction(() => /Stopped, nothing was sent: .*other List at/.test(document.getElementById("alog").textContent), null, { timeout: 15000 }); assert.strictEqual(writes().length, wr); ok("changed in another tab after the list came up: Send stops before anything goes out");
  for (const bad of ["{oops", laF((t) => { t.none[5] = 160; })]) { await go15({ v: bad, sha: "a" }); await page.waitForFunction(() => /Can't change these now/.test((document.querySelector("#mix .bnote") || {}).textContent || "")); assert.strictEqual(await page.$eval(bx("none5"), (e) => e.disabled), true); }
  await go15({ fail: true }); await page.waitForFunction(() => /Can't change these now: GitHub answered 500/.test((document.querySelector("#mix .bnote") || {}).textContent || "")); await page.click("#tab-round"); assert(!(await page.$("#mix .la"))); ok("a table that can't be read turns the boxes off and says why; they are on Daily prices only");
  await page.click("#tab-daily"); await press("#cvsee"); await cvn("List at numbers can't be read"); await noGo(); ok("...and no list is offered then");
  LIST = { v: laF(), sha: "a" }; CURVE = Object.assign(CL(), { list: LV((t) => { t.none[25] = 110; }), stale: true }); await auto({ live: L7(), sheet: SH7, appr: AP7() }, CON); await cvLast(/^stopped.*other List at/); assert.deepStrictEqual(writes(), []);
  CURVE = Object.assign(CL(), { list: LV((t) => { t.none[25] = 110; }), next: LV(), seen: 0, at: new Date(Date.now() + 60e3).toISOString() }); await auto({ live: L7(), sheet: SH7, appr: AP7() }, CON); await cvLast(/^sent \d/); assert(writes().length > 0); ok("the run by itself after numbers were saved: gets a new list first, then sends");
  LIST = { fail: true }; CURVE = CL(); await auto({ live: L7(), sheet: SH7, appr: AP7() }, CON); await cvLast(/^stopped.*can't be read/); assert.deepStrictEqual(writes(), []); ok("the run by itself: a list made with other numbers, or a table it can't read, sends nothing");
  LIST = { v: laF(), sha: "a" }; CURVE = null;

  // ---- 16: the list from the Pricing page (Derek, 2026-12-28: "accumulate changes and then create the price update") ----
  console.log("16. the Pricing page's list: checked against Live, sent on this page's own button, handed back once");
  const PL = (o) => Object.assign({ v: 1, id: "p1", at: Date.now(), kind: "save", of: 0, keys: [["k1", 5]], say: ["Week of Dec 14: list at 110% → 105%"], held: 1, over: 150,
    rows: [["7001", 10, 9.5, 10, 0.9], ["7002", 10.5, 9.5, 10, 0.9], ["7003", 10, 8, 10, 0.9], ["7006", 10, 9.5, 10, 0.9], ["7007", 10, 9.4, 12, 0.9]] }, o);
  const con = async (pl, o, st) => {
    await auto(Object.assign({ live: L7(), sheet: SH7, appr: AP7() }, o), st || {}); await page.waitForTimeout(400);
    await page.evaluate(({ pl, sent }) => { localStorage.removeItem("pcSent"); if (sent) localStorage.setItem("pcSent", JSON.stringify(sent)); if (pl) localStorage.setItem("pcPlan", JSON.stringify(pl)); else localStorage.removeItem("pcPlan"); }, { pl, sent: (o || {}).sent });
    await page.goto(ORIGIN + "/update.html#console"); await page.reload();
  };
  const coNote = (rx) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("conote").textContent), rx.source, { timeout: 40000 });
  const L8 = () => { const a = L7(); a.find((r) => r[0] === "7007")[MKc] = "10"; return a; };
  CURVE = null; LIST = { v: laF(), sha: "a" };
  await con(PL(), { live: L8() }); await coNote(/1 price ready \(1 down, 0 up\), -\$0\.50 in total/);
  const co = await page.$eval("#conote", (e) => e.textContent); assert(/4 left out/.test(co) && /1 its price changed since/.test(co) && /1 cut over 15%/.test(co) && /1 reviewed price/.test(co) && /1 its market moved 10% or more since/.test(co), co);
  await page.waitForTimeout(6000); assert.deepStrictEqual(writes(), []); ok("shows what can go and names the rest; opening it sends nothing");
  if (process.env.SHOT_CON) await page.screenshot({ path: process.env.SHOT_CON });
  await press("#cogo"); await page.waitForTimeout(1500); await page.click("#cogo"); await waitLog(/Cancelled/); await page.waitForTimeout(10500); assert.deepStrictEqual(writes(), []); assert(await page.evaluate(() => !!localStorage.getItem("pcPlan"))); ok("a second tap in the countdown cancels, the list stays");
  await press("#cogo"); await waitLog(/new prices are Live|Stopped/, 60000); assert.strictEqual(price("7001"), 9.5, await logText()); assert.strictEqual(price("7002"), 10); assert.strictEqual(price("7006"), 10);
  const cs = await page.evaluate(() => ({ s: JSON.parse(localStorage.getItem("pcSent")), p: localStorage.getItem("pcPlan"), u: localStorage.getItem("puUndoCurve"), f: localStorage.getItem("puUndo") }));
  assert.strictEqual(cs.p, null); assert.strictEqual(cs.u, null); assert.strictEqual(cs.f, null); assert.strictEqual(cs.s.length, 1); assert.deepStrictEqual([cs.s[0].id, cs.s[0].rows, cs.s[0].down, cs.s[0].held, cs.s[0].keys], ["p1", [["7001", 10, 9.5]], 0.5, 5, [["k1", 5]]]);
  rd = await stored("puRound"); assert(rd.kind === "console" && rd.sent.length === 1, JSON.stringify(rd)); assert.strictEqual(AB.paClean(rd).kind, "console"); assert.strictEqual(M.sheetCalls.filter((c) => c.op === "applied").length, 0);
  ok("Send: only that card, once; filed as console, the daily prices' own way back untouched, the list is gone");
  const w16 = writes().length; await page.goto(ORIGIN + "/update.html#console"); await page.reload(); await page.waitForTimeout(1500); assert.strictEqual(await page.isVisible("#con"), false); assert.strictEqual(writes().length, w16); ok("opened again: nothing offered twice");
  await con(PL({ at: Date.now() - 31 * 60e3 })); await coNote(/over 30 minutes old/); assert.strictEqual(await page.isVisible("#cogo"), false);
  await con(PL({ rows: [["7001", 10, -1, 10, 0.9]] })); await coNote(/row that can't be right/); assert.strictEqual(await page.isVisible("#cogo"), false);
  await con(PL({ rows: [["7001", 10, 9.5, 10, 0.5]] })); await coNote(/row that can't be right/);
  await con(PL(), { sent: [{ id: "p0", at: Date.now() - 864e5, kind: "save", down: 21.5, rows: [["7100", 210, 200]] }] }); await coNote(/more than a week may \(8%\)/); assert.strictEqual(await page.isVisible("#cogo"), false);
  await con(PL({ rows: [["7100", 200, 172, 200, 0.85 + 0.05]] })); await coNote(/under your floor now|more than one update may/); assert.strictEqual(await page.isVisible("#cogo"), false);
  await con(PL(), {}, { pend: { at: nowS, undo: false, rows: [["7001", 10, 9]], holds: [], run: {} } }); await coNote(/hasn't all shown on Live yet/); assert.strictEqual(await page.isVisible("#cogo"), false);
  await con(PL(), { appr: { fail: true } }); await coNote(/reviewed prices couldn't be checked/); assert.strictEqual(await page.isVisible("#cogo"), false); assert.deepStrictEqual(writes(), []);
  ok("an old list, a row that can't be right, a floor of its own making, the week's limit, an unfinished send, reviews that can't be read: no Send");
  await con(PL({ kind: "back", of: "p0", rows: [["7001", 10, 12.5, 10, 0.9], ["7002", 9, 10.5, 10, 0.9]] })); await coNote(/1 price ready \(0 down, 1 up\)/); ok("a put back: only a card still at the price that update set");
  const cr = (pl, rv, rec) => PU.puConsolePlan(L8(), Object.assign(PL(), pl), rv || {}, Date.now(), 0, rec || {}), wy1 = (r) => (r.skip[0] || [0, "sent"])[1];
  assert.strictEqual(wy1(cr({ kind: "back", rows: [["7001", 10, 8.6, 10, 0.9]] })), "under your floor now"); assert.strictEqual(wy1(cr({ kind: "back", rows: [["7001", 10, 9.5, 10, 0.9]] }, { 7001: {} })), "reviewed price");
  assert.strictEqual(wy1(cr({ rows: [["7001", 10, 9.5, 10, 0.9]] }, {}, { 7001: 1 })), "changed less than 6 days ago"); assert(/one-by-one limit/.test(wy1(cr({ rows: [["7100", 200, 195, 200, 0.9]] })))); assert.strictEqual(wy1(cr({ rows: [["7100", 200, 195, 200, 0.9, 1]] })), "sent");
  ok("a put back never goes under the floor or over a review; a card moved in the last 6 days, or an expensive one without its own tick, stays");
  // the sheet's round keeps a price sent from there
  await con(null, { sent: [{ id: "p0", at: Date.now() - 864e5, kind: "save", down: 1, rows: [["7001", 11, 10]] }] }); await page.evaluate((t) => localStorage.setItem("puLast", t), JSON.stringify({ at: new Date().toISOString(), text: toCSV(M.live), resp: { ok: true, sheet: "Pull Sheet", rows: SH7 } })); await page.goto(ORIGIN + "/update.html"); await page.reload();
  await page.waitForFunction(() => /sent from your Pricing page/.test(document.getElementById("asend").textContent)); const p16 = await page.$eval("#apply", (e) => e.textContent); assert(/1 as your sheet priced them/.test(p16), p16); assert(/1 on the price curve or sent/.test(p16), p16); ok("a full round leaves a card at the price you sent from the Pricing page");
  await browser.close();
  console.log(n + " checks passed");
}
main().catch((e) => { console.error(e); process.exit(1); });

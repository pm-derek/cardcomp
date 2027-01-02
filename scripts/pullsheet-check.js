// Pull sheet page (extension/ship): the rules, then the real extension loaded in Chromium against a made-up Seller Portal
// and Pull Sheet. Made-up orders and names only. Run: node scripts/pullsheet-check.js (needs playwright). SHOT=<dir> saves pictures.
// The mock is a local HTTPS server every outside address is pointed at, so the tab the extension opens is a real one.
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), https = require("https");
const { execFileSync } = require("child_process");
const EXT = path.join(__dirname, "..", "extension");
const C = require(path.join(EXT, "ship", "pull-core.js"));
let n = 0; const ok = (m) => { n++; console.log("  ok " + m); };
const O = ["AAAA0003-0000C3-00003", "AAAA0002-0000B2-00002", "AAAA0001-0000A1-00001"];   // newest first
const item = (o, x) => Object.assign({ orderNumber: o, orderStatus: "Ready to Ship", orderFulfillment: "Normal", buyerName: "Test Buyer" }, x);
const list = (os2, x) => ({ orders: os2.map((o) => item(o, x)), totalOrders: os2.length });
const HEAD = "Product Line,Product Name,Condition,Number,Set,Rarity,Quantity,Main Photo URL,Set Release Date,SkuId,Order Quantity";
const csvOf = (os2) => [HEAD].concat(os2.map((o, i) => "Pokemon,Testachu,Near Mint,4/102,Base Set,Rare,1,,01/09/1999," + (900 + i) + "," + o + ":1"), "Orders Contained in Pull Sheet:," + os2.join("|")).join("\r\n");
const page = (o, p, m) => "Test Buyer\nOrder Number: " + o + " Page " + p + " of " + m + "\n1 Pokemon - Base Set - Testachu\n";

console.log("1. rules (pull-core.js)");
{
  const s = C.plReq("search", { sellerKey: "ab12cd34" });
  assert.strictEqual(s.url, "https://order-management-api.tcgplayer.com/orders/search?api-version=2.0");
  assert.deepStrictEqual([s.body.filters.orderStatuses, s.body.filters.fulfillmentTypes], [["ReadyToShip"], ["Normal"]]);
  const p = C.plReq("slips", { orders: O, tz: -8, format: "FourBySixLabelIMb", layout: "x" });
  assert.deepStrictEqual(p.body, { sortingType: "ByRelease", format: "LeftWindowedEnvelope", timezoneOffset: -8, orderNumbers: O });
  for (const k of ["status-updates", "documents/export", "tracking", "constructor", "__proto__", ""]) assert.throws(() => C.plReq(k, { orders: O }));
  for (const bad of [[], ["x"], ["../status-updates"], null, [O[0] + "\n"]]) assert.throws(() => C.plReq("pull", { orders: bad }));
  ok("only the three reads, slips always in the plain format (the IMb ones mark orders shipped)");
  assert.deepStrictEqual(C.plOrders(list(O)).orders, O);
  assert.deepStrictEqual(C.plOrders(list(O, { orderStatus: "Presale: Shippable" })).orders, O);
  for (const [r, rx] of [[list(O, { orderFulfillment: "Direct" }), /regular/], [list(O, { orderFulfillment: undefined }), /regular/], [list(O, { orderStatus: "Shipped" }), /Ready to Ship/],
    [Object.assign(list(O), { totalOrders: 4 }), /4 orders but handed over 3/], [list([O[0], O[0]]), /twice/], [{ orders: [], totalOrders: 612 }, /by hand/], [{}, /readable/], [null, /readable/]]) assert(rx.test(C.plOrders(r).why));
  ok("Direct, shipped, missing or repeated orders stop it");
  assert.strictEqual(C.plCsvWhy(csvOf(O), O.slice().reverse()), "");
  assert(/not the same|has 2 orders/.test(C.plCsvWhy(csvOf(O.slice(1)), O))); assert(/cut off/.test(C.plCsvWhy(csvOf(O).split("\r\n").slice(0, -1).join("\r\n"), O))); assert(/wasn't a pull sheet/.test(C.plCsvWhy("<html>", O)));
  ok("the pull sheet file must hold exactly these orders");
  const good = [page(O[2], 1, 1), page(O[1], 1, 2), page(O[1], 2, 2), page(O[0], 1, 1)];
  assert.deepStrictEqual(C.plSlips(good, O).order, [O[2], O[1], O[0]]);
  for (const bad of [good.slice(0, 2), good.slice(1), [good[0], good[2], good[1], good[3]], good.concat(good[0]), [good[0], "scan", good[3]], []]) assert(C.plSlips(bad, O).why, "refused");
  ok("slip pages: a missing, repeated, swapped or unreadable page stops it");
  assert(C.plDoneWhy({ head: ["a"], rows: [["1"]], orders: 2 }, O)); assert(C.plDoneWhy({ head: ["a"], rows: [["1", "2"]], orders: 3 }, O)); assert.strictEqual(C.plDoneWhy({ head: ["a"], rows: [["1"]], orders: 3 }, O), "");
  { const c = C.plCols(["Batch", "Also", "Set", "Profit"], [["1", "x", " s ", "2.00"]]); assert.deepStrictEqual(c, { head: ["Batch", "Set"], rows: [["1", "s"]], tails: null });
    // Derek, 2027-01-01: the card number sits right behind the name, the Number column is gone (an older script still sends it)
    const o = C.plCols(["Product Name", "Number", "Set"], [["Houndour - 204/197", "204/197", "s"], ["Snorlax (Secret)", "224/198", "s"], ["Dark Magneton", "", "s"], ["Pikachu - 58/102 (Shadowless)", "58/102", "s"]]);
    assert.deepStrictEqual(o.head, ["Product Name", "Set"]);
    assert.deepStrictEqual(o.rows.map((r) => r[0]), ["Houndour 204/197", "Snorlax (Secret) 224/198", "Dark Magneton", "Pikachu - 58/102 (Shadowless)"]);
    assert.deepStrictEqual(o.tails, ["204/197", "224/198", "", ""], "a number is never printed twice, a card with none gets none");
    assert.deepStrictEqual(C.plCols(["Product Name", "Number"], [["Charizard 1999 Promo", "199"]]).rows[0], ["Charizard 1999 Promo 199"], "part of another number is not the card number");
    // the new script sends the name with its number and says which part is the number; a number that isn't the end of the name is not trusted
    const n = C.plCols(["Batch", "Product Name", "Set"], [["1", "Houndour 204/197", "s"], ["1", "Mew", "s"], ["1", "Eevee 1/9", "s"]], ["204/197", "", "7/7"]);
    assert.deepStrictEqual(n.rows.map((r) => r[1]), ["Houndour 204/197", "Mew", "Eevee 1/9"]); assert.deepStrictEqual(n.tails, ["204/197", "", ""]);
    assert.strictEqual(C.plCols(["Batch", "Product Name"], [["1", "Mew 1/9"]], ["1/9", "x"]).tails, null, "a list of another length is ignored");
    const H = ["Batch", "Seq", "Qty", "Slip", "Product Name", "Number", "Cond", "Rar", "Set"], m = (t, pt) => t.length * pt * 0.7;
    const rows = (k, nm, st) => Array.from({ length: k }, () => ["12", "101", "1", "3", nm, "4/102", "NM RH", "SIR", st]);
    const few = C.plFit(H, rows(10, "Testachu", "Base Set"), m), many = C.plFit(H, rows(400, "Testachu", "Base Set"), m), longSet = C.plFit(H, rows(50, "Mew", "A set with quite a long name of many words"), m), longName = C.plFit(H, rows(50, "A card with quite a long name of many words", "Mew"), m);
    assert.strictEqual(few.pages, 1); assert(few.pt > 9.5); assert(many.pages > 5 && many.pt >= 9.5); assert(longSet.widths[8] > longName.widths[8]);
    for (const f of [few, many, longSet, longName]) assert(Math.abs(f.widths.reduce((a, b) => a + b, 0) - 7.5 * 96) < 1);
    }
  ok("print layout: no Also or Profit, columns follow the cards, never under 9.5 pt, larger when it costs no page");
  { const sh = ["Order ID", "Name", "Address 1", "Address 2", "City", "State", "Zip", "Country", "Weight (oz)", "Rubber Stamp 1", "Rubber Stamp 2"], row = ["O1", 'Test "T" Buyer, Jr', "1 Test St", "", "Town", "CA", "02134", "US", 0.9, "Slip 1", "O1"];
    const x = C.plShip({ head: sh, files: [{ kind: "std", name: "ignored", rows: [row] }], look: ["Weigh 1"], skipped: 2 });
    assert.strictEqual(x.files[0].name, "Pirate Ship"); assert(x.files[0].csv.includes('"O1","Test ""T"" Buyer, Jr","1 Test St","","Town","CA","02134"')); assert.strictEqual(x.files[0].csv.trim().split("\r\n").length, 2);
    for (const bad of [null, {}, { why: "boom" }, { head: sh.slice(1), files: [] }, { head: sh, files: [{ kind: "x", rows: [row] }] }, { head: sh, files: [{ kind: "constructor", rows: [row] }] }, { head: sh, files: [{ kind: "std", rows: [row.slice(1)] }] }, { head: sh, files: [{ kind: "std", rows: [row.map((v, i) => (i === 6 ? "" : v))] }] }]) assert(C.plShip(bad).why); }
  ok("Pirate Ship files: zips and commas survive, a label with no full address is refused");
  const js = fs.readFileSync(path.join(EXT, "ship", "pull.js"), "utf8");
  assert.strictEqual((js.match(/executeScript/g) || []).length, 3); assert(!/innerHTML|insertAdjacentHTML|localStorage|onMessage|documents\/export|status-updates/.test(js));
  assert.deepStrictEqual(js.match(/storage\.local\.set\(\{[^}]*\}/g), ["storage.local.set({ plDirectSeen: seen }"]);
  assert.strictEqual((js.match(/fetch\(/g) || []).length, 3); assert.strictEqual((js.match(/const q = plReq\(kind, a\)/g) || []).length, 2);
  assert.strictEqual((js.match(/fetch\(x\.url/g) || []).length, 2);   // TCGplayer is only ever asked for an address plReq built
  ok("the page: no message listener, only the list of Direct orders already sent is saved, no HTML from outside, requests only through plReq");
  // Direct sale prices: the two reads and what is kept of them
  const K = "ab12cd34", D1 = "AAAAAAAA-BBBBBB-00001", now = Date.UTC(2027, 0, 10, 12);
  const d = C.plReq("direct", { sellerKey: K, from: 250 });
  assert.strictEqual(d.url, "https://order-management-api.tcgplayer.com/orders/search?api-version=2.0");
  assert.deepStrictEqual(d.body, { searchRange: "LastThreeMonths", filters: { sellerKey: K, fulfillmentTypes: ["Direct"] }, sortBy: [{ sortingType: "orderDate", direction: "descending" }], from: 250, size: 250 });
  assert.deepStrictEqual(C.plReq("order", { order: D1 }), { url: "https://order-management-api.tcgplayer.com/orders/" + D1 + "?api-version=2.0", method: "GET" });
  for (const bad of ["status-updates", D1 + "/status-updates", "../x", "", null, D1 + "?x=1"]) assert.throws(() => C.plReq("order", { order: bad }));
  for (const bad of [-1, 1.5, "0", 9999]) assert.throws(() => C.plReq("direct", { sellerKey: K, from: bad }));
  assert.throws(() => C.plReq("direct", { sellerKey: "", from: 0 }));
  ok("Direct prices: one list read and one order read, built only from a seller key, a page number or an order number");
  const dl = (os2) => ({ totalOrders: os2.length, orders: os2 }), di = (id, days, f) => ({ orderNumber: id, orderDate: new Date(now - days * 864e5).toISOString(), orderFulfillment: f || "Direct" });
  assert.deepStrictEqual(C.plDirectList(dl([di(D1, 1), di("AAAAAAAA-BBBBBB-00002", 20)]), now), { orders: [{ id: D1, at: now - 864e5 }], total: 2, more: false, got: 2 });
  assert(C.plDirectList(dl([di(D1, 1, "Normal")]), now).why); assert(C.plDirectList(dl([{ orderNumber: "x" }]), now).why); assert(C.plDirectList(null, now).why);
  const pg100 = Array.from({ length: 100 }, (_, i) => di("AAAAAAAA-BBBBBB-" + String(10000 + i), 1));
  assert.strictEqual(C.plDirectList({ totalOrders: 300, orders: pg100 }, now, 0).more, true); assert.strictEqual(C.plDirectList({ totalOrders: 300, orders: pg100 }, now, 200).more, false);
  assert(C.plDirectList({ totalOrders: 300, orders: [] }, now, 100).why);   // TCGplayer's total says more, the page came back empty
  ok("Direct prices: only orders TCGplayer calls Direct, sold in the last 14 days; a regular order in the list stops the read");
  const prod = (sku, q, u, x) => Object.assign({ name: "Pokemon - Set: Testachu", skuId: sku, quantity: q, unitPrice: u, extendedPrice: Math.round(q * u * 100) / 100 }, x);
  const ord = (P, x) => Object.assign({ orderNumber: D1, orderFulfillment: "Direct", createdAt: "2027-01-09T10:00:00Z", refunds: 0, products: P, productAmount: Math.round(P.reduce((t, p) => t + p.extendedPrice, 0) * 100) / 100 }, x);
  assert.deepStrictEqual(C.plDirectRows(D1, ord([prod("111", 1, 12.34), prod("222", 2, 3.5)])).rows, [[D1, "2027-01-09T10:00:00.000Z", "111", 1, 12.34, "Pokemon - Set: Testachu", ""], [D1, "2027-01-09T10:00:00.000Z", "222", 2, 3.5, "Pokemon - Set: Testachu", ""]]);
  { const rf = C.plDirectRows(D1, ord([prod("111", 1, 12.34)], { refunds: 1 })); assert(rf.refunded && rf.rows[0][6] === "refunded"); }
  assert.deepStrictEqual(C.plDirectBad({ id: D1, at: Date.UTC(2027, 0, 9, 10) }), [D1, "2027-01-09T10:00:00.000Z", "", 0, 0, "", "unreadable"]);
  for (const bad of [ord([prod("111", 1, 12.34)], { productAmount: 20 }), ord([prod("111", 1, 12.34)], { orderFulfillment: "Normal" }), ord([prod("111", 1, 12.34)], { orderNumber: "AAAAAAAA-BBBBBB-00009" }),
    ord([prod("=1", 1, 5)]), ord([prod("111", 0, 5)]), ord([prod("111", 1, 0)]), ord([prod("111", 2, 5, { extendedPrice: 5 })]), ord([]), ord([prod("111", 1, 5)], { createdAt: "soon" }), null])
    assert(C.plDirectRows(D1, bad).why && !C.plDirectRows(D1, bad).rows);
  ok("Direct prices: a sale is kept only when every card is readable and the cards add up to the order; a refunded order is marked refunded, an unreadable one is reported as such");
}

(async () => {
  console.log("2. the extension in Chromium, made-up Seller Portal and Pull Sheet");
  const { chromium } = require("playwright");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccps-"));
  let M; const reset = (o) => { M = Object.assign({ list: list(O), csv: csvOf(O), pdf: PDF, calls: [], sheet: [], signin: false, key: "ab12cd34", answer: null, dcalls: [], dsheet: [], dlist: { orders: [], totalOrders: 0 }, dorders: {} }, o); };
  let PDF, DONE;
  const crt = path.join(dir, "c.pem"), pem = path.join(dir, "k.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=mock", "-keyout", pem, "-out", crt], { stdio: "ignore" });
  const srv = https.createServer({ key: fs.readFileSync(pem), cert: fs.readFileSync(crt) }, (q, r) => {
    let body = ""; q.on("data", (d) => { body += d; }); q.on("end", () => {
      const host = q.headers.host, p = q.url.split("?")[0], send = (code, type, b, h) => { r.writeHead(code, Object.assign({ "content-type": type }, h)); r.end(b); };
      if (!M) return send(200, "text/html", "");
      if (host === "sellerportal.tcgplayer.com") return M.signin ? send(302, "text/html", "", { location: "https://store.tcgplayer.com/login" })
        : send(200, "text/html", "<title>Orders</title><script>window.root={user:{seller:{sellerKey:" + JSON.stringify(M.key) + "}}}</script>");
      if (host === "order-management-api.tcgplayer.com") {
        const h = { "access-control-allow-origin": "https://sellerportal.tcgplayer.com", "access-control-allow-credentials": "true", "access-control-allow-headers": "content-type" };
        if (q.method === "OPTIONS") return send(200, "text/plain", "", h);
        const jb = body ? JSON.parse(body) : null, dm = /^\/orders\/([0-9A-F]{8}-[0-9A-F]{6}-[0-9A-F]{5})$/.exec(p);
        if (dm || (p === "/orders/search" && jb.filters.fulfillmentTypes[0] === "Direct")) {   // Direct sale prices: kept apart from the pull sheet's three reads
          M.dcalls.push([q.method, p, jb]);
          if (M.dhttp) return send(M.dhttp, "text/plain", "no", h);
          if (!dm) return send(200, "application/json", JSON.stringify(M.dlist), h);
          return M.dorders[dm[1]] ? send(200, "application/json", JSON.stringify(M.dorders[dm[1]]), h) : send(404, "text/plain", "", h);
        }
        M.calls.push([q.method, p, jb]);
        if (M.http) return send(M.http, "text/plain", "no", h);
        if (p === "/orders/search") return send(200, "application/json", JSON.stringify(M.list), h);
        if (p === "/orders/pull-sheets/export") return send(200, "text/csv", M.csv, h);
        if (p === "/orders/packing-slips/export") return send(200, "application/pdf", M.pdf, h);
        return send(500, "text/plain", "", h);
      }
      if (host === "script.google.com") { const b = JSON.parse(body);
        if (b.op === "directsales") { M.dsheet.push(b); return send(200, "application/json", JSON.stringify(M.danswer || { ok: true, added: b.rows.length })); }
        M.sheet.push(b); return send(200, "application/json", JSON.stringify(M.answer ? M.answer(b) : DONE)); }
      send(200, "text/html", "<title>x</title>");
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const ctx = await chromium.launchPersistentContext(dir, { channel: "chromium", headless: true, viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2,
    args: ["--disable-extensions-except=" + EXT, "--load-extension=" + EXT, "--no-proxy-server", "--ignore-certificate-errors", "--host-resolver-rules=MAP * 127.0.0.1:" + srv.address().port] });
  try {
    const helper = await ctx.newPage();
    const pdfOf = async (pages) => { await helper.setContent(pages.map((p) => "<div style='break-after:page;font:14px Arial'>" + p.trim().split("\n").map((l) => "<p>" + l + "</p>").join("") + "</div>").join("")); return helper.pdf({ format: "Letter" }); };
    PDF = await pdfOf([page(O[2], 1, 1), page(O[1], 1, 2), page(O[1], 2, 2), page(O[0], 1, 1)]);
    const HD = ["Batch", "Seq", "Qty", "Slip", "Product Name", "Number", "Cond", "Rar", "Set", "Also", "Profit"];
    const ROWS = Array.from({ length: 70 }, (_, i) => [String(12 + (i >> 4)), String(i + 1), "1", String(i % 3 + 1), "Testachu <b>" + i + "</b> with a fairly long card name", ["4/102", "TG05/TG30", "GG70/GG70", "SWSH284"][i % 4], ["NM", "LP Holo", "NM RH"][i % 3], ["H", "SIR", "SEC", "HYP"][i % 4], "SWSH12.5 Galarian Gallery", i === 3 ? "batch 14 #22 + OLD x2" : "", i % 5 ? "1.25" : "1034.56"]);
    ROWS[2][2] = "2****"; ROWS[60][0] = "OLD"; ROWS[60][1] = "SWSH12.5";
    const LB = (o) => [o, "Test Buyer", "1 Test St", "", "Town", "CA", "02134", "US", 0.9, "Slip 1 · 1 card", o];
    DONE = { ok: true, ship: { head: ["Order ID", "Name", "Address 1", "Address 2", "City", "State", "Zip", "Country", "Weight (oz)", "Rubber Stamp 1", "Rubber Stamp 2"], files: [{ kind: "std", rows: [LB(O[0])] }, { kind: "sig", rows: [LB(O[1]), LB(O[2])] }], look: ["Weigh 1 (near a price step)"], skipped: 0 }, state: "done", head: HD, rows: ROWS, shade: ROWS.map((_, i) => (i >> 4) % 2), orders: 3, cards: 71, msgs: [{ title: "Staple these", lines: ["Slip 2: 2 pages"], details: [] }, { title: "t", lines: ["Sorted."], details: [], note: true }] };
    let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
    const id = new URL(sw.url()).host, URLP = "chrome-extension://" + id + "/ship/pull.html";
    const pg = await ctx.newPage(); const errs = []; pg.on("pageerror", (e) => errs.push(e.message));
    await pg.goto(URLP); await pg.waitForSelector("#setup:not([hidden])"); assert(await pg.isHidden("#flow"));
    ok("not connected: says to connect on the Price update page");
    await pg.evaluate(() => chrome.storage.local.set({ puUrl: "https://script.google.com/macros/s/AAAAAAAAAAAAAAAAAAAAAAAAAAAA/exec", puKey: "k".repeat(40) }));
    const st = async (rx) => { await pg.waitForFunction((r) => { const t = document.getElementById("gst"), b = document.getElementById("go"); return !b.disabled && new RegExp(r).test(t.textContent) && !/^Reading/.test(document.getElementById("dst").textContent); }, rx.source, { timeout: 30000 }).catch(async () => { throw new Error("wanted " + rx + ", page says: " + await pg.textContent("#gst") + " | " + await pg.textContent("#dst")); }); return pg.textContent("#gst"); };
    const run = async (o, rx) => { reset(o); await pg.reload(); await pg.click("#go"); return st(rx); };
    const tabs = () => ctx.pages().filter((p) => /tcgplayer\.com/.test(p.url())).length;

    await run({}, /^✓ 3 orders, 71 cards/);
    assert.deepStrictEqual(M.calls.map((c) => c[0] + c[1]).sort(), ["POST/orders/packing-slips/export", "POST/orders/pull-sheets/export", "POST/orders/search"]);
    const b = M.sheet[0]; assert.strictEqual(M.sheet.length, 1); assert.deepStrictEqual(b.slipOrder, [O[2], O[1], O[0]]); assert.strictEqual(b.op, "pullsheet"); assert.strictEqual(b.csv, M.csv);
    assert.strictEqual((b.slips.match(/^Order Number: \S+ Page \d of \d\s*$/gm) || []).length, 4);
    assert.deepStrictEqual(M.calls.find((c) => /slips/.test(c[1]))[2].format, "LeftWindowedEnvelope");
    assert.strictEqual(tabs(), 0); ok("one click: three reads, the slip PDF read, one sort in the Pull Sheet, the Seller Portal tab closed");
    assert.deepStrictEqual(M.dcalls.map((c) => c[0] + c[1]), ["POST/orders/search"]); assert.strictEqual(M.dsheet.length, 1); assert.deepStrictEqual(M.dsheet[0].rows, []); assert.strictEqual(M.dsheet[0].read.complete, true); assert.deepStrictEqual(M.dsheet[0].read.list, []);
    assert(/^Direct sale prices: nothing new\.$/.test(await pg.textContent("#dst")));
    ok("Direct prices: no Direct orders = one list read, the sheet is told the read was complete, one grey line at the foot");
    {
      const DA = "AAAAAAAA-BBBBBB-00001", DB = "AAAAAAAA-BBBBBB-00002", DC = "AAAAAAAA-BBBBBB-00003", iso = (d) => new Date(Date.now() - d * 864e5).toISOString();
      const li = (id, d) => ({ orderNumber: id, orderDate: iso(d), orderFulfillment: "Direct", buyerName: "Secret Buyer", shippingZipCode: "94000" });
      const od = (id, P, x) => Object.assign({ orderNumber: id, orderFulfillment: "Direct", createdAt: iso(1), buyerName: "Secret Buyer", shippingAddress: { recipientName: "Secret Buyer", addressOne: "1 Hidden St" },
        transaction: { productAmount: P.reduce((t, p) => t + p.extendedPrice, 0) }, refunds: [], products: P }, x);
      const pr = (sku, q, u) => ({ name: "Pokemon - Set: Testachu", skuId: sku, quantity: q, unitPrice: u, extendedPrice: q * u, url: "https://x" });
      const D = { dlist: { totalOrders: 3, orders: [li(DA, 1), li(DB, 2), li(DC, 3)] }, dorders: { [DA]: od(DA, [pr("111", 1, 12.5), pr("222", 2, 3)]), [DB]: od(DB, [pr("333", 1, 40)], { refunds: [{ amount: 40 }] }), [DC]: od(DC, [pr("444", 1, 7)]) } };
      await pg.evaluate(() => new Promise((r) => chrome.storage.local.remove("plDirectSeen", r)));
      await run(D, /^✓ 3 orders/);
      assert.deepStrictEqual(M.dcalls.map((c) => c[0] + c[1]), ["POST/orders/search", "GET/orders/" + DA, "GET/orders/" + DB, "GET/orders/" + DC]);
      assert.strictEqual(M.dsheet.length, 1); const ds = M.dsheet[0];
      assert.deepStrictEqual(ds.rows.map((r) => [r[0], r[2], r[3], r[4], r[6]]), [[DA, "111", 1, 12.5, ""], [DA, "222", 2, 3, ""], [DB, "333", 1, 40, "refunded"], [DC, "444", 1, 7, ""]]);
      assert.strictEqual(ds.read.complete, true); assert.deepStrictEqual(ds.read.list.map((o) => o[0]), [DA, DB, DC]); assert(Math.abs(ds.read.to - ds.read.from - 14 * 864e5) < 1000);
      assert(!/Secret|Hidden|94000/.test(JSON.stringify(M.dsheet)) && !/Secret|Hidden/.test(await pg.content()));
      assert(/^Direct sale prices: 3 new orders saved for Direct ③ in the Pull Sheet, 1 with a refund \(those cards stay estimated\)\.$/.test(await pg.textContent("#dst"))); assert.strictEqual(tabs(), 0);
      ok("Direct prices: each new Direct order is opened once, its cards' prices go to the Pull Sheet, a refunded one is marked, the sheet gets the full list of orders, the buyer never leaves the tab");
      await run(D, /^✓ 3 orders/);
      assert.deepStrictEqual(M.dcalls.map((c) => c[0] + c[1]), ["POST/orders/search"]); assert.deepStrictEqual(M.dsheet[0].rows, []); assert.strictEqual(M.dsheet[0].read.list.length, 3);
      ok("Direct prices: an order already saved is not opened again, and the sheet still hears which orders exist");
      await run(Object.assign({}, D, { danswer: { ok: true, added: 0, complete: false, missing: [DC] } }), /^✓ 3 orders/);
      assert(/1 more next time/.test(await pg.textContent("#dst")));
      await run(D, /^✓ 3 orders/); assert.deepStrictEqual(M.dcalls.map((c) => c[0] + c[1]), ["POST/orders/search", "GET/orders/" + DC]);
      ok("Direct prices: an order the sheet says it lacks (a cleared tab) is opened and sent again");
      await pg.evaluate(() => new Promise((r) => chrome.storage.local.remove("plDirectSeen", r)));
      await run(Object.assign({}, D, { dorders: Object.assign({}, D.dorders, { [DC]: undefined }) }), /^✓ 3 orders/);
      assert.deepStrictEqual(M.dsheet[0].rows.filter((r) => r[0] === DC).map((r) => r[6]), ["unreadable"]); assert(/1 not readable \(that RI stays estimated\)/.test(await pg.textContent("#dst")));
      ok("Direct prices: an order that can't be opened is reported to the sheet as unreadable, never skipped in silence");
      await pg.evaluate(() => new Promise((r) => chrome.storage.local.remove("plDirectSeen", r)));
      await run(Object.assign({}, D, { danswer: { ok: false, why: "unknown request" } }), /^✓ 3 orders/);
      assert(/weren't read this time \(the Pull Sheet's script doesn't have this step yet\)/.test(await pg.textContent("#dst")));
      await run(D, /^✓ 3 orders/); assert.strictEqual(M.dsheet.length, 1); assert.strictEqual(M.dsheet[0].rows.length, 4);
      ok("Direct prices: when the sheet doesn't take them, the line says so and they are sent again next time");
      await run(Object.assign({}, D, { dhttp: 500 }), /^✓ 3 orders/);
      assert(/weren't read this time \(HTTP 500\)\. Nothing was changed/.test(await pg.textContent("#dst"))); assert.strictEqual(tabs(), 0); assert.strictEqual(await pg.locator("#pull tbody tr").count(), 70);
      ok("Direct prices: TCGplayer refusing the read leaves the pull sheet as it is and closes the tab");
      await pg.evaluate(() => new Promise((r) => chrome.storage.local.remove("plDirectSeen", r)));
    }
    assert.strictEqual(await pg.locator("#pull tbody tr").count(), 70); assert.strictEqual(await pg.locator("#pull b:not(.num)").count(), 0); assert(/Slip 2: 2 pages/.test(await pg.textContent("#msgs")));
    const kept = await pg.evaluate(async () => JSON.stringify([await chrome.storage.local.get(null), { ...localStorage }])); assert(!/AAAA000|Test Buyer/.test(kept));
    ok("rows shown as text, the sheet's messages shown, no regular order and no buyer saved in the browser (Direct prices keep only the numbers of Direct orders already sent)");
    if (process.env.SHOT) await pg.screenshot({ path: path.join(process.env.SHOT, "page.png") });
    assert.deepStrictEqual(await pg.locator("#pull th").allTextContents(), ["Batch", "Seq", "Qty", "Slip", "Product Name", "Cond", "Rar", "Set"]);
    assert.strictEqual(await pg.locator("#pull td b.num").count(), 70); assert.strictEqual(await pg.locator("#pull tbody tr >> nth=1").locator("td >> nth=4").textContent(), "Testachu <b>1</b> with a fairly long card name TG05/TG30");
    assert.strictEqual(await pg.locator("#pull tbody tr >> nth=1").locator("b.num").textContent(), "TG05/TG30"); assert.strictEqual(await pg.locator("#pull td b.num >> nth=0").evaluate((e) => getComputedStyle(e).fontWeight), "700");
    ok("the card number sits bold right behind the name, and the Number column is gone"); assert.deepStrictEqual(await pg.locator("#ship a").allTextContents(), ["Pirate Ship: 1 label", "Pirate Ship signature: 2 labels"]);
    const [dl] = await Promise.all([pg.waitForEvent("download"), pg.click("#ship a >> nth=1")]); assert(/^Pirate Ship signature \d{4}-\d\d-\d\d\.csv$/.test(dl.suggestedFilename()));
    assert.strictEqual(fs.readFileSync(await dl.path(), "utf8").trim().split("\r\n").length, 3); assert(/Weigh 1/.test(await pg.textContent("#ship"))); ok("Pirate Ship files download from the page; Also and Profit are gone even from an older script");
    const paper = await pg.pdf({ preferCSSPageSize: true, printBackground: false });
    if (process.env.SHOT) fs.writeFileSync(path.join(process.env.SHOT, "print.pdf"), paper);
    assert.strictEqual(String((paper.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length), await pg.evaluate(() => [...document.querySelectorAll("#tiles .tile")].pop().lastChild.textContent)); ok("the page count it shows is the page count that prints");
    await pg.emulateMedia({ media: "print" });
    const pr = await pg.evaluate(() => { const vis = (e) => !!e && getComputedStyle(e).display !== "none"; const p = document.getElementById("pull");
      return { nav: vis(document.querySelector(".ccnav")), btn: vis(document.getElementById("prt")) && document.getElementById("prt").offsetParent !== null, head: getComputedStyle(p.tHead).display, col: getComputedStyle(p.tBodies[0].rows[0].cells[4]).color,
        band: [0, 1, 2, 7].map((i) => getComputedStyle(p.tBodies[0].rows[16].cells[i]).backgroundColor).join(" "), scheme: getComputedStyle(document.documentElement).colorScheme, bold: getComputedStyle(p.tBodies[0].rows[0].cells[3]).fontWeight, wide: p.scrollWidth > p.clientWidth + 1 }; });
    // on paper no batch, quantity, number, rarity or profit breaks onto a second line or runs into the next column
    await pg.setViewportSize({ width: Math.round(7.8 * 96), height: 1000 });   // the page between its margins; the sheet keeps .3in clear on the left
    assert.strictEqual(await pg.evaluate(() => Math.round(document.getElementById("pull").getBoundingClientRect().left - document.getElementById("paper").getBoundingClientRect().left)), Math.round(0.3 * 96), "the sheet starts .3in in from the left");
    const broke = await pg.evaluate(() => [...document.querySelectorAll("#pull th, #pull td")].filter((c) => { const i = c.cellIndex, r = document.createRange(); if (!c.firstChild || (c.tagName === "TD" && ![0, 2, 3, 5, 6].includes(i))) return false;
      r.selectNodeContents(c); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1 || c.scrollWidth > c.clientWidth + 1; }).map((c) => c.textContent));
    assert.deepStrictEqual(broke, [], "cells that break on paper"); await pg.setViewportSize({ width: 1200, height: 900 });
    assert.deepStrictEqual(pr, { nav: false, btn: false, head: "table-header-group", col: "rgb(0, 0, 0)", band: "rgb(228, 228, 228) rgb(228, 228, 228) rgb(255, 255, 255) rgb(255, 255, 255)", scheme: "light", bold: "700", wide: false });
    await pg.emulateMedia({ media: "screen" }); ok("printed: only the pull sheet, black on white, grey bands behind Batch and Seq only, no dark page frame, column names on every page");
    const [slip] = await Promise.all([ctx.waitForEvent("page"), pg.click("#slp")]); assert(/^blob:chrome-extension:/.test(slip.url()) || slip.url() === "about:blank" || slip.url() === ""); await slip.close(); ok("the packing slips open in their own tab");

    let asked = 0;
    await run({ answer: (x) => (x.answers.asks.q1 ? DONE : (asked++, { ok: true, state: "ask", ask: { id: "q1", kind: "pick", title: "Replace the pull in Sheet1?", lines: ["Its 9 orders aren't marked shipped."], options: ["YES", "CANCEL"] }, msgs: [] })) }, /One question/);
    assert(await pg.isHidden("#s2")); await pg.click("#ask button:has-text('Yes')"); await st(/^✓ 3 orders/); assert.strictEqual(M.sheet.length, 2); assert.strictEqual(M.calls.length, 3);
    await run({ answer: () => ({ ok: true, state: "ask", ask: { id: "q1", kind: "pick", title: "Replace?", lines: [], options: ["YES", "CANCEL"] }, msgs: [] }) }, /One question/);
    await pg.click("#ask button:has-text('Cancel')"); await st(/^Stopped/); assert.strictEqual(M.sheet.length, 1); ok("the sheet's question is asked here; Cancel sends nothing more");

    const stop = async (o, rx, m) => { await run(o, rx); assert.strictEqual(M.sheet.length, 0, m + ": nothing sent to the sheet"); assert(await pg.isHidden("#s2")); assert.strictEqual(tabs(), 0, m + ": tab closed"); };
    await stop({ list: { orders: [], totalOrders: 0 } }, /No regular orders/, "none");
    await stop({ list: list(O, { orderFulfillment: "Direct" }) }, /isn't a regular order/, "Direct");
    await stop({ csv: csvOf(O.slice(1)) }, /pull sheet has 2 orders/, "csv");
    await stop({ pdf: await pdfOf([page(O[2], 1, 1), page(O[1], 1, 1)]) }, /packing slips have 2 orders/, "slips");
    await stop({ pdf: "<html>" }, /weren't a PDF/, "not a pdf");
    await stop({ http: 401 }, /sign in/, "401");
    await stop({ signin: true }, /sign in/, "signed out");
    ok("no orders, a Direct order, other orders in a file, not a PDF, signed out: stops before the sheet, tab closed");
    await run({ answer: () => ({ ok: false, why: "unknown request" }) }, /doesn't have this step yet/);
    await run({ answer: () => ({ ok: true, state: "stopped", msgs: [{ title: "Sort", lines: ["No rows."] }] }) }, /Sort No rows\. Nothing was changed/);
    await run({ answer: () => ({ ok: true, state: "stopped", wrote: true, msgs: [{ note: true, lines: ["Last pull: 1 order(s) marked shipped here."] }] }) }, /marked shipped here\. Sheet1 holds the new pull but/);
    await run({ answer: () => Object.assign({}, DONE, { orders: 2 }) }, /sorted 2 orders, not 3/); assert(await pg.isHidden("#s2"));
    ok("an old script, a stop or a different count from the sheet: nothing to print");
    assert.deepStrictEqual(errs, []);
  } finally { await ctx.close(); srv.close(); srv.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log("pullsheet-check: " + n + " checks passed");
})().catch((e) => { console.error(e); process.exit(1); });

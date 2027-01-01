// Checks for the TCGplayer payments reader (extension/payments/payments-bg.js). No network, made-up numbers.
// Run: node scripts/payments-check.js
//  1. payTable on a mock of the Payments page markup (the pending fragment + Past Payment History): rows, Not Scheduled,
//     totals row skipped, money and dates, a page without the table (signed out) = null.
//  2. payCheck against mocked fetches: writes payments.json to cardcomp-data (sha, branch, content), skips an unchanged
//     read, rewrites after 6 h, keeps quiet when signed out, reports a missing token.
//  3. RIs (payments/ri-bg.js): the list and detail pages (made-up RIs), signed out / filtered / changed page = nothing
//     written, tracking read once, an RI that drops off the list still followed, reads only.
//  4. Reports (payments/reports-bg.js): the months and quarters asked for, totals that don't add up or other dates = not kept, a
//     made-up Excel file read, International rows kept, weekly re-read, signed out, fixed addresses only.
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const EXT = path.join(__dirname, "..", "extension");
let n = 0; const ok = (name) => { n++; console.log("  ok  " + name); };

const row = (a, b, c, d, e, f, g, h, i, link) => `
            <tr class="gradeA odd">
                <td>
                    ${a}
                </td>
                <td>${b}</td>
                <td>${c}</td>
                <td class="green">${d}</td>
                <td class="red">${e}</td>
                <td class="red">${f}</td>
                <td class="green">${g}</td>
                    <td>${h}</td>
                    <td>${i}</td>
                <td style="text-align:center"><a href="${link}">View Orders</a></td>
            </tr>`;
const HEAD = `<thead><tr><th><div>Estimated Transfer Arrival</div></th><th><div>Payment Initiated On</div></th><th>Orders</th>
  <th>Total Sales (+)</th><th>Total Fees (-)</th><th>Refunded Orders (-)</th><th>Refunded Fees (+)</th><th>Adjustments</th><th>Payment</th><th></th></tr></thead>`;
const PENDING = `<div class="widget"><div class="title"><h6>Estimated Future Payments</h6></div><table class="display dTable">${HEAD}<tbody>
${row("Not Scheduled *", "Not Scheduled", "12", "$1,200.00", "$200.00", "$0.00", "$0.00", "-", "$1,000.00", "PendingPaymentOrders?includeAdjustments=False")}
${row("1/9/2027", "1/5/2027", "3", "$110.00", "$15.00", "$10.00", "$1.00", "$2.50", "$88.50", "x")}
${row("1/12/2027", "1/7/2027", "1,204", "$12,000.00", "$2,000.00", "$0.00", "$0.00", "-", "$10,000.00", "y")}
        <tr id="totals-row">
            <td colspan="2" style="font-weight:bold">Totals</td>
            <td>1,219</td><td class="green">$13,310.00</td><td class="red">$2,215.00</td><td class="red">$10.00</td>
            <td class="green">$1.00</td><td>$2.50</td><td>$11,088.50</td><td></td>
        </tr>
</tbody></table></div>`;
const PAGE = `<html><body><h4>Payment Information and History</h4><div id="pendingPaymentsContent"></div>
<div class="widget"><div class="title"><h6>Past Payment History</h6></div><table class="display dTable">${HEAD}<tbody>
${row("<span>1/4/2027</span>", "12/31/2026", "20", "$300.00", "$50.00", "$5.00", "$0.50", "$0.00", "$245.50", "z")}
${row("<span>12/30/2026</span>", "12/24/2026", "7", "$70.00", "$10.00", "$0.00", "$0.00", "($1.00)", "$59.00", "w")}
</tbody></table></div></body></html>`;
const SIGNED_OUT = `<html><body><form action="/login">Sign in</form></body></html>`;

function load(fetchImpl, store) {
  const ctx = { console, JSON, Object, Set, RegExp, Promise, String, Array, Error, Date, Math, parseInt, parseFloat, isFinite, Number, Uint8Array, DataView, TextDecoder, Blob, Response, DecompressionStream, Intl, setTimeout,
    btoa: (s) => Buffer.from(s, "binary").toString("base64"), unescape, encodeURIComponent,
    fetch: fetchImpl,
    chrome: { storage: { local: { get: (k, cb) => cb(store), set: (o, cb) => { Object.assign(store, o); cb && cb(); } } },
      alarms: { get: (nm, cb) => cb(null), create: () => {}, onAlarm: { addListener: () => {} } } } };
  vm.createContext(ctx);
  vm.runInContext(`const b64enc = (s) => btoa(unescape(encodeURIComponent(s)));
function token() { return new Promise((res) => chrome.storage.local.get("ghToken", (r) => res((r && r.ghToken) || ""))); }
` + fs.readFileSync(path.join(EXT, "payments", "payments-bg.js"), "utf8") +
    fs.readFileSync(path.join(EXT, "payments", "ri-bg.js"), "utf8") +
    fs.readFileSync(path.join(EXT, "payments", "reports-bg.js"), "utf8") +
    "\nthis.repPeriods = repPeriods; this.repCheck = repCheck; this.repSummary = repSummary;\nthis.payTable = payTable; this.payCheck = payCheck; this.payRead = payRead; this.riList = riList; this.riDetail = riDetail; this.riCheck = riCheck;", ctx);
  return ctx;
}

const riRow = (ri, date, status) => `<tr class="gradeA even">
  <td><a href="/admin/ro/details/${ri}">${ri}</a></td> <td>${date} 04:00 AM</td> <td>06/09/14</td>
  <td style="white-space: nowrap;"><div class="greyStatus" style="float: left;">
       ${status}
  </div></td> <td><a href="javascript:void(0)" onclick="OpenInvoice('${ri}');">Print</a> | <a href="/admin/RO/InvoiceCSV/${ri}">Packing Slip CSV</a></td></tr>`;
const riPage = (rows, o) => `<form action="/admin/RO" id="roFilterForm" method="get">
  ${["Open", "Shipped", "Received", "Completed"].map((k) => `<input ${o && o.on === k ? 'checked="checked" ' : ""}data-val="true" id="${k}" name="${k}" type="checkbox" value="true"><input name="${k}" type="hidden" value="false"> ${k}`).join("\n")}
  <input id="sDate" name="sDate" type="text" value="1/1/2027"> <input id="eDate" name="eDate" type="text" value="${(o && o.end) || "1/15/2027"}"></form>
  <span class="itemsPerPage">Viewing 1 - ${rows.length} of ${rows.length} items</span>
  <table class="display dTable"><thead><tr><th>RI</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
const riInfo = (ri, trk, status) => `<div class="title"><h6>Reimbursement Invoice Details</h6></div><table class="Display sTable"><tbody>
  <tr><td>Seller</td><td>Test Shop</td></tr><tr><td>Reimbursement Invoice Number</td><td>${ri}</td></tr>
  <tr><td>Total Product Count</td><td>12</td></tr><tr><td>Total Product Value</td><td>$1,234.50</td></tr>
  <tr><td>Tracking Number</td><td>${trk ? `<div><img title="USPS"><a href="https://tools.usps.com/go/TrackConfirmAction.action?tLabels=${trk}">${trk}</a><span>&nbsp;-&nbsp;<a onclick="ShowEditTrackingNumberDialog();">Edit</a></span></div>` : '<a onclick="ShowAddTrackingNumberDialog();">Add Tracking Number</a>'}</td></tr>
  <tr><td>
     Status </td><td><div class="greyStatus"></div><span><b> ${status} </b></span></td></tr></tbody></table>`;

async function riChecks() {
  console.log("3. RIs");
  const A = "R20270104-11111111-PRF-001", B = "R20270111-11111111-PRF-001", C = "R20270104-11111111-STD-002", TRK = "9300100000000000000001";
  const t0 = Date.UTC(2027, 0, 15, 20, 0), H = 3600e3, store = { ghToken: "ghp_test" }, calls = [], info = {};
  let page = riPage([riRow(B, "01/11/27", "SHIPPED"), riRow(A, "01/04/27", "SHIPPED"), riRow(C, "01/04/27", "COMPLETED")]), putStatus = 201;
  info[A] = riInfo(A, TRK, "SHIPPED"); info[B] = riInfo(B, "", "SHIPPED");
  const ctx = load(async (url, opt) => {
    calls.push({ url, opt });
    if (url === "https://store.tcgplayer.com/admin/ro") return { ok: true, status: 200, text: async () => page };
    const d = /admin\/ro\/details\/(.+)$/.exec(url);
    if (d) return info[d[1]] ? { ok: true, status: 200, text: async () => info[d[1]] } : { ok: false, status: 500 };
    if (/api\.github\.com/.test(url)) return opt.method === "PUT" ? { ok: putStatus === 201, status: putStatus } : { ok: true, status: 200, json: async () => ({ sha: "s1" }) };
    throw new Error("unexpected " + url);
  }, store);
  const run = async (t) => { calls.length = 0; const r = await ctx.riCheck(t); const p = calls.find((x) => x.opt && x.opt.method === "PUT");
    return { r, put: p, file: p && JSON.parse(Buffer.from(JSON.parse(p.opt.body).content, "base64").toString()), details: calls.filter((x) => /details/.test(x.url)).length }; };
  let x = await run(t0);
  assert.ok(/cardcomp-data\/contents\/ri\.json$/.test(x.put.url)); assert.strictEqual(x.file.v, 1); assert.strictEqual(x.file.readAt, new Date(t0).toISOString());
  assert.deepStrictEqual(x.file.rows[1], { ri: A, created: "2027-01-04", status: "SHIPPED", trk: TRK, value: 1234.5, cards: 12, url: "https://store.tcgplayer.com/admin/ro/details/" + A });
  assert.deepStrictEqual(x.file.rows[2], { ri: C, created: "2027-01-04", status: "COMPLETED" }); ok("ri.json: 3 RIs, tracking and value on the ones not received");
  assert.strictEqual(x.file.rows[0].trk, ""); ok("no tracking yet = blank, never the button's text");
  x = await run(t0 + H); assert.ok(!x.put); assert.strictEqual(x.details, 1); ok("unchanged: no write, only the one without tracking is opened again");
  info[B] = riInfo(B, "9300100000000000000002", "SHIPPED"); x = await run(t0 + 2 * H);
  assert.strictEqual(x.file.rows[0].trk, "9300100000000000000002"); ok("tracking added later is picked up");
  const kept = JSON.stringify(store.riState.open);
  for (const [name, html, why] of [["signed out", SIGNED_OUT, /signed out/], ["filtered to Completed", riPage([riRow(C, "01/04/27", "COMPLETED")], { on: "Completed" }), /filtered/],
    ["an old end date", riPage([], { end: "1/2/2027" }), /filtered/], ["a row it can't read", page.replace("01/11/27 04:00 AM", ""), /changed/], ["no rows on a full list", riPage([]).replace("of 0 items", "of 5 items"), /changed/]]) {
    const was = page; page = html; x = await run(t0 + 9 * H); page = was;
    assert.ok(!x.r.ok && why.test(x.r.why) && !x.put, name + ": " + JSON.stringify(x.r)); assert.strictEqual(JSON.stringify(store.riState.open), kept); ok(name + ": nothing written, reason kept");
  }
  page = riPage([riRow(B, "01/11/27", "SHIPPED")], { end: "1/19/2027" }); x = await run(t0 + 96 * H);
  assert.ok(x.file.rows.some((r) => r.ri === A && r.status === "SHIPPED" && r.trk === TRK)); ok("an RI that left the 14-day list is still followed");
  delete info[A]; x = await run(t0 + 104 * H); assert.ok(x.file.rows.some((r) => r.ri === A && r.trk === TRK)); ok("its page not loading keeps what was known");
  info[A] = riInfo(A, TRK, "RECEIVED"); putStatus = 500; x = await run(t0 + 105 * H); assert.strictEqual(x.r.ok, false); putStatus = 201;
  x = await run(t0 + 106 * H); assert.strictEqual(x.file.rows.find((r) => r.ri === A).status, "RECEIVED"); ok("received is written, also after a failed write");
  x = await run(t0 + 107 * H); assert.ok(!x.file.rows.some((r) => r.ri === A)); ok("then it is dropped");
  assert.strictEqual(ctx.riDetail(info[A], B), null); ok("another RI's page is never used");
  assert.strictEqual(JSON.parse(JSON.stringify(ctx.riList(riPage([]), t0))).rows.length, 0); ok("an empty list is fine");
  const src = fs.readFileSync(path.join(EXT, "payments", "ri-bg.js"), "utf8").replace(/\/\/.*$/gm, "");
  assert.ok(!/method:|clearfilters|onMessage/i.test(src)); ok("reads only on TCGplayer, no page can start it");
}

/** A small made-up .xlsx: shared strings for text, like TCGplayer's. */
function xlsx(rows) {
  const zlib = require("zlib"), ss = [], col = (i) => String.fromCharCode(65 + i), esc = (x) => String(x).replace(/&/g, "&amp;");
  const sheet = '<?xml version="1.0"?><worksheet><sheetData>' + rows.map((r, y) => `<row r="${y + 1}" >` + r.map((v, x) => typeof v === "number"
    ? `<c r="${col(x)}${y + 1}" s="2" ><v>${v}</v></c>` : v === "" ? `<c r="${col(x)}${y + 1}" s="0" />` : `<c r="${col(x)}${y + 1}" s="0" t="s"><v>${ss.push(v) - 1}</v></c>`).join("") + "</row>").join("") + "</sheetData></worksheet>";
  const files = [["xl/comments1.xml", "<x/>"], ["xl/worksheets/sheet1.xml", sheet], ["xl/sharedStrings.xml", "<sst>" + ss.map((x) => `<si><t>${esc(x)}</t></si>`).join("") + "</sst>"]];
  const parts = [], dir = []; let at = 0;
  files.forEach(([name, text], k) => {
    const raw = Buffer.from(text), z = k ? zlib.deflateRawSync(raw) : raw, h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(k ? 8 : 0, 8); h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(k ? 8 : 0, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, Buffer.from(name), z); dir.push(c, Buffer.from(name)); at += 30 + name.length + z.length;
  });
  const end = Buffer.alloc(22), d = Buffer.concat(dir); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(3, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  const b = Buffer.concat([...parts, d, end]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}

async function repChecks() {
  console.log("4. Reports");
  const HEAD = ["State", "Channel", "Number of Orders", "Gross Sales", "Shipping Amt", "Seller Tax Amt", "TCG Tax Amt", "Number of Refunds", "Refunds", "Refunded Shipping Amt", "Refunded Seller Tax Amt", "Refunded TCG Tax Amt", "Net Sales"];
  const t0 = Date.UTC(2027, 0, 2, 20, 0), H = 3600e3, D = 24 * H, store = { ghToken: "ghp_test" }, calls = [], J = (x) => JSON.parse(JSON.stringify(x));
  let mode = "", taxRows = (o) => [["Test Shop Sales Report " + o.from + " - " + o.to, ""], HEAD, ["CA", "TCGplayer Direct", 2, 10.5, 0, 0, 1, 0, 0, 0, 0, 0, 10.5], ["International", "TCGplayer Direct", 1, 4.25, 0, 0, 0, 0, 0, 0, 0, 0, 4.25]], asked = null;
  const sum = (from) => { const g = 1000 + Number(from.split("/")[0]); return { GrossSales: g, OrderCount: 9, ProductAmount: g - 10, TotalFees: 100, ShippingAmount: 10, TotalRefundAmount: 22, RefundedOrders: 20, RefundedFees: 2, Adjustments: 5, NetSalesMinusFees: g - 20 - 100 + 2 + 5, NetSales: g - 20 }; };
  const pad = (s) => s.split("/").map((x) => x.padStart(2, "0")).join("/");
  const ctx = load(async (url, opt) => {
    calls.push({ url, opt });
    const reply = (x) => ({ ok: true, status: 200, text: async () => (typeof x === "string" ? x : JSON.stringify(x)) });
    if (mode === "out" && /tcgplayer/.test(url)) return reply(SIGNED_OUT);
    if (/getsellersalessummaryreport$/.test(url)) { const o = JSON.parse(opt.body).ReportOptions, s = sum(mode === "same" ? "1/1" : o.DateFrom); if (mode === "bad6" && /^6\//.test(o.DateFrom)) s.NetSales += 1; return reply(s); }
    if (/createSellerSalesTaxReportxlsx$/.test(url)) { const o = JSON.parse(opt.body).reportOptions; asked = { from: pad(o.DateFrom), to: pad(o.DateTo) }; return reply({ fileGuid: mode === "guid" ? "x/../../orders" : "0000-aaaa-1111", fileName: "Report 1.xlsx" }); }
    if (/downloadreportxslx\?fileGuid=0000-aaaa-1111&filename=Report%201\.xlsx$/.test(url)) return { ok: true, status: 200, arrayBuffer: async () => xlsx(taxRows(mode === "dates" ? { from: "01/01/2020", to: asked.to } : asked)) };
    if (/api\.github\.com/.test(url)) return opt.method === "PUT" ? { ok: mode !== "gh", status: mode === "gh" ? 500 : 201 } : { ok: false, status: 404 };
    throw new Error("unexpected " + url);
  }, store);
  const run = async (t, m) => { mode = m || ""; calls.length = 0; const r = await ctx.repCheck(t, 0), p = calls.find((x) => x.opt && x.opt.method === "PUT");
    return { r, put: p, file: p && JSON.parse(Buffer.from(JSON.parse(p.opt.body).content, "base64").toString()), tcg: calls.filter((x) => /tcgplayer/.test(x.url)) }; };
  const fresh = () => { delete store.repState; };

  const per = ctx.repPeriods(t0);
  assert.deepStrictEqual(J(per.months[0]), { key: "2026-12", from: "12/1/2026", to: "12/31/2026" }); assert.deepStrictEqual(J(per.months[11]), { key: "2026-01", from: "1/1/2026", to: "1/31/2026" });
  assert.deepStrictEqual(J(per.quarters.map((q) => q.key + " " + q.from + " " + q.to)), ["2026-Q4 10/1/2026 12/31/2026", "2026-Q3 7/1/2026 9/30/2026", "2026-Q2 4/1/2026 6/30/2026", "2026-Q1 1/1/2026 3/31/2026"]); ok("the 12 months and 4 quarters before today");
  assert.strictEqual(ctx.repPeriods(Date.UTC(2027, 0, 1, 20)).months[0].key, "2026-11"); assert.strictEqual(ctx.repPeriods(Date.UTC(2028, 2, 5)).months[0].to, "2/29/2028"); ok("a month is read from the 2nd, leap years too");

  let x = await run(t0);
  assert.deepStrictEqual(J(x.r), { ok: true, wrote: true }); assert.ok(/cardcomp-data\/contents\/tcg-reports\.json$/.test(x.put.url));
  assert.strictEqual(Object.keys(x.file.months).length, 12); assert.strictEqual(Object.keys(x.file.quarters).length, 4);
  assert.deepStrictEqual(x.file.months["2026-12"].v, [1012, 9, 1002, 100, 10, 22, 20, 2, 5, 899, 992]); ok("the 11 totals, in Books' column order");
  assert.deepStrictEqual(x.file.quarters["2026-Q4"].rows, [["CA", "TCGplayer Direct", 2, 10.5, 0, 0, 1, 0, 0, 0, 0, 0], ["International", "TCGplayer Direct", 1, 4.25, 0, 0, 0, 0, 0, 0, 0, 0]]); ok("the Excel file's rows, International kept");
  assert.ok(!/Test Shop/.test(JSON.stringify(x.file))); ok("the shop's name is not stored");
  x = await run(t0 + H); assert.strictEqual(calls.length, 0); ok("nothing due: nothing is asked");
  x = await run(t0 + 7 * D); assert.strictEqual(x.tcg.length, 4); ok("a week later only the newest two months and quarter are read again");
  x = await run(t0 + 31 * D); assert.ok(x.file.months["2027-01"] && !x.file.months["2026-01"]); ok("the next month arrives, the oldest leaves");

  fresh(); x = await run(t0, "bad6"); assert.ok(!x.r.ok && /2026-06.*add up/.test(x.r.why)); assert.ok(!x.file.months["2026-06"] && x.file.months["2026-05"] && x.file.quarters["2026-Q4"] && /2026-06/.test(x.file.why)); ok("totals that don't add up: that month is left out and named, the rest is kept");
  x = await run(t0 + H); assert.strictEqual(calls.length, 0); x = await run(t0 + 7 * H); assert.ok(x.r.ok && x.file.months["2026-06"] && x.tcg.length === 1 && x.file.why === ""); ok("tried again after 6 hours, only what is missing");
  fresh(); x = await run(t0, "same"); assert.ok(/same totals/.test(x.r.why)); assert.deepStrictEqual(x.file.months, {}); assert.strictEqual(x.tcg.length, 2); ok("the same totals for two months: neither is kept, and the run stops");
  fresh(); const kept = [], put = ctx.chrome.storage.local.set; ctx.chrome.storage.local.set = (o, cb) => { kept.push(JSON.stringify(o.repState)); put(o, cb); };
  await run(t0); ctx.chrome.storage.local.set = put; store.repState = JSON.parse(kept[4]);   // as if Chrome had stopped it after the fifth report
  assert.strictEqual(Object.keys(store.repState.months).length, 5); x = await run(t0 + H); assert.strictEqual(x.tcg.length, 7 + 8); assert.strictEqual(Object.keys(x.file.months).length, 12); ok("stopped halfway: the next hour asks only for the rest");
  fresh(); x = await run(t0, "dates"); assert.ok(/other dates/.test(x.r.why)); assert.deepStrictEqual(x.file.quarters, {}); ok("an Excel file for other dates is not kept");
  fresh(); x = await run(t0, "guid"); assert.ok(/no file/.test(x.r.why) && !calls.some((c) => /download/.test(c.url))); ok("a strange file id is never put in an address");
  fresh(); x = await run(t0, "out"); assert.ok(/signed out/.test(x.r.why)); assert.strictEqual(x.tcg.length, 1); assert.deepStrictEqual(x.file.months, {}); ok("signed out: one try, the reason is filed");
  x = await run(t0 + 7 * H, "out"); assert.ok(!x.put); ok("the same reason is not filed twice");
  fresh(); x = await run(t0, "gh"); assert.ok(!x.r.ok); x = await run(t0 + 7 * H); assert.strictEqual(x.tcg.length, 0); assert.strictEqual(Object.keys(x.file.months).length, 12); ok("GitHub down: kept, and sent next time without asking TCGplayer again");
  assert.throws(() => ctx.repSummary({ Title: "Error", Description: "<b>no</b>" }), /TCGplayer says/); assert.throws(() => ctx.repSummary({ GrossSales: "1" }), /changed/); ok("an error or a changed answer is refused");
  const src = fs.readFileSync(path.join(EXT, "payments", "reports-bg.js"), "utf8").replace(/\/\/ .*$/gm, "");
  assert.deepStrictEqual([...src.matchAll(/https?:[^"]*/g)].map((m) => m[0]), ["https://store.tcgplayer.com/admin/report/"]); assert.ok(!/onMessage|tabs\.|documents\/export|packing/i.test(src)); ok("one fixed address, no page can start it");
}

async function main() {
  console.log("1. payTable");
  const ctx = load(async () => ({}), {});
  const fut = ctx.payTable(PENDING, "");
  assert.strictEqual(fut.length, 3); ok("3 rows, totals row skipped");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(fut[0])), { scheduled: false, arrival: null, initiated: null, orders: 12, sales: 1200, fees: 200,
    refunded: 0, refundedFees: 0, adjustments: 0, payment: 1000 }); ok("Not Scheduled row");
  assert.strictEqual(fut[1].arrival, "2027-01-09"); assert.strictEqual(fut[1].initiated, "2027-01-05");
  assert.strictEqual(fut[1].adjustments, 2.5); assert.strictEqual(fut[1].payment, 88.5); ok("dates and money");
  assert.strictEqual(fut[2].orders, 1204); assert.strictEqual(fut[2].payment, 10000); ok("thousands separators");
  const past = ctx.payTable(PAGE, "Past Payment History");
  assert.strictEqual(past.length, 2); assert.strictEqual(past[0].arrival, "2027-01-04"); assert.strictEqual(past[0].initiated, "2026-12-31");
  assert.strictEqual(past[1].adjustments, -1); ok("past history: span-wrapped date, negative adjustment");
  assert.strictEqual(ctx.payTable(SIGNED_OUT, ""), null); assert.strictEqual(ctx.payTable(PAGE, "Estimated Future Payments"), null);
  ok("no table = null");

  console.log("2. payCheck");
  const store = { ghToken: "ghp_test" }, calls = [];
  let pendingHtml = PENDING, pageHtml = PAGE, getStatus = 404, sha = null;
  const f = async (url, opt) => {
    calls.push({ url, opt });
    if (url.indexOf("loadpendingpayments") >= 0) return { ok: true, status: 200, text: async () => pendingHtml };
    if (url.indexOf("sellerpayment") >= 0) return { ok: true, status: 200, text: async () => pageHtml };
    if (url.indexOf("api.github.com") >= 0 && (!opt || !opt.method)) return { ok: getStatus === 200, status: getStatus, json: async () => ({ sha }) };
    if (opt && opt.method === "PUT") { sha = "s" + calls.length; getStatus = 200; return { ok: true, status: 201, json: async () => ({}) }; }
    throw new Error("unexpected " + url);
  };
  const c2 = load(f, store);
  const t0 = Date.UTC(2027, 0, 2, 18, 0);
  let r = await c2.payCheck(t0);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r)), { ok: true, wrote: true });
  const put = calls.find((x) => x.opt && x.opt.method === "PUT");
  assert.ok(/repos\/pm-derek\/cardcomp-data\/contents\/payments\.json$/.test(put.url)); ok("PUT to cardcomp-data/payments.json");
  const body = JSON.parse(put.opt.body), file = JSON.parse(Buffer.from(body.content, "base64").toString());
  assert.strictEqual(body.branch, "main"); assert.ok(!("sha" in body)); ok("new file: branch main, no sha");
  assert.strictEqual(file.future.length, 3); assert.strictEqual(file.past.length, 2); assert.strictEqual(file.fetchedAt, new Date(t0).toISOString());
  ok("content: future, past, fetchedAt");
  const pend = calls.find((x) => /loadpendingpayments/.test(x.url));
  assert.strictEqual(pend.opt.credentials, "include"); ok("reads with the Seller Portal login");
  calls.length = 0; r = await c2.payCheck(t0 + 3600e3);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r)), { ok: true, wrote: false }); assert.ok(!calls.some((x) => /api\.github/.test(x.url))); ok("unchanged: no write");
  calls.length = 0; r = await c2.payCheck(t0 + 7 * 3600e3);
  assert.strictEqual(r.wrote, true); const put2 = JSON.parse(calls.find((x) => x.opt && x.opt.method === "PUT").opt.body);
  assert.ok(put2.sha, "sha sent on update"); ok("6 h later: rewritten with the file's sha");
  pendingHtml = PENDING.replace("$1,000.00", "$1,111.11"); calls.length = 0; r = await c2.payCheck(t0 + 7.5 * 3600e3);
  assert.strictEqual(r.wrote, true); ok("changed numbers: written at once");
  pendingHtml = SIGNED_OUT; pageHtml = SIGNED_OUT; calls.length = 0; r = await c2.payCheck(t0 + 8 * 3600e3);
  assert.strictEqual(r.ok, false); assert.ok(/signed out/.test(r.why)); assert.ok(!calls.some((x) => /api\.github/.test(x.url)));
  assert.ok(/signed out/.test(store.payState.lastError)); ok("signed out: nothing written, reason kept");
  pendingHtml = PENDING; pageHtml = PAGE; store.ghToken = ""; r = await c2.payCheck(t0 + 9 * 3600e3);
  assert.strictEqual(r.ok, false); assert.ok(/token/.test(r.why)); ok("no token: reported");
  await riChecks();
  await repChecks();
  console.log(n + " checks passed");
}
main().catch((e) => { console.error(e); process.exit(1); });

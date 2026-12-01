// Checks for the TCGplayer payments reader (extension/payments/payments-bg.js). No network, made-up numbers.
// Run: node scripts/payments-check.js
//  1. payTable on a mock of the Payments page markup (the pending fragment + Past Payment History): rows, Not Scheduled,
//     totals row skipped, money and dates, a page without the table (signed out) = null.
//  2. payCheck against mocked fetches: writes payments.json to cardcomp-data (sha, branch, content), skips an unchanged
//     read, rewrites after 6 h, keeps quiet when signed out, reports a missing token.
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
  const ctx = { console, JSON, Object, Promise, String, Array, Error, Date, Math, parseInt, parseFloat, isFinite,
    btoa: (s) => Buffer.from(s, "binary").toString("base64"), unescape, encodeURIComponent,
    fetch: fetchImpl,
    chrome: { storage: { local: { get: (k, cb) => cb(store), set: (o, cb) => { Object.assign(store, o); cb && cb(); } } },
      alarms: { get: (nm, cb) => cb(null), create: () => {}, onAlarm: { addListener: () => {} } } } };
  vm.createContext(ctx);
  vm.runInContext(`const b64enc = (s) => btoa(unescape(encodeURIComponent(s)));
function token() { return new Promise((res) => chrome.storage.local.get("ghToken", (r) => res((r && r.ghToken) || ""))); }
` + fs.readFileSync(path.join(EXT, "payments", "payments-bg.js"), "utf8") +
    "\nthis.payTable = payTable; this.payCheck = payCheck; this.payRead = payRead;", ctx);
  return ctx;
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
  console.log(n + " checks passed");
}
main().catch((e) => { console.error(e); process.exit(1); });

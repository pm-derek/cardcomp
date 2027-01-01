// TCGREPORTS: TCGplayer's Sales Summary (by month) and Sales Tax (by quarter) reports -> tcg-reports.json in the private
// cardcomp-data repo, for Books by way of the Sales Tracker (Derek, 2027-01-01: "getting tcgplayer seller reports page should be
// automated"). In the background with Derek's Seller Portal login, the same requests the two report pages send:
//   POST /admin/report/getsellersalessummaryreport       totals for a date range, JSON
//   POST /admin/report/createSellerSalesTaxReportxlsx    makes the Excel file, then GET /admin/report/downloadreportxslx
// Both only make a report: nothing on TCGplayer changes. The addresses are fixed here; the file id from TCGplayer must be a plain id.
// Reads the last 12 full months and 4 full quarters once, then only the newest two months and the newest quarter, weekly. A report is
// kept only when its own numbers add up (and the Excel file says the dates asked for). Totals only, no orders and no buyers.
// Uses payPut from payments-bg.js.
const REP_BASE = "https://store.tcgplayer.com/admin/report/";
const REP_FILE = { owner: "pm-derek", repo: "cardcomp-data", branch: "main", path: "tcg-reports.json" };
const REP_MONTHS = 12, REP_QUARTERS = 4, REP_AGAIN_MS = 7 * 864e5, REP_RETRY_MS = 6 * 3600e3, REP_GAP_MS = 1500, REP_MAXFILE = 5e6;
const REP_FIELDS = ["GrossSales", "OrderCount", "ProductAmount", "TotalFees", "ShippingAmount", "TotalRefundAmount", "RefundedOrders",
  "RefundedFees", "Adjustments", "NetSalesMinusFees", "NetSales"];   // the order of TCGplayer's own download = Books' TCG Monthly B:L
const REP_TAXHEAD = ["State", "Channel", "Number of Orders", "Gross Sales", "Shipping Amt", "Seller Tax Amt", "TCG Tax Amt", "Number of Refunds",
  "Refunds", "Refunded Shipping Amt", "Refunded Seller Tax Amt", "Refunded TCG Tax Amt"];
const repR2 = (x) => Math.round(x * 100) / 100;
const repNear = (a, b) => Math.abs(a - b) < 0.015;

/** The full months and quarters that had ended by yesterday, Pacific time (a day's grace for the last evening's orders), newest first. */
function repPeriods(now) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now - 864e5)).split("-").map(Number);
  const span = (y, m, n) => { const e = new Date(Date.UTC(y, m - 1 + n, 0)); return { from: m + "/1/" + y, to: (e.getUTCMonth() + 1) + "/" + e.getUTCDate() + "/" + e.getUTCFullYear() }; };
  const months = [], quarters = [];
  let y = p[0], m = p[1];
  for (let i = 0; i < REP_MONTHS; i++) { if (--m < 1) { m = 12; y--; } months.push(Object.assign({ key: y + "-" + ("0" + m).slice(-2) }, span(y, m, 1))); }
  y = p[0]; let q = Math.ceil(p[1] / 3);
  for (let i = 0; i < REP_QUARTERS; i++) { if (--q < 1) { q = 4; y--; } quarters.push(Object.assign({ key: y + "-Q" + q }, span(y, q * 3 - 2, 3))); }
  return { months: months, quarters: quarters };
}

/** TCGplayer's answer for a month -> the 11 totals, or a thrown reason. They must add up the way TCGplayer's own report does. */
function repSummary(j) {
  if (!j || typeof j !== "object") throw new Error("no answer");
  if (j.Title != null) throw new Error("TCGplayer says: " + String(j.Description || j.Title).replace(/<[^>]*>/g, " ").slice(0, 120));
  const v = REP_FIELDS.map((k) => (j[k] === null ? 0 : typeof j[k] === "number" ? j[k] : NaN));
  if (v.some((x) => !isFinite(x))) throw new Error("the Sales Summary has changed (a total is missing)");
  const [gross, orders, product, fees, ship, refund, refOrders, refFees, adj, netFees, net] = v;
  if (gross < 0 || orders < 0 || orders % 1 || !repNear(product + ship, gross) || !repNear(refOrders + refFees, refund) || !repNear(gross - refOrders, net) || !repNear(net - fees + refFees + adj, netFees))
    throw new Error("the Sales Summary totals do not add up");
  return v.map(repR2);
}

/** The named files of a small .xlsx (a zip), as text. */
async function repUnzip(buf, want) {
  const b = new Uint8Array(buf), d = new DataView(buf), out = {};
  if (b.length < 22 || b.length > 3e6 || d.getUint32(0, true) !== 0x04034b50) throw new Error("not an Excel file (signed out?)");
  let e = b.length - 22;
  while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("the Excel file is cut off");
  let at = d.getUint32(e + 16, true);
  for (let i = 0, n = d.getUint16(e + 10, true); i < n; i++) {
    if (d.getUint32(at, true) !== 0x02014b50) throw new Error("the Excel file is damaged");
    const how = d.getUint16(at + 10, true), size = d.getUint32(at + 20, true), full = d.getUint32(at + 24, true), nl = d.getUint16(at + 28, true);
    const name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nl)), off = d.getUint32(at + 42, true);
    at += 46 + nl + d.getUint16(at + 30, true) + d.getUint16(at + 32, true);
    if (want.indexOf(name) < 0) continue;
    if (full > REP_MAXFILE || (how !== 0 && how !== 8)) throw new Error("the Excel file is not readable");
    const s = off + 30 + d.getUint16(off + 26, true) + d.getUint16(off + 28, true), part = new Blob([b.subarray(s, s + size)]);
    const rd = (how ? part.stream().pipeThrough(new DecompressionStream("deflate-raw")) : part.stream()).getReader(), dec = new TextDecoder();
    let text = "", got = 0;
    for (let c; !(c = await rd.read()).done;) {
      got += c.value.length;
      if (got > REP_MAXFILE) { rd.cancel().catch(() => {}); throw new Error("the Excel file is too big"); }   // the size it claims is not trusted
      text += dec.decode(c.value, { stream: true });
    }
    out[name] = text + dec.decode();
  }
  return out;
}

/** The first sheet's rows, by column letter. Text comes back as text, numbers as numbers. */
function repSheet(files) {
  const plain = (x) => x.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const texts = (x) => [...x.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => plain(m[1])).join("");
  const shared = [...(files["xl/sharedStrings.xml"] || "").split(/<si[\s>]/)].slice(1).map((x) => texts(x.split("</si>")[0]));
  return (files["xl/worksheets/sheet1.xml"] || "").split(/<row[\s>]/).slice(1).map((r) => {
    const row = [];
    for (const m of r.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]{1,2})\d+"/.exec(m[1]), t = (/\bt="(\w+)"/.exec(m[1]) || ["", "n"])[1], body = m[2] || "";
      if (!ref) continue;
      const col = [...ref[1]].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1, v = /<v>([^<]*)<\/v>/.exec(body);
      row[col] = t === "inlineStr" ? texts(body) : !v ? "" : t === "s" ? shared[+v[1]] : t === "str" ? plain(v[1]) : Number(v[1]);
    }
    return row;
  });
}

/** The Sales Tax sheet -> [[state, channel, 10 numbers]], or a thrown reason. Its title must carry exactly the dates asked for. */
function repTax(rows, per) {
  const day = (s) => s.split("/").map(Number).join("/"), t = /Report\s+(\d{1,2}\/\d{1,2}\/\d{4})\s*-\s*(\d{1,2}\/\d{1,2}\/\d{4})/i.exec(String((rows[0] || [])[0] || ""));
  if (!t || day(t[1]) !== per.from || day(t[2]) !== per.to) throw new Error("the Sales Tax report is for other dates than asked");
  if (REP_TAXHEAD.some((h, i) => String((rows[1] || [])[i] || "").trim() !== h)) throw new Error("the Sales Tax report's columns have changed");
  const seen = new Set();
  return rows.slice(2).filter((r) => r.some((x) => x !== "" && x != null)).map((r) => {
    const st = String(r[0] == null ? "" : r[0]).trim(), ch = String(r[1] == null ? "" : r[1]).trim(), n = REP_TAXHEAD.slice(2).map((_, i) => r[i + 2]);
    if (!/^[A-Z]{2}$|^International$/.test(st) || !/^[\w .\-]{1,40}$/.test(ch) || seen.has(st + "|" + ch) || n.some((x) => typeof x !== "number" || !isFinite(x)))
      throw new Error("a Sales Tax row is not readable");
    seen.add(st + "|" + ch);
    return [st, ch].concat(n.map(repR2));
  });
}

async function repPost(path, body) {
  const r = await fetch(REP_BASE + path, { method: "POST", credentials: "include", cache: "no-store",
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-Requested-With": "XMLHttpRequest" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  let j; try { j = JSON.parse(await r.text()); } catch (_) { throw new Error("signed out of the Seller Portal (no report)"); }
  return j;
}
const repMonth = async (per) => repSummary(await repPost("getsellersalessummaryreport", { ReportOptions: { DateTo: per.to, DateFrom: per.from, SalesType: "0",
  IncludeISPUPLOrders: true, IncludeISPUPNOrders: true, IncludeProWebsiteOrders: true, IncludeMarketplaceOrders: true } }));
async function repQuarter(per) {
  const j = await repPost("createSellerSalesTaxReportxlsx", { reportOptions: { DateTo: per.to, DateFrom: per.from } });
  if (j && j.Title != null) throw new Error("TCGplayer says: " + String(j.Description || j.Title).replace(/<[^>]*>/g, " ").slice(0, 120));
  if (!j || !/^[\w-]{8,64}$/.test(j.fileGuid || "") || !/^[\w .\-]{1,120}$/.test(j.fileName || "")) throw new Error("the Sales Tax report has changed (no file)");
  const r = await fetch(REP_BASE + "downloadreportxslx?fileGuid=" + encodeURIComponent(j.fileGuid) + "&filename=" + encodeURIComponent(j.fileName), { credentials: "include", cache: "no-store" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return repTax(repSheet(await repUnzip(await r.arrayBuffer(), ["xl/worksheets/sheet1.xml", "xl/sharedStrings.xml"])), per);
}

const repGetState = () => new Promise((res) => { try { chrome.storage.local.get("repState", (x) => res((x && x.repState) || {})); } catch (_) { res({}); } });
const repSetState = (s) => new Promise((res) => { try { chrome.storage.local.set({ repState: s }, res); } catch (_) { res(); } });
let repBusy = false;

/** One check. Reads what is due, writes the file when something was read or the reason for a failure is new. */
async function repCheck(now, gap) {
  now = now || Date.now(); gap = gap == null ? REP_GAP_MS : gap;
  if (repBusy) return { ok: true, wrote: false };
  repBusy = true;
  try {
    const st = await repGetState(), per = repPeriods(now), have = { months: {}, quarters: {} }, due = [];
    for (const kind of ["months", "quarters"]) per[kind].forEach((p, i) => {
      const old = (st[kind] || {})[p.key];
      if (old) have[kind][p.key] = old;
      if (!old || (i < (kind === "months" ? 2 : 1) && now - Date.parse(old.readAt) >= REP_AGAIN_MS)) due.push([kind, p]);
    });
    if (!due.length && !st.unsent) return { ok: true, wrote: false };
    if (st.why && now - (st.lastTry || 0) < REP_RETRY_MS) return { ok: false, why: st.why };
    let why = "", read = 0;
    for (const [kind, p] of due) {
      try {
        if (read && gap) await new Promise((r) => setTimeout(r, gap));
        const e = { from: p.from, to: p.to, readAt: new Date(now).toISOString() };
        if (kind === "months") {
          e.v = await repMonth(p);
          // The answer names no dates. Two months with the very same sales would mean TCGplayer ignored the ones asked for.
          // Neither is believed then, and nothing more is asked this time.
          const twin = e.v[0] > 0 && Object.keys(have.months).find((k) => k !== p.key && have.months[k].v[0] === e.v[0] && have.months[k].v[1] === e.v[1]);
          if (twin) { delete have.months[twin]; read++; throw new Error("two months came back with the same totals (" + twin + ")"); }
        } else e.rows = await repQuarter(p);
        have[kind][p.key] = e; read++;
        // Saved after every report: Chrome may stop the background page mid-run, and the next hour then goes on from here.
        await repSetState({ months: have.months, quarters: have.quarters, lastTry: 0, why: "", sentWhy: st.sentWhy || "", unsent: true });
      } catch (x) {
        const m = String((x && x.message) || x).slice(0, 160);
        why = why || p.key + ": " + m;
        if (/^HTTP|signed out|fetch|same totals/i.test(m)) break;   // not reachable: the rest would fail too. One report it can't read doesn't stop the others.
      }
    }
    const next = { months: have.months, quarters: have.quarters, lastTry: now, why: why, sentWhy: st.sentWhy || "", unsent: !!(read || st.unsent) };
    if (next.unsent || why !== next.sentWhy) {
      const err = await payPut({ v: 1, readAt: new Date(now).toISOString(), why: why, months: have.months, quarters: have.quarters }, REP_FILE, "TCGplayer reports");
      if (err) next.why = why || err; else { next.unsent = false; next.sentWhy = why; }
      await repSetState(next);
      return next.why ? { ok: false, why: next.why, wrote: !err } : { ok: true, wrote: true };
    }
    await repSetState(next);
    return { ok: !why, why: why, wrote: false };
  } finally { repBusy = false; }
}

if (chrome.alarms) {
  chrome.alarms.get("rep-check", (a) => { if (!a) chrome.alarms.create("rep-check", { delayInMinutes: 4, periodInMinutes: 60 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === "rep-check") repCheck().catch(() => {}); });
}

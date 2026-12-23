// PAYMENTS: TCGplayer's payout schedule -> payments.json in the private cardcomp-data repo, read by the Sales
// Tracker's Cash tab (Derek, 2026-12-01: "I'd rather not copy and paste it manually").
// Hourly, in the background with Derek's Seller Portal login (no tab opens):
//   /admin/payment/loadpendingpayments  Estimated Future Payments (the fragment the Payments page loads with $.get):
//                                       each scheduled payment (initiated, arrival) + the "Not Scheduled" pool
//   /admin/payment/sellerpayment        Past Payment History, first page (25 rows, server-rendered)
// Written only when the numbers change, or every 6 h so the tracker can see the read is fresh. A page without the
// payments table (signed out) is skipped. Parsed with regexes: a service worker has no DOMParser.
const PAY_PAGE = "https://store.tcgplayer.com/admin/payment/sellerpayment";
const PAY_PENDING = "https://store.tcgplayer.com/admin/payment/loadpendingpayments";
const PAY_FILE = { owner: "pm-derek", repo: "cardcomp-data", branch: "main", path: "payments.json" };
const PAY_REWRITE_MS = 6 * 3600e3;

const payStrip = (s) => String(s).replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const payMoney = (s) => {
  const t = payStrip(s);
  if (!t || t === "-") return 0;
  const v = parseFloat(t.replace(/[^0-9.]/g, ""));
  return isFinite(v) ? (/^\(|^-/.test(t) ? -v : v) : 0;
};
const payDate = (s) => {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(payStrip(s));
  return m ? m[3] + "-" + ("0" + m[1]).slice(-2) + "-" + ("0" + m[2]).slice(-2) : null;
};

/** Rows of the payments table that follows `title` (or the first one when no title), null when there is none. */
function payTable(html, title) {
  const at = title ? html.indexOf(title) : 0;
  if (at < 0) return null;
  const head = html.indexOf("Estimated Transfer Arrival", at);
  const b0 = html.indexOf("<tbody", at), b1 = html.indexOf("</tbody>", b0);
  if (head < 0 || b0 < 0 || b1 < 0) return null;
  const rows = [];
  html.slice(b0, b1).split(/<tr[\s>]/i).slice(1).forEach((tr) => {
    const td = [];
    tr.replace(/<td[^>]*>([\s\S]*?)<\/td>/gi, (_, x) => { td.push(x); return ""; });
    if (td.length < 9) return;
    const first = payStrip(td[0]);
    if (/^totals?$/i.test(first)) return;
    const notSched = /not scheduled/i.test(first);
    if (!notSched && !payDate(td[0])) return;
    rows.push({
      scheduled: !notSched, arrival: payDate(td[0]), initiated: payDate(td[1]),
      orders: parseInt(payStrip(td[2]).replace(/,/g, ""), 10) || 0,
      sales: payMoney(td[3]), fees: payMoney(td[4]), refunded: payMoney(td[5]), refundedFees: payMoney(td[6]),
      adjustments: payMoney(td[7]), payment: payMoney(td[8]),
    });
  });
  return rows;
}

/** Both reads -> the file's content, or {error} (signed out, network). */
async function payRead() {
  const get = async (url) => {
    const r = await fetch(url, { credentials: "include", cache: "no-store", headers: { "X-Requested-With": "XMLHttpRequest" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.text();
  };
  let pendingHtml, pageHtml;
  try { pendingHtml = await get(PAY_PENDING + "?r=" + Math.random()); pageHtml = await get(PAY_PAGE); }
  catch (e) { return { error: "read: " + e.message }; }
  const future = payTable(pendingHtml, "") || payTable(pageHtml, "Estimated Future Payments");
  const past = payTable(pageHtml, "Past Payment History");
  if (!future && !past) return { error: "signed out of the Seller Portal (no payments table)" };
  return { future: future || [], past: past || [] };
}

/** One JSON file to the private repo. Also used by ri-bg.js. */
async function payPut(content, file, what) {
  const tok = await token();
  if (!tok) return "no GitHub token (options page)";
  const api = `https://api.github.com/repos/${file.owner}/${file.repo}/contents/${file.path}`;
  const hdr = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
  for (let attempt = 0; attempt < 2; attempt++) {
    let sha;
    const g = await fetch(`${api}?ref=${file.branch}&t=${Date.now()}`, { headers: hdr, cache: "no-store" });
    if (g.ok) sha = (await g.json()).sha; else if (g.status !== 404) return "GitHub GET " + g.status;
    const body = { message: what + " " + new Date().toISOString().slice(0, 16), branch: file.branch,
      content: b64enc(JSON.stringify(content, null, 1)) };
    if (sha) body.sha = sha;
    const p = await fetch(api, { method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, hdr), body: JSON.stringify(body) });
    if (p.ok) return "";
    if (p.status !== 409 && p.status !== 422) return "GitHub PUT " + p.status;
  }
  return "GitHub PUT conflict";
}

const payGetState = () => new Promise((res) => { try { chrome.storage.local.get("payState", (x) => res((x && x.payState) || {})); } catch (_) { res({}); } });
const paySetState = (s) => new Promise((res) => { try { chrome.storage.local.set({ payState: s }, res); } catch (_) { res(); } });

/** One check: read, and write the file when the numbers changed or the last write is 6 h old. */
async function payCheck(now) {
  now = now || Date.now();
  const st = await payGetState();
  const r = await payRead();
  if (r.error) { await paySetState(Object.assign({}, st, { lastError: r.error, lastTry: now })); return { ok: false, why: r.error }; }
  const sig = JSON.stringify([r.future, r.past]);
  if (sig === st.sig && now - (st.wroteAt || 0) < PAY_REWRITE_MS) {
    await paySetState(Object.assign({}, st, { lastError: "", lastTry: now }));
    return { ok: true, wrote: false };
  }
  const content = { fetchedAt: new Date(now).toISOString(), source: PAY_PAGE, future: r.future, past: r.past };
  const err = await payPut(content, PAY_FILE, "TCGplayer payments");
  await paySetState(err ? Object.assign({}, st, { lastError: err, lastTry: now }) : { sig: sig, wroteAt: now, lastTry: now, lastError: "" });
  return err ? { ok: false, why: err } : { ok: true, wrote: true };
}

if (chrome.alarms) {
  chrome.alarms.get("pay-check", (a) => { if (!a) chrome.alarms.create("pay-check", { delayInMinutes: 2, periodInMinutes: 60 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === "pay-check") payCheck().catch(() => {}); });
}

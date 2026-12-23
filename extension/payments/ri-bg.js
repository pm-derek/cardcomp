// RI: TCGplayer Direct Reimbursement Invoices -> ri.json in the private cardcomp-data repo, read by the Sales Tracker,
// which emails Derek when one hasn't been received in time (Derek, 2026-12-22: "it's only by luck that I found this").
// Hourly, in the background with Derek's Seller Portal login (no tab opens), only ever reading:
//   /admin/ro               the RI list as he last left it (last 14 days by default): number, created date, status
//   /admin/ro/details/<ri>  tracking, value and card count of an RI not received yet (once, again while it has no
//                           tracking), and its status once the list no longer shows it
// The list is asked for with no filters: TCGplayer remembers those, and this must not change what Derek sees there.
// Left filtered so that RIs on their way could be hidden, or signed out: nothing is written, and the tracker emails after
// 4 days without a read. Uses payStrip / payMoney / payPut from payments-bg.js.
const RI_LIST = "https://store.tcgplayer.com/admin/ro";
const RI_FILE = { owner: "pm-derek", repo: "cardcomp-data", branch: "main", path: "ri.json" };
const RI_REWRITE_MS = 6 * 3600e3, RI_KEEP_DAYS = 45;
const RI_ID = /^R\d{8}-[A-Z0-9-]{3,40}$/;
const riHere = (status) => /receiv|complet|cancel|process|verif|shelv|review/i.test(status);   // same words as v_ri.gs
const riUrl = (ri) => RI_LIST + "/details/" + ri;

/** The list page -> {rows: [{ri, created, status}]} or {error}. */
function riList(html, now) {
  const form = /<form[^>]*id="roFilterForm"[\s\S]*?<\/form>/i.exec(html);
  if (!form) return { error: "signed out of the Seller Portal (no RI list)" };
  const input = (id) => (new RegExp('<input[^>]*\\bid="' + id + '"[^>]*>', "i").exec(form[0]) || [""])[0];
  const on = ["Open", "Shipped", "Received", "Completed"].filter((id) => /\schecked\b/i.test(input(id)));
  const end = /value="(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(input("eDate"));
  if ((on.length && on.indexOf("Shipped") < 0) || (end && now - new Date(+end[3], end[1] - 1, +end[2]) > 3 * 864e5))
    return { error: "the RI list is filtered: press Reset Filters on it" };
  const rows = [];
  let bad = 0;
  html.split(/<tr[\s>]/i).slice(1).forEach((tr) => {
    const td = [];
    tr.replace(/<td[^>]*>([\s\S]*?)<\/td>/gi, (_, x) => { td.push(x); return ""; });
    if (!td.length || !/\/ro\/details\//i.test(td[0])) return;
    const ri = payStrip(td[0]), d = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(payStrip(td[1] || ""));
    const st = /class="\w*Status"[^>]*>([\s\S]*?)<\/div>/i.exec(tr), status = st ? payStrip(st[1]).slice(0, 40) : "";
    if (!RI_ID.test(ri) || !d || !status) { bad++; return; }
    rows.push({ ri: ri, created: d[3].slice(-2).padStart(4, "20") + "-" + d[1].padStart(2, "0") + "-" + d[2].padStart(2, "0"), status: status });
  });
  if (bad) return { error: "the RI list has changed (" + bad + " rows not readable)" };
  if (!rows.length && !/no (items|records|results)|of 0 items/i.test(html)) return { error: "the RI list has changed (no rows found)" };
  return { rows: rows };
}

/** An RI's own page -> {status, trk, value, cards}, null when it is not that RI's page. */
function riDetail(html, ri) {
  const at = html.indexOf("Reimbursement Invoice Details</h6>"), end = html.indexOf("</table>", at);
  if (at < 0 || end < 0) return null;
  const f = {};
  html.slice(at, end).split(/<tr[\s>]/i).slice(1).forEach((tr) => {
    const td = [];
    tr.replace(/<td[^>]*>([\s\S]*?)<\/td>/gi, (_, x) => { td.push(x); return ""; });
    if (td.length === 2) f[payStrip(td[0])] = payStrip(td[1]);
  });
  if (f["Reimbursement Invoice Number"] !== ri) return null;
  return { status: (f.Status || "").slice(0, 40), trk: (/\b(?=[A-Z]*\d)[A-Z0-9]{10,34}\b/.exec(f["Tracking Number"] || "") || [""])[0],
    value: payMoney(f["Total Product Value"] || ""), cards: parseInt((f["Total Product Count"] || "").replace(/,/g, ""), 10) || 0 };
}

async function riGet(url) {
  const r = await fetch(url, { credentials: "include", cache: "no-store" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.text();
}

const riGetState = () => new Promise((res) => { try { chrome.storage.local.get("riState", (x) => res((x && x.riState) || {})); } catch (_) { res({}); } });
const riSetState = (s) => new Promise((res) => { try { chrome.storage.local.set({ riState: s }, res); } catch (_) { res(); } });

/** One check. State: open = the RIs not received at the last read, so one that drops off the list is still followed. */
async function riCheck(now) {
  now = now || Date.now();
  const st = await riGetState(), was = st.open || {};
  const fail = async (why) => { await riSetState(Object.assign({}, st, { lastError: why, lastTry: now })); return { ok: false, why: why }; };
  let list;
  try { list = riList(await riGet(RI_LIST), now); } catch (e) { return fail("read: " + e.message); }
  if (list.error) return fail(list.error);
  const rows = list.rows.slice(), oldest = new Date(now - RI_KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  const listed = new Set(rows.map((x) => x.ri));
  Object.keys(was).forEach((ri) => { if (!listed.has(ri) && was[ri].created >= oldest) rows.push({ ri: ri, created: was[ri].created, status: was[ri].status }); });
  const open = {};
  for (const x of rows) {
    const old = was[x.ri] || {};
    if (riHere(x.status)) continue;
    let d = null;
    if (!old.trk || !listed.has(x.ri)) { try { d = riDetail(await riGet(riUrl(x.ri)), x.ri); } catch (_) {} }
    if (d && !listed.has(x.ri) && d.status) x.status = d.status;
    d = d || old;
    x.trk = d.trk || ""; x.value = d.value || 0; x.cards = d.cards || 0; x.url = riUrl(x.ri);
    if (!riHere(x.status)) open[x.ri] = { created: x.created, status: x.status, trk: x.trk, value: x.value, cards: x.cards };
  }
  const sig = JSON.stringify(rows);
  if (sig === st.sig && now - (st.wroteAt || 0) < RI_REWRITE_MS) {
    await riSetState(Object.assign({}, st, { lastError: "", lastTry: now }));
    return { ok: true, wrote: false };
  }
  const err = await payPut({ v: 1, readAt: new Date(now).toISOString(), rows: rows }, RI_FILE, "TCGplayer RIs");
  if (err) return fail(err);
  await riSetState({ open: open, sig: sig, wroteAt: now, lastTry: now, lastError: "" });
  return { ok: true, wrote: true };
}

if (chrome.alarms) {
  chrome.alarms.get("ri-check", (a) => { if (!a) chrome.alarms.create("ri-check", { delayInMinutes: 7, periodInMinutes: 60 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === "ri-check") riCheck().catch(() => {}); });
}

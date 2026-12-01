// PRICECHECK: daily read of the TCGplayer Live pricing export, to flag cards whose market moved since they were priced
// (Derek, 2026-12-01: "automate pulling the live export, just so I can be alerted to big % differences").
// The Pricing page's "Export From Live" button is a plain download: window.location to
// /Admin/Pricing/DownloadMyExportCSV?type=Pricing (main-built.31401.js, exportFromLive). Same columns as the Pull Sheet's
// EXPORT_HEADERS. Read in the background with Derek's Seller Portal login, at most once every 20 h (alarm every 6 h).
// No prices are worked out here: the Pull Sheet stays the only thing that sets prices. Per listed SKU the extension
// remembers the price and the market when that price was first seen (pcBase), so a later read can say "market up 22%
// since you priced this" or "now listed under market". Flags open a page (pricing/drift.html) and one notification.
// Nothing leaves the browser.
const PC_URL = "https://store.tcgplayer.com/Admin/Pricing/DownloadMyExportCSV?type=Pricing";
const PC_EVERY_MS = 20 * 3600e3;
const PC_HEAD = ["TCGplayer Id", "Product Line", "Set Name", "Product Name", "Title", "Number", "Rarity", "Condition",
  "TCG Market Price", "TCG Direct Low", "TCG Low Price With Shipping", "TCG Low Price", "Total Quantity", "Add to Quantity",
  "TCG Marketplace Price", "Photo URL"];
const PC_DEFAULTS = { thr: 0.15, minUsd: 0.5 };

/** CSV text -> rows of cells (quotes, doubled quotes, CRLF). */
function pcCSV(text) {
  const rows = []; let row = [], cell = "", q = false;
  const s = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Export text -> listed rows, or null when it isn't the export (signed out: the login page). */
function pcRows(text) {
  const all = pcCSV(text);
  if (!all.length) return null;
  const head = all[0].map((h) => h.trim()), ix = {};
  head.forEach((h, i) => { ix[h] = i; });
  if (!["TCGplayer Id", "TCG Market Price", "Total Quantity", "TCG Marketplace Price"].every((h) => h in ix)) return null;
  const num = (v) => { const x = parseFloat(String(v == null ? "" : v).replace(/[$,]/g, "")); return isFinite(x) ? x : null; };
  const g = (r, h) => (h in ix ? r[ix[h]] : "");
  const out = [];
  for (const r of all.slice(1)) {
    if (!r[ix["TCGplayer Id"]]) continue;
    const qty = num(g(r, "Total Quantity")) || 0, price = num(g(r, "TCG Marketplace Price"));
    if (qty <= 0 || !price) continue;
    out.push({ sku: String(g(r, "TCGplayer Id")).trim(), line: g(r, "Product Line"), set: g(r, "Set Name"), name: g(r, "Product Name"),
      num: g(r, "Number"), rarity: g(r, "Rarity"), cond: g(r, "Condition"), market: num(g(r, "TCG Market Price")),
      directLow: num(g(r, "TCG Direct Low")), low: num(g(r, "TCG Low Price")), qty, price, photo: g(r, "Photo URL") });
  }
  return out;
}

/**
 * Compares today's listed rows with the remembered base. Returns the new base (listed SKUs only) and the flags:
 *  moved: market moved thr or more since the price was set (by $ x copies at least minUsd)
 *  under: listed under today's market by 2%+ (a price you would not set)
 * base[sku] = [price, market when that price was first seen, day first seen].
 */
function pcCompare(rows, base, opt, today) {
  const thr = opt && opt.thr >= 0.05 && opt.thr <= 0.5 ? opt.thr : PC_DEFAULTS.thr, minUsd = opt && opt.minUsd >= 0 ? opt.minUsd : PC_DEFAULTS.minUsd;
  const nb = {}, flags = [];
  let value = 0, copies = 0;
  for (const r of rows) {
    value += r.price * r.qty; copies += r.qty;
    let b = base && base[r.sku];
    if (!b || Math.abs(b[0] - r.price) > 0.004) b = [r.price, r.market || null, today];
    else if (!b[1] && r.market) b = [b[0], r.market, b[2]];
    nb[r.sku] = b;
    const m0 = b[1], m = r.market, why = [];
    let usd = 0;
    if (m0 > 0 && m > 0) {
      const d = m / m0 - 1, at = (m - m0) * r.qty;
      if (Math.abs(d) >= thr && Math.abs(at) >= minUsd) { why.push(d > 0 ? "up" : "down"); usd = Math.abs(at); }
    }
    if (m > 0 && r.price < m * 0.98) { why.push("under"); usd = Math.max(usd, (m - r.price) * r.qty); }
    // Check before repricing: the market price is set by a few sales, so one or two odd sales (or someone pushing it) can
    // move it a lot. A move of 30%+, or a market far from the cheapest listing, gets "check" so it isn't followed blindly.
    const lo = r.directLow > 0 ? r.directLow : r.low;
    if (why.length && ((m0 > 0 && m > 0 && Math.abs(m / m0 - 1) >= 0.3) || (lo > 0 && m > 0 && Math.abs(m / lo - 1) >= 0.4))) why.push("check");
    if (why.length) flags.push({ sku: r.sku, name: r.name, set: r.set, num: r.num, cond: r.cond, rarity: r.rarity, line: r.line,
      qty: r.qty, price: r.price, market: m, m0, since: b[2], directLow: r.directLow, photo: r.photo, why, usd: Math.round(usd * 100) / 100,
      move: m0 > 0 && m > 0 ? Math.round((m / m0 - 1) * 1000) / 1000 : null });
  }
  flags.sort((a, b) => b.usd - a.usd);
  return { base: nb, flags, listed: rows.length, copies, value: Math.round(value * 100) / 100 };
}

const pcGet = (keys) => new Promise((res) => { try { chrome.storage.local.get(keys, (x) => res(x || {})); } catch (_) { res({}); } });
const pcSet = (o) => new Promise((res) => { try { chrome.storage.local.set(o, res); } catch (_) { res(); } });

/** One check: read the export (at most every 20 h unless forced), compare, save, notify on new flags. */
async function pcCheck(force, now) {
  now = now || Date.now();
  const st = await pcGet(["pcBase", "pcLast", "pcOpt", "pcNotified"]);
  const last = st.pcLast || {};
  if (!force && last.at && !last.error && now - last.at < PC_EVERY_MS) return { ok: true, skipped: true };
  let text;
  try {
    const r = await fetch(PC_URL, { credentials: "include", cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    text = await r.text();
  } catch (e) {
    await pcSet({ pcLast: Object.assign({}, last, { error: "read: " + e.message, tried: now }) });
    return { ok: false, why: e.message };
  }
  const rows = pcRows(text);
  if (!rows) {
    await pcSet({ pcLast: Object.assign({}, last, { error: "signed out of the Seller Portal (no pricing export)", tried: now }) });
    return { ok: false, why: "signed out" };
  }
  const d = new Date(now), today = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  const opt = Object.assign({}, PC_DEFAULTS, st.pcOpt || {});
  const res = pcCompare(rows, st.pcBase || {}, opt, today);
  const first = !st.pcBase || !Object.keys(st.pcBase).length;
  const flags = res.flags.slice(0, 400), usd = Math.round(res.flags.reduce((t, f) => t + f.usd, 0));
  await pcSet({ pcBase: res.base, pcLast: { at: now, tried: now, error: "", listed: res.listed, copies: res.copies, value: res.value,
    first, count: res.flags.length, usd, thr: opt.thr, flags } });
  // one notification, only when a card is flagged that wasn't the last time
  const seen = new Set(st.pcNotified || []), fresh = res.flags.filter((f) => !seen.has(f.sku));
  if (fresh.length && chrome.notifications) {
    chrome.notifications.create("cc-price", { type: "basic", iconUrl: "icon.png", title: "CardComp: " + res.flags.length + " cards to reprice",
      message: fresh.length + " new since last check · about $" + usd + " off across them. Click to see the list.", priority: 0 }, () => void chrome.runtime.lastError);
  }
  await pcSet({ pcNotified: res.flags.map((f) => f.sku) });
  return { ok: true, count: res.flags.length, fresh: fresh.length };
}

/**
 * Messages from pricing/drift.html, and only from it: no content script and no web page relay passes cardcomp-pc-*
 * (cardcomp.js / panel.js forward a fixed list of types), and this refuses anything not sent by the extension's own
 * pricing page, so nothing on Whatnot, TCGplayer or CardComp can run a check, read the list or quiet the alerts.
 */
const pcFromPage = (sender) => !!(sender && sender.id === chrome.runtime.id && typeof sender.url === "string" &&
  sender.url.indexOf(chrome.runtime.getURL("pricing/drift.html")) === 0);
function pcHandle(msg, sender, reply) {
  if (!msg || typeof msg.type !== "string" || !msg.type.startsWith("cardcomp-pc-")) return false;
  if (!pcFromPage(sender)) { reply({ ok: false, why: "refused: not the price check page" }); return true; }
  if (msg.type === "cardcomp-pc-get") { pcGet(["pcLast", "pcOpt"]).then((x) => reply({ last: x.pcLast || null, opt: Object.assign({}, PC_DEFAULTS, x.pcOpt || {}) })); return true; }
  if (msg.type === "cardcomp-pc-run") { pcCheck(true).then((r) => reply(r)).catch((e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-pc-opt") {
    const thr = Number(msg.thr);
    if (!(thr >= 0.05 && thr <= 0.5)) { reply({ ok: false, why: "threshold must be 5% to 50%" }); return true; }   // alerts can't be turned off
    pcGet(["pcOpt"]).then((x) => pcSet({ pcOpt: Object.assign({}, x.pcOpt || {}, { thr }) })).then(() => reply({ ok: true }));
    return true;
  }
  return false;
}

if (chrome.alarms) {
  chrome.alarms.get("price-check", (a) => { if (!a) chrome.alarms.create("price-check", { delayInMinutes: 5, periodInMinutes: 360 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === "price-check") pcCheck(false).catch(() => {}); });
}
if (chrome.notifications && chrome.notifications.onClicked) {
  chrome.notifications.onClicked.addListener((id) => {
    if (id !== "cc-price") return;
    chrome.tabs.create({ url: chrome.runtime.getURL("pricing/drift.html") });
    chrome.notifications.clear(id);
  });
}

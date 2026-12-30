// PRICECHECK: read of the TCGplayer Live pricing export every 3 hours, to say loudly when a price update round is worth
// running (Derek, 2026-12-01: "automate pulling the live export, just so I can be alerted to big % differences", then
// "tell me loudly HEY UPDATE PRICES because something is spiking, or my Direct price is close to Direct Low and I should
// update to beat them by 1c", then "high signal, not an alert I'll ignore"). This only reads: it writes pricecheck.json to
// the private cardcomp-data repo (every listed SKU, compact) and the Sales Tracker decides when it's loud (its Reprice tab:
// settings, Hold / Clear season, email + Today banner). No Chrome pop-up.
// The Pricing page's "Export From Live" button is a plain download: window.location to
// /Admin/Pricing/DownloadMyExportCSV?type=Pricing (main-built.31401.js, exportFromLive). Same columns as the Pull Sheet's
// EXPORT_HEADERS. Read in the background with Derek's Seller Portal login, every 3 h (alarm), at most once every 2.5 h.
// No prices are worked out here: the Pull Sheet stays the only thing that sets prices. Per listed SKU the extension
// remembers the price and the market when that price was first seen (pcBase), so a later read can say "market up 22%
// since you priced this" or "now listed under market". The list is on pricing/drift.html; the alarm goes out through the tracker.
// Nothing leaves the browser.
const PC_URL = "https://store.tcgplayer.com/Admin/Pricing/DownloadMyExportCSV?type=Pricing";
const PC_EVERY_MS = 2.5 * 3600e3;
const PC_FILE = { owner: "pm-derek", repo: "cardcomp-data", branch: "main", path: "pricecheck.json" };
// The Pull Sheet's Direct rules (pull-sheet/README.md, 2026-11-17 / 11-27; CardComp Settings dl_from / dl_cap_x / dl_cap_add):
// NM / LP from market $2.50; another seller's Direct Low under you: list 1 cent under it, never below market x1.02
// ("Follow Direct Low down", Pricing AE70: 1.02 on 2026-12-01, Derek: "I'd rather sell the card and have more cash and
// throughput than save that 3%"); their Direct Low above you: raise to 1 cent under it, capped at market x1.5 + $2.
// The era premium on the floor is left out, so for vintage the next update may stop a little higher than "next update".
// For drift.html only: the tracker applies its own copy of these rules (with the floor as a setting) to the rows.
const PC_DIRECT = { from: 2.5, follow: 1.02, capX: 1.5, capAdd: 2.0, minGain: 0.25 };
// Rows written for the tracker, a cap well above Derek's listings (a cap keeps a runaway export from a huge commit).
const PC_MAX_ROWS = 20000;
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
  // Direct: what the Pull Sheet's next update would do
  const undercut = [], left = [], r2 = (x) => Math.round(x * 100) / 100;
  for (const r of rows) {
    const dl = r.directLow, m = r.market;
    if (!(dl > 0) || !(m >= PC_DIRECT.from)) continue;
    const card = { sku: r.sku, name: r.name, set: r.set, num: r.num, cond: r.cond, qty: r.qty, price: r.price, market: m, directLow: dl };
    if (dl < r.price - 0.005) {
      const target = r2(dl - 0.01);
      if (target >= m * PC_DIRECT.follow) undercut.push(Object.assign(card, { target, usd: r2(r.price * r.qty) }));
    } else if (dl > r.price + 0.005) {
      const target = r2(Math.min(dl - 0.01, m * PC_DIRECT.capX + PC_DIRECT.capAdd));
      if (target - r.price >= PC_DIRECT.minGain) left.push(Object.assign(card, { target, usd: r2((target - r.price) * r.qty) }));
    }
  }
  undercut.sort((a, b) => b.usd - a.usd); left.sort((a, b) => b.usd - a.usd);
  const moved = flags.filter((f) => f.why.includes("up") || f.why.includes("down") || f.why.includes("under"));
  const sum = (xs) => r2(xs.reduce((t, x) => t + x.usd, 0));
  const totals = { undercut: undercut.length, undercutValue: sum(undercut), left: left.length, gain: sum(left), moved: moved.length, movedUsd: sum(moved) };
  return { base: nb, flags, undercut, left, moved, totals, listed: rows.length, copies, value: Math.round(value * 100) / 100 };
}

/**
 * Every listed SKU for the tracker, compact: [sku, qty, price, market, directLow, tcgLow, market when the price was set,
 * day that price was first seen, name, set, number, condition, product line, rarity]. Numbers as read (null -> 0), text
 * trimmed and capped. Line and rarity feed the tracker's "What sells" tab (era / language / rarity mix, Derek 2026-12-02).
 */
function pcTrackerRows(rows, base) {
  const t = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
  return rows.slice(0, PC_MAX_ROWS).map((r) => {
    const b = (base && base[r.sku]) || [];
    return [r.sku, r.qty, r.price, r.market || 0, r.directLow || 0, r.low || 0, b[1] || 0, b[2] || "",
      t(r.name, 120), t(r.set, 80), t(r.num, 20), t(r.cond, 40), t(r.line, 40), t(r.rarity, 40)];
  });
}

/** pricecheck.json to the private cardcomp-data repo, for the Sales Tracker (it decides the alarm). Not on the public repo. */
async function pcPut(content) {
  const tok = await token();
  if (!tok) return "no GitHub token (options page)";
  const api = `https://api.github.com/repos/${PC_FILE.owner}/${PC_FILE.repo}/contents/${PC_FILE.path}`;
  const hdr = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
  for (let attempt = 0; attempt < 2; attempt++) {
    let sha;
    const g = await fetch(`${api}?ref=${PC_FILE.branch}&t=${Date.now()}`, { headers: hdr, cache: "no-store" });
    if (g.ok) sha = (await g.json()).sha; else if (g.status !== 404) return "GitHub GET " + g.status;
    const body = { message: "Price check " + content.checkedAt.slice(0, 16), branch: PC_FILE.branch, content: b64enc(JSON.stringify(content)) };
    if (sha) body.sha = sha;
    const p = await fetch(api, { method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, hdr), body: JSON.stringify(body) });
    if (p.ok) return "";
    if (p.status !== 409 && p.status !== 422) return "GitHub PUT " + p.status;
  }
  return "GitHub PUT conflict";
}

const pcGet = (keys) => new Promise((res) => { try { chrome.storage.local.get(keys, (x) => res(x || {})); } catch (_) { res({}); } });
const pcSet = (o) => new Promise((res) => { try { chrome.storage.local.set(o, res); } catch (_) { res(); } });

/** One check: read the export (at most every 2.5 h unless forced), compare, save, write the rows for the tracker. */
async function pcCheck(force, now) {
  now = now || Date.now();
  const st = await pcGet(["pcBase", "pcLast", "pcOpt"]);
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
    first, count: res.flags.length, usd, thr: opt.thr, flags, totals: res.totals,
    undercut: res.undercut.slice(0, 200), left: res.left.slice(0, 200) } });
  const putErr = await pcPut({ v: 2, checkedAt: new Date(now).toISOString(), listed: res.listed, value: res.value, first,
    cols: ["sku", "qty", "price", "market", "directLow", "low", "marketThen", "since", "name", "set", "num", "cond", "line", "rarity"],
    rows: pcTrackerRows(rows, res.base) });
  if (putErr) await pcSet({ pcLast: Object.assign((await pcGet(["pcLast"])).pcLast || {}, { putError: putErr }) });
  await pcSet({ pcInv: { at: now, rows: pcInvRows(rows) } });
  // the strip on Intake and Price update ("Live now"): kept in this browser only, last, and never a reason for the check to fail
  try { await pcSet({ pcMix: Object.assign({ at: now }, mixOf(rows.map((r) => ({ sku: r.sku, line: r.line, market: r.market, dl: r.directLow, qty: r.qty, price: r.price, photo: !!String(r.photo || "").trim() })))) }); } catch (_) { /* the strip keeps its last read */ }
  return { ok: true, count: res.flags.length, wrote: !putErr, why: putErr, at: new Date(now).toISOString() };
}

/**
 * Listed copies for CardComp's open card ("listed 2: NM Holo 2 at $28.31", Derek 2026-12-09: inventory-aware bids). Only
 * the games CardComp prices, as [name, set, number, condition, qty, price, product line]. Read-only: CardComp asks with
 * cardcomp-inv-get and gets this list back; nothing it sends changes a price or the check.
 */
const PC_INV_LINES = ["Pokemon", "Pokemon Japan", "One Piece Card Game", "Lorcana TCG"];
function pcInvRows(rows) {
  const t = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
  return rows.filter((r) => PC_INV_LINES.includes(String(r.line || "").trim()) && r.num).slice(0, PC_MAX_ROWS)
    .map((r) => [t(r.name, 120), t(r.set, 80), t(r.num, 20), t(r.cond, 40), r.qty, r.price, t(r.line, 40)]);
}
let PC_INV_KICK = 0;
function invHandle(msg, reply) {
  if (!msg || msg.type !== "cardcomp-inv-get") return false;
  Promise.all([pcGet(["pcInv", "pcLast"]), typeof soldGet === "function" ? soldGet() : null]).then(([x, sold]) => {
    const inv = x.pcInv;
    reply(inv ? { ok: true, at: inv.at, rows: inv.rows, sold } : { ok: false, sold, why: (x.pcLast && x.pcLast.error) || "no price check yet" });
    // first run after this update: no list kept yet, so read the export once now (at most every 10 min) instead of waiting 3 h
    if (!inv && Date.now() - PC_INV_KICK > 600e3) { PC_INV_KICK = Date.now(); pcCheck(true).catch(() => {}); }
  });
  return true;
}

/**
 * Messages from pricing/drift.html (and a run, nothing else, from pricing/update.html's "Get today's prices"): no content script and no web page relay passes cardcomp-pc-*
 * (cardcomp.js / panel.js forward a fixed list of types), and this refuses anything not sent by the extension's own
 * pricing page, so nothing on Whatnot, TCGplayer or CardComp can run a check, read the list or quiet the alerts.
 */
const pcFromPage = (sender) => !!(sender && sender.id === chrome.runtime.id && typeof sender.url === "string" &&
  sender.url.indexOf(chrome.runtime.getURL("pricing/drift.html")) === 0);
const pcFromUpdate = (sender) => !!(sender && sender.id === chrome.runtime.id && typeof sender.url === "string" &&
  sender.url.split(/[?#]/)[0] === chrome.runtime.getURL("pricing/update.html"));
function pcHandle(msg, sender, reply) {
  if (!msg || typeof msg.type !== "string" || !msg.type.startsWith("cardcomp-pc-")) return false;
  if (!pcFromPage(sender) && !(msg.type === "cardcomp-pc-run" && pcFromUpdate(sender))) { reply({ ok: false, why: "refused: not the price check page" }); return true; }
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
  chrome.alarms.get("price-check", (a) => { if (!a || a.periodInMinutes !== 180) chrome.alarms.create("price-check", { delayInMinutes: 5, periodInMinutes: 180 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === "price-check") pcCheck(false).catch(() => {}); });
}

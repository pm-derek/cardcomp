// Relay: CardComp (tab or side panel) -> the Whatnot tab you are watching.
// Toolbar button opens CardComp in the side panel next to the Whatnot stream.
importScripts("store.js");
importScripts("phonereads.js");   // phone scans for the confirm-wins queue (read-only)
importScripts("scanpics.js");
importScripts("purchases.js");   // the purchases CSV -> purchases.csv in cardcomp-data (the Pull Sheet pulls it)
importScripts("budget.js");   // GOALS: budget.json from the Sales Tracker (read-only)
importScripts("sold.js");   // near mint cards sold before (read-only)
importScripts("bidset.js");   // BIDSET: the bid settings shared by the desktop and the phone (bid-settings.json)
importScripts("locopen.js");   // uncosted stack cards (Pull Sheet) as choices for the confirm-wins queue (read-only)   // scan pictures for the confirm-wins queue (read), a small one saved per desktop win
importScripts("tcgfast.js");   // fast TCGplayer read (no page)
try { importScripts("recog/recog-bg.js"); } catch (_) {}   // RECOG auto-recognition experiment, removed by scripts/strip-recog.js
importScripts("feedback/feedback-bg.js");   // FEEDBACK: thank-you replies to TCGplayer feedback (drafts + order-page send)
importScripts("payments/payments-bg.js");   // PAYMENTS: TCGplayer payout schedule -> payments.json (Sales Tracker cash forecast)
importScripts("payments/ri-bg.js");   // RI: Direct Reimbursement Invoices -> ri.json (Sales Tracker emails when one is late)
importScripts("payments/reports-bg.js");   // TCGREPORTS: Sales Summary + Sales Tax reports -> tcg-reports.json (Books, by way of the Sales Tracker)
importScripts("pricing/auto-bg.js");   // PRICECHECK: opens the Price update page once a day when its switch is on; files each round's record (private repo)
importScripts("pricing/mix-core.js");   // PRICECHECK: your prices as % of market by kind of card (the strip on Intake / Price update)
importScripts("pricing/pricing-bg.js");   // PRICECHECK: daily Live pricing export -> cards whose market moved since priced
importScripts("pricing/review-bg.js");   // PRICECHECK: TCGplayer facts for the hard cards of a price review -> the private repo (no judging here)
importScripts("pricing/photo-bg.js");   // PRICECHECK: Chinese / Korean photo listings on the products in a private list -> the private repo (after review-bg.js: shares its helpers)
importScripts("pricing/facts-bg.js");   // PRICECHECK: listings and recent sales beside each card on the Pricing page (after review-bg.js: shares its helpers)
importScripts("scout/scout-bg.js");   // SCOUT: live shows read off open Whatnot pages -> CardComp's "Live now" list
const TO_APP = new Set(["cardcomp-tcg-price", "cardcomp-lot", "cardcomp-lot-end", "cardcomp-prebid-state"]);
if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

// Windows (Derek, 2026-10-20: two Chrome windows, each with a stream and CardComp in the side panel; a scan in one
// filled the other, and a bid could go to the other window's stream). Each CardComp copy pairs with the Whatnot tab in
// its own window; a CardComp in a window with no Whatnot tab follows the main stream (the Whatnot tab used last).
// Messages from a tab carry win (its window) and primary (it is the main stream); side panels filter on them (panel.js),
// CardComp tabs are filtered here. One window: nothing changes.
const WN_URL = "https://*.whatnot.com/*", CC_URL = "https://pm-derek.github.io/cardcomp/*";
const onStream = (t) => /\/live\//.test(t.url || "");   // the main stream is a stream: a list page used last (Live now's Refresh) does not take its place
const byRecent = (tabs) => tabs.slice().sort((a, b) => (onStream(b) - onStream(a)) || ((b.lastAccessed || 0) - (a.lastAccessed || 0)) || (b.active - a.active));
async function toApps(msg, srcTab) {   // srcTab: the tab the message came from ({windowId} is enough); none = every copy
  if (!srcTab || srcTab.windowId == null) {
    chrome.runtime.sendMessage(msg).catch(() => {});
    chrome.tabs.query({ url: CC_URL }, (tabs) => tabs.forEach((t) => chrome.tabs.sendMessage(t.id, msg).catch(() => {})));
    return;
  }
  const wn = await chrome.tabs.query({ url: WN_URL }), wins = new Set(wn.map((t) => t.windowId));
  const main = byRecent(wn)[0], primary = !main || main.windowId === srcTab.windowId;
  const m = Object.assign({}, msg, { win: srcTab.windowId, primary });
  chrome.runtime.sendMessage(m).catch(() => {});   // side panels keep it only for their own window (panel.js)
  const cc = await chrome.tabs.query({ url: CC_URL });
  cc.filter((t) => t.windowId === srcTab.windowId || (primary && !wins.has(t.windowId))).forEach((t) => chrome.tabs.sendMessage(t.id, m).catch(() => {}));
}
// The Whatnot tab a CardComp copy talks to: the active one in its window, else the main stream.
async function wnFor(win) {
  const wn = await chrome.tabs.query({ url: WN_URL });
  const here = win != null ? wn.filter((t) => t.windowId === win) : [];
  if (here.length) return here.sort((a, b) => (b.active - a.active) || ((b.lastAccessed || 0) - (a.lastAccessed || 0)))[0];
  return byRecent(wn)[0] || null;
}
// Lighter TCGplayer page in CardComp's own tab only (Derek, 2026-10-23: "loading is slow"): no fonts, video or card-unrelated
// images, and no ad / analytics scripts. The product photo still loads; Derek's own TCGplayer tabs are untouched.
const TRACKERS = ["googletagmanager.com", "google-analytics.com", "doubleclick.net", "googlesyndication.com", "googleadservices.com", "facebook.net",
  "connect.facebook.net", "hotjar.com", "segment.io", "segment.com", "nr-data.net", "newrelic.com", "datadoghq.com", "clarity.ms", "bing.com",
  "tiktok.com", "analytics.tiktok.com", "pinterest.com", "snapchat.com", "sc-static.net", "criteo.com", "criteo.net", "quantserve.com", "adsrvr.org",
  "amazon-adsystem.com", "taboola.com", "outbrain.com", "optimizely.com", "fullstory.com", "heap.io", "heapanalytics.com", "impactcdn.com", "rlcdn.com"];
async function lightTab(tabId) {
  if (!(chrome.declarativeNetRequest && tabId > 0)) return;
  const id = 5000 + (tabId % 300000) * 3;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id, id + 1, id + 2], addRules: [
      { id, priority: 1, condition: { tabIds: [tabId], resourceTypes: ["image", "font", "media"] }, action: { type: "block" } },
      { id: id + 1, priority: 2, condition: { tabIds: [tabId], resourceTypes: ["image"], urlFilter: "||tcgplayer-cdn.tcgplayer.com/product/" }, action: { type: "allow" } },
      { id: id + 2, priority: 1, condition: { tabIds: [tabId], requestDomains: TRACKERS }, action: { type: "block" } }] });
  } catch (_) {}
}
chrome.tabs.onRemoved.addListener((tabId) => { if (!chrome.declarativeNetRequest) return; const id = 5000 + (tabId % 300000) * 3; chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id, id + 1, id + 2] }).catch(() => {}); });
const winOf = (msg, sender) => (sender && sender.tab ? sender.tab.windowId : msg && msg.win != null ? msg.win : null);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg) return;
  if (fbHandle(msg, sender, reply)) return true;   // FEEDBACK: cardcomp-fb-* (feedback/feedback-bg.js)
  if (pcHandle(msg, sender, reply)) return true;   // PRICECHECK: cardcomp-pc-* (pricing/pricing-bg.js)
  if (pfHandle(msg, sender, reply)) return true;   // PRICECHECK: cardcomp-pf-get, listings and sales of one card for the Pricing page (read-only)
  if (invHandle(msg, reply)) return true;   // PRICECHECK: cardcomp-inv-get, Derek's listed copies for the open card (read-only)
  if (scoutHandle(msg, sender, reply)) return true;   // SCOUT: seller list from CardComp, live shows from Whatnot pages, Live now for CardComp
  if (msg.type === "cardcomp-tcg-post") { tcgPostRelay(msg).then(reply); return true; }
  if (msg.type === "cardcomp-tcg-skus") { tcgSkus(msg).then(reply, (e) => reply({ ok: false, skus: {}, errs: [e.message] })); return true; }   // purchases export: SKUs per product   // CardComp's own TCGplayer listings request (Chinese copy prices)
  if (msg.type === "cardcomp-tcg-fast") {   // condition market / cheapest listing / recent sales straight from TCGplayer's data services
    tcgFast(msg).then((r) => {
      r.ok = Object.values(r.conds || {}).some((c) => c.market > 0);   // any condition priced: the tapped one may have no sales yet
      if (r.ok) { reply(r); return; }
      chrome.storage.local.get("tcgApis", (x) => { r.apis = (x && x.tcgApis) || []; reply(r); });   // for "copy debug": what the page itself calls
    }, (e) => reply({ ok: false, errs: [e.message] }));
    return true;
  }
  if (msg.type === "cardcomp-tcg-price" && Array.isArray(msg.apis) && msg.apis.length) {   // remember the data services the page uses
    chrome.storage.local.get("tcgApis", (x) => { const all = [...new Set(((x && x.tcgApis) || []).concat(msg.apis))].slice(-40); chrome.storage.local.set({ tcgApis: all }); });
  }
  if (TO_APP.has(msg.type)) {   // TCGplayer / Whatnot tab -> the CardComp copies paired with that tab's window
    toApps(msg, sender.tab);
    // No tab switching here. Click-outs open in a background tab, and an auto-return fired whenever Derek tabbed
    // over to TCGplayer himself (the page often first renders, and reads, when it becomes visible).
    reply({ ok: true });
    return;
  }
  if (msg.type === "cardcomp-status") {   // app footer: is a Whatnot tab open, is the store token saved
    chrome.tabs.query({ url: "https://*.whatnot.com/*" }, (tabs) => {
      chrome.storage.local.get("ghToken", (r) => reply({ whatnot: tabs.length > 0, store: !!(r && r.ghToken) }));
    });
    return true;
  }
  if (msg.type === "cardcomp-open-bg") {   // LP ↗ / market link: open behind the stream, reuse one CardComp-owned TCGplayer tab
    if (!/^https:\/\/www\.tcgplayer\.com\/product\//.test(msg.url || "")) { reply({ ok: false }); return; }
    const win = winOf(msg, sender), k = "tcgTab" + (win != null ? ":" + win : "");   // one reused TCGplayer tab per window, so its read comes back to that window
    const create = () => chrome.tabs.create(Object.assign({ url: msg.url, active: false }, win != null ? { windowId: win } : {})).then((t) => { lightTab(t.id); chrome.storage.session.set({ [k]: t.id }); });
    chrome.storage.session.get(k, (r) => {
      if (r && r[k] != null) { lightTab(r[k]); chrome.tabs.update(r[k], { url: msg.url, active: false }).catch(create); }
      else create();
    });
    reply({ ok: true });
    return;
  }
  if (msg.type === "cardcomp-live-save") { queue(msg.key, msg.rec); reply({ ok: true }); return; }   // app -> GitHub live.json
  if (msg.type === "cardcomp-log-save") { queueLog(msg.rec); scanPicSave(msg.rec).catch(() => {}); reply({ ok: true }); return; }
  if (msg.type === "cardcomp-snapshot") {   // "copy debug": ask this window's Whatnot tab for its lot row
    wnFor(winOf(msg, sender)).then((t) => {
      if (!t) { reply({ ok: false, why: "no Whatnot tab" }); return; }
      chrome.tabs.sendMessage(t.id, msg).then((r) => reply(r || { ok: false, why: "no reply" })).catch(() => reply({ ok: false, why: "reload the Whatnot tab" }));
    });
    return true;
  }
  if (msg.type === "cardcomp-log-prune") { pruneLog(msg.since, msg.before).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }   // stats panel "clear logged data"
  if (msg.type === "cardcomp-log-edit") { editLog(msg.key, msg.card, !!msg.clear, msg.patch, msg.rowPatch).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }   // card added to a past lot
  if (msg.type === "cardcomp-scan-pics") { (msg.count ? scanHas : scanPics)(msg.wins).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }   // confirm-wins queue: the picture of each scan
  if (msg.type === "cardcomp-purchases-save") { purchasesSave(msg.csv, msg.rows).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }   // the Pull Sheet's purchases.csv
  if (msg.type === "cardcomp-budget-get") { budgetGet().then(reply, (e) => reply({ ok: false, why: e.message })); return true; }   // GOALS monthly budget
  if (msg.type === "cardcomp-bidset-get") { bidsetGet().then(reply, (e) => reply({ ok: false, why: e.message })); return true; }   // BIDSET
  if (msg.type === "cardcomp-bidset-save") { bidsetSave(msg.set).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-locs-get") { locOpen({ force: !!msg.force }).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }   // confirm-wins queue: uncosted stack cards
  if (msg.type === "cardcomp-reads-get") { phoneReads(msg.wins).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }   // confirm-wins queue: phone scans taken while those lots were up
  if (msg.type === "cardcomp-log-read") { readLog(msg.since).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-log-export") { readLog(msg.since, msg.until, msg.req).then(reply, (e) => reply({ ok: false, why: e.message, req: msg.req })); return true; }   // purchases export: the log in windows   // app load: log -> browser stats
  if (msg.type === "cardcomp-live-test") { test().then(reply); return true; }
  if (msg.type !== "cardcomp-bid" && msg.type !== "cardcomp-prebid") return;
  wnFor(winOf(msg, sender)).then((t) => {   // the stream in this CardComp's window (never another window's)
    if (!t) { reply({ ok: false, why: "no Whatnot tab" }); return; }
    chrome.tabs.sendMessage(t.id, msg)
      .then((r) => reply(r || { ok: true }))
      .catch(() => reply({ ok: false, why: "Whatnot tab not ready, reload it" }));
  });
  return true; // async reply
});

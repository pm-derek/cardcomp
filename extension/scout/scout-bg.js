// SCOUT: "Live now" (Derek, 2026-12-15). Two stores in chrome.storage.local, both read-only toward Whatnot:
// - scoutSellers: sellers CardComp knows from the auction log, with Derek's stats there (index.html scoutList). scout.js
//   uses the names to recognise a seller on a show tile; CardComp ranks with the stats.
// - scoutLive: the live shows scout.js last read off the Whatnot pages Derek has open, per page, with when it was read.
//   CardComp asks for it (cardcomp-scout-live-get) and draws the "Live now" list with a link straight into each stream.
// Nothing here fetches Whatnot or opens a tab. Everything stored is checked field by field: it comes from a web page and
// ends up drawn in CardComp. A show's link is always rebuilt from its id, never taken from the page.
const SCOUT_NAME = /^[A-Za-z0-9_.-]{2,40}$/, SCOUT_ID = /^[A-Za-z0-9-]{6,64}$/;
const SCOUT_KEEP_MS = 20 * 60000;   // a page not read again for 20 min: its shows are dropped (probably ended or the tab closed)
const SCOUT_FRESH_MS = 7 * 60000;   // a show whose tile was not drawn or changed in the last 7 min is not shown: it may have ended
                                    // (feed tabs reload themselves every 5 min in the background, scout.js)
const scoutNum = (v) => (typeof v === "number" && isFinite(v) ? Math.round(v) : null);
function scoutClean(msg) {
  if (!msg || !Array.isArray(msg.list)) return null;
  const list = [];
  for (const o of msg.list.slice(0, 400)) {
    if (!o || typeof o.s !== "string" || !SCOUT_NAME.test(o.s)) continue;
    list.push({ s: o.s, hr: scoutNum(o.hr), net: scoutNum(o.net), wins: scoutNum(o.wins), min: scoutNum(o.min), hi: scoutNum(o.hi), lab: scoutNum(o.lab),
      sell: scoutNum(o.sell), last: scoutNum(o.last) });
  }
  return { at: scoutNum(msg.at) || Date.now(), base: scoutNum(msg.base), list };
}
function scoutShows(shows) {
  const out = [];
  for (const o of (Array.isArray(shows) ? shows : []).slice(0, 120)) {
    if (!o || typeof o.id !== "string" || !SCOUT_ID.test(o.id)) continue;
    const s = typeof o.s === "string" && SCOUT_NAME.test(o.s) ? o.s : "";
    const txt = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").slice(0, n) : "");
    const title = txt(o.title, 120), cat = txt(o.cat, 60), tags = txt(o.tags, 160);
    const v = scoutNum(o.viewers), at = scoutNum(o.at);
    out.push({ id: o.id, s, title, cat, tags, viewers: v != null && v >= 0 && v < 1e6 ? v : null, at: at && at > 0 ? at : 0 });
  }
  return out;
}
const scoutFromWhatnot = (sender) => !!(sender && sender.tab && /^https:\/\/([a-z0-9-]+\.)?whatnot\.com\//.test(sender.tab.url || sender.url || ""));
function scoutLiveView(v, now) {   // every show still fresh, newest read first, one row per show
  const pages = (v && v.pages) || {}, by = new Map();
  let checked = 0;
  for (const p of Object.values(pages)) {
    if (!p || now - p.at > SCOUT_KEEP_MS) continue;
    checked = Math.max(checked, p.at);
    for (const s of p.shows || []) {
      const seen = Math.min(s.at || 0, p.at);   // when its page last drew it (older scout.js sends none: not shown)
      if (now - seen > SCOUT_FRESH_MS) continue;
      const o = by.get(s.id); if (!o || o.seen < seen) by.set(s.id, Object.assign({}, s, { seen, url: "https://www.whatnot.com/live/" + s.id }));
    }
  }
  return { checkedAt: checked || null, shows: [...by.values()].sort((a, b) => b.seen - a.seen) };
}
function scoutHandle(msg, sender, reply) {
  if (!msg) return false;
  if (msg.type === "cardcomp-scout-sellers") {   // from CardComp (relayed by cardcomp.js / panel.js)
    const v = scoutClean(msg);
    if (!v) { reply({ ok: false }); return true; }
    chrome.storage.local.set({ scoutSellers: v }, () => reply({ ok: true, n: v.list.length }));
    return true;
  }
  if (msg.type === "cardcomp-scout-live") {   // from scout.js on a Whatnot page
    if (!scoutFromWhatnot(sender)) { reply({ ok: false }); return true; }
    const page = (typeof msg.page === "string" ? msg.page : "/").slice(0, 80), key = (sender.tab.id != null ? sender.tab.id : "?") + " " + page, now = Date.now();
    chrome.storage.local.get("scoutLive", (r) => {
      const v = (r && r.scoutLive) || { pages: {} }, pages = {};
      for (const [k, p] of Object.entries(v.pages || {})) if (p && now - p.at <= SCOUT_KEEP_MS && k.split(" ")[0] !== key.split(" ")[0]) pages[k] = p;   // a tab's newest page replaces its older ones
      pages[key] = { at: now, shows: scoutShows(msg.shows) };
      chrome.storage.local.set({ scoutLive: { pages } }, () => reply({ ok: true }));
    });
    return true;
  }
  if (msg.type === "cardcomp-scout-live-get") {   // CardComp's "Live now" list
    chrome.storage.local.get(["scoutLive"], (r) => reply(Object.assign({ ok: true, now: Date.now() }, scoutLiveView(r && r.scoutLive, Date.now()))));
    return true;
  }
  return false;
}
chrome.tabs.onRemoved.addListener((tabId) => {   // a closed Whatnot tab's shows go with it
  chrome.storage.local.get("scoutLive", (r) => {
    const v = r && r.scoutLive; if (!v || !v.pages) return;
    const keep = Object.fromEntries(Object.entries(v.pages).filter(([k]) => k.split(" ")[0] !== String(tabId)));
    if (Object.keys(keep).length !== Object.keys(v.pages).length) chrome.storage.local.set({ scoutLive: { pages: keep } });
  });
});

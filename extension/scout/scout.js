// SCOUT: live shows on the Whatnot pages Derek already has open (Derek, 2026-12-15: "a list of top streams that
// highlights live streams, and on a single tap takes me directly to their stream"; "how would you know who's live?").
// Whatnot's own pages (Following, browse, search, a stream's "more shows") list live shows as /live/<id> links with the
// seller's name on the tile. This script reads those tiles and sends them to the extension (scout-bg.js), which keeps
// the newest read for CardComp's "Live now" list. It fetches nothing, opens nothing, clicks nothing and changes nothing
// on the page: Whatnot's data feed sits behind bot protection (Kasada on /services/graphql), so the only safe source is
// what a page Derek opened already shows.
// Whatnot's browse markup is undocumented: a show is its /live/ link, climbed to the smallest box holding that one show;
// its seller is a /user/<name> link inside, else a text line that is exactly a seller name CardComp knows from the log.
(() => {
  if (window.top !== window || window.__ccScout) return;
  window.__ccScout = true;
  let KNOWN = new Set(), T = 0, LAST_SIG = "", LAST_AT = 0;

  const liveId = (href) => ((href || "").match(/\/live\/([A-Za-z0-9-]{6,64})(?:[/?#]|$)/) || [])[1] || "";
  const userOf = (href) => (((href || "").match(/\/user\/([A-Za-z0-9_.-]{2,40})(?:[/?#]|$)/) || [])[1] || "");
  const here = () => liveId(location.pathname);
  const NAME = /^@?[A-Za-z0-9_.-]{2,40}$/;

  function tileOf(a, id) {   // climb while the parent still holds only this one show
    let el = a;
    for (let i = 0; i < 5 && el.parentElement && el.parentElement !== document.body; i++) {
      const p = el.parentElement, ids = new Set([...p.querySelectorAll('a[href*="/live/"]')].map((x) => liveId(x.getAttribute("href"))).filter(Boolean));
      if (ids.size !== 1 || !ids.has(id)) break;
      el = p;
    }
    return el;
  }
  function lines(tile) {
    const out = [], w = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(), k = 0; t && k < 120; t = w.nextNode(), k++) { const s = (t.nodeValue || "").replace(/\s+/g, " ").trim(); if (s) out.push(s); }
    return out;
  }
  // "64 watching", "1.2K viewers", "64 👀"
  function viewersOf(text) {
    const m = text.match(/(\d[\d,.]*)\s*(k)?\s*(?:watching|viewers?|👀)/i); if (!m) return null;
    const n = parseFloat(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1);
    return isFinite(n) && n >= 0 && n < 1e6 ? Math.round(n) : null;
  }
  // A tile (saved Pokémon Cards browse page and Followed Hosts, 2026-12-15) reads, top to bottom: seller, "Live · 444",
  // title, category ("Pokémon Cards", "Makeup", "Retro Games"), "•", the seller's tags ("$1 Starts, Sudden Death, Vintage").
  function readShow(a, id) {
    const tile = tileOf(a, id), ls = lines(tile), all = ls.join(" · ");
    let s = "";
    for (const u of tile.querySelectorAll('a[href*="/user/"]')) { const n = userOf(u.getAttribute("href")); if (n) { s = n; break; } }
    if (!s) { const hit = ls.find((l) => NAME.test(l) && KNOWN.has(l.replace(/^@/, "").toLowerCase())); if (hit) s = hit.replace(/^@/, ""); }
    const live = ls.findIndex((l) => /^live\s*[·•]\s*\d[\d,.]*\s*k?$/i.test(l)), dot = ls.indexOf("•");
    let viewers = null, title = "", cat = "", tags = "";
    if (live >= 0) { const m = ls[live].match(/(\d[\d,.]*)\s*(k)?$/i); viewers = Math.round(parseFloat(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1)); title = ls[live + 1] || ""; }
    if (dot > 0) { cat = ls[dot - 1] || ""; tags = ls[dot + 1] || ""; if (cat === title) cat = ""; }
    if (viewers == null) viewers = viewersOf(all);
    if (!title) title = ls.filter((l) => l.replace(/^@/, "").toLowerCase() !== s.toLowerCase() && l !== cat && l !== tags && l !== "•" && !/^\d[\d,.]*\s*k?\s*(watching|viewers?)?$/i.test(l) && !/^live\b/i.test(l))
      .sort((x, y) => y.length - x.length)[0] || "";
    return { id, s, title: title.slice(0, 120), cat: cat.slice(0, 60), tags: tags.slice(0, 160), viewers, live: live >= 0 || viewersOf(all) != null };   // "Live · N", or an explicit "N watching"
  }
  // Only what is on air now (Derek, 2026-12-15: "the list is showing streams that are ended or not online; it needs to be
  // exactly what is online right now"). Two holes: (1) Followed Hosts also lists scheduled shows ("Today 5:45 PM", no
  // "Live · N"), which were read as live; a tile now counts only with its "Live · N" line
  // (or an explicit "N watching"). (2) A feed page left open keeps
  // the tiles it drew when it loaded, ended shows included, and the old resend once a minute kept them "fresh" for as
  // long as the tab stayed open. Each show now carries when this page last drew or changed its tile (`at`: first seen
  // in this load, or its text changed since), the extension drops shows not confirmed in the last 7 min, and a feed tab
  // in the background reloads itself every 5 min (below), so its tiles are Whatnot's current list.
  const DRAWN = new Map();   // id -> [tile text, time first drawn like this]
  function read() {
    const cur = here(), seen = new Set(), shows = [], now = Date.now();
    for (const a of document.querySelectorAll('a[href*="/live/"]')) {
      const id = liveId(a.getAttribute("href")); if (!id || id === cur || seen.has(id)) continue;
      seen.add(id);
      const sh = readShow(a, id); if (!sh.live) continue;
      const sig = sh.title + "|" + sh.viewers, d = DRAWN.get(id);
      if (!d || d[0] !== sig) DRAWN.set(id, [sig, now]);
      delete sh.live; sh.at = DRAWN.get(id)[1];
      shows.push(sh);
      if (shows.length >= 120) break;
    }
    return shows;
  }
  function send() {
    const shows = read(), sig = JSON.stringify(shows.map((x) => [x.id, x.at]));
    // a changed list now; the same list once a minute, so "last checked" stays true while the page sits open
    if (sig === LAST_SIG && Date.now() - LAST_AT < 60000) return;
    if (!shows.length && !LAST_SIG) return;   // a page that never showed a show says nothing
    LAST_SIG = sig; LAST_AT = Date.now();
    try { chrome.runtime.sendMessage({ type: "cardcomp-scout-live", page: location.pathname.slice(0, 80), shows }, () => chrome.runtime.lastError); } catch (_) {}   // extension reloaded: orphaned copy
  }
  // at most every 2 s: a stream page changes all the time (chat, timer), so a debounce would never settle
  const soon = () => { if (!T) T = setTimeout(() => { T = 0; send(); }, 2000); };
  function load() {
    try {
      chrome.storage.local.get("scoutSellers", (r) => {
        const L = (r && r.scoutSellers && Array.isArray(r.scoutSellers.list)) ? r.scoutSellers.list : [];
        KNOWN = new Set(L.filter((o) => o && typeof o.s === "string").map((o) => o.s.toLowerCase()));
        LAST_SIG = ""; soon();
      });
    } catch (_) {}
  }
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === "local" && ch.scoutSellers) load(); }); } catch (_) {}
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(soon, 30000);   // the once-a-minute resend while nothing changes
  load();
  // Load every show (Derek, 2026-12-15: "I have to scroll down manually a lot for all of them to render"). Whatnot's feed
  // pages add tiles as you scroll, so this does the scrolling he did by hand, nothing more: only on a Whatnot feed page
  // (whatnot.com/?feedId=..., the Pokémon Cards and Following pages), only while the tab is on screen (a hidden tab does not
  // load more tiles), a screen at a time, stops at the bottom when no new show comes, or the moment Derek
  // scrolls, clicks or types himself, then goes back to where the page was. It only scrolls: the requests are the ones
  // Whatnot's own page makes when you scroll.
  // First version did nothing live (Derek, same night: "don't think the scroll is working"), three reasons, from the saved page:
  // - Whatnot is one app: Browse > Pokémon Cards changes the address without loading a page, so a check made once when the
  //   script started (on the home page) never saw the feed. The address is now checked every 1.5 s.
  // - The tiles draw a few seconds after the page; a pass that found none at 2.5 s gave up for good. Now it waits for them.
  // - Below the last tile Whatnot draws grey placeholder tiles (`cursor-wait`) and loads more when those come into view.
  //   Jumping the last real tile to the bottom edge left them just off screen. Now it scrolls like a person: 90% of a screen
  //   every 0.7 s, so every placeholder passes through view; it stops after 4 steps at the bottom with no new show, or 80 steps.
  const FEED = () => location.hostname.replace(/^www\./, "") === "whatnot.com" && /[?&]feedId=/.test(location.search) && !here();
  let SC = null, SC_AT = 0, SC_URL = "", SC_HID = 0;   // SC_AT: last pass (tests)
  function scrollers(el) { const out = []; for (let p = el && el.parentElement; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 4) out.push(p); } return out; }
  function stopScroll(e) { if (SC && (!e || e.isTrusted)) SC.stop = true; }
  const links = () => document.querySelectorAll('a[href*="/live/"]');
  function autoScroll(why) {
    if (SC || !FEED() || document.hidden || !links().length) return false;
    SC_AT = Date.now(); SC_URL = location.href;
    const L0 = links(), boxes = scrollers(L0[L0.length - 1]), saved = [[null, window.scrollY], ...boxes.map((b) => [b, b.scrollTop])];
    SC = { stop: false, steps: 0, still: 0, n: read().length, why };
    const ev = ["wheel", "touchstart", "keydown", "mousedown"];
    ev.forEach((t) => window.addEventListener(t, stopScroll, { capture: true, passive: true }));
    const done = () => {
      ev.forEach((t) => window.removeEventListener(t, stopScroll, { capture: true }));
      const byHand = SC.stop; SC = null; soon();
      if (!byHand) saved.forEach(([b, y]) => { if (b) b.scrollTop = y; else window.scrollTo(0, y); });   // back where it was; left alone if he took over
    };
    const atEnd = () => boxes.length ? boxes.every((b) => b.scrollTop + b.clientHeight >= b.scrollHeight - 2) : window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
    const step = () => {
      if (!SC || SC.stop || document.hidden || SC.steps >= 80 || !FEED()) return done();
      if (boxes.length) boxes.forEach((b) => { b.scrollTop += Math.round(b.clientHeight * 0.9); });
      else window.scrollBy(0, Math.round(window.innerHeight * 0.9));
      SC.steps++;
      setTimeout(() => {
        if (!SC) return;
        const n = read().length;
        if (n > SC.n) { SC.n = n; SC.still = 0; } else if (atEnd()) SC.still++;   // passing tiles already there is not "nothing new"
        if (SC.still >= 4) return done();
        step();
      }, 700);
    };
    step();
    return true;
  }
  // Runs once per feed page (address), and again when he comes back to the tab after 5+ min away.
  let BACK = false;
  setInterval(() => {
    if (SC || !FEED() || document.hidden) return;
    const fresh = location.href !== SC_URL;
    if ((fresh || BACK) && autoScroll(fresh ? "page" : "back")) BACK = false;
  }, 1500);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { SC_HID = SC_HID || Date.now(); return; }
    if (SC_HID && Date.now() - SC_HID > 5 * 60000) BACK = true;
    SC_HID = 0;
  });
  // Background refresh: a feed tab that is not on screen reloads itself once its tiles are 5+ min old, so ended shows go
  // and new ones come. Only feed pages (Pokémon Cards, Following), never a stream; never while it is on screen (you may
  // be reading it) or within 2 min of your own input there. A hidden tab draws only the first screen of tiles: the rest
  // load when you look at the tab (auto-scroll above). It is the same page load as pressing refresh.
  const LOADED = Date.now(); let INPUT_AT = 0;
  ["wheel", "touchstart", "keydown", "mousedown"].forEach((t) => window.addEventListener(t, (e) => { if (e.isTrusted) INPUT_AT = Date.now(); }, { capture: true, passive: true }));
  const REFRESH_MS = 5 * 60000;
  function refreshDue(now) { return FEED() && document.hidden && !SC && now - LOADED >= REFRESH_MS && now - INPUT_AT >= 2 * 60000; }
  setInterval(() => { if (refreshDue(Date.now())) location.reload(); }, 20000);
  window.__ccScoutRefreshDue = refreshDue;   // tests
  window.__ccScoutRead = read;   // tests
  window.__ccScoutAuto = { run: (w) => autoScroll(w || "test"), busy: () => !!SC };
})();

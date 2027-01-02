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
  // in this load, or its text changed since); CardComp dims a show not confirmed in 7 min and drops it after 20.
  const MAX = 240, BORN = Date.now();   // most rooms read off one page; when this page's script started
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
      if (shows.length >= MAX) break;
    }
    return shows;
  }
  function send(whole, then) {   // whole: a refresh just reached the end. Only that one read says so: pressing Back redraws the first screen only
    const shows = read(), sig = JSON.stringify(shows.map((x) => [x.id, x.at]));
    // a changed list now; the same list once a minute, so "last checked" stays true while the page sits open
    if (sig === LAST_SIG && Date.now() - LAST_AT < 60000) return;
    if (!shows.length && !LAST_SIG) return;   // a page that never showed a show says nothing
    LAST_SIG = sig; LAST_AT = Date.now();
    try { chrome.runtime.sendMessage({ type: "cardcomp-scout-live", page: location.pathname.slice(0, 80), shows, fullAt: whole ? Date.now() : 0 }, () => { void chrome.runtime.lastError; if (then) then(); }); } catch (_) {}   // extension reloaded: orphaned copy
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
  // Load every show, on Derek's tap only ("Refresh" in Live now; 2027-01-01). Whatnot's feed pages add tiles as you scroll,
  // so this does the scrolling he did by hand: only on a feed page (whatnot.com/?feedId=..., the Pokémon Cards and Following
  // pages), only when scout-bg.js says this tab is the one he asked to refresh, only while the tab is on screen (a hidden tab
  // loads no more tiles), a screen at a time, and it stops at the bottom or the moment he scrolls, clicks or types himself.
  // Until then the page scrolled and reloaded itself (Dec 15). That is gone: Whatnot's terms bar automated use, and the
  // background reload was the bug too: a hidden tab draws only the first screen, and that short read replaced the whole list.
  // First version did nothing live (Derek, same night: "don't think the scroll is working"), three reasons, from the saved page:
  // - Whatnot is one app: Browse > Pokémon Cards changes the address without loading a page, so a check made once when the
  //   script started (on the home page) never saw the feed. A refresh now loads the page anew.
  // - The tiles draw a few seconds after the page; a pass that found none at 2.5 s gave up for good. Now it waits for them.
  // - Below the last tile Whatnot draws grey placeholder tiles (`cursor-wait`) and loads more when those come into view.
  //   Jumping the last real tile to the bottom edge left them just off screen. Now it scrolls like a person: 90% of a screen
  //   every 0.7 s, so every placeholder passes through view; it stops after 4 steps at the bottom with no new show, or 80 steps.
  const FEED = () => location.hostname.replace(/^www\./, "") === "whatnot.com" && /[?&]feedId=/.test(location.search) && !here();
  let SC = null;
  function scrollers(el) { const out = []; for (let p = el && el.parentElement; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 4) out.push(p); } return out; }
  function stopScroll(e) { if (SC && (!e || e.isTrusted)) SC.stop = true; }
  const links = () => document.querySelectorAll('a[href*="/live/"]');
  function autoScroll(why, then) {
    if (SC || !FEED() || document.hidden || !links().length) return false;
    const L0 = links(), boxes = scrollers(L0[L0.length - 1]), saved = [[null, window.scrollY], ...boxes.map((b) => [b, b.scrollTop])];
    SC = { stop: false, steps: 0, still: 0, n: read().length, why };
    const ev = ["wheel", "touchstart", "keydown", "mousedown"];
    ev.forEach((t) => window.addEventListener(t, stopScroll, { capture: true, passive: true }));
    const done = () => {
      ev.forEach((t) => window.removeEventListener(t, stopScroll, { capture: true }));
      const byHand = SC.stop, end = !byHand && SC.still >= 4; SC = null;
      LAST_SIG = ""; LAST_AT = 0; send(end && read().length < MAX, then && (() => then(byHand, end)));   // "done" only once the list is stored   // now, before the tab goes back behind the stream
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
  // A feed page that just loaded asks once whether this is the refresh he tapped; any other load does nothing.
  function done(byHand, end) { try { chrome.runtime.sendMessage({ type: "cardcomp-scout-done", byHand: !!byHand, full: !!end }, () => chrome.runtime.lastError); } catch (_) {} }
  function asked() {
    let n = 0;   // the tiles draw a few seconds after the page: wait up to 20 s for them
    const wait = () => { if (links().length) { if (!autoScroll("refresh", done)) done(false, false); } else if (++n < 40) setTimeout(wait, 500); else done(false, false); };
    wait();
  }
  function ask(left) {
    if (!FEED()) return;
    try { chrome.runtime.sendMessage({ type: "cardcomp-scout-mine", born: BORN }, (r) => { if (chrome.runtime.lastError) return; if (r && r.scroll) asked(); else if (left) setTimeout(() => ask(left - 1), 1000); }); } catch (_) {}
  }
  ask(2);   // again 1 and 2 s later: a tab the refresh just opened can be here before the extension noted it
  window.__ccScoutRead = read;   // tests
  window.__ccScoutAuto = { run: (w) => autoScroll(w || "test", done), busy: () => !!SC };
})();

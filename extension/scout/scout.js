// SCOUT: good streamers on Whatnot (Derek, 2026-12-15: "when a good streamer for me, as in I get a great hourly rate, is
// streaming, the extension highlights it for me in the browser or whatever is safe").
// The list comes from CardComp (index.html scoutList: your net per hour sourcing in each seller's streams, from the
// auction log) through scout-bg.js into chrome.storage.local "scoutSellers". This script only marks Whatnot pages Derek
// already has open: it fetches nothing, opens nothing, clicks nothing.
// Whatnot's browse markup is undocumented, so a show is found by its link (/live/<id>) and its seller by a /user/<name>
// link or a text line that is exactly the username, inside the smallest box holding that one show. The mark is CSS
// only (a data attribute on the show's box and an ::after label), so nothing is inserted into Whatnot's own DOM tree;
// the one added element is the summary pill, appended to <body>.
(() => {
  if (window.top !== window || window.__ccScout) return;
  window.__ccScout = true;
  const ATTR = "data-ccscout", REL = "data-ccscout-rel";
  let MAP = new Map(), BASE = null, T = 0, PILL_OFF = false;

  const style = document.createElement("style");
  style.id = "ccscout-style";
  style.textContent = `
[${ATTR}]{outline:3px solid #2fa46a !important;outline-offset:-3px;border-radius:10px}
[${ATTR}][data-ccscout-tier="great"]{outline-color:#e0a91b !important}
[${REL}]{position:relative !important}
[${ATTR}]::after{content:attr(${ATTR});position:absolute;left:6px;bottom:6px;z-index:5;pointer-events:none;
  font:700 11.5px/1.2 system-ui,sans-serif;color:#0d1014;background:#2fa46a;padding:3px 7px;border-radius:7px;white-space:nowrap;
  max-width:calc(100% - 12px);overflow:hidden;text-overflow:ellipsis}
[${ATTR}][data-ccscout-tier="great"]::after{background:#e0a91b}
#ccscout-pill{position:fixed;top:72px;right:14px;z-index:2147483000;max-width:300px;background:#14181d;color:#e8ecf1;
  border:2px solid #2fa46a;border-radius:12px;padding:9px 30px 9px 12px;font:13px/1.35 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35)}
#ccscout-pill b{color:#fff}
#ccscout-pill button.n{all:unset;cursor:pointer;display:block;margin-top:4px;color:#7fd1a5}
#ccscout-pill button.n:hover{text-decoration:underline}
#ccscout-pill button.x{all:unset;cursor:pointer;position:absolute;top:6px;right:9px;color:#9aa4b1;font-size:15px}`;
  (document.head || document.documentElement).appendChild(style);

  const liveId = (href) => ((href || "").match(/\/live\/([A-Za-z0-9-]{6,})/) || [])[1] || "";
  const userOf = (href) => (((href || "").match(/\/user\/([A-Za-z0-9_.-]{2,40})/) || [])[1] || "").toLowerCase();
  const here = () => liveId(location.pathname);
  const label = (o) => `CardComp ${o.hr >= 0 ? "+" : "−"}$${Math.abs(o.hr)}/hr · ${o.wins || 0} won`;
  const ago = (t) => { if (!(t > 0)) return ""; const d = Math.round((Date.now() - t) / 86400000); return d <= 0 ? "today" : d === 1 ? "yesterday" : d + " days ago"; };
  const hover = (o) => `CardComp: your net per hour sourcing in ${o.s}'s streams is $${o.hr} (${o.wins || 0} wins, ${Math.round((o.min || 0) / 6) / 10} h sourcing` +
    `${o.sell != null ? `, lots there sell at ${o.sell}% of market` : ""}${o.last ? `, last seen ${ago(o.last)}` : ""}). ` +
    `Marked when at or above your overall $${BASE != null ? BASE : "?"}/hr; gold from 1.5x.`;

  // The box that holds one show: climb from the /live/ link while the parent still holds only that show.
  function tileOf(a, id) {
    let el = a;
    for (let i = 0; i < 5 && el.parentElement && el.parentElement !== document.body; i++) {
      const p = el.parentElement, ids = new Set([...p.querySelectorAll('a[href*="/live/"]')].map((x) => liveId(x.getAttribute("href"))).filter(Boolean));
      if (ids.size !== 1 || !ids.has(id)) break;
      el = p;
    }
    return el;
  }
  function sellerIn(tile) {
    for (const u of tile.querySelectorAll('a[href*="/user/"]')) { const n = userOf(u.getAttribute("href")); if (MAP.has(n)) return MAP.get(n); }
    const w = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(), k = 0; t && k < 200; t = w.nextNode(), k++) {
      const s = (t.nodeValue || "").trim().replace(/^@/, "").toLowerCase();
      if (s.length >= 2 && s.length <= 40 && MAP.has(s)) return MAP.get(s);
    }
    return null;
  }
  function clear() {
    document.querySelectorAll(`[${ATTR}]`).forEach((el) => { el.removeAttribute(ATTR); el.removeAttribute("data-ccscout-tier"); el.removeAttribute(REL);
      if (el.dataset.ccscoutTitle === "1") { el.removeAttribute("title"); delete el.dataset.ccscoutTitle; } });
  }
  function mark(tile, o) {
    const lab = label(o);
    if (tile.getAttribute(ATTR) === lab && tile.getAttribute("data-ccscout-tier") === o.tier) return;
    tile.setAttribute(ATTR, lab); tile.setAttribute("data-ccscout-tier", o.tier);
    if (getComputedStyle(tile).position === "static") tile.setAttribute(REL, "");
    if (!tile.hasAttribute("title")) { tile.setAttribute("title", hover(o)); tile.dataset.ccscoutTitle = "1"; }
  }
  function paint() {
    if (!MAP.size) { clear(); pill([]); return; }
    const cur = here(), found = new Map(), done = new Set();
    for (const a of document.querySelectorAll('a[href*="/live/"]')) {
      const id = liveId(a.getAttribute("href")); if (!id || id === cur || done.has(id)) continue;
      const tile = tileOf(a, id), o = sellerIn(tile);
      if (!o) { if (tile.hasAttribute(ATTR)) { tile.removeAttribute(ATTR); tile.removeAttribute(REL); } continue; }
      done.add(id); mark(tile, o);
      if (!found.has(o.s)) found.set(o.s, { o, tile });
    }
    pill([...found.values()].sort((a, b) => b.o.hr - a.o.hr));
  }
  // Summary pill on browse pages (not inside a stream, where it could cover Whatnot's controls). ✕ hides it for this page.
  function pill(items) {
    let el = document.getElementById("ccscout-pill");
    if (PILL_OFF || here() || !items.length) { if (el) el.remove(); return; }
    const sig = items.map((x) => x.o.s + x.o.hr).join("|");
    if (el && el.dataset.sig === sig) { el._items = items; return; }
    if (!el) { el = document.createElement("div"); el.id = "ccscout-pill"; document.body.appendChild(el); }
    el.dataset.sig = sig; el._items = items; el.textContent = "";
    const head = document.createElement("div");
    const b = document.createElement("b"); b.textContent = `${items.length} of your good streamer${items.length === 1 ? " is" : "s are"} live here`;
    head.appendChild(b); el.appendChild(head);
    items.slice(0, 6).forEach((x, i) => {
      const n = document.createElement("button"); n.className = "n"; n.dataset.i = String(i);
      n.textContent = `${x.o.tier === "great" ? "★ " : ""}${x.o.s} · $${x.o.hr}/hr`; n.title = hover(x.o); el.appendChild(n);
    });
    const close = document.createElement("button"); close.className = "x"; close.textContent = "✕"; close.title = "hide for this page"; el.appendChild(close);
  }
  document.addEventListener("click", (e) => {
    const el = document.getElementById("ccscout-pill"); if (!el || !el.contains(e.target)) return;
    const btn = e.target.closest("button"); if (!btn) return;
    e.preventDefault(); e.stopPropagation();
    if (btn.classList.contains("x")) { PILL_OFF = true; el.remove(); return; }
    const x = (el._items || [])[+btn.dataset.i];
    if (x && x.tile && x.tile.isConnected) x.tile.scrollIntoView({ behavior: "smooth", block: "center" });
  }, true);

  // at most once a second: a stream page changes all the time (chat, timer), so a debounce would never settle
  const soon = () => { if (!T) T = setTimeout(() => { T = 0; paint(); }, 1000); };
  function load() {
    try {
      chrome.storage.local.get("scoutSellers", (r) => {
        const v = r && r.scoutSellers, L = (v && Array.isArray(v.list)) ? v.list : [];
        MAP = new Map(L.filter((o) => o && typeof o.s === "string").map((o) => [o.s.toLowerCase(), o]));
        BASE = v && v.base != null ? v.base : null;
        clear(); paint();
      });
    } catch (_) {}   // extension reloaded: this copy is orphaned
  }
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === "local" && ch.scoutSellers) load(); }); } catch (_) {}
  let lastPath = location.pathname;
  new MutationObserver(() => { if (location.pathname !== lastPath) { lastPath = location.pathname; PILL_OFF = false; } soon(); })
    .observe(document.documentElement, { childList: true, subtree: true });
  load();
  window.__ccScoutPaint = paint;   // tests
})();

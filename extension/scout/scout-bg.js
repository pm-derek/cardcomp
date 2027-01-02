// SCOUT: "Live now" (Derek, 2026-12-15). Two stores in chrome.storage.local, both read-only toward Whatnot:
// - scoutSellers: sellers CardComp knows from the auction log, with Derek's stats there (index.html scoutList). scout.js
//   uses the names to recognise a seller on a show tile; CardComp ranks with the stats.
// - scoutLive: the live shows scout.js last read off the Whatnot pages Derek has open, per page, with when it was read.
//   CardComp asks for it (cardcomp-scout-live-get) and draws the "Live now" list with a link straight into each stream.
// Nothing here fetches Whatnot. A tab is brought forward, reloaded or opened only on Derek's tap on Refresh (scoutRefresh). Everything stored is checked field by field: it comes from a web page and
// ends up drawn in CardComp. A show's link is always rebuilt from its id, never taken from the page.
const SCOUT_NAME = /^[A-Za-z0-9_.-]{2,40}$/, SCOUT_ID = /^[A-Za-z0-9-]{6,64}$/;
const SCOUT_KEEP_MS = 20 * 60000;   // a show not seen again for 20 min is dropped (CardComp dims it after 7: it may have ended)
const SCOUT_PEND_MS = 120 * 1000;    // a refresh that has not finished by then is over
const SCOUT_LOAD_MS = 25 * 1000;    // the list page has not even started by then (error, login or bot-check page): over too
const scoutPoke = (shows) => { const L = (Array.isArray(shows) ? shows : []).filter((s) => s && typeof s === "object"); return L.length > 0 && L.filter((s) => /pok[eé]mon/i.test(s.cat || "")).length * 2 > L.length; };   // mostly Pokémon = his Pokémon list, not Following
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
  for (const o of (Array.isArray(shows) ? shows : []).slice(0, 240)) {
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
function scoutLiveView(v, now) {   // every show seen in the last 20 min, newest read first, one row per show
  const pages = (v && v.pages) || {}, by = new Map();
  let checked = 0, full = 0;
  for (const p of Object.values(pages)) {
    if (!p) continue;
    if (now - (p.fullAt || 0) <= SCOUT_KEEP_MS) full = Math.max(full, p.fullAt || 0);
    for (const s of p.shows || []) {
      const seen = Math.min(s.at || 0, p.at);   // when its page last drew it (older scout.js sends none: not shown)
      if (now - seen > SCOUT_KEEP_MS) continue;
      checked = Math.max(checked, seen);   // the age on screen is the tiles' own, not the page's once-a-minute hello
      const o = by.get(s.id); if (!o || o.seen < seen) by.set(s.id, Object.assign({}, s, { seen, url: "https://www.whatnot.com/live/" + s.id }));
    }
  }
  return { checkedAt: checked || null, fullAt: full || null, canRefresh: true, shows: [...by.values()].sort((a, b) => b.seen - a.seen) };
}
// One page's read into the store. A whole read (fullAt: a refresh reached the end) is that tab's list. A part read (the page just
// opened, or he walked from the list into a stream in the same tab) never throws a whole one away: its shows are added on top.
function scoutMerge(pages0, tabId, page, shows, fullAt, now) {
  const key = tabId + " " + page, out = {};
  for (const [k, p] of Object.entries(pages0 || {})) {
    if (!p || now - Math.max(p.at, p.fullAt || 0) > SCOUT_KEEP_MS && !(p.shows || []).some((s) => now - (s.at || 0) <= SCOUT_KEEP_MS)) continue;
    if (k.split(" ")[0] !== String(tabId) || (!fullAt && p.fullAt && k !== key)) out[k] = p;
  }
  const old = (pages0 || {})[key];
  if (!fullAt && old && old.fullAt && now - old.fullAt <= SCOUT_KEEP_MS) {
    const have = new Set(shows.map((s) => s.id));
    shows = shows.concat((old.shows || []).filter((s) => !have.has(s.id) && now - (s.at || 0) <= SCOUT_KEEP_MS)).slice(0, 240);
    fullAt = old.fullAt;
  }
  out[key] = { at: now, shows, fullAt: fullAt || 0 };
  return out;
}
// Refresh (Derek, 2027-01-01, chose "refreshes only on your tap"): bring his Whatnot list tab forward, load it anew, let scout.js
// scroll it to the end, then put the tab he was on back. No list tab open: the last list page he used is opened. Only from
// CardComp, one at a time; a page can never start it.
const scoutFeedUrl = (u) => { try { const x = new URL(u); return x.protocol === "https:" && /^(www\.)?whatnot\.com$/.test(x.hostname) && !/^\/live\//.test(x.pathname) && /[?&]feedId=/.test(x.search) ? x.href : ""; } catch (_) { return ""; } };
async function scoutRefresh(win) {
  const now = Date.now(), pend = (await chrome.storage.session.get("scoutPend")).scoutPend;
  if (pend && now - pend.at < SCOUT_PEND_MS) return { ok: true, busy: true };
  const st = await chrome.storage.local.get(["scoutLive", "scoutFeed"]), pages = (st.scoutLive && st.scoutLive.pages) || {};
  const url = scoutFeedUrl(st.scoutFeed);
  const size = (t) => scoutFeedUrl(t.url) === url ? 1e6 : Math.max(0, ...Object.entries(pages).filter(([k, p]) => k.split(" ")[0] === String(t.id) && p && scoutPoke(p.shows)).map(([, p]) => p.shows.length));
  const feeds = (await chrome.tabs.query({ url: "https://*.whatnot.com/*" })).filter((t) => scoutFeedUrl(t.url));
  feeds.sort((a, b) => size(b) - size(a) || (b.lastAccessed || 0) - (a.lastAccessed || 0));   // the Pokémon list before Following
  const t = feeds[0] && (size(feeds[0]) || !url) ? feeds[0] : null;   // only Following is open but the Pokémon list is known: open that
  if (!t && !url) return { ok: false, need: "page" };
  // a new list tab goes beside his stream: in CardComp's own window CardComp would pair with the list instead of the stream (QA)
  const live = t ? null : (await chrome.tabs.query({ url: "https://*.whatnot.com/*" })).filter((x) => /\/live\//.test(x.url || "")).sort((a, b) => ((b.windowId === win) - (a.windowId === win)) || (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
  const target = t ? t.windowId : live ? live.windowId : win, act = await chrome.tabs.query(Object.assign({ active: true }, target != null ? { windowId: target } : { lastFocusedWindow: true }));
  const note = { at: now, prev: act[0] ? act[0].id : null, win: target != null ? target : null, from: win != null ? win : null };
  if (t) {
    await chrome.storage.session.set({ scoutPend: Object.assign(note, { tab: t.id }) });
    await chrome.tabs.update(t.id, { active: true });
    if (win != null && t.windowId !== win) await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
    await chrome.tabs.reload(t.id);
  } else {
    const nt = await chrome.tabs.create(Object.assign({ url, active: true }, target != null ? { windowId: target } : {}));
    await chrome.storage.session.set({ scoutPend: Object.assign(note, { tab: nt.id }) });
    if (win != null && target !== win) await chrome.windows.update(target, { focused: true }).catch(() => {});
  }
  return { ok: true };
}
async function scoutDone(tab, byHand, how) {   // how: full, part, other (not the Pokémon list), hand, fail. CardComp says what it means
  const p = (await chrome.storage.session.get("scoutPend")).scoutPend;
  if (!p || p.tab !== tab.id) return;
  await chrome.storage.session.remove("scoutPend");
  await chrome.storage.session.set({ scoutLast: { at: Date.now(), how: byHand ? "hand" : how || "fail" } });
  if (byHand) return;   // he took over: leave him there
  const t = await chrome.tabs.get(p.tab).catch(() => null);
  if (!t || !t.active) return;   // he moved on by himself
  if (p.prev != null && p.prev !== p.tab) await chrome.tabs.update(p.prev, { active: true }).catch(() => {});
  if (p.from != null && p.win != null && p.from !== p.win) await chrome.windows.update(p.from, { focused: true }).catch(() => {});
}
// Is a refresh running, and how did the last one end? CardComp asks every 2.5 s while it waits. One that got stuck is ended here, so
// his stream always comes back.
async function scoutState() {
  const s = await chrome.storage.session.get(["scoutPend", "scoutLast"]), p = s.scoutPend, age = p ? Date.now() - p.at : 0;
  if (p && (age > SCOUT_PEND_MS || (!p.told && age > SCOUT_LOAD_MS))) { await scoutDone({ id: p.tab }, false, "fail"); return scoutState(); }
  return { busy: !!p, last: s.scoutLast || null };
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
    const page = (typeof msg.page === "string" ? msg.page : "/").slice(0, 80), now = Date.now(), tabId = sender.tab.id != null ? sender.tab.id : "?";
    const fullAt = scoutNum(msg.fullAt), full = fullAt > 0 && fullAt <= now && scoutPoke(msg.shows) ? fullAt : 0, feed = scoutFeedUrl(sender.tab.url || sender.url);
    chrome.storage.local.get("scoutLive", (r) => {
      const v = (r && r.scoutLive) || { pages: {} }, set = { scoutLive: { pages: scoutMerge(v.pages, tabId, page, scoutShows(msg.shows), full, now) } };
      if (feed && scoutPoke(msg.shows) && msg.shows.length >= 5) set.scoutFeed = feed;   // where Refresh goes when no list tab is open
      chrome.storage.local.set(set, () => reply({ ok: true }));
    });
    return true;
  }
  if (msg.type === "cardcomp-scout-refresh") {
    if (scoutFromWhatnot(sender)) { reply({ ok: false }); return true; }
    scoutRefresh(msg.win != null ? msg.win : sender && sender.tab ? sender.tab.windowId : null).then(reply, (e) => reply({ ok: false, why: String(e && e.message || e).slice(0, 120) }));
    return true;
  }
  if (msg.type === "cardcomp-scout-mine") {   // a feed page just loaded: is this the refresh he tapped? Said yes once, and only to a page born after the tap (the old one can still ask as it unloads).
    if (!scoutFromWhatnot(sender)) { reply({ scroll: false }); return true; }
    chrome.storage.session.get("scoutPend").then((r) => { const p = r.scoutPend, mine = !!(p && p.tab === sender.tab.id && !p.told && msg.born >= p.at && Date.now() - p.at < SCOUT_PEND_MS);
      if (mine) chrome.storage.session.set({ scoutPend: Object.assign(p, { told: true }) }).then(() => reply({ scroll: true })); else reply({ scroll: false }); }, () => reply({ scroll: false }));
    return true;
  }
  if (msg.type === "cardcomp-scout-done") {
    if (!scoutFromWhatnot(sender)) { reply({ ok: false }); return true; }
    chrome.storage.local.get("scoutLive", (r) => { const pg = Object.entries((r && r.scoutLive && r.scoutLive.pages) || {}).filter(([k]) => k.split(" ")[0] === String(sender.tab.id)).map(([, p]) => p);
    scoutDone(sender.tab, !!msg.byHand, !pg.length ? "fail" : !msg.full ? "part" : pg.some((p) => p.fullAt) ? "full" : "other").then(() => reply({ ok: true }), () => reply({ ok: false })); });
    return true;
  }
  if (msg.type === "cardcomp-scout-live-get") {   // CardComp's "Live now" list
    const go = (st) => chrome.storage.local.get(["scoutLive"], (r) => reply(Object.assign({ ok: true, now: Date.now() }, scoutLiveView(r && r.scoutLive, Date.now()), st)));
    if (chrome.storage.session) scoutState().then(go, () => go({})); else go({});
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

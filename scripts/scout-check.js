#!/usr/bin/env node
// Checks for Live now + weak room (SCOUT). Made-up sellers, shows and lots, no network.
//   node scripts/scout-check.js
// 1. The app (headless Chromium): scoutList keeps every seller with 5+ lots and your numbers there (a rate only with 30+ min
//    and 5+ priced wins); scoutPush posts it once the extension is there; scoreShow ranks a tile ($1 starts, singles,
//    viewers, your history, $25+ share), new and known sellers in one list, and skips breaks / spins / packs; the Live now box lists the shows from the
//    extension's reply best first with a link straight into each stream, leaves out the stream you are in and groups the
//    skipped ones; scoutWeak flags a stream under $10/hr after 15 active min, or one with few $25+ cards; the strip shows the tag.
// 2. scout-bg.js: the seller list and every show are checked field by field; shows only from a Whatnot tab; a short read never
//    replaces a whole one; old shows and closed tabs drop out; the link is rebuilt from the id. Refresh: only from CardComp, his
//    list tab forward, then his stream back.
// 3. scout.js on a mock Whatnot browse page: reads each show (id, seller by /user/ link or by a known name, title,
//    viewers), skips the stream you are in, changes nothing on the page.
const fs = require("fs"), path = require("path"), http = require("http"), vm = require("vm");
let chromium; try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const ROOT = path.resolve(__dirname, "..");
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "  ok   " : "  FAIL ") + msg); if (!cond) fails++; };

const MOCK = `<!doctype html><html><head><title>Whatnot</title></head><body><div id="root">
<div class="grid">
  <div class="card"><a href="/live/aaaaaaaa-1111"><img alt=""><div class="t">$1 START SINGLES all night</div></a><a href="/user/GoodSeller"><span>GoodSeller</span></a><span>64 watching</span></div>
  <div class="card"><a href="/live/bbbbbbbb-2222"><div class="t">Vintage singles</div><div class="u">okseller</div></a><span>11 watching</span></div>
  <div class="card"><a href="/live/cccccccc-3333"><div class="t">Breaks all night</div></a><a href="/user/someoneelse">someoneelse</a><span>Live · 30</span></div>
  <div class="card"><a href="/live/dddddddd-4444"><div class="t">stranger with no link</div><div>unknownname</div></a><span>Live · 7</span></div>
  <div class="card"><a href="/live/ffffffff-6666"><span>novatcg</span><span>Today 5:45 PM</span><span>470</span><span>FREE BOOSTER BOXES</span><span>Pokémon Cards</span><span>•</span><span>$1 Starts</span></a><a href="/user/novatcg">novatcg</a></div>
  <div class="card"><a href="/live/eeeeeeee-5555"><img alt="edctcg"><span>edctcg</span><span>Live · 444</span><span>PRIME TIME POKEMON AUCTION PARTY</span><span>Pokémon Cards</span><span>•</span><span>$1 Starts, Pokemon 151, Graded Cards</span></a><a href="/user/edctcg">edctcg</a></div>
</div></div></body></html>`;

function serve() {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    if (u === "/browse" || u.startsWith("/live/")) { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(MOCK); }
    const p = path.join(ROOT, u.replace(/^\/+/, "") || "index.html");
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    const ct = p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8";
    res.writeHead(200, { "content-type": ct }); fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, base: "http://127.0.0.1:" + srv.address().port })));
}

// One seller's sitting: n lots 90 s apart from t0, each with an action, wins every 3rd lot at price f on a card whose
// net proceeds are np (market m).
function sitting(s, t0, n, f, m, np) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    const at = t0 + i * 90000, me = i % 3 === 0;
    rows.push({ s, at, st: at - 60000, ac: at - 5000, f: me ? f : 3, w: me ? "me" : "other", me, n: "Card " + i, c: "NM", lab: "tap", m, np, k: `${s}|${at - 60000}|${at}` });
  }
  return rows;
}

async function appChecks(browser, base) {
  console.log("1. the app");
  const page = await browser.newPage();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
  const day = 86400000, t = Date.now() - 3 * day;
  const lots = [].concat(
    sitting("bigwin", t, 40, 6, 30, 26),            // 13 wins, cards $30: good rate, all $25+
    sitting("thin", t + day / 2, 40, 16, 20, 17),   // ~$1 a win
    sitting("short", t + day, 8, 4, 20, 17),        // 12 min only
    sitting("tiny", t + 1.2 * day, 3, 4, 20, 17));  // 3 lots: not listed
  await page.addInitScript((rows) => { localStorage.setItem("cardcomp_lots", JSON.stringify(rows)); window.__posts = [];
    const pm = window.postMessage.bind(window); window.postMessage = (m, o) => { if (m && /^cardcomp-scout/.test(m.type || "")) window.__posts.push(m); return pm(m, o); }; }, lots);
  await page.goto(base + "/index.html");
  await page.waitForFunction(() => typeof scoutList === "function" && typeof viewLots === "function" && window.__ready, null, { timeout: 90000 });
  const L = await page.evaluate(() => scoutList());
  const by = Object.fromEntries(L.list.map((o) => [o.s, o]));
  ok(by.bigwin && by.bigwin.hr > 0 && by.bigwin.hi === by.bigwin.lab && by.bigwin.lab > 0, `bigwin listed with a rate, every read card $25+ (${JSON.stringify(by.bigwin)})`);
  ok(by.thin && by.short && !by.tiny, "every seller with 5+ lots is listed (3 lots is not)");
  ok(by.short.hr === null, "under 30 min sourcing: no rate");
  ok(L.list[0].s === "bigwin" && L.base >= 10, `best rate first, base $${L.base}/hr, never under $10`);
  await page.evaluate(() => { WN_EXT = true; scoutPush(true); });
  let posts = await page.evaluate(() => window.__posts.filter((m) => m.type === "cardcomp-scout-sellers"));
  ok(posts.length === 1 && posts[0].list.length === L.list.length, "scoutPush posts the list to the extension");
  await page.evaluate(() => scoutPush());
  ok((await page.evaluate(() => window.__posts.filter((m) => m.type === "cardcomp-scout-sellers").length)) === 1, "a second push within 10 min waits");

  const sc = await page.evaluate(() => { const st = scoutStats(), b = SCOUT_BASE;
    return { one: scoreShow({ title: "$1 START SINGLES", viewers: 25, s: "bigwin" }, st, b), two: scoreShow({ title: "$2 starts", viewers: 6, s: "thin" }, st, b),
      brk: scoreShow({ title: "PSA slab spins + breaks", viewers: 80 }, st, b), mix: scoreShow({ title: "$1 singles + packs", viewers: 20 }, st, b),
      pk: scoreShow({ title: "Booster packs ripped live", viewers: 20 }, st, b),
      free: scoreShow({ title: "ALL GAS NO BRAKES | SUDDEN ☠️ FREE 151 PACKS", tags: "$1 Starts, Sudden Death, Vintage", viewers: 289 }, st, b),
      tagg: scoreShow({ title: "PRIME TIME POKEMON AUCTION PARTY", tags: "$1 Starts, Pokemon 151, Graded Cards", viewers: 444 }, st, b),
      tw: scoreShow({ title: "🔥$2 STARTS ALL DAY🔥", tags: "$1 Starts", viewers: 40 }, st, b), nw: scoreShow({ title: "Pokemon", viewers: null, s: "nobody" }, st, b),
      big: scoreShow({ title: "$1 Rapid Fire SD Singles", viewers: 283, s: "nobody" }, st, b), small: scoreShow({ title: "$1 Rapid Fire SD Singles", viewers: 18, s: "nobody" }, st, b),
      tiny: scoreShow({ title: "$1 singles", viewers: 2, s: "nobody" }, st, b), zh: scoreShow({ title: "$2 start CHN&JPN single card show", viewers: 47, s: "domvault_card" }, st, b) }; });
  ok(sc.one.sc >= 5 && !sc.one.skip && sc.one.why.some(([w, c]) => /^margin \d+% on \d+ wins/.test(w) && c === "g") && sc.one.why.some(([w]) => /^\+\$\d+\/hr over/.test(w)), `$1 singles, 25 watching, your good seller scores high (${sc.one.sc}: ${sc.one.why.map((x) => x[0]).join(" · ")})`);
  ok(sc.two.sc < sc.one.sc && sc.two.why.some(([w]) => w === "$2 starts"), `$2 starts with 6 watching scores lower (${sc.two.sc})`);
  ok(sc.brk.skip && sc.pk.skip, `breaks / spins and a packs show are skipped (${sc.brk.skip}, ${sc.pk.skip})`);
  ok(!sc.mix.skip, "\"$1 singles + packs\" is not skipped");
  ok(!sc.free.skip && sc.free.why[0][0] === "$1 starts", "free packs as a giveaway promo are not skipped; $1 from the tags");
  ok(!sc.tagg.skip, "\"Graded Cards\" in the seller's standing tags is not skipped");
  ok(sc.tw.why.some(([w]) => w === "$2 starts"), "the title's $2 wins over a $1 tag");
  ok(sc.nw.why.some(([w]) => w === "new to you"), "a seller not in your log says so");
  ok(sc.small.sc - sc.big.sc === 4 && sc.big.why.some(([w, c]) => /big room/.test(w) && c === "a"), `your rule: a 5-40 viewer room +2, a 200+ room -2 (18 watching ${sc.small.sc} vs 283 ${sc.big.sc})`);
  ok(sc.tiny.sc < sc.small.sc, "under 5 watching is marked down too");
  ok(sc.zh.zh && sc.zh.hr === null && sc.zh.hiP === null && sc.zh.why.some(([w]) => /Chinese-copy seller/.test(w)), "a Chinese-copy seller's $/hr (English prices) is left out");

  await page.evaluate(() => { LOT = { seller: "thin", title: "x" };
    window.postMessage({ type: "cardcomp-scout-live-get-ack", ok: true, checkedAt: Date.now() - 60000, shows: [
      { id: "pppppppp-0001", s: "someone", title: "$2 starts", viewers: 8 },
      { id: "pppppppp-0002", s: "bigwin", title: "$1 START SINGLES", viewers: 25 },
      { id: "pppppppp-0003", s: "breaker", title: "Breaks and spins", viewers: 200 },
      { id: "pppppppp-0004", s: "thin", title: "$1 singles (you are here)", viewers: 40 },
      { id: "pppppppp-0005", s: "jaysjewels", title: "$1 JEWELRY SHOW", cat: "Gold & Silver Jewelry", viewers: 419 },
      { id: "bad id <x>", s: "evil", title: "x" }] }, location.origin); });
  await page.waitForTimeout(200);
  const btn = await page.evaluate(() => { const b = $("#livebtn"); return { shown: getComputedStyle(b).display !== "none", txt: b.textContent }; });
  ok(btn.shown && /live/.test(btn.txt), `header button shows with the extension (${btn.txt})`);
  await page.click("#livebtn");
  await page.waitForTimeout(100);
  const box = await page.evaluate(() => ({ rows: [...document.querySelectorAll("#livebox .lvrow")].map((r) => ({ s: r.querySelector("b").textContent, href: r.querySelector("a.lvgo").href, skip: r.classList.contains("lvskip"), tgt: r.querySelector("a.lvgo").target })),
    text: $("#livebox").textContent }));
  ok(box.rows[0] && box.rows[0].s === "bigwin" && box.rows[0].href === "https://www.whatnot.com/live/pppppppp-0002" && box.rows[0].tgt === "_blank", `best show first, one tap into the stream (${box.rows.map((r) => r.s).join(", ")})`);
  ok(!box.rows.some((r) => r.s === "thin"), "the stream you are in is left out");
  ok(!box.rows.some((r) => r.s === "evil"), "a show with a bad id is dropped");
  ok(!box.rows.some((r) => r.s === "jaysjewels") && /1 other show left out \(not Pokémon/.test(box.text), "a show in another category (jewelry) is left out and counted");
  ok(box.rows.length === 3 && box.rows[2].s === "breaker" && box.rows[2].skip && /1 skipped/.test(box.text), "breaks and spins sit last, dimmed, under \"skipped\"");
  ok(!/Open Whatnot's Following/.test(box.text), "a fresh read gives no hint to open Whatnot");
  const cols = await page.evaluate(() => ({ head: [...document.querySelectorAll("#livebox .lvh[data-sort]")].map((b) => b.textContent.replace(" ▾", "")), on: ($("#livebox .lvh.on[data-sort]") || {}).textContent, kinds: [...document.querySelectorAll("#livebox .lvchip[data-kind]")].map((b) => b.textContent).join("|"),
    best: [...document.querySelectorAll("#livebox .lvrow.lvbest b")].map((b) => b.textContent), nums: [...document.querySelectorAll("#livebox .lvrow")][0].querySelectorAll(".lvnum").length }));
  ok(cols.head.join("|") === "fit|viewers|margin|$/hr|$25+" && cols.on === "fit ▾" && cols.nums === 4, `sortable column heads and four number columns (${cols.head.join(", ")})`);
  ok(cols.kinds === "All cards|Modern|Vintage|Japanese", `card filter chips (${cols.kinds})`);
  const grp = await page.evaluate(() => { const nr = [...document.querySelectorAll("#livebox .lvrow")].find((r) => r.querySelector("b").textContent === "someone");
    return { sec: [...document.querySelectorAll("#livebox .lvsec")].map((k) => k.textContent), newCell: nr && nr.querySelector(".lvnew") && nr.querySelector(".lvnew").textContent, newFit: nr && nr.querySelector(".lvfit").textContent }; });
  ok(!grp.sec.length, `one list, no Revisit / Try groups (${JSON.stringify(grp)})`);
  ok(grp.newCell === "new to you" && /try|ok|weak/.test(grp.newFit), `a new room spans the history columns with "new to you" (${grp.newCell}, ${grp.newFit})`);
  const mixd = await page.evaluate(() => { LIVE_SORT = "fit"; return liveSorted([{ s: "knownweak", known: true, sc: 1, viewers: 20 }, { s: "knownok", known: true, sc: 3, viewers: 20 }, { s: "newtry", known: false, sc: 4, viewers: 20 },
    { s: "knowntop", known: true, sc: 7, viewers: 20 }, { s: "newweak", known: false, sc: 0, viewers: 20 }]).map((x) => x.s).join(","); });
  ok(mixd === "knowntop,newtry,knownok,knownweak,newweak", `new and known sellers ranked together by badge (${mixd})`);
  const rfr = await page.evaluate(async () => { const keep = LIVE_NOW, now = Date.now(), sh = (id, s, min) => ({ id, s, title: "$1 SINGLES", viewers: 20, seen: now - min * 60000 }), txt = () => $("#livebox").textContent, r = {};
    const put = (o) => { LIVE_NOW = Object.assign({ at: now, can: true, fullAt: now - 60000, checkedAt: now - 60000, shows: [sh("rrrrrrrr-0001", "fresh", 1), sh("rrrrrrrr-0002", "aging", 9)] }, o); LIVE_BUSY = 0; LIVE_WHY = ""; LIVE_OPEN = true; paintLiveBox(); };
    const nag = () => ($("#livebox .lvwarn") || { textContent: "" }).textContent;
    put({}); r.whole = nag(); r.old = [...document.querySelectorAll("#livebox .lvold b")].map((b) => b.textContent).join(); r.tag = /9m old/.test(txt()); r.btn = !!$("#livebox [data-refresh]");
    put({ fullAt: 0 }); r.part = nag(); put({ checkedAt: now - 12 * 60000 }); r.stale = nag(); put({ checkedAt: 0, fullAt: 0, shows: [] }); r.none = nag(); put({ can: false }); r.noext = !$("#livebox [data-refresh]");
    put({}); $("#livebox [data-refresh]").click(); $("#livebox [data-refresh]").click(); liveRefresh(); r.posts = window.__posts.filter((m) => m.type === "cardcomp-scout-refresh").length; r.busy = $("#livebox [data-refresh]").disabled && $("#livebox [data-refresh]").textContent;
    const say = (o) => { window.postMessage(o, location.origin); return new Promise((f) => setTimeout(f, 60)); }, got = (o) => say(Object.assign({ type: "cardcomp-scout-live-get-ack", ok: true, canRefresh: true, checkedAt: Date.now(), shows: [sh("rrrrrrrr-0001", "fresh", 1)] }, o));
    await got({ busy: false }); r.early = liveBusy(); await say({ type: "cardcomp-scout-refresh-ack", ok: true }); LIVE_ACK -= 1000; await got({ busy: true }); r.still = liveBusy(); await got({ busy: false, last: { at: Date.now(), how: "full" } }); r.after = $("#livebox [data-refresh]").textContent; r.why = LIVE_WHY;
    LIVE_BUSY = Date.now(); LIVE_ACK = LIVE_BUSY - 1000; await got({ busy: false, last: { at: Date.now() + 1, how: "fail" } }); r.fail = nag();
    LIVE_NOW.fullAt = 0; LIVE_BUSY = Date.now(); window.postMessage({ type: "cardcomp-scout-refresh-ack", ok: false, need: "page" }, location.origin); await new Promise((f) => setTimeout(f, 100)); r.page = nag();
    LIVE_BUSY = 0; LIVE_WHY = ""; LIVE_NOW = keep; LIVE_OPEN = true; paintLiveBox(); return r; });
  ok(!rfr.whole && rfr.btn && rfr.old === "aging" && rfr.tag, `a whole fresh list says nothing; a room last seen 9 min ago is dimmed with its age (${rfr.old})`);
  ok(/Only part of the list/.test(rfr.part) && /12 minutes old/.test(rfr.stale) && /Nothing read/.test(rfr.none), `a part, old or empty list says so and points at Refresh (${rfr.part} / ${rfr.stale} / ${rfr.none})`);
  ok(rfr.noext, "an older extension without Refresh shows no button");
  ok(rfr.posts === 1 && rfr.busy === "reading…" && /Refresh/.test(rfr.after), `one tap asks once, then waits for the new read (${rfr.posts}, ${rfr.busy}, ${rfr.after})`);
  ok(rfr.early && rfr.still && !rfr.why && /Refresh did not work/.test(rfr.fail), `it waits until the extension says it is over, and says so when it failed (${JSON.stringify([rfr.early, rfr.still, rfr.why, rfr.fail])})`);
  ok(/Open Whatnot's Pokémon Cards page/.test(rfr.page), "no list page known: it says which page to open");
  ok(cols.best.join(",") === "bigwin", `the strong room stands out (${cols.best.join(",")})`);
  const srt = await page.evaluate(() => {
    const R = [{ s: "a", sc: 1, viewers: 300, hiP: 0.05, hr: null }, { s: "b", sc: 6, viewers: 40, hiP: 0.4, hr: 12 }, { s: "c", sc: 3, viewers: null, hiP: null, hr: 50 },
      { s: "d", sc: 9, viewers: 999, hiP: 0.9, hr: 99, skip: "breaks" }];
    const by = (k) => { LIVE_SORT = k; return liveSorted(R).map((x) => x.s).join(""); };
    const o = { fit: by("fit"), vw: by("vw"), hi: by("hi"), hr: by("hr") }; LIVE_SORT = "fit"; return o; });
  const srt2 = await page.evaluate(() => {
    const R = [{ s: "thin", sc: 1, mg: 0.9, mgS: 0.15, hr: 200, hrS: 40 }, { s: "deep", sc: 1, mg: 0.3, mgS: 0.28, hr: 60, hrS: 58 }];
    const by = (k) => { LIVE_SORT = k; return liveSorted(R).map((x) => x.s).join(","); }; const o = { mg: by("mg"), hr: by("hr") }; LIVE_SORT = "fit"; return o; });
  ok(srt2.mg === "deep,thin" && srt2.hr === "deep,thin", `margin and $/hr sort on the numbers pulled toward your average, so 2 lucky wins do not top 40 (${JSON.stringify(srt2)})`);
  const shr = await page.evaluate(() => { const st = new Map([["lucky", { s: "lucky", pw: 2, min: 20, mg: 1.5, mgS: 0.2, hr: null, hrS: 15, wins: 2, lab: 2, hi: 2, last: Date.now() }],
      ["solid", { s: "solid", pw: 30, min: 400, mg: 0.3, mgS: 0.29, hr: 45, hrS: 44, wins: 30, lab: 40, hi: 14, last: Date.now() }]]);
    const a = scoreShow({ title: "$1 singles", viewers: 20, s: "lucky" }, st, 20, 0.15), b = scoreShow({ title: "$1 singles", viewers: 20, s: "solid" }, st, 20, 0.15);
    return { a: a.sc, at: a.thin, aw: a.why.map((w) => w[0]).join(" · "), b: b.sc, bt: b.thin }; });
  ok(shr.at && !shr.bt && shr.b > shr.a && /thin data/.test(shr.aw), `a deep record outranks 2 lucky wins, which say "thin data" (${JSON.stringify(shr)})`);
  ok(srt.fit === "bcad" && srt.vw === "bacd" && srt.hi === "bacd" && srt.hr === "cbad", `each sort orders by its number, unknowns after, skipped last (${JSON.stringify(srt)})`);
  await page.click('#livebox .lvh[data-sort="vw"]');
  ok(await page.evaluate(() => localStorage.getItem("cardcomp_livesort") === "vw" && $("#livebox .lvh.on").textContent === "viewers ▴" && $("#livebox .lvh.on").parentNode.getAttribute("aria-sort") === "ascending"), "a tap on a column head sorts, marks it and is remembered");
  // toolbar: search, 5-40 viewers, not seen, clear, empty state, whole row opens the stream
  const tb = await page.evaluate(() => {
    LIVE_NOW = { at: Date.now(), checkedAt: Date.now(), shows: [
      { id: "tttttttt-0001", s: "tinyroom", title: "$1 MODERN SINGLES", viewers: 12 }, { id: "tttttttt-0002", s: "hugeroom", title: "$1 SINGLES", viewers: 300 },
      { id: "tttttttt-0003", s: "norsize", title: "VINTAGE NIGHT", viewers: null }] };
    localStorage.removeItem("cardcomp_live_seen"); VISITS.clear(); LIVE_SORT = "fit"; LIVE_KIND = "all"; LIVE_Q = ""; LIVE_SMALL = false; LIVE_UNSEEN = false; LIVE_OPEN = true; paintLiveBox();
    const names = () => [...document.querySelectorAll("#livebox .lvrow b")].map((b) => b.textContent).sort().join(",");
    const q = $("#livebox .lvq"); q.focus(); q.value = "modern"; q.dispatchEvent(new Event("input"));
    const searched = names(), keptFocus = document.activeElement === $("#livebox .lvq"), shown = $("#livebox .lvshown").textContent;
    $("#livebox [data-clear]").click(); const cleared = names();
    $("#livebox [data-small]").click(); const small = names(), smallSaved = localStorage.getItem("cardcomp_livesmall");
    const q2 = $("#livebox .lvq"); q2.value = "zzzz"; q2.dispatchEvent(new Event("input")); const empty = $("#livebox .lvempty") && $("#livebox .lvempty").textContent;
    $("#livebox .lvempty [data-clear]").click();
    scoutVisit({ seller: "tinyroom", url: "", lotStart: 1 }, Date.now() - 40 * 60e3); for (let i = 2; i < 12; i++) scoutVisit({ seller: "tinyroom", url: "", lotStart: i }, Date.now() - 40 * 60e3 + i * 60e3);
    paintLiveBox(); $("#livebox [data-unseen]").click(); const unseen = names();
    LIVE_UNSEEN = false; paintLiveBox();
    let opened = null; const wo = window.open; window.open = (u) => { opened = u; }; $("#livebox .lvrow .lvt").click(); window.open = wo;
    localStorage.removeItem("cardcomp_live_seen"); VISITS.clear(); LIVE_OPEN = false; paintLiveBox();
    return { searched, keptFocus, shown, cleared, small, smallSaved, empty, unseen, opened }; });
  ok(tb.searched === "tinyroom" && tb.keptFocus && /showing 1 of 3/.test(tb.shown), `search filters titles and keeps the cursor in the box (${tb.searched}; ${tb.shown})`);
  ok(tb.cleared === "hugeroom,norsize,tinyroom" && tb.small === "norsize,tinyroom" && tb.smallSaved === "1", `5-40 viewers drops the 300 room and keeps an unread size; clear brings all back (${tb.small})`);
  ok(/No live show matches/.test(tb.empty || ""), `nothing matching says so, with a way back (${tb.empty})`);
  ok(tb.unseen === "hugeroom,norsize", `"Not seen" hides streams you already looked at (${tb.unseen})`);
  ok(/^https:\/\/www\.whatnot\.com\/live\/tttttttt-000\d$/.test(tb.opened || ""), `tapping anywhere on a row opens its stream (${tb.opened})`);
  await page.evaluate(() => { LIVE_SMALL = false; localStorage.removeItem("cardcomp_livesmall"); });
  const mix = await page.evaluate(() => {
    const R = (n, la, y) => Array.from({ length: n }, (_, i) => ({ id: "zz-none-" + i, la, y }));
    const mo = scoutMix([].concat(R(8, "en", 2024), R(2, "en", 2003), [{ id: "", la: "en", y: 2024 }, { id: "zz-m", mu: 3, y: 2024 }, { id: "zz-z", zh: 1, la: "en", y: 2024 }]));
    return { mo, k: scoutKind(mo), few: scoutKind(scoutMix(R(9, "en", 2024))), jp: scoutKind(scoutMix([].concat(R(4, "jp", 2024), R(6, "en", 2024)))),
      mixed: scoutKind(scoutMix([].concat(R(5, "en", 2024), R(2, "en", 2003), R(3, "en", 2015)))),
      t: ["MODERN & VINTAGE $1 STARTS", "$1 MODERN SINGLES", "BUY MY 90s CHILDHOOD", "JAPANESE SINGLES", "$1 START SINGLES"].map(scoutTitleKind) }; });
  ok(mix.mo.join() === "8,2,0,10" && mix.k.kinds.join() === "modern" && Math.round(mix.k.p.vintage * 100) === 20, `a seller's cards by era from your log (cart lots, Chinese copies and rows with no card left out): ${JSON.stringify(mix.mo)}`);
  ok(mix.few.kinds === null && mix.few.n === 9, "under 10 cards read: can't tell (never a guess)");
  ok(mix.jp.kinds.join() === "modern,jp" && mix.mixed.kinds.length === 0, `several kinds can hold at once; none over its line is "mixed" (${mix.jp.kinds}, ${JSON.stringify(mix.mixed.kinds)})`);
  ok(mix.t.join("|") === "|modern|vintage|jp|", `a title is a hint only when it names one kind alone (${mix.t.join("|")})`);
  const flt = await page.evaluate(() => {
    const st = scoutStats(), put = (s, cm) => st.set(s, Object.assign({ s, pw: 20, min: 300, mg: 0.2, mgS: 0.2, hr: 30, hrS: 30, wins: 20, lab: 30, hi: 5, last: Date.now(), cm }));
    put("modernco", [40, 2, 1, 50]); put("oldco", [5, 30, 2, 50]); put("fewco", [3, 0, 0, 4]);
    LIVE_NOW = { at: Date.now(), checkedAt: Date.now(), shows: [
      { id: "kkkkkkkk-0001", s: "modernco", title: "$1 SINGLES", viewers: 20 }, { id: "kkkkkkkk-0002", s: "oldco", title: "$1 SINGLES", viewers: 20 },
      { id: "kkkkkkkk-0003", s: "fewco", title: "$1 SINGLES", viewers: 20 }, { id: "kkkkkkkk-0004", s: "newbie", title: "$1 MODERN SINGLES", viewers: 20 },
      { id: "kkkkkkkk-0005", s: "newbie2", title: "$1 SINGLES", viewers: 20 }] };
    LIVE_OPEN = true; LIVE_KIND = "all"; paintLiveBox();
    const names = () => [...document.querySelectorAll("#livebox .lvrow b")].map((b) => b.textContent).join(",");
    const all = names(), tagM = [...document.querySelectorAll("#livebox .lvrow")].find((r) => r.querySelector("b").textContent === "modernco").querySelector(".lvtags").textContent;
    $('#livebox .lvchip[data-kind="modern"]').click();
    const m = names(), secs = [...document.querySelectorAll("#livebox .lvsec")].map((x) => x.firstChild.textContent), txt = $("#livebox").textContent, saved = localStorage.getItem("cardcomp_livekind");
    $('#livebox .lvchip[data-kind="vintage"]').click(); const v = names();
    $('#livebox .lvchip[data-kind="all"]').click(); const back = names();
    return { all, tagM, m, secs, hid: /1 show hidden/.test(txt), saved, v, back }; });
  ok(/modern 80%/.test(flt.tagM), `each row says what its seller's cards were (${flt.tagM})`);
  ok(flt.m.split(",")[0] === "modernco" && !flt.m.includes("oldco") && flt.hid && flt.saved === "modern", `Modern: the seller your log says is modern, the old-cards seller hidden and counted (${flt.m})`);
  ok(/^modernco,newbie,/.test(flt.m) && flt.m.split(",").length === 4 && flt.secs.join("|") === "Modern: your log says so (1)|Title says modern (1)|Can't tell yet (2)", `title mentions get their own group after the log's, then the rest (${flt.m}; ${flt.secs.join(" | ")})`);
  ok(flt.v.split(",")[0] === "oldco" && !flt.v.includes("modernco") && flt.back.split(",").length === 5, `Vintage picks the other seller; All shows every show again (${flt.v})`);
  await page.evaluate(() => { LIVE_KIND = "all"; localStorage.removeItem("cardcomp_livekind"); LIVE_OPEN = false; paintLiveBox(); });
  // titles as a filter: "MODERN & VINTAGE" mentions both kinds
  const tsays = await page.evaluate(() => [scoutTitleSays("MODERN & VINTAGE $1 SINGLES").join("+"), scoutTitleSays("$1 SINGLES #76").join("+"), scoutTitleSays("JAPANESE SV chase").join("+")]);
  ok(tsays[0] === "modern+vintage" && tsays[1] === "" && tsays[2] === "modern+jp", `title mentions (${tsays.join(" | ")})`);
  // quick looks step aside for 30 min (Derek, 2027-01-01)
  const qv = await page.evaluate(() => {
    localStorage.removeItem("cardcomp_live_seen"); VISITS.clear(); LAST_TAP = null;
    const t0 = Date.now() - 10 * 60e3, lot = (s, id, n, t) => scoutVisit({ seller: s, url: "https://www.whatnot.com/live/" + id, lotStart: n }, t);
    lot("quickie", "kkkkkkkk-0011", 1, t0); lot("quickie", "kkkkkkkk-0011", 2, t0 + 60e3); lot("quickie", "kkkkkkkk-0011", 3, t0 + 120e3);   // 3 lots, left 8 min ago
    for (let i = 0; i < 12; i++) lot("stayer", "kkkkkkkk-0012", i, t0 - 40 * 60e3 + i * 60e3);   // 12 lots: a real sitting
    lot("bidder", "kkkkkkkk-0013", 1, t0); scoutVisitAct("bidder"); lot("bidder", "kkkkkkkk-0013", 2, t0 + 60e3);   // short, but bid
    lot("oldlook", "kkkkkkkk-0014", 1, Date.now() - 45 * 60e3);   // quick look 45 min ago: back
    lot("here", "kkkkkkkk-0015", 1, Date.now() - 60e3);   // still in it
    LIVE_NOW = { at: Date.now(), checkedAt: Date.now(), shows: ["quickie", "stayer", "bidder", "oldlook", "here", "fresh1"].map((s, i) => ({ id: "kkkkkkkk-00" + (21 + i), s, title: "$1 SINGLES", viewers: 20 })) };
    const R = liveRanked(), by = (s) => R.find((x) => x.s === s);
    LIVE_OPEN = true; LIVE_KIND = "all"; LIVE_SHOW_AWAY = false; paintLiveBox();
    const names = () => [...document.querySelectorAll("#livebox .lvrow b")].map((b) => b.textContent).join(","), txt = $("#livebox").textContent, shown = names();
    $("#livebox [data-away]").click(); const opened = names(), backTag = ([...document.querySelectorAll("#livebox .lvrow")].find((r) => r.querySelector("b").textContent === "quickie") || { textContent: "" }).textContent;
    const seenTag = ([...document.querySelectorAll("#livebox .lvrow")].find((r) => r.querySelector("b").textContent === "stayer") || { textContent: "" }).textContent;
    const btn = $("#livebtn").textContent;
    LIVE_SMALL = true; paintLiveBox(); const shownLine = $("#livebox .lvshown").textContent; LIVE_SMALL = false;
    LIVE_SHOW_AWAY = false; LIVE_OPEN = false; paintLiveBox();
    // a background tab keeps reporting: 2 min of quiet is still the same visit
    VISITS.clear(); localStorage.removeItem("cardcomp_live_seen"); const t1 = Date.now() - 20 * 60e3;
    for (let i = 0; i < 6; i++) scoutVisit({ seller: "bgtab", url: "", lotStart: i }, t1 + i * 2 * 60e3);
    const bg = scoutSeen().bgtab;
    return { q: by("quickie").away > 0 && by("quickie").away <= 22 * 60e3, st: !by("stayer").away && !!by("stayer").seen, bd: !by("bidder").away, ol: !by("oldlook").away && !!by("oldlook").seen,
      hr: !by("here").away, fr: !by("fresh1").seen, shown, opened, hdr: /6 live · 1 not seen yet/.test(txt), sec: /Looked at, back soon \(1\)/.test(txt), backTag, seenTag, btn, shownLine, bgLots: bg && bg.lots, bgQuick: bg && bg.quick }; });
  ok(qv.q && qv.st && qv.bd && qv.ol && qv.hr && qv.fr, `3 lots and gone steps aside about 30 min from leaving; a long sitting, a bid, an old look, the stream you are in and a new one stay (${JSON.stringify(qv).slice(0, 200)})`);
  ok(!qv.shown.includes("quickie") && qv.opened.includes("quickie") && /back in \d+m/.test(qv.backTag) && qv.hdr && qv.sec, `the quick look is folded into "back soon", one tap away, and the header counts what you have not seen (${qv.shown} / ${qv.opened})`);
  ok(/seen \d+ min ago/.test(qv.seenTag) && qv.shown.split(",").indexOf("fresh1") < qv.shown.split(",").indexOf("stayer"), `streams you have seen say so and sort after the ones you have not (${qv.shown})`);
  ok(/showing 5 of 5/.test(qv.shownLine), `"showing N of M" counts the same shows on both sides, not the ones folded into back soon (${qv.shownLine})`);
  ok(qv.bgLots === 6 && qv.bgQuick === false, `a tab in the background that keeps reporting is one long visit, not a quick look (${qv.bgLots} lots)`);
  // Next room (phone, Derek 2027-01-01): tiles in the shape of his two list copies of 2027-01-02, made-up sellers
  const nx = await page.evaluate(() => {
    const keep = [localStorage.getItem(SCOUT_SEEN_KEY), LOT]; localStorage.removeItem(SCOUT_SEEN_KEY); localStorage.removeItem(NEXT_KEY); VISITS.clear(); LAST_TAP = null; LOT = null;
    const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0"), P = "Pokémon Cards";
    const T = (n, host, v, title, tags, cat) => ({ id: id(n), host, v: [].concat(v), x: [title, cat || P, "•", tags || "$1 Starts"].filter(Boolean) });
    const names = () => nextRooms().map((x) => x.s).join(",");
    nextAdd([T(1, "smallroom", ["22", "Reduced Shipping"], "$1 SINGLES tonight"), T(2, "tinyshow", "4", "$1 SINGLES"), T(3, "breakguy", "20", "Box breaks all night"), T(4, "hugeroom", "1.2K", "$1 SINGLES"),
      T(5, "makeup1", "15", "$1 SINGLES", "x", "Makeup"), T(6, "laterguy", ["Today 5:45 PM", "47"], "$1 SINGLES"), T(7, "quicklook", "20", "$1 SINGLES"), T(8, "satlong", "20", "$1 SINGLES"), T(9, "bidthere", "20", "$1 SINGLES"),
      { id: id(10), host: "cutoff", v: ["19"], x: [] }, { id: "nope", host: "badid", v: ["9"], x: ["$1 SINGLES"] }]);
    const t0 = Date.now() - 60 * 60e3; for (const [s, n] of [["quicklook", 2], ["satlong", 20], ["bidthere", 3]]) { for (let i = 0; i < n; i++) scoutVisit({ seller: s, url: "", lotStart: i }, t0 + i * 60e3); if (s === "bidthere") scoutVisitAct(s); }
    const first = names();
    nextAdd([{ id: id(10), host: "", v: [], x: ["Singles and friends - $6 max shipping", P, "•", "$1 Starts, Vintage"] }, { id: id(1), host: "smallroom", v: ["30"], x: [] }]);   // scrolled: the cut-off tile's title, and a known one cut off
    const merged = names(), one = nextStore().shows[id(1)], cutT = nextStore().shows[id(10)];
    LOT = { seller: "SmallRoom" }; const inIt = names(); LOT = null;
    const bid = nextRooms().find((x) => x.s === "bidthere"); nextOpened(bid.id); const bidAgain = names();
    nextAdd([{ id: id(6), host: "laterguy", v: [], x: ["$1 SINGLES", P, "•", "$1 Starts"] }, { id: id(3), host: "breakguy", v: ["20"], x: ["$1 Starts, Singles"] }, { id: id(12), host: "nocat", v: ["20"], x: ["$1 SINGLES"] }]);
    const edge = names();
    const top = nextRooms()[0]; nextOpened(top.id); const after = names();
    const later = nextRooms(Date.now() + 61 * 60e3).length, any = [nextAny(), nextAny(Date.now() + 61 * 60e3)];
    const cat1 = nextTile({ id: id(11), host: "a1", v: [], x: [P] }), junk = [nextTile(null), nextTile({ id: id(1) + "x" }), nextAdd("x")];
    localStorage.removeItem(NEXT_KEY); VISITS.clear(); if (keep[0]) localStorage.setItem(SCOUT_SEEN_KEY, keep[0]); LOT = keep[1];
    return { bidAgain, edge, first, merged, v: one.viewers, t: one.title, cut: cutT.s + "|" + cutT.viewers + "|" + cutT.title, inIt, top: top.s, after, later, any, cat1: cat1.cat + "/" + cat1.title, junk };
  });
  ok(nx.first === "smallroom,tinyshow,bidthere", `next room: best new room first, one you bid in last; breaks, 100+ rooms, other categories, not live yet, no title yet and rooms you left without a bid stay out (${nx.first})`);
  ok(nx.merged.split(",").includes("cutoff") && nx.cut === "cutoff|19|Singles and friends - $6 max shipping" && nx.v === 30 && nx.t === "$1 SINGLES tonight", `a tile cut off by the screen edge is completed by the next read and never loses its title (${nx.cut})`);
  ok(!nx.inIt.includes("smallroom") && !nx.after.split(",").includes(nx.top) && nx.later === 0 && nx.any[0] && !nx.any[1], `not the stream you are in, never the same one twice, and a list over an hour old is dropped (${nx.inIt} / ${nx.after})`);
  ok(!/bidthere/.test(nx.bidAgain) && !/laterguy|breakguy|nocat/.test(nx.edge), `a room you bid in is offered once; a half-seen tile never makes a later show live, a break room singles, or a room with no category read good (${nx.edge})`);
  ok(nx.cat1 === "Pokémon Cards/" && nx.junk[0] === null && nx.junk[1] === null && nx.junk[2] === 0, `a lone category is not a title; bad ids and bad data are ignored`);
  await page.evaluate(() => { LIVE_SORT = "fit"; localStorage.removeItem("cardcomp_livesort"); });
  await page.keyboard.press("Escape");
  ok(await page.evaluate(() => getComputedStyle($("#livebox")).display === "none"), "Esc closes it");
  const tile = await page.evaluate(() => { const t = scoutTileFor("bigwin"), none = scoutTileFor("nobody-here");
    const rec = { seller: "bigwin", title: "x", final: 3, at: Date.now(), startedAt: Date.now() - 60000 }; LAST_REAL_TO = 0;
    finishLot(rec, Date.now() - 60000, Date.now(), Date.now() - 60000);
    return { t, none, show: rec.show }; });
  ok(tile.t && tile.t.t === "$1 START SINGLES" && tile.t.v === 25 && tile.none === null && tile.show && tile.show.t === "$1 START SINGLES",
    `each seller's last tile is kept and goes on the lots logged there (${JSON.stringify(tile.show)})`);
  posts = await page.evaluate(() => window.__posts.filter((m) => m.type === "cardcomp-scout-live-get"));
  ok(posts.length >= 1, "opening it asks the extension again");

  const wk = await page.evaluate(() => {
    const H = (hr, ms, priced) => ({ hr, ms, priced });
    const rows = (n, m) => Array.from({ length: n }, () => ({ m, f: 3 }));
    return { slow: scoutWeak(rows(10, 30), H(2, 45 * 60000, 3)), none: scoutWeak([], H(null, 40 * 60000, 0)), early: scoutWeak([], H(0, 14 * 60000, 0)), at15: scoutWeak(rows(10, 30), H(9.4, 15 * 60000, 2)), ok15: scoutWeak(rows(10, 4), H(10.5, 16 * 60000, 2)), loss: scoutWeak(rows(10, 30), H(-6, 20 * 60000, 2)),
      cheap: scoutWeak(rows(10, 4), H(30, 45 * 60000, 5)), fine: scoutWeak(rows(10, 40), H(30, 45 * 60000, 5)) }; });
  ok(wk.slow && wk.slow.lvl === "red" && wk.none && wk.none.lvl === "red", "a poor rate (or no priced win): red weak room");
  ok(!wk.early && wk.at15 && wk.at15.lvl === "red" && !wk.ok15, "nothing before 15 active min; under $10/hr at 15 min is red, over it says nothing (few $25+ cards still waits for 30 min)");
  ok(wk.loss && wk.loss.rate === "−$6/hr" && wk.slow.rate === "+$2/hr" && wk.none.rate === "no priced wins", "the hover names the rate, a loss with its minus: " + wk.loss.why);
  const hw = await page.evaluate(() => {   // a room that starts well and dies late; lots 3 min apart, a win every 5th
    const T = Date.now() - 6 * 3600e3, room = (n, netAt, gap) => Array.from({ length: n }, (_, i) => { const at = T + i * (gap || 3) * 60e3, me = i % 5 === 0, k = netAt(i);
      return { s: "late", at, st: at - 60e3, ac: at - 5000, f: me ? 5 : 3, me, w: me ? "me" : "x", n: "Card", c: "NM", lab: "tap", m: 20, np: k == null ? null : 5 + k, id: "z" + i, k: "late|" + i, noM: 0 }; });
    const good = room(40, (i) => i < 20 ? 15 : 0.5), dead = good.slice(0, 41), early = good.slice(0, 20), fine = room(40, () => 15), W = (r) => scoutWeak(r, haul(r));
    const un = room(40, (i) => i < 20 ? 15 : 0.5).map((r, i) => i >= 20 && r.me ? Object.assign(r, { m: 0, np: null, lab: "", n: "" }) : r);
    const gap = room(12, () => 0.5, 3).concat([]); gap[11].at += 5 * 3600e3;
    return { dead: W(dead), whole: haul(dead).hr, early: W(early), fine: W(fine), un: scoutWeakHour(un), gap: scoutWeakHour(gap), short: scoutHour(early) }; });
  ok(hw.dead && hw.dead.hour && hw.dead.lvl === "red" && hw.whole > 10 && /in the last hour here/.test(hw.dead.why), `a room that made $${Math.round(hw.whole)}/hr overall but $2 in the last hour is flagged: ${hw.dead && hw.dead.why}`);
  ok(!(hw.fine && hw.fine.lvl === "red") && !(hw.early && hw.early.lvl === "red") && hw.short === null, "a room still paying is not, nor is one under an hour old");
  ok(!hw.un && !hw.gap, "silent when the last hour's wins have no price; a 5 h gap counts as 15 min, not as a dead hour");
  const wn = await page.evaluate(() => { const L = LOT, V = VERDICT, red = { lvl: "red", txt: "x" }, r = {};
    const at = Date.now(); LOT = { seller: "thin" }; VERDICT = { seller: "thin", weak: red, at: at - 50 * 60000 }; r.over = weakNow(); VERDICT = { seller: "thin", weak: red, at }; r.on = !!weakNow(); VERDICT = { seller: "thin", weak: { lvl: "gold" }, at }; r.gold = weakNow();
    VERDICT = { seller: "old", weak: red, at }; r.old = weakNow(); LOT = null; r.none = weakNow(); LOT = L; VERDICT = V; return r; });
  ok(wn.on && !wn.over && !wn.gold && !wn.old && !wn.none, "the phone is told of a red tag for the stream on screen only, gone 45 min after its last lot");
  const un = await page.evaluate(() => { const H = (n, priced) => ({ n, priced, hr: priced ? 3 : null, ms: 20 * 60000 }); return { none: scoutWeak([], H(5, 0)), some: scoutWeak([], H(5, 1)), most: scoutWeak([], H(4, 3)), zero: scoutWeak([], H(0, 0)) }; });
  ok(!un.none && !un.some && un.most && un.zero, "wins it cannot price (no card, a Chinese copy): no red until 3 in 4 are priced; no win at all is red");
  ok(wk.cheap && wk.cheap.lvl === "gold" && /few \$25\+/.test(wk.cheap.txt), "a good rate but no $25+ cards: amber");
  ok(!wk.fine, "a good room: nothing");
  const strip = await page.evaluate(() => { LOT = { seller: "thin", title: "$1 singles", cur: 3 }; VERDICT = { seller: "thin", txt: "", col: "", haul: { n: 3, priced: 3, spent: 30, net: 1, ms: 1200000 }, at: Date.now(), weak: { lvl: "red", txt: "⚠ weak room", why: "test" } };
    paintLot(); const w = document.querySelector("#lotstrip .lsweak"); const h0 = $("#lotstrip").offsetHeight; if (w) w.click();
    return { tag: w && w.textContent, first: !!w && !!(w.compareDocumentPosition([...$("#lotstrip").querySelectorAll("span")].find((x) => /^won 3/.test(x.textContent))) & 4), open: getComputedStyle($("#livebox")).display !== "none", h0, lines: $("#lotstrip").children.length }; });
  ok(strip.tag === "⚠ weak room" && strip.h0 === 72, "the strip shows the tag and stays 72 px");
  ok(strip.first, "the tag sits before the haul, so a full line does not clip it");
  ok(strip.open, "tapping the tag opens Live now");
  await page.close();
}

function bgChecks() {
  console.log("2. scout-bg.js");
  const store = {}, removed = [];
  const local = { set: (o, cb) => { Object.assign(store, JSON.parse(JSON.stringify(o))); cb && cb(); }, get: (k, cb) => { const ks = Array.isArray(k) ? k : [k]; cb(Object.fromEntries(ks.map((x) => [x, store[x] && JSON.parse(JSON.stringify(store[x]))]))); } };
  const ctx = { Math, Date, Array, isFinite, Object, JSON, String, Map, Set, URL, chrome: { storage: { local }, tabs: { onRemoved: { addListener: (f) => removed.push(f) } } } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "extension", "scout", "scout-bg.js"), "utf8") + "\nthis.scoutHandle = scoutHandle; this.scoutClean = scoutClean; this.scoutShows = scoutShows;", ctx);
  let got = null;
  const handled = ctx.scoutHandle({ type: "cardcomp-scout-sellers", at: 5, base: 18, list: [
    { s: "goodseller", hr: 41.6, net: 300, wins: 12, min: 400, hi: 9, lab: 20, sell: 71, last: 123 },
    { s: "<img src=x onerror=alert(1)>", hr: 99 }, { s: "a", hr: 20 }, { s: "noRate", hr: "lots" }, { s: "okseller", hr: null, lab: "<b>" }] }, {}, (r) => { got = r; });
  ok(handled && got && got.ok && got.n === 3, "stored 3 of 5 sellers (bad names dropped)");
  ok(store.scoutSellers.list[0].hr === 42 && store.scoutSellers.list[1].hr === null && store.scoutSellers.list[2].lab === null, "numbers rounded, junk numbers read as none");
  ok(!ctx.scoutHandle({ type: "cardcomp-other" }, {}, () => {}), "other messages pass through");
  ok(ctx.scoutClean({ list: Array.from({ length: 900 }, (_, i) => ({ s: "seller" + i })) }).list.length === 400, "at most 400 sellers");
  const sh = ctx.scoutShows([{ id: "aaaaaaaa-1", s: "x y", title: "<script>alert(1)</script>\u0007", viewers: 12.4 }, { id: "../../evil" }, { id: "bbbbbbbb-2", viewers: -3 }]);
  ok(sh.length === 2 && sh[0].s === "" && !/[<>\u0007]/.test(sh[0].title) && sh[0].viewers === 12 && sh[1].viewers === null, "shows: bad ids dropped, names and titles cleaned, viewers checked");
  const wn = (id, url) => ({ tab: { id, url: url || "https://www.whatnot.com/following" } });
  let r = null;
  ctx.scoutHandle({ type: "cardcomp-scout-live", page: "/x", shows: [{ id: "zzzzzzzz-9" }] }, { tab: { id: 9, url: "https://evil.example/whatnot.com/" } }, (x) => { r = x; });
  ok(r && r.ok === false && !store.scoutLive, "shows from a page that is not Whatnot are refused");
  ctx.scoutHandle({ type: "cardcomp-scout-live", page: "/following", shows: [{ id: "aaaaaaaa-1", s: "one", viewers: 5, at: Date.now() }, { id: "bbbbbbbb-2", s: "two", at: Date.now() }] }, wn(1), () => {});
  ctx.scoutHandle({ type: "cardcomp-scout-live", page: "/category/pokemon", shows: [{ id: "bbbbbbbb-2", s: "two", viewers: 40, at: Date.now() }, { id: "cccccccc-3", s: "three", at: Date.now() }] }, wn(2, "https://www.whatnot.com/category/pokemon"), () => {});
  ctx.scoutHandle({ type: "cardcomp-scout-live", page: "/search", shows: [{ id: "dddddddd-4", s: "four", at: Date.now() }, { id: "gggggggg-7", s: "ended", at: Date.now() - 8 * 60000 }, { id: "hhhhhhhh-8", s: "old" }] }, wn(2, "https://www.whatnot.com/search"), () => {});
  ctx.scoutHandle({ type: "cardcomp-scout-live-get" }, {}, (x) => { r = x; });
  const ids = r.shows.map((x) => x.id).sort().join(",");
  ok(ids === "aaaaaaaa-1,bbbbbbbb-2,dddddddd-4,gggggggg-7", `tab 2's newest page replaced its older one; one row per show (${ids})`);
  ok(r.shows.find((x) => x.id === "gggggggg-7").seen < Date.now() - 7 * 60000 && !r.shows.some((x) => /hhhh/.test(x.id)), "a show last drawn 8 min ago stays with its own age (CardComp dims it); one with no draw time is left out");
  ok(r.shows.every((x) => x.url === "https://www.whatnot.com/live/" + x.id) && r.checkedAt > 0, "each link rebuilt from the id, with when it was read");
  removed.forEach((f) => f(1));
  ctx.scoutHandle({ type: "cardcomp-scout-live-get" }, {}, (x) => { r = x; });
  ok(r.shows.map((x) => x.id).join(",") === "dddddddd-4,gggggggg-7", "a closed tab's shows drop out");
  Object.values(store.scoutLive.pages)[0].shows.forEach((x) => { x.at = Date.now() - 21 * 60000; });
  ctx.scoutHandle({ type: "cardcomp-scout-live-get" }, {}, (x) => { r = x; });
  ok(r.shows.length === 0 && r.checkedAt === null, "a show not seen for 20 min drops out, however often its page says hello");

  // A whole list survives the short reads that used to replace it (2027-01-01: the list shrank to the first screen)
  const now = Date.now(), L = (n, at, from) => Array.from({ length: n }, (_, i) => ({ id: "room0000-" + String(i + (from || 0)).padStart(4, "0"), s: "s" + i, cat: "Pokémon Cards", at }));
  const put = (page, shows, fullAt, tab) => ctx.scoutHandle({ type: "cardcomp-scout-live", page, shows, fullAt }, { tab: tab || { id: 5, url: "https://www.whatnot.com/?feedId=POKE" } }, () => {});
  const see = () => { let o; ctx.scoutHandle({ type: "cardcomp-scout-live-get" }, {}, (x) => { o = x; }); return o; };
  store.scoutLive = { pages: {} }; put("/", L(40, now - 60000), now - 60000);
  ok(see().shows.length === 40 && see().fullAt > 0 && see().canRefresh, "a whole read: 40 rooms, marked whole");
  put("/", L(12, now), 0);
  ok(see().shows.length === 40 && see().shows[0].seen >= now - 1000, `the page reloaded and drew 12 tiles: still 40 rooms (${see().shows.length})`);
  put("/live/room0000-0003", L(3, now, 100), 0, { id: 5, url: "https://www.whatnot.com/live/room0000-0003" });
  ok(see().shows.length === 43, `he walked from the list into a stream in the same tab: the list stays (${see().shows.length})`);
  put("/", L(30, now), now);
  ok(see().shows.length === 30, `a new whole read replaces the old one, ended rooms gone (${see().shows.length})`);
  put("/", L(30, now).map((s, i) => Object.assign(s, { id: "follow00-" + String(i).padStart(4, "0"), cat: i < 3 ? "Pokémon Cards" : "Makeup" })), now, { id: 6, url: "https://www.whatnot.com/?feedId=FOLLOWING" });
  ok(store.scoutFeed === "https://www.whatnot.com/?feedId=POKE" && !store.scoutLive.pages["6 /"].fullAt, "Following with a few Pokémon shows is not his Pokémon list, and never counts as the whole list");
  delete store.scoutLive.pages["6 /"];
  put("/", L(5, now), now + 9e6);
  ok(see().shows.length === 30, "a made-up future time does not count as a whole read");
  ok(store.scoutFeed === "https://www.whatnot.com/?feedId=POKE", "the Pokémon list's address is remembered for Refresh");
}

// Refresh: tabs are touched only on his tap, and his stream comes back
async function refreshChecks() {
  console.log("2b. Refresh");
  const mk = (tabs, localInit) => { const S = {}, LC = Object.assign({}, localInit), log = []; let next = 90;
    const area = (o) => ({ get: (k, cb) => { const v = Object.fromEntries([].concat(k).map((x) => [x, o[x]])); if (cb) { cb(v); return; } return Promise.resolve(v); }, set: (x, cb) => { Object.assign(o, x); if (cb) { cb(); return; } return Promise.resolve(); }, remove: async (k) => { delete o[k]; } });
    const T = { onRemoved: { addListener() {} }, query: async (q) => tabs.filter((t) => (!q.active || t.active) && (q.windowId == null || t.windowId === q.windowId) && (!q.url || /whatnot\.com/.test(t.url))),
      update: async (id, o) => { log.push("show " + id); const t = tabs.find((x) => x.id === id); tabs.forEach((x) => { if (x.windowId === t.windowId) x.active = false; }); Object.assign(t, o); }, reload: async (id) => { log.push("reload " + id); }, get: async (id) => tabs.find((t) => t.id === id),
      create: async (o) => { log.push("open " + o.url); tabs.forEach((x) => { if (x.windowId === o.windowId) x.active = false; }); const t = Object.assign({ id: next++ }, o); tabs.push(t); return t; } };
    const ctx = { Math, Date, Array, isFinite, Object, JSON, String, Map, Set, URL, Promise, chrome: { storage: { local: area(LC), session: area(S) }, tabs: T, windows: { update: async (id) => { log.push("focus " + id); } } } };
    vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, "extension", "scout", "scout-bg.js"), "utf8") + "\nthis.scoutHandle = scoutHandle;", ctx);
    const say = (m, sender) => new Promise((f) => ctx.scoutHandle(m, sender || {}, f));
    return { say, log, tabs, S }; };
  const stream = () => ({ id: 1, windowId: 7, active: true, url: "https://www.whatnot.com/live/aaaaaaaa-1111" }), list = (id, f, w) => ({ id, windowId: w || 7, active: false, url: "https://www.whatnot.com/?feedId=" + f });
  const pages = { "3 /": { at: Date.now(), shows: [{ id: "x", cat: "Pokémon Cards" }, { id: "y", cat: "Pokémon Cards" }] }, "2 /": { at: Date.now(), shows: [{ id: "z", cat: "Makeup" }] } };
  let b = mk([stream(), list(2, "FOLLOWING"), list(3, "POKE")], { scoutLive: { pages } });
  let r = await b.say({ type: "cardcomp-scout-refresh", win: 7 }, { tab: { id: 1, url: "https://www.whatnot.com/live/aaaaaaaa-1111" } });
  ok(!r.ok && !b.log.length, "a Whatnot page cannot start a refresh");
  const mine = (x, t, born) => x.say({ type: "cardcomp-scout-mine", born: born || Date.now() }, { tab: t });
  ok(!(await mine(b, list(3, "POKE"))).scroll, "a list page that loads by itself is not scrolled");
  r = await b.say({ type: "cardcomp-scout-refresh", win: 7 });
  ok(r.ok && b.log.join() === "show 3,reload 3", `his Pokémon list, not Following, comes forward and loads (${b.log})`);
  r = await b.say({ type: "cardcomp-scout-refresh", win: 7 });
  ok(r.busy && b.log.length === 2, "a second tap while it runs does nothing");
  ok(!(await mine(b, list(3, "POKE"), Date.now() - 5000)).scroll && !(await mine(b, list(2, "FOLLOWING"))).scroll && (await mine(b, list(3, "POKE"))).scroll && !(await mine(b, list(3, "POKE"))).scroll, "only that tab is told to scroll, once, and not the page that is unloading");
  ok((await b.say({ type: "cardcomp-scout-live-get" })).busy === true, "while it runs CardComp is told so");
  await b.say({ type: "cardcomp-scout-done" }, { tab: list(3, "POKE") });
  ok(b.log.join() === "show 3,reload 3,show 1" && !b.S.scoutPend, `then his stream is back in front (${b.log})`);
  b = mk([stream(), list(3, "POKE")]); await b.say({ type: "cardcomp-scout-refresh", win: 7 }); await b.say({ type: "cardcomp-scout-done", byHand: true }, { tab: list(3, "POKE") });
  ok(b.log.join() === "show 3,reload 3", "he scrolled it himself: he stays on the list");
  b = mk([stream(), list(3, "POKE", 8)]); b.tabs[1].active = true; await b.say({ type: "cardcomp-scout-refresh", win: 7 }); await b.say({ type: "cardcomp-scout-done" }, { tab: list(3, "POKE", 8) });
  ok(b.log.join() === "show 3,focus 8,reload 3,focus 7", `a list in another window: that window, then his own again (${b.log})`);
  b = mk([stream(), list(3, "POKE")]); await b.say({ type: "cardcomp-scout-refresh", win: 7 }); b.S.scoutPend.at -= 26000; r = await b.say({ type: "cardcomp-scout-live-get" });
  ok(!r.busy && r.last.how === "fail" && b.log.join() === "show 3,reload 3,show 1", `the list page never loaded (login, error): his stream is back after 25 s, and it says it failed (${b.log})`);
  b = mk([stream(), list(2, "FOLLOWING")], { scoutFeed: "https://www.whatnot.com/?feedId=POKE" }); await b.say({ type: "cardcomp-scout-refresh", win: 7 });
  ok(b.log.join() === "open https://www.whatnot.com/?feedId=POKE", `only Following is open: the Pokémon list he used is opened (${b.log})`);
  b = mk([stream()]); r = await b.say({ type: "cardcomp-scout-refresh", win: 7 });
  ok(!r.ok && r.need === "page" && !b.log.length, "no list tab and none known: says so, opens nothing");
  b = mk([stream()], { scoutFeed: "https://www.whatnot.com/?feedId=POKE" }); r = await b.say({ type: "cardcomp-scout-refresh", win: 7 });
  ok(r.ok && b.log.join() === "open https://www.whatnot.com/?feedId=POKE", `no list tab: opens the last list he used (${b.log})`);
  b = mk([stream()], { scoutFeed: "https://www.whatnot.com/?feedId=POKE" }); await b.say({ type: "cardcomp-scout-refresh", win: 9 });
  ok(b.tabs[1].windowId === 7 && b.log[1] === "focus 7", `CardComp in a window of its own: the list opens beside the stream, never in CardComp's window (${b.log})`);
  b = mk([stream()], { scoutFeed: "https://evil.example/?feedId=x" }); r = await b.say({ type: "cardcomp-scout-refresh", win: 7 });
  ok(!r.ok && !b.log.length, "an address that is not a Whatnot list is never opened");
}

// A bid tapped while the list is in front is refused, and one armed in a stream dies when the tab moves to another (QA, 2027-01-01)
async function bidPage(browser) {
  const pg = await browser.newPage();
  await pg.addInitScript(() => { window.__l = []; window.__sent = []; window.chrome = { runtime: { id: "x", lastError: null, onMessage: { addListener: (f) => window.__l.push(f) }, sendMessage: (m, cb) => { window.__sent.push(m); cb && cb(); } },
    storage: { local: { get: (k, cb) => cb({}), set() {} }, onChanged: { addListener() {} } } }; });
  await pg.route("https://www.whatnot.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><body><div>x</div></body>" }));
  const src = fs.readFileSync(path.join(ROOT, "extension", "whatnot.js"), "utf8");
  const bid = () => pg.evaluate(() => new Promise((f) => window.__l.forEach((h) => h({ type: "cardcomp-bid", amount: 21, name: "Card" }, {}, f))));
  const box = () => pg.evaluate(async () => { const i = document.createElement("input"); i.placeholder = "Bid amount"; i.style.cssText = "width:200px;height:30px"; document.body.appendChild(i); i.focus(); await new Promise((f) => setTimeout(f, 200)); const v = i.value; i.remove(); return v; });
  await pg.goto("https://www.whatnot.com/?feedId=POKE"); await pg.addScriptTag({ content: src }); await pg.waitForTimeout(700);
  let r = await bid(); await pg.evaluate(() => history.pushState({}, "", "/live/aaaaaaaa-1111")); const v1 = await box();
  ok(!r.ok && r.why === "nostream" && v1 === "", `a bid tapped with the list in front is refused, and nothing waits for the next stream (${JSON.stringify(r)}, "${v1}")`);
  ok(!(await pg.evaluate(() => window.__sent.some((m) => m.type === "cardcomp-lot" && /feedId/.test(m.url || "feedId")))), "the list page sends no blank lot over the stream's");
  await pg.goto("https://www.whatnot.com/live/aaaaaaaa-1111"); await pg.addScriptTag({ content: src }); await pg.waitForTimeout(300);
  r = await bid(); const v2 = await box();
  ok(r.ok && r.how === "armed" && v2 === "21", `in a stream it still waits for his tap on the Custom box (${JSON.stringify(r)}, "${v2}")`);
  await bid(); await pg.evaluate(() => history.pushState({}, "", "/live/aaaaaaaa-1111/bid?x=1")); ok((await box()) === "21", "the same stream under a longer address keeps the amount");
  r = await bid(); await pg.evaluate(() => history.pushState({}, "", "/live/bbbbbbbb-2222")); const v3 = await box();
  ok(r.ok && v3 === "", `the tab moved to another stream: the amount is dropped (${r.how}, "${v3}")`);
  await pg.close();
}

async function pageChecks(browser, base) {
  console.log("3. scout.js on a mock Whatnot page");
  const src = fs.readFileSync(path.join(ROOT, "extension", "scout", "scout.js"), "utf8");
  const mk = async (url) => {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      window.__sent = [];
      window.chrome = { runtime: { sendMessage: (m, cb) => { window.__sent.push(m); cb && cb(); }, lastError: null },
        storage: { local: { get: (k, cb) => cb({ scoutSellers: { list: [{ s: "okseller" }, { s: "GoodSeller" }] } }) }, onChanged: { addListener() {} } } };
    });
    await page.goto(base + url);
    return page;
  };
  const page = await mk("/browse");
  const before = await page.evaluate(() => document.body.innerHTML);
  await page.addScriptTag({ content: src });
  await page.waitForTimeout(2600);
  const sent = await page.evaluate(() => window.__sent);
  const last = sent[sent.length - 1] || { shows: [] }, by = Object.fromEntries(last.shows.map((x) => [x.id, x]));
  ok(last.type === "cardcomp-scout-live" && last.shows.length === 5, `five live shows read, the scheduled one ("Today 5:45 PM", no "Live · N") left out (${last.shows.map((x) => x.id).join(", ")})`);
  ok(last.shows.every((x) => x.at > Date.now() - 60000), "each show carries when the page drew its tile");
  ok(by["aaaaaaaa-1111"].s === "GoodSeller" && by["aaaaaaaa-1111"].viewers === 64 && /\$1 START SINGLES/.test(by["aaaaaaaa-1111"].title), "seller by /user/ link, viewers, title");
  ok(by["bbbbbbbb-2222"].s === "okseller" && by["bbbbbbbb-2222"].viewers === 11, "seller by a known name as text");
  ok(by["dddddddd-4444"].s === "", "an unknown name with no link stays blank (never guessed)");
  const e = by["eeeeeeee-5555"] || {};
  ok(e.viewers === 444 && e.title === "PRIME TIME POKEMON AUCTION PARTY" && e.cat === "Pokémon Cards" && e.tags === "$1 Starts, Pokemon 151, Graded Cards", `Whatnot's tile layout: "Live · 444", title, category, tags (${JSON.stringify(e)})`);
  ok((await page.evaluate(() => document.body.innerHTML)) === before, "nothing on the page changed");
  const at0 = by["bbbbbbbb-2222"].at, ae0 = by["aaaaaaaa-1111"].at;
  await page.waitForTimeout(300);
  await page.evaluate(() => { document.querySelectorAll(".card")[1].lastElementChild.textContent = "15 watching"; });
  const rd = await page.evaluate(() => Object.fromEntries(window.__ccScoutRead().map((x) => [x.id, x.at])));
  ok(rd["bbbbbbbb-2222"] > at0 && rd["aaaaaaaa-1111"] === ae0, "a tile Whatnot updates counts as seen again; an unchanged one keeps its first draw time");
  await page.close();
  const p2 = await mk("/live/aaaaaaaa-1111");
  await p2.addScriptTag({ content: src });
  await p2.waitForTimeout(2600);
  const s2 = await p2.evaluate(() => window.__sent);
  const l2 = s2[s2.length - 1] || { shows: [] };
  ok(l2.shows.length === 4 && !l2.shows.some((x) => x.id === "aaaaaaaa-1111"), "inside a stream: that stream is not listed");
  await p2.close();

  // Load every show: a mock built like Whatnot's Pokémon page (saved 2026-12-15): one app (the feed is reached by changing
  // the address in place), tiles drawn a few seconds late in data-testid="home-feed-items", grey cursor-wait placeholders
  // after them, and 10 more tiles only when a placeholder comes into view (IntersectionObserver, no margin), up to 60.
  const FEEDHTML = `<!doctype html><body style="margin:0;min-height:3000px"><main><div data-testid="home-feed-items" id="feed"></div></main><footer style="height:500px">footer</footer><script>
    let n=0; const feed=document.getElementById("feed"), io=new IntersectionObserver((es)=>{ if(es.some(e=>e.isIntersecting) && n<60){ io.disconnect(); setTimeout(add,300); } });
    function add(){ feed.querySelectorAll(".cursor-wait").forEach(x=>x.remove());
      for(let i=0;i<10&&n<60;i++,n++){ const d=document.createElement("section"); d.style.height="200px";
        d.innerHTML='<a href="/live/feed0000-'+String(n).padStart(4,"0")+'">show '+n+'</a> <a href="/user/s'+n+'">s'+n+'</a> Live · '+(100-n); feed.appendChild(d); }
      if(n<60){ for(let i=0;i<8;i++){ const k=document.createElement("div"); k.className="cursor-wait"; k.style.height="200px"; feed.appendChild(k); } io.observe(feed.querySelector(".cursor-wait")); }
      document.body.style.minHeight=""; }
    window.__draw=()=>setTimeout(()=>{ add(); add(); },3500);
    if(/feedId=/.test(location.search)) __draw();
  <\/script></body>`;
  const feed = async (url, asked) => {
    const pg = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    if (asked) await pg.addInitScript(() => { window.name = "asked"; });   // scout-bg.js says: this is the refresh he tapped
    await pg.route("https://www.whatnot.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: FEEDHTML }));
    await pg.addInitScript(() => { window.__sent = []; window.chrome = { runtime: { sendMessage: (m, cb) => { window.__sent.push(m); if (m.type === "cardcomp-scout-live") setTimeout(() => { window.__sent.push({ type: "stored" }); cb && cb(); }, 50); else cb && cb(m.type === "cardcomp-scout-mine" ? { scroll: !!window.name } : undefined); }, lastError: null },
      storage: { local: { get: (k, cb) => cb({}) }, onChanged: { addListener() {} } } }; });
    await pg.goto(url); await pg.evaluate((s) => { const t = document.createElement("script"); t.textContent = s; document.head.appendChild(t); }, src);
    return pg;
  };
  const f0 = await feed("https://www.whatnot.com/?feedId=TABBED_CATEGORY_FEED_V2:abc");   // he opened the list himself
  await f0.waitForFunction(() => document.querySelectorAll('a[href*="/live/"]').length >= 20, null, { timeout: 10000 });
  await f0.waitForTimeout(3500);
  const r0 = await f0.evaluate(() => ({ tiles: document.querySelectorAll('a[href*="/live/"]').length, y: scrollY, full: window.__sent.filter((m) => m.type === "cardcomp-scout-live").some((m) => m.fullAt), asks: window.__sent.filter((m) => m.type === "cardcomp-scout-mine").length }));
  ok(r0.tiles === 20 && r0.y === 0 && !r0.full && r0.asks === 3, `a list page he opens himself never scrolls by itself and is sent as a part (${JSON.stringify(r0)})`);
  ok(!/location\.reload|setInterval\([^)]*scroll/i.test(src), "no reload in the page script: only his tap loads the list again");
  await f0.close();
  const f1 = await feed("https://www.whatnot.com/?feedId=TABBED_CATEGORY_FEED_V2:abc&filters=x", true);
  await f1.waitForFunction(() => window.__sent.some((m) => m.type === "cardcomp-scout-done"), null, { timeout: 90000 }).catch(() => {});
  const r1 = await f1.evaluate(() => { const s = window.__sent, i = s.findIndex((m) => m.type === "cardcomp-scout-done"), l = s.slice(0, i).filter((m) => m.type === "cardcomp-scout-live").pop() || { shows: [] };
    return { tiles: document.querySelectorAll('a[href*="/live/"]').length, read: l.shows.length, full: l.fullAt > 0 && s[i - 1].type === "stored", done: s[i], y: scrollY, busy: window.__ccScoutAuto.busy() }; });
  ok(r1.tiles === 60 && r1.read === 60 && r1.full && !r1.busy, `his refresh: tiles drawn late, more only when the grey placeholders show: scrolled to the end and sent whole before the tab goes back (${r1.tiles} tiles, ${r1.read} read)`);
  ok(r1.done && !r1.done.byHand && r1.done.full && r1.y === 0, `then says it is done and is back at the top (${JSON.stringify(r1.done)})`);
  await f1.evaluate(() => { window.__sent = []; document.querySelectorAll("#feed section").forEach((x, i) => { if (i > 9) x.remove(); else x.lastChild.nodeValue = " Live · 7"; }); }); await f1.waitForTimeout(2600);
  const r1b = await f1.evaluate(() => window.__sent.filter((m) => m.type === "cardcomp-scout-live").pop());
  ok(r1b && r1b.shows.length === 10 && !r1b.fullAt, "pressing Back redraws the first screen only: that read is not called whole");
  await f1.close();
  await bidPage(browser);
  const f2 = await feed("https://www.whatnot.com/?feedId=FOLLOWING_FEED", true);
  await f2.waitForFunction(() => window.__ccScoutAuto && window.__ccScoutAuto.busy(), null, { timeout: 12000 }).catch(() => {});
  await f2.waitForTimeout(1200);
  await f2.mouse.move(500, 400); await f2.mouse.wheel(0, -100);
  await f2.waitForTimeout(1500);
  const r2 = await f2.evaluate(() => ({ tiles: document.querySelectorAll('a[href*="/live/"]').length, busy: window.__ccScoutAuto.busy(), done: window.__sent.find((m) => m.type === "cardcomp-scout-done"), full: window.__sent.some((m) => m.fullAt) }));
  ok(!r2.busy && r2.tiles < 60 && r2.done && r2.done.byHand && !r2.full, `stops the moment you scroll yourself, and is not called whole (${r2.tiles} tiles loaded)`);
  await f2.close();
  const f3 = await feed("https://www.whatnot.com/live/feed0000-0001", true);
  await f3.evaluate(() => { __draw(); });
  await f3.waitForTimeout(7000);
  ok(await f3.evaluate(() => scrollY === 0 && document.querySelectorAll('a[href*="/live/"]').length === 20), "never scrolls a stream page (or any page that is not a feed)");
  await f3.close();
}

(async () => {
  bgChecks();
  await refreshChecks();
  const { srv, base } = await serve();
  const browser = await chromium.launch();
  try { await appChecks(browser, base); await pageChecks(browser, base); }
  catch (e) { console.log("  FAIL " + (e && e.stack || e)); fails++; }
  await browser.close(); srv.close();
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
})();

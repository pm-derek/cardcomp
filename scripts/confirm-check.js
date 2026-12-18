#!/usr/bin/env node
// Checks for the confirm-wins queue (CONFIRM in index.html, extension/phonereads.js). Made-up wins on real catalog cards,
// mocked extension replies, no network.   node scripts/confirm-check.js
// 1. phonereads.js: lists each local day's phone-reads folder once, fetches only files inside a win's window, keeps a read
//    only for that seller and time, returns a compact copy; a missing day is no error.
// 2. The app (headless Chromium): which wins are queued (no card, opened only, likely another printing; never tapped,
//    hand-set, cart lots or "none of these"), order (with a scan first, then price), the likeliest cards from the scan,
//    the card opened, the phone's tap and the lot title; nothing is preselected; a save waits so Undo is exact, then
//    posts the same log edit as "+ card" (label fixed, confirmedFrom queue); "none of these" saves noCard; a refused
//    save puts the win back; phone scans are asked for and used; the dashboard button opens it.
// 4. Stack cards (extension/locopen.js + CQLOC in index.html): uncosted Locations rows joined to their set by SKU; offered
//    for a win only 0-30 days after it and in a batch where that seller's wins landed (or when the scan names the card);
//    a row picked brings its own printing and condition, rides on the log edit, and is not offered again.
const fs = require("fs"), path = require("path"), http = require("http"), vm = require("vm");
let chromium; try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const ROOT = path.resolve(__dirname, "..");
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "  ok   " : "  FAIL ") + msg); if (!cond) fails++; };

async function readsChecks() {
  console.log("1. phonereads.js");
  const pad = (n) => String(n).padStart(2, "0");
  const t0 = new Date(2026, 11, 10, 20, 15, 0).getTime();   // local time, like the phone's file names
  const name = (t, n) => { const d = new Date(t); return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${n}.json`; };
  const files = {
    [name(t0 + 30000, "pikachu")]: { at: t0 + 30000, seller: "SellerA", read: { name: "Pikachu", set: "Base", number: "58", total: "102", rarity: "Common", finish: "", language: "en" }, match: { sug: "base1-58", ids: ["base1-58", "base4-87"] }, pic: { top: "base1-58", sure: true, ranked: [["base1-58", 0.71], ["base4-87", 0.6]] }, tapped: { id: "base1-58" } },
    [name(t0 + 40000, "other")]: { at: t0 + 40000, seller: "someoneelse", read: { name: "Mew" }, match: {}, pic: {} },
    [name(t0 + 900000, "late")]: { at: t0 + 900000, seller: "SellerA", read: { name: "Late" }, match: {}, pic: {} },
  };
  const day = `${new Date(t0).getFullYear()}-${pad(new Date(t0).getMonth() + 1)}-${pad(new Date(t0).getDate())}`;
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const u = decodeURIComponent(url.split("?")[0]), m = u.match(/phone-reads\/([\d-]+)(?:\/(.+))?$/);
    if (!m) return { ok: false, status: 400 };
    if (!m[2]) return m[1] === day ? { ok: true, status: 200, json: async () => Object.keys(files).map((n) => ({ type: "file", name: n })) } : { ok: false, status: 404 };
    const f = files[m[2]]; return f ? { ok: true, status: 200, text: async () => JSON.stringify(f) } : { ok: false, status: 404 };
  };
  const ctx = { LOG: { owner: "pm-derek", repo: "cardcomp-data", branch: "main" }, module: {}, Date, JSON, Promise, Map, String, Object };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, "extension/phonereads.js"), "utf8"), ctx);
  const res = await ctx.module.exports.phoneReads([{ k: "w1", seller: "sellera", from: t0, to: t0 + 120000 }], { fetch, token: "x" });
  const r = res.reads && res.reads.w1;
  ok(res.ok && r && r.length === 1 && r[0].read.n === "Pikachu", `keeps the one read of that seller in the window (${JSON.stringify(r && r.map((x) => x.read && x.read.n))})`);
  ok(r && r[0].tapped === "base1-58" && r[0].sure && r[0].pic[0][0] === "base1-58" && r[0].ids.length === 2 && r[0].read.u === "58", "compact copy: read, scan pick, picture, tap");
  ok(calls.filter((u) => /phone-reads\/[\d-]+\?/.test(u)).length === 1, "lists the day's folder once");
  ok(!calls.some((u) => /late\.json/.test(u)), "never fetches a file outside every window");
  ok(calls.every((u) => !/\/contents\/log-/.test(u)) && res.failed.length === 0, "reads only phone-reads, writes nothing");
  const none = await ctx.module.exports.phoneReads([{ k: "w2", seller: "x", from: t0 - 5 * 86400000, to: t0 - 5 * 86400000 + 60000 }], { fetch, token: "x" });
  ok(none.ok && none.reads.w2.length === 0, "a day with no folder is no error");
  const nt = await ctx.module.exports.phoneReads([{ k: "w3", seller: "x", from: t0, to: t0 + 1 }], { fetch, token: "" });
  ok(!nt.ok && /token/.test(nt.why), "no GitHub token: says so");
}

function serve() {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    const p = path.join(ROOT, u.replace(/^\/+/, "") || "index.html");
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    const ct = p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8";
    res.writeHead(200, { "content-type": ct }); fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, base: "http://127.0.0.1:" + srv.address().port })));
}

async function appChecks(browser, base) {
  console.log("2. the app");
  // real catalog cards, picked from today's data.json so the check survives price refreshes
  const D = JSON.parse(fs.readFileSync(path.join(ROOT, "data.json"), "utf8"));
  const mk = (c) => Math.max(...Object.values(c.px || {}).map((v) => (v.m != null ? v.m : v.l) || 0));
  const pool = D.cards.filter((c) => !c.sealed && !(c.lang && c.lang !== "en") && (c.game || "pkmn") === "pkmn" && c.px && mk(c) > 5 && mk(c) < 200);
  const two = pool.find((c) => Object.keys(c.px).length >= 2), [a, b, c3, d4] = [two].concat(pool.filter((c) => c !== two).slice(0, 3));
  const day = 86400000, t = Date.now() - 2 * day;
  const win = (i, o) => Object.assign({ s: "sellerA", at: t + i * 60000, st: t + i * 60000 - 50000, f: 10, b: 3, w: "me", me: true, n: "", c: "", lab: "", m: 0, np: null, id: "", pr: "", t: "$1 start #" + i, k: `sellerA|${t + i * 60000 - 50000}|${t + i * 60000}` }, o);
  const rows = [
    win(1, { f: 12, rc: { a: t, src: "phone", r: { n: a.n, s: a.s, u: a.num, t: "", y: a.r || "", f: "", l: "en" }, sg: a.id, ids: [a.id, b.id], pt: a.id, ps: 0.7, su: true, pg: [] } }),
    win(2, { f: 40, n: c3.n, lab: "view", id: c3.id, m: 50, c: "NM" }),                  // opened only
    win(3, { f: 99, n: b.n, lab: "tap", id: b.id, m: mk(b) }),                                // tapped: trusted
    win(4, { f: 30, nc: Date.now() }),                                                        // none of these already
    win(5, { f: 25, mu: 2, cs: [{ n: "x" }, { n: "y" }] }),                                   // cart lot
    win(6, { f: 50 }),                                                                        // no scan, nothing in the title
    win(7, { f: 8, me: false, w: "other" }),                                                  // not mine
    win(8, { f: 5, n: d4.n, lab: "fixed", id: d4.id }),                                       // set by hand
    win(9, { f: 570, nb: 1, fs: 1 }),                                                         // no sign you bid: did you win this?
    win(10, { f: 60, nb: 1, rc: { a: t, src: "phone", r: { n: b.n, s: b.s, u: b.num, t: "", y: "", f: "", l: "en" }, sg: b.id, ids: [b.id], pt: "", ps: 0, su: false, pg: [] } }),
  ];
  // the log's older wins, which this browser no longer keeps (newest 4,000 lots)
  const old = { seller: "sellerB", startedAt: t - 60 * day - 50000, at: t - 60 * day, final: 77, me: true, winner: "me", title: "#3", hist: [{ t: 3, u: "me", a: 77 }],
    recog: { at: t - 60 * day, read: { name: c3.n, set: c3.s, number: c3.num }, sug: { id: c3.id }, ids: [c3.id] } };
  const oldTapped = Object.assign({}, old, { at: old.at + 1000, final: 66, card: { id: d4.id, n: d4.n, label: "tap" } });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  page.on("pageerror", (e) => { console.log("  FAIL page error: " + e.message); fails++; });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
  await page.addInitScript(([rows, logRows, first]) => {
    localStorage.setItem("cardcomp_lots", JSON.stringify(rows)); window.__posts = []; window.__ackOk = true; window.__reads = {};
    const pm = window.postMessage.bind(window);
    window.postMessage = (m, o) => {
      if (m && m.type === "cardcomp-log-export") {
        window.__exports = (window.__exports || 0) + 1;
        setTimeout(() => pm({ type: "cardcomp-log-export-ack", req: m.req, ok: true, failed: [], first, rows: logRows.filter((r) => r.at >= m.since && r.at < m.until) }, location.origin), 10);
      }
      if (m && m.type === "cardcomp-scan-pics" && m.count) {   // which wins have a picture (counts only)
        window.__hasAsks = (window.__hasAsks || 0) + 1;
        setTimeout(() => pm({ type: "cardcomp-scan-pics-ack", req: m.req, ok: true, has: Object.fromEntries(m.wins.map((w) => [w.k, ((window.__pics || {})[w.k] || []).length])) }, location.origin), 20);
      } else if (m && m.type === "cardcomp-scan-pics") {
        window.__picAsks = (window.__picAsks || []).concat(m.wins.map((w) => w.k));
        setTimeout(() => pm({ type: "cardcomp-scan-pics-ack", req: m.req, ok: true, failed: [], pics: Object.fromEntries(m.wins.map((w) => [w.k, (window.__pics || {})[w.k] || []])) }, location.origin), 20);
      }
      if (m && m.type === "cardcomp-purchases-save") { window.__purch = (window.__purch || []).concat([m]); setTimeout(() => pm({ type: "cardcomp-purchases-save-ack", req: m.req, ok: true, rows: m.rows }, location.origin), 10); }
      if (m && /^cardcomp-(log-edit|reads-get)$/.test(m.type || "")) {
        window.__posts.push(m);
        if (m.type === "cardcomp-reads-get") setTimeout(() => pm({ type: "cardcomp-reads-get-ack", req: m.req, ok: true, failed: [], reads: Object.fromEntries(m.wins.map((w) => [w.k, window.__reads[w.k] || []])) }, location.origin), 20);
        else setTimeout(() => pm(Object.assign({ type: "cardcomp-log-edit-ack", req: m.req }, window.__ackOk ? { ok: true, file: "log.json" } : { ok: false, why: "GitHub PUT 409" }), location.origin), 20);
      }
      return pm(m, o);
    };
  }, [rows, [old, oldTapped], new Date(old.at).toISOString().slice(0, 10)]);
  await page.goto(base + "/index.html");
  await page.waitForFunction(() => window.__ready && typeof cqList === "function", null, { timeout: 90000 });
  await page.evaluate(() => { WN_EXT = true; });
  // load-time log read: recent days only, never the whole log (Derek, 2026-12-16: "the extension is still freezing")
  const LS = await page.evaluate(() => {
    const sent = [], ep = extPost; extPost = (m) => { if (m && m.type === "cardcomp-log-read") sent.push(m.since); };
    const newest = loadLots().reduce((m, r) => Math.max(m, +r.at || 0), 0);
    LOTS_SYNCED = false; localStorage.removeItem("cardcomp_lots_syncat"); syncLots();
    LOTS_SYNCED = false; syncLots();   // a second copy within 10 minutes
    extPost = ep; LOTS_SINCE = 0; LOTS_FIRST = false;
    return { a: sent[0], b: sent[1], newest, now: Date.now() };
  });
  ok(Math.abs(LS.a - (LS.newest - 3 * 86400000)) < 5000 || Math.abs(LS.a - (LS.now - 120 * 86400000)) < 5000 && LS.newest - 3 * 86400000 < LS.now - 120 * 86400000, `load reads 3 days back from the newest lot kept, not 120 days (${new Date(LS.a).toISOString()})`);
  ok(LS.now - LS.b < 2 * 86400000 + 5000, "another CardComp copy loading within 10 minutes reads only the last 2 days");
  await page.evaluate((k) => { const cv = document.createElement("canvas"); cv.width = 60; cv.height = 84; const g = cv.getContext("2d"); g.fillStyle = "#c33"; g.fillRect(0, 0, 60, 84);
    window.__pics = { [k]: [{ at: Date.now() - 3600e3, src: "desktop", img: cv.toDataURL("image/jpeg") }, { at: Date.now() - 3500e3, src: "saved", img: cv.toDataURL("image/png") }] }; }, rows[0].k);

  const L = await page.evaluate(() => cqList().map((r) => [r.f, cqWhy(r)]));
  ok(JSON.stringify(L.map((x) => x[0])) === "[12,40]", `queued: with a scan or the card opened (no sign you bid: left out); not tapped / set by hand / none / cart / others' / no scan (${JSON.stringify(L)})`);
  ok(L[0][0] === 12, "a win with a scan comes first");
  ok(L.some((x) => x[1] === "opened only") && L.some((x) => x[1] === "no card") && !L.some((x) => x[0] === 570 || x[0] === 60), "says why each win is there");
  ok(await page.evaluate(() => cqList(true).some((r) => r.f === 50) && !cqList().some((r) => r.f === 50)), "a win with no scan and nothing in its title is folded away (Derek: \"no scan, so I can't make a confirmation\")");

  // the dashboard button opens it
  await page.evaluate(() => dashOpen(true));
  const btn = await page.$("#dash .dcq");
  ok(!!btn && /confirm wins\s*\d/.test(await btn.textContent()), "dashboard: \"confirm wins N\"");
  await btn.click();
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => CQ.on && location.hash === "#confirm" && getComputedStyle(document.querySelector("#cq")).display === "block"), "opens full screen at #confirm");
  await page.waitForFunction(() => !CQ_LOG_RUN && cqLog().at > 0, null, { timeout: 10000 });
  const lg = await page.evaluate(() => ({ n: window.__exports, q: cqList().map((r) => r.f), rows: cqLog().rows.map((r) => r.f) }));
  ok(lg.n >= 5 && lg.q.includes(77) && !lg.q.includes(66) && JSON.stringify(lg.rows) === "[77]", `reads the whole log in windows and queues its older unconfirmed wins (${JSON.stringify(lg)})`);
  ok(await page.evaluate(() => /show 1 with no scan/.test(document.querySelector("#cq .cqall").textContent)), "the header offers the folded wins with no scan");

  // the count pills in the header filter the queue (Derek: "with a picture and some of these tabs are not tappable")
  const pills = await page.evaluate(() => [...document.querySelectorAll("#cq .cqh .cqg")].map((b) => [b.tagName, b.dataset.only]));
  ok(pills.length >= 2 && pills.every((p) => p[0] === "BUTTON" && p[1] != null), `header pills are buttons (${JSON.stringify(pills)})`);
  await page.click('#cq .cqh .cqg[data-only="0"]');
  const only0 = await page.evaluate(() => ({ f: cqList().map((r) => r.f), on: document.querySelector('#cq .cqh .cqg[data-only="0"]').classList.contains("on") }));
  ok(only0.on && only0.f.includes(12) && only0.f.includes(40) && !only0.f.includes(570), `"to confirm" shows only those (${JSON.stringify(only0)})`);
  await page.click('#cq .cqh .cqg[data-only="0"]');
  ok(await page.evaluate(() => !document.querySelector('#cq .cqh .cqg[data-only="1"]')), 'no "did you win?" pill (Derek: "only confirm cards that we KNOW we won")');
  ok(await page.evaluate(() => CQ.only === "" && cqList().length === cqCounts().n[0] + cqCounts().n[1]), "a second tap shows every win again");
  await page.evaluate(() => { CQ.only = "pic"; CQ.key = ""; cqPaint(); });
  ok(await page.evaluate(() => cqList().every((r) => cqPicN(r) > 0) && cqList().length < cqCounts().n[0] + cqCounts().n[1]), "with a picture filters the queue, counts stay whole");
  await page.evaluate(() => { CQ.only = ""; CQ.key = ""; cqPaint(); });


  // the picture of what was scanned (Derek, 2026-12-15: "i want to see the image of what was scanned")
  await page.waitForFunction(() => !!document.querySelector("#cq .cqpicb img"), null, { timeout: 10000 });
  const pic = await page.evaluate(() => ({ th: document.querySelectorAll("#cq .cqthumbs button").length, cap: document.querySelector("#cq .cqpic .src").textContent, asks: window.__picAsks.length }));
  ok(pic.th === 2 && /saved with the win/.test(pic.cap) && /1 of 2/.test(pic.cap) && pic.asks >= 1 && pic.asks <= 4, `the scan's picture shows above what it read, newest first, a thumbnail per scan (${JSON.stringify(pic)})`);
  await page.click("#cq .cqthumbs button:nth-child(2)");
  ok(await page.evaluate(() => /desktop scan/.test(document.querySelector("#cq .cqpic .src").textContent)), "a thumbnail switches the picture");
  // a picture of an earlier card (Derek, 2026-12-15: desktop pictures of a Mega Starmie, the phone read the Mewtwo VSTAR he won at 3:17)
  const warn = await page.evaluate((k) => { const r = cqList(true).find((x) => x.k === k); return cqPicWarn(r, [{ at: 2000e9, src: "phone", rd: { n: "Mewtwo VSTAR" } }], { at: 1000e9, n: "Mega Starmie ex" }) + "|" + cqPicWarn(r, [{ at: 2000e9, src: "phone", rd: { n: "Mewtwo VSTAR" } }], { at: 2001e9, n: "Mewtwo VSTAR" }); }, rows[0].k);
  ok(/later phone scan .* read Mewtwo VSTAR/.test(warn) && /earlier card/.test(warn) && /\|$/.test(warn), "a picture older than a scan that read another card says so; the newest one does not: " + warn.replace(/<[^>]+>/g, ""));
  await page.click("#cq .cqpicb");
  ok(await page.evaluate(() => !!document.querySelector("#cq .cqbig img")), "a click enlarges it");
  await page.keyboard.press("Escape");
  ok(await page.evaluate(() => !document.querySelector("#cq .cqbig") && CQ.on), "Esc closes the large picture, not the queue");
  // only this lot's card (Derek: a Starmie V win showed the Charizard VMAX and Gardevoir before it, "too long/early to show")
  const pk = await page.evaluate(() => { const r = { k: "zz", st: 100000, at: 200000, n: "Starmie V", lab: "view" };
    const pics = [{ at: 150000, n: "Gardevoir ex", src: "desktop" }, { at: 140000, n: "Starmie V", src: "desktop" }, { at: 120000, n: "Charizard VMAX", src: "desktop" }, { at: 60000, n: "Starmie V", src: "desktop" }, { at: 190000, src: "saved" }];
    const k = cqPicKeep(r, pics), none = cqPicKeep({ k: "zy", st: 100000, n: "" }, [{ at: 150000, n: "A" }, { at: 140000, n: "B" }]);
    return { k: k.map((p) => p.n || p.src), left: k.left, none: none.length }; });
  ok(JSON.stringify(pk.k) === '["Starmie V","saved"]' && pk.left === 3, `pictures read as another card, or from before the lot, are left out (${JSON.stringify(pk)})`);
  ok(pk.none === 2, "with no name to go by, every picture from the lot stays");
  const noPic = await page.evaluate(async (k) => { CQ_PICS.set(k, []); const r = cqRows().find((x) => x.k === k); return cqPicHTML(Object.assign({}, r, { at: CQ_PIC_FROM - 864e5 }), cqReadsOf(r)); }, rows[9].k); // a win from before Dec 16 (the fixture rows are 2 days old, so after Dec 18 they no longer are)
  ok(/phone kept only the text of scans before Dec 16/.test(noPic), "an old phone scan says why there is no picture: " + noPic.replace(/<[^>]+>/g, " ").trim());

  // the first win: scan read + its candidates, nothing chosen
  const first = await page.evaluate(() => ({ read: document.querySelector("#cq .cqread b").textContent, tiles: [...document.querySelectorAll("#cq .cqt")].map((t) => ({ id: t.dataset.id, on: t.classList.contains("on"), tags: t.querySelector(".cqtags") ? t.querySelector(".cqtags").textContent : "" })), go: !!document.querySelector("#cq .cqgo") }));
  ok(first.read === a.n, "shows what the scan read");
  ok(first.tiles[0] && first.tiles[0].id === a.id && /scan pick/.test(first.tiles[0].tags) && /sure/.test(first.tiles[0].tags), "the scan's sure pick is first, tagged");
  ok(first.tiles.every((x) => !x.on) && !first.go, "nothing is preselected and there is no Confirm until a tap");
  await page.keyboard.press("Enter");
  ok((await page.evaluate(() => window.__posts.filter((m) => m.type === "cardcomp-log-edit").length)) === 0, "Enter with nothing chosen saves nothing");

  // pick, confirm, undo, confirm again
  await page.keyboard.press("1");
  ok(await page.evaluate((id) => CQ.sel === id && !!document.querySelector("#cq .cqgo"), a.id), "1 chooses the first card and shows Confirm");
  const prs = await page.evaluate(() => [...document.querySelectorAll("#cq [data-pr]")].length);
  ok(prs === Object.keys(a.px).length || Object.keys(a.px).length < 2, `printing chips for every printing (${prs})`);
  await page.keyboard.press("Enter");
  ok(await page.evaluate(() => !!CQ.pend && window.__posts.filter((m) => m.type === "cardcomp-log-edit").length === 0 && !!document.querySelector("#cq .cqundo")), "Confirm holds the save with Undo showing");
  ok(await page.evaluate(() => cqCur(cqList()).f !== 12), "and moves to the next win");
  await page.keyboard.press("z");
  ok(await page.evaluate((id) => !CQ.pend && cqCur(cqList()).f === 12 && CQ.sel === id, a.id), "Z undoes: back on that win with the card still chosen");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(4400);
  const post = await page.evaluate(() => window.__posts.filter((m) => m.type === "cardcomp-log-edit"));
  ok(post.length === 1 && post[0].card && post[0].card.id === a.id && post[0].card.label === "fixed" && post[0].card.confirmedFrom === "queue" && post[0].req && /^cq/.test(post[0].req), "after the hold: the log edit, label fixed, confirmedFrom queue");
  ok(post[0] && post[0].key.seller === "sellerA" && post[0].key.at === rows[0].at && post[0].key.startedAt === rows[0].st, "for that win's key");
  ok(post[0] && post[0].card.cond === "NM", "condition NM when the seller showed none");
  ok(await page.evaluate(() => { const r = loadLots().find((x) => x.f === 12); return r.lab === "fixed" && !cqWhy(r); }), "the win leaves the queue (this browser's row is fixed)");

  // opened only: the card opened is a candidate; a save the log refuses comes back
  const cur = await page.evaluate(() => { const r = cqCur(cqList()); return { f: r.f, tags: [...document.querySelectorAll("#cq .cqt")].map((t) => t.dataset.id + ":" + (t.querySelector(".cqtags") ? t.querySelector(".cqtags").textContent : "")) }; });
  if (cur.f === 40) ok(cur.tags.some((x) => x.startsWith(c3.id + ":") && /you opened/.test(x)), "opened only: the card opened is offered, tagged");
  await page.evaluate(() => { const r = cqList().find((x) => x.f === 40); CQ.key = r.k; cqPaint(); });
  await page.evaluate(() => { window.__ackOk = false; });
  await page.keyboard.press("1"); await page.keyboard.press("Enter");
  await page.evaluate(() => cqFlush());
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => cqList().some((r) => r.f === 40) && /Not saved/.test(CQ.err) && !!document.querySelector("#cq .cqerr")), "a save the log refuses puts the win back, with the reason");
  await page.evaluate(() => { window.__ackOk = true; });

  // no sign you bid: never asked (Derek, 2026-12-15: "only confirm cards that we KNOW we won, not confirm if a card was a win or not")
  ok(await page.evaluate(() => !cqList(true).some((r) => r.f === 570 || r.f === 60) && !cqSkipped().some((r) => r.f === 570)), "wins with no sign you bid are left out of the queue, even under show all");

  // none of these (on a folded win: show them first)
  await page.click("#cq .cqall");
  ok(await page.evaluate(() => CQ.all && cqList().some((r) => r.f === 50)), "show: the wins with no scan join the end of the queue");
  await page.evaluate(() => { const r = cqList().find((x) => x.f === 50); CQ.key = r.k; cqPaint(); });
  ok(await page.evaluate(() => !!document.querySelector("#cq .cqnoscan")), "a win with no scan says so");
  await page.keyboard.press("n");
  await page.evaluate(() => cqFlush());
  const np = await page.evaluate(() => window.__posts.filter((m) => m.type === "cardcomp-log-edit").pop());
  ok(np && np.rowPatch && np.rowPatch.noCard > 0 && !np.card, "None of these saves noCard on the log row, no card");
  ok(await page.evaluate(() => !cqList().some((r) => r.f === 50)), "and the win stops coming back");

  // skip
  const n0 = await page.evaluate(() => cqList().length), sk0 = await page.evaluate(() => cqCur(cqList()).k), e0 = await page.evaluate(() => window.__posts.filter((m) => m.type === "cardcomp-log-edit").length);
  await page.keyboard.press("s");
  ok(await page.evaluate(([n0, e0]) => cqList().length === n0 - 1 && window.__posts.filter((m) => m.type === "cardcomp-log-edit").length === e0, [n0, e0]), "Skip saves nothing and moves the win to Skipped");
  ok(await page.evaluate((k) => cqSkipped().some((r) => r.k === k) && !!JSON.parse(localStorage.getItem("cardcomp_confirm_skip"))[k], sk0), "a skipped win is kept across visits");
  // Skipped tab: open it again, then back
  await page.click('#cq .cqtabs [data-v="skip"]');
  ok(await page.evaluate(() => document.querySelectorAll("#cq .cqlist tbody tr").length === 1), "the Skipped tab lists it");
  await page.click("#cq .cqopen");
  ok(await page.evaluate((k) => CQ.rev === k && /you skipped/.test(document.querySelector("#cq .cqrevb").textContent) && !!document.querySelector("#cq .cqrevx"), sk0), "Open shows that win, with Back to Skipped");
  await page.keyboard.press("s");
  ok(await page.evaluate(() => !CQ.rev && CQ.view === "skip" && !!document.querySelector("#cq .cqlist")), "S goes back to the list");
  await page.click('#cq .cqtabs [data-v="todo"]');

  // phone scans: asked for each queued win with its window; the phone's tap comes first
  const ask = await page.evaluate(() => window.__posts.filter((m) => m.type === "cardcomp-reads-get"));
  ok(ask.length >= 1 && ask[0].wins.every((w) => w.k && w.to > w.from && w.from > 0), `phone scans asked for with each win's window (${ask.length} request)`);
  await page.evaluate(({ k, id }) => { const c = cqReads(); c[k] = { t: Date.now(), r: [{ at: 1, read: { n: "X" }, sug: "", ids: [], pic: [], sure: false, top: "", tapped: id }] }; CQ.key = k; cqPaint(); }, { k: rows[1].k, id: d4.id });
  ok(await page.evaluate((id) => { const t = document.querySelector("#cq .cqt"); return t && t.dataset.id === id && /tapped on phone/.test(t.textContent); }, d4.id), "a card tapped on the phone during the lot is offered first");

  // search
  await page.keyboard.press("/");
  await page.keyboard.type(a.n + " " + a.num);
  await page.waitForTimeout(400);
  ok(await page.evaluate((id) => !!CQ.res && CQ.res.includes(id), a.id), "search by name and number finds the card");
  await page.keyboard.press("Escape");
  ok(await page.evaluate(() => CQ.res === null), "Esc in the search goes back to the matches");

  // lotRow keeps what the queue needs only for unconfirmed wins
  const lr = await page.evaluate(() => {
    const rec = { seller: "s", at: 2, startedAt: 1, final: 5, me: true, winner: "me", sellerCond: "LP", recog: { at: 1, manual: true, read: { name: "Pikachu", number: "58" }, sug: { id: "base1-58" }, ids: ["base1-58"], pic: { top: "base1-58", s: 0.6, sure: true, group: ["base1-58"] } } };
    const tap = Object.assign({}, rec, { card: { id: "base1-58", n: "Pikachu", label: "tap" } });
    return { a: lotRow(rec), b: lotRow(tap), n: lotRow(Object.assign({}, rec, { noCard: 9 })) };
  });
  ok(lr.a.rc && lr.a.rc.sg === "base1-58" && lr.a.rc.su && lr.a.sc === "LP" && lr.a.rc.r.n === "Pikachu", "lotRow keeps the scan and seller condition of an unconfirmed win");
  ok(!lr.b.rc && !lr.b.sc, "but not of a tapped win");
  ok(lr.n.nc === 9, "and \"none of these\" from the log");
  const nb = await page.evaluate(() => {
    const rec = { seller: "s", at: 1003, startedAt: 1001, final: 570, me: true, winner: "me", src: "phone", hist: [] };
    return { ph: lotRow(rec), led: lotRow(Object.assign({}, rec, { hist: [{ t: 2, u: "me", a: 5 }] })), max: lotRow(Object.assign({}, rec, { at: 99999, placedMax: 9 })),
      long: lotRow(Object.assign({}, rec, { at: 99999 })), not: lotRow(Object.assign({}, rec, { notMine: 5 })) };
  });
  ok(nb.ph.nb === 1 && nb.ph.fs === 1, "lotRow: no lead, bid or max seen = no bid trace; already sold when first seen");
  ok(!nb.led.nb && !nb.max.nb && nb.long.nb === 1 && !nb.long.fs, "a lead or a max is a bid; a long lot is not first-seen-sold");
  ok(nb.not.me === false, "a log row marked notMine is not your win");

  // sort (Derek, 2026-12-15: "sort to confirms by date, by dollar value"), kept across visits
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.click('#cq .cqsort [data-so="lo"]');
  const lo = await page.evaluate(() => ({ f: cqList().map((r) => r.f), saved: localStorage.getItem("cardcomp_confirm_sort") }));
  ok(lo.f.length >= 1 && lo.f.every((v, i) => !i || v >= lo.f[i - 1]) && lo.saved === "lo", `$ low sorts by price paid, saved (${JSON.stringify(lo)})`);
  await page.click('#cq .cqsort [data-so="new"]');
  ok(await page.evaluate(() => { const a = cqList().map((r) => r.at); return a.every((v, i) => !i || v <= a[i - 1]); }), "Newest sorts by the win's date");
  await page.click('#cq .cqsort [data-so="best"]');

  // Done: every decision, open one and change it
  await page.click('#cq .cqtabs [data-v="done"]');
  const dn = await page.evaluate(() => [...document.querySelectorAll("#cq .cqlist tbody tr")].map((t) => t.textContent.replace(/\s+/g, " ")));
  ok(dn.length >= 2 && dn.some((x) => /\$12\.00/.test(x)) && dn.some((x) => /none of these/.test(x)), `the Done tab lists each decision (${dn.length})`);
  if (process.env.SHOTDIR) await page.screenshot({ path: process.env.SHOTDIR + "/done-list.png" });
  const k12 = rows[0].k;
  await page.evaluate((k) => cqReopen(k), k12);
  ok(await page.evaluate((id) => CQ.sel === id && /You chose/.test(document.querySelector("#cq .cqrevb").textContent) && /Save change/.test(document.querySelector("#cq .cqgo").textContent), a.id), "Open on a confirmed win: your card chosen, Save change");
  // a Korean copy (Derek: "this one is a korean variant of the umbreon v"): priced at Korean sales, never the English market
  await page.evaluate(() => { window.__zhAsk = 0; zhLookup = async (c, fl) => { window.__zhAsk++; window.__zhFl = fl; await new Promise((r) => setTimeout(r, 150)); return { ok: true, fl, hits: [], sold: [] }; }; zhPick = () => ({ use: "sold", sold: { est: 41.5 }, list: null }); });
  await page.click('#cq [data-fl="ko"]');
  ok(await page.evaluate(() => /Checking/.test(document.querySelector("#cq .cqgo").textContent) && document.querySelector("#cq .cqgo").disabled), "while the Korean price is looked up, Confirm waits");
  await page.waitForFunction(() => !document.querySelector("#cq .cqgo").disabled, null, { timeout: 5000 });
  if (process.env.SHOTDIR) await page.screenshot({ path: process.env.SHOTDIR + "/review-korean.png" });
  ok(await page.evaluate(() => window.__zhFl === "ko" && /Korean copy \$41\.50/.test(document.querySelector("#cq .cqchk").textContent)), "shows the Korean copy's price against what you paid");
  await page.keyboard.press("Enter"); await page.evaluate(() => cqFlush());
  const ko = await page.evaluate(() => window.__posts.filter((m) => m.type === "cardcomp-log-edit").pop());
  ok(ko && ko.card && ko.card.n === "한 " + ko.card.n.slice(2) && ko.card.fl === "ko" && ko.card.condMarket === 41.5 && ko.card.zh === "sold" && ko.card.id === a.id, "saves 한 <card> with fl ko at the Korean price");
  ok(await page.evaluate((k) => { const r = loadLots().find((x) => x.k === k); return r.zh === 1 && r.m === 41.5 && /^한 /.test(r.n) && /한/.test(cqChoice(cqHist()[k])); }, k12), "your stats and the Done list show the Korean copy");
  ok(await page.evaluate(() => CQ.view === "done" && !CQ.rev), "after a change: back on the Done list");
  // changed to none of these: the card comes off the log row
  await page.evaluate((k) => cqReopen(k), k12);
  await page.keyboard.press("n"); await page.evaluate(() => cqFlush());
  const nn = await page.evaluate(() => window.__posts.filter((m) => m.type === "cardcomp-log-edit").pop());
  ok(nn && nn.clear === true && nn.rowPatch && nn.rowPatch.noCard > 0, "card -> none of these clears the card and sets noCard in one edit");
  // decisions made elsewhere come from the log
  const lh = await page.evaluate(() => { const H = {}; const was = CQ_HIST; CQ_HIST = H;
    const rec = { seller: "z", startedAt: 1, at: 2, final: 9, me: true, card: { id: "x", n: "Pikachu", cond: "LP", label: "fixed", confirmedFrom: "queue", fixedAt: 5 } };
    const out = [cqHistOf(rec), cqHistOf({ notMine: 7 }), cqHistOf({ me: true, card: { label: "tap" } })]; CQ_HIST = was; return out; });
  ok(lh[0] && lh[0].kind === "card" && lh[0].card.c === "LP" && lh[1].kind === "not" && lh[2] === null, "log rows decided in the queue read as Done entries; a tapped card does not");
  await page.click('#cq .cqtabs [data-v="todo"]');
  await page.focus("#cqq");
  // typing is never undone by a repaint (Derek, 2026-12-15: "typing into the search is a bit jittery")
  await page.keyboard.type("pika", { delay: 30 });
  await page.evaluate(() => cqPaint());   // a picture or a read landing mid-word
  await page.keyboard.type("chu ", { delay: 30 });
  await page.waitForTimeout(400);
  await page.evaluate(() => cqPaint());
  const typed = await page.evaluate(() => { const q = document.querySelector("#cqq"); return { v: q.value, f: document.activeElement === q, at: q.selectionStart, cq: CQ.q }; });
  ok(typed.v === "pikachu " && typed.f && typed.at === 8 && typed.cq === "pikachu", `a repaint keeps every keystroke, the trailing space and the caret (${JSON.stringify(typed)})`);
  // the same search as the main box
  const same = await page.evaluate(() => { const out = []; for (const q of ["charizard base", "pikachu 58/102", "umbreon vmax", "mew ex"]) {
    const ids = cqFind(q), P = parse(q), S = searchCards(P, { all: true, lang: P.f.jp ? "jp" : LANG });
    const main = S.res.slice().sort(S.newestFirst ? (a, b) => ((b.y || 0) - (a.y || 0)) || ((b.o || 0) - (a.o || 0)) || ((b.score || 0) - (a.score || 0)) : (a, b) => ((b.score || 0) - (a.score || 0)) || ((b.y || 0) - (a.y || 0)) || ((b.o || 0) - (a.o || 0))).slice(0, 12).map((c) => c.id);
    out.push([q, ids.length, JSON.stringify(ids) === JSON.stringify(main)]); } return out; });
  ok(same.every((x) => x[1] > 0 && x[2]), `search uses the main search's engine and order (${JSON.stringify(same)})`);
  const ex = await page.evaluate(() => cqFind("mew").map((id) => BY_ID.get(id).n));
  ok(ex.length && ex.every((n) => !/mewtwo/i.test(n)), `exact names as in the main box: "mew" never lists Mewtwo (${ex.slice(0, 4).join(", ")})`);
  await page.evaluate(() => { const q = document.querySelector("#cqq"); q.value = ""; CQ.qv = ""; cqSearch(""); cqPaint(); });
  // the phone's and this browser's copy of one lot (titles differing in spacing) are one win in the queue
  const tw = await page.evaluate(() => {
    const d = { k: "sx|1|100000", s: "sx", t: "pokemon singles #8", f: 2, w: "me", at: 100000, me: true };
    const p = { k: "sx|2|120000", s: "sx", t: "pokemon singles  #8", f: 2, w: "me", at: 120000, me: true, src: "phone" };
    const other = Object.assign({}, p, { k: "sx|3|9e5", at: 900000 });
    const was = CQ_HIST; CQ_HIST = {}; const a = cqUntwin([d, p, other]).map((r) => r.k);
    CQ_HIST = { [d.k]: { at: 1, kind: "card", row: d } }; const b = cqUntwin([p, other]).map((r) => r.k); CQ_HIST = was;
    return { tw: lotTwin(d, p), a, b }; });
  ok(tw.tw && JSON.stringify(tw.a) === JSON.stringify(["sx|1|100000", "sx|3|9e5"]), `two copies of one lot show once (${JSON.stringify(tw)})`);
  ok(JSON.stringify(tw.b) === JSON.stringify(["sx|3|9e5"]), "confirming one copy takes the other out of the queue (the pkmonthunder win that did not advance)");
  // titles the two devices read differently ("ALL SALES FINAL." vs "Bid #22", dragonsdenshop): one lot when they ended within 20 s
  const tt = await page.evaluate(() => { const d = { s: "dd", t: "Bid #22", f: 36, w: "me", at: 100000 }, p = { s: "dd", t: "ALL SALES FINAL.", f: 36, w: "me", at: 101000, src: "phone" };
    return [lotTwin(d, p), lotTwin(d, Object.assign({}, p, { at: 143000 })), lotTwin(d, Object.assign({}, p, { f: 7 }))]; });
  ok(JSON.stringify(tt) === "[true,false,false]", `copies with different titles fold only when they ended within 20 s, same price and winner (${JSON.stringify(tt)})`);
  const st = require("vm"); const sx = { module: { exports: {} }, console, chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } }, setTimeout, clearTimeout };
  try { st.runInNewContext(fs.readFileSync(path.join(ROOT, "extension/store.js"), "utf8") + ";this.__s=sameLotAcross;", sx); const f = sx.__s;
    const d = { seller: "dd", title: "Bid #22", final: 36, winner: "me", at: 100000 }, p = { seller: "dd", title: "ALL SALES FINAL.", final: 36, winner: "me", at: 101000, src: "phone" };
    ok(f(d, p) && !f(d, Object.assign({}, p, { at: 143000 })) && f(Object.assign({}, d, { title: "x" }), Object.assign({}, p, { title: "x", at: 200000 })), "store.js folds the log's two copies the same way");
  } catch (e) { ok(false, "store.js sameLotAcross: " + e.message); }
  // wins with a picture come first
  const pf = await page.evaluate(() => { CQ.sort = "best"; const L0 = cqList(); const last = L0[L0.length - 1]; CQ_HAS.set(last.k, 2); const L1 = cqList(), i = L1.findIndex((r) => r.k === last.k), ok = L1.every((r, j) => j <= i || cqPicN(r) === 0) && L1.slice(0, i).every((r) => cqPicN(r) > 0); CQ_HAS.delete(last.k); return { first: i >= 0 && ok, n: cqCounts().pic }; });
  ok(pf.first, "Best first puts a win with a scan picture at the top (Derek: \"only really able to confirm wins easily if there is a picture\")");

  // the Pull Sheet's copy (purchases.csv): the same CSV as "export purchases", "Not my win" left out
  const pu = await page.evaluate(async () => { skuFetch = async () => ({}); localStorage.removeItem("cardcomp_purch_sync");
    const pre = { ext: !!WN_EXT, run: !!PURCH_RUN }; for (let i = 0; i < 900 && PURCH_RUN; i++) await new Promise((r) => setTimeout(r, 100));
    const st = await purchasesSync("test"); const m = (window.__purch || []).pop(); const lines = m ? m.csv.split("\n") : [];
    const again = await purchasesSync("test", 3600e3);
    return { pre, st, head: lines[0], prices: lines.slice(1).map((l) => l.split(",")[11]), again, saved: JSON.parse(localStorage.getItem("cardcomp_purch_sync") || "{}") }; });
  ok(pu.st && pu.st.ok && /^Key,Won,Won At,Seller,Card,/.test(pu.head || "") && pu.saved.ok && pu.saved.wins > 0, `sends the purchases CSV to the extension (${JSON.stringify({ pre: pu.pre, st: pu.st, n: pu.prices.length })})`);
  ok(pu.prices.includes("570.00") && !pu.prices.includes("8.00"), `others' wins are not in it; the $570 win set back to yours above is (${pu.prices.join(" ")})`);
  ok(pu.again === null, "not again within the hour");
  await page.keyboard.press("Escape");   // out of the search box
  await page.keyboard.press("Escape");
  ok(await page.evaluate(() => !CQ.on && DASH.on), "Esc closes it, back on the dashboard");
  await page.close();
}

// extension/scanpics.js in a real browser (IndexedDB, OffscreenCanvas): this computer's frames cut to the card, the
// pictures saved with wins on GitHub, one save per desktop win
async function picChecks(browser, base) {
  console.log("3. scanpics.js");
  const page = await browser.newPage();
  page.on("pageerror", (e) => { console.log("  FAIL page error: " + e.message); fails++; });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
  await page.goto(base + "/index.html?nodata");
  await page.addScriptTag({ content: "var LOG = { owner: 'o', repo: 'r', branch: 'main' }; var token = async () => 'tok'; var module = { exports: {} };" });
  await page.addScriptTag({ content: fs.readFileSync(path.join(ROOT, "extension/scanpics.js"), "utf8") });
  const r = await page.evaluate(async () => {
    const t0 = Date.now() - 3600e3, cv = document.createElement("canvas"); cv.width = 1000; cv.height = 600;
    const g = cv.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, 1000, 600); g.fillStyle = "#e33"; g.fillRect(400, 150, 200, 300);
    const frame = cv.toDataURL("image/jpeg", 0.9);
    await new Promise((ok) => { const q = indexedDB.open("cardcomp-recog", 2); q.onupgradeneeded = () => { q.result.createObjectStore("frames", { keyPath: "id", autoIncrement: true }); q.result.createObjectStore("lots", { keyPath: "key" }); };
      q.onsuccess = () => { const tx = q.result.transaction("lots", "readwrite"), st = tx.objectStore("lots");
        st.put({ key: t0, at: t0, seller: "sellerA", frames: [{ n: 1, img: frame }], reads: [{ n: 1, read: { name: "X", box: [400, 250, 600, 750] } }] });
        st.put({ key: t0 + 5000, at: t0 + 5000, seller: "other", frames: [{ n: 1, img: frame }], reads: [{ n: 1, read: { name: "Y", box: [0, 0, 1000, 1000] } }] });
        st.put({ key: t0 + 9000, at: t0 + 9000, seller: "sellerB", frames: [{ n: 1, img: frame }, { n: 1, img: frame }], reads: [{ n: 1, read: { name: "Charizard VMAX" } }, { n: 1, src: "cardsight", read: { name: "Q" } }, { n: 1, read: { name: "Starmie V" } }] });   // pre-start reads joined: numbers repeat
        st.put({ key: t0 - 600000, at: t0 - 600000, seller: "sellerA", frames: [{ n: 1, img: frame }], reads: [{ n: 1, read: { name: "Z" } }] });
        tx.oncomplete = () => { q.result.close(); ok(); }; }; });
    const day = spDay(t0), names = [`${t0 + 1000}-sellera.jpg`, `${t0 + 2000}-someone-else.jpg`, `${t0 - 900000}-sellera.jpg`, "notes.txt"], calls = [];
    const fetch2 = async (u, o) => { calls.push(String(u)); if (/scan-pics\/[\d-]+\?/.test(u)) return { ok: true, status: 200, json: async () => names.map((n) => ({ type: "file", name: n })) };
      if (/\.jpg/.test(u)) return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([255, 216, 255, 1])], { type: "image/jpeg" }) }; return { ok: false, status: 404 }; };
    const res = await scanPics([{ k: "w", seller: "sellerA", from: t0 - 120000, to: t0 + 60000 }], { fetch: fetch2, token: "tok" });
    const p = res.pics.w || [], local = p.find((x) => x.src === "desktop");
    const dim = local ? await new Promise((ok) => { const im = new Image(); im.onload = () => ok([im.width, im.height]); im.src = local.img; }) : null;
    const puts = []; const fetch3 = async (u, o) => { puts.push({ u: String(u), b: JSON.parse(o.body) }); return { ok: true, status: 201 }; };
    const rec = { me: true, sold: true, startedAt: t0 - 50000, at: t0 + 30000, seller: "sellerA" };
    const s1 = await scanPicSave(rec, { fetch: fetch3, token: "tok" }), s2 = await scanPicSave(rec, { fetch: fetch3, token: "tok" });
    const lost = await scanPicSave({ me: false, sold: true, startedAt: t0 - 40000, at: t0 + 30000, seller: "sellerA" }, { fetch: fetch3, token: "tok" });
    const phone = await scanPicSave({ me: true, sold: true, src: "phone", startedAt: t0 - 30000, at: t0 + 30000, seller: "sellerA" }, { fetch: fetch3, token: "tok" });
    const rb = await scanPics([{ k: "b", seller: "sellerB", from: t0, to: t0 + 60000 }], { fetch: async () => ({ ok: false, status: 404 }), token: "" });
    return { bn: (rb.pics.b || []).map((x) => x.n), n: p.length, srcs: p.map((x) => x.src), dim, gets: calls.filter((u) => /\.jpg/.test(u)).length, s1, s2, lost, phone, puts: puts.length, day };
  });
  ok(r.n === 2 && r.srcs.join() === "desktop,saved", `a win's pictures: this computer's frame of that seller in the window and the one saved with it, not another seller's or an older lot's (${JSON.stringify(r.srcs)})`);
  ok(JSON.stringify(r.bn) === '["Charizard VMAX","Starmie V"]', `each frame says what it was read as, also when a lot's record repeats read numbers (${JSON.stringify(r.bn)})`);
  ok(r.dim && r.dim[1] <= 420 && r.dim[0] < r.dim[1], `the frame is cut to the card's box (${JSON.stringify(r.dim)})`);
  ok(r.gets === 1, "only the saved picture inside the window and of that seller is downloaded");
  ok(/^scan-pics\/\d{4}-\d\d-\d\d\/\d{13}-sellera\.jpg$/.test(r.s1 || "") && r.s2 === null && r.lost === null && r.phone === null && r.puts === 1, `a desktop win saves one picture; again, a loss or a phone win nothing (${r.s1})`);
  await page.close();
}

async function stackChecks(browser, base) {
  console.log("4. stack cards");
  // locopen.js: joins each row's set, number and market from pricecheck.json by SKU; a 404 is "none yet", not an error
  const src = fs.readFileSync(path.join(ROOT, "extension/locopen.js"), "utf8");
  const ctx = { LOG: { owner: "o", repo: "r", branch: "main" }, token: async () => "t", module: { exports: {} }, Date, JSON, Map, String, Promise };
  require("vm").runInNewContext(src, ctx);
  const files = { "locations-open.json": { v: 1, built: "x", rows: [{ b: "41", pos: "#3", n: "Pikachu", num: "58/102", c: "Near Mint", pr: "Unlimited", sku: "11", q: 1, d: "2026-12-10" }, { b: "41", pos: "#4", n: "Gone", num: "1", c: "Near Mint", pr: "Normal", sku: "99", q: 1, d: "2026-12-10" }, { b: "41", pos: "#5", n: "Bad", sku: "12", d: "12/10/2026" }], landed: [{ k: "sellerA|1|2", b: "41", d: "2026-12-10", c: "Near Mint" }] },
    "pricecheck.json": { v: 2, cols: ["sku", "qty", "price", "market", "directLow", "low", "marketThen", "since", "name", "set", "num", "cond", "line", "rarity"], rows: [["11", 1, 2, 1.5, 0, 1, 1, "2026-12-10", "Pikachu", "Base Set", "58/102", "Near Mint", "Pokemon", "Common"]] } };
  const calls = [];
  const f = async (u) => { calls.push(u); const k = Object.keys(files).find((x) => u.includes("/contents/" + x)); return k ? { ok: true, status: 200, text: async () => JSON.stringify(files[k]), json: async () => files[k] } : { ok: false, status: 404 }; };
  const r = await ctx.module.exports.locOpen({ fetch: f, force: true });
  ok(r.ok && r.rows.length === 2 && r.rows[0].s === "Base Set" && r.rows[0].m === 1.5 && r.rows[1].s === "" && r.landed.length === 1, `rows get their set and market by SKU; an unlisted SKU keeps none; a bad date is dropped (${JSON.stringify(r.rows.map((x) => x.s))})`);
  ok(calls.every((u) => /^https:\/\/api\.github\.com\/repos\/o\/r\/contents\/(locations-open|pricecheck)\.json\?ref=main$/.test(u)), "reads only those two files");
  const none = await ctx.module.exports.locOpen({ fetch: async () => ({ ok: false, status: 404 }), force: true });
  ok(!none.ok && none.none, "no file yet: says none, no error");

  // the app
  const D = JSON.parse(fs.readFileSync(path.join(ROOT, "data.json"), "utf8"));
  const mk = (c) => Math.max(...Object.values(c.px || {}).map((v) => (v.m != null ? v.m : v.l) || 0));
  const uniq = new Map(); D.cards.forEach((c) => { const k = c.s + "|" + c.num; uniq.set(k, (uniq.get(k) || 0) + 1); });
  const pool = D.cards.filter((c) => !c.sealed && !(c.lang && c.lang !== "en") && (c.game || "pkmn") === "pkmn" && c.num && /^\d+$/.test(c.num) && uniq.get(c.s + "|" + c.num) === 1 && c.px && mk(c) > 8 && mk(c) < 60 && Object.keys(c.px).length >= 2 && !/\(/.test(c.n));
  const [e, g, h, sc] = pool.slice(0, 4);
  const day = 86400000, t = new Date(); t.setHours(12, 0, 0, 0); const T = t.getTime() - 5 * day;
  const iso = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const W = { s: "sellerA", at: T, st: T - 50000, f: Math.round(mk(e) * 0.6), b: 3, w: "me", me: true, n: "", c: "", lab: "", m: 0, np: null, id: "", pr: "", t: "$1 start #9", sc: "LP", k: `sellerA|${T - 50000}|${T}` };
  const S = Object.assign({}, W, { s: "sellerB", at: T + 3600e3, st: T + 3550e3, k: `sellerB|${T + 3550e3}|${T + 3600e3}`, f: 9,
    rc: { a: T, src: "phone", r: { n: sc.n, s: sc.s, u: sc.num, t: "", y: "", f: "", l: "en" }, sg: sc.id, ids: [sc.id], pt: "", ps: 0, su: false, pg: [] } });
  const prOf = (c) => Object.keys(c.px)[1];
  const row = (c, b, pos, d, cond) => ({ b, pos, n: c.n, num: c.num, s: c.s, m: 0, l: "Pokemon", c: cond || "Lightly Played", pr: prOf(c), sku: "s" + pos, q: 1, d, cl: 0 });
  const locs = { ok: true, built: "b", rows: [row(e, "41", "#7", iso(T + 3 * day)), row(g, "99", "#1", iso(T + 2 * day)), row(h, "41", "#8", iso(T - 2 * day)),
    Object.assign(row(e, "41", "#9", iso(T + 3 * day)), { s: "" }), row(sc, "50", "#2", iso(T + 4 * day), "Near Mint")],
    landed: [{ k: `sellerA|${T - 900e3}|${T - 600e3}`, b: "41", d: iso(T + 3 * day), c: "Lightly Played" }] };
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  page.on("pageerror", (x) => { console.log("  FAIL page error: " + x.message); fails++; });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
  await page.addInitScript(([rows, locs]) => {
    localStorage.setItem("cardcomp_lots", JSON.stringify(rows)); window.__posts = [];
    const pm = window.postMessage.bind(window);
    window.postMessage = (m, o) => {
      const ack = (x) => setTimeout(() => pm(Object.assign({ req: m.req }, x), location.origin), 10);
      if (m && m.type === "cardcomp-log-export") ack({ type: "cardcomp-log-export-ack", ok: true, failed: [], rows: [] });
      if (m && m.type === "cardcomp-locs-get") { window.__locAsks = (window.__locAsks || 0) + 1; ack(Object.assign({ type: "cardcomp-locs-get-ack" }, locs)); }
      if (m && m.type === "cardcomp-reads-get") ack({ type: "cardcomp-reads-get-ack", ok: true, failed: [], reads: {} });
      if (m && m.type === "cardcomp-log-edit") { window.__posts.push(m); ack({ type: "cardcomp-log-edit-ack", ok: true }); }
      return pm(m, o);
    };
  }, [[W, S], locs]);
  await page.goto(base + "/index.html");
  await page.waitForFunction(() => window.__ready && typeof cqList === "function", null, { timeout: 90000 });
  await page.evaluate(() => { WN_EXT = true; });
  ok(await page.evaluate(() => !cqList().some((r) => r.s === "sellerA")), "before the stack cards arrive, a win with no scan is folded away");
  await page.evaluate(() => cqOpen(true));
  await page.waitForFunction(() => CQ_LOCS && CQ_LOCS.rows.length === 5, null, { timeout: 15000 });
  const r1 = await page.evaluate((k) => { CQ.key = k; cqPaint(); return { q: cqList().map((r) => r.s), c: cqCands(cqCur(cqList())).map((x) => [x.c.id, x.stack, x.loc && x.loc.pos, x.why.join("; ")]),
    head: (document.querySelector("#cq .cqstk") || {}).textContent || "", tiles: document.querySelectorAll("#cq .cqt").length, sel: CQ.sel }; }, W.k);
  ok(r1.q.includes("sellerA"), "with a stack card to offer, the win joins the queue");
  ok(r1.c.length === 1 && r1.c[0][0] === e.id && r1.c[0][1] && r1.c[0][2] === "#7", `offered: the uncosted card in the batch where this stream's wins landed, intaken after the win (${JSON.stringify(r1.c)})`);
  ok(/batch 41 #7/.test(r1.c[0][3]) && /this stream's wins are here/.test(r1.c[0][3]), "it says which batch and position, and why");
  ok(/In your stack, no cost yet/.test(r1.head) && r1.tiles === 1 && !r1.sel, "shown as its own group; nothing preselected");
  await page.click("#cq .cqt");
  const s1 = await page.evaluate((pr) => ({ pr: CQ.pr, cond: CQ.cond, loc: CQ.loc && CQ.loc.pos }), prOf(e));
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });   // SHOT=/path.png: a picture of the stack group
  ok(s1.pr === prOf(e) && s1.cond === "LP" && s1.loc === "#7", `picking it takes that row's printing and condition (${JSON.stringify(s1)})`);
  await page.keyboard.press("Enter");
  await page.evaluate(() => cqFlush());
  const post = await page.evaluate(() => window.__posts.pop());
  ok(post && post.card && post.card.id === e.id && post.card.loc && post.card.loc.b === "41" && post.card.loc.pos === "#7" && post.card.cond === "LP", "the log edit carries the card and which stack row it was");
  ok(await page.evaluate((k) => !CQ_LOCS.rows.some((x) => cqLocCands({ s: "sellerA", at: x.day * 864e5, f: 5, k: "z", sc: "" }, new Set()).some((y) => y.loc.pos === "#7")), W.k), "that row is not offered to another win");
  const r2 = await page.evaluate((k) => { CQ.key = k; cqPaint(); const c = cqCands(cqCur(cqList())); return c.map((x) => [x.c.id, !!x.stack, x.why.join("; ")]); }, S.k);
  ok(r2.length === 1 && r2[0][0] === sc.id && !r2[0][1] && /in your stack: batch 50 #2/.test(r2[0][2]), `a scan's card that sits uncosted in the stack is tagged on the scan tile, not repeated (${JSON.stringify(r2)})`);
  await page.close();
}

(async () => {
  try { await readsChecks(); } catch (e) { console.log("  FAIL " + (e && e.stack || e)); fails++; }
  const { srv, base } = await serve();
  const browser = await chromium.launch();
  try { await appChecks(browser, base); }
  catch (e) { console.log("  FAIL " + (e && e.stack || e)); fails++; }
  try { await picChecks(browser, base); }
  catch (e) { console.log("  FAIL " + (e && e.stack || e)); fails++; }
  try { await stackChecks(browser, base); }
  catch (e) { console.log("  FAIL " + (e && e.stack || e)); fails++; }
  await browser.close(); srv.close();
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
})();

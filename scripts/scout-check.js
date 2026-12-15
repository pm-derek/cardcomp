#!/usr/bin/env node
// Checks for the good-streamer marks (SCOUT). Made-up sellers and lots, no network.
//   node scripts/scout-check.js
// 1. scoutList in the real app (headless Chromium): sellers at or above your overall $/hr make the list, gold from 1.5x;
//    under 30 min sourcing or under 5 priced wins never; scoutPush posts cardcomp-scout-sellers once the extension is there.
// 2. scout-bg.js: the list is checked field by field before it is stored (bad names, junk numbers, too many rows).
// 3. scout.js on a mock Whatnot browse page: a good seller's show is outlined (by /user/ link or by the name as text),
//    other shows and the stream you are in are not; the pill lists them and ✕ hides it; no pill inside a stream; a new
//    list redraws; nothing is inserted inside Whatnot's show boxes.
const fs = require("fs"), path = require("path"), http = require("http"), vm = require("vm"), assert = require("assert");
let chromium; try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const ROOT = path.resolve(__dirname, "..");
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "  ok   " : "  FAIL ") + msg); if (!cond) fails++; };

const MOCK = `<!doctype html><html><head><title>Whatnot</title></head><body><div id="root">
<div class="grid">
  <div class="card"><a href="/live/aaaaaaaa-1111"><img alt=""><div class="t">$1 START SINGLES</div></a><a href="/user/GoodSeller"><span>GoodSeller</span></a><span>23 watching</span></div>
  <div class="card"><a href="/live/bbbbbbbb-2222"><div class="t">Vintage singles</div><div class="u">okseller</div></a><span>11 watching</span></div>
  <div class="card"><a href="/live/cccccccc-3333"><div class="t">Breaks all night</div></a><a href="/user/someoneelse">someoneelse</a></div>
  <div class="card"><a href="/live/dddddddd-4444"><div class="t">GoodSeller fan stream</div></a><a href="/user/fan1">fan1</a></div>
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
  console.log("1. scoutList in the app");
  const page = await browser.newPage();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
  const day = 86400000, t = Date.now() - 3 * day;
  const lots = [].concat(
    sitting("bigwin", t, 40, 6, 20, 17),          // 13 wins x ~$11 in 1 h
    sitting("midwin", t + day / 4, 40, 12, 20, 17), // 13 wins x ~$5
    sitting("thin", t + day / 2, 40, 16, 20, 17),   // 13 wins x ~$1
    sitting("short", t + day, 8, 4, 20, 17),        // 12 min only
    sitting("fewwins", t + 1.5 * day, 6, 4, 20, 17).concat(sitting("fewwins", t + 1.6 * day, 30, 3, 0, null).map((r) => Object.assign(r, { me: false, w: "other" }))));
  await page.addInitScript((rows) => { localStorage.setItem("cardcomp_lots", JSON.stringify(rows)); window.__posts = [];
    const pm = window.postMessage.bind(window); window.postMessage = (m, o) => { if (m && m.type === "cardcomp-scout-sellers") window.__posts.push(m); return pm(m, o); }; }, lots);
  await page.goto(base + "/index.html");
  await page.waitForFunction(() => typeof scoutList === "function" && typeof viewLots === "function", null, { timeout: 60000 });
  const L = await page.evaluate(() => scoutList());
  const names = L.list.map((o) => o.s);
  ok(names[0] === "bigwin" && L.list[0].tier === "great", `bigwin first and gold (${JSON.stringify(L.list[0])})`);
  ok(!names.includes("thin"), `thin (about $1 a win) left out, base $${L.base}/hr (${names.join(", ")})`);
  ok(!names.includes("short"), "under 30 min sourcing left out");
  ok(!names.includes("fewwins"), "under 5 priced wins left out");
  ok(L.list.every((o) => o.hr >= L.base && o.min >= 30 && o.wins >= 5), "every listed seller at or above the base, 30+ min, 5+ wins");
  ok(L.base >= 10, "base never under $10/hr");
  await page.evaluate(() => { WN_EXT = true; scoutPush(true); });
  const posts = await page.evaluate(() => window.__posts);
  ok(posts.length === 1 && posts[0].list.length === L.list.length && posts[0].base === L.base, "scoutPush posts the list to the extension");
  await page.evaluate(() => scoutPush());
  ok((await page.evaluate(() => window.__posts.length)) === 1, "a second push within 10 min waits");
  await page.close();
}

function bgChecks() {
  console.log("2. scout-bg.js");
  const store = {};
  const ctx = { Math, Date, Array, isFinite, Object, JSON, chrome: { storage: { local: { set: (o, cb) => { Object.assign(store, JSON.parse(JSON.stringify(o))); cb && cb(); } } } } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "extension", "scout", "scout-bg.js"), "utf8") + "\nthis.scoutHandle = scoutHandle; this.scoutClean = scoutClean;", ctx);
  let got = null;
  const handled = ctx.scoutHandle({ type: "cardcomp-scout-sellers", at: 5, base: 18, list: [
    { s: "goodseller", hr: 41.6, net: 300, wins: 12, min: 400, sell: 71, last: 123, tier: "great" },
    { s: "<img src=x onerror=alert(1)>", hr: 99 }, { s: "a", hr: 20 }, { s: "noRate", hr: "lots" },
    { s: "okseller", hr: 19, tier: "<b>" }] }, (r) => { got = r; });
  ok(handled && got && got.ok && got.n === 2, "stored 2 of 5 rows (bad names and a non-number rate dropped)");
  ok(store.scoutSellers.list[0].hr === 42 && store.scoutSellers.list[1].tier === "good" && store.scoutSellers.base === 18, "numbers rounded, unknown tier read as good");
  ok(!ctx.scoutHandle({ type: "cardcomp-other" }, () => {}), "other messages pass through");
  ok(ctx.scoutClean({ list: Array.from({ length: 500 }, (_, i) => ({ s: "seller" + i, hr: 20 })) }).list.length === 100, "at most 100 sellers");
}

async function pageChecks(browser, base) {
  console.log("3. scout.js on a mock Whatnot page");
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const listeners = [];
    window.__store = { scoutSellers: { at: Date.now(), base: 15, list: [
      { s: "GoodSeller", hr: 41, net: 300, wins: 12, min: 400, sell: 71, last: Date.now() - 86400000, tier: "great" },
      { s: "okseller", hr: 18, net: 90, wins: 5, min: 300, sell: 80, last: Date.now() - 3 * 86400000, tier: "good" }] } };
    window.chrome = { storage: { local: { get: (k, cb) => cb({ [k]: window.__store[k] }) }, onChanged: { addListener: (f) => listeners.push(f) } } };
    window.__setList = (v) => { window.__store.scoutSellers = v; listeners.forEach((f) => f({ scoutSellers: { newValue: v } }, "local")); };
  });
  const src = fs.readFileSync(path.join(ROOT, "extension", "scout", "scout.js"), "utf8");
  await page.goto(base + "/browse");
  const before = await page.evaluate(() => [...document.querySelectorAll(".card")].map((c) => c.innerHTML));
  await page.addScriptTag({ content: src });
  await page.waitForTimeout(300);
  const st = () => page.evaluate(() => ({
    marks: [...document.querySelectorAll("[data-ccscout]")].map((el) => ({ live: (el.querySelector('a[href*="/live/"]') || el).getAttribute("href"), lab: el.getAttribute("data-ccscout"), tier: el.getAttribute("data-ccscout-tier"), cls: el.className })),
    pill: (document.getElementById("ccscout-pill") || {}).textContent || "",
    after: getComputedStyle(document.querySelector("[data-ccscout]") || document.body, "::after").content }));
  let s = await st();
  ok(s.marks.length === 2, `two shows marked (${s.marks.map((m) => m.live).join(", ")})`);
  ok(s.marks.some((m) => m.live === "/live/aaaaaaaa-1111" && m.tier === "great" && m.cls === "card"), "GoodSeller's show by its /user/ link, gold, the whole card");
  ok(s.marks.some((m) => m.live === "/live/bbbbbbbb-2222" && m.tier === "good"), "okseller's show by the name as text");
  ok(!s.marks.some((m) => /cccc|dddd/.test(m.live)), "other shows unmarked, also one whose title mentions a good seller");
  ok(/CardComp \+\$41\/hr · 12 won/.test(s.after), `label drawn by CSS (${s.after})`);
  ok(/2 of your good streamers are live here/.test(s.pill) && /★ GoodSeller · \$41\/hr/.test(s.pill), "pill lists them, best first");
  const inside = await page.evaluate(() => [...document.querySelectorAll(".card")].map((c) => c.innerHTML.replace(/ (data-ccscout[a-z-]*|title)="[^"]*"/g, "")));
  ok(JSON.stringify(inside) === JSON.stringify(before.map((h) => h.replace(/ title="[^"]*"/g, ""))), "nothing inserted inside the show boxes");
  await page.click("#ccscout-pill button.x");
  await page.waitForTimeout(1300);
  ok(!(await page.$("#ccscout-pill")) && (await st()).marks.length === 2, "✕ hides the pill, the marks stay");
  await page.evaluate(() => window.__setList({ at: Date.now(), base: 15, list: [{ s: "okseller", hr: 18, wins: 5, min: 300, tier: "good" }] }));
  await page.waitForTimeout(300);
  s = await st();
  ok(s.marks.length === 1 && s.marks[0].live === "/live/bbbbbbbb-2222", "a new list redraws (GoodSeller no longer marked)");
  await page.evaluate(() => window.__setList({ at: Date.now(), base: 15, list: [] }));
  await page.waitForTimeout(300);
  ok((await st()).marks.length === 0, "an empty list clears every mark");

  const p2 = await ctx.newPage();
  await p2.addInitScript(() => { window.chrome = { storage: { local: { get: (k, cb) => cb({ scoutSellers: { base: 15, list: [{ s: "GoodSeller", hr: 41, wins: 12, tier: "great" }, { s: "okseller", hr: 18, wins: 5, tier: "good" }] } }) }, onChanged: { addListener() {} } } }; });
  await p2.goto(base + "/live/aaaaaaaa-1111");
  await p2.addScriptTag({ content: src });
  await p2.waitForTimeout(300);
  const s2 = await p2.evaluate(() => ({ marks: [...document.querySelectorAll("[data-ccscout]")].map((el) => el.querySelector('a[href*="/live/"]').getAttribute("href")), pill: !!document.getElementById("ccscout-pill") }));
  ok(s2.marks.length === 1 && s2.marks[0] === "/live/bbbbbbbb-2222", "inside a stream: that stream's own box is not marked, others are");
  ok(!s2.pill, "no pill inside a stream");
  await ctx.close();
}

(async () => {
  bgChecks();
  const { srv, base } = await serve();
  const browser = await chromium.launch();
  try { await appChecks(browser, base); await pageChecks(browser, base); }
  catch (e) { console.log("  FAIL " + (e && e.stack || e)); fails++; }
  await browser.close(); srv.close();
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
})();

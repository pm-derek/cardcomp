#!/usr/bin/env node
// Monthly goals (GOALS in index.html, extension/budget.js, phone/bridge.js). Made-up wins and a made-up budget.json, no network.
//   node scripts/goals-check.js
// 1. extension/budget.js: reads budget.json from the log repo, keeps only known fields, 404 = none yet, no token = says so.
// 2. The app (headless Chromium): spent and profit this month from logged wins (last month and others' wins left out),
//    budget = planned month buys + safe extra, room before the Amex close = safe + planned to it - spent since the cash read,
//    the header chip (hidden with no budget and no wins, red when room is low or over), hidden on phones.
const fs = require("fs"), path = require("path"), http = require("http"), vm = require("vm");
let chromium; try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const ROOT = path.resolve(__dirname, "..");
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "  ok   " : "  FAIL ") + msg); if (!cond) fails++; };

async function extChecks() {
  { console.log("0. extension/sold.js (near mint cards sold before)");
    const seen = [], file = { v: 1, since: "2030-01-01", rows: [["12", "Holofoil", 2, "2030-02-01"], ["x", "Holofoil", 2, ""], ["13", "Normal", 0, ""], ["14", "Normal", 1, "2030-02-01", 1.17, "2030-02-02"], ["15", "Normal", 1, "2030-02-01", 9, "2030-02-02"]] };
    const sc = { LOG: { owner: "pm-derek", repo: "cardcomp-data", branch: "main" }, module: {}, Date, JSON, Number, String, Math, Array, token: async () => "x" };
    vm.createContext(sc); vm.runInContext(fs.readFileSync(path.join(ROOT, "extension/sold.js"), "utf8"), sc);
    const no = await sc.module.exports.soldGet({ fetch: async () => ({ ok: false, status: 404 }) });
    const yes = await sc.module.exports.soldGet({ fetch: async (u) => { seen.push(u); return { ok: true, text: async () => JSON.stringify(file) }; } });
    ok(no === null && yes.rows.length === 3 && yes.rows[0][2] === 2 && yes.rows[0].length === 4 && yes.rows[1][4] === 1.17 && yes.rows[2].length === 4 && /cardcomp-data\/contents\/sold\/sold\.json/.test(seen[0]), "reads the private list, drops bad rows; no file = nothing shown"); }
  console.log("1. extension/budget.js");
  const ctx = { LOG: { owner: "pm-derek", repo: "cardcomp-data", branch: "main" }, module: {}, Date, JSON, Number, String, Math, token: async () => "x" };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, "extension/budget.js"), "utf8"), ctx);
  const { budgetGet, budgetClean } = ctx.module.exports;
  const calls = [];
  const file = { v: 1, at: "2030-03-08T10:00:00Z", month: "2030-03", asOf: "2030-03-05", close: "2030-03-20", safe: 1234, planToClose: 1050, planMonth: 2200, goal: 3000, buffer: 1000, bank: 99999 };
  const fetch = async (url) => { calls.push(url); return { ok: true, status: 200, text: async () => JSON.stringify(file) }; };
  const r = await budgetGet({ fetch, token: "t", force: true });
  ok(r.ok && r.b.safe === 1234 && r.b.planMonth === 2200 && r.b.close === "2030-03-20", "reads budget.json");
  ok(!("bank" in r.b), "keeps only the known fields");
  ok(calls.length === 1 && /\/contents\/budget\.json\?ref=main$/.test(calls[0]), "one read, of budget.json only");
  const nf = await budgetGet({ fetch: async () => ({ ok: false, status: 404 }), token: "t", force: true });
  ok(!nf.ok && nf.none, "404: none yet");
  const nt = await budgetGet({ fetch, token: "", force: true });
  ok(!nt.ok && /token/.test(nt.why), "no token: says so");
  ok(budgetClean({ v: 2, month: "2030-03" }) === null && budgetClean({ v: 1, month: "March" }) === null, "unknown format refused");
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
  // a fixed day: on the 1st of a month, before 9 AM, the made-up wins below were still in the future, and the chip's "Dec" was only right in December
  const NOW = new Date(2026, 11, 16, 15), now = NOW, y = now.getFullYear(), mo = now.getMonth(), d = now.getDate();
  const pad = (n) => String(n).padStart(2, "0"), ymd = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  const m0 = new Date(y, mo, 1).getTime(), month = ymd(new Date(m0)).slice(0, 7);
  const asOf = new Date(y, mo, 1), close = new Date(y, mo, d + 3);   // cash read on the 1st, statement closes in 3 days
  const t = (day, h) => new Date(y, mo, day, h || 12).getTime();
  const win = (at, f, m, np, o) => Object.assign({ s: "sellerA", at, st: at - 60000, f, b: 3, w: "me", me: true, n: "Card", c: "NM", lab: "tap", m, np, id: "x", pr: "", t: "#1", k: "sellerA|" + at }, o || {});
  const rows = [
    win(t(1, 9), 20, 30, 26, {}),             // on the cash read day: counted since the read too (safe side: the balance may have been typed before it)
    win(Math.min(+NOW - 60000, t(d, 1)), 50, 70, 61, {}),   // today
    win(m0 - 40 * 86400000, 100, 150, 130, {}),     // before this month and this statement: left out
    win(t(1, 10), 40, 60, 52, { me: false, w: "other" }),   // someone else's
    win(Math.min(+NOW - 30000, t(d, 1) + 1000), 15, 0, null, { lab: "", n: "", m: 0 }),   // no card: spent only
  ];
  const B = { v: 1, month, asOf: ymd(asOf), close: ymd(close), safe: 300, planToClose: 200, planMonth: 1000, goal: 3000, buffer: 1000 };
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  await page.clock.setFixedTime(NOW);
  page.on("pageerror", (e) => { console.log("  FAIL page error: " + e.message); fails++; });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
  await page.addInitScript((rows) => { localStorage.setItem("cardcomp_lots", JSON.stringify(rows)); localStorage.removeItem("cardcomp_budget"); localStorage.setItem("cardcomp_np_model", "2"); }, rows);
  await page.goto(base + "/index.html");
  await page.waitForFunction(() => typeof goalCalc === "function" && typeof CARDS !== "undefined" && CARDS.length > 0, null, { timeout: 30000 });
  const G0 = await page.evaluate(() => { const G = goalNow(); return { spent: G.spent, profit: G.profit, budget: G.budget, room: G.room, n: G.n }; });
  ok(Math.abs(G0.spent - 85) < 0.01, `spent this month = my wins only, no card included (${G0.spent})`);
  ok(Math.abs(G0.profit - (26 - 20 + 61 - 50)) < 0.01, `profit = net of priced wins this month (${G0.profit})`);
  ok(G0.budget === null && G0.room === null, "no budget yet: no budget, no room");
  const chip0 = await page.evaluate(() => { paintGoal(); const el = document.querySelector("#goalchip"); return { vis: getComputedStyle(el).display !== "none", txt: el.textContent }; });
  ok(chip0.vis && /made/.test(chip0.txt) && /spent/.test(chip0.txt), `wins but no budget: chip shows made and spent (${chip0.txt})`);
  await page.evaluate((B) => window.postMessage({ type: "cardcomp-budget-get-ack", ok: true, b: B }, location.origin), B);
  await page.waitForFunction(() => { const x = JSON.parse(localStorage.getItem("cardcomp_budget") || "null"); return x && x.v === 1; }, null, { timeout: 5000 });
  const G1 = await page.evaluate(() => { GOAL_C = null; const G = goalNow(); return { budget: G.budget, room: G.room, cap: G.roomCap }; });
  ok(G1.budget === 1300, `budget = planned month buys + safe extra (${G1.budget})`);
  ok(G1.cap === 500 && Math.abs(G1.room - (500 - 85)) < 0.01, `room before the close = safe + planned to it - spent from the cash read day (${G1.room} of ${G1.cap})`);
  const chip1 = await page.evaluate(() => { paintGoal(); const el = document.querySelector("#goalchip"); return { txt: el.textContent, title: el.title, red: /color:var\(--red\)/.test(el.innerHTML) }; });
  ok(!/Dec \$85 ·/.test(chip1.txt) && chip1.txt.includes("to " + close.toLocaleDateString("en-US", { month: "short" })) && /\$85\/\$500/.test(chip1.txt) && !chip1.red, `chip: spent of the target to the Amex close, not red (${chip1.txt})`);
  ok(/this Amex statement, .*: spent \$85 of \$500/.test(chip1.title), "hover names the target and progress");
  ok(/planned Whatnot buys \+ safe extra from the Cash tab/.test(chip1.title) && /goal/.test(chip1.title) && /no card/.test(chip1.title), "hover says what each number is");
  // QA (PR 200): at 660 with a busy timer the chip ran into the title; it now drops the month total (hover keeps it)
  await page.setViewportSize({ width: 660, height: 860 });
  const hdr = await page.evaluate(() => { const st = document.querySelector("#srctimer"); if (st) { st.style.display = ""; st.innerHTML = '<span>today</span><b>1h 36m</b><span>+$170/hr</span><span>week</span><b>10h 55m</b><span>+$145/hr</span>'; }
    const keep = goalNow; window.__gk = keep; goalNow = () => Object.assign({}, keep(), { spent: 15567, stale: false }); GOAL_C = null;
    paintGoal(); const shown = /Dec \$16k · to/.test(document.querySelector("#goalchip").textContent); window.__shown = shown; fitHdr(); const t = document.querySelector("h1"), rg = document.createRange(); rg.selectNodeContents(t);
    return { gap: document.querySelector("#hdrR").getBoundingClientRect().left - rg.getBoundingClientRect().right, gm: !!document.querySelector("#goalchip .gm") && getComputedStyle(document.querySelector("#goalchip .gm")).display !== "none", shown }; });
  await page.evaluate(() => { goalNow = window.__gk; GOAL_C = null; paintGoal(); });
  ok(hdr.shown, "the chip leads with the month's total when it differs from the cycle spend (\"Dec $16k · to Dec 21\")");
  ok(hdr.gap >= 0, `660 px with a busy timer: the header buttons clear the title (gap ${hdr.gap.toFixed(0)} px, month total ${hdr.gm ? "shown" : "dropped"})`);
  await page.setViewportSize({ width: 1280, height: 860 });
  const low = await page.evaluate((B) => { GOAL_B = Object.assign({}, B, { safe: 0, planToClose: 50 }); GOAL_C = null; paintGoal(); const el = document.querySelector("#goalchip"); return { txt: el.textContent, red: /color:var\(--red\)/.test(el.innerHTML) }; }, B);
  ok(/\$85\/\$50/.test(low.txt) && low.red, `spent past the target: red (${low.txt})`);
  const thin = await page.evaluate((B) => { GOAL_B = Object.assign({}, B, { safe: 0, planToClose: 300 }); GOAL_C = null; paintGoal(); const el = document.querySelector("#goalchip"); return { txt: el.textContent, red: /color:var\(--red\)/.test(el.innerHTML) }; }, B);
  ok(/\$85\/\$300/.test(thin.txt) && thin.red, `room under $250: red before it runs out (${thin.txt})`);
  // the statement rolls over by itself (Derek, 2026-12-22: "it says I've spent 13 of 11K ... I thought this bar would reset")
  const roll = await page.evaluate(() => {
    const at = (m, d, h) => new Date(2030, m - 1, d, h || 12).getTime();
    const w = (t, f) => ({ s: "a", at: t, st: t - 6e4, f, b: 1, w: "me", me: true, n: "C", c: "NM", lab: "tap", m: f * 1.4, np: f * 1.2, id: "x", pr: "", k: "a|" + t });
    const rows = [w(at(2, 25), 300), w(at(3, 8), 400), w(at(3, 16), 50), w(at(3, 20, 22), 60), w(at(3, 21, 9), 70), w(at(3, 22, 9), 30)];
    // $10 a day to the close on Mar 20, $100 a day after; cash read Mar 15, $500 safe extra
    const B = { v: 1, month: "2030-03", asOf: "2030-03-15", close: "2030-03-20", safe: 500, planToClose: 50, planMonth: 20 * 10 + 11 * 100, goal: 3000 };
    const g = (m, d, o) => { const G = goalCalc(rows, Object.assign({}, B, o || {}), new Date(2030, m - 1, d, 20)); return { sp: G.cycSpent, cap: G.roomCap, room: G.room, close: goalYmd(G.close), start: goalYmd(G.start), stale: G.stale, low: G.low, pace: G.cycPace }; };
    return { mid: g(3, 17), last: g(3, 20), next: g(3, 22), apr: g(4, 2, { month: "2030-04", planMonth: 3000 }), read: g(3, 24, { asOf: "2030-03-22", close: "2030-04-20", safe: 200, planToClose: 2900 }) };
  });
  ok(roll.mid.sp === 750 && roll.mid.cap === 700 + 550 && roll.mid.room === 500 && roll.mid.start === "2030-02-21" && !roll.mid.stale, "before the close: the whole statement, spent before the cash read on both sides (" + JSON.stringify(roll.mid) + ")");
  ok(roll.last.close === "2030-03-20" && roll.last.sp === 750, "the close day itself still counts to that statement");
  ok(roll.next.close === "2030-04-20" && roll.next.start === "2030-03-21" && roll.next.sp === 100 && roll.next.cap === 3100 && !roll.next.low && roll.next.stale, "the day after: starts over at the new statement, target = the later daily budget x its 31 days, marked as an old cash read (" + JSON.stringify(roll.next) + ")");
  ok(roll.apr.close === "2030-04-20" && roll.apr.cap === 3100 && roll.apr.sp === 100, "a new month with the same old cash read: same statement, same target");
  ok(roll.read.sp === 100 && roll.read.cap === 70 + 3100 && !roll.read.stale, "a new cash read does not send the bar back to $0 (" + JSON.stringify(roll.read) + ")");
  const tag = await page.evaluate(() => { const n = new Date(), y = (d) => goalYmd(new Date(n.getFullYear(), n.getMonth(), n.getDate() + d));
    GOAL_B = { v: 1, month: y(0).slice(0, 7), asOf: y(-4), close: y(-1), safe: 100, planToClose: 30, planMonth: 3000, goal: 3000, buffer: 0 }; GOAL_C = null; paintGoal(); document.querySelector("#hdrR").classList.add("tight2"); const el = document.querySelector("#goalchip"), t = el.innerText; document.querySelector("#hdrR").classList.remove("tight2"); return el.textContent + " // " + el.title + " // " + t.replace(/\s+/g, " "); });
  ok(/cash tab [A-Z][a-z]{2} \d+ · ⚠ to /.test(tag) && /update it/.test(tag) && /⚠ to [A-Z][a-z]{2} \d+/.test(tag.split(" // ")[2]), "an old cash read says so on the chip (" + tag.split(" // ")[0] + ")");
  const old = await page.evaluate((B) => { GOAL_B = Object.assign({}, B, { month: "1999-01" }); GOAL_C = null; const G = goalNow(); return G.budget; }, B);
  ok(old === null, "last month's budget file is not used");
  // A stream whose seller name never read is named by its Whatnot address, so its wins still make one stream.
  const ss = await page.evaluate(() => {
    const u = "https://www.whatnot.com/live/eda22bc5-f54f-44a1-8f35-d2ff2800cdce";
    const a = streamSeller("", u), b = streamSeller("zen", u), c = streamSeller("", "https://www.whatnot.com/"), r = lotRow({ seller: "", url: u, final: 5, me: true, at: Date.now(), startedAt: Date.now() - 6e4 });
    return { a, b, c, s: r && r.s };
  });
  ok(ss.a === "stream eda22b" && ss.b === "zen" && ss.c === "" && ss.s === "stream eda22b", "no seller name: the stream is named by its Whatnot address");
  await page.setViewportSize({ width: 380, height: 800 });
  const ph = await page.evaluate(() => getComputedStyle(document.querySelector("#goalchip")).display);
  ok(ph === "none", "hidden on a phone-width page (the phone shows its own lines)");
  const bridge = fs.readFileSync(path.join(ROOT, "phone/bridge.js"), "utf8");
  ok(/#phonegoal\{display:flex/.test(bridge) && /#phonecard\.s1 #phonegoal\{display:none/.test(bridge), "phone goal line: labeled, dropped first when the card is shrunk (phone-check 21 renders it)");
  await page.close();
}

(async () => {
  try { await extChecks(); } catch (e) { console.log("  FAIL " + (e && e.stack || e)); fails++; }
  const { srv, base } = await serve();
  const browser = await chromium.launch();
  try { await appChecks(browser, base); } catch (e) { console.log("  FAIL " + (e && e.stack || e)); fails++; }
  await browser.close(); srv.close();
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
})();

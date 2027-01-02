#!/usr/bin/env node
// The desktop screen (Derek, 2026-12-22: "let's get 5x better in how readable and useful the entire UI is"), in headless
// Chromium at the side panel's width (660) and a wide window (1280), on the real data.json with a made-up lot and reply.
//   node scripts/desk-check.js
const fs = require("fs"), path = require("path"), http = require("http");
let chromium; try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const ROOT = path.join(__dirname, "..");
let fails = 0; const ok = (c, m) => { console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) fails++; };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json" };

(async () => {
  const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]), p = path.join(ROOT, u === "/" ? "index.html" : u);
    if (!p.startsWith(ROOT) || !fs.existsSync(p)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": TYPES[path.extname(p)] || "text/plain" }); fs.createReadStream(p).pipe(r); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + srv.address().port, browser = await chromium.launch();

  const run = async (w) => {
    const p = await (await browser.newContext({ viewport: { width: w, height: 900 } })).newPage(), errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
    await p.goto(base + "/index.html");
    await p.waitForFunction("typeof CARDS!=='undefined' && CARDS.length>1000", null, { timeout: 60000 });
    const send = (m) => p.evaluate((m) => window.postMessage(m, location.origin), m);
    const lot = (o) => send({ type: "cardcomp-lot", title: "$1 START SINGLES #76", sub: "Near Mint · Card", cond: "NM", seller: "a_seller", cur: 4, next: 5, timer: "00:24", bids: 3, lead: "someone", me: false, ended: false, lotStart: 1, ...o });
    await p.evaluate(() => { window.__fast = []; window.addEventListener("message", (e) => { if (e.data && e.data.type === "cardcomp-tcg-fast") window.__fast.push(e.data); }); setView("grid"); setCols(4); });
    await send({ type: "cardcomp-ext-ready" }); await lot(); await p.waitForTimeout(300);
    const open = (q, i) => p.evaluate(([q, i]) => { window.run(q); document.querySelectorAll("#results .card .row .nm")[i || 0].click(); }, [q, i]);
    const spots = () => p.evaluate(() => [...document.querySelectorAll(".card.open .condgrid .bd[data-cond]")].map((b) => { const r = b.getBoundingClientRect(); return [b.dataset.cond, r.left, r.top, r.width, r.height].map((x) => (typeof x === "number" ? Math.round(x) : x)).join(" "); }));

    const tile0 = await p.evaluate(() => { window.run("umbreon neo discovery"); const r = document.querySelector("#results .card").getBoundingClientRect(); return [r.top, r.width].map(Math.round).join(" "); });
    await open("umbreon neo discovery"); await p.waitForTimeout(700);
    const a = await spots();
    ok(a.length === 5 && a.every((s) => { const [, , t, , h] = s.split(" ").map(Number); return t > 0 && t + h <= 900; }), `${w}: all five max bids in sight without scrolling (${a[0]} .. ${a[4]})`);
    const req = (await p.evaluate(() => window.__fast)).pop();
    ok(!!req, `${w}: opening the card asks TCGplayer`);
    await send({ type: "cardcomp-tcg-fast-ack", req: req && req.req, ok: true, ms: 480, salesSeen: 25, conds: { NM: { market: 900, low: 950, listed: 4 }, LP: { market: 600 }, MP: { market: 400 } }, vol: { n: 12, seen: 25, lim: 25, oldest: Date.now() - 20 * 864e5 } });
    await p.waitForTimeout(500);
    const b = await spots();
    ok(a.join("|") === b.join("|"), `${w}: no bid button moves or changes size when the prices land` + (a.join("|") === b.join("|") ? "" : ` (${a} -> ${b})`));
    const be = await p.evaluate(() => { const c = document.querySelector(".card.open"), be = c.querySelector(".condgrid .be.cpy"), nm = c.querySelector('.bd[data-cond="NM"]'); return { be: +be.textContent.replace(/[$,]/g, ""), np: npOf(+nm.dataset.mkt, saleCtx(BY_ID.get(c.dataset.id), "NM")) }; });
    ok(Math.abs(be.be - be.np) < 0.011, `${w}: break-even in the row is the price that nets $0 ($${be.be})`);
    const lit = () => p.evaluate(() => [...document.querySelectorAll(".card.open .bd.lot")].map((x) => x.dataset.cond).join());
    const l1 = await lit(); await lot({ cond: "LP", sub: "Lightly Played · Card" }); await p.waitForTimeout(200); const l2 = await lit();
    ok(l1 === "NM" && l2 === "LP", `${w}: the filled button follows the lot's condition (${l1} -> ${l2})`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${w}: nothing runs off the side`);
    if (w >= 1120) {
      const t1 = await p.evaluate(() => { const r = document.querySelector("#results .card.open").getBoundingClientRect(); return [r.top, r.width].map(Math.round).join(" "); });
      ok(t1 === tile0, `${w}: the tapped tile stays where it was, the card opens beside it (${t1})`);
      const side = await p.evaluate(() => document.querySelector(".card.open .detail").getBoundingClientRect().left >= document.querySelector("#results").getBoundingClientRect().right);
      ok(side, `${w}: the open card sits right of the results`);
      await open("", 1);
      ok(await p.evaluate(() => document.querySelectorAll("#results .card.open").length) === 1, `${w}: opening another card replaces the first`);
      await p.evaluate(() => document.querySelector("#statsbtn").click()); await p.waitForTimeout(200);
      const st = await p.evaluate(() => { const rg = document.createRange(); rg.selectNodeContents(document.querySelector("h1")); return { gap: document.querySelector("#hdrR").getBoundingClientRect().left - rg.getBoundingClientRect().right, inl: getComputedStyle(document.querySelector(".card.open .detail")).position, over: document.querySelector(".card.open").getBoundingClientRect().right <= document.querySelector("#lotstats").getBoundingClientRect().left }; });
      ok(st.inl !== "fixed" && st.over && st.gap > 0, `${w}: stats open: the card goes back under its result, nothing overlaps (title gap ${Math.round(st.gap)} px)`);
    }
    // "sold 2×": near mint copies he sold before (Derek, 2026-12-28), by product and printing; no bid moves or changes
    await open("umbreon neo discovery"); await p.waitForTimeout(500);
    { const s0 = await spots(), look = () => p.evaluate(() => ({ t: [...document.querySelectorAll(".card.open .sbt")].map((x) => x.textContent).join("|"), b: [...document.querySelectorAll(".card.open .condgrid .bd[data-cond]")].map((x) => x.dataset.bid).join() }));
      const b0 = await look();
      const id = await p.evaluate(() => { const c = BY_ID.get(document.querySelector(".card.open").dataset.id), k = selPrint(c); return [String(c.px[k].p || c.pid), tcgPrint(k)]; });
      const put = async (rows) => { await send({ type: "cardcomp-inv-get-ack", ok: false, sold: { since: "2026-10-18", rows } }); await p.waitForTimeout(150); await p.evaluate(() => document.querySelector(".card.open .pchip.on").click()); await p.waitForTimeout(300); return look(); };
      const hit = await put([[...id, 2, "2026-12-20"]]), s1 = await spots(), miss = await put([[id[0], "Some Other Printing", 2, "2026-12-20"]]);
      ok(!b0.t && /sold 2×/.test(hit.t) && !miss.t, `${w}: "sold 2×" on the printing he sold, not on another (${hit.t})`);
      const tile = await p.evaluate((id) => { const all = () => [...document.querySelectorAll("#results .card .bm")].map((x) => { const r = x.getBoundingClientRect(); return [r.top, r.height].map(Math.round).join(); }).join("|"); SOLD_BY = new Map(); window.run("umbreon neo discovery"); const a = all(); soldUse({ since: "2026-10-18", rows: [[...id, 2, "2026-12-20"]] }); window.run("umbreon neo discovery"); return { t: (document.querySelector("#results .card .sbt") || {}).textContent, same: a === all() }; }, id);
      ok(tile.t === "sold 2×" && tile.same, `${w}: the result tile shows it too, and its bid stays put (${JSON.stringify(tile)})`);
      ok(hit.b === b0.b && s0.join("|") === s1.join("|"), `${w}: the sold tag changes no bid and moves no button`);
      // a proven Direct seller: the near mint bid counts on more, no other condition changes, and nothing moves (Derek, 2027-01-02)
      await open("umbreon neo discovery"); await p.waitForTimeout(500);
      await p.evaluate(() => { window.__iv = invListed; invListed = () => []; });
      const dr = await put([[...id, 2, "2026-12-20", 1.3, new Date().toISOString().slice(0, 10)]]), s2 = await spots(), say = await p.evaluate(() => { invListed = window.__iv; return (document.querySelector(".card.open .nws") || {}).textContent; }), q = (x) => x.b.split(",");
      ok(+q(dr)[0] > +q(b0)[0] && q(dr).slice(1).join() === q(b0).slice(1).join() && s2.join("|") === s0.join("|") && /^sells on Direct: counts on 115% of market$/.test(say), `${w}: sells on Direct: near mint bids more, the other conditions don't, no button moves (${q(b0)[0]} to ${q(dr)[0]}, ${say})`); await put([[...id, 2, "2026-12-20"]]); }
    // a long name never hides "clear"; a $1,000+ tile keeps both prices on one line
    await open("nidorina 30th celebration pokemon center exclusive"); await lot(); await p.waitForTimeout(300);
    ok(await p.evaluate(() => { const c = document.querySelector("#lotstrip .lotclr"), r = c && c.getBoundingClientRect(), s = document.querySelector("#lotstrip").getBoundingClientRect(); return !!r && r.right <= s.right && r.width > 30; }), `${w}: "clear" stays in sight beside a long card name`);
    // the strip (Derek, 2027-01-01: "feels dense, i rarely read it"): price now, clock, one plain status; the rest on hover
    { const strip = () => p.evaluate(() => { const e = document.querySelector("#lotstrip"), a = e.querySelector(".lsA"); return { t: [e.querySelector(".lsN"), e.querySelector(".lsC"), a, e.querySelector(".lsW")].map((x) => x.innerText.replace(/\s+/g, " ").trim()).filter(Boolean).join(" | "), bar: !!e.querySelector(".lsbar"), st: e.dataset.st, tip: a.title, h: Math.round(e.getBoundingClientRect().height * 10), low: e.querySelector(".lsL").innerText.replace(/\s+/g, " ").trim(), cut: [a, e.querySelector(".lsW"), e.querySelector(".lsP")].some((x) => x.scrollWidth > x.clientWidth + 1), btn: (e.querySelector(".lotnudge") || {}).textContent || "" }; });
      await lot(); await p.waitForTimeout(300); const a1 = await strip();
      ok(/^\$4 \| 00:24 \| (Open a card|Tap a bid)/.test(a1.t) && a1.h === 720 && !/\d bids|next \$|lead|% mkt|here:/.test(a1.t) && /next bid \$5 · 3 bids/.test(a1.tip) && /leading: someone/.test(a1.tip) && /\$1 START SINGLES #76/.test(a1.tip) && !/START SINGLES/.test(a1.low), `${w}: the strip shows the price and the clock; next bid, bid count, leader and the lot's title are on hover (${a1.t})`);
      await open("umbreon neo discovery"); await p.waitForTimeout(300);
      const tapped = await p.evaluate(() => { const b = document.querySelector('#results .card.open .bd.cpy[data-cond="NM"]') || document.querySelector("#results .card.open .bd.cpy"); if (b) b.click(); return !!b; }); await p.waitForTimeout(400);
      await lot({ cur: 4, next: 5 }); await p.waitForTimeout(300); const a2 = await strip();
      ok(tapped && /^\$4 \| 00:24 \| You can bid up to \$\d+$/.test(a2.t) && a2.bar && a2.st === "live" && /your max \$\d+: \d+% /.test(a2.tip) && a2.h === a1.h, `${w}: after a bid tap, one plain status against his max, and the % of market is on hover (${a2.t})`);
      await lot({ cur: 99999, next: 100000 }); await p.waitForTimeout(300); const a3 = await strip();
      ok(/Over your \$\d+/.test(a3.t) && a3.st === "over" && /nets [+−]\$/.test(a3.t) && a3.btn === "bid $100000" && !/% mkt|net$/.test(a3.t) && a3.h === a1.h && !a3.cut, `${w}: priced out: "over your max", the one-tap next bid and what it nets, same height, nothing cut (${a3.t})`);
      await lot({ cur: 5, ended: true, sold: "someone", timer: "" }); await p.waitForTimeout(300); const a4 = await strip();
      ok(/^\$5 \| sold \|/.test(a4.t) && a4.st === "sold" && /sold to someone/.test(a4.tip) && !/next bid/.test(a4.tip) && a4.h === a1.h, `${w}: sold: the price and "sold", the buyer on hover (${a4.t})`);
      const mx = await p.evaluate(() => Math.floor(LAST_TAP.bid)); await lot({ cur: mx - 1, next: mx + 3, ship: 4.5 }); await p.waitForTimeout(300); const a5 = await strip();
      ok(new RegExp("Next bid \\$" + (mx + 3) + " is over your \\$" + mx).test(a5.t) && /shipping \$4\.50/.test(a5.low) && !/You can bid/.test(a5.t) && a5.h === a1.h, `${w}: the next bid already over his max says so, and a shipping charge shows before the first win (${a5.t})`);
      // the longest states at the narrowest strips: the status, the one-tap bid and every warning whole, always 72 px
      for (const W of w >= 1120 ? [1120, 1280] : [600, 660]) { await p.setViewportSize({ width: W, height: 900 });
        const worst = await p.evaluate(async () => { const out = [], keep = [LOT, LAST_TAP, VERDICT, LOT_UNDER, window.buyerProfiles], wait = () => new Promise((r) => setTimeout(r, 60));
          const see = (n) => { const e = document.querySelector("#lotstrip"), bad = [...e.querySelectorAll(".lsP,.lsA,.lsW,.lsL+.lsL>span:first-child")].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.className + ": " + x.innerText); if (bad.length || e.offsetHeight !== 72) out.push(n + " " + e.offsetHeight + " " + bad.join(" / ")); };
          VERDICT = { seller: LOT.seller, txt: "", col: "", haul: { n: 104, priced: 9, spent: 1214, net: -12, hr: -139, ms: 9e6, ship: 4, coupons: 0, off: 0, unl: 0 }, at: Date.now(), weak: { lvl: "red", txt: "⚠ weak last hour", why: "test" } };
          window.buyerProfiles = () => new Map([["a_long_buyer_name_1", { tags: ["sharp"], med: 0.8, lab: 9, beat: 2 }]]);
          LOT = Object.assign({}, LOT, { ended: false, me: false, cur: LAST_TAP.bid - 1, next: LAST_TAP.bid + 2, lead: "a_long_buyer_name_1", placedMax: null, prebids: [{ amount: 24, name: "X", cond: "NM" }, { amount: 108, name: "Y", cond: "NM" }] }); LAST_TAP = Object.assign({}, LAST_TAP, { n: "Dark Charizard" }); LOT_UNDER = { at: Date.now() + 1e3 };
          paintLot(); await wait(); see("not taken"); LOT.cur = 1204; LOT.next = 1209; paintLot(); await wait(); see("over");
          LOT.timer = "00:04"; paintLot(); if (!document.querySelector("#lotstrip .lsC.hot")) out.push("last 5 seconds are not red");
          [LOT, LAST_TAP, VERDICT, LOT_UNDER, window.buyerProfiles] = keep; paintLot(); return out; });
        ok(!worst.length, `${W}: the longest strip states are whole at 72 px (${worst.join("; ")})`); }
      await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(150);
      { const g = await p.evaluate(() => { const d = document.querySelector("#lotstrip .lotdbg"), s = document.querySelector("#lotstrip").getBoundingClientRect(); const r = d && d.getBoundingClientRect(); return d ? { t: d.textContent, in: r.right <= s.right + 0.5 && r.bottom <= s.bottom + 0.5 && r.width > 0 } : null; });
        ok(g && g.t === "⋯" && g.in, `${w}: the quiet "⋯" debug copy is always on the strip's second line, inside the strip (${JSON.stringify(g)})`); }
      await lot(); await p.waitForTimeout(200); }
    const uneven = await p.evaluate(() => { const by = {}; window.run("umbreon"); document.querySelectorAll("#results .card").forEach((c) => { const b = c.querySelector(".bm b.rounded"); if (b) (by[Math.round(c.getBoundingClientRect().top)] = by[Math.round(c.getBoundingClientRect().top)] || new Set()).add(Math.round(b.getBoundingClientRect().top)); }); return Object.values(by).filter((x) => x.size > 1).length; });
    ok(uneven === 0, `${w}: the bids of a row of tiles sit on one line (${uneven} rows uneven)`);
    const two = await p.evaluate(() => { render(CARDS.filter((c) => !c.sealed && nmPrice(c) > 1500 && nmPrice(c) < 9000).slice(0, 8)); return [...document.querySelectorAll("#results .card .bids")].filter((b) => { const m = b.querySelector(".bm b.rounded"), e = b.querySelector(".bp b"); return m && e && (e.getBoundingClientRect().right > b.closest(".card").getBoundingClientRect().right || Math.abs(m.getBoundingClientRect().top + m.offsetHeight / 2 - e.getBoundingClientRect().top - e.offsetHeight / 2) > 4 || e.scrollWidth > e.clientWidth + 1 || m.scrollWidth > m.clientWidth + 1); }).length; });
    ok(two === 0, `${w}: $1,000+ tiles show the bid and break-even whole, on one line (${two} broken)`);
    // changing the card on a win: the "use for" row is in sight above the bid buttons, which still send bids
    const pick = await p.evaluate(async () => {
      const n = Date.now(); localStorage.setItem("cardcomp_lots", JSON.stringify([{ k: "a_seller|1|" + n, s: "a_seller", f: 9, w: "me", me: true, n: "Card", c: "NM", m: 14, np: 12, lab: "tap", at: n, st: n - 6e4 }]));
      pickFor(loadLots()[0]); window.run("umbreon neo discovery"); document.querySelector("#results .card .row .nm").click(); await new Promise((r) => setTimeout(r, 900));
      const R = document.querySelector(".card.open .pickrow").getBoundingClientRect(), B = document.querySelector(".card.open .bd[data-cond]").getBoundingClientRect(), N = document.querySelector(".card.open .onm").getBoundingClientRect(), K = document.querySelector("#pickbar").getBoundingClientRect();
      const over = !(K.bottom <= N.top + 1 || K.top >= N.bottom || K.right <= N.left);
      const out = { top: Math.round(R.top), ok: R.top > 0 && R.bottom <= B.top + 1 && R.bottom < innerHeight, over }; PICK = null; paintPick && paintPick(); return out; });
    ok(pick.ok && !pick.over, `${w}: changing a win's card: its row of conditions sits above the bid buttons, the banner leaves the name in sight (${JSON.stringify(pick)})`);
    // cart bar: the wide pane ends above it; list view keeps the pane's large picture
    await open("umbreon neo discovery"); await p.evaluate(() => { document.querySelector(".card.open .cadd").click(); }); await p.waitForTimeout(200);
    if (w >= 1120) {
      await p.evaluate(() => { if (document.body.classList.contains("lsopen")) document.querySelector("#statsbtn").click(); }); await p.waitForTimeout(200);
      ok(await p.evaluate(() => document.querySelector(".card.open .detail").getBoundingClientRect().bottom <= document.querySelector("#cart").getBoundingClientRect().top), `${w}: the open card ends above the cart bar`);
      ok(await p.evaluate(() => { setView("list"); const c = document.querySelector("#results .card.open") || (document.querySelector("#results .card .row .nm").click(), document.querySelector("#results .card.open")); return c.querySelector(".ohd img").offsetWidth >= 90; }), `${w}: list view: the open card keeps its large picture`);
      await p.evaluate(() => setView("grid"));
      for (const W of [1120, 1150, 1200]) { await p.setViewportSize({ width: W, height: 900 }); await p.waitForTimeout(150);
        ok(await p.evaluate(() => { render(CARDS.filter((c) => !c.sealed && nmPrice(c) > 200 && nmPrice(c) < 900).slice(0, 8)); return [...document.querySelectorAll("#results .card")].every((c) => { const e = c.querySelector(".bp b"); return !e || e.getBoundingClientRect().right <= c.getBoundingClientRect().right; }); }), `${W}: tile prices stay inside their tile`); }
      await p.setViewportSize({ width: w, height: 900 });
    }
    await p.evaluate(() => clearCart());
    // a short window still shows all five bids; the match count is never cut
    await p.setViewportSize({ width: w, height: w >= 1120 ? 720 : 800 }); await open("umbreon neo discovery"); await p.waitForTimeout(700);
    ok((await spots()).every((s) => { const [, , t, , h] = s.split(" ").map(Number); return t + h <= (w >= 1120 ? 720 : 800); }), `${w}: five bids in sight in a ${w >= 1120 ? 720 : 800} px high window`);
    await p.setViewportSize({ width: w, height: 900 });
    await send({ type: "cardcomp-status-ack", whatnot: false, store: true }); await p.evaluate(() => window.run("charizard")); await p.waitForTimeout(150);
    ok(await p.evaluate(() => { const s = document.querySelector("#status"); return s.scrollWidth <= s.clientWidth + 1; }), `${w}: the match count is whole with no Whatnot tab`);
    ok(!errs.length, `${w}: no page errors (${errs.join("; ")})`);
    // a window dragged narrow gets the phone layout's rows back, and wide again the desktop ones
    await p.setViewportSize({ width: 420, height: 900 }); await p.waitForTimeout(200);
    const nar = await p.evaluate(() => ({ d: document.body.classList.contains("desk"), f: !!document.querySelector("#toolrow #filterbar") }));
    await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(200);
    ok(!nar.d && !nar.f && await p.evaluate(() => document.body.classList.contains("desk") && !!document.querySelector("#toolrow #filterbar")), `${w}: narrow and back`);
    await p.context().close();
  };
  // Mouse over a card picture (Derek, 2026-12-22): a larger one shows and never covers a price button
  const hover = async (w, h, stats) => {
    const tag = `${w}x${h}${stats ? " stats" : ""} hover`, p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage(), errs = [];
    p.on("pageerror", (e) => errs.push(e.message)); const asked = new Set();
    const svg = (W, H) => ({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#c9a227"/></svg>` });
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { const u = r.request().url(); if (!/tcgplayer-cdn|images\.pokemontcg/.test(u)) return r.fulfill({ status: 404, body: "" }); asked.add(u); r.fulfill(/_hires|1000x1000/.test(u) ? svg(734, 1024) : svg(245, 342)); });
    await p.goto(base + "/index.html"); await p.waitForFunction("typeof CARDS!=='undefined' && CARDS.length>1000", null, { timeout: 60000 });
    await p.evaluate((stats) => { window.postMessage({ type: "cardcomp-ext-ready" }, location.origin); window.postMessage({ type: "cardcomp-lot", title: "$1 START SINGLES #76", sub: "Near Mint · Card", cond: "NM", seller: "a_seller", cur: 4, next: 5, timer: "00:24", bids: 3, lead: "someone", lotStart: 1 }, location.origin); setView("grid"); setCols(4); window.run("umbreon"); if (stats) document.querySelector("#statsbtn").click(); }, stats);
    await p.waitForTimeout(500);
    const over = async (sel, i) => { const b = await p.evaluate(([sel, i]) => { const e = document.querySelectorAll(sel)[i]; if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + Math.min(40, r.height / 2)]; }, [sel, i]); await p.mouse.move(3, 3); await p.waitForTimeout(30); await p.mouse.move(b[0], b[1]); await p.waitForTimeout(330); return look(sel, i); };
    const look = (sel, i) => p.evaluate(([sel, i]) => { const H = document.querySelector("#hov"), b = H.getBoundingClientRect(), im = document.querySelectorAll(sel)[i], t = im.getBoundingClientRect(), on = H.classList.contains("on");
      const hit = on ? [...document.querySelectorAll("#results .cpy,#results .bd,#results .be,#results .ovr button,#results .ovrgob,#results .pchip,#results .mk,#lotstrip .lsP,#lotstrip .lsA,#lotstrip .lotnudge,#lotstrip .lsweak,#autoline .bad,#lotstats,#cart button")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top && r.bottom > document.querySelector(".searchrow").getBoundingClientRect().bottom - (e.closest("#results") ? 0 : 1e4); }).map((e) => e.className || e.id) : [];
      return { on, h: Math.round(b.height), th: Math.round(t.height), hit, in: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, big: /_hires|1000x1000/.test(H.querySelector("img").src) }; }, [sel, i]);
    const good = (r) => r.on && r.in && !r.hit.length && r.h >= r.th * 1.25 && r.big;
    const goodOpen = (r) => r.on && r.in && r.big && r.h >= r.th * 1.25 && r.hit.every((c) => /pchip/.test(c));   // an open card's printing chips may be covered when nothing else is free (wider fonts, 3+ chips)
    const say = (rs) => rs.map((r) => (r.on ? `${r.th}->${r.h}${r.hit.length ? " COVERS " + r.hit[0] : ""}` : "none")).join(", ");
    const T = "#results .card .row>img", rs = []; for (const i of [0, 3, 4, 6]) rs.push(await over(T, i));
    ok(rs.every(good), `${tag}: tiles (${say(rs)} px)`);
    if (!stats) { await p.evaluate(() => scrollTo(0, 130)); await p.waitForTimeout(60); const sc = await over(T, 5); ok(!sc.hit.length && sc.on, `${tag}: scrolled halfway (${say([sc])} px)`); }
    await over(T, 5);
    await p.keyboard.press("a"); ok(!(await look(T, 5)).on, `${tag}: a key hides it`);
    await over(T, 5); await p.evaluate(() => window.run("charizard")); await p.waitForTimeout(300); ok(!(await look(T, 0)).on, `${tag}: new results under a resting mouse show no picture`);
    await p.evaluate(() => { window.run("umbreon neo discovery"); scrollTo(0, 0); document.querySelector("#results .card .row .nm").click(); }); await p.waitForTimeout(900);
    const y0 = await p.evaluate(() => document.querySelector(".card.open .bd[data-cond]").getBoundingClientRect().top), o = await over("#results .card.open .ohd>img", 0);
    ok(goodOpen(o) && y0 === await p.evaluate(() => document.querySelector(".card.open .bd[data-cond]").getBoundingClientRect().top), `${tag}: the open card, no bid moves (${say([o])} px)`);
    await p.mouse.down(); await p.mouse.up(); ok(await p.evaluate(() => document.querySelector("#zoom").classList.contains("open") && !document.querySelector("#hov").classList.contains("on")), `${tag}: a click still opens it full size`); await p.evaluate(() => document.querySelector("#zoom").classList.remove("open"));
    // three printing chips fill the side panel's head: the picture may cover those, never a bid or break-even
    await p.evaluate(() => { window.run("charizard base set 4/102"); scrollTo(0, 0); document.querySelector("#results .card .row .nm").click(); }); await p.waitForTimeout(900); const cz = await over("#results .card.open .ohd>img", 0);
    ok(goodOpen(cz), `${tag}: Base Set Charizard open (${say([cz])} px)`);
    // Derek, 2027-01-02: "sometimes this hover > zoom is way too small": a card open in a narrow window. 284 px before, now up over the lot strip's small print
    const tap = () => p.evaluate(() => { const b = [...document.querySelectorAll("#results .card.open .bd.cpy[data-cond]")][0]; b.click(); });
    await p.evaluate(() => { window.run("electabuzz 41/108"); scrollTo(0, 0); document.querySelector("#results .card .row .nm").click(); }); await p.waitForTimeout(900); const eb = await over("#results .card.open .ohd>img", 0);
    ok(goodOpen(eb) && (stats || eb.h >= 360), `${tag}: an open card's picture is at least 360 px high (${say([eb])} px)`);
    await p.mouse.move(3, 3); await tap(); await p.evaluate(() => window.postMessage({ type: "cardcomp-lot", title: "$1 START SINGLES #76", sub: "Near Mint · Card", cond: "NM", seller: "a_seller", cur: 400, next: 405, timer: "00:20", bids: 9, lead: "someone", lotStart: 1 }, location.origin)); await p.waitForTimeout(400);
    const ov = await over("#results .card.open .ohd>img", 0); ok(goodOpen(ov) && await p.evaluate(() => document.querySelector("#lotstrip").dataset.st === "over"), `${tag}: over his max, the red status and price stay in view (${say([ov])} px)`);
    // warnings are never covered (QA, 2027-01-02): a weak room beside the bar, the reader's disagreement, the Japanese tag
    await p.mouse.move(3, 3); await p.evaluate(() => { VERDICT = { seller: "a_seller", txt: "", col: "", haul: { n: 3, priced: 3, spent: 30, net: 1, ms: 1200000 }, at: Date.now(), weak: { lvl: "red", txt: "\u26a0 weak room", why: "test" } }; paintLot();
      const a = document.querySelector("#autoline"); a.style.display = ""; a.innerHTML += ' <span class="bad">\u26a0 Claude reads Raichu #26</span>'; });
    const wr = await over("#results .card.open .ohd>img", 0), seen = await p.evaluate(() => [!!document.querySelector("#lotstrip .lsweak"), !!document.querySelector("#autoline .bad")].join()); ok(goodOpen(wr) && seen === "true,true", `${tag}: a weak room and the reader's warning stay in view (${say([wr])} px, ${seen})`);
    await p.evaluate(() => { const rs = document.querySelector("#results"); rs.dataset.langmis = "\u26a0 JAPANESE CARD \u00b7 these are ENGLISH prices"; document.body.classList.add("langmis"); });
    const jw = await over("#results .card.open .ohd>img", 0), cov = await p.evaluate(() => { const rs = document.querySelector("#results"), s = getComputedStyle(rs, "::before"), r = rs.getBoundingClientRect(), h = document.querySelector("#hov").getBoundingClientRect(), R = r.right - 12, L = R - parseFloat(s.width), T = r.top - 3, B = T + parseFloat(s.height);
      const o = parseFloat(s.width) > 100 ? h.left < R && h.right > L && h.top < B && h.bottom > T : "no tag"; document.body.classList.remove("langmis"); delete rs.dataset.langmis; return o; });
    ok(goodOpen(jw) && cov === false, `${tag}: the red JAPANESE CARD tag stays in view (${say([jw])} px, covered: ${cov})`);
    // the mouse is there before the picture has loaded: it shows on the next move
    await p.evaluate(() => { setView("grid"); window.run("umbreon"); const im = document.querySelectorAll("#results .card .row>img")[1]; im.dataset.s = im.src; im.removeAttribute("src"); }); await over(T, 1);
    await p.evaluate(() => { const im = document.querySelectorAll("#results .card .row>img")[1]; im.src = im.dataset.s; }); await p.waitForTimeout(150);
    { const c = await p.evaluate(() => { const r = document.querySelectorAll("#results .card .row>img")[1].getBoundingClientRect(); return [r.left + 20, r.top + 30]; }); await p.mouse.move(c[0], c[1]); await p.waitForTimeout(330); ok(good(await look(T, 1)), `${tag}: a picture that loads late still shows`); }
    await p.evaluate(() => { setView("list"); window.run("umbreon"); }); await p.waitForTimeout(300); const li = [await over(T, 0), await over(T, 3)]; ok(li.every(good), `${tag}: list (${say(li)} px)`);
    // Derek, 2027-01-02: "these preview images are way too small now" (48x67 with the pre-bid label over the bottom)
    const pv = await p.evaluate(() => { const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, cs = [...document.querySelectorAll("#results .card")].slice(0, 12);
      return { w: Math.min(...cs.map((c) => c.querySelector(".row>img").offsetWidth)), n: cs.filter((c) => c.querySelector(".tpre")).length, over: cs.filter((c) => { const t = c.querySelector(".tpre"); return t && hit(t.getBoundingClientRect(), c.querySelector(".row>img").getBoundingClientRect()); }).length }; });
    ok(pv.w >= 110 && pv.n && !pv.over, `${tag}: list pictures are wide enough to compare art, the pre-bid label is not on them (${JSON.stringify(pv)})`);
    await p.evaluate(() => document.body.classList.add("phone")); ok(!(await over(T, 1)).on, `${tag}: never in the phone app`);
    ok(!errs.length, `${tag}: no page errors (${errs.join("; ")})`); await p.context().close();
  };
  // the % of market dial and the settings shared with the phone (Derek, 2026-12-25)
  const dial = async () => {
    const p = await (await browser.newContext({ viewport: { width: 660, height: 900 } })).newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
    await p.goto(base + "/index.html"); await p.waitForFunction("typeof CARDS!=='undefined' && CARDS.length>1000", null, { timeout: 60000 });
    // a made-up extension holding the shared file
    await p.evaluate(() => { window.FILE = null; window.DOWN = false; window.SAVES = 0; window.addEventListener("message", (e) => { const d = e.data || {}, back = (o) => window.postMessage(Object.assign({ type: d.type + "-ack", req: d.req }, o), location.origin);
      if (d.type === "cardcomp-bidset-get") back(window.DOWN ? { ok: false, why: "GitHub 500" } : window.FILE ? { ok: true, set: window.FILE } : { ok: false, none: true });
      if (d.type === "cardcomp-bidset-save") { if (window.DOWN) return back({ ok: false, why: "GitHub 500" }); window.SAVES++; window.FILE = d.set; back({ ok: true }); } });
      window.postMessage({ type: "cardcomp-ext-ready" }, location.origin); });
    await p.waitForFunction("window.FILE", null, { timeout: 5000 });
    await p.click("#gear"); await p.waitForTimeout(150);
    const see = () => p.evaluate(() => ({ v: document.querySelector("#cfg-sellpct").value, f: window.FILE.s.sellpct, m: window.FILE.s.tgtmargin, line: document.querySelector("#bidsync").textContent, bad: document.querySelector("#bidsync").className, gear: document.querySelector("#gear").textContent.trim(), eg: document.querySelector("#dialeg").textContent, bid: bidForMargin(100, 0.1, { cond: "NM", lang: "jp", game: "pkmn" }) }));
    const s0 = await see(); ok(s0.v === "100" && s0.f === 100 && /Saved/.test(s0.line), `dial: starts at 100% of market, no shared file yet -> this desktop's settings become it (${s0.line})`);
    for (let i = 0; i < 3; i++) await p.click("#dialdn"); await p.waitForTimeout(1000); const s1 = await see();
    ok(s1.v === "97" && s1.f === 97 && s1.bid < s0.bid && /97%/.test(s1.gear) && s1.eg !== s0.eg, `dial: three taps on - bid at 97%, saved for the phone, shown on the settings button (${s1.gear}; ${s1.eg})`);
    await p.fill("#cfg-sellpct", "250"); await p.press("#cfg-sellpct", "Enter"); await p.waitForTimeout(1000); const s2 = await see(); ok(s2.v === "110" && s2.f === 110, "dial: a typed 250 is held to 110");
    // another screen changed it: comes in on the next read, but never under his typing
    await p.evaluate(() => { window.FILE = { v: 1, at: new Date(Date.now() + 5000).toISOString(), s: Object.assign({}, window.FILE.s, { sellpct: 95, tgtmargin: 12 }) }; });
    await p.focus("#cfg-sellpct"); await p.evaluate(() => bidsetGet()); await p.waitForTimeout(200); const s3 = await see();
    await p.evaluate(() => { document.activeElement.blur(); bidsetGet(); }); await p.waitForTimeout(200); const s4 = await see();
    ok(s3.v === "110" && s4.v === "95" && await p.evaluate(() => getNum("tgtmargin")) === 12, "dial: a change from another screen comes in, not while a settings box is being typed in");
    await p.evaluate(() => { window.DOWN = true; }); await p.click("#dialup"); await p.waitForTimeout(1000); const s5 = await see();
    ok(s5.bad === "bad" && /may not match: GitHub 500/.test(s5.line) && s5.v === "96", `dial: a failed save is said in red (${s5.line})`);
    await p.evaluate(() => { window.DOWN = false; bidsetGet(); }); await p.waitForTimeout(400); const s6 = await see(); ok(s6.f === 96 && !s6.bad, "dial: saved by itself once the connection is back");
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
    ok(!errs.length, `dial: no page errors (${errs.join("; ")})`); await p.context().close();
  };
  // A card opens on Unlimited, never 1st Edition (Derek, 2026-12-29: "default to unlimited on page open, im accidentally
  // overbiding based on 1st edition on accident"), at the side panel width and a phone-size page
  const editions = async (w, phone) => {
    const p = await (await browser.newContext({ viewport: { width: w, height: 900 } })).newPage(), errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
    await p.goto(base + "/index.html" + (phone ? "?phone=1" : ""));
    await p.waitForFunction("typeof CARDS!=='undefined' && CARDS.length>1000", null, { timeout: 60000 });
    { await p.waitForTimeout(600); const al = await p.evaluate(() => (document.querySelector("#autoline") || {}).textContent || ""); if (al) ok(phone ? !/card reader is off/.test(al) : !/reads the card on stream \(experiment\)/.test(al), `${phone ? "phone" : w}: the card reader line ${phone ? "keeps its full text on the phone (no hover there)" : "is short on desktop"} (${al.replace(/\s+/g, " ").slice(0, 60)})`); }
    const T = `editions ${w}: `;
    const r = await p.evaluate(async () => {
      const mk = (c, k) => { const v = c.px[k]; return (v.m != null ? v.m : v.l) || 0; }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const en = CARDS.filter((c) => !c.sealed && (c.game || "pkmn") === "pkmn" && (c.lang || "en") === "en" && c.px);
      const two = en.find((c) => { const k = Object.keys(c.px); return k.length === 2 && k.includes("1st Edition") && k.includes("Unlimited") && mk(c, "1st Edition") > 2 * mk(c, "Unlimited") && mk(c, "Unlimited") > 5; });
      const shd = en.find((c) => { const k = Object.keys(c.px); return k.includes("Shadowless 1st Edition Holofoil") && k.includes("Holofoil") && mk(c, "Holofoil") > 5; });
      const only = CARDS.find((c) => !c.sealed && c.px && Object.keys(c.px).length === 1 && /1st Edition/.test(Object.keys(c.px)[0]) && mk(c, Object.keys(c.px)[0]) > 5);
      const plain = en.find((c) => { const k = Object.keys(c.px); return k.includes("Holofoil") && k.includes("Reverse Holofoil") && k.length === 2 && mk(c, "Reverse Holofoil") > mk(c, "Holofoil") && mk(c, "Holofoil") > 2; });
      const show = async (c, q) => { window.run(q || (c.n + " " + c.s + " " + c.num)); await wait(60); const el = document.querySelector('#results .card[data-id="' + CSS.escape(c.id) + '"]'); if (!el) return null;
        const tile = el.querySelector(".bids .bm b.rounded"), tb = tile ? +tile.dataset.bid : null; el.querySelector(".row .nm").click(); await wait(250);
        const on = el.querySelector(".pchip.on"), nmb = el.querySelector('.condgrid .bd[data-cond="NM"]');
        return { el, tb, sel: on ? on.dataset.k : "", tile }; };
      const tapTile = async (c, q) => { window.run(q); await wait(60); const t = document.querySelector('#results .card[data-id="' + CSS.escape(c.id) + '"] .bids .bm b.rounded'); LAST_TAP = null; t.click(); await wait(80); return LAST_TAP ? { pr: LAST_TAP.printing, cm: LAST_TAP.condMarket, bid: LAST_TAP.bid, tb: +t.dataset.bid } : null; };
      const out = { names: [two && two.n, shd && shd.n, only && only.n, plain && plain.n] };
      const a = await show(two); const tc = saleCtx(two, "NM"), want = (k) => { const nm = nmPrice(two, k); return wholeBid(bidForMargin(nm, speedOf(two, nm, "NM", k).margin, tc), npOf(nm, tc)); };
      out.two = { sel: a.sel, tb: a.tb, unl: want("Unlimited"), first: want("1st Edition"), open: openPrint(two), top: topPrint(two), nmU: nmPrice(two, "Unlimited"), nm1: nmPrice(two, "1st Edition") };
      [...a.el.querySelectorAll(".pchip")].find((c) => c.dataset.k === "1st Edition").click(); await wait(80);
      window.run(two.n + " " + two.s + " " + two.num + " "); await wait(60);   // same search redrawn: his tap stays
      const again = document.querySelector('#results .card[data-id="' + CSS.escape(two.id) + '"]'); again.querySelector(".row .nm").click(); await wait(250);
      out.kept = (again.querySelector(".pchip.on") || {}).dataset.k;
      const h = await show(two, two.n + " " + two.s + " " + two.num + " 1st edition"); out.hint = h ? h.sel : "not found";
      const q2 = two.n + " " + two.s + " " + two.num;
      out.tap = await tapTile(two, q2 + "  ");
      out.tapHint = await tapTile(two, q2 + " 1st edition"); out.first = want("1st Edition");
      LAST_TAP = Object.assign(cardSnap(two, "LP", "Unlimited", nmPrice(two, "Unlimited") * condMult("LP", two.y, nmPrice(two, "Unlimited")), two.n), { bid: 1, at: Date.now() });
      const lp = cardSnap(two, "LP", "Unlimited", 0, two.n); out.lp = [lp.condMarket, nmPrice(two, "Unlimited") * condMult("LP", two.y, nmPrice(two, "Unlimited"))];
      const base = en.find((c) => { const k = Object.keys(c.px); return k.includes("Shadowless Unlimited Holofoil") && k.includes("Holofoil"); });
      PRINT_HINT = "unlimited"; out.baseUnl = selPrint(base); PRINT_HINT = "shadowless"; out.baseShd = selPrint(base); PRINT_HINT = "";
      out.dash = [dashNow({ id: two.id, pr: "Unlimited", c: "NM", m: 10, nm: bestMarket(two) / 2 }), dashNow({ id: two.id, pr: "1st Edition", c: "NM", m: 10, nm: bestMarket(two) / 2 })];
      const s2 = await show(shd); out.shd = { sel: s2.sel, open: openPrint(shd) };
      const o = await show(only); out.only = { sel: o.sel, key: Object.keys(only.px)[0] };
      const pl = await show(plain); out.plain = { sel: pl.sel, top: topPrint(plain) };
      return out;
    });
    ok(r.two.open === "Unlimited" && r.two.top === "1st Edition", T + r.names[0] + ": opens on Unlimited though 1st Edition is the priciest");
    ok(r.two.sel === "Unlimited", T + "the open card's printing selector is on Unlimited (" + r.two.sel + ")");
    ok(r.two.tb === r.two.unl && r.two.unl < r.two.first, T + `the result tile bids from Unlimited ($${r.two.tb}; 1st Edition would be $${r.two.first})`);
    ok(r.tap && r.tap.pr === "Unlimited" && Math.abs(r.tap.cm - r.two.nmU) < 0.005 && r.tap.bid === r.tap.tb, T + "a real tile tap is logged as Unlimited at the Unlimited price (" + JSON.stringify(r.tap) + ")");
    ok(r.tapHint && r.tapHint.pr === "1st Edition" && Math.abs(r.tapHint.cm - r.two.nm1) < 0.005 && r.tapHint.tb === r.first, T + 'a "1st edition" search: the tile bids and logs 1st Edition, same as the open card');
    ok(Math.abs(r.lp[0] - r.lp[1]) < 0.005, T + "a send with no row price after an LP tap is logged at Unlimited LP, not the 1st Edition NM price");
    ok(r.baseUnl === "Holofoil" && r.baseShd === "Shadowless Unlimited Holofoil", T + 'Base Set: "unlimited" means the Unlimited holo, "shadowless" the Shadowless Unlimited one (' + r.baseUnl + " / " + r.baseShd + ")");
    ok(Math.abs(r.dash[0] - r.two.nmU) < 0.005 && Math.abs(r.dash[1] - 20) < 0.005, T + "dashboard worth today: an Unlimited win follows the Unlimited price, a 1st Edition win its own move");
    ok(r.kept === "1st Edition", T + "1st Edition after he taps it stays until the next search (" + r.kept + ")");
    ok(r.hint === "1st Edition", T + 'a search that says "1st edition" opens on 1st Edition (' + r.hint + ")");
    ok(r.shd.sel === "Holofoil" && r.shd.open === "Holofoil", T + r.names[1] + ": opens on Unlimited Holofoil, not Shadowless (" + r.shd.sel + ")");
    ok(r.only.sel === r.only.key, T + r.names[2] + ": a card with only a 1st Edition printing opens on it (" + r.only.sel + ")");
    ok(r.plain.sel === r.plain.top, T + r.names[3] + ": holo / reverse cards still open on the priciest printing (" + r.plain.sel + ")");
    ok(!errs.length, T + `no page errors (${errs.join("; ")})`); await p.context().close();
  };
  // the cart bids what the card's own row bids (2026-12-31: an LP row at $26 was $37 in the cart)
  const cart = async () => {
    const p = await (await browser.newContext({ viewport: { width: 660, height: 900 } })).newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
    await p.goto(base + "/index.html"); await p.waitForFunction("window.__ready", null, { timeout: 60000 });
    const r = await p.evaluate(async () => {
      const now = Date.now(), d = 864e5, out = [], wait = (n) => new Promise((f) => setTimeout(f, n)), send = () => document.querySelector("#cartsend").dataset.bid;
      const reads = { "low LP market": ["LP", (m) => ({ m: m * 0.6, src: "market", n: 3, sv: 20, lc: 3, lo: m * 0.62, ls: { p: m * 0.6, at: now - d } })],
        "NM sold under market": ["NM", (m) => ({ m, src: "market", n: 9, sv: 20, lc: 9, lo: m * 0.7, ss: [1, 2, 3, 4].map((i) => [m * 0.7, now - i * d]) })],
        "NM crowded": ["NM", (m) => ({ m, src: "market", n: 9, sv: 100, lc: 9, lo: m * 0.6, l3: m * 0.65, ss: [[m * 0.7, now - 2 * d], [m * 0.7, now - 5 * d], [m * 1.5, now - 9 * d]] })],
        "NM rising": ["NM", (m) => ({ m, src: "market", n: 9, sv: 40, lc: 5, lo: m * 1.3, ss: [1, 3, 5, 7].map((i) => [m * 1.3, now - i * d]) })], "no read": ["NM", null] };
      const c = CARDS.find((x) => !x.sealed && (x.game || "pkmn") === "pkmn" && (x.lang || "en") === "en" && x.y > 2018 && x.px && Object.keys(x.px).length === 1 && x.px[topPrint(x)].m > 60 && x.px[topPrint(x)].m < 80);
      const k = topPrint(c), v = c.px[k], pid = v.p || c.pid, keys = CONDS.map((x) => liveKey(pid, k, x));
      for (const [why, [cond, f]] of Object.entries(reads)) {
        for (const x of keys) { delete LIVE[x]; delete LIVE_STORE[x]; }
        if (f) { const o = f(v.m); LIVE[liveKey(pid, k, cond)] = Object.assign({ r: o.m / v.m, nm: v.m, at: now }, o); }
        clearCart(); openFromCart({ id: c.id, n: c.n, printing: k, game: "pkmn" }); await wait(350);
        for (const x of CONDS) { const bd = document.querySelector(`.card.open .condgrid .bd[data-cond="${x}"]`), add = document.querySelector(`.card.open .cadd[data-cond="${x}"]`); clearCart(); add.click(); out.push([why, x, bd.dataset.bid, send()]); }
      }
      // a live price that lands while the card waits in the cart
      for (const x of keys) delete LIVE[x]; clearCart(); document.querySelector('.card.open .cadd[data-cond="LP"]').click(); const before = send();
      applyLive({ pid, printing: tcgPrint(k), cond: "LP", market: v.m * 0.5, fast: true, sales: [{ p: v.m * 0.5, at: now }], salesN: 5, salesSeen: 20, low: v.m * 0.5 }); const after = send();
      document.querySelector("#cartsend").click(); const tap = LAST_TAP && LAST_TAP.cards && LAST_TAP.cards[0];
      return { out, before, after, row: document.querySelector('.card.open .condgrid .bd[data-cond="LP"]').dataset.bid, tap: tap && tap.bid, tm: tap && (tap.condMarket || tap.market), lp: v.m * 0.5 };
    });
    const h = await p.evaluate(async () => {   // a live price landing mid-tap (review, 2026-12-31): the button went blank, a press was lost
      const it = CART[0], v = BY_ID.get(it.id).px[it.printing], pid = v.p || BY_ID.get(it.id).pid, cs = document.querySelector("#cartsend"), wait = (n) => new Promise((f) => setTimeout(f, n)), o = {};
      const land = (x) => applyLive({ pid, printing: tcgPrint(it.printing), cond: "LP", market: v.m * x, fast: true, sales: [{ p: v.m * x, at: Date.now() }], salesN: 5, salesSeen: 20, low: v.m * x });
      cs.click(); await wait(100); land(0.6); await wait(1300); o.label = cs.textContent; o.bid = cs.dataset.bid;
      document.querySelector("#cartitems").style.display = "block"; const t = document.querySelector(".carttot"); t.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); land(0.5);
      o.held = t.isConnected && cs.dataset.bid === o.bid; t.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); await wait(150); o.then = cs.dataset.bid;
      const keep = BY_ID; BY_ID = new Map(); renderCart(); o.none = cs.textContent + "|" + cs.dataset.bid; BY_ID = keep;
      CART[0].printing = "Gone"; renderCart(); o.gone = /old price/.test(document.querySelector("#cartitems").textContent); return o; });
    ok(h.label === "bid $" + h.bid && +h.bid > 1, `cart: a price that lands while "copied" shows leaves the new bid on the button ("${h.label}")`);
    ok(h.held && +h.then < +h.bid, `cart: a price that lands during a press waits for it ($${h.bid}, then $${h.then})`);
    ok(h.none === "bid …|" && h.gone, `cart: no bid before the catalog loads; a printing that is gone says "old price" (${h.none})`);
    const multi = await p.evaluate(() => {   // every card in a cart keeps its own minimum profit (Derek, 2027-01-01: three $3 cards at "bid $6" feels high)
      let N = 0; const card = (m) => ({ id: "made-up-" + ++N, n: "Made-up " + N, printing: "Holofoil", market: m, cond: "NM", y: 2018, lang: "en", game: "pkmn", r: "Holo Rare" });
      const box = { id: "sl:made-up", n: "Made-up pack", sealed: true, printing: "", market: 4, wtier: "S", y: 2020, lang: "en", game: "pkmn" };
      const cheap = [card(3.59), card(2.47), card(2.65)], big = [card(24), card(70)];
      const carts = { cheap, mixed: [...cheap, ...big], big, sealed: [cheap[0], box, Object.assign({}, box, { id: "sl:made-up-2" })], penny: [cheap[0], card(0.25)], lossy: [card(20), box] }, o = {};
      for (const [k, v] of Object.entries(carts)) {
        clearCart(); v.forEach(addToCart); let rows = 0, np = 0, least = 0;
        CART_DRAWN.forEach((d) => { const n = npOf(d.atc, d.sc); rows += d.bid + Math.min(0, n); np += n; least += leastProfit(d.atc, d.sc); });
        const btn = +document.querySelector("#cartsend").dataset.bid;
        o[k] = { n: CART.length, total: +document.querySelector(".carttot").dataset.bid, rows: Math.max(0, rows), btn, left: np - btn, least };
      }
      clearCart(); return o; });
    for (const [k, x] of Object.entries(multi)) ok(x.n >= 2 && Math.abs(x.total - x.rows) < 0.006 && (x.btn < x.total + 0.006 || x.left >= x.least - 1e-9) && (x.btn === 0 || x.left > 0) && (k !== "cheap" || x.btn === 5) && (k !== "lossy" || (x.btn > 0 && x.btn < 13)), `cart of ${x.n} (${k}): the total is the sum of its rows, less an item that ships for more than it sells for, and every card keeps its minimum ($${x.total}, button $${x.btn}, leaves $${x.left.toFixed(2)}, minimums $${x.least.toFixed(2)})`);
    const bad = r.out.filter((x) => x[2] !== x[3]);
    ok(r.out.length === 25 && !bad.length, `cart: one card bids exactly what its own row bids, 5 prices x 5 conditions` + (bad.length ? ": " + bad.slice(0, 6).map((x) => `${x[0]} ${x[1]} row $${x[2]} cart $${x[3]}`).join("; ") : ""));
    ok(+r.after < +r.before && r.after === r.row, `cart: a live price that lands later updates it ($${r.before} -> $${r.after}, row $${r.row})`);
    ok(Math.abs(r.tap - +r.after) < 1 && Math.abs(r.tm - r.lp) < 0.02, `cart: the log records the same price and bid ($${r.tm}, $${r.tap})`);
    ok(!errs.length, "cart: no page errors " + errs.join("; ")); await p.context().close();
  };
  await Promise.all([cart(), dial(), run(660), run(1280), hover(660, 900), hover(1280, 800), hover(1680, 950), hover(1280, 800, true), editions(660), editions(360, true)]);
  await browser.close(); srv.close();
  console.log(fails ? `\n${fails} failed` : "\nall ok"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

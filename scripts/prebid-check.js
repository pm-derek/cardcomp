#!/usr/bin/env node
// Pre-bid (Derek, 2026-12-28): the real extension in Chromium, the real CardComp page, and a made-up Whatnot stream built from
// its markup (Shop tiles, the "Place Your Bid" box). Proves the button fills and never confirms, and that every safeguard holds.
//   node scripts/prebid-check.js      (PREBID_SHOTS=<folder> also saves screenshots)
const fs = require("fs"), os = require("os"), path = require("path"), https = require("https"), { execFileSync } = require("child_process");
let chromium; try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const ROOT = path.join(__dirname, ".."), EXT = path.join(ROOT, "extension"), SHOTS = process.env.PREBID_SHOTS || "";
let fails = 0; const ok = (c, m) => { console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) fails++; };

const WHATNOT = `<!doctype html><meta charset="utf-8"><title>stream</title><body style="font:14px sans-serif;background:#111;color:#eee">
<div><span>made_up_seller</span><button>Follow</button></div>
<div id="lead"></div>
<div id="lot"><div><div data-testid="show-product-title" id="ti"></div><div id="sub">Near Mint · Card</div><div id="bids"></div><div>Shipping is $0.78 + Taxes</div></div><div><span id="cur"></span><span id="tm"></span></div></div>
<div id="quick"></div>
<div data-testid="live-shop-panel" id="shop"></div><div id="portal"></div>
<script>
const $=(i)=>document.getElementById(i); window.CONF=[]; window.MAX=null; window.MIN=1; window.WRONG=false; window.LIE=null; window.SILENT=false; window.DELAY=0;
window.shop=(list)=>{ $("shop").innerHTML=""; for(const n of list){ const d=document.createElement("div"); d.dataset.testid="listing-card"; d.innerHTML='<strong></strong><strong>$1</strong><span>0 bids</span><span>Qty. 878</span><button type="button"><span>Pre-bid</span></button>'; const s=d.querySelector("strong"); s.title=n; s.textContent=n.slice(0,20); d.querySelector("button").onclick=()=>setTimeout(()=>box(n),DELAY); $("shop").append(d); } };
window.box=(n)=>{ $("portal").innerHTML='<div role="dialog" style="position:fixed;left:30%;top:20%;width:420px;background:#222;padding:16px"><h2>Place Your Bid</h2><div class="n"></div><div>878 Available • Near Mint</div><div class="w"></div><div><button type="button" class="q">$5</button></div><label>Enter Max Bid<input id="amt" inputmode="numeric" style="width:300px;height:30px"></label><div class="i"></div><div>Bids are final. You can increase your bid at any time, but you cannot reduce or cancel your bid.</div><button type="button" id="cx">Cancel</button><button type="button" id="go" disabled>Confirm & bid</button></div>';
  const q=(s)=>$("portal").querySelector(s); q(".n").textContent=WRONG?"Some Other Listing":n; if(MAX!=null) q(".w").textContent="You are currently winning at $1. Enter an amount above your current max bid of $"+MAX+"."; q(".i").textContent="Enter an amount of $"+MIN+" or more. We'll automatically place bids for you.";
  const a=$("amt"), g=$("go"); a.oninput=()=>{ const v=+a.value; g.disabled=!(v>=MIN); g.textContent=v?"Confirm & bid $"+(LIE||v):"Confirm & bid"; }; q(".q").onclick=()=>{ a.value="5"; a.oninput(); };
  $("cx").onclick=()=>{ $("portal").innerHTML=""; };
  g.onclick=()=>{ CONF.push(+a.value); const v=a.value; $("portal").innerHTML=SILENT?"":'<div role="dialog"><h2>Bid Placed</h2>Max Bid of $'+v+' Submitted!<button>Close</button></div>'; setTimeout(()=>{ $("portal").innerHTML=""; },1500); }; };
window.lot=(o)=>{ $("ti").textContent=o.t; $("bids").textContent=(o.b||0)+" Bids"; $("cur").textContent="$"+(o.c||1); $("tm").textContent=o.sold?"Sold":(o.tm||""); $("lead").innerHTML=o.lead?"<span>"+o.lead+"</span><span>"+(o.sold?"won!":"is Winning!")+"</span>":""; $("quick").innerHTML=o.sold||!o.tm?"<div>Awaiting next item</div>":'<button>Custom</button><button>Bid: $'+((o.c||1)+1)+'</button>';
  const c=$("quick").querySelector("button"); if(c) c.onclick=()=>{ $("portal").innerHTML='<div role="dialog"><div>Enter an amount of $2 or more</div><input id="mx" placeholder="Enter Max Bid" inputmode="numeric" style="width:200px;height:30px"><button>Set Max Bid</button></div>'; }; };
shop(["Made Up Singles | Starts L001","Made Up Slabs L001"]); lot({t:"Made Up Singles | Starts L001 #118",b:3,c:4,sold:1,lead:"someone_else"});
</script>`;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prebid-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-keyout", dir + "/k.pem", "-out", dir + "/c.pem"], { stdio: "ignore" });
  const T = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json" };
  const srv = https.createServer({ key: fs.readFileSync(dir + "/k.pem"), cert: fs.readFileSync(dir + "/c.pem") }, (q, r) => {
    const h = (q.headers.host || "").split(":")[0], u = decodeURIComponent(q.url.split("?")[0]);
    if (/whatnot\.com$/.test(h)) { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return r.end(WHATNOT); }
    const p = path.join(ROOT, u.replace(/^\/cardcomp\/?/, "") || "index.html");
    if (h !== "pm-derek.github.io" || !p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": T[path.extname(p)] || "text/plain" }); fs.createReadStream(p).pipe(r);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const ctx = await chromium.launchPersistentContext(path.join(dir, "p"), { channel: "chromium", headless: true, viewport: { width: 1000, height: 900 }, ignoreHTTPSErrors: true,
    args: ["--disable-extensions-except=" + EXT, "--load-extension=" + EXT, "--no-proxy-server", "--ignore-certificate-errors", "--host-resolver-rules=MAP * 127.0.0.1:" + srv.address().port] });
  try {
    if (!ctx.serviceWorkers()[0]) await ctx.waitForEvent("serviceworker");
    const wn = await ctx.newPage(), cc = await ctx.newPage(), errs = [];
    cc.on("pageerror", (e) => errs.push(e.message)); wn.on("pageerror", (e) => errs.push(e.message));
    await wn.goto("https://www.whatnot.com/live/made-up-show");
    await cc.setViewportSize({ width: 660, height: 900 });
    await cc.goto("https://pm-derek.github.io/cardcomp/index.html");
    await cc.waitForFunction("typeof CARDS!=='undefined' && CARDS.length>1000 && WN_EXT", null, { timeout: 60000 });
    const open = async (q) => { await cc.evaluate((q) => { window.run(q); document.querySelector("#results .card .row .nm").click(); }, q); await cc.waitForTimeout(300); };
    await cc.waitForFunction("!!LOT"); await cc.waitForTimeout(3200);
    await open("umbreon neo discovery");
    const btn = () => cc.evaluate(() => document.querySelector(".card.open .ovrpre").textContent);
    const settle = () => cc.waitForFunction(() => !PRE_REQ, null, { timeout: 9000 });
    const tap1 = async () => { await cc.evaluate(() => document.querySelector(".card.open .ovrpre").click()); await settle(); await cc.waitForTimeout(80); return btn(); };
    const tap = async () => { const t = await tap1(); return /again/.test(t) ? tap1() : t; };   // the card that just sold asks twice (section 6)
    const W = (f, a) => wn.evaluate(f, a);
    const box = () => W(() => ({ open: !!document.getElementById("amt"), v: (document.getElementById("amt") || {}).value || "", go: (document.getElementById("go") || {}).textContent || "", conf: CONF.slice() }));
    const toast = () => W(() => ([...document.documentElement.children].find((e) => /^CardComp: /.test(e.textContent)) || {}).textContent || "");
    const sold = (n, o) => W(([n, o]) => window.lot(Object.assign({ t: "Made Up Singles | Starts L001 #" + n, b: 3, c: 4, sold: 1, lead: "someone_else" }, o)), [n, o || {}]);
    const live = (n, o) => W(([n, o]) => window.lot(Object.assign({ t: "Made Up Singles | Starts L001 #" + n, b: 1, c: 1, tm: "00:20" }, o)), [n, o || {}]);
    const reset = async () => { await W(() => { if (document.getElementById("cx")) document.getElementById("cx").click(); MAX = null; MIN = 1; WRONG = false; LIE = null; SILENT = false; CONF.length = 0; shop(["Made Up Singles | Starts L001", "Made Up Slabs L001"]); }); await wn.waitForTimeout(400); };
    const shut = async (re, name, answer) => { const b = await box(), t = await toast(); ok(!b.open && !b.conf.length && re.test(t) && (!answer || answer), `${name} ("${t.slice(10, 120)}")`); };

    // 1. the button
    const rec = await cc.evaluate(() => Math.floor(+document.querySelector('.card.open .bd[data-cond="NM"]').dataset.bid));
    ok(rec > 5 && await btn() === `pre-bid $${rec} NM`, `button beside send reads the recommended max and the condition (${await btn()})`);
    await cc.evaluate((v) => { const i = document.querySelector(".card.open .ovrin"); i.value = v; i.dispatchEvent(new Event("input")); }, String(rec + 50));
    ok(await btn() === `pre-bid $${rec} NM`, "a higher number typed in \"your bid\" never raises it over the max");
    await cc.evaluate((v) => { const i = document.querySelector(".card.open .ovrin"); i.value = v; i.dispatchEvent(new Event("input")); }, String(rec - 3));
    ok(await btn() === `pre-bid $${rec - 3} NM`, "a lower number is used");
    await cc.evaluate((v) => { const i = document.querySelector(".card.open .ovrin"); i.value = v; i.dispatchEvent(new Event("input")); }, String(rec));
    const row = await cc.evaluate(() => { const r = document.querySelector(".card.open .ovr").getBoundingClientRect(), b = document.querySelector(".card.open .ovrpre").getBoundingClientRect(), s = document.querySelector(".card.open .ovrsend").getBoundingClientRect(); return { same: Math.abs(b.top - s.top) < 2, inside: b.right <= r.right, h: r.height }; });
    ok(row.same && row.inside, `at 660 px it sits on send's line (row ${Math.round(row.h)} px)`);

    // 2. fills, never confirms
    const a1 = await tap(); let b = await box();
    ok(b.open && b.v === String(rec) && b.go === "Confirm & bid $" + rec && !b.conf.length && a1 === "confirm in Whatnot", `the box opens with $${rec} filled in and nothing is placed (${a1})`);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await wn.screenshot({ path: SHOTS + "/whatnot-box.png" }); await cc.evaluate(() => document.querySelector(".card.open").scrollIntoView()); await cc.waitForTimeout(3700); await cc.screenshot({ path: SHOTS + "/cardcomp-660.png" }); }
    ok(/NEXT lot.*can't be cancelled/.test(await toast()), "the message says it buys the next lot and can't be cancelled");
    ok(await cc.evaluate(() => { const t = TAPS_THIS_LOT[TAPS_THIS_LOT.length - 1]; return t && t.lot === "next" && t.snap && /umbreon/i.test(t.n); }), "the tap labels the next lot with this card");
    await wn.focus("#amt"); await wn.keyboard.press("Enter"); ok(!(await box()).conf.length, "Enter in the box places nothing");

    // 3. the auction starts while the box is open
    await live(119); await wn.waitForTimeout(700); await shut(/auction started/, "the box closes when the auction starts");
    const a2 = await tap(); await shut(/./, "a tap during a live auction opens nothing", /live, use send/.test(a2));
    await sold(119); await cc.waitForTimeout(3200); await reset();
    await tap(); const raced = await W(() => { window.lot({ t: "Made Up Singles | Starts L001 #120", b: 0, c: 1, tm: "00:20" }); document.getElementById("go").click(); return CONF.length; });
    await wn.waitForTimeout(200); ok(raced === 0 && !(await box()).open, "a click on Confirm in the same instant the auction starts is stopped");
    await sold(120); await cc.waitForTimeout(3200); await reset();
    await tap(); await W(() => shop(["Made Up Slabs L001"])); await wn.waitForTimeout(500); await shut(/took the pre-bid button away/, "Whatnot's own button gone = closed");

    // 4. refusals
    await reset(); await W(() => shop(["Made Up Slabs L001"])); await shut(/not in the Shop/, "no listing with this lot's name = refused", /open the Shop/.test(await tap()) );
    await W(() => shop(["Made Up Singles | Starts L001", "Made Up Singles | Starts L001"])); await tap(); await shut(/two Shop listings/, "two listings with one name = refused");
    await W(() => shop(["Made Up Singles | Starts L0012", "Made Up Singles"])); await tap(); await shut(/not in the Shop/, "a near name is no match");
    await reset(); await W(() => { WRONG = true; }); await tap(); await shut(/another listing/, "Whatnot opened another listing = closed");
    await reset(); await W(() => { MIN = 99999; }); await tap(); await shut(/so pass/, "max under Whatnot's minimum = closed, pass");
    await reset(); await W(() => { MAX = 99999; }); await tap(); await shut(/still stands/, "a higher pre-bid already there = said and closed");
    await reset(); await W(() => { LIE = 7000; }); await tap(); await shut(/does not read/, "Whatnot's button shows another amount = closed");
    await reset(); await W(() => { DELAY = 4000; }); await tap(); await shut(/did not open/, "no box in time = said"); await wn.waitForTimeout(2000); await W(() => { DELAY = 0; });

    // 4b. what the skeptic broke on the first version (2026-12-28)
    const go = () => W(() => { const g = document.getElementById("go"); if (g) g.click(); return CONF.length; });
    await reset(); await tap(); await W(() => { document.getElementById("go").onclick = () => {}; }); await go(); await W(() => { document.getElementById("go").onclick = () => CONF.push(1); });
    await wn.waitForTimeout(3000); await live(130); ok(await go() === 0 && (await wn.waitForTimeout(500), !(await box()).open), "Whatnot ignored the first click: the box is still guarded when the auction starts");
    await sold(130); await cc.waitForTimeout(2700); await reset(); await tap();
    await W(() => { const d = document.querySelector("#portal>div"); d.style.display = "none"; setTimeout(() => { d.style.display = ""; }, 600); }); await wn.waitForTimeout(800); await live(131); ok(await go() === 0, "the box missing for a moment does not switch the guard off");
    await sold(131); await cc.waitForTimeout(2700); await reset(); await tap();
    await W(() => window.lot({ t: "Made Up Slabs L001 #4", b: 0 })); ok(await go() === 0, "another listing on stream before its timer: stopped");
    await sold(131); await cc.waitForTimeout(400); await reset(); await tap(); await sold(132); ok(await go() === 0, "a lot sold that was never seen running: stopped");
    await cc.waitForTimeout(2700); await reset(); await tap();
    await W(() => { window.lot({ t: "Made Up Singles | Starts L001 #133", b: 0, c: 1, tm: "00:20" }); document.getElementById("lead").innerHTML = "<span>someone_else won the auction!</span>"; }); ok(await go() === 0, "a leftover \"won the auction!\" does not hide a live auction");
    await sold(133); await cc.waitForTimeout(2700); await reset(); await tap(); await wn.click("#cx"); await wn.waitForTimeout(1700);
    ok(await cc.evaluate(() => !TAPS_THIS_LOT.some((t) => t.pre) && !LAST_TAP), "opened and cancelled: the next lot is not labeled with that card");
    await tap(); await wn.waitForTimeout(100); const rd = await W(() => [...document.documentElement.children].some((e) => /% mkt/.test(e.textContent) && e.style.display === "block")); ok(rd, "% of market and net show on the pre-bid box");

    // 4c. second skeptic pass
    await wn.click("#cx"); await W(() => shop(["Made Up Slabs #1", "Made Up Slabs #2"])); await W(() => window.lot({ t: "Made Up Slabs #1", b: 2, sold: 1, lead: "x_y" })); await cc.waitForTimeout(2800); await tap();
    ok((await box()).open, "a listing with a number in its name opens"); await W(() => window.lot({ t: "Made Up Slabs #2", b: 0 })); ok(await go() === 0, "and is not taken for its neighbor");
    await sold(134); await cc.waitForTimeout(2800); await reset(); await tap(); await W(() => { document.querySelector("#portal .n").textContent += "2"; }); ok(await go() === 0, "the box switching to a longer listing name: stopped");
    await reset(); await tap(); await W(() => { const b = document.querySelector("#shop button"); b.textContent = "Bid"; b.disabled = true; }); ok(await go() === 0, "Whatnot's button changed in place: stopped");
    await reset(); await W(() => { document.getElementById("tm").textContent = "00:20"; }); await wn.waitForTimeout(3200); await tap(); ok((await box()).open, "a clock standing still under \"Awaiting next item\" is not a live auction");
    await wn.click("#cx"); await sold(134); await wn.waitForTimeout(1500);

    // 5. over break-even needs a second click; then it is placed and followed
    await reset(); await tap();
    await wn.fill("#amt", "9000"); await wn.click("#go"); b = await box();
    ok(!b.conf.length && /over break-even/.test(await toast()), "over break-even: the first click is held, with the number");
    await wn.fill("#amt", "9500"); await wn.dblclick("#go"); ok(!(await box()).conf.length, "a changed amount is held again, and a double-click does not count as the second click");
    await wn.fill("#amt", String(rec)); await wn.click("#go"); await wn.waitForTimeout(600);
    b = await box(); ok(b.conf.length === 1 && b.conf[0] === rec, "your own click on Confirm goes through once");
    await cc.waitForTimeout(200);
    ok(await cc.evaluate((r) => (LOT.prebids || []).length === 1 && new RegExp("pre-bid \\$" + r + " waiting").test(document.querySelector("#lotstrip").textContent), rec), "the strip says the pre-bid is waiting");
    await cc.evaluate(() => { window.__save = []; window.addEventListener("message", (e) => { if (e.data && e.data.type === "cardcomp-log-save") __save.push([e.data.rec.title, e.data.rec.card ? e.data.rec.card.n : "", e.data.rec.card ? e.data.rec.card.myMax : null]); }); window.__log = []; window.addEventListener("message", (e) => { if (e.data && e.data.type === "cardcomp-lot-end") __log.push(e.data.rec); }); });
    await wn.waitForTimeout(1500);
    await W(() => window.lot({ t: "Made Up Slabs L001 #4", b: 1, c: 1, tm: "00:20" })); await wn.waitForTimeout(700);
    ok(/another listing.*still waits/.test(await toast()), "a lot from another listing: it says the pre-bid still waits");
    await W(() => window.lot({ t: "Made Up Slabs L001 #4", b: 1, c: 1, sold: 1, lead: "someone_else" })); await wn.waitForTimeout(500);
    await live(135); await wn.waitForTimeout(700); await sold(135); await cc.waitForTimeout(900);
    const recs = await cc.evaluate(() => __log.map((r) => [r.title, r.prebid, r.placedMax]));
    const slab = recs.find((r) => /Slabs/.test(r[0])), mine = recs.find((r) => /#135/.test(r[0]));
    ok(slab && slab[1] === null && slab[2] === null && mine && mine[1] === rec && mine[2] === rec, `only the lot that used it is logged with it (${JSON.stringify(recs)})`);
    ok(await cc.evaluate(() => !(LOT.prebids || []).length), "and the strip lets go of it");

    // 6. the card that just sold, and the normal bid
    await cc.waitForTimeout(2600);
    ok(/just sold. again/.test(await tap1()) && !(await box()).open, "the card that just sold asks for a second tap");
    await tap1(); ok((await box()).open, "the second tap opens it"); 
    await W(() => { window.lot({ t: "Made Up Singles | Starts L001 #136", b: 0, c: 1, tm: "00:20" }); }); await wn.waitForTimeout(700);
    await cc.evaluate(() => document.querySelector(".card.open .ovrsend").click()); await wn.waitForTimeout(1500);
    ok(await W((r) => (document.getElementById("mx") || {}).value === String(r) && !document.getElementById("amt"), rec), "send still fills the normal Custom box, never the pre-bid one");
    await W(() => { document.getElementById("portal").innerHTML = ""; box("Made Up Singles | Starts L001"); }); // a pre-bid box he opened himself, a normal bid armed
    await W(() => { document.getElementById("quick").innerHTML = "<button>Bid: $2</button>"; });
    await cc.waitForTimeout(3500); await cc.evaluate(() => document.querySelector(".card.open .ovrsend").click()); await wn.waitForTimeout(900); await wn.focus("#amt"); await wn.waitForTimeout(300);
    ok((await box()).v === "", "a normal bid is never typed into a pre-bid box you opened yourself");

    // 5a. a skipped number while he watches is still his lot
    await reset(); await sold(136); await cc.waitForTimeout(2900); await tap(); await go(); await wn.waitForTimeout(1900); await live(138); await wn.waitForTimeout(700);
    ok(/is on this lot/.test(await toast()), "a skipped lot number while watching: still on this lot, not \"used while you were away\"");

    // 5b. two listings, a reload, another stream
    await cc.waitForTimeout(2700); await reset();
    for (const [n, name] of [[140, "Singles | Starts L001"], [5, "Slabs L001"]]) { await W(([n, name]) => window.lot({ t: "Made Up " + name + " #" + n, b: 1, sold: 1, lead: "someone_else" }), [n, name]); await cc.waitForTimeout(2900); await tap(); await go(); await wn.waitForTimeout(1900); }
    ok(await cc.evaluate(() => (LOT.prebids || []).length) === 2, "pre-bids on two listings are both kept");
    await wn.reload(); await wn.waitForTimeout(2500); ok(await cc.evaluate(() => (LOT.prebids || []).length) === 2, "and survive a reload of the stream");
    await W(() => { history.pushState(0, "", "/live/another-show"); window.lot({ t: "Other #1", b: 1, sold: 1, lead: "x_y" }); }); await wn.waitForTimeout(900);
    ok(await cc.evaluate(() => !(LOT.prebids || []).length), "another stream shows none");
    await W(() => { history.pushState(0, "", "/live/made-up-show"); }); await live(149); await wn.waitForTimeout(900);
    ok(/probably used while you were away/.test(await toast()), "back nine lots later: says it was probably used, puts it on no lot");
    await W(() => { sessionStorage.clear(); history.pushState(0, "", "/live/made-up-show"); }); await wn.reload(); await wn.waitForTimeout(500);

    // the label goes with the pre-bid, not to the lot in between
    const sv = await cc.evaluate(() => __save), s4 = sv.find((r) => /Slabs/.test(r[0])), s121 = sv.find((r) => /#135/.test(r[0]));
    ok(s4 && !s4[1] && s121 && /Umbreon/.test(s121[1]) && s121[2] === rec, `the card label goes to the lot that used the pre-bid (${JSON.stringify([s4, s121])})`);

    // 7. never confirms anywhere in the code
    const src = fs.readFileSync(path.join(EXT, "prebid.js"), "utf8");
    ok(!/ok\.click\(|\.submit\(|requestSubmit|new MouseEvent|dispatchEvent\(new (Mouse|Pointer|Keyboard)/.test(src) && (src.match(/[\w.]+\.click\(\)/g) || []).every((c) => /^(p\.tile\.btn|(b|box)\.cancel)\.click/.test(c)), "prebid.js clicks two things only: Whatnot's Pre-bid button and Cancel");
    ok(!errs.length, "no page errors " + errs.slice(0, 2).join(" | "));
  } finally { await ctx.close(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(fails ? `\n${fails} check(s) FAILED` : "\nall checks passed"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

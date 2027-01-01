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
const $=(i)=>document.getElementById(i); window.CONF=[]; window.QTY1=false; window.MAX=null; window.MIN=1; window.WRONG=false; window.LIE=null; window.SILENT=false; window.DELAY=0;
window.shop=(list)=>{ $("shop").innerHTML=""; for(const n of list){ const d=document.createElement("div"); d.dataset.testid="listing-card"; d.innerHTML='<strong></strong><strong>$1</strong><span>0 bids</span><span class="qty">Qty. 878</span><button type="button"><span>Pre-bid</span></button>'; if(QTY1) d.querySelector(".qty").textContent="Qty. 1"; const s=d.querySelector("strong"); s.title=n; s.textContent=n.slice(0,20); d.querySelector("button").onclick=()=>setTimeout(()=>box(n),DELAY); $("shop").append(d); } };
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
    const btn = () => cc.evaluate(() => document.querySelector(".card.open .ovrpre").textContent);   // the line where the pre-bid says what it did
    let COND = "NM";
    const settle = () => cc.waitForFunction(() => !PRE_REQ, null, { timeout: 9000 });
    const tap1 = async () => { await cc.evaluate((c) => document.querySelector('.card.open .cpre[data-cond="' + c + '"]').click(), COND); await settle(); await cc.waitForTimeout(80); return btn(); };
    const tap = async () => { const t = await tap1(); return /again/.test(t) ? tap1() : t; };   // the card that just sold asks twice (section 6)
    const W = (f, a) => wn.evaluate(f, a);
    const box = () => W(() => ({ open: !!document.getElementById("amt"), v: (document.getElementById("amt") || {}).value || "", go: (document.getElementById("go") || {}).textContent || "", conf: CONF.slice() }));
    const toast = () => W(() => ([...document.documentElement.children].find((e) => /^CardComp: /.test(e.textContent)) || {}).textContent || "");
    const sold = (n, o) => W(([n, o]) => window.lot(Object.assign({ t: "Made Up Singles | Starts L001 #" + n, b: 3, c: 4, sold: 1, lead: "someone_else" }, o)), [n, o || {}]);
    const live = (n, o) => W(([n, o]) => window.lot(Object.assign({ t: "Made Up Singles | Starts L001 #" + n, b: 1, c: 1, tm: "00:20" }, o)), [n, o || {}]);
    const reset = async () => { await W(() => { if (document.getElementById("cx")) document.getElementById("cx").click(); MAX = null; MIN = 1; WRONG = false; LIE = null; SILENT = false; QTY1 = false; CONF.length = 0; shop(["Made Up Singles | Starts L001", "Made Up Slabs L001"]); }); await wn.waitForTimeout(400); };
    const shut = async (re, name, answer) => { const b = await box(), t = await toast(); ok(!b.open && !b.conf.length && re.test(t) && (!answer || answer), `${name} ("${t.slice(10, 120)}")`); };

    // 1. a button beside each condition row (Derek, 2027-01-01), none at the bottom
    const rec = await cc.evaluate(() => Math.floor(+document.querySelector('.card.open .bd[data-cond="NM"]').dataset.bid));
    const geo1 = () => cc.evaluate(() => { const c = document.querySelector(".card.open"), R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; }, g = c.querySelector(".condgrid");
      const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
      const taps = [...c.querySelectorAll(".bd.cpy,.be.cpy,.cadd,.ovr button,.ovr input")].map(R);
      const pos = () => JSON.stringify([...c.querySelectorAll(".condgrid>*,.ovr>*,.ovrgo,.tcglink")].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left * 10), Math.round(r.top * 10), Math.round(r.width * 10), Math.round(r.height * 10)]; }));
      const rows = [...g.querySelectorAll(".cpre")].map((b) => { const d = b.parentElement, t = document.createRange(); t.selectNodeContents(d.querySelector(".cs") || d); const tr = [...t.getClientRects()].filter((x) => x.width > 0).map((x) => ({ l: x.left, r: x.right, t: x.top, b: x.bottom }));
        return { cond: b.dataset.cond, vis: getComputedStyle(b).visibility, p: R(b), d: R(d), inLine: d.classList.contains("cdet"), hits: taps.filter((x) => hit(R(b), x)).length, onText: tr.some((x) => hit(R(b), x)) }; });
      const with1 = pos(); g.querySelectorAll(".cpre").forEach((b) => { b.style.display = "none"; }); const without = pos(); g.querySelectorAll(".cpre").forEach((b) => { b.style.display = ""; });
      document.body.classList.remove("wnext"); const noExt = pos(); document.body.classList.add("wnext");
      return { rows, n: g.querySelectorAll(".bd.cpy").length, cols: getComputedStyle(g).gridTemplateColumns.split(" ").length, over: Math.max(g.scrollWidth - g.clientWidth, c.querySelector(".detail").scrollWidth - c.querySelector(".detail").clientWidth), same: with1 === without && with1 === noExt, bottom: c.querySelector("button.ovrpre") ? 1 : 0, st: c.querySelector(".ovrpre").tagName }; });
    for (const w of [660, 1280]) { await cc.setViewportSize({ width: w, height: 900 }); await cc.waitForTimeout(350); const g1 = await geo1();
      ok(g1.rows.length === g1.n && g1.n >= 4 && g1.rows.every((r) => r.vis === "visible" && r.inLine && r.p.w >= 50 && r.p.h >= 17) && !g1.bottom && g1.st === "SPAN", `${w} px: a pre-bid button at the end of the grey line under each of the ${g1.n} condition rows, none at the bottom`);
      ok(g1.cols === 6 && g1.over <= 0 && g1.same && g1.rows.every((r) => !r.hits && !r.onText && r.p.r <= r.d.r + 0.5 && r.p.t >= r.d.t - 0.5), `${w} px: the grid is the same 6 columns, nothing sticks out, no bid / break-even / cart / row moves with or without the buttons or the extension, and no button sits on a bid or on the line's words (${JSON.stringify({ cols: g1.cols, over: g1.over, same: g1.same, nm: g1.rows[0] })})`);
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await cc.screenshot({ path: SHOTS + "/open-" + w + ".png" }); } }
    await cc.setViewportSize({ width: 660, height: 900 }); await cc.waitForTimeout(350);
    ok(await btn() === "", "the line beside send is empty until a pre-bid is tapped");
    await cc.evaluate((v) => { const i = document.querySelector(".card.open .ovrin"); i.value = v; i.dispatchEvent(new Event("input")); }, String(rec + 50));
    // 2. fills, never confirms
    const a1 = await tap(); let b = await box();
    await cc.evaluate((v) => { const i = document.querySelector(".card.open .ovrin"); i.value = v; i.dispatchEvent(new Event("input")); }, String(rec));
    ok(b.open && b.v === String(rec) && /* a bigger "your bid" never raises it */ b.go === "Confirm & bid $" + rec && !b.conf.length && /^\$\d+ on "….*L001": confirm in Whatnot$/.test(a1), `the box opens with $${rec} filled in and nothing is placed (${a1})`);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await wn.screenshot({ path: SHOTS + "/whatnot-box.png" }); await cc.evaluate(() => document.querySelector(".card.open").scrollIntoView()); await cc.waitForTimeout(3700); await cc.screenshot({ path: SHOTS + "/cardcomp-660.png" }); }
    ok(/NEXT lot.*can't be cancelled/.test(await toast()), "the message says it buys the next lot and can't be cancelled");
    ok(await cc.evaluate(() => { const t = TAPS_THIS_LOT[TAPS_THIS_LOT.length - 1]; return t && t.lot === "next" && t.snap && /umbreon/i.test(t.n); }), "the tap labels the next lot with this card");
    await wn.focus("#amt"); await wn.keyboard.press("Enter"); ok(!(await box()).conf.length, "Enter in the box places nothing");

    const fits = () => cc.evaluate(() => { const l = document.querySelector(".card.open .ovrpre"); return l.scrollWidth <= l.clientWidth + 1; });
    ok(await fits(), "the answer fits its line at 660 px, nothing cut");

    // 3. the auction starts while the box is open
    await live(119); await wn.waitForTimeout(700); await shut(/auction started/, "the box closes when the auction starts");
    const a2 = await tap(); await shut(/./, "a tap during a live auction opens nothing", /lot is live: use the bid/.test(a2));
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

    // 4d. one listing per card (Derek, 2027-01-01: "this seller has a 39, a 38, and 37 ... without accidentally bidding into the
    // wrong one"; "what if they actually start number 39? Do we accidentally pre-bid into number 40"). Made-up seller.
    const one = (nums, o) => W(([nums, o]) => { QTY1 = true; shop(nums.map((n) => (o.name || "Made Up Ones: NM - DMG") + " #" + n).concat(o.more || [])); }, [nums, o || {}]);
    const lotOne = async (n, o) => { if (!(o && o.unseen)) { await W((n) => window.lot({ t: "Made Up Ones: NM - DMG #" + n, b: 1, c: 2, tm: "00:07", lead: "someone_else" }), n); await wn.waitForTimeout(2300); } return lotOne0(n, o); };
    const lotOne0 = (n, o) => W(([n, o]) => window.lot(Object.assign({ t: "Made Up Ones: NM - DMG #" + n, b: 2, c: 3, sold: 1, lead: "someone_else" }, o)), [n, o || {}]);
    const boxName = () => W(() => (document.querySelector("#portal .n") || {}).textContent || "");
    await reset(); await one([39, 40]); await lotOne(38); await cc.waitForTimeout(2900);
    let s1 = await tap(); b = await box();
    ok(b.open && !b.conf.length && await boxName() === "Made Up Ones: NM - DMG #39" && /#39": confirm in Whatnot/.test(s1), `#38 sold, #39 and #40 listed: the box is #39's, filled, not placed, and CardComp names it (${s1})`);
    ok(/for "Made Up Ones: NM - DMG #39" ONLY.*whatever card the seller runs as #39.*can't be cancelled/.test(await toast()), "the message names the one listing and says it buys whatever card runs as #39");
    await lotOne(39, { b: 0, c: 1, sold: 0, tm: "00:20" }); await wn.waitForTimeout(700); await shut(/auction started/, "#39 starts while the box is open: closed, nothing placed");
    s1 = await tap1(); ok(!(await box()).open && /lot is live/.test(s1), "a tap while #39 runs opens nothing (never #40)");
    await lotOne(39); await one([40]); await cc.waitForTimeout(2900); await reset(); await one([39, 40]); await lotOne(38); await cc.waitForTimeout(2900);
    await tap(); const r39 = await W(() => { window.lot({ t: "Made Up Ones: NM - DMG #39", b: 0, c: 1, tm: "00:20" }); document.getElementById("go").click(); return CONF.length; });
    await wn.waitForTimeout(200); ok(r39 === 0 && !(await box()).open, "Confirm clicked in the instant #39 starts: stopped");
    await lotOne(39); await cc.waitForTimeout(2900); await reset(); await one([39, 40]); await lotOne(38); await cc.waitForTimeout(2900);
    await tap(); await W(() => window.lot({ t: "Made Up Ones: NM - DMG #39", b: 0 })); await wn.waitForTimeout(500); ok((await box()).open, "#39 shown as the next item, not started: the box stays, it is still #39's");
    await W(() => window.lot({ t: "Made Up Ones: NM - DMG #40", b: 0 })); ok(await go() === 0 && (await wn.waitForTimeout(400), !(await box()).open), "#40 shown instead: stopped, and it does not move to #40");
    await reset(); await one([39, 40]); await lotOne(38); await cc.waitForTimeout(2900); await tap();
    await lotOne(39, { b: 1 }); ok(await go() === 0, "#39 sold without being seen running: stopped");
    await cc.waitForTimeout(2900); await reset(); await one([39, 40]); await lotOne(38); await cc.waitForTimeout(2900); await tap();
    await one([37, 39, 40]); ok(await go() === 0 && /lower number opened/.test(await toast()), "a lower number appears in the Shop while the box is open: stopped");
    // refusals: each says why
    const refuse = async (nums, o, re, name, lotN) => { await reset(); await one(nums, o); await lotOne(lotN || 38, (o || {}).lot); await cc.waitForTimeout(2900); const a = await tap(); await shut(re, name + " [" + a + "]"); };
    await refuse([40, 41], {}, /#39, is not in the Shop list/, "the seller skipped #39 (only #40, #41 listed) = refused, not #40");
    await refuse([37, 39, 40], {}, /#37 is still open.*not going in order/, "an older number still open = refused");
    await refuse([39, 39, 40], {}, /two Shop listings are called #39/, "two listings called #39 = refused");
    await refuse([39, 40], { name: "Made Up Ones: Slabs" }, /not in the Shop/, "only another series (slabs) is numbered 39 = refused");
    await refuse([39, 40], { lot: { sold: 0, b: 0, lead: "" } }, /does not show as sold/, "#38 on screen but not sold, with no listing of its own = refused");
    await reset(); await one([38, 39, 40]); await lotOne(38); await cc.waitForTimeout(2900); await tap(); await shut(/still offers a pre-bid.*just sold/, "the Shop still offers a pre-bid on the one-card #38 that just sold = refused (the list is behind)");
    // what the skeptic broke (2027-01-01)
    await reset(); await one([39, 40, 41]); await lotOne(38); await cc.waitForTimeout(2900);
    await one([40, 41]); await W(() => { window.lot({ t: "Made Up Ones: NM - DMG #39", b: 0 }); document.getElementById("lead").innerHTML = "<span>someone_else won the auction!</span>"; }); await cc.waitForTimeout(3300);
    { const a = await tap(); await shut(/#39 does not show as sold/, "#39 is up next with its tile gone and the last \"won the auction!\" still on the page = refused, never #40 [" + a + "]"); }
    await reset(); await one([39, 40]); await lotOne(38); await W(() => { const d = document.createElement("div"); d.dataset.testid = "listing-card"; d.innerHTML = "<strong title='Made Up Ones: NM - DMG #38'>Made Up Ones</strong><span>Qty. 0</span><span>Sold</span>"; document.getElementById("shop").prepend(d); }); await cc.waitForTimeout(2900);
    await tap(); ok((await box()).open && await boxName() === "Made Up Ones: NM - DMG #39", "the sold #38 left in the Shop with no Pre-bid button does not block #39");
    // second pass: a sold Shop tile read as the lot row, and a title that changed over the old "Sold" row
    await reset(); await W(() => { QTY1 = true; shop(["Made Up Ones: NM - DMG #59", "Made Up Ones: NM - DMG #60"]); window.lot({ t: "Made Up Ones: NM - DMG #58", b: 2, c: 3, sold: 1, lead: "someone_else" }); }); await cc.waitForTimeout(2900); await tap(); await shut(/#58 was not seen running/, "#58 first seen already sold (never seen running here) = refused");
    await reset(); await one([39, 40, 41]); await lotOne(38); await cc.waitForTimeout(2900); await one([40, 41]); await W(() => { document.getElementById("ti").textContent = "Made Up Ones: NM - DMG #39"; }); await cc.waitForTimeout(3300);
    { const a = await tap(); await shut(/#39 (was not seen running|does not show as sold)/, "the title already reads #39 over #38's Sold row, #39's tile gone = refused, never #40 [" + a + "]"); }
    await reset(); await one([39, 40], { more: ["Made Up Ones: NM - DMG"] }); await lotOne(38); await cc.waitForTimeout(2900); await tap(); await shut(/quantity listing and numbered listings share this name/, "a quantity listing of the bare name beside numbered ones = refused");
    await reset(); await one([39, 40]); await lotOne(38); await W(() => { const b = document.querySelector("#shop button"); b.textContent = "Bid"; b.disabled = true; }); await cc.waitForTimeout(2900); await tap(); await shut(/no Pre-bid button on #39/, "#39 has no Pre-bid button = refused");
    await reset(); await one([39, 40], { more: ["Made Up Ones: Slabs #39"] }); await lotOne(38); await cc.waitForTimeout(2900); await tap();
    ok((await box()).open && await boxName() === "Made Up Ones: NM - DMG #39", "slabs #39 listed beside singles #39: the singles one is taken");
    await W(() => { document.querySelector("#portal .n").textContent = "Made Up Ones: Slabs #39"; }); ok(await go() === 0, "Whatnot's box turning into the slab listing: stopped");
    // placed: it waits for #39 and only #39
    await reset(); await one([39, 40]); await lotOne(38); await cc.waitForTimeout(2900); await tap(); await go(); await wn.waitForTimeout(1900);
    ok((await box()).conf.length === 1 && await cc.evaluate(() => (LOT.prebids || []).length === 1), "his own Confirm places it once and the strip shows it waiting");
    await lotOne(40, { b: 1, c: 1, sold: 0, tm: "00:20" }); await wn.waitForTimeout(700); ok(/another listing.*still waits.*#39/.test(await toast()) && await cc.evaluate(() => (LOT.prebids || []).length === 1), "the seller runs #40 first: it says the pre-bid still waits for #39, and puts it on no lot");
    await lotOne(40); await wn.waitForTimeout(600); await lotOne(39, { b: 1, c: 1, sold: 0, tm: "00:20" }); await wn.waitForTimeout(700);
    ok(/is on this lot/.test(await toast()) && await cc.evaluate(() => !(LOT.prebids || []).length), "#39 runs: the pre-bid is on that lot");
    await lotOne(39); await wn.waitForTimeout(600); await sold(134); await cc.waitForTimeout(2900);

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
    ok(/just sold: tap pre-bid again/.test(await tap1()) && !(await box()).open, "the card that just sold asks for a second tap");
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

    // 8. pre-bid from a result that is not open (Derek, 2027-01-01): opens the card, the live price first, then the NM row's pre-bid
    await W(() => { sessionStorage.clear(); }); await wn.reload(); await wn.waitForTimeout(800); await reset(); await sold(150); await cc.waitForTimeout(3200);
    const shut2 = () => cc.evaluate(() => { const o = document.querySelector("#results .card.open .row .nm"); if (o) o.click(); });
    await cc.evaluate(() => window.run("umbreon neo discovery")); await cc.waitForTimeout(400);
    const tg = (view) => cc.evaluate((view) => { const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const snap = () => JSON.stringify([...document.querySelectorAll("#results .card,#results .card .cpy,#results .card .nm,#results .card .tags")].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left * 10), Math.round(r.top * 10), Math.round(r.width * 10), Math.round(r.height * 10)]; }));
      const T = [...document.querySelectorAll("#results .card:not(.open) .tpre")], a = snap(); T.forEach((t) => { t.style.display = "none"; }); const b0 = snap(); T.forEach((t) => { t.style.display = ""; });
      document.body.classList.remove("wnext"); const c0 = snap(); document.body.classList.add("wnext");
      let bad = 0, out = 0, near = 1e9; const words = (el) => { const r = document.createRange(); r.selectNodeContents(el); return [...r.getClientRects()].filter((x) => x.width > 0); };
      for (const t of T) { const c = t.closest(".card"), tr = t.getBoundingClientRect(), cr = c.getBoundingClientRect();
        if (tr.left < cr.left || tr.right > cr.right || tr.top < cr.top || tr.bottom > cr.bottom) out++;
        for (const x of c.querySelectorAll(".cpy")) { const r = x.getBoundingClientRect(); if (!r.width) continue; if (hit(tr, r)) bad++; const dx = Math.max(r.left - tr.right, tr.left - r.right, 0), dy = Math.max(r.top - tr.bottom, tr.top - r.bottom, 0); near = Math.min(near, Math.hypot(dx, dy)); }
        for (const el of c.querySelectorAll(".nm,.tags")) if (words(el).some((r) => hit(tr, r))) bad++; }
      return { n: T.length, sealed: [...document.querySelectorAll("#results .card")].length - T.length, same: a === b0 && a === c0, bad, out, near: Math.round(near), txt: T[0] ? T[0].textContent : "", vis: T[0] ? getComputedStyle(T[0]).visibility : "" }; }, view);
    const views = [["list", null]]; for (const n of [2, 3, 4]) views.push(["tiles " + n, n]);
    for (const w of [660, 1280]) { await cc.setViewportSize({ width: w, height: 900 });
      for (const [name, cols] of views) {
        const had = await cc.evaluate((cols) => { const r = document.querySelector("#results"); if (cols) { r.classList.add("grid"); r.dataset.cols = String(cols); } else { r.classList.remove("grid"); delete r.dataset.cols; } return true; }, cols); await cc.waitForTimeout(250);
        let g = await tg(name);
        if (!cols) { await cc.evaluate(() => window.run("world championship")); await cc.waitForTimeout(500); const g2 = await tg(name); await cc.evaluate(() => window.run("umbreon neo discovery")); await cc.waitForTimeout(500);
          ok(g2.n >= 5 && g2.same && !g2.bad && !g2.out && g2.near >= 6, `${w} px, list with long names (${g2.n} results): the button is on no name, set line or chip (${JSON.stringify({ bad: g2.bad, out: g2.out, near: g2.near })})`); g = await tg(name); }
        ok(had && g.n >= 2 && g.vis === "visible" && g.txt === "pre-bid NM" && g.same && !g.bad && !g.out && g.near >= 6, `${w} px, ${name}: "pre-bid NM" on each closed result, inside it, on no chip, name or set line, at least 6 px from any bid chip (${g.near}), and no result, chip or name is a pixel different with it, without it or without the extension`);
        if (SHOTS) await cc.screenshot({ path: SHOTS + "/results-" + w + "-" + name.replace(" ", "") + ".png" }); } }
    await cc.evaluate(() => { const r = document.querySelector("#results"); r.classList.remove("grid"); delete r.dataset.cols; });
    await cc.setViewportSize({ width: 660, height: 900 }); await cc.waitForTimeout(300);
    const tileTap = async (waitMs) => { await cc.evaluate(() => document.querySelector("#results .card:not(.open) .tpre").click()); await cc.waitForTimeout(waitMs || 1500); await cc.waitForFunction(() => !PRE_REQ, null, { timeout: 9000 }); await cc.waitForTimeout(120); return cc.evaluate(() => ({ open: !!document.querySelector("#results .card.open"), line: (document.querySelector(".card.open .ovrpre") || {}).textContent || "", ask: !!document.querySelector(".card.open .cpre.ask") })); };
    // the harness has no TCGplayer: the read fails
    let t8 = await tileTap(4000);
    ok(t8.open && /^live price not read: tap NM pre-bid \(\$\d+\)$/.test(t8.line) && await fits() && t8.ask && !(await box()).open, `the live price could not be read: the card opens, nothing is filled, and it asks for his own tap on the row (${t8.line})`);
    await shut2(); await cc.waitForTimeout(300); t8 = await tileTap(2600);
    ok(/live price not read/.test(t8.line) && !(await box()).open, "a read that failed is not taken as a fresh price on the next press");
    // a read that priced another condition only is not a Near Mint price (skeptic)
    const ack = (conds) => cc.evaluate(async (conds) => { const k = fastKey(document.querySelector(".card.open .condgrid")).split("|"); FAST_REQ = { req: 987654, pid: k[0], printing: k[1] || "", cond: "", auto: true }; FAST_DONE = null; delete FAST_OK[k.join("|")];
      window.postMessage({ type: "cardcomp-tcg-fast-ack", req: 987654, ok: true, ms: 900, conds }, location.origin); await new Promise((r) => setTimeout(r, 250)); return { done: FAST_DONE && FAST_DONE.ok, ok: !!FAST_OK[k.join("|")] }; }, conds);
    const hpOnly = await ack({ HP: { market: 1.23 } });
    ok(hpOnly.done === false && !hpOnly.ok, "a live read that priced only HP does not count as a Near Mint price read");
    const nmMkt = await cc.evaluate(() => +(/\$([\d,.]+)/.exec(document.querySelector(".card.open .condgrid .mk:not(.h)").textContent) || [])[1].replace(/,/g, ""));
    const nmOk = await ack({ NM: { market: nmMkt } }); ok(nmOk.done === true && nmOk.ok, "one that stored the Near Mint market price does");
    await shut2(); await cc.waitForTimeout(300);
    t8 = await tileTap(1500); b = await box();
    ok(b.open && b.v === String(rec) && !b.conf.length && /confirm in Whatnot/.test(t8.line), `price read and the max is what the tile showed: it goes on as the NM row's pre-bid, filled, not placed (${t8.line})`);
    await wn.click("#cx"); await wn.waitForTimeout(1700); await shut2(); await cc.waitForTimeout(300);
    await cc.evaluate(() => { const b = document.querySelector("#results .card:not(.open) .bids .bm .rounded"); b.dataset.bid = String(+b.dataset.bid + 7); });   // the tile showed another number than the read gives
    t8 = await tileTap(1500);
    ok(new RegExp("^NM max now \\$" + rec + ", was \\$" + (rec + 7) + ": tap pre-bid$").test(t8.line) && await fits() && t8.ask && !(await box()).open, `the max changed with the live price: old and new shown, nothing filled until he taps the row (${t8.line})`);
    await cc.evaluate(() => document.querySelector('.card.open .cpre[data-cond="NM"]').click()); await settle(); ok((await box()).open, "his tap on the row then opens it");
    await wn.click("#cx"); await wn.waitForTimeout(1700); await cc.evaluate(() => window.run("umbreon neo discovery")); await cc.waitForTimeout(500);
    await cc.evaluate(() => document.querySelector("#results .card:not(.open) .tpre").click()); await cc.waitForTimeout(250);
    await W(() => window.lot({ t: "Made Up Slabs L001 #9", b: 0 })); await cc.waitForTimeout(2200); await settle(); await cc.waitForTimeout(150);
    ok(!(await box()).open && /not entered: lot changed/.test(await btn()) && /another lot came up/.test(await toast()), `another lot came up while the price was being read: the extension refuses it (${await btn()})`);
    // the lot at the press is carried by that one tap only
    await sold(151); await cc.waitForTimeout(3200); await reset(); await cc.evaluate(() => { PRE_EXPECT = { title: "Some Other Lot #1", at: Date.now() - 4000 }; });
    await tap(); ok((await box()).open, "a lot title left over from an earlier press does not ride on a later tap"); await wn.click("#cx"); await wn.waitForTimeout(1700);
    // his own tap on a row while the price is read: the flow does not tap again after it
    await cc.evaluate(() => window.run("umbreon neo discovery")); await cc.waitForTimeout(500);
    await cc.evaluate(() => { const k0 = Object.keys(FAST_OK); for (const k of k0) delete FAST_OK[k]; for (const k of Object.keys(FAST_AUTO)) delete FAST_AUTO[k]; document.querySelector("#results .card:not(.open) .tpre").click(); }); await cc.waitForTimeout(300);
    await tap(); const callsA = await cc.evaluate(() => PRE_CALLS); await cc.waitForTimeout(9500);
    ok(await cc.evaluate((c) => PRE_CALLS === c, callsA) && (await box()).open, "his own tap on the NM row during the read: the result's flow stops, it does not tap a second time");
    await wn.click("#cx"); await wn.waitForTimeout(1700);
    // sealed: no button
    let sl = { n: 0 }; for (const tog of [false, true]) { if (tog) await cc.evaluate(() => document.querySelector("#sealedtoggle").click());
      await cc.evaluate(() => window.run("flowing fists booster box")); await cc.waitForTimeout(600);
      sl = await cc.evaluate(() => { const c = [...document.querySelectorAll("#results .card")].filter((x) => /booster box/i.test(x.textContent)); return { n: c.length, pre: c.filter((x) => x.querySelector(".tpre")).length }; }); if (sl.n) { if (tog) await cc.evaluate(() => document.querySelector("#sealedtoggle").click()); break; } }
    ok(sl.n > 0 && sl.pre === 0, `a sealed product has no pre-bid button (${JSON.stringify(sl)})`);
    await cc.evaluate(() => window.run("umbreon neo discovery")); await cc.waitForTimeout(500);
    await cc.evaluate(() => document.querySelector("#results .card:not(.open), #results .card").scrollIntoView()); await cc.waitForTimeout(3000);

    // 9. "⋯" on the strip copies what the reader sees, with any coupon on the page and where it sits (2027-01-01: the coupon
    //    tag and rewards list are known from a screenshot only; Derek pastes this so the reader is built on the real page)
    { await W(() => { window.lot({ t: "Made Up Singles | Starts L001 #170", b: 1, c: 2, tm: "00:30", lead: "someone_else" }); const s = document.createElement("span"); s.className = "cptest"; s.textContent = "5% Off Next Purchase, Up To $5 Off"; document.getElementById("bids").after(s);
        const d = document.createElement("div"); d.className = "cptest"; d.setAttribute("role", "dialog"); d.innerHTML = "<div><span>5% off next purchase, up to $2 off (3 Available)</span><button>Redeem</button></div>"; document.body.append(d); });
      await wn.waitForTimeout(2600);
      await cc.evaluate(() => { window.__snap = null; window.addEventListener("message", (e) => { if (e.data && e.data.type === "cardcomp-snapshot-ack") window.__snap = e.data; }); document.querySelector("#lotstrip .lotdbg").click(); });
      await cc.waitForFunction(() => window.__snap, null, { timeout: 8000 }).catch(() => {});
      const sn = await cc.evaluate(() => window.__snap && window.__snap.snap && (window.__snap.snap.coupons || []).map((c) => ({ p: c.path, row: c.inLotRow, h: c.html.length, tag: /Up To \$5 Off/.test(c.html), list: /Redeem/.test(c.html) })));
      ok(sn && sn.some((c) => c.tag) && sn.some((c) => c.list && /\(dialog\)/.test(c.p)), "the debug copy holds the coupon tag and the rewards line, each with where it sits " + JSON.stringify(sn).slice(0, 300));
      await W(() => document.querySelectorAll(".cptest").forEach((e) => e.remove())); await sold(170); await wn.waitForTimeout(1500); }

    // 7. never confirms anywhere in the code
    const src = fs.readFileSync(path.join(EXT, "prebid.js"), "utf8");
    ok(!/ok\.click\(|\.submit\(|requestSubmit|new MouseEvent|dispatchEvent\(new (Mouse|Pointer|Keyboard)/.test(src) && (src.match(/[\w.]+\.click\(\)/g) || []).every((c) => /^(p\.tile\.btn|(b|box)\.cancel)\.click/.test(c)), "prebid.js clicks two things only: Whatnot's Pre-bid button and Cancel");
    ok(!errs.length, "no page errors " + errs.slice(0, 2).join(" | "));
  } finally { await ctx.close(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(fails ? `\n${fails} check(s) FAILED` : "\nall checks passed"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

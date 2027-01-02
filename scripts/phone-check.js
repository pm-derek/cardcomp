#!/usr/bin/env node
// Checks phone/bridge.js against the real app in headless Chromium, with the Android side mocked. No API key needed.
//   node scripts/phone-check.js            (PHONE_OUT=dir for the screenshots, default the OS temp dir)
// 1. the handshake: the page gets ext-ready / auto-state / status, phone + card mode, a small panel height reported
// 2. read now: bubble -> Android.grab -> __phone.frame -> api (mocked) -> cardcomp-auto -> results filled, best guess marked,
//    the compact card shows it with its bid and the status line, ‹ › step through candidates, ▾ opens the list
// 3. the card's bid button taps the card's own chip: Android.bid gets the floored dollars, bid-ack flashes, stays compact
// 4. keyboard rule: focusing the search box -> Android.focus(true) + layout("typing"); blur -> focus(false) + the list
// 5. links: a TCGplayer link click goes to Android.open, never navigates
// Needs playwright (preinstalled in the cloud session; locally: npm i playwright && npx playwright install chromium).
const fs = require("fs"), path = require("path"), http = require("http"), os = require("os");
let chromium; try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const ROOT = path.resolve(__dirname, "..");
const OUT = process.env.PHONE_OUT || os.tmpdir();
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "  ok   " : "  FAIL ") + msg); if (!cond) fails++; };

function serve(dir) {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    const p = path.join(dir, u.replace(/^\/+/, "") || "index.html");
    if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    const ct = p.endsWith(".json") ? "application/json" : /\.m?js$/.test(p) ? "text/javascript" : p.endsWith(".wasm") ? "application/wasm" : /\.(onnx|bin)$/.test(p) ? "application/octet-stream" : "text/html; charset=utf-8";
    res.writeHead(200, { "content-type": ct }); fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, base: "http://127.0.0.1:" + srv.address().port })));
}

const READ = { visible: true, name: "Charizard", lang: "en", num: "4", total: "102", rarity: "Holo Rare", stamp: "", finish: "holo", set: "Base Set", conf: 0.92, box: [] };

(async () => {
  const { srv, base } = await serve(ROOT);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 360, height: 240 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    if (/tcgplayer-cdn|pokemontcg\.io/.test(r.request().url())) {   // card photos: a stand-in card, the sandbox cannot reach the CDNs
      return r.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="245" height="342"><rect width="245" height="342" rx="12" fill="#f0c419"/><rect x="14" y="40" width="217" height="140" fill="#e2583e"/><rect x="14" y="196" width="217" height="120" fill="#fff6d6"/><text x="20" y="28" font-size="20" font-family="sans-serif">Charizard</text></svg>' });
    }
    if (/api\.anthropic\.com\/v1\/messages/.test(r.request().url())) {
      return r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json",
        body: JSON.stringify({ model: "claude-sonnet-5-5", usage: { input_tokens: 1500, output_tokens: 70 }, stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(READ) }] }) });
    }
    r.abort();
  });
  // the Android side: records every call
  await page.addInitScript(() => {
    try { if (!localStorage.getItem("cardcomp_picmodel")) localStorage.setItem("cardcomp_picmodel", "off"); } catch (_) {}   // section 23 turns the fingerprints on; the rest tests the scan without them
    const calls = [];
    const rec = (n, a) => { calls.push({ n, a: Array.from(a).map((x) => (typeof x === "string" && x.length > 80 ? x.slice(0, 40) + "…" : x)) }); };
    window.__calls = calls;
    window.Android = {
      cfg() { rec("cfg", []); return JSON.stringify({ ver: "0.1.0", build: "test", model: "sonnet", mode: window.__mode || "manual", hasKey: true, hasToken: false, reader: window.__reader !== false, capture: true, w: 1080, h: 2340 }); },
      key(n) { rec("key", [n]); return n === "anthropic" ? "sk-ant-test" : ""; },
      setCfg(j) { rec("setCfg", [j]); },
      grab(req) { rec("grab", [req]); window.__lastReq = req; return "ok"; },
      reading(on) { rec("reading", [on]); },
      scan(st) { rec("scan", [st]); },
      bid(a, n) { rec("bid", [a, n]); return JSON.stringify({ ok: false, why: "copied" }); },
      open(u) { rec("open", [u]); },
      focus(w) { rec("focus", [w]); },
      layout(s) { rec("layout", [s]); },
      size(h) { rec("size", [h]); window.__h = h; },
      collapse() { rec("collapse", []); },
      toast(t) { rec("toast", [t]); },
      log(s) { rec("log", [s]); },
      dump() { rec("dump", []); },
      prebid(t, s, a) { rec("prebid", [t, s, a]); return JSON.stringify({ pending: true }); },
      copy(t) { rec("copy", [t]); },
      img(url, req) {   // a different solid color per photo, so the matcher has distinct templates
        rec("img", [url]);
        let h = 0; for (const ch of url) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        const cv = document.createElement("canvas"); cv.width = 60; cv.height = 84; const g = cv.getContext("2d");
        g.fillStyle = `hsl(${h % 360},70%,${30 + (h >> 9) % 40}%)`; g.fillRect(0, 0, 60, 84); g.fillStyle = `hsl(${(h >> 3) % 360},60%,60%)`; g.fillRect(8, 10, 44, 34);
        const d = cv.toDataURL("image/jpeg", 0.8); setTimeout(() => window.__phone.img(req, d), 5);
      },
      bundled() { rec("bundled", []); return window.__BUNDLE; },
      asset(n) { rec("asset", [n]); return ""; },
      http(req, method, url) { rec("http", [method, url]); setTimeout(() => window.__phone.http(req, 0, ""), 20); },   // TCGplayer unreachable here
      bundledVer() { return window.__BUNDLE_VER; }
    };
  });
  await page.goto(base + "/");
  await page.waitForFunction(() => typeof CARDS !== "undefined" && CARDS.length > 1000, null, { timeout: 60000 });
  // what OverlayService does after the page loads
  // what OverlayService does after each page load: its LOADER text, taken from the Kotlin source, with the APK's bundle
  const kt = fs.readFileSync(path.join(ROOT, "android/app/src/main/java/io/github/pmderek/cardcomp/OverlayService.kt"), "utf8");
  const LOADER = /val LOADER = """([\s\S]*?)"""/.exec(kt)[1].replace("$NATIVE_API", /NATIVE_API = (\d+)/.exec(kt)[1]);
  const bundle = ["extension/recog/recog-read.js", "extension/recog/imgmatch.js", "phone/bridge.js"].map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n;\n");
  const VER = /const VER = "([0-9.]+)"/.exec(bundle)[1];
  // the live site serves the same bridge version as the APK: the built-in copy must be used (no network needed)
  await page.evaluate(([b, v]) => { window.__BUNDLE = b; window.__BUNDLE_VER = v; }, [bundle, VER]);
  await page.evaluate(LOADER);
  await page.waitForFunction(() => !!window.__phone && typeof window.recogRead === "function", null, { timeout: 10000 });
  await page.waitForTimeout(400);
  const calls = () => page.evaluate(() => window.__calls);
  console.log("0. loader");
  ok((await calls()).some((x) => x.n === "bundled"), "same version on the live site: the APK's built-in bridge runs");
  {   // an older APK (bundled 0.0.1): the live site's newer bridge runs instead, fetched with the reader and the matcher
    const p2 = await ctx.newPage(); const e2 = []; p2.on("pageerror", (e) => e2.push(e.message));
    await p2.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    await p2.addInitScript(() => { window.__c = []; window.Android = { bundled() { window.__c.push("bundled"); return ""; }, bundledVer() { return "0.0.1"; },
      cfg() { return "{}"; }, key() { return ""; }, log() {}, layout() {}, size() {}, focus() {}, setCfg() {}, grab() { return "ok"; }, bid() { return "{}"; }, open() {}, toast() {}, copy() {}, img() {}, collapse() {} }; });
    await p2.goto(base + "/");
    await p2.evaluate(LOADER);
    await p2.waitForFunction(() => !!window.__phone, null, { timeout: 10000 });
    const r = await p2.evaluate(() => ({ used: window.__c.slice(), ver: window.__phone.ver, im: typeof IM, rr: typeof recogRead }));
    ok(!r.used.includes("bundled") && r.ver === VER && r.im === "object" && r.rr === "function", `older APK: the live bridge ${r.ver} runs, with the reader and the matcher (${JSON.stringify(r)})`);
    ok(e2.length === 0, "no page errors on the live-bridge path" + (e2.length ? ": " + e2.join(" | ") : ""));
    await p2.close();
  }
  // small card ~60% of the phone's width (250 css px), full view the whole width (360)
  const fit = async (cap) => { await page.waitForTimeout(250); const h = await page.evaluate(() => window.__h || 100); await page.setViewportSize({ width: cap ? 360 : 250, height: Math.min(h, cap || 9999) }); await page.waitForTimeout(150); return h; };

  console.log("1. handshake");
  const h = await page.evaluate(() => ({
    phone: document.body.classList.contains("phone"), strip: document.body.classList.contains("ph-card"),
    
    readbtn: !!document.querySelector("#readbig") && getComputedStyle(document.querySelector("#readbig")).display !== "none",
    wnstat: (document.querySelector("#wnstat") || {}).innerHTML || "",
    bar: (document.querySelector("#phonebar") || {}).textContent || "",
    ext: typeof WN_EXT !== "undefined" && WN_EXT
  }));
  ok(h.phone && h.strip, "body has the phone + card classes");
  ok(h.ext, "the app heard cardcomp-ext-ready (WN_EXT)");
  ok(!h.readbtn, "the page's read button is hidden on the phone (the bubble reads)");
  ok(/Whatnot ✓/.test(h.wnstat), "status ack painted: " + h.wnstat.replace(/<[^>]+>/g, ""));
  ok(/no card yet/i.test(h.bar), "card line before any read: " + h.bar.trim());
  const h0 = await fit();
  ok(h0 > 30 && h0 < 110, "compact card asks for a small panel: " + h0 + " css px");
  await page.screenshot({ path: path.join(OUT, "phone-card-empty.png") });

  console.log("2. read now");
  await page.evaluate(() => window.__phone.readNow("bubble"));
  await page.waitForTimeout(100);
  let c = await calls();
  ok(c.some((x) => x.n === "grab"), "bubble -> Android.grab");
  // a double tap counts once; the card's edge pulses gold and the bubble says read (no status bar: Derek, 2026-11-30)
  await page.evaluate(() => window.__phone.readNow("bubble"));
  await page.waitForTimeout(250);
  const rb = await page.evaluate(() => ({ grabs: window.__calls.filter((x) => x.n === "grab").length, cls: document.querySelector("#phonecard").className,
    bar: !!document.querySelector("#phoneread"), scan: window.__calls.filter((x) => x.n === "scan").map((x) => x.a[0]).join() }));
  ok(rb.grabs === 1 && /sc-read/.test(rb.cls) && /reading/.test(rb.cls) && !rb.bar && rb.scan === "read", "double tap counts once: one picture, the card's edge pulses gold, no bar, bubble told: " + rb.scan);
  await page.screenshot({ path: path.join(OUT, "phone-reading.png") });
  // tapped at the wrong moment: a tap during the scan drops it and takes a new picture; the dropped scan's frame goes nowhere
  const old = await page.evaluate(() => window.__lastReq);
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__phone.stillReading());   // what the app calls for a READ tap during a scan
  await page.waitForTimeout(100);
  const rr = await page.evaluate((o) => { const n = window.__calls.filter((x) => x.n === "grab").length; const now = window.__lastReq; window.__phone.frame(o, "data:image/jpeg;base64,", 10, 10); return { n, now, cls: document.querySelector("#phonecard").className }; }, old);
  ok(rr.n === 2 && rr.now !== old && /sc-read/.test(rr.cls), "a tap during the scan: a new picture (" + rr.now + " after " + old + "), the old frame ignored, still reading");
  await page.evaluate(() => {
    const cv = document.createElement("canvas"); cv.width = 64; cv.height = 96; const g = cv.getContext("2d"); g.fillStyle = "#c33"; g.fillRect(0, 0, 64, 96);
    window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 720, 1560);
  });
  await page.waitForFunction(() => document.querySelectorAll("#results .card").length > 0, null, { timeout: 10000 });
  await page.waitForTimeout(500);
  const ra = await page.evaluate(() => ({ dim: document.querySelector("#phonecard").classList.contains("reading"), st: window.__phone.scanState() }));
  ok(!ra.dim && ra.st !== "read", "reply in: card back, scan state " + ra.st);
  await page.waitForFunction(() => window.__phone.scanState() === "idle", null, { timeout: 20000 }).catch(() => {});
  const sq = await page.evaluate(() => window.__calls.filter((x) => x.n === "scan").map((x) => x.a[0]).join(" "));
  ok(/read check .*done idle$/.test(sq) || /read done idle$/.test(sq), "scan states on the bubble: " + sq);
  // not sure (a best guess, no picture agreement): the likely cards to pick from, no pricing yet
  const pk = await page.evaluate(() => ({ items: document.querySelectorAll("#phonebar .pki").length, first: (document.querySelector("#phonebar .pki em") || {}).textContent, guess: !!document.querySelector("#phonebar .pki.g"), priced: !!document.querySelector("#phonebar .pb"), head: (document.querySelector("#phonebar .pkh") || {}).textContent }));
  ok(pk.items > 1 && pk.guess && !pk.priced && /charizard/i.test(pk.first), `unsure read: ${pk.items} likely cards to pick, best guess first (${pk.first}), no pricing yet · "${(pk.head || "").trim()}"`);
  await fit(); await page.screenshot({ path: path.join(OUT, "phone-picker.png") });
  // a sure match (text and picture agree) goes straight to the priced card
  const sure = await page.evaluate(() => new Promise((res) => { const g = document.querySelector("#results .card.autosug"); g.classList.add("byboth"); setTimeout(() => { const ok = !!document.querySelector("#phonebar .pb") && !document.querySelector("#phonebar .pki"); g.classList.remove("byboth"); setTimeout(() => res(ok), 300); }, 300); }));
  ok(sure, "auto + picture agree: priced straight away");
  // Derek picks the best guess: priced, with ≡ back to the choices
  await page.evaluate(() => document.querySelector("#phonebar .pki.g").click()); await page.waitForTimeout(300);
  const picked = await page.evaluate(() => ({ priced: !!document.querySelector("#phonebar .pb"), back: !!document.querySelector('#phonebar [data-t="choices"]') }));
  ok(picked.priced && picked.back, "picked: priced, with ≡ back to the choices");
  await page.evaluate(() => document.querySelector('#phonebar [data-t="choices"]').click()); await page.waitForTimeout(200);
  ok(await page.evaluate(() => document.querySelectorAll("#phonebar .pki").length > 1), "≡ shows the choices again");
  await page.evaluate(() => { document.querySelector("#phonebar .pki.g").click(); }); await page.waitForTimeout(120);
  await page.evaluate(() => { const p = document.querySelector("#phonebar .pimg img"); if (p) p.click(); }); await page.waitForTimeout(120);
  const pz = await page.evaluate(() => ({ peek: !!document.querySelector("#phonepeek img"), picked: !document.querySelector("#phonebar .pki") }));
  await page.evaluate(() => { const z = document.querySelector("#phonepeek img"); if (z) z.click(); }); await page.waitForTimeout(120);
  ok(pz.peek && pz.picked && !(await page.evaluate(() => !!document.querySelector("#phonepeek"))), "double-tap a choice: picked and shown large; a tap hides it");
  await page.evaluate(() => document.querySelector('#phonebar [data-t="choices"]').click()); await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector("#phonebar .pki.g").click()); await page.waitForTimeout(300);
  const r2 = await page.evaluate(() => ({
    n: document.querySelectorAll("#results .card").length,
    first: (document.querySelector("#results .card .nm") || {}).textContent || "",
    sug: !!document.querySelector("#results .card.autosug"),
    msg: (document.querySelector("#automsg") || {}).textContent || "",
    bar: (document.querySelector("#phonebar") || {}).textContent || "",
    bid: (document.querySelector("#phonebar .pb") || {}).textContent || "",
    card: document.body.classList.contains("ph-card"),
    stat: (document.querySelector("#phonestat") || {}).textContent || "",
    q: document.querySelector("#q").value
  }));
  ok(r2.n > 0 && /charizard/i.test(r2.first), `results filled: ${r2.n} cards, first "${r2.first.trim()}"`);
  ok(r2.sug, "best guess marked (autosug)");
  ok(/charizard/i.test(r2.q), "search box shows the reading: " + r2.q);
  ok(/\$\d/.test(r2.bid), "strip line has the bid: " + r2.bid.trim() + " · " + r2.bar.replace(/\s+/g, " ").trim().slice(0, 80));
  c = await calls();
  ok(r2.card && c.some((x) => x.n === "layout" && x.a[0] === "card-show"), "after the read: compact card, panel shown (card-show unfolds it)");
  ok(r2.stat === "", "the small card stays quiet after a good read (the read line is in the full view)");
  // the picture: a single tap does nothing, a double tap shows it large, a tap hides it (Derek, 2026-11-04)
  const mode0 = await page.evaluate(() => document.body.className);
  await page.evaluate(() => { document.querySelector("#phonebar .pimg").click(); });
  await page.waitForTimeout(500);
  await page.evaluate(() => { document.querySelector("#phonebar .pn").click(); });
  await page.waitForTimeout(150);
  const tapPic = await page.evaluate(() => ({ cls: document.body.className, peek: !!document.querySelector("#phonepeek") }));
  await page.evaluate(() => { const p = document.querySelector("#phonebar .pimg img"); p.click(); p.click(); });
  await page.waitForTimeout(150);
  const held = await page.evaluate(() => { const z = document.querySelector("#phonepeek img"); return z ? { src: z.getAttribute("src"), w: z.getBoundingClientRect().width, cls: document.body.className } : null; });
  await page.evaluate(() => { document.querySelector("#phonepeek img").click(); });
  await page.waitForTimeout(150);
  const after = await page.evaluate(() => ({ cls: document.body.className, peek: !!document.querySelector("#phonepeek") }));
  ok(tapPic.cls === mode0 && !tapPic.peek, "single tap on the card picture or name: stays on the small card, nothing opens (" + mode0 + ")");
  ok(held && held.w > 150 && held.cls === mode0 && after.cls === mode0 && !after.peek, `double-tap the card picture: shown large (${held && Math.round(held.w)} px, ${held && held.src}), a tap hides it, no full view`);
  const h2 = await fit();
  ok(h2 > 150 && h2 < 260, "small card with a result (B2): big picture, name and buttons beside it, condition tiles under, printing buttons, " + h2 + " css px tall at 250 px wide");
  // the printing on the picture, both parts (Derek, 2026-12-01: "holo vs non-holo and unlimited vs 1st edition are not all shown at once")
  // today's catalog decides which printing opens first (2026-12-21: a "Shadowless Unlimited Holofoil" printing appeared), so pick Shadowless 1st Edition
  const was = await page.evaluate(() => { const on = document.querySelector("#results .card.open .pchip.on"), c = document.querySelector('#results .card.open .pchip[data-k="Shadowless 1st Edition Holofoil"]');
    if (c && on !== c) { c.click(); return on ? on.dataset.k : ""; } return ""; });
  await page.waitForTimeout(300);
  const bdg = await page.evaluate(() => { const b = document.querySelector("#phonebar .pbadges"); const on = document.querySelector("#results .card.open .pchip.on");
    const pq = document.querySelector("#phonebar .pq.on b");
    return { lines: b ? Array.from(b.querySelectorAll(".pbadge")).map((x) => x.textContent) : [], k: on ? on.dataset.k : "", chip: pq ? pq.textContent : "",
      parts: ["Normal", "Holofoil", "Reverse Holofoil", "1st Edition", "Unlimited Holofoil", "Shadowless 1st Edition Holofoil", "Master Ball Pattern"].map((k) => window.__phone.printParts(k, ["1st Edition", "Unlimited", "Shadowless 1st Edition Holofoil"])).map((x) => [x.ed, x.fi].filter(Boolean).join(" ")) }; });
  ok(bdg.lines.length >= 2 && /^(1ST ED|UNLIMITED|SHADOWLESS)/.test(bdg.lines[0]) && /HOLO/.test(bdg.lines[bdg.lines.length - 1]) && bdg.parts.join("|") === "UNLIMITED NON-HOLO|UNLIMITED HOLO|UNLIMITED REVERSE HOLO|1ST ED NON-HOLO|UNLIMITED HOLO|SHADOWLESS,1ST ED HOLO|UNLIMITED MASTER BALL" && bdg.chip === "Shdl 1st",
    `printing badge shows edition and finish together: ${bdg.lines.join(" / ")} (${bdg.k}, chip "${bdg.chip}"); keys: ${bdg.parts.join(", ")}`);
  if (was) { await page.evaluate((k) => { const c = document.querySelector('#results .card.open .pchip[data-k="' + k + '"]'); if (c) c.click(); }, was); await page.waitForTimeout(300); }   // back to the printing the rest expects
  // the holo kind from the product name (Derek, 2026-12-01: "Cosmos or Cracked Ice, I want to see that")
  const kinds = await page.evaluate(() => [["Holofoil", "Drifloon 005 Cosmos Holo"], ["Holofoil", "Yveltal 78 146 Cracked Ice Holo"], ["Reverse Holofoil", "Meowth 80 99 Mirror Reverse Holo"],
    ["Reverse Holofoil", "Eevee 130 185 Reverse Cosmos Holo"], ["Holofoil", "Solgaleo 87 145 Water Web Holo"], ["Holofoil", "Psyduck 032 193 Love Ball Pattern"], ["Holofoil", "Charizard"], ["Reverse Holofoil", "Gengar Cosmos Holo"]]
    .map(([k, n]) => window.__phone.printParts(k, [k], n).fi));
  ok(kinds.join("|") === "COSMOS HOLO|CRACKED ICE|MIRROR HOLO|REVERSE COSMOS|WATER WEB|LOVE BALL|HOLO|REVERSE HOLO", "holo kind from the name: " + kinds.join(", "));
  // each picker / matches tile names the printing its one price is for (Derek, 2027-01-01: "I need to see Holo type from this screen as well")
  const pp = await page.evaluate(() => [{ n: "Mewtwo", px: { "Unlimited Holofoil": { m: 80 }, "1st Edition Holofoil": { m: 400 }, "Shadowless Holofoil": { m: 200 } } },
    { n: "Mewtwo 51 108 Cracked Ice Holo", px: { Holofoil: { m: 56 } } }, { n: "Mewtwo", px: { Holofoil: { m: 16 }, "Reverse Holofoil": { m: 9 } } }, { n: "Box", sealed: true, px: { Normal: { m: 90 } } }]
    .map((r) => window.__phone.pricePrint(r)));
  ok(pp[0] === "Unl Holo +2" && pp[1] === "Cracked Ice" && /^(Holo|Rev) \+1$/.test(pp[2]) && pp[3] === "", "tile printing under the price: " + pp.join(" | "));
  const rows = await page.evaluate(() => Array.from(document.querySelectorAll("#phonebar .pb")).map((r) => { const sm = r.querySelectorAll("small"); return { c: r.dataset.c, bid: r.querySelector("b").textContent.trim(), px: "$" + (document.querySelector(`#results .card.open .condgrid .bd.cpy[data-cond="${r.dataset.c}"]`) || { dataset: {} }).dataset.mkt, shown: sm[0].textContent.trim(), pm: (/^(\d+)%\s*of/.exec(sm[0].textContent.trim()) || [])[1], nm: (r.querySelector("em .pnm") || {}).textContent || "", be: sm[1].textContent.replace("b/e", "").trim() }; }));
  ok(rows.length === 5 && rows[4].c === "DMG" && rows.every((x) => /^\$[\d,]+$/.test(x.bid) && /^\$[\d,.]+$/.test(x.px)), "condition pills NM to DMG mirror the grid: " + rows.map((x) => `${x.c} ${x.bid} (mkt ${x.px}, b/e ${x.be})`).join(" | "));
  const beOK = await page.evaluate((rows) => rows.every((x) => { const m = +x.px.replace(/[$,]/g, ""), be = bidForProfit(m, 0, saleCtx(BY_ID.get(document.querySelector("#results .card.open").dataset.id), x.c)), shown = +x.be.replace(/[$,]/g, "");   // mkt of $100+ shows no cents, so allow $1 of rounding there
    return (m >= 100 ? Math.abs(shown - be) <= 1.5 : x.be === "$" + be.toFixed(2)) && shown >= +x.bid.slice(1).replace(/,/g, ""); }), rows);
  // % of market and net % on each pill (Derek, 2026-12-15): the bid sent as % of the pill's market, net % = (net proceeds - bid) / bid
  const rdOK = await page.evaluate((rows) => rows.every((x) => { const m = +x.px.replace(/[$,]/g, ""), v = +x.bid.slice(1).replace(/,/g, ""), card = BY_ID.get(document.querySelector("#results .card.open").dataset.id);
    const o = bidRead(v, m, npOf(m, saleCtx(card, x.c))); return o && +x.pm === o.pm && x.nm === nmTxt(o) && Math.abs(o.pm - v / m * 100) <= 0.5 + (m >= 100 ? 1 : 0); }), rows);
  ok(rdOK, "each pill shows its bid as % of market and its net %: " + rows.map((x) => `${x.c} ${x.nm} ${x.shown}`).join(" | "));
  ok(beOK, "break-even on each pill = the app's bidForProfit(price, 0) (fees only, same as the open card) with cents, never below the suggested bid: " + rows.map((x) => x.be).join(" "));
  const gridNM = await page.evaluate(() => { const b = document.querySelector("#results .card.open .condgrid .bd.cpy[data-cond='NM']"); return b ? b.dataset.bid : ""; });   // what a grid tap sends (whole dollars, rounded up when that keeps 75%+ of the profit)
  ok(gridNM && rows[0].bid.replace(/,/g, "") === "$" + gridNM, "NM pill sends what the full grid's NM sends: $" + gridNM);
  // one NM break-even everywhere (Derek, 2026-11-02: "break-even should be the price where I make $0, consistent by
  // condition"): the open card's top table, the result tile and the NM pill, before and after a verified NM read
  const beAll = async () => page.evaluate(() => {
    const card = document.querySelector("#results .card.open"), mb = card && card.querySelector(".maxbid"), tile = card && card.querySelector(".bids .bp b");
    const tb = mb && mb.querySelector(".bidtbl b.v.be"), top = tb ? tb.textContent.replace(/[$]/g, "") : "";
    const pill = document.querySelector('#phonebar .pb[data-c="NM"] small:nth-of-type(2)');
    const nmRow = card && card.querySelector(".condgrid .bd.cpy[data-cond='NM']");
    return { top: top ? "$" + top : "", tile: tile ? tile.textContent.trim() : "", pill: pill ? pill.textContent.replace("b/e", "").trim() : "", mkt: nmRow ? +nmRow.dataset.mkt : 0 };
  });
  const be0 = await beAll();
  await page.evaluate(() => { const id = document.querySelector("#results .card.open").dataset.id, c = CARDS.find((x) => x.id === id), k = openPrint(c), v = c.px[k], nm = v.m != null ? v.m : v.l;
    LIVE[liveKey(v.p || c.pid, k, "NM")] = { r: 0.9, m: nm * 0.9, nm, src: "market", at: Date.now() }; if (LIVE_REDRAW) LIVE_REDRAW(); });
  await page.waitForTimeout(500);
  const be1 = await beAll();
  const chk = await page.evaluate(([a, b]) => { const n = (x) => +String(x).replace(/[$,]/g, ""), f = (x) => x.top && x.tile && x.pill && Math.abs(n(x.top) - n(x.tile)) <= 1 && Math.abs(n(x.top) - n(x.pill)) <= 1 && Math.abs(n(x.top) - bidForProfit(x.mkt, 0, saleCtx(BY_ID.get(document.querySelector("#results .card.open").dataset.id), "NM"))) <= 1; return [f(a), f(b)]; }, [be0, be1]);
  await page.evaluate(() => { for (const k of Object.keys(LIVE)) delete LIVE[k]; if (LIVE_REDRAW) LIVE_REDRAW(); }); await page.waitForTimeout(400);   // the read must not leak into later checks
  ok(await page.evaluate(() => { const b = document.querySelector("#dashbtn"); return !b || getComputedStyle(b).display === "none"; }), "no dashboard button on the phone (Derek, 2026-11-04: it got in the way)");
  ok(chk[0] && chk[1] && be1.mkt < be0.mkt, `NM break-even is one number on the top table, the tile and the NM pill, also after a verified NM read: ${JSON.stringify(be0)} -> ${JSON.stringify(be1)}`);
  await page.screenshot({ path: path.join(OUT, "phone-card.png") });
  const scr = await page.evaluate(() => { const p = document.querySelector("#phonebar .prow"); const vis = Array.from(p.children).filter((b) => b.getBoundingClientRect().right <= p.getBoundingClientRect().right + 1).length; p.scrollLeft = 9999; return { vis, scrolls: p.scrollLeft > 0 }; });
  ok(scr.vis >= 3 && scr.vis < 5 && scr.scrolls, `condition tiles scroll sideways: ${scr.vis} fully visible, swipe for the rest`);
  await page.evaluate(() => { document.querySelector("#phonebar .prow").scrollLeft = 0; });
  // the background TCGplayer read: started by itself for the card shown, once
  await page.waitForTimeout(900);
  const auto1 = (await calls()).filter((x) => x.n === "http" && /tcgplayer/.test(x.a[1])).length;
  await page.evaluate(() => window.__phone.setMode("card")); await page.waitForTimeout(900);
  const auto2 = (await calls()).filter((x) => x.n === "http" && /tcgplayer/.test(x.a[1])).length;
  const fr = await page.evaluate(() => typeof FAST_REQ !== "undefined" && FAST_REQ && FAST_REQ.pid);
  ok(auto1 > 0 && auto2 === auto1 && !!fr, `background read of every condition for the card shown, once (${auto1} requests, product ${fr}); repaint adds none`);
  // ≡ shows the likely cards as pictures (replaced the ‹ › steps, Derek 2026-11-30: the name had no room); a tap prices that one
  const nm0 = await page.evaluate(() => document.querySelector("#phonebar .pn b").textContent + " " + document.querySelector("#phonebar .pn span").textContent);
  await page.evaluate(() => document.querySelector('#phonebar [data-t="choices"]').click()); await page.waitForTimeout(150);
  const pk2 = await page.evaluate(() => ({ n: document.querySelectorAll("#phonebar .pki").length, search: !!document.querySelector('#phonebar .pks[data-t="search"]'), head: !!document.querySelector("#phonebar .pkh") }));
  await page.evaluate(() => document.querySelectorAll("#phonebar .pki")[1].click()); await page.waitForTimeout(150);
  const step = await page.evaluate(() => [document.querySelector("#phonebar .pn b").textContent + " " + document.querySelector("#phonebar .pn span").textContent, (/\b(\d+\/\d+)\b/.exec((document.querySelector("#phonebar .pn span") || {}).textContent || "") || [])[1]]);
  ok(pk2.n > 1 && pk2.search && !pk2.head && step[0] !== nm0 && /^\d+\/\d+$/.test(step[1] || ""), `≡ shows ${pk2.n} likely cards (no "Which card?" header, 🔍 at the end); the tapped one is priced: ${step[0]}`);
  await page.evaluate(() => document.querySelector('#phonebar [data-t="choices"]').click()); await page.waitForTimeout(150);
  await page.evaluate(() => document.querySelectorAll("#phonebar .pki")[0].click()); await page.waitForTimeout(150);
  // list mode: the 🔍 button (the name and picture no longer open it, Derek 2026-11-04)
  await page.evaluate(() => document.querySelector('#phonebar [data-t="search"]').click());
  const lm = await page.evaluate(() => ({ list: document.body.classList.contains("ph-list") || document.body.classList.contains("ph-typing"), res: getComputedStyle(document.querySelector("#results")).display !== "none", q: getComputedStyle(document.querySelector("#q")).display !== "none" }));
  ok(lm.list && lm.res && lm.q, "🔍 opens the full view: search box and results shown");
  const st2 = await page.evaluate(() => (document.querySelector("#phonestat") || {}).textContent || "");
  await page.evaluate(() => { const q = document.querySelector("#q"); if (q) q.blur(); }); await page.waitForTimeout(150);   // 🔍 puts the keyboard up; this check is about the list
  ok(/charizard/i.test(st2) && /frame/.test(st2), "full view says what was read, with the frame link: " + st2.trim().slice(0, 80));
  const h3 = await fit(560);
  ok(h3 > h2 + 200, "list asks for a tall panel (native caps it): " + h3 + " css px");
  await page.screenshot({ path: path.join(OUT, "phone-list.png") });
  await page.evaluate(() => document.querySelector('#phonebar [data-t="toggle"]').click());
  await fit();

  console.log("3. bid from the strip");
  const before = (await calls()).length;
  await page.evaluate(() => document.querySelector("#phonebar .pb").click());   // a tap (page.click scrolls the snapping pill row first)
  await page.waitForTimeout(300);
  c = (await calls()).slice(before);
  const bid = c.find((x) => x.n === "bid");
  ok(bid && /^\d+$/.test(bid.a[0]), "Android.bid called with whole dollars: " + (bid ? bid.a.join(" / ") : "none"));
  ok(await page.evaluate(() => document.body.classList.contains("ph-card")), "still the compact card after the bid");
  const flash = await page.evaluate(() => (document.querySelector("#phonebar .pb") || {}).textContent || "");
  ok(/copied/.test(flash), "strip button flashes: " + flash);
  const tapped = await page.evaluate(() => typeof LAST_TAP !== "undefined" && LAST_TAP && LAST_TAP.n);
  ok(/charizard/i.test(String(tapped)), "the tap labeled the lot through the card's own chip: " + tapped);
  await page.screenshot({ path: path.join(OUT, "phone-card-copied.png") });
  await page.waitForTimeout(2700);

  // LP from the compact card: labelled LP, same number as the grid
  const b3 = (await calls()).length;
  await page.evaluate(() => document.querySelector('#phonebar .pb[data-c="LP"]').click());
  await page.waitForTimeout(300);
  const lpBid = (await calls()).slice(b3).find((x) => x.n === "bid");
  const lpTap = await page.evaluate(() => LAST_TAP && LAST_TAP.cond);
  ok(lpBid && lpTap === "LP" && rows[1].bid.replace(/,/g, "") === "$" + lpBid.a[0], `LP bid button sends the grid's LP bid, labelled LP: $${lpBid && lpBid.a[0]} (${lpTap})`);
  await page.waitForTimeout(2700);

  console.log("3b. picture match, clipboard, long press");
  await page.waitForFunction(() => window.__calls.filter((x) => x.n === "img").length > 1, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const pic = await page.evaluate(() => ({ imgs: window.__calls.filter((x) => x.n === "img").length, msg: (document.querySelector("#automsg") || {}).textContent || "" }));
  ok(pic.imgs > 1, `photos fetched through the app for the picture match: ${pic.imgs}`);
  ok(/picture/.test(pic.msg) && !/no reply|not on the phone|needs extension/.test(pic.msg), "picture match answered: " + (/picture[^·]*/.exec(pic.msg) || [""])[0].trim());
  const cp = await page.evaluate(() => window.__calls.filter((x) => x.n === "copy").map((x) => x.a[0]));
  ok(cp.length > 0 && cp.every((t) => /^\d+$/.test(t)), "page copies go through the app (no hidden textarea): " + cp.join(", "));
  ok(!(await calls()).slice(before).some((x) => x.n === "focus" && x.a[0] === true), "no keyboard request from a bid tap");
  const readsBefore = (await calls()).filter((x) => x.n === "grab").length;
  await page.evaluate(() => document.querySelector("#phonebar .pn").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
  await page.waitForTimeout(200);
  ok((await calls()).filter((x) => x.n === "grab").length === readsBefore, "a long press (contextmenu) does not read");
  const sel = await page.evaluate(() => Array.from(document.querySelectorAll("select")).filter((x) => getComputedStyle(x).display !== "none").length);
  ok(sel === 0, "no visible <select> (an overlay WebView crashes on dropdowns)");


  console.log("3c. speed: likely cards at the partial reading, photos fetched while the model finishes");
  await page.evaluate(() => {   // a streamed reply: name and number at 300 ms, the rest at 1.5 s
    window.__rr = window.recogRead;
    window.recogRead = (img, mk, key, onPartial) => new Promise((res) => {
      setTimeout(() => onPartial && onPartial({ name: "Pikachu", number: "58", total: "102", language: "en" }, 300), 300);
      setTimeout(() => res({ read: { card_visible: true, name: "Pikachu", number: "58", total: "102", language: "en", rarity: "Common", finish: "", set: "Base", confidence: 0.9, box: [] }, ms: 1500, model: "claude-sonnet-5-5", cost: 0 }), 1500);
    });
  });
  const img0 = (await calls()).filter((x) => x.n === "img").length;
  await page.evaluate(() => window.__phone.readNow("bubble"));
  await page.waitForTimeout(100);
  await page.evaluate(() => { const cv = document.createElement("canvas"); cv.width = 64; cv.height = 96; cv.getContext("2d").fillRect(0, 0, 64, 96); window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 720, 1560); });
  await page.waitForTimeout(800);
  const sp = await page.evaluate(() => ({ cls: document.querySelector("#phonecard").className, dim: getComputedStyle(document.querySelector("#phonebar")).opacity, imgs: window.__calls.filter((x) => x.n === "img").length }));
  ok(/partial/.test(sp.cls) && /sc-check/.test(sp.cls) && +sp.dim === 1 && sp.imgs > img0, `at the partial reading the card is usable (edge breathes: check) and photos are downloading (${sp.imgs - img0} so far)`);
  await page.waitForTimeout(1500);
  const sf = await page.evaluate(() => ({ cls: document.querySelector("#phonecard").className }));
  ok(!/reading/.test(sf.cls), "full reply: no longer reading (" + sf.cls + ")");
  await page.evaluate(() => { window.recogRead = window.__rr; });

  console.log("3d. Chinese copy price on the phone: TCGplayer requests through the app, price + bid on the small card");
  const zr = await page.evaluate(() => new Promise((res) => {
    const h = (e) => { if (e.data && e.data.type === "cardcomp-tcg-post-ack" && e.data.req === "zt1") { window.removeEventListener("message", h); res(e.data); } };
    window.addEventListener("message", h);
    window.postMessage({ type: "cardcomp-tcg-post", req: "zt1", url: "https://mp-search-api.tcgplayer.com/v1/product/990042382/listings" /* a made-up product: the open card's own printing is not it, so the app asks for nothing else here */, body: { size: 50 } }, location.origin);
    setTimeout(() => res({ timeout: true }), 5000);
  }));
  const zc = (await calls()).filter((x) => x.n === "http" && /990042382\/listings/.test(x.a[1] || "")).length;
  ok(!zr.timeout && zr.req === "zt1" && zc === 1, `listings request went through the app and was answered (here TCGplayer is unreachable: ${zr.err || "data"})`);
  await page.evaluate(() => {
    window.__zhClicked = 0; window.__phone.setMode("card");
    let am = document.querySelector("#automsg");
    if (!am) { const al = document.querySelector("#autoline") || document.body.appendChild(Object.assign(document.createElement("div"), { id: "autoline" })); am = al.appendChild(Object.assign(document.createElement("span"), { id: "automsg" })); }
    am.insertAdjacentHTML("beforeend", '<div class="zhauto"><div><b>Chinese sold ≈ $12.50</b> <span>avg of the 3 latest sales: $12 · $13 · $12.50</span> <button class="zhbid" data-bid="9">bid $9</button></div></div>');
    am.querySelector(".zhbid").addEventListener("click", () => window.__zhClicked++);
  });
  await page.waitForTimeout(300);
  const zb = await page.evaluate(() => { const b = document.querySelector('#phonealert [data-t="zhbid"]'); const t = (document.querySelector("#phonealert .pzh") || {}).textContent || ""; if (b) b.click(); return { t, has: !!b, clicked: window.__zhClicked }; });
  ok(zb.has && /Chinese sold ≈ \$12\.50/.test(zb.t) && zb.clicked === 1, "small card shows the Chinese price and its bid button sends it: " + zb.t);
  await page.evaluate(() => { const z = document.querySelector("#automsg .zhauto"); if (z) z.remove(); });

  // a Chinese read: the candidates' pictures, no lookups; the card tapped is looked up alone, then its bid
  const zids = await page.evaluate(() => CARDS.filter((c) => /^sylveon/i.test(c.n) && c.px).slice(0, 3).map((c) => c.id));
  await page.evaluate((ids) => {
    const now = Date.now();
    window.__zhCalls = []; window.__zhOrig = window.zhLookup;
    window.zhLookup = async (cands) => { window.__zhCalls.push(cands.map((c) => c.id)); await new Promise((r) => setTimeout(r, 150));
      const id = cands[0].id; return { ok: true, ids: cands.map((c) => c.id), checked: cands.length, errs: [], dbg: [],
        hits: [{ id, pid: 1, p: 14, title: "Sylveon Chinese" }, { id, pid: 1, p: 15, title: "S-Chinese" }],
        sold: [{ id, pid: 1, p: 12, at: now - 864e5 }, { id, pid: 1, p: 13, at: now - 2 * 864e5 }, { id, pid: 1, p: 12.5, at: now - 3 * 864e5 }] }; };
    window.ZH_LAST = { key: 1, at: now, ids };
    window.__phone.setMode("card"); window.dispatchEvent(new Event("cardcomp-zh"));
  }, zids);
  await page.waitForTimeout(300);
  const zp = await page.evaluate(() => ({ items: Array.from(document.querySelectorAll('#phonebar [data-t="zhpick"]')).map((x) => ({ id: x.dataset.id, t: x.textContent, img: !!x.querySelector("img") })), calls: window.__zhCalls.length }));
  ok(zp.items.length === zids.length && zp.items.every((x) => x.img) && zp.calls === 0, "Chinese read: the candidates' pictures to pick from, no price lookups yet: " + zp.items.map((x) => x.t).join(" | "));
  await page.screenshot({ path: path.join(OUT, "phone-zh-pick.png") });
  const nb0 = (await calls()).filter((x) => x.n === "bid").length;
  await page.evaluate(() => document.querySelectorAll('#phonebar [data-t="zhpick"]')[1].click());
  await page.waitForTimeout(80);
  const zw = await page.evaluate(() => document.querySelector("#phonebar").textContent);
  await page.waitForTimeout(400);
  const zv = await page.evaluate(() => ({ t: document.querySelector("#phonebar").textContent, bid: (document.querySelector('#phonebar [data-t="zhbid"]') || {}).dataset, calls: window.__zhCalls }));
  await page.screenshot({ path: path.join(OUT, "phone-zh-card.png") });
  await page.evaluate(() => document.querySelector('#phonebar [data-t="zhbid"]').click());
  await page.waitForTimeout(300);
  zv.tap = await page.evaluate(() => LAST_TAP && { id: LAST_TAP.id, n: LAST_TAP.n, m: LAST_TAP.condMarket, zh: LAST_TAP.zh });
  const nb = (await calls()).filter((x) => x.n === "bid");
  ok(/checking|\d+ sold/.test(zw) && zv.calls.length === 1 && zv.calls[0][0] === zids[1], "tap a card: only that card is looked up (" + JSON.stringify(zv.calls) + "; at 80 ms: " + (/checking/.test(zw) ? "checking" : "already priced") + ")");   // the mocked lookup can beat the 80 ms read
  const zpl = await page.evaluate(() => Array.from(document.querySelectorAll("#phonebar .prow.zp .pb")).map((x) => ({ t: x.textContent, alt: x.classList.contains("alt") })));
  ok(zpl.length === 2 && /SOLD/.test(zpl[0].t) && !zpl[0].alt && zpl[1].alt && zpl.every((x) => /\d+%\s*of\s*\$[\d.]+b\/e\$\d+\.\d\d/.test(x.t) && /[+−]\d+%/.test(x.t)), "Chinese bids as pills like the conditions: sold first (used), listed dashed, each bid / mkt / b/e: " + zpl.map((x) => x.t).join(" | "));
  ok(/sold\s*\$12\.00 [A-Z][a-z]{2} \d/.test(zv.t) && /(EN|JP) \$[\d.]+/.test(zv.t) && /listed\s*\$14\.00 · \$15\.00/.test(zv.t) && /of\s*\$12\.42/.test(zv.t) && /of\s*\$14\.50/.test(zv.t) && zv.bid && zv.bid.zh === zids[1] && zv.bid.mkt === "12.42" && zv.tap && zv.tap.id === zids[1] && zv.tap.m === 12.42 && /^中 /.test(zv.tap.n) && nb.length === nb0 + 1 && nb[nb.length - 1].a[0] === zv.bid.bid, `its Chinese sales, listings and bid $${zv.bid && zv.bid.bid} (sent, labeled as the Chinese copy at $12.42, newest sale weighted most: ${JSON.stringify(zv.tap)})`);
  await page.evaluate(() => { window.zhLookup = window.__zhOrig; });
  await page.evaluate(() => { window.ZH_LAST = null; window.dispatchEvent(new Event("cardcomp-zh")); });

  console.log("3e. read journal: every read saved to the private repo (text only): reading, match and pick");
  await page.evaluate(() => {
    window.__puts = []; const of = window.fetch;
    window.fetch = (u, o) => { if (/api\.github\.com\/repos\/pm-derek\/cardcomp-data\/contents\/phone-reads\//.test(String(u))) { window.__puts.push({ u: String(u), b: JSON.parse(o.body) }); return Promise.resolve({ ok: true, status: 201 }); }
      if (/api\.github\.com\/repos\/pm-derek\/cardcomp-data\/contents\/phone-frames\//.test(String(u))) { if (!window.__fbranch) return Promise.resolve({ ok: false, status: 404 }); window.__fputs.push({ u: String(u), b: JSON.parse(o.body) }); return Promise.resolve({ ok: true, status: 201 }); }
      if (/cardcomp-data\/git\/ref\/heads\/main$/.test(String(u))) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ object: { sha: "abc123" } }) });
      if (/cardcomp-data\/git\/refs$/.test(String(u))) { const b = JSON.parse(o.body); window.__fbranch = b.ref + "@" + b.sha; return Promise.resolve({ ok: true, status: 201 }); }
      return of(u, o); };
    window.__fbranch = "";
    window.__fputs = []; window.__phone.frameUntil(Date.now() + 60e3);
    window.__keyOrig = window.Android.key; window.Android.key = (n) => (n === "github" ? "ghp_test" : n === "anthropic" ? "sk-ant-test" : "");
  });
  await page.evaluate(() => window.__phone.readNow("bubble")); await page.waitForTimeout(100);
  await page.evaluate(() => { const cv = document.createElement("canvas"); cv.width = 640; cv.height = 900; cv.getContext("2d").fillRect(0, 0, 640, 900); window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 640, 900); });
  await page.waitForTimeout(1800);
  await page.evaluate(() => window.__phone.journalNow()); await page.waitForTimeout(200);
  const jr = await page.evaluate(() => window.__puts.map((x) => ({ u: x.u, e: JSON.parse(decodeURIComponent(escape(atob(x.b.content)))) })));
  const jl = jr[jr.length - 1] || {}, je = jl.e || {};
  ok(jr.length >= 1 && /phone-reads\/\d{4}-\d\d-\d\d\/\d{6}-/.test(jl.u) && !je.frame && JSON.stringify(je).length < 4000 && je.read && je.read.name && je.match && je.match.kind && "shown" in je,
    `read saved (the previous read is saved when the next starts): ${jl.u ? jl.u.split("/contents/")[1] : "none"} (read ${je.read && je.read.name}, match ${je.match && je.match.kind}, ${JSON.stringify(je).length} bytes, no picture)`);
  // full frames for two weeks (Derek, 2026-12-21): beside the journal file, same name, on the "frames" branch; none after the end date
  await page.waitForTimeout(300);
  const fp = await page.evaluate(() => window.__fputs.map((x) => ({ u: x.u.split("/contents/")[1], br: x.b.branch, n: (x.b.content || "").length })));
  const fl = fp[fp.length - 1] || {};
  const fbr = await page.evaluate(() => window.__fbranch);
  ok(fbr === "refs/heads/frames@abc123", "no frames branch yet: started from main, then the frame saved (" + fbr + ")");
  ok(fp.length >= 1 && fl.br === "frames" && fl.n > 500 && jl.u && fl.u === jl.u.split("/contents/")[1].replace("phone-reads/", "phone-frames/").replace(/\.json$/, ".jpg"),
    `the read's full frame saved beside it on the frames branch: ${fl.u} (${fl.n} base64 chars)`);
  await page.evaluate(() => { window.__fputs.length = 0; window.__puts.length = 0; window.__phone.frameUntil(Date.now() - 1); });
  await page.evaluate(() => window.__phone.readNow("bubble")); await page.waitForTimeout(100);
  await page.evaluate(() => { const cv = document.createElement("canvas"); cv.width = 640; cv.height = 900; cv.getContext("2d").fillRect(0, 0, 640, 900); window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 640, 900); });
  await page.waitForTimeout(1800);
  await page.evaluate(() => window.__phone.journalNow()); await page.waitForTimeout(400);
  const fp2 = await page.evaluate(() => ({ f: window.__fputs.length, j: window.__puts.length }));
  ok(fp2.f === 0 && fp2.j >= 1, `after the end date no frame is saved, the text journal still is (${fp2.f} frames, ${fp2.j} journal)`);
  // "wrong results" mark (Derek, 2027-01-01): a small thumbs-down on the picture after his own scan; saved with the scan; nothing moves
  console.log("3f. wrong results mark, and scans that did nothing are journaled");
  const scan1 = async (src) => { await page.evaluate((s) => window.__phone.readNow(s), src || "bubble"); await page.waitForTimeout(100);
    await page.evaluate(() => { const cv = document.createElement("canvas"); cv.width = 640; cv.height = 900; cv.getContext("2d").fillRect(0, 0, 640, 900); window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 640, 900); });
    await page.waitForTimeout(1800); };
  const geo = () => page.evaluate(() => { const r = (q) => { const e = document.querySelector(q); return e ? Math.round(e.getBoundingClientRect().top * 10) / 10 + "/" + Math.round(e.getBoundingClientRect().height * 10) / 10 : "-"; };
    const w = document.querySelector('#phonebar [data-t="wrong"]'); return { pw: w ? Math.round(w.getBoundingClientRect().width) : 0, ph: w ? Math.round(w.getBoundingClientRect().height) : 0, card: r("#phonecard"), bid: r("#phonebar .pb"), img: r("#phonebar .pimg"), row: r("#phonebar .pkrow"), pick: !!document.querySelector("#phonebar .pk"), pwr: !!w, on: !!w && w.classList.contains("on"), st: window.__phone.wrongState() }; });
  await page.evaluate(() => { const of = window.fetch; window.__wputs = [];
    window.fetch = (u, o) => { if (/cardcomp-data\/contents\/phone-wrong\//.test(String(u))) { window.__wputs.push({ u: String(u), b: JSON.parse(o.body) }); return Promise.resolve({ ok: true, status: 201 }); } return of(u, o); }; });
  await scan1();
  const w0 = await geo();
  ok(w0.pwr && !w0.on && w0.st && w0.st.open, "after his scan the wrong-results mark shows, off (" + (w0.pick ? "on the pick row " : "on the picture ") + JSON.stringify(w0.st) + ")");
  await page.evaluate(() => document.querySelector('#phonebar [data-t="wrong"]').click()); await page.waitForTimeout(150);
  const w1 = await geo();
  ok(w1.on && w1.st.on && w1.card === w0.card && w1.bid === w0.bid && w1.img === w0.img && w1.row === w0.row, `a tap marks it and nothing moves (card ${w0.card} -> ${w1.card}, bid ${w0.bid} -> ${w1.bid})`);
  const pkW = await page.evaluate(() => !!document.querySelector("#phonepeek"));
  ok(!pkW, "the tap does not open the large picture");
  await page.evaluate(() => document.querySelector('#phonebar [data-t="wrong"]').click()); await page.waitForTimeout(150);
  const w2 = await geo();
  ok(!w2.on && !w2.st.on, "a second tap takes it back");
  // QA + Derek ("too intrusive"): on the pick row the mark is a small glyph at the row's top right, over the row; no candidate moves for it,
  // it stays in sight while the row is scrolled, and a tap on it changes it in place (the row does not jump back)
  const pr = await page.evaluate(async () => { const row = document.querySelector("#phonebar .pkrow"), t = document.querySelector("#phonebar .pkw"); if (!row || !t) return null;
    row.scrollLeft = 0; await new Promise((r) => setTimeout(r, 120)); const R = row.getBoundingClientRect(), k1 = row.querySelector(".pki"), tb = t.getBoundingClientRect();
    const out = { k1x: Math.round(k1.getBoundingClientRect().left - R.left), w: Math.round(tb.width), h: Math.round(tb.height), inRow: row.contains(t), right: Math.round(R.right - tb.right), rowH: Math.round(R.height) };
    row.scrollLeft = 120; await new Promise((r) => setTimeout(r, 80)); out.sl0 = row.scrollLeft; out.right1 = Math.round(row.getBoundingClientRect().right - t.getBoundingClientRect().right);
    t.click(); await new Promise((r) => setTimeout(r, 150));
    const t2 = document.querySelector("#phonebar .pkw"); Object.assign(out, { sl1: row.scrollLeft, same: t2 === t, on: t2.classList.contains("on"), conn: row.isConnected });
    t2.click(); await new Promise((r) => setTimeout(r, 150)); out.off = !document.querySelector("#phonebar .pkw").classList.contains("on"); out.sl2 = row.scrollLeft; row.scrollLeft = 0; return out; });
  ok(pr && pr.k1x === 0 && !pr.inRow && pr.w <= 20 && pr.h <= 20, "pick row: the mark is a 20 px glyph over the row, and the first candidate is where it always was (not pushed right): " + JSON.stringify(pr));
  ok(pr && pr.right === pr.right1 && pr.right <= 4 && (pr.sl0 === 0 || (pr.sl1 === pr.sl0 && pr.sl2 === pr.sl0)) && pr.same && pr.conn && pr.on && pr.off,
    "pick row: it stays at the top right while the row is scrolled; a tap marks it in place and the row does not jump");
  await page.evaluate(() => { const k = document.querySelector('#phonebar [data-t="pick"]'); if (k) k.click(); }); await page.waitForTimeout(400);
  const c0 = await geo();
  await page.evaluate(() => { const b = document.querySelector("#phonebar .pimg .pwr"); if (b) b.click(); }); await page.waitForTimeout(150);
  const c1 = await geo();
  ok(c0.pwr && !c0.pick && !c0.on && c1.on && c0.bid !== "-" && c1.bid === c0.bid && c1.card === c0.card && c1.img === c0.img && !(await page.evaluate(() => !!document.querySelector("#phonepeek"))),
    `with a card up the mark sits on the picture; a tap marks it, no bid moves, no large picture (bid ${c0.bid} -> ${c1.bid}, card ${c0.card} -> ${c1.card})`);
  await page.evaluate(() => { const b = document.querySelector("#phonebar .pimg .pwr"); if (b) b.click(); }); await page.waitForTimeout(150);
  ok(c0.pw <= 18 && c0.ph <= 18, `the mark on the picture is small (${c0.pw} x ${c0.ph} px)`);
  // the "other results" button stays when the panel is shrunk (Derek, 2027-01-01), in the name line's own height
  const ch = await page.evaluate(async () => { const out = [];
    window.__phone.room(48); await new Promise((r) => setTimeout(r, 350));
    const b6 = document.querySelector('#phonebar .pi [data-t="choices"]'), s6 = /\bs6\b/.test(document.querySelector("#phonecard").className), v6 = !!b6 && b6.getBoundingClientRect().width > 0;
    for (const room of [0, 159, 95]) { window.__phone.room(room); await new Promise((r) => setTimeout(r, 350));
      const b = document.querySelector('#phonebar .pi [data-t="choices"]'), pi = document.querySelector("#phonebar .pi"), nm = document.querySelector("#phonebar .pt b"), pc = document.querySelector("#phonecard");
      const bb = b ? b.getBoundingClientRect() : null;
      out.push({ room, lvl: (pc.className.match(/\bs\d\b/g) || []).join(" "), has: !!b, w: bb ? Math.round(bb.width) : 0, h: bb ? Math.round(bb.height) : 0, piH: Math.round(pi.getBoundingClientRect().height * 10) / 10, nmH: Math.round(nm.getBoundingClientRect().height * 10) / 10, cardH: Math.round(pc.getBoundingClientRect().height * 10) / 10 }); }
    const b = document.querySelector('#phonebar .pi [data-t="choices"]'); if (b) b.click(); await new Promise((r) => setTimeout(r, 300));
    const pick = !!document.querySelector("#phonebar .pk"); window.__phone.room(0); await new Promise((r) => setTimeout(r, 350));
    const k = document.querySelector('#phonebar [data-t="pick"]'); if (k) k.click(); await new Promise((r) => setTimeout(r, 400)); return { out, pick, s6, v6 }; });
  ok(ch.s6 && !ch.v6, "the one-line card (smallest panel) has no other-results button: it would sit under the bid tile (s6 " + ch.s6 + ", shown " + ch.v6 + ")");
  ok(ch.out.every((x) => x.has && x.w > 0 && x.h > 0) && ch.out.slice(1).every((x) => x.h <= x.nmH + 1) && ch.pick,
    "shrunk panel: the other-results button is still there, no taller than the name line, and a tap shows the pick row: " + JSON.stringify(ch));
  await page.evaluate(() => { window.__puts.length = 0; document.querySelector('#phonebar [data-t="wrong"]').click(); window.__phone.journalNow(); }); await page.waitForTimeout(300);
  const wj = await page.evaluate(() => window.__puts.map((x) => ({ u: x.u.split("/contents/")[1], e: JSON.parse(decodeURIComponent(escape(atob(x.b.content)))) })));
  const wje = (wj[wj.length - 1] || {}).e || {};
  ok(wje.wrong && wje.wrong.at && Array.isArray(wje.wrong.top) && wje.wrong.top.length <= 3 && "shown" in wje.wrong && !(await page.evaluate(() => window.__wputs.length)), "the mark is saved inside that scan's journal entry: " + JSON.stringify(wje.wrong));
  await scan1(); await page.evaluate(() => { window.__puts.length = 0; window.__phone.journalNow(); }); await page.waitForTimeout(300);
  const wj2 = await page.evaluate(() => window.__puts.map((x) => x.u.split("/contents/")[1]));
  await page.evaluate(() => { const b = document.querySelector('#phonebar [data-t="wrong"]'); b.click(); }); await page.waitForTimeout(150);
  await page.evaluate(() => { const b = document.querySelector('#phonebar [data-t="wrong"]'); b.click(); }); await page.waitForTimeout(200);
  const wp = await page.evaluate(() => window.__wputs.map((x) => ({ u: x.u.split("/contents/")[1], e: JSON.parse(decodeURIComponent(escape(atob(x.b.content)))) })));
  ok(wp.length === 1 && wj2.length === 1 && wp[0].u === wj2[0].replace("phone-reads/", "phone-wrong/") && wp[0].e.read === wj2[0] && wp[0].e.scan && (await geo()).on,
    "marked after the entry was saved: one small file in phone-wrong/ with the same name, and a second tap sends nothing more (" + (wp[0] && wp[0].u) + ")");
  // scans that did nothing: no picture, and a scan his next tap cut off, each leave a journal entry that says so
  await page.evaluate(() => { window.__puts.length = 0; window.__phone.readNow("bubble"); window.__phone.frameFail(window.__lastReq, "capture not running"); }); await page.waitForTimeout(300);
  const nj = await page.evaluate(() => window.__puts.map((x) => JSON.parse(decodeURIComponent(escape(atob(x.b.content))))));
  ok(nj.some((e) => /^no picture: capture not running/.test(e.err || "")), "a tap that got no picture is journaled: " + JSON.stringify(nj.map((e) => e.err)));
  await page.waitForTimeout(900);
  await page.evaluate(() => { window.__puts.length = 0; window.__rr3 = window.recogRead;
    window.recogRead = (img, mk, key, onPartial) => new Promise((res) => setTimeout(() => res({ read: { card_visible: true, name: "Charizard", number: "4", total: "102", language: "en", confidence: 0.95, box: [] }, ms: 3000 }), 3000));
    window.__phone.readNow("bubble"); const cv = document.createElement("canvas"); cv.width = 640; cv.height = 900; cv.getContext("2d").fillRect(0, 0, 640, 900);
    window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 640, 900); });
  await page.waitForTimeout(900);
  await page.evaluate(() => { window.__phone.stillReading(); window.recogRead = window.__rr3; const cv = document.createElement("canvas"); cv.width = 640; cv.height = 900; cv.getContext("2d").fillRect(0, 0, 640, 900); window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 640, 900); });
  await page.waitForTimeout(3600);
  const cj = await page.evaluate(() => window.__puts.map((x) => JSON.parse(decodeURIComponent(escape(atob(x.b.content))))));
  ok(cj.some((e) => e.err === "cut off by his next tap" && !e.read), "a scan his next tap cut off is journaled as that, not as a bare 'none': " + JSON.stringify(cj.map((e) => e.err || (e.read && e.read.name) || "none")));
  // a small picture of the card is kept from each read; a win saves the newest one taken during its lot (Derek, 2026-12-15:
  // "i want to see the image of what was scanned")
  const spc = await page.evaluate(async () => {
    const of = window.fetch, puts = []; window.fetch = (u, o) => { if (/contents\/scan-pics\//.test(String(u))) { puts.push({ u: String(u), b: JSON.parse(o.body) }); return Promise.resolve({ ok: true, status: 201 }); } return of(u, o); };
    const n = window.__phone.crops(), now = Date.now();
    const lost = window.__phone.cropSave({ me: false, sold: true, startedAt: now - 60000, at: now, seller: "some_seller" });
    const old = window.__phone.cropSave({ me: true, sold: true, startedAt: now + 600000, at: now + 700000, seller: "some_seller" });
    const p = window.__phone.cropSave({ me: true, sold: true, startedAt: now - 60000, at: now, seller: "Some.Seller" });
    await new Promise((r) => setTimeout(r, 50)); window.fetch = of;
    const b = puts[0] && puts[0].b.content || "";
    return { n, lost, old, p, puts: puts.length, jpeg: /^\/9j\//.test(b), kb: Math.round(b.length * 0.75 / 1024) };
  });
  ok(spc.n >= 1 && spc.lost === null && spc.old === null && /^scan-pics\/\d{4}-\d\d-\d\d\/\d{13}-some-seller\.jpg$/.test(spc.p || "") && spc.puts === 1 && spc.jpeg && spc.kb < 60,
    `a win saves the scan picture taken during its lot, a loss or another lot none: ${JSON.stringify(spc)}`);
  await page.evaluate(() => { window.Android.key = window.__keyOrig; });

  await page.evaluate(() => { window.__phone.setMode("card"); window.__phone.bidAck({ ok: false, why: "exact" }); }); await page.waitForTimeout(250);
  const ex = await page.evaluate(() => ({ warn: (document.querySelector("#phonealert .pwarn") || {}).textContent || "", bg: (() => { const w = document.querySelector("#phonealert .pwarn"); return w ? getComputedStyle(w).backgroundColor : ""; })() }));
  ok(/Max Bid is OFF in Whatnot\. Nothing entered/.test(ex.warn) && /192, 57, 43/.test(ex.bg), "Max Bid off and could not be switched: nothing entered, big red warning: " + ex.warn);
  await page.screenshot({ path: path.join(OUT, "phone-maxoff.png") });
  await page.evaluate(() => window.__phone.bidAck({ ok: true, how: "typed", maxOn: true })); await page.waitForTimeout(250);
  const mo = await page.evaluate(() => ({ warn: !!document.querySelector("#phonealert .pwarn"), st: (document.querySelector("#phonestat") || {}).textContent || "" }));
  ok(!mo.warn && /switched it on/.test(mo.st), "Max Bid switched on by the app: the warning goes, a gold note says so: " + mo.st);

  // Android ended the capture (screen switching): reading state clears, the note says to tap START
  await page.waitForTimeout(8200);
  await page.evaluate(() => window.__phone.captureLost()); await page.waitForTimeout(250);
  const cl = await page.evaluate(() => ({ st: (document.querySelector("#phonestat") || {}).textContent || "", rd: /sc-read|reading/.test(document.querySelector("#phonecard").className) }));
  ok(/tap START/i.test(cl.st) && !cl.rd, "capture lost: not reading, note says tap START: " + cl.st);

  console.log("4. keyboard rule");
  const b4 = (await calls()).length;
  await page.evaluate(() => document.querySelector('#phonebar [data-t="search"]').click());   // 🔍 opens the list and focuses the box
  await page.waitForTimeout(100);
  c = (await calls()).slice(b4);
  ok(c.some((x) => x.n === "focus" && x.a[0] === true), "focus(true) when the search box takes focus");
  ok(c.findIndex((x) => x.n === "focus" && x.a[0] === true) < c.findIndex((x) => x.n === "layout" && x.a[0] === "list"), "🔍 makes the window focusable before it opens the full view");
  ok(c.some((x) => x.n === "layout" && x.a[0] === "typing"), "layout(typing)");
  await page.evaluate(() => document.querySelector("#q").blur());
  await page.waitForTimeout(300);
  c = (await calls()).slice(b4);
  ok(c.some((x) => x.n === "focus" && x.a[0] === false), "focus(false) on blur");
  ok(c.filter((x) => x.n === "layout").pop().a[0] === "list", "after typing with text in the box: the list");

  const b4b = (await calls()).length;
  await page.evaluate(() => document.querySelector("#q").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  ok((await calls()).slice(b4b).some((x) => x.n === "focus" && x.a[0] === true), "touch-down on a text field asks for focus (the panel is never focusable on its own)");
  const b4c = (await calls()).length;
  await page.evaluate(() => document.querySelector("#phonebar").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  ok(!(await calls()).slice(b4c).some((x) => x.n === "focus" && x.a[0] === true), "touch-down elsewhere does not");

  // typing a whole query: focus stays in the box, the text arrives whole, nothing is opened under the finger
  await page.evaluate(() => { const q = document.querySelector("#q"); q.value = ""; });
  await page.evaluate(() => document.querySelector('#phonebar [data-t="search"]').click());
  await page.keyboard.type("reshiram charizard sm247", { delay: 60 });
  await page.waitForTimeout(500);
  const ty = await page.evaluate(() => ({ v: document.querySelector("#q").value, f: document.activeElement && document.activeElement.id, top: (document.querySelector("#results .card .nm") || {}).textContent || "", open: document.querySelectorAll("#results .card.open").length }));
  ok(ty.v === "reshiram charizard sm247" && ty.f === "q", `typing keeps focus and every letter: "${ty.v}" (focus ${ty.f})`);
  ok(/SM247/.test(ty.top) && ty.open === 0, `top result ${ty.top.trim()}, no card opened while typing`);
  // a number that is not in the catalog: said plainly
  await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "charizard sm999"; q.dispatchEvent(new Event("input", { bubbles: true })); q.blur(); });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__phone.setMode("card"));
  await page.waitForTimeout(300);
  const miss = await page.evaluate(() => (document.querySelector("#phonebar .pmiss") || {}).textContent || "");
  ok(/no card #SM999/.test(miss), "no exact match is said plainly: " + miss);
  await page.screenshot({ path: path.join(OUT, "phone-card-miss.png") });

  console.log("6. lot reader (Android screen texts, from Derek's screenshots)");
  const W = 1080, H = 2340;
  const T = (t, l, y, r, b, c) => ({ t, l, y, r, b, c: c ? 1 : 0 });
  const head = [T("domvault_card", 210, 115, 460, 160), T("5.0", 260, 175, 300, 210), T("39", 870, 145, 915, 185)];
  const chat = [T("westoncon82064", 160, 1560, 430, 1600), T("pls boo", 160, 1605, 300, 1650), T("ag3nt_penoy06", 160, 1680, 400, 1720), T("joined 👋", 160, 1722, 330, 1765), T("Say something…", 80, 1775, 690, 1860, 1)];
  const live = (n, price, timer, lead, next) => [...head, ...chat,
    ...(lead ? [T(lead, 100, 1880, 560, 1925), T("is winning!", 570, 1880, 770, 1925)] : []),
    T(`Card on screen #${n}`, 260, 1935, 650, 1985), T("Mint", 260, 1995, 340, 2040), T("$0.38 Shipping + Taxes", 260, 2050, 610, 2095),
    T("$" + price, 980, 1935, 1035, 1985), T(timer, 940, 1995, 1035, 2040), T("Custom", 160, 2160, 330, 2210, 1), T(`Bid $${next}`, 590, 2160, 740, 2210, 1)];
  const sold = (n, price, who) => [...head, ...chat, T(who, 100, 1880, 400, 1925), T("won!", 410, 1880, 480, 1925),
    T(`Card on screen #${n}`, 260, 1935, 650, 1985), T("Mint", 260, 1995, 340, 2040), T("$0.38 Shipping + Taxes", 260, 2050, 610, 2095),
    T("$" + price, 980, 1935, 1035, 1985), T("Sold", 960, 1995, 1035, 2040), T("Awaiting Next Item", 360, 2160, 720, 2210, 1),
    T(who, 330, 860, 750, 920), T("Won the auction!", 370, 940, 710, 990)];
  const sheet = (n, price) => [...head, T(`Card on screen #${n}`, 45, 1555, 440, 1600), T("$" + price, 930, 1550, 1000, 1600), T("+Ship/Tax", 880, 1600, 1035, 1640),
    T("00:02", 455, 1640, 560, 1690), T("$" + (price + 1), 480, 1730, 620, 1820), T("Max Bid", 45, 1910, 190, 1950), T("When on, we'll automatically place bids for you, up to this price.", 45, 1955, 840, 2040), T("Submit Max Bid", 380, 2160, 700, 2210, 1)];
  await page.evaluate(() => { window.__lots = []; window.__saves = []; window.addEventListener("message", (e) => { const d = e.data || {}; if (d.type === "cardcomp-lot-end") window.__lots.push(d.rec); if (d.type === "cardcomp-log-save") window.__saves.push(d.rec); }); });
  const feed = (items) => page.evaluate(([i, w, h]) => window.__phone.screen(i, w, h), [items, W, H]);
  const st1 = await page.evaluate(([i, w, h]) => window.__phone.readLotPhone(i, w, h), [live(140, 2, "00:08", "onestop_collectables", 3), W, H]);
  ok(st1.title === "Card on screen #140" && st1.cur === 2 && st1.timer === "00:08" && st1.lead === "onestop_collectables" && st1.next === 3 && st1.seller === "domvault_card" && st1.viewers === 39 && st1.ship === 0.38 && st1.cond === "NM",
    "live lot read: " + JSON.stringify({ title: st1.title, cur: st1.cur, timer: st1.timer, lead: st1.lead, next: st1.next, seller: st1.seller, viewers: st1.viewers, ship: st1.ship, cond: st1.cond }));
  // chat minimized (Derek's screenshot, gamecitytcg 2026-10-28): no chat box, the leader line sits right above the title
  const mini = [T("gamecitytcg", 158, 95, 370, 142), T("5.0", 208, 168, 256, 213), T("57", 873, 145, 911, 184),
    T("mexicanjocker is winning!", 101, 1845, 640, 1895), T("$1 Start Singles #183", 259, 1920, 677, 1973), T("New • Card", 259, 1990, 447, 2030),
    T("$0.78 Shipping + Taxes", 259, 2050, 650, 2095), T("$2", 983, 1920, 1035, 1973), T("00:00", 936, 1990, 1035, 2035),
    T("Custom", 160, 2160, 330, 2210, 1), T("Bid $3", 590, 2160, 740, 2210, 1)];
  const stm = await page.evaluate(([i, w, h]) => window.__phone.readLotPhone(i, w, h), [mini, W, H]);
  ok(stm.title === "$1 Start Singles #183" && stm.cur === 2 && stm.lead === "mexicanjocker" && stm.next === 3 && stm.ship === 0.78 && stm.timer === "00:00" && stm.seller === "gamecitytcg" && stm.cond === "NM",
    "chat minimized: lot still read: " + JSON.stringify({ title: stm.title, cur: stm.cur, lead: stm.lead, next: stm.next, ship: stm.ship, timer: stm.timer, seller: stm.seller, cond: stm.cond }));
  await feed(live(140, 2, "00:08", "onestop_collectables", 3));
  await page.waitForTimeout(200);
  const strip = await page.evaluate(() => { const el = document.querySelector("#lotstrip"); return { t: el ? el.textContent : "", shown: !!el && getComputedStyle(el).display !== "none" }; });
  ok(!strip.shown && /\$2/.test(strip.t) && /onestop_collec/.test(strip.t), "lot strip is read but hidden on the small card (prices and alerts only)");
  // Derek taps the NM bid of the card on screen while the lot runs (the compact card shows Charizard from the read)
  await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "charizard 4/102"; run("charizard 4/102"); window.__phone.setMode("card"); });
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('#phonebar .pb[data-c="NM"]').click());
  // the price passes the max Derek tapped: the small card says so
  await feed(live(140, 999, "00:05", "onestop_collectables", 1000)); await page.waitForTimeout(300);
  const al = await page.evaluate(() => (document.querySelector("#phonealert") || {}).textContent || "");
  ok(/over your \$\d+/.test(al), "alert on the small card: " + al);
  await page.waitForTimeout(2800);
  await feed(sheet(140, 5));
  await feed(live(140, 6, "00:01", "caydenarterbury", 7));
  await feed(sold(140, 6, "caydenarterbury"));
  await page.waitForTimeout(3500);   // the app waits 2.5 s for late taps before logging
  await feed(live(141, 2, "00:10", "", 3));
  await page.waitForTimeout(300);
  const lots = await page.evaluate(() => window.__lots.filter((r) => !r.empty));
  const L = lots[0] || {};
  ok(lots.length === 1 && L.title === "Card on screen #140" && L.final === 6 && L.winner === "caydenarterbury" && L.sold === true && L.leaders.join() === "onestop_collectables,caydenarterbury",
    "lot ended once with winner, final and leaders: " + JSON.stringify({ n: lots.length, title: L.title, final: L.final, winner: L.winner, leaders: L.leaders, src: L.src }));
  const saves = await page.evaluate(() => window.__saves);
  ok(saves.length >= 1 && saves[0].card && /charizard/i.test(saves[0].card.n || "") && saves[0].card.cond === "NM", "logged with the tapped card: " + (saves[0] && saves[0].card ? `${saves[0].card.n} ${saves[0].card.cond} max $${saves[0].card.myMax}` : "none"));
  // Derek wins the next one: he leads ("You're winning!"), then "You won" in the middle + "rewired won!" learns no name
  await feed([...live(141, 9, "00:03", "", 10), T("You're winning!", 101, 1880, 364, 1925)]);
  await feed([...sold(141, 9, "rewired"), T("You won", 400, 1000, 700, 1050)]);
  await page.waitForTimeout(3500);
  const me = await page.evaluate(() => ({ lots: window.__lots.filter((r) => !r.empty), user: localStorage.getItem("cardcomp_wn_user") }));
  const L2 = me.lots[1] || {};
  ok(L2.me === true && L2.final === 9 && me.user == null, `own win counted from "You won", no username learned (2026-10-31: the phone once stored another bidder as Derek): ${JSON.stringify({ me: L2.me, final: L2.final, user: me.user })}`);
  // automatic read: once, ~1 s after a new lot's timer starts, only in auto mode
  const g0 = (await calls()).filter((x) => x.n === "grab").length;
  await feed(live(142, 2, "00:12", "", 3)); await page.waitForTimeout(1400);
  const g1 = (await calls()).filter((x) => x.n === "grab").length;
  await page.evaluate(() => { window.__mode = "auto"; });
  await feed(sold(142, 4, "someone_else")); await page.waitForTimeout(200);
  await feed(live(143, 2, "00:12", "", 3)); await feed(live(143, 2, "00:11", "", 3)); await page.waitForTimeout(1400);
  const g2 = (await calls()).filter((x) => x.n === "grab").length;
  await page.evaluate(() => { window.__mode = "manual"; window.__phone.frameFail(window.__lastReq, "test: no frame"); });   // the mock never sends the frame
  ok(g1 === g0 && g2 === g1 + 1, `auto read: none in manual mode, exactly one per lot in auto mode (${g0} -> ${g1} -> ${g2})`);

  // a sold screen that flickers back to a timer restarts the same lot; it must not log twice (rudeboi75404 #79, 2026-10-23)
  await feed(live(144, 3, "00:02", "x_bidder", 4)); await feed(sold(144, 3, "x_bidder"));
  await feed(live(144, 3, "00:12", "", 4)); await feed(sold(144, 3, "x_bidder")); await feed(live(145, 2, "00:10", "", 3));
  await page.waitForTimeout(200);
  const g144 = await page.evaluate(() => window.__lots.filter((r) => !r.empty && r.title === "Card on screen #144").length);
  ok(g144 === 1, `same lot after a flicker of the sold screen: logged once (${g144})`);

  // first seen already sold, "You won" on it, no lead / max / tap (livetaxi $570 2026-12-03, a 2 ms lot): logged, not as a win
  await feed(sold(145, 2, "x_bidder")); await page.waitForTimeout(200);
  await feed([...sold(990, 570, "rewired"), T("You won", 400, 1000, 700, 1050)]);
  await page.waitForTimeout(3500);
  const ph = await page.evaluate(() => ({ end: window.__lots.find((r) => r.title === "Card on screen #990") || {}, save: window.__saves.find((r) => r.title === "Card on screen #990") || {} }));
  ok(ph.end.seenSold === true && ph.save.me === false && ph.save.wonUnseen === true && ph.save.sold === true,
    `a lot first seen on its end screen with no bid from Derek is not his win: ${JSON.stringify({ seenSold: ph.end.seenSold, me: ph.save.me, wonUnseen: ph.save.wonUnseen, sold: ph.save.sold })}`);
  const L2b = await page.evaluate(() => (window.__saves.find((r) => r.title === "Card on screen #141") || {}).me);
  ok(L2b === true, `a win he led still counts as his (${L2b})`);
  // seen running for one frame, then "You won", no lead / max / tap (pokedexboyz_tcg $670 Giratina, 2026-12-22): not his
  await feed(live(991, 670, "00:01", "", 675)); await page.waitForTimeout(150);
  await feed([...sold(991, 670, "rewired"), T("You won", 400, 1000, 700, 1050)]);
  await page.waitForTimeout(3500);
  const ph2 = await page.evaluate(() => ({ end: window.__lots.find((r) => r.title === "Card on screen #991") || {}, save: window.__saves.find((r) => r.title === "Card on screen #991") || {} }));
  ok(!ph2.end.seenSold && ph2.save.me === false && ph2.save.wonUnseen === true && ph2.save.sold === true,
    `a lot seen running but with no bid from Derek is not his win: ${JSON.stringify({ seenSold: ph2.end.seenSold, me: ph2.save.me, wonUnseen: ph2.save.wonUnseen })}`);
  // a 0-second repeat of the lot just logged (Kyogre-EX $120 twice, 2026-12-21): logged once
  const rp = await page.evaluate(() => {
    const n0 = window.__saves.length, base = window.__saves[window.__saves.length - 1];
    const now = Date.now(), r = { seller: base.seller, title: base.title, final: base.final, startedAt: now, at: now, hist: [], me: base.me, sold: true };
    finishLot(r, now - 1000, now, now - 1000);
    const r2 = Object.assign({}, r, { final: (base.final || 0) + 1, at: now + 1, startedAt: now + 1 });
    finishLot(r2, now - 1000, now + 1, now - 1000);
    return n0;
  }).then(async (n0) => { await page.waitForTimeout(400); return { a: await page.evaluate((n) => window.__saves.length - n, n0) }; });
  ok(rp.a === 1, `a 0-second repeat of the last logged lot is skipped, a different price is not (${rp.a} new row, want 1)`);

  // 2026-10-31 audit (fixtures from real phone dumps, names made up)
  const rd = (items) => page.evaluate(([i, w, h]) => window.__phone.readLotPhone(i, w, h), [items, W, H]);
  // sudden death: "💀 00:14" on the lot card, "00:02 💀" / "+0s" / "What is Max Bid?" on the Custom sheet
  const sd = await rd(live(146, 2, "💀 00:14", "", 3));
  ok(sd.timer === "00:14" && sd.sub === "Mint" && sd.cond === "NM", `sudden death timer read: ${JSON.stringify({ timer: sd.timer, sub: sd.sub, cond: sd.cond })}`);
  const sheetSD = (title, price) => [...head, T(title, 45, 1554, 841, 1607), T("$" + price, 935, 1534, 987, 1587), T("+Ship/Tax", 886, 1587, 1035, 1626), T("+0s", 508, 1602, 572, 1649),
    T("00:02 💀", 456, 1649, 625, 1702), T("Decrement bid", 133, 1784, 172, 1790), T("$" + (price + 1), 259, 1720, 821, 1855, 1), T("Increment bid", 900, 1759, 956, 1815),
    T("Max Bid", 45, 1917, 165, 1964), T("What is Max Bid?", 165, 1873, 300, 1970, 1), T("When on, we'll automatically place bids for you, up to this price.", 45, 1970, 855, 2064), T("Submit Max Bid", 388, 2166, 693, 2219, 1)];
  const ss = await rd(sheetSD("$3 Max Ship Sudden Death Singles #18", 2));
  ok(ss.title === "$3 Max Ship Sudden Death Singles #18" && ss.sub === "" && ss.cond === "" && ss.timer === "00:02" && ss.cur === 2, `Custom sheet: timer, no sheet text as the condition line: ${JSON.stringify({ title: ss.title, sub: ss.sub, timer: ss.timer, cur: ss.cur })}`);
  // condition line by its first word ("Light Played • Card" was blank, then priced as NM)
  const condCases = [["Light Played • Card", "LP"], ["Lightly Played", "LP"], ["Moderately Played • Card", "MP"], ["Heavily Played", "HP"], ["Damaged • Card", "DMG"], ["Near Mint • Card", "NM"], ["New • Card", "NM"], ["Mint", "NM"], ["Card", ""], ["all sales final, condition shown on screen. Goodluck!", ""]];
  const condGot = [];
  for (const [c] of condCases) condGot.push((await rd(live(146, 2, "00:08", "", 3).map((x) => x.t === "Mint" ? Object.assign({}, x, { t: c }) : x))).cond);
  ok(condCases.every(([, want], i) => condGot[i] === want), "conditions: " + condCases.map(([c], i) => `${c.slice(0, 20)} -> ${condGot[i] || "-"}`).join(" | "));

  // opening the Custom sheet: one read with another title must not split the lot (domvault_card #83, rudeboi75404 #110)
  const meLead = (n, price, timer, next) => [...live(n, price, timer, "", next), T("You're winning!", 101, 1880, 364, 1925)];
  const soldMe = (n, price) => [...head, ...chat, T("You won!", 101, 1880, 261, 1925),
    T(`Card on screen #${n}`, 260, 1935, 650, 1985), T("Mint", 260, 1995, 340, 2040), T("$0.38 Shipping + Taxes", 260, 2050, 610, 2095),
    T("$" + price, 980, 1935, 1035, 1985), T("Sold", 960, 1995, 1035, 2040), T("Awaiting Next Item", 360, 2160, 720, 2210, 1)];
  await feed(sold(145, 2, "bidder_b")); await page.waitForTimeout(3000);
  await feed(live(150, 2, "00:09", "bidder_one", 3));
  await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "charizard 4/102"; run("charizard 4/102"); window.__phone.setMode("card"); });
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('#phonebar .pb[data-c="NM"]').click());
  await feed(live(150, 2, "00:08", "bidder_one", 3).map((x) => x.t === "Card on screen #150" ? Object.assign({}, x, { t: "Card on screen #1" }) : x));   // the sheet animating in
  await page.waitForTimeout(150);
  await feed(sheet(150, 3)); await feed(meLead(150, 4, "00:03", 5)); await feed(soldMe(150, 4));
  await page.waitForTimeout(3500);
  const l150 = await page.evaluate(() => ({ lots: window.__lots.filter((r) => !r.empty && /#(150|1)$/.test(r.title)), saves: window.__saves.filter((r) => /#150$/.test(r.title)) }));
  const W150 = l150.lots[0] || {};
  ok(l150.lots.length === 1 && W150.title === "Card on screen #150" && W150.me === true && W150.sold === true && W150.iLed === true && W150.hist.some((h) => h.u === "me") && W150.leaders.includes("me"),
    `a short-lived title while the sheet opens: one lot, won, Derek's lead in the hand history: ${JSON.stringify(l150.lots.map((r) => ({ t: r.title, me: r.me, sold: r.sold, iLed: r.iLed, hist: r.hist.map((h) => h.u) })))}`);
  ok(l150.saves.length === 1 && l150.saves[0].card && /charizard/i.test(l150.saves[0].card.n || ""), "the win keeps the tapped card: " + (l150.saves[0] && l150.saves[0].card ? l150.saves[0].card.n : "none"));
  // "You won!" alone is a win, not proof of a lead seen
  await feed(live(151, 2, "00:05", "bidder_two", 3)); await feed(soldMe(151, 6)); await page.waitForTimeout(300);
  const W151 = await page.evaluate(() => window.__lots.filter((r) => !r.empty && r.title === "Card on screen #151")[0] || {});
  ok(W151.me === true && W151.iLed === false && !W151.hist.some((h) => h.u === "me"), `win with no lead seen: me, iLed false: ${JSON.stringify({ me: W151.me, iLed: W151.iLed, hist: (W151.hist || []).map((h) => h.u) })}`);
  // no Sold seen (Derek left the stream while leading): no winner, not his, ends when last seen
  await page.waitForTimeout(3000);
  await feed(live(152, 5, "00:04", "bidder_three", 6)); await feed(meLead(152, 7, "00:02", 8));
  const t152 = await page.evaluate(() => Date.now());
  await page.waitForTimeout(700);
  await feed(live(153, 2, "00:10", "", 3)); await page.waitForTimeout(1100); await feed(live(153, 2, "00:09", "", 3));
  await page.waitForTimeout(200);
  const U152 = await page.evaluate(() => window.__lots.filter((r) => !r.empty && r.title === "Card on screen #152")[0] || {});
  ok(U152.sold === false && U152.winner === "" && U152.me === false && U152.iLed === true && U152.final === 7 && U152.at <= t152 + 50,
    `lot gone without a Sold: no winner, not a win, at = last seen: ${JSON.stringify({ sold: U152.sold, winner: U152.winner, me: U152.me, iLed: U152.iLed, final: U152.final, atLag: U152.at - t152 })}`);
  // the app sends only what is on screen (a hidden "Sold" under the keyboard read as a sale)
  const wkt = fs.readFileSync(path.join(ROOT, "android/app/src/main/java/io/github/pmderek/cardcomp/WhatnotReader.kt"), "utf8");
  const ps = wkt.slice(wkt.indexOf("private fun pushScreen"), wkt.indexOf("private val AUCTION"));
  ok(/if \(!n\.node\.isVisibleToUser\) continue/.test(ps), "pushScreen skips nodes not visible to the user");

  // condition link: fast read tried through the app first; the browser opens only because it failed here
  const b6 = (await calls()).length;
  await page.evaluate(() => { window.postMessage({ type: "cardcomp-tcg-fast", req: 1, pid: "42382", printing: "Holofoil", cond: "LP" }, location.origin); window.postMessage({ type: "cardcomp-open-bg", url: "https://www.tcgplayer.com/product/42382?Printing=Holofoil&Condition=Lightly+Played" }, location.origin); });
  await page.waitForTimeout(1500);
  const c6 = (await calls()).slice(b6);
  ok(c6.some((x) => x.n === "http" && /tcgplayer/.test(x.a[1])) && c6.some((x) => x.n === "open"), "condition link: fast read through the app, browser only after it failed (" + c6.filter((x) => x.n === "http").length + " requests)");

  console.log("9. printing chips (Holo / Reverse / Poké Ball / Master Ball)");
  await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "sylveon 040/131"; run("sylveon 040/131"); window.__phone.setMode("card"); });
  await page.waitForTimeout(900);
  const pc0 = await page.evaluate(() => ({ chips: Array.from(document.querySelectorAll("#phonebar .pq")).map((x) => x.textContent), on: (document.querySelector("#phonebar .pq.on") || {}).textContent || "", name: (document.querySelector("#phonebar .pn b") || {}).textContent }));
  ok(pc0.name === "Sylveon" && pc0.chips.length === 4 && pc0.chips.some((t) => /^Reverse/.test(t)) && pc0.chips.some((t) => /^Master/.test(t)), "small card shows every printing as a chip: " + pc0.chips.join(" | ") + " (on: " + pc0.on + ")");
  // a reading that saw a reverse holo starts the card on Reverse
  await page.evaluate(() => { document.querySelector("#q").value = ""; run(""); });
  await page.waitForTimeout(200);
  await page.evaluate(() => { window.autoMatch({ name: "Sylveon", number: "040", total: "131", language: "en", rarity: "Common", finish: "reverse holo", set: "Prismatic Evolutions", card_visible: true, confidence: 0.9 }, {}); });
  await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "sylveon 040/131"; run("sylveon 040/131"); window.__phone.setMode("card"); });
  await page.waitForTimeout(900);
  const pc2 = await page.evaluate(() => ({ on: (document.querySelector("#phonebar .pq.on") || {}).textContent || "", rd: (document.querySelector("#phonebar .pq.rd") || {}).textContent || "" }));
  ok(/^Reverse/.test(pc2.on), "a reverse-holo read starts the card on Reverse: " + JSON.stringify(pc2));
  ok(/^Reverse/.test(pc2.rd), "the printing the read saw is marked (dashed): " + pc2.rd);

  // the grid out of step with the chip (Derek, 2026-12-18, Vileplume δ: Holo chip on, Reverse Holo's prices in the tiles): the
  // small card redraws the grid from the chip and shows no bid until they agree
  {
    const g0 = await page.evaluate(() => { const c = document.querySelector("#results .card.open"), on = c.querySelector(".pchips .pchip.on").dataset.k,
      other = [...c.querySelectorAll(".pchips .pchip")].map((x) => x.dataset.k).find((k) => tcgPrint(k) !== tcgPrint(on) && TCG_PRINTINGS.has(tcgPrint(k)));
      c.querySelectorAll('.condgrid a.clink[href*="tcgplayer.com/product/"]').forEach((a) => { const u = new URL(a.href); u.searchParams.set("Printing", tcgPrint(other)); a.href = u.href; });
      const n0 = window.__phone.gridFix || 0; window.__phone.dock(false); return { on, other, n0 }; });
    await page.waitForTimeout(600);
    const g1 = await page.evaluate(() => { const c = document.querySelector("#results .card.open"), a = c.querySelector('.condgrid a.clink[href*="tcgplayer.com/product/"]');
      const on = c.querySelector(".pchips .pchip.on").dataset.k; return { gp: new URL(a.href).searchParams.get("Printing"), on, want: tcgPrint(on), n: window.__phone.gridFix || 0 }; });
    ok(g1.n > g0.n0 && g1.gp === g1.want, `grid showing ${g0.other} under the ${g0.on} chip is redrawn from the chip (grid now ${g1.gp})`);
  }
  // an English card read as Japanese with no number (Derek, 2026-12-18; journal: Magmortar ME full art read "jp"): the card asks "English?"
  {
    const has = await page.evaluate(() => !!(CARDS.find((c) => c.id === "jp:709232") && CARDS.find((c) => c.id === "me6-107")));
    if (has) {
      await page.evaluate(() => { window.autoMatch({ name: "Magmortar", number: "", total: "", language: "jp", rarity: "full art", finish: "holo", set: "", card_visible: true, confidence: 0.85 }, {});
        const q = document.querySelector("#q"); q.value = "magmortar 079 076"; setLang("jp", true); run("magmortar 079 076"); window.__phone.setMode("card"); });
      await page.waitForTimeout(900);
      const ll = await page.evaluate(() => { const fc = document.querySelector("#results .card"); return { id: fc && fc.dataset.id, line: window.__phone.langLine() }; });
      ok(ll.id !== "jp:709232" || /JP read, no number\. English\? Delta Reign #107/.test(ll.line), "a Japanese read with no number asks \"English?\" with the twin: " + (ll.line || "(card on screen " + ll.id + ")"));
      for (const w of [250, 205]) {
        await page.setViewportSize({ width: w, height: 600 }); await page.evaluate(() => { window.__phone.sizeNow(); window.__phone.dock(false); }); await page.waitForTimeout(250);
        const fit = await page.evaluate(() => { const e = document.querySelector("#phonealert .palt"), b = e && e.querySelector("button"); if (!e) return null; const r = e.getBoundingClientRect(), br = b.getBoundingClientRect(); return { w: Math.round(r.width), inside: br.right <= innerWidth + 0.5 && r.right <= innerWidth + 0.5 }; });
        if (process.env.SHOTS) await page.screenshot({ path: `/tmp/english-${w}.png`, clip: { x: 0, y: 0, width: w, height: 320 } });
        ok(fit && fit.inside, `${w} px: the English? line and its EN button stay inside the card (${fit && fit.w} px wide)`);
      }
      // Derek, 2027-01-02 ("it wasn't obvious it was a Japanese result"): a Japanese card says JAPANESE on its picture, always
      const band = () => page.evaluate(() => { const w = document.querySelector("#phonecard"), e = w.querySelector("#phonebar .pjp"), t = document.querySelector("#phonebar .pbt, #phonebar .bt"); const cut = (x) => { if (!x || !x.offsetWidth) return "hidden"; const r = document.createRange(); r.selectNodeContents(x); return r.getBoundingClientRect().width <= x.getBoundingClientRect().width + 0.5 ? "" : "cut"; };
        return { txt: e ? e.textContent : "", jq: !!(e && e.classList.contains("jq")), edge: w.classList.contains("jpmis"), cut: cut(e), h: Math.round(w.querySelector("#phonebar").getBoundingClientRect().height), chip: (w.querySelector("#phonebar .pjn") || {}).textContent || "" }; });
      for (const w of [360, 250, 205]) {
        await page.setViewportSize({ width: w, height: w === 360 ? 240 : 600 }); await page.evaluate(() => { window.__phone.sizeNow(); window.__phone.dock(false); window.__phone.paintNow(); }); await page.waitForTimeout(250);
        const q1 = await band();
        if (process.env.SHOTS) await page.screenshot({ path: `/tmp/jpcard-${w}-unsure.png`, clip: { x: 0, y: 0, width: w, height: 320 } });
        ok(ll.id !== "jp:709232" || (/JAPANESE\?/.test(q1.txt) && q1.jq && q1.edge && q1.cut !== "cut"), `${w} px: a Japanese card from a read with no number: red "JAPANESE?" on the picture, red edge, whole: ` + JSON.stringify(q1));
        const keep = await page.evaluate(() => { const k = window.__phone.readLangOff(); window.__phone.paintNow(); return k; }); await page.waitForTimeout(200);
        const q2 = await band();
        if (process.env.SHOTS) await page.screenshot({ path: `/tmp/jpcard-${w}.png`, clip: { x: 0, y: 0, width: w, height: 320 } });
        ok(ll.id !== "jp:709232" || (/^JAPANESE/.test(q2.txt) && !/\?/.test(q2.txt) && /JP prices/.test(q2.txt) && !q2.jq && !q2.edge && q2.cut !== "cut"), `${w} px: any other Japanese card: a steady "JAPANESE / JP prices" band, whole: ` + JSON.stringify(q2));
        ok(q1.h === q2.h, `${w} px: the band adds no height (${q1.h} / ${q2.h})`);
        await page.evaluate((k) => { window.__phone.readLangOn(k); window.__phone.paintNow(); }, keep); await page.waitForTimeout(150);
      }
      await page.setViewportSize({ width: 360, height: 240 }); await page.evaluate(() => { window.__phone.sizeNow(); window.__phone.paintNow(); }); await page.waitForTimeout(200);
      // a list that mixes both languages (M / Mega read as Japanese, no number): its English card is never told "JAPANESE CARD,
      // EN prices" (the skeptic, 2027-01-02: that steered him to the Japanese price); both cards ask the same question
      if (await page.evaluate(() => !!(CARDS.find((c) => c.id === "xy12-100") && CARDS.find((c) => c.id === "jp:606167")))) {
        await page.setViewportSize({ width: 250, height: 600 });
        const open = async (q, lg) => { await page.evaluate(([q, lg]) => { window.autoMatch({ name: "M Venusaur EX", number: "", total: "", language: "jp", rarity: "Full Art Ultra Rare", card_visible: true, confidence: 0.85 }, {});
          document.querySelector("#q").value = q; setLang(lg, true); run(q); window.__phone.setMode("card"); window.__phone.sizeNow(); window.__phone.paintNow(); }, [q, lg]); await page.waitForTimeout(900);
          return page.evaluate(() => { const w = document.querySelector("#phonecard"), e = w.querySelector("#phonebar .pjp"), fc = document.querySelector("#results .card"); return { id: fc && fc.dataset.id, txt: e ? e.textContent : "", edge: w.classList.contains("jpmis"), mis: window.__phone.jpMis(), lg: !!w.querySelector("#phonebar .lg.mis") }; }); };
        const e1 = await open("m venusaur ex 100 evolutions", "en");
        if (process.env.SHOTS) await page.screenshot({ path: "/tmp/jpcard-mixed-en.png", clip: { x: 0, y: 0, width: 250, height: 320 } });
        ok(e1.id !== "xy12-100" || (/^ENGLISH\?/.test(e1.txt) && e1.edge && !e1.mis && !e1.lg && !/EN prices/.test(e1.txt)), "mixed list, the English card: \"ENGLISH? / check card\", never \"JAPANESE CARD / EN prices\": " + JSON.stringify(e1));
        const j1 = await open("m venusaur ex 089 087", "jp");
        if (process.env.SHOTS) await page.screenshot({ path: "/tmp/jpcard-mixed-jp.png", clip: { x: 0, y: 0, width: 250, height: 320 } });
        ok(j1.id !== "jp:606167" || (/^JAPANESE\?/.test(j1.txt) && j1.edge), "mixed list, the Japanese card: \"JAPANESE? / check card\": " + JSON.stringify(j1));
        ok(e1.id === "xy12-100" && j1.id === "jp:606167", "both cards were opened for the check (" + e1.id + ", " + j1.id + ")");
      }
      await page.setViewportSize({ width: 360, height: 240 }); await page.evaluate(() => window.__phone.sizeNow());
      await page.evaluate(() => { window.autoMatch({ name: "Magmortar", number: "079", total: "076", language: "jp", rarity: "full art", finish: "holo", set: "", card_visible: true, confidence: 0.9 }, {}); });
      ok(!(await page.evaluate(() => window.__phone.langLine())), "a Japanese read with its number: no question");
      await page.evaluate(() => { setLang("en", true); const q = document.querySelector("#q"); q.value = "sylveon 040/131"; run("sylveon 040/131"); window.__phone.setMode("card"); });
      await page.waitForTimeout(900);
    } else ok(true, "(Magmortar M6 / ME6 not in this data.json: English? check skipped)");
  }
  // A Japanese card under English prices (Derek, 2026-12-28: "make it super loud if the language is jp"): red on the picture, the
  // name, the language button and the card's edge; no bid moves, the card gets no taller; ends when Derek chooses English or types
  {
    const snap = () => page.evaluate(() => { const w = document.querySelector("#phonecard"), fc = document.querySelector("#results .card"), r = fc && BY_ID.get(fc.dataset.id);
      return { id: r && r.id, lang: r && (r.lang || "en"), h: Math.round(w.getBoundingClientRect().height * 10) / 10, tiles: [...w.querySelectorAll("#phonebar .pb")].map((e) => { const q = e.getBoundingClientRect(); return [q.left, q.top, q.width, q.height].map((v) => Math.round(v * 10) / 10).join(","); }).join("|"),
        on: w.classList.contains("jpmis"), band: (w.querySelector("#phonebar .pjp") || {}).textContent || "", chip: (w.querySelector("#phonebar .pjn") || {}).textContent || "", lg: !!w.querySelector("#phonebar .lg.mis"), mis: window.__phone.jpMis() }; });
    const read = (o) => page.evaluate((o) => { if (o) window.autoMatch(Object.assign({ name: "Sylveon", number: "", total: "", language: "jp", rarity: "", finish: "holo", set: "", card_visible: true, confidence: 0.9 }, o), {}); else window.__phone.jpRead([document.querySelector("#results .card").dataset.id]);   // a Japanese reading that the matcher answered with this English card
      window.__phone.paintNow(); }, o || null);
    for (const w of [360, 250, 205]) {
      await page.setViewportSize({ width: w, height: w === 360 ? 240 : 600 }); await page.evaluate(() => { window.autoMatch({ name: "Sylveon", number: "040", total: "131", language: "en", card_visible: true, confidence: 0.9 }, {}); window.__phone.sizeNow(); window.__phone.dock(false); window.__phone.paintNow(); }); await page.waitForTimeout(300);
      const a = await snap();
      await read(); await page.waitForTimeout(300);
      const b = await snap();
      if (process.env.SHOTS) await page.screenshot({ path: `/tmp/jpmis-${w}.png`, clip: { x: 0, y: 0, width: w, height: 320 } });
      ok(a.lang === "en" && !a.on && !a.band, `${w} px: an English read of an English card: no Japanese warning`);
      ok(b.on && b.mis && /JAPANESE CARD/.test(b.band) && /EN prices/.test(b.band) && b.lg, `${w} px: a Japanese read over an English card is loud: red edge, "${b.band}" on the picture, red language button`);
      const nm = await page.evaluate(() => { const e = document.querySelector("#phonebar .pt b"); return e.scrollWidth <= e.clientWidth + 1; });
      ok(nm || w === 205, `${w} px: the name is not cut by the warning`);
      ok(b.tiles === a.tiles && b.h === a.h, `${w} px: the warning moves no bid and adds no height (card ${a.h} -> ${b.h} px)`);
      const cut = await page.evaluate(() => { const e = document.querySelector("#phonebar .pjp"); if (!e || !e.offsetWidth) return "hidden"; const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width <= e.getBoundingClientRect().width + 0.5 ? "" : "cut"; });
      ok(cut === "" || cut === "hidden", `${w} px: the words on the picture are whole (${cut || "whole"})`);
    }
    await page.setViewportSize({ width: 360, height: 240 }); await page.evaluate(() => window.__phone.sizeNow());
    await read({ number: "040", total: "131" }); await page.waitForTimeout(200);   // number and total exist only in English: the read's language is doubted, no red
    const sw = await snap();
    ok(!sw.on, "a Japanese read whose number and total exist only in English: no red warning (soft " + JSON.stringify(sw.mis) + ")");
    await read(); await page.waitForTimeout(200);
    await page.evaluate(() => { const fc = document.querySelector("#results .card"); window.__phone.langTo(fc.dataset.id, "en"); window.__phone.paintNow(); }); await page.waitForTimeout(300);
    const off = await snap();
    ok(!off.on && !off.band && !off.mis, "choosing English ends the warning");
    await read(); await page.waitForTimeout(200);
    await page.evaluate(() => document.querySelector("#phonebar .pjp").click()); await page.waitForTimeout(300);
    const off2 = await snap();
    ok(!off2.on && !off2.band && off2.id === off.id, "a tap on the red band (it is English) ends the warning, same card");
    await read(); ok((await snap()).on, "the next Japanese reading brings it back (before the other card)"); await page.waitForTimeout(200);
    await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "charizard 4/102"; run("charizard 4/102"); window.__phone.setMode("card"); }); await page.waitForTimeout(900);
    const oth = await snap();
    ok(oth.id && !oth.on, "a card the Japanese reading did not offer (" + oth.id + "): no warning");
    await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "sylveon 040/131"; run("sylveon 040/131"); window.__phone.setMode("card"); }); await page.waitForTimeout(900);
    await read(); await page.waitForTimeout(200);
    ok((await snap()).on, "the next Japanese reading brings it back");
    await page.evaluate(() => { window.autoMatch({ name: "Sylveon", number: "040", total: "131", language: "en", card_visible: true, confidence: 0.9 }, {}); window.__phone.paintNow(); }); await page.waitForTimeout(200);
    ok(!(await snap()).on, "an English reading ends it");
  }
  await page.evaluate(() => [...document.querySelectorAll("#phonebar .pq")].find((x) => /^Poké Ball/.test(x.textContent)).click());
  await page.waitForTimeout(400);
  const pc1 = await page.evaluate(() => ({ on: (document.querySelector("#phonebar .pq.on") || {}).textContent || "", open: (document.querySelector("#results .card.open .pchip.on") || {}).textContent || "",
    pill: (document.querySelector('#phonebar .pb[data-c="NM"] b') || {}).textContent, grid: (document.querySelector("#results .card.open .condgrid .bd.cpy[data-cond='NM']") || {}).dataset.bid }));
  await page.screenshot({ path: path.join(OUT, "phone-printing-chips.png") });
  ok(/^Poké Ball/.test(pc1.on) && /Pok/.test(pc1.open) && pc1.pill === "$" + pc1.grid, `tap Poké Ball: the open card switches and the NM pill reprices ($${pc1.grid}, ${pc1.open})`);
  // a tapped printing stays when the card is drawn fresh (Derek, 2026-12-27, Erika's Clefable Gym Heroes: "I can go back to
  // First Edition but I can't go back to Unlimited"): a redraw fell back to the priciest printing (1st Edition)
  if (await page.evaluate(() => !!CARDS.find((c) => c.id === "gym1-3"))) {
    const redo = () => page.evaluate(() => { const q = document.querySelector("#q"); q.value = "erika clefable 3/132"; run("erika clefable 3/132"); window.__phone.setMode("card"); });
    const onK = () => page.evaluate(() => ({ bar: (document.querySelector("#phonebar .pq.on") || {}).dataset?.k || "", open: (document.querySelector("#results .card.open .pchips .pchip.on") || {}).dataset?.k || "" }));
    const tapK = (re) => page.evaluate((re) => { const x = [...document.querySelectorAll("#phonebar .pq")].find((x) => new RegExp(re).test(x.dataset.k)); if (x) x.click(); return !!x; }, re);
    await redo(); await page.waitForTimeout(900);
    const seen = [];
    for (const want of ["^Unlimited", "^1st Edition", "^Unlimited"]) {
      await tapK(want); await page.waitForTimeout(400);
      await redo(); await page.waitForTimeout(900);   // the results drawn again, as a scan or a refresh does
      const o = await onK(); seen.push(o.bar + " / " + o.open);
      ok(new RegExp(want).test(o.bar) && new RegExp(want).test(o.open), `tap ${want.slice(1)}, results drawn again: still ${want.slice(1)} (${o.bar} / ${o.open})`);
    }
    await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "erika clefable"; run("erika clefable"); window.__phone.setMode("card"); }); await page.waitForTimeout(900);
    const o2 = await onK();
    ok(/^Unlimited/.test(o2.open), "a new search starts on the usual printing again (Unlimited, never 1st Edition): " + (o2.open || "(no open card)"));
    await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "sylveon 040/131"; run("sylveon 040/131"); window.__phone.setMode("card"); }); await page.waitForTimeout(900);
  } else ok(true, "(Erika's Clefable gym1-3 not in this data.json: printing redraw check skipped)");
  console.log("8. zoom (Derek's screenshots: the page stayed magnified after the panel's width changed)");
  await page.evaluate(() => window.__phone.setMode("list")); await fit(560);
  await page.evaluate(() => window.__phone.setMode("card")); await fit();
  const vs = await page.evaluate(() => ({ scale: visualViewport.scale, vp: document.querySelector('meta[name="viewport"]').content }));
  ok(vs.scale === 1 && /maximum-scale=1/.test(vs.vp), `page scale stays 1 across full view -> small card (${vs.scale}; ${vs.vp})`);
  await page.screenshot({ path: path.join(OUT, "phone-card-after-resize.png") });
  // pinch with two fingers (DevTools touch events)
  const cdp = await ctx.newCDPSession(page);
  const touch = async (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
  const pinch = async (d0, d1) => { await touch("touchStart", [[125 - d0 / 2, 60], [125 + d0 / 2, 60]]); for (let k = 1; k <= 6; k++) { const d = d0 + (d1 - d0) * k / 6; await touch("touchMove", [[125 - d / 2, 60], [125 + d / 2, 60]]); } await touch("touchEnd", []); await page.waitForTimeout(250); };
  const hz0 = await page.evaluate(() => window.__h);
  await pinch(60, 90);
  const z1 = await page.evaluate(() => ({ z: window.__phone.zoom(), h: window.__h, saved: localStorage.getItem("cardcomp_phone_zoom") }));
  ok(z1.z > 1.3 && z1.h > hz0 * 1.3 && z1.saved == String(z1.z), `pinch apart: contents ${z1.z}x, panel ${hz0} -> ${z1.h} px, remembered`);
  const bc = (await calls()).filter((x) => x.n === "collapse").length;
  await pinch(120, 20);
  const z2 = await page.evaluate(() => window.__phone.zoom());
  ok((await calls()).filter((x) => x.n === "collapse").length === bc + 1 && z2 === z1.z, `pinch shut past the smallest size: folds into the bubble, size kept (${z2}x)`);
  await page.evaluate(() => { localStorage.setItem("cardcomp_phone_zoom", "1"); }); await pinch(90, 60); await page.evaluate(() => { while (window.__phone.zoom() > 1.02) break; });

  console.log("7. getting back to the small card");
  await page.evaluate(() => { window.__phone.setMode("list"); });
  // the desktop's 120 x 168 picture once leaked in here and pushed the bids 92 px down (QA on PR 221)
  const fullPic = await page.evaluate(() => { if (!document.querySelector("#results .card.open")) document.querySelector("#results .card .row .nm").click(); window.__phone.setMode("list"); const i = document.querySelector("#results .card.open > .row img"); return i ? i.offsetWidth : 0; });
  ok(fullPic > 0 && fullPic <= 60, `full view: the open card keeps its small picture (${fullPic} px)`);
  await page.evaluate(() => { const r = document.querySelectorAll("#results .card .row")[1]; r.querySelector(".nm").click(); });
  await page.waitForTimeout(300);
  const back = await page.evaluate(() => ({ mode: window.__phone.mode(), name: document.querySelector("#phonebar .pn b").textContent, second: (document.querySelectorAll("#results .card .nm")[1] || {}).textContent }));
  ok(back.mode === "card" && back.second.startsWith(back.name), `a result tapped in the full view: small card showing it (${back.name})`);
  await page.evaluate(() => { window.__phone.setMode("list"); window.__phone.outside(); });
  ok(await page.evaluate(() => window.__phone.mode()) === "card", "a touch outside the panel: back to the small card");
  await page.evaluate(() => document.querySelector('#phonebar [data-t="search"]').click()); await page.waitForTimeout(100);
  await page.evaluate(() => { window.__phone.outside(); window.__phone.blur(); }); await page.waitForTimeout(300);
  ok(await page.evaluate(() => window.__phone.mode()) === "card", "a touch outside while typing: back to the small card too");

  console.log("10. B2 small card: the lot's condition tile, the language button, the lean full view");
  const lp160 = (t) => live(160, 2, t, "x_bidder", 3).map((x) => x.t === "Mint" ? Object.assign({}, x, { t: "Lightly Played • Card" }) : x);
  await feed(lp160("00:09")); await page.waitForTimeout(1200); await feed(lp160("00:08"));   // a new title counts once it holds 1 s
  await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "charizard 4/102"; run("charizard 4/102"); window.__phone.setMode("card"); });
  await page.waitForTimeout(900);
  const lt = await page.evaluate(() => { const t = document.querySelector("#phonebar .pb.lot"); return t ? { c: t.dataset.c, em: t.querySelector("em").textContent } : null; });
  const lotNow = await page.evaluate(() => window.__phone.lotNow());
  ok(lt && lt.c === "LP" && /lot/.test(lt.em), "the Whatnot lot says Lightly Played: the LP tile is the solid one: " + JSON.stringify(lt) + " " + JSON.stringify(lotNow));
  await feed(sold(160, 3, "x_bidder")); await page.waitForTimeout(3200);
  // the language button: EN -> JP (the Japanese twin) -> 中 (Chinese copy price) -> 한 (Korean copy price) -> EN
  const lg0 = await page.evaluate(() => {
    const c = CARDS.find((x) => (x.lang || "en") === "en" && (x.game || "pkmn") === "pkmn" && !x.sealed && x.pid && /surging sparks/i.test(x.s) && zhCandsOne(x).some((y) => y.lang === "jp"));
    if (!c) return null;
    const q = document.querySelector("#q"); q.value = c.n; render([Object.assign({}, c, { score: 1 })], false, true); window.__phone.setMode("card");
    return { id: c.id, n: c.n };
  });
  await page.waitForTimeout(700);
  const lgAt = () => page.evaluate(() => ({ lg: (document.querySelector("#phonebar .lg b") || {}).textContent, dots: (document.querySelector("#phonebar .lg i") || {}).textContent, set: (document.querySelector("#phonebar .pn span") || {}).textContent + " " + ((document.querySelector("#phonebar .pbadge") || {}).textContent || ""), n: (document.querySelector("#phonebar .pn b") || {}).textContent }));
  const lgClick = async () => { await page.evaluate(() => document.querySelector("#phonebar .lg").click()); await page.waitForTimeout(700); return lgAt(); };
  const l1 = await lgAt(), l2 = await lgClick(), l3 = await lgClick(), l3k = await lgClick(), l4 = await lgClick();
  ok(lg0 && l1.lg === "EN" && l1.dots === "●○○○" && l2.lg === "JP" && l2.dots === "○●○○" && !/Surging Sparks/i.test(l2.set) && l3.lg === "中" && /中 CHINESE/.test(l3.set) &&
    l3k.lg === "한" && l3k.dots === "○○○●" && /한 KOREAN/.test(l3k.set) && l4.lg === "EN" && /Surging Sparks/i.test(l4.set),
    `language button (${lg0 && lg0.n}): ${[l1, l2, l3, l3k, l4].map((x) => x.lg + " " + x.set).join(" -> ")}`);
  await page.screenshot({ path: path.join(OUT, "phone-card-lang.png") });
  // the full view, lean: no reading lines, no + add; "details" shows them
  await page.evaluate(() => window.__phone.setMode("list")); await page.waitForTimeout(500);
  const fv = await page.evaluate(() => { const g = document.querySelector("#results .card.open .condgrid"); if (!g) return null; const vis = (sel) => Array.from(g.querySelectorAll(sel)).filter((x) => getComputedStyle(x).display !== "none").length;
    return { det: vis(".cdet:not(.warn)"), add: vis(".cadd"), btn: !!document.querySelector("#results .card.open .phdet"), mb: getComputedStyle(document.querySelector("#results .card.open .maxbid")).display }; });
  await page.screenshot({ path: path.join(OUT, "phone-full-lean.png"), fullPage: true });
  await page.evaluate(() => document.querySelector("#results .card.open .phdet").click()); await page.waitForTimeout(200);
  const fv2 = await page.evaluate(() => Array.from(document.querySelectorAll("#results .card.open .condgrid .cdet")).filter((x) => getComputedStyle(x).display !== "none").length);
  await page.evaluate(() => document.querySelector("#results .card.open .phdet").click()); await page.waitForTimeout(100);
  ok(fv && fv.det === 0 && fv.add === 0 && fv.btn && fv.mb === "none" && fv2 > 0, `full view lean: reading lines ${fv && fv.det}, + add ${fv && fv.add}, bid table ${fv && fv.mb}; details shows ${fv2} lines`);
  await page.evaluate(() => window.__phone.setMode("card")); await page.waitForTimeout(300);

  // the screen reader off (an app update can switch it off): a loud line on the small card, gone when it is back
  await page.evaluate(() => { window.__reader = false; }); await page.waitForTimeout(10300);
  const ro = await page.evaluate(() => (document.querySelector("#phonealert .pwarn") || {}).textContent || "");
  await page.evaluate(() => { window.__reader = true; }); await page.waitForTimeout(10300);
  const rb2 = await page.evaluate(() => !!Array.from(document.querySelectorAll("#phonealert .pwarn")).find((x) => /Custom fill is OFF/.test(x.textContent)));
  ok(/Custom fill is OFF/.test(ro) && !rb2, "screen reader off: the small card says Custom fill is off and how to turn it on; gone once it is back");

  console.log("11. search inside the small card (app Bridge 8), and the room under it");
  await page.evaluate(() => { window.Android.api = () => 8; window.Android.room = () => 0; const q = document.querySelector("#q"); q.value = ""; window.__phone.setMode("card"); });
  await page.waitForTimeout(300);
  const b11 = (await calls()).length;
  await page.evaluate(() => document.querySelector('#phonebar [data-t="search"]').click()); await page.waitForTimeout(150);
  c = (await calls()).slice(b11);
  const f1 = await page.evaluate(() => ({ mode: window.__phone.mode(), find: document.body.classList.contains("ph-find"), f: document.activeElement && document.activeElement.id, vis: !!document.querySelector("#q").offsetParent, full: !!document.querySelector('#phonebar [data-t="full"]') }));
  ok(c.some((x) => x.n === "layout" && x.a[0] === "find") && !c.some((x) => x.n === "layout" && /^(list|typing)$/.test(x.a[0])) && f1.mode === "card" && f1.find && f1.f === "q" && f1.vis && f1.full,
    "🔍 on Bridge 8: the box opens in the small card (layout find, no full view, ⤢ offered): " + JSON.stringify(f1) + " " + c.filter((x) => x.n === "layout").map((x) => x.a[0]).join(","));
  await page.keyboard.type("charizard 4/102", { delay: 40 }); await page.waitForTimeout(900);
  const f2 = await page.evaluate(() => ({ v: document.querySelector("#q").value, f: document.activeElement && document.activeElement.id, n: (document.querySelector("#phonebar .pn b") || {}).textContent || "", num: (document.querySelector("#phonebar .pn span") || {}).textContent || "", open: document.querySelectorAll("#results .card.open").length, mode: window.__phone.mode() }));
  ok(f2.v === "charizard 4/102" && f2.f === "q" && /charizard/i.test(f2.n) && /#4\b/.test(f2.num) && f2.open === 0 && f2.mode === "card", "typing in the small card: the top match shows as you type, nothing opened under the box: " + JSON.stringify(f2));
  { const vp = page.viewportSize(); await page.setViewportSize({ width: 250, height: await page.evaluate(() => window.__h || 240) }); await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT, "phone-find.png") }); await page.setViewportSize(vp); }
  const b11b = (await calls()).length;
  await page.evaluate(() => document.querySelector("#q").blur()); await page.waitForTimeout(900);
  c = (await calls()).slice(b11b);
  const f3 = await page.evaluate(() => ({ find: document.body.classList.contains("ph-find"), mode: window.__phone.mode(), bids: document.querySelectorAll("#phonebar .pb:not(.wait)").length, vis: !!document.querySelector("#q").offsetParent }));
  ok(c.some((x) => x.n === "layout" && x.a[0] === "card") && !f3.find && f3.mode === "card" && !f3.vis && f3.bids >= 3, "Enter / blur: the small card with that card's bids, box hidden: " + JSON.stringify(f3));
  // the room: Derek dragged ⤢ up, the panel is taller than the card: the other matches fill it, the reported height stays the card's
  await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "pikachu"; run("pikachu"); }); await page.waitForTimeout(900);
  const rh0 = await page.evaluate(() => window.__h);
  await page.evaluate(() => window.__phone.room(window.__h + 300)); await page.waitForTimeout(300);
  const rm1 = await page.evaluate(() => { const m = document.querySelector("#phonemore"); return { vis: getComputedStyle(m).display !== "none", rows: m.querySelectorAll(".pm").length, h: m.offsetHeight, name: document.querySelector("#phonebar .pn b").textContent, second: (m.querySelector(".pm .pmt b") || {}).textContent }; });
  await page.evaluate(() => window.__phone.sizeNow()); await page.waitForTimeout(100);
  const rh1 = await page.evaluate(() => window.__h);
  ok(rm1.vis && rm1.rows >= 3 && rm1.h > 250 && rm1.h <= 300 && Math.abs(rh1 - rh0) <= 2, `room 300 px under the card: ${rm1.rows} more matches in ${rm1.h} px; reported height ${rh0} -> ${rh1} (the list never asks for more)`);
  { const vp = page.viewportSize(); await page.setViewportSize({ width: 250, height: rh0 + 300 }); await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT, "phone-room.png") }); await page.setViewportSize(vp); }
  const pickId = await page.evaluate(() => { const x = document.querySelectorAll("#phonemore .pm")[2]; x.click(); return x.dataset.id; }); await page.waitForTimeout(500);
  const rm2 = await page.evaluate(() => ({ id: document.querySelector("#phonebar").dataset.id, n: document.querySelector("#phonebar .pn b").textContent + " " + document.querySelector("#phonebar .pn span").textContent }));
  ok(rm2.id === pickId, `a tap on a match prices it in the card: ${rm1.name} -> ${rm2.n}`);
  await page.evaluate(() => window.__phone.room(0)); await page.waitForTimeout(200);
  ok(await page.evaluate(() => getComputedStyle(document.querySelector("#phonemore")).display === "none"), "no room: no list");
  // ⤢ while searching: the full view, as 🔍 used to
  await page.evaluate(() => document.querySelector('#phonebar [data-t="search"]').click()); await page.waitForTimeout(150);
  await page.evaluate(() => document.querySelector('#phonebar [data-t="full"]').click()); await page.waitForTimeout(400);
  ok(await page.evaluate(() => window.__phone.mode() !== "card" && !document.body.classList.contains("ph-find")), "⤢ while searching opens the full view");
  await page.evaluate(() => { window.__phone.blur(); window.__phone.setMode("card"); delete window.Android.api; delete window.Android.room; }); await page.waitForTimeout(400);

  console.log("12. docked (app Bridge 9): four prices in one row, the lot mirrored above; read boxes go to the app");
  await page.evaluate(() => { window.Android.api = () => 9; window.Android.docked = () => false; window.Android.cardBox = (j) => window.__calls.push({ n: "cardBox", a: [j] }); });
  await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "pikachu"; run("pikachu"); }); await page.waitForTimeout(900);
  const vp12 = page.viewportSize();
  await page.setViewportSize({ width: 380, height: 700 });
  await page.evaluate(() => window.__phone.dock(true)); await page.waitForTimeout(400);
  const dk = await page.evaluate(() => { const b = [...document.querySelectorAll("#phonebar .prow .pb")].slice(0, 4).map((x) => x.getBoundingClientRect()); const pr = document.querySelector("#phonebar .prow").getBoundingClientRect(), im = document.querySelector("#phonebar .pimg");
    return { cls: document.body.classList.contains("ph-dock"), n: b.length, rows: new Set(b.map((r) => Math.round(r.top))).size, inside: b.every((r) => r.right <= pr.right + 1), img: im.offsetWidth, imgH: im.offsetHeight, tiles: Math.round(pr.height) }; });
  ok(dk.cls && dk.n === 4 && dk.rows === 2 && dk.inside && dk.img > 82 && Math.abs(dk.tiles - dk.imgH) <= 4, "docked (wide): picture bigger than the usual 82 px, price tiles as tall as it: " + JSON.stringify(dk));
  await page.setViewportSize({ width: 290, height: 700 }); await page.waitForTimeout(250);
  const nar = await page.evaluate(() => document.querySelector("#phonebar .pimg").offsetWidth);
  ok(nar === 82, "a narrower panel: the picture back to 82 px (bigger panel, bigger picture; never smaller): " + nar);
  await page.setViewportSize({ width: 380, height: 700 }); await page.waitForTimeout(250);
  await feed(live(141, 7, "00:12", "onestop_collectables", 8)); await page.waitForTimeout(200);
  const mr = await page.evaluate(() => { const m = document.querySelector("#phonemir"); return { t: m.textContent, vis: getComputedStyle(m).display !== "none" }; });
  ok(mr.vis && /\$7/.test(mr.t) && /00:12/.test(mr.t) && /onestop_collectables leads/.test(mr.t) && /next \$8/.test(mr.t), "docked: the lot line mirrors Whatnot's: " + mr.t);
  await page.setViewportSize({ width: 411, height: 400 }); await page.waitForTimeout(150);   // docked = the phone's full width (1080 px / 2.625)
  await page.evaluate(() => window.__phone.sizeNow()); await page.waitForTimeout(100);
  await page.setViewportSize({ width: 411, height: await page.evaluate(() => window.__h || 200) }); await page.waitForTimeout(150);
  const dt = await page.evaluate(() => [...document.querySelectorAll("#phonebar .prow .pb small")].slice(0, 8).every((x) => x.scrollWidth <= x.offsetWidth + 1));
  ok(dt, "docked at the phone's width: every tile's mkt and b/e fit");
  await page.screenshot({ path: path.join(OUT, "phone-docked.png") });
  await page.evaluate(() => window.__phone.dock(false)); await page.waitForTimeout(300);
  const ud = await page.evaluate(() => ({ cls: document.body.classList.contains("ph-dock"), vis: getComputedStyle(document.querySelector("#phonemir")).display !== "none", rows: new Set([...document.querySelectorAll("#phonebar .prow .pb")].slice(0, 4).map((x) => Math.round(x.getBoundingClientRect().top))).size }));
  ok(!ud.cls && !ud.vis && ud.rows === 2, "undocked: two rows again, no lot line: " + JSON.stringify(ud));
  await page.evaluate(() => {
    window.recogRead = (img, mk, key, onPartial) => Promise.resolve({ read: { card_visible: true, name: "Pikachu", number: "58", total: "102", language: "en", rarity: "Common", finish: "", set: "Base", confidence: 0.95, box: [300, 120, 700, 640] }, ms: 900, model: "claude-sonnet-5-5", cost: 0 });
  });
  await page.evaluate(() => window.__phone.readNow("bar")); await page.waitForTimeout(100);
  await page.evaluate(() => { const cv = document.createElement("canvas"); cv.width = 64; cv.height = 96; cv.getContext("2d").fillRect(0, 0, 64, 96); window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 720, 1560); });
  await page.waitForTimeout(600);
  const cb = await page.evaluate(() => window.__calls.filter((x) => x.n === "cardBox").map((x) => x.a[0]));
  ok(cb.length === 1 && cb[0] === "[300,120,700,640]", "a read's card box goes to the app (the card area the panel keeps clear): " + cb.join(" | "));
  await page.evaluate(() => { window.recogRead = window.__rr || window.recogRead; delete window.Android.api; delete window.Android.docked; delete window.Android.cardBox; });
  await page.setViewportSize(vp12);

  console.log("13. desktop: every condition read from TCGplayer as a card opens (no tap)");
  {
    const dp = await ctx.browser().newContext({ viewport: { width: 660, height: 900 } }).then((c) => c.newPage());
    const derr = []; dp.on("pageerror", (e) => derr.push(e.message));
    await dp.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
    await dp.goto(base + "/index.html");
    await dp.waitForFunction("typeof CARDS!=='undefined' && CARDS.length>1000", null, { timeout: 60000 });
    await dp.evaluate(() => { window.__fast = []; window.addEventListener("message", (e) => { if (e.data && e.data.type === "cardcomp-tcg-fast") window.__fast.push(e.data); });
      window.postMessage({ type: "cardcomp-ext-ready" }, location.origin); });
    await dp.waitForTimeout(300);
    const open = (q) => dp.evaluate((q) => { run(q); const el = document.querySelector("#results .card"); el.querySelector(".row").click(); return el.dataset.id; }, q);
    const fast = () => dp.evaluate(() => window.__fast.slice());
    const id = await open("charizard base set 4/102");
    await dp.waitForTimeout(700);
    let f = await fast();
    ok(f.length === 1 && /^\d+$/.test(f[0].pid) && f[0].cond === "" && f[0].auto, "opening a card asks TCGplayer for every condition (" + JSON.stringify(f[0] || null) + ")");
    const card = await dp.evaluate((id) => { const c = CARDS.find((x) => x.id === id); return { pid: String(c.pid), keys: Object.keys(c.px) }; }, id);
    // the bid buttons stay where they are when TCGplayer answers (Derek, 2026-12-22: "it loads, and then it causes the buttons to shift")
    const spots = () => dp.evaluate(() => { const o = document.querySelector(".card.open"), t = o.getBoundingClientRect(); return [...o.querySelectorAll(".condgrid .bd[data-cond]")].map((b) => { const r = b.getBoundingClientRect(); return [b.dataset.cond, Math.round(r.left - t.left), Math.round(r.top - t.top), Math.round(r.width), Math.round(r.height)].join(" "); }); });
    const before = await spots();
    await dp.evaluate((q) => window.postMessage({ type: "cardcomp-tcg-fast-ack", req: q.req, ok: true, ms: 480, salesSeen: 25,
      conds: { NM: { market: 512.34 }, LP: { market: 333.33, low: 320, listed: 2 }, MP: { market: 201.01 } },
      vol: { n: 12, seen: 25, lim: 25, oldest: Date.now() - 20 * 864e5 } }, location.origin), f[0]);
    await dp.waitForTimeout(500);
    const after = await spots();
    ok(before.length === 5 && before.join("|") === after.join("|"), "no bid button moves or changes size when the TCGplayer read lands (" + (before.join("|") === after.join("|") ? before[0] : before.join("|") + " -> " + after.join("|")) + ")");
    {   // sales volume (Derek, 2026-12-11: "a visual or a single statistic, highlight a very low-volume card")
      const v = await dp.evaluate(() => { const o = document.querySelector(".card.open"), c = o.querySelector(".volrow .vol"), m = o.querySelector(".maxbid");
        return { txt: c ? c.textContent : "", cls: c ? c.className : "", bars: c ? c.querySelectorAll(".vb i.on").length : -1, sent: /sell|nets \$/.test(m.textContent), tip: (m.querySelector(".mbsub[title]") || {}).title || "" }; });
      ok(v.txt === "18 sold/mo" && v.bars === 3 && !/v[01]/.test(v.cls), "12 of the last 25 sales over 20 days: one chip, \"18 sold/mo\", 3 bars (" + v.txt + ", " + v.bars + ")");
      ok(!v.sent && /sells \$\d/.test(v.tip), "the margin and sale sentences are gone from view, kept in the hover on NM %");
      const low = await dp.evaluate((q) => { VOL[q.pid + "|" + (q.printing || "")] = { n: 1, seen: 6, lim: 25, oldest: Date.now() - 40 * 864e5, at: Date.now() }; LIVE_REDRAW();
        const c = document.querySelector(".card.open .volrow .vol"); return { txt: c.textContent, cls: c.className }; }, f[0]);
      ok(low.txt === "<1 sold/mo · low volume" && /\bv1\b/.test(low.cls), "1 of only 6 sales, 40 days old: a short list is read over 90 days, \"<1 sold/mo\" in red (" + low.txt + ")");
      const none = await dp.evaluate((q) => { VOL[q.pid + "|" + (q.printing || "")] = { n: 0, seen: 25, lim: 25, oldest: Date.parse("2026-11-02T12:00:00"), at: Date.now() }; LIVE_REDRAW();
        return document.querySelector(".card.open .volrow .vol").textContent; }, f[0]);
      ok(none === "0 sold since Nov 2 · low volume", "none of the last 25 sales were this printing: \"0 sold since Nov 2\" (" + none + ")");
      await dp.evaluate((q) => { delete VOL[q.pid + "|" + (q.printing || "")]; LIVE_REDRAW(); }, f[0]);
      ok(await dp.evaluate(() => !document.querySelector(".card.open .volrow .vol")), "no read yet: no chip");
    }
    const cut = await dp.evaluate(() => { const g = document.querySelector(".card.open .ovrgo"), R = g.getBoundingClientRect().right, b = [...g.querySelectorAll(".ovrgob")];
      return { n: b.length, bad: b.filter((x) => x.style.visibility !== "hidden" && x.getBoundingClientRect().right > R + 0.5).map((x) => x.textContent) }; });
    ok(cut.n > 1 && !cut.bad.length, "no profit button shows a cut-off bid (" + cut.n + " buttons" + (cut.bad.length ? ", cut: " + cut.bad.join(", ") : "") + ")");
    const st = await dp.evaluate(() => ({ note: (document.querySelector(".card.open .livenote") || {}).textContent || "", grid: (document.querySelector(".card.open .condgrid") || {}).textContent || "" }));
    ok(/TCGplayer 0\.5s: NM \$512\.34 · LP \$333\.33/.test(st.note) && /333\.33/.test(st.grid), "the reply prices the grid and says so (" + st.note.slice(0, 80) + ")");
    await dp.waitForTimeout(600);
    ok((await fast()).length === 1, "the redraw after the reply does not ask again");
    await dp.evaluate(() => { const el = document.querySelector(".card.open .row"); el.click(); el.click(); });   // close + reopen
    await dp.waitForTimeout(700);
    ok((await fast()).length === 1, "reopening within 10 minutes does not ask again");
    if (card.keys.length > 1) {
      await dp.evaluate(() => { const ch = [...document.querySelectorAll(".card.open .pchip")].find((x) => !x.classList.contains("on")); ch.click(); });
      await dp.waitForTimeout(700);
      f = await fast();
      ok(f.length === 2 && f[1].printing !== f[0].printing, "another printing asks for that printing (" + f.map((x) => x.printing).join(" / ") + ")");
    }
    await dp.evaluate(() => document.body.classList.add("phone"));
    await open("pikachu crown zenith");
    await dp.waitForTimeout(700);
    const n = (await fast()).length;
    await dp.evaluate(() => document.body.classList.remove("phone"));
    ok(n === (card.keys.length > 1 ? 2 : 1), "inside the phone app the bridge does it, the page does not");
    const ctx2 = await ctx.browser().newContext({ viewport: { width: 660, height: 900 } }), np = await ctx2.newPage();
    await np.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
    await np.goto(base + "/index.html");
    await np.waitForFunction("typeof CARDS!=='undefined' && CARDS.length>1000", null, { timeout: 60000 });
    const noExt = await np.evaluate(() => { window.__fast = []; window.addEventListener("message", (e) => { if (e.data && e.data.type === "cardcomp-tcg-fast") window.__fast.push(e.data); });
      run("pikachu crown zenith"); document.querySelector("#results .card .row").click(); return new Promise((r) => setTimeout(() => r(window.__fast.length), 700)); });
    ok(noExt === 0, "without the extension nothing is asked");
    ok(!derr.length, "no page errors" + (derr[0] ? " (" + derr[0] + ")" : ""));
    await ctx2.close(); await dp.context().close();
  }

  console.log("14. sealed: a pack scan, the product picked, its SEALED tile bids (Derek, 2026-12-10: \"could not tap into the pack\")");
  {
    const want = await page.evaluate(() => {
      const en = CARDS.filter((c) => c.sealed && (c.game || "pkmn") === "pkmn" && (c.lang || "en") === "en" && bestMarket(c) > 5);
      const c = en.find((x) => /Pack Blister/.test(x.n)) || en[0]; if (!c) return null;
      window.__rr14 = window.recogRead;
      window.recogRead = () => Promise.resolve({ read: { card_visible: true, item: "sealed", ptype: c.kind || "", name: c.n, number: "", total: "", language: "en", rarity: "", finish: "", set: c.s, confidence: 0.85 }, ms: 900, model: "claude-sonnet-5-5", cost: 0 });
      return { id: c.id, n: c.n };
    });
    ok(!!want, "a sealed product in the catalog: " + (want && want.n));
    if (want) {
      const e0 = errors.length;
      await page.evaluate(() => window.__phone.readNow("bar")); await page.waitForTimeout(100);
      await page.evaluate(() => { const cv = document.createElement("canvas"); cv.width = 64; cv.height = 96; cv.getContext("2d").fillRect(0, 0, 64, 96); window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 720, 1560); });
      await page.waitForTimeout(1500);
      await page.evaluate((id) => { const p = document.querySelector(`#phonebar [data-t="pick"][data-id="${id}"]`); if (p) p.click(); }, want.id);   // a guess shows the pictures first
      await page.waitForTimeout(600);
      const t = await page.evaluate(() => { const b = document.querySelector('#phonebar .pb[data-c="SEALED"]'); return b ? b.textContent : ""; });
      ok(/SEALED\s*([+−]\d+%)?\s*\$\d/.test(t), "the picked product shows its SEALED tile with a bid: " + t);
      const b14 = (await calls()).length;
      await page.evaluate(() => { const b = document.querySelector('#phonebar .pb[data-c="SEALED"]'); if (b) b.click(); }); await page.waitForTimeout(300);
      const bd = (await calls()).slice(b14).find((x) => x.n === "bid");
      ok(bd && /^\d+$/.test(bd.a[0]), "a tap on it bids: " + (bd ? bd.a.join(" / ") : "no Android.bid"));
      ok(errors.length === e0, "no page errors on the sealed card" + (errors.length > e0 ? ": " + errors.slice(e0).join(" | ") : ""));
      await page.evaluate(() => { window.recogRead = window.__rr14; });
    }
  }

  console.log("15. a panel dragged shorter than the card scrolls it (Derek, 2026-12-11: \"make the overlay shorter, drag to shrink\")");
  {
    const vp = page.viewportSize();
    await page.setViewportSize({ width: vp.width, height: 90 }); await page.waitForTimeout(300);
    const sc = await page.evaluate(() => { const se = document.scrollingElement; const card = document.body.classList.contains("ph-card");
      const oy = getComputedStyle(document.body).overflowY; const before = se.scrollTop; se.scrollTop = 60; const after = se.scrollTop; se.scrollTop = 0;
      return { card, oy, can: se.scrollHeight > se.clientHeight, moved: after > before, h: se.scrollHeight, c: se.clientHeight }; });
    ok(sc.card && sc.can && sc.moved && sc.oy !== "hidden", `the small card scrolls by touch in a 90 px panel (content ${sc.h} px, window ${sc.c} px, overflow ${sc.oy})`);
    await page.setViewportSize(vp); await page.waitForTimeout(300);
    const back = await page.evaluate(() => document.scrollingElement.scrollHeight <= document.scrollingElement.clientHeight + 1);
    ok(back, "at its own height nothing scrolls");
  }

  console.log("16. a scan keeps the card Derek chose, its answer one tap away (Derek, 2026-12-11: \"if I scan when I have a card selected, don't deselect it\")");
  {
    const e0 = errors.length;
    await page.evaluate(() => { window.__phone.setMode("card"); if (window.__phone.find()) window.__phone.blur(); });
    const scan = async () => {
      await page.evaluate(() => window.__phone.readNow("bar")); await page.waitForTimeout(100);
      await page.evaluate(() => { const cv = document.createElement("canvas"); cv.width = 64; cv.height = 96; cv.getContext("2d").fillRect(0, 0, 64, 96); window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 720, 1560); });
      await page.waitForTimeout(2000);
    };
    const shown = () => page.evaluate(() => { const b = document.querySelector("#phonebar .pn b"); return b ? b.textContent.trim() : "picker: " + ((document.querySelector("#phonebar .pki em") || {}).textContent || document.querySelector("#phonebar").innerText.split("\n")[0]); });   // an unsure answer shows the likely cards as pictures
    const alt = () => page.evaluate(() => { const a = document.querySelector("#phonealert .palt"); return a ? a.textContent.replace(/\s+/g, " ").trim() : ""; });
    // the last answer on screen, nothing touched since: a new scan replaces it as before
    await page.evaluate(() => run("blastoise base set")); await page.waitForTimeout(600);
    const s0 = await shown();
    await scan();
    const s1 = await shown(), a1 = await alt();
    ok(/blastoise/i.test(s0) && /charizard/i.test(s1) && !a1, `untouched: the scan replaces the card (${s0} -> ${s1})`);
    // Derek searched and tapped the card: the scan keeps it and offers its answer
    await page.evaluate(() => run("blastoise base set")); await page.waitForTimeout(600);
    await page.tap("#phonebar .pn"); await page.waitForTimeout(100);
    await scan();
    const s2 = await shown(), a2 = await alt();
    ok(/blastoise/i.test(s2), "a card Derek chose stays through the scan: " + s2);
    ok(/scan.*charizard/i.test(a2) && /use it/.test(a2), "the scan's answer is on the line under it: " + a2);
    const tiles = await page.evaluate(() => !document.querySelector("#phonecard").classList.contains("reading"));
    ok(tiles, "the kept card's bids are not dimmed");
    await page.tap('#phonealert [data-t="alt"]'); await page.waitForTimeout(500);
    const s3 = await shown(), a3 = await alt();
    ok(/charizard/i.test(s3) && !a3, `"use it" switches to the scan's card (${s3})`);
    // the scan's own answer on screen and Derek touched it (a bid, the name): nothing was chosen over the scan, so the
    // next scan replaces it, no "your card stays" (2026-12-15: 6 of 44 scans left the previous card up this way)
    await page.tap("#phonebar .pn"); await page.waitForTimeout(100);
    await scan();
    ok(!(await alt()) && /charizard/i.test(await shown()), "touching the scan's answer does not keep it through the next scan: " + (await shown()) + " / " + (await alt()));
    // Derek chose a card in a lot, the lot sold, the seller shows the next card: the scan replaces it (the next lot's
    // card never keeps the last one), both between lots and once the next lot is live
    await feed(live(160, 2, "00:09", "onestop_collectables", 3)); await page.waitForTimeout(300);
    await page.evaluate(() => run("blastoise base set")); await page.waitForTimeout(600);
    await page.tap("#phonebar .pn"); await page.waitForTimeout(100);
    await scan();
    ok(/blastoise/i.test(await shown()), "chosen in the live lot: kept through a scan in that lot");
    await feed(sold(160, 3, "caydenarterbury")); await page.waitForTimeout(300);
    await scan();
    let s5 = await shown(), a5 = await alt();
    ok(!/blastoise/i.test(s5) && !a5, `the lot sold: the next scan replaces it (${s5})`);
    const choose = async () => { await page.evaluate(() => run("blastoise base set")); await page.waitForTimeout(600); await page.tap("#phonebar .pn"); await page.waitForTimeout(100); };
    await feed(live(162, 2, "00:10", "", 3)); await page.waitForTimeout(300);
    await choose();
    await feed(sold(162, 3, "caydenarterbury")); await page.waitForTimeout(3000);
    await feed(live(163, 2, "00:10", "", 3)); await page.waitForTimeout(300);
    await scan();
    s5 = await shown(); a5 = await alt();
    ok(!/blastoise/i.test(s5) && !a5, `chosen in the last lot, the next lot live: the scan replaces it (${s5})`);
    // chosen between lots (the seller showing the next card before its timer): that card is kept once its lot starts
    await feed(sold(163, 3, "caydenarterbury")); await page.waitForTimeout(3000);
    await choose();
    await feed(live(164, 2, "00:10", "", 3)); await page.waitForTimeout(300);
    await scan();
    ok(/blastoise/i.test(await shown()) && /charizard/i.test(await alt()), "chosen between lots, its lot then starts: kept, the scan's answer offered");
    ok(errors.length === e0, "no page errors" + (errors.length > e0 ? ": " + errors.slice(e0).join(" | ") : ""));
  }

  console.log("17. sales volume on the small card (Derek, 2026-12-11: \"a single statistic, highlight a very low-volume card\")");
  {
    const e0 = errors.length;
    await page.evaluate(() => run("blastoise base set")); await page.waitForTimeout(600);
    const setVol = (v) => page.evaluate((v) => { const a = document.querySelector('#results .card .condgrid a.clink[href*="tcgplayer.com/product/"]') || document.querySelector('.condgrid a.clink[href*="tcgplayer.com/product/"]');
      if (!a) return null; VOL[volKey(a.href)] = Object.assign({ at: Date.now() }, v); window.__phone.dock(false);
      const i = document.querySelector("#phonebar i.vol"); return i ? { t: i.textContent, c: getComputedStyle(i).color } : { t: "", c: "" }; }, v);
    const hi = await setVol({ n: 25, seen: 25, lim: 25, oldest: Date.now() - 10 * 864e5 });
    ok(hi && hi.t === "75/mo", "a busy printing: \"75/mo\" beside the TCG read (" + (hi && hi.t) + ")");
    const lo = await setVol({ n: 1, seen: 3, lim: 25, oldest: Date.now() - 30 * 864e5 });
    ok(lo && lo.t === "<1/mo" && /255, 107, 107/.test(lo.c), "a low-volume printing: \"<1/mo\" in red (" + (lo && lo.t + " " + lo.c) + ")");
    ok(errors.length === e0, "no page errors" + (errors.length > e0 ? ": " + errors.slice(e0).join(" | ") : ""));
  }

  console.log("18. the phone and the desktop give the same bid on every card (Derek, 2026-12-25: \"it should be exactly the same, same logic\")");
  {
    const r = await page.evaluate(() => {
      const cards = CARDS.filter((c, i) => c.sealed ? i % 60 === 0 : i % 9 === 0), out = () => cards.map((c) => { const key = topPrint(c), v = c.px && c.px[key], m = v && v.m; if (!(m > 0)) return null;
        const row = []; if (c.sealed) { const x = saleCtx(c, "sealed"), b = bidForMargin(m, 0.1, x), n = npOf(m, x); return [b, wholeBid(b, n), bidForProfit(m, 0, x)].join(); }
        for (const p of condPrices(m, key, c.y, v.p || c.pid)) { const x = saleCtx(c, p.c), s = speedOf(c, p.atc, p.c, key), b = bidForMargin(p.atc, s.margin, x), n = npOf(p.atc, x); row.push(b, wholeBid(b, n), bidForProfit(p.atc, 0, x), s.margin, saleLine(p.atc, x)); }
        return row.join(); });
      const el = document.getElementById("cfg-sellpct"), was = el.value, res = [];
      const rel0 = REL, day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), rels = { en: {}, jp: {} };
      cards.forEach((c, i) => { rels[c.lang || "en"][c.s] = day([2, 10, 20, 45, 100][i % 5]); });
      for (const pct of ["100", "93", "106", "new sets"]) { el.value = +pct || 100; REL = +pct ? rel0 : rels; document.body.classList.add("phone"); const a = out(); document.body.classList.remove("phone"); document.body.classList.add("desk"); const b = out(); document.body.classList.remove("desk"); document.body.classList.add("phone");
        const bad = a.findIndex((x, i) => x !== b[i]); res.push({ pct, n: a.filter(Boolean).length, bad: bad < 0 ? "" : cards[bad].n + ": " + a[bad] + " / " + b[bad] }); }
      el.value = was; REL = rel0;
      const F = { cond: "NM", y: 1999, s: "Fossil", lang: "en", game: "pkmn" };
      return { res, list: saleOf(31, F).list, odd: /undefined|NaN/.test(out().join()) };
    });
    ok(r.res.every((x) => !x.bad && x.n > 500), "same bid, break-even, margin and sale line on " + r.res[0].n + " cards x every condition, at 100%, 93% and 106% of market, and with every set new" + (r.res.find((x) => x.bad) ? ": " + r.res.find((x) => x.bad).bad : ""));
    ok(!r.odd && r.list === 31, "a $31 Fossil holo is assumed to sell at $31 on the phone too, not at the list price (" + r.list + ")");
    // a new set's card says so on the phone's small card and on the open card, and bids under market (Derek, 2026-12-25)
    const nw = await page.evaluate(async () => {
      const rel0 = REL, wait = (n) => new Promise((f) => setTimeout(f, n)), look = async () => { run(document.querySelector("#q").value || "pikachu"); __phone.paint && __phone.paint(); await wait(700); const c = document.querySelector("#phonecard"), t = c.querySelector(".nws"), b = c.querySelector('.pb[data-c="NM"] b'), sub = document.querySelector("#results .card.open .nws");
        return { tag: t ? t.textContent : "", cut: !!t && (t.scrollWidth > t.clientWidth || !t.offsetHeight || t.parentNode.className !== "pimg"), bid: b ? +b.textContent.replace(/[^0-9.]/g, "") : 0, h: c.offsetHeight, open: sub ? sub.textContent : "" }; };
      REL = { en: {}, jp: {} };   // the day's top Pikachu can itself be from a new set
      const a = await look(), day = new Date(Date.now() - 5 * 864e5).toISOString().slice(0, 10), rel = { en: {}, jp: {} }; for (const c of CARDS) rel[c.lang || "en"][c.s] = day;
      REL = rel; const b = await look(); REL = { en: {}, jp: {} }; const e = await look(); REL = rel0; return { a, b, e };
    });
    ok(!nw.a.tag && !nw.e.tag && /^NEW (50|70|75)%$/.test(nw.b.tag) && !nw.b.cut && nw.b.bid <= nw.a.bid && nw.b.h === nw.a.h && /new set: bids at/.test(nw.b.open), "a new set's card is marked and bids lower, with no added height (" + JSON.stringify(nw) + ")");
    // the settings come from the shared file: the phone asks, checks every field, and bids from them
    const g = await page.evaluate(async () => {
      const S = (o) => Object.assign({ sellpct: 96, losspct: 2, tgtmargin: 12, tgtprofit: 0, minprofit: 0.25, speed: true, autotier: true, chan: "low", mult: { NM: 1, LP: 0.9, MP: 0.7, HP: 0.5, DMG: 0.3 } }, o || {});
      const say = (set) => { BIDSET.req = "t" + Math.random(); window.postMessage({ type: "cardcomp-bidset-get-ack", req: BIDSET.req, ok: true, set }, location.origin); return new Promise((f) => setTimeout(f, 60)); };
      const seen = () => [...document.querySelectorAll("#results .card")].map((c) => c.dataset.id + c.className + c.textContent.length).join() + document.querySelector("#phonecard").textContent;
      const now = () => [getNum("sellpct"), getNum("losspct"), getNum("tgtmargin"), saleOf(100, { cond: "NM", lang: "jp", game: "pkmn" }).list].join();
      const was = bidsetNow(), at0 = BIDSET.at; BIDSET.at = ""; const out = [];
      const s0 = seen(), n0 = now(); await say({ v: 1, at: "2026-12-25T20:00:00Z", s: S() });
      out.held = seen() === s0 && now() === n0 && !!BIDSET.next; run(document.querySelector("#q").value || "pikachu"); out.push(now());
      await say({ v: 1, at: "2026-12-25T21:00:00Z", s: S({ sellpct: 500 }) }); out.push(now());
      await say({ v: 1, at: "2026-12-25T21:00:00Z", s: S({ chan: "x" }) }); out.push(now(), BIDSET.why ? "said" : "silent");
      bidsetPut(was); BIDSET.at = at0; BIDSET.why = ""; out.push(out.held ? "held" : "moved"); return out;
    });
    const red = await page.evaluate(() => { const t = () => /Bid settings not read/.test(document.querySelector("#phonealert").textContent), was = [BIDSET.why, BIDSET.okAt];
      BIDSET.why = "GitHub 500"; BIDSET.okAt = Date.now() - 60e3; __phone.alertsNow(); const a = t(); BIDSET.okAt = Date.now() - 20 * 60e3; __phone.alertsNow(); const b = t(); [BIDSET.why, BIDSET.okAt] = was; __phone.alertsNow(); return [a, b, t()].join(); });
    ok(red === "false,true,false", "bid settings unread for 15 min show one red line, a short dropout nothing (" + red + ")");
    ok(g.pop() === "held", "a settings change waits for the next scan: the card on screen, its printing and its bids stay");
    ok(g[0] === "96,2,12,96" && g[1] === g[0] && g[2] === g[0] && g[3] === "said", "the phone takes the desktop's shared settings; a file with an odd value is ignored and said (" + g.join(" | ") + ")");
  }

  console.log("19. no NM market: NM from the printing's own played sales, low volume bids at 25% (Derek, 2026-12-15, Jirachi HL Reverse Holo)");
  {
    const r = await page.evaluate(() => {
      const c = CARDS.find((x) => x.id === "ex5-8" && x.px && x.px["Reverse Holofoil"]) || CARDS.find((x) => !x.sealed && (x.game || "pkmn") === "pkmn" && x.px && x.px["Reverse Holofoil"] && x.px["Reverse Holofoil"].m > 50);
      if (!c) return null;
      const key = "Reverse Holofoil", pid = c.px[key].p || c.pid, base = c.px[key].m, now = Date.now(), d = 864e5, out = { id: c.id, base };
      const nmK = liveKey(pid, key, "NM"), lpK = liveKey(pid, key, "LP"), keep = { nm: LIVE[nmK], lp: LIVE[lpK] };
      const nm = (ask) => { LIVE[nmK] = { r: ask / base, m: ask, nm: base, src: "low", at: now, lc: 4, lo: ask, sv: 100 }; return condPrices(base, key, c.y, pid); };
      LIVE[lpK] = { r: 118.2 / base, m: 118.2, nm: base, src: "market", at: now, sv: 100, n: 3, ls: { p: 127, at: now - 5 * d }, ss: [[127, now - 5 * d], [110, now - 20 * d], [100, now - 40 * d]] };
      let cp = nm(450); out.nm = cp[0].atc; out.lp = cp[1].atc; out.det = condDetail(Object.assign({ base, low: 0 }, cp[0]));
      cp = nm(140); out.capped = cp[0].atc;
      LIVE[lpK].ss = [[127, now - 5 * d]]; cp = nm(450); out.floorOnly = cp[0].atc;
      LIVE[lpK].ss = undefined; cp = nm(450); out.noSales = cp[0].atc;
      const vk = pid + "|" + key, vkeep = VOL[vk];
      VOL[vk] = { at: now, n: 1, seen: 60, lim: 100, oldest: now - 60 * d }; const lo = speedOf(c, 120, "NM", key);
      VOL[vk] = { at: now, n: 40, seen: 100, lim: 100, oldest: now - 30 * d }; const hi = speedOf(c, 120, "NM", key);
      VOL[vk] = undefined; const none = speedOf(c, 120, "NM", key), noneS = speedOf(c, 40, "NM", key);
      VOL[vk] = { at: now, n: 4, seen: 25, lim: 25, oldest: now - 30 * d }; const mid = speedOf(c, 120, "NM", key), midS = speedOf(c, 40, "LP", key);
      const hiS = (VOL[vk] = { at: now, n: 40, seen: 100, lim: 100, oldest: now - 30 * d }, speedOf(c, 40, "NM", key)), jp = speedOf(Object.assign({}, c, { lang: "jp" }), 120, "NM", key);
      const ex = speedExplain(hi, 120);
      // the profit minimum at every price (Derek, 2026-12-25): dollars or percent, whichever is more; a stop from $150
      const setVol = (n) => { VOL[vk] = n == null ? undefined : { at: now, n, seen: 100, lim: 100, oldest: now - 30 * d }; };
      const minAt = (n, m, cond, o) => {
        setVol(n); const k = Object.assign({}, c, { s: "x", y: 2020 }, o), s = speedOf(k, m, cond || "NM", key), x = saleCtx(k, cond || "NM"), so = saleOf(m, x), b = bidForMargin(m, s.margin, x);
        return { whole: wholeBid(b, so.net, leastProfit(m, x)), b, net: so.net, list: so.list, s, say: speedExplain(s, m).replace(/<[^>]+>/g, "") };
      };
      const mins = { fast: [20, 75, 120, 200, 310, 400, 1000, 1500].map((m) => minAt(40, m).whole), mid: [20, 75, 120, 200, 310, 400, 1000, 1500].map((m) => minAt(4, m).whole),
        slow: minAt(1, 200).s.margin, none: [minAt(null, 200).s.margin, minAt(null, 1500)].map((x) => x.b ? x.b / x.list : x), say: [minAt(40, 200).say, minAt(40, 1500).say, minAt(4, 300).say], bad: [] };
      const relKeep = REL; REL = { en: { hvnew: new Date(now - 45 * d).toISOString().slice(0, 10) }, jp: {} };
      for (const [lab, o] of [["en", {}], ["jp", { lang: "jp" }], ["new", { s: "hvnew" }]]) for (const cond of ["NM", "MP"]) for (const n of [40, 4]) {
        let last = 0;
        for (let m = 1.5; m < 2200; m *= 1.013) { const x = minAt(n, m, cond, o), q = x.s, want = Math.max(q.usd, m * newShare(saleCtx(Object.assign({}, c, { s: "x", y: 2020 }, o), cond), m) < 5.01 ? 0.27 : 0.5, q.pct * x.b), at = lab + " " + cond + " " + n + "/mo $" + m.toFixed(2) + ": ";
          if (x.b < last - 0.01) mins.bad.push(at + "bids less than a cheaper card");
          if (q.by !== "hold" && x.b > 0 && x.net - x.b < want - 0.01) mins.bad.push(at + "leaves $" + (x.net - x.b).toFixed(2) + ", not $" + want.toFixed(2));
          if (q.by !== "hold" && q.stop && x.b > q.stop * x.list + 0.01) mins.bad.push(at + "over the stop");
          if (x.net - x.b < 0.24) mins.bad.push(at + "no profit"); last = x.b; }
      }
      { // proven Direct sellers count halfway to their usual Direct price (Derek, 2027-01-02): never a lower bid, never over the stop of market, never less than a cheaper card
        const keep = [SOLD_BY, SOLD_SINCE], inv = [INV_RAW, INV_IX], pid2 = String(c.px[key].p || c.pid), day = (x) => new Date(now - x * d).toISOString().slice(0, 10), one = { px: { [key]: c.px[key] } }; INV_RAW = null; INV_IX = null;
        const put = (over, at) => soldUse({ since: "2026-10-18", rows: [[pid2, tcgPrint(key), 2, "2026-12-20"].concat(over ? [over, at || day(0)] : [])] }), dir = mins.dir = { up: 0 };
        for (const over of [1.05, 1.17, 1.3]) for (const n of [40, 4, 1, null]) { let last = 0;
          for (let m = 1.5; m < 2200; m *= 1.02) { put(0); const a = minAt(n, m, "NM", one); put(over); const b = minAt(n, m, "NM", one), at = "Direct " + over + " " + n + "/mo $" + m.toFixed(2) + ": ";
            if (b.b < a.b - 0.01) mins.bad.push(at + "bids less than without it"); if (m < 5 && b.b !== a.b) mins.bad.push(at + "changed under $5"); if (b.b > a.b + 0.01) dir.up++;
            if (b.b > Math.max(a.b, (n === 40 ? 0.8 : 0.75) * Math.max(m, 150)) + 0.01) mins.bad.push(at + "over the stop of market"); if (b.b < last - 0.01 && !(n == null && m > 99 && m < 103)) mins.bad.push(at + "bids less than a cheaper card"); last = b.b;
            if (b.net - b.b < 0.24) mins.bad.push(at + "no profit"); } }
        put(1.17); dir.at = [10, 20, 40, 80, 200].map((m) => minAt(40, m, "NM", one).whole); dir.say = saleLine(20, saleCtx(Object.assign({}, c, one), "NM")); dir.hist = npLog(20, saleCtx(Object.assign({}, c, one), "NM"));
        const same = (o, cond, pre) => { put(0); const a = minAt(40, 20, cond || "NM", Object.assign({}, one, o)).b; if (pre) pre(); else put(1.17); const b = minAt(40, 20, cond || "NM", Object.assign({}, one, o)).b; return a === b; };
        dir.same = { lp: same({}, "LP"), jp: same({ lang: "jp" }), other: same({ game: "op" }), set: same({ s: "hvnew" }), old: same({}, "NM", () => put(1.17, day(5))), low: same({}, "NM", () => put(0.9)) };
        put(9); dir.cap = minAt(40, 20, "NM", one).list; put(1.17);
        const iv = invListed; invListed = () => [{ c: "LP", p: "", q: 1, lo: 9 }]; dir.same.held = same({}); invListed = iv;
        { const fl = (o) => { put(o); setVol(1); const k = Object.assign({}, c, one), s = speedOf(k, 222, "NM", key); return flatBidTag(s, 222, saleCtx(k, "NM")); }; dir.same.flat = /data-bid/.test(fl(0)) && fl(1.3) === ""; }
        { const ll = loadLots; loadLots = () => [{ me: true, id: c.id, at: now - 36e5 }]; dir.same.won = same({}); loadLots = ll; }
        { put(1.17); const C = saleCtx(Object.assign({}, c, one), "NM", { pk: key }); C.up[0].one = false; C.up[0].k = key; dir.same.moved = directUp(C, 21) > 1 && directUp(Object.assign({}, C, { pk: "Other" }), 21) === 1; }
        put(1.17); const ck = pid2 + "|" + key; nmPrice(c, key); const was = CUT_NM.has(ck), cp = condPrices; condPrices = (...a) => { const r = cp(...a); CUT_NM.add(ck); return r; }; dir.same.cut = same({}); condPrices = cp; if (!was) CUT_NM.delete(ck);
        SOLD_BY = keep[0]; SOLD_SINCE = keep[1]; INV_RAW = inv[0]; INV_IX = inv[1]; }
      { // a crowded listing sells for less than its price, so it must not take the bid held at the step below (review, 2026-12-25)
        const dial = document.querySelector("#cfg-sellpct"), was = dial.value, ck = pid + "|" + key + "|NM", cw = CROWD_AT.get(ck);
        for (const dv of ["100", "105", "110"]) { dial.value = dv; for (const m of [151, 301.63, 310, 501.08, 520, 1010]) { CROWD_AT.set(ck, { m, at: m, top: 1.4 * m });
          setVol(40); const s = speedOf(c, m, "NM", key), x = saleCtx(c, "NM"), left = npOf(m, x) - bidForMargin(m, s.margin, x); if (left < s.usd * 0.7) mins.bad.push("crowded, dial " + dv + ", $" + m + ": leaves $" + left.toFixed(2)); } }
        dial.value = was; if (cw) CROWD_AT.set(ck, cw); else CROWD_AT.delete(ck);
        setVol(1); const cs = { id: c.id, n: c.n, s: c.s, y: c.y, printing: key }; mins.cart = speedOf(BY_ID.get(cs.id) || cs, 200, "NM", key).margin; }
      // cards that count under $5 leave $0.50 whatever their sales, played or not, sealed or a Chinese copy; from $5 the old numbers (Derek, 2026-12-28)
      mins.cheap = []; mins.at = [3.2, 4, 4.99, 5, 6].map((m) => { const x = minAt(40, m); return x.whole + ":" + (x.net - x.b).toFixed(2); });
      for (const n of [40, 4, 1, null]) for (const cond of ["NM", "LP", "DMG"]) for (let m = 0.5; m < 5; m += 0.07) { const x = minAt(n, m, cond); if (x.whole >= 1 && x.net - x.whole < 0.5 - 1e-6) mins.cheap.push(n + "/mo " + cond + " $" + m.toFixed(2) + " bids $" + x.whole + " of $" + x.net.toFixed(2)); }
      for (const x of [{ zh: true, cond: "NM" }, { sealed: true, tiers: buildSealedFeeTiers("M") }]) for (let m = 0.5; m < 5; m += 0.07) { const np = npOf(m, x), w = wholeBid(bidForMargin(m, 0.1, x), np, leastProfit(m, x)); if (w >= 1 && np - w < 0.5 - 1e-6) mins.cheap.push("copy $" + m.toFixed(2)); }
      mins.hist = leastProfit(3, { cond: "NM", hist: true });
      mins.young = minAt(40, 160, "NM", { s: "hvnew" }).s.usd; REL = relKeep;
      { const box = document.querySelector("#cfg-tgtmargin"), was = box.value; box.value = "20"; mins.set20 = [minAt(40, 40).s.margin, minAt(4, 40).s.margin]; box.value = was;
        const sw = document.querySelector("#cfg-speed"), on = sw.checked; sw.checked = false; mins.off = minAt(40, 200).s.margin; sw.checked = on; }
      // by condition (Derek, 2026-12-15: "show volume by condition, this will help influence bids"): NM 30 a month, LP 3, MP none
      VOL[vk] = { at: now, n: 33, seen: 100, lim: 100, oldest: now - 30 * d, cn: { NM: 30, LP: 3, MP: 0, HP: 0, DMG: 0 } };
      const cNM = speedOf(c, 40, "NM", key), cLP = speedOf(c, 40, "LP", key), cMP = speedOf(c, 40, "MP", key);
      // signed out (the phone app): TCGplayer sends the 5 newest sales; all NM within 4 days is a fast card, not 1.7 a month
      VOL[vk] = { at: now, n: 5, seen: 5, lim: 25, oldest: now - 4 * d, cn: { NM: 5, LP: 0, MP: 0, HP: 0, DMG: 0 } };
      const capNM = speedOf(c, 40, "NM", key), capLP = speedOf(c, 40, "LP", key);
      VOL[vk] = { at: now, n: 33, seen: 100, lim: 100, oldest: now - 30 * d, cn: { NM: 30, LP: 3, MP: 0, HP: 0, DMG: 0 } };
      const url = tcgProductUrl((c.px[key] && c.px[key].p) || c.pid, key), vhtml = volHTML(url), vtag = volTag(url, "LP"), exLP = speedExplain(cLP, 40);
      VOL[vk] = vkeep; LIVE[nmK] = keep.nm; LIVE[lpK] = keep.lp;
      return Object.assign(out, { lo: [lo.margin, lo.tier, lo.why], hi: [hi.margin, hi.tier], none: none.margin, noneS: noneS.margin, mid: mid.margin, midS: midS.margin, hiS: hiS.margin, jp: jp.margin, ex, mins, byC: [cNM.margin, cLP.margin, cMP.margin, cMP.tier], cap: [capNM.margin, capNM.tier, capLP.margin, capLP.why], vhtml, vtag, exLP });
    });
    if (!r) ok(false, "no Reverse Holo card over $50 in the catalog");
    else {
      ok(Math.abs(r.nm - 110 / 0.75) < 0.01 && Math.abs(r.lp - 118.2) < 0.01, `NM from LP sales: median $110 / 0.75 = $${r.nm.toFixed(2)} (catalog $${r.base}), LP keeps its market $${r.lp.toFixed(2)} (${r.id})`);
      ok(/LP sold \$100\.00-\$127\.00/.test(r.det) && /NM listed from \$450/.test(r.det) && /warn/.test(r.det), "the NM line says how: " + r.det.replace(/<[^>]+>/g, ""));
      ok(Math.abs(r.capped - 140) < 0.01, `never over the cheapest NM listing: $${r.capped.toFixed(2)}`);
      ok(Math.abs(r.floorOnly - 169.33) < 0.01, `one LP sale $127: $127 / 0.75 = $${r.floorOnly.toFixed(2)}`);
      ok(Math.abs(r.noSales - Math.min(r.base, 450)) < 0.01, `no played sales read: unchanged ($${r.noSales.toFixed(2)})`);
      ok(r.lo[0] === 0.25 && r.lo[1] === "slow" && /low volume/.test(r.lo[2]), "under 2 sales a month: 25% margin, slow (" + r.lo.join(" ") + ")");
      ok(r.mins.fast.join() === "14,53,90,156,237,311,800,1200" && r.mins.mid.join() === "14,51,84,149,225,299,750,1125", `the bids Derek approved at $20, 75, 120, 200, 310, 400, 1,000, 1,500: fast ${r.mins.fast.join(" ")}, normal ${r.mins.mid.join(" ")}`);
      ok(!r.mins.cheap.length, "under $5 every whole-dollar bid leaves $0.50 or more, at any sales volume, played, sealed or Chinese" + (r.mins.cheap.length ? ": " + r.mins.cheap.slice(0, 4).join("; ") : ""));
      ok(/:0\.50$/.test(r.mins.at[1]) && /:0\.50$/.test(r.mins.at[2]) && /^2:0\.[2-5]/.test(r.mins.at[3]) && r.mins.hist === 0.25, "$0.50 under $5, a logged win is not rewritten: " + r.mins.at.join(" "));
      ok(r.mins.dir.up > 500 && Object.values(r.mins.dir.same).every(Boolean) && r.mins.dir.cap === 23 && /17% over market on Direct: counts on 10[89]% of market/.test(r.mins.dir.say), "a proven Direct seller counts on halfway to its Direct price, 15% at most; played, Japanese, other games, new sets, an old number, a listed copy and a market that did not hold up stay on market: " + JSON.stringify(r.mins.dir));
      ok(!r.mins.bad.length, "$1.50 to $2,200, English, Japanese and new sets, NM and MP: every bid leaves its minimum, stays under the stop and never drops as the price rises" + (r.mins.bad.length ? ": " + r.mins.bad.slice(0, 4).join("; ") : ""));
      ok(r.mins.slow === 0.25 && r.mins.cart === 0.25 && Math.abs(r.mins.none[0] - 0.15) < 1e-6 && Math.abs(r.mins.none[1] - 0.75) < 1e-4, "slow stays at 25%; no sales read: 15% as before, stopping at 75% of the sale");
      ok(r.mins.young === 7, "a new set counts on its lower price first: $160 at day 45 uses the $100 row");
      ok(Math.abs(r.mins.set20[0] - 0.2) < 1e-6 && Math.abs(r.mins.set20[1] - 0.2) < 1e-6 && r.mins.off === 0.1, "a higher target in settings still counts, and the volume switch off is the flat target");
      ok(/leave \$9 or 6% of the bid, whichever is more/.test(r.mins.say[0]) && /stops at 80%/.test(r.mins.say[1]) && /holds at the cheaper/.test(r.mins.say[2]), "the hover says what set the bid: " + r.mins.say[0]);
      ok(Math.abs(r.hi[0] - 0.08) < 1e-9 && r.hi[1] === "fast" && r.hiS === 0.1 && Math.abs(r.jp - 0.08) < 1e-9, `6+ a month: $120 ${r.hi[0]} (JP too ${r.jp}), $40 ${r.hiS} (Derek, 2026-12-16, volume bands)`);
      ok(r.mid === 0.15 && r.midS === 0.15, `2-5 a month: 15% ($120 ${r.mid}, $40 LP ${r.midS})`);
      ok(r.none === 0.15 && r.noneS === 0.1, `no volume read: $120 ${r.none}, $40 ${r.noneS}`);
      ok(/40 sales a month/.test(r.ex) && /8% margin/.test(r.ex), "the hover says why: " + r.ex.replace(/<[^>]+>/g, ""));
      ok(r.byC[0] === 0.1 && r.byC[1] === 0.15 && r.byC[2] === 0.25 && r.byC[3] === "slow", "each condition bids by its own volume: NM 30/mo " + r.byC[0] + ", LP 3/mo " + r.byC[1] + ", MP none " + r.byC[2]);
      ok(r.cap[0] === 0.1 && r.cap[1] === "fast" && r.cap[2] === 0.1 && /no volume/.test(r.cap[3]), "only the 5 newest sales back (signed out): NM 5 in 4 days bids at " + r.cap[0] + " (" + r.cap[1] + "), LP none of the 5 is unknown: " + r.cap[2]);
      const vt = (r.vhtml || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      ok(/33 sold\/mo/.test(vt) && /NM 30/.test(vt) && /LP 3/.test(vt) && !/MP/.test(vt), "the open card's chip: the printing, then each condition sold: " + vt);
      ok(/LP 3\/mo/.test((r.vtag || "").replace(/<[^>]+>/g, "")), "the phone's small card: the lot's condition " + (r.vtag || "").replace(/<[^>]+>/g, ""));
      ok(/in LP/.test(r.exLP) && /15% margin/.test(r.exLP), "the hover names the condition: " + r.exLP.replace(/<[^>]+>/g, ""));
    }
  }

  console.log("20. a panel dragged smaller drops the least important parts first (Derek, 2026-12-16: \"a stacked rank list ... so as we shrink the overlay we don't lose things that matter\")");
  {
    const e0 = errors.length, vp = page.viewportSize();
    await page.evaluate(() => { window.__phone.setMode("card"); if (window.__phone.find()) window.__phone.blur(); run("charizard base set"); });
    await page.waitForTimeout(700);
    await page.evaluate(() => window.__phone.room(0)); await page.setViewportSize({ width: 250, height: 600 }); await page.waitForTimeout(300);
    const full = await page.evaluate(() => { window.__phone.sizeNow(); return window.__h; });
    const at = async (room) => {
      await page.setViewportSize({ width: 250, height: Math.max(room, 40) });
      await page.evaluate((r) => window.__phone.room(r), room); await page.waitForTimeout(250);
      if (process.env.SHOTS) await page.screenshot({ path: "/tmp/shrink-" + room + ".png" });
      return page.evaluate(() => { const vis = (sel) => { const e = document.querySelector(sel); if (!e) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.bottom <= innerHeight + 1; };
        const pri = document.querySelector("#phonebar .pb.pri"), w = document.querySelector(".wrap");
        return { lvl: window.__phone.level(), h: Math.ceil(w.offsetHeight * (window.__phone.zoom() || 1)), rep: window.__h, name: vis("#phonebar .pn b"), bid: vis("#phonebar .pb.pri b"), bidT: pri ? pri.querySelector("b").textContent : "",
          img: vis("#phonebar .pimg"), chips: vis("#phonebar .pp"), all4: document.querySelectorAll("#phonebar .pb").length, shown: [...document.querySelectorAll("#phonebar .pb")].filter((x) => x.getBoundingClientRect().width > 0).length,
          pps: vis("#phonebar .pps") ? document.querySelector("#phonebar .pps").textContent : "" }; });
    };
    const R = {};
    for (const room of [full, full - 20, 170, 130, 95, 60, 40]) R[room] = await at(room);
    const seq = Object.keys(R).map(Number).sort((a, b) => b - a), log = seq.map((k) => k + ":" + R[k].lvl + "/" + R[k].h).join(" ");
    ok(R[full].lvl === 0 && R[full].img, "the card's own height: everything shown (level 0, " + full + " px)");
    ok(seq.every((k) => R[k].h <= k + 2 || R[k].lvl === 6), "each size fits its panel, no scrolling (room:level/height " + log + ")");
    ok(seq.every((k, i) => !i || R[k].lvl >= R[seq[i - 1]].lvl), "smaller never shows more: " + seq.map((k) => R[k].lvl).join(" "));
    ok(seq.every((k) => R[k].name && R[k].bid && /\$/.test(R[k].bidT)), "the name and the lot's bid are always in sight (" + R[40].bidT + " at 40 px)");
    ok(seq.every((k) => R[k].rep === full), "the panel is always told the full card's height (" + full + "), so a let-go near it fits the card again");
    ok(R[40].lvl === 6 && R[40].shown === 1, "smallest: one line, one bid (" + R[40].shown + " of " + R[40].all4 + " tiles)");
    const noPic = seq.find((k) => !R[k].img);
    ok(noPic && R[noPic].pps, "with the picture gone the printing is a word before the name: " + (noPic && R[noPic].pps));
    ok(seq.filter((k) => R[k].img).every((k) => R[k].shown >= 4), "the picture goes before the other bids");
    const minH = R[40].h; ok(minH <= 60 && seq.every((k) => R[k].chips || k < minH), "the printing chips show at every size the card fits (smallest card " + minH + " px), also the one-line card (Derek, 2026-12-17, Ditto 63: normal vs reverse holo hidden, nearly bid the wrong price): " + seq.map((k) => k + ":" + (R[k].chips ? "yes" : "NO")).join(" "));
    await page.setViewportSize({ width: 250, height: 600 }); await page.evaluate((r) => window.__phone.room(r), full); await page.waitForTimeout(250);
    ok(await page.evaluate(() => window.__phone.level()) === 0, "dragged back to full size: everything back");
    await page.setViewportSize({ width: 205, height: 600 }); await page.evaluate(() => window.__phone.room(0)); await page.waitForTimeout(300);
    const nw = await page.evaluate(() => { const c = document.querySelector("#phonecard"); return { nw: c.classList.contains("nw"), cut: [...document.querySelectorAll("#phonebar .pb b")].filter((b) => b.scrollWidth > b.parentNode.clientWidth + 1).length }; });
    ok(nw.nw && nw.cut === 0, "narrow (205 px): smaller bid text, no bid cut off (" + nw.cut + " cut)");
    await page.setViewportSize(vp); await page.waitForTimeout(200);
    ok(errors.length === e0, "no page errors" + (errors.length > e0 ? ": " + errors.slice(e0).join(" | ") : ""));
  }

  console.log("20a. at a dragged size, nothing that lands late moves or resizes a bid (Derek, 2026-12-22: \"something else loads ... it causes the buttons to shift\")");
  {
    const vp = page.viewportSize(), moved = [], lost = [], under = []; let n = 0;
    const LATE = { thin: "NM listed $69.99 (3) · sold $45.00 Dec 3 · $52.50 Nov 20 · $48.00 Nov 2", over: "⚠ 5 sold ~$159 · listed $158 (42) · TCG $192 · sold $120 Dec 15 · $131 Dec 1" };
    await page.evaluate(() => { window.__cl20 = window.compLine; window.__ls20 = [document.querySelector("#lotstrip").style.display, document.querySelector("#lotstrip").innerHTML]; });
    const spots = () => page.evaluate(() => { window.__phone.sizeNow(); return [...document.querySelectorAll("#phonebar .pb")].filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(); return [b.dataset.c, r.left, r.top, r.width, r.height].map((v) => (typeof v === "number" ? Math.round(v) : v)).join(" "); }).join("|"); });
    const paint = (c, a, room, btn) => page.evaluate(([c, a, room, btn]) => { window.compLine = () => c; const l = document.querySelector("#lotstrip"); l.style.display = a ? "block" : "none"; l.innerHTML = a ? "<span>" + a + "</span>" + (btn ? '<button class="lotnudge">' + btn + "</button>" : "") : ""; window.__phone.room(room + 0.01); window.__phone.room(room); }, [c, a, room, btn || ""]);
    for (const w of [250, 205]) {
      await page.setViewportSize({ width: w, height: 600 });
      await page.evaluate(() => { window.__phone.setMode("card"); window.__phone.room(0); document.querySelector("#q").value = "charizard base set"; run("charizard base set"); }); await page.waitForTimeout(700);
      for (const room of [227, 205, 185, 165, 140, 120, 95, 70, 48]) {
        await page.setViewportSize({ width: w, height: room }); await paint("", "", room); await page.waitForTimeout(90);
        const a = await spots();
        for (const [k, c, al, btn] of [["thin", LATE.thin, ""], ["over its sales", LATE.over, ""], ["alert", "", "over your $25"], ["both", LATE.over, "over your $25"], ["priced out", LATE.over, "priced out: next bid $1,170", "bid $1,170"]]) {
          await paint(c, al, room, btn); await page.waitForTimeout(90); const b = await spots(); n++;
          if (!a || a !== b) moved.push(`${w}x${room} ${k}`);
          const chips = await page.evaluate(() => [...document.querySelectorAll("#phonebar .pq")].every((x) => { const r = x.getBoundingClientRect(); return r.height > 10 && r.bottom <= innerHeight + 1; }));
          // the "bid $N" button is whole and tappable, and "market over its sales" keeps at least its ⚠ (QA on PR 223)
          const u = await page.evaluate(() => { const vis = (e) => !!e && e.getClientRects().length > 0, b = document.querySelector("#phonealert button"), r = b && b.getBoundingClientRect();
            return { lvl: window.__phone.level(), btn: vis(b) && r.right <= innerWidth && r.bottom <= innerHeight + 1 && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)), warn: vis(document.querySelector("#phonebar .pcomp.over")) || vis(document.querySelector("#phonebar .pov")) }; });
          if (btn && u.lvl < 5 && !u.btn) under.push(`${w}x${room} button`);
          if (c === LATE.over && !u.warn) under.push(`${w}x${room} ${k} ⚠`);
          if (!chips) lost.push(`${w}x${room} ${k}`);
        }
      }
    }
    ok(n === 90 && !moved.length, `${n} late lines over 9 panel heights at 250 and 205 px: every bid stays where it was` + (moved.length ? "; moved: " + moved.join(", ") : ""));
    ok(!lost.length, "and the printing chips stay whole and in sight" + (lost.length ? ": " + lost.join(", ") : ""));
    ok(!under.length, "a priced-out \"bid $1,170\" button can always be tapped, and the over-its-sales ⚠ never hides behind an alert" + (under.length ? ": " + under.join(", ") : ""));
    await page.evaluate(() => { window.compLine = window.__cl20; const l = document.querySelector("#lotstrip"); l.style.display = window.__ls20[0]; l.innerHTML = window.__ls20[1]; window.__phone.room(0); });
    await page.setViewportSize({ width: 250, height: 600 }); await page.waitForTimeout(300);
    const cut = [];
    for (const [w, q] of [[250, "ditto delta species 63"], [250, "charizard base set"], [205, "ditto delta species 63"], [205, "charizard base set"]]) {
      await page.setViewportSize({ width: w, height: 600 }); await page.evaluate((qq) => { document.querySelector("#q").value = qq; run(qq); }, q); await page.waitForTimeout(600);
      cut.push(...await page.evaluate(() => { window.__phone.sizeNow(); return [...document.querySelectorAll("#phonebar .pb small,#phonebar .pbadge,#phonebar .pq b")].filter((x) => { const g = document.createRange(); g.selectNodeContents(x); const r = g.getBoundingClientRect(), p = (x.closest(".pb") || x).getBoundingClientRect(); return r.right > p.right + 0.5 || r.bottom > p.bottom + 1; }).map((x) => { const g = document.createRange(); g.selectNodeContents(x); const r = g.getBoundingClientRect(), p = (x.closest(".pb") || x).getBoundingClientRect(); return innerWidth + " " + x.textContent + " (" + [r.right - p.right, r.bottom - p.bottom].map((v) => v.toFixed(1)).join(", ") + ")"; }); }));
    }
    ok(!cut.length, "no market, break-even or printing name is cut off at 250 or 205 px" + (cut.length ? ": " + cut.join(", ") : ""));
    // the full view: the five bids first, not under the small card's copy of them and the profit steps
    await page.setViewportSize({ width: 360, height: 720 }); await page.evaluate(() => window.__phone.setMode("list")); await page.waitForTimeout(400);
    const fv = await page.evaluate(() => { scrollTo(0, 0); const y = (s) => { const e = document.querySelector("#results .card.open " + s); return e ? Math.round(e.getBoundingClientRect().bottom) : -1; }; return { nm: y('.bd[data-cond="NM"]'), dmg: y('.bd[data-cond="DMG"]'), own: y(".ovrin") }; });
    ok(fv.nm > 0 && fv.nm <= 720 && fv.own > fv.dmg, "full view: NM's bid in sight without scrolling (a lot on screen), all five above \"your bid\" " + JSON.stringify(fv));
    await page.evaluate(() => window.__phone.setMode("card")); await page.setViewportSize(vp); await page.waitForTimeout(300);
  }

  console.log("20b. every printing chip stays readable at the smallest overlay sizes (Derek, 2026-12-17, Ditto 63 Delta Species: normal vs reverse holo hidden when shrunk, nearly bid the wrong printing)");
  {
    // KNOWN_CHIP_GAPS (found by this check on 2026-12-17, PR "CardComp checks and QA review"): at the smallest panel the app
    // allows (top bar + 48 dp, so 48 px of card) the chips are gone, and at 205 px wide a long label is cut ("Shado…").
    // Printed as FLAG until the overlay is fixed; then set it to false so any miss fails.
    const KNOWN_CHIP_GAPS = false, known = (w, room, r) => room < 60 || w < 236 || (r.seen === r.want && r.on === 1 && r.cut.length > 0); // a long label ("Shadowless Unlimited Holofoil") cut at any width: font-dependent, CI's font cuts it at 250 too
    const e0 = errors.length, vp = page.viewportSize(), bad20 = [], gap20 = [];
    for (const q of ["ditto delta species 63", "charizard base set"]) {
      await page.setViewportSize({ width: 250, height: 600 });
      await page.evaluate((qq) => { window.__phone.setMode("card"); if (window.__phone.find()) window.__phone.blur(); window.__phone.room(0); document.querySelector("#q").value = qq; run(qq); }, q);
      await page.waitForTimeout(700);
      const full = await page.evaluate(() => { window.__phone.sizeNow(); return window.__h; });
      for (const w of [250, 205]) for (const room of [full, 95, 60, 48]) {
        await page.setViewportSize({ width: w, height: Math.max(room, 40) });
        await page.evaluate((r) => window.__phone.room(r), room); await page.waitForTimeout(250);
        if (process.env.SHOTS) await page.screenshot({ path: `/tmp/chips-${q.split(" ")[0]}-${w}-${room}.png` });
        const r = await page.evaluate(() => {
          const want = document.querySelectorAll("#results .card.open .pchips .pchip, #results .card.open .pchip").length;
          const chips = [...document.querySelectorAll("#phonebar .pq")];
          const seen = chips.filter((c) => { const b = c.getBoundingClientRect(); return b.width >= 14 && b.height >= 14 && b.left >= -1 && b.right <= innerWidth + 1 && b.top >= -1 && b.bottom <= innerHeight + 1; });
          const cut = chips.filter((c) => { const b = c.querySelector("b"); return !b || !b.textContent.trim() || b.scrollWidth > b.clientWidth + 1; }).map((c) => c.dataset.k);
          return { want, n: chips.length, seen: seen.length, on: chips.filter((c) => c.classList.contains("on")).length, cut, name: (document.querySelector("#phonebar .pn b") || {}).textContent || "" };
        });
        if (!(r.want > 1 && r.n === r.want && r.seen === r.want && r.on === 1 && !r.cut.length)) (KNOWN_CHIP_GAPS && known(w, room, r) ? gap20 : bad20).push(`${q} ${w}x${room}: ${r.seen}/${r.want} chips in sight, ${r.on} selected${r.cut.length ? ", label cut: " + r.cut.join(" / ") : ""}`);
      }
    }
    ok(!bad20.length, "a card with 2+ printings shows every printing chip, whole and in sight, one selected, at 250 and 205 px wide down to the smallest panel (48 px)" + (bad20.length ? ": " + bad20.join("; ") : " (Ditto 63 normal / reverse, Charizard Base Set 3 printings)"));
    if (KNOWN_CHIP_GAPS) { if (gap20.length) console.log("  FLAG printing chips, known gaps (fix in the overlay, then set KNOWN_CHIP_GAPS = false): " + gap20.join("; "));
      else ok(false, "the known printing chip gaps are fixed: set KNOWN_CHIP_GAPS = false in scripts/phone-check.js section 20b"); }
    await page.setViewportSize({ width: 250, height: 600 }); await page.evaluate(() => window.__phone.room(0)); await page.setViewportSize(vp); await page.waitForTimeout(200);
    ok(errors.length === e0, "no page errors" + (errors.length > e0 ? ": " + errors.slice(e0).join(" | ") : ""));
  }

  console.log("21. a win: READ celebrates it, bigger for bigger wins; the goal line says profit or budget (Derek, 2026-12-16)");
  {
    const e0 = errors.length;
    const tiers = await page.evaluate(() => [winTier(null, null), winTier(-3, 1.1), winTier(2, 0.8), winTier(9, 0.8), winTier(3, 0.6), winTier(6, 0.45), winTier(30, 0.8)]);
    ok(tiers.join(",") === "plain,loss,win,good,good,big,big", "tiers: no card plain, under $0 loss, small win, $8+ or 65% of market good, $25+ or half of market big: " + tiers.join(","));
    await page.evaluate(() => { window.__goalNow0 = window.goalNow; window.goalNow = () => ({ mon: "2026-12", n: 5, profit: 3195, goal: 4000, pace: 0.52, spent: 14852, budget: 18000, room: 1160, roomCap: 3000, close: new Date(2026, 11, 20), cycSpent: 1840, cycPace: 0.6 });
      window.Android.api = () => 10; window.__wins = []; window.Android.win = (j) => window.__wins.push(JSON.parse(j)); window.__phone.setMode("card"); window.__phone.room(0); });
    await page.waitForTimeout(200);
    const gl = await page.evaluate(() => { window.__phone.sizeNow(); const g = document.querySelector("#phonegoal"); return { t: g.textContent, vis: g.getBoundingClientRect().height > 0, w: g.querySelector(".gp i").style.width, bw: g.querySelector(".gb i").style.width, tk: g.querySelector(".gb u").style.left }; });
    ok(gl.vis && /Dec profit \$3\.2k of \$4\.0k/.test(gl.t) && /Dec \$15k · (\d+d|today) \$1\.8k\/3\.0k/.test(gl.t) && gl.w === "80%" && gl.bw === "61%" && gl.tk === "60%", "goal line, labeled, month total, spend target and progress to the Amex close: " + gl.t + " (profit bar " + gl.w + ", spend bar " + gl.bw + ", days gone " + gl.tk + ")");
    // no budget file yet: spent with "no target", so the missing link shows (Derek, 2026-12-18)
    const nt = await page.evaluate(() => { const keep = window.goalNow; window.goalNow = () => ({ mon: "2026-12", n: 5, profit: 3195, goal: 4000, pace: 0.52, spent: 11000, budget: null, room: null });
      window.__phone.goalPaint(); const t = document.querySelector("#phonegoal").textContent; window.goalNow = keep; window.__phone.goalPaint(); return t; });
    ok(/spent \$11k · no target/.test(nt), "no budget from the Sales Tracker: the line says no target: " + nt);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("cardcomp-won", { detail: { tier: "big", cost: 20, net: 31.4, pct: 0.48, n: "Charizard", G: window.goalNow() } })));
    const w1 = await page.evaluate(() => window.__wins.slice(-1)[0]);
    ok(w1 && w1.tier === "big" && w1.t1 === "BIG WIN +$31" && w1.s1 === "48% MKT" && /PROFIT \$3\.2k \/ \$4\.0k/.test(w1.t2) && /^SPENT \$1\.8k \/ \$3\.0k, (\d+D|TODAY) LEFT$/.test(w1.s2) && !w1.warn, "a big win goes to READ: " + JSON.stringify(w1));
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("cardcomp-won", { detail: { tier: "plain", cost: 12, net: null, pct: null, G: null } })));
    const w2 = await page.evaluate(() => window.__wins.slice(-1)[0]);
    ok(w2 && w2.t1 === "WON $12" && w2.s1 === "NO CARD" && !w2.t2, "a win with no card: what it cost, said plainly: " + JSON.stringify(w2));
    await page.evaluate(() => { window.Android.api = () => 9; window.__toasts = []; window.__t0 = window.Android.toast; window.Android.toast = (t) => window.__toasts.push(t);
      window.dispatchEvent(new CustomEvent("cardcomp-won", { detail: { tier: "good", cost: 10, net: 9, pct: 0.6, G: null } })); });
    const t3 = await page.evaluate(() => window.__toasts.slice(-1)[0]);
    ok(t3 === "WON +$9 · 60% MKT", "an older app: the same words as a toast: " + t3);
    const s1 = await page.evaluate(() => { const c = document.querySelector("#phonecard"); c.classList.add("s1"); const h = document.querySelector("#phonegoal").getBoundingClientRect().height; c.classList.remove("s1"); return h; });
    ok(s1 === 0, "a shrunk card drops the goal line first");
    // stream buy % (Derek, 2026-12-17: "each time I buy a card, show my new blended buy percentage for the stream")
    const sb = await page.evaluate(() => { const keep = window.lotStats;
      window.lotStats = () => ({ priced: [{ me: true, f: 50, m: 80 }, { me: true, f: 2, m: 2 }, { me: true, f: 6, m: 10, cp: 1 }], winMargin: 0.18 });
      const r = streamBuy("seller1"); window.lotStats = keep; return r; });
    ok(sb && Math.abs(sb.pct - 57 / 92) < 1e-9 && sb.n === 3, "stream buy % is blended: paid / market summed, coupons off ($57 of $92 = " + (sb ? Math.round(sb.pct * 100) : "?") + "%)");
    await page.evaluate(() => { window.Android.api = () => 10; window.Android.win = (j) => window.__wins.push(JSON.parse(j));
      window.__sbn = window.streamBuyNow; window.streamBuyNow = () => ({ pct: 0.66, n: 9, net: 0.18 }); window.__phone.goalPaint(); });
    await page.waitForTimeout(100);
    const sl = await page.evaluate(() => { const g = document.querySelector("#phonegoal"), s = g.querySelector(".gs"); return { t: g.textContent, cls: s ? s.className : "", h: g.getBoundingClientRect().height, sw: s ? s.scrollWidth <= s.clientWidth + 1 : false }; });
    if (process.env.SHOTS) { await page.setViewportSize({ width: 250, height: 600 }); await page.waitForTimeout(250); await page.screenshot({ path: "/tmp/stream-goal.png", clip: { x: 0, y: 0, width: 250, height: 260 } }); }
    const cut = await page.evaluate(() => [...document.querySelectorAll("#phonegoal .g")].filter((g) => g.scrollWidth > g.clientWidth + 1).map((g) => g.textContent));
    const tg = await page.evaluate(() => { const g = document.querySelector("#phonegoal .gb .gd"); return !!g && g.getBoundingClientRect().width > 0; });
    ok(tg, "with the stream part at 250 px the spend target (\"/3.0k\") stays: label words go first");
    ok(!cut.length, "with the stream part, profit and budget fit at 250 px (label words drop if this font is wider): " + (cut.join(" | ") || "nothing cut"));
    await page.setViewportSize({ width: 205, height: 600 }); await page.evaluate(() => window.__phone.sizeNow()); await page.waitForTimeout(250);
    const cut2 = await page.evaluate(() => [...document.querySelectorAll("#phonegoal .g")].filter((g) => g.scrollWidth > g.clientWidth + 1).map((g) => g.textContent));
    if (process.env.SHOTS) await page.screenshot({ path: "/tmp/stream-goal-205.png", clip: { x: 0, y: 0, width: 205, height: 60 } });
    ok(!cut2.length, "narrow (205 px): the goal drops its \"/4.0k\", nothing cut: " + (cut2.join(" | ") || "nothing cut"));
    await page.setViewportSize({ width: 250, height: 600 }); await page.evaluate(() => window.__phone.sizeNow());
    const wide = await page.evaluate(() => { const g = document.querySelector("#phonegoal"); g.style.fontSize = "10.5px"; window.__phone.goalPaint();
      const r = { tight: ["t1", "t2", "t3", "tight"].some((c) => g.classList.contains(c)), cut: [...g.querySelectorAll(".g")].filter((x) => x.scrollWidth > x.clientWidth + 1).length }; g.style.fontSize = ""; window.__phone.goalPaint(); return r; });
    ok(wide.tight && !wide.cut, "a phone with a wider font: label words drop, the numbers stay whole (" + wide.cut + " cut)");
    ok(/buy 66% · 9 won/.test(sl.t) && /mid/.test(sl.cls) && sl.h <= 12 && sl.sw, "the goal line carries the stream's buy %, gold between 65% and 75%, no added height: " + sl.t + " (" + sl.h + " px)");
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("cardcomp-won", { detail: { tier: "good", cost: 10, net: 9, pct: 0.6, G: window.goalNow(), SB: { pct: 0.66, n: 9, net: 0.18 } } })));
    const w4 = await page.evaluate(() => window.__wins.slice(-1)[0]);
    ok(w4 && w4.s1 === "60% MKT" && w4.t2 === "STREAM 66% MKT" && w4.s2 === "9 WINS · +18% NET", "a win says that card's % and the stream's new blended %: " + JSON.stringify(w4));
    // cents and shipping (Derek, 2026-12-18: "when I win cents, it shows +$0"; a $4 win under a $5.xx b/e said +$0: the
    // stream's first-win shipping came off it)
    const mny = await page.evaluate(() => [0.4, 4, 4.5, 12.6, -0.37].map(window.__phone.winMoney).join(","));
    ok(mny === "$0.40,$4,$4.50,$13,$0.37", "win money shows cents under $10, a whole dollar stays whole: " + mny);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("cardcomp-won", { detail: { tier: "win", cost: 4, net: 0.4, pct: 0.7, ship: 0.78, np: 5.18, G: null } })));
    const w5 = await page.evaluate(() => window.__wins.slice(-1)[0]);
    ok(w5 && w5.t1 === "WON +$0.40" && w5.s1 === "70% MKT · $0.78 SHIP", "a cents win shows its cents and the shipping that came off it: " + JSON.stringify(w5));
    // READ at rest shows performance (Derek, 2026-12-18: "by default, it's giving me key information about my performance")
    const idl = await page.evaluate(() => { window.Android.api = () => 11; window.__idle = []; window.Android.idle = (j) => window.__idle.push(JSON.parse(j));
      window.streamBuyNow = () => ({ pct: 0.66, n: 9, net: 0.18, netD: 42.3 }); window.__phone.goalPaint(); const a = window.__idle.slice(-1)[0];
      window.streamBuyNow = () => null; window.__phone.goalPaint(); const b = window.__idle.slice(-1)[0]; return { a, b }; });
    ok(idl.a && idl.a.t === "+$42" && idl.a.s === "STREAM 66% · 9 WON", "READ at rest, in a stream with wins: the stream's net and buy %: " + JSON.stringify(idl.a));
    ok(idl.b && idl.b.t === "$1.8k" && /^OF \$3\.0K · (\d+D LEFT|CLOSES TODAY)$/.test(idl.b.s), "READ at rest, no stream wins: spend vs the Amex-cycle target, no profit: " + JSON.stringify(idl.b));
    // weak room (Derek, 2026-12-28 roadmap): the stream part and READ at rest say so; no added height, nothing cut
    for (const w of [250, 205]) {
      await page.setViewportSize({ width: w, height: 600 });
      const wk = await page.evaluate(async () => { const g = document.querySelector("#phonegoal"), W = { lvl: "red", min: 18, why: "18 active min here" }, r = {};
        const cut = () => [...g.querySelectorAll(".g")].filter((x) => { const q = document.createRange(); q.selectNodeContents(x); return q.getBoundingClientRect().right > x.getBoundingClientRect().right + 0.25; }).length;
        window.weakNow = () => W; window.streamBuyNow = () => ({ pct: 0.66, n: 9, net: 0.03, netD: 2.4 }); window.__phone.sizeNow(); window.__phone.goalPaint();
        await new Promise((f) => setTimeout(f, 250)); window.__phone.goalPaint();
        r.t = g.querySelector(".gs").textContent; r.col = getComputedStyle(g.querySelector(".gs b")).color; r.h = g.getBoundingClientRect().height; r.cut = cut(); r.idle = window.__idle.slice(-1)[0];
        window.streamBuyNow = () => null; window.__phone.goalPaint(); r.t0 = g.querySelector(".gs").textContent; r.cut0 = cut(); r.idle0 = window.__idle.slice(-1)[0];
        window.streamBuyNow = () => ({ pct: 0.66, n: 9, net: 0.03, netD: 2.4 }); window.weakNow = () => ({ lvl: "red", min: 60, hour: true, why: "x" }); window.__phone.goalPaint(); r.idleH = window.__idle.slice(-1)[0]; window.streamBuyNow = () => null; window.weakNow = () => W; window.__phone.goalPaint(); return r; });
      ok(wk.idleH.s === "⚠ WEAK ROOM · LAST HOUR", "a room that died late says last hour: " + wk.idleH.s);
      if (process.env.SHOTS) await page.screenshot({ path: `/tmp/weak-${w}.png`, clip: { x: 0, y: 0, width: w, height: 260 } });
      ok(wk.t === "⚠ weak · buy 66%" && wk.col === "rgb(255, 107, 107)" && wk.h <= 12 && !wk.cut && wk.t0 === "⚠ weak room" && !wk.cut0, `${w} px: a weak room shows in red on the goal line, no added height, nothing cut: ${wk.t} / ${wk.t0} (cut ${wk.cut}, ${wk.cut0})`);
      ok(wk.idle.t === "+$2.40" && wk.idle.s === "⚠ WEAK ROOM · 18 MIN" && wk.idle0.t === "WEAK ROOM" && wk.idle0.s === "18 MIN · NO PRICED WINS", "READ at rest says weak room: " + JSON.stringify([wk.idle, wk.idle0]));
    }
    await page.setViewportSize({ width: 250, height: 600 });
    // through the real strip: the tag is not copied under the card as well (QA, PR 261: the card grew 16 px)
    const dbl = await page.evaluate(() => { const ls = document.querySelector("#lotstrip"), h = ls.innerHTML, d = ls.style.display;
      ls.style.display = ""; ls.innerHTML = '<div><span class="lsweak">⚠ weak room</span></div>'; const W = window.weakNow; window.weakNow = () => ({ lvl: "red", min: 18, why: "x" });
      window.__phone.alerts(); const a = document.querySelector("#phonealert").textContent; window.weakNow = () => null; window.__phone.alerts(); const b = document.querySelector("#phonealert").textContent;
      window.weakNow = W; ls.innerHTML = h; ls.style.display = d; window.__phone.alerts(); return { a, b }; });
    ok(!/weak room/.test(dbl.a) && /weak room/.test(dbl.b), "a weak room shows once on the phone, never again under the card: " + JSON.stringify(dbl));
    await page.evaluate(() => { window.weakNow = () => null; });
    await page.evaluate(() => { window.Android.api = () => 10; });
    await page.evaluate(() => { window.streamBuyNow = () => null; window.__phone.goalPaint(); });
    ok(!(await page.evaluate(() => document.querySelector("#phonegoal .gs"))), "no stream or no priced win there: no stream part");
    // QA (PR 198): at 205 px with no stream the targets must stay ("$3.2k/4.0k  $1.8k/3.0k"), only words drop
    for (const w of [250, 205]) {
      await page.setViewportSize({ width: w, height: 600 }); await page.evaluate(() => { window.__phone.sizeNow(); window.__phone.goalPaint(); }); await page.waitForTimeout(250);
      const r = await page.evaluate(() => { const g = document.querySelector("#phonegoal"), vis = (q) => { const e = g.querySelector(q); return !!e && e.getBoundingClientRect().width > 0; };
        return { t: g.innerText.replace(/\s+/g, " "), cls: g.className, gd: vis(".gp .gd") && vis(".gb .gd"), cut: [...g.querySelectorAll(".g")].filter((x) => { const rg = document.createRange(); rg.selectNodeContents(x); return rg.getBoundingClientRect().right > x.getBoundingClientRect().right + 0.25; }).length, ws: [...g.querySelectorAll(".g")].map((x) => x.scrollWidth + "/" + x.clientWidth).join(" ") }; });
      if (process.env.SHOTS) await page.screenshot({ path: `/tmp/spend-goal-${w}.png`, clip: { x: 0, y: 0, width: w, height: 60 } });
      if (process.env.SHOTS) console.log("   (" + w + " px: " + r.cls + " " + r.ws + ")");
      ok(r.gd && !r.cut, `${w} px, no stream: both targets stay, nothing cut: ${r.t}`);
      if (w === 250) ok(/profit/.test(r.t) && /Dec \$15k · (\d+d|today) /.test(r.t), `250 px: labels and the month's total both fit: ${r.t}`);
      if (w === 205) ok(!/Dec \$15k/.test(r.t) || /(\d+d|today) \$1\.8k/.test(r.t), `205 px: the month's total never shows without its "3d" beside it: ${r.t}`);
    }
    const dl = await page.evaluate(() => { const f = window.__phone_goalDaysLeft; return [f(new Date(2026, 11, 20), new Date(2026, 11, 17, 20, 42)), f(new Date(2026, 11, 20), new Date(2026, 11, 20, 9)), f(new Date(2027, 0, 20), new Date(2026, 11, 21, 1))]; });
    ok(dl.join() === "3d,today,30d", "days left to the Amex close, not its date: " + dl.join());
    // early in a cycle the month total equals the cycle spend: shown once, not "Dec $640 · $640/4.7k"
    const same = await page.evaluate(() => { const keep = window.goalNow; window.goalNow = () => Object.assign(keep(), { spent: 1840 }); window.__phone.goalPaint(); const t = document.querySelector("#phonegoal").textContent; window.goalNow = keep; window.__phone.goalPaint(); return t; });
    ok(!/Dec \$1\.8k ·/.test(same) && /\$1\.8k\/3\.0k/.test(same), "month total equal to the cycle spend: shown once: " + same);
    await page.setViewportSize({ width: 250, height: 600 }); await page.evaluate(() => window.__phone.sizeNow());
    await page.evaluate(() => { window.streamBuyNow = window.__sbn; });
    await page.evaluate(() => { window.goalNow = window.__goalNow0; delete window.Android.win; window.Android.toast = window.__t0; delete window.Android.api; });
    ok(errors.length === e0, "no page errors" + (errors.length > e0 ? ": " + errors.slice(e0).join(" | ") : ""));
  }

  console.log("21b. sold before: \"sold 2×\" on the picture, no taller (Derek, 2026-12-28)");
  {
    const r = await page.evaluate(async () => {
      const keep = [SOLD_BY, SOLD_SINCE], el = () => document.querySelector("#phonebar"), wait = (t) => new Promise((f) => setTimeout(f, t));
      const c = CARDS.find((x) => !x.sealed && (x.lang || "en") === "en" && (x.game || "pkmn") === "pkmn" && x.y < 2024 && x.px && nmPrice(x) > 20 && nmPrice(x) < 40 && Object.keys(x.px).length === 1 && !/ /.test(x.n));
      window.__phone.setMode("card"); run(c.n + " " + c.s + " " + c.num); await wait(500);
      const id = el() && el().dataset.id, k = BY_ID.get(id), key = selPrint(k), h0 = el().getBoundingClientRect().height, b0 = [...el().querySelectorAll(".pb b")].map((x) => x.textContent).join();
      soldUse({ since: "2026-10-18", rows: [[String(k.px[key].p || k.pid), tcgPrint(key), 2, "2026-12-20"]] }); run(c.n + " " + c.s + " " + c.num); await wait(500);
      const t = el().querySelector(".pimg .sbs"), out = { card: k.n + " " + k.num, nm: nmPrice(k, key), t: t && t.textContent, h: el().getBoundingClientRect().height - h0, same: b0 === [...el().querySelectorAll(".pb b")].map((x) => x.textContent).join(), cheap: soldTag(Object.assign({}, k, { px: { [key]: { p: k.px[key].p || k.pid, m: 2 } } }), key) };
      { const iv = invListed; invListed = () => []; soldUse({ since: "2026-10-18", rows: [[String(k.px[key].p || k.pid), tcgPrint(key), 2, "2026-12-20", 1.3, new Date().toISOString().slice(0, 10)]] }); run(c.n + " " + c.s + " " + c.num); await wait(500);
        const e = el().querySelector(".pimg .sbs"); out.dir = { t: e && e.textContent, fits: (() => { const g = document.createRange(); g.selectNodeContents(e); return [g.getBoundingClientRect().width, e.closest(".pimg").getBoundingClientRect().width].map(Math.round); })(), h: el().getBoundingClientRect().height - h0, moved: b0 !== [...el().querySelectorAll(".pb b")].map((x) => x.textContent).join() }; invListed = iv; }
      SOLD_BY = keep[0]; SOLD_SINCE = keep[1]; return out;
    });
    ok(r.dir.t === "Direct +15%" && r.dir.fits[0] <= r.dir.fits[1] && Math.abs(r.dir.h) < 0.5 && r.dir.moved, "a bid that counts on his Direct price says so in the same spot, no taller: " + JSON.stringify(r.dir));
    ok(r.t === "sold 2×" && Math.abs(r.h) < 0.5 && r.same && !r.cheap, "the small card shows it, same height, same bids; nothing under $5: " + JSON.stringify(r));
  }
  console.log("22. thin cards: cheapest listed and the last 3 sales with dates (Derek, 2026-12-16, Vending Cubone: \"lowest listed, last 3 sold, dates\")");
  {
    const e0 = errors.length;
    const r = await page.evaluate(() => {
      const c = CARDS.find((x) => !x.sealed && (x.game || "pkmn") === "pkmn" && x.px && x.px.Normal && x.px.Normal.m > 20 && Object.keys(x.px).length === 1);
      if (!c) return null;
      const key = "Normal", pid = c.px[key].p || c.pid, now = Date.now(), d = 864e5, url = tcgProductUrl(pid, key);
      const k = liveKey(pid, key, "NM"), vk = volKey(url), keep = LIVE[k], vkeep = VOL[vk];
      LIVE[k] = { r: 1, m: 70.94, nm: 70.94, src: "market", at: now, lc: 3, lo: 69.99, sv: 25, ss: [[45, Date.parse("2026-12-03T20:00:00Z")], [52.5, Date.parse("2026-11-20T20:00:00Z")], [48, Date.parse("2026-11-02T20:00:00Z")], [60, Date.parse("2026-10-01T20:00:00Z")]] };
      VOL[vk] = { at: now, n: 1, seen: 25, lim: 25, oldest: now - 60 * d };
      const thin = compLine(url, "NM");
      VOL[vk] = { at: now, n: 40, seen: 100, lim: 100, oldest: now - 30 * d }; LIVE[k].ss = [[70, now - 2 * d], [69, now - 3 * d]];
      const busy = compLine(url, "NM");
      LIVE[k] = keep; VOL[vk] = vkeep;
      return { thin, busy };
    });
    ok(r && /^NM listed \$69\.99 \(3\) · sold \$45\.00 Dec 3 · \$52\.50 Nov 20 · \$48\.00 Nov 2$/.test(r.thin), "a thin card: listed, then the 3 newest sales with dates: " + (r && r.thin));
    ok(r && r.busy === "", "a card that sells often: nothing added");
    await page.evaluate(() => { window.__cl0 = window.compLine; window.compLine = () => "NM listed $69.99 (3) · sold $45.00 Dec 3"; window.__phone.setMode("card"); run("charizard base set"); });
    await page.waitForTimeout(800);
    const shown = await page.evaluate(() => { const e = document.querySelector("#phonebar .pcomp"); return e ? e.textContent : null; });
    ok(shown === "NM listed $69.99 (3) · sold $45.00 Dec 3", "the small card shows it under the set line: " + shown);
    await page.evaluate(() => { window.compLine = window.__cl0; });
    ok(errors.length === e0, "no page errors" + (errors.length > e0 ? ": " + errors.slice(e0).join(" | ") : ""));
  }

  console.log("22b. market over its sales (Derek, 2026-12-18, Mew ex 205/165 SV2a SAR: market $192.33, sold $120-170, 42 listed from $157.99)");
  {
    const e0 = errors.length;
    await page.setViewportSize({ width: 250, height: 600 });
    const r = await page.evaluate(() => {
      const c = BY_ID.get("jp:577147"); if (!c) return null;
      const now = Date.now(), d = 864e5, k = liveKey(577147, "Holofoil", "NM");
      window.__mewKeep = LIVE[k];
      LIVE[k] = { r: 1, m: 192.33, nm: 192.33, src: "market", at: now, n: 17, lc: 42, lo: 157.99, sv: 20, ls: { p: 120, at: now - 4 * d },
        ss: [[120, now - 4 * d], [158.97, now - 5 * d], [131.3, now - 18 * d], [158.97, now - 20 * d], [170, now - 27 * d]] };
      return { nm: nmPrice(c, "Holofoil") };
    });
    ok(r && Math.abs(r.nm - 158.97) < 0.01, "NM is priced at the sales median, not the $192.33 market: " + (r && r.nm));
    await page.evaluate(() => { const q = document.querySelector("#q"); q.value = "mew ex 205 165"; setLang("jp", true); run("mew ex 205 165"); window.__phone.setMode("card"); window.__phone.sizeNow(); window.__phone.dock(false); });
    await page.waitForTimeout(1200);
    const shown = await page.evaluate(() => { const fc = document.querySelector("#results .card"), e = document.querySelector("#phonebar .pcomp"), b = document.querySelector('.condgrid .bd[data-cond="NM"]');
      return { id: fc && fc.dataset.id, comp: e ? e.textContent : null, mkt: b ? b.dataset.mkt : null }; });
    ok(shown.id !== "jp:577147" || /^⚠ 5 sold ~\$159 · listed \$158 \(42\) · TCG \$\d+ · sold \$\d+/.test(shown.comp || ""), "the small card leads with the price bids use, then the sales median and the market: " + shown.comp);
    ok(shown.id !== "jp:577147" || shown.mkt === "158.97", "the NM bid is worked out from $158.97: " + shown.mkt);
    // the NM tile says its % is of recent sales, not of the market beside the card (Derek, 2027-01-01: "$24 but then 71% of $19: shouldn't it be the same number?")
    for (const w of [250, 205]) {
      await page.setViewportSize({ width: w, height: 600 }); await page.evaluate(() => { window.__phone.sizeNow(); window.__phone.dock(false); }); await page.waitForTimeout(300);
      const t = await page.evaluate(() => { const sm = document.querySelector('#phonebar .pb[data-c="NM"] small'); if (!sm) return null; const r = sm.getBoundingClientRect(), p = sm.parentNode.getBoundingClientRect(), i = sm.querySelector("i.pof");
        return { txt: sm.textContent.replace(/\s+/g, " ").trim(), inside: r.right <= p.right + 0.5 && sm.scrollWidth <= sm.clientWidth + 1, word: i ? parseFloat(getComputedStyle(i).fontSize) : 0 }; });
      ok(shown.id !== "jp:577147" || (t && /^\d+%\s*sold\s*\$(158\.97|159)$/.test(t.txt) && t.inside && t.word >= 6.5), `${w} px: NM tile reads "% sold $159", whole: ` + JSON.stringify(t));
    }
    for (const w of [250, 205]) {
      await page.setViewportSize({ width: w, height: 600 }); await page.evaluate(() => { window.__phone.sizeNow(); window.__phone.dock(false); }); await page.waitForTimeout(300);
      const vis = await page.evaluate(() => { const e = document.querySelector("#phonebar .pcomp.over"); if (!e) return null; const r = document.createRange(); r.selectNodeContents(e);
        const lines = Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight || 14)); return { h: Math.round(e.getBoundingClientRect().height), lines, right: e.getBoundingClientRect().right <= innerWidth + 0.5 }; });
      ok(shown.id !== "jp:577147" || (vis && vis.right && vis.h >= 24), `${w} px: the over-sales line takes two lines and stays inside: ` + JSON.stringify(vis));
      if (process.env.SHOTS) await page.screenshot({ path: `/tmp/mew-over-${w}.png`, clip: { x: 0, y: 0, width: w, height: 320 } });
    }
    // crowded and rising (Derek, 2026-12-21): the line leads with the price bids use, whole at 250 and 205 px, on two lines like the others
    for (const [by, rec, rx, want] of [
      ["crowded", { lo: 120, l3: 128.5, ss: [[131, 9], [135, 14], [260, 20]] }, /^⚠ \$129 crowd · TCG \$192/, "128.50"],
      ["rising", { lo: 260, ss: [[231, 2], [230, 5], [232, 8]] }, /^↑ \$231 rising · TCG \$192/, "231.00"]]) {
      await page.evaluate((r) => { const c = BY_ID.get("jp:577147"); if (!c) return; const nm = c.px.Holofoil.m, now = Date.now();
        LIVE[liveKey(577147, "Holofoil", "NM")] = { r: 192.33 / nm, m: 192.33, nm, src: "market", at: now, n: 9, lc: 12, lo: r.lo, l3: r.l3, sv: 60, ss: r.ss.map(([p, d]) => [p, now - d * 864e5]) };
        run("mew ex 205 165"); window.__phone.sizeNow(); }, rec);
      for (const w of [250, 205]) {
        await page.setViewportSize({ width: w, height: 600 }); await page.evaluate(() => { window.__phone.sizeNow(); window.__phone.dock(false); }); await page.waitForTimeout(700);
        const g = await page.evaluate(() => { const e = document.querySelector("#phonebar .pcomp"), b = document.querySelector('.condgrid .bd[data-cond="NM"]'); if (!e) return null;
          const t = e.firstChild, n = e.textContent.indexOf(" · "), r = document.createRange(); r.setStart(t, 0); r.setEnd(t, n > 0 ? n : t.length);
          const q = r.getBoundingClientRect(), x = e.getBoundingClientRect();
          return { t: e.textContent, over: e.classList.contains("over"), whole: q.right <= x.right + 0.5 && q.bottom <= x.bottom + 1, h: Math.round(x.height), mkt: b && b.dataset.mkt }; });
        ok(shown.id !== "jp:577147" || (g && rx.test(g.t) && g.over && g.whole && g.h >= 24 && g.mkt === want), `${w} px, ${by}: the line leads with the price bids use and shows it whole: ` + JSON.stringify(g));
        if (process.env.SHOTS) await page.screenshot({ path: `/tmp/mew-${by}-${w}.png`, clip: { x: 0, y: 0, width: w, height: 320 } });
      }
    }
    await page.setViewportSize({ width: 250, height: 600 }); await page.evaluate(() => window.__phone.sizeNow());
    await page.evaluate(() => { LIVE[liveKey(577147, "Holofoil", "NM")] = window.__mewKeep; setLang("en", true); });
    ok(errors.length === e0, "no page errors" + (errors.length > e0 ? ": " + errors.slice(e0).join(" | ") : ""));
  }

  console.log("5. links");
  const b5 = (await calls()).length;
  await page.evaluate(() => { const a = document.createElement("a"); a.href = "https://www.tcgplayer.com/product/42?Printing=Unlimited"; a.textContent = "x"; document.body.appendChild(a); a.click(); });
  await page.waitForTimeout(200);
  c = (await calls()).slice(b5);
  ok(c.some((x) => x.n === "open" && /tcgplayer\.com\/product\/42/.test(x.a[0])), "TCGplayer link -> Android.open");
  ok(page.url().startsWith(base), "page did not navigate");

  console.log("23. picture fingerprints (Derek, 2026-12-22: 95% under 2 seconds): one read, the model picks the printing, no second read");
  {
    const scan = async (name) => {
      await page.evaluate((name) => {
        window.__reads = 0;
        window.recogRead = (img, mk, key, onPartial) => { window.__reads++; return Promise.resolve({ read: { card_visible: true, name, number: "", total: "", language: "en", rarity: "", finish: "", set: "", confidence: 0.9, box: [300, 300, 700, 600] }, ms: 900, model: "claude-sonnet-5-5", cost: 0 }); };
      }, name);
      const l0 = (await calls()).length;
      await page.evaluate(() => window.__phone.readNow("bar")); await page.waitForTimeout(100);
      await page.evaluate(() => { const cv = document.createElement("canvas"); cv.width = 720; cv.height = 1560; const g = cv.getContext("2d"); const gr = g.createLinearGradient(0, 0, 720, 1560); gr.addColorStop(0, "#c33"); gr.addColorStop(1, "#36c"); g.fillStyle = gr; g.fillRect(0, 0, 720, 1560); g.fillStyle = "#ee3"; g.fillRect(200, 400, 300, 420);
        window.__phone.frame(window.__lastReq, cv.toDataURL("image/jpeg", 0.8), 720, 1560); });
      await page.waitForTimeout(2500);
      return { reads: await page.evaluate(() => window.__reads), logs: (await calls()).slice(l0).filter((x) => x.n === "log").map((x) => String(x.a[0])) };
    };
    // a name with several printings, all with a photo id
    const nm = await page.evaluate(() => { const by = {}; for (const c of CARDS) if ((c.game || "pkmn") === "pkmn" && !c.sealed && (c.lang || "en") === "en" && c.pid && /^[A-Z][a-z]+$/.test(c.n)) (by[c.n] = by[c.n] || []).push(c); return Object.keys(by).filter((n) => by[n].length >= 4 && by[n].length <= 30).sort()[0]; });
    const off = await scan(nm);
    ok(off.reads === 2 && !off.logs.some((l) => /"by":"fp"/.test(l)), `fast pick off: the scan runs as before, with the second read (${nm}: ${off.reads} reads)`);
    await page.evaluate(() => { localStorage.setItem("cardcomp_picmodel", "on"); return window.__phone.pmLoad(); });
    await page.waitForFunction(() => window.__phone.pm().on || window.__phone.pm().err, null, { timeout: 60000 });
    const pm = await page.evaluate(() => Object.assign(window.__phone.pm(), { n: PM.n, ms: PM.loadMs }));
    ok(pm.on && pm.n > 20000, `the model and ${pm.n} fingerprints load from recog/pic/ (${pm.ms} ms)` + (pm.err ? ": " + pm.err : ""));
    const on = await scan(nm);
    ok(on.reads === 1, "fast pick on: one read, no second read (" + on.reads + ")");
    ok(on.logs.some((l) => /"by":"fp"/.test(l)), "the picture pick came from the fingerprints: " + (on.logs.find((l) => /"by"/.test(l)) || on.logs.slice(-2).join(" | ")));
    const shown = await page.evaluate(() => ({ q: document.querySelector("#q").value, first: (document.querySelector("#results [data-id]") || { dataset: {} }).dataset.id || "" }));
    const pick = (/"pic":"([^"]+)"/.exec(on.logs.find((l) => /"by":"fp"/.test(l)) || "") || [])[1];
    ok(shown.first && shown.first === pick, `the fingerprints' pick is the first result: ${shown.first} (search "${shown.q}")`);
    const un = await page.evaluate(async () => { const cv = document.createElement("canvas"); cv.width = 200; cv.height = 280; cv.getContext("2d").fillRect(0, 0, 200, 280); const bmp = await createImageBitmap(cv);
      const a = await PM.rank(bmp, [100, 100, 900, 900], [{ id: "x", pid: 1 }]), b = await PM.rank(bmp, null, [{ id: "y", pid: PM.pidOf({ u: "https://tcgplayer-cdn.tcgplayer.com/product/" + CARDS.find((c) => c.pid && PM.has(c.pid)).pid + "_200w.jpg" }) }]);
      await PM.learn("1", cv); const c = await PM.rank(bmp, [100, 100, 900, 900], [{ id: "x", pid: 1 }]);
      return { a, b, c: c && c.v.top, kept: /"1"/.test(localStorage.getItem("cardcomp_fp_extra") || "") }; });
    ok(un.a === null && un.b === null, "a card with no fingerprint, or a read with no box: no answer (the old matcher takes the scan)");
    ok(un.c === "x" && un.kept, "a new card's fingerprint is learned from its photo and kept");
    await page.evaluate(() => { const r = JSON.parse(localStorage.getItem("cardcomp_fp_extra")); delete r.fp["1"]; localStorage.setItem("cardcomp_fp_extra", JSON.stringify(r)); window.__phone.setMode && 0; });
    // a pick that fails after the second read was skipped: the second read runs after all
    await page.evaluate(() => { window.__rank = PM.rank; PM.rank = async () => null; });
    const fb = await scan(nm);
    await page.evaluate(() => { PM.rank = window.__rank; });
    ok(fb.reads === 2 && !fb.logs.some((l) => /"by":"fp"/.test(l)), "the fingerprints give no answer: the second read and the old matcher run (" + fb.reads + " reads)");
    // the switch: a line under the results in the full view, in sight, tapped for real
    await page.evaluate(() => window.__phone.setMode("list")); await page.waitForTimeout(500);
    const sw = await page.evaluate(() => { const a = document.querySelector("#phonepm a.pmsw"); if (!a) return null; a.scrollIntoView({ block: "center" }); const b = a.getBoundingClientRect(), p = document.querySelector("#phonepm").getBoundingClientRect(), r = document.querySelector("#results").getBoundingClientRect();
      return { t: a.textContent, w: b.width, h: b.height, x: b.left + b.width / 2, y: b.top + b.height / 2, hit: document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === a, below: p.top >= r.bottom - 1 }; });
    ok(sw && sw.t === "on" && sw.w > 10 && sw.h >= 24 && sw.hit && sw.below, "full view: \"scan fast pick: on\" is in sight under the results: " + JSON.stringify(sw));
    if (process.env.PM_SHOT) await page.screenshot({ path: process.env.PM_SHOT });
    {   // "copy screen" (2027-01-01): the app's screen dump from the panel, since the notification's button captured the shade
      const d0 = (await calls()).filter((x) => x.n === "dump").length;
      const dm = await page.evaluate(() => { const a = document.querySelector("#phonepm a.pmdump"); if (!a) return null; a.scrollIntoView({ block: "center" }); const b = a.getBoundingClientRect(), r = document.querySelector("#results").getBoundingClientRect(); a.click(); return { h: b.height, below: b.top >= r.bottom - 1, t: a.textContent }; });
      const d1 = (await calls()).filter((x) => x.n === "dump").length;
      ok(dm && dm.h >= 24 && dm.below && d1 === d0 + 1 && /copied/.test(dm.t), "full view: \"copy screen\" sits under the results and asks the app for one dump: " + JSON.stringify(dm));
      const still = await page.evaluate(() => ({ t: (document.querySelector("#phonepm a.pmsw") || {}).textContent, ls: localStorage.getItem("cardcomp_picmodel") }));
      ok(still.t === "on" && still.ls !== "off", "and it leaves the scan fast pick switch alone");
      await page.evaluate(() => document.querySelector("#phonepm a.pmsw").scrollIntoView({ block: "center" }));
    }
    if (sw) await page.mouse.click(sw.x, sw.y); await page.waitForTimeout(300);
    const sw2 = await page.evaluate(() => ({ t: (document.querySelector("#phonepm a.pmsw") || {}).textContent || "", ls: localStorage.getItem("cardcomp_picmodel"), on: window.__phone.pm().on }));
    ok(sw2.t === "off" && sw2.ls === "off" && !sw2.on, "a tap turns it off: " + JSON.stringify(sw2));
    await page.evaluate(() => window.__phone.setMode("card")); await page.waitForTimeout(300);
    ok(await page.evaluate(() => getComputedStyle(document.querySelector("#phonepm")).display === "none"), "the small card never shows the switch");
    const off2 = await scan(nm);
    ok(off2.reads === 2, "off again: the second read is back (" + off2.reads + ")");
    await page.evaluate(() => { window.recogRead = window.__rr || window.recogRead; });
  }

  console.log("24. a weak first read takes a fresh picture by itself, once (Derek, 2026-12-29: garbage scans he rescans within a second)");
  {
    const run = async (reads, opt) => {
      opt = opt || {};
      await page.evaluate((reads) => { window.__seq = reads.slice(); window.__reads = 0; window.__auto = [];
        if (!window.__autoTap) { window.__autoTap = true; window.addEventListener("message", (e) => { if (e.data && e.data.type === "cardcomp-auto" && !e.data.partial && window.__auto) window.__auto.push(e.data); }); }
        window.recogRead = () => { window.__reads++; const r = window.__seq.shift() || {}; return Promise.resolve(r.error ? { error: r.error } : { read: Object.assign({ card_visible: true, name: "Pikachu", number: "58", total: "102", language: "en", rarity: "Common", finish: "", set: "Base", confidence: 0.95, box: [300, 300, 700, 600] }, r), ms: 900, model: "claude-sonnet-5-5", cost: 0 }); }; }, reads);
      const g0 = (await calls()).filter((x) => x.n === "grab").length;
      await page.evaluate((src) => window.__phone.readNow(src), opt.src || "bar"); await page.waitForTimeout(100);
      const frame = () => page.evaluate(() => window.__phone.frame(window.__lastReq, "data:image/jpeg;base64,", 720, 1560));
      await frame(); await page.waitForTimeout(400);
      const g1 = (await calls()).filter((x) => x.n === "grab").length;
      if (g1 > g0 + 1) { await frame(); await page.waitForTimeout(400); }
      await page.waitForTimeout(1200);
      return page.evaluate((g0) => ({ grabs: window.__calls.filter((x) => x.n === "grab").length - g0, reads: window.__reads, sent: window.__auto.map((m) => (m.read && m.read.name || "") + "|" + (m.read ? m.read.confidence : "") + "|" + (m.error || "")) }), g0);
    };
    const good = await run([{}]);
    ok(good.grabs === 1 && good.reads === 1 && good.sent.length === 1, "a sure read: one picture, one read, shown (" + JSON.stringify(good) + ")");
    const weak = await run([{ confidence: 0.4, name: "Bagon" }, { name: "Pikachu" }]);
    ok(weak.grabs === 2 && weak.reads === 2 && weak.sent.length === 1 && /^Pikachu\|0\.95/.test(weak.sent[0]), "an unsure read (40%): not shown, a fresh picture is taken and its answer shows (" + JSON.stringify(weak) + ")");
    const none = await run([{ card_visible: false, name: "" }, { card_visible: false, name: "" }]);
    ok(none.grabs === 2 && none.reads === 2 && none.sent.length === 1, "no card seen twice: one retake only, then the second answer stands (" + JSON.stringify(none) + ")");
    const err = await run([{ error: "timeout" }]);
    ok(err.grabs === 1 && err.reads === 1 && err.sent.length === 1 && /timeout/.test(err.sent[0]), "a failed read is shown as before, no retake (" + JSON.stringify(err) + ")");
    await page.evaluate(() => localStorage.setItem("cardcomp_retake", "off"));
    const off = await run([{ confidence: 0.4, name: "Bagon" }]);
    ok(off.grabs === 1 && off.sent.length === 1 && /^Bagon/.test(off.sent[0]), "switched off: the unsure read shows as before (" + JSON.stringify(off) + ")");
    await page.evaluate(() => localStorage.removeItem("cardcomp_retake"));
    const auto = await run([{ confidence: 0.4, name: "Bagon" }], { src: "auto" });
    ok(auto.grabs === 1 && auto.reads === 1, "an automatic read never takes a second picture (" + JSON.stringify(auto) + ")");
    const back = await run([{ confidence: 0.4, name: "Bagon" }, { card_visible: false, name: "" }]);
    ok(back.grabs === 2 && back.sent.length === 1 && /^Bagon\|0\.4/.test(back.sent[0]), "the second look sees no card: the first read's answer shows after all (" + JSON.stringify(back) + ")");
    const backErr = await run([{ confidence: 0.4, name: "Bagon" }, { error: "timeout" }]);
    ok(backErr.sent.length === 1 && /^Bagon/.test(backErr.sent[0]), "the second look fails: the first read's answer shows (" + JSON.stringify(backErr) + ")");
    // no second picture from the app: the first answer shows, as before
    await page.evaluate(() => { window.__g = window.Android.grab; let n = 0; window.Android.grab = function (req) { return ++n === 2 ? "error: no capture" : window.__g.call(this, req); }; });
    const noGrab = await run([{ confidence: 0.4, name: "Bagon" }]);
    await page.evaluate(() => { window.Android.grab = window.__g; });
    ok(noGrab.reads === 1 && noGrab.sent.length === 1 && /^Bagon/.test(noGrab.sent[0]) && (await page.evaluate(() => window.__phone.scanState())) !== "read", "no second picture: the first answer shows and the scan ends (" + JSON.stringify(noGrab) + ")");
    // the journal keeps both looks
    const jr24 = await page.evaluate(async () => { window.__puts.length = 0; window.__phone.journalNow(); await new Promise((r) => setTimeout(r, 300)); return window.__puts.length; });
    // his own tap always wins (Derek, 2026-12-29: "I don't want to limit my ability to manually rescan"): a tap right as the
    // second look starts, and one in the middle of its read, each take a new picture at once and the second look's answer is dropped
    for (const wait of [50, 500]) {
      const r = await page.evaluate(async (wait) => {
        const z = (ms) => new Promise((r) => setTimeout(r, ms)), grabs = () => window.__calls.filter((x) => x.n === "grab").length;
        window.__auto = []; window.__reads = 0; let n = 0;
        window.recogRead = () => { const k = ++n; window.__reads++; return new Promise((res) => setTimeout(() => res({ read: { card_visible: true, name: k === 1 ? "Bagon" : k === 2 ? "Squirtle" : "Pikachu", number: k === 3 ? "58" : "", total: "", language: "en", rarity: "", finish: "", set: "", confidence: k === 1 ? 0.4 : 0.95, box: [300, 300, 700, 600] }, ms: 300, model: "claude-sonnet-5-5", cost: 0 }), k === 2 ? 900 : 100)); };
        const fr = () => window.__phone.frame(window.__lastReq, "data:image/jpeg;base64,", 720, 1560);
        window.__phone.readNow("bar"); await z(100); fr(); await z(250);   // first read answered weak: the second look has asked for its picture
        const g1 = grabs(); if (wait === 500) { fr(); }                     // 500: the second look is reading when he taps
        await z(wait);
        window.__phone.readNow("bar"); await z(50); const g2 = grabs();      // his tap
        fr(); await z(1500);
        return { g1, g2, sent: window.__auto.map((m) => m.read && m.read.name), state: window.__phone.scanState() };
      }, wait);
      ok(r.g2 === r.g1 + 1 && r.sent.length === 1 && r.sent[0] === (wait === 50 ? "Squirtle" : "Pikachu") /* 50: the second look never read, so his scan is read number 2 */, `his tap ${wait} ms into the second look takes a new picture at once; only his scan's answer shows (${JSON.stringify(r)})`);
    }
    // a card he chose stays through the second look (the reviewer's case: it was dropped), with and without an early name
    await page.evaluate(() => { window.__phone.setMode("card"); if (window.__phone.find()) window.__phone.blur(); });
    const shown24 = () => page.evaluate(() => { const b = document.querySelector("#phonebar .pn b"); return b ? b.textContent.trim() : "picker"; });
    const alt24 = () => page.evaluate(() => { const a = document.querySelector("#phonealert .palt"); return a ? a.textContent.replace(/\s+/g, " ").trim() : ""; });
    for (const partial of [false, true]) {
      await page.evaluate(() => run("blastoise base set")); await page.waitForTimeout(600); await page.tap("#phonebar .pn"); await page.waitForTimeout(100);
      await page.evaluate((partial) => { window.__seq = [{ name: "Bagon", number: "", confidence: 0.4 }, { name: "Charizard", number: "4" }]; window.__reads = 0;
        window.recogRead = async (img, mk, key, onP) => { window.__reads++; const full = Object.assign({ card_visible: true, name: "Pikachu", number: "58", total: "102", language: "en", rarity: "Common", finish: "", set: "Base", confidence: 0.95, box: [300, 300, 700, 600] }, window.__seq.shift() || {});
          if (partial && onP) { await new Promise((z) => setTimeout(z, 150)); onP({ card_visible: true, name: full.name, language: "en", number: full.number, total: "", rarity: "", stamp: "", finish: "", set: "", confidence: null, item: "card", ptype: "" }, 150); await new Promise((z) => setTimeout(z, 300)); }
          return { read: full, ms: 900, model: "claude-sonnet-5-5", cost: 0 }; }; }, partial);
      const fr = () => page.evaluate(() => window.__phone.frame(window.__lastReq, "data:image/jpeg;base64,", 720, 1560));
      await page.evaluate(() => window.__phone.readNow("bar")); await page.waitForTimeout(100); await fr(); await page.waitForTimeout(partial ? 800 : 300);
      const mid = { shown: await shown24(), alt: await alt24(), dim: await page.evaluate(() => document.querySelector("#phonecard").classList.contains("reading")) };
      await fr(); await page.waitForTimeout(2500);
      const end = { shown: await shown24(), alt: await alt24(), reads: await page.evaluate(() => window.__reads) };
      ok(end.reads === 2 && /blastoise/i.test(mid.shown) && !mid.dim && !/bagon/i.test(mid.alt) && /blastoise/i.test(end.shown) && /charizard/i.test(end.alt) && /use it/.test(end.alt),
        `a card he chose stays, undimmed, through the second look; its answer is offered under it${partial ? " (early name shown)" : ""} (${JSON.stringify([mid, end])})`);
    }
    // the first read's early name filled the list; the second look must not grey it out or block a tap on it
    // (Derek, 2027-01-02: "the first result is the correct one but it's still doing some processing so it's grayed out")
    {
      await page.evaluate(() => { if (window.__phone.find()) window.__phone.blur(); window.__phone.setMode("card"); });
      await page.evaluate(() => { window.__seq = [{ name: "Blastoise", number: "", confidence: 0.4 }, { name: "Blastoise", number: "2", total: "102" }]; window.__reads = 0;
        window.recogRead = async (img, mk, key, onP) => { window.__reads++; const full = Object.assign({ card_visible: true, name: "Pikachu", number: "58", total: "102", language: "en", rarity: "Holo Rare", finish: "", set: "Base", confidence: 0.95, box: [300, 300, 700, 600] }, window.__seq.shift() || {});
          if (onP) { await new Promise((z) => setTimeout(z, 150)); onP({ card_visible: true, name: full.name, language: "en", number: full.number, total: "", rarity: "", stamp: "", finish: "", set: "", confidence: null, item: "card", ptype: "" }, 150); await new Promise((z) => setTimeout(z, 300)); }
          return { read: full, ms: 900, model: "claude-sonnet-5-5", cost: 0 }; }; });
      const fr = () => page.evaluate(() => window.__phone.frame(window.__lastReq, "data:image/jpeg;base64,", 720, 1560));
      const st = () => page.evaluate(() => { const pc = document.querySelector("#phonecard"); return { reading: pc.classList.contains("reading"), partial: pc.classList.contains("partial"), op: getComputedStyle(document.querySelector("#phonebar")).opacity, n: document.querySelectorAll("#results .card").length, name: (document.querySelector("#results .card .nm, #results .card b") || {}).textContent || "", state: window.__phone.scanState() }; });
      await page.evaluate(() => window.__phone.readNow("bar")); await page.waitForTimeout(100);
      const g0 = (await calls()).filter((x) => x.n === "grab").length;
      await fr(); await page.waitForTimeout(900);   // first read answered weak: the second look has asked for its picture
      const mid = await st(), g1 = (await calls()).filter((x) => x.n === "grab").length;
      const tile = await page.$("#phonebar .pki, #phonebar .pb, #phonebar .pn");
      const before = await page.evaluate(() => document.querySelector("#phonebar").innerHTML.length);
      if (tile) await tile.tap(); await page.waitForTimeout(200);
      const shook = await page.evaluate(() => document.querySelector("#phonecard").classList.contains("shake") || (document.querySelector("#phonecard").parentNode.classList || { contains: () => false }).contains("shake") || !!document.querySelector(".shake"));
      await fr(); await page.waitForTimeout(2500);
      const end = await st();
      ok(g1 === g0 + 1 && mid.n > 0 && mid.op === "1" && mid.state === "check" && !shook && end.state !== "read" && await page.evaluate(() => window.__reads) === 2,
        "the second look after an early name: the list is lit (not greyed), a tap on it is not refused, and both reads ran: " + JSON.stringify([mid, shook, end]));
      // an older card's list with no early name from this scan stays dimmed through the second look
      await page.evaluate(() => { window.__seq = [{ card_visible: false, name: "", confidence: 0 }, { name: "Pikachu" }]; window.__reads = 0;
        window.recogRead = async () => { window.__reads++; return { read: Object.assign({ card_visible: true, name: "Pikachu", number: "58", total: "102", language: "en", rarity: "Common", finish: "", set: "Base", confidence: 0.95, box: [300, 300, 700, 600] }, window.__seq.shift() || {}), ms: 900, model: "claude-sonnet-5-5", cost: 0 }; }; });
      await page.evaluate(() => window.__phone.readNow("bar")); await page.waitForTimeout(100); await fr(); await page.waitForTimeout(500);
      const old = await st();
      await fr(); await page.waitForTimeout(2000);
      ok(old.state === "read" && old.op !== "1", "no early name (the list is the last card's): it stays dimmed through the second look: " + JSON.stringify(old));
    }
    await page.evaluate(() => { window.recogRead = window.__rr || window.recogRead; window.__auto = null; });
  }

  // 25. ▸ next room (Derek, 2027-01-01): the app's list tiles -> the count on ▸ -> his tap opens the best one; app API 12
  {
    const r = await page.evaluate(async () => {
      const z = (ms) => new Promise((r) => setTimeout(r, ms)), id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
      const btn = [], opened = [], toasts = [], t0 = window.Android.toast, now0 = Date.now; let skew = 0; Date.now = () => now0() + skew;
      localStorage.removeItem("cardcomp_next_rooms"); localStorage.removeItem("cardcomp_live_seen"); VISITS.clear(); LAST_TAP = null;
      window.Android.toast = (t) => toasts.push(t); window.Android.nextBtn = (n) => btn.push(n); window.Android.openShow = (x) => opened.push(x);
      const T = (n, v) => ({ id: id(n), host: "room" + n, v: [String(v)], x: ["$1 SINGLES", "Pokémon Cards", "•", "$1 Starts"] });
      window.Android.api = () => 11; window.__phone.list([T(1, 20)]); const old = [btn.length, window.__phone.next()];
      window.Android.api = () => 12; window.__phone.list([T(1, 20), T(2, 3), T(3, 30)]); window.__phone.list([T(1, 20)]);
      const b1 = btn.slice();
      const X = (t, l, y, r, b, c) => ({ t, l, y, r, b, c: c || 0 }), live = (extra) => window.__phone.screen([X("roomhere", 158, 95, 370, 142), X("5.0", 208, 168, 256, 213), X("57", 873, 145, 911, 184), X("$1 Start Singles #9", 259, 1920, 677, 1973), X("New • Card", 259, 1990, 447, 2030), X("$0.78 Shipping + Taxes", 259, 2050, 650, 2095), X("$5", 983, 1920, 1035, 1973), X("00:05", 936, 1990, 1035, 2035), X("Bid $6", 590, 2160, 740, 2210, 1)].concat(extra), 1080, 2340);
      live([X("Max bid added: $9", 130, 2160, 400, 2210, 1)]); skew += 1500; live([X("Max bid added: $9", 130, 2160, 400, 2210, 1)]); await z(50);
      const g1 = window.__phone.next(), warn = toasts.slice(-1)[0]; skew += 150; const fast = window.__phone.next(); skew += 2000; const g2 = window.__phone.next();
      const dbl = window.__phone.next(); skew += 20000;
      LAST_TAP = { id: "x", at: Date.now() }; const busy = [window.__phone.next(), toasts.slice(-1)[0]]; LAST_TAP = null;
      const g3 = window.__phone.next(); skew += 2000; const g4 = window.__phone.next(); skew += 2000; const g5 = window.__phone.next(), none = toasts.slice(-1)[0];
      Date.now = now0; window.Android.toast = t0; delete window.Android.api; delete window.Android.nextBtn; delete window.Android.openShow; localStorage.removeItem("cardcomp_next_rooms");
      return { old, b1, fast, g1, warn, g2, dbl, busy, g3, g4, g5, none, opened, last: btn.slice(-1)[0], toasts };
    });
    const n = (x) => +String(x || "").slice(-3) || 0;
    ok(r.old[0] === 0 && r.old[1] === "" && r.b1.join() === "3", `▸ only with app API 12; it shows the rooms left and is redrawn only when that changes (${JSON.stringify(r.b1)})`);
    ok(r.g1 === "" && r.fast === "" && /tap ▸ again/.test(r.warn) && n(r.g2) === 3 && r.dbl === "", `with a max on the running lot the first tap only asks, the second leaves for the best room; a double tap opens one (${r.warn} / ${r.toasts[1]})`);
    ok(r.busy[0] === "" && /going in/.test(r.busy[1]), `never leaves while a bid is going in (${r.busy[1]})`);
    ok(n(r.g3) === 1 && n(r.g4) === 2 && r.g5 === "" && /scroll Whatnot/.test(r.none) && r.opened.length === 3 && r.last === 0, `each tap a new room, none twice; then it says to scroll the list (${r.opened.map(n)})`);
  }

  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  console.log("25. pre-bid on the phone (Derek, 2027-01-02: not \"some text at the bottom\"): between lots the bid buttons themselves are the pre-bid buttons");
  {
    const stat = () => page.evaluate(() => { const st = document.querySelector("#phonestat"); return { t: st.textContent, ok: !!st.querySelector(".okn"), bad: !!st.querySelector(".bad") }; });
    const nOf = async (n) => (await calls()).filter((x) => x.n === n);
    const tap = (amt) => page.evaluate((a) => { window.postMessage({ type: "cardcomp-bid", amount: a, name: "Made Up Card" }, location.origin); return new Promise((res) => setTimeout(res, 120)); }, amt);
    const look = () => page.evaluate(() => {
      const pc = document.querySelector("#phonecard"), bs = [...document.querySelectorAll("#phonebar .pb")].filter((b) => b.clientWidth > 0);
      const rib = bs.map((b) => { const e = b.querySelector("em"); if (!e) return ""; const cs = getComputedStyle(e, "::after"); if (!/PRE/.test(cs.content)) return "";
        const g = document.createElement("canvas").getContext("2d"); g.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily; const txt = (e.dataset.pb || "") + (/PRE-BID/.test(cs.content) ? " PRE-BID" : " PRE");
        return g.measureText(txt).width + txt.length * (parseFloat(cs.letterSpacing) || 0) <= b.clientWidth - 2 ? "PRE" : "CUT " + txt; }).filter((c) => c === "PRE").length;
      const geo = () => bs.map((b) => [b, ...b.children].map((c) => { const r = c.getBoundingClientRect(); return (c.tagName === "EM" ? [r.top, r.height] : [r.left, r.top, r.width, r.height]).map((v) => Math.round(v * 10) / 10).join(","); }).join("/")).join(" | ") + " h" + pc.getBoundingClientRect().height;
      const g1 = geo(); let same = true, diff = ""; if (pc.classList.contains("pre")) { pc.classList.remove("pre"); const g2 = geo(); same = g2 === g1; pc.classList.add("pre"); if (!same) { const A1 = g1.split(" | "), A2 = g2.split(" | "); diff = A1.map((x, i) => x === A2[i] ? "" : i + ": " + x + " != " + A2[i]).filter(Boolean).slice(0, 2).join(" ;; "); } }
      const over = bs.map((b) => { const e = b.querySelector("em"); return e && e.scrollWidth > e.clientWidth ? e.textContent + " " + e.scrollWidth + "/" + e.clientWidth : ""; }).filter(Boolean).join(",");
      return { nb: bs.filter((b) => !b.classList.contains("wait")).length, same, diff, over, dbg: bs.slice(0, 2).map((b) => { const e = b.querySelector("em"); return b.className + ":" + (e ? e.scrollWidth + "/" + e.clientWidth + getComputedStyle(e, "::after").content : "no em"); }).join(" ; "), pre: pc.classList.contains("pre"), n: bs.length, rib, rects: bs.map((b) => { const r = b.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(","); }).join(" | "),
        txt: bs.map((b) => [...b.children].map((c) => { const r = c.getBoundingClientRect(), br = b.getBoundingClientRect(); return r.height > 0 && (r.top < br.top - 0.5 || r.bottom > br.bottom + 0.5) ? "OUT" : ""; }).join("")).join(""),
        h: pc.getBoundingClientRect().height, flash: (document.querySelector("#phonebar .pb.fl b") || {}).textContent || "", flbad: !!document.querySelector("#phonebar .pb.fl.bad"),
        top: bs.map((b) => { const e = b.querySelector("em"); return e ? Math.round(e.getBoundingClientRect().top - b.getBoundingClientRect().top) : -1; })[0] };
    });
    await page.evaluate(() => { if (window.__phone.find()) window.__phone.blur(); window.__phone.setMode("card"); });
    await page.evaluate(() => run("blastoise base set")); await page.waitForTimeout(600); await page.tap("#phonebar .pn"); await page.waitForTimeout(300);
    await feed(live(300, 2, "00:08", "someone_else", 3)); await page.waitForTimeout(300);
    const l0 = await look();
    const b0 = (await nOf("bid")).length;
    await tap("12");
    ok(!l0.pre && l0.rib === 0 && l0.n >= 4 && (await nOf("bid")).length === b0 + 1 && (await nOf("prebid")).length === 0, "while the lot runs: plain bid buttons, and a tap goes to the Custom box as always");
    await page.waitForTimeout(2700);
    await feed(sold(300, 9, "someone_else"));
    const l1 = await look();
    await tap("12");
    ok(!l1.pre && (await nOf("bid")).length === b0 + 2 && (await nOf("prebid")).length === 0, "the first moment after the lot ends is still a normal bid tap: a finger already on its way never starts a pre-bid");
    await page.waitForTimeout(3000);
    const l2 = await look();
    ok(l2.pre && l2.rib === l2.nb && l2.nb >= 4 && l2.n === l0.n, "then every bid button wears the PRE-BID ribbon: " + JSON.stringify({ pre: l2.pre, rib: l2.rib, n: l2.n, dbg: l2.dbg }));
    ok(l2.same && l2.rects === l0.rects && !l2.txt, "the ribbon is the condition label itself: no button, no line inside a button and no part of the panel moves or changes size with it: " + JSON.stringify({ same: l2.same, out: l2.txt, diff: l2.diff }));
    await tap("12");
    const c1 = await nOf("prebid");
    await tap("12");
    ok(c1.length === 1 && c1[0].a[0] === "Card on screen #300" && c1[0].a[1] === "domvault_card" && c1[0].a[2] === "12" && (await nOf("bid")).length === b0 + 2, "one tap on a bid button asks the app for a pre-bid once, with the lot's own title, its seller and the amount, and not for a Custom bid: " + JSON.stringify(c1));
    ok((await nOf("prebid")).length === 1 && /opening the pre-bid box/.test((await stat()).t), "a second tap while the box opens sends nothing");
    await page.evaluate(() => window.__phone.prebidAck({ ok: true, name: "Card on screen", amount: 12, qty: 328 })); await page.waitForTimeout(200);
    const o2 = await stat(), l3 = await look();
    ok(o2.ok && /^\$12 in the box · check, then Submit/.test(o2.t) && /in box/.test(l3.flash) && !l3.flbad && l3.rects === l0.rects, "the button turns green \"in box ✓\" and the line says the amount is in the box and Submit is his: " + JSON.stringify([o2, l3.flash]));
    await page.evaluate(() => window.__phone.prebidAck({ ok: false, why: "more than one listing with this name" })); await page.waitForTimeout(200);
    const o3 = await stat(), l4 = await look();
    ok(o3.bad && /^Nothing entered: more than one listing/.test(o3.t) && /not entered/.test(l4.flash) && l4.flbad, "a refusal: the button turns red \"not entered\" and the line leads with \"Nothing entered\", then the reason: " + JSON.stringify([o3, l4.flash]));
    await page.evaluate(() => window.__phone.prebidAck({ ok: false, why: "the box changed while the amount went in", left: true })); await page.waitForTimeout(200);
    const o3b = await stat();
    const w1 = await page.evaluate(() => (document.querySelector("#phonealert") || {}).textContent || "");
    await page.evaluate(() => window.__phone.bidAck({ ok: true })); await page.waitForTimeout(150);
    const w2 = await page.evaluate(() => (document.querySelector("#phonealert") || {}).textContent || "");
    ok(o3b.bad && /^CHECK THE BOX: \$12 may be in it/.test(o3b.t) && !/Nothing entered/.test(o3b.t) && /CHECK THE PRE-BID BOX/.test(w1) && /\$12/.test(w1) && /CHECK THE PRE-BID BOX/.test(w2), "an amount that may be left in the box is never called \"Nothing entered\": big red alert, which a later Custom answer does not clear: " + w1);
    await page.evaluate(() => window.__phone.prebidAck({ ok: false, why: "the open box is for another listing", open: true })); await page.waitForTimeout(150);
    const w3 = await page.evaluate(() => (document.querySelector("#phonealert") || {}).textContent || "");
    ok(/CLOSE THE PRE-BID BOX/.test(w3) && /Nothing entered/.test(w3), "a box that opened for another listing: the alert says to close it: " + w3);
    await page.evaluate(() => { const a = document.querySelector("#phonestat"); (a.firstElementChild || a).click(); }); await page.waitForTimeout(150);
    ok(await page.evaluate(() => !document.body.classList.contains("ph-list")), "a tap on a finished pre-bid line does not change the view");
    // the next lot starts: plain bid buttons again, and a tap is a Custom bid
    await feed(live(301, 1, "00:15", "", 2)); await page.waitForTimeout(300);
    const l5 = await look(), b1 = (await nOf("bid")).length;
    await tap("15");
    ok(!l5.pre && l5.rib === 0 && (await nOf("bid")).length === b1 + 1 && (await nOf("prebid")).length === 1, "the next lot has started: the ribbon is gone and a tap is a Custom bid again");
    // another seller's stream in front (he swiped): no pre-bid buttons for the first seller's lot
    await page.waitForTimeout(2700); await feed(sold(301, 4, "someone_else")); await page.waitForTimeout(3000);
    ok((await look()).pre, "the second lot is over: pre-bid buttons again");
    await feed(sold(301, 4, "someone_else").map((x) => x.t === "domvault_card" ? Object.assign({}, x, { t: "other_seller9" }) : x)); await page.waitForTimeout(400);
    await page.evaluate(() => window.__phone.paintNow()); const l6 = await look(), b2 = (await nOf("bid")).length;
    await tap("15");
    ok(!l6.pre && (await nOf("prebid")).length === 1 && (await nOf("bid")).length === b2 + 1, "another seller's stream in front: no pre-bid buttons, nothing is sent as a pre-bid");
    await feed(sold(301, 4, "someone_else")); await page.waitForTimeout(400); await page.evaluate(() => window.__phone.paintNow());
    ok((await look()).pre, "back on the lot's own seller: pre-bid buttons");
    // a lot that ended long ago: the card on screen is likely another one by now
    await page.evaluate(() => { window.__now = Date.now; const t0 = Date.now(); Date.now = () => t0 + 100e3; window.__phone.paintNow(); });
    const l7 = await look(); await tap("12");
    const stale = (await nOf("prebid")).length;
    await page.evaluate(() => { Date.now = window.__now; window.__phone.paintNow(); });
    ok(!l7.pre && stale === 1, "100 s after the lot ended: plain buttons, no pre-bid");
    // an app without the pre-bid call (older APK)
    await page.evaluate(() => { window.__pb = window.Android.prebid; delete window.Android.prebid; window.__phone.paintNow(); });
    const l8 = await look(); await tap("12");
    ok(!l8.pre && (await nOf("prebid")).length === 1, "an older app without the pre-bid call: plain buttons");
    await page.evaluate(() => { window.Android.prebid = window.__pb; window.__phone.paintNow(); });
    // narrow panels: same buttons with and without the ribbon, and the result lines lead uncut
    await page.waitForTimeout(2800);   // the "copied ✓" flash of the last tap is over
    for (const w of [250, 205]) {
      await page.setViewportSize({ width: w, height: 600 }); await page.evaluate(() => { window.__phone.sizeNow(); window.__phone.paintNow(); }); await page.waitForTimeout(250);
      const on = await look();
      await page.evaluate(() => { window.__now = Date.now; const t0 = Date.now(); Date.now = () => t0 + 100e3; window.__phone.paintNow(); });
      const off = await look();
      await page.evaluate(() => { Date.now = window.__now; window.__phone.paintNow(); });
      const lead = (n) => page.evaluate((n) => {
        const st = document.querySelector("#phonestat"), tw = document.createTreeWalker(st, NodeFilter.SHOW_TEXT), t = tw.nextNode();
        if (!t || t.data.length < n) return { fits: false, t: st.textContent };
        const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, n);
        return { fits: r.getBoundingClientRect().right <= st.getBoundingClientRect().right + 0.5 && st.getBoundingClientRect().height < 24, t: st.textContent };
      }, n);
      await page.evaluate(() => window.__phone.prebidAck({ ok: true, name: "Card on screen", amount: 1250, qty: 328 })); await page.waitForTimeout(150);
      const f1 = await lead("$1250 in the box · check".length);
      await page.evaluate(() => window.__phone.prebidAck({ ok: false, why: "more than one listing with this name" })); await page.waitForTimeout(150);
      const f2 = await lead("Nothing entered".length);
      await page.evaluate(() => window.__phone.prebidAck({ ok: false, why: "the box changed while the amount went in", left: true })); await page.waitForTimeout(150);
      const f3 = await lead("CHECK THE BOX".length);
      ok(on.pre && !off.pre && on.rib === on.nb && on.nb >= 4 && on.same && !on.txt, w + " px: the ribbon is on every button, uncut, and nothing is anywhere else than without it: " + JSON.stringify({ n: on.n, rib: on.rib, same: on.same, out: on.txt, diff: on.diff, over: on.over }));
      ok(f1.fits && f2.fits && f3.fits, w + " px: \"$1250 in the box · check\", \"Nothing entered\" and \"CHECK THE BOX\" show uncut, on one row: " + JSON.stringify([f1, f2, f3]));
      await page.waitForTimeout(6200);
    }
    await page.setViewportSize({ width: 360, height: 240 }); await page.evaluate(() => window.__phone.sizeNow()); await page.waitForTimeout(150);
  }

  await browser.close(); srv.close();
  console.log(fails ? `\n${fails} FAILED` : "\nall ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

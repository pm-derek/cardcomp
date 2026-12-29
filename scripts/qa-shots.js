#!/usr/bin/env node
// Screenshots for the QA review (docs/qa-review.md): the real app at phone and desktop sizes, the states named in
// docs/feature-map.md, made-up lot data only (no network, no keys, no business data).
//   node scripts/qa-shots.js                 -> PNGs in $QA_OUT (default /tmp/qa-shots) + shots.md (what each shows)
//   QA_CARD="ditto delta species 63" node scripts/qa-shots.js     (search shown, default "charizard base set")
// Run it on main and on the pull request's branch and compare the two sets; the reviewer attaches the PR's set.
// Not a check (nothing fails here): the checks are scripts/*-check.js. Needs playwright (preinstalled in the cloud session).
const fs = require("fs"), path = require("path"), http = require("http");
let chromium; try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const ROOT = path.resolve(__dirname, "..");
const OUT = process.env.QA_OUT || "/tmp/qa-shots";
const CARD = process.env.QA_CARD || "charizard base set";
fs.mkdirSync(OUT, { recursive: true });
// made-up "sold before" counts (index.html soldTag) for the searched card's likely products, so the tag is in the pictures
const SOLD = (() => { try { const j = JSON.parse(fs.readFileSync(path.join(ROOT, "data.json"), "utf8")), rows = []; for (const c of j.cards || []) if (c.n.toLowerCase().includes(CARD.split(" ")[0])) for (const k in c.px || {}) rows.push([String(c.px[k].p || c.pid), k.replace(/^(Shadowless|Master Ball|Pok[eé] Ball) /, ""), 2, "2026-12-20"]); return JSON.stringify({ since: "2026-10-18", rows }); } catch (_) { return "null"; } })();
const seed = (ctx) => ctx.addInitScript((s) => { try { localStorage.setItem("cardcomp_sold", s); } catch (_) {} }, SOLD);

function serve(dir) {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    const p = path.join(dir, u.replace(/^\/+/, "") || "index.html");
    if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    const ct = p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8";
    res.writeHead(200, { "content-type": ct }); fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, base: "http://127.0.0.1:" + srv.address().port })));
}
const CARD_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="245" height="342"><rect width="245" height="342" rx="12" fill="#f0c419"/><rect x="14" y="40" width="217" height="140" fill="#e25822"/><text x="20" y="28" font-size="18" font-family="sans-serif">card picture</text></svg>';
const route = (page) => page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) =>
  /tcgplayer-cdn|pokemontcg\.io/.test(r.request().url()) ? r.fulfill({ status: 200, contentType: "image/svg+xml", body: CARD_SVG }) : r.abort());

const shots = [];
async function shot(page, file, what, feature) {
  await page.screenshot({ path: path.join(OUT, file) });
  shots.push({ file, what, feature });
  console.log("  " + file + "  " + what);
}

(async () => {
  const { srv, base } = await serve(ROOT);
  const browser = await chromium.launch();
  const errors = [];

  // ---------- phone overlay: the page as the Android app loads it, the Android side stubbed
  const pctx = await browser.newContext({ viewport: { width: 250, height: 600 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }); await seed(pctx);
  const page = await pctx.newPage(); page.on("pageerror", (e) => errors.push("phone: " + e.message));
  await route(page);
  await page.addInitScript(() => {
    const noop = () => {};
    window.Android = {
      cfg: () => JSON.stringify({ ver: "0.1.0", build: "qa", model: "sonnet", mode: "manual", hasKey: false, hasToken: false, reader: true, capture: true, w: 1080, h: 2340 }),
      key: () => "", setCfg: noop, grab: () => "ok", reading: noop, scan: noop, bid: () => JSON.stringify({ ok: false, why: "copied" }), open: noop, focus: noop,
      layout: noop, size: (h) => { window.__h = h; }, collapse: noop, toast: noop, log: noop, dump: noop, copy: noop, img: noop,
      bundled: () => window.__BUNDLE, asset: () => "", http: (req) => setTimeout(() => window.__phone.http(req, 0, ""), 20), bundledVer: () => window.__BUNDLE_VER,
    };
  });
  await page.goto(base + "/");
  await page.waitForFunction(() => typeof CARDS !== "undefined" && CARDS.length > 1000, null, { timeout: 60000 });
  const kt = fs.readFileSync(path.join(ROOT, "android/app/src/main/java/io/github/pmderek/cardcomp/OverlayService.kt"), "utf8");
  const LOADER = /val LOADER = """([\s\S]*?)"""/.exec(kt)[1].replace("$NATIVE_API", /NATIVE_API = (\d+)/.exec(kt)[1]);
  const bundle = ["extension/recog/recog-read.js", "extension/recog/imgmatch.js", "phone/bridge.js"].map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n;\n");
  await page.evaluate(([b, v]) => { window.__BUNDLE = b; window.__BUNDLE_VER = v; }, [bundle, /const VER = "([0-9.]+)"/.exec(bundle)[1]]);
  await page.evaluate(LOADER);
  await page.waitForFunction(() => !!window.__phone, null, { timeout: 10000 });
  const show = async (q) => { await page.setViewportSize({ width: 250, height: 600 });
    await page.evaluate((qq) => { window.__phone.setMode("card"); window.__phone.room(0); document.querySelector("#q").value = qq; run(qq); }, q); await page.waitForTimeout(900); };
  const fitTo = async (w, room) => { await page.setViewportSize({ width: w, height: 600 });
    const full = await page.evaluate(() => { window.__phone.sizeNow(); return window.__h || 200; });
    const h = room || full; await page.setViewportSize({ width: w, height: Math.max(h, 40) }); await page.evaluate((r) => window.__phone.room(r), room || 0); await page.waitForTimeout(300); return full; };

  console.log("phone (" + CARD + ")");
  await show(CARD);
  const full = await fitTo(250, 0);
  await shot(page, "phone-card.png", `small card, 250 px wide, its own height (${full} px): every part`, "P1-P9");
  for (const room of [Math.round(full * 0.7), 95, 60, 48]) {
    await fitTo(250, room);
    await shot(page, `phone-shrunk-${room}.png`, `small card dragged to ${room} px tall (level ${await page.evaluate(() => window.__phone.level())})`, "P10 shrink order; P3 printing chips always");
  }
  await fitTo(205, 0); await shot(page, "phone-narrow-205.png", "small card at 205 px wide (narrow)", "P10");
  await show("ditto delta species 63"); await fitTo(250, 48);
  await shot(page, "phone-ditto-48.png", "Ditto 63 Delta Species at the smallest panel (48 px): are normal and reverse holo both there?", "P3");
  await show(CARD);
  await page.setViewportSize({ width: 380, height: 700 }); await page.evaluate(() => { window.Android.api = () => 9; window.__phone.dock(true); }); await page.waitForTimeout(500);
  await page.setViewportSize({ width: 380, height: Math.max(await page.evaluate(() => { window.__phone.sizeNow(); return window.__h || 300; }), 100) }); await page.waitForTimeout(200);
  await shot(page, "phone-docked.png", "docked full width (380 px): bigger picture, lot line", "P11");
  await page.evaluate(() => window.__phone.dock(false));
  await page.setViewportSize({ width: 360, height: 720 }); await page.evaluate(() => window.__phone.setMode("list")); await page.waitForTimeout(500);
  await shot(page, "phone-full-view.png", "full view (🔍 / the list): results and the open card", "P13");

  // ---------- desktop: the web app as the side panel and a wide window (no extension)
  for (const [w, label] of [[1280, "wide window"], [660, "side panel"]]) {
    const dctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 2 }); await seed(dctx);
    const d = await dctx.newPage(); d.on("pageerror", (e) => errors.push("desktop: " + e.message));
    await route(d);
    await d.goto(base + "/");
    await d.waitForFunction(() => typeof CARDS !== "undefined" && CARDS.length > 1000, null, { timeout: 60000 });
    await d.evaluate((q) => { const i = document.querySelector("#q"); i.value = q; run(q); }, CARD); await d.waitForTimeout(800);
    await shot(d, `desktop-${w}-results.png`, `${label} (${w} px): search results`, "D1-D3");
    await d.evaluate(() => { const c = document.querySelector("#results .card .row"); if (c) c.click(); }); await d.waitForTimeout(1500); await d.evaluate(() => window.scrollTo(0, 0));
    await shot(d, `desktop-${w}-open-card.png`, `${label} (${w} px): the first result opened (bid table, condition grid, printing chips)`, "D4-D8");
    await dctx.close();
  }

  fs.writeFileSync(path.join(OUT, "shots.md"), `# QA shots (${new Date().toISOString().slice(0, 16)}Z, search "${CARD}")\n\n| file | what it shows | feature map |\n|---|---|---|\n` +
    shots.map((s) => `| ${s.file} | ${s.what} | ${s.feature} |`).join("\n") + (errors.length ? `\n\nPage errors:\n${errors.map((e) => "- " + e).join("\n")}\n` : "\n\nNo page errors.\n"));
  console.log(`${shots.length} shots in ${OUT}` + (errors.length ? `; page errors: ${errors.join(" | ")}` : "; no page errors"));
  await browser.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });

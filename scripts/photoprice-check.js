// CN / KR prices page (extension/pricing/photo.*) end to end against a made-up Seller Portal in headless Chromium: made-up cards and
// prices, no network. Run: node scripts/photoprice-check.js (needs playwright and jquery 1.x; checks.yml installs them).
const assert = require("assert"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const EXT = path.join(__dirname, "..", "extension", "pricing"), PC = require(path.join(EXT, "photo-core.js")), PU = require(path.join(EXT, "update-core.js"));
const need = (m) => { try { return require.resolve(m); } catch (_) { return require.resolve(m, { paths: [process.cwd(), "/tmp/pu/nm"] }); } };
const JQ = fs.readFileSync(path.join(path.dirname(need("jquery/package.json")), "dist", "jquery.min.js"), "utf8");
const ORIGIN = "https://cardcomp.test", CORS = { "access-control-allow-origin": ORIGIN, "access-control-allow-credentials": "true" };
let n = 0; const ok = (m) => { n++; console.log("  ok " + m); };

const L = (id, name, title, price, qty, cat) => ({ id, name, title, price, qty, cat: cat || 3 });
const START = () => [L(1, "Alpha ex", "**CHINESE** NM Alpha ex", 50, 3), L(2, "Beta ex", "**CHINESE** NM Beta ex", 20, 1, 85), L(3, "Gamma", "**KOREAN** NM Gamma", 10, 2),
  L(4, "Delta", "**CHINESE** LP Delta", 100, 1), L(5, "Slabby", "PSA 10 CHINESE Slabby", 300, 1), L(6, "Error card", "MISCUT Epsilon", 80, 1), L(7, "Zeta", "**CHINESE** NM Zeta", 12, 1), L(8, "Sold out", "**CHINESE** NM Eta", 9, 0)];
const row = (id, from, to, kind, why) => ({ id: "C-" + id, from, to, kind, why: why || [], base: "made-up reason" });
const PRICES = (o) => Object.assign({ v: 1, readAt: new Date(Date.now() - 3600e3).toISOString(), rows: [row(1, 50, 41.99, "price"), row(2, 20, 17.5, "price"), row(3, 10, 8.99, "price"), row(4, 100, 55, "review", ["only 1 other seller"])] }, o || {});
let M;
const csv = () => [PU.PU_HEAD].concat(M.live.map((l) => ["C-" + l.id, "Pokemon", "Set, one", l.name, l.title, "1/1", "Rare", "Near Mint", "", "", "", "", String(l.qty), "", l.price.toFixed(2), l.photo || ""])).map((r) => r.map((c) => (/[",]/.test(c) ? '"' + c + '"' : c)).join(",")).join("\r\n");
const PAGE = `<!doctype html><script src="/mock/jquery.js"></script><script>window.config = { "pricing-settings": { type: "Pricing", isSecondChannelEnabled: false,
  searchParams: { searchValue: "my search", categoryId: "3", selectedLanguage: 0, setNameId: 0, onlyMyPrices: false, listingType: 0, stockType: 0, selectedConditions: [0], selectedPrintings: [0], selectedRarities: [0] } } };</script>`;
async function portal(route) {
  const rq = route.request(), p = new URL(rq.url()).pathname.toLowerCase(), json = (o) => route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify(o) });
  if (rq.method() === "GET") {
    if (p === "/admin/pricing/downloadmyexportcsv") return route.fulfill({ status: 200, contentType: "text/csv", headers: CORS, body: csv() });
    if (p === "/admin/pricing") return route.fulfill({ status: 200, contentType: "text/html", body: PAGE });
    if (p === "/mock/jquery.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: JQ });
    return route.fulfill({ status: 404, body: "" });
  }
  const q = new URLSearchParams(rq.postData() || ""); M.calls.push(p);
  if (p === "/admin/pricing/productsearch") {
    M.last = q;
    if (q.get("model[SearchValue]")) { M.restored = true; return json({ ItemsOnCurrentPage: [] }); }
    assert.strictEqual(q.get("model[ListingType]"), "1"); assert.strictEqual(q.get("model[IsStaged]"), "false");
    M.reads = (M.reads || 0) + 1; if (M.onRead) M.onRead(M.reads);
    const cat = Number(q.get("model[CategoryId]"));
    return json({ TotalPageCount: 1, HasError: false, ItemsOnCurrentPage: M.live.filter((l) => l.cat === cat && l.qty > 0).map((l) => ({ ProductId: 900 + l.id, ProductConditionId: 7000 + l.id, ConditionId: 1, CategoryName: "Pokemon", ProductName: l.name,
      IsCustomListing: true, Title: l.title, StorePriceCustomId: l.id, Quantity: l.qty, AddQty: 0, Prices: [{ ChannelId: 0, Price: l.price, StagedPrice: null, ReserveQuantity: null }] })) });
  }
  if (p === "/admin/pricing/updateinventory") {
    const k = "productQuantityPrices[0][ConditionQuantityPrices][0]", g = (x) => q.get(k + "[" + x + "]");
    assert.strictEqual(q.get("productQuantityPrices[1][ProductId]"), null, "one listing a call");
    assert.strictEqual(q.get("isStaged"), "false"); assert.strictEqual(q.get("productQuantityPrices[0][AddToQuantity]"), "0"); assert.strictEqual(g("ExistingQuantity"), "0"); assert.strictEqual(g("ReserveQuantity"), "0");
    const l = M.live.find((x) => String(x.id) === g("StorePriceCustomId"));
    assert.strictEqual(q.get("productQuantityPrices[0][ProductId]"), String(900 + l.id)); assert.strictEqual(g("ProductConditionId"), String(7000 + l.id));
    if (M.beforeSave && await M.beforeSave(l.id)) return route.abort().catch(() => {});
    M.saves.push([l.id, Number(g("Quantity")), Number(g("Price"))]);
    if (M.onSave) { l.price = Number(g("Price")); if (await M.onSave() !== false) return route.abort().catch(() => {}); return route.fulfill({ status: 200, headers: CORS, body: "" }); }
    if (M.fail === l.id) return route.fulfill({ status: 500, headers: CORS, body: "" });
    if (!M.never) { l.price = Number(g("Price")); l.qty = Number(g("Quantity")) + (M.addsCopies || 0); if (M.delists) l.qty = 0; }
    return route.fulfill({ status: 200, headers: CORS, body: "" });
  }
  assert.fail("a call this page must never make: " + p);
}
const CHROME = `(() => { const ls = []; window.__ptWait = { every: 40, tries: 4, gap: 5 }; window.__ptCount = 1;
  window.chrome = { runtime: {}, storage: { local: { get(k, cb) { cb({ ghToken: "tok" }); } } },
    tabs: { create(o, cb) { window.__openTab(o.url).then((id) => { cb({ id }); setTimeout(() => ls.slice().forEach((f) => f(id, { status: "complete" }, { id, url: o.url })), 20); }); }, remove(id, cb) { window.__closeTab(id).then(() => cb && cb()); },
      onUpdated: { addListener(f) { ls.push(f); }, removeListener(f) { ls.splice(ls.indexOf(f), 1); } } },
    scripting: { executeScript(o) { return window.__exec(o.target.tabId, o.func.toString(), o.args).then((result) => [{ result }]); } } }; })();`;

(async () => {
  console.log("1. the rules");
  assert.strictEqual(PC.ptLang("**CHINESE** NM Vaporeon ex"), "zh"); assert.strictEqual(PC.ptLang("*Korean* LP"), "ko"); assert.strictEqual(PC.ptLang("CHINESE Mimikyu Tag Team pack fresh"), "zh");
  for (const t of ["PSA 9 CHINESE", "PSA10 CHINESE X", "CGC9.5 CHINESE", "GRADED 10 CHINESE", "CHINESE booster box", "MISCUT CHINESE X"]) assert.strictEqual(PC.ptLang(t), "", t); assert.strictEqual(PC.ptLang("CHINESE / KOREAN lot"), ""); assert.strictEqual(PC.ptLang("Miscut"), ""); ok("the language comes from the title; graded, boxes, error, both or neither = left out");
  for (const bad of [{ v: 2, rows: [] }, PRICES({ rows: [row(1, 50, -1, "price")] }), PRICES({ rows: [row(1, 50, 5000, "price")] }), PRICES({ rows: [Object.assign(row(1, 50, 40, "price"), { id: "5001" })] }), PRICES({ rows: [row(1, 50, 40, "price"), row(1, 50, 4, "price")] }), PRICES({ rows: [row(1, 50, "40", "price")] }), PRICES({ readAt: "2099-01-01T00:00:00Z" })]) assert.strictEqual(PC.ptPrices(bad), null);
  ok("one row that can't be right refuses the whole list");
  const it = (o) => { const rows = [["C-1", "Pokemon", "", "A", "CHINESE A", "", "", "", "", "", "", "", "2", "", "50.00", ""]]; return PC.ptItems(rows, PC.ptPrices(PRICES({ rows: [Object.assign(row(1, 50, 41.99, "price"), o)] })), {}, Date.now())[0]; };
  assert.strictEqual(it({}).state, "go"); assert.strictEqual(it({ to: 60 }).state, "look"); assert.strictEqual(it({ to: 20 }).state, "look"); assert.strictEqual(it({ kind: "review" }).state, "look"); assert.strictEqual(it({ to: 50 }).state, "same"); assert.strictEqual(it({ to: null, kind: "review" }).state, "look");
  assert.strictEqual(it({ from: 60 }).state, "look"); assert(it({ to: 0.4 }).to === null);
  ok("a price changed since the list was made, a raise, a cut over 30% and every review row wait for him, even if the list says price");
  const typed = PC.ptItems([["C-1", "Pokemon", "", "A", "CHINESE A", "", "", "", "", "", "", "", "2", "", "50.00", ""]], PC.ptPrices(PRICES()), PC.ptSent({ runs: [{ at: new Date().toISOString(), rows: [["C-1", 60, 50, "mine"]] }] }), Date.now())[0];
  assert.strictEqual(typed.state, "look"); assert(/you typed/.test(typed.why.join())); ok("a price he typed lately is not replaced by itself");
  assert.deepStrictEqual(PC.ptTitle("**CHINESE** NM Mew SIR 129/103"), { name: "Mew SIR 129/103", cond: "NM" }); assert.strictEqual(PC.ptTitle("**KOREAN**", "Mew ex").name, "Mew ex");
  const G = "0A1B2C3D-0000-4000-8000-0123456789AB"; assert.strictEqual(PC.ptPhoto("https://static.tcgplayer.com/" + G), "https://static.tcgplayer.com/55x75/" + G + ".jpg"); assert.strictEqual(PC.ptLink("12", "Near Mint Holofoil"), "https://www.tcgplayer.com/product/12?ListingType=custom&Condition=Near%20Mint&page=1"); assert.strictEqual(PC.ptLink("", "Near Mint"), ""); assert(!/Condition/.test(PC.ptLink("12", "Unopened")));
  for (const u of ["", "x", "https://static.tcgplayer.com/AB-12", "http://static.tcgplayer.com/a", "https://static.tcgplayer.com.evil.test/a", "https://evil.test/static.tcgplayer.com/a", "javascript:alert(1)", "https://static.tcgplayer.com/a?b=1"]) assert.strictEqual(PC.ptPhoto(u), "", u);
  assert.strictEqual(PC.ptWhy(["a cut over 30%", "loses $6.87 on your dearest copy"])[0], "loses $6.87 on your dearest copy"); ok("clean names, photos only from TCGplayer's picture address, the reason that matters most first");
  const src = ["photo-core.js", "photo-tcg.js", "photo.js"].map((f) => fs.readFileSync(path.join(EXT, f), "utf8")).join("\n");
  assert(!/onMessage|innerHTML|insertAdjacentHTML/.test(src)); assert.deepStrictEqual([...new Set(src.match(/\/admin\/pricing\/[a-z]+/g))].sort(), ["/admin/pricing/productsearch", "/admin/pricing/updateinventory"]);
  ok("no message listener, no HTML built from text, and only two TCGplayer addresses besides the export");

  const browser = await chromium.launch(), ctx = await browser.newContext(process.env.SHOT ? { deviceScaleFactor: 2, viewport: { width: 1100, height: 900 } } : {}), tabs = {}; let tabN = 0;
  await ctx.route("https://store.tcgplayer.com/**", portal);
  await ctx.route("https://api.github.com/**", (route) => {
    const rq = route.request(), h = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (rq.method() === "OPTIONS") return route.fulfill({ status: 200, headers: h, body: "" });
    const f = new URL(rq.url()).pathname.split("/").pop();
    if (rq.method() === "PUT") { assert.strictEqual(f, "photo-applied.json"); M.record = JSON.parse(Buffer.from(JSON.parse(rq.postData()).content, "base64").toString()); return route.fulfill({ status: 200, headers: h, body: "{}" }); }
    const j = f === "photo-prices.json" ? M.prices : f === "photo-watch.json" ? { v: 1 } : M.applied;
    return j ? route.fulfill({ status: 200, contentType: "application/json", headers: h, body: JSON.stringify({ sha: "s", content: Buffer.from(JSON.stringify(j)).toString("base64") }) }) : route.fulfill({ status: 404, headers: h, body: "{}" });
  });
  await ctx.route(ORIGIN + "/**", (route) => { const pn = new URL(route.request().url()).pathname, f = path.join(/^\/ui\//.test(pn) ? path.join(EXT, "..", "ui") : EXT, path.basename(pn));
    return fs.existsSync(f) ? route.fulfill({ status: 200, contentType: f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : f.endsWith(".woff2") ? "font/woff2" : "text/javascript", body: fs.readFileSync(f) }) : route.fulfill({ status: 404, body: "" }); });
  const PICS = []; await ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", (route) => { PICS.push(new URL(route.request().url()).pathname); return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="28"/>' }); });
  await ctx.exposeFunction("__openTab", async (url) => { const pg = await ctx.newPage(); await pg.goto(url); tabs[++tabN] = pg; return tabN; });
  await ctx.exposeFunction("__closeTab", async (id) => { if (tabs[id]) { await tabs[id].close(); delete tabs[id]; } });
  await ctx.exposeFunction("__exec", (id, s, a) => tabs[id].evaluate("(" + s + ").apply(null, " + JSON.stringify(a) + ")"));
  await ctx.addInitScript(CHROME);
  const page = await ctx.newPage(); page.setDefaultTimeout(15000); page.on("pageerror", (e) => { console.error("page error:", e.message); process.exitCode = 1; }); page.on("dialog", (d) => d.accept());
  const open = async (o) => { M = Object.assign({ live: START(), calls: [], saves: [], prices: PRICES() }, o || {}); await page.goto(ORIGIN + "/photo.html"); await page.waitForFunction(() => !document.getElementById("again").disabled); };
  const txt = (s) => page.$eval(s, (e) => e.textContent), waitLog = (rx) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("alog").textContent), rx.source, { timeout: 20000 });
  const idle = () => page.waitForFunction(() => !document.getElementById("again").disabled);
  const tab = (name) => page.locator("#tabs button", { hasText: name }).click(), rowOf = (name) => page.locator("#rows .row", { hasText: name });
  const pick = (name, how) => rowOf(name).locator(".seg input[value=" + how + "]").click();

  console.log("2. what the page shows");
  await open();
  assert.strictEqual((await txt("#tabs")).replace(/(\d)/g, " $1 ").trim(), "Ready 3 Need you 2 No change 0"); assert.strictEqual(await page.locator("#rows .row").count(), 3);
  let body = await txt("#rows"); await tab("Need you"); body += await txt("#rows"); assert.strictEqual(await page.locator("#rows .row").count(), 2);
  assert(!/Slabby|Epsilon|Eta|\*/.test(body)); assert(/not matched to TCGplayer's pages yet/.test(body)); assert(await rowOf("Delta").locator("input[value=keep]").isChecked());
  assert(/^\$190\.00 → \$161\.45 for 6 copies/.test(await txt("#plan")), await txt("#plan")); assert.strictEqual(await txt("#go"), "Apply 3 prices"); assert.strictEqual(M.calls.length, 0); ok("Chinese and Korean copies in stock only; the review card starts on today's price; opening the page writes nothing");
  await pick("Delta", "list"); assert.strictEqual(await txt("#go"), "Apply 4 prices"); assert.strictEqual(await page.locator("#rows .row").count(), 2); await page.click("#plan .see"); assert.strictEqual(await page.locator("#rows .row").count(), 4); await tab("Need you"); await pick("Delta", "keep"); assert.strictEqual(await txt("#go"), "Apply 3 prices"); ok("a picked price counts at once, its card stays where it was, and See all shows everything that would go");
  await rowOf("Delta").locator("input[value=mine]").click(); await page.keyboard.type("95"); await rowOf("Zeta").locator("label.mine").click(); await page.keyboard.type("11"); assert.strictEqual(await txt("#go"), "Apply 5 prices"); assert.strictEqual(await rowOf("Delta").locator("input.mine").inputValue(), "95"); ok("typing in one row and tapping the next loses neither");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
  const pgs = (a, b) => [Object.assign({ page: "English", pid: "11", sellers: 0 }, a), Object.assign({ page: "Japanese", pid: "22", sellers: 0 }, b)];
  await open({ prices: PRICES({ rows: [Object.assign(row(1, 50, 41.99, "price"), { low: 42, sellers: 3, rate: 44, rateFrom: "sales", pid: "11", pages: pgs({ low: 42, sellers: 3, rate: 44, n: 1 }, { low: 39, sellers: 1, rate: 40, n: 3 }) }),
    Object.assign(row(2, 20, 17.5, "price"), { low: 17.51, sellers: 1, away: true, pid: "12", pages: pgs({ pid: "12" }, { low: 17.51, sellers: 1 }), rate: 16, rateFrom: "Japanese copy" }), Object.assign(row(3, 10, 8.99, "price"), { low: 9, sellers: 2, pid: "1/../x", pages: [{ page: "<b>buy here</b>", low: 1 }] })] }) });
  const figs = (name) => rowOf(name).locator(".fig").allTextContents();
  assert.deepStrictEqual(await figs("Alpha"), ["$42.00English · 3 sellersJapanese $39.00", "$44.00English · 1 saleJapanese $40.00"]); assert.deepStrictEqual(await figs("Beta"), ["–EnglishJapanese $17.51", "$16.00Japanese copy"]);
  assert.deepStrictEqual(await figs("Gamma"), ["$9.002 sellers", "–\u00a0"]); ok("both pages' numbers, his own page first; any other page name is dropped");
  const href = (l) => l.getAttribute("href"); assert.strictEqual(await href(rowOf("Alpha").locator(".nm a")), "https://www.tcgplayer.com/product/11?ListingType=custom&Condition=Near%20Mint&page=1"); assert(/\/product\/12\?/.test(await href(rowOf("Beta").locator("a.pic")))); assert(/\/product\/22\?/.test(await href(rowOf("Beta").locator(".fig .off a").first()))); assert.strictEqual(await rowOf("Gamma").locator("a").count(), 0); assert(/Nobody else lists one on your page/.test(await rowOf("Beta").textContent())); ok("the name and picture open the card's photo listings, a page label the page it names; no page known = no link");
  await page.waitForFunction(() => [...document.querySelectorAll("#rows .pic")].every((p) => p.textContent || (p.querySelector("img") || {}).naturalWidth)); assert.deepStrictEqual(PICS.slice().sort(), ["/product/11_200w.jpg", "/product/12_200w.jpg"]); assert.strictEqual(await rowOf("Alpha").locator("img").count(), 1); assert.strictEqual(await rowOf("Gamma").locator(".pic").textContent(), "KR"); ok("no photo of his: TCGplayer's picture of the card; none at all: the language");
  await page.click("#fold"); assert(await page.isHidden("#go")); assert(await page.isHidden("#plan")); assert.strictEqual(await txt("#fold"), "Prices to send3"); const fb = await page.locator("#dock").boundingBox(); assert(fb.width < 220 && fb.height < 60, JSON.stringify(fb)); await rowOf("Beta").locator("input[value=keep]").click(); assert.strictEqual(await txt("#fold"), "Prices to send2"); await page.click("#fold"); assert(await page.isVisible("#go")); assert.strictEqual(M.calls.length, 0); ok("the bottom bar folds to a small button that counts what would go, and opens again");

  console.log("3. Apply");
  await open();
  await page.click("#go"); await page.click("#go"); await waitLog(/Cancelled/); assert.strictEqual(M.saves.length, 0); ok("a second tap during the countdown cancels");
  await page.click("#go"); await waitLog(/3 of 3 prices are live/); await idle();
  assert.deepStrictEqual(M.saves, [[2, 1, 17.5], [3, 2, 8.99], [1, 3, 41.99]]); assert.strictEqual(M.live[3].price, 100); ok("three prices, one listing a call, each with its own copies; the review card untouched");
  assert(M.restored, "filters"); assert.strictEqual(Object.keys(tabs).length, 0); assert.deepStrictEqual(M.record.runs[0].rows[0], ["C-2", 20, 17.5, "rule"]); ok("the page's own search is put back, the tab closed, the run recorded");
  assert(await page.isDisabled("#go")); assert(await page.isHidden("#undo")); assert(/from before this run/.test(await txt("#plan"))); assert(/3 of 3/.test(await txt("#alog"))); await page.click("#again"); await idle(); assert.strictEqual(await txt("#alog"), ""); await page.click("#undo"); assert.strictEqual(await txt("#go"), "Apply 3 prices"); assert.strictEqual(await page.locator("#rows .row").count(), 3); await page.click("#go"); await waitLog(/3 of 3/); await idle();
  assert.deepStrictEqual(M.live.slice(0, 3).map((l) => l.price), [50, 20, 10]); assert.strictEqual(M.record.runs[0].rows[0][3], "mine"); ok("the old prices can be filled in and sent back");

  console.log("4. it stops");
  await open({ never: true }); await page.click("#go"); await waitLog(/Stopped: TCGplayer doesn't show the first price/); assert.strictEqual(M.saves.length, 1); ok("first price never shows: the rest are not sent"); await idle();
  await open({ addsCopies: 1 }); await page.evaluate(() => { window.__ptWait.every = 1500; });   // room to fold the bar before the stop lands (CI, 2026-12-25)
  await page.click("#go"); await page.click("#fold"); assert(await page.isVisible("#go"), "Cancel can be folded away"); await waitLog(/Sent the first one/); await page.click("#fold"); await waitLog(/MORE copies/); assert(await page.isVisible("#alog")); assert.strictEqual(M.saves.length, 1); ok("more copies than before: stops at the first card"); await idle();
  await open({ delists: true }); await page.click("#go"); await waitLog(/gone or shows fewer copies right after/); assert.strictEqual(M.saves.length, 1); ok("the first card disappears: stops there"); await idle();
  await open({ fail: 2 }); await page.click("#go"); await waitLog(/HTTP 500.*Beta ex may or may not.*Not sent: Gamma, Alpha ex/); assert.strictEqual(M.saves.length, 1); ok("a refused save stops the run and says it may or may not have changed"); await idle();
  await open(); M.live[0].price = 48; await page.click("#go"); await waitLog(/Skipped Alpha ex: its price changed/); await waitLog(/2 of 2/); assert(!M.saves.some((s) => s[0] === 1)); ok("a price changed since the review: skipped"); await idle();
  await open({ onRead: (k) => { if (k === 3) M.live[0].qty = 2; } }); await page.click("#go"); await waitLog(/3 of 3/); assert.deepStrictEqual(M.saves[2], [1, 2, 41.99]); ok("a copy sold since the review is not put back"); await idle();
  await open(); M.live[0].qty = 5; await page.click("#go"); await waitLog(/its copies changed/); await waitLog(/2 of 2/); ok("more copies than reviewed: skipped"); await idle();
  await open(); await page.evaluate(() => { window.__rel = null; navigator.locks.request("pu-apply", () => new Promise((r) => { window.__rel = r; })); }); await page.click("#go"); await waitLog(/Price update or Intake tab/); assert.strictEqual(M.calls.length, 0); ok("refuses while another tab sends: Price update and Intake"); await page.evaluate(() => window.__rel());

  await open({ fail: 1 }); await page.click("#go"); await waitLog(/Alpha ex may or may not.*Sent: Beta ex, Gamma\./); await waitLog(/2 of 2 prices are live/); assert.strictEqual(M.saves.length, 3); ok("a later card fails: named apart, and the ones sent are still checked"); await idle();
  // the Pricing tab goes away (his run of 2026-12-30): a new one, only Live decides what happened, and no price is sent twice
  const die = async () => { for (const id of Object.keys(tabs)) { const t = tabs[id]; delete tabs[id]; await t.close(); } };
  await open(); await page.evaluate(() => localStorage.removeItem("ptUndo")); let once = 0; M.onSave = async () => (once++ ? false : die()); await page.click("#go"); await waitLog(/Pricing tab went away: the Pricing tab gave no answer \(.+\)\. Opening a new one.*Beta ex did go through.*3 of 3 prices are live/);
  assert.strictEqual(M.saves.length, 3); assert.strictEqual(new Set(M.saves.map((s) => s[0])).size, 3); await idle(); ok("the tab dies mid-save but the save arrived: seen on Live in a new tab, the rest go on, nothing twice");
  await open(); once = 0; M.beforeSave = async (id) => { if (id === 3 && !once++) { await die(); return true; } }; await page.click("#go"); await waitLog(/Gamma still shows \$10\.00, so it was left alone.*2 of 2 prices are live/); await waitLog(/Not changed: Gamma, still \$10\.00/); assert(!M.saves.some((s) => s[0] === 3)); await idle(); assert.deepStrictEqual(M.record.runs[0].rows.map((r) => r[0]), ["C-2", "C-1"]); assert(!(await page.evaluate(() => localStorage.getItem("ptUndo"))).includes("C-3")); ok("the tab dies and the save never arrived: that card is left alone, not sent again, the rest go on");
  await open(); await page.evaluate(() => localStorage.removeItem("ptUndo")); M.onSave = die; M.onRead = () => (M.saves.length ? die() : null); await page.click("#go"); await waitLog(/Stopped: the Pricing tab gave no answer.*Beta ex may or may not/); assert(!/Nothing was sent/.test(await txt("#alog"))); await idle();
  assert.deepStrictEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("ptUndo")).rows), [["C-2", 20, 17.5]]); assert.deepStrictEqual(M.record.runs[0].rows, [["C-2", 20, 17.5, "rule"]]); assert.strictEqual(M.saves.length, 1); ok("the tab keeps dying: stops, never says nothing was sent, old price and record kept");
  await page.evaluate(() => localStorage.setItem("ptRun", JSON.stringify({ at: "2026-12-23T20:00:00.000Z", rows: [["C-3", 10, 8, "mine", "Gamma"]] }))); await open(); assert(/didn't finish here.*Gamma/.test(await txt("#alog"))); assert.strictEqual(M.record.runs[0].rows[0][3], "mine"); assert.strictEqual(await page.evaluate(() => localStorage.getItem("ptRun")), null); ok("a run cut off by a closed tab is said and recorded on the next open");

  console.log("5. old or missing list, typed prices");
  await open({ prices: PRICES({ readAt: new Date(Date.now() - 3 * 864e5).toISOString() }) }); assert(/too old/.test(await txt("#status"))); assert(await page.isDisabled("#go")); ok("a list over 2 days old fills nothing in");
  await open({ prices: null }); assert(/no price list yet/.test(await txt("#status"))); ok("no list yet: says what to do");
  await open({ prices: PRICES({ rows: [row(1, 50, 0, "price")] }) }); assert(/can't be right/.test(await txt("#status"))); ok("a bad list stops the page");
  await open(); await tab("Need you"); await pick("Delta", "mine"); assert(await page.isDisabled("#go")); const inp = page.locator("#rows input.mine"); await inp.fill("30"); await inp.blur(); assert(await page.isDisabled("#go")); ok("a typed price under half of today's needs a yes");
  await inp.fill("31"); { const b = await rowOf("Delta").locator("input[type=checkbox]").boundingBox(); await page.mouse.move(b.x + 5, b.y + 5); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); } assert.strictEqual(await txt("#go"), "Apply 4 prices"); await inp.fill("30"); assert(await page.isDisabled("#go")); ok("the yes takes the first press right after typing, and a new number clears it");
  await rowOf("Delta").locator("input[type=checkbox]").check(); assert.strictEqual(await txt("#go"), "Apply 4 prices"); await page.click("#go"); await waitLog(/4 of 4/); assert.strictEqual(M.live[3].price, 30); ok("with the yes it goes");
  await open({ prices: PRICES({ rows: [row(4, 100, 260, "review", ["", "a raise"])] }) }); await pick("Delta", "list"); assert(await page.isDisabled("#go")); await rowOf("Delta").locator("input[type=checkbox]").check(); assert.strictEqual(await txt("#go"), "Apply 1 price"); ok("a suggested price over double today's needs the same yes; an empty reason breaks nothing");
  // the Chinese / Korean list from the Pricing page: filled in, never sent by itself, used once
  const hand = async (rows, at) => { await page.evaluate((p) => localStorage.setItem("ptPlan", JSON.stringify(p)), { v: 1, at: at || Date.now(), rows }); await open(); };
  await hand([["C-1", 50, 47], ["C-2", 19, 18], ["C-4", 100, 60], ["C-3", 10, 11], ["C-99", 5, 4]]); assert.strictEqual(await txt("#go"), "Apply 1 price"); assert.strictEqual(await page.locator("#rows .row").count(), 1); assert(/1 price filled in.*Left out/.test(await txt("#alog"))); assert.strictEqual(M.saves.length, 0); assert.strictEqual(await page.evaluate(() => localStorage.getItem("ptPlan")), null);
  await page.click("#go"); await waitLog(/1 price is live/); assert.deepStrictEqual(M.saves, [[1, 3, 47]]); await idle(); ok("the Pricing page's list: only what still matches, no raise, no cut over 30%, sent on this page's button");
  await hand([["C-1", 50, 47]], Date.now() - 31 * 60e3); assert(/over 30 minutes old/.test(await txt("#alog"))); assert.strictEqual(await txt("#go"), "Apply 3 prices"); ok("an old hand-off is not used");
  for (const w of [420, 700, 1000, 1400]) {
    await page.setViewportSize({ width: w, height: 900 }); await open(); await tab("Need you"); await pick("Delta", "mine");
    const wide = await page.evaluate(() => [...document.querySelectorAll("main *, #dock *")].filter((e) => e.offsetParent && (e.getBoundingClientRect().right > innerWidth + 1 || (e.matches("button, .seg label") && e.scrollWidth > e.clientWidth + 1))).map((e) => e.className || e.tagName));
    if (process.env.SHOT && w === 420) await page.screenshot({ path: process.env.SHOT.replace(".png", "-narrow.png"), fullPage: true });
    assert.deepStrictEqual(wide, [], w + " px");
  }
  ok("420 to 1,400 px wide: nothing cut off");
  await browser.close(); console.log("\nphotoprice-check: " + n + " checks passed");
})().catch((e) => { console.error(e); process.exit(1); });

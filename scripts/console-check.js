// Pricing page (extension/pricing/console.*): the page in headless Chromium on made-up cards, with a stand-in for the private repo.
// Run: node scripts/console-check.js. The send itself is checked in priceupdate-check.js section 16.
const assert = require("assert"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const EXT = path.join(__dirname, "..", "extension", "pricing"), PU = require(path.join(EXT, "update-core.js")), ORIGIN = "https://cardcomp.test";
let n = 0; const ok = (m) => { n++; console.log("  ok " + m); };
// made-up limits, on purpose not the real ones
const K = { v: 1, floor: 0.97, old: 0.88, oldDay: 50, snaps: [[5, 5.2, 4.99], [50, 52, 49.99]], snapFloor: 0.95, charm: 0.01, top: 1.3, step: 0.12, gap: 6, over: 80, min: 5, copies: [1, 1.01, 1.02], copiesTo: 30, newSet: 180, thin: 1.5, least: [0.25, 0.02],
  today: { l: [[[0, 128], [28, 112]], [[0, 122], [28, 106]]], o: [[[0, 112], [28, 99]], [[0, 108], [28, 99]]] } };
const NOW = 77, sku = [], rows = [], pc = [];
// 300 cards over 11 weeks: English and Japanese, $8 to $120, the lowest Direct price on every third
for (let i = 0; i < 300; i++) {
  const m = [10, 20, 40, 70, 120][i % 5], w = i % 11, d0 = w * 7, low = i % 3 === 0, p = Math.round(m * (low ? 1.2 : 1.05) * 100) / 100, sold = i % 4 === 0 && d0 + 5 <= NOW, id = String(9000000 + i);
  sku.push(["Card " + i + (i === 7 ? " <img src=x onerror=alert(1)>" : ""), "Near Mint", 0, 0, i % 5 === 1 ? "J" : "E", p, m, low ? p : m, m * 0.98, sold ? 0 : 1, sold ? d0 + 5 : -1, 0, 0, 100, 9999, id, i % 7 ? d0 : null, i % 7 ? (i % 10 === 3 ? 70 : d0) : null]);
  rows.push([i, d0, p, p / m, low ? "l" : "b", sold ? d0 + 5 : -1, sold ? p * 0.8 : 0, m * 0.65, 0, 0, 0]);
  if (!sold) pc.push([id, 1, p, m, low ? p : m, m * 0.98, m, "2026-12-01", "Card " + i, "Set", "1", "Near Mint", "Pokemon", "Rare"]);
}
const data = (o) => Object.assign({ v: 1, at: new Date().toISOString(), day0: "2026-10-12", now: NOW, sets: ["Set"], rars: ["Rare"], sel: ["seller"], sku, rows, old: [], rounds: [], lost: 3 }, o);
const price = (o) => Object.assign({ v: 2, checkedAt: new Date().toISOString(), cols: ["sku", "qty", "price", "market", "directLow", "low", "marketThen", "since", "name", "set", "num", "cond", "line", "rarity"], rows: pc }, o);
let R;   // the private repo
const reset = (o) => { R = Object.assign({ "cohorts/cohorts.json": data(), "pricecheck.json": price(), "price-curve/console.json": K, "price-curve/rules.json": null, sha: "s0", puts: [], other: [] }, o); };
(async () => {
  const js = fs.readFileSync(path.join(EXT, "console.js"), "utf8");
  assert(!/tcgplayer\.com/i.test(js), "the Pricing page never talks to TCGplayer"); assert.strictEqual((js.match(/fetch\(/g) || []).length, 1); assert(!/sendMessage|chrome\.(tabs|scripting)/.test(js));
  assert(!/\b1(?!00)\d\d%/.test(js), "no starting % written out in this public file"); ok("one place that fetches (GitHub), nothing for TCGplayer, no schedule numbers in the file");
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  await ctx.route(ORIGIN + "/**", (route) => { const pn = new URL(route.request().url()).pathname, f = path.join(/^\/ui\//.test(pn) ? path.join(EXT, "..", "ui") : EXT, path.basename(pn));
    if (/update\.html$/.test(pn)) return route.fulfill({ status: 200, contentType: "text/html", body: "<title>send</title>" });
    const type = f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : f.endsWith(".woff2") ? "font/woff2" : "text/javascript";
    return fs.existsSync(f) ? route.fulfill({ status: 200, contentType: type, headers: { "content-security-policy": "script-src 'self'; object-src 'self'" }, body: fs.readFileSync(f) }) : route.fulfill({ status: 404, body: "" }); });
  await ctx.route("https://api.github.com/**", (route) => {
    const q = route.request(), h = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }; if (q.method() === "OPTIONS") return route.fulfill({ status: 200, headers: h, body: "" });
    const p = decodeURIComponent(new URL(q.url()).pathname).replace("/repos/pm-derek/cardcomp-data/contents/", ""), sj = (s, o) => route.fulfill({ status: s, contentType: "application/json", headers: h, body: JSON.stringify(o) });
    assert.strictEqual(q.headers().authorization, "Bearer t0k");
    if (q.method() === "PUT") { const b = JSON.parse(q.postData()); R.puts.push(p); if (p !== "price-curve/rules.json") return sj(500, {}); if ((b.sha || "") !== (R[p] ? R.sha : "")) return sj(409, {}); R[p] = JSON.parse(Buffer.from(b.content, "base64").toString()); R.sha = "s" + R.puts.length; return sj(200, { content: { sha: R.sha } }); }
    if (typeof R[p] === "number") return sj(R[p], {}); if (!R[p]) return sj(404, {});
    return p === "price-curve/rules.json" ? sj(200, { sha: R.sha, content: Buffer.from(JSON.stringify(R[p])).toString("base64").replace(/(.{40})/g, "$1\n") }) : sj(200, R[p]); });
  await ctx.addInitScript(`window.chrome = { runtime: { getManifest: () => ({ version: "test" }) }, storage: { local: { get: (k, cb) => setTimeout(() => cb({ ghToken: "t0k" }), 0) } } };`);
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message)); page.on("dialog", (d) => { errs.push("dialog"); d.dismiss(); });
  const open = async (o, keep) => { reset(o); await page.goto(ORIGIN + "/update.html"); if (!keep) await page.evaluate(() => localStorage.clear()); await page.goto(ORIGIN + "/console.html"); await page.waitForFunction(() => document.getElementById("load").hidden || /can't show/.test(document.getElementById("load").textContent)); };
  const txt = (s) => page.$eval(s, (e) => e.textContent), ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
  const setPct = async (row, d) => { const b = page.locator("#piv tbody tr", { hasText: row }).first().locator("button.pc"); await b.click(); const i = page.locator("#piv input"); const v = Number(await i.getAttribute("data-b")); await i.fill(String(v + d)); await i.press("Enter"); return v; };

  console.log("1. opens on the private repo's files");
  await open(); assert.strictEqual(await page.$$eval("#piv tbody tr:not(.sub):not(.tot)", (r) => r.length), 11); assert(await page.isVisible("#today")); assert.deepStrictEqual(errs, []);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "1.png" });
  ok("11 weeks, no script error under the extension's own content rules");
  for (const [w, o, rx] of [["limits missing", { "price-curve/console.json": null }, /price limits couldn't be read.*404/], ["limits odd", { "price-curve/console.json": { v: 1 } }, /price limits file looks wrong/], ["cards missing", { "cohorts/cohorts.json": 500 }, /your cards couldn't be read/], ["rules odd", { "price-curve/rules.json": { v: 2 } }, /saved price rules look wrong/]]) {
    await open(o); assert(rx.test(await txt("#load")), w + ": " + await txt("#load")); assert(!(await page.isVisible("#tray"))); }
  ok("a file that is missing or odd: says which, shows no price and no button");

  // Derek, 2026-12-29: "cant see what the button is up here": the site bar lay over the card list's Close
  for (const y of [0, 900]) { await open(); await page.evaluate((y) => scrollTo(0, y), y); await page.click('#today [data-t="1"]'); await page.evaluate(() => { document.getElementById("cards").scrollTop = 400; }); assert(await page.evaluate(() => { const b = document.getElementById("cx").getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + 3) === document.getElementById("cx"); }), "Close is covered at scroll " + y); await page.click("#cx"); assert(!(await page.isVisible("#cards"))); }
  ok("the card list's Close is never under the top bar, scrolled or not");

  console.log("2. a typed % waits on the list, over reloads, until it is sent");
  await open(); await setPct("Week of", -5); assert(/1 change waiting/.test(await txt("#ts"))); await open(null, true); assert(/1 change waiting/.test(await txt("#ts"))); assert.deepStrictEqual(R.puts, []); ok("there after a reload, nothing written anywhere");
  await page.click("#rev"); let db = await txt("#db"); assert(/Expensive cards/.test(db), db); const nGo = Number((await txt("#go")).match(/(\d+) price/)[1]);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "2.png" });
  await page.click("#go"); await page.waitForURL(/update\.html#console/); const pl = await ls("pcPlan"); assert.strictEqual(pl.rows.length, nGo); assert.strictEqual(pl.keys.length, 1); assert(pl.keys[0][2].length === nGo); assert.strictEqual(pl.over, K.over);
  const by = new Map(pc.map((r) => [r[0], r]));
  pl.rows.forEach(([id, f, t, m, fl]) => { const r = by.get(id); assert(r && r[2] === f && r[3] === m && t < f && m <= K.over && f <= K.over, id); assert(t >= Math.min(f, m * fl) - 0.011 && [K.floor, K.old, K.snapFloor].includes(fl), id + " " + t); });
  const live = pc.map((r) => { const c = Array(16).fill(""); c[0] = r[0]; c[1] = "Pokemon"; c[3] = r[8]; c[8] = String(r[3]); c[9] = String(r[4]); c[12] = "1"; c[14] = String(r[2]); return c; });
  const cp = PU.puConsolePlan(live, pl, {}, Date.now(), 0); assert.strictEqual(cp.stop, ""); assert.strictEqual(cp.send.length, nGo, JSON.stringify(cp.skip.slice(0, 3))); ok("hands exactly the ready cards to Price update, whose checks take every one; cards over the limit stay out");
  assert.strictEqual(Object.keys((await ls("pcList")).edits).length, 1); ok("the change stays on the list until something was sent");
  const sent = pl.rows.slice(0, -1).map((r) => r.slice(0, 3)), S1 = { id: pl.id, at: Date.now(), kind: "save", of: 0, keys: pl.keys, say: pl.say, held: 1, down: 3, d: -3, rows: sent };
  await page.evaluate((s) => localStorage.setItem("pcSent", JSON.stringify([s])), S1); sent.forEach(([id, , t]) => { by.get(id)[2] = t; });
  await open(null, true); assert(!(await page.isVisible("#tray"))); assert.strictEqual((await ls("pcHist")).length, 1); ok("after the send it is off the list and in History");
  await setPct("Week of", -4); await page.click("#rev"); db = await txt("#db"); assert(/changed less than 6 days ago/.test(db), db); ok("a card that just moved can't move again"); await page.click("#no"); await page.click("#clr");
  await page.click("#t3"); await page.locator("[data-back]").first().click(); assert.strictEqual(await txt("#go"), `Go to Send: ${sent.length} price${sent.length > 1 ? "s" : ""}`); await page.click("#go"); await page.waitForURL(/update\.html#console/); const bk = await ls("pcPlan"); assert.strictEqual(bk.kind, "back"); assert.deepStrictEqual(bk.rows.map((r) => r.slice(0, 3)), sent.map(([a, b, c]) => [a, c, b])); ok("Put back hands over the old prices of just those cards");
  sent.forEach(([id, f]) => { by.get(id)[2] = f; });
  await open(); await page.selectOption("#ra", "b"); await setPct("$5 to $25", -5); await setPct("$100 and up", -5); assert(/2 changes waiting/.test(await txt("#ts"))); await page.click("#rev"); await page.click("#go"); await page.waitForURL(/update\.html#console/);
  const p2 = await ls("pcPlan"); assert.strictEqual(p2.keys.length, 1); await page.evaluate((s) => localStorage.setItem("pcSent", JSON.stringify([s])), Object.assign({}, S1, { id: p2.id, keys: p2.keys, rows: p2.rows.map((r) => r.slice(0, 3)) }));
  await open(null, true); assert(/1 change waiting/.test(await txt("#ts")), await txt("#ts")); ok("a change none of whose cards went (all need a tick) stays on the list");

  console.log("3. his own price-drop rules");
  await open(); await page.click("#t2"); await page.click(".gen2 summary"); await page.fill("#g_d", "10"); await page.fill("#g_p", "5"); await page.fill("#g_z", "100"); await page.click("#fill"); assert(/1 change waiting/.test(await txt("#ts"))); assert.deepStrictEqual(R.puts, []);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "3.png", fullPage: true });
  await page.fill("#g_z", "90"); await page.click("#fill"); assert(/Stop between 97%/.test(await txt("#warn"))); ok("a rule under the floor is refused"); await page.fill("#mf", "92.5"); assert(/Between 88%/.test(await txt("#warn"))); assert(!JSON.stringify((await ls("pcList")).rules).includes("92.5")); ok("half a percent is refused: the daily prices would refuse the whole file"); await page.fill("#mf", "92"); await page.press("#mf", "Tab");
  await page.click("#rev"); assert(/Price curve/.test(await txt("#db"))); assert.strictEqual(await txt("#go"), "Save the rule");
  assert(/new \$\d+ to \$\d+ Pokemon uploads in this box start at its first number at most/.test(await txt("#db"))); ok("it says what the rule does to new uploads");
  assert(await page.$eval("#go", (e) => e.disabled)); assert(/Choose which cards/.test(await txt("#dm"))); await page.check("[data-who=pick]"); assert(await page.$eval("#go", (e) => e.disabled)); ok("a new rule asks which cards follow it, and can't be saved before he says");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "4.png" });
  await page.check("[data-who=all]"); await page.click("#go"); await page.waitForFunction(() => /update\.html/.test(location.href) || document.getElementById("dlg").open === false); assert.deepStrictEqual(R.puts, ["price-curve/rules.json"]); assert.strictEqual(await ls("pcPlan"), null);
  const ru = R["price-curve/rules.json"]; assert.strictEqual(ru.v, 1); assert.deepStrictEqual(Object.keys(ru.rules), ["o|2|"]); const st = ru.rules["o|2|"].st; assert.deepStrictEqual(st, [[0, 112], [10, 107], [20, 102], [30, 100]]); ok("saved to the private repo in the shape the daily prices read");
  const saved = R["price-curve/rules.json"]; await open({ "price-curve/rules.json": saved, sha: "zz" }, true); assert(!(await page.isVisible("#tray"))); await page.click("#t2"); await page.click('#pre [data-p="3"]'); assert(await page.isVisible("#tray"));
  R["price-curve/rules.json"] = { v: 1, rules: { "l|5+|": saved.rules["o|2|"] } }; await page.click("#rev"); await page.check("[data-who=all]"); await page.click("#go"); await page.waitForFunction(() => /Stopped, nothing was sent/.test(document.getElementById("dm").textContent)); assert(/changed somewhere else/.test(await txt("#dm"))); assert.deepStrictEqual(R.puts, []); assert.strictEqual(await ls("pcPlan"), null); ok("rules changed on another computer: nothing overwritten, nothing handed over");

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }), save = async (w, wk) => { await page.click("#rev"); await page.check(`[data-who=${w}]`); for (const x of wk || []) await page.check(`[data-wk="${x}"]`); await page.click("#go"); await page.waitForFunction(() => !document.getElementById("dlg").open); return R["price-curve/rules.json"].rules["o|2|"]; };
  const curve = async (p) => { await page.click("#t2"); await page.click(`#pre [data-p="${p}"]`); };
  await open(); await curve(3); const v1 = await save("new"); assert.strictEqual(v1.from, today); assert(!v1.wk && !v1.prev); assert(/not for every card/.test(await txt("#src"))); ok("only new cards: saved with today's date, nothing listed before follows it");
  await curve(2); const v2 = await save("pick", ["2026-11-09", "2026-11-30"]); assert.deepStrictEqual(v2.wk, ["2026-11-09", "2026-11-30"]); assert.strictEqual(v2.from, today); assert(!v2.prev, "a version no card follows any more goes"); ok("picked weeks: their Mondays are saved");
  await curve(3); const v3 = await save("pick", ["2026-11-09"]); assert.deepStrictEqual(v3.prev, v2, JSON.stringify(v3)); ok("the weeks he leaves out keep the rule before it");
  const cv = await page.evaluate(() => document.getElementById("rl").textContent); assert(/The others keep the rule before it/.test(cv), cv);
  await curve(2); const v4 = await save("all"); assert(!v4.from && !v4.prev && !v4.wk); ok("every card: one rule, no earlier versions");
  await page.click('[data-re="o|2|"]'); await page.check("[data-who=pick]"); await page.check('[data-wk="2026-11-16"]'); await page.click("#go"); await page.waitForFunction(() => !document.getElementById("dlg").open); const v5 = R["price-curve/rules.json"].rules["o|2|"]; assert.deepStrictEqual([v5.st, v5.wk, v5.prev, v5.re], [v4.st, ["2026-11-16"], v4, undefined]); ok("who follows a saved rule can change without touching its numbers");
  // a very new version stays although no card of it is in the daily copy yet
  await open({ "cohorts/cohorts.json": data(), "price-curve/rules.json": { v: 1, rules: { "o|2|": Object.assign({}, v4, { from: "2026-12-27", prev: v4 }) } } }); const nw = R["price-curve/rules.json"].rules["o|2|"]; await curve(3); const v6 = await save("new"); if (today > "2026-12-27") assert.deepStrictEqual(v6.prev, nw); ok("a version that just began isn't dropped before its cards show up");
  // two waiting rules: the numbers of one follow the answer given for the other
  await open(); await curve(3); await page.click('[data-k="o|5+|"]'); await page.click('#pre [data-p="2"]'); await page.click("#rev"); const wide = () => page.evaluate(() => [...document.querySelectorAll(".who")].find((x) => /and up/.test(x.getAttribute("aria-label"))).querySelectorAll("small")[1].textContent); const w0 = await wide(); await page.locator(".who", { has: page.locator('[data-key="o|2|"]') }).locator("[data-who=new]").check(); const w1 = await wide(); assert(parseInt(w1) > parseInt(w0), w0 + " / " + w1); await page.click("#no"); ok("two rules in one update: each counts the cards the other leaves to it");
  await open({ "price-curve/rules.json": { v: 1, rules: { "o|2|": v4 } } }); await curve(3); await page.click("#rev"); await page.check("[data-who=pick]"); await page.check('[data-wk="2026-11-09"]'); await page.click("#go"); await page.waitForFunction(() => !document.getElementById("dlg").open);
  await page.click("#t3"); await page.locator("[data-back]").first().click(); await page.click("#go"); await page.waitForFunction(() => !document.getElementById("dlg").open); assert.deepStrictEqual(R["price-curve/rules.json"].rules["o|2|"], v4); ok("Put back brings the earlier versions back too");

  // cards over K.over: held until console.json says that the daily curve has them, then in the counts, each on his tick
  const dear = async (o) => { await open(o); await page.click("#t2"); await page.click('[data-k="o|5|"]'); const held = Number((await txt('[data-k="o|5|"]')).match(/, (\d+) held/)?.[1] || 0); await page.click('#pre [data-p="2"]'); return { held, warn: await txt("#warn"), all: await txt("#always") }; };
  const d0 = await dear(), d1 = await dear({ "price-curve/console.json": Object.assign({}, K, { tick: 1 }) });
  assert(d0.held > d1.held, d0.held + " / " + d1.held); assert(/moves nothing yet/.test(d0.warn) && /new \$5 to \$80 Pokemon/.test(d0.all), d0.warn + d0.all); assert(!/moves nothing yet/.test(d1.warn) && /each wait for your tick/.test(d1.warn) && /new \$5\+ Pokemon/.test(d1.all), d1.warn + d1.all); ok("dear cards: held for review, or on the curve with his tick, as console.json says");
  console.log("4. the stale list");
  await open(); await page.click('#today [data-t="1"]'); assert(await page.isVisible("#act")); const can = Number((await txt("#sadd")).match(/Add (\d+)/)[1]); assert(can > 2); assert.strictEqual(await page.$$eval("#ct [data-st]:checked", (x) => x.length), can);
  const hb = await page.evaluate(() => { const h = document.querySelector("#ct thead").getBoundingClientRect(), th = document.querySelector("#ct thead th:nth-child(2)").getBoundingClientRect(); return Math.abs(h.top - th.top); }); assert(hb < 2, "the list's heading sits over its rows: " + hb);
  await page.locator("#ct [data-st]:checked").first().click(); assert.strictEqual(await txt("#sadd"), `Add ${can - 1} to the waiting list`); await page.fill("#sto", "20"); assert(await page.$eval("#sadd", (e) => e.disabled)); assert(/88 to 130/.test(await txt("#ssay"))); await page.fill("#sto", "104"); await page.click("#sadd");
  const pk = (await ls("pcList")).edits['{"pick":"stale"}']; assert.strictEqual(pk.to, 104); assert(/1 change waiting/.test(await txt("#ts"))); assert(await page.isVisible("#srm")); await page.click("#cx"); await open(null, true); await page.click("#rev"); assert(/Stale cards you ticked: bring to 104% of market/.test(await txt("#db"))); assert(/Expensive cards/.test(await txt("#db")));
  assert(await page.$eval("#go", (e) => e.disabled)); await page.check("#db [data-h=cut]"); await page.click("#go"); await page.waitForURL(/update\.html#console/); const ps = await ls("pcPlan"), pb = new Map(pc.map((r) => [r[0], r])); assert(ps.rows.length); ps.rows.forEach(([id, f, t]) => { const r = pb.get(id); assert(pk.ids.includes(id) && f === r[2] && t < f && t >= Math.min(f * (1 - K.step), r[3] * 1.04) - 1.02 && t >= r[3] * K.old - 0.011 && r[3] <= K.over, id + " " + t); });
  assert.strictEqual(PU.puConsolePlan(live, Object.assign({}, ps, { rows: ps.rows.map((r) => Object.assign(r.slice(), { 4: Math.max(PU.PU_CON.under, r[4]) })) }), {}, Date.now(), 0).stop, ""); ok("ticked cards, his own %, onto the waiting list and through Price update's checks; over the limit still one by one");
  await open(); await page.click('#today [data-t="1"]'); await page.fill("#sto", "88"); await page.click("#sall"); if (await page.$$eval("#ct [data-st]:checked", (x) => x.length)) await page.click("#sall"); await page.evaluate(() => { for (const id of [...document.querySelectorAll("#ct [data-st]:not(:disabled)")].map((x) => x.dataset.st).filter((x) => x.endsWith("3"))) document.querySelector(`#ct [data-st="${id}"]`).click(); }); await page.click("#sadd"); await page.click("#cx"); await page.click("#rev"); await page.evaluate(() => { for (let i = 0; i < 9; i++) { const x = document.querySelector("#db [data-h]:not(:checked)"); if (x) x.click(); } }); await page.click("#go"); await page.waitForURL(/update\.html#console/);
  const pn = await ls("pcPlan"); let restocked = 0; pn.rows.forEach(([id, f, t, m]) => { const i = Number(id) - 9000000; if (i % 10 === 3 && i % 7) { restocked++; assert(t >= m * K.floor - 0.011, id); } }); assert(restocked, "no card with a newer copy in the list"); ok("a card with a newer copy is never taken for old stock, so the higher floor holds");
  await page.evaluate((e) => localStorage.setItem("pcList", JSON.stringify({ edits: { '{"pick":"stale"}': e }, rules: {}, done: {} })), pk);
  await open(null, true); await page.click('#today [data-t="1"]'); assert.strictEqual(await page.inputValue("#sto"), "104"); await page.click("#srm"); assert(!(await page.isVisible("#tray"))); await page.click("#cx"); ok("opened again it shows what is waiting, and one press takes it off");

  console.log("5. guards");
  await open({ "pricecheck.json": price({ checkedAt: new Date(Date.now() - 30 * 3600e3).toISOString() }) }); await setPct("Week of", -5); await page.click("#rev"); assert(await page.$eval("#go", (e) => e.disabled)); assert(/over a day ago/.test(await txt("#db"))); ok("prices read over a day ago: no button");
  await open(); const v = await setPct("Week of", -5), b = page.locator("#piv tbody tr", { hasText: "Week of" }).first().locator("button.pc"); await b.click(); await page.locator("#piv input").fill(String(v - 30)); await page.locator("#piv input").press("Enter"); assert(/10% at most/.test(await txt("#tm"))); ok("one typed change moves 10% at most");
  await page.setViewportSize({ width: 390, height: 800 }); await open(); assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); ok("no sideways scroll on a narrow window");
  assert.deepStrictEqual(errs, []); await browser.close(); console.log("console: " + n + " checks pass");
})().catch((e) => { console.error(e); process.exit(1); });

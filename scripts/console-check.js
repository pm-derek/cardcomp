// Pricing page (extension/pricing/console.*): the page in headless Chromium on made-up cards, with a stand-in for the private repo.
// Run: node scripts/console-check.js. The send itself is checked in priceupdate-check.js section 16 and photoprice-check.js.
const assert = require("assert"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const EXT = path.join(__dirname, "..", "extension", "pricing"), PU = require(path.join(EXT, "update-core.js")), ORIGIN = "https://cardcomp.test";
let n = 0; const ok = (m) => { n++; console.log("  ok " + m); };
// made-up limits, on purpose not the real ones
const K = { v: 1, floor: 0.97, old: 0.92, oldDay: 50, snaps: [[5, 5.2, 4.99], [50, 52, 49.99]], snapFloor: 0.95, charm: 0.01, top: 1.4, step: 0.12, gap: 6, over: 80, min: 5, own50: 54, follow: 1.03, copies: [1, 1.01, 1.02], copiesTo: 30, newSet: 100, thin: 1.5, least: [0.25, 0.02],
  today: { l: [[[0, 138], [30, 118]], [[0, 128], [30, 109]]], o: [[[0, 114], [30, 101]], [[0, 109], [30, 101]]], p: [[[0, 108], [30, 101]], [[0, 108], [30, 101]]] },
  plan: { days: [0, 3, 9, 18, 30, 50], most: 145, E: [], J: [], C: [[101, 98, 96, 94, 93, 92]], raise: { before: 18, near: 1.12, to: 130 }, wrong: [1.5, 1.3], underLow: 0.94 } };
const st = (v) => { const o = []; [0, 3, 9, 18, 30].forEach((d, j) => { if (!o.length || v[j] < o[o.length - 1][1]) o.push([d, v[j]]); }); return { st: o, mt: 1, md: 50, mf: v[5] }; };
const P0 = [122, 116, 111, 106, 101, 93], RULES = () => ({ v: 1, rules: { "o|2|E": st(P0), "o|3|E": st([115, 111, 106, 106, 101, 93]), "o|4|E": st([109, 109, 109, 109, 101, 93]), "o|5|E": st([109, 109, 109, 109, 101, 93]), "l|5+|E": st([124, 124, 124, 124, 116, 93]), "o|2|J": st([109, 109, 109, 109, 101, 93]), "o|3|J": st([109, 109, 109, 109, 101, 93]), "o|4|J": st([109, 109, 109, 109, 101, 93]), "o|5|J": st([109, 109, 109, 109, 101, 93]) }, cn: [101, 98, 96, 94, 93, 92] });
const NOW = 77, ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
// one card per case: [name, condition, language, days listed, price, market, Direct price, cheapest listing, copies, more], and what it must do
const card = (name, age, p, m, dl, lo, want, o) => Object.assign({ name, c: "Near Mint", l: "E", age, p, m, dl, lo, q: 1, set: 9999, rev: 0, era: 100, want }, o || {});
const CARDS = [
  card("Low new", 1, 10.4, 10, 0, 11, 11.6),                          // up to the NEXT step (116%), one step of 12% at most
  card("Low near", 5, 20.4, 20, 0, 19, 21.28),                        // 1.12 x the cheapest listing stops it
  card("Low late", 20, 20, 20, 0, 21, "Close to its next drop"),
  card("Low old", 35, 19.7, 20, 0, 21, "Unsold 30+ days"),
  card("Fee five", 1, 5.6, 5.6, 0, 8, 6.27),
  card("Under fifty", 1, 46, 47, 0, 60, 49.99),                       // a raise stops at $49.99
  card("Just fifty", 1, 49.99, 48, 0, 60, "Held just under $5 or $50"),
  card("Own fifty", 1, 58, 46, 0, 50, 52.9),                          // 115% = 52.90 ...
  card("High young", 5, 13.5, 11, 0, 9, 12.76),                       // 116%
  card("High big", 25, 20, 13, 0, 10, 17.6),                          // one step of 12%
  card("Not under cheapest", 25, 13, 11, 0, 12.5, 12.5),
  card("Old", 60, 21, 20, 0, 15, 18.6),                               // 93% of market, not the cheapest listing
  card("Old floor", 60, 18.2, 20, 0, 21, 18.4),
  card("Young floor", 10, 18.2, 20, 0, 21, 19.4),
  card("Follow to a step", 10, 5.6, 5.02, 4.4, 4.4, 4.99),            // following Direct lands in $5.00 to $5.20                       // under the floor: back up to 92%
  card("Lead", 10, 24, 20, 24, 19, "Cheapest on TCGplayer Direct"),
  card("Lead new", 1, 11, 10, 11, 9, 12.32),                          // its one raise, 12%
  card("Lead over", 10, 30, 20, 30, 19, 27.6),                        // over the usual room of 138%
  card("Beaten a cent", 10, 12.02, 10, 12.01, 9, 12),
  card("Beaten low", 10, 11, 10, 9.9, 9, 10.3),                       // follows down to 103% in its first 30 days
  card("Beaten far", 10, 10.2, 10, 8, 7.5, "Another seller is lower on Direct"),
  card("Played", 5, 12, 10, 0, 9, 10.8, { c: "Moderately Played" }),
  card("Wrong market", 5, 40, 20, 0, 31, "Market price looks wrong"),
  card("Reviewed", 5, 40, 20, 0, 19, "You set this price yourself", { rev: 1 }),
  card("New set", 5, 40, 30, 0, 29, "New set", { set: 20 }),
  card("Alone", 5, 24, 20, 0, 0, "Nobody else sells it"),
  card("Undated", null, 24, 20, 0, 19, "No list date"),
  card("Dear", 25, 125, 100, 0, 90, 110),                          // needs his tick
  card("Dear low", 1, 119, 125, 0, 130, "Over $130"),
  card("Two copies", 5, 12, 10, 0, 9, 11.72, { q: 2 }),
  card("Bulk", 5, 3, 1, 0, 1, null),
  card("Nihon high", 25, 24, 20, 0, 19, 21.8, { l: "J" }),
  card("Nihon low", 1, 19.8, 20, 0, 21, "Japanese cards are selling slowly", { l: "J" }),
  card("Evil <img src=x onerror=alert(1)>", 5, 13.5, 11, 0, 9, 12.76)];
// enough other stock that the day's limits are not in the way
for (let i = 0; i < 260; i++) CARDS.push(card("Stock " + i, 3 + i % 6, 23.2, 20, 0, 19, "Already at the right price"));
CARDS.forEach((c, i) => { c.id = String(9000000 + i); });
const by = new Map(CARDS.map((c) => [c.name, c])), byId = new Map(CARDS.map((c) => [c.id, c]));
const PCOLS = ["sku", "qty", "price", "market", "directLow", "low", "marketThen", "since", "name", "set", "num", "cond", "line", "rarity"];
const CNR = [["C-1", 20, 20, 19.9, 0, []], ["C-2", 30, 20, 19, 12, []], ["C-3", 18, 20, 17, 30, []], ["C-4", 30, 20, 19, 2, ["odd listing"]], ["C-5", 25, 20, 24.9, 12, []], ["C-6", 60, 53, 0, 12, []], ["C-7", 62, 56.5, 54, 40, []]];   // id, price, going rate, cheapest, days listed, look
const data = (o) => { const sku = CARDS.map((c) => [c.name, c.c, 0, 0, c.l, c.p, c.m, c.dl, c.lo, c.q, -1, c.rev, 0, c.era, c.set, c.id, c.age == null ? null : NOW - c.age, c.age == null ? null : NOW - c.age]);
  return Object.assign({ v: 1, at: ago(1), day0: "2026-10-12", now: NOW, sets: ["Set"], rars: ["Rare"], sel: ["s"], sku, rows: CARDS.flatMap((c, i) => c.age == null ? [] : [[i, NOW - c.age, c.p, c.p / c.m, c.dl ? "l" : "n", -1, 0, 0, 0, 0, 0]]), old: [], rounds: [], lost: 0,
    health: { rows: { E0: { v: "fast", at: 112, n: 90, s: 41, go: 126 }, E1: { v: "ok", at: 114, n: 40, s: 30 }, E2: { v: "few", at: 110, n: 9, s: 30 }, J0: { v: "slow", at: 109, n: 20, s: 0 } }, two: { E: [50, 100], J: [2, 20] } }, cn: Object.fromEntries(CNR.map((r) => [r[0], NOW - r[4]])) }, o); };
const price = (o) => Object.assign({ v: 2, checkedAt: ago(1), cols: PCOLS, rows: CARDS.map((c) => [c.id, c.q, c.p, c.m, c.dl, c.lo, c.m, "2026-12-01", c.name, "Set", "1", c.c, "Pokemon", "Rare"]).concat(CNR.map((r) => [r[0], 1, r[1], 0, 0, 0, 0, "", "Han " + r[0], "", "", "Near Mint", "Pokemon", ""])) }, o);
const photo = (o) => Object.assign({ v: 1, readAt: ago(1), rows: CNR.map((r) => ({ id: r[0], from: r[1], rate: r[2], low: r[3], why: r[5], kind: "price", lang: "zh", n: "Han " + r[0] })) }, o);
let R;   // the private repo
const reset = (o) => { R = Object.assign({ "cohorts/cohorts.json": data(), "pricecheck.json": price(), "price-curve/console.json": K, "price-curve/rules.json": RULES(), "price-review/photo-prices.json": photo(), "price-review/photo-applied.json": null, sha: "s0", puts: [], noSave: 0 }, o); };
(async () => {
  const js = fs.readFileSync(path.join(EXT, "console.js"), "utf8");
  assert(!/tcgplayer\.com/i.test(js), "the Pricing page never talks to TCGplayer"); assert.strictEqual((js.match(/fetch\(/g) || []).length, 1); assert(!/sendMessage|chrome\.(tabs|scripting)/.test(js));
  assert(!/\b1(?!00)\d\d%/.test(js) && !/\b9\d%/.test(js), "no % of the plan written out in this public file"); ok("one place that fetches (GitHub), nothing for TCGplayer, no plan numbers in the file");
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  await ctx.route(ORIGIN + "/**", (route) => { const pn = new URL(route.request().url()).pathname, f = path.join(/^\/ui\//.test(pn) ? path.join(EXT, "..", "ui") : EXT, path.basename(pn));
    if (/(update|photo)\.html$/.test(pn)) return route.fulfill({ status: 200, contentType: "text/html", body: "<title>send</title>" });
    const type = f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : f.endsWith(".woff2") ? "font/woff2" : "text/javascript";
    return fs.existsSync(f) ? route.fulfill({ status: 200, contentType: type, headers: { "content-security-policy": "script-src 'self'; object-src 'self'" }, body: fs.readFileSync(f) }) : route.fulfill({ status: 404, body: "" }); });
  await ctx.route("https://api.github.com/**", (route) => {
    const q = route.request(), h = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }; if (q.method() === "OPTIONS") return route.fulfill({ status: 200, headers: h, body: "" });
    const p = decodeURIComponent(new URL(q.url()).pathname).replace("/repos/pm-derek/cardcomp-data/contents/", ""), sj = (s, o) => route.fulfill({ status: s, contentType: "application/json", headers: h, body: JSON.stringify(o) });
    assert.strictEqual(q.headers().authorization, "Bearer t0k");
    if (q.method() === "PUT") { const b = JSON.parse(q.postData()); R.puts.push(p); if (p !== "price-curve/rules.json" || R.noSave) return sj(500, {}); if ((b.sha || "") !== (R[p] ? R.sha : "")) return sj(409, {}); R[p] = JSON.parse(Buffer.from(b.content, "base64").toString()); R.sha = "s" + R.puts.length; return sj(200, { content: { sha: R.sha } }); }
    if (typeof R[p] === "number") return sj(R[p], {}); if (!R[p]) return sj(404, {});
    return p === "price-curve/rules.json" ? sj(200, { sha: R.sha, content: Buffer.from(JSON.stringify(R[p])).toString("base64").replace(/(.{40})/g, "$1\n") }) : sj(200, R[p]); });
  await ctx.addInitScript(`window.chrome = { runtime: { getManifest: () => ({ version: "test" }) }, storage: { local: { get: (k, cb) => setTimeout(() => cb({ ghToken: "t0k" }), 0) } } };`);
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message)); page.on("dialog", (d) => { if (d.type() === "beforeunload") return d.accept(); errs.push("dialog"); d.dismiss(); });
  const open = async (o, keep) => { reset(o); await page.goto(ORIGIN + "/update.html"); if (!keep) await page.evaluate(() => localStorage.clear()); await page.goto(ORIGIN + "/console.html"); await page.waitForFunction(() => !document.getElementById("page").hidden || /can't show/.test(document.getElementById("load").textContent)); };
  const txt = (s) => page.$eval(s, (e) => e.textContent), ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k), put = (k, v) => page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [k, v]);
  const box = (i, j) => page.locator(`#plan [data-r="${i}"][data-j="${j}"]`), type = async (i, j, v) => { await box(i, j).fill(String(v)); await box(i, j).press("Enter"); }, plan = (i) => page.$$eval(`#plan [data-r="${i}"]`, (e) => e.map((x) => parseInt(x.value, 10)));
  const savedP = () => page.waitForFunction(() => document.getElementById("sv").textContent === "Saved"), lang = (l) => page.click(`#lang [data-l=${l}]`), tile = (o) => page.click(`.tile[data-o=${o}]`), close = () => page.click("[data-x]");
  const moves = async (l = "E") => { await page.click("#fb"); await page.click(`.chips [data-d=${l}]`); const r = await page.$$eval(".db .r input[type=checkbox]", (e) => e.map((x) => [...x.dataset.k.split("@"), x.checked])); await close(); return new Map(r.map(([i, t, c]) => [i, [Number(t), c]])); };
  const alone = async () => { await tile("s"); const r = await page.$$eval(".db details", (d) => d.flatMap((e) => [...e.querySelectorAll(".r")].map((x) => [x.children[1].textContent, e.querySelector("summary").textContent]))); await close(); return r; };

  console.log("1. what should change, card by card");
  await open(); if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "1.png", fullPage: true });
  let got = new Map(await moves()), left = await alone(); await lang("J"); for (const [k, v] of await moves("J")) got.set(k, v); left = left.concat(await alone()); await lang("E");
  const off = []; for (const c of CARDS) { const g = got.get(c.id), w = left.find((x) => x[0].startsWith(c.name + " ")), is = g ? g[0] : w ? w[1] : "not on the page"; if (c.want === null ? g || w : typeof c.want === "number" ? !g || Math.abs(g[0] - c.want) > 0.006 : g || !w || !w[1].includes(c.want)) off.push(`${c.name}: ${is}, not ${c.want}`); }
  assert.deepStrictEqual(off, []);
  ok(CARDS.length + " cards, each to its price or left alone for its reason");
  for (const [id, [t]] of got) { const c = byId.get(id); assert(t >= Math.min(c.m * K.old, c.p * (1 - K.step)) - 0.011, c.name); assert(t < c.p ? t >= c.m * K.old - 0.011 && t >= c.p * (1 - K.step) - 0.011 : t <= c.p * (1 + K.step) + 0.011, c.name); assert(!(t >= 5 && t <= 5.2) && !(t >= 50 && t <= 52 && c.dl === 0), c.name + " in a fee gap"); if (c.p < 50) assert(t < 50, c.name + " crossed $50"); }
  ok("nothing under the floor, over one step, or in a fee gap"); assert.strictEqual(got.get(by.get("Dear").id)[1], false); assert.strictEqual(got.get(by.get("Old").id)[1], true); assert.strictEqual(got.get(by.get("High big").id)[1], false); assert.strictEqual(got.get(by.get("Beaten low").id)[1], true); assert.strictEqual(got.get(by.get("Nihon high").id)[1], true); ok("a dear card waits for its own tick, and so does a drop on a newer card with no Direct price");
  assert.deepStrictEqual(errs, []); ok("a card's name is text, never code; no script error under the extension's own content rules");

  console.log("2. Direct or not, on every card");
  assert.strictEqual(await txt('#dir [data-p="l"]'), "3 Cheapest on Direct"); assert.strictEqual(await txt('#dir [data-p="b"]'), "4 Beaten on Direct"); await page.click('#dir [data-p="b"]'); assert.strictEqual(await page.$$eval(".db .r", (r) => r.length), 4); assert((await page.$$eval(".db .dc", (r) => r.map((x) => x.textContent))).every((x) => x === "Beaten on Direct"));
  await page.click('.chips [data-d=""]'); await page.fill("#find", "wrong"); assert.strictEqual(await page.$$eval(".db .r", (r) => r.length), 1); await close(); for (const o of ["u", "d", "s"]) { await tile(o); if (o === "s") await page.$$eval(".db details", (d) => d.forEach((x) => { x.open = true; })); assert.strictEqual(await page.$$eval(".db .r", (r) => r.filter((x) => !x.querySelector(".dc")).length), 0); await close(); } ok("counts, a filter, a label on every row, and find a card");

  console.log("3. one list, one hand-off");
  await tile("u"); assert(/No drops will be sent/.test(await txt(".df"))); const say = () => txt(".df span"), up = Number((await say()).match(/^(\d+) of/)[1]); await page.click('.chips [data-d="l"]'); assert(/^1 of 1 ticked/.test(await say())); await page.click('.chips [data-d=""]');
  await page.locator(".db input[type=checkbox]").first().click(); assert((await say()).startsWith(`${up - 1} of `)); await page.click("#go"); await page.waitForURL(/update\.html#console/); const pp = await ls("pcPlan"); assert.strictEqual(pp.rows.length, up - 1); assert(pp.rows.every((r) => r[2] > r[1])); assert.deepStrictEqual(R.puts, []); ok("too low sends raises only, without the one he unticked or the ones he filtered out");
  await open(); await page.click("#fb"); await page.$$eval(".db .r input[type=checkbox]", (e) => e.forEach((x) => { if (!x.checked) x.click(); })); await page.click("#go"); await page.waitForURL(/update\.html#console/); const all = await ls("pcPlan");
  const live = CARDS.map((c) => { const r = Array(16).fill(""); r[0] = c.id; r[1] = "Pokemon"; r[3] = c.name; r[8] = String(c.m); r[9] = String(c.dl); r[12] = String(c.q); r[14] = String(c.p); return r; });
  const cp = PU.puConsolePlan(live, all, {}, Date.now(), 0); assert.strictEqual(cp.stop, ""); assert.deepStrictEqual(cp.skip, []); assert.strictEqual(cp.send.length, all.rows.length); assert(all.rows.some((r) => r[0] === by.get("Dear").id && r[5] === 1)); ok("the Price update page's own checks take every card on the list");
  const sent = all.rows.map((r) => r.slice(0, 3)); await put("pcSent", [{ id: all.id, at: Date.now(), kind: "save", of: 0, keys: [], say: all.say, held: 0, down: 5, d: -5, rows: sent }]); const was = new Map(sent.map(([i, f]) => [i, f])); sent.forEach(([i, , t]) => { byId.get(i).p = t; });
  await open(null, true); assert(/^Your English prices match/.test(await txt("#head")), await txt("#head")); assert(/Sent \d+ prices/.test(await txt("#log"))); ok("after the send: nothing left to change, and it is in the history");
  await page.locator("[data-b]").first().click(); await page.waitForURL(/update\.html#console/); const bk = await ls("pcPlan"); assert.strictEqual(bk.kind, "back"); assert.deepStrictEqual(bk.rows.map((r) => r.slice(0, 3)), sent.map(([i, f, t]) => [i, t, f])); was.forEach((f, i) => { byId.get(i).p = f; }); ok("put the old prices back");

  console.log("4. the plan");
  await open(); assert.deepStrictEqual(await plan(0), P0); const u0 = Number(await txt("#nu")); await type(0, 1, 121); await savedP(); assert.deepStrictEqual(R.puts, ["price-curve/rules.json"]);
  const f1 = R["price-curve/rules.json"]; assert.deepStrictEqual(f1.rules["o|2|E"], st([122, 121, 111, 106, 101, 93])); assert.deepStrictEqual(f1.cn, RULES().cn); assert.deepStrictEqual(f1.rules["o|2|J"], RULES().rules["o|2|J"]); ok("a changed number is saved by itself, in the shape the daily prices read, and only that row");
  await type(0, 4, 110); assert.deepStrictEqual(await plan(0), [122, 121, 111, 110, 110, 93]); await type(0, 0, 105); assert.deepStrictEqual(await plan(0), [105, 105, 105, 105, 105, 93]); ok("a price can't rise as a card gets older: the numbers beside it follow");
  await page.locator("#log [data-u]").first().click(); assert.deepStrictEqual(await plan(0), [122, 121, 111, 110, 110, 93]); await page.locator("#log [data-u]").first().click(); await page.locator("#log [data-u]").first().click(); assert.deepStrictEqual(await plan(0), P0); await savedP(); assert.deepStrictEqual(R["price-curve/rules.json"].rules["o|2|E"], st(P0)); assert.strictEqual(Number(await txt("#nu")), u0); ok("undo, step by step, back to where it was");
  for (const [j, v, rx] of [[0, 96, /97 to 145/], [5, 91, /92 to 100/], [0, 146, /97 to 145/], [0, "11x", /whole number/]]) { await type(0, j, v); assert(rx.test(await txt("#toast")), await txt("#toast")); assert.deepStrictEqual(await plan(0), P0); } ok("a number under the floor, over the top or not a number is refused");
  await lang("C"); await type(0, 0, 100); await savedP(); assert.deepStrictEqual(R["price-curve/rules.json"].cn, [100, 98, 96, 94, 93, 92]); assert.deepStrictEqual(R["price-curve/rules.json"].rules, RULES().rules); ok("the Chinese and Korean row is saved beside the rules, which stay as they were");
  await open(); await page.click("[data-s]"); assert.strictEqual((await plan(0))[0], 126); assert(await page.$eval("#tip", (e) => e.hidden)); ok("the page's one suggestion, in one press");
  // Derek asked about that box, 2026-12-29: speed says nothing about the price of the cheapest Direct copy
  { const D = data(), H = D.health.rows; H.E0.v = "ok"; H.E3 = { v: "fast", at: 105, n: 50, s: 80, go: 131 }; await open({ "cohorts/cohorts.json": D }); assert(await page.$eval("#tip", (e) => e.hidden)); assert(/Leave it/.test(await txt("#s3"))); ok("cheapest on Direct selling fast is never a reason to raise it"); }
  await open({ noSave: 1 }); await type(0, 0, 125); await page.waitForFunction(() => /Not saved/.test(document.getElementById("sv").textContent)); await page.click("#fb"); assert(await page.$eval("#go", (e) => e.disabled)); assert(/isn't saved yet/.test(await txt(".df"))); ok("a plan that isn't saved says so, and nothing can be sent from it"); await close(); R.noSave = 0;
  const other = RULES(); other.rules["o|3|E"].mf = 95; R["price-curve/rules.json"] = other; R.sha = "zz"; await page.click("#sv button"); await page.waitForFunction(() => /changed somewhere else/.test(document.getElementById("sv").textContent)); assert.deepStrictEqual(R["price-curve/rules.json"], other); ok("changed on another computer: never written over");
  await open({ "price-curve/rules.json": null }); assert.deepStrictEqual(await plan(0), [114, 114, 114, 114, 101, 92]); await type(0, 0, 120); await savedP(); assert.deepStrictEqual(Object.keys(R["price-curve/rules.json"].rules), ["o|2|E"]); ok("no plan saved yet: shows the usual schedule, saves only what he sets");

  // Derek, 2026-12-29: "I think it needs to be customizable ... It should be ranges, right? Day 0 to day 3, day 4 to day 7"
  { const heads = () => page.$$eval("#plan thead th", (h) => h.slice(1, -1).map((x) => { const i = x.querySelector("input"); return x.firstChild.textContent + (i ? i.value : ""); })), file = () => R["price-curve/rules.json"], u = async (n) => { for (let i = 0; i < n; i++) await page.locator("#log [data-u]").first().click(); };
    await open(); assert.deepStrictEqual(await heads(), ["Day 0 to 2", "Day 3 to 8", "Day 9 to 17", "Day 18 to 29", "Day 30 to 49", "Day 50+,"]); ok("columns read as ranges of days");
    const m0 = await moves(); await page.locator('#plan [data-e="1"]').fill("6"); await page.keyboard.press("Enter"); await savedP(); assert.deepStrictEqual((await heads()).slice(1, 3), ["Day 3 to 6", "Day 7 to 17"]); assert.deepStrictEqual(file().days.E, [0, 3, 7, 18, 30, 50]); assert.deepStrictEqual(file().rules["o|2|E"].st, [[0, 122], [3, 116], [7, 111], [18, 106], [30, 101]]); assert.deepStrictEqual(file().rules["o|2|J"], RULES().rules["o|2|J"]); assert.deepStrictEqual(file().cn, RULES().cn); assert.deepStrictEqual(file().days.C, K.plan.days); ok("a range's last day can be changed: saved for that language only, in the steps the daily prices read");
    for (const v of ["2", "17", "x"]) { await page.locator('#plan [data-e="1"]').fill(v); await page.keyboard.press("Enter"); await page.waitForTimeout(40); assert(/can end on day 3 to 16/.test(await txt("#toast")), await txt("#toast")); assert.strictEqual((await heads())[1], "Day 3 to 6"); } ok("a day that would swallow the next range is refused");
    await page.click('[data-sp="2"]'); assert.deepStrictEqual((await heads()).slice(1, 5), ["Day 3 to 6", "Day 7 to 12", "Day 13 to 17", "Day 18 to 29"]); assert.deepStrictEqual(await plan(0), [122, 116, 111, 111, 106, 101, 93]); await type(0, 3, 108); await savedP(); assert.deepStrictEqual(file().rules["o|2|E"].st, [[0, 122], [3, 116], [7, 111], [13, 108], [18, 106], [30, 101]]);
    await page.reload(); await page.waitForFunction(() => !document.getElementById("page").hidden); assert.deepStrictEqual(await plan(0), [122, 116, 111, 108, 106, 101, 93]); await page.click('[data-rm="1"]'); await savedP(); assert.deepStrictEqual(await plan(0), [122, 111, 108, 106, 101, 93]); assert.strictEqual((await heads())[0], "Day 0 to 6"); ok("split and remove a range, and they are still there after a reload");
    await u(4); await savedP(); assert.deepStrictEqual(await plan(0), P0); assert.deepStrictEqual(file().rules, RULES().rules); assert.deepStrictEqual([...(await moves())], [...m0]); ok("undo takes the days back too, and every price with them");
    while (await page.$("[data-sp]")) await page.click("[data-sp]"); assert.strictEqual((await heads()).length, 10); while (await page.$("[data-rm]")) await page.click("[data-rm]"); assert.deepStrictEqual(await heads(), ["Day 0 to 49", "Day 50+,"]); await savedP(); await lang("C"); await page.click('[data-rm="1"]'); await savedP(); assert.deepStrictEqual(file().cn.map((x) => x[1]), [101, 96, 94, 93, 92]); assert.deepStrictEqual(file().cn.map((x) => x[0]), file().days.C); await page.reload(); await page.waitForFunction(() => !document.getElementById("page").hidden); await lang("C"); assert.deepStrictEqual(await plan(0), [101, 96, 94, 93, 92]); ok("ten ranges at most, two at least, and the Chinese and Korean row keeps its own"); }

  // Derek, 2026-12-29: "Shouldn't there be a Select All", "having to do all languages all at once to do one price update", "fine-tune adjustments"
  { await open(); await page.click("#fb"); const n = await page.$$eval(".db .r", (r) => r.length); assert(/^Review \d+ price changes$/.test(await txt("#dt"))); assert.strictEqual(await page.$eval(".db .r input[data-k^='" + by.get("Dear").id + "']", (e) => e.checked), false); for (const b of await page.$$eval("[data-all]", (e) => e.filter((x) => x.textContent === "Tick all").map((x) => x.dataset.all))) await page.click(`[data-all="${b}"]`); await page.$$eval(".db .r input[type=checkbox]", (e) => e.filter((x) => !x.checked).slice(0, 1).forEach((x) => x.click()));   // a group of one has no button
    assert.strictEqual(await page.$$eval(".db .r input[type=checkbox]", (e) => e.filter((x) => x.checked).length), n); await page.click("[data-all=dn]"); assert.strictEqual(await txt("[data-all=dn]"), "Tick all"); await page.click("[data-all=dn]"); assert(/Chinese and Korean go second/.test(await txt(".df"))); ok("dear cards start unticked, and each group ticks or unticks in one press");
    await page.click("#go"); await page.waitForURL(/update\.html#console/); const p = await ls("pcPlan"), c = await ls("ptPlan"); assert.strictEqual(p.rows.length + c.rows.length, n); assert.strictEqual(c.rows.length, 4); assert(p.rows.some((r) => r[0] === by.get("Nihon high").id)); assert(p.rows.every((r) => !/^C/.test(r[0]))); assert.strictEqual(p.say.length, 2); ok("one review for every language: English and Japanese in one send, the photo listings handed to theirs");
    const mine = async (name, v) => { const s = `.db [data-m="${by.get(name).id}"]`; await page.fill(s, String(v)); await page.press(s, "Enter"); await page.waitForTimeout(30); return txt("#toast"); }, val = (name) => page.$eval(`.db [data-m="${by.get(name).id}"]`, (e) => e.value);
    await open(); await page.click('[data-p=""]'); assert(/Use \$18\.48 to \$/.test(await mine("Old", 10))); assert.strictEqual(await val("Old"), "18.60"); assert(/\$22\.40/.test(await mine("Low late", 30))); assert(/ticked for your next update/.test(await mine("Low late", 21.5))); await mine("Dear", 112); assert(/Set to \$4\.99/.test(await mine("Follow to a step", 5.1))); assert(!(await page.$(`.db [data-m="${by.get("Reviewed").id}"]`))); await close();
    await page.click("#fb"); assert.strictEqual(await page.$$eval(".db h3", (h) => h[0].textContent.replace(/ (Untick|Tick) all/, "")), "Your own prices (3)"); await page.click("#go"); await page.waitForURL(/update\.html#console/); const q = new Map((await ls("pcPlan")).rows.map((r) => [r[0], r])); assert.strictEqual(q.get(by.get("Low late").id)[2], 21.5); assert.deepStrictEqual(q.get(by.get("Dear").id).slice(1), [125, 112, 100, 0.92, 1]); assert.strictEqual(q.get(by.get("Follow to a step").id)[2], 4.99);
    const cq = PU.puConsolePlan(CARDS.map((c) => { const r = Array(16).fill(""); r[0] = c.id; r[3] = c.name; r[8] = String(c.m); r[9] = String(c.dl); r[12] = String(c.q); r[14] = String(c.p); return r; }), await ls("pcPlan"), {}, Date.now(), 0); assert(!cq.skip.some((x) => ["Low late", "Dear", "Follow to a step"].includes(x[0].name)), JSON.stringify(cq.skip.map((x) => x[1]))); ok("his own price for one card: inside the floor and one step, just under a fee step, taken by the Price update page");
    await open(); await page.click('[data-p=""]'); await mine("Low late", 21.5); await mine("Low late", ""); await close(); assert.strictEqual(await page.$$eval("#ft b", (b) => b.length), 1); assert(!(await moves()).has(by.get("Low late").id)); ok("clearing it puts the card back on the plan"); }

  // a price typed right before a quick press on Go to Send, a price in the fee gap, and what all languages take off together
  { await open(); await page.click("#fb"); await page.fill(`.db [data-m="${by.get("Old").id}"]`, "18.55"); const b = await page.locator("#go").boundingBox(); await page.mouse.move(b.x + 20, b.y + 10); await page.mouse.down(); await page.mouse.up(); await page.waitForURL(/update\.html#console/); assert.strictEqual((await ls("pcPlan")).rows.find((r) => r[0] === by.get("Old").id)[2], 18.55);
    await open(); await page.click("#fb"); await page.fill(`.db [data-m="${by.get("Old").id}"]`, "99"); await page.click("#go"); await page.waitForTimeout(150); assert(/console\.html/.test(page.url())); assert(/Use \$/.test(await txt("#toast"))); ok("a price typed just before Go to Send goes along, and a refused one stops the press");
    const f = by.get("Follow to a step"), o = { p: f.p, m: f.m, dl: f.dl }; Object.assign(f, { p: 5.6, m: 5.55, dl: 0 }); await open(); await page.click('[data-p=""]'); await page.fill(`.db [data-m="${f.id}"]`, "5.15"); await page.press(`.db [data-m="${f.id}"]`, "Enter"); await page.waitForTimeout(40); assert(/pays you less than \$4\.99/.test(await txt("#toast")), await txt("#toast")); Object.assign(f, o); ok("a price just over $5 is refused when $4.99 is under the floor");
    await open({ "price-review/photo-applied.json": { v: 1, runs: [{ at: new Date(Date.now() - 864e5).toISOString(), rows: [["C-gone", 9000, 100, "mine"]] }] } }); await page.click("#fb"); assert(/A week stops at/.test(await txt(".df"))); assert(await page.$eval("#go", (e) => e.disabled)); ok("Chinese and Korean drops count toward the week's limit"); }

  console.log("5. Chinese and Korean");
  await open(); await lang("C"); const cm = await moves("C"); assert.deepStrictEqual([...cm].map(([i, [t]]) => [i, t]), [["C-6", 49.99], ["C-2", 21], ["C-7", 53.99], ["C-5", 23.41]]); assert(/odd listing/.test((await alone()).map((x) => x[1]).join())); ok("% of the going rate, 30% a step at most, not far under the cheapest copy, odd ones left for him");
  await page.click("#fb"); await page.click(".chips [data-d=C]"); await page.click("#go"); await page.waitForURL(/photo\.html#plan/); const pt = await ls("ptPlan"); assert.deepStrictEqual(pt.rows, [["C-6", 60, 49.99], ["C-2", 30, 21], ["C-7", 62, 53.99], ["C-5", 25, 23.41]]); assert.strictEqual(await ls("pcPlan"), null); ok("goes to the CN / KR page, which sends them");
  await open({ "price-review/photo-applied.json": { v: 1, runs: [{ at: ago(30), rows: [["C-2", 40, 30, "mine"]] }] } }); await lang("C"); assert(!(await moves("C")).has("C-2")); ok("a copy that moved less than 6 days ago waits");
  await open({ "price-review/photo-prices.json": 500 }); assert(/couldn't be read/.test(await txt("#note"))); assert(Number(await txt("#nd")) > 0); ok("no Chinese prices: that tab is empty and says so, the rest works");

  console.log("6. guards");
  for (const [w, o, rx] of [["limits missing", { "price-curve/console.json": null }, /price limits couldn't be read.*404/], ["limits odd", { "price-curve/console.json": { v: 1 } }, /price limits file looks wrong/], ["cards missing", { "cohorts/cohorts.json": 500 }, /your cards couldn't be read/], ["rules odd", { "price-curve/rules.json": { v: 2 } }, /saved price plan looks wrong/], ["row odd", { "price-curve/rules.json": Object.assign(RULES(), { cn: [101, 98, 96, 94, 93, 50] }) }, /Chinese and Korean row looks wrong/]]) {
    await open(o); assert(rx.test(await txt("#load")), w + ": " + await txt("#load")); assert(!(await page.isVisible("#foot"))); } ok("a file that is missing or odd: says which, shows no price and no button");
  await open({ "pricecheck.json": price({ checkedAt: ago(30) }) }); await page.click("#fb"); assert(await page.$eval("#go", (e) => e.disabled)); assert(/over a day ago/.test(await txt(".df"))); ok("prices read over a day ago: no button");
  await open(); await put("pcHist", [{ id: "x", at: Date.now() - 2 * 864e5, kind: "save", say: [], down: 9000, d: -9000, held: 0, rows: [["1", 9000, 1]] }]); await open(null, true); await tile("d"); assert(/A week stops at 8%/.test(await txt(".df"))); assert(await page.$eval("#go", (e) => e.disabled)); await close(); await tile("u"); assert(!(await page.$eval("#go", (e) => e.disabled))); ok("the week's limit on drops holds, raises still go");
  await open(); await put("pcList", { edits: { a: {}, b: {} }, rules: {}, done: {} }); await open(null, true); assert(/2 changes waiting on the old one were not carried over/.test(await txt("#note"))); assert.strictEqual(await ls("pcList"), null); ok("the old page's waiting list is dropped, and it says so once");
  // Derek, 2026-12-29: "cant see what the button is up here": the site bar lay over a Close button
  await page.evaluate(() => scrollTo(0, 900)); await page.click("#fb"); assert(await page.evaluate(() => { const b = document.querySelector("[data-x]").getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + 3).closest("button") === document.querySelector("[data-x]"); })); await close(); ok("Close is never under the top bar");
  await page.setViewportSize({ width: 390, height: 800 }); await open(); assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "2.png" }); ok("no sideways scroll on a narrow window");
  console.log("7. Cohorts, for looking only");
  for (const f of ["console.css", "cohorts.css"]) { const c = fs.readFileSync(path.join(__dirname, "../extension/pricing", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""); assert.strictEqual(c.split("{").length, c.split("}").length, f + ": a brace is missing, so the rules after it don't count"); }
  { const D = data(), cn = CARDS.findIndex((c) => c.name.startsWith("Evil")), R2 = []; D.sel = ["ann", "bob"];
    // week listed on day 0: 20 cards, 5 sold on day 2, 5 more on day 10, each paid 10 and brought 15; week listed on day 70: 10 cards, none sold
    for (let i = 0; i < 20; i++) R2.push([cn, 0, 60, 1.1, i % 2 ? "l" : "n", i < 5 ? 2 : i < 10 ? 10 : -1, i < 10 ? 15 : 0, 10, i % 2, 0]);
    for (let i = 0; i < 10; i++) R2.push([0, 70, 10.4, 1.04, "n", -1, 0, 10, 0, 0]);
    D.old = [[cn, 5]]; D.rows = R2; await open({ "cohorts/cohorts.json": D }); R.puts.length = 0; await page.click('.pgs a:has-text("Cohorts")'); await page.waitForFunction(() => !document.getElementById("page").hidden);
    const rows = () => page.$$eval("#piv tbody tr", (a) => a.map((r) => [...r.cells].map((c) => c.textContent.trim()))), w = await rows();
    assert.deepStrictEqual([w.length, w[1][0], w[1][1], w[1][2], w[3][1], w[3][2]], [4, "Week of Oct 12", "20", "50%", "35", "33%"]); assert.deepStrictEqual(w[1].slice(3, 6), ["25%", "25%", "50%"]); assert.deepStrictEqual(w[0].slice(3, 7), ["0%", "0%", "0%", ""]); assert.strictEqual(w[1][10], "75%"); ok("a week's row: cards, sold by day 3, 7 and 14, cash back; no number for a day not reached");
    await page.click("#m2"); assert.deepStrictEqual((await rows())[1].slice(3, 6), ["38%", "38%", "75%"]); ok("cash back by day");
    await page.selectOption("#rb", "d"); await page.click("#piv [data-x] >> nth=1"); assert.deepStrictEqual((await rows()).filter((r) => /Direct/.test(r[0])).map((r) => [r[0], r[1]]), [["Cheapest on Direct", "10"], ["No Direct price", "10"]]); await page.selectOption("#ra", "q"); { const q = (await rows()).map((r) => r[1]); assert.strictEqual(q.pop(), "35"); assert.deepStrictEqual(q.sort(), ["10", "25"]); } await page.selectOption("#fb", "4"); assert.deepStrictEqual((await rows()).pop()[1], "20"); ok("split by Direct, seller and price");
    await page.click("#piv [data-c] >> nth=0"); assert(/Evil <img/.test(await txt("#ct"))); assert(!(await page.$("#ct img"))); await page.keyboard.press("Escape"); assert(!(await page.isVisible("#cards"))); ok("a row's cards, names shown as text; Escape closes them");
    assert.strictEqual(await page.$("input"), null); assert.deepStrictEqual(R.puts, []); assert(!/method\s*:|PUT|pcPlan|sendMessage|tcgplayer\.com/.test(fs.readFileSync(path.join(EXT, "cohorts.js"), "utf8").replace(/^\/\/.*$/gm, ""))); ok("it can't change, save or send anything");
    assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.goto(ORIGIN + "/cohorts.html"); R["cohorts/cohorts.json"] = 500; await page.reload(); await page.waitForFunction(() => /can't show/.test(document.getElementById("load").textContent)); assert(!(await page.isVisible("#page"))); ok("cards missing: says so"); }
  assert.deepStrictEqual(errs, []); await browser.close(); console.log("console: " + n + " checks pass");
})().catch((e) => { console.error(e); process.exit(1); });

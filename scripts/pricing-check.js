// node scripts/pricing-check.js (2026-11-21): CardComp's port vs the Pull Sheet engine, spec cases, channel nets, CSV reader
const fs = require("fs"), vm = require("vm");
const path = require("path"), ROOT = path.join(__dirname, ".."), UP = path.join(ROOT, "docs/pricing") + "/";
const eng = require(UP + "engine.js"), SNAP = JSON.parse(fs.readFileSync(UP + "pricing-settings.snapshot.json", "utf8"));
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const a = html.indexOf("/* ---- List price and channel"), b = html.indexOf("function saleLine(");
const ctx = { console, chan: "low", set: {}, localStorage: { getItem: () => null, setItem() {} }, fetch: async () => ({ ok: false }) };
vm.createContext(ctx);
vm.runInContext(`const getStr=()=>chan; const getNum=(k,d)=>set[k]!=null?set[k]:d; function paintPricingSrc(){}
  function netProceeds(s){ return s*0.86575; } function buildSealedFeeTiers(){ return [{lo:0,hi:Infinity,A:0.86575,B:10.55}]; }
  ${html.slice(a, b)}; this.API={sheetList, saleOf, netRegular, netDirect, eraOf, pricingFromCSV, pricingOK, pricingUse, get P(){ return PRICING; }};`, ctx);
const A = ctx.API; let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? "  ok   " : "  FAIL ") + m); };
// 1. parity with engine.js (copies 1, no cheapest, no Direct Low, no markdown)
const condW = { NM: "Near Mint", LP: "Lightly Played", MP: "Moderately Played", HP: "Heavily Played", DMG: "Damaged" };
const eraY = { WOTC: 2000, EX: 2005, DP: 2008, HGSS: 2010, BW: 2012, XY: 2015, SM: 2018, SWSH: 2021, SV: 2024, ME: 2026 };
let n = 0, diff = [];
for (const m of [0.2, 0.4, 0.41, 0.9, 1, 1.5, 1.8, 2, 2.49, 2.5, 3, 3.7, 4, 4.5, 5, 7, 9.99, 12, 20, 24.99, 38, 42, 43.4, 60, 99, 100, 140, 250, 700, 1500])
  for (const cond of Object.keys(condW)) for (const era of Object.keys(eraY)) {
    const want = eng.listPrice({ market: m, cond: condW[cond], lang: "EN", era, copies: 1 }, SNAP).price;
    const got = A.sheetList(m, { cond, y: eraY[era], s: "x", lang: "en", game: "pkmn" }); n++;
    if (Math.abs(want - got) > 0.001) diff.push(`${m} ${cond} ${era}: engine ${want} ours ${got}`);
  }
ok(!diff.length, `list price matches engine.js on ${n} cases` + (diff.length ? ": " + diff.slice(0, 5).join("; ") : ""));
// 2. spec test cases that do not need Direct / cheapest / copies
const L = (m, cond, y) => A.sheetList(m, { cond, y, s: "x", lang: "en", game: "pkmn" });
const cases = [[0.35, "NM", 2024, 0.5], [1.8, "NM", 2024, 2.34], [4, "NM", 2024, 4.99], [20, "NM", 2000, 27.5], [20, "MP", 2000, 20.6], [42, "NM", 2024, 49.99]];
for (const [m, c, y, w] of cases) ok(L(m, c, y) === w, `$${m} ${c} ${y}: lists $${L(m, c, y)} (spec $${w})`);
// 3. nets by channel (spec section 3 table)
for (const [s, r, d] of [[2.99, 2.77, 1.35], [3.99, 3.64, 2.23], [4.99, 4.5, 3.11]])
  ok(Math.abs(A.netRegular(s) - r) <= 0.011 && Math.abs(A.netDirect(s) - d) <= 0.011, `$${s}: regular $${A.netRegular(s).toFixed(2)} (spec ${r}), Direct $${A.netDirect(s).toFixed(2)} (spec ${d})`);
const s8 = 7.99, s20 = 20; console.log(`     $7.99: regular $${A.netRegular(s8).toFixed(2)}, Direct $${A.netDirect(s8).toFixed(2)} · $20: regular $${A.netRegular(s20).toFixed(2)} Direct $${A.netDirect(s20).toFixed(2)} · $60: regular $${A.netRegular(60).toFixed(2)} Direct $${A.netDirect(60).toFixed(2)}`);
// his two selling costs (Derek, 2026-12-29): $4 signature on a regular sale from $250, insurance 0.8% of a Direct sale
ok(Math.abs((249.99 - A.netRegular(249.99)) - (250 - A.netRegular(250)) + 4) < 0.02 && Math.abs(A.netDirect(100) - (100 - 1.12 - 8.95 - 2.5 - 0.15 - 0.8)) < 1e-9, "a regular sale from $250 pays $4 for the signature; a $100 Direct sale pays $0.80 for insurance");
// 4. channel rules
const so = (m, c, extra) => A.saleOf(m, Object.assign({ cond: c, y: 2024, s: "x", lang: "en", game: "pkmn" }, extra || {}));
ok(so(4.5, "NM").ch === "Direct" && so(4, "MP").ch === "regular" && so(4, "NM", { lang: "jp" }).ch === "regular" && so(1.5, "NM").ch === "regular" && so(4, "NM", { zh: true }).ch === "regular" && so(4, "sealed", { sealed: true }).ch === "regular",
  "Direct only for NM / LP English Pokemon singles listed $2.50+ (MP, JP, under $2.50, Chinese copies, sealed: regular)");
ctx.chan = "mix"; const mx = so(4.5, "NM"); ok(mx.ch === "mix" && Math.abs(mx.net - (mx.dir * 2 / 3 + mx.reg / 3)) < 1e-9, "mix setting: 2/3 Direct + 1/3 regular");
ctx.chan = "reg"; ok(so(4, "NM").net === so(4, "NM").reg, "regular-only setting"); ctx.chan = "low";
// never net less by asking more (Bulbasaur 064/063 JP, 2026-11-25: NM mkt $5.13 b/e $3.35 under LP mkt $4.62 b/e $4.34)
// and the Direct line (Grant Crown Zenith GG, 2026-11-26: NM mkt $2.45 b/e $0.99 under LP mkt $2.38 b/e $2.33)
{ const jn = (m, c) => so(m, c || "NM", { lang: "jp" }); let at = "";
  for (const mode of ["low", "mix", "reg"]) { ctx.chan = mode;
    for (const [c, x] of [["NM", {}], ["LP", {}], ["MP", {}], ["NM", { lang: "jp" }]]) { let prev = 0;
      for (let m = 1.5; m <= 400; m = Math.round((m + 0.01) * 100) / 100) { const n = so(m, c, x).net; if (n < prev - 0.005 && !at) at = mode + " " + c + (x.lang ? " jp" : "") + " $" + m + ": " + prev.toFixed(2) + " -> " + n.toFixed(2); prev = n; } } }
  ctx.chan = "low";
  const nm = jn(5.13), lp = jn(4.62, "LP"), hi = jn(52), gn = so(2.45, "NM"), gl = so(2.38, "LP");
  ok(!at && nm.list === 4.99 && nm.net > lp.net && Math.abs(nm.net - 4.45) < 0.01 && hi.list === 49.98 && gn.list <= 2.49 && gn.ch === "regular" && gn.net > gl.net,
    `net never drops as the market rises (${at || "NM / LP / MP / JP x 3 channel settings, $1.50-400"}): JP NM $5.13 sells at $4.99 nets $${nm.net.toFixed(2)} > LP $4.62 $${lp.net.toFixed(2)}; $52 sells at $49.98; Grant NM $2.45 nets $${gn.net.toFixed(2)} > LP $2.38 $${gl.net.toFixed(2)} (was $0.99 Direct)`); }
// 4b. what a bid assumes (Derek, 2026-12-25): it sells at 100% of market, less fees, shipping and 1% for refunds; the dial scales it
{ const jp = (m) => so(m, "NM", { lang: "jp" }), a0 = jp(20), a1 = (ctx.set = { sellpct: 95 }, jp(20)), h = so(20, "NM", { lang: "jp", hist: true }), a2 = (ctx.set = { losspct: 3 }, jp(20)), wild = (ctx.set = { sellpct: 400, losspct: -5 }, jp(20)); ctx.set = {};
  ok(a0.list === 20 && Math.abs(a0.net - (A.netRegular(20) - 0.20)) < 1e-9, `a $20 card is assumed to sell at $${a0.list} and nets $${a0.net.toFixed(2)}: fees, shipping and $0.20 for refunds off`);
  ok(a1.list === 19 && a1.net < a0.net && h.list === 20 && Math.abs(a2.net - (A.netRegular(20) - 0.60)) < 1e-9, "the dial at 95% assumes $19; a logged win stays at 100%; refunds at 3% take $0.60");
  ok(wild.list === 22 && Math.abs(wild.net - A.netRegular(22)) < 1e-9, "a wild setting is held to 110% of market and 0% refunds");
  const d = so(20, "NM"), old = so(20, "NM", { y: 2000 }); ok(Math.abs(d.net - Math.min(A.netDirect(20), A.netRegular(20)) + 0.20) < 1e-9 && old.net === d.net, "Direct sales lose the 1% too; an old set bids off market like any other (no list price markup)"); }
// 5. era by year + set name at boundary years
const E = (y, s) => A.eraOf({ y, s, lang: "en", game: "pkmn" });
ok(E(2003, "Skyridge") === "WOTC" && E(2003, "Ruby & Sapphire") === "EX" && E(2003, "EX Dragon") === "EX" && E(2007, "Power Keepers") === "EX" && E(2007, "Diamond & Pearl") === "DP" &&
   E(2011, "Call of Legends") === "HGSS" && E(2011, "Black & White") === "BW" && E(2025, "Black Bolt") === "SV" && E(2025, "Phantasmal Flames") === "ME" && E(2025, "Mega Evolution") === "ME" &&
   A.eraOf({ y: 1999, lang: "jp" }) === "other" && A.eraOf({ y: 1999, game: "lorcana" }) === "other", "era: boundary years by set name; Japanese and other games 'other'");
// 6. the CSV reader on a CSV in the spec's shape, built from the snapshot
const esc = (v) => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
const rows = [["group", "key", "value", "what it is"], ["meta", "format", "cardcomp-pricing-1", "format, don't change"], ["meta", "built", "2026-11-20 17:50", "when the tab was built, \"live\""]];
for (const [k, v] of Object.entries(SNAP.setting)) rows.push(["setting", k, v === false ? "FALSE" : v === true ? "TRUE" : v, "a setting, with, commas"]);
for (const t of ["markup", "nd_markup", "copies", "floor_copies"]) { for (const [k, v] of SNAP[t]) rows.push([t, k, v, ""]); rows.push([t, "", "", "unused row"]); }
for (const [k, v] of Object.entries(SNAP.era)) rows.push(["era", k, v, ""]);
for (const [L2, o] of Object.entries(SNAP.lang)) { rows.push(["lang_adjust", L2, o.adjust, ""]); rows.push(["lang_md_days", L2, o.md_days == null ? "" : o.md_days, "blank = no markdowns"]); rows.push(["lang_md_week", L2, o.md_week, ""]); rows.push(["lang_md_max", L2, o.md_max, ""]); }
const csv = rows.map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
const S = A.pricingFromCSV(csv);
const same = JSON.stringify({ s: S.setting, m: S.markup, n: S.nd_markup, c: S.copies, f: S.floor_copies, e: S.era, l: S.lang }) === JSON.stringify({ s: SNAP.setting, m: SNAP.markup, n: SNAP.nd_markup, c: SNAP.copies, f: SNAP.floor_copies, e: SNAP.era, l: SNAP.lang });
ok(A.pricingOK(S) && same && S.built === "2026-11-20 17:50", "CSV reader: the spec's CSV shape reads back to the snapshot exactly (quoted commas, blank keys, blank md_days, TRUE/FALSE)");
ok(!A.pricingOK(Object.assign({}, S, { format: "x" })) && !A.pricingOK(Object.assign({}, S, { markup: [] })) && !A.pricingOK(Object.assign({}, S, { markup: [[1, 4]] })) && !A.pricingOK(Object.assign({}, S, { setting: Object.assign({}, S.setting, { dl_cap_x: 5 }) })),
  "a feed with the wrong format, no markup, a markup out of 0.5-3 or dl_cap_x out of 1-3 is refused");
ok(A.pricingUse(S, "test") && A.P.src === "test" && !A.pricingUse(Object.assign({}, S, { built: "2026-11-01" }), "older") && A.P.src === "test", "newest valid copy wins; an older one does not replace it");
// 7. a played market at or above the condition above it (Gholdengo ex PAR 252, 2026-11-29: NM $27.30, LP $28.55, LP sold $24)
{ const g = (a2, b2) => { const i = html.indexOf(a2), j = html.indexOf(b2, i); return html.slice(i, j); }, now = Date.now(), d = 86400000;
  const cx = { console, Date, $: () => null, CONDS: ["NM", "LP", "MP", "HP", "DMG"], LIVE: {}, LIVE_MAX_DAYS: 60, liveKey: (p, k, c) => p + "|" + c, LIVE_STORE: {
    "1|NM": { r: 1.0349, m: 27.3, nm: 26.38, src: "market", at: now, ls: { p: 26.67, at: now - d }, n: 4, sv: 5 },
    "1|LP": { r: 1.0823, m: 28.55, nm: 26.38, src: "market", at: now, ls: { p: 24, at: now - d }, n: 1, lc: 9, lo: 26.67, sv: 5 },
    "2|NM": { r: 1, m: 20, nm: 20, src: "market", at: now, sv: 5, n: 3, ls: { p: 20, at: now - d } },
    "2|LP": { r: 1.05, m: 21, nm: 20, src: "market", at: now, sv: 5, n: 1, ls: { p: 21, at: now - 40 * d } },
    "3|NM": { r: 1, m: 20, nm: 20, src: "market", at: now, sv: 5, n: 3, ls: { p: 20, at: now - d } },
    "3|LP": { r: 0.95, m: 19, nm: 20, src: "market", at: now, sv: 5, n: 2, ls: { p: 19, at: now - d } },
    "4|NM": { r: 1, m: 192.33, nm: 192.33, src: "market", at: now, n: 17, lc: 42, lo: 157.99, sv: 20, ls: { p: 120, at: now - 4 * d },
      ss: [[120, now - 4 * d], [158.97, now - 5 * d], [131.3, now - 18 * d], [158.97, now - 20 * d], [170, now - 27 * d]] },
    "5|NM": { r: 1, m: 192.33, nm: 192.33, src: "market", at: now, n: 17, lc: 42, lo: 185, sv: 20,
      ss: [[120, now - 4 * d], [158.97, now - 5 * d], [131.3, now - 18 * d], [158.97, now - 20 * d], [170, now - 27 * d]] },
    "6|NM": { r: 1, m: 100, nm: 100, src: "market", at: now, n: 3, lc: 10, lo: 80, sv: 20,
      ss: [[60, now - 4 * d], [70, now - 5 * d], [80, now - 200 * d]] },
    "7|NM": { r: 1, m: 6, nm: 6, src: "market", at: now, n: 12, lc: 30, lo: 3.5, sv: 20,
      ss: [[3.8, now - 1 * d], [4.2, now - 2 * d], [4.5, now - 3 * d], [4.9, now - 5 * d], [5.1, now - 6 * d]] },
    "8|NM": { r: 1, m: 40, nm: 40, src: "market", at: now, n: 9, lc: 12, lo: 30, sv: 20,
      ss: [[38, now - 1 * d], [30, now - 3 * d], [28, now - 6 * d], [30, now - 9 * d], [29, now - 12 * d]] },
    "10|NM": { r: 1, m: 40, nm: 40, src: "market", at: now, n: 9, lc: 12, lo: 30, sv: 20,
      ss: [[30, now - 1 * d], [36, now - 3 * d], [28, now - 6 * d], [30, now - 9 * d], [29, now - 12 * d]] },
    "9|NM": { r: 1, m: 40, nm: 40, src: "market", at: now, n: 5, lc: 12, lo: 30, sv: 20,
      ss: [[28, now - 3 * d], [30, now - 6 * d], [29, now - 45 * d], [30, now - 60 * d], [31, now - 80 * d]] } } };
  // 11-19: crowded under the market (7c), base Pikachu EX XY174; 21-27: rising sales (7d), base Mew XY192 MP
  const pk = (o) => Object.assign({ r: 1, m: 89.88, nm: 89.88, src: "market", at: now, n: 10, lc: 24, lo: 43.01, l3: 59.97, sv: 100,
    ss: [[62, now - 13 * d], [69.95, now - 24 * d], [259.99, now - 30 * d], [259.99, now - 30 * d], [104.5, now - 36 * d]] }, o);
  const mw = (o) => Object.assign({ r: 1, m: 47.45, nm: 47.45, src: "market", at: now, n: 8, lc: 5, lo: 95, sv: 40,
    ss: [[64.99, now - 11 * d], [58.64, now - 13 * d], [55, now - 18 * d], [54.51, now - 18 * d], [49.95, now - 18 * d]] }, o);
  Object.assign(cx.LIVE_STORE, { "11|NM": pk(), "12|NM": pk({ l3: undefined }), "13|NM": pk({ l3: 85 }),
    "14|NM": pk({ ss: [[88, now - 2 * d], [62, now - 13 * d], [60, now - 20 * d]] }), "15|NM": pk({ ss: [[62, now - 13 * d]] }),
    "16|NM": pk({ m: 20, nm: 20, lo: 12, l3: 13, ss: [[13, now - 2 * d], [14, now - 5 * d], [21, now - 9 * d]] }),
    "17|NM": pk({ at: now - 10 * d }), "18|NM": pk({ ss: [[50, now - 13 * d], [52, now - 24 * d], [260, now - 30 * d]] }),
    "19|NM": pk({ ss: [[62, now - 70 * d], [69.95, now - 80 * d]] }),
    "21|NM": mw(), "22|NM": mw({ lo: 50 }), "23|NM": mw({ ss: [[50, now - 1 * d], [58, now - 2 * d], [60, now - 3 * d], [61, now - 4 * d]] }),
    "24|NM": mw({ ss: [[60, now - 5 * d], [60, now - 5 * d], [60, now - 5 * d]] }), "25|NM": mw({ ss: [[150, now - 5 * d], [160, now - 6 * d], [155, now - 7 * d]] }),
    "26|NM": mw({ ss: [[60, now - 5 * d], [61, now - 45 * d], [62, now - 50 * d]] }), "27|NM": mw({ at: now - 3 * d }),
    // 31-35: the wrong bids the review of 2026-12-22 found (a crowd or a rise leaking into other conditions, a price falling after the read)
    "31|NM": pk(), "31|LP": pk({ r: 34 / 89.88, m: 34, n: 0, sv: 40, lo: 20, l3: 22, lc: 3, ss: [] }), "32|LP": pk({ r: 34 / 89.88, m: 34, n: 0, sv: 40, lo: 20, l3: 22, lc: 3, ss: [] }),
    "33|NM": mw(), "33|LP": mw({ r: 52 / 47.45, m: 52, n: 1, lo: 60, ss: [[45, now - 50 * d]], ls: { p: 45, at: now - 50 * d } }),
    "34|NM": mw({ lo: 50 }), "34|LP": mw({ r: 52 / 47.45, m: 52, n: 1, lo: 60, ss: [[45, now - 50 * d]], ls: { p: 45, at: now - 50 * d } }),
    "35|NM": mw({ m: 50, nm: 50, lo: 55, ss: [[55, now - 2 * d], [55, now - 4 * d], [56, now - 6 * d], [55, now - 9 * d], [54, now - 12 * d]] }),
    "36|NM": mw({ m: 20, nm: 20, lo: 24, ss: [[26, now - 1 * d], [26, now - 3 * d], [26, now - 5 * d]] }) });
  vm.createContext(cx); vm.runInContext("const CROWD_AT=new Map(), CUT_NM=new Set();" + g("const TIERS", "/* ---- Bid Math v2") + g("function liveFor", "function liveAge") + g("function staleMarket", "// The line under each") + g("const INV_SALE_DAYS", "// NM price of a card") + "this.CP=condPrices; this.CROWD=CROWD_AT;", cx);
  const p1 = cx.CP(26.38, "Holofoil", 2023, 1), p2 = cx.CP(20, "Holofoil", 2023, 2), p3 = cx.CP(20, "Holofoil", 2023, 3);
  ok(Math.abs(p1[0].atc - 27.3) < 0.01 && p1[1].atc === 24 && p1[1].cap && Math.abs(p2[1].atc - 17) < 0.01 && Math.abs(p3[1].atc - 19) < 0.01 && !p3[1].cap,
    `played market over the condition above is not used: Gholdengo LP $${p1[1].atc.toFixed(2)} (last sale, NM $${p1[0].atc.toFixed(2)}); old sale -> NM x 85% $${p2[1].atc.toFixed(2)}; an LP read under NM kept ($${p3[1].atc.toFixed(2)})`);
  // 7b. a market over its sales (Mew ex 205/165 SV2a SAR, 2026-12-18: NM market $192.33, 5 sales $120-170 in 27 days, 42
  //     listed from $157.99): priced at the sales median $158.97, never a listing. Tightened the same evening (Derek: cheap
  //     cards get undercut and still sell at market; "a clear trend that multiple recent sales are lower and that lowest
  //     listed is also lower"): $10+ only, 3+ sales in 30 days, newest 3 sales and the cheapest listing all 15%+ under market.
  const P = (m, k) => cx.CP(m, "Holofoil", 2023, k);
  const p4 = P(192.33, 4), p5 = P(192.33, 5), p6 = P(100, 6), p7 = P(6, 7), p8 = P(40, 8), p9 = P(40, 9), p10 = P(40, 10);
  ok(Math.abs(p4[0].atc - 158.97) < 0.01 && p4[0].over && p4[0].over.by === "sold" && p4[1].atc <= p4[0].atc,
    `market over its falling sales: Mew NM $192.33 -> $${p4[0].atc.toFixed(2)} (sales median $158.97), LP $${p4[1].atc.toFixed(2)} under it`);
  ok(Math.abs(p5[0].atc - 192.33) < 0.01 && !p5[0].over, "sales lower but the cheapest listing ($185) is not: market kept");
  ok(Math.abs(p6[0].atc - 100) < 0.01 && !p6[0].over, "only 2 sales in 30 days: market kept");
  ok(Math.abs(p7[0].atc - 6) < 0.01 && !p7[0].over, "a $6 card undercut to $3.50 with falling sales: market kept (under $10)");
  ok(Math.abs(p8[0].atc - 40) < 0.01 && !p8[0].over, "newest sale $38 near the $40 market: market kept");
  ok(Math.abs(p10[0].atc - 40) < 0.01 && !p10[0].over, "one of the newest 3 sales ($36) near market: market kept");
  ok(Math.abs(p9[0].atc - 40) < 0.01 && !p9[0].over, "only 2 of 5 sales in the last 30 days: market kept");
  // 7c. crowded under the market (Derek, 2026-12-21): 3 sellers and the newest 2 sales all 15%+ under a $25+ market
  const Q = (k, m) => P(m, k)[0], near = (r, v) => Math.abs(r.atc - v) < 0.01, order = (r) => r.every((x, i) => !i || x.atc <= r[i - 1].atc + 1e-9);
  ok(near(Q(11, 89.88), 59.97) && Q(11, 89.88).over.by === "crowd" && order(P(89.88, 11)), "crowded: Pikachu EX NM $89.88 -> $59.97 (3rd cheapest seller), the conditions below stay under it");
  ok(near(Q(18, 89.88), 51), "crowded, sales under the listings: the 2 sales' average ($51), not the listing");
  for (const [k, m, why] of [[12, 89.88, "no 3rd seller read"], [13, 89.88, "3rd seller near market"], [14, 89.88, "newest sale near market"], [15, 89.88, "one sale only"],
    [16, 20, "a $20 card"], [17, 89.88, "a read 10 days old"], [19, 89.88, "both sales over 60 days old"]]) ok(near(Q(k, m), m) && !Q(k, m).over, `not crowded, market kept: ${why}`);
  const cr = cx.CROWD.get("11|Holofoil|NM"); ctx.set = { sellpct: 110 };   // only a dial over 100% could assume more than the crowd
  const plain = so(59.97, "NM"), held = so(59.97, "NM", { crowd: [cr] });
  ok(cr && Math.abs(cr.at - 59.97) < 0.01 && held.list <= 59.97 && held.net < plain.net && so(80, "NM", { crowd: [cr] }).list === so(80, "NM").list,
    `crowded: the sale is assumed at the crowd's price at most ($${held.list}, else $${plain.list} at 110%); another price is untouched`); ctx.set = {};
  // 7d. market behind rising sales (Derek, 2026-12-21): the mirror, held to 25% over the market
  const up = P(47.45, 21), flat = P(47.45, 26);
  ok(near(up[0], 55) && up[0].over.by === "rising" && Math.abs(up[1].atc - flat[1].atc) < 0.01 && order(up), "rising: Mew XY192 $47.45 -> $55 (sales median), the conditions below do not rise with it");
  ok(near(Q(25, 47.45), 47.45 * 1.25), "rising: three $150+ sales on a $47 market raise it 25% at most");
  for (const [k, why] of [[22, "cheapest listing near market"], [23, "newest sale near market"], [24, "all sales on one day"], [26, "one sale in 30 days"], [27, "a read 3 days old"]])
    ok(near(Q(k, 47.45), 47.45) && !Q(k, 47.45).over, `not rising, market kept: ${why}`);
  const c1 = P(89.88, 31), c0 = P(89.88, 32);
  ok(near(c1[0], 59.97) && c1.every((r, i) => r.atc <= c0[i].atc + 1e-9), `a crowded NM raises no condition below it (LP $${c1[1].atc.toFixed(2)}, without the crowd $${c0[1].atc.toFixed(2)})`);
  const r1 = P(47.45, 33), r0 = P(47.45, 34);
  ok(near(r1[0], 55) && r1.slice(1).every((r, i) => near(r, r0[i + 1].atc)), `a rising NM moves no condition below it, also with an LP market above the old NM (${r1.map((r) => r.atc.toFixed(2))} vs ${r0.map((r) => r.atc.toFixed(2))})`);
  ok(near(Q(35, 47), 47) && near(Q(35, 50), 50), "a catalog price that falls after the read does not look like rising sales");
  const rc = P(20, 36)[0], hold = cx.CROWD.get("36|Holofoil|NM"), W = { y: 2002 }, was = so(20, "NM", W), nowS = so(rc.atc, "NM", Object.assign({ crowd: [hold] }, W));
  ok(near(rc, 24) && nowS.list <= Math.max(24, was.list) + 1e-9 && nowS.net >= was.net - 1e-9, `rising: the assumed sale is not over the cheapest listing ($24) unless the plain market's already was ($${was.list} -> $${nowS.list})`);
}

// 8. Following another seller's Direct Low lists exactly 1 cent under it, never snapped further down (Pikachu, 2026-12:
//    Direct Low $7.05 -> 1 cent under $7.04 -> the 1% ".99 charm" snapped it to $6.99; the other seller then went under
//    that, the next round followed them down and snapped again: a ratchet). engine.js mirrors the Pull Sheet, which still
//    snaps. Fixing it changes prices, so it waits on Derek's Merge (Pull Sheet first, then this copy). Until then
//    KNOWN_DL_SNAP keeps the gap printed as a FLAG on every run without failing the checks; once engine.js lists 1 cent
//    under, the check fails until KNOWN_DL_SNAP is set to false, and from then on any snap is a failure.
const KNOWN_DL_SNAP = true;
{ const S2 = JSON.parse(JSON.stringify(SNAP)), follow = [];
  // market, Direct Low held by another seller (above our own price, under the cap = market x1.5 + $2)
  for (const [m, dl] of [[4, 7.05], [4, 5.10], [40, 51.50], [8, 12.37], [20, 25.02]]) {
    const r = eng.listPrice({ market: m, cond: "Near Mint Holofoil", lang: "EN", era: "SV", copies: 1, directLow: dl, mine: false }, S2);
    const want = Math.round((dl - 0.01) * 100) / 100;
    follow.push({ m, dl, want, got: r.price, right: Math.abs(r.price - want) < 0.001 });
  }
  const wrong = follow.filter((f) => !f.right), say = (f) => `Direct Low $${f.dl.toFixed(2)} (mkt $${f.m}) lists $${f.got.toFixed(2)}, want $${f.want.toFixed(2)}`;
  if (!KNOWN_DL_SNAP) ok(!wrong.length, "following a Direct Low lists exactly 1 cent under it, no .99 snap" + (wrong.length ? ": " + wrong.map(say).join("; ") : ` (${follow.length} cases)`));
  else if (wrong.length) console.log("  FLAG following a Direct Low still snaps (known, waits on Derek's Merge): " + wrong.map(say).join("; "));
  else ok(false, "engine.js now lists 1 cent under every Direct Low: set KNOWN_DL_SNAP = false in scripts/pricing-check.js so a snap fails from now on");
}

// 9. New sets bid on a share of market by days since release (Derek, 2026-12-25), older sets and unknown dates on all of it
{ const day = (n) => { const t = new Date(); t.setDate(t.getDate() - n); return [t.getFullYear(), String(t.getMonth() + 1).padStart(2, "0"), String(t.getDate()).padStart(2, "0")].join("-"); };
  const at = (n, m, o) => { vm.runInContext(`REL={en:{X:${JSON.stringify(n == null ? "" : day(n))}},jp:{X:${JSON.stringify(n == null ? "" : day(n))}}}`, ctx); return A.saleOf(m, Object.assign({ cond: "NM", y: 2026, s: "X", lang: "en", game: "pkmn" }, o)).list; };
  const is = (got, want, what) => ok(got.every((x, i) => Math.abs(x - want[i]) < 0.006), what + ": " + got.join(" / ") + (got.every((x, i) => Math.abs(x - want[i]) < 0.006) ? "" : ", want " + want.join(" / ")));
  const ages = [-30, 0, 7, 8, 14, 15, 30, 31, 60, 61, 180, 181, null];
  is(ages.map((n) => at(n, 40)), [30, 30, 30, 32, 32, 34, 34, 36, 36, 38, 38, 40, 40], "a $40 card by the set's age, " + ages.map((n) => n == null ? "no date" : n).join(" / "));
  is(ages.map((n) => at(n, 20)), [14, 14, 14, 15, 15, 16, 16, 17, 17, 19, 19, 20, 20], "a $20 card");
  is([0, 7, 8, 14, 15, 61, 181].map((n) => at(n, 40, { lang: "jp" })), [20, 20, 26, 26, 34, 38, 40], "Japanese, $40");
  is([at(0, 40, { hist: true }), at(0, 40, { sealed: true }), at(0, 40, { game: "onepiece" }), at(0, 40, { s: "Y" }), at(0, 40, { zh: true })], [40, 40, 40, 40, 40], "logged wins, sealed, other games, other sets and Chinese copies keep all of it");
  let last = 0, down = ""; for (let m = 1; m < 60; m += 0.01) { const n = (at.n = m, A.saleOf(m, { cond: "NM", y: 2026, s: "X", lang: "en", game: "pkmn" }).net); if (n < last - 1e-9) down = down || m.toFixed(2); last = n; }
  ok(!down, "a dearer card of a new set never nets less" + (down ? " (from $" + down + ")" : ""));
}

console.log(bad ? bad + " FAILED" : "all ok");

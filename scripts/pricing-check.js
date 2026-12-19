// node scripts/pricing-check.js (2026-11-21): CardComp's port vs the Pull Sheet engine, spec cases, channel nets, CSV reader
const fs = require("fs"), vm = require("vm");
const path = require("path"), ROOT = path.join(__dirname, ".."), UP = path.join(ROOT, "docs/pricing") + "/";
const eng = require(UP + "engine.js"), SNAP = JSON.parse(fs.readFileSync(UP + "pricing-settings.snapshot.json", "utf8"));
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const a = html.indexOf("/* ---- List price and channel"), b = html.indexOf("function saleLine(");
const ctx = { console, chan: "low", localStorage: { getItem: () => null, setItem() {} }, fetch: async () => ({ ok: false }) };
vm.createContext(ctx);
vm.runInContext(`const getStr=()=>chan; function paintPricingSrc(){}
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
for (const [s, r, d] of [[2.99, 2.77, 1.38], [3.99, 3.64, 2.26], [4.99, 4.5, 3.15]])
  ok(Math.abs(A.netRegular(s) - r) <= 0.011 && Math.abs(A.netDirect(s) - d) <= 0.011, `$${s}: regular $${A.netRegular(s).toFixed(2)} (spec ${r}), Direct $${A.netDirect(s).toFixed(2)} (spec ${d})`);
const s8 = 7.99, s20 = 20; console.log(`     $7.99: regular $${A.netRegular(s8).toFixed(2)}, Direct $${A.netDirect(s8).toFixed(2)} · $20: regular $${A.netRegular(s20).toFixed(2)} Direct $${A.netDirect(s20).toFixed(2)} · $60: regular $${A.netRegular(60).toFixed(2)} Direct $${A.netDirect(60).toFixed(2)}`);
// 4. channel rules
const so = (m, c, extra) => A.saleOf(m, Object.assign({ cond: c, y: 2024, s: "x", lang: "en", game: "pkmn" }, extra || {}));
ok(so(4, "NM").ch === "Direct" && so(4, "MP").ch === "regular" && so(4, "NM", { lang: "jp" }).ch === "regular" && so(1.5, "NM").ch === "regular" && so(4, "NM", { zh: true }).ch === "regular" && so(4, "sealed", { sealed: true }).ch === "regular",
  "Direct only for NM / LP English Pokemon singles listed $2.50+ (MP, JP, under $2.50, Chinese copies, sealed: regular)");
ctx.chan = "mix"; const mx = so(4, "NM"); ok(mx.ch === "mix" && Math.abs(mx.net - (mx.dir * 2 / 3 + mx.reg / 3)) < 1e-9, "mix setting: 2/3 Direct + 1/3 regular");
ctx.chan = "reg"; ok(so(4, "NM").net === so(4, "NM").reg, "regular-only setting"); ctx.chan = "low";
// never net less by asking more (Bulbasaur 064/063 JP, 2026-11-25: NM mkt $5.13 b/e $3.35 under LP mkt $4.62 b/e $4.34)
// and the Direct line (Grant Crown Zenith GG, 2026-11-26: NM mkt $2.45 b/e $0.99 under LP mkt $2.38 b/e $2.33)
{ const jn = (m, c) => so(m, c || "NM", { lang: "jp" }); let at = "";
  for (const mode of ["low", "mix", "reg"]) { ctx.chan = mode;
    for (const [c, x] of [["NM", {}], ["LP", {}], ["MP", {}], ["NM", { lang: "jp" }]]) { let prev = 0;
      for (let m = 1.5; m <= 400; m = Math.round((m + 0.01) * 100) / 100) { const n = so(m, c, x).net; if (n < prev - 0.005 && !at) at = mode + " " + c + (x.lang ? " jp" : "") + " $" + m + ": " + prev.toFixed(2) + " -> " + n.toFixed(2); prev = n; } } }
  ctx.chan = "low";
  const nm = jn(5.13), lp = jn(4.62, "LP"), hi = jn(52), gn = so(2.45, "NM"), gl = so(2.38, "LP");
  ok(!at && nm.list === 4.99 && nm.net > lp.net && Math.abs(nm.net - 4.50) < 0.01 && hi.list === 49.98 && gn.list === 2.49 && gn.ch === "regular" && gn.net > gl.net,
    `net never drops as the market rises (${at || "NM / LP / MP / JP x 3 channel settings, $1.50-400"}): JP NM $5.13 lists $4.99 nets $${nm.net.toFixed(2)} > LP $4.62 $${lp.net.toFixed(2)}; $52 lists $49.98; Grant NM $2.45 lists $2.49 nets $${gn.net.toFixed(2)} > LP $2.38 $${gl.net.toFixed(2)} (was $0.99 Direct)`); }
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
  vm.createContext(cx); vm.runInContext(g("const TIERS", "/* ---- Bid Math v2") + g("function liveFor", "function liveAge") + g("function staleMarket", "// The line under each") + g("const INV_SALE_DAYS", "// NM price of a card") + "this.CP=condPrices;", cx);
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

console.log(bad ? bad + " FAILED" : "all ok");

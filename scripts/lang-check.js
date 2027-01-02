// Checks for the "Japanese, Chinese and Korean scans" page (extension/pricing/lang*.js). No network, made-up cards.
// Run: node scripts/lang-check.js          (SHOT=/tmp/dir also saves pictures)
//  1. lang-core: a Japanese pick needs the printed number plus the set code or total, and names one card; a name alone is
//     never a pick; a name that disagrees is flagged; Chinese / Korean show the sifter's English card with his title;
//     photo addresses are built from numbers only.
//  2. The page reads only: its source has no push, no write address, no HTML built from text, no message listener.
//  3. In Chromium with a mocked TCGplayer, catalog and card reader: every scan shows beside a pick or blank, nothing is
//     confirmed until he taps, only an offered card can be chosen, taps survive a reload, the copied list is stack order.
const assert = require("assert"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const EXT = path.join(__dirname, "..", "extension"), L = require(path.join(EXT, "pricing", "lang-core.js"));
let n = 0; const ok = (name) => { n++; console.log("  ok  " + name); };

const CARDS = [
  { id: "a", lang: "jp", n: "Ditto 309 190", s: "SV4a: Shiny Treasure ex", num: "309", pid: 9001 },
  { id: "b", lang: "jp", n: "Snorlax 310 190", s: "SV4a: Shiny Treasure ex", num: "310", pid: 9002 },
  { id: "c", lang: "jp", n: "Snorlax 310 190", s: "SV4a: Shiny Treasure ex", num: "310", pid: 9003 },
  { id: "d", lang: "jp", n: "Mewtwo ex 134 103", s: "M6a: MEGA Expansion", num: "134", pid: 9004 },
  { id: "e", lang: "jp", n: "Throh 134 086", s: "SV11B: Black Bolt", num: "134", pid: 9005 },
  { id: "f", n: "Ditto", s: "Paldean Fates", num: "309", pid: 9006 },                       // English: never a Japanese pick
  { id: "g", lang: "jp", n: "Shiny Box", s: "SV4a: Shiny Treasure ex", num: "", pid: 9007, sealed: 1 },
  { id: "h", lang: "jp", n: "Pikachu", s: "Old Promo", num: "1", pid: 9008 },
  { id: "i", lang: "jp", n: "Pidgey Master Ball Pattern", s: "SV2a: Pokemon Card 151", num: "16", pid: 9009 },   // the plain Pidgey is under $1.50: not in the catalog
  { id: "j", lang: "jp", n: "Wailord", s: "SM2+: Facing a New Trial", num: "16", pid: 9010 },
  { id: "k", lang: "jp", n: "Pikachu 016 049", s: "SM11b: Dream League", num: "16", pid: 9011 },
  { id: "l", lang: "jp", n: "Sigilyph", s: "BW8: Spiral Force", num: "57", pid: 9012 },
  { id: "m", lang: "jp", n: "Golurk", s: "BW8: Thunder Knuckle", num: "12", pid: 9013 },
  { id: "n", lang: "jp", n: "Poliwrath", s: "Expansion Pack", num: "", y: 1996, pid: 9014 },                 // old sets carry no card number
  { id: "o", lang: "jp", n: "Poliwrath", s: "Crossing the Ruins...", num: "", y: 2000, pid: 9015 },
  { id: "p", lang: "jp", n: "Poliwrath Master Ball Pattern", s: "SV2a: Pokemon Card 151", num: "62", y: 2023, pid: 9016 },
  { id: "q", lang: "jp", n: "Dark Magneton", s: "Rocket Gang", num: "", y: 1997, pid: 9017 },
];
const idx = L.lgIndex(CARDS);
const ITEMS = [
  { batchId: 77, batchItemId: 501, sequenceId: 1, name: "Noctowl", setName: "SV: Test", cardNumber: "078/131", legacyCatalogId: "610433", condition: "Near Mint", matched: false },
  { batchId: 77, batchItemId: 502, sequenceId: 2, name: "Dodrio", setName: "SV: Test", cardNumber: "085/165", legacyCatalogId: "516654", condition: "Near Mint", matched: false },
  { batchId: 77, batchItemId: 503, sequenceId: 3, name: "Houndour - 204/197", setAbbreviation: "OBF", cardNumber: "204/197", legacyId: 509951, condition: "Near Mint", confidence: "Good", matched: true },
  { batchId: 77, batchItemId: 504, sequenceId: 4, name: "Pikachu <img src=x onerror=alert(1)>", setAbbreviation: "X", cardNumber: "1", legacyId: 111, condition: "Lightly Played", confidence: "Good", matched: true },
  { batchId: 77, batchItemId: 505, sequenceId: 5, name: "Gengar ex - 154/128", setAbbreviation: "30C", cardNumber: "154/128", legacyId: 717610, condition: "Near Mint", confidence: "Good", matched: true },
  { batchId: 77, batchItemId: 507, sequenceId: 7, name: "Dodrio", setName: "SV: Test", cardNumber: "085/165", legacyCatalogId: "516654", condition: "Near Mint", matched: false },
  { batchId: 77, batchItemId: 506, sequenceId: 6, name: "Mew ex - 053", setAbbreviation: "SVP", cardNumber: "053", legacyId: 518871, condition: "Near Mint", confidence: "Good", matched: true },
];
const READS = {
  501: { name: "Ditto", lang: "jp", num: "309", total: "190", set: "sv4a" },
  502: { name: "Snorlax", lang: "jp", num: "310", total: "190", set: "sv4a" },
  503: { name: "Houndour", lang: "zh", num: "134", total: "129", set: "CSV5C" },
  504: { name: "Pikachu", lang: "jp", num: "", total: "", set: "" },
  505: { name: "Mimikyu", lang: "ko", num: "154", total: "128", set: "" },
  506: { name: "Mew ex", lang: "en", num: "053", total: "", set: "" },
  507: { name: "Dodrio", lang: "zh", num: "085", total: "165", set: "" },
};
const long = (r) => ({ name: r.name, language: r.lang, number: r.num, total: r.total, set: r.set, card_visible: true });

(async () => {
  console.log("1. lang-core");
  const jp = (r) => L.lgMatchJp(long(r), idx);
  let m = jp(READS[501]); assert.strictEqual(m.pick.pid, 9001); ok("number + set code + the same name names one Japanese card");
  m = jp({ name: "Ditto", lang: "jp", num: "0309", total: "190", set: "" }); assert.strictEqual(m.pick.pid, 9001); ok("number + total works when the card prints no set code; leading zeros ignored");
  m = jp({ name: "Noctowl", lang: "jp", num: "309", total: "190", set: "sv4a" }); assert.strictEqual(m.pick, null); assert.deepStrictEqual(m.also.map((c) => c.pid), [9001]); assert(/Look closely/.test(m.why)); ok("a name that disagrees with the number's card: offered with a warning, never the pick");
  // Derek's first real batch, 2026-12-31: old Japanese cards print the Pokedex number ("062"), and CardComp lists them with no number
  m = jp({ name: "Poliwrath", lang: "jp", num: "062", total: "", set: "" }); assert.strictEqual(m.pick, null); assert.deepStrictEqual(m.also.map((c) => c.pid), [9014, 9015, 9016]); assert(/Pokedex number/.test(m.why));
  m = jp({ name: "Dark Magneton", lang: "jp", num: "082", total: "", set: "" }); assert.strictEqual(m.pick, null); assert.deepStrictEqual(m.also.map((c) => c.pid), [9017]);
  m = jp({ name: "Dark Magneton", lang: "jp", num: "", total: "", set: "" }); assert.strictEqual(m.pick, null); assert.deepStrictEqual(m.also.map((c) => c.pid), [9017]);
  // Derek's Shaymin, 2026-12-31: number fits, CardComp's name is other words around the same Pokemon: a choice with the reason, never a pick
  { const ixs = L.lgIndex(CARDS.concat([{ id: "s1", n: "Icy Skys Shaymin", s: "11th Movie Commemoration Set", num: "777", pid: 9901, lang: "jp" }, { id: "s2", n: "Piplup", s: "Other Set", num: "777", pid: 9902, lang: "jp" }]));
    let q = L.lgMatchJp({ name: "Shaymin (Sky Forme)", number: "777", total: "009", set: "" }, ixs); assert.strictEqual(q.pick, null); assert.deepStrictEqual(q.also.map((c) => c.pid), [9901]); assert(/not the name read on the scan/.test(q.why));
    q = L.lgMatchJp({ name: "Gyarados VMAX", number: "777", total: "", set: "" }, L.lgIndex(CARDS.concat([{ id: "v1", n: "Sandaconda VMAX", s: "X", num: "777", pid: 9903, lang: "jp" }]))); assert.strictEqual(q.also.length, 0, "a suffix like VMAX is not a shared name");
    q = L.lgMatchJp({ name: "Victreebel", number: "777", total: "009", set: "" }, ixs); assert.strictEqual(q.pick, null); assert.strictEqual(q.also.length, 0);
    q = L.lgMatchJp({ name: "Sky Forme", number: "777", total: "", set: "" }, ixs); assert.strictEqual(q.also.length, 0); ok("number fits but the name reads differently: offered only when the Pokemon's name is shared, never picked"); }
  m = jp({ name: "Poliwrath", lang: "jp", num: "062", total: "165", set: "sv2a" }); assert(!m.also.some((c) => c.pid === 9014)); ok("old cards with no card number: offered by name, oldest first, never picked; a card that prints a set code is not offered them");
  { // Derek, 2026-12-31: the sifter's English match votes on which old Japanese set; a vote, never the pick
    const tw = L.lgParseTwins('x\nconst EN_TO_JP_NAMES = {\n // old sets\n "base":["Expansion Pack"], "team rocket":["Rocket Gang"],\n};\ny'); assert.deepStrictEqual(Object.assign({}, tw), { base: ["Expansion Pack"], "team rocket": ["Rocket Gang"] });
    assert.strictEqual(L.lgParseTwins("nothing here"), null); assert.strictEqual(L.lgParseTwins('const EN_TO_JP_NAMES = {\n "a": alert(1)\n};'), null);
    const ix = L.lgIndex(CARDS.concat([{ id: "e1", n: "Poliwrath", s: "Base", num: "13", pid: 8001 }, { id: "e2", n: "Dodrio", s: "Base", num: "34", pid: 8002 }])); ix.twins = tw;
    const pr = (item) => L.lgPropose(Object.assign({ sequenceId: 1, batchItemId: 1, condition: "Near Mint", matched: true, confidence: "Good" }, item), { name: "Poliwrath", number: "062", total: "", set: "", language: "jp" }, ix);
    let r = pr({ name: "Poliwrath", legacyId: 8001, setName: "Base Set" }); assert.strictEqual(r.pick, null); assert.deepStrictEqual(r.also.map((c) => [c.pid, !!c.likely]), [["9014", true], ["9015", false], ["9016", false]]); assert(/Sifter agrees/.test(r.flags.join(" ")));
    r = pr({ name: "Dodrio", legacyId: 8002, setName: "Base Set" }); assert(!r.also.some((c) => c.likely), "a sifter name that disagrees with the scan gets no vote");
    r = pr({ name: "Poliwrath", legacyId: 777777, setName: "XY - Evolutions" }); assert(!r.also.some((c) => c.likely) && r.pick === null);
    r = pr({ name: "Poliwrath", legacyId: 8001, setName: "Base Set", matched: false }); assert(!r.also.some((c) => c.likely), "a scan the sifter did not identify gets no vote");
    r = pr({ name: "Dark Poliwrath", legacyId: 8001, setName: "Base Set" }); assert(!r.also.some((c) => c.likely), "a longer sifter name is another card: no vote");
    assert.strictEqual(L.lgParseTwins('const EN_TO_JP_NAMES = {\n "constructor":["X"]\n};').toString, undefined);
    ix.twins = null; r = pr({ name: "Poliwrath", legacyId: 8001, setName: "Base Set" }); assert(!r.also.some((c) => c.likely));
    // Derek's Typhlosion, 2026-12-31: an English set with two cards of that name can't point to one
    const ix2 = L.lgIndex(CARDS.concat([{ id: "e1", n: "Poliwrath", s: "Base", num: "13", pid: 8001 }, { id: "e3", n: "Poliwrath", s: "Base", num: "38", pid: 8003 }])); ix2.twins = tw;
    r = L.lgPropose({ sequenceId: 1, batchItemId: 1, condition: "Near Mint", matched: true, confidence: "Good", name: "Poliwrath", legacyId: 8001, setName: "Base Set" }, { name: "Poliwrath", number: "062", total: "", set: "", language: "jp" }, ix2);
    assert(!r.also.some((c) => c.likely) && r.pick === null && /has 2 cards with this name/.test(r.flags.join(" ")), "two same-name cards in the English set: no mark, and it says why");
    ok("the sifter's English match votes for the Japanese set it was made from: marked, moved first, never picked; no vote when names disagree or the table can't be read");
  }
  m = jp(READS[502]); assert.strictEqual(m.pick, null); assert.deepStrictEqual(m.also.map((c) => c.pid), [9002, 9003]); ok("two cards with the same number and set: no pick, both offered");
  m = jp({ name: "Mewtwo ex", lang: "jp", num: "134", total: "", set: "" }); assert.strictEqual(m.pick, null); assert.deepStrictEqual(m.also.map((c) => c.pid), [9004]); ok("number + name without set or total is offered, never picked");
  m = jp({ name: "Ditto", lang: "jp", num: "", total: "", set: "sv4a" }); assert.strictEqual(m.pick, null); assert.strictEqual(m.also.length, 0); ok("a name alone is never a pick");
  m = jp({ name: "Ditto", lang: "jp", num: "999", total: "190", set: "sv4a" }); assert.strictEqual(m.pick, null); assert(/under \$1\.50/.test(m.why)); ok("a number CardComp doesn't have stays blank and says why");
  assert(!idx.by.get("309").some((c) => c.pid === 9006)); assert.strictEqual(idx.n, 12); assert.strictEqual(idx.noNum.length, 3); ok("English cards and sealed products are never Japanese picks");
  m = jp({ name: "Pidgey", lang: "jp", num: "016", total: "165", set: "sv2a" }); assert.strictEqual(m.pick, null); assert.deepStrictEqual(m.also.map((c) => c.pid), [9009]); assert(/only has "Pidgey Master Ball Pattern"/.test(m.why)); ok("a plain card is never proposed as its Master Ball version (the review's finding 1)");
  m = jp({ name: "Wailord", lang: "jp", num: "016", total: "049", set: "SM2+" }); assert.strictEqual(m.pick.pid, 9010); ok("a set code with a plus sign is read as a code");
  m = jp({ name: "Wailord", lang: "jp", num: "016", total: "049", set: "sm9z" }); assert.strictEqual(m.pick, null); assert.deepStrictEqual(m.also.map((c) => c.pid), [9010]); assert(/no card numbered 16 in set SM9Z/.test(m.why)); ok("a set code that fits no card is never ignored in favour of the total (finding 2)");
  m = jp({ name: "Pikachu", lang: "jp", num: "016", total: "165", set: "sm11b" }); assert.strictEqual(m.pick, null); assert(/don't fit the same card/.test(m.why)); ok("a set code and a total that disagree: no pick");
  m = jp({ name: "Sigilyph", lang: "jp", num: "57", total: "", set: "bw8" }); assert.strictEqual(m.pick, null); assert.deepStrictEqual(m.also.map((c) => c.pid), [9012]); assert(idx.multi.has("bw8")); ok("a set code two sets share never picks (finding 3)");
  let p = L.lgPropose(ITEMS[2], long(READS[503]), idx);
  assert.strictEqual(p.pick.pid, "509951"); assert.strictEqual(p.pick.kind, "en"); assert.strictEqual(p.pick.title, "**CHINESE** NM Houndour 134/129"); assert.strictEqual(p.flags.length, 0); ok("Chinese: the sifter's English card, his title with the number printed on the Chinese card");
  p = L.lgPropose(ITEMS[4], long(READS[505]), idx); assert(/disagree/.test(p.flags.join())); assert.strictEqual(p.pick, null); assert.strictEqual(p.also[0].title, "**KOREAN** NM Gengar ex 154/128"); ok("Korean: a scan that reads another name than the sifter's is not the pick; if he chooses it, the title uses the sifter's card and the printed number");
  p = L.lgPropose(ITEMS[2], Object.assign(long(READS[503]), { language: "es" }), idx); assert(/^\*\*SPANISH\*\* NM /.test(p.pick.title)); p = L.lgPropose(ITEMS[2], Object.assign(long(READS[503]), { language: "de" }), idx); assert(/^\*\*GERMAN\*\* NM /.test(p.pick.title));
  for (const [k, tag] of [["it", "ITALIAN"], ["pt", "PORTUGUESE"], ["fr", "FRENCH"]]) { p = L.lgPropose(ITEMS[2], Object.assign(long(READS[503]), { language: k }), idx); assert.strictEqual(p.pick.title, "**" + tag + "** NM Houndour 134/129"); assert.strictEqual(p.pick.kind, "en"); }   // Derek, 2027-01-01: "possibly German or Spanish, Portuguese, Italian"
  p = L.lgPropose(ITEMS[2], Object.assign(long(READS[503]), { language: "other" }), idx); assert(/Language not clear/.test(p.flags.join()) && !p.pick, "a language the page does not know is never titled");
  assert.deepStrictEqual(L.lgFixed({ name: "X", language: "en", number: "11", total: "07" }, { lang: "zh", number: "1107 <b>", total: null }), { name: "X", language: "zh", langByHand: true, number: "1107b", numByHand: true, total: "07" }); assert.strictEqual(L.lgFixed({ language: "ko" }, { lang: "klingon" }).language, "ko");
  ok("Spanish and German are titled his way; his corrections change only language, number and total, as plain letters and digits");
  p = L.lgPropose(ITEMS.find((i) => i.batchItemId === 507), long(READS[507]), idx); assert.strictEqual(p.pick, null); assert.strictEqual(p.also[0].pid, "516654"); assert(/only its guess/.test(p.flags.join())); ok("Chinese scan the sifter did not identify: its guess is a choice, never the pick (finding 5)");
  assert.strictEqual(L.lgList([{ seq: 1, id: 1, lang: "jp", cond: "NM", read: { finish: "holo" } }], { 1: { pid: "5", kind: "jp", name: "=HYPERLINK(1)", set: "+x", num: "-1" } }).split("\n")[1], "1\tJapanese\t'=HYPERLINK(1)\t'+x\t'-1\t5\tNM\tholo\t\t"); assert(/\tReverse Holofoil$/.test(L.lgList([{ seq: 1, id: 1, lang: "jp", cond: "NM" }], { 1: { pid: "5", kind: "jp", name: "A", set: "B", num: "1" } }, { 1: "Reverse Holofoil" }).split("\n")[1])); ok("a cell that starts like a formula is pasted as text");
  p = L.lgPropose(ITEMS[0], long(READS[501]), idx); assert.strictEqual(p.pick.kind, "jp"); assert.strictEqual(p.pick.pid, "9001"); assert.strictEqual(p.pick.title, ""); ok("Japanese: CardComp's Japanese card, not the sifter's English guess");
  p = L.lgPropose(ITEMS[5], long(READS[506]), idx); assert(/normal intake/.test(p.flags.join())); assert.strictEqual(p.pick, null); assert.strictEqual(p.also.length, 0); ok("an English card is sent back to normal intake");
  p = L.lgPropose(ITEMS[0], { error: "API busy (529)" }, idx); assert.strictEqual(p.pick, null); assert(/Couldn't read/.test(p.flags[0]));
  p = L.lgPropose(ITEMS[0], { name: "Ditto", language: "other", number: "309" }, idx); assert.strictEqual(p.pick, null); ok("no reading or no clear language: blank");
  assert.strictEqual(L.lgTitle("zh", "Near Mint", "Excadrill (Secret)", { number: "152", total: "150" }), "**CHINESE** NM Excadrill Secret 152/150");
  assert.strictEqual(L.lgTitle("zh", "Near Mint", "Excadrill", { number: "" }), ""); assert.strictEqual(L.lgTitle("jp", "Near Mint", "X", { number: "1" }), ""); ok("his title format; no title without a number read off the card");
  assert.strictEqual(L.lgScanUrl(77, 501), "https://ql-api.tcgplayer.com/images/77/501/thumb.jpg");
  for (const bad of [["77/../x", 1], [77, "1?x"], ["", 1], [77, "a"]]) assert.strictEqual(L.lgScanUrl(bad[0], bad[1]), "");
  assert.strictEqual(L.lgProductPic("12x"), ""); assert.strictEqual(L.lgProductPic(9001), "https://tcgplayer-cdn.tcgplayer.com/product/9001_in_1000x1000.jpg"); ok("photo addresses only from plain numbers");
  const rows = ITEMS.map((it) => L.lgPropose(it, long(READS[it.batchItemId]), idx));
  const list = L.lgList(rows.slice().reverse(), { 503: rows[2].pick, 501: rows[0].pick, 504: { pid: "x" } }).split("\n");
  assert.strictEqual(list.length, 3); assert(/^1\tJapanese\tDitto 309 190/.test(list[1])); assert(/^3\tChinese\t.*\*\*CHINESE\*\* NM Houndour 134\/129\t$/.test(list[2]), list[2]); ok("the list: confirmed cards only, stack order, title on Chinese / Korean");

  console.log("2. reads only");
  const src = ["lang-core.js", "lang.js"].map((f) => fs.readFileSync(path.join(EXT, "pricing", f), "utf8")).join("\n");
  assert(!/innerHTML|insertAdjacentHTML|outerHTML|onMessage|document\.write/.test(src)); ok("no HTML built from text, no message listener");
  assert(!/push\/|\/push|qlPush|inPush|update-items|AddUpdateCustomProduct|updateinventory|movetolive|clearstaged|admin\//i.test(src.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""))); ok("no push and no TCGplayer write address anywhere in the page's code");
  const mf = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8")); assert(mf.host_permissions.includes("https://ql-api.tcgplayer.com/images/*")); assert(!mf.host_permissions.some((h) => /^https:\/\/ql-api\.tcgplayer\.com\/\*$/.test(h))); ok("the extension may read scan photos, not the rest of Scan & Identify");

  console.log("3. the page");
  const ORIGIN = "https://ext.test", SHOT = process.env.SHOT;
  const browser = await chromium.launch(), ctx = await browser.newContext(SHOT ? { deviceScaleFactor: 2, viewport: { width: 1280, height: 900 } } : { viewport: { width: 1280, height: 900 } }), tabs = {}; let tabN = 0;
  // ---- the Japanese upload file and where a card starts on his price plan (made-up plan numbers) ----
  const START = { v: 1, day: new Date().toISOString().slice(0, 10), from: 5, to: 75, rows: [["o2J", 1.2, 1], ["p2J", 1.1, 0], ["o3J", 1.2, 1], ["o4J", 1.5, 1]], big: [["o5J", 1.1, 1]], new: [["J", "Brand New Set", 1.05, 1.1, 1]] };
  const KK = { v: 1, snaps: [[5, 5.2, 4.99], [50, 52, 49.99]], snapFloor: 0.95, charm: 0.01, own50: 56, old: 0.95, top: 2 };
  {
    const pp = (m, c, set, st, k, day) => L.lgPlanPrice(m, c || "NM", set || "X", st || START, k || KK, day);
    assert.deepStrictEqual(pp(20), { price: 23.99, by: "plan", check: false }); assert.deepStrictEqual(pp(20, "MP"), { price: 21.99, by: "plan", check: false }); assert.strictEqual(pp(20, "NM", "Brand New Set").price, 20.99);
    assert.deepStrictEqual(pp(3), { price: 3, by: "market" }); assert.strictEqual(pp(45).price, 49.99); assert.strictEqual(pp(43).price, 49.99); assert.strictEqual(pp(4.2 * 1 + 0.9).by, "plan"); assert.strictEqual(pp(200).check, true);
    assert(/no market price/.test(pp(0).why)); assert(/couldn't be read/.test(pp(20, "NM", "X", { v: 2 }).why)); assert(/limits/.test(pp(20, "NM", "X", START, { v: 1 }).why)); assert(/4 days old/.test(pp(20, "NM", "X", Object.assign({}, START, { day: "2020-01-01" })).why));
    assert(/no usable row/.test(pp(20, "NM", "X", Object.assign({}, START, { rows: [["o2J", 0.5, 1]] })).why)); assert(/no usable row/.test(pp(20, "NM", "X", Object.assign({}, START, { rows: [["o2J", 9, 1]] })).why)); assert(/no usable row/.test(pp(20, "HP", "X", Object.assign({}, START, { rows: [] })).why));
    let low = 0; for (let c = 500; c < 30000; c += 7) for (const cd of ["NM", "MP"]) { const r = pp(c / 100, cd); if (r.price && r.price < c / 100 * 0.95 - 0.005) low++; } assert.strictEqual(low, 0);
    ok("plan price: the plan's multiple and steps, market under the plan's lowest price, blank with a reason when a file is odd or stale, never under the floor");
    const idx2 = L.lgIndex(CARDS), rows = [{ seq: 1, id: 1, cond: "Near Mint Holofoil" }, { seq: 2, id: 2, cond: "Lightly Played" }, { seq: 3, id: 3, cond: "Near Mint" }, { seq: 4, id: 4, cond: "Near Mint" }, { seq: 5, id: 5, cond: "" }, { seq: 6, id: 6, cond: "Near Mint" }, { seq: 7, id: 7, cond: "Near Mint" }];
    const pk = (pid, kind) => ({ kind: kind || "jp", pid, name: "=Card, \"x\"", set: "Set", num: "309" }), picks = { 1: pk(9001), 2: pk(9001), 3: pk(9001), 4: pk(9003), 5: pk(9003), 6: pk(9002), 7: pk(717610, "en") };
    const skus = { 9001: [{ s: "111", c: "NM", p: "Holofoil", m: 20 }, { s: "112", c: "LP", p: "Holofoil", m: 15 }], 9003: [{ s: "131", c: "NM", p: "Holofoil" }], 9002: [{ s: "121", c: "NM", p: "Holofoil" }, { s: "122", c: "NM", p: "Reverse Holofoil" }], 717610: [{ s: "999", c: "NM", p: "Holofoil" }] };
    let f = L.lgJpFile(rows, picks, skus, { 1: 23.99, 2: 17.99, 3: 23.99, 6: 5, 7: 9 }, idx2), lines = f.csv.trim().split("\r\n");
    assert.strictEqual(lines[0].split(",")[0], "TCGplayer Id"); assert.strictEqual(lines[0].split(",")[13], "Add to Quantity"); assert.strictEqual(lines.length, 3);
    assert(/^111,Pokemon Japan,Set,"'=Card, ""x""",,309,,Near Mint Holofoil,20,,,,,2,23\.99,$/.test(lines[1]), lines[1]); assert(/^112,.*,Lightly Played Holofoil,15,,,,,1,17\.99,$/.test(lines[2]), lines[2]);
    assert.strictEqual(f.cards, 2); assert.strictEqual(f.copies, 3); assert.deepStrictEqual(f.out.map((o) => o.seq + ":" + o.why.slice(0, 12)), ["4:no price on ", "5:no condition", "6:TCGplayer li"]); assert(/pick yours/.test(f.out[2].why)); f = L.lgJpFile(rows, picks, skus, { 6: 5 }, idx2, { 6: "Reverse Holofoil" }); assert(/^122,.*Near Mint Reverse Holofoil,,,,,,1,5\.00,$/m.test(f.csv), f.csv); f = L.lgJpFile(rows, picks, skus, { 1: 23.99, 2: 17.99, 3: 23.99, 6: 5, 7: 9 }, idx2); assert.deepStrictEqual(f.out.map((o) => o.seq), [4, 5, 6]); assert(!/999/.test(f.csv));
    f = L.lgJpFile(rows, picks, skus, { 1: 23.99, 3: 25 }, idx2); assert(!/^111,/m.test(f.csv)); assert.deepStrictEqual(f.out.filter((o) => /different price/.test(o.why)).map((o) => o.seq), [1, 3]); assert.strictEqual(L.lgPlanPrice(45.45, "NM", "X", Object.assign({}, START, { rows: [["o3J", 1.1, 1]] }), KK).price, 49.99);
    { // Derek, 2027-01-02: printings are his to check. The printing picked on the row is the one listed, under either spelling, and never swapped
      const ix = L.lgIndex([{ id: "p1", lang: "jp", n: "A", s: "S", num: "1", pid: 9301, px: { Normal: { m: 1 }, Holofoil: { m: 3.5 }, "1st Edition": { m: 9, p: 9302 } } }]); assert.deepStrictEqual(L.lgPrints(ix, 9301), [{ k: "Normal", m: 1 }, { k: "Holofoil", m: 3.5 }]); assert.deepStrictEqual(L.lgPrints(ix, "9302"), [{ k: "1st Edition", m: 9 }]); assert.deepStrictEqual(L.lgPrints(ix, 1), []);
      const two = { 9001: [{ s: "701", c: "NM", p: "" }, { s: "702", c: "NM", p: "Holofoil" }] }, one = { 9001: [{ s: "702", c: "NM", p: "Holofoil" }] }, R1 = rows.filter((r) => r.id === 1);
      let g = L.lgJpFile(R1, { 1: pk(9001) }, two, { 1: 5 }, idx2, { 1: "Normal" }); assert(/^701,/m.test(g.csv), g.csv); g = L.lgJpFile(R1, { 1: pk(9001) }, two, { 1: 5 }, idx2, { 1: "holofoil" }); assert(/^702,/m.test(g.csv));
      g = L.lgJpFile(R1, { 1: pk(9001) }, two, { 1: 5 }, idx2, { 1: "Reverse Holofoil" }); assert.strictEqual(g.csv, ""); assert(/no Reverse Holofoil listing/.test(g.out[0].why));
      g = L.lgJpFile(R1, { 1: pk(9001) }, one, { 1: 5 }, idx2, { 1: "Normal" }); assert.strictEqual(g.csv, ""); assert(/you picked Normal, TCGplayer lists only Holofoil/.test(g.out[0].why)); g = L.lgJpFile(R1, { 1: pk(9001) }, one, { 1: 5 }, idx2, { 1: "Holofoil" }); assert(/^702,/m.test(g.csv)); g = L.lgJpFile(R1, { 1: pk(9001) }, one, { 1: 5 }, idx2); assert(/^702,/m.test(g.csv));
      const ix2 = L.lgIndex(CARDS.map((c) => c.pid === 9001 ? Object.assign({}, c, { px: { Normal: {}, Holofoil: {} } }) : c));
      g = L.lgJpFile(R1, { 1: pk(9001) }, one, { 1: 5 }, ix2); assert.strictEqual(g.csv, ""); assert(/pick the printing on the card's row/.test(g.out[0].why), "the row asks: the file waits"); g = L.lgJpFile(R1, { 1: pk(9001) }, one, { 1: 5 }, ix2, { 1: "Holofoil" }); assert(/^702,/m.test(g.csv)); g = L.lgJpFile(R1, { 1: pk(9001) }, two, { 1: 5 }, ix2, { 1: "" }); assert(/^701,/m.test(g.csv), "an older pick of Normal is still Normal");
      ok("printing picked on the row: that one is listed; a printing TCGplayer doesn't have leaves the card out, never the other one"); }
    f = L.lgJpFile(rows, { 1: pk(9001) }, { 9001: [{ s: "11x", c: "NM", p: "" }] }, { 1: 5 }, idx2); assert.strictEqual(f.csv, ""); assert.strictEqual(f.cards, 0);
    ok("upload file: one line per TCGplayer id with copies added up; no condition, no id, two printings or no price = left out with the reason; a card on the English page never goes in");
  }
  const M = { calls: [], asks: 0, store: { recogKey: "sk-test", recogModel: "haiku", ghToken: "t" }, skuAsks: [], gh: 200 };
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  const card = (label, fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="446" height="600"><rect width="446" height="600" rx="22" fill="${fill}"/><rect x="34" y="70" width="378" height="250" fill="rgba(255,255,255,.35)"/><text x="223" y="52" font-size="30" text-anchor="middle" font-family="sans-serif" fill="#111">${label}</text></svg>`;
  await ctx.route("https://sellerportal.tcgplayer.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html></html>" }));
  await ctx.route("https://ql-api.tcgplayer.com/**", (route) => {
    const rq = route.request(), pn = new URL(rq.url()).pathname, cors = { "access-control-allow-origin": rq.headers().origin || "*", "access-control-allow-credentials": "true", "access-control-allow-headers": "content-type", "access-control-allow-methods": "*" };
    if (rq.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors, body: "" });
    M.calls.push(rq.method() + " " + pn);
    if (/^\/images\/77\/\d+\/thumb\.jpg$/.test(pn)) return route.fulfill({ status: 200, contentType: "image/jpeg", headers: cors, body: [Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mOcOXPmfwAGfwLoq4lK3wAAAABJRU5ErkJggg==", "base64"), Buffer.from(" scan " + pn.split("/")[3] + " ")].reduce((a, b) => Buffer.concat([a, b]), Buffer.alloc(0)) });
    if (pn === "/search/batch/summaries") return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ batchSummaries: [{ id: 77, name: "mixedlang", createdAt: "2026-12-30T05:00:00Z", totalItemCount: 7, unidentifiedItemsCount: 3 }] }) });
    if (pn === "/search/batch/77/matched-items") return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ results: ITEMS.filter((i) => i.matched) }) });
    if (pn === "/search/batch/77/unidentified-items") return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ results: ITEMS.filter((i) => !i.matched) }) });
    return route.fulfill({ status: 404, headers: cors, body: "" });
  });
  await ctx.route("https://pm-derek.github.io/**", (r) => r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ cards: CARDS.concat(Array.from({ length: 5200 }, (_, i) => ({ id: "z" + i, lang: "jp", n: "Filler " + (2000 + i), s: "ZZ9: Filler", num: String(2000 + i), pid: 20000 + i }))) }) }));
  await ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: card("catalog", "#d9b84a") }));
  await ctx.route("https://api.anthropic.com/**", async (route) => {
    const rq = route.request(); if (rq.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors, body: "" });
    M.asks++; if (M.slow) await new Promise((r) => setTimeout(r, 250)); if (M.fail) return route.fulfill({ status: M.fail, headers: cors, body: "{}" });
    const b = JSON.parse(rq.postData()), img = Buffer.from(b.messages[0].content[0].source.data, "base64").toString(), id = /scan (\d+)/.exec(img)[1];
    assert(/flat scanner photo/.test(b.system));
    if (M.blank) return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ model: b.model, stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: JSON.stringify({ visible: false, item: "card", name: "", lang: "other", num: "", total: "", rarity: "", stamp: "", finish: "unknown", set: "", ptype: "", conf: 0, box: [] }) }] }) });
    const rd = Object.assign({ visible: true, item: "card", rarity: "", stamp: "", finish: "unknown", ptype: "", conf: 0.9, box: [] }, READS[id]);
    return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ model: b.model, stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: JSON.stringify(rd) }] }) });
  });
  await ctx.route(ORIGIN + "/**", (route) => { const pn = new URL(route.request().url()).pathname, f = path.join(EXT, pn);
    return fs.existsSync(f) && fs.statSync(f).isFile() ? route.fulfill({ status: 200, contentType: f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : f.endsWith(".woff2") ? "font/woff2" : "text/javascript", body: fs.readFileSync(f) }) : route.fulfill({ status: 404, body: "" }); });
  await ctx.exposeFunction("__openTab", async (url) => { const pg = await ctx.newPage(); await pg.goto(url); tabs[++tabN] = pg; return tabN; });
  await ctx.exposeFunction("__closeTab", async (id) => { if (tabs[id]) { await tabs[id].close(); delete tabs[id]; } });
  await ctx.exposeFunction("__exec", (id, s, a) => tabs[id].evaluate("(" + s + ").apply(null, " + JSON.stringify(a) + ")"));
  await ctx.exposeFunction("__msg", (m) => { M.skuAsks.push(m); return m.type === "cardcomp-tcg-skus" && m.market === true ? { ok: true, errs: [], skus: { 9001: [{ s: "111", c: "NM", p: "Holofoil", m: 20 }, { s: "112", c: "LP", p: "Holofoil", m: 15 }], 9003: [{ s: "131", c: "NM", p: "Holofoil", m: 60 }].concat(M.two ? [{ s: "139", c: "NM", p: "Unlimited Holofoil", m: 40 }] : []) } } : { ok: false }; });
  await ctx.route("https://api.github.com/**", (route) => { const u = route.request().url(); M.calls.push("GH " + route.request().method() + " " + new URL(u).pathname.replace(/.*contents\//, ""));
    if (M.gh !== 200 || route.request().method() !== "GET" || route.request().headers().authorization !== "Bearer t") return route.fulfill({ status: M.gh === 200 ? 401 : M.gh, headers: { "access-control-allow-origin": "*" }, body: "{}" });
    const body = /start\.json/.test(u) ? START : /console\.json/.test(u) ? KK : /pricecheck\.json/.test(u) ? { v: 2, rows: [["131", 2, 70, 60], ["111", 0, 9, 20]] } : null;
    return route.fulfill({ status: body ? 200 : 404, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body || {}) }); });
  await ctx.exposeFunction("__get", (k) => Object.fromEntries((Array.isArray(k) ? k : [k]).map((x) => [x, M.store[x]])));
  await ctx.exposeFunction("__set", (o) => { if (M.full) return "QUOTA_BYTES quota exceeded"; Object.assign(M.store, o); return ""; });
  await ctx.addInitScript(`(() => { const ls = []; let clip = ""; try { Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__clip = t; } } }); } catch (_) {}
    window.chrome = { runtime: { getManifest: () => ({ version: "test" }), sendMessage(m, cb) { window.__msg(m).then(cb); } }, storage: { local: { get(k, cb) { window.__get(k).then(cb); }, set(o, cb) { window.__set(o).then((err) => { if (err) window.chrome.runtime.lastError = { message: err }; cb && cb(); delete window.chrome.runtime.lastError; }); } } },
      tabs: { create(o, cb) { window.__openTab(o.url).then((id) => { cb({ id }); setTimeout(() => ls.slice().forEach((f) => f(id, { status: "complete" }, { id, url: o.url })), 20); }); }, get(id, cb) { cb({ id, url: "https://sellerportal.tcgplayer.com/scan-identify" }); }, remove(id, cb) { window.__closeTab(id).then(() => cb && cb()); },
        onUpdated: { addListener(f) { ls.push(f); }, removeListener(f) { ls.splice(ls.indexOf(f), 1); } } },
      scripting: { executeScript(o) { return window.__exec(o.target.tabId, o.func.toString(), o.args).then((result) => [{ result }]); } } }; })();`);
  const page = await ctx.newPage(); page.setDefaultTimeout(15000); page.on("pageerror", (e) => { console.error("page error:", e.message); process.exitCode = 1; });
  const open = async () => { await page.goto(ORIGIN + "/pricing/lang.html"); await page.click("#list"); await page.waitForFunction(() => !document.getElementById("list").disabled); if (!(await page.locator("#batches tr.pickme").count())) throw new Error("no batches: " + await page.textContent("#lst")); await page.locator("#batches tr.pickme").click(); await page.waitForFunction(() => !document.getElementById("read").hidden || /^✓|Stopped/.test(document.getElementById("rst").textContent)); };
  const read = async () => { await page.click("#read"); await page.waitForFunction(() => document.getElementById("stop").hidden && /^✓|Stopped/.test(document.getElementById("rst").textContent)); };
  const row = (seq) => page.locator('#rows .lr[data-seq="' + seq + '"]'), tab = (name) => page.locator("#tabs button", { hasText: name }).click();
  await open();
  assert.strictEqual(M.asks, 0); assert.strictEqual(await page.textContent("#read"), "Read 7 scans"); assert(await page.locator("#first").isVisible() && await page.locator("#rows").isHidden() && await page.locator("#copy").isHidden(), "before reading: the three steps, no empty rows"); if (SHOT) { fs.mkdirSync(SHOT, { recursive: true }); await page.screenshot({ path: path.join(SHOT, "lang-first.png") }); } assert.strictEqual(await page.locator("#rows .lr button.main").count(), 0); ok("tapping a batch reads no photo: the count shows first, reading is a second tap");
  M.slow = true; const going = read(); await page.waitForFunction(() => /Reading scan/.test(document.getElementById("rst").textContent)); await page.waitForFunction(() => document.querySelectorAll("#rows .lr button.main").length > 0);
  assert.strictEqual(await page.locator("#rows .lr button:not(.lp):not(:disabled)").count(), 0); M.slow = false; await going; ok("while scans are still being read, no card can be confirmed (rows fill in place)");
  assert.strictEqual(await page.textContent("#rst"), "✓ All 7 scans read."); assert(await page.locator("#first").isHidden() && await page.locator("#rows").isVisible()); assert.strictEqual(await page.locator("#rows .lr").count(), 7); assert.strictEqual(M.asks, 7); ok("every scan of the batch, identified or not, is read and shown");
  assert(M.calls.every((c) => /^POST \/search\/batch\/(summaries|77\/(matched|unidentified)-items)$|^GET \/images\/77\/\d+\/thumb\.jpg$/.test(c)), M.calls.join()); ok("only the batch list, the batch's items and scan photos were asked of TCGplayer");
  assert.strictEqual(await page.locator("#tabs button.on").textContent(), "To do 7"); assert.strictEqual(M.store.lgB77 && Object.keys(M.store.lgB77.picks).length, 0); ok("nothing is confirmed before he taps");
  assert(/Ditto 309 190/.test(await row(1).textContent())); assert((await row(1).locator("img").nth(1).getAttribute("src")).includes("/product/9001_")); assert(/sifter called it: Noctowl/.test(await row(1).textContent())); ok("Japanese scan: CardComp's Japanese card beside the scan, the sifter's guess in grey");
  assert.strictEqual(await row(2).locator(".la button.main").count(), 0); assert.strictEqual(await row(2).locator(".alt").count(), 2); ok("two possible cards: no Right card button, both shown to pick from");
  assert.strictEqual(await row(4).locator(".lp img").count(), 1); assert.strictEqual(await row(4).locator(".la button.main").count(), 0); assert.strictEqual(await page.locator("#rows img[src='x']").count(), 0); assert(/couldn't be read/.test(await row(4).textContent())); ok("no number read: blank, and text from TCGplayer stays text");
  assert(/\*\*CHINESE\*\* NM Houndour 134\/129/.test(await row(3).textContent())); assert(/disagree/.test(await row(5).textContent())); assert.strictEqual(await row(5).locator(".la button.main").count(), 0); assert.strictEqual(await row(7).locator(".la button.main").count(), 0); assert.strictEqual(await row(7).locator(".alt").count(), 1); ok("Chinese title shown; a scan the sifter named differently or did not identify has no Right card button");
  { const cut = await page.evaluate(() => [...document.querySelectorAll("#rows input.num")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.value)); assert.deepStrictEqual(cut, []); assert(await page.locator("#rows input.num").count() >= 6); ok("every card number reads whole in its box (309 / 190, not 30 / 19)"); }
  if (SHOT) { fs.mkdirSync(SHOT, { recursive: true }); await page.screenshot({ path: path.join(SHOT, "lang-review.png"), fullPage: true }); }
  await row(1).locator(".lp").hover(); assert.strictEqual(await page.locator("#picov img").count(), 2); if (SHOT) await page.screenshot({ path: path.join(SHOT, "lang-large.png") });
  await row(1).locator(".li b").hover(); assert.strictEqual(await page.locator("#picov").count(), 0);
  {
    // Derek, 2027-01-02: "if I mouse over the possibilities, they should show up in the large format side by side with the scan"
    const a2 = row(2).locator(".alt").nth(1); await a2.scrollIntoViewIfNeeded(); await a2.hover();
    assert.strictEqual(await page.locator("#picov img").count(), 2); assert(/Possible match/.test(await page.locator("#picov").textContent()) && /Your scan/.test(await page.locator("#picov").textContent()));
    if (SHOT) await page.screenshot({ path: path.join(SHOT, "lang-alt-large.png") });
    await row(2).locator(".alt").nth(0).hover(); assert.strictEqual(await page.locator("#picov img").count(), 2, "moving to the next possibility shows that one");
    await row(2).locator(".li b").hover(); assert.strictEqual(await page.locator("#picov").count(), 0); assert.strictEqual(Object.keys((M.store.lgB77 || {}).picks || {}).length, 0, "looking chooses nothing");
    // review, 2027-01-02: keyboard focus on a possible match, then the PAIR's large view under the mouse: Enter must not confirm a card that is not the one on screen
    await row(2).locator(".alt").nth(0).focus(); assert.strictEqual(await page.locator("#picov").count(), 1); await row(2).locator(".lp").hover(); assert(!/Possible match/.test(await page.locator("#picov").textContent()));
    await page.keyboard.press("Enter"); assert.strictEqual(Object.keys((M.store.lgB77 || {}).picks || {}).length, 0, "nothing confirmed"); assert.strictEqual(await page.locator("#picov").count(), 0);
    await page.evaluate(() => document.activeElement && document.activeElement.blur()); await row(2).locator(".li b").hover();
    ok("a possible match shows large beside the scan while the mouse is on it, and goes when the mouse leaves");
  }
  {
    // Derek, 2027-01-02: "let me have the ability to search for the card manually using CardComp's search engine, and then we can set it that way ... not set anything aside"
    const X = CARDS.concat([{ id: "x1", lang: "jp", n: "Rockets Sneak Attack", s: "Rocket Gang", num: "", pid: 9101 }, { id: "x2", n: "Charizard", s: "Base", num: "4", pid: 9102, px: { Holofoil: {}, "Shadowless Holofoil": { p: 9103 } } }, { id: "x3", n: "Charizard 4 102 Jumbo", s: "Promo", num: "J1", pid: 9104 }, { id: "x4", n: "Exeggutor", s: "Base", num: "35", pid: 9105 }, { id: "x5", n: "Luffy", s: "OP", num: "1", pid: 9106, game: "onepiece" }, { id: "x6", lang: "jp", n: "Pikachu V UNION 025 028", s: "S8a", num: "25", pid: 9107 }]);
    const fr = (k, q) => L.lgFind(L.lgIndex(X), k, q, 40), f = (k, q) => fr(k, q).list.map((c) => c.pid).join(",");
    // review, 2027-01-02: his own example finds its card; a typed total never hides the real card; other games, word middles and leading zeros
    assert.strictEqual(f("jp", "Team Rocket's Sneak Attack"), "9101"); assert.strictEqual(fr("jp", "Team Rocket's Sneak Attack").near, true); assert.strictEqual(fr("jp", "rockets sneak").near, false);
    assert.strictEqual(f("en", "charizard 4/102"), "9102,9103,9104"); assert.strictEqual(fr("en", "charizard 4/102").list[1].note, "Shadowless Holofoil"); assert.strictEqual(f("en", "luffy"), ""); assert.strictEqual(f("en", "ex"), "9105"); assert.strictEqual(f("en", "gg"), "");
    assert.strictEqual(f("jp", "pikachu 025/028"), "9107"); assert.strictEqual(f("jp", "pikachu 25 28"), "9107"); assert.strictEqual(f("jp", "sneak zzz qqq"), "", "all but one word at most, and a name word must be one of them");
    assert.strictEqual(f("jp", "pikachu"), "9008,9011,9107"); assert.strictEqual(f("jp", "pikachu 16"), "9011"); assert.strictEqual(f("jp", "PIKACHU dream"), "9011"); assert.strictEqual(f("en", "ditto"), "9006"); assert.strictEqual(f("jp", "shiny box"), "", "sealed is never a card");
    assert.strictEqual(f("jp", "p"), ""); assert.strictEqual(f("jp", "pikachu raichu"), ""); assert.strictEqual(f("xx", "pikachu"), ""); assert.strictEqual(f("jp", "poliwrath").split(",").length, 3);
    ok("his own search: every word must be in the name, set or number; Japanese and English cards never mix; nothing under two letters");
    await row(4).locator("button.find").click(); await page.waitForSelector("#findp .findres .alt");
    assert.strictEqual(await page.locator("#findp .findq").inputValue(), "Pikachu"); assert(/Japanese cards/.test(await page.locator("#findp .findn").textContent())); assert.strictEqual(await page.locator("#findp .findres .alt").count(), 2);
    assert.strictEqual(Object.keys((M.store.lgB77 || {}).picks || {}).length, 0, "opening the search and its first results choose nothing");
    if (SHOT) await page.screenshot({ path: path.join(SHOT, "lang-find.png") });
    // Derek, 2027-01-02: "The Find Myself module is stuck to the bottom of my screen": with 40 results the panel must stay inside the window, results scrolling inside it
    for (const [w, h] of [[700, 600], [1240, 400], [1500, 1000]]) { await page.setViewportSize({ width: w, height: h }); const g = await page.evaluate(() => { const rs = document.querySelector("#findp .findres"), a = rs.querySelector(".alt"); for (let k = 0; k < 40; k++) rs.append(a.cloneNode(true)); const b = document.querySelector("#findp .findb").getBoundingClientRect(), q = document.querySelector("#findp .findq").getBoundingClientRect(), r = rs.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, ih: innerHeight, q: q.top, rh: r.height, rb: r.bottom }; });
      assert(g.top >= 0 && g.bottom <= g.ih && g.q > 0 && g.q < g.ih, "the whole panel is inside a " + w + "x" + h + " window: " + JSON.stringify(g)); assert(g.rh >= 120 && g.rb <= g.ih, "results have room and end inside the window: " + JSON.stringify(g)); }
    if (SHOT) await page.screenshot({ path: path.join(SHOT, "find-many.png") }); await page.setViewportSize({ width: 1280, height: 900 });
    await page.locator("#findp .findq").fill("pikachu 16"); assert.strictEqual(await page.locator("#findp .findres .alt").count(), 1);
    await page.locator("#findp .findq").fill("zzz"); assert.strictEqual(await page.locator("#findp .findres .alt").count(), 0); assert(/No card has all those words\. Try fewer/.test(await page.locator("#findp .findn").textContent()));
    await page.keyboard.press("Escape"); assert.strictEqual(await page.locator("#findp").count(), 0); assert.strictEqual(Object.keys((M.store.lgB77 || {}).picks || {}).length, 0);
    await row(4).locator("button.find").click(); await page.locator("#findp .findq").fill("pikachu 16"); await page.locator('#findp .findres .alt[data-pid="9011"]').click();
    await page.waitForFunction(() => /Confirmed/.test(document.querySelector('.lr[data-seq="4"]').textContent)); assert(/You found this card yourself/.test(await row(4).textContent()) && /Pikachu 016 049/.test(await row(4).textContent()));
    assert.deepStrictEqual([M.store.lgB77.picks[504].kind, M.store.lgB77.picks[504].pid, M.store.lgB77.picks[504].hand], ["jp", "9011", true]); assert.strictEqual(await page.locator("#findp").count(), 0);
    await row(6).locator("button.find").click(); assert(/English card/.test(await page.locator("#findp").textContent())); assert.strictEqual(await page.locator("#findp .findq").count(), 0); await page.locator("#findp .findh button").click();   // an English scan is not searched here
    await row(4).locator("button", { hasText: "Undo" }).click(); await page.waitForFunction(() => !/Confirmed/.test(document.querySelector('.lr[data-seq="4"]').textContent)); assert.strictEqual(M.store.lgB77.picks[504], undefined);
    ok("Find it myself: his scan beside his search, nothing chosen until his click, the found card is the row's card and says so; Undo takes it back");
  }
  ok("the mouse on the pair shows scan and match large, side by side, and off it they go: no click");
  assert.strictEqual(await row(1).locator(".chk .crop img").count(), 3); assert.strictEqual(await row(1).locator("input.num").first().inputValue(), "309"); assert.strictEqual(await row(1).locator(".lgsel:not(.cond)").inputValue(), "jp");
  { await row(3).scrollIntoViewIfNeeded(); await page.waitForFunction(() => { const im = document.querySelector('.lr[data-seq="3"] .crop.bl img'); return im && im.naturalWidth > 0; }); const b = await row(3).locator(".crop2").boundingBox(), i = await row(3).locator(".crop.bl img").boundingBox(); assert(i.height > b.height * 5 && Math.abs((i.y + i.height) - (b.y + b.height)) < i.height * 0.05, "the number close-up is the bottom of the scan"); }
  { const t = await row(3).locator(".crop.top").boundingBox(), b = await row(3).locator(".crop2").boundingBox(), sl = await row(3).locator(".lgsel:not(.cond)").boundingBox(); assert(Math.abs(t.width - b.width) < 1 && Math.abs(t.height - b.height) < 1, "both close-ups are the same size"); assert(sl.x - (t.x + t.width) < 16 && Math.abs((sl.y + sl.height / 2) - (t.y + t.height / 2)) < 4, "the language sits right beside the name close-up"); }
  ok("each read row shows close-ups of the top and bottom of his scan beside the language and the number");
  await row(1).locator("button.main").click(); await row(2).locator(".alt").nth(1).click(); await row(3).locator("button.main").click(); await row(4).locator("button", { hasText: "Set aside" }).click();
  await page.waitForFunction(() => /To do 3/.test(document.getElementById("tabs").textContent));
  assert.strictEqual(await page.locator("#rows .lr").count(), 7); assert(/Confirmed/.test(await row(1).textContent())); ok("a row he tapped stays where it is until he changes tabs");
  assert.deepStrictEqual(Object.keys(M.store.lgB77.picks).sort(), ["501", "502", "503", "504"]); assert.strictEqual(M.store.lgB77.picks[502].pid, "9003"); assert.strictEqual(M.store.lgB77.picks[504].none, true); ok("his taps are kept: a pick, a choice among two, a set aside");
  await page.evaluate(() => navigator.clipboard && 0); await page.click("#copy"); const clip = (await page.evaluate(() => window.__clip)).split("\n");
  assert.strictEqual(clip.length, 4); assert(/^1\tJapanese/.test(clip[1])); assert(/^2\tJapanese\tSnorlax 310 190\t.*\t9003\t/.test(clip[2])); assert(/^3\tChinese/.test(clip[3])); ok("the copied list holds the 3 confirmed cards in stack order");
  // ---- the Japanese upload file: rows 1 (Ditto, 9001) and 2 (Snorlax, 9003) are confirmed Japanese cards ----
  {
    const jr = (seq) => page.locator("#jptab tbody tr", { hasText: "#" + seq }), txt = (id) => page.textContent("#" + id);
    assert(await page.locator("#jp").isVisible() && await page.locator("#jptab").isHidden() && await page.locator("#jpbar").isHidden()); assert.strictEqual(M.skuAsks.length, 0); ok("upload file: nothing is asked of TCGplayer or GitHub until he presses the button");
    M.calls.length = 0; await page.click("#jpget"); await page.waitForFunction(() => /^✓|Stopped|blank/.test(document.getElementById("jst").textContent));
    assert.deepStrictEqual(M.skuAsks[0].pids.slice().sort(), ["9001", "9003"]); assert.deepStrictEqual(M.calls.filter((c) => /^GH/.test(c)).sort(), ["GH GET price-curve/console.json", "GH GET price-curve/start.json", "GH GET pricecheck.json"]); assert.strictEqual(M.calls.filter((c) => !/^GH GET |^GET \/images/.test(c)).length, 0, M.calls.join());
    assert.strictEqual(await jr(1).locator("input.price").inputValue(), "23.99"); assert(/From your price plan/.test(await jr(1).textContent())); assert.strictEqual(await jr(2).locator("input.price").inputValue(), "70.00"); assert(/already list 2 at \$70\.00/.test(await jr(2).textContent()));
    assert.strictEqual(await page.locator("#jptab tbody tr").count(), 2); assert(/2 cards, 2 copies in the file/.test(await txt("jdst"))); assert(await page.locator("#jponce").isVisible() && /Import this file once/.test(await txt("jponce"))); ok("upload file: only reads; a new card starts on his price plan, a card he already lists keeps today's price and says so");
    if (SHOT) await page.locator("#jp").screenshot({ path: path.join(SHOT, "lang-jpfile.png") });
    await row(1).locator(".lgsel.cond").selectOption("LP"); await page.waitForFunction(() => /Lightly Played/.test(document.querySelector("#jptab tbody tr").textContent));
    assert.strictEqual(await jr(1).locator("input.price").inputValue(), "17.99"); assert.strictEqual(M.store.lgB77.fix[501].cond, "LP"); assert.strictEqual(String(M.store.lgB77.picks[501].pid), "9001"); assert(/Confirmed/.test(await row(1).textContent())); ok("the condition is one tap on the row: the listing id and price follow, the confirmed card stays");
    await row(2).locator(".lgsel.cond").selectOption("LP"); await page.waitForFunction(() => /Left out/.test(document.querySelectorAll("#jptab tbody tr")[1].textContent)); assert(/no listing id for this card in Lightly Played/.test(await jr(2).textContent())); assert(/1 card, 1 copy in the file\. 1 left out/.test(await txt("jdst")));
    await row(2).locator(".lgsel.cond").selectOption("NM"); await page.waitForFunction(() => !/Left out/.test(document.querySelector("#jptab").textContent)); assert.strictEqual(M.store.lgB77.fix[502], undefined); ok("a condition TCGplayer has no id for is left out of the file with the reason");
    {
      // Derek, 2027-01-01: "i need to be able to quickly select multiple cards at once. could be a shift click like on spreadsheets", then "non-eng scans can also do conditon updates right?"
      const tk = () => page.$$eval("#rows .lk", (l) => l.filter((k) => k.checked).map((k) => k.closest(".lr").dataset.seq).join(",")), calls0 = M.calls.length;
      const ids = await page.$$eval("#rows .lr", (l) => l.filter((e) => e.querySelector(".lk")).map((e) => e.dataset.seq)); assert(ids.length >= 2, ids.join());
      const a = Number(ids[0]), b = Number(ids[ids.length - 1]);
      await row(a).locator(".lk").click(); assert.strictEqual(await tk(), String(a)); assert(await page.locator("#selbar").isVisible());
      await row(b).locator(".lk").click({ modifiers: ["Shift"] }); assert.strictEqual(await tk(), ids.join(), "Shift+click ticks every row on screen between"); assert(new RegExp("^" + ids.length + " selected \\(first #" + a + ", last #" + b + "\\): condition$").test(await txt("seln")), await txt("seln"));
      await page.click("#selx"); assert.strictEqual(await tk(), ""); assert(await page.locator("#selbar").isHidden());
      await row(a).locator(".lk").click(); await row(a).locator(".lk").click(); await row(b).locator(".lk").click({ modifiers: ["Shift"] }); assert.strictEqual(await tk(), String(b), "Shift+click never runs from a row that is no longer ticked"); await page.click("#selx");
      await row(1).locator(".lk").click(); await row(2).locator(".lk").click({ modifiers: ["Shift"] }); assert.strictEqual(await tk(), "1,2");
      if (SHOT) await page.screenshot({ path: path.join(SHOT, "lang-select.png") });
      await page.click('#selbar button[data-set="MP"]'); await page.waitForFunction(() => !document.querySelector("#rows .lk:checked"));
      assert.strictEqual(M.store.lgB77.fix[501].cond, "MP"); assert.strictEqual(M.store.lgB77.fix[502].cond, "MP"); assert.strictEqual(await row(1).locator(".lgsel.cond").inputValue(), "MP"); assert(await page.locator("#selbar").isHidden());
      assert.strictEqual(Object.keys(M.store.lgB77.fix).filter((k) => (M.store.lgB77.fix[k] || {}).cond === "MP").length, 2, "only the ticked scans");
      await row(1).locator(".lk").click(); await row(2).locator(".lk").click({ modifiers: ["Shift"] }); await row(1).locator(".lgsel.cond").selectOption("LP");   // a pick on a ticked row goes to all ticked rows
      await page.waitForFunction(() => !document.querySelector("#rows .lk:checked")); assert.strictEqual(M.store.lgB77.fix[501].cond, "LP"); assert.strictEqual(M.store.lgB77.fix[502].cond, "LP");
      await row(2).locator(".lgsel.cond").selectOption("NM"); await page.waitForFunction(() => !/Left out/.test(document.querySelector("#jptab").textContent)); assert.strictEqual(M.store.lgB77.fix[502], undefined);
      assert.strictEqual(await jr(1).locator("input.price").inputValue(), "17.99"); assert.strictEqual(M.calls.slice(calls0).filter((c) => !/^GH GET |^GET /.test(c)).length, 0, "nothing is written anywhere but this page's own notes");
      ok("several scans at once: tick, Shift+click, one condition from the bar or from a ticked row's picker; only the ticked scans, nothing sent to TCGplayer");
    }
    await jr(1).locator("input.price").fill("$30"); await jr(1).locator("input.price").press("Enter"); await page.waitForFunction(() => document.querySelector("#jptab input.price.fixed")); assert.strictEqual(M.store.lgB77.price[501], 30);
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#jpdl")]); const csv = fs.readFileSync(await dl.path(), "utf8").trim().split("\r\n");
    assert(/^japanese-upload-.*\.csv$/.test(dl.suggestedFilename())); assert.strictEqual(csv.length, 3); assert(/^112,Pokemon Japan,SV4a: Shiny Treasure ex,Ditto 309 190,,309,,Lightly Played Holofoil,15,,,,,1,30\.00,$/.test(csv[1]), csv[1]); assert(/^131,.*,Near Mint Holofoil,60,,,,,1,70\.00,$/.test(csv[2]), csv[2]);
    await page.waitForFunction(() => !document.getElementById("jpmade").hidden); assert(/already made this batch's file/.test(await txt("jpmade"))); assert.strictEqual(M.store.lgB77.made.copies, 2); ok("the file holds his typed price and the right id per condition, and the page remembers it was made");
    let again = 0; page.on("download", () => again++); await page.click("#jpdl"); await page.waitForTimeout(300); assert.strictEqual(again, 0); assert(/Only if the first file was never imported/.test(await txt("jdst"))); await page.click("#jpdl"); await page.waitForFunction(() => /File made/.test(document.getElementById("jdst").textContent)); assert.strictEqual(again, 1); ok("a second file for the same batch takes a warning and a second press");
    M.gh = 500; await page.click("#jpget"); await page.waitForFunction(() => /blank/.test(document.getElementById("jst").textContent)); assert.strictEqual(await jr(2).locator("input.price").inputValue(), ""); assert.strictEqual(await jr(1).locator("input.price").inputValue(), "30.00"); assert(/1 card, 1 copy in the file\. 1 left out/.test(await txt("jdst"))); M.gh = 200; ok("price plan not readable: prices stay blank and those cards stay out of the file, never a guessed price");
    // skeptic, 2026-12-31: TCGplayer had 1st Edition and Unlimited ids where the catalog knew one printing, and the file took the catalog's
    M.two = true; await page.click("#jpget"); await page.waitForFunction(() => /pick yours/.test(document.getElementById("jptab").textContent)); assert.strictEqual(await jr(2).locator("input.price").inputValue(), ""); assert(/1 card, 1 copy in the file\. 1 left out/.test(await txt("jdst")));
    await jr(2).locator(".lgsel.print").selectOption("Unlimited Holofoil"); await page.waitForFunction(() => !/Left out/.test(document.getElementById("jptab").textContent)); assert.strictEqual(await jr(2).locator("td").nth(3).textContent(), "$40.00"); assert.strictEqual(M.store.lgB77.print[502], "Unlimited Holofoil"); ok("two printings on TCGplayer: left out until he picks the printing on the line, never taken from the catalog");
    await jr(2).locator("input.price").fill("123"); await jr(2).locator("input.price").press("Enter"); await page.waitForFunction(() => document.querySelectorAll("#jptab input.price.fixed").length === 2);
    await row(2).locator("button", { hasText: "Undo" }).click(); await page.waitForFunction(() => document.querySelectorAll("#jptab tbody tr").length === 1); assert.strictEqual(M.store.lgB77.price[502], undefined); assert.strictEqual(M.store.lgB77.print[502], undefined); await row(2).locator(".alt").nth(1).click(); await page.waitForFunction(() => document.querySelectorAll("#jptab tbody tr").length === 2); ok("a typed price and a chosen printing go when the confirmed card changes");
    M.two = false; await row(1).locator(".lgsel.cond").selectOption("NM"); await page.waitForFunction(() => !document.querySelector('.lr[data-seq="1"] .lgsel.cond.fixed')); delete M.store.lgB77.made; delete M.store.lgB77.price; delete M.store.lgB77.print;
  }
  M.calls.length = 0; const asks = M.asks; await open();
  assert.strictEqual(M.asks, asks); assert.strictEqual(await page.locator("#read").isHidden(), true); assert.strictEqual(await page.locator("#tabs button.on").textContent(), "To do 3"); await tab("Confirmed"); assert.strictEqual(await page.locator("#rows .lr").count(), 3); ok("after a reload: no scan is read (or paid for) twice, and his taps are still there");
  await row(1).locator("button", { hasText: "Undo" }).click(); await tab("To do"); assert.strictEqual(await page.locator("#rows .lr").count(), 4); ok("Undo puts a card back under To do");
  // Derek, 2026-12-31: Excadrill and Geeta had the number right and the name wrong, and got no title; Swinub's number was misread
  await row(5).locator("input.num").first().fill("079"); await row(5).locator("input.num").first().press("Enter"); await page.waitForFunction(() => document.querySelector('.lr[data-seq="5"] input.num.fixed'));
  assert.strictEqual(M.store.lgB77.fix[505].number, "079"); assert.strictEqual(M.store.lgB77.reads[505].number, "154"); assert.strictEqual(await row(5).locator(".la button.main").count(), 0);
  await row(5).locator(".alt").click(); await page.waitForFunction(() => /Confirmed/.test(document.querySelector('.lr[data-seq="5"]').textContent)); assert(/\*\*KOREAN\*\* NM Gengar ex 079\/128/.test(await row(5).textContent())); assert.strictEqual(M.store.lgB77.picks[505].title, "**KOREAN** NM Gengar ex 079/128");
  await row(5).locator(".lgsel:not(.cond)").selectOption("es"); await page.waitForFunction(() => /SPANISH/.test(document.querySelector('.lr[data-seq="5"]').textContent)); assert.strictEqual(M.store.lgB77.picks[505].title, "**SPANISH** NM Gengar ex 079/128"); assert.strictEqual(M.store.lgB77.picks[505].pid, "717610");
  { await page.click("#copy"); const c5 = (await page.evaluate(() => window.__clip)).split("\n").find((l) => /^5\t/.test(l)); assert(/^5\tSpanish\t.*\*\*SPANISH\*\* NM Gengar ex 079\/128\t$/.test(c5), c5); }
  await page.evaluate(() => new Promise((res) => chrome.storage.local.get("lgB77", (x) => { x.lgB77.picks[505].title = ""; chrome.storage.local.set(x, res); })));
  await page.click("#copy"); assert(/SPANISH\*\* NM Gengar ex 079\/128/.test(await page.evaluate(() => window.__clip))); ok("the copied list carries the title the row shows, also for a card confirmed before titles were kept");
  await row(5).locator("input.num").first().fill("154"); await row(5).locator("input.num").first().press("Enter"); await page.waitForFunction(() => !document.querySelector('.lr[data-seq="5"] input.num.fixed')); assert.strictEqual(M.store.lgB77.fix[505].number, undefined);
  await row(5).locator(".lgsel:not(.cond)").selectOption("ko"); await page.waitForFunction(() => /KOREAN/.test(document.querySelector('.lr[data-seq="5"]').textContent)); assert.strictEqual(M.store.lgB77.fix[505], undefined);
  await row(5).locator(".lgsel:not(.cond)").selectOption("jp"); await page.waitForFunction(() => !/Confirmed/.test(document.querySelector('.lr[data-seq="5"] .la').textContent)); assert.strictEqual(M.store.lgB77.picks[505], undefined);
  await row(5).locator(".lgsel:not(.cond)").selectOption("ko"); await page.waitForFunction(() => document.querySelector('.lr[data-seq="5"] .alt')); 
  await row(5).scrollIntoViewIfNeeded(); await page.mouse.move(2, 2); await page.waitForTimeout(300); await row(5).locator(".lp").focus(); await page.keyboard.press("Enter"); assert.strictEqual(await page.locator("#picov").count(), 1); { const b = await row(5).locator(".la button").first().boundingBox(); const before = Object.keys(M.store.lgB77.picks).length; await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); assert.strictEqual(await page.locator("#picov").count(), 0); assert.strictEqual(Object.keys(M.store.lgB77.picks).length, before); }
  ok("a language that contradicts the confirmed card puts the row back under To do; a click while the large pictures are up only puts them away");
  ok("he can fix the number and the language on the row: the title follows, his card stays, the reader's own answer is kept, and typing it back clears the fix");
  await page.setViewportSize({ width: 660, height: 900 }); { const wide = await page.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => !e.closest(".ccnav") && e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 5).map((e) => e.tagName + "." + e.className + "#" + e.id + " " + Math.round(e.getBoundingClientRect().right))); assert.deepStrictEqual(wide, []); } if (SHOT) await page.screenshot({ path: path.join(SHOT, "lang-660.png"), fullPage: true }); ok("no sideways scrolling at 660 wide");
  M.store.recogKey = ""; await page.goto(ORIGIN + "/pricing/lang.html"); await page.click("#list"); await page.locator("#batches tr.pickme").click(); await page.waitForFunction(() => /Stopped/.test(document.getElementById("rst").textContent)); assert(/no card reader key/.test(await page.textContent("#rst"))); ok("no key: stops with a plain reason, reads nothing");
  M.store = { recogKey: "sk-test", recogModel: "haiku" }; M.fail = 500; const before = M.asks; await open(); await read();
  assert(/^Stopped with \d+ scans? not read/.test(await page.textContent("#rst"))); assert(M.asks - before < 7 * 5); assert.strictEqual(await page.textContent("#read") !== "", true); assert.strictEqual(Object.values(M.store.lgB77.reads).filter((r) => r.name).length, 0); ok("the reader failing 5 times in a row stops the run; nothing is kept as a reading");
  M.fail = 0; M.blank = true; await open(); await read(); const a2 = M.asks; await open(); assert.strictEqual(await page.locator("#read").isHidden(), true); assert.strictEqual(M.asks, a2); ok("a photo with nothing to read is remembered too, never paid for twice");
  { // Derek, 2027-01-02: "redeem this batch and not set anything aside": a scan the reader could not read is finished by hand
    assert(/couldn't be read/.test(await row(1).textContent())); assert.strictEqual(await row(1).locator(".lgsel").count(), 0);
    await row(1).locator("button.find").click(); assert.strictEqual(await page.locator("#findp .findq").count(), 0); assert(/Which language/.test(await page.locator("#findp").textContent()));
    assert.strictEqual(await page.locator('#findp .findlang button[data-lang="en"]').count(), 0); assert.strictEqual(Object.keys((M.store.lgB77 || {}).picks || {}).length, 0);
    await page.locator('#findp .findlang button[data-lang="jp"]').click(); await page.waitForSelector("#findp .findq"); assert.strictEqual(await page.locator("#findp .findq").inputValue(), "");
    await page.locator("#findp .findq").fill("pikachu 16"); await page.locator('#findp .findres .alt[data-pid="9011"]').click();
    await page.waitForFunction(() => /Confirmed/.test(document.querySelector('.lr[data-seq="1"]').textContent)); assert.deepStrictEqual([M.store.lgB77.picks[501].kind, M.store.lgB77.picks[501].pid, M.store.lgB77.picks[501].hand], ["jp", "9011", true]);
    assert(!/Read on the scan/.test(await row(1).textContent()));
    { const n1 = row(1).locator("input.num").first(); await n1.fill("16"); await n1.blur(); await page.waitForFunction(() => document.querySelector('.lr[data-seq="1"] input.num').value === "16"); assert.strictEqual(M.store.lgB77.picks[501].pid, "9011", "a typed number keeps the card he found"); }
    await row(3).locator("button.find").click(); await page.locator('#findp .findlang button[data-lang="zh"]').click(); await page.waitForSelector("#findp .findq");
    await page.locator("#findp .findq").fill("ditto"); await page.locator('#findp .findres .alt[data-pid="9006"]').click();
    await page.waitForFunction(() => /Confirmed/.test(document.querySelector('.lr[data-seq="3"]').textContent)); assert(/No listing title yet/.test(await row(3).textContent())); assert.strictEqual(M.store.lgB77.picks[503].title, "");
    const n = row(3).locator("input.num").first(); assert.strictEqual(await n.inputValue(), ""); await n.fill("134"); await n.blur();
    await page.waitForFunction(() => /\*\*CHINESE\*\* NM Ditto 134/.test(document.querySelector('.lr[data-seq="3"]').textContent)); assert.strictEqual(M.store.lgB77.picks[503].kind, "en");
    const L2 = require(path.join(EXT, "pricing/lang-core.js"));
    let q = L2.lgPropose(ITEMS[0], L2.lgFixed({ error: "x", language: "jp", name: "" }, {}), null); assert.strictEqual(q.lang, "", "the reader's own guess on a failed reading is never the language");
    q = L2.lgPropose(ITEMS[0], L2.lgFixed({ blank: true, number: "999" }, { lang: "zh" }), null); assert.deepStrictEqual([q.lang, q.unread, q.read.number, q.pick], ["zh", true, "", null], "only the number he typed counts on an unread scan");
    q = L2.lgPropose(ITEMS[0], L2.lgFixed(null, { number: "5" }), null); assert.strictEqual(q.lang, "");
    { M.store.lgB77.reads[502] = { error: "API busy (529)" }; await open(); assert.strictEqual(await page.locator("#read").isVisible(), true); await row(2).locator("button.find").click(); await page.locator('#findp .findlang button[data-lang="jp"]').click(); await page.waitForSelector("#findp .findq"); await page.locator("#findp .findq").fill("pikachu 16"); await page.locator('#findp .findres .alt[data-pid="9011"]').click();
      await page.waitForFunction(() => /Confirmed/.test(document.querySelector('.lr[data-seq="2"]').textContent)); const a3 = M.asks; await open(); assert.strictEqual(await page.locator("#read").isHidden(), true, "a scan he finished by hand is not offered for reading again"); assert.strictEqual(M.asks, a3); assert.strictEqual(M.store.lgB77.picks[502].pid, "9011"); }
    ok("a scan that couldn't be read: he picks the language, searches, and types the number; nothing is proposed for him");
  }
  { // Derek, 2027-01-02: "i keep reconfirming cards that i had already confirmed ... can we save states better? ... account for edge cases (such as if i go and edit a card myself in scan and identify)"
    M.blank = false; M.fail = 0; M.store = { recogKey: "sk-test", recogModel: "haiku" }; await open(); await read();
    await row(1).locator(".la button.main").click(); await row(3).locator(".la button.main").click(); await page.waitForFunction(() => /Saved on this computer .*2 confirmed/.test(document.getElementById("sst").textContent));
    assert.strictEqual(M.store.lgB77.picks[503].src, "p509951"); const asks = M.asks;
    await open(); await tab("Confirmed"); assert(/Confirmed/.test(await row(1).textContent()) && /Confirmed/.test(await row(3).textContent()), "a reload keeps every confirmed card"); assert(/2 confirmed/.test(await page.textContent("#sst"))); assert.strictEqual(M.asks, asks);
    const it3 = ITEMS[2], was = Object.assign({}, it3); it3.name = "Houndoom - 205/197"; it3.cardNumber = "205/197"; it3.legacyId = 509952; await open();
    assert.strictEqual(M.store.lgB77.picks[501].pid, "9001", "the other cards stay confirmed"); assert(!/Confirmed/.test(await row(3).textContent())); assert(/changed this card in Scan & Identify/.test(await row(3).textContent())); assert.strictEqual(M.store.lgB77.picks[503], undefined); await open(); assert(/changed this card in Scan & Identify/.test(await row(3).textContent()), "the reason is still there after another reload");
    Object.assign(it3, was); delete M.store.lgB77.picks[501].src; await open(); await tab("Confirmed"); assert(/Confirmed/.test(await row(1).textContent())); await tab("To do"); assert.strictEqual(M.store.lgB77.picks[501].src, "p610433", "a card confirmed by an older version is kept and noted");
    M.full = true; await row(2).locator("button", { hasText: /None of these|Set aside/ }).click(); await page.waitForFunction(() => /NOT saved/.test(document.getElementById("sst").textContent)); assert.strictEqual(await page.locator("#sst.bad").count(), 1); M.full = false;
    ok("progress: every tap saves and says so; a reload keeps it; only a card edited in Scan & Identify comes back; a failed save is said in red");
  }
  { // Derek, 2027-01-02: "reverse holofoil, holofoil, unlimited ... shadowless, don't we need the ability to check those?"
    CARDS[0].px = { Holofoil: { m: 20 }, "Reverse Holofoil": { m: 3.5 } };
    M.store = { recogKey: "sk-test", recogModel: "haiku" }; await open(); await read(); assert.strictEqual(await row(1).locator("select.print").count(), 0, "no printing before the card is confirmed");
    await row(1).locator(".la button.main").click(); const sp = row(1).locator("select.print"); await sp.waitFor(); assert.strictEqual(await sp.inputValue(), "?", "nothing is preselected"); assert.deepStrictEqual(await sp.locator("option").allTextContents(), ["Which printing?", "Holofoil · $20.00", "Reverse Holofoil · $3.50"]);
    assert(/Pick the printing of your card/.test(await row(1).textContent())); assert.strictEqual((M.store.lgB77.print || {})[501], undefined);
    await row(3).locator(".la button.main").click(); await page.waitForFunction(() => /Confirmed/.test(document.querySelector('.lr[data-seq="3"]').textContent)); assert.strictEqual(await row(3).locator("select.print").count(), 0, "a card with one printing asks nothing");
    if (SHOT) await row(1).screenshot({ path: path.join(SHOT, "lang-printing.png") });
    await sp.selectOption("Reverse Holofoil"); await page.waitForFunction(() => !/Pick the printing/.test(document.querySelector('.lr[data-seq="1"]').textContent)); assert.strictEqual(M.store.lgB77.print[501], "Reverse Holofoil"); assert.strictEqual(await row(1).locator("select.print").inputValue(), "Reverse Holofoil");
    await page.click("#copy"); assert(/^1\t.*\tReverse Holofoil$/m.test(await page.evaluate(() => window.__clip)));
    await row(1).locator("button", { hasText: "Undo" }).click(); await page.waitForFunction(() => !/Confirmed/.test(document.querySelector('.lr[data-seq="1"]').textContent)); assert.strictEqual(M.store.lgB77.print[501], undefined, "the printing belonged to the card he confirmed");
    delete CARDS[0].px;
    ok("printing: his pick on a confirmed card with more than one printing, with market prices, nothing preselected; it is saved and copied");
  }
  await browser.close();
  console.log(n + " checks passed");
})().catch((e) => { console.error(e); process.exit(1); });

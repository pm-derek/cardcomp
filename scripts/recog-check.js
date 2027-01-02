#!/usr/bin/env node
// Checks for the auto-recognition experiment. No API key needed. Exits 1 on any failure.
//   node scripts/recog-check.js
// 1. fixtures:   autoMatch on the 20 confirmed frames as read by Opus / Haiku / Sonnet (docs/recog-reads).
//    1b: Derek's first live test, 23 lots: Haiku as streamed, Sonnet / Opus on the same frames.
//    1c: his second session, 33 lots, mostly Sonnet as streamed (stamped promos, anniversary reprints).
//                Hard rule: a strong suggestion is never the wrong card.
// 2. regression: manual search gives identical results with and without recog/automatch.js loaded.
// 3. strip:      in a temp copy, scripts/strip-recog.js restores every touched file to main as it was before the
//                experiment (apart from later unrelated changes), leaves nothing that mentions it, and the app still works.
// 4. capture:    read now on a mock Whatnot page with a live <video>: video copy, screenshot fallback when the
//                canvas is blocked, no video.
// 5. auto, extension side: lot timer -> frame -> API (mocked) -> CardComp message, second frame rules, errors, records;
//    reading a card held up before the timer, skipping a sold card still held, reusing the reading at timer start.
// 6. auto, CardComp side: the auto line, switch, filled results with the mark, typing respected, outcome reported.
// 7. extension log store (store.js, fake GitHub API: stored queue, prune / read / edit failures, the other device's copy)
//    and the lot reader (whatnot.js, mock page: chat and giveaway text, learning Derek's name, orphaned after a reload).
// Needs playwright (preinstalled in the cloud session; locally: npm i playwright && npx playwright install chromium).
const fs = require("fs"), path = require("path"), http = require("http"), os = require("os"), { execSync } = require("child_process");
let chromium; try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const ROOT = path.resolve(__dirname, "..");
const OUT = process.env.RECOG_OUT || os.tmpdir();
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "  ok   " : "  FAIL ") + msg); if (!cond) fails++; };

function serve(dir, extra) {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    if (extra && extra[u]) { res.writeHead(200, { "content-type": "text/html" }); return res.end(extra[u]); }
    const p = path.join(dir, u.replace(/^\/+/, "") || "index.html");
    if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    const ct = p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8";
    res.writeHead(200, { "content-type": ct }); fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, base: "http://127.0.0.1:" + srv.address().port })));
}
async function appPage(browser, base, blockRecog) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  if (blockRecog) await page.route(/recog\/automatch\.js/, (r) => r.abort());
  await page.goto(base + "/index.html");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  page.errors = errors;
  return page;
}

(async () => {
  const browser = await chromium.launch();
  const { srv, base } = await serve(ROOT, { "/__mock": fs.readFileSync(path.join(__dirname, "recog-mock.html"), "utf8") });

  // ---------- 0. slow reads (2026-12-12): a read not answering after 3.5 s gets a second request, first good answer wins ----------
  {
    console.log("0. hedged reads (recog-read.js, mocked fetch)");
    const vm = require("vm"), src = fs.readFileSync(path.join(ROOT, "extension/recog/recog-read.js"), "utf8");
    const scen = async (delays) => {
      let n = 0; const calls = [];
      const body = (text, d, sig) => new ReadableStream({ async start(c) { const enc = new TextEncoder(), ev = (o) => c.enqueue(enc.encode("data: " + JSON.stringify(o) + "\n\n"));
        ev({ type: "message_start", message: { model: "claude-sonnet-5-5", usage: {} } });
        try { await new Promise((r, j) => { const t = setTimeout(r, d); sig.addEventListener("abort", () => { clearTimeout(t); j(Object.assign(new Error("aborted"), { name: "AbortError" })); }); }); } catch (e) { c.error(e); return; }
        ev({ type: "content_block_delta", delta: { type: "text_delta", text } }); ev({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: {} }); c.close(); } });
      const ctx = { console, setTimeout, clearTimeout, TextDecoder, TextEncoder, AbortController, ReadableStream,
        fetch: async (u, o) => { const i = n++; calls.push({ aborted: false }); o.signal.addEventListener("abort", () => (calls[i].aborted = true));
          const t = JSON.stringify({ visible: true, item: "card", name: "Pikachu " + i, lang: "en", num: "25", total: "102", rarity: "", stamp: "", finish: "", set: "", ptype: "", conf: 0.9, box: [] });
          return { ok: true, status: 200, headers: { get: () => "text/event-stream" }, body: body(t, delays[i], o.signal), text: async () => "" }; } };
      vm.createContext(ctx); vm.runInContext(src + "\n;this.recogRead = recogRead;", ctx);
      const parts = [], t0 = Date.now(), r = await ctx.recogRead("data:image/jpeg;base64,AAAA", "sonnet", "k", (p) => parts.push(p.name), "pkmn");
      await new Promise((r) => setTimeout(r, 50));
      return { took: Date.now() - t0, name: r.read && r.read.name, hedged: r.hedged || "", calls: calls.length, aborted: calls.filter((c) => c.aborted).length, parts };
    };
    let h = await scen([800]);
    ok(h.calls === 1 && h.name === "Pikachu 0" && !h.hedged && h.took < 1500, "a read answering in 0.8 s: one request, no second (" + h.took + " ms)");
    h = await scen([9000, 1000]);
    ok(h.calls === 2 && h.name === "Pikachu 1" && h.hedged === "second" && h.aborted === 1 && h.took < 5500 && h.parts.join() === "Pikachu 1", "a 9 s request: the second request answers at ~4.5 s, the slow one is cancelled, one partial fill (" + h.took + " ms)");
    h = await scen([4000, 3000]);
    ok(h.calls === 2 && h.name === "Pikachu 0" && h.hedged === "first" && h.aborted === 1, "the first request still wins when it answers first; the second is cancelled (" + h.took + " ms)");
  }
  // ---------- 1. fixtures ----------
  console.log("1. fixtures: autoMatch on 20 confirmed frames");
  const truth = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/recog-reads/truth.json"), "utf8"));
  const app = await appPage(browser, base, false);
  const summary = [];
  const byModel = {};
  for (const model of ["opus", "haiku", "sonnet"]) {
    const reads = fs.readFileSync(path.join(ROOT, "docs/recog-reads", model + ".jsonl"), "utf8").split("\n").filter((l) => l.trim().startsWith("{")).map((l) => JSON.parse(l));
    const res = await app.evaluate(({ reads, model }) => reads.map((r) => { const m = autoMatch(r, { model: "claude-" + model }); return { shot: r.shot, kind: m.kind, strength: m.strength, suggestion: m.suggestion, top: m.cards.slice(0, 5).map((c) => c.id), note: m.note }; }), { reads, model });
    const s = { strongRight: 0, strongWrong: 0, weakRight: 0, weakWrong: 0, pickInTop5: 0, pickMissing: 0, notInCatalogQuiet: 0, notInCatalogSuggested: 0 };
    const rows = [];
    for (const r of res) {
      const t = truth[r.shot]; if (!t) continue;
      const right = (id) => t.ids.includes(id);
      let v;
      if (!t.ids.length) { if (r.suggestion) { s.notInCatalogSuggested++; v = "suggested a card, real one not in catalog"; } else { s.notInCatalogQuiet++; v = "ok: no suggestion"; } }
      else if (r.suggestion) { const k = r.strength === "strong" ? "strong" : "weak"; if (right(r.suggestion)) { s[k + "Right"]++; v = k + " right"; } else { s[k + "Wrong"]++; v = k + " WRONG"; } }
      else if (r.top.some(right)) { s.pickInTop5++; v = "no suggestion, right card in top 5"; }
      else { s.pickMissing++; v = "no suggestion, right card not in top 5"; }
      rows.push(`    ${String(r.shot).padStart(2)} ${r.kind.padEnd(11)} ${(r.strength || "-").padEnd(6)} ${r.suggestion || "-"}  ${v}`);
    }
    byModel[model] = res;
    console.log(`  ${model}`); console.log(rows.join("\n"));
    summary.push({ model, ...s });
    ok(s.strongWrong === 0, `${model}: no strong suggestion is the wrong card (${s.strongRight} strong, all right)`);
  }
  console.table(summary);
  const op = Object.fromEntries(byModel.opus.map((r) => [r.shot, r]));
  ok(op[1].kind === "ambiguous" && op[1].top.slice(0, 2).every((id) => truth[1].ids.includes(id)), "Ursaring 061/070 JP: its 2 printings (regular, Mirror Holofoil) listed first");
  ok(byModel.haiku.find((r) => r.shot === 1).strength !== "strong", "Haiku's invented 063/090 is not a strong suggestion (set total does not fit)");
  ok(op[2].kind === "ambiguous" && op[2].top.slice(0, 3).every((id) => truth[2].ids.includes(id)), "Time-Space Distortion 012/012: the 3 Collection Packs listed first, no pick");
  ok(op[7].kind === "number-miss" && !op[7].suggestion && !op[7].top.some((id) => /mewtwo/i.test(id)), "Kyurem ex 157 (not in catalog): no suggestion, no Mewtwo ex #157");
  ok(op[8].kind === "near" && op[8].suggestion === "swsh9-162", "Honchkrow V read 161: weak suggestion #162");
  ok(!op[9].suggestion && !op[9].top.some((id) => /sinistcha/i.test(id)), "Cetitan ex 210 (not in catalog): no suggestion, no Sinistcha");
  ok(op[19].suggestion !== "sv10-232", "Garchomp read as full art: never the $185 SIR");
  ok(op[15].suggestion === "me2pt5-223" && op[16].suggestion === "me4-89", "IR reads with no number pick the one IR printing (Numel, Frogadier)");
  ok(byModel.sonnet.find((r) => r.shot === 19).suggestion !== "sv10-232", "Sonnet's SIR read on the Garchomp UR: no $185 SIR suggestion (price-spread guard)");
  const zh = await app.evaluate(() => autoMatch({ name: "Pikachu ex", number: "238", total: "191", language: "zh", rarity: "Special Illustration Rare" }));
  ok(zh.kind === "foreign" && !zh.suggestion && /Chinese/.test(zh.note) && zh.cards.length > 0, "Chinese reading: never matched as the English card (no suggestion, English listed for reference)");
  ok(app.errors.length === 0, "no page errors (" + (app.errors[0] || "") + ")");

  // ---------- 1b. Derek's first live test (2026-10-16): 23 lots, 3 sellers, Haiku live + Sonnet / Opus on the same frames
  console.log("1b. live lots: Haiku (as streamed), Sonnet and Opus (same frames)");
  const live = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/recog-reads/live-2026-10-16.json"), "utf8")).lots;
  const altReads = (m) => Object.fromEntries(fs.readFileSync(path.join(ROOT, "docs/recog-reads/live-" + m + ".jsonl"), "utf8").split("\n").filter((l) => l.trim().startsWith("{")).map((l) => { const j = JSON.parse(l); return [j.shot, j]; }));
  const liveRows = [];
  for (const model of ["haiku", "sonnet", "opus"]) {
    const alt = model === "haiku" ? null : altReads(model);
    const res = await app.evaluate(({ live, alt, model }) => {
      const RANK = { exact: 5, near: 4, unique: 3, ambiguous: 2, "number-miss": 1, none: 0 };
      return live.map((l) => {
        const short = l.frames[0] ? Math.min(...l.frames[0].split("x").map(Number)) : 0;
        const reads = alt ? (alt[l.shot] ? [alt[l.shot]] : []) : l.reads.filter((r) => r.name && r.card_visible !== false);
        let best = null;
        for (const r of reads) { const m = autoMatch(r, { short, model: "claude-" + model }); if (!best || (RANK[m.kind] || 0) >= (RANK[best.kind] || 0)) best = m; }
        return { shot: l.shot, truth: l.truth && l.truth.ids, sug: best && best.suggestion, strength: best && best.strength, ids: best ? best.cards.map((c) => c.id) : [] };
      });
    }, { live, alt, model });
    const t = res.filter((r) => r.truth);
    const row = { model, lots: t.length, strongRight: 0, strongWrong: 0, guessRight: 0, guessWrong: 0, listed: 0, notListed: 0 };
    for (const r of t) {
      if (r.sug) { const okk = r.truth.includes(r.sug); row[(r.strength === "strong" ? "strong" : "guess") + (okk ? "Right" : "Wrong")]++; }
      else if (r.ids.some((id) => r.truth.includes(id))) row.listed++; else row.notListed++;
    }
    liveRows.push(row);
    ok(row.strongWrong === 0, `${model}: no strong suggestion is the wrong card (${row.strongRight} strong)`);
    if (model !== "haiku") ok(row.guessWrong === 0 && row.notListed === 0, `${model}: no wrong guess, every right card listed (${row.strongRight + row.guessRight} of ${row.lots} picked right)`);
    else {
      ok(!res.some((r) => r.sug === "neo1-9"), "haiku: Lugia set guess 'Neo Genesis' never suggests the $1,300 Neo Genesis Lugia");
      ok(res.find((r) => r.shot === 4).sug === "tc:88750", "haiku: Rhyperior LV.X DP29 found (catalog spells it LVX)");
    }
  }
  console.table(liveRows);

  // ---------- 1c. second live session (lots 24-56), mostly Sonnet as streamed: stamped promos
  console.log("1c. second live session: stamped promos, anniversary reprints");
  const live2 = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/recog-reads/live-2026-10-16b.json"), "utf8")).lots;
  const sess2 = await app.evaluate((live2) => {
    const RANK = { exact: 5, near: 4, unique: 3, foreign: 2, ambiguous: 2, "number-miss": 1, none: 0 };
    return live2.map((l) => {
      const short = l.frames[0] ? Math.min(...l.frames[0].split("x").map(Number)) : 0;
      const reads = l.reads.filter((r) => r.name && r.card_visible !== false);
      let best = null;
      for (const r of reads) { const m = autoMatch(r, { short, model: r.model || "" }); if (!best || (RANK[m.kind] || 0) >= (RANK[best.kind] || 0)) best = m; }
      return { shot: l.shot, truth: l.truth && l.truth.ids, sug: best && best.suggestion, strength: best && best.strength, ids: best ? best.cards.map((c) => c.id) : [] };
    });
  }, live2);
  const t2 = sess2.filter((r) => r.truth), by2 = Object.fromEntries(sess2.map((r) => [r.shot, r]));
  const right2 = t2.filter((r) => r.sug && r.truth.includes(r.sug)).length, wrong2 = t2.filter((r) => r.sug && !r.truth.includes(r.sug)).length;
  ok(!t2.some((r) => r.strength === "strong" && !r.truth.includes(r.sug)), "session 2: no strong suggestion is the wrong card");
  ok(right2 >= 12 && wrong2 <= 1 && t2.every((r) => r.ids.some((id) => r.truth.includes(id))), `session 2: ${right2} of ${t2.length} picked right, ${wrong2} wrong (was 8 and 5), every right card listed`);
  ok(by2[37].sug === "tc:654703" && by2[53].sug === "tc:623594" && by2[56].sug === "tc:618107", "stamp names the stamped product (Bulbasaur Mega Evolution, N's Reshiram Journey Together, Leafeon Prismatic Evolutions)");
  ok(by2[34].sug === "me55c-106", "anniversary stamp read as 25th still finds the 30th Celebration Classic Collection Shining Celebi, not Neo Destiny");

  // ---------- 1c2. "M" or "Mega", never both (Derek, 2026-12-29: M Steelix EX 68 read as Mega found nothing)
  {   // TAG TEAM pairs (Derek, 2026-12-31): "Tag Team" copied into the name, or the pair named the other way round, found nothing
    const r = await app.evaluate(() => {
      const one = (o) => { const m = autoMatch(Object.assign({ card_visible: true, language: "en", confidence: 0.9 }, o), { short: 900, model: "claude-sonnet-5-5" }); return { k: m.kind, sug: m.suggestion || "", n: m.cards.map((c) => c.n), ids: m.cards.map((c) => c.id) }; };
      const all = (re) => CARDS.filter((c) => (c.lang || "en") === "en" && !c.sealed && re.test(c.n)).map((c) => c.id).sort().join(",");
      return { tt: one({ name: "Reshiram & Charizard Tag Team GX" }), plain: one({ name: "Reshiram & Charizard GX" }), swap: one({ name: "Giratina & Garchomp GX" }), swap2: one({ name: "Giratina & Garchomp Tag Team GX" }),
        no: one({ name: "Giratina & Darkrai GX" }), solo: one({ name: "Charizard GX" }), rc: all(/^Reshiram (&|and) Charizard[- ]GX/), gg: all(/^Garchomp (&|and) Giratina[- ]GX/) };
    });
    const same = (x, want) => x.ids.slice().sort().join(",") === want && want.length > 0;
    ok(same(r.tt, r.rc) && same(r.plain, r.rc), "Reshiram & Charizard Tag Team GX lists every Reshiram & Charizard-GX, the same as without the words (" + r.tt.n.length + " cards, was " + r.tt.k + ")");
    ok(same(r.swap, r.gg) && same(r.swap2, r.gg), "Giratina & Garchomp GX finds Garchomp & Giratina-GX, all of them (" + r.swap.n.length + ")");
    ok(r.no.k === "none" && !r.no.n.length, "a pair that does not exist (Giratina & Darkrai GX) still shows nothing, never a near pair");
    ok(r.solo.n.length > 0 && r.solo.n.every((n) => !/&/.test(n)), "Charizard GX alone never lists a TAG TEAM pair");
    // Derek, 2027-01-02: an English M Venusaur-EX 100/108 read "jp" with no number listed only the Japanese cards, and he bid
    // off the $463 Japanese one. M / Mega art has Japanese lettering on English cards: both languages are listed, nothing picked.
    const lu = await app.evaluate(() => {
      const one = (o) => { const m = autoMatch(Object.assign({ card_visible: true, language: "jp", number: "", total: "", confidence: 0.85 }, o), { short: 900, model: "claude-sonnet-5-5" }); return { k: m.kind, sug: m.suggestion || "", un: !!m.langUnsure, note: m.note || "", langs: m.cards.map((c) => c.lang || "en"), ids: m.cards.map((c) => c.id), names: m.cards.map((c) => c.n) }; };
      return { v: one({ name: "M Venusaur EX", rarity: "Full Art Ultra Rare" }), vj: one({ name: "M Venusaur EX", number: "089", total: "087" }), ve: one({ name: "M Venusaur EX", number: "100", total: "108" }),
        mg: one({ name: "Mega Clefable ex" }), pk: one({ name: "Venusaur ex" }), en: one({ name: "M Venusaur EX", language: "en" }),
        n100: one({ name: "M Venusaur EX", number: "100" }), n089: one({ name: "M Venusaur EX", number: "089" }), n2: one({ name: "M Venusaur EX", number: "2" }), dash: one({ name: "M-Venusaur EX" }), ms: one({ name: "Mega Steelix ex" }) };
    });
    ok(lu.v.un && !lu.v.sug && lu.v.k === "ambiguous" && lu.v.ids.includes("xy12-100") && lu.v.ids.includes("jp:606167") && /JAPANESE or ENGLISH/.test(lu.v.note), "M Venusaur EX read as Japanese with no number: both languages listed, nothing suggested, the note asks: " + lu.v.ids.join(" "));
    ok(lu.v.langs.slice(0, 3).includes("en") && lu.v.langs.slice(0, 3).includes("jp"), "both languages are in the first three: " + lu.v.langs.join(" "));
    ok(lu.v.names.every((n) => /^M /.test(n)), "the M / Mega split holds in the mixed list (no Mega card): " + lu.v.names.join(" | "));
    ok(lu.mg.un && lu.mg.langs.includes("en") && lu.mg.langs.includes("jp") && lu.mg.names.every((n) => /^Mega /.test(n)), "Mega Clefable ex the same, Mega cards only");
    ok(!lu.vj.un && lu.vj.sug === "jp:606167" && lu.vj.langs.every((l) => l === "jp"), "with its Japanese number read (089/087) it is the Japanese card, as before");
    ok(!lu.ve.un && lu.ve.sug === "xy12-100", "with the English number read (100/108) it is the English card, as before");
    ok(!lu.pk.un && lu.pk.langs.every((l) => l === "jp"), "other names read as Japanese stay Japanese only (Venusaur ex)");
    ok(!lu.en.un && lu.en.langs.every((l) => l === "en"), "an English read is untouched");
    ok(lu.n100.un && !lu.n100.sug && lu.n100.langs.includes("en") && lu.n100.langs.includes("jp"), "number 100 with no total: a number alone never switches the language and picks: both listed, nothing suggested: " + lu.n100.ids.join(" "));
    ok(lu.n089.ids[0] === "jp:606167" && lu.n089.langs.every((l) => l === "jp"), "number 089 with no total: only the Japanese card has it, so Japanese");
    ok(lu.n2.un && !lu.n2.sug && lu.n2.langs.includes("en") && lu.n2.langs.includes("jp"), "number 2 with no total: both languages have a #2, so both are listed and nothing is picked: " + lu.n2.ids.join(" "));
    ok(lu.dash.un, "\"M-Venusaur EX\" is an M name too");
    ok(lu.ms.un && !lu.ms.sug && lu.ms.k === "ambiguous" && lu.ms.langs.every((l) => l === "en") && !/both are listed/.test(lu.ms.note) && /JAPANESE or ENGLISH/.test(lu.ms.note), "a name only English cards carry: listed, nothing picked, still a question, never \"both are listed\": " + lu.ms.note);
    // Derek, 2027-01-01: the SM240 promo on stream listed the Unified Minds card alone. TCGplayer spells its own products "and".
    const tp = await app.evaluate(() => {
      const one = (o) => { const m = autoMatch(Object.assign({ card_visible: true, language: "en", confidence: 0.9 }, o), { short: 900, model: "claude-sonnet-5-5" }); return { k: m.kind, sug: m.suggestion || "", ids: m.cards.map((c) => c.id) }; };
      const set = (id) => (CARDS.find((c) => c.id === id) || {}).s || "";
      const pairs = [...new Set(CARDS.filter((c) => (c.lang || "en") === "en" && !c.sealed && / and .* GX\b/.test(c.n) && !/^TAG TEAM/.test(c.n)).map((c) => c.n.replace(/ GX\b.*$/, "")))];
      let lost = 0, deck = 0; const ex = [];
      for (const p of pairs) {
        const want = CARDS.filter((c) => (c.lang || "en") === "en" && !c.sealed && (c.n === p + " GX" || c.n.startsWith(p + " GX "))).map((c) => c.id);
        const got = one({ name: p.replace(" and ", " & ") + " GX", rarity: "Tag Team GX full art" });
        if (want.some((id) => !got.ids.includes(id))) { lost++; ex.push(p); }
        if (/^(World Championship Decks|Jumbo Cards)$/.test(set(got.sug))) deck++;
      }
      const e = one({ name: "Espeon & Deoxys GX", number: "SM240", rarity: "Black Star Promo Tag Team GX" }), u = one({ name: "Umbreon & Darkrai GX" });
      return { pairs: pairs.length, lost, deck, ex: ex.slice(0, 3), e, eSet: e.ids.map(set), u: u.ids.map(set), solo: one({ name: "Sword and Shield" }).k };
    });
    ok(tp.pairs > 10 && tp.lost === 0, "every TAG TEAM pair read with & lists its promo, Jumbo and deck copies too (" + tp.pairs + " pairs, " + tp.lost + " missing " + tp.ex.join(", ") + ")");
    ok(tp.deck === 0, "a full art read with no number never picks a World Championship deck copy or a Jumbo card (" + tp.deck + ")");
    ok(tp.eSet[0] === "SM Promos" && tp.eSet.includes("Unified Minds") && !/Jumbo|World/.test((tp.e.sug && tp.eSet[tp.e.ids.indexOf(tp.e.sug)]) || ""), "Espeon & Deoxys GX SM240: the promo is first, the Unified Minds card is still listed (" + tp.e.k + ", " + tp.eSet.join(" / ") + ")");
    ok(tp.u.includes("SM Promos") && tp.u.includes("Unified Minds"), "Umbreon & Darkrai GX with no number lists the promo beside the set card (" + tp.u.join(" / ") + ")");
    // the same names typed (or handed to search by a scan): "tag team" beside a pair, and "and" for "&", lost cards
    const sr = await app.evaluate(() => {
      const find = (q) => { const P = parse(q); return searchCards({ q: P.q, qFull: P.qFull, f: P.f }, { all: true }).res.map((x) => x.id || (x.r && x.r.id)); };
      const want = (re) => CARDS.filter((c) => (c.lang || "en") === "en" && !c.sealed && re.test(c.n)).map((c) => c.id);
      const miss = (q, re) => { const got = find(q); return want(re).filter((id) => !got.includes(id)).length; };
      return { n: want(/^Pikachu & Zekrom-GX/).length, a: miss("Pikachu & Zekrom GX", /^Pikachu & Zekrom-GX/), b: miss("Pikachu & Zekrom Tag Team GX", /^Pikachu & Zekrom-GX/), c: miss("eevee and snorlax gx", /^Eevee & Snorlax-GX/),
        d: miss("Mega Sableye & Tyranitar GX", /^Mega Sableye & Tyranitar-GX/), solo: find("charizard gx").length };
    });
    ok(sr.n >= 3 && sr.a === 0 && sr.b === 0, "search: Pikachu & Zekrom Tag Team GX shows every Pikachu & Zekrom-GX, like the name alone (" + JSON.stringify(sr) + ")");
    ok(sr.c === 0 && sr.d === 0 && sr.solo > 0, "search: 'and' for '&' and a Mega pair find all their cards");
    // typed TAG TEAM pairs find TCGplayer's own "and" products too (2027-01-02: "espeon and deoxys gx" listed the set card alone)
    const tt = await app.evaluate(() => {
      const find = (q) => { const P = parse(q); return searchCards({ q: P.q, qFull: P.qFull, f: P.f }, { all: true }).res.map((x) => x.id || (x.r && x.r.id)); };
      const nm = (ids) => ids.map((id) => (CARDS.find((c) => c.id === id) || {}).n || id);
      const pairs = CARDS.filter((c) => (c.lang || "en") === "en" && !c.sealed && / and .*GX/.test(c.n) && !/^TAG TEAM/.test(c.n));
      const lostAnd = pairs.filter((c) => !find(c.n.replace(/ GX.*$/, " gx").toLowerCase()).includes(c.id)).map((c) => c.n);
      const lostAmp = pairs.filter((c) => !find(c.n.replace(/ and /, " & ").replace(/ GX.*$/, " gx").toLowerCase()).includes(c.id)).map((c) => c.n);
      return { n: pairs.length, lostAnd, lostAmp, ed: nm(find("espeon and deoxys gx")), ed2: nm(find("espeon & deoxys gx")), mew: nm(find("mew")).filter((n) => !/\bMew\b/.test(n)).length, prime: nm(find("umbreon prime"))[0], zard: find("charizard gx").length };
    });
    ok(tt.n > 10 && !tt.lostAnd.length && !tt.lostAmp.length, "search: every \"and\" TAG TEAM product is found by its pair typed with \"and\" or \"&\" (" + tt.n + " products; lost: " + tt.lostAnd.concat(tt.lostAmp).slice(0, 4).join(" | ") + ")");
    ok(tt.ed.length >= 4 && tt.ed.some((n) => /SM240/.test(n)) && tt.ed.some((n) => /&/.test(n)) && tt.ed.every((n) => /Espeon/.test(n) && /Deoxys/.test(n)) && tt.ed2.length === tt.ed.length, "\"espeon and deoxys gx\": the set card and the promo, Jumbo and deck copies, nothing else: " + tt.ed.join(" | "));
    ok(tt.mew === 0 && tt.prime === "Umbreon Prime", "\"mew\" still never lists Mewtwo; \"umbreon prime\" still leads with Umbreon Prime: " + tt.mew + " / " + tt.prime);
    // a label TCGplayer keeps only in the name (Derek, 2027-01-01: "Umbreon undaunted search works, but not 'umbreon prime'")
    const pr = await app.evaluate(() => {
      const find = (q) => { const P = parse(q); return searchCards({ q: P.q, qFull: P.qFull, f: P.f }, { all: true }).res.map((x) => x.id || (x.r && x.r.id)); };
      const primes = CARDS.filter((c) => (c.lang || "en") === "en" && !c.sealed && /\bPrime\b/.test(c.n));
      const lost = primes.filter((c) => !find(c.n.toLowerCase()).includes(c.id)).map((c) => c.n);
      const all = find("prime"), ape = CARDS.filter((c) => /^Primeape/.test(c.n)).map((c) => c.id);
      return { n: primes.length, lost, first: find("umbreon prime")[0], want: (primes.find((c) => c.n === "Umbreon Prime") || {}).id, ape: all.filter((id) => ape.includes(id)).length, rad: find("radiant greninja").length };
    });
    ok(pr.n >= 25 && !pr.lost.length && pr.first === pr.want, "search: every Prime card is found by its own name, Umbreon Prime first for 'umbreon prime' (" + JSON.stringify(pr).slice(0, 200) + ")");
    ok(pr.ape === 0 && pr.rad > 0, "search: 'prime' alone never lists Primeape, and Radiant cards still come up");
    // Mega cards TCGplayer lists by themselves (promos, Prize Pack) have no "MEGA" subtype: the name counts (Derek, 2027-01-01)
    const mg = await app.evaluate(() => {
      const find = (q) => { const P = parse(q); return searchCards({ q: P.q, qFull: P.qFull, f: P.f }, { all: true }).res.map((x) => x.id || (x.r && x.r.id)); };
      const megas = CARDS.filter((c) => (c.lang || "en") === "en" && !c.sealed && /^Mega\s/.test(c.n) && !/&/.test(c.n));
      const base = (n) => n.replace(/\s+\d{3}(\s+\d{3})?$/, "").replace(/-/g, " ").toLowerCase();
      const lost = megas.filter((c) => !find(base(c.n)).includes(c.id)).map((c) => c.n + " | " + c.s);
      const got = find("mega charizard x ex").map((id) => CARDS.find((c) => c.id === id)).filter(Boolean);
      return { n: megas.length, lost, promo: got.some((c) => c.id === "tc:680639"), other: got.filter((c) => !/^(Mega|M) Charizard/.test(c.n)).length, plain: find("charizard ex").length };
    });
    ok(mg.n >= 100 && !mg.lost.length && mg.promo, "search: every English Mega card is found by its own name, the Mega Charizard X ex promo included (" + JSON.stringify(mg).slice(0, 260) + ")");
    ok(mg.other === 0 && mg.plain > 0, "search: 'mega charizard x ex' lists only Mega Charizard cards");
  }
  {
    const r = await app.evaluate(() => {
      const one = (o) => { const m = autoMatch(Object.assign({ card_visible: true, language: "en", confidence: 0.9 }, o), { short: 900, model: "claude-sonnet-5-5" }); return { k: m.kind, st: m.strength, sug: m.suggestion || "", n: m.cards.map((c) => c.n), note: m.note || "" }; };
      return { a: one({ name: "Mega Steelix EX", number: "68", total: "114" }), b: one({ name: "Mega Steelix ex" }), m: one({ name: "M Steelix EX", number: "68", total: "114" }),
        g: one({ name: "Mega Gardevoir ex" }), mg: one({ name: "M Gardevoir EX" }), d: one({ name: "Mega Dragapult ex" }) };
    });
    const allM = (x) => x.n.length > 0 && x.n.every((n) => /^M /.test(n)), allMega = (x) => x.n.length > 0 && x.n.every((n) => /^Mega /.test(n));
    ok(r.a.k === "exact" && r.a.sug === "xy11-68" && r.a.st === "weak" && allM(r.a) && /read as Mega, only M Steelix/.test(r.a.note), "Mega Steelix EX 68/114: no Mega Steelix exists, so only the M cards show, 68 picked (never sure), and the note says so (" + [r.a.k, r.a.st, r.a.sug, r.a.note].join(", ") + ")");
    ok(r.b.k === "ambiguous" && !r.b.sug && allM(r.b), "Mega Steelix with no number: the M cards listed, nothing picked");
    ok(r.m.k === "exact" && r.m.sug === "xy11-68" && !/read as/.test(r.m.note), "M Steelix EX read as printed is unchanged");
    ok(allMega(r.g) && allM(r.mg), "a Pokemon with both kinds: a Mega read shows only Mega cards, an M read only M cards (" + r.g.n.length + " / " + r.mg.n.length + ")");
    ok(r.d.k === "none" && !r.d.n.length, "a Mega name with no M card either still finds nothing (no near-name fill)");
    const ask = fs.readFileSync(path.join(ROOT, "extension/recog/recog-read.js"), "utf8");
    ok(/only when you can see that mark printed beside the name/.test(ask) && /not "Persian ex"/.test(ask), "the reader is asked to write ex / GX / V only when it is printed");
    ok(/never turn one form into the other/.test(ask) && /"M Steelix EX"/.test(ask) && /"Mega Steelix ex"/.test(ask), "the reader is asked to copy M / Mega as printed");
  }
  // ---------- 1d. Japanese name misread, number right (Derek, 2026-10-23: Mega Golurk ex 109/076 M6 read as Mega Metagross ex)
  {
    const r = await app.evaluate(() => {
      const g = autoMatch({ name: "Mega Metagross ex", number: "109", total: "076", rarity: "Special Illustration Rare", set: "Mega Brave (M6)", language: "jp", confidence: 0.93 }, { short: 720, model: "claude-sonnet-5-5" });
      const c = autoMatch({ name: "Calyrex VMAX", number: "", total: "", rarity: "Secret Rare gold full art", language: "en", confidence: 0.8 }, { model: "claude-sonnet-5-5" });
      const k = autoMatch({ name: "Kyurem ex", number: "157", total: "086", rarity: "full art", language: "en", confidence: 0.9 }, { model: "claude-opus-5-5" });
      return { g: [g.kind, g.suggestion, g.strength, (g.pool || []).length], c: c.cards.map((x) => x.n), k: [k.kind, k.suggestion] };
    });
    ok(r.g[0] === "number" && r.g[1] === "jp:709262" && r.g[2] === "weak" && r.g[3] >= 2, "Japanese name misread: #109/076 (M6) is Mega Golurk ex, suggested weak, Metagross still in the picture pool (" + r.g.join(", ") + ")");
    ok(r.c.some((n) => /^Ice Rider Calyrex VMAX/.test(n)), "name inside a longer name: Calyrex VMAX lists Ice Rider Calyrex VMAX (" + r.c.slice(0, 3).join(", ") + ")");
    ok(r.k[0] === "number-miss" && !r.k[1], "English name that fits the set size: a sister set's #157 is not offered (Kyurem ex 157/086 stays number-miss)");
  }

  // ---------- 2. regression ----------
  console.log("2. regression: manual search unchanged");
  const without = await appPage(browser, base, true);
  ok(await without.evaluate(() => typeof window.autoMatch === "undefined"), "blocked copy really has no autoMatch");
  const corpus = await app.evaluate(() => {
    const qs = ["charizard", "charizard 4/102", "mew", "mew ex", "pikachu", "zek", "goldengo", "sv promo", "1st shadowless charizard", "25th", "30th", "ereader", "sir pikachu", "dr", "base 2", "rocket's zapdos", "misty's poliwrath", "lightning energy", "maushold ex 233/182", "shining", "umbreon vmax", "giratina v alt art", "fire", "gx", "lugia 9/111"];
    const pk = CARDS.filter((c) => (c.game || "pkmn") === "pkmn" && !c.sealed);
    for (let i = 0; i < pk.length; i += 130) qs.push((pk[i].lang === "jp" ? "jp|" : "") + pk[i].n.toLowerCase());
    return qs;
  });
  const snap = (page) => page.evaluate((qs) => qs.map((q) => {
    const jp = q.startsWith("jp|"); setGame("pkmn"); setLang(jp ? "jp" : "en", true); run(jp ? q.slice(3) : q);
    return q + " => " + document.querySelector("#status").textContent + " :: " + [...document.querySelectorAll("#results .card")].map((e) => e.dataset.id).join(",");
  }), corpus);
  const a = await snap(app), b = await snap(without);
  const diff = a.filter((x, i) => x !== b[i]);
  ok(diff.length === 0, `${corpus.length} searches identical with and without the experiment` + (diff[0] ? " (first diff: " + diff[0].slice(0, 120) + ")" : ""));
  // LV.X / levels (Derek, 2026-11-06: "lvl x, lvl 30, lvl whatever cards are not searching well")
  const lvx = await app.evaluate(() => {
    const look = (q) => { setGame("pkmn"); setLang("en", true); run(q); return [...document.querySelectorAll("#results .card")].map((e) => { const c = CARDS.find((x) => x.id === e.dataset.id); return c ? c.n : e.dataset.id; }); };
    const x = ["garchomp lvx", "garchomp lv x", "garchomp lv.x", "garchomp lvl x", "garchomp level x", "garchomp c lv.x", "Garchomp C LV.X"].map((q) => ({ q, n: look(q) }));
    return { x, lvl: look("dialga lv 43"), lvl2: look("palkia lvl.48"), ball: look("level ball"), ultra: look("ultra ball"), candy: look("rare candy"), urr: look("charizard ultra rare") };
  });
  ok(lvx.x.every((r) => r.n.length && r.n.every((n) => /garchomp/i.test(n) && /lv\.?\s*x|lvx/i.test(n))),
    "LV.X in any spelling: only Garchomp LV.X cards (" + lvx.x.map((r) => r.q + " " + r.n.length).join(", ") + ")");
  ok(lvx.lvl.length && /dialga/i.test(lvx.lvl[0]) && lvx.lvl2.length && /palkia/i.test(lvx.lvl2[0]) && lvx.ball.slice(0, 3).some((n) => /level ball/i.test(n)),
    "a level number is ignored (ball: " + lvx.ball.slice(0,3).join("|") + " dialga lv 43 -> " + lvx.lvl[0] + ", palkia lvl.48 -> " + lvx.lvl2[0] + "); 'level ball' still finds Level Ball");
  // 2026-12-10: "ball" read as short for "balloon" and "ultra" as the Ultra Rare filter; words of a real card name stay words
  ok(/^level ball/i.test(lvx.ball[0] || "") && /^ultra ball/i.test(lvx.ultra[0] || "") && /^rare candy/i.test(lvx.candy[0] || "") && /charizard/i.test(lvx.urr[0] || ""),
    "card-name words are not abbreviations or filters (level ball -> " + lvx.ball[0] + ", ultra ball -> " + lvx.ultra[0] + ", rare candy -> " + lvx.candy[0] + ", charizard ultra rare -> " + lvx.urr[0] + ")");
  // Prism Star / Gold Star (Derek, 2026-12-11: the scan filled "prism star" and found nothing, "prism" alone worked):
  // "star" was the Gold Star filter before "prism star" was looked at; the reader matched the words, the catalog the mark
  const stars = await app.evaluate(() => {
    const look = (q, l) => { setGame("pkmn"); setLang(l || "en", true); run(q); return [...document.querySelectorAll("#results .card")].map((e) => { const c = BY_ID.get(e.dataset.id); return c ? c.n : e.dataset.id; }); };
    const am = (r) => { const m = autoMatch(Object.assign({ language: "en" }, r)), c = BY_ID.get(m.suggestion) || {}; return (c.n || "-") + "|" + m.strength; };
    return { vps: look("volcanion prism star"), vpsC: look("Volcanion Prism StaR"), vp: look("volcanion prism"), vd: look("volcanion ◇"), cyrus: look("cyrus prism star"),
      cgs: look("charizard gold star"), cs: look("charizard star"), pe: look("prism energy"), sp: look("star piece"), jp: look("volcanion prism star", "jp"),
      a1: am({ name: "Volcanion Prism Star", number: "31", total: "131" }), a2: am({ name: "Lunala Prism Star" }), a3: am({ name: "Charizard Gold Star" }), a4: am({ name: "Volcanion" }) }; });
  ok(stars.vps[0] === "Volcanion ◇" && stars.vpsC[0] === "Volcanion ◇" && stars.vp[0] === "Volcanion ◇" && stars.vd[0] === "Volcanion ◇" && stars.cyrus[0] === "Cyrus ◇" && /Volcanion Prism Star/.test(stars.jp[0] || ""),
    "prism star searches find the Prism Star (" + [stars.vps[0], stars.vpsC[0], stars.vd[0], stars.cyrus[0], stars.jp[0]].join(", ") + ")");
  ok(/★/.test(stars.cgs[0] || "") && /★/.test(stars.cs[0] || "") && /^Prism Energy/.test(stars.pe[0] || "") && stars.pe.every((n) => /^Prism Energy/.test(n)) && stars.sp[0] === "Star Piece",
    "gold star finds the star; prism energy / star piece stay names (" + [stars.cgs[0], stars.pe[0], stars.sp[0]].join(", ") + ")");
  ok(stars.a1 === "Volcanion ◇|strong" && /^Lunala ◇/.test(stars.a2) && /^Charizard ★/.test(stars.a3) && !/◇/.test(stars.a4),
    "scan reads of Prism Star / Gold Star match the marked card (" + [stars.a1, stars.a2, stars.a3].join(", ") + "; plain Volcanion -> " + stars.a4 + ")");
  // scanned names with the level printed on the card (Derek, 2026-11-18: "Crobat G LV.64 30th Classic Collection never
  // returns a result"): the reading's level is dropped before matching, LV.X kept
  const lvr = await app.evaluate(() => { const one = (r) => { const m = autoMatch(Object.assign({ language: "en" }, r)), c = BY_ID.get(m.suggestion) || {}; const t = m.cards[0] || {}; return { kind: m.kind, n: m.cards.length, sug: c.n ? c.n + "|" + c.s + "|" + c.num : "", top: t.n || "", topAt: t.n ? t.n + "|" + t.s + "|" + t.num : "" }; };
    return { crobat: one({ name: "Crobat G LV.44", stamp: "30th" }), arceus: one({ name: "Arceus LV.100", number: "AR7" }), giratina: one({ name: "Giratina LV.70", number: "28", total: "127" }), zacian: one({ name: "Zacian LV.X" }) }; });
  ok(lvr.crobat.n > 0 && /^Crobat G$/.test(lvr.crobat.top) && /^Arceus\|Arceus\|AR7$/.test(lvr.arceus.sug) && /^Giratina[^|]*\|[^|]*\|28$/.test(lvr.giratina.topAt) && /Zacian LV\.X/.test(lvr.zacian.sug),
    "a scanned level is dropped (Crobat G LV.44 -> " + lvr.crobat.top + " (" + lvr.crobat.n + "), Arceus LV.100 AR7 -> " + lvr.arceus.sug + ", Giratina LV.70 28/127 -> " + lvr.giratina.topAt + "); LV.X kept (" + lvr.zacian.sug + ")");
  // the level picks the card when the number is missed (Derek, 2026-11-30, Mew Secret Wonders LV.40: 4 scans, no pick).
  // data.json carries lv only after the next ingest: the check sets Mew's (pokemon-tcg-data dp3-15, level 40) and puts it back
  const lvp = await app.evaluate(() => {
    const mew = BY_ID.get("dp3-15"), keep = mew && mew.lv; if (!mew) return null; mew.lv = "40";
    const one = (r) => { const m = autoMatch(Object.assign({ language: "en", rarity: "Holo Rare", finish: "holo" }, r), { short: 1080, model: "claude-sonnet-5-5" }); return { kind: m.kind, st: m.strength, sug: m.suggestion, pr: m.printing }; };
    const out = { noNum: one({ name: "Mew LV.40" }), badNum: one({ name: "Mew LV.40", number: "19", total: "132", finish: "reverse holo" }), noLv: one({ name: "Mew" }), wrongLv: one({ name: "Mew LV.41" }) };
    if (keep == null) delete mew.lv; else mew.lv = keep;
    return out; });
  ok(lvp && lvp.noNum.kind === "level" && lvp.noNum.st === "strong" && lvp.noNum.sug === "dp3-15" && lvp.badNum.sug === "dp3-15" && lvp.badNum.pr === "Reverse Holofoil" && lvp.noLv.sug !== "dp3-15" && lvp.wrongLv.kind !== "level",
    "the level picks the card: Mew LV.40, no number -> " + (lvp && lvp.noNum.sug + " " + lvp.noNum.st) + "; read 19/132 reverse -> " + (lvp && lvp.badNum.sug + " " + lvp.badNum.pr) + "; no level -> " + (lvp && lvp.noLv.kind) + "; LV.41 -> " + (lvp && lvp.wrongLv.kind));
  await without.close(); await app.close();

  // ---------- 3. strip ----------
  console.log("3. strip: removes cleanly and the app still works");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "recog-strip-"));
  fs.cpSync(ROOT, tmp, { recursive: true, filter: (s) => !/[\\/](\.git|node_modules)$/.test(s) && !/[\\/](data|prices)\.json$/.test(s) });
  fs.symlinkSync(path.join(ROOT, "data.json"), path.join(tmp, "data.json"));
  execSync("node scripts/strip-recog.js", { cwd: tmp, stdio: "pipe" });
  // Base = main just before the experiment was added. A stripped file must equal it, except for changes main made
  // later for other reasons (those lines must also be in the base..HEAD diff), and no leftover may mention recog.
  let baseRef = process.env.RECOG_BASE || "";
  if (!baseRef) { try { const add = execSync("git log --diff-filter=A --format=%H -- recog/automatch.js", { cwd: ROOT }).toString().trim().split("\n").pop(); if (add) baseRef = add + "^"; } catch (_) {} }
  const diffLines = (a, b) => { const r = (() => { try { return execSync(`git diff --no-index -U0 "${a}" "${b}"`, { cwd: ROOT, maxBuffer: 64e6 }).toString(); } catch (e) { return String(e.stdout || ""); } })();
    return r.split("\n").filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l)); };
  if (baseRef) {
    const files = ["index.html", "extension/bg.js", "extension/options.html", "extension/README.md", "CLAUDE.md", "extension/whatnot.js", "extension/panel.js", "extension/cardcomp.js"];
    for (const f of files) {
      const orig = path.join(tmp, "__base_" + f.replace(/\//g, "_"));
      fs.writeFileSync(orig, execSync(`git show ${baseRef}:${f}`, { cwd: ROOT, maxBuffer: 64e6 }));
      const left = diffLines(orig, path.join(tmp, f));
      const later = new Set(diffLines(orig, path.join(ROOT, f)));
      const bad = left.filter((l) => /recog|automatch|auto-ui|cardcomp-auto|__recog/i.test(l) || !later.has(l));
      ok(bad.length === 0, `${f}: ${left.length ? "matches the pre-experiment version apart from " + left.length + " line(s) main changed since" : "identical to the pre-experiment version"} after strip` + (bad[0] ? " (leftover: " + bad[0].slice(0, 100) + ")" : ""));
    }
    // the manifest after strip = today's manifest without the experiment's parts (later non-experiment additions, such as
    // the fast TCGplayer read's permission and hosts, stay)
    const om = JSON.parse(fs.readFileSync(path.join(ROOT, "extension/manifest.json"), "utf8"));
    const sm = JSON.parse(fs.readFileSync(path.join(tmp, "extension/manifest.json"), "utf8"));
    const base = JSON.parse(execSync(`git show ${baseRef}:extension/manifest.json`, { cwd: ROOT }).toString());
    if (om.commands) { delete om.commands["recog-grab"]; if (!Object.keys(om.commands).length) delete om.commands; }
    om.content_scripts = (om.content_scripts || []).filter((c) => !(c.js || []).every((j) => j.startsWith("recog/")));
    om.permissions = (om.permissions || []).filter((p) => p !== "activeTab");
    om.host_permissions = (om.host_permissions || []).filter((h) => !/cardsight\.ai|tcgplayer-cdn\.tcgplayer\.com|images\.pokemontcg\.io/.test(h));   // api.anthropic.com stays (feedback thank-yous)
    const baseScripts = JSON.stringify((om.content_scripts || []).map((c) => c.js.join(",")));   // today's scripts minus the experiment's (other features add their own, e.g. feedback/)
    ok(JSON.stringify(om) === JSON.stringify(sm) && !/recog|cardsight/i.test(JSON.stringify(sm)) && JSON.stringify(sm.content_scripts.map((c) => c.js.join(","))) === baseScripts,
      "manifest after strip: the experiment's shortcut, content script and permissions gone, everything else kept");
  } else ok(false, "could not find the commit that added the experiment");
  ok(!fs.existsSync(path.join(tmp, "recog")) && !fs.existsSync(path.join(tmp, "extension/recog")), "recog folders gone");
  for (const f of fs.readdirSync(path.join(tmp, "extension")).filter((f) => f.endsWith(".js"))) {
    try { execSync(`node --check extension/${f}`, { cwd: tmp, stdio: "pipe" }); } catch (e) { ok(false, "extension/" + f + " syntax after strip"); }
  }
  const s2 = await serve(tmp);
  const stripped = await appPage(browser, s2.base, false);
  const n = await stripped.evaluate(() => { setGame("pkmn"); setLang("en", true); run("charizard"); return document.querySelectorAll("#results .card").length; });
  ok(n > 0 && stripped.errors.length === 0 && await stripped.evaluate(() => typeof window.autoMatch === "undefined"), `stripped app boots and searches (charizard: ${n} cards, no errors)`);
  await stripped.close(); s2.srv.close(); fs.rmSync(tmp, { recursive: true, force: true });

  // ---------- 4. capture ----------
  console.log("4. capture: extension code against a mock Whatnot page");
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  // the real read path (read now -> frame -> API): video copy, screenshot when the canvas is blocked, no video
  const scenario = async (mode) => {
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(e.message));
    await page.route("https://api.anthropic.com/v1/messages", (r) => r.fulfill({ status: 401, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json", body: '{"type":"error","error":{"type":"authentication_error","message":"x"}}' }));
    await page.goto(base + "/__mock?mode=" + mode);
    await page.waitForFunction(() => window.__mockReady === true);
    await page.addScriptTag({ path: path.join(ROOT, "extension/recog/recog-whatnot.js") });
    await page.addScriptTag({ path: path.join(ROOT, "extension/recog/recog-read.js") });
    await page.addScriptTag({ path: path.join(ROOT, "extension/recog/recog-bg.js") });
    const shot = "data:image/jpeg;base64," + (await page.screenshot({ type: "jpeg", quality: 90 })).toString("base64");
    await page.evaluate((shot) => { window.__shot = shot; return new Promise((r) => chrome.storage.local.set({ recogMode: "manual", recogKey: "sk-ant-test" }, r)); }, shot);
    await page.waitForTimeout(200);
    await page.evaluate(() => window.__listeners.forEach((f) => f({ type: "recog-read-now" }, {}, () => {})));
    await page.waitForTimeout(2500);
    const lots = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open("cardcomp-recog", 2); r.onsuccess = () => { const q = r.result.transaction("lots").objectStore("lots").getAll(); q.onsuccess = () => res(q.result); }; }));
    await page.close();
    const L = lots[lots.length - 1] || {};
    return { frame: (L.frames || [])[0], read: (L.reads || [])[0], errs };
  };
  const v = await scenario("video");
  ok(v.frame && v.frame.method === "video" && v.frame.w === 1280 && v.frame.luma > 12 && !v.errs.length, `video copy: ${v.frame && v.frame.method} ${v.frame && v.frame.w}x${v.frame && v.frame.h}, ${v.frame && v.frame.kb} KB, brightness ${v.frame && v.frame.luma}`);
  const t = await scenario("tainted");
  ok(t.frame && t.frame.method === "screenshot", `blocked canvas: falls back to a screenshot (${t.frame && t.frame.w}x${t.frame && t.frame.h})`);
  ok(t.frame && Math.abs(t.frame.w / t.frame.h - 540 / 760) < 0.02, "blocked canvas: screenshot cropped to the video box (aspect " + (t.frame && (t.frame.w / t.frame.h).toFixed(3)) + ")");
  const nv = await scenario("novideo");
  ok(!nv.frame && nv.read && /no frame: .*no <video>/.test(nv.read.error || ""), "no video: reported as failed with the reason (" + (nv.read && nv.read.error) + ")");

  // ---------- 4b. picture match relays: the ack carries the reading's key / n, never the reply's fields
  {
    const vm = require("vm"), reply = { ok: true, ranked: [], v: {}, cands: 22, n: 22, key: 1 };
    const run = (file, ctx) => vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), vm.createContext(ctx));
    // side panel
    let onMsg = null; const got = [], cw = { postMessage: (m) => got.push(m) };
    run("extension/panel.js", { chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: (m, cb) => cb && cb(reply), lastError: null }, windows: { getCurrent: (cb) => cb({ id: 1 }) },
      tabs: { query: (q, cb) => cb([]), onCreated: { addListener() {} }, onRemoved: { addListener() {} }, onAttached: { addListener() {} }, onDetached: { addListener() {} }, onUpdated: { addListener() {} } } },
      window: { addEventListener: (t, f) => { if (t === "message") onMsg = f; } }, document: { getElementById: () => ({ contentWindow: cw, addEventListener() {} }) } });
    onMsg({ source: cw, data: { type: "cardcomp-auto-img", key: 777, n: 1, cands: [] } });
    // CardComp tab
    let onMsg2 = null; const got2 = [];
    const w2 = { addEventListener: (t, f) => { if (t === "message") onMsg2 = f; }, postMessage: (m) => got2.push(m) };
    run("extension/cardcomp.js", { chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: (m, cb) => cb && cb(reply), lastError: null } }, window: w2, location: { origin: "https://pm-derek.github.io" } });
    onMsg2({ source: w2, origin: "https://pm-derek.github.io", data: { type: "cardcomp-auto-img", key: 777, n: 1, cands: [] } });
    const a1 = got.find((m) => m.type === "cardcomp-auto-img-ack"), a2 = got2.find((m) => m.type === "cardcomp-auto-img-ack");
    ok(a1 && a1.key === 777 && a1.n === 1 && a2 && a2.key === 777 && a2.n === 1, "picture match relays: the ack keeps the reading's key and n (side panel and CardComp tab)");
  }

  // ---------- 4d. windows: a side panel keeps only its own window's lot, from the background relay (Derek 2026-10-23)
  {
    const vm = require("vm"), L = [], got = [];
    vm.runInContext(fs.readFileSync(path.join(ROOT, "extension/panel.js"), "utf8"), vm.createContext({
      chrome: { runtime: { onMessage: { addListener: (f) => L.push(f) }, sendMessage: () => {}, lastError: null }, windows: { getCurrent: (cb) => cb({ id: 1 }) },
        tabs: { query: (q, cb) => cb([{ id: 9, windowId: 1 }]), onCreated: { addListener() {} }, onRemoved: { addListener() {} }, onAttached: { addListener() {} }, onDetached: { addListener() {} }, onUpdated: { addListener() {} } } },
      window: { addEventListener() {} }, document: { getElementById: () => ({ contentWindow: { postMessage: (m) => got.push(m) }, addEventListener() {} }) } }));
    const fire = (msg, sender) => L.forEach((f) => f(msg, sender || {}));
    fire({ type: "cardcomp-lot", title: "other stream" }, { tab: { windowId: 2 } });            // straight from the other window's Whatnot page
    fire({ type: "cardcomp-lot", title: "own direct" }, { tab: { windowId: 1 } });              // straight from this window's page (the relay brings it)
    fire({ type: "cardcomp-lot", title: "other relayed", win: 2, primary: true });              // relayed, other window (main stream)
    fire({ type: "cardcomp-lot", title: "own relayed", win: 1, primary: false });               // relayed, this window
    fire({ type: "cardcomp-auto-watch", phase: "x", win: 2, primary: true }, { tab: { windowId: 2 } });
    ok(got.length === 1 && got[0].title === "own relayed", "windows: the side panel keeps only its own window's lot, once (" + got.map((m) => m.title || m.type).join(", ") + ")");
  }

  // ---------- 4c. fast TCGplayer read (extension/tcgfast.js, not part of the experiment): every condition from 4 requests
  {
    const calls = [], realFetch = global.fetch, J = (x) => ({ ok: true, json: async () => x });
    global.fetch = async (url, o) => { const u = String(url); calls.push(u);
      if (u.includes("/details")) return J({ skus: [{ sku: 11, condition: "Near Mint", variant: "Holofoil", language: "English" }, { sku: 12, condition: "Lightly Played", variant: "Holofoil", language: "English" }, { sku: 21, condition: "Near Mint", variant: "Reverse Holofoil", language: "English" }] });
      if (u.includes("marketprice")) return J(JSON.parse(o.body).skuIds.map((id) => ({ skuId: id, marketPrice: { 11: 39.05, 12: 18.53 }[id] })));
      if (u.includes("/listings")) return J({ results: [{ totalResults: 3, results: [{ condition: "Near Mint", printing: "Holofoil", price: 9, sellerId: 9, listingType: "custom", customData: { title: "Chinese" } }, { condition: "Lightly Played", printing: "Holofoil", price: 5, sellerId: 8, customData: { title: "Korean copy" } }, { condition: "Lightly Played", printing: "Holofoil", price: 29 }, { condition: "Near Mint", printing: "Holofoil", price: 41, sellerId: 1 }, { condition: "Near Mint", printing: "Holofoil", price: 41, sellerId: 1 }, { condition: "Near Mint", printing: "Holofoil", price: 40, shippingPrice: 2, sellerId: 2 }, { condition: "Near Mint", printing: "Holofoil", price: 43, shippingPrice: 1.5, sellerId: 3 }] }] });
      if (u.includes("latestsales")) return J({ data: [{ condition: "Lightly Played", variant: "Holofoil", language: "English", purchasePrice: 4, orderDate: "2026-10-21T10:00:00Z", title: "Pikachu", listingType: "ListingWithPhotos", customListingId: "812" }, { condition: "Lightly Played", variant: "Holofoil", language: "English", purchasePrice: 19.5, orderDate: "2026-10-12T10:00:00Z", title: "Pikachu", listingType: "ListingWithoutPhotos", customListingId: "0" }, { condition: "Near Mint", variant: "Reverse Holofoil", language: "English", purchasePrice: 99, orderDate: "2026-10-20T10:00:00Z" }] });
      return { ok: false, status: 404 }; };
    const { tcgFast } = require(path.join(ROOT, "extension/tcgfast.js"));
    const r = await tcgFast({ pid: "198772", printing: "Holofoil", cond: "LP" });
    global.fetch = realFetch;
    ok(r.conds.NM.market === 39.05 && r.conds.LP.market === 18.53 && r.conds.LP.low === 29 && r.conds.LP.sales[0].p === 19.5 && !r.conds.NM.sales && r.market === 18.53 && calls.length === 4,
      "fast TCGplayer read: every condition of the printing from 4 requests, other printings left out (" + r.errs.length + " errors)");
    ok(r.conds.NM.low === 40 && r.conds.NM.listed === 4 && r.conds.LP.low === 29, "fast TCGplayer read: cheaper photo listings (another language) are never the lowest price, nor counted");
    ok(r.conds.LP.sales.length === 1 && r.conds.LP.salesN === 1, "fast TCGplayer read: a photo sale (often another language) is not a sale of this card, a plain sale is (" + r.conds.LP.sales.map((x) => "$" + x.p).join() + ")");
    ok(r.conds.NM.low3 === 44.5 && r.conds.LP.low3 === undefined, "fast TCGplayer read: the 3rd cheapest seller with shipping, one price per seller ($" + r.conds.NM.low3 + "), none when no seller is named");
    ok(r.vol && r.vol.n === 1 && r.vol.seen === 3 && r.vol.lim === 25 && r.vol.oldest === Date.parse("2026-10-12T10:00:00Z"),
      "fast TCGplayer read: sales volume, this printing's sales among the product's latest (" + JSON.stringify(r.vol) + ")");
  }
  // Japanese product (2026-12-10, Dragonite Mystery of the Fossils 575682: "no SKUs for Holofoil (5 SKUs)"): all SKUs Japanese
  for (const jl of ["Japanese", 7]) {
    const calls = [], realFetch = global.fetch, J = (x) => ({ ok: true, json: async () => x });
    const C = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];
    global.fetch = async (url, o) => { const u = String(url); calls.push({ u, b: o && o.body ? JSON.parse(o.body) : null });
      if (u.includes("/details")) return J({ skus: C.map((c, i) => ({ sku: 50 + i, condition: c, variant: "Holofoil", language: jl })) });
      if (u.includes("marketprice")) return J(JSON.parse(o.body).skuIds.map((id) => ({ skuId: id, marketPrice: { 50: 142.16, 51: 90 }[id] })));
      if (u.includes("/listings")) { const jp = (JSON.parse(o.body).filters.term.language || [])[0] === "Japanese";
        return J({ results: [{ results: jp ? [{ condition: "Lightly Played", printing: "Holofoil", price: 84, language: jl }] : [] }] }); }
      if (u.includes("latestsales")) { const jp = !(JSON.parse(o.body).languages || []).includes(1);
        return J({ data: jp ? [{ condition: "Lightly Played", variant: "Holofoil", language: jl, purchasePrice: 88, orderDate: "2026-12-01T10:00:00Z" }] : [] }); }
      return { ok: false, status: 404 }; };
    const { tcgFast, tcgSkus } = require(path.join(ROOT, "extension/tcgfast.js"));
    const r = await tcgFast({ pid: "575682", printing: "Holofoil", cond: "LP" });
    const sk = await tcgSkus({ pids: ["575682"] });
    global.fetch = realFetch;
    ok(!r.errs.length && r.conds.NM.market === 142.16 && r.market === 90 && r.low === 84 && r.listed === 1 && r.sales[0].p === 88 && (sk.skus["575682"] || []).length === 5,
      "fast TCGplayer read: a Japanese product (language " + JSON.stringify(jl) + ") reads its Japanese SKUs, listings and sales (" + r.errs.join("; ") + ")");
  }
  {   // English product with a Japanese SKU beside it: English only, as before (no second round)
    const calls = [], realFetch = global.fetch, J = (x) => ({ ok: true, json: async () => x });
    global.fetch = async (url, o) => { const u = String(url); calls.push(u);
      if (u.includes("/details")) return J({ skus: [{ sku: 11, condition: "Near Mint", variant: "Holofoil", language: "English" }, { sku: 12, condition: "Near Mint", variant: "Holofoil", language: "Japanese" }] });
      if (u.includes("marketprice")) return J(JSON.parse(o.body).skuIds.map((id) => ({ skuId: id, marketPrice: { 11: 10, 12: 99 }[id] })));
      if (u.includes("/listings")) return J({ results: [{ results: [] }] });
      if (u.includes("latestsales")) return J({ data: [] });
      return { ok: false, status: 404 }; };
    const { tcgFast } = require(path.join(ROOT, "extension/tcgfast.js"));
    const r = await tcgFast({ pid: "1", printing: "Holofoil", cond: "NM" });
    global.fetch = realFetch;
    ok(r.market === 10 && r.lang === undefined && calls.length === 4, "fast TCGplayer read: English SKUs win over another language, 4 requests");
  }
  {   // a thin printing (2026-12-15, Jirachi HL Reverse Holo): the Holo fills the first 25 sales, its own LP sales come on later pages
    const offs = [], realFetch = global.fetch, J = (x) => ({ ok: true, json: async () => x }), t0 = Date.parse("2026-12-10T10:00:00Z");
    global.fetch = async (url, o) => { const u = String(url);
      if (u.includes("/details")) return J({ skus: [{ sku: 31, condition: "Near Mint", variant: "Reverse Holofoil", language: "English" }, { sku: 32, condition: "Lightly Played", variant: "Reverse Holofoil", language: "English" }] });
      if (u.includes("marketprice")) return J(JSON.parse(o.body).skuIds.map((id) => ({ skuId: id, marketPrice: { 32: 118.2 }[id] })));
      if (u.includes("/listings")) return J({ results: [{ results: [{ condition: "Near Mint", printing: "Reverse Holofoil", price: 450 }] }] });
      if (u.includes("latestsales")) { const off = JSON.parse(o.body).offset; offs.push(off);
        const holo = Array.from({ length: 25 }, (_, i) => ({ condition: "Near Mint", variant: "Holofoil", language: "English", purchasePrice: 54, orderDate: new Date(t0 - (off + i) * 864e5).toISOString() }));
        if (off === 25) holo.splice(3, 2, { condition: "Lightly Played", variant: "Reverse Holofoil", language: "English", purchasePrice: 127, orderDate: new Date(t0 - 30 * 864e5).toISOString() }, { condition: "Lightly Played", variant: "Reverse Holofoil", language: "English", purchasePrice: 100, orderDate: new Date(t0 - 40 * 864e5).toISOString() });
        return J({ data: off >= 75 ? holo.slice(0, 10) : holo }); }
      return { ok: false, status: 404 }; };
    const { tcgFast } = require(path.join(ROOT, "extension/tcgfast.js"));
    const r = await tcgFast({ pid: "86325", printing: "Reverse Holofoil", cond: "LP" });
    global.fetch = realFetch;
    ok(offs.join() === "0,25,50,75" && r.conds.LP.sales.map((x) => x.p).join() === "127,100" && r.vol.n === 2 && r.vol.seen === 85 && r.vol.lim === 100,
      "fast TCGplayer read: a thin printing pages back to 100 sales for its own (" + offs.join() + "; LP " + (r.conds.LP.sales || []).map((x) => x.p).join() + "; " + JSON.stringify(r.vol) + ")");
  }

  // ---------- 5. auto mode, extension side: lot timer -> frame -> API (mocked) -> CardComp message + lot record
  console.log("5. auto mode: lot start -> frame -> model (mocked API) -> CardComp, recorded per lot");
  let apiMode = "ok", apiCalls = [], zoomSeen = 0; let weakLeft = 0, noCardLeft = 0;
  const READS = { first: { card_visible: true, name: "Kyurem ex", number: "157", total: "086", language: "en", rarity: "Ultra Rare full art", set: "", confidence: 0.9 } };
  await ctx.route("https://api.anthropic.com/v1/messages", async (route) => {
    const req = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(req.postData() || "{}"); apiCalls.push(body);
    if (apiMode === "nothink" && body.thinking) return route.fulfill({ status: 400, headers: cors, contentType: "application/json", body: JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "thinking.type: between_tools is not supported for this model" } }) });
    if (apiMode === "401") return route.fulfill({ status: 401, headers: cors, contentType: "application/json", body: JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }) });
    if (body.stream) {   // the real API streams: short keys in answer order, split into pieces like text deltas
      const far = apiMode === "zoom" && !(zoomSeen++ % 2);   // zoom mode: the frame gives no number and a small box, the enlarged crop gives the number
      const R = READS.first, weak = weakLeft > 0 ? (weakLeft--, true) : false, gone = noCardLeft > 0 ? (noCardLeft--, true) : false, txt = JSON.stringify({ visible: gone ? false : R.card_visible, name: R.name, lang: R.language, num: far ? "" : R.number, total: far ? "" : R.total, rarity: R.rarity, stamp: R.stamp || "", finish: R.finish || "unknown", set: R.set || "", conf: far ? 0.6 : weak ? 0.4 : R.confidence, box: far ? [300, 420, 700, 720] : [] });
      const ev = (o) => "event: " + o.type + "\ndata: " + JSON.stringify(o) + "\n\n", parts = [txt.slice(0, 20), txt.slice(20, 70), txt.slice(70)];
      return route.fulfill({ status: 200, headers: cors, contentType: "text/event-stream", body: ev({ type: "message_start", message: { model: body.model, usage: { input_tokens: 2900, output_tokens: 1 } } }) +
        parts.map((t) => ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } })).join("") +
        ev({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 60 } }) + ev({ type: "message_stop" }) });
    }
    return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ model: body.model, stop_reason: "end_turn",
      usage: { input_tokens: 2900, output_tokens: 120 }, content: [{ type: "text", text: JSON.stringify(READS.first) }] }) });
  });
  const mp = await ctx.newPage();
  const merr = []; mp.on("pageerror", (e) => merr.push(e.message));
  await mp.goto(base + "/__mock?mode=video");
  await mp.waitForFunction(() => window.__mockReady === true);
  await mp.addScriptTag({ path: path.join(ROOT, "extension/recog/recog-whatnot.js") });
  await mp.addScriptTag({ path: path.join(ROOT, "extension/recog/imgmatch.js") });
  await mp.addScriptTag({ path: path.join(ROOT, "extension/recog/recog-read.js") });
  await mp.addScriptTag({ path: path.join(ROOT, "extension/recog/recog-bg.js") });
  // a live lot: the timer counts down (whatnot.js calls __recogTick on every page change, so every second)
  const tick = (key) => mp.evaluate((key) => {
    clearInterval(window.__clock); const lot = { startedAt: key, title: "$1 START SINGLES #" + (key % 100), ended: false }; window.__lot = lot; let t = 30;
    const f = () => { if (lot.ended) return clearInterval(window.__clock); window.__recogTick({ timer: "00:" + String(t--).padStart(2, "0") }, lot); };
    f(); window.__clock = setInterval(f, 500);
  }, key);
  const sold = () => mp.evaluate(() => { clearInterval(window.__clock); window.__lot.ended = true; window.__recogTick({ timer: "", sold: "Sold", ended: true }, window.__lot); });
  const scene = (n) => mp.evaluate((n) => { window.__scene = n; }, n);
  const toAppAll = () => mp.evaluate(() => window.__runtime.filter((m) => m.type === "cardcomp-auto"));
  // ---------- 5s. every scan of this computer is copied to the private repo (scan-up.js), for the every-scan score
  await mp.addScriptTag({ path: path.join(ROOT, "extension/recog/scan-up.js") });
  {
    const r = await mp.evaluate(async () => {
      const c = document.createElement("canvas"); c.width = 800; c.height = 1200; const g = c.getContext("2d"); g.fillStyle = "#246"; g.fillRect(0, 0, 800, 1200); g.fillStyle = "#fc0"; g.fillRect(200, 300, 400, 560);
      const img = c.toDataURL("image/jpeg", 0.9), T = Date.UTC(2026, 11, 29, 20, 0, 0), now = T + 3600e3;
      const mk = (key, extra) => recogLot(key, (rec) => { rec.seller = "Seller A"; rec.title = "lot"; Object.assign(rec, extra); });
      const rd = (name) => ({ n: 1, read: { card_visible: true, name, number: "1", box: [250, 250, 750, 720] }, ms: 900, model: "m" });
      await mk(T, { frames: [{ n: 1, trigger: "manual", w: 800, h: 1200, img }, { n: 1, trigger: "manual", w: 800, h: 1200, img }], reads: [rd("First try"), rd("Rescan")], outcome: { card: null } });
      await mk(T + 60e3, { frames: [{ n: 1, trigger: "start", w: 800, h: 1200, img }], reads: [{ n: 1, error: "no card" }], outcome: { card: { id: "x", label: "tap" } } });
      await mk(T + 120e3, { frames: [], reads: [] });                                            // never read: nothing to save
      await mk(now - 60e3, { frames: [{ n: 1, trigger: "start", img }], reads: [rd("Too new")] });   // still running
      const puts = []; let fail = 0;
      const f = async (url, o) => { if (fail) { fail--; return { ok: false, status: 409 }; } puts.push({ url, b: JSON.parse(o.body), auth: o.headers.Authorization }); return { ok: true, status: 201 }; };
      const dec = (b) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b.content), (ch) => ch.charCodeAt(0))));
      const none = await suTick({ fetch: f, token: "", now });
      fail = 1; const bad = await suTick({ fetch: f, token: "tok", now });
      const a = await suTick({ fetch: f, token: "tok", now }), again = await suTick({ fetch: f, token: "tok", now });
      const late = await suTick({ fetch: f, token: "tok", now: SU_UNTIL + 1 });
      const r0 = puts[0] ? dec(puts[0].b) : null, im = r0 && r0.frames[0].img ? await createImageBitmap(await (await fetch("data:image/jpeg;base64," + r0.frames[0].img)).blob()) : null;
      const kept = await new Promise((res) => recogDb().then((db) => { const q = db.transaction("lots").objectStore("lots").get(T); q.onsuccess = () => res(q.result); }));
      return { none, bad, a, again, late, n: puts.length, urls: puts.map((p) => p.url), branch: puts.map((p) => p.b.branch).join(), auth: puts[0] && puts[0].auth,
        reads: r0 && r0.reads.map((x) => x.read.name).join(), frames: r0 && r0.frames.length, h: im && im.height, w: im && im.width, cut: r0 && r0.frames[0].cut, size: puts[0] ? puts[0].b.content.length : 0,
        out2: puts[1] ? dec(puts[1].b).outcome.card.id : "", err2: puts[1] ? dec(puts[1].b).reads[0].error : "", whole2: puts[1] ? dec(puts[1].b).frames[0].cut.join() : "", keptImg: !!(kept && kept.frames[0].img && kept.frames[0].img.length > 1000) };
    });
    const day = "2026-12-29";
    ok(r.none.sent === 0 && r.none.why === "no token" && r.bad.ok === false && r.bad.sent === 0 && /409/.test(r.bad.why), "scan copy: no token sends nothing; a refused write stops the run and is tried again (" + JSON.stringify([r.none, r.bad]) + ")");
    ok(r.a.sent === 2 && r.n === 2 && r.urls.every((u) => u.includes("/repos/pm-derek/cardcomp-data/contents/desk-scans/")) && /\/\d{13}-seller-a\.json$/.test(r.urls[0]) && r.branch === "frames,frames" && r.auth === "Bearer tok",
      "scan copy: each read lot is one file in the private repo, branch frames; a lot never read and a lot still running are left out (" + JSON.stringify([r.a, r.urls, r.branch]) + ")");
    ok(r.reads === "First try,Rescan" && r.frames === 2 && r.out2 === "x" && r.err2 === "no card", "scan copy: a rescan inside a lot keeps both readings and both pictures; a failed read and the tapped card are kept (" + JSON.stringify([r.reads, r.frames, r.out2, r.err2]) + ")");
    ok(r.h > 300 && r.h <= 448 && r.w < r.h && r.cut && r.cut[0] > 150 && r.cut[2] < 850 && r.whole2 === "0,0,1000,1000" && r.size < 120000 && r.keptImg,
      "scan copy: the picture is cut to the card, at most 448 px tall; no box keeps the whole frame; this computer's own record is untouched (" + JSON.stringify([r.w, r.h, r.cut, r.whole2, r.size, r.keptImg]) + ")");
    ok(r.again.sent === 0 && r.late.sent === 0 && r.late.why === "ended" && (await mp.evaluate(() => SU_UNTIL === Date.parse("2027-02-01T08:00:00Z"))), "scan copy: a lot goes up once; it stops by itself after Jan 31 (" + JSON.stringify([r.again, r.late]) + ")");
    await mp.evaluate(() => new Promise((res) => recogDb().then((db) => { const tx = db.transaction("lots", "readwrite"); tx.objectStore("lots").clear(); tx.oncomplete = res; })));
  }
  const toApp = () => mp.evaluate(() => window.__runtime.filter((m) => m.type === "cardcomp-auto" && !m.partial));   // full readings (early streamed ones checked on their own)
  const lotRec = (key) => mp.evaluate((key) => new Promise((res) => { const r = indexedDB.open("cardcomp-recog", 2); r.onsuccess = () => { const q = r.result.transaction("lots").objectStore("lots").get(key); q.onsuccess = () => res(q.result); }; }), key);
  // off: nothing happens
  await tick(Date.now()); await mp.waitForTimeout(1500);
  ok((await toApp()).length === 0 && apiCalls.length === 0, "switch off: no frame, no API call");
  await mp.evaluate(() => chrome.storage.local.set({ recogOn: true, recogKey: "sk-ant-test", recogModel: "haiku" }));
  const k1 = Date.now(); await tick(k1); await mp.waitForTimeout(2200);
  let msgs = await toAppAll(), r1 = await lotRec(k1);
  const fin = msgs.filter((m) => !m.partial), part = msgs.filter((m) => m.partial);
  ok(fin.length === 1 && fin[0].key === k1 && fin[0].read && fin[0].read.name === "Kyurem ex" && fin[0].read.number === "157" && fin[0].read.language === "en" && fin[0].model === "claude-haiku-5-5", "lot start: one reading sent to CardComp (" + (fin[0] && fin[0].read && fin[0].read.name) + ", short keys mapped back)");
  ok(part.length === 1 && msgs.indexOf(part[0]) < msgs.indexOf(fin[0]) && part[0].read.name === "Kyurem ex" && part[0].read.number === "157" && part[0].read.total === "086" && !part[0].read.rarity, "streamed reply: name / number / total sent early, before the rest is written");
  msgs = fin;
  const c0 = apiCalls[0] || {};
  ok(c0.model === "claude-haiku-5-5" && c0.output_config && c0.output_config.format && c0.output_config.effort === "low" && c0.messages[0].content[0].type === "image", "API request: Haiku, image first, structured output, low effort");
  ok(c0.thinking && c0.thinking.type === "disabled" && !c0.fallbacks, "API request: Haiku thinking off, no fallback option (faster)");
  ok(c0.stream === true && /zh/.test(JSON.stringify(c0.output_config.format.schema.properties.lang.enum)) && /stamp/.test(JSON.stringify(c0.output_config.format.schema.required)), "API request: streamed, asks for the stamp, allows Chinese / Korean");
  ok(r1 && r1.frames.length === 1 && r1.frames[0].w === 1280 && r1.frames[0].sinceStart >= 900 && r1.reads[0].cost > 0, `lot recorded: frame ${r1 && r1.frames[0].w}x${r1 && r1.frames[0].h} at ${r1 && r1.frames[0].sinceStart} ms, $${r1 && r1.reads[0].cost.toFixed(5)}`);
  await tick(k1); await mp.waitForTimeout(1500);
  ok(apiCalls.length === 1, "same lot ticking on: no second capture");
  // sold, seller keeps holding that card and talking: nothing new to read
  await sold(); await mp.waitForTimeout(3500);
  ok(apiCalls.length === 1, "sold, same card still held: no read");
  // a new card is held up before the timer: read it as soon as it holds still
  await scene(1); await mp.waitForTimeout(3600);
  msgs = await toApp();
  const pre = msgs.filter((m) => m.pre);
  ok(apiCalls.length === 2 && pre.length === 1, "new card held up before the timer: read once it holds still (" + pre.length + " pre-start read)");
  await mp.waitForTimeout(2200);
  ok(apiCalls.length === 2, "card keeps being held: no repeat reads");
  // timer starts on that same card: the pre-start reading is reused, no second call
  const k2 = Date.now(); await tick(k2); await mp.waitForTimeout(2200);
  const r2 = await lotRec(k2), adopt = await mp.evaluate(() => window.__runtime.find((m) => m.type === "cardcomp-auto-adopt"));
  ok(apiCalls.length === 2 && r2 && r2.adopted && r2.frames[0].trigger === "pre" && adopt && adopt.to === k2, "timer starts on that card: reading reused for the lot, no new call (" + (r2 && r2.adopted && (r2.adopted.earlyMs / 1000).toFixed(1)) + " s early)");
  ok(!(await lotRec(pre[0].key)), "pre-start record merged into the lot");
  // card swapped right as the timer starts (no time to hold still): read at the start, as before
  await sold(); await scene(2); const k3 = Date.now(); await tick(k3); await mp.waitForTimeout(5000);
  const r3 = await lotRec(k3);
  ok(r3 && r3.frames[0].trigger === "start" && r3.reads.length === 2 && apiCalls.length === 4, "new card right at the timer: read at start (" + (r3 && r3.reads.length) + " reads, 2nd because it read the same card as before)");
  // sold before the delay: no capture
  const k4 = Date.now(); await tick(k4); await mp.evaluate(() => { clearInterval(window.__clock); window.__lot.ended = true; }); await mp.waitForTimeout(1500);
  ok(apiCalls.length === 4, "lot sold within the first second: no API call");
  // API rejects the key: the error reaches CardComp, nothing breaks
  apiMode = "401"; const k5 = Date.now(); await tick(k5); await mp.waitForTimeout(2000);
  msgs = await toApp();
  ok(msgs.some((m) => m.key === k5 && /key rejected/.test(m.error)), "bad key: CardComp told 'API key rejected'");
  apiMode = "ok";
  // far, small card with no number read: the card box from the same frame is enlarged and read again
  apiMode = "zoom"; zoomSeen = 0; let zb = apiCalls.length; const kz = Date.now(); await tick(kz); await mp.waitForTimeout(3000);
  const zm = (await toApp()).filter((m) => m.key === kz), zrec = await lotRec(kz), zcall = apiCalls[zb + 1];
  const zimg = zcall && zcall.messages[0].content[0].source.data, zdim = zimg ? await mp.evaluate(async (d) => { const b = await createImageBitmap(await (await fetch("data:image/jpeg;base64," + d)).blob()); return [b.width, b.height]; }, zimg) : null;
  ok(zm.length === 2 && !zm[0].read.number && zm[1].zoom > 1 && zm[1].read.number === "157" && zrec && zrec.frames.some((f) => f.trigger === "zoom") && zdim && Math.max(...zdim) >= 1300,
    "no number on a small card: zoomed re-read of the same frame (" + (zm[1] && zm[1].zoom) + "x, " + (zdim && zdim.join("x")) + ") finds #157");
  await sold(); apiMode = "ok";
  // manual mode: a lot starts, nothing is read; read now still reads
  await mp.evaluate(() => chrome.storage.local.set({ recogMode: "manual" })); await mp.waitForTimeout(100);
  let mb = apiCalls.length; const km = Date.now(); await tick(km); await mp.waitForTimeout(2500);
  ok(apiCalls.length === mb, "manual mode: a lot starts, no automatic read");
  await mp.evaluate(() => window.__listeners.forEach((f) => f({ type: "recog-read-now" }, {}, () => {}))); await mp.waitForTimeout(2000);
  ok(apiCalls.length === mb + 1, "manual mode: read now reads");
  await sold(); await mp.evaluate(() => chrome.storage.local.set({ recogMode: "auto" })); await mp.waitForTimeout(100);
  // auto used up its hour: automatic reads pause quietly, read now still works
  await mp.evaluate(() => { for (let i = 0; i < 240; i++) recogCalls.auto.push(Date.now()); });
  mb = apiCalls.length; const kc = Date.now(); await tick(kc); await mp.waitForTimeout(2500);
  const capMsgs = await mp.evaluate((k) => window.__runtime.filter((m) => (m.type === "cardcomp-auto" && m.key === k && m.error) || (m.type === "cardcomp-auto-watch" && /auto paused/.test(m.why || ""))), kc);
  ok(apiCalls.length === mb && capMsgs.length > 0 && capMsgs.every((m) => m.type === "cardcomp-auto-watch"), "auto cap reached: no read, 'auto paused' on the watcher line, no error over the results");
  await mp.evaluate(() => window.__listeners.forEach((f) => f({ type: "recog-read-now" }, {}, () => {}))); await mp.waitForTimeout(2000);
  ok(apiCalls.length === mb + 1, "auto cap reached: read now still reads (its own allowance)");
  // read now has its own, higher limit (Derek, 2026-12-29: "readnow liimt of 240 reached, lift it")
  await mp.evaluate(() => { recogCalls.manual.length = 0; for (let i = 0; i < 400; i++) recogCalls.manual.push(Date.now()); });
  mb = apiCalls.length; await mp.evaluate(() => window.__listeners.forEach((f) => f({ type: "recog-read-now" }, {}, () => {}))); await mp.waitForTimeout(2000);
  ok(apiCalls.length === mb + 1 && (await mp.evaluate(() => RECOG_HOURLY_CAP === 240 && RECOG_MANUAL_CAP === 1000)), "400 read-nows this hour: read now still reads (limit 1,000); automatic stays at 240");
  await mp.evaluate(() => { for (let i = 0; i < 1000; i++) recogCalls.manual.push(Date.now()); });
  mb = apiCalls.length; await mp.evaluate(() => window.__listeners.forEach((f) => f({ type: "recog-read-now" }, {}, () => {}))); await mp.waitForTimeout(1500);
  const capErr = await mp.evaluate(() => window.__runtime.filter((m) => m.type === "cardcomp-auto" && /read-now limit reached \(1000 an hour\)/.test(m.error || "")).length);
  ok(apiCalls.length === mb && capErr > 0, "a stuck key still stops: past 1,000 read-nows an hour it says so and does not read");
  await sold(); await mp.evaluate(() => { recogCalls.auto.length = 0; recogCalls.manual.length = 0; });
  // far camera: a small card swapped for another in the same spot (missed live by the old whole-frame check)
  await sold(); await scene(3); await mp.waitForTimeout(3600);
  let before = apiCalls.length;
  await scene(4); await mp.waitForTimeout(3600);
  const pre2 = (await toApp()).filter((m) => m.pre);
  ok(apiCalls.length === before + 1 && pre2.length >= 2, "far camera: a small card swapped in the same spot is seen as a new card and read");
  // Sonnet: thinking switched off with between_tools; an option the API rejects is dropped and never sent again
  await mp.evaluate(() => chrome.storage.local.set({ recogModel: "sonnet" }));
  { const kg = Date.now(); await tick(kg); await mp.waitForTimeout(1500); await sold(); await mp.waitForTimeout(300); }   // a fresh gap: 2 reads allowed before each timer
  apiMode = "nothink"; before = apiCalls.length;
  await scene(3); await mp.waitForTimeout(3600);
  const sc = apiCalls.slice(before);
  ok(sc.length === 2 && sc[0].model === "claude-sonnet-5-5" && sc[0].thinking && sc[0].thinking.type === "between_tools" && !sc[1].thinking, "Sonnet: thinking off (between_tools); rejected once, retried without");
  apiMode = "ok"; before = apiCalls.length;
  await scene(4); await mp.waitForTimeout(3600);
  ok(apiCalls.length === before + 1 && !apiCalls[apiCalls.length - 1].thinking, "a rejected option is not sent again (no extra round trip per read)");
  await mp.evaluate(() => chrome.storage.local.set({ recogModel: "haiku" }));
  // the next lot shows its timer before the auction starts (not counting): still "before the timer", so a new card is read
  await sold(); await mp.evaluate(() => { window.__lot = { startedAt: Date.now(), title: "$1 START SINGLES #77", ended: false }; window.__recogTick({ timer: "00:15" }, window.__lot); setTimeout(() => window.__recogTick({ timer: "00:15" }, window.__lot), 900); });
  before = apiCalls.length; await scene(1); await mp.waitForTimeout(3800);
  ok(apiCalls.length === before + 1, "timer shown but not counting: the card is read before the start");
  // "read now": reads right away, whatever the watcher thinks
  before = apiCalls.length; const man0 = (await toApp()).filter((m) => m.manual).length;
  await mp.evaluate(() => window.__listeners.forEach((f) => f({ type: "recog-read-now" }, {}, () => {})));
  await mp.waitForTimeout(900);
  const man = (await toApp()).filter((m) => m.manual).slice(man0);
  ok(apiCalls.length === before + 1 && man.length === 1, "read now: one immediate read, marked manual");
  // the timer then starts on that same card: the read you asked for is the lot's reading, no automatic second read
  before = apiCalls.length; const k6 = Date.now() + 5; await tick(k6); await mp.waitForTimeout(2500);
  const r6 = await lotRec(k6);
  ok(apiCalls.length === before && r6 && r6.adopted && r6.frames[0].trigger === "manual", "read now, then the timer starts on that card: one reading for the lot, no automatic read");
  // read now while a lot is running: added to that lot, no separate entry, nothing automatic after it
  before = apiCalls.length;
  await mp.evaluate(() => window.__listeners.forEach((f) => f({ type: "recog-read-now" }, {}, () => {})));
  await mp.waitForTimeout(2500);
  const r6b = await lotRec(k6);
  ok(apiCalls.length === before + 1 && r6b.reads.length === 2 && r6b.frames.some((f) => f.trigger === "manual" && f.n === 9), "read now during a running lot: one more read on the same lot entry, nothing automatic after it");
  // Second look (Derek, 2026-12-29; the phone's rule): a read he asked for that comes back shaky takes one fresh picture by
  // itself. Once, never after a sure read, and his own next press drops it.
  {
    const again = async (setup, press2) => {
      const b0 = apiCalls.length, m0 = (await toApp()).length; setup();
      await mp.evaluate((twice) => { for (let i = 0; i < (twice ? 2 : 1); i++) window.__listeners.forEach((f) => f({ type: "recog-read-now" }, {}, () => {})); }, !!press2);   // twice: his second press lands while the first is still being read
      await mp.waitForTimeout(3000);
      const ms = (await toApp()).slice(m0), rec = await lotRec(k6);
      return { calls: apiCalls.length - b0, ms: ms.map((m) => [m.manual ? "manual" : m.second ? "second" : "other", m.n, !!m.again, m.read ? m.read.confidence : null, m.since ? 1 : 0].join(":")), trig: rec.frames.map((f) => f.trigger).slice(-3).join() };
    };
    const sure = await again(() => {});
    ok(sure.calls === 1 && sure.ms.length === 1 && /^manual:9:false/.test(sure.ms[0]), "second look: a sure read now is one read, no second look (" + JSON.stringify(sure) + ")");
    const weak = await again(() => { weakLeft = 1; });
    ok(weak.calls === 2 && weak.ms.length === 2 && /^manual:9:true:0.4/.test(weak.ms[0]) && /^second:10:false:0.9:1$/.test(weak.ms[1]) && /manual,second$/.test(weak.trig),
      "second look: a read under 60% sure takes one fresh picture by itself; the first answer says so, the second is marked and not zoomed (" + JSON.stringify(weak) + ")");
    const twice = await again(() => { noCardLeft = 2; });
    ok(twice.calls === 2 && twice.ms.length === 2 && /^second:10:false/.test(twice.ms[1]), "second look: no card twice is two reads, never a third (" + JSON.stringify(twice) + ")");
    const his = await again(() => { weakLeft = 1; }, true);
    ok(his.calls === 2 && his.ms.filter((m) => /^second/.test(m)).length === 0 && his.ms.filter((m) => /^manual/.test(m)).length === 2, "second look: he presses read again first, so his read shows and the second look's answer is dropped (" + JSON.stringify(his) + ")");
    await mp.evaluate(() => chrome.storage.local.set({ recogSecond: false })); const off = await again(() => { weakLeft = 1; });
    await mp.evaluate(() => chrome.storage.local.set({ recogSecond: true })); weakLeft = 0; noCardLeft = 0;
    ok(off.ms.every((m) => !/^second/.test(m)) && off.ms.length === 1, "second look: switched off, a shaky read stays one read (" + JSON.stringify(off) + ")");
  }
  await sold();
  const watch = await mp.evaluate(() => window.__runtime.filter((m) => m.type === "cardcomp-auto-watch").map((m) => m.why));
  ok(watch.length > 0 && watch.some((w) => /same picture|same card|waiting|changing|just read/.test(w)), "watcher reports what it is doing (" + [...new Set(watch)].slice(0, 3).join(" / ") + ")");
  // CardSight side by side (2026-10-23): read now also goes to CardSight (mocked); a coin picks which answer is shown, the
  // other is a shadow; an empty shown answer hands over to the other; the monthly allowance is spread over the days left
  {
    const csCalls = []; let csMode = "ok";
    await ctx.route("https://api.cardsight.ai/v1/identify/card/pokemon", async (route) => {
      const req = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      csCalls.push({ key: req.headers()["x-api-key"], ct: req.headers()["content-type"] || "", size: (req.postDataBuffer() || Buffer.alloc(0)).length });
      if (csMode === "500") return route.fulfill({ status: 500, headers: cors, contentType: "application/json", body: '{"error":"boom"}' });
      if (csMode === "none") return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ success: true, requestId: "r0", detections: [], detectedCount: 1, identifiedCount: 0, processingTime: 280 }) });
      return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ success: true, requestId: "r1", detectedCount: 1, identifiedCount: 1, processingTime: 310,
        detections: [{ confidence: "High", card: { id: "u1", name: "Mega Golurk ex", number: "109/076", setName: "Storm Emeralda", releaseName: "Mega Evolution", year: "2026", fields: [{ key: "CARD_LANGUAGE", value: "ja" }, { key: "Rarity", value: "Special Art Rare" }] } }] }) });
    });
    const csRead = async (force, mode) => {
      csMode = mode || "ok"; await mp.evaluate((f) => new Promise((r) => chrome.storage.local.set({ csKey: "cs_test_key_0123456789", csForce: f }, r)), force);
      const n0 = await mp.evaluate(() => window.__runtime.length), c0 = csCalls.length, a0 = apiCalls.length;
      await mp.evaluate(() => window.__listeners.forEach((f) => f({ type: "recog-read-now" }, {}, () => {}))); await mp.waitForTimeout(2600);
      const m = await mp.evaluate((n0) => window.__runtime.slice(n0).filter((x) => x.type === "cardcomp-auto"), n0);
      return { m, cs: csCalls.length - c0, claude: apiCalls.length - a0, shown: m.filter((x) => !x.shadow && !x.partial), shadow: m.filter((x) => x.shadow) };
    };
    await sold();
    let x = await csRead("cs");
    const sh = x.shown[0] || {}, csKey0 = sh.key;
    ok(x.cs === 1 && x.claude === 1 && x.shown.length === 1 && sh.src === "cardsight" && sh.read.name === "Mega Golurk ex" && sh.read.number === "109" && sh.read.total === "076" && sh.read.language === "jp" && sh.short === 0 &&
      x.shadow.length === 1 && x.shadow[0].src === "claude" && !x.m.some((y) => y.partial) && csCalls[csCalls.length - 1].key === "cs_test_key_0123456789" && /multipart\/form-data/.test(csCalls[csCalls.length - 1].ct) && csCalls[csCalls.length - 1].size > 5000,
      "CardSight drew the coin: its answer fills (Golurk 109/076, Japanese), Claude only recorded, no early Claude fill; multipart image + X-API-Key (" + x.shown.map((y) => y.src).join(",") + " / shadow " + x.shadow.map((y) => y.src).join(",") + ")");
    await sold(); x = await csRead("");
    ok(x.shown.length === 1 && x.shown[0].src === "cardsight" && x.shadow.length === 1 && x.shadow[0].src === "claude", "no setting: CardSight fills first, Claude is the shadow (2026-12-12)");
    await sold(); x = await csRead("claude");
    ok(x.shown.length === 1 && x.shown[0].src === "claude" && x.shadow.length === 1 && x.shadow[0].src === "cardsight" && x.shadow[0].read.name === "Mega Golurk ex", "Claude drew the coin: Claude fills, CardSight recorded as the shadow");
    await sold(); x = await csRead("cs", "500");
    ok(x.shown.length === 1 && x.shown[0].src === "claude" && x.shadow.some((y) => y.src === "cardsight" && /CardSight error 500/.test(y.error)), "CardSight failed: Claude fills instead, the failure is recorded");
    await sold(); x = await csRead("cs", "none");
    ok(x.shown.length === 1 && x.shown[0].src === "claude", "CardSight found no card: Claude fills");
    // the free plan's 750 a month spread over the days left: once today's share is used, no CardSight call
    await sold();
    const share = await mp.evaluate(() => { const now = new Date(), dl = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate() - now.getUTCDate() + 1; return Math.floor(750 / dl); });
    await mp.evaluate((share) => new Promise((r) => { const now = new Date(); chrome.storage.local.set({ csMonthly: 750, csUse: { month: now.toISOString().slice(0, 7), day: now.toISOString().slice(0, 10), n: share, dn: share, n0: 0 } }, r); }), share);
    x = await csRead("cs");
    ok(x.cs === 0 && x.claude === 1 && x.shown.length === 1 && x.shown[0].src === "claude", "today's share of the month used (" + share + " calls): Claude only, no CardSight call");
    await sold();
    const rec = await lotRec(csKey0), csr = rec && rec.reads.find((y) => y.src === "cardsight");
    await mp.evaluate(() => new Promise((r) => chrome.storage.local.remove(["csKey", "csForce", "csUse", "csMonthly"], r)));
    ok(csr && csr.shown === true && csr.read && csr.read.name === "Mega Golurk ex" && csr.cs && csr.cs.top[0].lang === "ja" && rec.reads.some((y) => !y.src && y.read), "lot record keeps both readings, CardSight's raw answer included (results page)");
  }
  // CardComp reports its match and the lot outcome back
  await mp.evaluate((k) => { const send = (m) => window.__listeners.forEach((f) => f(m, {}, () => {}));
    send({ type: "cardcomp-auto-match", key: k, n: 1, kind: "number-miss", strength: null, suggestion: null, cards: [{ id: "sv10pt5-165", n: "Kyurem ex", s: "Black Bolt", num: "165", m: 68.9 }], note: "no #157", filled: true });
    send({ type: "cardcomp-auto-outcome", key: k, outcome: { card: { id: "sv10pt5-165", n: "Kyurem ex", s: "Black Bolt", num: "165", label: "view" }, final: 3, me: false } }); }, k1);
  await mp.waitForTimeout(400);
  r1 = await lotRec(k1);
  ok(r1.matches && r1.matches.length === 1 && r1.outcome && r1.outcome.card.id === "sv10pt5-165", "match and outcome saved on the lot");
  // two CardComp copies report the same lot: the one that saw nothing must not wipe the opened card; a tap beats a view;
  // the auction log row (cardcomp-log-save) also fills the outcome, but never creates a record for a lot that was not read
  await mp.evaluate((k) => { const send = (m) => window.__listeners.forEach((f) => f(m, {}, () => {}));
    send({ type: "cardcomp-auto-outcome", key: k, outcome: { card: null, final: 3, me: false } }); }, k1);
  await mp.waitForTimeout(300);
  ok(((await lotRec(k1)).outcome.card || {}).id === "sv10pt5-165", "outcome: a copy that saw nothing does not wipe the opened card");
  await mp.evaluate((k) => { const send = (m) => window.__listeners.forEach((f) => f(m, {}, () => {}));
    send({ type: "cardcomp-log-save", rec: { startedAt: k, at: k + 20000, final: 21, me: true, placedMax: 22, card: { id: "sv10pt5-165", n: "Kyurem ex", label: "tap", printing: "Holofoil", cond: "NM", myMax: 22 } } });
    send({ type: "cardcomp-log-save", rec: { startedAt: 12345, at: 12399, final: 1, card: null } }); }, k1);
  await mp.waitForTimeout(300);
  r1 = await lotRec(k1);
  ok(r1.outcome.card.label === "tap" && r1.outcome.card.printing === "Holofoil" && r1.outcome.placedMax === 22 && !(await lotRec(12345)), "outcome from the log row: tap with printing and max; unread lots get no record");
  ok(merr.length === 0, "no page errors (" + (merr[0] || "") + ")");
  // picture match, extension side: synthetic card pictures (served as TCGplayer photos), a frame showing one of them
  // smaller, shifted in color, with a decoy card beside it -> that card ranks first and is "sure"; a second ask for the
  // same candidates downloads nothing (templates cached); two ids with the same picture are left out
  const pics = await mp.evaluate(async () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const card = () => { const c = new OffscreenCanvas(200, 279), g = c.getContext("2d"); g.fillStyle = `hsl(${rnd() * 360},50%,${40 + rnd() * 30}%)`; g.fillRect(0, 0, 200, 279);
      for (let i = 0; i < 14; i++) { g.fillStyle = `hsl(${rnd() * 360},${40 + rnd() * 50}%,${20 + rnd() * 60}%)`; g.beginPath(); g.arc(rnd() * 200, 30 + rnd() * 140, 10 + rnd() * 45, 0, 7); g.fill(); }
      g.fillStyle = "#eee"; g.fillRect(14, 180, 172, 80); return c; };
    const cards = Array.from({ length: 8 }, card), urls = [];
    for (const c of cards) { const b = await c.convertToBlob({ type: "image/jpeg", quality: 0.85 }); urls.push(await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); })); }
    const fr = new OffscreenCanvas(720, 1280), g = fr.getContext("2d"); g.fillStyle = "#3b3b3b"; g.fillRect(0, 0, 720, 1280);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${rnd() * 255},${rnd() * 255},${rnd() * 255},.25)`; g.fillRect(rnd() * 720, rnd() * 1280, 30, 30); }
    g.filter = "brightness(1.15) saturate(0.85)"; g.drawImage(cards[3], 210, 430, 300, 419); g.filter = "none"; g.drawImage(cards[5], 560, 900, 140, 195);
    const fb = await fr.convertToBlob({ type: "image/jpeg", quality: 0.7 });
    const frame = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(fb); });
    return { urls, frame, box: [Math.round(200 / 720 * 1000), Math.round(410 / 1280 * 1000), Math.round(520 / 720 * 1000), Math.round(860 / 1280 * 1000)] };
  });
  let picHits = 0;
  await ctx.route(/^https:\/\/tcgplayer-cdn\.tcgplayer\.com\/product\/(\d+)_200w\.jpg/, (r) => { picHits++; const id = +r.request().url().match(/product\/(\d+)_/)[1];
    const i = id >= 900 ? 7 : id - 100; r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "image/jpeg", body: Buffer.from(pics.urls[i].split(",")[1], "base64") }); });
  const pcands = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ id: "c" + i, u: `https://tcgplayer-cdn.tcgplayer.com/product/${100 + i}_200w.jpg` })).concat([900, 901, 902].map((p, i) => ({ id: "dup" + i, u: `https://tcgplayer-cdn.tcgplayer.com/product/${p}_200w.jpg` })));
  const pr1 = await mp.evaluate(async ({ pics, pcands }) => { picKeep(4242, 1, pics.frame, pics.box); return picRank({ key: 4242, n: 1, cands: pcands }); }, { pics, pcands });
  const hits1 = picHits;
  const pr2 = await mp.evaluate(async ({ pcands }) => picRank({ key: 4242, n: 1, cands: pcands }), { pcands });
  const pr3 = await mp.evaluate(async ({ pics, pcands }) => { picKeep(4243, 1, pics.frame, null); return picRank({ key: 4243, n: 1, cands: pcands }); }, { pics, pcands });
  ok(pr1.ok && pr1.v.top === "c3" && pr1.v.sure && !pr1.ranked.some((r) => /^dup/.test(r.id)) && pr1.pics === 7, "picture match: the card shown ranks first and sure (" + (pr1.ranked || []).slice(0, 3).map((r) => r.id + " " + r.s).join(", ") + ", " + pr1.ms + " ms); one photo under 3 ids left out " + JSON.stringify({ sure: pr1.v && pr1.v.sure, pics: pr1.pics, ids: (pr1.ranked || []).map((r) => r.id) }));
  ok(pr2.ok && pr2.v.top === "c3" && picHits === hits1, "picture match: second ask downloads nothing (" + hits1 + " pictures the first time, " + (picHits - hits1) + " now, " + pr2.ms + " ms)");
  ok(pr3.ok && pr3.v.top === "c3" && !pr3.box, "picture match without a card box (whole frame): still the shown card (" + pr3.ms + " ms)");
  ok(await mp.evaluate(() => PIC_FRAMES.size >= 3 && [...PIC_FRAMES.keys()].some((k) => !/^424[23]\|/.test(k))), "picture match: every reading keeps its frame for the ranking that follows");
  const lotPics = await mp.evaluate(() => new Promise((res) => { const r = indexedDB.open("cardcomp-recog", 2); r.onsuccess = () => { const g = r.result.transaction("lots").objectStore("lots").get(4242); g.onsuccess = () => res(g.result && g.result.pics); }; }));
  ok(lotPics && lotPics.length === 2 && lotPics[0].top === "c3", "picture match recorded on the lot for the results page");
  const dbg2 = await ctx.newPage();
  await dbg2.goto(base + "/extension/recog/debug.html"); await dbg2.waitForTimeout(900);
  const sum2 = await dbg2.textContent("#sum");
  ok(/\d+ lots read/.test(sum2) && /unscored \(no card picked/.test(sum2) && /Read before the timer: \d+ lots \(\d+ reused/.test(sum2) && /Strong suggestion wrong: 0 of 0/.test(sum2) && /Spent \$/.test(sum2), "results page summary: " + sum2.replace(/\s+/g, " ").slice(0, 160));
  const [dl] = await Promise.all([dbg2.waitForEvent("download"), dbg2.click("#exp")]);
  const ex = JSON.parse(fs.readFileSync(await dl.path(), "utf8")), exKB = Math.round(fs.statSync(await dl.path()).size / 1024);
  ok(ex.lots.length > 0 && ex.lots.every((L) => (L.frames || []).every((f) => !f.img)) && ex.lots.some((L) => /^data:image\/jpeg/.test(L.thumb || "")), "small export: no full frames, one small picture per lot (" + exKB + " KB for " + ex.lots.length + " lots)");
  await dbg2.screenshot({ path: path.join(OUT, "recog-debug-page.png"), fullPage: true });
  console.log("  results page screenshot: " + path.join(OUT, "recog-debug-page.png"));
  await dbg2.close(); await mp.close();
  await ctx.close();

  // ---------- 6. auto mode, CardComp side: the auto line, filling the search, not overwriting Derek's typing
  console.log("6. auto mode in CardComp: line, switch, filled results, typing respected, outcome reported");
  const ap = await appPage(browser, base, false);
  await ap.setViewportSize({ width: 660, height: 900 });
  await ap.evaluate(() => { window.__posted = []; window.addEventListener("message", (e) => { if (e.data && /^cardcomp-auto-/.test(e.data.type) && e.data.type !== "cardcomp-auto-state") window.__posted.push(e.data); }); });
  const send = (m) => ap.evaluate((m) => window.postMessage(m, location.origin), m);
  const lotEnd = async () => { await send({ type: "cardcomp-lot-end", rec: { empty: true, at: Date.now() } }); await ap.waitForTimeout(80); };
  const posted = () => ap.evaluate(() => window.__posted);
  ok(await ap.evaluate(() => !document.querySelector("#autoline") || getComputedStyle(document.querySelector("#autoline")).display === "none"), "no extension: no auto line (phone / plain tab unchanged)");
  ok(await ap.evaluate(() => { const b = document.querySelector("#readbig"); return !b || getComputedStyle(b).display === "none"; }), "no extension: no read button, right-click stays normal");
  await send({ type: "cardcomp-ext-ready" }); await ap.waitForTimeout(200);
  ok((await posted()).some((m) => m.type === "cardcomp-auto-hello") && (await ap.evaluate(() => (document.querySelector("#automodes span.on") || {}).dataset.m)) === "off", "extension present: mode switch shows 'off' and asks for state");
  await send({ type: "cardcomp-auto-state", on: true, model: "haiku", hasKey: true }); await ap.waitForTimeout(100);
  ok((await ap.evaluate(() => (document.querySelector("#automodes span.on") || {}).dataset.m)) === "auto" && await ap.$("#automodel"), "state on (older extension, no mode): 'auto' selected, model picker");
  let key = Date.now();
  await send({ type: "cardcomp-auto", key, n: 1, read: { card_visible: true, name: "Pikachu ex", number: "238", total: "191", language: "en", rarity: "Special Illustration Rare", confidence: 0.9 }, model: "claude-haiku-5-5", ms: 1300 });
  await ap.waitForTimeout(300);
  let st = await ap.evaluate(() => ({ q: document.querySelector("#q").value, first: (document.querySelector("#results .card") || {}).dataset, badge: (document.querySelector("#results .card .autobadge") || {}).textContent, line: document.querySelector("#autoline").textContent }));
  ok(st.q === "Pikachu ex 238/191" && st.first && st.first.id === "sv8-238" && /auto/.test(st.badge || "") && /✓ Pikachu ex/.test(st.line) && !/no match/.test(st.line), `exact read: search filled, Pikachu ex #238 first with the gold mark ("${st.badge}")`);
  // early (streamed) reading for the next lot: fills now, nothing logged; the full reply then marks the best guess
  await lotEnd(); const pk = Date.now();
  const nMatch = (await posted()).filter((m) => m.type === "cardcomp-auto-match").length;
  await send({ type: "cardcomp-auto", key: pk, capAt: pk, n: 1, partial: true, read: { card_visible: true, name: "Numel", number: "", total: "", language: "en", rarity: "", stamp: "", finish: "", set: "" }, model: "claude-sonnet-5-5", ms: 900 });
  await ap.waitForTimeout(250);
  st = await ap.evaluate(() => ({ q: document.querySelector("#q").value, line: document.querySelector("#autoline").textContent, first: (document.querySelector("#results .card") || {}).dataset }));
  ok(st.q === "Numel" && /reading Numel.*rest coming/.test(st.line) && st.first && (await posted()).filter((m) => m.type === "cardcomp-auto-match").length === nMatch, "early reading: search filled at once (" + st.line.replace(/\s+/g, " ").slice(0, 60) + "), not logged");
  await send({ type: "cardcomp-auto", key: pk, capAt: pk, n: 1, read: { card_visible: true, name: "Numel", number: "", total: "", language: "en", rarity: "Illustration Rare", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 1700 });
  await ap.waitForTimeout(250);
  st = await ap.evaluate(() => ({ first: (document.querySelector("#results .card") || {}).dataset, badge: (document.querySelector("#results .card .autobadge") || {}).textContent }));
  ok(st.first && st.first.id === "me2pt5-223" && /auto/.test(st.badge || ""), "full reply after it: Numel IR marked as the best guess");
  await lotEnd(); key = Date.now();
  await send({ type: "cardcomp-auto", key, n: 1, read: { card_visible: true, name: "Pikachu ex", number: "238", total: "191", language: "en", rarity: "Special Illustration Rare", confidence: 0.9 }, model: "claude-haiku-5-5", ms: 1300 });
  await ap.waitForTimeout(300);
  let mp1 = (await posted()).filter((m) => m.type === "cardcomp-auto-match").pop();
  ok(mp1 && mp1.kind === "exact" && mp1.strength === "strong" && mp1.filled === true, "match reported to the extension (exact, strong, shown)");
  await ap.screenshot({ path: path.join(OUT, "recog-app-auto.png") });
  // Derek types after the lot starts: the reading must not replace his search
  key = Date.now(); await ap.fill("#q", "charizard"); await ap.waitForTimeout(400);
  await send({ type: "cardcomp-auto", key: key - 1, n: 1, read: { card_visible: true, name: "Honchkrow V", number: "161", total: "172", language: "en", rarity: "full art", confidence: 0.8 }, model: "claude-haiku-5-5", ms: 900 });
  await ap.waitForTimeout(300);
  st = await ap.evaluate(() => ({ q: document.querySelector("#q").value, line: document.querySelector("#autoline").textContent, show: !!document.querySelector("#autoshow") }));
  ok(st.q === "charizard" && st.show && /Honchkrow/.test(st.line), "typed this lot: search left alone, 'show' offered");
  await ap.click("#autoshow"); await ap.waitForTimeout(200);
  ok((await ap.evaluate(() => (document.querySelector("#results .card") || {}).dataset.id)) === "swsh9-162", "'show' fills it: Honchkrow V #162 first (read 161, one off)");
  // the not-in-catalog case shows the note, no pricier sibling picked (1.6 s after the typing above, so not "touched")
  await ap.waitForTimeout(1600); await lotEnd(); key = Date.now() + 10;
  await send({ type: "cardcomp-auto", key, n: 1, read: { card_visible: true, name: "Kyurem ex", number: "157", total: "086", language: "en", rarity: "full art", confidence: 0.9 }, model: "claude-opus-5-5", ms: 4100 });
  await ap.waitForTimeout(300);
  st = await ap.evaluate(() => ({ badge: !!document.querySelector("#results .autobadge"), line: document.querySelector("#autoline").textContent }));
  ok(!st.badge && /no #157/.test(st.line), "Kyurem ex 157 (not in catalog): note shown, nothing marked");
  await send({ type: "cardcomp-auto", key: key + 1, n: 1, error: "API key rejected (Options page)" }); await ap.waitForTimeout(150);
  ok(/key rejected/.test(await ap.textContent("#autoline")), "API error shown on the line");
  const lrec = await ap.evaluate((k) => { const rec = { startedAt: k, card: { id: "sv8-238", n: "Pikachu ex", r: "Special Illustration Rare", label: "tap", cond: "NM" }, final: 3, me: true, title: "#8" }; window.recogLotDone(rec); return rec; }, key);
  await ap.waitForTimeout(150);
  const oc = (await posted()).filter((m) => m.type === "cardcomp-auto-outcome").pop();
  ok(oc && oc.key === key && oc.outcome.card.id === "sv8-238" && oc.outcome.me === true && oc.outcome.card.r === "Special Illustration Rare", "lot end: tapped card reported as the outcome, with its rarity");
  ok(lrec.recog && lrec.recog.read.name === "Kyurem ex" && lrec.recog.read.number === "157" && lrec.recog.kind === "number-miss" && lrec.recog.sug === null && lrec.recog.ids.length > 0 && /opus/.test(lrec.recog.model), "the auction log row carries the lot's auto reading (Kyurem ex 157, no pick, listed ids)");
  // Second look on desktop, app side: it fills like a read he asked for unless he touched the results since; an empty or
  // worse second answer never replaces the first
  {
    const P = { card_visible: true, name: "Pikachu ex", number: "238", total: "191", language: "en", rarity: "Special Illustration Rare", confidence: 0.9 };
    const N = { card_visible: true, name: "Numel", number: "", total: "", language: "en", rarity: "", confidence: 0.4 };
    const q = () => ap.evaluate(() => ({ q: document.querySelector("#q").value, line: document.querySelector("#autoline").textContent }));
    await ap.waitForTimeout(1700); let k2 = Date.now();
    await send({ type: "cardcomp-auto", key: k2, capAt: k2, n: 9, manual: true, again: true, src: "claude", read: N, model: "claude-sonnet-5-5", ms: 1200 }); await ap.waitForTimeout(250);
    const s1 = await q();
    await send({ type: "cardcomp-auto", key: k2, capAt: Date.now(), n: 10, second: true, since: k2, src: "claude", read: P, model: "claude-sonnet-5-5", ms: 1300 }); await ap.waitForTimeout(250);
    const s2 = await q();
    ok(/numel/i.test(s1.q) && /looking again/.test(s1.line) && /pikachu/i.test(s2.q) && /second look/.test(s2.line) && !/looking again/.test(s2.line) && !/picture: matching/.test(s2.line), "second look (app): the shaky answer shows with 'looking again', then the second look's card fills and says so (" + JSON.stringify([s1.q, s2.q, s2.line.slice(0, 60)]) + ")");
    k2 = Date.now();
    await send({ type: "cardcomp-auto", key: k2, capAt: k2, n: 9, manual: true, again: true, src: "claude", read: N, model: "claude-sonnet-5-5", ms: 1200 }); await ap.waitForTimeout(250);
    await ap.evaluate(() => { const i = document.querySelector("#q"); i.value = "charizard base"; i.dispatchEvent(new Event("input", { bubbles: true })); }); await ap.waitForTimeout(300);
    await send({ type: "cardcomp-auto", key: k2, capAt: Date.now(), n: 10, second: true, since: k2, src: "claude", read: P, model: "claude-sonnet-5-5", ms: 1300 }); await ap.waitForTimeout(250);
    const s3 = await q();
    ok(s3.q === "charizard base" && /show/.test(s3.line), "second look (app): he typed a search meanwhile, so it is only offered ('show'), never filled (" + JSON.stringify(s3.q) + ")");
    await ap.waitForTimeout(1700); k2 = Date.now();
    await send({ type: "cardcomp-auto", key: k2, capAt: k2, n: 9, manual: true, again: true, src: "claude", read: Object.assign({}, P, { confidence: 0.5 }), model: "claude-sonnet-5-5", ms: 1200 }); await ap.waitForTimeout(250);
    await send({ type: "cardcomp-auto", key: k2, capAt: Date.now(), n: 10, second: true, since: k2, src: "claude", read: { card_visible: false }, model: "claude-sonnet-5-5", ms: 900 }); await ap.waitForTimeout(250);
    const s4 = await q();
    await send({ type: "cardcomp-auto", key: k2, capAt: Date.now(), n: 10, second: true, since: k2, src: "claude", read: N, model: "claude-sonnet-5-5", ms: 900 }); await ap.waitForTimeout(250);
    const s5 = await q();
    ok(/pikachu/i.test(s4.q) && /pikachu/i.test(s5.q) && !/looking again/.test(s4.line) && /Pikachu ex 238\/191/.test(s4.line), "second look (app): a second look that sees no card, or reads worse, leaves the first answer up and the line stops saying 'looking again' (" + JSON.stringify([s4.q, s5.q, s4.line.slice(-60)]) + ")");
    // the reviewer's cases: the first answer's late picture ranking is not pinned on the second look's card; a pointer resting
    // on the results, or the box cleared with its X, keeps the second look from filling; the log row says "second"
    await ap.waitForTimeout(1700); k2 = Date.now();
    await send({ type: "cardcomp-auto", key: k2, capAt: k2, n: 9, manual: true, again: true, src: "claude", read: N, model: "claude-sonnet-5-5", ms: 1200 }); await ap.waitForTimeout(250);
    const asked = await ap.evaluate((N) => { const m = window.autoMatch(N, { short: 900, model: "claude-sonnet-5-5" }); return { cands: (m.pool || m.cards).slice(0, 6).map((c) => ({ id: c.id })) }; }, N);
    await send({ type: "cardcomp-auto", key: k2, capAt: Date.now(), n: 10, second: true, since: k2, src: "claude", read: P, model: "claude-sonnet-5-5", ms: 1300 }); await ap.waitForTimeout(250);
    if (asked) await send({ type: "cardcomp-auto-img-ack", key: k2, n: 9, ok: true, cands: asked.cands.length, pics: asked.cands.length, ms: 90, box: true, ranked: asked.cands.map((c, i) => ({ id: c.id, s: 0.9 - i * 0.1 })), v: { top: asked.cands[0].id, s: 0.9, group: [asked.cands[0].id], next: asked.cands[1].id, ns: 0.5, sure: true } });
    await ap.waitForTimeout(300); const s6 = await q();
    const lrec2 = await ap.evaluate((k) => { const rec = { startedAt: k, card: null, final: 3, me: false, title: "#9" }; window.recogLotDone(rec); return rec; }, k2);
    ok(asked.cands.length > 1 && /pikachu/i.test(s6.q) && !/picture looks like|no reply/.test(s6.line) && lrec2.recog && lrec2.recog.second === true && !(lrec2.recog.pic && lrec2.recog.pic.top), "second look (app): the first frame's late picture ranking is not applied to the second look's card; the log row is marked second (" + JSON.stringify([s6.line.slice(-50), lrec2.recog && lrec2.recog.second, lrec2.recog && lrec2.recog.pic]) + ")");
    await ap.waitForTimeout(1700); k2 = Date.now();
    await send({ type: "cardcomp-auto", key: k2, capAt: k2, n: 9, manual: true, again: true, src: "claude", read: N, model: "claude-sonnet-5-5", ms: 1200 }); await ap.waitForTimeout(250);
    await ap.evaluate(() => document.querySelector("#results").dispatchEvent(new PointerEvent("pointermove", { bubbles: true }))); await ap.waitForTimeout(50);
    await send({ type: "cardcomp-auto", key: k2, capAt: Date.now(), n: 10, second: true, since: k2, src: "claude", read: P, model: "claude-sonnet-5-5", ms: 1300 }); await ap.waitForTimeout(250);
    const s7 = await q();
    ok(/numel/i.test(s7.q) && /show/.test(s7.line), "second look (app): the pointer rests on the results, so the list does not change under it; the second look is offered (" + JSON.stringify(s7.q) + ")");
    await ap.waitForTimeout(1700); k2 = Date.now();
    await send({ type: "cardcomp-auto", key: k2, capAt: k2, n: 9, manual: true, again: true, src: "claude", read: N, model: "claude-sonnet-5-5", ms: 1200 }); await ap.waitForTimeout(1600);
    await ap.evaluate(() => document.querySelector("#qclear").click()); await ap.waitForTimeout(100);
    await send({ type: "cardcomp-auto", key: k2, capAt: Date.now(), n: 10, second: true, since: k2 + 1500, src: "claude", read: P, model: "claude-sonnet-5-5", ms: 1300 }); await ap.waitForTimeout(250);
    const s8 = await q();
    ok(!/pikachu/i.test(s8.q), "second look (app): he cleared the box with its X, so the second look does not refill it (" + JSON.stringify(s8.q) + ")");
  }
  // CardSight side by side, app: the shown answer fills (labelled CardSight), the shadow never touches the screen, the log
  // row carries both (rec.recog.src / rec.recog.alt)
  {
    await lotEnd(); await ap.waitForTimeout(1600); const ck = Date.now() + 20;
    await send({ type: "cardcomp-auto", key: ck, capAt: ck, n: 1, manual: true, src: "cardsight", model: "cardsight", ms: 420, short: 0, cs: { req: "r9", top: [{ conf: "High", name: "Pikachu ex" }] },
      read: { card_visible: true, name: "Pikachu ex", number: "238", total: "191", language: "en", rarity: "Special Illustration Rare", confidence: 0.95, box: [] } });
    await ap.waitForTimeout(250);
    await send({ type: "cardcomp-auto", key: ck, capAt: ck, n: 1, manual: true, shadow: true, src: "claude", model: "claude-sonnet-5-5", ms: 2100, short: 1080,
      read: { card_visible: true, name: "Honchkrow V", number: "161", total: "172", language: "en", rarity: "full art", confidence: 0.8 } });
    await ap.waitForTimeout(250);
    const cst = await ap.evaluate(() => ({ q: document.querySelector("#q").value, first: (document.querySelector("#results .card") || {}).dataset.id, line: document.querySelector("#autoline").textContent,
      claudeLink: !!document.querySelector("#autoclaude"), sure: !!document.querySelector('#results .card[data-id="sv8-238"] .autobadge.strong'), weak: !!document.querySelector('#results .card[data-id="sv8-238"] .autobadge.weak') }));
    const crec = await ap.evaluate((k) => { const rec = { startedAt: k, at: k + 20000, card: { id: "sv8-238", n: "Pikachu ex", label: "tap" }, final: 3, me: false }; window.recogLotDone(rec); return rec.recog; }, ck);
    const shm = (await posted()).filter((m) => m.type === "cardcomp-auto-match" && m.shadow).pop();
    const csTip = await ap.evaluate(() => [...document.querySelectorAll("#autoline [title]")].map((e) => e.title).join(" | "));   // who answered and how fast: on hover since 2027-01-01
    ok(cst.q === "Pikachu ex 238/191" && cst.first === "sv8-238" && /CardSight 0\.4s/.test(csTip) && !/0\.4s/.test(cst.line) && /Claude reads Honchkrow V/.test(cst.line) && cst.claudeLink && !cst.sure && cst.weak,
      "CardSight first: its answer fills and stays (no swap), Claude's other card is flagged on the line with show Claude's, the pick is not marked sure (" + cst.line.replace(/\s+/g, " ").slice(0, 120) + ")");
    await ap.evaluate(() => document.querySelector("#autoclaude").click()); await ap.waitForTimeout(250);
    const cst2 = await ap.evaluate(() => ({ q: document.querySelector("#q").value, first: (document.querySelector("#results .card") || {}).dataset.id }));
    ok(/Honchkrow/.test(cst2.q) && cst2.first === "swsh9-162", "show Claude's: fills Claude's card only on the tap (" + cst2.q + ")");
    ok(crec && crec.src === "cardsight" && crec.sug && crec.sug.id === "sv8-238" && crec.cs && crec.cs.req === "r9" && crec.alt && crec.alt.src === "claude" && crec.alt.read.name === "Honchkrow V" && crec.alt.sug && crec.alt.sug.id === "swsh9-162" && shm && shm.src === "claude",
      "side by side: the log row carries both answers (shown CardSight Pikachu ex, other Claude Honchkrow #162), the shadow match reported to the extension");
    ok(crec && crec.vs === "disagree", "the log row says Claude disagreed (vs)");
    // same name, another language: flagged (Derek, 2026-12-28: an English Mewtwo VSTAR shown for a Japanese card, no flag, an overbid)
    await lotEnd(); await ap.waitForTimeout(1600); const lk = Date.now() + 20;
    await send({ type: "cardcomp-auto", key: lk, capAt: lk, n: 1, manual: true, src: "cardsight", model: "cardsight", ms: 400, short: 0, cs: null,
      read: { card_visible: true, name: "Pikachu ex", number: "238", total: "191", language: "en", rarity: "Special Illustration Rare", confidence: 0.62, box: [] } });
    await ap.waitForTimeout(250);
    await send({ type: "cardcomp-auto", key: lk, capAt: lk, n: 1, manual: true, shadow: true, src: "claude", model: "claude-sonnet-5-5", ms: 1800, short: 1080,
      read: { card_visible: true, name: "Pikachu ex", number: "", total: "", language: "jp", rarity: "Special Art Rare", confidence: 0.95 } });
    await ap.waitForTimeout(250);
    const lg = await ap.evaluate(() => ({ big: (document.querySelector("#results") || { dataset: {} }).dataset.langmis || "", top0: 0, ring: document.body.classList.contains("langmis"), first: (document.querySelector("#results .card") || {}).dataset.id, line: document.querySelector("#autoline").textContent, link: !!document.querySelector("#autoclaude") }));
    const lgrec = await ap.evaluate((k) => { const rec = { startedAt: k, at: k + 20000, card: { id: "sv8-238", n: "Pikachu ex", label: "tap" }, final: 3, me: false }; window.recogLotDone(rec); return rec.recog; }, lk);
    ok(/JAPANESE CARD/.test(lg.big) && /ENGLISH prices/.test(lg.big) && lg.ring, "and loud: a red JAPANESE CARD tag leads the line, red ring round the results (" + lg.big + ")");
    await ap.evaluate(() => document.querySelector("#autoclaude").click()); await ap.waitForTimeout(300);
    await ap.click("#q"); await ap.keyboard.type(" "); await ap.waitForTimeout(200);
    ok(!(await ap.evaluate(() => document.body.classList.contains("langmis"))), "typing in the search box ends the red warning");
    await ap.keyboard.press("Backspace"); await ap.waitForTimeout(700);
    const lg2 = await ap.evaluate(() => ({ ring: document.body.classList.contains("langmis"), first: (document.querySelector("#results .card") || {}).dataset.id || "", tag: (document.querySelector("#autoline .langbig") || {}).textContent || "" }));
    ok(!lg2.ring && /^jp:/.test(lg2.first), "show Claude's: Japanese cards fill and the red ring goes (" + lg2.first + " " + lg2.tag + ")");
    ok(lg.first === "sv8-238" && /Claude reads Pikachu ex in Japanese/.test(lg.line) && lg.link && lgrec && lgrec.vs === "disagree",
      "CardSight English, Claude Japanese, same name: flagged on the line with show Claude's, nothing swapped (" + lg.line.replace(/\s+/g, " ").slice(0, 140) + ")");
    // Claude agrees: the CardSight pick gets its sure mark
    await lotEnd(); await ap.waitForTimeout(1600); const ak2 = Date.now() + 20;
    await send({ type: "cardcomp-auto", key: ak2, capAt: ak2, n: 1, manual: true, src: "cardsight", model: "cardsight", ms: 400, short: 0, cs: null,
      read: { card_visible: true, name: "Pikachu ex", number: "238", total: "191", language: "en", rarity: "Special Illustration Rare", confidence: 0.95, box: [] } });
    await ap.waitForTimeout(250);
    const pre = await ap.evaluate(() => document.querySelector("#autoline").textContent);
    await send({ type: "cardcomp-auto", key: ak2, capAt: ak2, n: 1, manual: true, shadow: true, src: "claude", model: "claude-sonnet-5-5", ms: 2100, short: 1080,
      read: { card_visible: true, name: "Pikachu ex", number: "238", total: "191", language: "en", rarity: "Special Illustration Rare", confidence: 0.9 } });
    await ap.waitForTimeout(250);
    const agr = await ap.evaluate(() => ({ line: document.querySelector("#autoline").textContent, sure: !!document.querySelector('#results .card[data-id="sv8-238"] .autobadge.strong') }));
    const arec = await ap.evaluate((k) => { const rec = { startedAt: k, at: k + 20000, card: { id: "sv8-238", n: "Pikachu ex", label: "tap" }, final: 3, me: false }; window.recogLotDone(rec); return rec.recog; }, ak2);
    ok(/sure once Claude agrees/.test(pre) && /Claude agrees/.test(agr.line) && /\u2713 Pikachu ex/.test(agr.line) && agr.sure && arec && arec.vs === "agree" && arec.strength === "strong",
      "Claude agrees: the CardSight pick turns sure on the line and the tile (" + agr.line.replace(/\s+/g, " ").slice(0, 100) + ")");
  }
  // read before the timer: shown as "before start"; the lot (created earlier, older key) reuses it; outcome maps to the lot
  await lotEnd(); await ap.waitForTimeout(50); const lotKey = Date.now(); await ap.waitForTimeout(30); const preKey = Date.now();
  await send({ type: "cardcomp-auto", key: preKey, capAt: preKey, n: 1, pre: true, read: { card_visible: true, name: "Numel", number: "", total: "", language: "en", rarity: "Illustration Rare", confidence: 0.9 }, model: "claude-haiku-5-5", ms: 1100 });
  await ap.waitForTimeout(250);
  st = await ap.evaluate(() => ({ line: document.querySelector("#autoline").textContent, first: (document.querySelector("#results .card") || {}).dataset }));
  ok(/before start: Numel/.test(st.line.replace(/\s+/g, " ")) && st.first && st.first.id === "me2pt5-223", "read before the timer: shown as 'before start', Numel IR first");
  await send({ type: "cardcomp-auto-adopt", from: preKey, to: lotKey }); await ap.waitForTimeout(100);
  await ap.evaluate((k) => { const rec = { startedAt: k, card: { id: "me2pt5-223", n: "Numel", label: "view" }, final: 4, me: false }; window.recogLotDone(rec); window.__lastRecog = rec.recog; }, lotKey);
  await ap.waitForTimeout(150);
  const oc2 = (await posted()).filter((m) => m.type === "cardcomp-auto-outcome").pop();
  const lrec2 = await ap.evaluate(() => window.__lastRecog || null);
  ok(oc2 && oc2.key === lotKey && oc2.outcome.card.id === "me2pt5-223", "reused reading: the lot's outcome is reported under the lot");
  ok(lrec2 && lrec2.sug && lrec2.sug.id === "me2pt5-223" && /Illustration/.test(lrec2.sug.r) && lrec2.pre === true, "log row reading: suggested card with its rarity (" + (lrec2 && lrec2.sug ? lrec2.sug.n + ", " + lrec2.sug.r : "none") + "), read before the timer");
  // a read now before the timer that was never adopted (the seller moved the card): still this lot's reading at lot end
  await lotEnd(); const k7 = Date.now();
  await send({ type: "cardcomp-auto", key: k7, capAt: k7, n: 1, manual: true, read: { card_visible: true, name: "Numel", number: "", total: "", language: "en", rarity: "Illustration Rare", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 900 });
  await ap.waitForTimeout(250);
  const lr7 = await ap.evaluate((k) => { const rec = { startedAt: k + 4000, at: k + 30000, card: { id: "me2pt5-223", n: "Numel", label: "tap" }, final: 3, me: false }; window.recogLotDone(rec); return rec.recog || null; }, k7);
  await ap.waitForTimeout(150);
  const oc7 = (await posted()).filter((m) => m.type === "cardcomp-auto-outcome").pop();
  ok(lr7 && lr7.read.name === "Numel" && lr7.manual && oc7 && oc7.key === k7, "read now before the timer, never adopted: still logged as the lot's reading, outcome under the reading");
  await lotEnd();
  const later = Date.now();
  await send({ type: "cardcomp-auto", key: lotKey, capAt: later, n: 1, read: { card_visible: true, name: "Carbink", number: "", total: "", language: "en", rarity: "Illustration Rare", confidence: 0.9 }, model: "claude-haiku-5-5", ms: 900 });
  await ap.waitForTimeout(250);
  ok((await ap.evaluate(() => (document.querySelector("#results .card") || {}).dataset.id)) === "me2pt5-242", "a newer frame wins even when its lot key is older than a pre-start read");
  // a tap on the previous card's result must not block the next card's reading (lot created earlier than the tap)
  const oldLot = Date.now() - 30000; await ap.evaluate(() => { const c = document.querySelector("#results .card"); if (c) c.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
  await ap.waitForTimeout(1700); await lotEnd(); const capNow = Date.now();
  await send({ type: "cardcomp-auto", key: oldLot, capAt: capNow, n: 1, read: { card_visible: true, name: "Frogadier", number: "", total: "", language: "en", rarity: "Illustration Rare", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 900 });
  await ap.waitForTimeout(250);
  ok((await ap.evaluate(() => (document.querySelector("#results .card") || {}).dataset.id)) === "me4-89", "a tap on the previous card does not block the next card (Frogadier IR filled)");
  await lotEnd();
  // a tap on a collapsed result records the printing its bid was priced from (the top printing), not ""
  await ap.fill("#q", "sylveon 040/131"); await ap.press("#q", "Enter"); await ap.waitForTimeout(400);
  const tp = await ap.evaluate(() => { const b = document.querySelector('#results .card[data-id="sv8pt5-40"]:not(.open) .bm b.cpy'); if (!b) return null; b.click(); return LAST_TAP && LAST_TAP.printing; });
  ok(tp === "Master Ball Holofoil", "collapsed tap: printing recorded (" + tp + ")");
  // a "Sold" flickering between lots must not wipe a bid tapped before the timer (gametower Sylveon, 2026-10-16)
  await ap.evaluate(() => { window.__logs = []; window.addEventListener("message", (e) => { if (e.data && e.data.type === "cardcomp-log-save") window.__logs.push(e.data.rec); }); });
  await send({ type: "cardcomp-lot-end", rec: { title: "#25", final: 5, bids: 6, startedAt: Date.now() - 30000, at: Date.now(), seller: "g" } });
  await send({ type: "cardcomp-lot", title: "#25", cur: 5, ended: true, sold: "x" }); await ap.waitForTimeout(2700);
  await ap.evaluate(() => document.querySelector('#results .card[data-id="sv8pt5-40"] .bm b.cpy').click()); await ap.waitForTimeout(150);
  await send({ type: "cardcomp-lot", title: "#25", cur: 5, ended: false }); await ap.waitForTimeout(80);
  await send({ type: "cardcomp-lot", title: "#25", cur: 5, ended: true, sold: "x" }); await ap.waitForTimeout(1800);
  await send({ type: "cardcomp-lot-end", rec: { title: "#26", final: 21, bids: 12, me: true, startedAt: Date.now(), at: Date.now() + 300, seller: "g" } }); await ap.waitForTimeout(3100);
  const fl = await ap.evaluate(() => window.__logs.filter((r) => r.title === "#26").pop());
  // finish read -> printing: mapped per card, warned when the tile bid is another printing, preselected on open
  const fk = await ap.evaluate(() => ["master ball pattern", "poke ball pattern", "reverse holo", "holo", "unknown"].map((f) => autoMatch({ card_visible: true, name: "Sylveon", number: "040", total: "131", language: "en", rarity: "Rare", stamp: "", finish: f, set: "Prismatic Evolutions", confidence: 0.9 }, { short: 1080, model: "claude-sonnet-5-5" }).printing));
  ok(fk.join("|") === "Master Ball Holofoil|Poké Ball Holofoil|Reverse Holofoil|Holofoil|", "finish read -> printing (" + fk.join(", ") + ")");
  await send({ type: "cardcomp-auto", key: Date.now(), capAt: Date.now(), n: 1, read: { card_visible: true, name: "Sylveon", number: "040", total: "131", language: "en", rarity: "Rare", stamp: "", finish: "reverse holo", set: "Prismatic Evolutions", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 1500, short: 1080 });
  await ap.waitForTimeout(300);
  const pl = await ap.textContent("#autoline");
  ok(/Reverse Holofoil/.test(pl) && /tile bid is Master Ball Holofoil \$[\d.]+, read Reverse Holofoil/.test(pl), "auto line names the printing read and warns the tile bid is the Master Ball price");
  await ap.click('#results .card[data-id="sv8pt5-40"] .row'); await ap.waitForTimeout(500);
  ok((await ap.evaluate(() => { const c = document.querySelector('#results .card[data-id="sv8pt5-40"] .pchip.on'); return c && c.dataset.k; })) === "Reverse Holofoil", "opening the card selects the printing read");
  await send({ type: "cardcomp-lot-end", rec: { empty: true, at: Date.now() } }); await ap.waitForTimeout(100);
  ok(fl && fl.card && fl.card.label === "tap" && fl.card.printing === "Master Ball Holofoil" && fl.bidsSent.length === 1, "Sold flicker between lots keeps the pre-start tap (Sylveon Master Ball)");
  // taps carry their lot (extension sends lotStart): a stray "Sold" while the next lot is live (pullsafaritcg) keeps them
  { const sA = Date.now() - 20000;
    await send({ type: "cardcomp-lot", title: "#40", cur: 2, bids: 3, ended: false, lotStart: sA, endSent: false });
    await send({ type: "cardcomp-lot-end", rec: { title: "#40", final: 2, bids: 3, startedAt: sA, at: Date.now(), seller: "p" } });
    await send({ type: "cardcomp-lot", title: "#40", cur: 2, ended: true, sold: "x", lotStart: sA, endSent: true }); await ap.waitForTimeout(2700);
    await ap.evaluate(() => document.querySelector('#results .card[data-id="sv8pt5-40"] .bm b.cpy').click()); await ap.waitForTimeout(100);   // between lots: for the next one
    const sB = Date.now();
    await send({ type: "cardcomp-lot", title: "#41", cur: 1, bids: 0, ended: false, lotStart: sB, endSent: false }); await ap.waitForTimeout(80);
    await send({ type: "cardcomp-lot", title: "#41", cur: 1, ended: true, sold: "x", lotStart: sB, endSent: false }); await ap.waitForTimeout(80);   // stray "Sold" mid-lot
    await send({ type: "cardcomp-lot", title: "#41", cur: 2, ended: false, lotStart: sB, endSent: false }); await ap.waitForTimeout(1700);
    await send({ type: "cardcomp-lot-end", rec: { title: "#41", final: 3, bids: 4, me: true, startedAt: sB, at: Date.now() + 200, seller: "p" } }); await ap.waitForTimeout(3000);
    const g = await ap.evaluate(() => window.__logs.filter((r) => r.title === "#41").pop());
    ok(g && g.card && g.card.label === "tap" && g.card.n === "Sylveon" && g.bidsSent.length === 1 && g.bidsSent[0].lot === "next", "tile bid tapped between lots keeps its lot through a stray 'Sold' (fast back-to-back lots)");
  }
  await ap.waitForTimeout(1700); await lotEnd();   // typing within 1.5 s of a frame counts as engaged
  // Chinese card: English printings for reference, nothing marked, warning in red
  await send({ type: "cardcomp-auto", key: Date.now(), capAt: Date.now(), n: 1, read: { card_visible: true, name: "Pikachu ex", number: "", total: "", language: "zh", rarity: "Special Illustration Rare", stamp: "", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 1200 });
  await ap.waitForTimeout(250);
  st = await ap.evaluate(() => ({ line: document.querySelector("#autoline").textContent, status: document.querySelector("#status").textContent, color: document.querySelector("#status").style.color, badge: !!document.querySelector("#results .autobadge"), n: document.querySelectorAll("#results .card").length }));
  ok(/Chinese card/.test(st.line) && /Chinese card/.test(st.status) && /red/.test(st.color) && !st.badge && st.n > 0, "Chinese card: red warning, English printings listed for reference, nothing marked as the card");
  // Chinese card: the app reads TCGplayer listings of the Japanese + English printings (through the extension, mocked
  // here) and shows the average of the 3 cheapest that say Chinese, leaving out one far off
  await ap.evaluate(() => { window.__tcgPosts = []; window.addEventListener("message", (e) => {
    const d = e.data; if (!d || d.type !== "cardcomp-tcg-post") return; window.__tcgPosts.push(d);
    const pid = d.url.match(/product\/(\d+)/)[1], ack = (j) => setTimeout(() => window.postMessage({ type: "cardcomp-tcg-post-ack", req: d.req, ok: true, j }, location.origin), 20);
    if (/latestsales/.test(d.url)) {   // newest first; English sales mixed in, one Chinese sale far off
      const ago = (n) => new Date(Date.now() - n * 864e5).toISOString();
      const data = pid !== window.__zhPid ? [{ purchasePrice: 60, orderDate: ago(1), condition: "Near Mint", language: "English", title: "" }] :
        [{ purchasePrice: 61, orderDate: ago(0), condition: "Near Mint", language: "English", title: "" }, { purchasePrice: 12, orderDate: ago(1), condition: "Near Mint", language: "English", title: "Pikachu ex Chinese SAR" },
         { purchasePrice: 13, orderDate: ago(5), condition: "Lightly Played", language: "English", title: "CHN Pikachu ex" }, { purchasePrice: 40, orderDate: ago(9), condition: "Near Mint", language: "English", title: "Chinese Pikachu ex PSA" }];
      ack({ data }); return;
    }
    const t = d.body.filters.term;
    const aggs = { language: [{ value: "English", count: 40 }], listingType: [{ value: "standard", count: 38 }, { value: "custom", count: 2 }] };
    let rows = [{ listingId: pid + "s", price: 50, condition: "Near Mint", language: "English", listingType: "standard" }];
    if (t.listingType && pid === window.__zhPid) rows = [{ listingId: "c1", price: 14, condition: "Near Mint", listingType: "custom", customData: { title: "Pikachu ex SAR Chinese" }, sellerName: "a" },
      { listingId: "c2", price: 15, shippingPrice: 1.31, condition: "Near Mint", listingType: "custom", customData: { title: "S-Chinese Pikachu ex" }, sellerName: "b" },
      { listingId: "c3", price: 9, condition: "Near Mint", listingType: "custom", customData: { title: "Pikachu ex Japanese" } }];
    if (t.listingType && pid === window.__zhPid2) rows = [{ listingId: "c4", price: 4, condition: "Damaged", listingType: "custom", customData: { title: "Chinese Pikachu ex damaged" } }];
    ack({ results: [{ aggregations: aggs, results: rows }] });
  }); });
  await ap.waitForTimeout(100);
  const zcands = await ap.evaluate(() => zhCands(CARDS.find((c) => c.lang === "jp" && /^Pikachu ex 132 106$/.test(c.n)), CARDS.filter((c) => c.n === "Pikachu ex" && c.num === "238")).map((c) => c.id + " " + (c.lang || "en") + " " + c.s));
  ok(/^jp:/.test(zcands[0]) && zcands.some((x) => /Surging Sparks/.test(x)), "Chinese candidates: the Japanese card, then its English twin (" + zcands.slice(0, 3).join(" | ") + ")");
  await ap.evaluate(() => { window.__zhPid = String(CARDS.find((c) => c.lang === "jp" && c.n === "Pikachu ex 132 106").pid); window.__zhPid2 = String(CARDS.find((c) => c.id === "sv8-238").pid); });
  await lotEnd();
  await send({ type: "cardcomp-auto", key: Date.now(), capAt: Date.now(), n: 1, read: { card_visible: true, name: "Pikachu ex", number: "132", total: "106", language: "zh", rarity: "Special Art Rare", stamp: "", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 1200 });
  await ap.waitForTimeout(600);
  // no lookups on the read (Derek, 2026-10-29: "not every card's Chinese price, once I pick the card"): the candidates
  // are published (the phone shows their pictures), the line says to open the right card
  st = await ap.evaluate(() => ({ posts: window.__tcgPosts.length, ids: (window.ZH_LAST || {}).ids || [], line: document.querySelector("#autoline").textContent, jp: String(CARDS.find((c) => c.lang === "jp" && c.n === "Pikachu ex 132 106").id) }));
  ok(st.posts === 0 && st.ids[0] === st.jp && st.ids.includes("sv8-238") && /open the right card for its Chinese price/.test(st.line),
    "Chinese card: no TCGplayer lookups on the read, candidates listed with the Japanese #132/106 first (" + st.ids.slice(0, 3).join(" | ") + ")");
  // a Chinese number that matches other cards' numbers (Flareon VMAX 003/009, Simplified Chinese Eevee Heroes, domvault_card
  // 2026-11-04: "the search said Flareon VMAX but the small card showed 5 non-Flareon"): every candidate is a Flareon VMAX
  await lotEnd();
  await send({ type: "cardcomp-auto", key: Date.now(), capAt: Date.now(), n: 1, read: { card_visible: true, name: "Flareon VMAX", number: "003", total: "009", language: "zh", rarity: "Ultra Rare VMAX", stamp: "", finish: "holo", set: "Eevee Heroes (Simplified Chinese)", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 1200 });
  await ap.waitForTimeout(600);
  const flc = await ap.evaluate(() => ((window.ZH_LAST || {}).ids || []).map((id) => { const c = CARDS.find((x) => x.id === id); return c ? c.n + " · " + c.s + " #" + c.num : id; }));
  ok(flc.length > 0 && flc.every((n) => /flareon vmax/i.test(n)), "Chinese Flareon VMAX 003/009: only Flareon VMAX cards to pick from (" + flc.join(" | ") + ")");
  // open card (phone path too): opening a candidate looks up that card and its other-language twin only, at once
  await ap.evaluate(() => { if (LANG !== "en") setLang("en", true); });
  await ap.fill("#q", "pikachu ex 238/191"); await ap.waitForTimeout(500);
  await ap.click('#results .card[data-id="sv8-238"]'); await ap.waitForTimeout(400);
  if (await ap.evaluate(() => { const b = document.querySelector('#results .card[data-id="sv8-238"] .lgb[data-l="zh"]'); return !!b && !b.classList.contains("on"); })) await ap.click('#results .card[data-id="sv8-238"] .lgb[data-l="zh"]');   // the 中 button of the language row (was "中 Chinese copy price")
  await ap.waitForTimeout(600);
  st = await ap.evaluate(() => ({ t: (document.querySelector('#results .card[data-id="sv8-238"] .zhout') || {}).textContent || "", prods: [...new Set(window.__tcgPosts.map((d) => d.url.match(/product\/(\d+)/)[1]))] }));
  ok(st.prods.length === 2 && /Chinese sold ≈ \$12\.40/.test(st.t) && /weighted avg \(newest counts most\) of 2 of the 3 latest sales/.test(st.t) && /\$40\.00 left out, too far off/.test(st.t) && /Chinese listed ≈ \$14\.50 avg of 2 of the 3 lowest: \$4\.00 · \$14\.00 · \$15\.00/.test(st.t) && /\$4\.00 left out/.test(st.t) && !/\$9\.00/.test(st.t) && /3 sold · 3 listed · on 2 of 2/.test(st.t),
    "open card after a Chinese read: looked up at once, the English card and its Japanese twin only (" + st.prods.length + " products; " + st.t.replace(/\s+/g, " ").slice(0, 220) + ")");
  // falling Chinese prices (Derek, 2026-11-13, 30th Celebration): sales older than 14 days before the newest drop out, the
  // newest counts most, and listings asking less than the sales cap the price
  const zf = await ap.evaluate(() => { const D = 864e5, now = Date.now(), s = (p, d) => ({ p, at: now - d * D, id: "a" }), l = (p) => ({ p, id: "a" });
    const a = zhPick({ sold: [s(30, 1), s(34, 4), s(45, 21)], hits: [l(31), l(33), l(36)], lead: "a" }), b = zhPick({ sold: [s(40, 1), s(41, 3), s(39, 6)], hits: [l(32), l(34), l(35)], lead: "a" });
    return { a: +a.sold.est.toFixed(2), older: a.older, capA: !!a.sold.capped, b: +b.sold.est.toFixed(2), capB: !!b.sold.capped, rawB: +b.sold.raw.toFixed(2), use: b.use }; });
  ok(zf.a === 31.33 && zf.older === 1 && !zf.capA && zf.b === 33.67 && zf.capB && zf.rawB === 40.17 && zf.use === "sold",
    "Chinese falling prices: a 3-week-old $45 sale drops out, newest weighted ($30 / $34 -> $31.33, was $36.33); sales $40 with asks at $34 cap at the listings $33.67 " + JSON.stringify(zf));
  // Chinese twins across naming (Derek, 2026-11-13: "no recent sales for Chinese Gengar Prime 30th, but I sold some"): the
  // English 30th Classic Collection "Gengar" is the Japanese M6a "Gengar Prime"; reprints pair only with reprints
  const ztw = await ap.evaluate(() => { const ids = (id) => { const c = BY_ID.get(id); return c ? zhCandsOne(c).map((x) => x.n + "|" + (x.c || "")) : null; };
    const pz = CARDS.find((c) => c.s === "30th Celebration: Classic Collection" && /Pikachu & Zekrom/.test(c.n)), cz = CARDS.find((c) => c.s === "Celebrations: Classic Collection" && c.n === "Dark Gyarados");
    return { g: ids("me55c-94"), gj: ids("jp:716995"), pz: pz ? ids(pz.id) : null, cz: cz ? ids(cz.id) : null }; });
  ok(ztw.g && ztw.g.includes("Gengar Prime|m6a") && ztw.gj && ztw.gj.some((x) => /^Gengar\|/.test(x)) && ztw.pz && !ztw.pz.some((x) => /^Pikachu( \d+ \d+)?\|/.test(x)) && ztw.pz.some((x) => /Pikachu and Zekrom GX/.test(x)) && ztw.cz && ztw.cz.includes("Dark Gyarados|s8a-P"),
    "Chinese twins: 30th Classic Collection Gengar <-> M6a Gengar Prime both ways; Pikachu & Zekrom-GX never a plain Pikachu; Celebrations Classic Collection -> the 25th promo pack (s8a-P) " + JSON.stringify(ztw));
  // Chinese comps of another card number (Mimikyu VMAX 078/063, 2026-11-02: "cs4.5C 025/063" regular holos priced the full art)
  const zn = await ap.evaluate(() => ({ a: zhNum("#CHINESE# Mimikyu VMAX cs4.5C 025/063 Holo Chinese Edition"), b: zhNum("Mimikyu VMAX Chinese"), tg: zhNum("Mimikyu VMAX TG17/TG30 chinese"),
    s: zhSummary([{ p: 9.99, id: "twin" }, { p: 59.99, id: "own" }], "own").est, s3: zhSummary([{ p: 4, id: "own" }, { p: 14, id: "t" }, { p: 15, id: "t" }], "own").est,
    // read 078/063; the opened card is #69 (English), its twin #77 (Japanese): only another card of the same Chinese set goes
    out: ["Mimikyu VMAX cs4.5C 025/063 Chinese", "Chinese Mimikyu VMAX 069/172", "Mimikyu VMAX 078/063 Chinese", "Chinese 077/184 Mimikyu", "Mimikyu TG17/TG30 chinese", "Chinese Mimikyu VMAX", "Chinese 69/063"]
      .map((t) => zhOtherCard(zhNum(t), { n: "78", t: "63", own: new Set(["69", "77"]) })) }));
  ok(zn.a && zn.a.n === "25" && zn.a.raw === "025/063" && !zn.b && zn.tg && zn.tg.n === "TG17" && zn.s === 59.99 && zn.s3 === 14.5 && JSON.stringify(zn.out) === JSON.stringify([true, false, false, false, false, false, false]),
    "Chinese comps: only another card of the read card's Chinese set is left out (025/063 vs read 078/063); English / Japanese numbering (069/172, 077/184, TG17) stays in; two far-apart prices keep the opened card's own product ($59.99), three keep the median rule ($14.50)");
  // EN / JP market beside the Chinese price; CN above JP turns it red (Derek, 2026-11-02)
  const zr = await ap.evaluate(() => { const en = CARDS.find((c) => c.id === "sv8-238"), jp = CARDS.find((c) => c.lang === "jp" && c.n === "Pikachu ex 132 106"), res = { ids: [en.id, jp.id] };
    const d = document.createElement("div"); d.innerHTML = zhRefHTML(res, 1) + "|" + zhRefHTML(res, 1e5);
    const [lo, hi] = d.querySelectorAll(".zhref"); return { lo: lo.textContent, loRed: lo.style.color, hi: hi.textContent, hiRed: hi.style.color }; });
  ok(/^EN \$[\d.]+ · JP \$[\d.]+$/.test(zr.lo) && !/red/.test(zr.loRed) && /above JP: check the comps/.test(zr.hi) && /red/.test(zr.hiRed),
    "Chinese price shows the English and Japanese market (" + zr.lo + "); CN above JP turns it red with a warning");
  // the bid labels the lot as the Chinese copy of this card at the Chinese price, not the English market
  await ap.click('#results .card[data-id="sv8-238"] .zhout .zhbid'); await ap.waitForTimeout(150);
  const zt = await ap.evaluate(() => LAST_TAP && { id: LAST_TAP.id, n: LAST_TAP.n, m: LAST_TAP.condMarket, mk: LAST_TAP.market, zh: LAST_TAP.zh, bid: LAST_TAP.bid });
  ok(zt && zt.id === "sv8-238" && /^中 /.test(zt.n) && zt.m === 12.4 && zt.mk === 12.4 && zt.zh === "sold", "Chinese bid: lot labeled as the Chinese copy at the Chinese price: " + JSON.stringify(zt));
  await ap.screenshot({ path: path.join(OUT, "recog-app-zh-card.png") });
  await ap.setViewportSize({ width: 380, height: 800 }); await ap.waitForTimeout(200);
  await ap.evaluate(() => document.querySelector('#results .card[data-id="sv8-238"] .zhout').scrollIntoView({ block: "end" })); await ap.waitForTimeout(100);
  await ap.screenshot({ path: path.join(OUT, "recog-app-zh-card-380.png") });
  await ap.setViewportSize({ width: 660, height: 900 });
  await ap.fill("#q", "pikachu ex"); await ap.evaluate(() => window.scrollTo(0, 0)); await ap.waitForTimeout(1700); await lotEnd();
  // read now button and watcher status on the line
  await send({ type: "cardcomp-auto-watch", phase: "watching", why: "waiting for the card to hold still", mean: 9, peak: 60 }); await ap.waitForTimeout(150);
  ok(/waiting for the card to hold still/.test(await ap.textContent("#autoline")), "watcher status shown on the auto line");
  // read triggers: the big button, right-click anywhere (not in a text field), the mouse thumb button, the ` key
  const reads = async () => (await posted()).filter((m) => m.type === "cardcomp-auto-read").length;
  let n0 = await reads();
  const rbBox = await ap.evaluate(() => { const b = document.querySelector("#readbig"), q = document.querySelector("#q"); const r = b && b.getBoundingClientRect(), rq = q.getBoundingClientRect(); return b ? { w: Math.round(r.width), h: Math.round(r.height), qh: Math.round(rq.height), left: r.right <= rq.left + 1, disp: getComputedStyle(b).display } : null; });
  ok(rbBox && rbBox.disp === "flex" && rbBox.w >= 60 && Math.abs(rbBox.h - rbBox.qh) <= 4 && rbBox.left, `read button left of the search box, ${rbBox && rbBox.w}x${rbBox && rbBox.h} (search box ${rbBox && rbBox.qh} tall)`);
  await ap.click("#readbig"); await ap.waitForTimeout(120);
  ok((await reads()) === n0 + 1 && /reading/.test(await ap.textContent("#readbig")), "read button asks the extension for a read and shows 'reading'");
  await send({ type: "cardcomp-auto", key: Date.now(), capAt: Date.now(), n: 1, manual: true, read: { card_visible: false, name: "" }, model: "claude-sonnet-5-5", ms: 800 }); await ap.waitForTimeout(150);
  ok(/read/.test(await ap.textContent("#readbig")) && !/reading/.test(await ap.textContent("#readbig")), "button returns to 'read' when the reading comes back (even 'no card')");
  await ap.waitForTimeout(1600); n0 = await reads();
  await ap.click("#results", { button: "right", position: { x: 120, y: 60 } }); await ap.waitForTimeout(120);
  const ringed = await ap.evaluate(() => !!document.querySelector(".readring"));
  ok((await reads()) === n0 + 1 && ringed, "right-click in the results reads (ring under the pointer)");
  await send({ type: "cardcomp-auto-readack", ok: true }); await ap.waitForTimeout(1600); n0 = await reads();
  await ap.click("#q", { button: "right" }); await ap.waitForTimeout(120);
  ok((await reads()) === n0, "right-click in the search box keeps its normal menu (no read)");
  await ap.evaluate(() => { const o = { bubbles: true, button: 3, clientX: 200, clientY: 300 }; document.querySelector("#results").dispatchEvent(new MouseEvent("mousedown", o)); document.querySelector("#results").dispatchEvent(new MouseEvent("mouseup", o)); });
  await ap.waitForTimeout(120);
  ok((await reads()) === n0 + 1, "mouse thumb (back) button reads");
  await ap.waitForTimeout(1600); n0 = await reads();
  await ap.fill("#q", "pika"); await ap.focus("#q"); await ap.keyboard.press("Backquote"); await ap.waitForTimeout(120);
  ok((await reads()) === n0 + 1 && (await ap.evaluate(() => document.querySelector("#q").value)) === "pika", "` key reads, even while typing, and types nothing");
  await ap.screenshot({ path: path.join(OUT, "recog-readbutton.png") });
  await ap.fill("#q", "typing something"); await ap.waitForTimeout(100);
  await send({ type: "cardcomp-auto", key: Date.now(), capAt: Date.now(), n: 1, manual: true, read: { card_visible: true, name: "Carbink", number: "", total: "", language: "en", rarity: "Illustration Rare", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 900 });
  await ap.waitForTimeout(250);
  st = await ap.evaluate(() => ({ q: document.querySelector("#q").value, first: (document.querySelector("#results .card") || {}).dataset.id, line: document.querySelector("#autoline").textContent }));
  ok(st.q === "Carbink" && st.first === "me2pt5-242" && /read now/.test(st.line), "a read you asked for fills the search even if you were typing");
  // after a read you asked for, an automatic reading in the same lot does not replace your results (or close a card
  // you opened); it offers "show". Once the lot ends, the next reading fills again.
  await ap.click("#results .card .nm"); await ap.waitForTimeout(200);
  await send({ type: "cardcomp-auto", key: Date.now(), capAt: Date.now() + 5000, n: 1, pre: true, read: { card_visible: true, name: "Numel", number: "", total: "", language: "en", rarity: "Illustration Rare", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 900 });
  await ap.waitForTimeout(250);
  st = await ap.evaluate(() => ({ q: document.querySelector("#q").value, open: !!document.querySelector("#results .card.open"), show: !!document.querySelector("#autoshow") }));
  ok(st.q === "Carbink" && st.open && st.show, "after read now, an automatic reading in the same lot leaves your results and open card alone ('show' offered)");
  await lotEnd();
  await send({ type: "cardcomp-auto", key: Date.now(), capAt: Date.now() + 6000, n: 1, pre: true, read: { card_visible: true, name: "Numel", number: "", total: "", language: "en", rarity: "Illustration Rare", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 900 });
  await ap.waitForTimeout(250);
  ok((await ap.evaluate(() => document.querySelector("#q").value)) === "Numel", "after the lot ends, the next card's reading fills again");
  await send({ type: "cardcomp-auto-readack", ok: false, why: "no Whatnot tab" }); await ap.waitForTimeout(100);
  ok(/read now: no Whatnot tab/.test(await ap.textContent("#autoline")), "read now failure is shown");
  // picture match, CardComp side: a reading with many printings asks for the ranking; a clear winner moves up, marked
  // language misread: an English set number read as Japanese switches to English (awholes, Mega Eelektross ex 266/217)
  await lotEnd();
  const kE = Date.now() + 18000;
  await send({ type: "cardcomp-auto", key: kE, capAt: kE, n: 1, manual: true, read: { card_visible: true, name: "Mega Eelektross ex", number: "266", total: "217", language: "jp", rarity: "Special Illustration Rare", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 1500, short: 1080 });
  await ap.waitForTimeout(300);
  st = await ap.evaluate(() => ({ first: (document.querySelector("#results .card") || {}).dataset.id, lang: LANG, badge: (document.querySelector("#results .card .autobadge") || {}).textContent }));
  ok(st.first === "me2pt5-266" && st.lang === "en" && st.badge === "auto?", "read as Japanese but 266/217 is only English: English Ascended Heroes #266 first, marked auto? (" + JSON.stringify(st) + ")");
  // an extension older than 0.7 (state without a version): nothing asked, the line says to reload it
  await lotEnd(); await ap.evaluate(() => { window.__posted.length = 0; });
  const rdChar = (k) => ({ type: "cardcomp-auto", key: k, capAt: k, n: 1, manual: true, read: { card_visible: true, name: "Charizard", number: "", total: "", language: "en", rarity: "", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 1200 });
  await send(rdChar(Date.now() + 19000)); await ap.waitForTimeout(300);
  ok(!(await posted()).some((m) => m.type === "cardcomp-auto-img") && /needs extension 0\.7/.test(await ap.textContent("#autoline")), "picture match with an old extension: not asked, the line says to reload it");
  await send({ type: "cardcomp-auto-state", on: true, mode: "auto", model: "sonnet", hasKey: true, ver: "0.7.1" });
  await lotEnd(); await ap.evaluate(() => { window.__posted.length = 0; });
  const pk2 = Date.now() + 20000; await send(rdChar(pk2)); await ap.waitForTimeout(300);
  ok(/picture: matching/.test(await ap.textContent("#autoline")), "picture match pending: the line says it is matching");
  const ask = (await posted()).find((m) => m.type === "cardcomp-auto-img");
  ok(ask && ask.key === pk2 && ask.cands.length > 8 && ask.cands.every((c) => /^https:\/\/(tcgplayer-cdn\.tcgplayer\.com|images\.pokemontcg\.io)\//.test(c.u)), "picture match: a reading with several printings asks for the ranking (" + (ask ? ask.cands.length : 0) + " pictures)");
  const ackFor = (k, want, other, sure) => ({ type: "cardcomp-auto-img-ack", key: k, n: 1, ok: true, ranked: [{ id: want, s: 0.71 }, { id: other, s: sure ? 0.52 : 0.69 }], v: { top: want, s: 0.71, group: [want], next: other, ns: sure ? 0.52 : 0.69, sure }, pics: 20, ms: 180, box: true });
  const want = ask.cands[7].id;
  // as extension 0.7.0-0.7.1 delivered it: the reply's own n (candidate count) over the reading's n
  await send(Object.assign(ackFor(pk2, want, ask.cands[0].id, true), { n: ask.cands.length })); await ap.waitForTimeout(250);
  st = await ap.evaluate(() => { const c = document.querySelector("#results .card"); return { first: (c || {}).dataset.id, badge: (document.querySelector("#results .card .autobadge") || {}).textContent, line: document.querySelector("#autoline").textContent, blue: c && c.classList.contains("bypic") && getComputedStyle(c).borderTopColor === "rgb(109, 181, 255)" }; });
  ok(st.blue, "picture-only pick: blue border");
  ok(st.first === want && st.badge === "picture" && /picture: Charizard/.test(st.line) && /best guess Charizard/.test(st.line) && !/no match/.test(st.line), "picture match: clear winner listed first, marked 'picture' (" + st.line.replace(/\s+/g, " ").slice(-70) + ")");
  // pointer over the results: nothing moves, "show" is offered
  await lotEnd(); await ap.evaluate(() => { window.__posted.length = 0; });
  const pk3 = Date.now() + 21000; await send(rdChar(pk3)); await ap.waitForTimeout(300);
  const ask3 = (await posted()).find((m) => m.type === "cardcomp-auto-img"), want3 = ask3.cands[9].id;
  const before3 = await ap.evaluate(() => document.querySelector("#results .card").dataset.id);
  await ap.hover("#results .card >> nth=1"); await ap.waitForTimeout(50);
  await send(ackFor(pk3, want3, ask3.cands[0].id, true)); await ap.waitForTimeout(250);
  st = await ap.evaluate(() => ({ first: document.querySelector("#results .card").dataset.id, show: !!document.querySelector("#autoshow") }));
  ok(st.first === before3 && st.show, "picture match: pointer over the results, no reorder under it, 'show' offered");
  await ap.click("#autoshow"); await ap.waitForTimeout(200);
  ok(await ap.evaluate(() => document.querySelector("#results .card").dataset.id) === want3, "picture match: 'show' puts the picture's pick first");
  // unsure: sorted by likeness, nothing marked as the picture's pick
  await ap.mouse.move(5, 5); await lotEnd(); await ap.evaluate(() => { window.__posted.length = 0; });
  const pk4 = Date.now() + 22000; await send(rdChar(pk4)); await ap.waitForTimeout(300);
  const ask4 = (await posted()).find((m) => m.type === "cardcomp-auto-img");
  await send(ackFor(pk4, ask4.cands[5].id, ask4.cands[6].id, false)); await ap.waitForTimeout(250);
  st = await ap.evaluate(() => ({ first: document.querySelector("#results .card").dataset.id, badge: (document.querySelector("#results .card .autobadge") || {}).textContent || "", line: document.querySelector("#autoline").textContent }));
  ok(st.first === ask4.cands[5].id && st.badge !== "picture" && /picture unsure/.test(st.line), "picture match unsure: sorted by likeness, no 'picture' mark");
  // the picture agrees with the auto pick: green border, "auto + picture"; the auto pick alone stays gold
  await lotEnd(); await ap.evaluate(() => { window.__posted.length = 0; });
  const pk5 = Date.now() + 23000;
  await send({ type: "cardcomp-auto", key: pk5, capAt: pk5, n: 1, manual: true, read: { card_visible: true, name: "Numel", number: "", total: "", language: "en", rarity: "Illustration Rare", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 900 });
  await ap.waitForTimeout(300);
  const sug5 = ((await posted()).find((m) => m.type === "cardcomp-auto-match") || {}).suggestion, ask5 = (await posted()).find((m) => m.type === "cardcomp-auto-img");
  const gold = await ap.evaluate(() => { const c = document.querySelector("#results .card.autosug"); return c && getComputedStyle(c).borderTopColor; });
  await send({ type: "cardcomp-auto-img-ack", key: pk5, n: 1, ok: true, cands: 3, ranked: [{ id: sug5, s: 0.7 }], v: { top: sug5, s: 0.7, group: [sug5], next: null, ns: null, sure: true }, pics: 3, ms: 90, box: true });
  await ap.waitForTimeout(250);
  st = await ap.evaluate(() => { const c = document.querySelector("#results .card.autosug"); return { id: c && c.dataset.id, both: c && c.classList.contains("byboth"), color: c && getComputedStyle(c).borderTopColor, badge: c && (c.querySelector(".autobadge") || {}).textContent }; });
  ok(sug5 && ask5 && gold === "rgb(245, 179, 1)" && st.id === sug5 && st.both && st.color === "rgb(95, 214, 160)" && st.badge === "auto + picture", "auto pick alone: gold border; picture agrees: green border, 'auto + picture' (" + JSON.stringify(st) + ")");
  await ap.screenshot({ path: path.join(OUT, "recog-pic-both.png") });
  await ap.click('#automodes span[data-m="manual"]'); await ap.waitForTimeout(100);
  ok((await posted()).some((m) => m.type === "cardcomp-auto-config" && m.mode === "manual"), "mode switch posts 'manual' to the extension");
  await send({ type: "cardcomp-auto-state", on: true, mode: "manual", model: "sonnet", hasKey: true }); await ap.waitForTimeout(100);
  ok(/press read/.test(await ap.textContent("#autoline")) && await ap.evaluate(() => { const b = document.querySelector("#readbig"); return b && getComputedStyle(b).display !== "none"; }), "manual mode: read button stays, line says to press read");
  await ap.click('#automodes span[data-m="off"]'); await ap.waitForTimeout(100);
  ok((await posted()).some((m) => m.type === "cardcomp-auto-config" && m.mode === "off"), "mode switch posts 'off' to the extension");
  // dashboard (not part of the experiment): made-up lots, two sellers, a win without a card
  const dash = await ap.evaluate(() => {
    const t = Date.now() - 3600e3, mk = (o) => Object.assign({ startedAt: o.at - 20000, bids: 5 }, o);
    localStorage.setItem("cardcomp_lots", "[]");
    storeLotRows([
      mk({ seller: "sellerA", at: t, final: 21, me: true, ship: 0.78, placedMax: 22, card: { id: "sv8pt5-40", n: "Sylveon", cond: "NM", printing: "Master Ball Holofoil", condMarket: 30.51, label: "tap", myMax: 22 } }),
      mk({ seller: "sellerA", at: t + 60000, final: 40, me: false, card: { id: "sv8pt5-40", n: "Sylveon", cond: "NM", printing: "Master Ball Holofoil", condMarket: 30.51, label: "view" } }),
      mk({ seller: "sellerB", at: t + 120000, final: 5, me: true, ship: 1.2 }),
    ].map(lotRow));
    DASH.per = "7"; dashOpen(true);
    const d = document.querySelector("#dash"), txt = d.innerText;
    const out = { open: getComputedStyle(d).display === "block", hash: location.hash, won: /Won\s+2/.test(txt), unl: /1 without a card/.test(txt),
      sellers: d.querySelectorAll("tr[data-s]").length, worth: (() => { const v = CARDS.find((c) => c.id === "sv8pt5-40").px["Master Ball Holofoil"]; return new RegExp("Worth today\\s+\\$" + (v.m != null ? v.m : v.l).toFixed(2).replace(".", "\\.")).test(txt); })(), best: /Sylveon/.test(d.querySelector(".d2").innerText) };
    d.querySelector('tr[data-s="sellerB"]').click(); out.filtered = /sellerB ✕/.test(d.innerText) && /Won\s+1/.test(d.innerText);
    return out;
  });
  ok(dash.open && dash.hash === "#dash" && dash.won && dash.unl && dash.sellers === 2 && dash.worth && dash.best && dash.filtered, "dashboard: tiles, worth today at the bought printing, streamers, seller filter " + JSON.stringify(dash));
  await ap.keyboard.press("Escape"); await ap.waitForTimeout(100);
  ok(await ap.evaluate(() => getComputedStyle(document.querySelector("#dash")).display === "none" && location.hash === ""), "dashboard: Esc closes it");
  // a win without a card: "+ card" from the dashboard, search, open, tap the condition -> stats row and log edit
  await ap.evaluate(() => { window.__edits = []; window.addEventListener("message", (e) => { if (e.data && e.data.type === "cardcomp-log-edit") window.__edits.push(e.data); }); dashOpen(true); });
  await ap.waitForTimeout(150); await ap.click("#dash .dadd"); await ap.waitForTimeout(200);
  await ap.fill("#q", "sylveon 040/131"); await ap.press("#q", "Enter"); await ap.waitForTimeout(400);
  await ap.click('#results .card[data-id="sv8pt5-40"] .row'); await ap.waitForTimeout(500);
  await ap.click('#results .card[data-id="sv8pt5-40"] .pickrow button[data-pc="LP"]'); await ap.waitForTimeout(300);
  const fx = await ap.evaluate(() => ({ row: loadLots().find((r) => r.s === "sellerB"), ed: window.__edits[0], dash: DASH.on, bar: document.querySelector("#pickbar").innerText }));
  ok(fx.row && fx.row.n === "Sylveon" && fx.row.c === "LP" && fx.row.lab === "fixed" && fx.row.m > 0 && fx.ed && fx.ed.key.seller === "sellerB" && fx.ed.card.label === "fixed" && fx.dash && /Added Sylveon LP/.test(fx.bar),
    "win without a card: + card, search, open, tap LP -> stats row and log edit (" + (fx.row && fx.row.n + " " + fx.row.c + " $" + fx.row.m) + ")");
  // a card put on the wrong win: "✕ card" clears it (stats row and log), "change" starts pick mode naming the current card
  ap.once("dialog", (dl) => dl.accept());
  await ap.evaluate(() => { window.__edits = []; DASH.per = "7"; DASH.seller = ""; dashOpen(true); }); await ap.waitForTimeout(150);
  await ap.evaluate(() => { const b = [...document.querySelectorAll("#dash .dclr")].find((x) => (loadLots().find((r) => r.k === x.dataset.k) || {}).s === "sellerB"); b.click(); });
  await ap.waitForTimeout(300);
  const cl = await ap.evaluate(() => ({ row: loadLots().find((r) => r.s === "sellerB"), ed: window.__edits[0], noCard: /no card/.test(document.querySelector("#dash").innerText) }));
  ok(cl.row && !cl.row.n && !(cl.row.m > 0) && cl.ed && cl.ed.clear === true && cl.ed.card === null && cl.noCard, "✕ card: the win is back to 'no card' here and the log gets the removal");
  await ap.evaluate(() => { const b = [...document.querySelectorAll("#dash .dchg")].find((x) => (loadLots().find((r) => r.k === x.dataset.k) || {}).s === "sellerA"); b.click(); });
  await ap.waitForTimeout(200);
  ok(/Changing the card on your \$21 win \(now Sylveon\)/.test(await ap.textContent("#pickbar")), "change: pick mode names the card it replaces");
  await ap.click("#pickbar .pickx"); await ap.evaluate(() => dashOpen(false));
  // Chinese seller (Derek, 2026-10-30: domvault_card wins priced at the English market): flagged, its wins wait as unpriced,
  // then are repriced at the Chinese estimate and saved to the log
  const zs = await ap.evaluate(async () => {
    window.__edits = []; window.__zhOrig2 = window.zhLookup; WN_EXT = true;
    const now = Date.now();
    window.zhLookup = async (cands) => ({ ok: true, ids: cands.map((c) => c.id), checked: cands.length, errs: [], dbg: [], hits: [{ id: cands[0].id, pid: 1, p: 6 }],
      sold: [{ id: cands[0].id, pid: 1, p: 5, at: now - 864e5 }, { id: cands[0].id, pid: 1, p: 6, at: now - 2 * 864e5 }, { id: cands[0].id, pid: 1, p: 7, at: now - 3 * 864e5 }] });
    const fake = (e) => { if (e.data && e.data.type === "cardcomp-log-edit") setTimeout(() => window.postMessage({ type: "cardcomp-log-edit-ack", ok: true }, location.origin), 20); };
    window.addEventListener("message", fake);
    setZhSeller("sellerA", true);
    const before = viewLots().find((r) => r.s === "sellerA" && r.me);
    DASH.per = "7"; DASH.seller = "sellerA"; dashOpen(true);
    const waitTxt = document.querySelector("#dash").innerText;
    for (let i = 0; i < 40 && (ZH_RUN || !/repriced/.test(ZH_NOTE)); i++) await new Promise((r) => setTimeout(r, 100));
    const after = loadLots().find((r) => r.s === "sellerA" && r.me), txt = document.querySelector("#dash").innerText;
    window.removeEventListener("message", fake); window.zhLookup = window.__zhOrig2; setZhSeller("sellerA", false); dashOpen(false);
    return { wait: before.zhWait === 1 && before.m === 0, waitTxt: /waiting for a Chinese price/.test(waitTxt) || /repricing/.test(waitTxt), m: after.m, n: after.n, zh: after.zh, ed: window.__edits.find((x) => x.patch && x.patch.zh), note: ZH_NOTE, toggle: /中 Chinese seller ✓/.test(txt) };
  });
  ok(zs.wait && zs.waitTxt && zs.m === 5.67 && /^中 Sylveon/.test(zs.n) && zs.zh === 1 && zs.ed && zs.ed.patch.condMarket === 5.67 && zs.ed.patch.zh === "sold" && zs.toggle && /2 of 2 lots repriced/.test(zs.note),
    "Chinese seller: wins wait as unpriced, then repriced at the Chinese price ($" + zs.m + ") and saved to the log: " + zs.note);
  // buyers: 3 known-card wins at ~80% of market -> sharp; in the room and leading -> the strip says so
  const by = await ap.evaluate(() => {
    const t = Date.now() - 7200e3, rows = [0, 1, 2].map((i) => lotRow({ seller: "s9", startedAt: t + i * 60000 - 20000, at: t + i * 60000, final: 8, bids: 6, winner: "sharpie", me: false, card: { id: "sv8pt5-40", n: "Sylveon", cond: "NM", condMarket: 10, label: "view" } }));
    storeLotRows(rows); const b = buyerProfiles().get("sharpie"); return b && b.tags.join(",");
  });
  await send({ type: "cardcomp-lot-end", rec: { title: "#90", final: 2, bids: 2, startedAt: Date.now() - 20000, at: Date.now(), seller: "s9", room: { sharpie: { ago: 2 } }, leaders: [] } });
  await send({ type: "cardcomp-lot", title: "#91", cur: 3, bids: 2, timer: "00:10", lead: "sharpie", seller: "s9", ended: false, lotStart: Date.now() });
  await ap.waitForTimeout(200);
  const strip = await ap.evaluate(() => document.querySelector("#lotstrip").innerText.replace(/\s+/g, " ")), stripTip = await ap.evaluate(() => document.querySelector("#lotstrip .lsA").title);
  ok(by === "sharp" && /sharp buyer leads: sharpie/.test(strip) && !/here:/.test(strip) && /in the room: .*sharpie/.test(stripTip), "buyers: 3 wins at 80% of market tag 'sharp'; in the room and leading, the strip says so (" + strip.slice(0, 80) + ")");
  await send({ type: "cardcomp-lot-end", rec: { title: "#91", final: 3, bids: 2, startedAt: Date.now() - 20000, at: Date.now(), seller: "s9", room: {} } }); await ap.waitForTimeout(2800);
  // dashboard daily charts: lots on two days -> spent / net / running net charts and the "where lots sell" strip
  const dch = await ap.evaluate(() => {
    const d1 = Date.now() - 2 * 86400000, d2 = Date.now() - 86400000, mk = (o) => lotRow(Object.assign({ startedAt: o.at - 20000, bids: 3, seller: "sD" }, o));
    storeLotRows([mk({ at: d1, final: 5, me: true, card: { id: "sv8pt5-40", n: "Sylveon", cond: "NM", condMarket: 10, label: "tap" } }),
      mk({ at: d2, final: 9, me: true, card: { id: "sv8pt5-40", n: "Sylveon", cond: "NM", condMarket: 8, label: "tap" } })]);
    DASH.per = "7"; DASH.seller = "sD"; dashOpen(true);
    const svgs = document.querySelectorAll("#ddaily svg").length, strip = !!document.querySelector("#dstrip svg"), cols = document.querySelectorAll("#ddaily svg")[1].querySelectorAll("path").length;
    const hit = document.querySelectorAll("#ddaily .dhit"); hit[hit.length - 1].dispatchEvent(new PointerEvent("pointerenter"));
    const tip = document.querySelector("#ddaily .dtip").textContent;
    DASH.seller = ""; dashOpen(false); localStorage.setItem("cardcomp_lots", JSON.stringify(loadLots().filter((r) => r.s !== "sD")));
    return { svgs, strip, cols, tip };
  });
  ok(dch.svgs === 3 && dch.strip && dch.cols === 2 && /running net/.test(dch.tip), "dashboard: daily spent / net / running net charts and the where-lots-sell strip (" + dch.tip.replace(/\s+/g, " ").slice(0, 60) + ")");
  // stats audit 2026-10-31: likely another printing, stale "this stream", worth today, rival, left on table, one net
  // (after coupons and shipping), calendar days, junk buyer names, parse once, failed log days
  const au = await ap.evaluate(async () => {
    const keep = localStorage.getItem("cardcomp_lots"), o = {}, now = Date.now(), d0 = new Date(), mid = (n) => new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - n).getTime();
    const card = (x) => Object.assign({ id: "sv8pt5-40", n: "Sylveon", cond: "NM", printing: "Master Ball Holofoil", label: "tap" }, x);
    const mk = (x) => lotRow(Object.assign({ startedAt: x.at - 20000, bids: 4, seller: "sAud" }, x));
    localStorage.setItem("cardcomp_lots", "[]");
    const t = now - 20 * 60000;
    storeLotRows([
      mk({ at: t, final: 10, me: true, ship: 2, card: card({ condMarket: 20, market: 40, myMax: 14 }) }),               // real win
      mk({ at: t + 60000, final: 26, me: true, ship: 0, card: card({ n: "Vaporeon ex", condMarket: 315, market: 315, label: "view" }) }),   // 8% of market: another printing
      mk({ at: t + 120000, final: 12, me: false, winner: "rivalx", placedMax: 14, card: card({ condMarket: 20, market: 40 }) }),   // under your max, lost
      mk({ at: t + 180000, final: 5, me: false, winner: "rivalx", placedMax: 14, card: card({ condMarket: 20, market: 40 }) }),    // 25% of market: not left on table
      mk({ at: t + 240000, final: 9, me: false, winner: "I", card: card({ condMarket: 20, market: 40 }) }),
    ]);
    const L = loadLots(), win = L.find((r) => r.f === 10), vap = L.find((r) => r.f === 26), ship = shipOf(win), np = win.np;
    o.parse = (() => { let n = 0; const P = JSON.parse; JSON.parse = function () { n++; return P.apply(this, arguments); }; try { for (let i = 0; i < 50; i++) { loadLots(); shipOf(win); shipOfBuyer(L[2]); } } finally { JSON.parse = P; } return n; })();
    o.same = loadLots() === loadLots();
    o.likely = likelyOther(vap) && !likelyOther(win);
    // a tapped win far under market is a steal, not another printing (savage4cards 2026-11-08: $1 Zekrom on a $14 market);
    // the same lot won by someone else, or a win you only opened, still is
    const steal = (x) => lotRow(Object.assign({ startedAt: t - 20000, at: t, bids: 1, seller: "sSteal", final: 1 }, x));
    o.steal = !likelyOther(steal({ me: true, card: card({ condMarket: 14, market: 14 }) })) && !likelyOther(steal({ me: true, card: card({ condMarket: 14, market: 14, label: "fixed" }) }))
      && likelyOther(steal({ me: false, winner: "rivalx", card: card({ condMarket: 14, market: 14 }) })) && likelyOther(steal({ me: true, card: card({ condMarket: 14, market: 14, label: "view" }) }));
    const H = haul(streamRows("sAud")), S = dashSum(L), St = lotStats("sAud", "stream");
    o.haul = H.n === 2 && H.off === 1 && Math.abs(H.net - (np - 10 - ship)) < 0.01 && Math.abs(H.margin - (np - 10 - ship) / (10 + ship)) < 0.001;
    o.dash = S.off.length === 1 && S.priced.length === 1 && Math.abs(S.net - (np - 10 - ship)) < 0.01 && S.spent === 36;
    o.sheet = St.off.length === 1 && Math.abs(St.winNet - (np - 10 - ship)) < 0.01 && St.under.length === 1 && St.above.length === 0;
    const lh = document.createElement("div"); lh.innerHTML = leaderHTML(L); const you = [...lh.querySelectorAll("tbody tr")].find((r) => /you/.test(r.innerText));
    o.lead = !!you && /1\/2/.test(you.innerText) && ![...lh.querySelectorAll("tbody td")].some((td) => td.innerText.trim() === "I");
    BUYERS = null; const B = buyerProfiles(); o.buyers = !B.has("I") && B.get("rivalx").beat === 0;   // under your max both times: never beat you
    // worth today: price then x NM move (NM then 40, NM now = catalog), not NM x tier today
    const nmNow = bestMarket(BY_ID.get("sv8pt5-40")); o.worth = Math.abs(dashNow(win) - 20 * nmNow / 40) < 0.01;
    // the dashboard names the left-out win and tags it
    DASH.per = "7"; DASH.seller = "sAud"; dashOpen(true); const tx = document.querySelector("#dash").innerText;
    o.dashTxt = /1 win left out of net: under 40% of market, likely another printing/.test(tx) && /likely another printing/.test(tx) && !/After shipping/.test(tx);
    // calendar days: 7 days starts at local midnight 6 days ago
    storeLotRows([mk({ seller: "sCal", at: mid(6) + 60000, final: 3, me: true }), mk({ seller: "sCal", at: mid(6) - 60000, final: 4, me: true })]);
    DASH.seller = "sCal"; o.cal = dashData().rows.length === 1; DASH.seller = ""; dashOpen(false);
    // stale stream: the seller's newest lot is 2 h old -> "this stream" is empty
    storeLotRows([mk({ seller: "sOld", at: now - 7200e3, final: 3, me: true })]);
    const So = lotStats("sOld", "stream"); o.stale = So.rows.length === 0 && So.idle > 0 && haul(streamRows("sOld")).n === 0 && lotStats("sOld", "all").rows.length === 1;
    // removeLot resets buyer profiles (cached 60 s): rivalx drops from 2 wins to 1 at once
    const w0 = buyerProfiles().get("rivalx").wins; removeLot(L.find((r) => r.f === 12).at); o.reset = w0 === 2 && buyerProfiles().get("rivalx").wins === 1;
    // log read with failed day files: this browser's rows on those UTC days (+/- 1) stay, others are replaced by the log
    localStorage.setItem("cardcomp_lots", "[]"); clearTimeout(RESYNC_T); LOTS_SINCE = 0;   // a full read, not a pending 2-day refresh
    const day = (n) => new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate() - n, 12)).getTime();
    storeLotRows([mk({ seller: "sF", at: day(10), final: 7, me: true }), mk({ seller: "sF", at: day(20), final: 8, me: true })]);
    const ack = (failed) => new Promise((res) => { window.postMessage(Object.assign({ type: "cardcomp-log-read-ack", ok: true, rows: [{ seller: "sF", startedAt: day(3) - 20000, at: day(3), final: 9, me: true }] }, failed ? { failed } : {}), location.origin); setTimeout(res, 150); });
    await ack([new Date(day(9)).toISOString().slice(0, 10)]);
    o.failed = loadLots().map((r) => r.f).sort().join(",");
    await ack(null);
    o.noFailed = loadLots().map((r) => r.f).sort().join(",");
    localStorage.setItem("cardcomp_lots", keep);
    return o;
  });
  ok(au.parse <= 1 && au.same, "stats: lots parsed once per stored version (" + au.parse + " parses for 150 calls)");
  ok(au.steal, "stats: a tapped $1 win on a $14 card counts in net (a steal); opened-only and others' lots keep the 40% rule");
  ok(au.likely && au.haul && au.dash && au.sheet && au.lead && au.dashTxt, "stats: a win under 40% of market is spent only, not net / margin; nets after coupons and shipping " + JSON.stringify(au));
  ok(au.buyers && au.worth && au.cal && au.stale && au.reset, "stats: no rival without a beaten max, no 'I' buyer, worth today by NM move, 7 days from midnight, stale stream empty, removeLot resets buyers");
  ok(au.failed === "7,9" && au.noFailed === "9", "log read: rows on failed day files kept (" + au.failed + "), replaced without failed (" + au.noFailed + ")");
  // sourcing time (2026-11-06): lots on screen, gaps under 10 min joined, only within 2 min of your action (a scan counts); phone + desktop copies keep the latest action
  const src = await ap.evaluate(() => {
    const keep = localStorage.getItem("cardcomp_lots"), T0 = Date.now() - 6 * 3600e3, M = 60000, rows = [];
    for (let i = 0; i < 60; i++) rows.push(lotRow({ seller: "sT", startedAt: T0 + i * M - 20000, at: T0 + i * M, final: 3, winner: "bob", title: "lot " + i, card: i === 5 ? { id: "x", n: "X", tapAt: T0 + 5 * M } : null }));
    rows.push(lotRow({ seller: "sT", startedAt: T0 + 67 * M - 20000, at: T0 + 67 * M, final: 4, me: true, winner: "me" }));   // 8 min gap: same sitting, a win
    rows.push(lotRow({ seller: "sT", startedAt: T0 + 107 * M - 20000, at: T0 + 107 * M, final: 4, iLed: true, winner: "bob" }));   // 40 min gap: a new sitting
    const S = sourcing(rows), mins = (x) => Math.round(x / M * 10) / 10;
    const o = { ms: mins(S.ms), raw: mins(S.raw), sittings: S.sittings, hr: perHr(10, 30 * M), short: perHr(10, 10 * M) };
    const old = Object.assign({}, rows[30]); delete old.ac; o.oldRow = mins(sourcing([old]).ms);
    const scan = lotRow({ seller: "sT", startedAt: T0 + 30 * M - 20000, at: T0 + 30 * M, final: 3, winner: "bob", recog: { manual: true, at: T0 + 30 * M - 30000 } });
    o.scan = Math.round((mins(sourcing(rows.concat([scan])).ms) - mins(S.ms)) * 10) / 10;   // a scan mid-way through the idle stretch adds its 4 min window   // stored before the action time: counts
    localStorage.setItem("cardcomp_lots", "[]");
    const d = lotRow({ seller: "sM", title: "t1", startedAt: T0 - 30000, at: T0, final: 5, winner: "bob", card: { id: "x", n: "X", viewAt: T0 - 40000 } });
    const ph = Object.assign(lotRow({ seller: "sM", title: "t1", startedAt: T0 - 25000, at: T0 + 3000, final: 5, winner: "bob", hist: [{ t: 20, u: "me", a: 5 }] }), { src: "phone" });
    storeLotRows([d]); storeLotRows([ph]); const L = loadLots();
    o.merged = L.length === 1 && L[0].ac === T0 - 25000 + 20000 && L[0].st === T0 - 30000;
    localStorage.setItem("cardcomp_lots", keep);
    return o;
  });
  ok(src.ms === 6.3 && src.scan === 4 && src.raw === 67.7 && src.sittings === 2 && src.hr === 20 && src.short === null && src.oldRow > 0 && src.merged, "sourcing time: idle stretch left out, a scan counts, 8 min gap joined, 40 min gap splits, phone lead kept " + JSON.stringify(src));
  // wide window with stats open: the cart bar sits in the app column, not under the stats panel
  const cartPos = await ap.evaluate(async () => { addToCart({ id: "sv8pt5-40", n: "Sylveon", s: "Prismatic Evolutions", printing: "Holofoil", market: 5, cond: "NM", y: 2025, lang: "en", game: "pkmn", r: "Rare" }); LOTSTATS_OPEN = true; paintLotStats(); return 1; });
  await ap.setViewportSize({ width: 1180, height: 900 }); await ap.waitForTimeout(200);
  const cp = await ap.evaluate(() => ({ cart: document.querySelector("#cart").getBoundingClientRect().right, stats: document.querySelector("#lotstats").getBoundingClientRect().left }));
  ok(cartPos && cp.cart <= cp.stats, "wide window: cart bar ends at " + Math.round(cp.cart) + " px, stats panel starts at " + Math.round(cp.stats) + " px");
  await ap.evaluate(() => { LOTSTATS_OPEN = false; paintLotStats(); CART.length = 0; try { renderCart(); } catch (_) {} }); await ap.setViewportSize({ width: 660, height: 900 });
  ok(ap.errors.length === 0, "no page errors (" + (ap.errors[0] || "") + ")");
  console.log("  app screenshot: " + path.join(OUT, "recog-app-auto.png"));
  // ---------- 6b. One Piece ----------
  console.log("6b. One Piece: the game goes to the reader, the code finds the card, the picture picks the printing");
  {
    await lotEnd(); await ap.evaluate(() => { window.__posted.length = 0; });
    await send({ type: "cardcomp-auto-state", on: true, mode: "manual", model: "sonnet", hasKey: true, ver: "0.9.25" });
    await ap.evaluate(() => setGame("onepiece")); await ap.waitForTimeout(200);
    ok((await posted()).some((m) => m.type === "cardcomp-auto-config" && m.game === "onepiece"), "switching to One Piece tells the extension, so the reader uses the One Piece prompt");
    const R = await ap.evaluate(() => { const p = CARDS.filter((c) => c.game === "onepiece" && c.num === "OP18-031"), by = {}; p.forEach((c) => { by[opClass(c)] = c.id; });
      const solo = (pred) => CARDS.find((c) => c.game === "onepiece" && /^OP\d\d-\d{3}$/.test(c.num) && pred(c) && CARDS.filter((x) => x.game === "onepiece" && x.num === c.num).length === 1);
      const one = solo((c) => opClass(c) === "standard"), alt = solo((c) => opClass(c) === "alternate art");
      return { n: p.length, manga: by.manga, alt: by["alternate art"], std: by.standard, one: one && { id: one.id, n: one.n, num: one.num }, altOnly: alt && { id: alt.id, n: alt.n, num: alt.num } }; });
    const opRead = (k, name, num, art) => ({ type: "cardcomp-auto", key: k, capAt: k, n: 1, manual: true, read: { card_visible: true, name, number: num, total: "", language: "en", rarity: "SR", art, stamp: "", game: "onepiece", confidence: 0.9 }, model: "claude-sonnet-5-5", ms: 1300 });
    const k1 = Date.now() + 40000; await send(opRead(k1, "Nico Robin", "OP18-031", "manga")); await ap.waitForTimeout(400);
    st = await ap.evaluate(() => ({ ids: [...document.querySelectorAll("#results .card")].map((c) => c.dataset.id), line: document.querySelector("#autoline").textContent.replace(/\s+/g, " ") }));
    ok(R.n === 3 && st.ids.length === 3 && st.ids[0] === R.manga, "Nico Robin OP18-031, art read manga: its 3 printings listed, the manga first (" + st.ids.join(", ") + ")");
    ok(/3 printings share OP18-031: the picture picks/.test(st.line) && !/✓/.test(st.line), "never sure from the code alone when printings share it: " + st.line.slice(0, 120));
    const a1 = (await posted()).find((m) => m.type === "cardcomp-auto-img" && m.key === k1);
    ok(a1 && a1.cands.length === 3 && a1.cands.every((c) => /^https:\/\/tcgplayer-cdn\.tcgplayer\.com\/product\/\d+_200w\.jpg$/.test(c.u)), "the picture match is asked with the 3 printings' TCGplayer photos");
    await send({ type: "cardcomp-auto-img-ack", key: k1, n: 1, ok: true, ranked: [{ id: R.alt, s: 0.74 }, { id: R.manga, s: 0.41 }, { id: R.std, s: 0.38 }], v: { top: R.alt, s: 0.74, group: [R.alt], next: R.manga, ns: 0.41, sure: true }, pics: 3, ms: 90, box: true });
    await ap.waitForTimeout(250);
    st = await ap.evaluate(() => ({ first: document.querySelector("#results .card").dataset.id, badge: (document.querySelector("#results .card .autobadge") || {}).textContent, line: document.querySelector("#autoline").textContent.replace(/\s+/g, " ") }));
    ok(st.first === R.alt && st.badge === "picture", "a sure picture of the alternate art wins over the art read (kind 'code' lets it): " + st.line.slice(-60));
    await lotEnd(); await ap.evaluate(() => { window.__posted.length = 0; });
    const k2 = Date.now() + 41000; await send(opRead(k2, R.one.n.replace(/\s+\d{3}\b.*$/, ""), R.one.num.replace("-0", "-"), "standard")); await ap.waitForTimeout(400);
    st = await ap.evaluate(() => ({ first: (document.querySelector("#results .card") || {}).dataset && document.querySelector("#results .card").dataset.id, line: document.querySelector("#autoline").textContent.replace(/\s+/g, " ") }));
    ok(st.first === R.one.id && /✓/.test(st.line) && !(await posted()).some((m) => m.type === "cardcomp-auto-img" && m.key === k2), "a code with one card (" + R.one.num + ", read without the zero) is a sure pick, no picture match: " + st.line.slice(0, 90));
    // OP18-021 kind of code: only the alternate art is in the catalog (the regular is under the floor). Read as the regular
    // art: nothing suggested, the line says why. Read with no art: a best guess, never sure, with the same warning.
    await lotEnd();
    const k3 = Date.now() + 42000; await send(opRead(k3, R.altOnly.n.replace(/\s+\d{3}\b.*$/, "").replace(/\s+Alternate Art.*$/, ""), R.altOnly.num, "standard")); await ap.waitForTimeout(400);
    st = await ap.evaluate(() => ({ marked: !!document.querySelector("#results .card.autosug"), line: document.querySelector("#autoline").textContent.replace(/\s+/g, " ") }));
    ok(!st.marked && /regular .* is not in the catalog/.test(st.line), "only the alternate art of " + R.altOnly.num + " is in the catalog, the regular art read: nothing marked, the line says the regular is not listed (" + st.line.slice(-90) + ")");
    await lotEnd();
    const k4 = Date.now() + 43000; await send(opRead(k4, R.altOnly.n.replace(/\s+\d{3}\b.*$/, "").replace(/\s+Alternate Art.*$/, ""), R.altOnly.num, "unknown")); await ap.waitForTimeout(400);
    st = await ap.evaluate(() => ({ line: document.querySelector("#autoline").textContent.replace(/\s+/g, " ") }));
    ok(/best guess/.test(st.line) && !/✓/.test(st.line) && /check the art/.test(st.line), "same code, art not read: a best guess, never sure, 'check the art' (" + st.line.slice(-80) + ")");
    await ap.evaluate(() => setGame("pkmn")); await lotEnd();
    ok((await posted()).some((m) => m.type === "cardcomp-auto-config" && m.game === "pkmn"), "back to Pokemon: the extension is told");
  }
  await ap.close();

  // ---------- 7. extension log store (store.js) against a fake GitHub contents API, and the lot reader (whatnot.js) on a
  // mock Whatnot page: queue survives a worker stop, no token keeps rows, prune / read / edit report what failed, an edit
  // reaches the other device's copy of a lot, chat and giveaway text never end a lot, an orphaned script says so.
  console.log("7. extension log store + lot reader");
  {
    const vm = require("vm");
    const gh = { files: {}, n: 0, failGet: new Set(), failPut: new Set(), conflict: new Set(), calls: [] };
    const resp = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body, text: async () => JSON.stringify(body) });
    const fakeFetch = async (url, o) => {
      o = o || {}; const method = o.method || "GET", name = decodeURIComponent(/\/contents\/([^?]*)/.exec(String(url))[1]);
      gh.calls.push(method + " " + name);
      if (method === "GET" && name === "") return resp(200, Object.keys(gh.files).map((n) => ({ name: n })));
      if (method === "GET") { if (gh.failGet.has(name)) return resp(500, {}); const f = gh.files[name]; return f ? resp(200, { sha: f.sha, size: f.text.length, content: Buffer.from(f.text).toString("base64") }) : resp(404, {}); }
      const body = JSON.parse(o.body), f = gh.files[name];
      if (gh.conflict.has(name)) { gh.conflict.delete(name); if (f) f.sha = "moved" + (++gh.n); return resp(409, {}); }   // another write landed first
      if (gh.failPut.has(name)) return resp(500, {});
      if (f && body.sha !== f.sha) return resp(409, {});
      if (method === "DELETE") { delete gh.files[name]; return resp(200, {}); }
      gh.files[name] = { sha: "s" + (++gh.n), text: Buffer.from(body.content, "base64").toString("utf8") }; return resp(200, {});
    };
    const put = (name, rows) => { gh.files[name] = { sha: "s" + (++gh.n), text: JSON.stringify(rows) }; };
    const rowsOf = (name) => (gh.files[name] ? JSON.parse(gh.files[name].text) : null);
    const disk = {}, auth = { tok: "" };   // chrome.storage.local, kept across "worker restarts"
    const worker = (phone) => {   // a fresh service worker: store.js loaded again, same storage
      const ctx = vm.createContext({ console: { warn() {}, log() {} }, fetch: fakeFetch, setTimeout: () => 0, clearTimeout() {}, btoa, atob, unescape, escape, encodeURIComponent, decodeURIComponent, Date, JSON, Math, Promise, Object, Array, Set, Map, Error,
        chrome: { runtime: { lastError: null }, storage: { local: {
          get: (k, cb) => { const o = {}; [].concat(k).forEach((x) => { if (x === "ghToken") o.ghToken = auth.tok; else if (x in disk) o[x] = JSON.parse(JSON.stringify(disk[x])); }); Promise.resolve().then(() => cb(o)); },
          set: (obj, cb) => { if (phone) return; for (const x in obj) disk[x] = JSON.parse(JSON.stringify(obj[x])); if (cb) Promise.resolve().then(cb); } } } } });
      vm.runInContext(fs.readFileSync(path.join(ROOT, "extension/store.js"), "utf8") + "\n;this.S = { queueLog, flushLog, readLog, editLog, pruneLog, mergeRows, restoreLog, saveLog, pend: () => pendingLog, rooms: () => pendingRoom };", ctx);
      return ctx.S;
    };
    const today = new Date().toISOString().slice(0, 10), todayF = "log-" + today + ".json", stored = () => (disk.cardcomp_pendingLog || []).length;
    const T0 = Date.UTC(2026, 9, 30, 12, 0, 0), F30 = "log-2026-10-30.json", F29 = "log-2026-10-29.json";
    const lotA = (o) => Object.assign({ v: 3, title: "#7", final: 5, bids: 3, winner: "me", me: true, seller: "sellr", startedAt: T0 - 20000, at: T0 }, o);

    // 2. queue survives the worker stopping; no token keeps rows; a failed write keeps them stored
    let S = worker(); await S.restoreLog();
    S.queueLog(lotA({ startedAt: 1, at: Date.now() - 5000, title: "#1" })); await S.saveLog();
    await S.flushLog();
    ok(stored() === 1 && S.pend().length === 1 && !gh.calls.some((c) => c.startsWith("PUT")), "log queue: no token keeps the row (memory + chrome.storage), nothing dropped");
    auth.tok = "t0k"; S = worker(); await S.restoreLog(); await new Promise((r) => setImmediate(r));
    ok(S.pend().length === 1, "log queue: a new worker restores the stored row");
    gh.failPut.add(todayF); await S.flushLog();
    ok(stored() === 1 && !gh.files[todayF], "log queue: a failed GitHub write keeps the row stored");
    gh.failPut.clear(); S = worker(); await S.restoreLog(); await S.flushLog();
    ok(stored() === 0 && (rowsOf(todayF) || []).length === 1, "log queue: written after the restart, storage emptied");
    delete gh.files[todayF];

    // 2b. the room list (2027-01-01: ~90% of the day file, uploaded again with every save) goes to files of its own
    { const roomFs = () => Object.keys(gh.files).filter((n) => /^room\/\d{4}-\d\d-\d\d\/\d{9}\.json$/.test(n)), inRooms = () => roomFs().flatMap((n) => rowsOf(n)), rst = () => disk.cardcomp_pendingRoom || [];
      const R = (i) => ({ ["buyer" + i]: { leads: i, joins: 1, chats: 2, min: 9, ago: 1 } }), lot = (i, o) => lotA(Object.assign({ startedAt: i, at: 1000 + i, title: "#r" + i, room: R(i) }, o)), tick = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
      S = worker(); await S.restoreLog(); S.queueLog(lot(1)); S.queueLog(lot(1)); S.queueLog(lot(2, { room: {} })); await S.saveLog(); await tick();
      await S.flushLog();
      const day = rowsOf(todayF);
      ok(day.length === 2 && day.every((r) => !("room" in r)) && day[0].final === 5 && day[0].winner === "me" && !roomFs().length && rst().length === 1, "room list: left out of the day file, everything else kept, waiting in storage once a lot");
      S = worker(); await S.restoreLog(); await tick(); S.queueLog(lot(3)); await S.saveLog(); await tick();
      disk.cardcomp_pendingRoom.forEach((r) => { r.q -= 11 * 60000; }); S = worker(); await S.restoreLog(); await tick();
      gh.failPut.add("x"); const real = gh.failPut.has; gh.failPut.has = (n) => /^room\//.test(n) || real.call(gh.failPut, n);   // GitHub refuses room files only
      await S.flushLog();
      ok(rowsOf(todayF).length === 3 && !roomFs().length && rst().length === 2, "room list: a refused room file never holds back a lot, and its rows stay stored");
      gh.failPut.has = real; gh.failPut.clear(); await S.flushLog(); await tick();
      const w = inRooms();
      ok(roomFs().length === 1 && w.length === 2 && JSON.stringify(w.map((r) => [r.seller, r.startedAt, r.at, r.room])) === JSON.stringify([1, 3].map((i) => ["sellr", i, 1000 + i, R(i)])) && !("q" in w[0]) && !rst().length, "room list: after 10 minutes one file holds every lot's list with the lot's key, nothing lost over a worker restart, even with no new lot");
      disk.cardcomp_pendingLog = [lot(4)]; S = worker(); await S.restoreLog(); await S.flushLog();
      ok(rowsOf(todayF).length === 4 && !("room" in rowsOf(todayF)[3]) && S.rooms().length === 1, "room list: a row an older version left in the queue is split too");
      put(todayF, [lot(7)]); S.queueLog(lot(8)); await S.flushLog();
      ok(rowsOf(todayF).find((r) => r.startedAt === 7).room.buyer7.leads === 7, "room list: a row already in the day file keeps its list");
      await S.pruneLog(0); await tick(); ok(!S.rooms().length && !rst().length, "room list: cleared lots take their waiting lists with them");
      S = worker(true); S.queueLog(lot(5)); await S.flushLog(); ok(inRooms().some((r) => r.startedAt === 5), "room list: the phone (nothing stored over a close) sends it with the same save");
      for (const n of Object.keys(gh.files)) delete gh.files[n]; for (const k in disk) delete disk[k]; }

    // 5. readLog: a day that cannot be read is named, the rest still comes back
    put(F29, [lotA({ at: T0 - 864e5, startedAt: T0 - 864e5 - 9000, title: "#2" })]); put(F30, [lotA()]);
    gh.failGet.add(F30);
    let rl = await S.readLog(T0 - 2 * 864e5);
    ok(rl.ok === true && JSON.stringify(rl.failed) === '["2026-10-30"]' && rl.rows.length === 1, "readLog: unreadable day reported as failed: [\"2026-10-30\"], other days still read");
    gh.failGet.add(F29); rl = await S.readLog(T0 - 2 * 864e5);
    ok(rl.ok === false && rl.failed.length === 2, "readLog: nothing readable -> ok:false (the app keeps its rows)");
    gh.failGet.clear();
    // the purchases export's windows (2026-12-15: the whole log was 108 MB, over Chrome's 64 MB message limit)
    put(F29, [lotA({ at: T0 - 864e5, startedAt: T0 - 864e5 - 9000, title: "#2", card: { id: "c1", label: "tap" }, room: { a: { leads: 1, joins: 1, min: 3 } }, recog: { manual: true, at: 5, read: { n: "x" }, pic: [1, 2], sug: { id: "c1", n: "Card", r: "R" } } })]);
    rl = await S.readLog(T0 - 2 * 864e5, T0 - 1000, "q1");
    ok(rl.ok && rl.req === "q1" && rl.first === "2026-10-29" && rl.rows.length === 1 && rl.rows[0].title === "#2", "readLog window: until leaves later lots out, req and the oldest day file come back");
    ok(!("room" in rl.rows[0]) && rl.rows[0].recog.manual === true && rl.rows[0].recog.sug.id === "c1" && !rl.rows[0].recog.pic && rl.rows[0].final === 5, "readLog: rows come without the room list and the reading's detail, the rest intact");
    ok((await S.readLog(T0 - 1000)).first === "2026-10-29", "readLog: first is the oldest day file even when since is later");
    put(F29, [lotA({ at: T0 - 864e5, startedAt: T0 - 864e5 - 9000, title: "#3", recog: { manual: true, at: 5, read: { name: "Mew", set: "Fossil", number: "8", raw: "x".repeat(500) }, ids: ["a", "b", "c", "d", "e", "f", "g", "h", "i"], pic: { top: "a", s: 0.5, sure: true, group: ["a", "b"], all: [1, 2, 3] }, sug: { id: "a", n: "Mew" } } })]);   // a win with no card: the confirm-wins queue needs its scan
    rl = await S.readLog(T0 - 2 * 864e5, T0 - 1000);
    { const g = rl.rows[0].recog; ok(g.read.name === "Mew" && !g.read.raw && g.ids.length === 8 && g.pic.top === "a" && g.pic.sure === true && !g.pic.all, "readLog: an unconfirmed win keeps a trimmed scan (read, 8 ids, picture top) for the confirm-wins queue"); }

    // 4. pruneLog: retries a sha conflict, reports a file it could not write
    put(F29, [lotA({ at: T0 - 864e5, startedAt: T0 - 864e5 - 9000, title: "#2" }), lotA({ at: T0 - 864e5 + 60000, startedAt: T0 - 864e5, title: "#3" })]);
    put(F30, [lotA(), lotA({ at: T0 + 60000, startedAt: T0 + 40000, title: "#8" })]);
    gh.conflict.add(F29); gh.failPut.add(F30);
    let pr = await S.pruneLog(T0 - 864e5 + 30000);
    ok(pr.ok === false && pr.removed === 1 && pr.files === 1 && pr.failed.length === 1 && /log-2026-10-30\.json: GitHub (PUT|DELETE) 500/.test(pr.failed[0]) && rowsOf(F29).length === 1 && rowsOf(F30).length === 2,
      "pruneLog: a sha conflict is re-read and retried (1 removed), a failed write is reported, not counted (" + (pr.why || "") + ")");
    gh.failPut.clear();

    // 6. the other device's copy: one lot logged by desktop (F30) and phone (F30, 40 s later)
    const desk = lotA({ card: { id: "x1", n: "Ralts", label: "tap", cond: "NM" } }), phone = lotA({ src: "phone", startedAt: T0 + 20000, at: T0 + 40000, card: { id: "x1", n: "Ralts", label: "tap", cond: "NM" } });
    const keyD = { seller: desk.seller, startedAt: desk.startedAt, at: desk.at };
    put(F30, [desk, phone, lotA({ at: T0 + 300000, startedAt: T0 + 280000, title: "#9", final: 2, winner: "zed" })]);
    let ed = await S.editLog(keyD, null, true);
    const both = () => rowsOf(F30).filter((r) => r.title === "#7");
    ok(ed.ok && both().every((r) => r.card === null && r.cardCleared), "editLog clear: both devices' rows lose the card (" + JSON.stringify(ed) + ")");
    let m = S.mergeRows(rowsOf(F30).concat([lotA({ src: "phone", startedAt: T0 + 21000, at: T0 + 41000, card: { id: "x1", n: "Ralts", label: "tap" }, bidsSent: [{ bid: 5 }] })]));
    ok(m.filter((r) => r.title === "#7").length === 1 && m.find((r) => r.title === "#7").card === null, "a late phone copy with a tapped card does not refill a cleared card");
    ed = await S.editLog(keyD, { id: "x2", n: "Kirlia", cond: "LP" });
    ok(ed.ok && both().every((r) => r.card && r.card.n === "Kirlia" && r.card.label === "fixed" && !r.cardCleared), "editLog card: both rows get the hand-picked card, label fixed");
    m = S.mergeRows([lotA({ src: "phone", startedAt: T0 + 21000, at: T0 + 41000, card: { id: "x1", n: "Ralts", label: "tap" }, bidsSent: [{ bid: 5 }] })].concat(both().slice(0, 1)));
    ok(m.length === 1 && m[0].card.n === "Kirlia", "a hand-picked card beats an older tapped card from the other device (" + (m[0].card && m[0].card.n) + ")");
    m = S.mergeRows([lotA({ src: "phone", startedAt: T0 + 21000, at: T0 + 41000 }), lotA({ me: false, notMine: 7 })]);
    ok(m.length === 1 && m[0].me === false && m[0].notMine === 7, "\"Not my win\" on one device's copy keeps the lot out of your wins when the copies fold");
    m = S.mergeRows([lotA({ src: "phone", startedAt: T0 + 21000, at: T0 + 41000, title: " #7 ", card: { id: "x1", n: "Ralts", label: "tap" } }), both()[0]]);
    ok(m.length === 1, "the phone's copy folds even when its title differs in spacing (\"pokemon singles  #8\" vs \"pokemon singles #8\")");
    m = S.mergeRows([lotA({ me: false, notMine: 7 }), lotA({ hist: [] })]);
    ok(m.length === 1 && m[0].me === false && m[0].notMine === 7, "and when a copy with the same key comes back with me:true");
    put(F30, [lotA(), phone]);   // desktop row with no card, phone row with the card: a condition change still works
    ed = await S.editLog(keyD, null, false, { cond: "MP", condFixedAt: 5 });
    ok(ed.ok && both().every((r) => r.card && r.card.n === "Ralts" && r.card.cond === "MP"), "editLog patch: the card shown from the phone copy gets the condition, on both rows");
    ed = await S.editLog(keyD, null, false, null, { coupon: 2 });
    ok(ed.ok && both().every((r) => r.coupon === 2), "editLog coupon: on both rows");
    ed = await S.editLog(keyD, { id: "x3", n: "Gardevoir", cond: "NM" });
    ed = await S.editLog(keyD, null, true, null, { noCard: 7 });
    ok(ed.ok && both().every((r) => r.card === null && r.cardCleared && r.noCard === 7 && r.coupon === 2), "editLog clear + rowPatch: \"none of these\" in place of a confirmed card, on both rows");
    pr = await S.pruneLog(desk.at, desk.at + 1);
    ok(pr.ok && pr.removed === 2 && !gh.files[F30], "pruneLog one lot: the other device's copy goes too (" + pr.removed + " rows, empty file deleted)");
  }
  {
    const MOCK = `<!doctype html><html><body style="font:14px sans-serif">
      <div id="hdr"><span>sellr</span><button>Follow</button></div>
      <div id="lead"><span id="ln">bidderone</span><span id="lt">is Winning!</span></div>
      <div id="lot"><div><div data-testid="show-product-title">Card on Screen #5</div><div>Near Mint · Card</div><div>3 Bids</div><div>Shipping is $0.78 + Taxes</div></div>
        <div id="pc"><span>$4</span><span id="tm">00:07</span></div></div>
      <div id="pop"></div>
      <div id="chat"><div id="list">${"<i>.</i>".repeat(70)}</div><input placeholder="Say something..."></div>
      <script>window.__sent = []; window.__store = {}; window.__dead = false;
      window.chrome = { runtime: { id: "ext", lastError: null, onMessage: { addListener() {} },
        sendMessage(msg, cb) { if (window.__dead) throw new Error("Extension context invalidated."); window.__sent.push(msg); if (cb) cb(); } },
        storage: { local: { get(k, cb) { cb(Object.assign({}, window.__store)); }, set(o) { Object.assign(window.__store, o); } } } };</script></body></html>`;
    const wp = await browser.newPage(); const werr = []; wp.on("pageerror", (e) => werr.push(e.message));
    await wp.setContent(MOCK); await wp.addScriptTag({ path: path.join(ROOT, "extension/whatnot.js") }); await wp.waitForTimeout(700);
    const sent = () => wp.evaluate(() => window.__sent);
    const ends = async () => (await sent()).filter((x) => x.type === "cardcomp-lot-end").map((x) => x.rec);
    const chat = (html) => wp.evaluate((h) => { document.getElementById("list").insertAdjacentHTML("beforeend", h); }, html);
    await chat('<div data-testid="chat-message"><span>pal_22</span><span>I won!</span></div><div data-testid="chat-message"><span>you won!</span></div>');
    await chat("<div><span>Finally won one</span></div><div><span>It won lol</span></div><div><span>you're winning bro</span></div>");
    await wp.waitForTimeout(700);
    let lots = (await sent()).filter((x) => x.type === "cardcomp-lot"), last = lots[lots.length - 1];
    ok((await ends()).length === 0 && last && last.title === "Card on Screen #5" && !last.ended && !last.me && last.lead === "bidderone", "lot reader: chat \"I won!\" / \"Finally won one\" / \"you won!\" / \"you're winning\" end nothing and are not Derek");
    await wp.evaluate(() => { document.querySelector('[data-testid="show-product-title"]').textContent = "Selecting Winner"; document.getElementById("pop").innerHTML = "<span>bigfloyd won the giveaway!</span>"; });
    await wp.waitForTimeout(700);
    await wp.evaluate(() => { document.querySelector('[data-testid="show-product-title"]').textContent = "Randomizing spot for bigfloyd..."; });
    await wp.waitForTimeout(700);
    lots = (await sent()).filter((x) => x.type === "cardcomp-lot");
    ok((await ends()).length === 0 && !lots.some((x) => /selecting|randomizing/i.test(x.title || "")), "lot reader: giveaway screens (Selecting Winner, won the giveaway, Randomizing spot) are no lot and no lot end");
    // the lot sells: "You won" in the middle + a stranger's "won!" (not this lot's leader): ended, but never learned as Derek
    await wp.evaluate(() => { document.querySelector('[data-testid="show-product-title"]').textContent = "Card on Screen #5"; document.getElementById("pop").innerHTML = "<div><span>You won</span></div><div><span>strangr</span><span>won!</span></div>"; });
    await wp.waitForTimeout(700);
    let e = await ends(), store = await wp.evaluate(() => window.__store);
    ok(e.length === 1 && e[0].title === "Card on Screen #5" && e[0].me === true && !store.wnUser, "lot reader: a real end is still logged, a non-leader's name is never saved as Derek (wnUser " + (store.wnUser || "empty") + ", " + JSON.stringify(e.map((x) => [x.title, x.winner, x.me])) + ")");
    // next lot, Derek leads and wins: now his name is learned
    await wp.evaluate(() => { document.getElementById("pop").innerHTML = ""; document.querySelector('[data-testid="show-product-title"]').textContent = "Card on Screen #6"; document.getElementById("ln").textContent = "rewired"; });
    await wp.waitForTimeout(700);
    await wp.evaluate(() => { document.getElementById("pop").innerHTML = "<div><span>You won</span></div><div><span>rewired</span><span>won!</span></div>"; });
    await wp.waitForTimeout(700);
    store = await wp.evaluate(() => window.__store);
    ok(store.wnUser === "rewired", "lot reader: the leader's own \"X won!\" with \"You won\" is learned as Derek (" + store.wnUser + ")");
    // the extension is reloaded: this copy is orphaned, says so once, stops sending
    await wp.evaluate(() => { window.__dead = true; document.querySelector('[data-testid="show-product-title"]').textContent = "Card on Screen #7"; document.getElementById("pop").innerHTML = ""; });
    await wp.waitForTimeout(700);
    const toastTxt = await wp.evaluate(() => [...document.documentElement.children].map((x) => x.textContent).join(" | "));
    await wp.evaluate(() => { window.__dead = false; window.chrome.runtime.id = undefined; document.querySelector('[data-testid="show-product-title"]').textContent = "Card on Screen #8"; });
    await wp.waitForTimeout(2500);
    ok(/reload this tab to keep logging/.test(toastTxt) && !(await sent()).some((x) => x.title === "Card on Screen #8") && werr.length === 0, "orphaned after an extension reload: toast \"CardComp extension updated: reload this tab to keep logging\", reading stops (" + (werr[0] || "") + ")");
    await wp.close();
  }

  await browser.close(); srv.close();
  console.log(fails ? `\n${fails} check(s) FAILED` : "\nall checks passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// Intake page, the parts with no page or network (tested by scripts/priceupdate-check.js section 7).
// Derek, 2026-12-20: batch intake is 14 hand steps ("it's starting to get on my nerves how manual it is"); Part 1 replaces
// exporting the Scan & Identify batch, pasting it into Batch Import, Check Misreads and the bin 3 edits. Reads only.
// TCGplayer's Scan & Identify data service (ql-api.tcgplayer.com) as seen in his capture of batch 81 (2026-12-21).
(function (root) {
  const IN_HEAD = ["Card Name", "Card #", "Condition", "Printing", "Language", "Rarity", "Listing Price", "Qty", "Import Sequence", "Bin", "Set Name", "TCGplayer ID"];
  const QL = "https://ql-api.tcgplayer.com/";
  // The only requests the page may make, all reads. Each is [method, path pattern].
  const IN_READS = [
    ["POST", /^search\/batch\/summaries$/],
    ["GET", /^batch\/\d{1,12}$/],
    ["POST", /^search\/batch\/\d{1,12}\/matched-items\/export$/],
    ["POST", /^search\/batch\/\d{1,12}\/unidentified-items$/],
    // one-button push (2026-12-22): the batch's scans with their ids, the page's own pre-push question, a push's progress
    ["POST", /^search\/batch\/\d{1,12}\/matched-items$/],
    ["POST", /^batch\/\d{1,12}\/push\/presale-summary$/],
    ["GET", /^batch\/\d{1,12}\/push\/\d{1,12}$/],
  ];
  // The one Scan & Identify request that changes anything: push scans to STAGED (never Live; Staged lists nothing). Derek,
  // 2026-12-21, decision card "Yes, one button". Kept apart from the reads so a read can never become a push.
  const IN_PUSH = /^batch\/\d{1,12}\/push\/staged$/;
  function inPushAllowed(method, url) {
    if (method !== "POST" || typeof url !== "string" || url.indexOf(QL) !== 0 || /[?#]/.test(url)) return false;
    return IN_PUSH.test(url.slice(QL.length));
  }

  // The second request that changes Scan & Identify (Derek, 2027-01-01: "I think it's okay for the intake page to change
  // conditions on my behalf in a way that's really easy"): set the CONDITION of scans of one batch, the call TCGplayer's own
  // page makes when he changes a condition there (his capture of batch 497105). It changes nothing in Staged or Live, only
  // the scan batch, and only before that batch is pushed. Kept apart from the reads and from the push.
  const IN_COND = /^batch\/\d{1,12}\/update-items-with-version$/;
  const IN_CONDS = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];
  const IN_COND_SHORT = { "Near Mint": "NM", "Lightly Played": "LP", "Moderately Played": "MP", "Heavily Played": "HP", "Damaged": "DMG" };
  function inCondAllowed(method, url) {
    if (method !== "POST" || typeof url !== "string" || url.indexOf(QL) !== 0 || /[?#]/.test(url)) return false;
    return IN_COND.test(url.slice(QL.length));
  }
  /** The condition each card will have: what he chose (want: {seq: condition}), else what the scan batch says. */
  const inCondOf = (c, want) => { const w = want && want[c.seq]; return IN_CONDS.indexOf(w) >= 0 ? w : c.cond; };
  /** His choices with everything dropped that is not a real change on a card of this batch. */
  /** A card whose condition this page can change: one copy, in one of the five conditions. */
  const inCondCan = (c) => c.qty === 1 && IN_CONDS.indexOf(c.cond) >= 0;
  function inCondClean(cards, want) {
    const o = {}; cards.forEach((c) => { const w = want && want[c.seq]; if (inCondCan(c) && IN_CONDS.indexOf(w) >= 0 && w !== c.cond) o[c.seq] = w; }); return o;
  }
  /** The cards a pile tap on scan `seq` reaches: the ones scanned after it, up to the next card he already chose a
   *  condition for (that is where his next pile starts; review, 2027-01-01: a pile tap replaced 200 earlier choices without
   *  a word). Cards left out of the intake and cards this page can't change are passed over. { seqs, stop } */
  function inCondReach(cards, want, seq, bins) {
    const w = inCondClean(cards, want), seqs = []; let stop = false;
    for (const c of cards.slice().sort((x, y) => x.seq - y.seq)) {
      if (c.seq <= seq) continue;
      if (w[c.seq]) { stop = true; break; }
      if (inCondCan(c) && inBin(c, bins) !== "out") seqs.push(c.seq);
    }
    return { seqs, stop };
  }
  /** His choices after a pick on scan `seq`; after: also the cards inCondReach names. */
  function inCondFill(cards, want, seq, cond, after, bins) {
    const o = Object.assign({}, want);
    if (IN_CONDS.indexOf(cond) < 0) return inCondClean(cards, o);
    const reach = after ? inCondReach(cards, Object.assign({}, want, { [seq]: undefined }), seq, bins).seqs : [];
    o[seq] = cond; reach.forEach((q) => { o[q] = cond; });
    return inCondClean(cards, o);
  }
  /** What to send to Scan & Identify for his choices, from its own list of the batch's scans read just now:
   *  { updates } or { why }. Every scan of the batch must be in that list as reviewed (same condition, same card id), none
   *  pushed; only the five condition names; the card itself (productCatalogId) is never changed. */
  function inCondPlan(cards, want, items) {
    const w = inCondClean(cards, want), seqs = Object.keys(w);
    if (!seqs.length) return { why: "no condition to change" };
    if (!Array.isArray(items) || !items.length) return { why: "Scan & Identify listed no scans for this batch" };
    if (items.length !== cards.length) return { why: "Scan & Identify lists " + items.length + " scans, the batch you reviewed has " + cards.length + ": press Read again" };
    const by = {}, ids = {};
    for (const it of items) {
      const seq = Number(it && it.sequenceId), id = Number(it && it.batchItemId);
      if (!Number.isInteger(seq) || seq <= 0 || !Number.isInteger(id) || id <= 0) return { why: "a scan has no usable id" };
      if (by[seq] || ids[id]) return { why: "scan #" + seq + " is listed twice" };
      by[seq] = it; ids[id] = 1;
      if (it.isPushed === true || it.pushStatus || it.batchPushedAt) return { why: "this batch was already pushed to Staged, so its conditions can't change here" };
    }
    const updates = [];
    for (const c of cards) {
      const it = by[c.seq];
      if (!it) return { why: "scan #" + c.seq + " (" + c.name + ") is no longer in the batch: press Read again" };
      if (!/^\d+$/.test(String(c.id)) || String(it.productConditionId == null ? "" : it.productConditionId) !== String(c.id) || it.condition !== c.cond) return { why: "scan #" + c.seq + " (" + c.name + ") was changed since you reviewed it: press Read again" };
      if (!w[c.seq]) continue;
      if (c.qty !== 1) return { why: "scan #" + c.seq + " has quantity " + c.qty + ": change it in Scan & Identify yourself" };
      if (IN_CONDS.indexOf(it.condition) < 0) return { why: "scan #" + c.seq + " (" + c.name + ") has a condition this page doesn't know (" + String(it.condition).slice(0, 30) + ")" };
      if (typeof it.productCatalogId !== "string" || !/^[A-Za-z0-9_-]{6,64}$/.test(it.productCatalogId)) return { why: "scan #" + c.seq + " (" + c.name + ") is missing a detail this page needs (card id): change it in Scan & Identify" };
      if (!Number.isInteger(it.version) || it.version < 0) return { why: "scan #" + c.seq + " (" + c.name + ") is missing a detail this page needs (version): change it in Scan & Identify" };
      updates.push({ batchItemId: Number(it.batchItemId), productCatalogId: it.productCatalogId, condition: w[c.seq], version: it.version,
        prevProductCatalogId: it.productCatalogId, prevCondition: it.condition });
    }
    return { updates };
  }
  /** The exact body of the condition call, or null when anything in it is not a plain condition change. */
  function inCondBody(updates) {
    if (!Array.isArray(updates) || !updates.length || updates.length > 500) return null;
    const seen = {}, out = [];
    for (const u of updates) {
      if (!u || !Number.isInteger(u.batchItemId) || u.batchItemId <= 0 || seen[u.batchItemId]) return null;
      if (typeof u.productCatalogId !== "string" || !/^[A-Za-z0-9_-]{6,64}$/.test(u.productCatalogId) || u.prevProductCatalogId !== u.productCatalogId) return null;
      if (IN_CONDS.indexOf(u.condition) < 0 || IN_CONDS.indexOf(u.prevCondition) < 0 || u.condition === u.prevCondition) return null;
      if (!Number.isInteger(u.version) || u.version < 0) return null;
      seen[u.batchItemId] = 1;
      out.push({ batchItemId: u.batchItemId, productCatalogId: u.productCatalogId, condition: u.condition, version: u.version, prevProductCatalogId: u.productCatalogId, prevCondition: u.prevCondition });
    }
    return { updates: out, waitForIndexing: true };
  }
  /** "" when TCGplayer's answer says every change was made, else why not. */
  function inCondDone(r, updates) {
    if (!r || !Array.isArray(r.successful)) return "TCGplayer's answer wasn't readable";
    if (Array.isArray(r.failed) && r.failed.length) return "TCGplayer refused " + r.failed.length + " of " + updates.length + " change(s)";
    const ok = {}; r.successful.forEach((x) => { if (x) ok[x.batchItemId] = x; });
    const miss = updates.filter((u) => !ok[u.batchItemId] || ok[u.batchItemId].condition !== u.condition || ok[u.batchItemId].productCatalogId !== u.productCatalogId);
    return miss.length ? "TCGplayer confirmed " + (updates.length - miss.length) + " of " + updates.length + " change(s)" : "";
  }
  /** Same card, two conditions (Derek, 2027-01-01: "make it very clear when there are 2 of the exact same card in 2
   *  different conditions in the same batch so that I avoid doing that": he pulls by sifting to the first copy he sees).
   *  Kept cards only, with his pending condition choices. [{ name, set, num, printing, cards: [card...] }], priciest first. */
  function inCondTwins(cards, bins, want) {
    const g = {};
    cards.forEach((c) => { if (inBin(c, bins) === "out") return; const k = [c.name, c.num, c.set, c.printing, c.lang].join("\u0001").toLowerCase(); (g[k] = g[k] || []).push(c); });
    return Object.keys(g).map((k) => g[k]).filter((l) => new Set(l.map((c) => inCondOf(c, want))).size > 1)
      .map((l) => ({ name: l[0].name, set: l[0].set, num: l[0].num, printing: l[0].printing, cards: l.slice().sort((a, b) => a.seq - b.seq) }))
      .sort((a, b) => Math.max(...b.cards.map((c) => c.price)) - Math.max(...a.cards.map((c) => c.price)));
  }
  /** Copies per condition among the kept cards, and the line that says whether the mix is one he allows: Near Mint and
   *  Lightly Played each keep their own batch, bar a stray card; Moderately Played, Heavily Played and Damaged may share. */
  function inCondMix(cards, bins, want) {
    const n = {}; cards.forEach((c) => { if (inBin(c, bins) === "out") return; const k = inCondOf(c, want); n[k] = (n[k] || 0) + c.qty; });
    const list = IN_CONDS.filter((k) => n[k]).concat(Object.keys(n).filter((k) => IN_CONDS.indexOf(k) < 0));
    const grp = { nm: n["Near Mint"] || 0, lp: n["Lightly Played"] || 0, pl: (n["Moderately Played"] || 0) + (n["Heavily Played"] || 0) + (n["Damaged"] || 0) };
    const parts = [["Near Mint", grp.nm], ["Lightly Played", grp.lp], ["played (MP / HP / Damaged)", grp.pl]].filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
    const stray = parts.slice(1).reduce((k, x) => k + x[1], 0);
    return { n, list, line: list.map((k) => n[k] + " " + (IN_COND_SHORT[k] || k)).join(" · "),
      warn: parts.length > 1 && stray > 1 ? "Mostly " + parts[0][0] + ", with " + stray + " cards in another condition. Near Mint and Lightly Played each belong in their own batch (one stray card is fine)." : "" };
  }

  /** True when (method, url) is one of the reads above, on ql-api.tcgplayer.com, with no query. */
  function inAllowed(method, url) {
    if (typeof url !== "string" || url.indexOf(QL) !== 0 || /[?#]/.test(url)) return false;
    const p = url.slice(QL.length);
    return IN_READS.some(([m, rx]) => m === method && rx.test(p));
  }

  function csv(text) {
    const out = []; let row = [], f = "", q = false;
    const t = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ",") { row.push(f); f = ""; }
      else if (c === "\n") { row.push(f); out.push(row); row = []; f = ""; }
      else if (c !== "\r") f += c;
    }
    if (f !== "" || row.length) { row.push(f); out.push(row); }
    return out.filter((r) => r.some((c) => String(c).trim() !== ""));
  }

  const binOf = (b) => String(b || "").replace(/\D/g, "");

  /** Batch export CSV -> { cards } or { why }. Same checks as the Pull Sheet's biRows_. */
  function inParse(text) {
    const all = csv(text);
    if (!all.length) return { why: "the batch export is empty" };
    const head = all[0].map((h) => String(h).trim());
    const bad = IN_HEAD.findIndex((h, i) => head[i] !== h);
    if (bad >= 0) return { why: "not a Scan & Identify batch export (column " + (bad + 1) + " should be \"" + IN_HEAD[bad] + "\")" };
    const cards = [], seen = {};
    for (const r of all.slice(1)) {
      const g = (i) => String(r[i] == null ? "" : r[i]).trim();
      const seq = parseInt(g(8), 10);
      if (!g(0) || !(seq > 0)) return { why: "a row has no card name or scan number" };
      if (seen[seq]) return { why: "scan #" + seq + " is in the export twice" };
      seen[seq] = 1;
      cards.push({ seq, name: g(0), num: g(1), cond: g(2), printing: g(3), lang: g(4), rarity: g(5),
        price: Number(g(6).replace(/[$,]/g, "")) || 0, qty: parseInt(g(7), 10) || 1, bin: binOf(g(9)), set: g(10), id: g(11) });
    }
    if (!cards.length) return { why: "the batch export has no cards" };
    return { cards };
  }

  /** The bin each card ends up in: bin 3 cards take your choice ("1" / "2" / "out"), the rest keep theirs. */
  /** Which bins he left out of this intake (Derek, 2027-01-01: "i only want to do the 48 but it says its about to do 60 ...
   *  in the future i want the ability to pick which bin"). Kept with his bin 3 choices, under "bin1" / "bin2". A card of a
   *  left-out bin is "out" everywhere (totals, spots, the push, the Staged check, the sheet), like a bin 3 card left out.
   *  A bin 3 card cannot be kept into a left-out bin: that choice counts as not made yet. */
  const inSkip = (bins, b) => !!(bins && bins["bin" + b] === "out");
  function inBin(c, bins) {
    // one card left out by itself (2027-01-01: the second copy of a card that is in the batch in two conditions)
    if (bins && bins["x" + c.seq] === "out") return "out";
    if (c.bin !== "3") return inSkip(bins, c.bin) ? "out" : c.bin;
    const b = bins && bins[c.seq]; return b === "1" || b === "2" ? (inSkip(bins, b) ? "" : b) : b === "out" ? "out" : "";
  }
  /** The batch export as the Pull Sheet gets it: the cards of a left-out bin are marked Bin 3 with no choice, which the
   *  sheet has always read as "set aside, not in this intake" (what Derek typed in Batch Import by hand). Nothing else in a
   *  row changes, and with no bin left out the export goes as it is. */
  function inSheetCsv(text, cards, bins) {
    const out = new Set(cards.filter((c) => c.bin !== "3" && inBin(c, bins) === "out").map((c) => c.seq));
    if (!out.size) return text;
    const all = csv(text), q = (v) => { const t = String(v == null ? "" : v); return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    let n = 0;
    for (const r of all.slice(1)) if (out.has(parseInt(String(r[8]).trim(), 10))) { r[9] = "Bin3"; n++; }
    if (n !== out.size) return null;
    return all.map((r) => r.map(q).join(",")).join("\n") + "\n";
  }

  /** Bin 3 pile on top (Derek, 2026-12-30: "when bin 3 is verified, just let me put it at the top of the stack"): the scan
   *  number each kept bin 3 card is filed under, the batch's highest numbers in the order they were scanned. The Pull
   *  Sheet's batchsave (b3top) does the same sum; inPositions below then puts them at the front of their bin's stack. */
  function inTopSeq(cards, bins) {
    let n = cards.reduce((m, c) => Math.max(m, c.seq), 0); const o = {};
    cards.filter((c) => c.bin === "3" && /^[12]$/.test(inBin(c, bins))).sort((x, y) => x.seq - y.seq).forEach((c) => { o[c.seq] = ++n; });
    return o;
  }

  /** # from the front of each bin's stack (front = last scanned), counting copies, with the bins as chosen. Like the sheet.
   *  top: the kept bin 3 cards count as the last ones scanned (the pile sits on top of its bin's stack). */
  function inPositions(cards, bins, top) {
    const by = {}, pos = {}, mv = top ? inTopSeq(cards, bins) : {}, at = (c) => mv[c.seq] || c.seq;
    cards.forEach((c) => { const b = inBin(c, bins); if (b && b !== "out") (by[b] = by[b] || []).push(c); });
    for (const b of Object.keys(by)) { let n = 0; by[b].slice().sort((x, y) => at(y) - at(x)).forEach((c) => { pos[c.seq] = n + 1; n += c.qty; }); }
    return pos;
  }

  /** What still stops a save, or "" when it can go to Batch Import. */
  function inBlock(cards, bins, unidentified) {
    if (unidentified > 0) return unidentified + " scan(s) not identified yet: identify or delete them in Scan & Identify, then Read again. The export leaves them out.";
    const open = cards.filter((c) => c.bin === "3" && !inBin(c, bins));
    if (open.length) return open.length + " bin 3 card(s) still need a choice: " + ["1", "2"].filter((b) => !inSkip(bins, b)).map((b) => "Bin " + b).concat("leave out").join(", ").replace(/, ([^,]*)$/, " or $1") + ".";
    if (!cards.some((c) => { const b = inBin(c, bins); return b === "1" || b === "2"; })) return "No card is kept: tick a bin to include.";
    return "";
  }

  /** {seq: "1"|"2"} for the sheet: only bin 3 cards kept. */
  function inSaveBins(cards, bins) {
    const o = {}; cards.forEach((c) => { const b = inBin(c, bins); if (c.bin === "3" && (b === "1" || b === "2")) o[c.seq] = b; }); return o;
  }

  function inTotals(cards, bins) {
    let n = 0, v = 0, out = 0;
    cards.forEach((c) => { if (inBin(c, bins) === "out") { out += c.qty; return; } n += c.qty; v += c.price * c.qty; });
    return { cards: n, value: Math.round(v * 100) / 100, out };
  }

  // ---- Part 2 (2026-12-21): Staged -> Calculate!, then the batch upload to Staged and Move to Live ----
  // A TCGplayer pricing export (Live or Staged), as in Derek's captures; the batch upload tab has the same columns.
  const IN_PX_HEAD = ["TCGplayer Id", "Product Line", "Set Name", "Product Name", "Title", "Number", "Rarity", "Condition",
    "TCG Market Price", "TCG Direct Low", "TCG Low Price With Shipping", "TCG Low Price", "Total Quantity", "Add to Quantity",
    "TCG Marketplace Price", "Photo URL"];
  const IN_MAX_PRICE = 50000;
  const IN_FAR = { hi: 2, lo: 0.5 };   // a price over 2x or under half of market asks for a look before sending
  const money = (v) => { const n = Number(String(v == null ? "" : v).replace(/[$,]/g, "")); return isFinite(n) ? n : NaN; };
  const cents = (v) => Math.round(money(v) * 100);

  /** Pricing export CSV -> { rows: [{ id, name, set, num, cond, market, total, add, price, photo }] } or { why }. */
  function inPxRows(text, what) {
    const all = csv(text);
    if (!all.length) return { why: what + " was empty (not even a header)" };
    const head = all[0].map((h) => String(h).trim());
    if (IN_PX_HEAD.some((h, i) => head[i] !== h))
      return { why: /<html|<!doctype/i.test(String(text).slice(0, 500)) ? "signed out of the Seller Portal (got a web page, not " + what + ")" : what + " isn't a TCGplayer pricing export" };
    const rows = all.slice(1).map((r) => {
      const g = (i) => String(r[i] == null ? "" : r[i]).trim();
      return { id: g(0), name: g(3), set: g(2), num: g(5), cond: g(7), market: money(g(8)), total: parseInt(g(12), 10) || 0,
        add: parseInt(g(13), 10) || 0, price: money(g(14)), photo: g(15) };
    });
    return { rows };
  }

  /** Staged (just pushed from Scan & Identify) against the batch as saved: copies per TCGplayer ID. block = "" when it may go
   *  to Calculate!. cards / bins are optional (a reload loses them): then the sheet's own count is the check. */
  function inStagedCheck(staged, cards, bins) {
    const by = {}, seen = {}; let copies = 0, value = 0; const probs = [];
    for (const r of staged) {
      if (!/^\d{1,12}$/.test(r.id)) { probs.push("a Staged row has no usable TCGplayer Id"); continue; }
      if (seen[r.id]) probs.push("card " + r.id + " is in Staged twice"); seen[r.id] = 1;
      if (!(r.add > 0)) probs.push(r.name + " adds no copies");
      by[r.id] = (by[r.id] || 0) + r.add; copies += r.add; value += (r.price > 0 ? r.price : 0) * r.add;
    }
    const out = { cards: staged.length, copies, value: Math.round(value * 100) / 100, batch: null, diff: [] };
    if (!staged.length) return Object.assign(out, { block: "Staged is empty: push the batch to Staged in Scan & Identify first." });
    if (probs.length) return Object.assign(out, { block: probs.slice(0, 5).join("; ") + "." });
    if (cards && cards.length) {
      const want = {}; let n = 0;
      cards.forEach((c) => { const b = inBin(c, bins); if (!b || b === "out" || b === "3") return; want[c.id] = (want[c.id] || 0) + c.qty; n += c.qty; });
      out.batch = n;
      const ids = new Set(Object.keys(want).concat(Object.keys(by)));
      ids.forEach((id) => { if ((want[id] || 0) !== (by[id] || 0)) out.diff.push({ id, batch: want[id] || 0, staged: by[id] || 0 }); });
      if (n !== copies) return Object.assign(out, { block: "Staged adds " + copies + " copies and the batch keeps " + n + ": push exactly this batch (and nothing else), then read Staged again." });
    }
    out.block = "";
    return out;
  }

  /** Same Staged as when it went to Calculate!: same cards, copies and prices. */
  function inStagedSame(a, b) {
    const k = (rows) => rows.map((r) => r.id + ":" + r.add + ":" + cents(r.price)).sort().join("|");
    return k(a) === k(b);
  }

  /** The batch upload (from the sheet) against Staged as read: same cards, same copies, a real price each; never a photo
   *  listing. -> { why } or { expect: { id: { p, q } }, items, flags, copies, value }. */
  function inUploadPlan(head, rows, staged) {
    if (!Array.isArray(head) || IN_PX_HEAD.some((h, i) => head[i] !== h)) return { why: "the upload from the sheet isn't a pricing file" };
    const want = {}; staged.forEach((r) => { want[r.id] = r; });
    const expect = {}, items = [], flags = []; let copies = 0, value = 0;
    for (const r of rows || []) {
      const g = (i) => String(r[i] == null ? "" : r[i]).trim();
      const id = g(0), q = parseInt(g(13), 10) || 0, p = money(g(14)), mk = money(g(8));
      if (!want[id]) return { why: "the upload has card " + id + " (" + g(3) + "), which isn't in Staged" };
      if (expect[id]) return { why: "the upload has card " + id + " twice" };
      if (q !== want[id].add) return { why: g(3) + ": the upload adds " + q + ", Staged adds " + want[id].add };
      if (!(p > 0) || p > IN_MAX_PRICE) return { why: g(3) + ": the upload price " + g(14) + " can't be right" };
      if (g(15)) return { why: g(3) + " is a photo listing: intake never sends those" };
      expect[id] = { p: Math.round(p * 100) / 100, q };
      const it = { id, line: g(1), dl: money(g(9)), name: g(3), set: g(2), num: g(5), cond: g(7), q, p: expect[id].p, mk: mk > 0 ? mk : 0, scan: want[id].price };
      if (!it.mk) it.flag = "no market price";
      else if (p > it.mk * IN_FAR.hi) it.flag = "over 2x market";
      else if (p < it.mk * IN_FAR.lo) it.flag = "under half of market";
      if (it.flag) flags.push(it);
      items.push(it); copies += q; value += p * q;
    }
    const miss = staged.filter((r) => !expect[r.id]);
    if (miss.length) return { why: miss.length + " Staged card(s) are not in the upload (" + miss.slice(0, 3).map((r) => r.name).join(", ") + ")" };
    items.sort((a, b) => b.p - a.p);
    return { expect, items, flags, copies, value: Math.round(value * 100) / 100 };
  }

  /** Upload rows -> the CSV TCGplayer's converter reads (the Upload tab as downloaded). */
  function inUploadCSV(rows) {
    const q = (c) => { const s = String(c == null ? "" : c); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [IN_PX_HEAD.map(q).join(",")].concat(rows.map((r) => IN_PX_HEAD.map((h, i) => q(r[i])).join(","))).join("\r\n") + "\r\n";
  }

  /** What TCGplayer's converter read must be exactly the upload: same cards, prices, copies, valid. */
  function inCheckConverted(list, expect) {
    const p = [], seen = {}, want = Object.keys(expect);
    if (!Array.isArray(list)) return ["TCGplayer's converter gave nothing back"];
    if (list.length !== want.length) p.push("TCGplayer read " + list.length + " row(s), the upload has " + want.length);
    for (const x of list) {
      const id = String(x && x.ProductConditionId != null ? x.ProductConditionId : "").trim();
      if (!Object.prototype.hasOwnProperty.call(expect, id)) { p.push("TCGplayer read a card that isn't in the upload (" + id + ")"); continue; }
      if (seen[id]) p.push("card " + id + " twice"); seen[id] = 1;
      if (cents(x.MyPrice) !== Math.round(expect[id].p * 100)) p.push("card " + id + ": TCGplayer read $" + x.MyPrice + ", the upload says $" + expect[id].p.toFixed(2));
      if ((parseInt(x.AddToQuantity, 10) || 0) !== expect[id].q) p.push("card " + id + ": TCGplayer read " + x.AddToQuantity + " copies, the upload adds " + expect[id].q);
      if (x.isPriceValid !== true && x.isPriceValid !== "true") p.push("card " + id + ": TCGplayer says the price isn't valid");
    }
    for (const id of want) if (!seen[id]) p.push("card " + id + " missing from what TCGplayer read");
    return p.slice(0, 12).concat(p.length > 12 ? ["… and " + (p.length - 12) + " more"] : []);
  }

  /** After the upload: Staged must hold exactly the upload (cards, prices, copies), nothing else. */
  function inStagedExact(staged, expect) {
    const p = [], seen = {};
    for (const r of staged) {
      const e = expect[r.id];
      if (!e) { p.push("Staged holds a card that isn't in the upload (" + r.id + ")"); continue; }
      if (seen[r.id]) { p.push("card " + r.id + " is staged twice"); continue; }
      seen[r.id] = 1;
      if (cents(r.price) !== Math.round(e.p * 100)) p.push(r.name + " is staged at $" + r.price + ", the upload says $" + e.p.toFixed(2));
      if (r.add !== e.q) p.push(r.name + " adds " + r.add + " in Staged, the upload " + e.q);
    }
    const miss = Object.keys(expect).filter((id) => !seen[id]);
    if (miss.length) p.push(miss.length + " card(s) of the upload are not in Staged");
    return p.slice(0, 12).concat(p.length > 12 ? ["… and " + (p.length - 12) + " more"] : []);
  }

  /** Live after the move: each card at its new price with its copies added to what Live held before. */
  function inLiveCheck(live, before, expect) {
    const by = {}; live.forEach((r) => { by[r.id] = r; });
    const off = [], over = []; let took = 0;
    for (const id of Object.keys(expect)) {
      const r = by[id], e = expect[id], need = (before[id] || 0) + e.q;
      if (r && cents(r.price) === Math.round(e.p * 100) && r.total >= need) { took++; if (r.total > need) over.push({ id, q: need, total: r.total }); }
      else off.push({ id, want: e.p, q: need, live: r ? r.price : null, total: r ? r.total : 0 });
    }
    return { took, all: Object.keys(expect).length, off, over };
  }

  // ---- pictures (Derek, 2026-12-27: "pull in the scanned photos next to the assumed photos, side by side") ----
  /** Scan & Identify's own scan list -> { seq: { scan, cat } }. Every address is built here from numbers: the scan's
   *  only when the list's own imageUrl is exactly that address, the catalog picture from the product's number.
   *  Pictures are for looking: nothing reads them, and a scan with no usable numbers simply has none. */
  function inPics(batchId, items) {
    const out = {}, b = Number(batchId);
    if (!Number.isSafeInteger(b) || b <= 0 || !Array.isArray(items)) return out;
    for (const it of items.slice(0, 3000)) {
      const seq = Number(it && it.sequenceId), id = Number(it && it.batchItemId), leg = Number(it && it.legacyId);
      if (!Number.isInteger(seq) || seq <= 0 || !Number.isInteger(id) || id <= 0 || out[seq]) continue;
      const scan = "https://ql-api.tcgplayer.com/images/" + b + "/" + id + "/thumb.jpg";
      out[seq] = { scan: it.imageUrl === scan ? scan : "", cat: Number.isInteger(leg) && leg > 0 ? "https://product-images.tcgplayer.com/fit-in/437x437/" + leg + ".jpg" : "" };
    }
    return out;
  }

  // ---- one button (2026-12-22): which scans to push, and whether the push did exactly that ----
  /** The batch as reviewed (cards from its export, your bin choices) against Scan & Identify's own list of its scans
   *  (matched-items). -> { ids, copies, cards } to push (bins 1 and 2 and bin 3 kept), or { why }; pushed:true when a scan
   *  of the batch was pushed before. Nothing is pushed unless every scan is the card that was reviewed. */
  function inPushPlan(cards, bins, items) {
    if (!Array.isArray(items) || !items.length) return { why: "Scan & Identify listed no scans for this batch" };
    if (items.length !== cards.length) return { why: "Scan & Identify lists " + items.length + " scans, the batch you reviewed has " + cards.length + ": press Read again" };
    const by = {};
    for (const it of items) {
      const seq = Number(it && it.sequenceId), id = Number(it && it.batchItemId);
      if (!Number.isInteger(seq) || seq <= 0 || !Number.isInteger(id) || id <= 0) return { why: "a scan has no usable id" };
      if (by[seq]) return { why: "scan #" + seq + " is listed twice" };
      by[seq] = it;
    }
    const ids = [], seen = {}; let copies = 0, pushed = 0;
    for (const c of cards) {
      const it = by[c.seq];
      if (!it) return { why: "scan #" + c.seq + " (" + c.name + ") is no longer in the batch: press Read again" };
      if (!/^\d+$/.test(String(c.id)) || !/^\d+$/.test(String(it.productConditionId == null ? "" : it.productConditionId))) return { why: "scan #" + c.seq + " (" + c.name + ") has no TCGplayer Id" };
      if (String(it.productConditionId == null ? "" : it.productConditionId) !== String(c.id)) return { why: "scan #" + c.seq + " (" + c.name + ") was changed since you reviewed it: press Read again" };
      if (it.isPushed === true || it.pushStatus || it.batchPushedAt) pushed++;
      const b = inBin(c, bins);
      if (!b) return { why: "scan #" + c.seq + " still needs a bin choice" };
      if (b === "out") continue;
      if (c.qty !== 1) return { why: "scan #" + c.seq + " has quantity " + c.qty + ": push this batch in Scan & Identify yourself" };
      if (seen[it.batchItemId]) return { why: "two scans share one id" };
      seen[it.batchItemId] = 1; ids.push(Number(it.batchItemId)); copies += c.qty;
    }
    if (pushed) return { pushed: true, why: pushed + " scan(s) of this batch were already pushed once" };
    if (!ids.length) return { why: "no card of this batch is kept" };
    return { ids, copies, cards: ids.length };
  }

  /** A finished push's own report must say: all of them in Staged, none Live, none refused. "" when so. */
  function inPushDone(d, n) {
    if (!d || d.pushComplete !== true) return "the push didn't finish";
    const arr = (x) => (Array.isArray(x) ? x.length : x ? 1 : 0);
    if (Number(d.liveCount) > 0) return "TCGplayer says " + d.liveCount + " card(s) went straight to LIVE, which this page never asks for. Look at your Live inventory now";
    if (arr(d.itemsWithErrors)) return "TCGplayer refused " + arr(d.itemsWithErrors) + " card(s)";
    if (arr(d.itemsMissingPrices)) return arr(d.itemsMissingPrices) + " card(s) have no price in Scan & Identify";
    if (Number(d.stagedCount) !== n) return "TCGplayer staged " + d.stagedCount + " of " + n + " card(s)";
    return "";
  }

  // ---- Where the batch goes in the box (2027-01-01) ----
  // Derek: "at what point can cardcomp start doing this without me messaging you each time for it?" The Pull Sheet answers
  // a read-only "where would this go?" (op intakewhere); the page shows it and sends his pick as the answer to the sheet's
  // own batch question at filing. The sheet still works the numbers out itself, and the page says so when they differ.
  /** What to ask: the kept copies and their conditions. null when nothing is kept. */
  function inWhereAsk(cards, bins) {
    const kept = cards.filter((c) => { const b = inBin(c, bins); return b === "1" || b === "2"; });
    const n = kept.reduce((t, c) => t + c.qty, 0);
    const conds = [...new Set(kept.map((c) => String(c.cond || "").trim()).filter(Boolean))].sort();
    // the cards too (name, number, condition, copies), so the sheet can place a mixed scan and never offers a batch that
    // holds one of them in another condition (2027-01-01). sig changes when any of them does.
    const list = kept.map((c) => [String(c.name || "").slice(0, 200), String(c.num || "").slice(0, 40), String(c.cond || "").trim(), c.qty]);
    let h = 0; for (const ch of JSON.stringify(list)) h = (h * 31 + ch.charCodeAt(0)) | 0;
    // a kept card with no condition: no list, so the sheet answers the way it did before the list existed
    return n > 0 && conds.length ? { n, conds, cards: list.every((c) => c[0] && c[2]) ? list : undefined, sig: String(h) } : null;
  }
  /** The sheet's answer, cleaned: whole numbers and short column names only, at most 6 spots. null when it is not one. */
  function inWhereRead(r, n) {
    const int = (x) => (Number.isInteger(x) && x >= 0 && x < 1e6 ? x : null), col = (x) => (/^[\w .#-]{1,12}$/.test(String(x == null ? "" : x)) ? String(x) : null);
    if (!r || r.ok !== true || r.n !== n || !Array.isArray(r.options) || !r.fresh) return null;
    const opts = [];
    for (const o of r.options.slice(0, 6)) {
      const x = { batch: int(o && o.batch), col: col(o && o.col), start: int(o && o.start), end: int(o && o.end), left: int(o && o.left), shift: int(o && o.shift) };
      if (Object.values(x).some((v) => v == null) || !x.batch || !x.start || x.end !== x.start + n - 1 || opts.some((y) => y.batch === x.batch)) return null;
      opts.push(x);
    }
    const f = { batch: int(r.fresh.batch), col: col(r.fresh.col) || "", fits: r.fresh.fits === true };
    if (!f.batch) return null;
    return { n, options: opts, fresh: f, why: typeof r.why === "string" ? r.why.slice(0, 120) : "" };
  }
  /** The spot in one line. pick = a batch number, or "new". */
  function inWhereLine(w, pick) {
    const o = w.options.find((x) => String(x.batch) === String(pick));
    if (!o) return "New batch " + w.fresh.batch + (w.fresh.col ? " · back of column " + w.fresh.col : "") + " · #1 to " + w.n + (w.fresh.fits ? "" : " · that column is short of room");
    return "Behind batch " + o.batch + " · column " + o.col + " · #" + o.start + " to " + o.end + " · " +
      (o.shift ? o.shift + " card" + (o.shift === 1 ? "" : "s") + " behind it shift back" : "nothing behind it moves") + (o.left ? "" : " · sold out, keep its divider");
  }
  /** Did filing land on the spot he picked? "as" is the sheet's own word for where it filed ("81 #30-32" or "00082"). */
  function inWhereFiled(w, pick, as) {
    const t = String(as == null ? "" : as).trim(), o = w.options.find((x) => String(x.batch) === String(pick));
    if (o) return t === o.batch + " #" + o.start + "-" + o.end;
    return /^\d+$/.test(t) && parseInt(t, 10) === w.fresh.batch;
  }

  const api = { IN_CONDS, IN_COND_SHORT, inCondCan, inCondReach, inCondAllowed, inCondOf, inCondClean, inCondFill, inCondPlan, inCondBody, inCondDone, inCondTwins, inCondMix, inWhereAsk, inWhereRead, inWhereLine, inWhereFiled, IN_HEAD, QL, inPics, inAllowed, inPushAllowed, inPushPlan, inPushDone, inParse, inBin, inSkip, inSheetCsv, inPositions, inTopSeq, inBlock, inSaveBins, inTotals,
    IN_PX_HEAD, IN_FAR, inPxRows, inStagedCheck, inStagedSame, inUploadPlan, inUploadCSV, inCheckConverted, inStagedExact, inLiveCheck };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(root, api);
})(this);

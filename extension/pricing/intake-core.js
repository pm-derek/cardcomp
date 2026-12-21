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
  ];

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
  function inBin(c, bins) { if (c.bin !== "3") return c.bin; const b = bins && bins[c.seq]; return b === "1" || b === "2" ? b : b === "out" ? "out" : ""; }

  /** # from the front of each bin's stack (front = last scanned), counting copies, with the bins as chosen. Like the sheet. */
  function inPositions(cards, bins) {
    const by = {}, pos = {};
    cards.forEach((c) => { const b = inBin(c, bins); if (b && b !== "out") (by[b] = by[b] || []).push(c); });
    for (const b of Object.keys(by)) { let n = 0; by[b].slice().sort((x, y) => y.seq - x.seq).forEach((c) => { pos[c.seq] = n + 1; n += c.qty; }); }
    return pos;
  }

  /** What still stops a save, or "" when it can go to Batch Import. */
  function inBlock(cards, bins, unidentified) {
    if (unidentified > 0) return unidentified + " scan(s) not identified yet: identify or delete them in Scan & Identify, then Read again. The export leaves them out.";
    const open = cards.filter((c) => c.bin === "3" && !inBin(c, bins));
    if (open.length) return open.length + " bin 3 card(s) still need a choice: Bin 1, Bin 2 or leave out.";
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

  const api = { IN_HEAD, QL, inAllowed, inParse, inBin, inPositions, inBlock, inSaveBins, inTotals };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(root, api);
})(this);

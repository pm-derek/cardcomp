// "Other languages" page, the parts with no page or network (tested by scripts/lang-check.js).
// Derek, 2026-12-30: "I'm thinking about using the Roka Sifter to scan Japanese cards. It won't match it correctly to
// English, so we can use our CardComp to look at every card and do some matching on our end ... I'll need to see the
// scanned image compared to the CardComp image." Scan & Identify knows English Pokemon only: a Japanese, Chinese or Korean
// scan comes back as an English card (often the same art) or as "not identified" with a guess (his test batch, 2026-12-30:
// 4 of 5 such guesses were other cards). This page reads each scan photo, proposes the card, and he confirms every one.
// Reads only. Nothing here lists, prices or pushes anything.
(function (root) {
  const LG_SCAN = "https://ql-api.tcgplayer.com/images/";
  /** The scan photo of one batch item (446 x 600, no login needed), or "" when the ids are not plain numbers. */
  function lgScanUrl(batchId, itemId) {
    return /^\d{1,12}$/.test(String(batchId)) && /^\d{1,15}$/.test(String(itemId)) ? LG_SCAN + batchId + "/" + itemId + "/thumb.jpg" : "";
  }
  const pidOk = (p) => /^\d{1,9}$/.test(String(p == null ? "" : p));
  /** TCGplayer's own picture of a product, large. */
  function lgProductPic(pid) { return pidOk(pid) ? "https://tcgplayer-cdn.tcgplayer.com/product/" + pid + "_in_1000x1000.jpg" : ""; }

  // What the reader is asked about a flat scan (the stream reader's prompt is about a hand-held card on camera).
  const LG_SYSTEM = "You read one Pokemon trading card from a flat scanner photo. Read only what is printed on the card. Never guess a number or code you cannot read: return an empty string instead.";
  const LG_ASK = `Return what is printed on this card:
- visible: false if the photo shows no single card front
- item: "card"
- name: the card name in English (for a Japanese, Chinese or Korean card, the English name of that Pokemon or trainer card), with prefixes and suffixes such as Mega, Team Rocket's, ex, EX, GX, V, VMAX, VSTAR, LV.X
- lang: en, jp, zh (Chinese) or ko (Korean), or other. Say jp only when you can see kana (あ, ア) on the card; Chinese cards use only Chinese characters with no kana; Korean uses Hangul (한). Never decide from the art or the layout
- num: the collector number at the bottom, the part before the slash, exactly as printed (e.g. 309, 001, SV049); "" if unreadable
- total: the digits after the slash (e.g. 190); "" if none or unreadable
- rarity: the rarity letters or symbol printed beside the number (e.g. S, SR, HR, AR, SAR, UR, C, U, R); "" if none
- stamp: any stamp or logo printed on the art or text box; "" if none
- finish: holo, reverse holo, non-holo or unknown
- set: the small set code printed in the bottom corner near the number (e.g. sv4a, SM12a, s8b, CSV5C); "" if there is none. Do not name a set you only think it is
- ptype: ""
- conf: 0 to 1 that name and number are right
- box: []`;

  const bare = (v) => String(v == null ? "" : v).trim().toUpperCase().replace(/^0+(?=.)/, "");
  const words = (s) => String(s || "").toLowerCase().replace(/[’']/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  const codeOf = (set) => { const m = /^([A-Za-z0-9-]+):/.exec(String(set || "")); return m ? m[1].toLowerCase() : ""; };
  /** The total a Japanese catalog name carries ("Ditto 309 190" -> "190"), or "". */
  function lgTotalOf(card) {
    const m = /(?:^|\s)(\d{1,3})\s+(\d{1,3})\s*$/.exec(String(card && card.n || ""));
    return m && bare(m[1]) === bare(card.num) ? bare(m[2]) : "";
  }
  function nameAgrees(readName, card) {
    const a = words(readName).filter((w) => !/^\d+$/.test(w)), b = new Set(words(card && card.n));
    return a.length > 0 && a.every((w) => b.has(w));
  }

  /** The Japanese cards of the catalog, by bare number. cards: data.json's list. */
  function lgIndex(cards) {
    const by = new Map(); let n = 0;
    for (const c of cards || []) {
      if (!c || c.lang !== "jp" || c.sealed || c.kind === "sealed" || !pidOk(c.pid)) continue;
      const k = bare(c.num); if (!k) continue;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(c); n++;
    }
    return { by, n };
  }

  /** A Japanese scan -> { pick, also, why }. pick is a card only when the printed number plus the printed set code or the
   *  printed total names exactly one catalog card (his rule: for Japanese trust the number over the name; a name alone is
   *  never a pick). also: other cards with that number whose name fits, for him to choose from; never chosen for him. */
  function lgMatchJp(read, idx) {
    const num = bare(read && read.number), tot = bare(read && read.total), code = String(read && read.set || "").trim().toLowerCase();
    if (!num) return { pick: null, also: [], why: "The number on the scan couldn't be read." };
    const pool = (idx && idx.by.get(num)) || [];
    if (!pool.length) return { pick: null, also: [], why: "No Japanese card numbered " + num + " in CardComp (cards under $1.50 are not in it)." };
    const byCode = code ? pool.filter((c) => codeOf(c.s) === code) : [];
    const byTot = tot ? pool.filter((c) => lgTotalOf(c) === tot) : [];
    let hit = byCode.length ? byCode : byTot;
    if (byCode.length && byTot.length) { const both = byCode.filter((c) => byTot.includes(c)); if (both.length) hit = both; }
    if (hit.length === 1) {
      const c = hit[0], nm = nameAgrees(read.name, c);
      return { pick: c, also: [], sure: nm, why: nm ? "" : "The number fits this card, but the scan's name reads \"" + String(read.name || "").slice(0, 60) + "\". Look closely." };
    }
    const named = (hit.length ? hit : pool).filter((c) => nameAgrees(read.name, c)).slice(0, 6);
    return { pick: null, also: named, why: hit.length > 1 ? hit.length + " Japanese cards carry this number and set. Pick the one that matches, or none."
      : named.length ? "The set on the scan couldn't be matched. These share its number and name." : "Number " + num + " exists in CardComp, but not with this name or set." };
  }

  /** "Excadrill (Secret)" / "Houndour - 204/197" -> "Excadrill Secret" / "Houndour": the name part of his photo-listing titles. */
  function lgCleanName(name) {
    return String(name || "").replace(/\s+-\s+[A-Za-z]{0,4}\d+[A-Za-z]?(?:\/[A-Za-z]{0,3}\d+)?\s*$/, "").replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  }
  const COND = { "near mint": "NM", "lightly played": "LP", "moderately played": "MP", "heavily played": "HP", "damaged": "DMG" };
  /** His photo-listing title ("**CHINESE** NM Excadrill Secret 152/150"): language, condition, English name, the number
   *  printed on THIS card (2026-12-30 recording). "" when a part is missing: never a made-up number. */
  function lgTitle(lang, cond, englishName, read) {
    const tag = lang === "zh" ? "**CHINESE**" : lang === "ko" ? "**KOREAN**" : "";
    const c = COND[String(cond || "").toLowerCase().replace(/\s+(holofoil|foil|reverse holofoil|unlimited.*|1st edition.*)$/, "")] || "";
    const nm = lgCleanName(englishName), num = String(read && read.number || "").trim(), tot = String(read && read.total || "").trim();
    if (!tag || !c || !nm || !num) return "";
    return tag + " " + c + " " + nm + " " + num + (tot ? "/" + tot : "");
  }

  /** One row of the review: what CardComp proposes for a scan, from its reading and the sifter's own match.
   *  item: a matched-items / unidentified-items row. Never returns a confirmed card: he taps. */
  function lgPropose(item, read, idx) {
    const roca = { name: String(item && item.name || ""), pid: pidOk(item && (item.legacyId || item.legacyCatalogId)) ? String(item.legacyId || item.legacyCatalogId) : "",
      set: String(item && (item.setName || item.setAbbreviation) || ""), num: String(item && item.cardNumber || ""), sure: !!(item && item.matched !== false && /^(good|great|excellent)$/i.test(String(item.confidence || ""))) };
    const out = { seq: Number(item && item.sequenceId) || 0, id: Number(item && item.batchItemId) || 0, cond: String(item && item.condition || ""), roca, lang: "", pick: null, also: [], flags: [], title: "" };
    if (!read || read.error || read.card_visible === false || !read.name) { out.flags.push(read && read.error ? "Couldn't read this scan: " + read.error : "The scan couldn't be read."); return out; }
    const lang = ["en", "jp", "zh", "ko"].includes(read.language) ? read.language : "";
    out.lang = lang; out.read = { name: String(read.name || ""), number: String(read.number || ""), total: String(read.total || ""), set: String(read.set || "") };
    if (!lang) { out.flags.push("Language not clear on the scan."); return out; }
    const rocaAgrees = roca.name && nameAgrees(read.name, { n: lgCleanName(roca.name) }) || (roca.name && nameAgrees(lgCleanName(roca.name), { n: read.name }));
    if (lang === "jp") {
      const m = lgMatchJp(read, idx);
      out.pick = m.pick ? { kind: "jp", pid: String(m.pick.pid), name: m.pick.n, set: m.pick.s, num: String(m.pick.num), sure: !!m.sure } : null;
      out.also = m.also.map((c) => ({ kind: "jp", pid: String(c.pid), name: c.n, set: c.s, num: String(c.num) }));
      if (m.why) out.flags.push(m.why);
      return out;
    }
    if (lang === "en") { out.flags.push("English card: it belongs in a normal intake batch, not here."); return out; }   // nothing to confirm on this page
    // Chinese / Korean (and English): the listing goes on the English card's page, and the sifter's art match names it.
    if (roca.pid) out.pick = { kind: "en", pid: roca.pid, name: roca.name, set: roca.set, num: roca.num, sure: false };
    if (!roca.pid) out.flags.push("The sifter gave no card for this scan.");
    else if (!rocaAgrees) out.flags.push("The scan reads \"" + out.read.name.slice(0, 60) + "\", the sifter says \"" + roca.name.slice(0, 60) + "\". They disagree.");
    else if (!roca.sure) out.flags.push("The sifter wasn't sure of this one.");
    if (lang !== "en" && roca.pid) out.title = lgTitle(lang, out.cond, roca.name, out.read);
    return out;
  }

  const tsv = (v) => String(v == null ? "" : v).replace(/[\t\r\n]+/g, " ");
  /** The confirmed cards in stack order, tab-separated, for pasting into a sheet. picks: { itemId: {pid,...} }. */
  function lgList(rows, picks) {
    const out = [["#", "Language", "Card", "Set", "Number", "TCGplayer product", "Condition", "Listing title"].join("\t")];
    for (const r of rows.slice().sort((a, b) => a.seq - b.seq)) {
      const p = picks && picks[r.id]; if (!p || !pidOk(p.pid)) continue;
      out.push([r.seq, { jp: "Japanese", zh: "Chinese", ko: "Korean", en: "English" }[r.lang] || "", p.name, p.set, p.num, p.pid, r.cond, p.kind === "en" ? r.title : ""].map(tsv).join("\t"));
    }
    return out.join("\n");
  }

  const api = { LG_SYSTEM, LG_ASK, lgScanUrl, lgProductPic, lgIndex, lgTotalOf, lgMatchJp, lgCleanName, lgTitle, lgPropose, lgList };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(root, api);
})(this);

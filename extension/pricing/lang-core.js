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
- lang: en, jp, zh (Chinese), ko (Korean), es (Spanish), de (German), it (Italian), pt (Portuguese), fr (French), or other. Say jp only when you can see kana (あ, ア) on the card; Chinese cards use only Chinese characters with no kana; Korean uses Hangul (한). For a card in Latin letters decide from the attack and rules text (the words printed at the bottom of every card are the surest: Spanish "Debilidad", "Retirada"; German "Schwäche", "Rückzug"; Italian "Debolezza", "Ritirata"; Portuguese "Fraqueza", "Recuo"; French "Faiblesse", "Retraite"; older cards also print the evolution line at the top: Italian "Evolve da", Spanish "Evoluciona de", German "Entwickelt sich aus", Portuguese "Evolui de", French "Évolution de"; a Trainer or Energy card has none of them: decide from its rules text, e.g. Spanish "Daño", "Energía", German "Schaden", "Energie", "Fähigkeit"; say other only when the text is in none of these languages or cannot be read), not from the Pokemon's name. Never decide from the art or the layout
- num: the collector number at the bottom, the part before the slash, exactly as printed (e.g. 309, 001, SV049); "" if unreadable. Chinese Gem Pack cards print four digits, sometimes with a gap, before the slash ("11 07/07" is num 1107, total 07): return all four digits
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
  const codeOf = (set) => { const m = /^([A-Za-z0-9+-]+):/.exec(String(set || "")); return m ? m[1].toLowerCase() : ""; };
  /** The total a Japanese catalog name carries ("Ditto 309 190" -> "190"), or "". */
  function lgTotalOf(card) {
    const m = /(?:^|\s)(\d{1,3})\s+(\d{1,3})\s*$/.exec(String(card && card.n || ""));
    return m && bare(m[1]) === bare(card.num) ? bare(m[2]) : "";
  }
  const nameWords = (s) => words(s).filter((w) => !/^\d+$/.test(w));
  /** Every word of the scan's name is in the card's name (the card may say more: "Pidgey Master Ball Pattern"). */
  function nameAgrees(readName, card) {
    const a = nameWords(readName), b = new Set(words(card && card.n));
    return a.length > 0 && a.every((w) => b.has(w));
  }
  /** The two names are the same words. A catalog name that says more ("Master Ball Pattern", "Mirror Holofoil") is another
   *  version of the card: cards under $1.50 are not in the catalog, so the special version is often the only one on a number. */
  function nameSame(readName, card) {
    const a = nameWords(readName).sort().join(" "), b = nameWords(card && card.n).sort().join(" ");
    return !!a && a === b;
  }

  /** CardComp's own table of which Japanese sets an English set was made from (EN_TO_JP_NAMES in index.html: one copy, read
   *  from the page, never kept here). -> { "team rocket": ["Rocket Gang"], ... } or null when it can't be read. */
  function lgParseTwins(html) {
    const m = /const EN_TO_JP_NAMES = (\{[\s\S]*?\n\});/.exec(String(html || "")); if (!m) return null;
    const t = m[1].split("\n").map((l) => l.replace(/^\s*\/\/.*$/, "").replace(/\s\/\/ .*$/, "")).join("\n").replace(/,(\s*[}\]])/g, "$1");
    try {
      const o = JSON.parse(t), out = Object.create(null);   // no inherited keys: a set named "constructor" finds nothing
      for (const k of Object.keys(o)) if (Array.isArray(o[k]) && o[k].every((x) => typeof x === "string")) out[String(k).toLowerCase()] = o[k];
      return Object.keys(out).length ? out : null;
    } catch (_) { return null; }
  }

  /** The Japanese cards of the catalog, by bare number. cards: data.json's list. multi: set codes that name more than one set. */
  function lgIndex(cards) {
    const by = new Map(), sets = {}, noNum = [], enSet = new Map(), enSame = new Map(), jpPid = new Map(), all = [], prints = new Map(); let n = 0;
    for (const c of cards || []) {
      // the printings of each TCGplayer product (Holofoil, Reverse Holofoil, 1st Edition, Shadowless ...), for his own pick on
      // a row (lgPrints). A folded printing with its own product belongs to that product, not to the card's main one.
      if (c && !c.sealed && c.kind !== "sealed" && pidOk(c.pid)) for (const k in (c.px || {})) { const q = c.px[k] && c.px[k].p, pid = String(pidOk(q) ? q : c.pid); if (!prints.has(pid)) prints.set(pid, []); if (!prints.get(pid).some((x) => x.k === k)) prints.get(pid).push({ k: String(k).slice(0, 60), m: Number(c.px[k] && c.px[k].m) || 0 }); }
      if (c && !c.sealed && c.kind !== "sealed" && pidOk(c.pid) && c.n) all.push(c);   // for his own search (lgFind)
      // English cards: product -> set name, so the sifter's English match can vote on which Japanese set (lgPropose)
      if (c && (c.lang || "en") === "en" && c.s) { const sk = String(c.s).toLowerCase() + "|" + nameWords(c.n).sort().join(" "); enSame.set(sk, (enSame.get(sk) || 0) + 1); if (pidOk(c.pid)) enSet.set(String(c.pid), String(c.s).toLowerCase()); for (const k in (c.px || {})) { const q = c.px[k] && c.px[k].p; if (pidOk(q)) enSet.set(String(q), String(c.s).toLowerCase()); } }
      if (!c || c.lang !== "jp" || c.sealed || c.kind === "sealed" || !pidOk(c.pid)) continue;
      jpPid.set(String(c.pid), c);
      const k = bare(c.num); if (!k) { noNum.push(c); continue; }   // old sets (1996-2008) carry no card number
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(c); n++;
      const code = codeOf(c.s); if (code) (sets[code] = sets[code] || new Set()).add(c.s);
    }
    return { by, n, noNum, jpPid, enSet, enSame, all, prints, twins: null, multi: new Set(Object.keys(sets).filter((k) => sets[k].size > 1)) };
  }

  /** A Japanese scan -> { pick, also, why }. pick is a card only when the printed number plus the printed set code (or,
   *  with no code on the card, the printed total) names exactly one catalog card AND that card's name is the scan's name
   *  (his rules: for Japanese trust the number over the name; a name alone is never a pick; blank beats wrong).
   *  A set code that was read and fits no card, a code two sets share, a total that disagrees, or a catalog name that says
   *  more than the scan's (another version) never picks: those cards go to `also`, for him to choose or refuse. */
  function lgMatchJp(read, idx) {
    const num = bare(read && read.number), tot = bare(read && read.total), code = String(read && read.set || "").trim().toLowerCase();
    const none = (why, also, cap) => ({ pick: null, also: (also || []).slice(0, cap || 6), why });
    // Old Japanese cards print the Pokedex number ("No. 062"), not a card number, and CardComp lists them with no number.
    // Derek's first real batch, 2026-12-31: Poliwrath (Expansion Pack) read as "062" and was offered only the SV2a card
    // numbered 62; Dark Magneton and Typhlosion the same way. A name is never a sure pick, so these are CHOICES, oldest first.
    const old = !code && !tot ? ((idx && idx.noNum) || []).filter((c) => nameSame(read.name, c)).sort((a, b) => (a.y || 9999) - (b.y || 9999)) : [];
    // up to 10 old choices (Pikachu has 7; the catalog's year is wrong on some promos, so none may be cut silently): says so when more exist
    const OLDCAP = 10, OLD = "Old Japanese cards print a Pokedex number, not a card number, so the number can't pick the card. These are the Japanese cards with this name and no card number: pick the one that matches your scan, or none." +
      (old.length > OLDCAP ? " " + (old.length - OLDCAP) + " more are not shown: choose None of these if yours isn't here." : "");
    if (!num) return none(old.length ? OLD : "The number on the scan couldn't be read.", old, OLDCAP);
    const pool = (idx && idx.by.get(num)) || [];
    if (!pool.length) return none(old.length ? OLD : "No Japanese card numbered " + num + " in CardComp (cards under $1.50 are not in it).", old, OLDCAP);
    const named = pool.filter((c) => nameAgrees(read.name, c));
    // Derek's Shaymin, 2026-12-31: read "Shaymin (Sky Forme) 001/009", the catalog card is "Icy Skys Shaymin" number 1. The
    // number fits and the names share the Pokemon's name but are not the same words: a CHOICE with the reason, never a pick.
    // words many unrelated cards share (review, 2026-12-31: "Gyarados VMAX" on a misread number offered three other VMAX cards)
    const GEN = new Set(("forme form pattern ball master poke dark light shining mega team rocket rockets full secret rare holo promo energy delta species vmax vstar union " +
      "plasma alolan galarian hisuian paldean pokemon magmas magma aquas aqua professor professors technical machine basic tapu prism star trainer radiant origin gigantamax " +
      "single rapid strike fusion tera ancient future special break prime level crystal lance stadium item supporter tool research orders gang galactic flare skull " +
      "erikas brocks mistys surges sabrinas kogas blaines giovannis lillies marnies cynthias steves hops ethans iono ionos arvens").split(" "));
    const rw = nameWords(read.name).filter((w) => w.length >= 4 && !GEN.has(w));
    const nearAll = named.length ? [] : pool.filter((c) => { const b = new Set(words(c.n)); return rw.some((w) => b.has(w)); });
    const near = nearAll.length > 6 ? [] : nearAll;   // more than 6 share the word: the word says nothing, offer none
    const NEAR = (near.length === 1 ? "This card has" : "These cards have") + " number " + num + (tot ? ", but the set couldn't be matched from the scan and" : ", but") + " CardComp's name is not the name read on the scan. Pick only if the art matches, or none.";
    let hit;
    if (code) {
      const byCode = pool.filter((c) => codeOf(c.s) === code);
      if (!byCode.length) return none("CardComp has no card numbered " + num + " in set " + code.toUpperCase() + "." + (named.length ? " These share its number and name, in other sets." : ""), named);
      if (idx.multi && idx.multi.has(code)) return none("More than one set uses the code " + code.toUpperCase() + ". Pick the one that matches, or none.", byCode.filter((c) => nameAgrees(read.name, c)));
      hit = tot ? byCode.filter((c) => !lgTotalOf(c) || lgTotalOf(c) === tot) : byCode;
      if (!hit.length) return none("The set code and the number on the scan don't fit the same card in CardComp.", named);
    } else {
      if (!tot) {
        if (!old.length) return none(named.length ? "No set code or total could be read. These share its number and name." : near.length ? NEAR : "Number " + num + " exists in CardComp, but not with this name.", named.length ? named : near);
        const newer = named.slice(0, 2);   // newer cards that happen to carry the Pokedex number, after the old ones
        return none(OLD + (newer.length ? " The last " + (newer.length === 1 ? "one is a newer card that carries" : newer.length + " are newer cards that carry") + " this number." : ""), old.slice(0, OLDCAP).concat(newer), OLDCAP + 2);
      }
      hit = pool.filter((c) => lgTotalOf(c) === tot);
      if (!hit.length) return none(named.length ? "The set on the scan couldn't be matched. These share its number and name." : near.length ? NEAR : "Number " + num + " exists in CardComp, but not with this name or set.", named.length ? named : near);
    }
    if (hit.length > 1) { const fit = hit.filter((c) => nameAgrees(read.name, c)); return none(fit.length ? hit.length + " Japanese cards carry this number and set. Pick the one that matches, or none." : hit.length + " Japanese cards carry this number, none with this name.", fit); }
    const c = hit[0];
    if (nameSame(read.name, c)) return { pick: c, also: [], why: "" };
    if (nameAgrees(read.name, c)) return none("CardComp only has \"" + String(c.n).slice(0, 60) + "\" on this number. A plain copy may be a different, cheaper card that is not in CardComp.", [c]);
    return none("The number fits this card, but the scan's name reads \"" + String(read.name || "").slice(0, 60) + "\". Look closely.", [c]);
  }

  /** "Excadrill (Secret)" / "Houndour - 204/197" -> "Excadrill Secret" / "Houndour": the name part of his photo-listing titles. */
  function lgCleanName(name) {
    return String(name || "").replace(/\s+-\s+[A-Za-z]{0,4}\d+[A-Za-z]?(?:\/[A-Za-z]{0,3}\d+)?\s*$/, "").replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  }
  // His photo-listing tag per language (Derek, 2026-12-31, on Spanish and German: "yes would title it the same way")
  const LG_TAGS = { zh: "**CHINESE**", ko: "**KOREAN**", es: "**SPANISH**", de: "**GERMAN**", it: "**ITALIAN**", pt: "**PORTUGUESE**", fr: "**FRENCH**" };   // the last three: Derek, 2027-01-01, "possibly German or Spanish, Portuguese, Italian"; titled like the others (Claude's reading, told him)
  const LG_LANGS = { jp: "Japanese", zh: "Chinese", ko: "Korean", es: "Spanish", de: "German", it: "Italian", pt: "Portuguese", fr: "French", en: "English" };
  const COND = { "near mint": "NM", "lightly played": "LP", "moderately played": "MP", "heavily played": "HP", "damaged": "DMG" };
  /** His photo-listing title ("**CHINESE** NM Excadrill Secret 152/150"): language, condition, English name, the number
   *  printed on THIS card (2026-12-30 recording). "" when a part is missing: never a made-up number. */
  function lgTitle(lang, cond, englishName, read) {
    const tag = LG_TAGS[lang] || "";
    const c = COND[String(cond || "").toLowerCase().replace(/\s+(holofoil|foil|reverse holofoil|unlimited.*|1st edition.*)$/, "")] || "";
    const nm = lgCleanName(englishName), num = String(read && read.number || "").trim(), tot = String(read && read.total || "").trim();
    if (!tag || !c || !nm || !num) return "";
    return tag + " " + c + " " + nm + " " + num + (tot ? "/" + tot : "");
  }

  /** One row of the review: what CardComp proposes for a scan, from its reading and the sifter's own match.
   *  item: a matched-items / unidentified-items row. Never returns a confirmed card: he taps. */
  /** His own search of CardComp's card list for one scan (Derek, 2027-01-02: "let me have the ability to search for the card
   *  manually ... and then we can set it that way"). kind "jp": Japanese cards; "en": English cards (the page a Chinese,
   *  Korean or European-language copy is listed on). Every word he types must be in the card's name, set or number. Nothing
   *  is guessed: under two letters, or no card with all the words, gives []. Newest first after exact-number and name-start
   *  hits. A printing with its own TCGplayer product is its own line. */
  const plain = (v) => String(v == null ? "" : v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’`.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const unzero = (w) => /^\d+$/.test(w) ? w.replace(/^0+(?=.)/, "") : w;
  /** { list, near }. near: no card had every word, so these have all but one (three words or more typed); the page says so.
   *  "4/102" searches the number 4: the catalog carries no totals, so the total would only find look-alikes (review). */
  function lgFind(idx, kind, query, limit) {
    const ws = plain(String(query == null ? "" : query).slice(0, 200).replace(/([0-9a-z]+)\s*\/\s*[0-9a-z]+/gi, "$1 ")).split(" ").filter(Boolean).map(unzero), res = { list: [], near: false };
    if (!idx || !Array.isArray(idx.all) || (kind !== "jp" && kind !== "en") || !ws.length || ws.join("").length < 2) return res;
    const full = [], part = [], need = ws.length >= 3 ? ws.length - 1 : ws.length, names = ws.filter((w) => !/^\d+$/.test(w));
    for (const c of idx.all) {
      if ((c.lang || "en") !== kind || c.game) continue;   // Pokemon cards only: other games carry a game
      const name = plain(c.n), num = unzero(plain(c.num)), toks = (name + " " + plain(c.s) + " " + plain(c.num)).split(" ").filter(Boolean).map(unzero);
      // a number is a whole word of the card, letters are the start of one ("ex" is not Exeggutor)
      const hit = (w) => /^\d+$/.test(w) ? toks.indexOf(w) >= 0 : toks.some((t) => t.indexOf(w) === 0);
      const n = ws.filter(hit).length; if (n < need || (names.length && !names.some(hit))) continue;
      const score = (ws.some((w) => /\d/.test(w) && w === num) ? 4 : 0) + (names.length && name.indexOf(names[0]) === 0 ? 2 : 0) + (name === names.join(" ") ? 1 : 0);
      const base = { kind, name: String(c.n), set: String(c.s || ""), num: String(c.num || ""), year: Number(c.y) || 0, score };
      const into = n === ws.length ? full : part;
      into.push(Object.assign({ pid: String(c.pid), note: "" }, base));
      const own = {}; for (const k in (c.px || {})) { const q = c.px[k] && c.px[k].p; if (pidOk(q) && String(q) !== String(c.pid)) (own[q] = own[q] || []).push(k); }
      for (const q of Object.keys(own)) into.push(Object.assign({ pid: String(q), note: own[q].join(", ") }, base));
    }
    const out = full.length ? full : part; res.near = !full.length && part.length > 0;
    out.sort((x, y) => y.score - x.score || y.year - x.year || x.name.localeCompare(y.name) || x.set.localeCompare(y.set));
    res.list = out.slice(0, Math.max(1, Math.min(Number(limit) || 40, 80)));
    return res;
  }
  function lgPropose(item, read, idx) {
    const roca = { name: String(item && item.name || ""), pid: pidOk(item && (item.legacyId || item.legacyCatalogId)) ? String(item.legacyId || item.legacyCatalogId) : "",
      set: String(item && (item.setName || item.setAbbreviation) || ""), num: String(item && item.cardNumber || ""),
      matched: !!(item && item.matched !== false), sure: !!(item && item.matched !== false && /^(good|great|excellent)$/i.test(String(item.confidence || ""))) };
    const out = { seq: Number(item && item.sequenceId) || 0, id: Number(item && item.batchItemId) || 0, cond: String(item && item.condition || ""), roca, lang: "", pick: null, also: [], flags: [] };
    if (!read || read.error || read.blank || read.card_visible === false || !read.name) {
      out.flags.push(read && read.error ? "Couldn't read this scan: " + read.error : "The scan couldn't be read.");
      // A scan the reader could not read can still be finished by hand (Derek, 2027-01-02: "redeem this batch and not set
      // anything aside"): once HE has chosen its language (never the reader's own guess on a failed reading), the row carries
      // that language and the number he types, so he can search for the card himself. Nothing is proposed.
      if (read && read.langByHand && Object.prototype.hasOwnProperty.call(LG_LANGS, read.language)) {
        out.lang = read.language; out.unread = true; out.read = { name: "", number: String(read.numByHand ? read.number || "" : ""), total: String(read.numByHand ? read.total || "" : ""), set: "", finish: "" };
        if (out.lang !== "en") out.flags.push("Find the card yourself: press Find it myself." + (LG_TAGS[out.lang] ? " Type the number printed on the card in the box above for the listing title." : ""));
      }
      return out;
    }
    const lang = Object.prototype.hasOwnProperty.call(LG_LANGS, read.language) ? read.language : "";
    out.lang = lang; out.read = { name: String(read.name || ""), number: String(read.number || ""), total: String(read.total || ""), set: String(read.set || ""), finish: String(read.finish || "") };
    if (!lang) { out.flags.push("Language not clear on the scan. Choose it on the tag above the name."); return out; }
    if (lang === "jp") {
      const m = lgMatchJp(read, idx), card = (c) => ({ kind: "jp", pid: String(c.pid), name: c.n, set: c.s, num: String(c.num), title: "" });
      out.pick = m.pick ? card(m.pick) : null; out.also = m.also.map(card);
      if (m.why) out.flags.push(m.why);
      // Derek, 2026-12-31: "deduce it from the roca's identification of card name to help triangulate in addition to the photo
      // match". The sifter matched the ART to an English card; when its name agrees with the scan's, the Japanese set that
      // English set was made from goes first among the choices and says so. A vote only: it is never the pick.
      // Only a scan the sifter identified itself votes (its "not identified" guesses were other cards 4 times of 5), and
      // only when the two names are the same words: "Dark Raichu" never votes for Raichu.
      if (!out.pick && out.also.length && roca.pid && roca.matched && idx && idx.twins && idx.enSet) {
        const es = idx.enSet.get(roca.pid), js = es && idx.twins[es], clean = lgCleanName(roca.name);
        if (Array.isArray(js) && nameSame(read.name, { n: clean })) {
          const hit = out.also.filter((c) => js.includes(c.set));
          // Derek's Typhlosion, 2026-12-31: Neo Genesis has two Typhlosions with different art, CardComp's Japanese twin set
          // only one, and the mark sat on the wrong art (his card was the Neo Premium File 1 reprint). A set can only vote
          // for a card when it has ONE card of that name; otherwise the page says why it can't.
          const same = (idx.enSame && idx.enSame.get(es + "|" + nameWords(clean).sort().join(" "))) || 0;
          if (hit.length && same > 1) out.flags.push("The sifter matched this art to " + roca.name.slice(0, 60) + " in " + (roca.set || es).slice(0, 40) + ", but that set has " + same + " cards with this name, so it can't point to one. Compare the art.");
          else if (hit.length && same === 1) { hit.forEach((c) => { c.likely = true; }); out.also = hit.concat(out.also.filter((c) => !c.likely));
            out.flags.push("The sifter matched this art to " + roca.name.slice(0, 60) + " in " + (roca.set || es).slice(0, 40) + ", which points to the choice marked \"Sifter agrees\". The same art can be reprinted in another set: compare the art and the set symbol before you tap."); }
        }
      }
      return out;
    }
    if (lang === "en") { out.flags.push("English card: it belongs in a normal intake batch, not here."); return out; }   // nothing to confirm on this page
    // Chinese / Korean: the listing goes on the English card's page. The sifter's art match names that card, but only a
    // match it identified itself, whose name the scan agrees with, is offered as the pick (his test batch: 4 of 5 "not
    // identified" guesses were other cards). Anything less is shown as a choice with the reason, never as the pick.
    if (!roca.pid) { out.flags.push("The sifter gave no card for this scan."); return out; }
    const clean = lgCleanName(roca.name), agrees = nameAgrees(read.name, { n: clean }) || nameAgrees(clean, { n: read.name });
    const en = { kind: "en", pid: roca.pid, name: roca.name, set: roca.set, num: roca.num, title: lgTitle(lang, out.cond, roca.name, out.read) };
    if (roca.matched && agrees) { out.pick = en; if (!roca.sure) out.flags.push("The sifter wasn't sure of this one."); if (!en.title) out.flags.push("No listing title: the number on the scan couldn't be read."); return out; }
    // Derek's Excadrill and Geeta, 2026-12-31: number read right, name read as another card; he confirmed the sifter's card and
    // got no title. The title uses the SIFTER's card name and the printed number, so it stays; the row says the names differ.
    out.also = [en];
    out.flags.push(!agrees ? "The scan reads \"" + out.read.name.slice(0, 60) + "\", the sifter says \"" + roca.name.slice(0, 60) + "\". They disagree." : "The sifter didn't identify this scan. This is only its guess.");
    return out;
  }

  const tsv = (v) => { const t = String(v == null ? "" : v).replace(/[\t\r\n]+/g, " "); return /^[=+\-@]/.test(t) ? "'" + t : t; };   // never a sheet formula
  /** The confirmed cards in stack order, tab-separated, for pasting into a sheet. picks: { itemId: {pid,...} }. */
  function lgList(rows, picks, prints) {
    const out = [["#", "Language", "Card", "Set", "Number", "TCGplayer product", "Condition", "Finish on the scan", "Listing title", "Printing"].join("\t")];
    for (const r of rows.slice().sort((a, b) => a.seq - b.seq)) {
      const p = picks && picks[r.id]; if (!p || !pidOk(p.pid)) continue;
      out.push([r.seq, LG_LANGS[r.lang] || "", p.name, p.set, p.num, p.pid, r.cond, r.read ? r.read.finish : "", p.kind === "en" ? p.title || "" : "", prints && prints[r.id] != null && prints[r.id] !== "?" ? prints[r.id] || "Normal" : ""].map(tsv).join("\t"));
    }
    return out.join("\n");
  }

  /** The reading with his own corrections on top (language, number, total typed on the row). Only those three can be changed. */
  function lgFixed(read, fix) {
    if (!fix || (!read && !Object.prototype.hasOwnProperty.call(LG_LANGS, fix.lang))) return read;
    const o = Object.assign({}, read), t = (v, n) => String(v == null ? "" : v).replace(/[^0-9A-Za-z]/g, "").slice(0, n);
    if (Object.prototype.hasOwnProperty.call(LG_LANGS, fix.lang)) { o.language = fix.lang; o.langByHand = true; }
    if (fix.number != null) { o.number = t(fix.number, 12); o.numByHand = true; }
    if (fix.total != null) { o.total = t(fix.total, 6); o.numByHand = true; }
    return o;
  }

  // ---- the Japanese upload file (Derek, 2026-12-31: "listing japanese cards is easy its an upload csv file since tcgp has a sku
  // for pokemon japan"). The page only MAKES the file: he imports it into Staged and moves it to Live himself. ----
  const LG_CONDS = { NM: "Near Mint", LP: "Lightly Played", MP: "Moderately Played", HP: "Heavily Played", DMG: "Damaged" };
  /** "Near Mint Holofoil" / "Lightly Played" -> "NM" / "LP"; "" when it names none of the five. */
  function lgCondCode(text) {
    const t = String(text || "").toLowerCase();
    return Object.keys(LG_CONDS).find((k) => t === k.toLowerCase() || t.startsWith(LG_CONDS[k].toLowerCase())) || "";
  }
  const LG_FILE_HEAD = ["TCGplayer Id", "Product Line", "Set Name", "Product Name", "Title", "Number", "Rarity", "Condition", "TCG Market Price", "TCG Direct Low",
    "TCG Low Price With Shipping", "TCG Low Price", "Total Quantity", "Add to Quantity", "TCG Marketplace Price", "Photo URL"];
  const csvCell = (v) => { let t = String(v == null ? "" : v).replace(/[\r\n]+/g, " "); if (/^[=+\-@\t]/.test(t)) t = "'" + t; return /[",]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const printKey = (p) => String(p || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  /** One printing under any spelling: TCGplayer's "" and the catalog's "Normal" are the same printing. */
  const lgPrintKey = (p) => printKey(p) || "normal";
  /** The printings CardComp knows for a TCGplayer product: [{ k: "Reverse Holofoil", m: market }]. Empty when it knows none. */
  const lgPrints = (idx, pid) => (idx && idx.prints && idx.prints.get(String(pid))) || [];
  /** The upload file for the confirmed JAPANESE cards. rows: lgPropose rows (cond = the condition he sees on the row);
   *  picks: his confirmed cards; skus: { pid: [{ s, c, p }] } as TCGplayer lists them (tcgSkus); prices: { itemId: dollars };
   *  idx: the catalog. A card goes in only with exactly ONE TCGplayer id for its condition and a price he can see on the
   *  row: anything less is left out with the reason (blank beats wrong). Copies of one id are added up; two copies of one id
   *  with different prices are both left out, because TCGplayer keeps one price per id. */
  function lgJpFile(rows, picks, skus, prices, idx, prints) {
    const lines = new Map(), out = [], leave = (r, p, why) => out.push({ seq: r.seq, name: p.name, why });
    for (const r of (rows || []).slice().sort((a, b) => a.seq - b.seq)) {
      const p = picks && picks[r.id]; if (!p || p.none || p.kind !== "jp" || !pidOk(p.pid)) continue;
      const code = lgCondCode(r.cond);
      if (!code) { leave(r, p, "no condition chosen"); continue; }
      let list = ((skus && skus[String(p.pid)]) || []).filter((x) => x && x.c === code && /^\d{1,12}$/.test(String(x.s)));
      // the row asks for the printing when CardComp knows more than one: until he picks, the card stays out (the row and the file never disagree)
      if (lgPrints(idx, p.pid).length > 1 && !(prints && prints[r.id] != null && prints[r.id] !== "?")) { leave(r, p, "pick the printing on the card's row"); continue; }
      // two printings on TCGplayer (1st Edition and Unlimited): never guessed, not even from the catalog. He picks it on the line.
      if (new Set(list.map((x) => printKey(x.p))).size > 1) { const want = prints && prints[r.id]; list = want != null && want !== "?" ? list.filter((x) => lgPrintKey(x.p) === lgPrintKey(want)) : []; if (!list.length) { leave(r, p, want != null && want !== "?" ? "TCGplayer has no " + (String(want).slice(0, 60) || "Normal") + " listing for this card: pick the printing on this line" : "TCGplayer lists more than one printing: pick yours on this line"); continue; } }
      // the printing he picked on the row is never swapped for the only one TCGplayer lists (review rule: blank beats wrong)
      else if (list.length && prints && prints[r.id] != null && prints[r.id] !== "?" && lgPrintKey(list[0].p) !== lgPrintKey(prints[r.id])) { leave(r, p, "you picked " + (String(prints[r.id]).slice(0, 60) || "Normal") + ", TCGplayer lists only " + (list[0].p || "Normal") + " in this condition: check the card"); continue; }
      if (list.length !== 1) { leave(r, p, list.length ? "TCGplayer lists this condition more than once: list it by hand" : "TCGplayer has no listing id for this card in " + LG_CONDS[code]); continue; }
      const price = Math.round(Number(prices && prices[r.id]) * 100) / 100;
      if (!(price >= 0.01 && price <= 100000)) { leave(r, p, "no price on the row"); continue; }
      const sku = String(list[0].s), L = lines.get(sku);
      if (L) { L.all.push([r, p]); if (L.price !== price) L.bad = true; L.qty++; continue; }
      lines.set(sku, { sku, price, qty: 1, all: [[r, p]], r, p, bad: false, print: list[0].p || "", code, m: Number(list[0].m) > 0 ? Number(list[0].m) : "" });
    }
    const body = [];
    for (const L of lines.values()) {
      if (L.bad) { L.all.forEach(([r, p]) => leave(r, p, "another copy of this card has a different price")); continue; }
      body.push([L.sku, "Pokemon Japan", L.p.set, L.p.name, "", L.p.num, "", (LG_CONDS[L.code] + " " + L.print).trim(), L.m == null ? "" : L.m, "", "", "", "", L.qty, L.price.toFixed(2), ""]);
    }
    out.sort((a, b) => a.seq - b.seq);
    return { csv: body.length ? [LG_FILE_HEAD].concat(body).map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n" : "", cards: body.length, copies: body.reduce((n, b) => n + b[13], 0), out };
  }

  /** Where a Japanese card STARTS on his price plan, from the two private files the Pricing page reads (price-curve/start.json
   *  = the day-0 multiple per row, console.json = his steps). Every number comes from those files: none belongs here.
   *  market: TCGplayer's market price of THAT condition. Returns { price, by: "plan" | "market", check } or { why }. A file
   *  that is missing, odd or stale gives { why } and no price (blank beats wrong). Under the plan's lowest price the
   *  market price itself comes back, marked "market". */
  function lgPlanPrice(market, code, setName, start, K, today) {
    const m = Number(market), num = (x) => typeof x === "number" && isFinite(x) && x > 0;
    if (!(m > 0)) return { why: "TCGplayer has no market price for this condition" };
    if (!start || start.v !== 1 || !Array.isArray(start.rows) || !Array.isArray(start.big) || !num(start.from) || !num(start.to) || !/^\d{4}-\d\d-\d\d$/.test(start.day || "")) return { why: "your price plan couldn't be read" };
    if (!K || K.v !== 1 || !Array.isArray(K.snaps) || !["snapFloor", "charm", "own50", "old", "top"].every((k) => num(K[k])) || !K.snaps.every((q) => Array.isArray(q) && q.length === 3 && q.every(num))) return { why: "your price limits couldn't be read" };
    const age = (Date.parse(today || new Date().toISOString().slice(0, 10)) - Date.parse(start.day)) / 864e5;
    if (!(age >= -1 && age <= 4)) return { why: "your price plan's daily numbers are more than 4 days old" };
    const c2 = (x) => Math.round(x * 100) / 100;
    if (m < start.from) return { price: c2(m), by: "market" };
    const key = (code === "NM" || code === "LP" ? "o" : "p") + (m < 25 ? 2 : m < 50 ? 3 : m < 100 ? 4 : 5) + "J";
    const row = start.rows.concat(start.big).find((r) => Array.isArray(r) && r[0] === key);
    const fresh = Array.isArray(start.new) ? start.new.find((r) => Array.isArray(r) && r[0] === "J" && r[1] === setName) : null;
    const x = fresh ? fresh[2] : row ? row[1] : 0;
    if (!num(x) || x < K.old || x > K.top + 1e-9) return { why: "your price plan has no usable row for this card" };
    let t = Math.ceil(m * x * 100 - 1e-6) / 100;
    const snap = (m < 50 && t >= 50 && t <= K.own50 ? [[50, K.own50, 49.99]] : []).concat(K.snaps).find((q) => t >= q[0] - 1e-9 && t <= q[1] + 1e-9);
    if (snap && snap[2] >= m * K.snapFloor - 1e-9) t = snap[2];
    else { const f = Math.floor(t + 1e-9) - 0.01; if (f > 0 && t - f <= t * K.charm + 1e-9 && f >= m * K.old && !K.snaps.some((q) => f >= q[0] && f <= q[1])) t = f; }
    t = Math.ceil(t * 100 - 1e-6) / 100;
    if (t < m * K.old - 0.005) return { why: "the plan's price would fall under your floor" };
    return { price: c2(t), by: "plan", check: m > start.to };
  }

  const api = { LG_CONDS, lgCondCode, lgJpFile, lgPlanPrice, LG_TAGS, LG_LANGS, lgFixed, LG_SYSTEM, LG_ASK, lgScanUrl, lgProductPic, lgIndex, lgParseTwins, lgTotalOf, lgMatchJp, lgCleanName, lgTitle, lgPropose, lgList, lgPrints, lgPrintKey, lgFind };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else Object.assign(root, api);
})(this);

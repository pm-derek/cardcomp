// CardComp auto-recognition, step 2: turn a model's reading of the card on stream into search candidates.
// EXPERIMENT (docs/auto-recognition-handoff.md). Manual search never calls this. To remove the whole
// feature: node scripts/strip-recog.js (deletes this folder and every line tagged RECOG).
//
// autoMatch({name, number, total, language, rarity, set}) ->
//   { kind, strength, suggestion, cards, note, why }
//   kind:      "exact"   name + number found (one printing)
//              "near"    name found, number off by one digit (a misread 161 for 162)
//              "unique"  no number, but name (+ rarity) leaves one printing
//              "ambiguous" several printings fit: Derek picks (Mew ex, Time-Space Distortion packs)
//              "number-miss" name found, but no printing has that number: likely under the $1.50 floor
//              "none"    no printing of that name in the catalog
//   strength:  "strong" (exact name + exact number, set total fits if read), "weak" (best guess), or null
//   cards:     the candidates, best first, like a normal search would list them (max 16)
// Rules (from the 20-frame test, 2026-10-16):
//   - never the "closest by name" fallback: a different Pokemon with the same number is never a candidate, except when
//     the number AND the set (its printed size, or the set code read) point at that card and no printing of the name
//     has that number (Derek, 2026-10-23: Mega Golurk ex 109/076 M6, a Japanese card, read as "Mega Metagross ex
//     109/076 (M6)"; the number and code were right, the name was not). Japanese cards only. When the name fits no set
//     of that size the hit is listed first and suggested (weak): kind "number"; a name that fits keeps its printings first
//     with the hits after. The picture match settles it.
//   - a number that matches nothing removes the suggestion (Kyurem ex 157 is under the floor; SIR #165 is not it)
//   - rarity is a tie-break, never a filter, and a premium read (SIR / UR / full art) cannot pick a printing
//     that costs 5x+ the cheapest other candidate (Garchomp UR $4 vs SIR $185; Jellicent UR vs SIR)
(function () {
  const MECH = new Set(["ex", "v", "vmax", "vstar", "gx", "break", "lvx", "prime", "star", "legend", "tag"]);
  const QUAL = /\b(prime|lvx|legend|star|break|holo|full art|alt art)\b/g;
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/\blv x\b/g, "lvx");   // LV.X / LVX / Lv. X are one token
  const depad = s => String(s == null ? "" : s).toLowerCase().trim().replace(/^0+(?=\d)/, "");
  // The level printed on DP / Platinum cards (Derek, 2026-11-18: "Crobat G LV.64 30th Classic Collection never returns a
  // result"): the model reads it as part of the name ("Crobat G LV.44", "Exeggutor LV.46", "Arceus LV.100"), and no
  // catalog name carries it, so all 9 such scans since Nov 1 matched nothing. LV.X stays: that is the card's name.
  const dropLevel = s => String(s || "").replace(/\s*\b(?:lv|lvl|level)\s*\.?\s*\d{1,3}\b/gi, "").replace(/\s+/g, " ").trim();
  window.recogDropLevel = dropLevel;
  // the level read ("Mew LV.40" -> "40"; LV.X is not a number): the catalog keeps the printed level of joined 2007-2010
  // cards (`lv`, ingest.js), and name + level is one card in 94% of cases (Derek, 2026-11-30: "scan struggles with these lvl
  // cards", Mew Secret Wonders LV.40: the tiny number was missed or misread on all 4 scans, 42 Mew printings to pick from)
  const levelOf = s => (/\b(?:lv|lvl|level)\s*\.?\s*(\d{1,3})\b/i.exec(String(s || "")) || [])[1] || "";
  const price = c => (typeof bestMarket === "function" ? bestMarket(c) : 0) || 0;
  // A stamp on the card names its product line. Tests in order: the first one that matches a candidate wins.
  //   anniversary logos: 30th -> 30th Celebration (+ Classic Collection), 25th -> Celebrations; either one falls back to
  //     any anniversary reprint (the model has called the 30th logo "25th": Shining Celebi, live session 2)
  //   a set-logo stamp ("Prismatic Evolutions", "Journey Together", "Mega Evolution"): TCGplayer lists those stamped
  //     promos as their own products, "Flareon ex 014 131 Prismatic Evolutions Stamp" (154 in the catalog)
  //   Prerelease / Staff / Pokemon Center / Black Star promo marks
  const ANNIV = (c) => /celebration|30th|25th|classic collection/i.test(c.s);
  const STAMP_STOP = new Set(["logo", "stamp", "stamped", "mark", "set", "symbol", "the", "a", "an", "on", "card", "small", "pikachu", "pokemon", "promo", "anniversary", "edition"]);
  function stampTests(stamp) {
    const t = String(stamp || ""), out = [];
    if (!t.trim()) return out;
    if (/30th/i.test(t)) out.push((c) => /30th/i.test(c.s));
    if (/25th|celebrations/i.test(t)) out.push((c) => /celebrations|25th/i.test(c.s));
    if (/anniversary|30th|25th|celebration/i.test(t)) out.push(ANNIV);
    const words = norm(t).split(" ").filter((w) => w.length > 2 && !STAMP_STOP.has(w) && !/^\d+(st|th)?$/.test(w));
    if (words.length) out.push((c) => /\bstamp(ed)?\b/i.test(c.n) && words.some((w) => norm(c.n).split(" ").includes(w)));
    if (/prerelease/i.test(t)) out.push((c) => /prerelease/i.test(c.n));
    if (/\bstaff\b/i.test(t)) out.push((c) => /\bstaff\b/i.test(c.n));
    if (/pok[eé]mon center/i.test(t)) out.push((c) => /pok[eé]mon center/i.test(c.n + " " + c.s));
    if (/black star|\bpromo\b/i.test(t)) out.push((c) => /promo/i.test(c.s + " " + c.r));
    if (/stamp/i.test(t)) out.push((c) => /\bstamp(ed)?\b/i.test(c.n));   // "a stamp" of some kind: any stamped product
    return out;
  }
  const stampTest = (stamp) => { const ts = stampTests(stamp); return ts.length ? (c) => ts.some((f) => f(c)) : null; };

  function cardTier(r) {
    r = String(r || "").toLowerCase();
    if (/special (illustration|art)|ultra|secret|rainbow|hyper|super rare$|character super|character rare|futuristic|trainer gallery|mega.?attack|black white rare/.test(r)) return "premium";
    if (/^(illustration rare|art rare)$/.test(r)) return "ir";
    if (/^(common|uncommon|rare|double rare|triple rare|holo rare|rare holo|ace spec|shiny rare|rare shiny|classic collection|common holo)/.test(r)) return "plain";
    return null;   // Promo, None, Radiant, Shining, Prime, Amazing...: the rarity says nothing about the treatment
  }
  function readTier(s) {
    s = String(s || "").toLowerCase();
    if (!s || /prime|radiant|shining|amazing|promo/.test(s)) return null;
    if (/special|\bsir\b|\bsar\b|hyper|secret|gold|rainbow|full ?art|alt(ernate)? art|ultra|\bur\b|\bsr\b|futuristic/.test(s)) return "premium";
    if (/illustration|art rare|\bir\b|\bar\b/.test(s)) return "ir";
    if (/common|uncommon|rare|holo|double|trainer/.test(s)) return "plain";
    return null;
  }
  function editDist(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = d[0]; d[0] = i;
      for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
    }
    return d[b.length];
  }

  // Cards of that name. level 1 = name as read, 2 = without a qualifier (Ursaring Prime -> Ursaring),
  // 3 = every word read is in the name (Time Distortion -> Time Space Distortion), 4 = one or two letters off.
  function byName(name, lang) {
    const pool = CARDS.filter(c => (c.game || "pkmn") === "pkmn" && (c.lang || "en") === lang && !c.sealed);
    const pair = /&|\band\b/i.test(String(name || ""));
    // TCGplayer spells the pair "and" on its own products (promos, Jumbo, deck copies: "Espeon and Deoxys GX SM240") and "&"
    // on set cards. Derek, 2027-01-01: an SM240 promo on stream listed the Unified Minds card alone. In a pair, "and" is no word.
    const pairN = (c) => { const n = norm(c.n); return pair && /\band\b/.test(n) ? n.replace(/\band\b/g, " ").replace(/\s+/g, " ").trim() : n; };
    const starts = q => pool.filter(c => {
      const n = pairN(c);
      if (n === q) return true;
      if (!n.startsWith(q + " ")) return false;
      return !MECH.has(n.slice(q.length + 1).split(" ")[0]);   // "mew" must not take "mew ex"
    });
    // TAG TEAM cards (Derek, 2026-12-31: "Tag team scans struggle"): the reader copies the printed "TAG TEAM" into the name
    // ("Reshiram & Charizard Tag Team GX") and sometimes names the pair the other way round ("Giratina & Garchomp GX"); both
    // found nothing. The words are dropped, and a pair read with "&" also finds the same two names in the other order.
    const q = norm(name).replace(/\btag team\b/g, " ").replace(pair ? /\band\b/g : /$^/, " ").replace(/\s+/g, " ").trim();
    if (!q) return { level: 0, cards: [] };
    let cards = starts(q);
    if (cards.length) return { level: 1, cards };
    if (pair) {
      const len = q.split(" ").length, key = (n) => n.split(" ").slice(0, len).sort().join(" "), k = key(q);
      cards = pool.filter(c => { if (!/&|\band\b/i.test(c.n)) return false; const n = pairN(c), next = n.split(" ")[len]; return key(n) === k && !(next && MECH.has(next)); });
      if (cards.length) return { level: 1, cards };
    }
    // Prism Star / Gold Star read as words (Derek, 2026-12-11: "prism star" scans found nothing): the catalog prints the
    // mark, "Volcanion ◇", "Charizard ★ δ", which norm() drops. Only cards carrying that mark, so a Prism Star read never
    // takes the plain card and the reverse.
    const mark = /\bprism star\b/.test(q) ? /◇/ : /\bstar\b/.test(q) ? /★/ : null;
    if (mark) {
      const base = q.replace(/\bprism star\b|\b(gold )?star\b/g, " ").replace(/\s+/g, " ").trim();
      cards = base ? pool.filter(c => mark.test(c.n) && norm(c.n) === base) : [];
      if (cards.length) return { level: 1, cards };
    }
    const q2 =q.replace(QUAL, " ").replace(/\s+/g, " ").trim();
    if (q2 && q2 !== q) { cards = starts(q2); if (cards.length) return { level: 2, cards }; }
    const toks = q.split(" ").filter(t => t.length > 1);
    if (toks.length > 1) {
      cards = pool.filter(c => { const ct = norm(c.n).split(" "); return ct[0] === toks[0] && toks.every(t => ct.includes(t)); });
      if (cards.length) return { level: 3, cards };
    }
    // the name read inside a longer name (Calyrex VMAX -> Ice Rider / Shadow Rider Calyrex VMAX, 2026-10-23)
    if (toks.length > 1) {
      cards = pool.filter(c => (" " + norm(c.n) + " ").includes(" " + q + " "));
      if (cards.length) return { level: 3, cards };
    }
    if (q.length >= 6) {
      const k = q.split(" ").length;
      cards = pool.filter(c => editDist(q, norm(c.n).split(" ").slice(0, k).join(" ")) <= 2);
      if (cards.length) return { level: 4, cards };
    }
    return { level: 0, cards: [] };
  }

  // Sealed products (Derek, 2026-12-07: "for sealed, can we improve ability to recognize?"; a Chilling Reign Phanpy blister,
  // a Shining Fates box, a Mabosstiff ex Showcase on a $1 singles stream). The prompt used to answer "no card" for anything
  // sealed. Now it names the product the way a store lists it (set, product type, featured Pokemon: "Chilling Reign Single
  // Pack Blister Phanpy") plus the type alone (`ptype`), and this ranks the sealed catalog: words of the read found in the
  // product name, the product's other words not read (Morpeko's blister when Phanpy was read), the same product type
  // (a 1-pack blister is not the 3-pack), and no case / display / set-of-N / code card unless the read says so. Never strong:
  // the box art changes between printings of a product, so Derek confirms.
  const SEALED_STOP = new Set(["pokemon", "tcg", "trading", "card", "game", "the", "and", "of", "with", "a", "an", "pack", "packs", "box", "booster", "collection", "sealed", "product", "english", "japanese", "sv", "swsh", "me"]);
  const sNorm = (t) => " " + norm(t).replace(/\betb\b/g, "elite trainer box").replace(/\bsingle\b|\bone\b/g, "1").replace(/\btwo\b/g, "2").replace(/\bthree\b/g, "3")
    .replace(/\b(\d) ?(pack|pk)\b/g, "$1 pack").replace(/\bcheck ?lane\b/g, "checklane").replace(/\bupc\b/g, "ultra premium collection").replace(/\bbuild (and )?battle\b/g, "build battle") + " ";
  function sealedType(t) {
    const n = sNorm(t);
    const T = [["pcetb", /pokemon center (.* )?elite trainer box/], ["etb", /elite trainer box/], ["upc", /ultra premium collection/], ["bbox", /booster box/], ["display", /booster display/],
      ["bundle", /booster bundle/], ["checklane", /checklane/], ["blister3", / 3 pack (blister)?/], ["blister2", / 2 pack (blister)?/], ["blister1", / 1 pack (blister)?|blister/],
      ["sleeved", /sleeved booster/], ["bnb", /build battle/], ["premium", /premium collection|premium figure/], ["showcase", /showcase/], ["minitin", /mini tin/], ["tin", /\btin\b/],
      ["pack", /booster pack|\bpack\b/], ["coll", /collection|\bbox\b/]];
    for (const [k, re] of T) if (re.test(n)) return k;
    return "";
  }
  const FAMILY = { blister1: "blister", blister2: "blister", blister3: "blister", checklane: "blister", sleeved: "pack", pack: "pack", tin: "tin", minitin: "tin",
    etb: "etb", pcetb: "etb", coll: "coll", premium: "coll", showcase: "coll", upc: "coll", bnb: "coll", bbox: "bbox", display: "bbox", bundle: "bundle" };
  const BULK = /\b(case|display|set of \d+|bundle set|code card|art bundle|lot of|\d+ count)\b/;
  function sealedMatch(read, lang) {
    const why = [];
    const pool = CARDS.filter((c) => c.sealed && (c.game || "pkmn") === "pkmn" && (c.lang || "en") === lang);
    const text = [read.name, read.set].filter(Boolean).join(" ");
    const R = new Set(sNorm(text).trim().split(" ").filter((w) => w && !SEALED_STOP.has(w)));
    const rType = sealedType(read.ptype || "") || sealedType(read.name || "");
    const setQ = norm(read.set).replace(/^(sv|swsh|sm|me)\s?\d+\w?\s/, "");
    const rBulk = BULK.test(sNorm(text));
    const rName = read.name ? sNorm(read.name) : "";
    const scored = pool.map((c) => {
      const P = sNorm(c.n).trim().split(" ").filter((w) => w && !SEALED_STOP.has(w));
      let hit = 0, miss = 0;
      for (const w of new Set(P)) { if (R.has(w)) hit++; else miss++; }
      const pt = sealedType(c.n);
      let sc = 12 * hit - 4 * miss;
      if (rType && pt === rType) sc += 25; else if (rType && FAMILY[pt] && FAMILY[pt] === FAMILY[rType]) sc += 8; else if (rType && pt) sc -= 15;
      if (setQ.length > 2 && (norm(c.s).includes(setQ) || sNorm(c.n).includes(" " + setQ + " "))) sc += 20;
      if (!rBulk && BULK.test(sNorm(c.n))) sc -= 40;
      if (rName && sNorm(c.n) === rName) sc += 15;   // the product's own name, word for word
      return { c, sc, hit };
    }).filter((x) => x.hit > 0 && x.sc > 0).sort((a, b) => b.sc - a.sc || (price(a.c) - price(b.c)));
    const cards = scored.slice(0, 16).map((x) => x.c), pool80 = scored.slice(0, 80).map((x) => x.c);
    const label = read.name || read.ptype || "sealed product";
    if (!cards.length) return { kind: "none", strength: null, suggestion: null, cards: [], pool: [], note: "no sealed " + label + " in the catalog", why, lang, sealed: true };
    const top = scored[0], next = scored[1];
    const clear = top.sc >= 30 && (!next || top.sc - next.sc >= 10);
    why.push("sealed: " + top.c.n + " scores " + top.sc + (next ? ", next " + next.c.n + " " + next.sc : ""));
    return { kind: "sealed", strength: clear ? "weak" : null, suggestion: clear ? top.c.id : null, cards, pool: pool80,
      note: clear ? "" : cards.length + " sealed products fit " + label + ": pick one", why, lang, sealed: true };
  }

  // ctx (optional): { short: the frame's short edge in pixels, model: the model id that read it }. Small streams (720p) make numbers unreadable,
  // and Haiku then invents plausible ones (live test: 7 of 7 numbers on a 720p stream were wrong).
  // ---- One Piece (Derek, 2026-12-04: "work out one piece"). The code printed bottom right (OP05-119, ST10-002, EB01-012,
  // PRB01-001, P-041) is the card; the printing is only in the art: one code carries the regular card, alternate arts
  // ("Parallel" in early sets), SP reprints (an SP box before the code), manga and gold versions, and promo copies, at
  // very different prices (OP18-031 Nico Robin: $4 regular, $42 alternate art, $1,208 manga). So a code with one card is
  // a sure pick; a code with several is never sure from the text: the art read orders them and the picture match picks
  // (kind "code", which the picture may override, unlike "exact"). The catalog squashes names ("MonkeyDLuffy 022
  // Alternate Art"), so names are compared with spaces and punctuation removed.
  const sq = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
  function opCode(raw) {   // the code as the catalog writes it (OP05-119), mending the usual misreads; "" if it is not a code
    let t = String(raw || "").toUpperCase().replace(/\s+/g, "").replace(/[–—_.]/g, "-");
    t = t.replace(/^0P/, "OP").replace(/^5T/, "ST").replace(/^E8/, "EB").replace(/^PR8/, "PRB");
    let m = /^(OP|ST|EB|PRB)-?(\d{1,2})-?(\d{1,3})$/.exec(t);
    if (m) return m[1] + m[2].padStart(2, "0") + "-" + m[3].padStart(3, "0");
    m = /^P-?(\d{1,3})$/.exec(t);
    return m ? "P-" + m[1].padStart(3, "0") : "";
  }
  function opClass(c) {   // the printing a catalog card is, from the words after its name and its set
    const n = String(c.n || ""), s = String(c.s || "");
    if (/manga/i.test(n)) return "manga";
    if (/\bSP\b/.test(n)) return "sp";
    if (/\bgold\b/i.test(n)) return "gold";
    if (/alternate art|parallel|full art/i.test(n) || /\bTR\b/.test(n) || c.r === "TR") return "alternate art";   // a Treasure Rare is special art too
    if (/treasure|judge|winner|champion|pre ?release|anniversary|red edition|promo/i.test(n) || /release event|promotion|tournament/i.test(s)) return "promo";
    return "standard";
  }
  const opBase = (c) => sq(String(c.n || "").replace(/\s+(?:(?:OP|ST|EB|PRB)\d+\s+\d{3}|P\s+\d{3}|\d{3})\b.*$/i, "").replace(/\s+(?:alternate art|parallel|full art|manga|sp|gold|silver)\b.*$/i, ""));
  function opMatch(read) {
    const why = [], name = sq(read.name), code = opCode(read.number), art = String(read.art || "").toLowerCase();
    const want = /\bsp\b/i.test(read.stamp || "") ? "sp" : ({ "alternate art": "alternate art", manga: "manga", sp: "sp", gold: "gold", standard: "standard" })[art] || "";
    const stampWords = String(read.stamp || "").toLowerCase().replace(/\bsp\b/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    const all = CARDS.filter((c) => c.game === "onepiece" && !c.sealed);
    const nameOK = (c) => !!name && (opBase(c) === name || opBase(c).startsWith(name) || name.startsWith(opBase(c)));
    const rank = (list) => list.map((c) => {
      let sc = 0; const k = opClass(c);
      if (want && k === want) sc += 4;
      else if (want === "standard" && k === "promo") sc += 1;   // a promo copy can look standard
      else if (!want && k === "standard") sc += 1;
      if (stampWords.length && stampWords.some((w) => (c.n + " " + c.s).toLowerCase().includes(w))) sc += 3;
      if (nameOK(c)) sc += 1;
      return { c, sc };
    }).sort((a, b) => (b.sc - a.sc) || (price(a.c) - price(b.c))).map((x) => x.c);   // ties: the cheaper first (a misread bids low, not high)
    const out = (o) => Object.assign({ lang: "en", why, game: "onepiece" }, o);
    const rl = String(read.language || "en").toLowerCase();
    if (rl && rl !== "en") {   // the catalog is TCGplayer's English One Piece list
      const en = opMatch(Object.assign({}, read, { language: "en" }));
      return Object.assign(en, { kind: "foreign", foreign: rl === "jp" ? "Japanese" : "Non-English", strength: null, suggestion: null,
        note: (rl === "jp" ? "Japanese" : "Non-English") + " One Piece card: CardComp has English prices only. English printings below are for reference" });
    }
    let hits = code ? all.filter((c) => c.num === code) : [];
    if (code) why.push(hits.length ? hits.length + " card" + (hits.length > 1 ? "s" : "") + " with code " + code : "no card with code " + code);
    else if (read.number) why.push("\"" + read.number + "\" is not a One Piece code");
    if (hits.length && name && !hits.some(nameOK)) {   // the code says another card: trust the name if it has printings
      const byN = all.filter(nameOK);
      if (byN.length) { why.push("the code is " + hits[0].n + "'s, the name read is not: listed by name"); hits = []; }
    }
    if (hits.length) {
      const list = rank(hits), np = hits.length;
      // The regular printing under the $1.50 floor is not in the catalog (OP18-021 Franky: only the alternate art is; 304
      // codes have only their alternate art, 404 more several printings but no regular one). A regular card read with
      // that code is not the alternate art: nothing is suggested, and a pick is never sure unless it is the regular card
      // (or a promo-only P- code).
      const regMissing = !/^P-/.test(code) && !hits.some((c) => opClass(c) === "standard");
      if (regMissing && want === "standard") {
        why.push("art read: standard; no regular " + code + " in the catalog");
        return out({ kind: "code", strength: null, suggestion: null, cards: list.slice(0, 16), pool: list.slice(0, 80), np, artRead: want,
          note: "the regular " + code + " is not in the catalog (likely under $1.50); its other printings are listed for reference" });
      }
      const regNote = regMissing ? "the regular " + code + " is not in the catalog (likely under $1.50): check the art" : "";
      if (np === 1) {
        const ok = !name || nameOK(list[0]);
        return out({ kind: "exact", strength: ok && !regMissing ? "strong" : "weak", suggestion: list[0].id, cards: list, pool: list,
          note: !ok ? "the name read differs from the code's card" : regNote });
      }
      const top = list[0], k = opClass(top);
      why.push(np + " printings share " + code + (want ? ", art read: " + want : ", art not read") + ": the picture picks");
      return out({ kind: "code", strength: "weak", suggestion: top.id, cards: list.slice(0, 16), pool: list.slice(0, 80), np, artRead: want || "",
        note: regNote || (np + " printings of " + code + (want && k === want ? "" : " (art not matched yet)")) });
    }
    const byN = name ? rank(all.filter(nameOK)) : [];
    if (byN.length) {
      why.push(byN.length + " printing" + (byN.length > 1 ? "s" : "") + " of " + read.name + " by name");
      return out({ kind: byN.length === 1 ? "unique" : "ambiguous", strength: byN.length === 1 ? "weak" : null, suggestion: byN.length === 1 ? byN[0].id : null,
        cards: byN.slice(0, 16), pool: byN.slice(0, 80), note: byN.length > 1 ? byN.length + " printings of " + read.name + (code ? " (code " + code + " not found)" : ", no code read") : "" });
    }
    return out({ kind: "none", strength: null, suggestion: null, cards: [], note: "no " + (read.name || "card") + (code ? " " + code : "") + " in the One Piece catalog (likely under $1.50)" });
  }
  window.opMatch = opMatch; window.opCode = opCode; window.opClass = opClass;

  function autoMatch(read, ctx) {
    read = read || {}; ctx = ctx || {};
    if (read.game === "onepiece") return opMatch(read);   // One Piece reads: its own matcher (code first, the picture picks the printing)
    if (read.name && dropLevel(read.name) !== read.name) read = Object.assign({}, read, { name: dropLevel(read.name), level: read.level || levelOf(read.name) });
    const rl = String(read.language || "").toLowerCase();
    // Chinese / Korean / other: the catalog is English and Japanese only (TCGplayer lists neither Chinese nor Korean).
    // Show the English printings for reference, never as the card: no suggestion, a loud note.
    const foreign = /^(zh|ko|other|chinese|korean)/.test(rl) ? (/^(zh|chinese)/.test(rl) ? "Chinese" : /^(ko|korean)/.test(rl) ? "Korean" : "Non-English") : "";
    if (foreign) {
      const en = autoMatch(Object.assign({}, read, { language: "en" }), ctx);
      return Object.assign(en, { kind: "foreign", foreign, strength: null, suggestion: null,
        note: foreign + " card: no " + foreign + " prices in CardComp. English printings below are for reference only, " + foreign + " usually sells for much less" });
    }
    const lang = rl === "jp" ? "jp" : "en";
    if (read.item === "sealed") return sealedMatch(read, lang);
    // Language misread (awholes 2026-10-20: Mega Eelektross ex 266/217, an English Ascended Heroes SIR, read as Japanese,
    // so only the Japanese printings were listed): when the number AND set total read only exist in the other language's
    // catalog, use that language. Number without total is not enough to switch.
    if (!ctx.noSwap) {
      const n0 = depad(read.number), t0 = parseInt(read.total, 10) || 0;
      if (n0 && t0) {
        const hit = (lg) => byName(read.name, lg).cards.some((c) => depad(c.num) === n0 && ((SET_SIZE[c.s] || []).includes(t0) || new RegExp("\\b0*\\d+ 0*" + t0 + "\\b").test(norm(c.n))));
        const other = lang === "jp" ? "en" : "jp";
        if (!hit(lang) && hit(other)) {
          const m = autoMatch(Object.assign({}, read, { language: other }), Object.assign({}, ctx, { noSwap: true }));
          m.why.unshift("read as " + (lang === "jp" ? "Japanese" : "English") + ", but #" + read.number + "/" + read.total + " is only in the " + (other === "jp" ? "Japanese" : "English") + " catalog");
          m.swapped = other;
          if (m.strength === "strong") { m.strength = "weak"; m.why.push("weak: the language was misread"); }   // a strong pick is never the wrong card
          return m;
        }
      }
    }
    // Language unsure (Derek, 2027-01-02: an English M Venusaur-EX 100/108 was read "jp", only the three Japanese printings
    // were listed, and he bid $300 off the $463 Japanese card for a $32 one: "you often misread these cards"). M / Mega
    // full arts carry big Japanese lettering in the ART on English cards too, so "jp" with no number read says little there
    // (phone journal to 2027-01-02, Japanese reads of M / Mega names with no number and a confirmed card: 22 English, 33
    // Japanese; every other name: 8 English, 184 Japanese). Both languages are listed, in turn, nothing is suggested, and
    // the note says so. Number + total keep the old path (they already switch the language above); a number alone that only
    // one language has decides for that language.
    if (lang === "jp" && !ctx.noSwap && !(depad(read.number) && (parseInt(read.total, 10) || 0)) && /^(m|mega)[\s.\-]/i.test(String(read.name || "").trim())) {
      const one = Object.assign({}, ctx, { noSwap: true });
      const en = autoMatch(Object.assign({}, read, { language: "en" }), one);
      if (en && en.cards && en.cards.length) {
        const jp = autoMatch(read, one);
        // no Japanese card carries the name: it is the English answer, said plainly, and never a strong pick
        if (!(jp && jp.cards && jp.cards.length)) {
          en.why.unshift("read as Japanese, but only English cards carry this name"); en.swapped = "en";
          if (en.strength === "strong") en.strength = "weak";
          return en;
        }
        // one language already has the very number read: that is the old, sure path
        const hasNum = (m) => !!depad(read.number) && (m.kind === "exact" || m.kind === "near" || m.kind === "number");
        if (hasNum(jp) && !hasNum(en)) return jp;
        if (hasNum(en) && !hasNum(jp)) { en.why.unshift("read as Japanese, but #" + read.number + " is an English card of this name"); en.swapped = "en"; if (en.strength === "strong") en.strength = "weak"; return en; }
        const mix = (a, b) => { const o = []; for (let i = 0; i < Math.max(a.length, b.length); i++) { if (a[i]) o.push(a[i]); if (b[i]) o.push(b[i]); } return o; };
        const jc = (jp && jp.cards) || [], cards = mix(jc, en.cards).slice(0, 16), pool = mix((jp && jp.pool) || jc, en.pool || en.cards).slice(0, 80);
        return { kind: "ambiguous", strength: null, suggestion: null, cards, pool, lang, langUnsure: true,
          note: "JAPANESE or ENGLISH? " + (depad(read.number) ? "no set total read" : "no number read") + ": check the card, both are listed",
          why: ["read as Japanese with no number: M / Mega art has Japanese lettering on English cards too"].concat((jp && jp.why) || []) };
      }
    }
    const why = [];
    const nm = byName(read.name, lang);
    if (nm.level > 1) why.push("name matched loosely (level " + nm.level + ")");
    let num = depad(read.number);
    const total = parseInt(read.total, 10) || 0, lowRes = ctx.short > 0 && ctx.short < 1000;
    // total fits: the set's printed size, or a standalone product that carries it in its name ("Flareon ex 014 131 ...")
    const totalOK = c => total && ((SET_SIZE[c.s] || []).includes(total) || new RegExp("\\b0*\\d+ 0*" + total + "\\b").test(norm(c.n)));
    // Set codes in the set read ("Mega Brave (M6)" -> m6, "SV11B"): tokens with letters and digits, matched to the card's code.
    const codes = (norm(read.set).match(/\b[a-z0-9]{2,7}\b/g) || []).filter(t => /[a-z]/.test(t) && /\d/.test(t));
    const codeOK = c => codes.length > 0 && codes.includes(norm(c.c));
    // Cards anywhere in this language with the number read in a set that fits (size or code): what the number says.
    const byNumber = () => {
      if (!num || !(total || codes.length)) return [];
      let hits = CARDS.filter(c => (c.game || "pkmn") === "pkmn" && (c.lang || "en") === lang && !c.sealed && depad(c.num) === num && (totalOK(c) || codeOK(c)));
      if (hits.length > 1 && codes.length) { const h = hits.filter(codeOK); if (h.length) hits = h; }
      if (hits.length > 1 && total) { const h = hits.filter(totalOK); if (h.length) hits = h; }
      return hits.length <= 4 ? hits : [];
    };
    // Japanese only. English names are printed in English and read well, while an English card missing from the catalog
    // (under the floor) shares its number and set size with other cards: Cetitan ex 210/182 would have picked Sinistcha,
    // Kyurem ex 157/086 a White Flare card (sister sets of the same size).
    const nameFits = (nameCards) => nameCards.some(c => (total && (SET_SIZE[c.s] || []).includes(total)) || codeOK(c));
    const useHits = (hits) => hits.length > 0 && lang === "jp";
    const numberSays = (hits, nameCards) => {
      const fits = nameFits(nameCards);
      const uniq = (a) => a.filter((c, i) => a.indexOf(c) === i);
      const all = uniq(fits ? nameCards.concat(hits) : hits.concat(nameCards));
      const sug = !fits && hits.length === 1 ? hits[0] : null;
      why.push("#" + read.number + (total ? "/" + read.total : "") + " is " + hits.map(c => c.n + " (" + c.s + ")").join(", ") + (nameCards.length ? ", not a " + (read.name || "card") : "") +
        (fits ? "; the name fits a set of that size, so its printings stay first" : "; the name was likely misread"));
      return { kind: "number", strength: sug ? "weak" : null, suggestion: sug ? sug.id : null, cards: all.slice(0, 16), pool: all.slice(0, 80),
        note: "#" + read.number + (total ? "/" + read.total : "") + " is " + hits[0].n.replace(/\s+\d.*$/, "") + (hits.length > 1 ? " (+" + (hits.length - 1) + ")" : "") + ", name read " + (read.name || "?"), why, lang };
    };
    if (!nm.cards.length) {
      const hits = byNumber();
      if (useHits(hits)) return numberSays(hits, []);
      return { kind: "none", strength: null, suggestion: null, cards: [], note: "no " + (read.name || "card") + " in the catalog (likely under $1.50)", why, lang };
    }
    // Off a small stream, a number whose total contradicts the catalog is a guess: ignore it. Either no set this
    // card is in has that many cards, or the card(s) with that number sit in a set of another size (Mew ex 232/191
    // read on a 720p stream: Paldean Fates #232 exists, but Paldean Fates has 91 cards).
    if (num && total && lowRes) {
      const sized = (c) => (SET_SIZE[c.s] || []).length > 0, withNum = nm.cards.filter(c => depad(c.num) === num);
      const noSet = nm.cards.some(sized) && !nm.cards.some(totalOK);
      const clashes = withNum.length && withNum.every(c => sized(c) && !totalOK(c));
      if (noSet || clashes) { const hits = byNumber(); if (useHits(hits)) return numberSays(hits, nm.cards); }   // the number fits another card: the name may be the misread
      if (noSet || clashes) { why.push("number " + read.number + "/" + read.total + " ignored: the catalog has no such " + nm.cards[0].n.replace(/\s+\d.*$/, "")); num = ""; }
    }
    // Set guesses: Sonnet / Opus name the set well; Haiku's guesses were wrong often enough to pick a $1,300 Lugia.
    const trustSet = !/haiku/i.test(ctx.model || "");
    const rt = readTier(read.rarity), setQ = trustSet ? norm(read.set) : "", stampTs = stampTests(read.stamp), stampF = stampTs.length ? (c) => stampTs.some((f) => f(c)) : null;
    const rq = norm(read.rarity);
    const isNum = c => num && depad(c.num) === num;
    const isNear = c => num && /^\d+$/.test(num) && /^\d+$/.test(depad(c.num)) && Math.abs(+depad(c.num) - +num) === 1;
    const tierOK = c => rt && cardTier(c.r) === rt;
    const lvRead = /^\d{1,3}$/.test(String(read.level || "")) ? String(+read.level) : "";
    const lvOK = c => !!lvRead && String(c.lv || "") === lvRead;
    const lvHits = lvRead ? nm.cards.filter(lvOK) : [];
    // Exact rarity, or a longer rarity name inside the read of the same tier ("double rare" in "Double Rare holo").
    // Not a bare word: "illustration rare" contains "rare", which once picked a plain Rare Ninjask over its Art Rare (2026-10-20).
    const rarityOK = c => { const r = norm(c.r); return !!(rq && r && (r === rq || (r.length > 4 && rq.includes(r) && cardTier(c.r) === rt))); };
    const setExact = c => setQ.length > 2 && norm(c.s) === setQ;
    const setNear = c => setQ.length > 2 && (norm(c.s).includes(setQ) || setQ.includes(norm(c.s)));
    const stampOK = c => !!(stampF && stampF(c));
    const stampRank = c => { for (let i = 0; i < stampTs.length; i++) if (stampTs[i](c)) return stampTs.length - i; return 0; };
    // A product named past the card's name ("Charizard Black Dot Error", "Magneton 159 Pokemon Center Exclusive") shares its
    // number with the card; read "Charizard" means the plain card unless the extra words were read too (2026-12-16).
    const readW = new Set(norm(read.name).split(/\s+/).filter(Boolean));
    const extraW = c => norm(c.n).split(/\s+/).filter(w => w && !/^\d+$/.test(w) && !readW.has(w)).length;
    const score = c => (isNum(c) ? 100 : 0) + (lvOK(c) ? 90 : 0) + (isNear(c) ? 50 : 0) + (stampOK(c) ? 30 + stampRank(c) : 0) + (setExact(c) ? 20 : setNear(c) ? 8 : 0) +
      (rarityOK(c) ? 12 : 0) + (tierOK(c) ? 10 : 0) + (totalOK(c) ? 4 : 0);
    const sorted = nm.cards.slice().sort((a, b) => (score(b) - score(a)) || ((b.y || 0) - (a.y || 0)) || ((b.o || 0) - (a.o || 0)));
    const cards = sorted.slice(0, 16), pool = sorted.slice(0, 80);   // pool: every printing of the name, for the picture match
    const out = (kind, strength, sug, note) => ({ kind, strength, suggestion: sug ? sug.id : null, cards, pool, note: note || "", why, lang });
    const nameSure = nm.level <= 2;
    // The printed level: one card with that name and level is the card (strong when the name is sure); several (a set card
    // and its promo reprint) are narrowed by the other clues. Used when no number matched exactly.
    const byLevel = () => {
      if (!lvHits.length) { if (lvRead && nm.cards.some(c => c.lv)) why.push("LV." + lvRead + " read, but no " + nm.cards[0].n.replace(/\s+\d.*$/, "") + " has that level: ignored"); return null; }
      let p = lvHits;
      if (p.length > 1) p = narrow(p).pool;
      if (p.length === 1) { why.push("LV." + lvRead + (lvHits.length === 1 ? " is only " : " narrowed to ") + p[0].n + " (" + p[0].s + ")"); return out("level", nameSure && lvHits.length === 1 ? "strong" : "weak", p[0]); }
      return out("ambiguous", null, null, lvHits.length + " printings with LV." + lvRead + ": pick one");
    };
    // Narrow a pool by the clues in order (stamp, set, exact rarity, rarity tier); each step only if it keeps someone.
    const narrow = (pool) => {
      const pool0 = pool;
      for (const f of stampTs) {   // the most specific stamp test that keeps someone
        if (pool.length <= 1) break;
        const p = pool.filter(f);
        if (p.length) { if (p.length < pool.length) { pool = p; } break; }
      }
      const steps = [["set", setQ.length > 2 ? setExact : null], ["set", setQ.length > 2 ? setNear : null], ["rarity", rq ? rarityOK : null], ["tier", rt ? tierOK : null]];
      let by = ""; const used = new Set();
      if (stampTs.length && pool.length < pool0.length) { by = "stamp"; used.add("stamp"); }
      for (const [label, f] of steps) {
        if (!f || pool.length <= 1) continue;
        const p = pool.filter(f);
        if (p.length && p.length < pool.length) { pool = p; by = label; used.add(label); }
      }
      return { pool, by, used };
    };

    if (num) {
      let ex = nm.cards.filter(isNum);
      if (ex.length > 1 && total) { const t = ex.filter(totalOK); if (t.length) ex = t; }
      // only a TCGplayer-only product (tc:) beside the joined card, and no stamp read: stamped / Mirror products keep their tie
      const joined = c => !/^[a-z]+:/.test(c.id);
      if (ex.length > 1 && !stampTs.length && ex.some(c => joined(c) && !extraW(c))) { const t = ex.filter(c => joined(c) || !extraW(c)); if (t.length < ex.length) { why.push("#" + read.number + " also has " + ex.filter(extraW).map(c => c.n).join(", ") + ": not read"); ex = t; } }
      if (ex.length > 1) { const n = narrow(ex); if (n.pool.length === 1) { why.push("tie on number broken by " + n.by); return out("exact", "weak", n.pool[0]); } }
      // the level is printed large, the number tiny: a number whose card lacks the level read, when a card of that name
      // has it, is the misread (Mew LV.40 read "19/132": Expedition Mew #19, a 165-card set, vs Secret Wonders Mew LV.40 #15)
      if (lvHits.length && ex.length && !ex.some(lvOK)) { const lv = byLevel(); if (lv) { why.push("#" + read.number + " is " + ex[0].n + " (" + ex[0].s + "), which has no LV." + lvRead + ": the level decides"); return lv; } }
      if (ex.length === 1) {
        const sz = SET_SIZE[ex[0].s] || [];
        const clash = total && sz.length && !sz.includes(total);   // "063/090" but that set has 76 cards: a misread
        if (clash) why.push("set total " + total + " does not fit " + ex[0].s + " (" + sz.join("/") + ")");
        if (lowRes) why.push("small stream (" + ctx.short + "p): number not trusted for a strong pick");
        return out("exact", nameSure && !clash && !lowRes ? "strong" : "weak", ex[0]);
      }
      if (ex.length > 1) return out("ambiguous", null, null, ex.length + " printings with #" + read.number + ": pick one");
      const lv = byLevel(); if (lv) { why.push("#" + read.number + " is not a " + nm.cards[0].n.replace(/\s+\d.*$/, "") + ": the level decides"); return lv; }
      const near = nm.cards.filter(isNear);
      if (near.length === 1 && !lowRes) { why.push("number off by one: read " + read.number + ", catalog " + near[0].num); return out("near", "weak", near[0]); }
      const hits = byNumber();
      if (useHits(hits)) return numberSays(hits, sorted);
      if (!lowRes) return out("number-miss", null, null, "no #" + read.number + " for " + nm.cards[0].n.replace(/\s+\d.*$/, "") + " in the catalog (likely under $1.50, or misread)");
      why.push("number " + read.number + " not in the catalog, read off a small stream: matched on the other clues");
    }
    if (nm.cards.length === 1) return out("unique", "weak", nm.cards[0], "no number read");
    { const lv = byLevel(); if (lv) return lv; }
    const n = narrow(nm.cards);
    if (n.pool.length === 1) {
      const pick = n.pool[0];
      // A deck copy or an oversized card is never picked on rarity alone: TCGplayer files World Championship deck copies as
      // "Ultra Rare", so a "full art" read of Espeon & Deoxys-GX chose the deck copy over the set card (replay, 2027-01-01).
      if (/^(World Championship Decks|Jumbo Cards)$/.test(pick.s) && !n.used.has("stamp") && !n.used.has("set")) {
        why.push(n.by + " would pick a " + pick.s + " copy: no suggestion");
        return out("ambiguous", null, null, "several printings, no number read: pick one");
      }
      // Without a stamp backing it, a rarity or set read must not pick a printing 5x the cheapest one
      // (a premium rarity read, or any set guess).
      if (!n.used.has("stamp")) {
        const others = nm.cards.filter(c => c !== pick).map(price).filter(p => p > 0);
        const cheapest = others.length ? Math.min(...others) : 0;
        if ((rt === "premium" || n.used.has("set")) && cheapest > 0 && price(pick) >= 5 * cheapest) {
          why.push((n.used.has("set") ? "set" : "premium") + " read would pick a printing " + Math.round(price(pick) / cheapest) + "x the cheapest: no suggestion");
          return out("ambiguous", null, null, "several printings, no number read: pick one");
        }
      }
      why.push(n.by + " leaves one printing");
      return out("unique", "weak", pick, "no number read");
    }
    return out("ambiguous", null, null, (n.pool.length < nm.cards.length ? n.pool.length + " of " : "") + nm.cards.length + " printings, no number read: pick one");
  }

  // Printing from the finish read (Prismatic Sylveon 040: Holofoil $0.38, Reverse $0.49, Poké Ball $2.78, Master Ball
  // $30.51; the collapsed bid is priced from the top printing). Only for a card with several printings, only a key it has.
  function finishKey(card, finish) {
    const keys = Object.keys((card && card.px) || {}); if (keys.length < 2) return "";
    const f = String(finish || "").toLowerCase(), plain = (k) => !/ball|reverse|1st|shadowless/i.test(k);
    const pick = (re, ok) => keys.find((k) => re.test(k) && (!ok || ok(k))) || "";
    if (/master/.test(f)) return pick(/master ball/i);
    if (/pok/.test(f)) return pick(/pok[eé] ball/i);
    if (/reverse/.test(f)) return pick(/^reverse holofoil$/i) || pick(/reverse/i, (k) => !/ball/i.test(k));
    // holo / non-holo cannot tell 1st Edition or Shadowless from Unlimited (Base Set Pikachu read "non-holo" picked
    // the $13 Unlimited over the Shadowless one on the table, 2026-10-29): no printing then
    if (/^holo|non/.test(f) && keys.some((k) => /1st|shadowless/i.test(k))) return "";
    if (/^holo/.test(f)) return pick(/^holofoil$/i) || pick(/^unlimited holofoil$/i) || pick(/holofoil/i, plain);
    if (/non/.test(f)) return pick(/^normal$/i) || pick(/^unlimited$/i);
    return "";
  }
  const autoMatch0 = autoMatch;
  // "M" or "Mega", never both (Derek, 2026-12-29: "The scan often sees an M card and assumes it's a Mega card, and then the
  // result doesn't include the M results. For example, M Steelix EX number 68"; then "if we detect 'm' then only show 'm',
  // if its 'mega' then only show 'mega'"). XY-era cards print "M Steelix-EX", 2025+ cards print "Mega Steelix ex", and the
  // reader wrote "Mega" for 10 of 47 confirmed M cards in December, which found nothing. The prompt now asks for the
  // prefix as printed. This is the net under it: when the spelling read names NO card in the catalog and the other
  // spelling does (there is no "Mega Steelix" card at all), the read can only be that card, so that group alone is
  // matched and the note says so. When both groups exist for a Pokemon the read decides, and the two are never joined.
  function megaOnly(m, read, ctx) {
    if (!read || !read.name || read.game === "onepiece" || !m || m.sealed || (m.cards || []).length || m.kind !== "none" || typeof CARDS === "undefined") return m;
    const q = norm(read.name), mm = q.match(/^(mega|m) (.+)$/); if (!mm) return m;
    const altQ = (mm[1] === "m" ? "mega " : "m ") + mm[2];
    const lg = m.lang || (/^(jp|ja)/i.test(read.language || "") ? "jp" : "en");   // per language: the Japanese catalog spells some XY cards "Mega"
    const named = (x) => (c) => { if (c.sealed || (c.game || "pkmn") !== "pkmn" || (c.lang || "en") !== lg) return false; const n = norm(c.n); return n === x || n.startsWith(x + " "); };
    if (CARDS.some(named(q)) || !CARDS.some(named(altQ))) return m;
    const a = autoMatch0(Object.assign({}, read, { name: altQ }), ctx), isAlt = named(altQ);
    if (!(a.cards || []).length || (a.lang || lg) !== lg || !a.cards.every(isAlt)) return m;
    const said = mm[1] === "m" ? "M" : "Mega", is = mm[1] === "m" ? "Mega" : "M";
    (a.why = a.why || []).push("read as \"" + said + "\", but only \"" + is + " " + mm[2] + "\" is in the catalog: matched as that");
    a.note = "read as " + said + ", only " + a.cards[0].n.replace(/\s+\d.*$/, "") + " exists" + (a.note ? " · " + a.note : "");
    if (a.strength === "strong") a.strength = "weak";   // the name was not read as printed: never a sure pick,
    if (a.kind !== "exact") { a.kind = "ambiguous"; a.strength = null; a.suggestion = null; }   // and a pick only on number + set size
    a.megaAlt = true;
    return a;
  }
  autoMatch = function (read, ctx) {
    const m = megaOnly(autoMatch0(read, ctx), read, ctx);
    const c = m.suggestion && typeof CARDS !== "undefined" ? CARDS.find((x) => x.id === m.suggestion) : null;
    m.printing = c && read ? finishKey(c, read.finish) : "";
    return m;
  };
  window.autoMatch = autoMatch;
  window.__recog = { finishKey, norm, cardTier, readTier, byName, stampTest, sealedType, sealedMatch };
})();

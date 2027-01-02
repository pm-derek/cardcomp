// The model call of the auto-recognition experiment, shared by the Chrome extension (imported by recog-bg.js) and the
// phone app (loaded by phone/bridge.js in the CardComp page): one frame in, a structured reading out. Nothing in here
// touches chrome.* or the DOM, so it runs in a service worker, a page and a WebView alike.
// RECOG experiment (docs/auto-recognition-handoff.md). Removed by scripts/strip-recog.js.
const RECOG_MODELS = { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-5", opus: "claude-opus-5-5" };
const RECOG_PRICE = { "claude-haiku-5-5": [0.10, 0.50], "claude-sonnet-5-5": [2, 10], "claude-opus-5-5": [4, 20] };   // $/MTok in, out (2026-10)
const RECOG_SYSTEM = "You identify Pokemon trading cards and sealed Pokemon products in frames of a Whatnot livestream. Usually one card is shown to the camera, held in hand or in a sleeve or top-loader; sometimes the item up for auction is a sealed product (booster pack, blister, box, tin) held up or set front and center. Ignore cards on stands, in binders, in display cases or on the table behind it. Read only what is printed on the item in front. Never guess a number you cannot read: return an empty string instead.";
const RECOG_ASK = `Return the item in front:
- visible: false if neither a single card nor a sealed product is being shown (seller's face, a stack of loose cards, a blurred hand)
- item: "card" for a single card; "sealed" for a sealed product: a booster pack, a blister (packs with a promo card and often a coin behind plastic: the blister is the item, not the card inside it), an Elite Trainer Box, a booster box or bundle, a tin, a collection / showcase / premium box, a Build & Battle box. A single card shown in front wins over packs or boxes behind it
- for a sealed product: name = the product the way a store would list it: the set name on the packaging, then the product type, then the featured Pokemon or promo card named on it, e.g. "Chilling Reign Single Pack Blister Phanpy", "Shining Fates Elite Trainer Box", "Mabosstiff ex Showcase", "Prismatic Evolutions Booster Bundle", "Paldean Fates Tin Great Tusk ex"; ptype = the product type ("booster pack", "sleeved booster", "1 pack blister", "2 pack blister", "3 pack blister", "checklane blister", "elite trainer box", "pokemon center elite trainer box", "booster box", "booster bundle", "tin", "mini tin", "collection box", "premium collection", "ultra premium collection", "showcase", "build and battle", "other"); set = the set logo on it; num, total, rarity, stamp: ""; finish "unknown"; box = the product
- for a card: ptype ""
- name (card): the card name as printed, in English (for a Japanese card, the English name of that Pokemon or trainer card), with prefixes and suffixes such as Radiant, Shining, Mega, Team Rocket's, Cynthia's, ex, EX, GX, V, VMAX, VSTAR, LV.X, Prime; write ex, EX, GX, V, VMAX or VSTAR only when you can see that mark printed beside the name on this card, never because the art is full-art or the card looks rare: an illustration card of a 100 HP Pokemon with no mark is just "Persian", not "Persian ex"; when you cannot tell, leave the suffix off and lower confidence; copy a Mega Evolution prefix exactly as printed and never turn one form into the other: cards from 2014-2016 print a single stylised letter M before the name, with EX in capitals: write "M Steelix EX"; cards from 2025 on spell out the word Mega (メガ on Japanese cards), with a small ex: write "Mega Steelix ex"; a level printed beside the name (2007-2010 cards) stays in the name, e.g. "Mew LV.40"
- lang: en, jp, zh (Chinese), ko (Korean) or other. Japanese text has kana (あ, ア); say jp only when you can see Japanese characters on the card, never from the art or the layout alone (full art cards look the same in both languages), and never from lettering drawn inside the artwork: English M Pokemon-EX and Mega cards have large Japanese characters across the art, so when the name, the attack text or the rule box is printed in English the card is en; Chinese cards use only Chinese characters (Simplified 简体 or Traditional 繁體) with no kana; Korean uses Hangul (한)
- num: the collector number at the bottom (digits or code before the slash, e.g. 233, SV049, TG12), "" if unreadable
- total: the digits after the slash (e.g. 182), "" if none or unreadable
- rarity: the treatment you see, e.g. Illustration Rare (art past the frame, normal text box), Special Illustration Rare, Ultra Rare full art, Double Rare holo, Holo Rare, Reverse Holo, Common. Say "full art" when unsure which premium rarity it is
- stamp: look closely for a stamp, a small logo printed on the art or text box, often in a corner: a set logo on a stamped promo reprint (e.g. "Prismatic Evolutions", "Journey Together", "Mega Evolution"), a Pikachu anniversary logo (read whether it says 25th or 30th), Pokemon Center, Prerelease, Staff, 1st Edition, a Black Star promo mark. Sellers often circle a stamp or other detail with a marker: look inside any hand-drawn circle. Name what the stamp says; "" if there is none
- finish: where the foil shine is. holo = shiny artwork only; reverse holo = the card body around the art shines and the art is flat; poke ball pattern / master ball pattern = a reverse holo whose shiny body is covered in repeated Poke Ball icons / Master Ball icons (purple ball with an M); other pattern = any other repeated icon pattern (energy symbols, etc); non-holo = no shine anywhere; unknown when glare, the sleeve or the resolution hides it. Full art and illustration cards are holo
- set: the set if you can tell, else ""
- conf: 0 to 1 that the name is right
- box: where the card (or product) in front is, as [left, top, right, bottom] in thousandths of the image width and height (0 to 1000); [] if none`;
// Short keys in answer order: the reply streams, and item / name / lang / num / total come first so CardComp can fill the
// search before the rest is written (2026-10-20: ~70 output tokens, a third of them key names).
const RECOG_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["visible", "item", "name", "lang", "num", "total", "rarity", "stamp", "finish", "set", "ptype", "conf", "box"],
  properties: {
    visible: { type: "boolean" }, item: { type: "string", enum: ["card", "sealed"] }, name: { type: "string" }, lang: { type: "string", enum: ["en", "jp", "zh", "ko", "other"] },
    num: { type: "string" }, total: { type: "string" }, rarity: { type: "string" }, stamp: { type: "string" },
    finish: { type: "string", enum: ["unknown", "non-holo", "holo", "reverse holo", "poke ball pattern", "master ball pattern", "other pattern"] },
    set: { type: "string" }, ptype: { type: "string" }, conf: { type: "number" }, box: { type: "array", items: { type: "integer" } }
  }
};
// One Piece (Derek, 2026-12-04: "work out one piece"; layout checked on the official card list images). The card code
// (OP05-119) picks the card; the printing (regular, alternate art, manga, SP, gold) is only in the artwork and frame:
// OP18-031 Nico Robin is a $4 regular, a $42 alternate art and a $1,208 manga with the same code, name and text box.
// So the reader describes the art, and the picture match picks between printings (automatch.js opMatch).
// Same keys and order as the Pokemon reply (total stays ""), so the early fill and recogLong work unchanged.
const RECOG_OP_SYSTEM = "You identify One Piece Card Game cards in frames of a Whatnot livestream. One card is shown to the camera, held in hand or in a sleeve or top-loader. Ignore cards on stands, in binders, in display cases or on the table behind it. Read only what is printed on the card held in front. Never guess a code you cannot read: return an empty string instead.";
const RECOG_OP_ASK = `Return the card held in front:
- visible: false if no single card is being shown (seller's face, a pack, a stack, a blurred hand)
- name: the character, event or stage name as printed in the bar at the bottom of the card, in English (for a Japanese card, the English name), e.g. "Monkey.D.Luffy", "Nico Robin", "Roronoa Zoro". Not the type line under it (e.g. "Straw Hat Crew")
- lang: en, jp, zh (Chinese) or other. Japanese text has kana (あ, ア)
- num: the card code at the bottom right, letters, digits and a dash, e.g. OP05-119, ST10-002, EB01-012, PRB01-001, P-041. Read every character; "" if unreadable
- total: always ""
- rarity: the letters in the small box right of the code: L, C, UC, R, SR, SEC, P or TR; "" if unreadable
- stamp: "SP" if a small box with SP sits just left of the code; else any printed event stamp or text on the art such as Winner, Judge, Champion, Treasure Cup, Pre-Release, Store Championship, 1st Anniversary; else "". Sellers often circle a detail with a marker: read what is circled
- art: standard = the usual card: the artwork inside the frame, a colored name bar; alternate art = a different illustration, usually running to the card edges with little or no plain frame; manga = the background is black and white manga comic panels and the name and power are gold; sp = an ornate patterned gold frame with an SP box next to the code; gold = the whole card is gold foil; unknown
- finish: foil = the card shines; non-foil = no shine; unknown
- set: ""
- conf: 0 to 1 that the name and code are right
- box: where the card held in front is, as [left, top, right, bottom] in thousandths of the image width and height (0 to 1000); [] if no card`;
const RECOG_OP_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["visible", "name", "lang", "num", "total", "rarity", "stamp", "art", "finish", "set", "conf", "box"],
  properties: {
    visible: { type: "boolean" }, name: { type: "string" }, lang: { type: "string", enum: ["en", "jp", "zh", "ko", "other"] },
    num: { type: "string" }, total: { type: "string" }, rarity: { type: "string" }, stamp: { type: "string" },
    art: { type: "string", enum: ["standard", "alternate art", "manga", "sp", "gold", "unknown"] },
    finish: { type: "string", enum: ["unknown", "foil", "non-foil"] },
    set: { type: "string" }, conf: { type: "number" }, box: { type: "array", items: { type: "integer" } }
  }
};
const RECOG_GAMES = { pkmn: { system: RECOG_SYSTEM, ask: RECOG_ASK, schema: RECOG_SCHEMA }, onepiece: { system: RECOG_OP_SYSTEM, ask: RECOG_OP_ASK, schema: RECOG_OP_SCHEMA } };
// short keys -> the names the rest of the experiment uses (older replies and the test mock may use the long ones)
function recogLong(o) {
  if (!o || typeof o !== "object") return o;
  const pick = (a, b) => (o[a] !== undefined ? o[a] : o[b]);
  return { card_visible: pick("visible", "card_visible"), name: o.name || "", number: pick("num", "number") || "", total: o.total || "", language: pick("lang", "language") || "",
    rarity: o.rarity || "", stamp: o.stamp || "", finish: o.finish || "", set: o.set || "", confidence: pick("conf", "confidence"), box: Array.isArray(o.box) ? o.box : [],
    item: o.item === "sealed" ? "sealed" : "card", ptype: o.ptype || "", art: o.art || "", game: o.game || "" };
}
// Name, language, number and total out of a reply still being written: enough to fill the search early.
function recogPartial(t) {
  if (/"visible"\s*:\s*false/.test(t)) return null;
  const g = (k) => { const m = new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"').exec(t); if (!m) return null; try { return JSON.parse('"' + m[1] + '"'); } catch (_) { return null; } };
  const name = g("name"), language = g("lang"), number = g("num"), total = g("total"), item = g("item");
  if (!name || language == null || number == null || total == null) return null;
  return { card_visible: true, name, language, number, total, rarity: "", stamp: "", finish: "", set: "", confidence: null, item: item === "sealed" ? "sealed" : "card", ptype: "" };
}
async function recogSSE(r, onText) {   // server-sent events -> { text, usage, stop, model, err }
  const rd = r.body.getReader(), dec = new TextDecoder(), u = {};
  let buf = "", text = "", stop = null, model = "", err = null;
  for (;;) {
    const { value, done } = await rd.read(); if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data:")); if (!line) continue;
      let ev; try { ev = JSON.parse(line.slice(5)); } catch (_) { continue; }
      if (ev.type === "message_start" && ev.message) { model = ev.message.model || ""; Object.assign(u, ev.message.usage || {}); }
      else if (ev.type === "content_block_delta" && ev.delta && ev.delta.type === "text_delta") { text += ev.delta.text; try { onText(text); } catch (_) {} }
      else if (ev.type === "message_delta") { if (ev.delta && ev.delta.stop_reason) stop = ev.delta.stop_reason; if (ev.usage) Object.assign(u, ev.usage); }
      else if (ev.type === "error") err = ev.error || { message: "stream error" };
    }
  }
  return { text, usage: u, stop, model, err };
}
function recogErr(status, txt) {
  if (status === 401) return "API key rejected (Options page)";
  if (status === 403) return "API key not allowed to use this model";
  if (status === 429) return "rate limited by the API";
  if (status === 529 || status >= 500) return "API busy (" + status + ")";
  if (status === 400 && /credit|balance/i.test(txt)) return "out of API credit";
  return "API error " + status + ": " + String(txt || "").slice(0, 120);
}
const RECOG_DROP = {};
// game: the game selected in CardComp ("pkmn" default, "onepiece"); other games read as Pokemon until they get a prompt
async function recogReadOnce(img, modelKey, apiKey, onPartial, game, signal) {
  const G = RECOG_GAMES[game] || RECOG_GAMES.pkmn, gk = RECOG_GAMES[game] ? game : "pkmn";
  const model = RECOG_MODELS[modelKey] || RECOG_MODELS.haiku;
  const drop = RECOG_DROP[model] = RECOG_DROP[model] || {};   // options this model rejected once: never sent again
  let useFormat = !drop.format, useEffort = !drop.effort, netRetried = false;
  // Thinking off: Haiku takes "disabled", Sonnet 5.5 "between_tools"; Opus 5.5 cannot turn it off (low effort instead).
  let think = drop.thinking ? null : model === RECOG_MODELS.haiku ? { type: "disabled" } : model === RECOG_MODELS.sonnet ? { type: "between_tools" } : null;
  const data = String(img).replace(/^data:image\/\w+;base64,/, "");
  const t0 = Date.now();
  for (let attempt = 0; attempt < 5; attempt++) {
    if (signal && signal.aborted) return { error: "cancelled", ms: Date.now() - t0, model };
    const body = {
      model, max_tokens: 2000, system: G.system, stream: true,
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data } },
        { type: "text", text: G.ask + (useFormat ? "" : "\nAnswer with one JSON object only, with exactly those keys.") }
      ] }]
    };
    const oc = {};
    if (useEffort) oc.effort = "low";
    if (useFormat) oc.format = { type: "json_schema", schema: G.schema };
    if (Object.keys(oc).length) body.output_config = oc;
    const headers = { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" };
    if (think) body.thinking = think;
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 25000);
    if (signal) signal.addEventListener("abort", () => ctl.abort(), { once: true });
    let r, txt = "", sse = null, sent = false;
    const early = (t) => { if (sent || !onPartial) return; const p = recogPartial(t); if (p) { sent = true; if (gk !== "pkmn") p.game = gk; onPartial(p, Date.now() - t0); } };
    try {
      r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers, body: JSON.stringify(body), signal: ctl.signal });
      if (r.ok && /event-stream/.test(r.headers.get("content-type") || "")) sse = await recogSSE(r, early); else txt = await r.text();
    }
    catch (e) {
      if (signal && signal.aborted) return { error: "cancelled", ms: Date.now() - t0, model };
      if (!(e && e.name === "AbortError") && !netRetried) { netRetried = true; await new Promise((s) => setTimeout(s, 600)); continue; }
      return { error: e && e.name === "AbortError" ? "timed out (25 s)" : "network: " + (e && e.message), ms: Date.now() - t0, model };
    }
    finally { clearTimeout(tm); }
    if (r.status === 400) {   // an option this model does not take: drop it and retry once each
      if (think && /thinking|between_tools|disabled/i.test(txt)) { think = null; drop.thinking = true; continue; }
      if (useEffort && /effort/i.test(txt)) { useEffort = false; drop.effort = true; continue; }
      if (useFormat && /output_config|format|schema/i.test(txt)) { useFormat = false; drop.format = true; continue; }
    }
    if ((r.status === 529 || r.status === 503) && attempt < 1) { await new Promise((s) => setTimeout(s, 800)); continue; }
    const ms = Date.now() - t0;
    if (!r.ok) return { error: recogErr(r.status, txt), status: r.status, ms, model };
    let j;
    if (sse) {
      if (sse.err) return { error: /overload/i.test(sse.err.type || sse.err.message || "") ? "API busy (529)" : "API error: " + String(sse.err.message || "stream").slice(0, 120), ms, model };
      j = { model: sse.model, usage: sse.usage, stop_reason: sse.stop, content: [{ type: "text", text: sse.text }] };
    } else { try { j = JSON.parse(txt); } catch (_) { return { error: "unreadable API reply", ms, model }; } }
    const u = j.usage || {}, p = RECOG_PRICE[j.model] || RECOG_PRICE[model] || [0, 0];
    const cost = ((u.input_tokens || 0) * p[0] + (u.output_tokens || 0) * p[1]) / 1e6;
    const base = { ms, model: j.model || model, inTok: u.input_tokens || 0, outTok: u.output_tokens || 0, cost, stop: j.stop_reason };
    if (j.stop_reason === "refusal") return Object.assign(base, { error: "the model declined this frame" });
    const text = (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    let read = null;
    try { read = JSON.parse(text); } catch (_) { const m = text.match(/\{[\s\S]*\}/); if (m) { try { read = JSON.parse(m[0]); } catch (_) {} } }
    if (!read) return Object.assign(base, { error: j.stop_reason === "max_tokens" ? "reply cut off" : "no JSON in the reply", raw: text.slice(0, 200) });
    const out = recogLong(read); if (gk !== "pkmn") out.game = gk;
    return Object.assign(base, { read: out });
  }
  return { error: "API options rejected", ms: Date.now() - t0, model };
}
// Slow spells (Derek, 2026-12-12: "scans this morning are really slow"; the phone's journal: most reads 1.6-2.5 s, then
// 3.7 / 3.7 / 3.7 / 7.1 / 12.1 s in a row from 13:58, the API itself, not the app). A read that has not started
// answering after RECOG_HEDGE_MS gets a second, identical request in parallel; the first good answer wins and the other
// is cancelled. Partial fills come from one request only (the first to stream them). About 1 read in 12 is past 3.5 s, so
// the extra cost is small; a slow request no longer sets the pace.
const RECOG_HEDGE_MS = 3500;
async function recogRead(img, modelKey, apiKey, onPartial, game) {
  const t0 = Date.now(), ctls = [new AbortController(), new AbortController()];
  let from = -1, done = false;
  const part = (i) => onPartial ? (p) => { if (done) return; if (from < 0) from = i; if (from === i) onPartial(p, Date.now() - t0); } : null;
  const run = (i) => recogReadOnce(img, modelKey, apiKey, part(i), game, ctls[i].signal).then((r) => ({ i, r }));
  const a = run(0);
  let tm; const wait = new Promise((res) => { tm = setTimeout(() => res(null), RECOG_HEDGE_MS); });
  const fast = await Promise.race([a, wait]); clearTimeout(tm);
  if (fast || from >= 0) { const x = fast || await a; done = true; return x.r; }   // answered (or already streaming) in time
  const b = run(1), good = (x) => !!(x.r && x.r.read);
  let win = await Promise.race([a, b]);
  if (!good(win)) { const other = await (win.i === 0 ? b : a); if (good(other)) win = other; }
  done = true; ctls[1 - win.i].abort();
  return Object.assign(win.r, { ms: Date.now() - t0, hedged: win.i === 1 ? "second" : "first" });
}

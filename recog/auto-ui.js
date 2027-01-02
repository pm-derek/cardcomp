// CardComp auto-recognition, step 3: the "auto" line under the lot strip (switch, model, what was read),
// filling the search with the candidates, and reporting what Derek did at lot end.
// EXPERIMENT (docs/auto-recognition-handoff.md). Shows only when the extension says hello, so the phone and a
// plain browser tab never see it. Removed by scripts/strip-recog.js.
// Rules (Derek, 2026-10-16): pull up a normal-looking result list with the best guess marked (gold when the
// name and number match exactly), alternatives still listed; never overwrite a search Derek started this lot;
// never open a card, never bid.
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const post = (m) => { try { if (window.parent !== window) window.parent.postMessage(m, "*"); else window.postMessage(m, location.origin); } catch (_) {} };
  const fromExt = (e) => (e.source === window && e.origin === location.origin) || (window.parent !== window && e.source === window.parent);
  const MODELS = { haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };
  const RANK = { exact: 5, near: 4, unique: 3, number: 3, foreign: 2, ambiguous: 2, "number-miss": 1, none: 0 };
  let EXT = false, STATE = { on: false, mode: "off", model: "sonnet", hasKey: false }, TOUCH = 0, LATEST = 0, MSG = "", SHOW = null, WATCH = null, HOVER = 0;
  // Engaged with this lot: typed, tapped or opened a result, or asked for "read now". Until the lot ends (not a
  // new title: it often appears with the timer, when the start read lands), automatic readings never replace the results, they only offer "show" (Derek: an auto read
  // after his read now collapsed the card he had open). 90 s cap in case no lot end ever arrives.
  let ENGAGED = 0, LOT_RESET = 0;
  const engaged = () => ENGAGED > LOT_RESET && Date.now() - ENGAGED < 90000;
  const AUTO = {};   // lot key (whatnot startedAt) -> { best: {m, r, d} }
  const ADOPT = {};  // pre-start reading key -> the lot that reused it (either message can arrive first)

  const css = document.createElement("style");
  css.textContent = "#autoline{display:none;font-family:'JetBrains Mono',monospace;font-size:12px;line-height:1.4;color:var(--dim);padding:4px 9px;margin-top:4px;box-sizing:border-box;min-height:42px}" +
    "@media (max-width:600px){#autoline:not(.all){max-height:66px;overflow:hidden;cursor:pointer}}body.phone #autoline:not(.all){max-height:66px;overflow:hidden;cursor:pointer}" +   // phones: 3 lines, tap the line for the rest (a full reading ran 6 lines and pushed the results 51 px)

    "#autoline .modes{display:inline-flex;margin-right:6px;border:1px solid var(--line);border-radius:6px;overflow:hidden;vertical-align:middle}" +
    "#autoline .modes span{cursor:pointer;padding:3px 8px;color:var(--faint)}#autoline .modes span+span{border-left:1px solid var(--line)}" +
    "#autoline .modes span.on{color:#000;background:var(--green)}#autoline .modes span.on[data-m=off]{background:var(--line);color:var(--ink)}#autoline .modes span.on[data-m=manual]{background:var(--gold)}" +
    "#autoline select{background:var(--panel2);color:var(--dim);border:1px solid var(--line);border-radius:5px;font:inherit;margin-right:6px}" +
    "#autoline .rn{cursor:pointer;border:1px solid var(--gold);color:var(--gold);border-radius:5px;padding:0 6px;margin-right:6px}#autoline .wt{color:var(--faint)}" +
    "#autoline a{color:var(--blue);cursor:pointer}#autoline .bad{color:var(--red)}#autoline .gold{color:var(--gold)}" +
    ".autobadge{display:inline-block;margin-left:6px;padding:0 5px;border-radius:4px;font-size:11px;font-weight:700;vertical-align:middle}" +
    ".autobadge.strong{background:var(--gold);color:#000}.autobadge.weak{border:1px solid var(--gold);color:var(--gold)}.card.autosug{border-color:var(--gold)}" +
    // the mark says who picked (Derek, 2026-10-20): gold = the auto read, blue = the picture alone, green = both agree
    ".card.autosug{box-shadow:0 0 0 1px var(--gold)}.card.autosug.bypic{border-color:var(--blue);box-shadow:0 0 0 1px var(--blue)}.card.autosug.byboth{border-color:var(--green);box-shadow:0 0 0 1px var(--green)}" +
    ".autobadge.zh{border:1px solid var(--red);color:var(--red)}.autobadge.pic{border:1px solid var(--blue);color:var(--blue)}.autobadge.both{background:var(--green);color:#000}.autobadge.claude{border:1px solid var(--red);color:var(--red)}";
  document.head.appendChild(css);

  function lineEl() {
    let el = $("#autoline");
    if (!el) { const ls = $("#lotstrip"); if (!ls) return null; el = document.createElement("div"); el.id = "autoline"; ls.insertAdjacentElement("afterend", el); }
    return el;
  }
  function paint() {
    const el = lineEl(); if (!el || !EXT) return;
    el.style.display = "block";
    const sel = `<select id="automodel" title="model that reads the card">${Object.keys(MODELS).map((k) => `<option value="${k}"${k === STATE.model ? " selected" : ""}>${MODELS[k]}</option>`).join("")}</select>`;
    let msg = MSG;
    const desk = document.body.classList.contains("desk") && !document.body.classList.contains("phone");   // the phone has no hover: it keeps the full text
    if (!STATE.on) msg = desk ? '<span title="Reads the card on stream (experiment). manual = only when you press read, auto = every lot.">card reader is off</span>' : "reads the card on stream (experiment): manual = only when you press read, auto = every lot";   // Derek, 2027-01-01: the line was dense; the how-to is on hover
    else if (STATE.mode === "manual" && !msg) msg = document.body.classList.contains("phone") ? "tap READ for each card" : "press read (or right-click) for each card";
    else if (!STATE.hasKey) msg = '<span class="bad">add your API key on the extension\'s Options page</span>';
    else if (!msg) msg = "waiting for the next lot";
    const w = STATE.mode === "auto" && WATCH && Date.now() - WATCH.at < 30000 ? ` <span class="wt" title="what auto is doing between lots (picture change ${WATCH.mean} / ${WATCH.peak})">&middot; ${esc(WATCH.why)}</span>` : "";
    const modes = [["off", "off", "no reading"], ["manual", "manual", "reads only when you press read / right-click"], ["auto", "auto", "reads every lot by itself, plus read now"]];
    el.innerHTML = `<span class="modes" id="automodes">${modes.map(([m, l, t]) => `<span data-m="${m}" class="${STATE.mode === m ? "on" : ""}" title="${t}">${l}</span>`).join("")}</span>${STATE.on ? sel : ""}<span id="automsg">${msg}</span>${w}`;
    el.querySelectorAll("#automodes span").forEach((b) => b.onclick = () => { if (b.dataset.m !== STATE.mode) post({ type: "cardcomp-auto-config", mode: b.dataset.m }); });
    { // the red warning lasts only while the first card on screen is not Japanese (show Claude's, the JP button and a typed search end it)
      const mis = el.querySelector(".langbig.mis"), rs = document.querySelector("#results"), f = rs && rs.querySelector(".card"), fc = f && typeof BY_ID !== "undefined" && BY_ID && BY_ID.get ? BY_ID.get(f.dataset.id) : null;
      const phone = document.body.classList.contains("phone");
      if (mis && fc && fc.lang === "jp" && !phone) { mis.className = "langbig"; mis.textContent = "JAPANESE"; }
      const on = !!el.querySelector(".langbig.mis") && !LANG_OFF && !phone && !!f;
      if (rs) { if (on) rs.dataset.langmis = mis.textContent; else delete rs.dataset.langmis; }
      document.body.classList.toggle("langmis", on);
    }
    paintRead();
    const zb = $("#autoline .zhauto"); if (zb && ZH_SHOWN && typeof window.zhWire === "function") window.zhWire(zb, ZH_SHOWN);
    const ms = $("#automodel"); if (ms) ms.onchange = () => post({ type: "cardcomp-auto-config", model: ms.value });
    const cl = $("#autoclaude"); if (cl && VS_FILL) cl.onclick = () => { TOUCH = ENGAGED = Date.now(); fill(VS_FILL.m, VS_FILL.r); paint(); };   // Derek's tap only
    const sh = $("#autoshow"); if (sh && SHOW) sh.onclick = () => { fill(SHOW.m, SHOW.r); const a = Object.values(AUTO).find((x) => x.best && x.best.m === SHOW.m); if (a) zhBadges(a.zh); };
  }

  const queryText = (r) => [window.recogDropLevel ? window.recogDropLevel(r.name) : r.name, r.number ? r.number + (r.total ? "/" + r.total : "") : ""].filter(Boolean).join(" ");
  // Loud language (Derek, 2026-12-28, a Japanese Mewtwo VSTAR shown and bid as the English one: "at the very least make it super
  // loud if the language is jp"): a filled JAPANESE tag leads the line whenever a reader says Japanese; red and pulsing, with a red
  // ring round the results, while the card shown first is not a Japanese one.
  const VS_LANG = { en: "English", jp: "Japanese", zh: "Chinese", ko: "Korean" };
  const vsLang = (r) => { const l = String((r || {}).language || (r || {}).lang || "").toLowerCase().slice(0, 2); return l === "ja" ? "jp" : VS_LANG[l] ? l : "en"; };
  let LANG_KEY = null, LANG_OFF = false;   // a search Derek types ends the warning until the next reading
  function langTag(m, r, d) {
    if (document.body.classList.contains("phone")) return "";   // desktop only: the phone mirrors this line's text
    const lk = d.key + "|" + (d.n || 1); if (lk !== LANG_KEY) { LANG_KEY = lk; LANG_OFF = false; }
    const a = AUTO[ADOPT[d.key] || d.key], alt = a && a.best && a.best.d === d && a.altM && a.altM.r;
    if (vsLang(r) !== "jp" && !(alt && vsLang(alt) === "jp")) return "";
    if (m.langUnsure) return '<span class="langbig">JAPANESE or ENGLISH?</span> ';   // both languages are listed: a question, never "these are English prices"
    const c = (m.suggestion && m.cards.find((x) => x.id === m.suggestion)) || m.cards[0];
    if (c && (c.lang || "en") !== "jp" && m.swapped) return '<span class="langbig">JAPANESE?</span> ';   // number and total exist only in the other language: likely a misread language
    if (c && (c.lang || "en") !== "jp") return `<span class="langbig mis">\u26a0 JAPANESE CARD \u00b7 these are ${esc((VS_LANG[c.lang || "en"] || "other").toUpperCase())} prices</span>`;
    return '<span class="langbig">JAPANESE</span> ';
  }
  document.addEventListener("click", (e) => { if (e.target && e.target.closest && e.target.closest("#langbtn")) setTimeout(paint, 200); });   // switching to JP ends the red ring
  document.addEventListener("input", (e) => { if (e.isTrusted && e.target && e.target.id === "q" && !LANG_OFF) { LANG_OFF = true; paint(); } }, true);
  function describe(m, r, d) {
    const read = esc(queryText(r)) + (r.rarity ? ` <span style="color:var(--faint)">${esc(r.rarity)}${r.stamp ? " · " + esc(r.stamp) : ""}</span>` : "");
    const sug = m.suggestion && m.cards.find((c) => c.id === m.suggestion);
    let what;
    // (until 2026-10-20 the foreign / note branch hung off the printing check, so a pick without a printing read showed
    // "no match": Derek's Mewtwo V SWSH229 said "no match" while marked "auto + picture")
    if (m.kind === "foreign") what = `<span class="bad">&#9888; ${esc(m.note)}</span>`;
    else if (!sug) what = esc(m.note || "no match");
    else if ((m.kind === "exact" || m.kind === "level") && m.strength === "strong") what = `<span class="gold">&#10003; ${esc(sug.n)} &middot; ${esc(sug.s)} #${esc(sug.num)}${m.kind === "level" ? " (by its level)" : ""}</span>`;
    else if (m.kind === "sealed") what = `best guess ${esc(sug.n)} <span style="color:var(--faint)">(sealed)</span>`;   // RECOG sealed: no number
    else if (sug) what = `best guess ${esc(sug.n)} &middot; ${esc(sug.s)} #${esc(sug.num)}` + (m.kind === "near" ? " (number read one off)" : m.kind === "unique" ? " (no number read)" : m.kind === "number" ? " (by the number: the name read differs)" : m.kind === "code" ? ` (${m.np} printings share ${esc(sug.num)}: the picture picks)` : "") + (m.game === "onepiece" && m.note && /not in the catalog/.test(m.note) ? ` <span class="bad">&middot; ${esc(m.note)}</span>` : "");
    if (sug && m.printing) {   // the finish read names a printing; warn when the collapsed bid is priced from another one
      const c = typeof CARDS !== "undefined" && CARDS.find((x) => x.id === sug.id), top = c && typeof openPrint === "function" ? openPrint(c) : c && typeof topPrint === "function" ? topPrint(c) : "";
      const pm = (k) => { const v = c && c.px && c.px[k]; return v ? (v.m != null ? v.m : v.l) || 0 : 0; };
      what += ` &middot; <b>${esc(m.printing)}</b>`;
      if (top && top !== m.printing) what += ` <span class="bad">&middot; tile bid is ${esc(top)} $${pm(top).toFixed(2)}, read ${esc(m.printing)} $${pm(m.printing).toFixed(2)}: open the card</span>`;
    }
    const DESK = () => document.body.classList.contains("desk") && !document.body.classList.contains("phone");
    const t = `${d.src === "cardsight" ? "CardSight" : MODELS[Object.keys(MODELS).find((k) => (d.model || "").includes(k))] || d.model || ""} ${((d.ms || 0) / 1000).toFixed(1)}s`;
    return langTag(m, r, d) + `${d.pre ? "before start: " : d.manual ? "read now: " : d.second ? "second look: " : ""}${d.zoom ? "zoomed " + d.zoom + "x: " : ""}${DESK() ? `<span title="${esc(t + " · " + JSON.stringify(Object.assign({}, r, { why: m.why })))}">${read}</span> &rarr; ${what}` : `read <span title="${esc(JSON.stringify(Object.assign({}, r, { why: m.why })))}">${read}</span> &rarr; ${what} <span style="color:var(--faint)">&middot; ${esc(t)}</span>`}${vsNote(m, d)}`;   // which model and how long: on hover (Derek, 2027-01-01)
  }
  // The read button (Derek, 2026-10: "read now" was too small a target, and he presses it every lot because he is
  // faster than the automatic trigger). A tall button left of the search box, in the sticky row, so it never moves.
  // Backtick (the key under Esc) does the same from anywhere in CardComp, even while typing in the search box: no card
  // name has a backtick. Ctrl+Shift+Y does it from anywhere in Chrome (extension shortcut).
  let READING = 0;
  // The red warning is drawn on the results' edge (out of flow), never in the line: a late shadow read must not move a bid button (QA, PR 262).
  css.textContent += ".langbig{display:inline-block;background:#8e44d6;color:#fff;font:800 13px/1.2 inherit;letter-spacing:.05em;padding:2px 8px;border-radius:5px;margin-right:4px}" +
    ".langbig.mis{display:none}body.phone .langbig{display:none}@keyframes langpulse{from{background:#e23b3b}to{background:#ff6a5a}}" +
    "body.langmis #results{position:relative;box-shadow:0 0 0 3px #e23b3b;border-radius:8px}body.langmis.wide #results .card.open .detail{border-color:#e23b3b;box-shadow:0 0 0 3px #e23b3b}" +
    "body.langmis #results::before{content:attr(data-langmis);position:absolute;top:-3px;right:12px;z-index:6;pointer-events:none;background:#e23b3b;color:#fff;font:800 12px/1.2 inherit;letter-spacing:.05em;padding:2px 9px;border-radius:5px;animation:langpulse .6s ease-in-out infinite alternate;white-space:nowrap;max-width:calc(100% - 24px);overflow:hidden;box-sizing:border-box}";
  css.textContent += "#readbig{flex:none;align-self:stretch;width:66px;max-height:56px;overflow:hidden;border-radius:9px;border:2px solid var(--gold);background:rgba(245,179,1,.12);" +
    "color:var(--gold);font:700 12px/1 'JetBrains Mono',monospace;cursor:pointer;display:none;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:2px}" +
    "#readbig .ico{font-size:15px;line-height:1}#readbig .k{font-size:8px;font-weight:400;color:var(--dim)}#readbig:active{transform:scale(.96)}" +
    "#readbig.busy{background:var(--gold);color:#000;animation:rbpulse .8s ease-in-out infinite alternate}#readbig.busy .k{color:#000}" +
    "#readbig.bad{border-color:var(--red);color:var(--red)}@keyframes rbpulse{from{opacity:1}to{opacity:.55}}";
  function readBtn() {
    let b = $("#readbig");
    if (!b) {
      const q = $("#q"), box = q && q.parentElement, row = box && box.parentElement; if (!row) return null;
      b = document.createElement("button"); b.id = "readbig"; b.type = "button";
      b.title = "read the card on stream now. Also: right-click anywhere in CardComp, the mouse's thumb back button, or the ` key";
      b.addEventListener("click", (e) => { e.preventDefault(); readNow(); });
      row.insertBefore(b, box);
    }
    return b;
  }
  function paintRead(state) {
    const b = readBtn(); if (!b) return;
    const show = EXT && STATE.on && STATE.hasKey;
    b.style.display = show ? "flex" : "none";
    const busy = READING && Date.now() - READING < 12000;
    b.classList.toggle("busy", !!busy); b.classList.toggle("bad", state === "bad");
    b.innerHTML = busy ? '<span class="ico">&#9673;</span>reading' : state === "bad" ? '<span class="ico">!</span>retry<span class="k">right-click</span>' : '<span class="ico">&#9673;</span>read<span class="k">right-click</span>';
  }
  function readNow() {
    if (!(EXT && STATE.on && STATE.hasKey)) return;
    if (READING && Date.now() - READING < 1500) return;   // a double tap is one read
    READING = window.LAST_SCAN_AT = Date.now(); MSG = "reading the card on stream..."; paint();   // LAST_SCAN_AT: the header's sourcing timer (a scan is activity)
    post({ type: "cardcomp-auto-read" });
    setTimeout(() => { if (READING && Date.now() - READING >= 12000) { READING = 0; paintRead(); } }, 12100);
  }
  // Zero-travel triggers (Derek: the mouse lives mid-screen on cards and prices; going to the top is slow, Ctrl+Shift+Y
  // is awkward): right-click anywhere in CardComp (not in a text field, which keeps its paste menu), or the mouse's
  // thumb "back" button. A ring under the pointer confirms the read without looking up.
  css.textContent += ".readring{position:fixed;z-index:2147483646;width:34px;height:34px;margin:-17px 0 0 -17px;border:3px solid var(--gold);border-radius:50%;" +
    "pointer-events:none;animation:readring .7s ease-out forwards}@keyframes readring{from{transform:scale(.4);opacity:1}to{transform:scale(1.6);opacity:0}}";
  function ring(x, y) { const r = document.createElement("div"); r.className = "readring"; r.style.left = x + "px"; r.style.top = y + "px"; document.body.appendChild(r); setTimeout(() => r.remove(), 750); }
  const armed = () => EXT && STATE.on && STATE.hasKey;
  const typingField = (t) => t && t.closest && t.closest("input,textarea,select,[contenteditable],#cq");   // RECOG #cq: the confirm-wins queue, no read behind it
  document.addEventListener("contextmenu", (e) => {
    if (!armed() || typingField(e.target) || e.shiftKey) return;   // Shift+right-click still opens the browser menu
    e.preventDefault(); ring(e.clientX, e.clientY); readNow();
  }, true);
  const thumb = (e) => e.button === 3 || e.button === 4;
  for (const ev of ["mousedown", "mouseup", "auxclick"]) document.addEventListener(ev, (e) => {
    if (!armed() || !thumb(e)) return;
    e.preventDefault(); e.stopPropagation();   // no back / forward navigation inside CardComp
    if (ev === "mouseup") { ring(e.clientX, e.clientY); readNow(); }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "`" || e.ctrlKey || e.metaKey || e.altKey || typeof cqIsOn === "function" && cqIsOn()) return;   // RECOG not behind the confirm-wins queue
    if (!(EXT && STATE.on && STATE.hasKey)) return;
    e.preventDefault(); readNow();
  }, true);

  // Steady layout (Derek, 2026-11-09: "buttons move a split second as results show, I misclick"): the line keeps two
  // lines of room and never shrinks while the same results are up ("reading X" -> the full read -> "picture: matching"
  // grew it under the results); it can shrink again on the next search (typing, or a fill), when the results are new.
  let HOLD_H = 0;
  function holdLine() { const el = $("#autoline"); if (!el || el.style.display === "none") return; el.style.minHeight = ""; const h = el.getBoundingClientRect().height; if (h > HOLD_H) HOLD_H = h; el.style.minHeight = HOLD_H + "px"; }
  function releaseLine() { HOLD_H = 0; holdLine(); }
  document.addEventListener("click", (e) => { const al = e.target && e.target.closest && e.target.closest("#autoline"); if (al && !e.target.closest("a,button,select,.modes,.zhauto,.rn,#autoshow")) { al.classList.toggle("all"); if (!al.classList.contains("all")) releaseLine(); } }, true);
  new MutationObserver(() => holdLine()).observe(document.body, { childList: true, subtree: true, characterData: true });   // every writer of the line, before the frame paints
  function fill(m, r) {
    const q = $("#q"); if (!q || typeof render !== "function") return;
    releaseLine();
    q.value = queryText(r);
    const qc = $("#qclear"); if (qc) qc.style.display = "block";
    try { if (typeof LANG !== "undefined" && m.lang && m.lang !== LANG && typeof setLang === "function") setLang(m.lang, true); } catch (_) {}
    try { if (typeof PRINT_HINT !== "undefined") PRINT_HINT = (m.printing || "").toLowerCase(); } catch (_) {}   // opening the card selects the printing read
    render(m.cards.map((c, i) => Object.assign({}, c, { score: 1000 - i })), false, false);
    const rd = $("#read"); if (rd) rd.textContent = "";
    const st = $("#status");
    if (st) {
      st.textContent = (m.kind === "foreign" ? "⚠ " : "") + (m.cards.length ? (m.note || (m.cards.length + " match" + (m.cards.length > 1 ? "es" : ""))) : (m.note || "no match")) + " · auto";
      st.style.color = m.kind === "foreign" ? "var(--red)" : "";   // run() rewrites the text on the next manual search; the color is reset here and there
      if (m.kind === "foreign") { const q = $("#q"); if (q) q.addEventListener("input", () => { st.style.color = ""; }, { once: true }); }
    }
    if (m.suggestion) {
      const el = document.querySelector(`#results .card[data-id="${CSS.escape(m.suggestion)}"]`);
      if (el) {
        el.classList.add("autosug");
        if (m.pic === "pick") el.classList.add("bypic"); else if (m.pic === "agree") el.classList.add("byboth");
        const nm = el.querySelector(".nm");
        if (nm) nm.insertAdjacentHTML("beforeend", m.strength === "strong" ? '<span class="autobadge strong">&#10003; auto</span>' :
          m.pic === "agree" ? '<span class="autobadge both">auto + picture</span>' : m.pic === "pick" ? '<span class="autobadge pic">picture</span>' : '<span class="autobadge weak">auto?</span>');
      }
    }
    if (document.activeElement === q) q.select();
  }

  // Early reading (streamed: name, language, number, total; rarity / stamp / set / finish still being written): fill
  // the search now, mark the best guess when the full reply lands. Never over a lot Derek is working, never logged.
  function onPartial(d) {
    const at = d.capAt || d.key || 0; if (at < LATEST) return;
    const ak = ADOPT[d.key] || d.key, a = AUTO[ak];
    if (!d.manual && a && a.best) return;   // this lot already shows a full reading
    const r = d.read; if (!r || !r.name || typeof window.autoMatch !== "function") return;
    if (/^(zh|ko|other)/.test(String(r.language || ""))) return;   // the foreign warning waits for the full reply
    if (d.second ? TOUCH > (d.since || at) - 1500 : !d.manual && (engaged() || TOUCH > at - 1500)) return;
    const m = window.autoMatch(r, { short: d.short || 0, model: d.model || "" });
    if (!m.cards.length) return;
    LATEST = Math.max(LATEST, at);
    fill(m, r);
    MSG = `${d.pre ? "before start: " : d.manual ? "read now: " : ""}reading <b>${esc(queryText(r))}</b> <span style="color:var(--faint)">&middot; ${((d.ms || 0) / 1000).toFixed(1)}s, rest coming</span>`;
    paint();
  }

  // CardSight side by side (extension/recog/recog-bg.js): the reading that lost the coin arrives as a shadow. It never
  // touches the screen; its match is kept on the lot so the log row carries both answers (rec.recog.alt).
  const ctxOf = (d) => ({ short: d.src === "cardsight" ? 0 : d.short || 0, model: d.model || "" });   // CardSight's number comes from its catalog, not a low-res read
  // CardSight first (Derek, 2026-12-12: "show CardSight's answer first. When Claude disagrees, flag it on screen. Never
  // silently swap answers"; card: "sure only if Claude agrees"). Rematch of 834 logged lots: CardSight right 453, Claude 461,
  // but CardSight's sure (exact set + number) picks were wrong 32 of 428 vs Claude 7 of 178, mostly another printing under
  // the same number. So a CardSight pick shows as a best guess until Claude's shadow agrees; a disagreeing Claude is named
  // on the line with "show Claude's" (fills only on that tap) and a red "Claude" badge on its tile when it is listed.
  let VS_FILL = null;   // Claude's match behind the line's "show Claude's"
  const nameKey = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  function judge(a) {
    const b = a.best, c = a.altM;
    if (!b || b.d.src !== "cardsight" || !c || c.forKey !== b.d.key + "|" + (b.d.n || 1)) return false;
    const was = a.vs && a.vs.v, cs = b.m.suggestion, sum = a.alt || {}, cl = sum.sug && sum.sug.id;
    if (!c.m) a.vs = { v: "none" };
    else if (cs && cl === cs) { a.vs = { v: "agree" }; if (b.m.csSure && b.m.strength !== "strong") b.m = Object.assign({}, b.m, { strength: "strong" }); }
    else if (cl && cl !== cs) a.vs = { v: "disagree", sug: sum.sug, m: c.m, r: c.r };
    else if (cs && !(sum.ids || []).includes(cs) && c.r && nameKey(c.r.name) !== nameKey((b.r || {}).name)) a.vs = { v: "disagree", name: c.r.name, m: c.m, r: c.r };
    // same name, another language (Derek, 2026-12-28: CardSight showed the English Mewtwo VSTAR GG44, Claude read the Japanese 223/172; he overbid on English prices with no flag)
    else if (cs && !(sum.ids || []).includes(cs) && c.r && vsLang(c.r) !== vsLang(b.r)) a.vs = { v: "disagree", name: c.r.name + " in " + VS_LANG[vsLang(c.r)], m: c.m, r: c.r };
    else a.vs = { v: "unsure" };
    return was !== a.vs.v;
  }
  function vsNote(m, d) {
    if (d.src !== "cardsight") return "";
    const a = AUTO[ADOPT[d.key] || d.key]; if (!a || !a.best || a.best.d !== d) return "";
    const v = a.vs;
    if (!v) return m.csSure ? ' <span style="color:var(--faint)">&middot; sure once Claude agrees</span>' : "";
    if (v.v === "agree") return ' &middot; <span class="gold">Claude agrees</span>';
    if (v.v === "disagree") VS_FILL = { m: v.m, r: v.r };
    if (v.v === "disagree") return ` &middot; <span class="bad">&#9888; Claude reads ${v.sug ? `<b>${cardTxt(v.sug)}</b>` : `<b>${esc(v.name)}</b>`}</span> <a id="autoclaude">show Claude's</a>`;
    if (v.v === "none") return ' <span style="color:var(--faint)">&middot; Claude: no answer</span>';
    return "";
  }
  // the tiles: a sure mark once Claude agrees, a red "Claude" badge on the card Claude read when it disagrees
  function markVs(a) {
    if (!a.vs || !a.best) return;
    const tile = (id) => id && document.querySelector(`#results .card[data-id="${CSS.escape(id)}"] .nm`);
    if (a.vs.v === "agree" && a.best.m.strength === "strong") { const t = tile(a.best.m.suggestion), w = t && t.querySelector(".autobadge.weak"); if (w) w.outerHTML = '<span class="autobadge strong">&#10003; auto</span>'; }
    if (a.vs.v === "disagree" && a.vs.sug) { const t = tile(a.vs.sug.id); if (t && !t.querySelector(".autobadge.claude")) t.insertAdjacentHTML("beforeend", '<span class="autobadge claude" title="Claude read this card">Claude</span>'); }
  }
  function repaintVs(a) {
    const bd = a.best.d; if ((bd.capAt || bd.key) < LATEST) return;
    if (a.filledAt) markVs(a);
    MSG = describe(a.best.m, a.best.r, bd) + (a.picNote || "") + (SHOW ? ' &middot; <a id="autoshow">show</a>' : "");
    paint();
  }
  function onShadow(d) {
    const ak = ADOPT[d.key] || d.key, a = AUTO[ak] = AUTO[ak] || {}, r = d.read;
    const sum = { src: d.src || "claude", model: (d.model || "").replace("claude-", ""), ms: d.ms || 0, zoom: d.zoom || 0, err: d.error || "", cs: d.cs || null };
    if (r && r.name && r.card_visible !== false && typeof window.autoMatch === "function") {
      const m = window.autoMatch(r, ctxOf(d)), sg = m.suggestion && m.cards.find((x) => x.id === m.suggestion);
      Object.assign(sum, { read: { name: r.name || "", number: r.number || "", total: r.total || "", rarity: r.rarity || "", set: r.set || "", lang: r.language || "", conf: r.confidence },
        kind: m.kind, strength: m.strength || null, sug: sg ? { id: sg.id, n: sg.n, s: sg.s, num: sg.num, r: sg.r || "" } : null, ids: m.cards.slice(0, 8).map((x) => x.id) });
      if (!a.alt || !a.alt.kind || (RANK[m.kind] || 0) >= (RANK[a.alt.kind] || 0)) { a.alt = sum; a.altM = { forKey: d.key + "|" + (d.n || 1), m, r }; }
    } else if (!a.alt) { a.alt = Object.assign(sum, { kind: r ? "no-card" : "error" }); a.altM = { forKey: d.key + "|" + (d.n || 1), m: null, r: null }; }
    if (d.src === "claude" && judge(a)) repaintVs(a);
    post({ type: "cardcomp-auto-match", key: d.key, n: d.n, shadow: true, src: sum.src, kind: sum.kind || "", strength: sum.strength || null, suggestion: sum.sug ? sum.sug.id : null, filled: false });
  }
  // "looking again" on the first answer of a shaky read now. It ends when the second look lands, fails, reads worse, or
  // never comes (tab closed, no video, dropped for his newer read): the line goes back to the plain first answer.
  const AGAIN_TXT = ' &middot; <span style="color:var(--gold)" id="autoagain">looking again</span>', AGAIN_MAX_MS = 10000;
  function againStart(a, ak) { const t = a.again = Date.now(); setTimeout(() => { if (AUTO[ak] === a && a.again === t) againOver(a); }, AGAIN_MAX_MS); }
  function againOver(a) {
    a.again = 0;
    if (!/looking again/.test(MSG)) return;
    if (a.best) MSG = describe(a.best.m, a.best.r, a.best.d) + (SHOW ? ' &middot; <a id="autoshow">show</a>' : ""); else MSG = "no card in view";
    paint();
  }
  function onAuto(d) {
    if (d.partial) { onPartial(d); return; }
    if (d.shadow) { onShadow(d); return; }
    if (d.manual) { READING = 0; paintRead(d.error ? "bad" : ""); }   // a read you asked for came back (any outcome)
    const at = d.capAt || d.key || 0;   // capture time: a lot's key can be older than a pre-start reading
    // a second look counts as the latest reading only once it is the one shown: a second look that fails or reads worse
    // must not make the first answer "old" (its picture ranking was then thrown away; reviewer, 2027-01-01)
    if (!d.second) LATEST = Math.max(LATEST, at);
    if (at < LATEST) return;   // a late reply for an older frame
    const ak = ADOPT[d.key] || d.key, a = AUTO[ak] = AUTO[ak] || {};
    if (d.again) againStart(a, ak); else if (d.second && !d.zoom) a.again = 0;
    if (d.error) { if (!a.best) { MSG = `<span class="bad">${esc(d.error)}</span>`; paint(); } else if (d.second) againOver(a); return; }
    const r = d.read;
    if (!r || r.card_visible === false || !r.name) {
      if (!a.best) { MSG = d.n === 1 || d.again ? "no card in view, looking again" : "no card in view"; paint(); } else if (d.second) againOver(a);
      post({ type: "cardcomp-auto-match", key: d.key, n: d.n, kind: "no-card", filled: false });
      return;
    }
    if (typeof window.autoMatch !== "function") return;
    let m = window.autoMatch(r, ctxOf(d));
    if (d.src === "cardsight" && m.strength === "strong") m = Object.assign({}, m, { strength: "weak", csSure: true });   // sure only once Claude agrees (judge)
    const cards = m.cards.slice(0, 8).map((c) => ({ id: c.id, n: c.n, s: c.s, num: c.num, r: c.r, m: typeof bestMarket === "function" ? bestMarket(c) : 0 }));
    // keep the better of a lot's readings (a read you asked for always shows; its zoomed re-read only when it ranks higher
    // or picks where the first could not)
    const zoomWorse = d.zoom && a.best && !((RANK[m.kind] || 0) > (RANK[a.best.m.kind] || 0) || (m.suggestion && !a.best.m.suggestion));
    // a second look of the same rank that names another card and is no surer than the first does not replace it
    const secondNoBetter = d.second && !d.zoom && a.best && (RANK[m.kind] || 0) === (RANK[a.best.m.kind] || 0) && String(r.name).toLowerCase() !== String(a.best.r.name).toLowerCase() && (r.confidence || 0) <= (a.best.r.confidence || 0);
    if (zoomWorse || secondNoBetter || (!d.manual && a.best && (RANK[m.kind] || 0) < (RANK[a.best.m.kind] || 0))) {
      if (d.second && !d.zoom) againOver(a);
      post({ type: "cardcomp-auto-match", key: d.key, n: d.n, kind: m.kind, strength: m.strength, suggestion: m.suggestion, printing: m.printing || "", note: m.note, why: m.why, cards, filled: false });
      return;
    }
    a.best = { m, r, d }; a.vs = null; a.picNote = "";
    if (d.second) LATEST = Math.max(LATEST, at);
    judge(a); m = a.best.m;   // Claude's shadow can land first
    // Derek typed or tapped a result for THIS card (within 1.5 s before the frame, or while it was being read):
    // leave his search alone. Measured from the frame, not the lot: the lot can exist well before its card is shown,
    // and a tap on the previous card then blocked the new one (live test).
    // a zoomed re-read fills unless Derek touched the results since the frame (the read-now that started it does not count)
    // the second look after a shaky read-now fills like the zoom: unless he touched the results since the read he asked for
    // (also for the second look's own zoom), and not while the pointer rests on the results he may be about to tap
    const touched = d.second ? TOUCH > (d.since || d.capAt || d.key) - 1500 || (!!a.filledAt && HOVER > a.filledAt) : d.zoom ? TOUCH > (d.capAt || d.key) - 1500 : !d.manual && (engaged() || TOUCH > (d.capAt || d.key) - 1500);
    if (!touched) fill(m, r);
    a.filledAt = touched ? 0 : Date.now(); a.pic = null;
    if (!touched) markVs(a);
    askPic(d, m, a);
    askZh(d, m, a, ctxOf(d));
    if (d.manual) ENGAGED = Date.now();
    SHOW = touched ? { m, r } : null;
    MSG = describe(m, r, d) + (a.zhAsk && a.zhAsk.key === d.key ? ' &middot; <span style="color:var(--gold)">中 open the right card for its Chinese price</span>' : "") + (touched ? ' &middot; <a id="autoshow">show</a>' : "") + (d.again ? AGAIN_TXT : a.picAsk && a.picAsk.key === d.key && !a.pic ? ' &middot; <span class="wt" id="picwait">' + picWaitTxt() + '</span>' : "");
    paint();
    post({ type: "cardcomp-auto-match", key: d.key, n: d.n, kind: m.kind, strength: m.strength, suggestion: m.suggestion, printing: m.printing || "", note: m.note, why: m.why, cards, filled: !touched });
  }

  // Picture match (Derek, 2026-10-20: too many results to scan by eye). The reading's candidates go to the extension,
  // which ranks the frame against each one's TCGplayer picture (extension/recog/imgmatch.js). The list is reordered by
  // picture (printings sharing the art stay together, the text clues order them), and a clear winner is marked
  // "picture". A number match stays the pick; a picture that disagrees with it is only named. Never reorders under
  // the pointer: once Derek touched or hovered the results since they were filled, it offers "show" instead.
  const picUrl = (c) => c.pid ? `https://tcgplayer-cdn.tcgplayer.com/product/${c.pid}_200w.jpg` : (typeof imgOf === "function" ? imgOf(c) : "");
  function askPic(d, m, a) {
    a.picAsk = null;   // the previous reading's ask: its late reply, or its 12 s "no reply", is not about this reading
    if (m.kind === "foreign" || m.kind === "none" || m.kind === "sealed" || ((m.kind === "exact" || m.kind === "level") && m.strength === "strong")) return;   // a sure number or level: no picture match
    const pool = (m.pool || m.cards).filter((c) => picUrl(c));
    if (pool.length < 2) return;
    a.picAsk = { key: d.key, n: d.n || 1 };
    if (!picExt()) return;   // the extension is older than the picture match: the line says to reload it
    post({ type: "cardcomp-auto-img", key: d.key, n: d.n || 1, cands: pool.map((c) => ({ id: c.id, u: picUrl(c) })) });
    // never silent (Derek, 2026-10-20: "where's the picture tag"): no answer in 12 s says so on the line
    const ask = a.picAsk;
    setTimeout(() => {
      if (a.picAsk !== ask || a.pic || !a.best || a.best.d.key !== ask.key) return;
      a.pic = { err: "no reply" };
      if ((a.best.d.capAt || a.best.d.key) >= LATEST) { MSG = describe(a.best.m, a.best.r, a.best.d) + ' &middot; <span class="bad">picture: no reply from the extension, reload it at chrome://extensions</span>'; paint(); }
    }, 12000);
  }
  // Chinese card (Derek, 2026-10-28: "detect that it's Chinese, then find the lowest listed that has Chinese in its
  // title"; then "check English and JP listings, average of the 3 lowest"). index.html zhLookup reads the listings of the
  // printings the reading could be: the Japanese card with the number read first (Traditional Chinese follows the
  // Japanese numbering), then the English one, their twins, the other printings. The line shows the estimate and a bid;
  // results get a "CN $X" badge on the printings where a Chinese listing was found.
  const dn = (x) => String(x || "").replace(/^0+/, "");
  function askZh(d, m, a, ctx) {
    if (m.kind !== "foreign" || m.foreign !== "Chinese" || typeof window.zhLookup !== "function") return;
    const r = d.read || {}, num = dn(r.number);
    let jp = { cards: [] }; try { jp = window.autoMatch(Object.assign({}, r, { language: "jp" }), Object.assign({ noSwap: true }, ctx)); } catch (_) {}
    const hasNum = (c) => num && dn(c.num) === num;
    // the name read decides which cards can be the one; the number only orders them (Flareon VMAX 003/009 Simplified
    // Chinese, 2026-11-04: Japanese cards #3 of other 9-card sets, Klink / Magmar / Pikachu, led the choices). A name that
    // matches nothing (misread) keeps the old pool.
    const nb = String(r.name || "").toLowerCase().replace(/\s+/g, " ").trim();
    const base = (c) => (typeof zhBase === "function" ? zhBase(c.n) : String(c.n || "").toLowerCase());
    const named = (c) => !!nb && (base(c) === nb || base(c).includes(nb));
    const en0 = m.pool || m.cards || [], jp0 = jp.pool || jp.cards || [];
    const anyNamed = en0.some(named) || jp0.some(named);
    const en = anyNamed ? en0.filter(named) : en0, jpc = anyNamed ? jp0.filter(named) : jp0;
    const leads = [jpc.find(hasNum), en.find(hasNum)].filter(Boolean);
    const extra = jpc.filter(hasNum).concat(en.filter(hasNum), en, jpc);
    const cands = window.zhCands(leads.length ? leads : en.slice(0, 1), extra);
    if (!cands.length) return;
    // No lookup yet (Derek, 2026-10-29: "not every card's Chinese price; once I pick the card"): publish the candidates;
    // the phone shows their pictures to pick from, and the card picked (or opened on desktop) is looked up alone.
    a.zhAsk = { key: d.key, at: Date.now() }; a.zh = null;
    window.ZH_LAST = { key: d.key, at: Date.now(), ids: cands.map((c) => c.id), num: String(r.number || ""), total: String(r.total || "") }; window.dispatchEvent(new Event("cardcomp-zh"));   // num / total: Chinese titles naming another number are another card
  }
  function zhBadges(z) {
    if (!z || !z.hits) return;
    const lo = new Map(); for (const h of z.hits) if (!lo.has(h.id)) lo.set(h.id, h.p);   // hits come cheapest first
    for (const [id, p] of lo) {
      const nm = document.querySelector(`#results .card[data-id="${CSS.escape(id)}"] .nm`);
      if (nm && !nm.querySelector(".autobadge.zh")) nm.insertAdjacentHTML("beforeend", `<span class="autobadge zh" title="cheapest TCGplayer listing on this product that says Chinese">CN $${(+p).toFixed(2)}</span>`);
    }
  }
  let ZH_SHOWN = null;
  const zhLog = (z) => { if (!z || !z.ok) return null; const s = window.zhSummary(z.hits);
    return { n: z.hits.length, est: s ? +s.est.toFixed(2) : null, low: s ? s.all : [], id: (z.hits[0] || {}).id || null, checked: z.checked, ids: z.ids }; };
  function onZh(key, res) {
    const ak = ADOPT[key] || key, a = AUTO[ak];
    if (!a || !a.best) return;
    a.zh = res;
    zhBadges(res);
    if (window.ZH_LAST && window.ZH_LAST.key === key) { window.ZH_LAST = Object.assign({}, window.ZH_LAST, { at: Date.now(), ids: res.ids || window.ZH_LAST.ids, res }); window.dispatchEvent(new Event("cardcomp-zh")); }
    const bd = a.best.d; if ((bd.capAt || bd.key) < LATEST) return;
    ZH_SHOWN = res;
    MSG = describe(a.best.m, a.best.r, bd) + '<div class="zhauto" style="margin-top:3px">' + window.zhHTML(res, { compact: true }) + "</div>";
    paint();
  }
  // picture match needs extension 0.7+ (state carries the version from then on)
  const picExt = () => { const v = String(STATE.ver || "").split(".").map(Number); return v.length > 1 && (v[0] > 0 || v[1] >= 7); };
  const picWaitTxt = () => picExt() ? "picture: matching..." : '<span class="bad">picture match needs extension 0.7: reload it at chrome://extensions</span>';
  const cardTxt = (c) => c ? `${esc(c.n)} &middot; ${esc(c.s)} #${esc(c.num)}` : "";
  function onPic(d) {
    const ak = ADOPT[d.key] || d.key, a = AUTO[ak];
    // matched on the reading's key: extension 0.7.0-0.7.1 replied with n = the candidate count, which dropped every
    // ranking (Derek, live 2026-10-20: "no reply from the extension"); n is only checked on replies from 0.7.2+ (they carry cands)
    if (!a || !a.best || !a.picAsk || a.picAsk.key !== d.key || (d.cands != null && a.picAsk.n !== (d.n || 1))) return;
    if ((a.best.d.n || 1) !== a.picAsk.n) return;   // the ranking is for another frame of this lot than the reading shown
    const { m, r } = a.best, bd = a.best.d;
    if (!d.ok) { a.pic = { err: d.why || "failed" }; MSG = describe(m, r, bd) + ` <span style="color:var(--faint)">&middot; picture: ${esc(d.why || "failed")}</span>`; paint(); return; }
    const v = d.v, S = new Map(d.ranked.map((x) => [x.id, x.s])), grp = new Set(v.group), pool = m.pool || m.cards;
    const ti = new Map(pool.map((c, i) => [c.id, i])), sc = (c) => (S.has(c.id) ? S.get(c.id) : -9);
    const textSug = m.suggestion, numPick = !!(textSug && (m.kind === "exact" || m.kind === "near" || m.kind === "level"));
    let ordered = pool.slice().sort((x, y) => (grp.has(y.id) - grp.has(x.id)) || (grp.has(x.id) ? ti.get(x.id) - ti.get(y.id) : sc(y) - sc(x)));
    let sug = textSug, pic = "unsure";
    if (v.sure) {
      const inGrp = !!(textSug && grp.has(textSug));
      if (numPick && !inGrp) pic = "disagree";
      else { sug = inGrp ? textSug : ordered[0].id; pic = inGrp ? "agree" : "pick"; }
    }
    // an unsure picture keeps the text's first card second (Derek, 2026-12-11, Dragonite Fossil: the scan put it first,
    // a 0.34 picture of a Cosmos promo pushed it out of sight). Replay of 325 unsure phone scans: the right card in the
    // first three 273 -> 277, first two 251 -> 249; the picture's first pick stays first (right 198 times vs the text's 141).
    const t0 = !v.sure && !numPick && m.cards[0];
    if (t0 && ordered[0] && ordered[0].id !== t0.id) ordered = [ordered[0], t0].concat(ordered.slice(1).filter((c) => c.id !== t0.id));
    // Language unsure (automatch, 2027-01-02): the English and the Japanese card share one picture, so the picture can neither
    // pick nor put one language out of the first three. No suggestion; the two languages keep taking turns, each in the
    // picture's order, the picture's first card leading.
    if (m.langUnsure) {
      sug = null; pic = "unsure";
      const lg = (c) => (c.lang || "en") === "jp", A = ordered.filter((c) => lg(c) === lg(ordered[0])), B = ordered.filter((c) => lg(c) !== lg(ordered[0]));
      ordered = []; for (let i = 0; i < Math.max(A.length, B.length); i++) { if (A[i]) ordered.push(A[i]); if (B[i]) ordered.push(B[i]); }
    }
    if (sug && (numPick || !ordered.slice(0, 16).some((c) => c.id === sug))) ordered = [pool.find((c) => c.id === sug)].concat(ordered.filter((c) => c.id !== sug));
    const m2 = Object.assign({}, m, { cards: ordered.slice(0, 16), suggestion: sug, pic });
    const topC = pool.find((c) => c.id === v.top);
    a.pic = { top: v.top, s: v.s, sure: v.sure, next: v.next, ns: v.ns, group: v.group.slice(0, 4), sug, pic, pics: d.pics, box: d.box, ms: d.ms };
    const tip = esc(`picture ${v.s} vs next different ${v.ns == null ? "none" : v.ns} · ${d.pics} pictures · ${d.ms} ms${d.box ? "" : " · whole frame"}`);
    const note = pic === "pick" ? `picture: <b>${cardTxt(topC)}</b>` : pic === "agree" ? "picture agrees" :
      pic === "disagree" ? `<span class="bad">picture looks like ${cardTxt(topC)}</span>` : m.langUnsure ? "the picture is the same in both languages" : "picture unsure, sorted by likeness";
    const fresh = (bd.capAt || bd.key) >= LATEST, canFill = fresh && a.filledAt && TOUCH < a.filledAt && HOVER < a.filledAt;
    if (canFill) { fill(m2, r); a.filledAt = Date.now(); SHOW = null; }
    else if (fresh) SHOW = { m: m2, r };
    if (!fresh) return;
    a.best.m = Object.assign({}, m2, { strength: a.best.m.strength });   // keeps a sure mark Claude gave meanwhile
    a.picNote = ` &middot; <span title="${tip}">${note}</span>`;
    if (canFill) markVs(a);
    MSG = describe(a.best.m, r, bd) + a.picNote + (!canFill ? ' &middot; <a id="autoshow">show</a>' : "");
    paint();
  }

  // Lot ended (called from finishLot): what Derek tapped or opened is the truth for the results page.
  // A read now pressed before the timer is keyed by when it was pressed; it becomes the lot's reading only when the
  // picture is unchanged at the timer start (recog-adopt). The seller moving the card left it unattached, so most read
  // nows never reached the log (Derek, 2026-10-20: 5 of ~30 lots). At lot end, the latest reading taken since the
  // previous lot ended (and before this one sold) is this lot's.
  let LAST_END = 0, PREV_END = 0;
  window.recogLotDone = (rec) => {
    let key = rec && rec.startedAt; if (!key) return;
    if (!AUTO[key]) {
      const to = rec.at || Date.now();
      key = Object.keys(AUTO).map(Number).filter((k) => AUTO[k].best && k > PREV_END && k <= to).sort((a, b) => b - a)[0];
      if (!key) return;
    }
    const c = rec.card || null, b = AUTO[key].best;
    // The auto reading rides on the auction log row (private log repo), so results are scored from the log: no
    // export to upload (it had reached 109 MB with frames) and no hand review for lots with a tapped / opened card.
    if (b) try {
      const sg = b.m.suggestion && b.m.cards.find((x) => x.id === b.m.suggestion), rd = b.r || {};
      rec.recog = { at: +key || 0, src: b.d.src || "claude", model: (b.d.model || "").replace("claude-", ""), ms: b.d.ms || 0, pre: !!b.d.pre, manual: !!b.d.manual, second: !!b.d.second, zoom: b.d.zoom || 0, short: b.d.short || 0,
        read: { name: rd.name || "", number: rd.number || "", total: rd.total || "", rarity: rd.rarity || "", finish: rd.finish || "", stamp: rd.stamp || "", set: rd.set || "", lang: rd.language || "", conf: rd.confidence },
        kind: b.m.kind, strength: b.m.strength || null, printing: b.m.printing || "",
        sug: sg ? { id: sg.id, n: sg.n, s: sg.s, num: sg.num, r: sg.r || "" } : null, ids: b.m.cards.slice(0, 8).map((x) => x.id),
        pic: AUTO[key].pic || null, zh: zhLog(AUTO[key].zh), cs: b.d.cs || null, alt: AUTO[key].alt || null, vs: AUTO[key].vs ? AUTO[key].vs.v : "" };   // vs: Claude agrees / disagrees with a CardSight pick   // alt: the side-by-side reading that was not shown
    } catch (_) {}
    post({ type: "cardcomp-auto-outcome", key, outcome: { card: c ? { id: c.id, n: c.n, s: c.s, num: c.num, r: c.r || "", label: c.label, cond: c.cond, printing: c.printing || "", multi: !!c.multi, myMax: c.myMax || null } : null, placedMax: rec.placedMax != null ? rec.placedMax : null,
      final: rec.final, winner: rec.winner || "", me: !!rec.me, bids: rec.bids, title: rec.title || "", at: rec.at || Date.now() } });
    delete AUTO[key];
    for (const k of Object.keys(AUTO)) if (+k < Date.now() - 15 * 60e3) delete AUTO[k];
  };

  document.addEventListener("input", (e) => { if (e.target && e.target.id === "q") { TOUCH = ENGAGED = Date.now(); releaseLine(); } }, true);
  document.addEventListener("click", (e) => { if (e.target && e.target.closest && e.target.closest("#qclear")) TOUCH = ENGAGED = Date.now(); }, true);   // clearing the box is his hand on the search
  document.addEventListener("pointermove", (e) => { if (e.target && e.target.closest && e.target.closest("#results")) HOVER = Date.now(); }, true);
  document.addEventListener("pointerdown", (e) => { if (e.target && e.target.closest && e.target.closest("#results,#sug")) TOUCH = ENGAGED = Date.now(); }, true);
  // the game selected in CardComp picks the reader's prompt (recog-read.js RECOG_GAMES): told on hello and on every switch
  const postGame = () => { try { if (EXT && typeof GAME !== "undefined") post({ type: "cardcomp-auto-config", game: GAME }); } catch (_) {} };
  window.addEventListener("cardcomp-game", postGame);
  window.addEventListener("message", (e) => {
    const d = e.data; if (!d || typeof d.type !== "string" || !fromExt(e)) return;
    if (d.type === "cardcomp-lot-end") { LOT_RESET = Date.now(); if (!(d.rec && d.rec.empty)) { PREV_END = LAST_END; LAST_END = Date.now(); } return; }
    if (d.type === "cardcomp-ext-ready") { EXT = true; post({ type: "cardcomp-auto-hello" }); postGame(); paint(); }
    else if (d.type === "cardcomp-auto-state") { EXT = true; const m0 = STATE.mode; STATE = { on: !!d.on, mode: d.mode || (d.on ? "auto" : "off"), model: d.model || "sonnet", hasKey: !!d.hasKey, ver: d.ver || "" }; if (!STATE.on || STATE.mode !== m0) MSG = ""; paint(); }
    else if (d.type === "cardcomp-auto") { EXT = true; if (STATE.on) onAuto(d); }
    else if (d.type === "cardcomp-auto-watch") { WATCH = { why: d.phase === "watching" || d.phase === "live" || d.phase === "paused" || d.phase === "off" ? d.why : d.phase, mean: d.mean, peak: d.peak, at: Date.now() }; if (STATE.mode === "auto") { const m = $("#autoline .wt"); if (m) m.innerHTML = "&middot; " + esc(WATCH.why); else paint(); } }
    else if (d.type === "cardcomp-auto-img-ack") onPic(d);
    else if (d.type === "cardcomp-auto-zh-ack") onZh(d);
    else if (d.type === "cardcomp-auto-readack" && !d.ok) { READING = 0; MSG = `<span class="bad">read now: ${esc(d.why || "failed")}</span>`; paint(); paintRead("bad"); }
    else if (d.type === "cardcomp-auto-adopt") {   // read before the timer: the same card is this lot's
      ADOPT[d.from] = d.to;
      if (AUTO[d.from]) { AUTO[d.to] = AUTO[d.from]; delete AUTO[d.from]; }
    }
  });
})();
